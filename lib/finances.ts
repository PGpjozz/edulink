/** School finances on the server: the year's money in and out, and recording entries safely. */
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import {
    centsToDecimal, DEFAULT_CATEGORIES, entryNo, feesByMonth, reportLines, saDay, sum, toCents, type FinanceKind,
} from './finance-math';
import { isSlipPath, schoolOfPath, uploadedPath } from './uploads';

/** Cents of school fees received in each month of a year: completed payments, by the day paid. */
export async function feeIncomeByMonth(schoolId: string, year: number): Promise<number[]> {
    // A day wider on each side; feesByMonth then keeps the right South African days.
    const range = { gte: new Date(Date.UTC(year - 1, 11, 31)), lt: new Date(Date.UTC(year + 1, 0, 2)) };
    const payments = await prisma.payment.findMany({
        where: {
            status: 'COMPLETED',
            OR: [{ schoolId }, { invoice: { schoolId } }],
            AND: [{ OR: [{ paidAt: range }, { paidAt: null, createdAt: range }] }],
        },
        select: { amount: true, status: true, paidAt: true, createdAt: true },
    });
    return feesByMonth(payments, year);
}

/** The school's categories. The usual ones are added the first time. */
export async function financeCategories(schoolId: string) {
    const load = () => prisma.financeCategory.findMany({
        where: { schoolId },
        select: { id: true, kind: true, name: true, active: true },
        orderBy: { name: 'asc' },
    });
    const found = await load();
    if (found.length) return found;
    await prisma.financeCategory.createMany({
        data: (['INCOME', 'EXPENSE'] as const).flatMap((kind) => DEFAULT_CATEGORIES[kind].map((name) => ({ schoolId, kind, name }))),
        skipDuplicates: true,
    });
    return load();
}

const dayRange = (year: number) => ({ gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) });

type EntryRow = Prisma.FinanceEntryGetPayload<object>;
const publicEntry = (e: EntryRow, names: Map<string, string>) => ({
    id: e.id, kind: e.kind, no: entryNo(e.kind, e.number), categoryId: e.categoryId, date: e.date.toISOString().slice(0, 10),
    cents: toCents(e.amount), party: e.party, description: e.description, method: e.method, reference: e.reference,
    slipUrl: e.slipUrl, slipName: e.slipName, cancelled: e.status === 'CANCELLED', cancelReason: e.cancelReason,
    cancelledBy: e.cancelledById ? names.get(e.cancelledById) ?? null : null,
    recordedBy: e.createdById ? names.get(e.createdById) ?? null : null, recordedAt: e.createdAt.toISOString(),
});
export type FinanceEntryView = ReturnType<typeof publicEntry>;

/** Everything the School finances page shows for a year, from one read, so its tabs always agree. */
export async function financeYear(schoolId: string, year: number) {
    const categories = await financeCategories(schoolId);
    const [entries, fees, budgets, lastEntries, lastFees, lastBudgets, firstEntry, firstPayment, parties] = await Promise.all([
        prisma.financeEntry.findMany({ where: { schoolId, date: dayRange(year) }, orderBy: [{ date: 'desc' }, { number: 'desc' }] }),
        feeIncomeByMonth(schoolId, year),
        prisma.financeBudget.findMany({ where: { schoolId, year } }),
        prisma.financeEntry.groupBy({ by: ['categoryId'], where: { schoolId, status: 'ACTIVE', date: dayRange(year - 1) }, _sum: { amount: true } }),
        feeIncomeByMonth(schoolId, year - 1),
        prisma.financeBudget.findMany({ where: { schoolId, year: year - 1 } }),
        prisma.financeEntry.aggregate({ where: { schoolId }, _min: { date: true } }),
        prisma.payment.aggregate({ where: { status: 'COMPLETED', OR: [{ schoolId }, { invoice: { schoolId } }] }, _min: { paidAt: true, createdAt: true } }),
        prisma.financeEntry.findMany({ where: { schoolId }, distinct: ['kind', 'party'], select: { kind: true, party: true }, orderBy: { party: 'asc' }, take: 1000 }),
    ]);

    const people = [...new Set(entries.flatMap((e) => [e.createdById, e.cancelledById]).filter((x): x is string => !!x))];
    const users = people.length ? await prisma.user.findMany({ where: { id: { in: people } }, select: { id: true, firstName: true, lastName: true } }) : [];
    const names = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
    const views = entries.map((e) => publicEntry(e, names));

    const thisYear = Number(saDay(new Date()).slice(0, 4));
    const starts = [firstEntry._min.date, firstPayment._min.paidAt, firstPayment._min.createdAt].filter((d): d is Date => !!d).map((d) => d.getUTCFullYear());
    const from = Math.max(2000, Math.min(thisYear, year, ...starts));
    const to = Math.max(thisYear + 1, year);

    const amounts = (rows: { line: string; amount: Prisma.Decimal }[]) => Object.fromEntries(rows.map((b) => [b.line, toCents(b.amount)]));
    return {
        year,
        years: Array.from({ length: to - from + 1 }, (_, i) => to - i),
        today: saDay(new Date()),
        categories,
        entries: views,
        lines: reportLines({ year, categories, entries: views, fees, budgets: amounts(budgets) }),
        lastYear: {
            actual: { ...Object.fromEntries(lastEntries.map((r) => [r.categoryId, toCents(r._sum.amount ?? 0)])), FEES: sum(lastFees) } as Record<string, number>,
            budget: amounts(lastBudgets),
        },
        parties: { INCOME: parties.filter((p) => p.kind === 'INCOME').map((p) => p.party), EXPENSE: parties.filter((p) => p.kind === 'EXPENSE').map((p) => p.party) },
    };
}
export type FinanceYear = Awaited<ReturnType<typeof financeYear>>;

export type NewEntry = {
    kind: FinanceKind; categoryId: string; date: string; cents: number; party: string; method: string;
    description: string | null; reference: string | null; slipUrl: string | null; slipName: string | null; requestKey: string;
};

/** "makro " becomes "Makro" when that supplier is already there, so one supplier is one line in the report. */
export async function sameParty(tx: Pick<typeof prisma, 'financeEntry'>, schoolId: string, kind: FinanceKind, party: string) {
    const known = await tx.financeEntry.findFirst({
        where: { schoolId, kind, party: { equals: party.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } },
        orderBy: { createdAt: 'asc' }, select: { party: true },
    });
    return known?.party ?? party;
}

/**
 * Records an entry. Entries of one school are taken one at a time, so numbers never clash or skip,
 * the same form sent twice records once, and a likely repeat is caught even when two people type it together.
 */
export async function recordEntry(schoolId: string, userId: string, e: NewEntry, allowRepeat: boolean) {
    return prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM schools WHERE id = ${schoolId} FOR NO KEY UPDATE`;
        const sent = await tx.financeEntry.findUnique({ where: { schoolId_requestKey: { schoolId, requestKey: e.requestKey } } });
        if (sent) return { entry: sent, created: false as const };

        const party = await sameParty(tx, schoolId, e.kind, e.party);
        const date = new Date(`${e.date}T00:00:00Z`);
        const amount = centsToDecimal(e.cents);
        if (!allowRepeat) {
            const repeat = await tx.financeEntry.findFirst({ where: { schoolId, kind: e.kind, status: 'ACTIVE', party, amount, date } });
            if (repeat) return { repeat: { no: entryNo(repeat.kind, repeat.number), party } };
        }
        const last = await tx.financeEntry.aggregate({ where: { schoolId, kind: e.kind }, _max: { number: true } });
        const entry = await tx.financeEntry.create({
            data: {
                schoolId, kind: e.kind, number: (last._max.number ?? 0) + 1, categoryId: e.categoryId, date, amount, party, method: e.method,
                description: e.description, reference: e.reference, slipUrl: e.slipUrl, slipName: e.slipName, requestKey: e.requestKey, createdById: userId,
            },
        });
        return { entry, created: true as const };
    });
}

/** A slip must be a file uploaded as a slip for this school. */
export function isOwnSlip(url: string, schoolId: string): boolean {
    const path = uploadedPath(url);
    return !!path && isSlipPath(path) && schoolOfPath(path) === schoolId;
}
