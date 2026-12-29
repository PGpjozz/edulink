import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, centsToDecimal, DEFAULT_CATEGORIES, feesByMonth, isDay, monthTotals, parseRand, reportLines, saDay, sum, toCents } from '../../lib/finance-math';
import { financeSheets, supplierTotals } from '../../lib/finance-export';
import { buildExcel } from '../../lib/excel';
import { parseAmount } from '../../lib/fees-auth';
import { blobPath, checkFileLink, fileUrlFor, isSlipPath } from '../../lib/uploads';
import type { FinanceYear } from '../../lib/finances';

const cents = (v: unknown) => { const r = parseRand(v); return r.ok ? r.cents : r.error; };

test('typed amounts are read exactly, the way South Africans write them', () => {
    const good: [unknown, number][] = [
        ['1250', 125000], ['1250.5', 125050], ['1250,50', 125050], ['1 250,50', 125050], ['R1 250.50', 125050], ['R 1,250.50', 125050], ['1.250,50', 125050],
        ['1\u00a0250\u00a0000,00', 125000000], ['1,250,000', 125000000], ['0.01', 1], ['0,10', 10], ['1.15', 115], ['4.35', 435], ['1005.55', 100555], [99.9, 9990], ['0', 0],
    ];
    for (const [typed, expected] of good) assert.equal(cents(typed), expected, String(typed));
});

test('an amount that could mean two things is refused, never guessed', () => {
    for (const typed of ['1,250', '1.250', '12 50', '1 2 3', '10.505', '1250,505', '1,25,000', '1,250,50', '-50', '5e3', 'abc', '12abc', '1..5', '.', '1.', '', null, undefined, '999999999999'])
        assert.equal(typeof cents(typed), 'string', String(typed));
});

test('a fee payment typed as 1,250 is refused instead of saved as R1,25', () => {
    assert.equal(parseAmount('1,250'), null);
    assert.equal(parseAmount('1 250,50'), 1250.5);
    assert.equal(parseAmount(1234.5), 1234.5);
    assert.equal(parseAmount('0'), null);
    assert.equal(parseAmount('1000001'), null);
});

test('cents survive the trip to the database and back', () => {
    for (let c = 0; c <= 200_000; c++) assert.equal(toCents(centsToDecimal(c)), c);
    for (const c of [9_999_999_999, 10_000_000_000, 1_234_567_891]) assert.equal(toCents(centsToDecimal(c)), c);
    assert.equal(centsToDecimal(5), '0.05');
    assert.equal(centsToDecimal(-1250), '-12.50');
});

test('only real calendar days are accepted', () => {
    assert.equal(isDay('2028-02-29'), true);
    for (const d of ['2026-02-29', '2026-02-30', '2026-13-01', '2026-1-1', '', null]) assert.equal(isDay(d), false, String(d));
});

test('fee payments count in the South African month and year they were paid', () => {
    const at = (s: string) => new Date(s);
    const months = feesByMonth([
        { amount: 0.1, status: 'COMPLETED', paidAt: at('2026-03-05T10:00:00Z'), createdAt: at('2026-04-01T10:00:00Z') },
        { amount: 0.2, status: 'COMPLETED', paidAt: at('2026-03-06T10:00:00Z'), createdAt: at('2026-04-01T10:00:00Z') },
        { amount: 500, status: 'REFUNDED', paidAt: at('2026-03-06T10:00:00Z'), createdAt: at('2026-03-06T10:00:00Z') },
        // Online payments have no paid date. 23:30 UTC on 31 March is already 1 April in South Africa.
        { amount: 100, status: 'COMPLETED', paidAt: null, createdAt: at('2026-03-31T23:30:00Z') },
        { amount: 70, status: 'COMPLETED', paidAt: null, createdAt: at('2025-12-31T22:30:00Z') },
        { amount: 9, status: 'COMPLETED', paidAt: null, createdAt: at('2026-12-31T22:30:00Z') },
    ], 2026);
    assert.deepEqual(months, [7000, 0, 30, 10000, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert.equal(saDay(at('2026-12-31T22:00:00Z')), '2027-01-01');
});

const categories = [
    { id: 'don', kind: 'INCOME' as const, name: 'Donations', active: true },
    { id: 'rep', kind: 'EXPENSE' as const, name: 'Repairs', active: true },
    { id: 'ele', kind: 'EXPENSE' as const, name: 'Electricity', active: false },
    { id: 'emp', kind: 'EXPENSE' as const, name: 'Never used', active: true },
];
const entry = (categoryId: string, date: string, c: number, cancelled = false) => ({ categoryId, date, cents: c, cancelled });
const lines = reportLines({
    year: 2026, categories, fees: [100000, 0, 50000, 0, 0, 0, 0, 0, 0, 0, 0, 25000], budgets: { FEES: 200000, rep: 10000, ele: 30000 },
    entries: [
        entry('don', '2026-02-14', 1010), entry('rep', '2026-01-31', 7005), entry('rep', '2026-03-01', 7005), entry('ele', '2026-03-31', 12345),
        entry('rep', '2026-03-02', 999999, true), entry('rep', '2025-12-31', 5), entry('ele', '2027-01-01', 5),
    ],
});

test('the year report: totals, budget left and overspending', () => {
    const r = buildReport(lines, null);
    assert.deepEqual(r.income.rows.map((x) => [x.key, x.toDate, x.left]), [['FEES', 175000, 25000], ['don', 1010, null]]);
    assert.deepEqual(r.expense.rows.map((x) => [x.key, x.toDate, x.left, x.percent]), [['rep', 14010, -4010, 140.1], ['ele', 12345, 17655, 41.2]]);
    assert.equal(r.income.total.toDate, 176010);
    assert.equal(r.expense.total.toDate, 26355); // the cancelled entry and other years are left out
    assert.equal(r.expense.total.left, 40000 - 26355);
    assert.equal(r.net.toDate, 176010 - 26355);
    assert.equal(r.net.month, null);
});

test('a month report shows the month and the year up to it, not later money', () => {
    const r = buildReport(lines, 2);
    assert.deepEqual(r.income.rows.map((x) => [x.key, x.month, x.toDate]), [['FEES', 0, 100000], ['don', 1010, 1010]]);
    assert.deepEqual(r.expense.rows.map((x) => [x.key, x.month, x.toDate]), [['rep', 0, 7005], ['ele', 0, 0]]);
    assert.equal(r.net.month, 1010);
    assert.equal(r.net.toDate, 101010 - 7005);
});

test('no budget set means no budget figures, not zero', () => {
    const r = buildReport(reportLines({ year: 2026, categories, entries: [], fees: Array(12).fill(0), budgets: {} }), null);
    assert.equal(r.expense.total.budget, null);
    assert.equal(r.expense.total.left, null);
    assert.equal(r.net.budget, null);
});

test('thousands of awkward amounts add up to the cent, however they are grouped', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const many = Array.from({ length: 5000 }, () => entry(categories[Math.floor(rnd() * 4)].id, `2026-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`, 1 + Math.floor(rnd() * 9_999_999), rnd() < 0.05));
    const ls = reportLines({ year: 2026, categories, entries: many, fees: Array(12).fill(33), budgets: {} });
    const inn = many.filter((e) => !e.cancelled && e.categoryId === 'don').reduce((s, e) => s + BigInt(e.cents), BigInt(33 * 12));
    const out = many.filter((e) => !e.cancelled && e.categoryId !== 'don').reduce((s, e) => s + BigInt(e.cents), BigInt(0));
    const r = buildReport(ls, null), m = monthTotals(ls);
    assert.equal(BigInt(r.income.total.toDate), inn);
    assert.equal(BigInt(r.expense.total.toDate), out);
    assert.equal(sum(m.map((x) => x.in)), r.income.total.toDate);
    assert.equal(sum(m.map((x) => x.net)), r.net.toDate);
    for (let i = 1; i <= 12; i++) assert.equal(buildReport(ls, i).net.month, m[i - 1].net);
    assert.equal(buildReport(ls, 12).net.toDate, r.net.toDate);
});

const year = (): FinanceYear => {
    const base = { description: null, method: 'EFT', reference: null, slipUrl: null, slipName: null, cancelReason: null, cancelledBy: null, recordedBy: 'A', recordedAt: '2026-01-01T00:00:00Z' };
    const entries = [
        { ...base, id: '1', kind: 'EXPENSE' as const, no: 'E00001', categoryId: 'rep', date: '2026-01-31', cents: 7005, party: 'Makro', cancelled: false },
        { ...base, id: '2', kind: 'EXPENSE' as const, no: 'E00002', categoryId: 'ele', date: '2026-03-31', cents: 12345, party: 'MAKRO', cancelled: false },
        { ...base, id: '3', kind: 'EXPENSE' as const, no: 'E00003', categoryId: 'rep', date: '2026-03-31', cents: 999, party: 'Makro', cancelled: true, cancelReason: 'Twice' },
        { ...base, id: '4', kind: 'INCOME' as const, no: 'I00001', categoryId: 'don', date: '2026-02-14', cents: 1010, party: 'Old boys', cancelled: false },
    ];
    return {
        year: 2026, years: [2026], today: '2026-12-29', categories, entries, lastYear: { actual: {}, budget: {} }, parties: { INCOME: [], EXPENSE: [] },
        lines: reportLines({ year: 2026, categories, entries, fees: Array(12).fill(100), budgets: {} }),
    };
};

test('suppliers are one line however the name is written, without cancelled payments', () => {
    assert.deepEqual(supplierTotals(year().entries, null), [{ name: 'Makro', cents: 19350, count: 2 }]);
    assert.deepEqual(supplierTotals(year().entries, 3), [{ name: 'MAKRO', cents: 12345, count: 1 }]);
});

test('the Excel file holds real numbers that agree with each other', async () => {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildExcel({ sheets: financeSheets(year(), null) }));
    assert.deepEqual(wb.worksheets.map((w) => w.name), ['Report', 'By month', 'Expenses', 'Other income', 'Suppliers', 'Cancelled']);
    const find = (sheet: string, label: string) => {
        let row: unknown[] = [];
        wb.getWorksheet(sheet)!.eachRow((x) => { if ((x.values as unknown[]).includes(label)) row = x.values as unknown[]; });
        return row;
    };
    assert.equal(find('Report', 'Total money out')[3], 193.5);
    assert.equal(find('By month', 'Total money out')[15], 193.5);
    assert.equal(find('Expenses', 'Total')[8], 193.5);
    assert.equal(find('Report', 'Total money in')[3], 22.1);
    assert.equal(find('Other income', 'Total')[8], 10.1);
    assert.equal(find('Cancelled', 'E00003')[8], 9.99);
    const total = wb.getWorksheet('Expenses')!.getColumn(8);
    let format = '';
    total.eachCell((c) => { if (c.value === 193.5) format = c.numFmt; });
    assert.equal(format, '#,##0.00');
});

test('slips are kept apart from files other people can attach or open', () => {
    const path = blobPath('school-a', 'slip', 'Slip.jpg', 'abc-123');
    assert.equal(isSlipPath(path), true);
    assert.equal(isSlipPath(blobPath('school-a', 'resource', 'Slip.jpg', 'abc-123')), false);
    assert.equal(checkFileLink(fileUrlFor(path), 'school-a').ok, false);
});

test('the usual categories have no school fees line, which would count fees twice', () => {
    for (const name of DEFAULT_CATEGORIES.INCOME) assert.equal(/\bfees\b/i.test(name), false);
});
