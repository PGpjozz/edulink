import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readJson, writeAuditLog } from '@/lib/api-auth';
import { bad, requireFinance } from '@/lib/fees-auth';
import { centsToDecimal, FEES_LINE, FEES_NAME, parseRand } from '@/lib/finance-math';

/** Save changed budget lines: { year, lines: { [categoryId or FEES]: "12000" or "" } }. An empty amount clears the line. */
export async function PUT(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ year?: unknown; lines?: unknown }>(req);
    if (body instanceof NextResponse) return body;
    const year = Number(body.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return bad('Choose the year');
    const lines = body.lines && typeof body.lines === 'object' && !Array.isArray(body.lines) ? Object.entries(body.lines as Record<string, unknown>) : [];
    if (!lines.length) return bad('Nothing has changed');

    const categories = await prisma.financeCategory.findMany({ where: { schoolId }, select: { id: true, name: true } });
    const nameOf = new Map([[FEES_LINE, FEES_NAME], ...categories.map((c) => [c.id, c.name] as [string, string])]);
    const changes: { line: string; amount: string | null }[] = [];
    for (const [line, value] of lines) {
        const name = nameOf.get(line);
        if (!name) return bad('One of the categories no longer exists. Reload the page.');
        if (value == null || String(value).trim() === '') { changes.push({ line, amount: null }); continue; }
        const amount = parseRand(value);
        if (!amount.ok) return bad(`${name}: ${amount.error}`);
        changes.push({ line, amount: centsToDecimal(amount.cents) });
    }

    const before = await prisma.financeBudget.findMany({ where: { schoolId, year, line: { in: changes.map((c) => c.line) } } });
    const was = new Map(before.map((b) => [b.line, b.amount.toString()]));
    // All lines are saved, or none.
    await prisma.$transaction(changes.map((c) =>
        c.amount == null
            ? prisma.financeBudget.deleteMany({ where: { schoolId, year, line: c.line } })
            : prisma.financeBudget.upsert({
                where: { schoolId_year_line: { schoolId, year, line: c.line } },
                create: { schoolId, year, line: c.line, amount: c.amount },
                update: { amount: c.amount },
            })
    ));
    await writeAuditLog({
        schoolId, userId: auth.userId, action: 'UPDATE_BUDGET', entity: 'FINANCE_BUDGET', entityId: String(year),
        details: { year, changes: changes.map((c) => ({ line: nameOf.get(c.line)!, before: was.get(c.line) ?? null, after: c.amount })) },
    });
    return NextResponse.json({ saved: changes.length });
}
