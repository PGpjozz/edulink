import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readJson, writeAuditLog } from '@/lib/api-auth';
import { bad, requireFinance } from '@/lib/fees-auth';
import { PAYMENT_METHODS } from '@/lib/fees-math';
import { entryNo, isDay, parseRand, saDay } from '@/lib/finance-math';
import { isOwnSlip, recordEntry, sameParty } from '@/lib/finances';

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) || null : null);

/** Record money spent, or received other than school fees. Answers 409 with `repeat` when it looks already recorded. */
export async function POST(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<Record<string, unknown>>(req);
    if (body instanceof NextResponse) return body;

    const kind = body.kind === 'INCOME' || body.kind === 'EXPENSE' ? body.kind : null;
    if (!kind) return bad('Choose income or expense');
    const amount = parseRand(body.amount);
    if (!amount.ok) return bad(amount.error);
    if (amount.cents === 0) return bad('Enter an amount above R0');
    if (!isDay(body.date) || body.date < '2000-01-01') return bad(kind === 'EXPENSE' ? 'Choose the date it was paid' : 'Choose the date it was received');
    if (body.date > saDay(new Date())) return bad('The date cannot be in the future. Record it once the money has moved.');
    const category = typeof body.categoryId === 'string' ? await prisma.financeCategory.findFirst({ where: { id: body.categoryId, schoolId, kind, active: true } }) : null;
    if (!category) return bad('Choose a category');
    const party = text(body.party, 120);
    if (!party) return bad(kind === 'EXPENSE' ? 'Say who was paid' : 'Say who the money came from');
    const method = (PAYMENT_METHODS as readonly string[]).includes(String(body.method)) ? String(body.method) : null;
    if (!method) return bad('Choose how it was paid');
    const slipUrl = text(body.slipUrl, 2000);
    if (slipUrl && !isOwnSlip(slipUrl, schoolId)) return bad('Upload the slip again');
    const requestKey = text(body.requestKey, 64);
    if (!requestKey) return bad('Reload the page and try again');

    const result = await recordEntry(schoolId, auth.userId, {
        kind, categoryId: category.id, date: body.date, cents: amount.cents, party, method,
        description: text(body.description, 300), reference: text(body.reference, 100), slipUrl, slipName: slipUrl ? text(body.slipName, 120) : null, requestKey,
    }, body.allowRepeat === true);

    if ('repeat' in result) {
        return NextResponse.json({ error: `${result.repeat!.no} already has the same amount, date and name (${result.repeat!.party}).`, repeat: result.repeat }, { status: 409 });
    }
    const no = entryNo(kind, result.entry.number);
    if (result.created) {
        await writeAuditLog({
            schoolId, userId: auth.userId, action: kind === 'EXPENSE' ? 'RECORD_EXPENSE' : 'RECORD_INCOME', entity: 'FINANCE_ENTRY', entityId: result.entry.id,
            details: { no, amount: amount.cents / 100, date: body.date, category: category.name, party: result.entry.party },
        });
    }
    return NextResponse.json({ id: result.entry.id, no });
}

/**
 * { id, cancel: true, reason } cancels an entry: it stays in the list, crossed out, and stops counting.
 * { id, ...details } changes what describes it. The amount and date cannot change: cancel and record again.
 */
export async function PATCH(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<Record<string, unknown>>(req);
    if (body instanceof NextResponse) return body;
    const entry = typeof body.id === 'string' ? await prisma.financeEntry.findFirst({ where: { id: body.id, schoolId }, include: { category: true } }) : null;
    if (!entry) return bad('Entry not found', 404);
    const no = entryNo(entry.kind, entry.number);

    if (body.cancel === true) {
        const reason = text(body.reason, 300);
        if (!reason) return bad('Say why it is cancelled');
        const done = await prisma.financeEntry.updateMany({
            where: { id: entry.id, status: 'ACTIVE' },
            data: { status: 'CANCELLED', cancelReason: reason, cancelledAt: new Date(), cancelledById: auth.userId },
        });
        if (!done.count) return bad('This entry is already cancelled', 409);
        await writeAuditLog({
            schoolId, userId: auth.userId, action: entry.kind === 'EXPENSE' ? 'CANCEL_EXPENSE' : 'CANCEL_INCOME', entity: 'FINANCE_ENTRY', entityId: entry.id,
            details: { no, amount: Number(entry.amount), party: entry.party, reason },
        });
        return NextResponse.json({ ok: true });
    }

    if (entry.status !== 'ACTIVE') return bad('A cancelled entry cannot be changed', 409);
    if (body.amount !== undefined || body.date !== undefined) return bad('To change the amount or date, cancel this entry and record it again');
    const party = text(body.party, 120);
    if (!party) return bad(entry.kind === 'EXPENSE' ? 'Say who was paid' : 'Say who the money came from');
    const category = typeof body.categoryId === 'string'
        ? await prisma.financeCategory.findFirst({ where: { id: body.categoryId, schoolId, kind: entry.kind, OR: [{ active: true }, { id: entry.categoryId }] } })
        : null;
    if (!category) return bad('Choose a category');
    if (!(PAYMENT_METHODS as readonly string[]).includes(String(body.method))) return bad('Choose how it was paid');
    const slipUrl = text(body.slipUrl, 2000);
    if (slipUrl && slipUrl !== entry.slipUrl && !isOwnSlip(slipUrl, schoolId)) return bad('Upload the slip again');

    const data = {
        // Fixing only the capitals of the name is a real change, so it is not matched back to the old spelling.
        party: party.toLowerCase() === entry.party.toLowerCase() ? party : await sameParty(prisma, schoolId, entry.kind, party),
        categoryId: category.id, method: String(body.method), description: text(body.description, 300),
        reference: text(body.reference, 100), slipUrl, slipName: slipUrl ? text(body.slipName, 120) : null,
    };
    const done = await prisma.financeEntry.updateMany({ where: { id: entry.id, status: 'ACTIVE' }, data });
    if (!done.count) return bad('This entry has been cancelled', 409);
    const describe = (e: Omit<typeof data, 'categoryId'>, name: string) => ({ party: e.party, category: name, method: e.method, description: e.description, reference: e.reference, slip: !!e.slipUrl });
    await writeAuditLog({
        schoolId, userId: auth.userId, action: entry.kind === 'EXPENSE' ? 'UPDATE_EXPENSE' : 'UPDATE_INCOME', entity: 'FINANCE_ENTRY', entityId: entry.id,
        details: { no, before: describe(entry, entry.category.name), after: describe(data, category.name) },
    });
    return NextResponse.json({ ok: true });
}
