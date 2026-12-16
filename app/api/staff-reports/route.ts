import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog, type AuthContext } from '@/lib/api-auth';
import { canManageSchool, isStaffRole } from '@/lib/permissions';
import { createNotification, createNotifications } from '@/lib/notifications';

const REPORT_TYPES = ['WEEKLY', 'TERM', 'INCIDENT', 'CONCERN', 'REQUEST', 'OTHER'] as const;
const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
const STATUSES = ['SUBMITTED', 'ACKNOWLEDGED', 'ACTION_REQUIRED', 'RESOLVED'];
const STAFF = ['SCHOOL_OWNER', 'PRINCIPAL', 'SCHOOL_ADMIN', 'HOD', 'TEACHER'] as const;

const person = { select: { id: true, firstName: true, lastName: true, role: true } } as const;

/** People this staff member reports to first: their HOD(s), then the school's leaders. */
async function lineManagers(auth: AuthContext): Promise<Set<string>> {
    const schoolId = auth.schoolId as string;
    const ids = new Set<string>();
    const teacher = await prisma.teacherProfile.findUnique({
        where: { userId: auth.userId },
        select: {
            department: { select: { hodUserId: true } },
            classSubjects: { select: { subject: { select: { department: { select: { hodUserId: true } } } } } },
            assignedSubjects: { select: { department: { select: { hodUserId: true } } } },
        },
    });
    if (auth.role !== 'HOD' && !canManageSchool(auth.role)) {
        if (teacher?.department?.hodUserId) ids.add(teacher.department.hodUserId);
        for (const cs of teacher?.classSubjects ?? []) if (cs.subject.department?.hodUserId) ids.add(cs.subject.department.hodUserId);
        for (const s of teacher?.assignedSubjects ?? []) if (s.department?.hodUserId) ids.add(s.department.hodUserId);
    }
    const leaders = await prisma.user.findMany({
        where: { schoolId, isActive: true, role: { in: auth.role === 'PRINCIPAL' ? ['SCHOOL_OWNER'] : ['PRINCIPAL', 'SCHOOL_ADMIN'] } },
        select: { id: true },
    });
    for (const l of leaders) ids.add(l.id);
    ids.delete(auth.userId);
    return ids;
}

function canSee(auth: AuthContext, r: { authorId: string; recipientId: string; ccIds: string[] }) {
    return r.authorId === auth.userId || r.recipientId === auth.userId || r.ccIds.includes(auth.userId) || canManageSchool(auth.role);
}

/**
 * GET ?box=inbox|sent|all : reports (all: school leaders only).
 * GET ?id= : one report with its responses.
 * GET ?recipients=1 : staff to report to, line managers first.
 */
export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const schoolId = auth.schoolId as string;
    const { searchParams } = new URL(req.url);

    if (searchParams.get('recipients')) {
        const managers = await lineManagers(auth);
        const staff = await prisma.user.findMany({
            where: { schoolId, isActive: true, deletedAt: null, role: { in: [...STAFF] }, id: { not: auth.userId } },
            select: { id: true, firstName: true, lastName: true, role: true, departmentsLed: { select: { name: true } } },
            orderBy: { lastName: 'asc' },
        });
        return NextResponse.json(
            staff
                .map((s) => ({
                    id: s.id,
                    name: `${s.firstName} ${s.lastName}`,
                    role: s.role,
                    detail: s.departmentsLed.length ? `HOD · ${s.departmentsLed.map((d) => d.name).join(', ')}` : s.role.replace('_', ' ').toLowerCase(),
                    suggested: managers.has(s.id),
                }))
                .sort((a, b) => Number(b.suggested) - Number(a.suggested) || a.name.localeCompare(b.name)),
        );
    }

    const id = searchParams.get('id');
    if (id) {
        const report = await prisma.staffReport.findFirst({
            where: { id, schoolId },
            include: {
                author: person,
                recipient: person,
                responses: { orderBy: { createdAt: 'asc' }, include: { author: person } },
            },
        });
        if (!report || !canSee(auth, report)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
        if (report.recipientId === auth.userId && !report.readAt) {
            await prisma.staffReport.update({ where: { id: report.id }, data: { readAt: new Date() } });
        }
        const [cc, learner, klass, subject] = await Promise.all([
            report.ccIds.length ? prisma.user.findMany({ where: { id: { in: report.ccIds } }, ...person }) : Promise.resolve([]),
            report.learnerId ? prisma.learnerProfile.findFirst({ where: { id: report.learnerId, user: { schoolId } }, select: { user: { select: { firstName: true, lastName: true } } } }) : null,
            report.classId ? prisma.class.findFirst({ where: { id: report.classId, schoolId }, select: { name: true } }) : null,
            report.subjectId ? prisma.subject.findFirst({ where: { id: report.subjectId, schoolId }, select: { name: true, grade: true } }) : null,
        ]);
        return NextResponse.json({
            ...report,
            cc,
            learnerName: learner ? `${learner.user.firstName} ${learner.user.lastName}` : null,
            className: klass?.name ?? null,
            subjectName: subject ? `${subject.name} (Gr ${subject.grade})` : null,
            canManage: report.recipientId === auth.userId || report.ccIds.includes(auth.userId) || canManageSchool(auth.role),
            isAuthor: report.authorId === auth.userId,
        });
    }

    const box = searchParams.get('box') ?? 'inbox';
    const where: Prisma.StaffReportWhereInput = { schoolId };
    if (box === 'sent') where.authorId = auth.userId;
    else if (box === 'all' && canManageSchool(auth.role)) { /* every report in the school */ }
    else where.OR = [{ recipientId: auth.userId }, { ccIds: { has: auth.userId } }];

    const reports = await prisma.staffReport.findMany({
        where,
        include: { author: person, recipient: person, _count: { select: { responses: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 500,
    });
    const unread = await prisma.staffReport.count({ where: { schoolId, recipientId: auth.userId, readAt: null } });
    return NextResponse.json({ reports, unread, canSeeAll: canManageSchool(auth.role) });
}

type CreateBody = {
    recipientId?: string;
    type?: string;
    priority?: string;
    title?: string;
    content?: string;
    classId?: string;
    subjectId?: string;
    learnerId?: string;
    ccIds?: string[];
    term?: number;
    year?: number;
};

export async function POST(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const schoolId = auth.schoolId as string;
    const body = await readJson<CreateBody>(req);
    if (body instanceof NextResponse) return body;

    const title = String(body.title ?? '').trim().slice(0, 200);
    const content = String(body.content ?? '').trim().slice(0, 20000);
    const type = (REPORT_TYPES as readonly string[]).includes(String(body.type)) ? String(body.type) : 'OTHER';
    const priority = PRIORITIES.includes(String(body.priority)) ? String(body.priority) : 'NORMAL';
    if (!title || !content) return NextResponse.json({ error: 'Give the report a title and write the report' }, { status: 400 });

    const staffIds = [body.recipientId, ...(body.ccIds ?? [])].filter((x): x is string => !!x);
    const staff = await prisma.user.findMany({ where: { id: { in: staffIds }, schoolId, isActive: true, role: { in: [...STAFF] } }, select: { id: true } });
    const valid = new Set(staff.map((s) => s.id));
    if (!body.recipientId || !valid.has(body.recipientId) || body.recipientId === auth.userId) {
        return NextResponse.json({ error: 'Choose who the report is for' }, { status: 400 });
    }
    const ccIds = [...new Set((body.ccIds ?? []).filter((x) => valid.has(x) && x !== body.recipientId && x !== auth.userId))];

    // Optional links must belong to this school.
    const [klass, subject, learner] = await Promise.all([
        body.classId ? prisma.class.findFirst({ where: { id: body.classId, schoolId }, select: { id: true } }) : null,
        body.subjectId ? prisma.subject.findFirst({ where: { id: body.subjectId, schoolId }, select: { id: true } }) : null,
        body.learnerId ? prisma.learnerProfile.findFirst({ where: { id: body.learnerId, user: { schoolId } }, select: { id: true } }) : null,
    ]);

    const report = await prisma.staffReport.create({
        data: {
            schoolId,
            authorId: auth.userId,
            recipientId: body.recipientId,
            ccIds,
            type,
            priority,
            title,
            content,
            classId: klass?.id ?? null,
            subjectId: subject?.id ?? null,
            learnerId: learner?.id ?? null,
            term: Number.isInteger(body.term) ? body.term : null,
            year: Number.isInteger(body.year) ? body.year : null,
        },
    });

    const me = await prisma.user.findUnique({ where: { id: auth.userId }, select: { firstName: true, lastName: true } });
    await createNotifications([body.recipientId, ...ccIds].map((userId) => ({
        userId,
        title: `${priority === 'URGENT' ? 'URGENT: ' : ''}New ${type.toLowerCase().replace('_', ' ')} report`,
        message: `${me?.firstName} ${me?.lastName}: ${title}`,
        type: 'SYSTEM' as const,
        link: `/dashboard/staff-reports?id=${report.id}`,
    })));
    await writeAuditLog({ schoolId, userId: auth.userId, action: 'CREATE_STAFF_REPORT', entity: 'STAFF_REPORT', entityId: report.id, details: { type, priority, recipientId: body.recipientId } });
    return NextResponse.json(report);
}

/**
 * PATCH { id, response?, status?, escalateTo? }: reply, change the status, or add someone
 * (e.g. the principal). The recipient, people added and school leaders manage it; the author can reply.
 */
export async function PATCH(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const schoolId = auth.schoolId as string;
    const body = await readJson<{ id?: string; response?: string; status?: string; escalateTo?: string }>(req);
    if (body instanceof NextResponse) return body;

    const report = await prisma.staffReport.findFirst({ where: { id: String(body.id ?? ''), schoolId } });
    if (!report || !canSee(auth, report)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const manages = report.recipientId === auth.userId || report.ccIds.includes(auth.userId) || canManageSchool(auth.role);
    const isAuthor = report.authorId === auth.userId;

    const status = body.status && STATUSES.includes(body.status) ? body.status : undefined;
    if (status && !manages && !(isAuthor && status === 'RESOLVED')) {
        return NextResponse.json({ error: 'Only the person it was sent to can change the status' }, { status: 403 });
    }
    const response = body.response?.trim().slice(0, 10000);

    let escalateTo: string | undefined;
    if (body.escalateTo) {
        if (!manages && !isAuthor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        const target = await prisma.user.findFirst({ where: { id: body.escalateTo, schoolId, isActive: true, role: { in: [...STAFF] } }, select: { id: true } });
        if (!target) return NextResponse.json({ error: 'Choose a staff member' }, { status: 400 });
        escalateTo = target.id;
    }
    if (!response && !status && !escalateTo) return NextResponse.json({ error: 'Nothing to change' }, { status: 400 });

    const ccIds = escalateTo && escalateTo !== report.recipientId && !report.ccIds.includes(escalateTo) ? [...report.ccIds, escalateTo] : report.ccIds;
    await prisma.$transaction([
        prisma.staffReport.update({ where: { id: report.id }, data: { ...(status ? { status } : {}), ccIds } }),
        ...(response || status
            ? [prisma.staffReportResponse.create({ data: { reportId: report.id, authorId: auth.userId, content: response || '', status: status ?? null } })]
            : []),
    ]);

    const me = await prisma.user.findUnique({ where: { id: auth.userId }, select: { firstName: true, lastName: true } });
    const others = [...new Set([report.authorId, report.recipientId, ...ccIds])].filter((id) => id !== auth.userId);
    const what = status ? `marked "${report.title}" as ${status.toLowerCase().replace('_', ' ')}` : `replied on "${report.title}"`;
    await createNotifications(others.map((userId) => ({ userId, title: 'Staff report updated', message: `${me?.firstName} ${me?.lastName} ${what}`, type: 'SYSTEM' as const, link: `/dashboard/staff-reports?id=${report.id}` })));
    if (escalateTo) {
        await createNotification({ userId: escalateTo, title: 'Report passed to you', message: `${me?.firstName} ${me?.lastName} added you to "${report.title}"`, type: 'SYSTEM', link: `/dashboard/staff-reports?id=${report.id}` });
    }
    return NextResponse.json({ ok: true });
}
