import { prisma } from '@/lib/prisma';
import { createTemplate, listTemplates } from './graph';
import { countParams, RECOMMENDED_TEMPLATES } from './rules';

/** Copies the school's templates from Meta (status, text), keeping the purposes the school chose. */
export async function syncTemplates(schoolId: string, wabaId: string, token: string) {
    const remote = await listTemplates(wabaId, token);
    const local = await prisma.whatsAppTemplate.findMany({ where: { schoolId } });
    const key = (name: string, lang: string) => `${name}|${lang}`;
    const byKey = new Map(local.map((t) => [key(t.name, t.language), t]));
    const seen = new Set<string>();

    for (const t of remote) {
        const body = t.components?.find((c) => c.type === 'BODY')?.text ?? '';
        const k = key(t.name, t.language);
        seen.add(k);
        const existing = byKey.get(k);
        const recommended = RECOMMENDED_TEMPLATES.find((r) => r.name === t.name);
        const data = {
            category: t.category,
            status: t.status,
            body,
            paramCount: countParams(body),
            metaId: t.id,
            rejectedReason: t.status === 'REJECTED' ? t.rejected_reason ?? null : null,
        };
        if (existing) await prisma.whatsAppTemplate.update({ where: { id: existing.id }, data });
        else await prisma.whatsAppTemplate.create({ data: { schoolId, name: t.name, language: t.language, purpose: recommended?.purpose ?? 'NONE', ...data } });
    }
    const gone = local.filter((t) => !seen.has(key(t.name, t.language))).map((t) => t.id);
    if (gone.length) await prisma.whatsAppTemplate.deleteMany({ where: { id: { in: gone }, schoolId } });
    return remote.length;
}

/** Submits BrightCampus's recommended templates that the school does not have yet (Meta then reviews them). */
export async function createRecommended(schoolId: string, wabaId: string, token: string, language = 'en') {
    const have = new Set((await prisma.whatsAppTemplate.findMany({ where: { schoolId }, select: { name: true } })).map((t) => t.name));
    const created: string[] = [];
    const failed: { name: string; error: string }[] = [];
    for (const t of RECOMMENDED_TEMPLATES) {
        if (have.has(t.name)) continue;
        try {
            await createTemplate(wabaId, token, { name: t.name, category: t.category, language, body: t.body, example: t.example });
            created.push(t.name);
        } catch (e) {
            failed.push({ name: t.name, error: e instanceof Error ? e.message : String(e) });
        }
    }
    await syncTemplates(schoolId, wabaId, token);
    return { created, failed };
}
