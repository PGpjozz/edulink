import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog, type AuthContext } from '@/lib/api-auth';
import { canManageSchool, hasPermission, isStaffRole } from '@/lib/permissions';
import { getStaffContext } from '@/lib/staff-context';
import { createNotifications } from '@/lib/notifications';

const MAX_ISSUE = 200;

/** Learner profile ids this staff member may lend to: all for leaders and asset managers, else the learners they teach. */
async function lendableLearners(auth: AuthContext): Promise<string[] | null> {
    if (canManageSchool(auth.role) || hasPermission(auth, 'MANAGE_ASSETS')) return null;
    return (await getStaffContext(auth)).learnerIds;
}

const loanInclude = {
    asset: { select: { id: true, name: true, category: true, identifier: true, replacementPrice: true } },
    learner: { select: { id: true, userId: true, user: { select: { firstName: true, lastName: true } }, class: { select: { id: true, name: true } } } },
} satisfies Prisma.AssetLoanInclude;

/**
 * GET: loans. Staff: ?status=OUT|RETURNED|LOST|ALL&classId= (teachers: their learners only).
 * Learners: their own. Parents: their children's (at the school being viewed).
 */
export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId as string;
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status') ?? 'OUT';
    const classId = searchParams.get('classId');

    const where: Prisma.AssetLoanWhereInput = { schoolId, ...(status !== 'ALL' ? { status } : {}) };
    if (auth.role === 'LEARNER') {
        const me = await prisma.learnerProfile.findUnique({ where: { userId: auth.userId }, select: { id: true } });
        where.learnerId = me?.id ?? '-';
    } else if (auth.role === 'PARENT') {
        const parent = await prisma.parentProfile.findUnique({ where: { userId: auth.userId }, select: { learnerIds: true } });
        where.learnerId = { in: parent?.learnerIds ?? [] };
    } else if (isStaffRole(auth.role)) {
        const allowed = await lendableLearners(auth);
        if (allowed) where.OR = [{ learnerId: { in: allowed } }, { issuedById: auth.userId }];
        if (classId) where.learner = { classId };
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
    note?: string;
};

/**
 * POST: lend an item to learners, e.g. a textbook to everyone in a class.
 * One copy per learner: available copies of the same item are used first (or the copies
 * chosen in assetIds), and new copies are recorded for the rest.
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
    if (!toIssue.length) return NextResponse.json({ error: 'Every one of these learners already has this item' }, { status: 409 });

    const stock = await prisma.asset.findMany({
        where: {
            schoolId,
            status: 'AVAILABLE',
            ...(body.assetIds?.length ? { id: { in: body.assetIds } } : body.useStock !== false ? { name: { equals: name, mode: 'insensitive' } } : { id: '-' }),
        },
        orderBy: { identifier: 'asc' },
        take: toIssue.length,
    });
    const itemName = name || stock[0]?.name || 'Item';

    const result = await prisma.$transaction(async (tx) => {
        const existingCount = await tx.asset.count({ where: { schoolId, name: { equals: itemName, mode: 'insensitive' } } });
        const prefix = itemName.replace(/[^A-Za-z0-9]+/g, '').slice(0, 6).toUpperCase() || 'ITEM';
        let made = 0;
        const loans: { assetId: string }[] = [];
        for (const [i, l] of toIssue.entries()) {
            let asset = stock[i];
            if (asset) {
                await tx.asset.update({ where: { id: asset.id }, data: { status: 'CHECKED_OUT', assignedToId: l.userId, ...(price > 0 && !asset.replacementPrice ? { replacementPrice: price } : {}) } });
            } else {
                made++;
                asset = await tx.asset.create({
                    data: {
                        schoolId,
                        name: itemName,
                        category,
                        identifier: `${prefix}-${String(existingCount + made).padStart(3, '0')}`,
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

    await createNotifications(toIssue.flatMap((l) => [
        { userId: l.userId, title: 'Item lent to you', message: `${itemName}${price > 0 ? `. If it is lost, the replacement fee is R${price.toFixed(2)}` : ''}${dueAt ? `. Return by ${dueAt.toLocaleDateString('en-ZA')}` : ''}.`, type: 'SYSTEM' as const, link: '/dashboard/learner' },
        ...l.parentIds.map((pid) => ({ userId: pid, title: `${l.user.firstName} received ${itemName}`, message: `${itemName} was lent to ${l.user.firstName}${price > 0 ? `. Replacement fee if lost: R${price.toFixed(2)}` : ''}.`, type: 'SYSTEM' as const, link: '/dashboard/parent' })),
    ]));
    await writeAuditLog({ schoolId, userId: auth.userId, action: 'ISSUE_ASSETS', entity: 'ASSET', entityId: result.loans[0]?.assetId ?? '-', details: { name: itemName, learners: toIssue.length, newCopies: result.made, classId: body.classId ?? null } });

    return NextResponse.json({ issued: result.loans.length, fromStock: result.loans.length - result.made, newCopies: result.made, skipped: skip.size });
}

/**
 * PATCH { loanIds, action: 'RETURN' | 'LOST', condition? }: record returns, or losses.
 * A loss charges the replacement fee to the learner's school fees account.
 */
export async function PATCH(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const schoolId = auth.schoolId as string;
    const body = await readJson<{ loanIds?: string[]; action?: string; condition?: string; charge?: boolean }>(req);
    if (body instanceof NextResponse) return body;
    if (!body.loanIds?.length || !['RETURN', 'LOST'].includes(String(body.action))) return NextResponse.json({ error: 'Choose loans and an action' }, { status: 400 });

    const allowed = await lendableLearners(auth);
    const loans = await prisma.assetLoan.findMany({
        where: { id: { in: body.loanIds }, schoolId, status: 'OUT', ...(allowed ? { OR: [{ learnerId: { in: allowed } }, { issuedById: auth.userId }] } : {}) },
        include: { asset: true, learner: { select: { id: true, userId: true, parentIds: true, user: { select: { firstName: true } } } } },
    });
    if (!loans.length) return NextResponse.json({ error: 'No open loans found' }, { status: 404 });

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
