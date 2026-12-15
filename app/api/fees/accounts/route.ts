import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/fees-auth';
import { feeAccounts } from '@/lib/fees';
import { money } from '@/lib/fees-math';

/** Every learner's fee account, with school totals and money collected per month this year. */
export async function GET() {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    try {
        const now = new Date();
        const yearStart = new Date(Date.UTC(now.getFullYear(), 0, 1));
        const [accounts, payments, invoices, school] = await Promise.all([
            feeAccounts(schoolId, now),
            prisma.payment.findMany({
                where: { status: 'COMPLETED', OR: [{ schoolId }, { invoice: { schoolId } }], AND: [{ OR: [{ paidAt: { gte: yearStart } }, { paidAt: null, createdAt: { gte: yearStart } }] }] },
                select: { amount: true, paidAt: true, createdAt: true },
            }),
            prisma.feeInvoice.findMany({ where: { schoolId, status: { not: 'VOID' }, dueDate: { gte: yearStart } }, select: { amount: true, dueDate: true } }),
            prisma.school.findUnique({ where: { id: schoolId }, select: { bankDetails: true, feeNote: true } }),
        ]);

        const months = Array.from({ length: now.getMonth() + 1 }, (_, m) => ({ month: m + 1, billed: 0, collected: 0 }));
        for (const p of payments) {
            const d = p.paidAt ?? p.createdAt;
            if (d.getFullYear() === now.getFullYear() && months[d.getMonth()]) months[d.getMonth()].collected = money(months[d.getMonth()].collected + p.amount);
        }
        for (const i of invoices) {
            if (i.dueDate.getFullYear() === now.getFullYear() && months[i.dueDate.getMonth()]) months[i.dueDate.getMonth()].billed = money(months[i.dueDate.getMonth()].billed + i.amount);
        }
        const sum = (f: (a: (typeof accounts)[number]) => number) => money(accounts.reduce((s, a) => s + f(a), 0));
        const billedThisYear = sum((a) => a.billedThisYear);
        const collectedThisYear = money(payments.reduce((s, p) => s + p.amount, 0));

        return NextResponse.json({
            accounts,
            totals: {
                learners: accounts.length,
                owing: accounts.filter((a) => a.outstanding > 0).length,
                outstanding: sum((a) => a.outstanding),
                overdue: sum((a) => a.overdue),
                credit: sum((a) => a.credit),
                fromEarlierYears: sum((a) => a.fromEarlierYears),
                billedThisYear,
                collectedThisYear,
                collectionRate: billedThisYear > 0 ? Math.round((collectedThisYear / billedThisYear) * 1000) / 10 : null,
                aging: {
                    current: sum((a) => a.aging.current),
                    d30: sum((a) => a.aging.d30),
                    d60: sum((a) => a.aging.d60),
                    d90: sum((a) => a.aging.d90),
                    d90plus: sum((a) => a.aging.d90plus),
                },
            },
            months,
            settings: { bankDetails: school?.bankDetails ?? '', feeNote: school?.feeNote ?? '' },
        });
    } catch (error) {
        console.error('Error loading fee accounts:', error);
        return NextResponse.json({ error: 'Could not load the fee accounts' }, { status: 500 });
    }
}
