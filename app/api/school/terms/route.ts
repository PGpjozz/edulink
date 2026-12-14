import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { canManageSchool } from '@/lib/permissions';
import { checkYearTerms, parseTermCalendar, termForDate } from '@/lib/terms';
import { forgetTermCalendar, loadTermCalendar } from '@/lib/terms-server';

/** GET: the school's term dates and the current term. */
export async function GET() {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const calendar = await loadTermCalendar(auth.schoolId as string);
    return NextResponse.json({ calendar, current: termForDate(new Date(), calendar) });
}

/** PUT { year, terms: [{ term, start, end }] }. An empty list removes that year's dates. */
export async function PUT(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageSchool(auth.role)) return new NextResponse('Forbidden', { status: 403 });

    const body = await readJson<{ year?: unknown; terms?: unknown }>(req);
    if (body instanceof NextResponse) return body;

    const year = Number(body.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2200) return new NextResponse('Invalid year', { status: 400 });
    if (!Array.isArray(body.terms)) return new NextResponse('Terms are required', { status: 400 });

    const schoolId = auth.schoolId as string;
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { termCalendar: true } });
    const calendar = parseTermCalendar(school?.termCalendar);

    if (body.terms.length === 0) {
        delete calendar[String(year)];
    } else {
        const check = checkYearTerms(year, body.terms);
        if (!check.ok) return new NextResponse(check.error, { status: 400 });
        calendar[String(year)] = check.terms;
    }

    await prisma.school.update({ where: { id: schoolId }, data: { termCalendar: calendar } });
    forgetTermCalendar(schoolId);

    await writeAuditLog({
        schoolId,
        userId: auth.userId,
        action: 'UPDATE_TERM_DATES',
        entity: 'SCHOOL',
        entityId: schoolId,
        details: { year, terms: calendar[String(year)] ?? [] },
    });

    return NextResponse.json({ calendar, current: termForDate(new Date(), calendar) });
}
