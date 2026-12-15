import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readJson, writeAuditLog } from '@/lib/api-auth';
import { bad, requireFinance } from '@/lib/fees-auth';

/** Copies one year's fee structure to another, optionally with an increase (e.g. 6%). */
export async function POST(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ fromYear?: number; toYear?: number; increasePercent?: number }>(req);
    if (body instanceof NextResponse) return body;

    const fromYear = Number(body.fromYear), toYear = Number(body.toYear);
    if (!Number.isInteger(fromYear) || !Number.isInteger(toYear) || fromYear === toYear) return bad('Choose two different years');
    const pct = Number(body.increasePercent ?? 0);
    if (!Number.isFinite(pct) || pct < -50 || pct > 100) return bad('The increase must be between -50% and 100%');

    const [source, existing] = await Promise.all([
        prisma.feeItem.findMany({ where: { schoolId, year: fromYear, active: true } }),
        prisma.feeItem.findMany({ where: { schoolId, year: toYear }, select: { grade: true, name: true } }),
    ]);
    if (!source.length) return bad(`There are no fees for ${fromYear} to copy`);
    const have = new Set(existing.map((e) => `${e.grade}|${e.name}`));
    const fresh = source.filter((s) => !have.has(`${s.grade}|${s.name}`));

    if (fresh.length) {
        await prisma.feeItem.createMany({
            data: fresh.map((s) => ({
                schoolId,
                year: toYear,
                grade: s.grade,
                name: s.name,
                // Rounded to whole rand: R1 272.00, not R1 271.87.
                amount: Math.max(1, Math.round(s.amount * (1 + pct / 100))),
                frequency: s.frequency,
                months: s.months,
                dueDay: s.dueDay,
            })),
        });
    }
    await writeAuditLog({ schoolId, userId: auth.userId, action: 'COPY_FEE_STRUCTURE', entity: 'FEE_ITEM', entityId: 'bulk', details: { fromYear, toYear, increasePercent: pct, copied: fresh.length } });
    return NextResponse.json({ copied: fresh.length, skipped: source.length - fresh.length });
}
