import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';

/**
 * A parent's children, at every school. Children at the school the parent is
 * currently viewing come first; the others carry their school so the parent can switch.
 */
export async function GET() {
    const auth = await requireAuth({ roles: ['PARENT'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const parentProfile = await prisma.parentProfile.findUnique({
            where: { userId: auth.userId },
            select: { learnerIds: true },
        });

        if (!parentProfile || !parentProfile.learnerIds.length) {
            return NextResponse.json([]);
        }

        const children = await prisma.learnerProfile.findMany({
            where: { id: { in: parentProfile.learnerIds }, user: { isActive: true, deletedAt: null } },
            select: {
                id: true,
                userId: true,
                grade: true,
                user: {
                    select: {
                        firstName: true,
                        lastName: true,
                        schoolId: true,
                        school: { select: { name: true, isActive: true } },
                    },
                },
                class: { select: { name: true, grade: true } },
            },
            orderBy: [{ user: { firstName: 'asc' } }],
        });

        const formatted = children
            .filter((c) => c.user.schoolId && c.user.school?.isActive)
            .map((c) => ({
                id: c.userId, // userId is used for navigation to reports and dashboards
                profileId: c.id,
                name: `${c.user.firstName} ${c.user.lastName}`,
                grade: c.class?.grade || c.grade || 'N/A',
                className: c.class?.name || 'N/A',
                schoolId: c.user.schoolId as string,
                schoolName: c.user.school?.name ?? 'School',
                currentSchool: c.user.schoolId === auth.schoolId,
            }))
            .sort((a, b) => Number(b.currentSchool) - Number(a.currentSchool));

        return NextResponse.json(formatted);
    } catch (error) {
        console.error('Parent children error:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
