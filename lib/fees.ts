/**
 * School fees on the server: accounts, statements, billing runs and reminders.
 * Money is never deleted: invoices are voided and payments reversed, with a reason.
 */
import { prisma } from './prisma';
import { createNotifications } from './notifications';
import { sendEmail } from './email';
import { siteUrl } from './site-url';
import {
    allocate,
    billsIn,
    discounted,
    money,
    paymentReference,
    periodKey,
    periodLabel,
    statementLines,
    type Frequency,
} from './fees-math';

const learnerSelect = {
    id: true,
    grade: true,
    classId: true,
    parentIds: true,
    feeDiscountPercent: true,
    feeDiscountReason: true,
    feeReminderAt: true,
    class: { select: { name: true } },
    user: { select: { firstName: true, lastName: true, isActive: true } },
} as const;

/** Every learner's account. Learners who left stay listed while they owe money or have credit. */
export async function feeAccounts(schoolId: string, today = new Date()) {
    const [learners, invoices, payments] = await Promise.all([
        prisma.learnerProfile.findMany({
            where: { user: { schoolId, deletedAt: null } },
            select: learnerSelect,
            orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }],
        }),
        prisma.feeInvoice.findMany({
            where: { schoolId },
            select: { id: true, learnerId: true, amount: true, dueDate: true, createdAt: true, status: true, title: true },
        }),
        prisma.payment.findMany({
            where: { OR: [{ schoolId }, { invoice: { schoolId } }] },
            select: { id: true, learnerId: true, amount: true, status: true, paidAt: true, createdAt: true, invoice: { select: { learnerId: true } } },
        }),
    ]);

    const invByLearner = new Map<string, typeof invoices>();
    for (const i of invoices) invByLearner.set(i.learnerId, [...(invByLearner.get(i.learnerId) ?? []), i]);
    const payByLearner = new Map<string, typeof payments>();
    for (const p of payments) {
        const id = p.learnerId ?? p.invoice?.learnerId;
        if (id) payByLearner.set(id, [...(payByLearner.get(id) ?? []), p]);
    }
    const yearStart = new Date(Date.UTC(today.getFullYear(), 0, 1));

    const parentIds = [...new Set(learners.flatMap((l) => l.parentIds))];
    const parents = parentIds.length
        ? await prisma.user.findMany({ where: { id: { in: parentIds }, schoolId }, select: { id: true, firstName: true, lastName: true, phoneNumber: true } })
        : [];
    const parentById = new Map(parents.map((p) => [p.id, p]));

    return learners
        .map((l) => {
            const inv = invByLearner.get(l.id) ?? [];
            const pay = payByLearner.get(l.id) ?? [];
            const acc = allocate(inv, pay, today);
            const completed = pay.filter((p) => p.status === 'COMPLETED');
            const last = completed.reduce<Date | null>((m, p) => {
                const d = p.paidAt ?? p.createdAt;
                return !m || d > m ? d : m;
            }, null);
            const thisYear = acc.invoices.filter((i) => i.state !== 'VOID' && new Date(i.dueDate) >= yearStart);
            const earlier = acc.invoices.filter((i) => i.state !== 'VOID' && new Date(i.dueDate) < yearStart);
            const ps = l.parentIds.map((id) => parentById.get(id)).filter((p): p is NonNullable<typeof p> => !!p);
            return {
                id: l.id,
                firstName: l.user.firstName,
                lastName: l.user.lastName,
                grade: l.grade,
                classId: l.classId,
                className: l.class?.name ?? null,
                isActive: l.user.isActive,
                reference: paymentReference({ id: l.id, firstName: l.user.firstName, lastName: l.user.lastName }),
                discountPercent: l.feeDiscountPercent,
                discountReason: l.feeDiscountReason,
                parents: ps.map((p) => `${p.firstName} ${p.lastName}`),
                parentPhones: ps.map((p) => p.phoneNumber).filter(Boolean) as string[],
                hasParent: ps.length > 0,
                billed: acc.billed,
                paid: acc.paid,
                balance: acc.balance,
                outstanding: acc.outstanding,
                credit: acc.credit,
                overdue: acc.overdue,
                aging: acc.aging,
                billedThisYear: money(thisYear.reduce((s, i) => s + i.amount, 0)),
                fromEarlierYears: money(earlier.reduce((s, i) => s + i.outstanding, 0)),
                oldestUnpaidDue: acc.oldestUnpaidDue?.toISOString() ?? null,
                lastPayment: last?.toISOString() ?? null,
                lastReminder: l.feeReminderAt?.toISOString() ?? null,
            };
        })
        .filter((a) => a.isActive || a.balance !== 0);
}

export type FeeAccount = Awaited<ReturnType<typeof feeAccounts>>[number];

/** One learner's invoices, payments and running balance. */
export async function feeStatement(schoolId: string, learnerId: string, today = new Date()) {
    const learner = await prisma.learnerProfile.findFirst({ where: { id: learnerId, user: { schoolId } }, select: learnerSelect });
    if (!learner) return null;
    const [invoices, payments, school] = await Promise.all([
        prisma.feeInvoice.findMany({
            where: { schoolId, learnerId },
            select: { id: true, title: true, amount: true, discount: true, dueDate: true, createdAt: true, status: true, note: true, voidReason: true, period: true },
            orderBy: { dueDate: 'asc' },
        }),
        prisma.payment.findMany({
            where: { OR: [{ learnerId }, { learnerId: null, invoice: { learnerId } }] },
            select: { id: true, amount: true, status: true, method: true, reference: true, receiptNo: true, paidAt: true, createdAt: true, note: true, reversedReason: true },
            orderBy: { createdAt: 'asc' },
        }),
        prisma.school.findUnique({ where: { id: schoolId }, select: { name: true, bankDetails: true, feeNote: true, logoUrl: true } }),
    ]);
    const acc = allocate(invoices, payments, today);
    const parents = learner.parentIds.length
        ? await prisma.user.findMany({ where: { id: { in: learner.parentIds }, schoolId }, select: { firstName: true, lastName: true, phoneNumber: true, email: true } })
        : [];
    return {
        learner: {
            id: learner.id,
            name: `${learner.user.firstName} ${learner.user.lastName}`,
            grade: learner.grade,
            className: learner.class?.name ?? null,
            isActive: learner.user.isActive,
            discountPercent: learner.feeDiscountPercent,
            discountReason: learner.feeDiscountReason,
            reference: paymentReference({ id: learner.id, firstName: learner.user.firstName, lastName: learner.user.lastName }),
            lastReminder: learner.feeReminderAt?.toISOString() ?? null,
        },
        parents: parents.map((p) => ({ name: `${p.firstName} ${p.lastName}`, phone: p.phoneNumber ?? '', email: p.email ?? '' })),
        school: { name: school?.name ?? 'School', bankDetails: school?.bankDetails ?? null, feeNote: school?.feeNote ?? null, logoUrl: school?.logoUrl ?? null },
        totals: { billed: acc.billed, paid: acc.paid, balance: acc.balance, outstanding: acc.outstanding, credit: acc.credit, overdue: acc.overdue, aging: acc.aging },
        invoices: acc.invoices.map((i) => ({ ...i, dueDate: i.dueDate.toISOString(), createdAt: i.createdAt.toISOString() })),
        payments: payments.map((p) => ({ ...p, paidAt: (p.paidAt ?? p.createdAt).toISOString(), createdAt: p.createdAt.toISOString() })),
        lines: statementLines(acc.invoices, payments),
    };
}

export type FeeStatement = NonNullable<Awaited<ReturnType<typeof feeStatement>>>;

export type BillRequest = { year: number; frequency: Frequency; part: number | null; dueDate: Date; grades?: string[] };

/** Works out (and with `create`, makes) the invoices for one billing run. Never bills the same item and period twice. */
export async function billingRun(schoolId: string, req: BillRequest, opts: { create: boolean; userId?: string }) {
    const items = (await prisma.feeItem.findMany({ where: { schoolId, year: req.year, active: true } }))
        .filter((i) => billsIn(i, req.frequency, req.part))
        .filter((i) => !req.grades?.length || req.grades.includes(i.grade));
    const period = periodKey(req.frequency, req.year, req.part);
    const label = periodLabel(req.frequency, req.year, req.part);
    if (!items.length) return { period, label, items: 0, invoices: 0, total: 0, alreadyBilled: 0, exempt: 0, byGrade: [], created: [] as { learnerId: string; amount: number; title: string }[] };

    const grades = [...new Set(items.map((i) => i.grade))];
    const [learners, existing] = await Promise.all([
        prisma.learnerProfile.findMany({
            where: { user: { schoolId, isActive: true, deletedAt: null }, classId: { not: null }, grade: { in: grades } },
            select: { id: true, grade: true, feeDiscountPercent: true },
        }),
        prisma.feeInvoice.findMany({
            where: { schoolId, feeItemId: { in: items.map((i) => i.id) }, period, status: { not: 'VOID' } },
            select: { feeItemId: true, learnerId: true },
        }),
    ]);
    const done = new Set(existing.map((e) => `${e.feeItemId}|${e.learnerId}`));

    const rows: { schoolId: string; learnerId: string; feeItemId: string; period: string; title: string; amount: number; discount: number; dueDate: Date; status: 'PENDING'; createdById?: string }[] = [];
    let alreadyBilled = 0, exempt = 0;
    const byGrade = new Map<string, { grade: string; learners: Set<string>; total: number }>();
    for (const item of items) {
        for (const l of learners.filter((x) => x.grade === item.grade)) {
            if (done.has(`${item.id}|${l.id}`)) { alreadyBilled++; continue; }
            const d = discounted(item.amount, l.feeDiscountPercent);
            if (d.amount <= 0) { exempt++; continue; }
            rows.push({
                schoolId, learnerId: l.id, feeItemId: item.id, period, title: `${item.name}: ${label}`,
                amount: d.amount, discount: d.discount, dueDate: req.dueDate, status: 'PENDING', createdById: opts.userId,
            });
            const g = byGrade.get(item.grade) ?? { grade: item.grade, learners: new Set<string>(), total: 0 };
            g.learners.add(l.id);
            g.total = money(g.total + d.amount);
            byGrade.set(item.grade, g);
        }
    }

    if (opts.create && rows.length) {
        // Created in batches; the duplicate check above runs again inside each batch's transaction.
        for (let i = 0; i < rows.length; i += 500) {
            const batch = rows.slice(i, i + 500);
            await prisma.$transaction(async (tx) => {
                const clash = await tx.feeInvoice.findMany({
                    where: { schoolId, period, status: { not: 'VOID' }, OR: batch.map((r) => ({ feeItemId: r.feeItemId, learnerId: r.learnerId })) },
                    select: { feeItemId: true, learnerId: true },
                });
                const taken = new Set(clash.map((c) => `${c.feeItemId}|${c.learnerId}`));
                const fresh = batch.filter((r) => !taken.has(`${r.feeItemId}|${r.learnerId}`));
                if (fresh.length) await tx.feeInvoice.createMany({ data: fresh });
            });
        }
    }

    return {
        period,
        label,
        items: items.length,
        invoices: rows.length,
        total: money(rows.reduce((s, r) => s + r.amount, 0)),
        alreadyBilled,
        exempt,
        byGrade: [...byGrade.values()]
            .map((g) => ({ grade: g.grade, learners: g.learners.size, total: g.total }))
            .sort((a, b) => (a.grade === 'R' ? 0 : Number(a.grade)) - (b.grade === 'R' ? 0 : Number(b.grade))),
        created: rows.map((r) => ({ learnerId: r.learnerId, amount: r.amount, title: r.title })),
    };
}

const fmt = (n: number) => `R ${n.toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Tells parents what their children owe: one message per parent, listing each child.
 * In-app always; email as well where email sending is set up.
 */
export async function sendFeeReminders(schoolId: string, learnerIds: string[], opts: { note?: string; kind: 'reminder' | 'new-invoices'; newAmounts?: Map<string, number> }) {
    const accounts = (await feeAccounts(schoolId)).filter((a) => learnerIds.includes(a.id));
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { name: true, bankDetails: true } });
    const learners = await prisma.learnerProfile.findMany({ where: { id: { in: accounts.map((a) => a.id) } }, select: { id: true, parentIds: true } });
    const parentsOf = new Map(learners.map((l) => [l.id, l.parentIds]));

    const perParent = new Map<string, typeof accounts>();
    let skippedNoParent = 0, skippedNothingOwed = 0;
    for (const a of accounts) {
        if (opts.kind === 'reminder' && a.outstanding <= 0) { skippedNothingOwed++; continue; }
        const ps = parentsOf.get(a.id) ?? [];
        if (!ps.length) { skippedNoParent++; continue; }
        for (const p of ps) perParent.set(p, [...(perParent.get(p) ?? []), a]);
    }
    if (!perParent.size) return { parents: 0, learners: 0, emailed: 0, skippedNoParent, skippedNothingOwed };

    const parentUsers = await prisma.user.findMany({
        where: { id: { in: [...perParent.keys()] }, schoolId, isActive: true },
        select: { id: true, firstName: true, email: true },
    });
    const link = '/dashboard/parent/billing';
    const notes = parentUsers.map((p) => {
        const kids = perParent.get(p.id)!;
        const lines = kids.map((k) =>
            opts.kind === 'new-invoices'
                ? `${k.firstName}: new fees ${fmt(opts.newAmounts?.get(k.id) ?? 0)}, balance ${fmt(Math.max(0, k.balance))} (pay with reference ${k.reference})`
                : `${k.firstName}: ${fmt(k.outstanding)} outstanding${k.overdue > 0 ? `, ${fmt(k.overdue)} overdue` : ''} (pay with reference ${k.reference})`
        );
        return {
            parent: p,
            title: opts.kind === 'new-invoices' ? 'New school fees' : 'School fees reminder',
            message: [lines.join('. ') + '.', opts.note?.trim()].filter(Boolean).join(' '),
        };
    });

    await createNotifications(
        notes.map((n) => ({ userId: n.parent.id, title: n.title, message: n.message.slice(0, 1000), type: 'BILLING' as const, link }))
    );

    let emailed = 0;
    for (const n of notes) {
        if (!n.parent.email) continue;
        const sent = await sendEmail({
            to: n.parent.email,
            subject: `${n.title}: ${school?.name ?? ''}`.trim(),
            html: `<p>Dear ${escapeHtml(n.parent.firstName)},</p><p>${escapeHtml(n.message)}</p>${school?.bankDetails ? `<p><b>Banking details</b><br>${escapeHtml(school.bankDetails).replace(/\n/g, '<br>')}</p>` : ''}<p><a href="${siteUrl()}${link}">See the full statement</a></p><p>${escapeHtml(school?.name ?? '')}</p>`,
        }).catch(() => ({ sent: false }));
        if (sent.sent) emailed++;
    }

    const reminded = [...new Set([...perParent.values()].flat().map((a) => a.id))];
    if (opts.kind === 'reminder') {
        await prisma.learnerProfile.updateMany({ where: { id: { in: reminded } }, data: { feeReminderAt: new Date() } });
    }
    return { parents: notes.length, learners: reminded.length, emailed, skippedNoParent, skippedNothingOwed };
}

function escapeHtml(s: string) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Next receipt number for the school: R00001, R00002, … */
export async function nextReceiptNo(tx: Pick<typeof prisma, 'payment'>, schoolId: string) {
    const last = await tx.payment.findFirst({
        where: { schoolId, receiptNo: { startsWith: 'R' } },
        orderBy: { createdAt: 'desc' },
        select: { receiptNo: true },
    });
    const n = Number(last?.receiptNo?.slice(1)) || 0;
    return `R${String(n + 1).padStart(5, '0')}`;
}
