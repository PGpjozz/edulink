import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readJson, writeAuditLog } from '@/lib/api-auth';
import { bad, parseAmount, requireFinance } from '@/lib/fees-auth';
import { isFrequency } from '@/lib/fees-math';

const cleanMonths = (v: unknown) =>
    Array.isArray(v) ? [...new Set(v.map(Number).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].sort((a, b) => a - b) : [];
const cleanDay = (v: unknown) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 1 && n <= 28 ? n : 7;
};
const thisYear = () => new Date().getFullYear();

/** The fee structure for a year: every item per grade, with learner counts. */
export async function GET(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const y = Number(new URL(req.url).searchParams.get('year'));
    const year = Number.isInteger(y) && y > 2000 && y < 2200 ? y : thisYear();

    const [items, years, classes, learnerCounts, invoiceCounts] = await Promise.all([
        prisma.feeItem.findMany({ where: { schoolId, year }, orderBy: [{ grade: 'asc' }, { name: 'asc' }] }),
        prisma.feeItem.findMany({ where: { schoolId }, distinct: ['year'], select: { year: true } }),
        prisma.class.findMany({ where: { schoolId }, select: { grade: true } }),
        prisma.learnerProfile.groupBy({
            by: ['grade'],
            where: { user: { schoolId, isActive: true, deletedAt: null }, classId: { not: null } },
            _count: { _all: true },
        }),
        prisma.feeInvoice.groupBy({ by: ['feeItemId'], where: { schoolId, feeItem: { year } }, _count: { _all: true } }),
    ]);
    const invoicesFor = new Map(invoiceCounts.map((r) => [r.feeItemId, r._count._all]));

    return NextResponse.json({
        year,
        years: [...new Set([thisYear(), thisYear() + 1, year, ...years.map((r) => r.year)])].sort((a, b) => b - a),
        grades: [...new Set(classes.map((c) => c.grade))].sort((a, b) => (a === 'R' ? 0 : Number(a)) - (b === 'R' ? 0 : Number(b))),
        learnersByGrade: Object.fromEntries(learnerCounts.map((r) => [r.grade, r._count._all])),
        items: items.map((i) => ({ ...i, invoices: invoicesFor.get(i.id) ?? 0 })),
    });
}

/** Add a fee to one or more grades. */
export async function POST(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ year?: number; grades?: string[]; name?: string; amount?: unknown; frequency?: string; months?: unknown; dueDay?: unknown }>(req);
    if (body instanceof NextResponse) return body;

    const year = Number(body.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2200) return bad('Choose the year');
    const name = body.name?.trim();
    if (!name || name.length > 80) return bad('Give the fee a name, like Tuition or Sport levy');
    const amount = parseAmount(body.amount);
    if (amount == null) return bad('Enter an amount above R0');
    if (!isFrequency(body.frequency)) return bad('Choose how often it is billed');
    const grades = [...new Set((body.grades ?? []).map(String))];
    if (!grades.length) return bad('Choose at least one grade');
    const known = new Set((await prisma.class.findMany({ where: { schoolId }, select: { grade: true } })).map((c) => c.grade));
    if (grades.some((g) => !known.has(g))) return bad('One of the grades has no classes');

    const clash = await prisma.feeItem.findMany({ where: { schoolId, year, name, grade: { in: grades }, active: true }, select: { grade: true } });
    if (clash.length) return bad(`Grade ${clash.map((c) => c.grade).join(', ')} already has "${name}" for ${year}. Edit that one instead.`, 409);

    const months = body.frequency === 'MONTHLY' ? cleanMonths(body.months) : [];
    await prisma.feeItem.createMany({
        data: grades.map((grade) => ({ schoolId, year, grade, name, amount, frequency: body.frequency as string, months, dueDay: cleanDay(body.dueDay) })),
    });
    await writeAuditLog({ schoolId, userId: auth.userId, action: 'CREATE_FEE_ITEM', entity: 'FEE_ITEM', entityId: 'bulk', details: { year, grades, name, amount, frequency: body.frequency } });
    return NextResponse.json({ created: grades.length });
}

/** Change a fee. Invoices already made keep their amounts. */
export async function PATCH(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ id?: string; name?: string; amount?: unknown; frequency?: string; months?: unknown; dueDay?: unknown; active?: boolean }>(req);
    if (body instanceof NextResponse) return body;
    const item = body.id ? await prisma.feeItem.findFirst({ where: { id: body.id, schoolId } }) : null;
    if (!item) return bad('Fee not found', 404);

    const data: Record<string, unknown> = {};
    if (body.name !== undefined) {
        const name = body.name.trim();
        if (!name || name.length > 80) return bad('Give the fee a name');
        data.name = name;
    }
    if (body.amount !== undefined) {
        const amount = parseAmount(body.amount);
        if (amount == null) return bad('Enter an amount above R0');
        data.amount = amount;
    }
    if (body.frequency !== undefined) {
        if (!isFrequency(body.frequency)) return bad('Choose how often it is billed');
        data.frequency = body.frequency;
    }
    const frequency = (data.frequency as string | undefined) ?? item.frequency;
    if (body.months !== undefined || data.frequency) data.months = frequency === 'MONTHLY' ? cleanMonths(body.months ?? item.months) : [];
    if (body.dueDay !== undefined) data.dueDay = cleanDay(body.dueDay);
    if (typeof body.active === 'boolean') data.active = body.active;

    const updated = await prisma.feeItem.update({ where: { id: item.id }, data });
    await writeAuditLog({ schoolId, userId: auth.userId, action: 'UPDATE_FEE_ITEM', entity: 'FEE_ITEM', entityId: item.id, details: { before: { name: item.name, amount: item.amount, frequency: item.frequency }, changes: data } as never });
    return NextResponse.json(updated);
}

/** Remove a fee. One that has been billed is switched off instead, so its invoices keep their link. */
export async function DELETE(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ id?: string }>(req);
    if (body instanceof NextResponse) return body;
    const item = body.id ? await prisma.feeItem.findFirst({ where: { id: body.id, schoolId }, include: { _count: { select: { invoices: true } } } }) : null;
    if (!item) return bad('Fee not found', 404);

    if (item._count.invoices > 0) {
        await prisma.feeItem.update({ where: { id: item.id }, data: { active: false } });
        await writeAuditLog({ schoolId, userId: auth.userId, action: 'DEACTIVATE_FEE_ITEM', entity: 'FEE_ITEM', entityId: item.id, details: { name: item.name, grade: item.grade, year: item.year } });
        return NextResponse.json({ deactivated: true });
    }
    await prisma.feeItem.delete({ where: { id: item.id } });
    await writeAuditLog({ schoolId, userId: auth.userId, action: 'DELETE_FEE_ITEM', entity: 'FEE_ITEM', entityId: item.id, details: { name: item.name, grade: item.grade, year: item.year } });
    return NextResponse.json({ deleted: true });
}
