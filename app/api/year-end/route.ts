import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { canManageSchool } from '@/lib/permissions';

function gradeNumber(g: string): number {
    const n = parseInt(g.replace(/\D/g, ''), 10);
    if (/^r$/i.test(g.trim())) return 0;
    return Number.isFinite(n) ? n : NaN;
}

/** GET ?year= : classes with learners, and which learners were already moved for that year. */
export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageSchool(auth.role)) return new NextResponse('Forbidden', { status: 403 });
    const schoolId = auth.schoolId as string;
    const year = Number(new URL(req.url).searchParams.get('year')) || new Date().getFullYear();

    const [classes, history] = await Promise.all([
        prisma.class.findMany({
            where: { schoolId },
            orderBy: [{ grade: 'asc' }, { name: 'asc' }],
            select: {
                id: true,
                name: true,
                grade: true,
                learners: {
                    where: { user: { isActive: true } },
                    select: { id: true, user: { select: { firstName: true, lastName: true } } },
                    orderBy: { user: { lastName: 'asc' } },
                },
            },
        }),
        prisma.learnerClassHistory.findMany({
            where: { schoolId, year },
            select: { learnerId: true, className: true, grade: true, outcome: true },
        }),
    ]);

    return NextResponse.json({ year, classes, done: history });
}

/**
 * POST { year, moves: [{ learnerId, toClassId | null }] }
 * Records each learner's class for `year`, then moves them: to another class
 * (promoted or repeating) or out of the school (toClassId null: account switched off).
 * Learners already moved for that year are skipped.
 */
export async function POST(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageSchool(auth.role)) return new NextResponse('Forbidden', { status: 403 });
    const schoolId = auth.schoolId as string;

    const body = await readJson<{ year?: unknown; moves?: unknown }>(req);
    if (body instanceof NextResponse) return body;
    const year = Number(body.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2200) return new NextResponse('Invalid year', { status: 400 });
    if (!Array.isArray(body.moves) || body.moves.length === 0 || body.moves.length > 3000) {
        return new NextResponse('Nothing to move', { status: 400 });
    }

    const moves = (body.moves as { learnerId?: unknown; toClassId?: unknown }[]).map((m) => ({
        learnerId: typeof m?.learnerId === 'string' ? m.learnerId : '',
        toClassId: typeof m?.toClassId === 'string' && m.toClassId ? m.toClassId : null,
    }));

    const [learners, classes, already] = await Promise.all([
        prisma.learnerProfile.findMany({
            where: { id: { in: moves.map((m) => m.learnerId) }, user: { schoolId } },
            select: { id: true, userId: true, grade: true, class: { select: { id: true, name: true, grade: true } } },
        }),
        prisma.class.findMany({ where: { schoolId }, select: { id: true, name: true, grade: true } }),
        prisma.learnerClassHistory.findMany({ where: { schoolId, year }, select: { learnerId: true } }),
    ]);
    const learnerById = new Map(learners.map((l) => [l.id, l]));
    const classById = new Map(classes.map((c) => [c.id, c]));
    const done = new Set(already.map((h) => h.learnerId));

    let promoted = 0, repeated = 0, left = 0, skipped = 0;
    const problems: string[] = [];

    for (const m of moves) {
        const l = learnerById.get(m.learnerId);
        if (!l) { problems.push('A learner was not found'); continue; }
        if (done.has(l.id)) { skipped++; continue; }
        const target = m.toClassId ? classById.get(m.toClassId) : null;
        if (m.toClassId && !target) { problems.push('A target class was not found'); continue; }

        const fromGrade = l.class?.grade ?? l.grade;
        const outcome = !target
            ? 'LEFT'
            : gradeNumber(target.grade) > gradeNumber(fromGrade)
              ? 'PROMOTED'
              : 'REPEATED';

        await prisma.$transaction([
            prisma.learnerClassHistory.create({
                data: {
                    schoolId,
                    learnerId: l.id,
                    classId: l.class?.id ?? null,
                    className: l.class?.name ?? '',
                    grade: fromGrade,
                    year,
                    outcome,
                },
            }),
            prisma.learnerProfile.update({
                where: { id: l.id },
                data: target ? { classId: target.id, grade: target.grade } : { classId: null },
            }),
            ...(target ? [] : [prisma.user.update({ where: { id: l.userId }, data: { isActive: false } })]),
        ]);
        done.add(l.id);
        if (outcome === 'PROMOTED') promoted++;
        else if (outcome === 'REPEATED') repeated++;
        else left++;
    }

    await writeAuditLog({
        schoolId,
        userId: auth.userId,
        action: 'YEAR_END_MOVE',
        entity: 'SCHOOL',
        entityId: schoolId,
        details: { year, promoted, repeated, left, skipped, problems: problems.length },
    });

    return NextResponse.json({ promoted, repeated, left, skipped, problems });
}

/** DELETE ?year= : undo the year-end moves for that year (puts learners back and switches accounts on). */
export async function DELETE(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageSchool(auth.role)) return new NextResponse('Forbidden', { status: 403 });
    const schoolId = auth.schoolId as string;
    const year = Number(new URL(req.url).searchParams.get('year'));
    if (!Number.isInteger(year)) return new NextResponse('Invalid year', { status: 400 });

    const rows = await prisma.learnerClassHistory.findMany({
        where: { schoolId, year },
        select: { id: true, learnerId: true, classId: true, grade: true, outcome: true },
    });
    const existingClasses = new Set(
        (await prisma.class.findMany({ where: { schoolId, id: { in: rows.map((r) => r.classId).filter((c): c is string => !!c) } }, select: { id: true } })).map((c) => c.id)
    );

    let restored = 0;
    for (const r of rows) {
        const learner = await prisma.learnerProfile.findUnique({ where: { id: r.learnerId }, select: { userId: true } });
        if (!learner) continue;
        await prisma.$transaction([
            prisma.learnerProfile.update({
                where: { id: r.learnerId },
                data: { classId: r.classId && existingClasses.has(r.classId) ? r.classId : null, grade: r.grade },
            }),
            ...(r.outcome === 'LEFT' ? [prisma.user.update({ where: { id: learner.userId }, data: { isActive: true } })] : []),
            prisma.learnerClassHistory.delete({ where: { id: r.id } }),
        ]);
        restored++;
    }

    await writeAuditLog({
        schoolId,
        userId: auth.userId,
        action: 'YEAR_END_UNDO',
        entity: 'SCHOOL',
        entityId: schoolId,
        details: { year, restored },
    });

    return NextResponse.json({ restored });
}
