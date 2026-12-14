import { NextResponse } from 'next/server';
import { requireAuth, readJson } from '@/lib/api-auth';
import { canManageClasses } from '@/lib/permissions';
import { generateTimetables } from '@/lib/timetable/generate';
import { findIssues } from '@/lib/timetable/validate';
import { loadSchoolTimetable, refreshTeachers } from '@/lib/timetable/school';
import type { ClassGrid } from '@/lib/timetable/types';

/**
 * Propose timetables. Nothing is saved: the principal reviews, edits, then saves.
 * Body: { classIds?: string[] (default: every class), grids?: current unsaved grids (for locked lessons), seed?: number }
 */
export async function POST(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageClasses(auth)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const body = await readJson<{ classIds?: string[]; grids?: Record<string, ClassGrid>; seed?: number }>(req);
    if (body instanceof NextResponse) return body;

    try {
        const data = await loadSchoolTimetable(auth.schoolId!);
        const known = new Set(data.classes.map((c) => c.id));
        const classIds = Array.isArray(body.classIds) && body.classIds.length
            ? body.classIds.filter((id) => known.has(id))
            : data.classes.map((c) => c.id);
        if (classIds.length === 0) {
            return NextResponse.json({ error: 'Create classes and give them subjects first' }, { status: 400 });
        }

        // Unsaved edits from the screen win over what is stored, so fresh locks are respected.
        const existing: Record<string, ClassGrid> = { ...data.grids };
        if (body.grids && typeof body.grids === 'object') {
            for (const [id, grid] of Object.entries(body.grids)) if (known.has(id)) existing[id] = grid;
        }
        refreshTeachers(existing, data.requirements);

        const result = generateTimetables({
            config: data.config,
            classIds,
            requirements: data.requirements,
            existing,
            seed: Number.isFinite(body.seed) ? body.seed : undefined,
        });

        const grids = { ...existing, ...result.grids };
        const names = Object.fromEntries(data.classes.map((c) => [c.id, c.name]));
        return NextResponse.json({
            grids: result.grids,
            unplaced: result.unplaced,
            issues: findIssues(data.config, grids, data.requirements, names),
        });
    } catch (error) {
        console.error('Error generating timetable:', error);
        return NextResponse.json({ error: 'Could not generate the timetable' }, { status: 500 });
    }
}
