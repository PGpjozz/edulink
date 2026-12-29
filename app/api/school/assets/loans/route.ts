import { NextResponse } from 'next/server';
import type { AssetStatus, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { isStaffRole } from '@/lib/permissions';
import { createNotifications } from '@/lib/notifications';
import { lendableLearners } from '@/lib/asset-loans';
import { copyKey, copyPrefix, MAX_COPY_LENGTH, nextCopyNumbers, repeatedCopies, tidyCopy } from '@/lib/asset-loan-rules';
import { formatDate, formatMoney } from '@/lib/format';

const MAX_ISSUE = 200;

/** Thrown inside a transaction when someone else changed a copy first. */
class LoanConflict extends Error {}

const loanInclude = {
    asset: { select: { id: true, name: true, category: true, identifier: true, replacementPrice: true } },
    learner: { select: { id: true, userId: true, user: { select: { firstName: true, lastName: true, isActive: true } }, class: { select: { id: true, name: true } } } },
} satisfies Prisma.AssetLoanInclude;

/**
 * GET: loans. Staff: ?status=OUT|RETURNED|LOST|ALL&classId= (teachers: their learners only).
 * status=LEFT: still out with learners who have left the school.
 * Learners: their own. Parents: their children's (at the school being viewed).
 */
export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId as string;
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status') ?? 'OUT';
    const classId = searchParams.get('classId');

    const where: Prisma.AssetLoanWhereInput = { schoolId, ...(status === 'LEFT' ? { status: 'OUT' } : status !== 'ALL' ? { status } : {}) };
    if (auth.role === 'LEARNER') {
        const me = await prisma.learnerProfile.findUnique({ where: { userId: auth.userId }, select: { id: true } });
        where.learnerId = me?.id ?? '-';
    } else if (auth.role === 'PARENT') {
        const parent = await prisma.parentProfile.findUnique({ where: { userId: auth.userId }, select: { learnerIds: true } });
        where.learnerId = { in: parent?.learnerIds ?? [] };
    } else if (isStaffRole(auth.role)) {
        const allowed = await lendableLearners(auth);
        if (allowed) where.OR = [{ learnerId: { in: allowed } }, { issuedById: auth.userId }];
        if (classId || status === 'LEFT') {
            where.learner = { ...(classId ? { classId } : {}), ...(status === 'LEFT' ? { user: { isActive: false } } : {}) };
        }
    } else {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const loans = await prisma.assetLoan.findMany({ where, include: loanInclude, orderBy: [{ status: 'asc' }, { issuedAt: 'desc' }], take: 2000 });
    return NextResponse.json(loans);
}

type IssueBody = {
    learnerIds?: string[];
    classId?: string;
    name?: string;
    category?: string;
    replacementPrice?: number;
    dueAt?: string;
    /** Use available copies with the same name first. */
    useStock?: boolean;
    assetIds?: string[];
    /** The number written in each learner's copy, by learner profile id. Learners left out get one from stock or a new number. */
    copies?: Record<string, string>;
    note?: string;
};

/**
 * POST: lend an item to learners, e.g. a textbook to everyone in a class.
 * One copy per learner: available copies of the same item are used first (or the copies
 * chosen in assetIds), and new copies are recorded for the rest. A number typed in `copies`
 * lends that exact copy, and adds it to the register if the school does not have it yet.
 */
export async function POST(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const schoolId = auth.schoolId as string;
    const body = await readJson<IssueBody>(req);
    if (body instanceof NextResponse) return body;

    const name = String(body.name ?? '').trim();
    const category = String(body.category ?? 'BOOKS').trim().toUpperCase() || 'BOOKS';
    const price = Number(body.replacementPrice ?? 0);
    if (!name && !body.assetIds?.length) return NextResponse.json({ error: 'Name the item, e.g. "Mathematics Grade 9 textbook"' }, { status: 400 });
    if (!Number.isFinite(price) || price < 0) return NextResponse.json({ error: 'Replacement fee must be 0 or more' }, { status: 400 });
    const dueAt = body.dueAt ? new Date(body.dueAt) : null;
    if (dueAt && Number.isNaN(dueAt.getTime())) return NextResponse.json({ error: 'Invalid return date' }, { status: 400 });

    // Who gets one.
    const learnerWhere: Prisma.LearnerProfileWhereInput = { user: { schoolId, isActive: true } };
    if (body.classId) learnerWhere.classId = body.classId;
    else if (body.learnerIds?.length) learnerWhere.id = { in: body.learnerIds };
    else return NextResponse.json({ error: 'Choose a class or learners' }, { status: 400 });
    const learners = await prisma.learnerProfile.findMany({
        where: learnerWhere,
        select: { id: true, userId: true, parentIds: true, user: { select: { firstName: true, lastName: true } } },
        orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }],
    });
    if (!learners.length) return NextResponse.json({ error: 'No learners found' }, { status: 400 });
    if (learners.length > MAX_ISSUE) return NextResponse.json({ error: `At most ${MAX_ISSUE} learners at a time` }, { status: 400 });

    const allowed = await lendableLearners(auth);
    if (allowed) {
        const outside = learners.filter((l) => !allowed.includes(l.id));
        if (outside.length) return NextResponse.json({ error: `You can only lend to learners you teach (${outside.length} are not yours)` }, { status: 403 });
    }

    // Learners who already have this item out are skipped, so a second click does not double up.
    const already = await prisma.assetLoan.findMany({
        where: { schoolId, status: 'OUT', learnerId: { in: learners.map((l) => l.id) }, asset: name ? { name: { equals: name, mode: 'insensitive' } } : { id: { in: body.assetIds ?? [] } } },
        select: { learnerId: true },
    });
    const skip = new Set(already.map((a) => a.learnerId));
    const toIssue = learners.filter((l) => !skip.has(l.id));
    if (!toIssue.length) return NextResponse.json({ error: learners.length === 1 ? 'This learner already has this item' : 'Every one of these learners already has this item' }, { status: 409 });

    // Numbers typed from the books themselves.
    const typed = new Map<string, string>();
    for (const l of toIssue) {
        const n = tidyCopy(body.copies?.[l.id]);
        if (n && !body.assetIds?.length) typed.set(l.id, n);
    }
    const copyErrors: Record<string, string> = {};
    for (const id of repeatedCopies(typed)) copyErrors[id] = 'This number is typed twice';
    for (const [id, n] of typed) if (n.length > MAX_COPY_LENGTH) copyErrors[id] = `At most ${MAX_COPY_LENGTH} characters`;
    const sameName = name
        ? await prisma.asset.findMany({
            where: { schoolId, name: { equals: name, mode: 'insensitive' } },
            include: { assignedTo: { select: { firstName: true, lastName: true } } },
        })
        : [];
    const byNumber = new Map(sameName.filter((a) => a.identifier).map((a) => [copyKey(a.identifier!), a]));
    const chosen = new Map<string, (typeof sameName)[number]>();
    for (const [id, n] of typed) {
        const copy = byNumber.get(copyKey(n));
        if (!copy || copyErrors[id]) continue;
        if (copy.status === 'CHECKED_OUT') copyErrors[id] = copy.assignedTo ? `${copy.assignedTo.firstName} ${copy.assignedTo.lastName} has this copy` : 'This copy is already lent out';
        else if (copy.status === 'LOST') copyErrors[id] = 'This copy is recorded as lost. Ask the office to mark it returned under Library & assets';
        else chosen.set(id, copy);
    }
    if (Object.keys(copyErrors).length) return NextResponse.json({ error: 'Check the book numbers', copyErrors }, { status: 409 });

    const stock = await prisma.asset.findMany({
        where: {
            schoolId,
            status: 'AVAILABLE',
            ...(body.assetIds?.length ? { id: { in: body.assetIds } } : body.useStock !== false ? { name: { equals: name, mode: 'insensitive' }, id: { notIn: [...chosen.values()].map((a) => a.id) } } : { id: '-' }),
        },
        orderBy: { identifier: 'asc' },
        take: toIssue.length - typed.size,
    });
    if (body.assetIds?.length && stock.length < toIssue.length) return NextResponse.json({ error: 'That item is no longer available' }, { status: 409 });
    const itemName = name || stock[0]?.name || 'Item';

    const taken = [...sameName.map((a) => a.identifier ?? ''), ...typed.values()];
    const newNumbers = nextCopyNumbers(copyPrefix(itemName), sameName.length, Math.max(0, toIssue.length - typed.size - stock.length), taken);

    let result: { loans: { assetId: string }[]; made: number };
    try {
        result = await prisma.$transaction(async (tx) => {
            const spare = [...stock];
            const numbers = [...newNumbers];
            let made = 0;
            const loans: { assetId: string }[] = [];
            for (const l of toIssue) {
                let asset: { id: string; status: AssetStatus; replacementPrice: number } | undefined = typed.has(l.id) ? chosen.get(l.id) : spare.shift();
                if (asset) {
                    // Only if nobody lent this copy a moment ago.
                    const claimed = await tx.asset.updateMany({
                        where: { id: asset.id, status: asset.status },
                        data: { status: 'CHECKED_OUT', assignedToId: l.userId, ...(price > 0 && !asset.replacementPrice ? { replacementPrice: price } : {}) },
                    });
                    if (!claimed.count) throw new LoanConflict();
                } else {
                    made++;
                    asset = await tx.asset.create({
                        data: {
                            schoolId,
                            name: itemName,
                            category,
                            identifier: typed.get(l.id) ?? numbers.shift(),
                            replacementPrice: price,
                            isBookable: false,
                            status: 'CHECKED_OUT',
                            assignedToId: l.userId,
                        },
                    });
                }
                loans.push(await tx.assetLoan.create({
                    data: { schoolId, assetId: asset.id, learnerId: l.id, issuedById: auth.userId, dueAt, note: body.note?.trim() || null },
                }));
            }
            return { loans, made };
        }, { timeout: 60000, maxWait: 10000 });
    } catch (e) {
        if (e instanceof LoanConflict) return NextResponse.json({ error: 'Someone else just lent one of these copies. Nothing was saved: please try again.' }, { status: 409 });
        throw e;
    }

    await createNotifications(toIssue.flatMap((l) => [
        { userId: l.userId, title: 'Item lent to you', message: `${itemName}${price > 0 ? `. If it is lost, the replacement fee is ${formatMoney(price)}` : ''}${dueAt ? `. Return by ${formatDate(dueAt)}` : ''}.`, type: 'SYSTEM' as const, link: '/dashboard/learner' },
        ...l.parentIds.map((pid) => ({ userId: pid, title: `${l.user.firstName} received ${itemName}`, message: `${itemName} was lent to ${l.user.firstName}${price > 0 ? `. Replacement fee if lost: ${formatMoney(price)}` : ''}.`, type: 'SYSTEM' as const, link: '/dashboard/parent' })),
    ]));
    await writeAuditLog({ schoolId, userId: auth.userId, action: 'ISSUE_ASSETS', entity: 'ASSET', entityId: result.loans[0]?.assetId ?? '-', details: { name: itemName, learners: toIssue.length, newCopies: result.made, classId: body.classId ?? null } });

    return NextResponse.json({ issued: result.loans.length, fromStock: result.loans.length - result.made, newCopies: result.made, skipped: skip.size });
}

/**
 * PATCH { loanIds, action: 'RETURN' | 'LOST', condition? }: record returns, or losses.
 * PATCH { loanIds, action: 'NUMBER', numbers: { loanId: number } }: correct the number of copies on loan.
 * A loss charges the replacement fee to the learner's school fees account.
 */
export async function PATCH(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const schoolId = auth.schoolId as string;
    const body = await readJson<{ loanIds?: string[]; action?: string; condition?: string; charge?: boolean; numbers?: Record<string, string> }>(req);
    if (body instanceof NextResponse) return body;
    if (!body.loanIds?.length || !['RETURN', 'LOST', 'NUMBER'].includes(String(body.action))) return NextResponse.json({ error: 'Choose loans and an action' }, { status: 400 });

    const allowed = await lendableLearners(auth);
    const loans = await prisma.assetLoan.findMany({
        where: { id: { in: body.loanIds }, schoolId, status: 'OUT', ...(allowed ? { OR: [{ learnerId: { in: allowed } }, { issuedById: auth.userId }] } : {}) },
        include: { asset: true, learner: { select: { id: true, userId: true, parentIds: true, user: { select: { firstName: true } } } } },
    });
    if (!loans.length) return NextResponse.json({ error: 'No open loans found' }, { status: 404 });

    if (body.action === 'NUMBER') {
        const wanted = new Map<string, string>();
        const numberErrors: Record<string, string> = {};
        for (const loan of loans) {
            const n = tidyCopy(body.numbers?.[loan.id]);
            if (!n || n === loan.asset.identifier) continue;
            wanted.set(loan.id, n);
            if (n.length > MAX_COPY_LENGTH) numberErrors[loan.id] = `At most ${MAX_COPY_LENGTH} characters`;
        }
        if (!wanted.size) return NextResponse.json({ updated: 0 });
        const title = (loan: (typeof loans)[number]) => loan.asset.name.toLowerCase();
        const others = await prisma.asset.findMany({
            where: { schoolId, OR: [...new Set(loans.map(title))].map((t) => ({ name: { equals: t, mode: 'insensitive' as const } })) },
            select: { id: true, name: true, identifier: true },
        });
        // How the register would look afterwards: a number may appear once per title.
        const after = new Map(others.map((a) => [a.id, { title: a.name.toLowerCase(), number: a.identifier ?? '' }]));
        for (const loan of loans) if (wanted.has(loan.id)) after.set(loan.assetId, { title: title(loan), number: wanted.get(loan.id)! });
        const uses = new Map<string, number>();
        const key = (a: { title: string; number: string }) => `${a.title}\n${copyKey(a.number)}`;
        for (const a of after.values()) if (a.number) uses.set(key(a), (uses.get(key(a)) ?? 0) + 1);
        for (const loan of loans) {
            if (wanted.has(loan.id) && !numberErrors[loan.id] && (uses.get(key(after.get(loan.assetId)!)) ?? 0) > 1) numberErrors[loan.id] = 'Another copy already has this number';
        }
        if (Object.keys(numberErrors).length) return NextResponse.json({ error: 'Check the book numbers', copyErrors: numberErrors }, { status: 409 });
        const changed = loans.filter((l) => wanted.has(l.id));
        await prisma.$transaction(changed.map((l) => prisma.asset.update({ where: { id: l.assetId }, data: { identifier: wanted.get(l.id) } })));
        await writeAuditLog({ schoolId, userId: auth.userId, action: 'NUMBER_ASSETS', entity: 'ASSET', entityId: changed[0].assetId, details: { copies: changed.map((l) => ({ from: l.asset.identifier, to: wanted.get(l.id) })) } });
        return NextResponse.json({ updated: changed.length });
    }

    const now = new Date();
    const charge = body.charge !== false;
    const notes: { userId: string; title: string; message: string; type: 'BILLING' | 'SYSTEM'; link: string }[] = [];
    let charged = 0;

    await prisma.$transaction(async (tx) => {
        for (const loan of loans) {
            if (body.action === 'RETURN') {
                await tx.assetLoan.update({ where: { id: loan.id }, data: { status: 'RETURNED', returnedAt: now, condition: body.condition?.trim() || null } });
                await tx.asset.update({ where: { id: loan.assetId }, data: { status: body.condition === 'DAMAGED' ? 'MAINTENANCE' : 'AVAILABLE', assignedToId: null } });
                continue;
            }
            let invoiceId: string | null = null;
            const price = loan.asset.replacementPrice;
            if (charge && price > 0) {
                const inv = await tx.feeInvoice.create({
                    data: {
                        schoolId,
                        learnerId: loan.learnerId,
                        title: `Replacement: ${loan.asset.name}${loan.asset.identifier ? ` (${loan.asset.identifier})` : ''}`,
                        amount: price,
                        dueDate: new Date(now.getTime() + 14 * 86400_000),
                        status: 'PENDING',
                        note: 'Lost item',
                        createdById: auth.userId,
                    },
                });
                invoiceId = inv.id;
                charged++;
                for (const pid of loan.learner.parentIds) {
                    notes.push({ userId: pid, title: 'Replacement fee', message: `${loan.learner.user.firstName} lost ${loan.asset.name}. A replacement fee of R${price.toFixed(2)} was added to the school fees account.`, type: 'BILLING', link: '/dashboard/parent/billing' });
                }
            }
            await tx.assetLoan.update({ where: { id: loan.id }, data: { status: 'LOST', returnedAt: now, invoiceId } });
            await tx.asset.update({ where: { id: loan.assetId }, data: { status: 'LOST' } });
        }
    }, { timeout: 60000, maxWait: 10000 });

    if (notes.length) await createNotifications(notes);
    await writeAuditLog({ schoolId, userId: auth.userId, action: body.action === 'RETURN' ? 'RETURN_ASSETS' : 'MARK_ASSETS_LOST', entity: 'ASSET', entityId: loans[0].assetId, details: { loans: loans.length, charged } });
    return NextResponse.json({ updated: loans.length, charged });
}
