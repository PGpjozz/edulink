import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';
import { canManageSchool, isStaffRole } from '@/lib/permissions';
import { getStaffContext } from '@/lib/staff-context';
import { canTarget, parseTarget, resolveAudience } from '@/lib/audience';
import { previewReach, SKIP_REASONS, whatsappAvailable, type SkipReason } from '@/lib/whatsapp/service';

/**
 * GET: the grades and classes this staff member may send announcements and group messages to.
 * GET ?preview=<json target>: how many people that target reaches.
 *     &whatsapp=<purpose>: also how many of them WhatsApp would reach, and why the rest would not.
 */
export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const schoolId = auth.schoolId as string;
    const leader = canManageSchool(auth.role);
    const ctx = leader ? null : await getStaffContext(auth);

    const preview = new URL(req.url).searchParams.get('preview');
    if (preview) {
        let raw: unknown;
        try {
            raw = JSON.parse(preview);
        } catch {
            return NextResponse.json({ error: 'Invalid target' }, { status: 400 });
        }
        const parsed = parseTarget(raw);
        if (!parsed.ok) return NextResponse.json({ count: 0, error: parsed.error });
        if (ctx) {
            const denied = canTarget(auth.role, ctx, parsed.target);
            if (denied) return NextResponse.json({ count: 0, error: denied });
        }
        const ids = (await resolveAudience(schoolId, parsed.target)).filter((id) => id !== auth.userId);
        const purpose = new URL(req.url).searchParams.get('whatsapp');
        if (purpose && (await whatsappAvailable(schoolId))) {
            const r = await previewReach(schoolId, ids, purpose);
            return NextResponse.json({
                count: ids.length,
                whatsapp: {
                    reachable: r.reachable,
                    hasTemplate: r.hasTemplate,
                    remaining: r.remaining,
                    skipped: Object.entries(r.skipped).map(([k, n]) => ({ reason: SKIP_REASONS[k as SkipReason] ?? k, count: n })),
                },
            });
        }
        return NextResponse.json({ count: ids.length });
    }

    const classes = await prisma.class.findMany({
        where: { schoolId, ...(ctx ? { id: { in: ctx.classIds } } : {}) },
        select: { id: true, name: true, grade: true },
        orderBy: [{ grade: 'asc' }, { name: 'asc' }],
    });
    const sortGrade = (a: string, b: string) => (Number(a) || 0) - (Number(b) || 0) || a.localeCompare(b);
    const grades = leader
        ? [...new Set(classes.map((c) => c.grade))].sort(sortGrade)
        : [...new Set(ctx!.gradesTaught)].sort(sortGrade);
    classes.sort((a, b) => sortGrade(a.grade, b.grade) || a.name.localeCompare(b.name));

    return NextResponse.json({
        leader,
        canSchool: leader,
        canStaff: leader || auth.role === 'HOD',
        grades,
        classes,
    });
}
