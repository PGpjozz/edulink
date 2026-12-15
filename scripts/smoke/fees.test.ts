import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allocate, billsIn, discounted, paymentReference, periodKey, statementLines, timesPerYear, yearlyTotal } from '../../lib/fees-math';

const today = new Date('2026-06-15T10:00:00Z');
const inv = (id: string, amount: number, due: string, status = 'PENDING') => ({ id, amount, dueDate: new Date(due), createdAt: new Date(due), status, title: id });
const pay = (id: string, amount: number, at: string, status = 'COMPLETED') => ({ id, amount, status, paidAt: new Date(at), createdAt: new Date(at), method: 'EFT' });

test('payments cover the oldest invoices first', () => {
    const r = allocate(
        [inv('mar', 1000, '2026-03-07'), inv('jan', 1000, '2026-01-07'), inv('feb', 1000, '2026-02-07'), inv('jul', 1000, '2026-07-07')],
        [pay('p1', 1500, '2026-02-10'), pay('p2', 500, '2026-03-01', 'REFUNDED')],
        today
    );
    const by = Object.fromEntries(r.invoices.map((i) => [i.id, i]));
    assert.equal(by.jan.state, 'PAID');
    assert.equal(by.feb.paid, 500);
    assert.equal(by.feb.state, 'OVERDUE');
    assert.equal(by.mar.state, 'OVERDUE');
    assert.equal(by.jul.state, 'UNPAID'); // not due yet
    assert.equal(r.paid, 1500); // the reversed payment does not count
    assert.equal(r.balance, 2500);
    assert.equal(r.overdue, 1500);
    assert.equal(r.aging.current, 1000);
    assert.equal(r.aging.d90plus, 1500); // February (128 days) and March (100 days) are both over 90 days
    assert.equal(r.aging.d30, 0);
});

test('cancelled invoices are ignored and overpayment is credit', () => {
    const r = allocate([inv('a', 800, '2026-01-07'), inv('b', 900, '2026-02-07', 'VOID')], [pay('p', 1000, '2026-01-05')], today);
    assert.equal(r.billed, 800);
    assert.equal(r.balance, -200);
    assert.equal(r.credit, 200);
    assert.equal(r.outstanding, 0);
    assert.equal(r.invoices.find((i) => i.id === 'b')!.state, 'VOID');
});

test('statement keeps a running balance in date order', () => {
    const a = allocate([inv('Jan fees', 1000, '2026-01-07'), inv('Feb fees', 1000, '2026-02-07')], [pay('p', 1200, '2026-01-20')], today);
    const lines = statementLines(a.invoices, [pay('p', 1200, '2026-01-20')]);
    assert.deepEqual(lines.map((l) => l.balance), [1000, -200, 800]);
});

test('billing periods, months and discounts', () => {
    const tuition = { frequency: 'MONTHLY', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], amount: 1200 };
    assert.equal(timesPerYear(tuition), 11);
    assert.equal(yearlyTotal(tuition), 13200);
    assert.equal(timesPerYear({ frequency: 'MONTHLY', months: [] }), 12);
    assert.equal(billsIn(tuition, 'MONTHLY', 12), false);
    assert.equal(billsIn(tuition, 'MONTHLY', 3), true);
    assert.equal(billsIn(tuition, 'TERM', 1), false);
    assert.equal(periodKey('MONTHLY', 2026, 3), '2026-03');
    assert.equal(periodKey('TERM', 2026, 2), '2026-T2');
    assert.equal(periodKey('YEAR', 2026), '2026');
    assert.deepEqual(discounted(1200, 25), { amount: 900, discount: 300 });
    assert.deepEqual(discounted(1200, 100), { amount: 0, discount: 1200 });
    assert.deepEqual(discounted(1200, 0), { amount: 1200, discount: 0 });
});

test('payment reference is readable and stable', () => {
    const ref = paymentReference({ id: '3f9a2c71-0000-4000-8000-000000000000', firstName: 'Thabo', lastName: "Mokoena-O'Neil" });
    assert.equal(ref, 'MOKOENAONEILT 3F9A2');
});
