import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';

/**
 * One class's stored timetable (read-only). Editing happens on the school timetable
 * page through /api/timetable, which checks every lesson and teacher.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { id } = await params;
    try {
        const classData = await prisma.class.findFirst({
            where: { id, schoolId: auth.schoolId! },
            select: { timetable: true },
        });
        if (!classData) return NextResponse.json({ error: 'Class not found' }, { status: 404 });
        return NextResponse.json(classData.timetable || {});
    } catch (error) {
        console.error('Error fetching timetable:', error);
        return NextResponse.json({ error: 'Could not load the timetable' }, { status: 500 });
    }
}
