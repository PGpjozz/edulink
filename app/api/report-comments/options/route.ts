import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';
import { canManageSchool } from '@/lib/permissions';
import { getStaffContext, subjectScopeWhere } from '@/lib/staff-context';
import { loadTermCalendar } from '@/lib/terms-server';
import { termForDate } from '@/lib/terms';

/** Subjects and classes the signed-in staff member can write report comments for. */
export async function GET() {
    const auth = await requireAuth({ roles: ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const ctx = await getStaffContext(auth);
    const schoolId = auth.schoolId as string;

    const [subjects, classes, calendar] = await Promise.all([
        prisma.subject.findMany({
            where: subjectScopeWhere(auth, ctx),
            select: { id: true, name: true, grade: true },
            orderBy: [{ grade: 'asc' }, { name: 'asc' }],
        }),
        prisma.class.findMany({
            where: canManageSchool(auth.role)
                ? { schoolId }
                : { schoolId, teacherProfileId: ctx.teacherProfileId ?? '__none__' },
            select: { id: true, name: true, grade: true },
            orderBy: [{ grade: 'asc' }, { name: 'asc' }],
        }),
        loadTermCalendar(schoolId),
    ]);

    return NextResponse.json({ subjects, classes, current: termForDate(new Date(), calendar) });
}
