import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { applicationGrades } from '@/lib/grades-offered';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

export async function GET(req: Request) {
    const ip = getClientIp(req);
    const limit = checkRateLimit(`school-public:${ip}`, 60, 60 * 1000);
    if (!limit.allowed) {
        return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
    }

    const { searchParams } = new URL(req.url);
    const subdomain = searchParams.get('subdomain')?.trim().toLowerCase();
    if (!subdomain) {
        return NextResponse.json({ error: 'subdomain required' }, { status: 400 });
    }

    const school = await prisma.school.findFirst({
        where: { subdomain, isActive: true },
        select: {
            id: true,
            name: true,
            subdomain: true,
            primaryColor: true,
            logoUrl: true,
            gradesOffered: true,
            contactEmail: true,
            classes: { select: { grade: true }, distinct: ['grade'] },
        },
    });

    if (!school) {
        return NextResponse.json({ error: 'School not found' }, { status: 404 });
    }

    const { classes, gradesOffered, ...rest } = school;
    return NextResponse.json({ ...rest, gradesOffered: applicationGrades(gradesOffered, classes.map((c) => c.grade)) });
}
