import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readJson, writeAuditLog } from '@/lib/api-auth';
import { bad, requireFinance } from '@/lib/fees-auth';

/** Why a category name can't be used, or the cleaned name. */
async function checkName(schoolId: string, kind: 'INCOME' | 'EXPENSE', raw: unknown, exceptId?: string): Promise<{ name: string } | { error: string }> {
    const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
    if (!name || name.length > 60) return { error: 'Give the category a name of up to 60 letters' };
    if (kind === 'INCOME' && /^(school |tuition )?fees?( received)?$/i.test(name)) {
        return { error: 'School fees are counted by themselves, from the payments on School fees. A category for them would count the money twice.' };
    }
    const all = await prisma.financeCategory.findMany({ where: { schoolId, kind }, select: { id: true, name: true, active: true } });
    const clash = all.find((c) => c.id !== exceptId && c.name.toLowerCase() === name.toLowerCase());
    if (clash) return { error: clash.active ? `There is already a category called ${clash.name}` : `${clash.name} is already there, but switched off. Switch it on instead.` };
    return { name };
}

/** Add a category: { kind, name }. */
export async function POST(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ kind?: string; name?: unknown }>(req);
    if (body instanceof NextResponse) return body;
    const kind = body.kind === 'INCOME' || body.kind === 'EXPENSE' ? body.kind : null;
    if (!kind) return bad('Choose income or expense');
    const checked = await checkName(schoolId, kind, body.name);
    if ('error' in checked) return bad(checked.error);
    const category = await prisma.financeCategory.create({ data: { schoolId, kind, name: checked.name } });
    await writeAuditLog({ schoolId, userId: auth.userId, action: 'CREATE_FINANCE_CATEGORY', entity: 'FINANCE_CATEGORY', entityId: category.id, details: { kind, name: category.name } });
    return NextResponse.json({ id: category.id });
}

/** Rename a category or switch it on or off: { id, name?, active? }. Past entries stay in it. */
export async function PATCH(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;
    const body = await readJson<{ id?: string; name?: unknown; active?: unknown }>(req);
    if (body instanceof NextResponse) return body;
    const category = typeof body.id === 'string' ? await prisma.financeCategory.findFirst({ where: { id: body.id, schoolId } }) : null;
    if (!category) return bad('Category not found', 404);

    const data: { name?: string; active?: boolean } = {};
    if (body.name !== undefined) {
        const checked = await checkName(schoolId, category.kind, body.name, category.id);
        if ('error' in checked) return bad(checked.error);
        data.name = checked.name;
    }
    if (typeof body.active === 'boolean') data.active = body.active;
    await prisma.financeCategory.update({ where: { id: category.id }, data });
    await writeAuditLog({
        schoolId, userId: auth.userId, action: 'UPDATE_FINANCE_CATEGORY', entity: 'FINANCE_CATEGORY', entityId: category.id,
        details: { before: { name: category.name, active: category.active }, changes: data },
    });
    return NextResponse.json({ ok: true });
}
