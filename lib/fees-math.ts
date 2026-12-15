/**
 * School fee maths, with no database: shared by the fee screens, the parent
 * page and tests. A learner's payments are applied to their oldest invoices
 * first, so "what is paid" never depends on which invoice a payment named.
 */

export const FREQUENCIES = ['MONTHLY', 'TERM', 'YEAR', 'ONCE'] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export const FREQUENCY_LABEL: Record<Frequency, string> = {
    MONTHLY: 'Every month',
    TERM: 'Every term',
    YEAR: 'Once a year',
    ONCE: 'Once-off',
};

export const PAYMENT_METHODS = ['EFT', 'CASH', 'CARD', 'DEBIT_ORDER', 'OTHER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const METHOD_LABEL: Record<string, string> = {
    EFT: 'EFT',
    TRANSFER: 'EFT',
    CASH: 'Cash',
    CARD: 'Card',
    DEBIT_ORDER: 'Debit order',
    PAYFAST: 'PayFast',
    OTHER: 'Other',
};

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const money = (n: number) => Math.round(n * 100) / 100;

export function isFrequency(v: unknown): v is Frequency {
    return typeof v === 'string' && (FREQUENCIES as readonly string[]).includes(v);
}

/** How many times a year an item is billed. */
export function timesPerYear(item: { frequency: string; months?: number[] }): number {
    switch (item.frequency) {
        case 'MONTHLY':
            return item.months && item.months.length ? item.months.length : 12;
        case 'TERM':
            return 4;
        default:
            return 1;
    }
}

export const yearlyTotal = (item: { amount: number; frequency: string; months?: number[] }) => money(item.amount * timesPerYear(item));

/** The period key an invoice bills: "2026-03", "2026-T2", "2026". */
export function periodKey(frequency: Frequency, year: number, part?: number | null): string {
    if (frequency === 'MONTHLY') return `${year}-${String(part).padStart(2, '0')}`;
    if (frequency === 'TERM') return `${year}-T${part}`;
    if (frequency === 'ONCE') return `${year}-ONCE`;
    return String(year);
}

export function periodLabel(frequency: Frequency, year: number, part?: number | null): string {
    if (frequency === 'MONTHLY') return `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][(part ?? 1) - 1]} ${year}`;
    if (frequency === 'TERM') return `Term ${part} ${year}`;
    return String(year);
}

/** Whether an item is billed in this period (a monthly fee may skip December, say). */
export function billsIn(item: { frequency: string; months?: number[] }, frequency: Frequency, part?: number | null): boolean {
    if (item.frequency !== frequency) return false;
    if (frequency === 'MONTHLY') return !item.months?.length || item.months.includes(Number(part));
    return true;
}

/** Amount after a learner's discount (100% = exempt). */
export function discounted(amount: number, discountPercent: number) {
    const pct = Math.min(100, Math.max(0, discountPercent || 0));
    const discount = money((amount * pct) / 100);
    return { amount: money(amount - discount), discount };
}

/**
 * A reference parents can use on an EFT so the school can find the payment:
 * surname, first initial and a short code from the learner record.
 */
export function paymentReference(learner: { id: string; firstName: string; lastName: string }) {
    const surname = learner.lastName.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 12) || 'LEARNER';
    const initial = (learner.firstName.match(/[A-Za-z]/)?.[0] ?? '').toUpperCase();
    const code = learner.id.replace(/[^a-f0-9]/gi, '').slice(0, 5).toUpperCase();
    return `${surname}${initial} ${code}`;
}

export type InvoiceIn = { id: string; amount: number; dueDate: Date | string; createdAt?: Date | string; status: string };
export type PaymentIn = { id: string; amount: number; status: string; paidAt?: Date | string | null; createdAt: Date | string };

export type InvoiceState = 'VOID' | 'PAID' | 'PART_PAID' | 'UNPAID' | 'OVERDUE';
export type AllocatedInvoice<T extends InvoiceIn> = T & { paid: number; outstanding: number; state: InvoiceState; daysOverdue: number };

const time = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : 0);
const DAY = 24 * 60 * 60 * 1000;

/** Applies payments to the oldest invoices first and works out where every invoice stands. */
export function allocate<T extends InvoiceIn>(invoices: T[], payments: PaymentIn[], today = new Date()) {
    const paidTotal = money(payments.filter((p) => p.status === 'COMPLETED').reduce((s, p) => s + p.amount, 0));
    const live = invoices
        .filter((i) => i.status !== 'VOID')
        .sort((a, b) => time(a.dueDate) - time(b.dueDate) || time(a.createdAt) - time(b.createdAt));
    let left = paidTotal;
    const state = new Map<string, { paid: number; outstanding: number }>();
    for (const inv of live) {
        const paid = money(Math.min(inv.amount, Math.max(0, left)));
        left = money(left - paid);
        state.set(inv.id, { paid, outstanding: money(inv.amount - paid) });
    }
    const out: AllocatedInvoice<T>[] = invoices.map((inv) => {
        if (inv.status === 'VOID') return { ...inv, paid: 0, outstanding: 0, state: 'VOID', daysOverdue: 0 };
        const s = state.get(inv.id)!;
        const overdueDays = Math.floor((today.getTime() - time(inv.dueDate)) / DAY);
        const st: InvoiceState =
            s.outstanding <= 0 ? 'PAID' : overdueDays > 0 ? 'OVERDUE' : s.paid > 0 ? 'PART_PAID' : 'UNPAID';
        return { ...inv, ...s, state: st, daysOverdue: st === 'OVERDUE' ? overdueDays : 0 };
    });
    const billed = money(live.reduce((s, i) => s + i.amount, 0));
    const balance = money(billed - paidTotal);
    return {
        invoices: out,
        billed,
        paid: paidTotal,
        balance, // below 0: credit
        credit: balance < 0 ? -balance : 0,
        outstanding: Math.max(0, balance),
        overdue: money(out.filter((i) => i.state === 'OVERDUE').reduce((s, i) => s + i.outstanding, 0)),
        aging: aging(out),
        oldestUnpaidDue: out.filter((i) => i.outstanding > 0).reduce<Date | null>((m, i) => {
            const d = new Date(i.dueDate);
            return !m || d < m ? d : m;
        }, null),
    };
}

export type Aging = { current: number; d30: number; d60: number; d90: number; d90plus: number };

/** Outstanding money by how long it is overdue. */
export function aging(invoices: { outstanding: number; state: InvoiceState; daysOverdue: number }[]): Aging {
    const a: Aging = { current: 0, d30: 0, d60: 0, d90: 0, d90plus: 0 };
    for (const i of invoices) {
        if (i.outstanding <= 0) continue;
        if (i.state !== 'OVERDUE') a.current += i.outstanding;
        else if (i.daysOverdue <= 30) a.d30 += i.outstanding;
        else if (i.daysOverdue <= 60) a.d60 += i.outstanding;
        else if (i.daysOverdue <= 90) a.d90 += i.outstanding;
        else a.d90plus += i.outstanding;
    }
    return { current: money(a.current), d30: money(a.d30), d60: money(a.d60), d90: money(a.d90), d90plus: money(a.d90plus) };
}

/** Statement lines in date order with a running balance. */
export function statementLines(
    invoices: AllocatedInvoice<InvoiceIn & { title: string }>[],
    payments: (PaymentIn & { method: string; reference?: string | null; receiptNo?: string | null })[]
) {
    type Line = { id: string; kind: 'invoice' | 'payment'; date: string; description: string; charge: number; payment: number; balance: number; voided: boolean };
    const lines: Omit<Line, 'balance'>[] = [
        ...invoices.map((i) => ({
            id: i.id,
            kind: 'invoice' as const,
            date: new Date(i.createdAt ?? i.dueDate).toISOString(),
            description: i.title,
            charge: i.status === 'VOID' ? 0 : i.amount,
            payment: 0,
            voided: i.status === 'VOID',
        })),
        ...payments.map((p) => ({
            id: p.id,
            kind: 'payment' as const,
            date: new Date(p.paidAt ?? p.createdAt).toISOString(),
            description: `Payment, ${METHOD_LABEL[p.method] ?? p.method}${p.receiptNo ? ` · receipt ${p.receiptNo}` : ''}${p.reference ? ` · ${p.reference}` : ''}`,
            charge: 0,
            payment: p.status === 'COMPLETED' ? p.amount : 0,
            voided: p.status !== 'COMPLETED',
        })),
    ].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'invoice' ? -1 : 1));
    let running = 0;
    return lines.map((l) => {
        running = money(running + l.charge - l.payment);
        return { ...l, balance: running };
    });
}
