import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { cleanGrades } from '@/lib/grades-offered';
import { checkFileLink } from '@/lib/uploads';

export async function GET() {
    const session = await getServerSession(authOptions);
    if (!session || !session.user.schoolId) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const school = await prisma.school.findUnique({
            where: { id: session.user.schoolId },
            select: {
                logoUrl: true,
                primaryColor: true,
                name: true,
                subdomain: true,
                gradesOffered: true,
            }
        });
        return NextResponse.json(school);
    } catch (error) {
        return NextResponse.json({ error: 'Failed to fetch branding' }, { status: 500 });
    }
}

export async function PATCH(req: Request) {
    const session = await getServerSession(authOptions);
    if (!session || !session.user.schoolId || !['PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'].includes(session.user.role)) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const body = await req.json().catch(() => ({}));
        let logoUrl: string | null = null;
        if (typeof body.logoUrl === 'string' && body.logoUrl.trim()) {
            const link = checkFileLink(body.logoUrl, session.user.schoolId);
            if (!link.ok) return NextResponse.json({ error: link.error }, { status: 400 });
            logoUrl = link.url;
        }
        const primaryColor =
            typeof body.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.primaryColor)
                ? body.primaryColor
                : undefined;

        // Only when sent: the logo and the grades are saved from different forms.
        const gradesOffered = Array.isArray(body.gradesOffered) ? cleanGrades(body.gradesOffered) : undefined;

        const [updatedSchool] = await prisma.$transaction([
            prisma.school.update({
                where: { id: session.user.schoolId },
                data: {
                    logoUrl: 'logoUrl' in body ? logoUrl : undefined,
                    primaryColor,
                    gradesOffered,
                }
            }),
            prisma.auditLog.create({
                data: {
                    schoolId: session.user.schoolId,
                    userId: session.user.id,
                    action: 'Update School Branding',
                    entity: 'School',
                    entityId: session.user.schoolId,
                    details: { ...('logoUrl' in body ? { logoUrl } : {}), primaryColor, gradesOffered }
                }
            })
        ]);

        return NextResponse.json(updatedSchool);
    } catch (error) {
        return NextResponse.json({ error: 'Failed to update branding' }, { status: 500 });
    }
}
