import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { performanceReport, performanceScope } from '@/lib/performance';

/**
 * Marks and attendance analytics for staff, limited to what each person may see:
 * the whole school for managers, a department for an HOD, own classes for a teacher.
 * ?term=1..4|year&year=2026&grade=10&classId=…&subjectId=…
 */
export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const scope = await performanceScope(auth);
    if (!scope) {
        return NextResponse.json({ error: 'There is nothing to show yet: you are not linked to any classes or subjects.' }, { status: 403 });
    }

    const params = new URL(req.url).searchParams;
    const clean = (v: string | null) => (v && v.length < 100 ? v : null);
    try {
        const report = await performanceReport(auth, scope, params, {
            grade: clean(params.get('grade')),
            classId: clean(params.get('classId')),
            subjectId: clean(params.get('subjectId')),
        });
        return NextResponse.json(report);
    } catch (error) {
        console.error('Error building performance analytics:', error);
        return NextResponse.json({ error: 'Could not load the analytics' }, { status: 500 });
    }
}
