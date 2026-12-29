import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { applicationGrades } from '@/lib/grades-offered';
import { parseLearnerId, phoneLogin } from '@/lib/sign-in-id';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
    const ip = getClientIp(req);
    const limit = checkRateLimit(`admissions-apply:${ip}`, 40, 60 * 60 * 1000);
    if (!limit.allowed) {
        return new NextResponse('Too many applications. Try again later.', { status: 429 });
    }

    try {
        const body = await req.json();
        const text = (v: unknown, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
        const { schoolId, subdomain, website } = body;
        const firstName = text(body.firstName);
        const lastName = text(body.lastName);
        const parentFirstName = text(body.parentFirstName);
        const parentLastName = text(body.parentLastName);
        const parentPhone = text(body.parentPhone, 40);
        const email = text(body.email, 200).toLowerCase();
        const grade = String(body.grade ?? '').trim();

        if (website) {
            return NextResponse.json({ ok: true });
        }

        if ((!schoolId && !subdomain) || !firstName || !lastName || !parentFirstName || !parentLastName || !grade) {
            return new NextResponse('Fill in the names of the learner and the parent, and the grade', { status: 400 });
        }
        if (!email && !parentPhone) {
            return new NextResponse('Enter a cellphone number or an email, so the school can reach you', { status: 400 });
        }
        if (email && !EMAIL_RE.test(email)) {
            return new NextResponse('Invalid email address', { status: 400 });
        }
        if (parentPhone && !phoneLogin(parentPhone)) {
            return new NextResponse('Enter the full cellphone number, for example 082 123 4567', { status: 400 });
        }
        const id = parseLearnerId(text(body.idNumber));
        if (!id.ok) {
            return new NextResponse(id.error, { status: 400 });
        }

        const school = await prisma.school.findFirst({
            where: schoolId
                ? { id: schoolId, isActive: true }
                : { subdomain: String(subdomain).toLowerCase(), isActive: true },
            select: { id: true, name: true, gradesOffered: true, classes: { select: { grade: true }, distinct: ['grade'] } },
        });

        if (!school) {
            return new NextResponse('School not found or not accepting applications', { status: 404 });
        }

        if (!applicationGrades(school.gradesOffered, school.classes.map((c) => c.grade)).includes(grade)) {
            return new NextResponse('Choose one of the grades on the form', { status: 400 });
        }

        const application = await prisma.application.create({
            data: {
                schoolId: school.id,
                firstName,
                lastName,
                parentFirstName,
                parentLastName,
                parentPhone: parentPhone || null,
                email: email || null,
                grade,
                idNumber: id.id,
                notes: text(body.notes, 2000) || null,
                status: 'PENDING',
            },
        });

        return NextResponse.json({ ok: true, id: application.id, schoolName: school.name });
    } catch (error) {
        console.error(error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
