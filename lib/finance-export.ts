import type { FinanceYear } from './finances';
import type { ExcelColumn, ExcelSheet } from './excel';
import { buildReport, monthTotals, sum, type ReportRow } from './finance-math';
import { METHOD_LABEL, MONTHS } from './fees-math';

const text = (header: string): ExcelColumn => ({ header, type: 'text' });
const rand = (header: string): ExcelColumn => ({ header, type: 'money', width: 16 });
const r = (c: number | null) => (c == null ? null : c / 100);

/** What each supplier was paid in the period, biggest first. Spelling differences in capitals are one supplier. */
export function supplierTotals(entries: FinanceYear['entries'], month: number | null) {
    const by = new Map<string, { name: string; cents: number; count: number }>();
    for (const e of entries) {
        if (e.kind !== 'EXPENSE' || e.cancelled || (month && Number(e.date.slice(5, 7)) !== month)) continue;
        const key = e.party.toLowerCase();
        const s = by.get(key) ?? { name: e.party, cents: 0, count: 0 };
        s.cents += e.cents;
        s.count++;
        by.set(key, s);
    }
    return [...by.values()].sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
}

/** The Excel workbook for the school's accountant: the report, every month, every entry and what was cancelled. */
export function financeSheets(data: FinanceYear, month: number | null): ExcelSheet[] {
    const report = buildReport(data.lines, month);
    const period = month ? `${MONTHS[month - 1]} ${data.year}` : String(data.year);
    const nameOf = new Map(data.categories.map((c) => [c.id, c.name]));
    const inPeriod = data.entries.filter((e) => !month || Number(e.date.slice(5, 7)) === month).sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no));

    const line = (section: string, x: ReportRow) => [section, x.name, ...(month ? [r(x.month)] : []), r(x.toDate), r(x.budget), r(x.left), x.percent];
    const entryRows = (list: typeof inPeriod) => list.map((e) => [e.date, e.no, e.party, e.description ?? '', nameOf.get(e.categoryId) ?? '', METHOD_LABEL[e.method] ?? e.method, e.reference ?? '', r(e.cents), e.slipUrl ? 'Yes' : 'No', e.recordedBy ?? '']);
    const entryColumns = (party: string): ExcelColumn[] => [{ header: 'Date', type: 'date' }, text('No.'), text(party), text('What for'), text('Category'), text('Paid by'), text('Reference'), rand('Amount (R)'), text('Slip'), text('Recorded by')];
    const entries = (kind: 'INCOME' | 'EXPENSE', name: string, party: string): ExcelSheet => {
        const list = inPeriod.filter((e) => e.kind === kind && !e.cancelled);
        return { name, title: `${name}: ${period}`, columns: entryColumns(party), rows: [...entryRows(list), [null, '', 'Total', '', '', '', '', r(sum(list.map((e) => e.cents))), '', '']] };
    };
    const cancelled = inPeriod.filter((e) => e.cancelled);
    const months = monthTotals(data.lines);
    const used = data.lines.filter((l) => l.months.some((c) => c !== 0) || l.budget != null);

    return [
        {
            name: 'Report', title: `Money in and money out: ${month ? `${period}, and January to ${MONTHS[month - 1]}` : period}`,
            columns: [text(''), text('Category'), ...(month ? [rand(`${period} (R)`)] : []), rand(month ? 'Year to date (R)' : 'Actual (R)'), rand(`Budget ${data.year} (R)`), rand('Budget less actual (R)'), { header: '% of budget', type: 'percent' }],
            rows: [
                ...report.income.rows.map((x) => line('Money in', x)), line('', report.income.total),
                ...report.expense.rows.map((x) => line('Money out', x)), line('', report.expense.total),
                ['', 'Money in less money out', ...(month ? [r(report.net.month)] : []), r(report.net.toDate), r(report.net.budget), null, null],
            ],
        },
        {
            name: 'By month', title: `Every month of ${data.year}`,
            columns: [text(''), text('Category'), ...MONTHS.map((m) => rand(m)), rand('Total')].map((c) => (c.type === 'money' ? { ...c, width: 13 } : c)),
            rows: [
                ...used.filter((l) => l.kind === 'INCOME').map((l) => ['Money in', l.name, ...l.months.map(r), r(sum(l.months))]),
                ['', 'Total money in', ...months.map((m) => r(m.in)), r(sum(months.map((m) => m.in)))],
                ...used.filter((l) => l.kind === 'EXPENSE').map((l) => ['Money out', l.name, ...l.months.map(r), r(sum(l.months))]),
                ['', 'Total money out', ...months.map((m) => r(m.out)), r(sum(months.map((m) => m.out)))],
                ['', 'Money in less money out', ...months.map((m) => r(m.net)), r(sum(months.map((m) => m.net)))],
            ],
        },
        entries('EXPENSE', 'Expenses', 'Paid to'),
        entries('INCOME', 'Other income', 'Received from'),
        { name: 'Suppliers', title: `Paid to each supplier: ${period}`, columns: [text('Supplier'), { header: 'Payments', type: 'number' }, rand('Total (R)')], rows: supplierTotals(data.entries, month).map((s) => [s.name, s.count, r(s.cents)]) },
        ...(cancelled.length ? [{
            name: 'Cancelled', title: `Cancelled entries, not counted anywhere: ${period}`,
            columns: [...entryColumns('Paid to or received from'), text('Why cancelled'), text('Cancelled by')],
            rows: entryRows(cancelled).map((row, i) => [...row, cancelled[i].cancelReason ?? '', cancelled[i].cancelledBy ?? '']),
        }] : []),
    ];
}
