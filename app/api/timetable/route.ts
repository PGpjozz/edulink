import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { canManageClasses } from '@/lib/permissions';
import { parseTimetableConfig, readTimetableConfig, toStored } from '@/lib/timetable/config';
import { emptyGrid } from '@/lib/timetable/generate';
import { findIssues } from '@/lib/timetable/validate';
import { loadSchoolTimetable, refreshTeachers } from '@/lib/timetable/school';
import type { ClassGrid, Lesson, TimetableConfig } from '@/lib/timetable/types';

const asJson = (v: unknown) => v as Prisma.InputJsonValue;

/** The whole school's timetable: bell schedule, lessons per week, each class's week and any problems. */
export async function GET() {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageClasses(auth)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    try {
        const data = await loadSchoolTimetable(auth.schoolId!);
        refreshTeachers(data.grids, data.requirements);
        const names = Object.fromEntries(data.classes.map((c) => [c.id, c.name]));
        return NextResponse.json({ ...data, issues: findIssues(data.config, data.grids, data.requirements, names) });
    } catch (error) {
        console.error('Error loading timetable:', error);
        return NextResponse.json({ error: 'Could not load the timetable' }, { status: 500 });
    }
}

type SaveBody = {
    config?: unknown;
    /** classSubjectId -> lessons per week (null = use the suggestion) */
    periodsPerWeek?: Record<string, number | null>;
    /** classId -> week */
    grids?: Record<string, ClassGrid>;
};

/** Clean a grid from the browser against the school's classes and subjects. */
function cleanGrid(
    config: TimetableConfig,
    raw: ClassGrid,
    allowed: Map<string, { subjectName: string; teacherProfileId: string | null; teacherName: string | null }>,
): ClassGrid {
    const grid = emptyGrid(config);
    for (const day of config.days) {
        const row = Array.isArray(raw?.[day]) ? raw[day] : [];
        for (let i = 0; i < grid[day].length; i++) {
            const cell = row[i] as Lesson | null | undefined;
            const known = cell?.subjectId ? allowed.get(cell.subjectId) : undefined;
            if (!cell || !known) continue;
            grid[day][i] = {
                subjectId: cell.subjectId,
                subjectName: known.subjectName,
                teacherProfileId: known.teacherProfileId,
                teacherName: known.teacherName,
                locked: Boolean(cell.locked),
            };
        }
    }
    return grid;
}

export async function PUT(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageClasses(auth)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const body = await readJson<SaveBody>(req);
    if (body instanceof NextResponse) return body;
    const schoolId = auth.schoolId!;

    try {
        let configChanged = false;
        if (body.config !== undefined) {
            const parsed = parseTimetableConfig(body.config);
            if (!parsed.config) return NextResponse.json({ error: parsed.error }, { status: 400 });
            const before = await prisma.school.findUnique({ where: { id: schoolId }, select: { timetableConfig: true } });
            configChanged = JSON.stringify(readTimetableConfig(before?.timetableConfig)) !== JSON.stringify(parsed.config);
            await prisma.school.update({ where: { id: schoolId }, data: { timetableConfig: asJson(parsed.config) } });
        }

        if (body.periodsPerWeek && typeof body.periodsPerWeek === 'object') {
            const entries = Object.entries(body.periodsPerWeek);
            const owned = await prisma.classSubject.findMany({
                where: { id: { in: entries.map(([id]) => id) }, class: { schoolId } },
                select: { id: true },
            });
            const ownedIds = new Set(owned.map((o) => o.id));
            for (const [id, value] of entries) {
                if (!ownedIds.has(id)) continue;
                const n = value === null ? null : Math.max(0, Math.min(40, Math.round(Number(value) || 0)));
                await prisma.classSubject.update({ where: { id }, data: { periodsPerWeek: n } });
            }
        }

        const data = await loadSchoolTimetable(schoolId);

        if (body.grids && typeof body.grids === 'object') {
            const classIds = new Set(data.classes.map((c) => c.id));
            for (const [classId, raw] of Object.entries(body.grids)) {
                if (!classIds.has(classId)) continue;
                const allowed = new Map(
                    data.requirements
                        .filter((r) => r.classId === classId)
                        .map((r) => [r.subjectId, { subjectName: r.subjectName, teacherProfileId: r.teacherProfileId, teacherName: r.teacherName }]),
                );
                const grid = cleanGrid(data.config, raw, allowed);
                await prisma.class.update({ where: { id: classId }, data: { timetable: asJson(toStored(data.config, grid)) } });
                data.grids[classId] = grid;
            }
        } else if (configChanged) {
            // New periods: keep lessons that still fit and re-save so views show the new times.
            for (const klass of data.classes) {
                await prisma.class.update({
                    where: { id: klass.id },
                    data: { timetable: asJson(toStored(data.config, data.grids[klass.id])) },
                });
            }
        }

        await writeAuditLog({
            schoolId,
            userId: auth.userId,
            action: 'SAVE_TIMETABLE',
            entity: 'SCHOOL',
            entityId: schoolId,
            details: {
                config: body.config !== undefined,
                periodsPerWeek: body.periodsPerWeek ? Object.keys(body.periodsPerWeek).length : 0,
                classes: body.grids ? Object.keys(body.grids).length : 0,
            },
        });

        refreshTeachers(data.grids, data.requirements);
        const names = Object.fromEntries(data.classes.map((c) => [c.id, c.name]));
        return NextResponse.json({ ...data, issues: findIssues(data.config, data.grids, data.requirements, names) });
    } catch (error) {
        console.error('Error saving timetable:', error);
        return NextResponse.json({ error: 'Could not save the timetable' }, { status: 500 });
    }
}
