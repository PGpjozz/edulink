import { prisma } from './prisma';
import type { AuthContext } from './api-auth';
import { canManageSchool } from './permissions';
import { canAccessClass, getStaffContext } from './staff-context';
import { canViewHomework } from './homework';
import type { ExcelColumn, ExcelSheet } from './excel';
import { formatDateTime } from './format';

/** What the browser needs to make an Excel file. Plain data: dates as ISO strings. */
export type ExportFile = { fileName: string; sheets: ExcelSheet[] };

export class ExportError extends Error {
    constructor(message: string, public status = 400) {
        super(message);
    }
}

const byName = <T extends { user: { lastName: string; firstName: string } }>(a: T, b: T) =>
    a.user.lastName.localeCompare(b.user.lastName) || a.user.firstName.localeCompare(b.user.firstName);

const classOrder = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true });

/** Birth date and gender from a 13-digit South African ID number, when it has one. */
export function fromSaId(id: string | null | undefined, today = new Date()): { birth: string | null; gender: string | null } {
    const d = (id ?? '').replace(/\D/g, '');
    if (d.length !== 13) return { birth: null, gender: null };
    const yy = Number(d.slice(0, 2));
    const mm = Number(d.slice(2, 4));
    const dd = Number(d.slice(4, 6));
    const century = yy > today.getFullYear() % 100 ? 1900 : 2000;
    const date = new Date(Date.UTC(century + yy, mm - 1, dd));
    const valid = date.getUTCMonth() === mm - 1 && date.getUTCDate() === dd;
    return {
        birth: valid ? date.toISOString().slice(0, 10) : null,
        gender: Number(d[6]) >= 5 ? 'Male' : 'Female',
    };
}

const roleLabel = (r: string) => r.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()).replace('Hod', 'HOD');

type ParentInfo = { name: string; phone: string; email: string };

async function parentsById(ids: string[]): Promise<Map<string, ParentInfo>> {
    if (!ids.length) return new Map();
    const parents = await prisma.user.findMany({
        where: { id: { in: [...new Set(ids)] } },
        select: { id: true, firstName: true, lastName: true, phoneNumber: true, email: true },
    });
    return new Map(parents.map((p) => [p.id, { name: `${p.firstName} ${p.lastName}`.trim(), phone: p.phoneNumber ?? '', email: p.email ?? '' }]));
}

/** Parent contact details are for managers and the class's own class teacher only. */
async function maySeeParentContacts(auth: AuthContext, classId: string) {
    if (canManageSchool(auth.role)) return true;
    const ctx = await getStaffContext(auth);
    return ctx.formClassIds.includes(classId);
}

const learnerSelect = {
    id: true,
    parentIds: true,
    user: { select: { firstName: true, lastName: true, idNumber: true, isActive: true } },
} as const;

async function classSheet(classId: string, withParents: boolean, sheetName?: string): Promise<ExcelSheet> {
    const klass = await prisma.class.findUnique({
        where: { id: classId },
        select: {
            name: true,
            grade: true,
            teacher: { select: { user: { select: { firstName: true, lastName: true } } } },
            learners: { where: { user: { isActive: true } }, select: learnerSelect },
        },
    });
    if (!klass) throw new ExportError('Class not found', 404);

    const learners = [...klass.learners].sort(byName);
    const parents = withParents ? await parentsById(learners.flatMap((l) => l.parentIds)) : new Map<string, ParentInfo>();
    const teacher = klass.teacher ? `${klass.teacher.user.firstName} ${klass.teacher.user.lastName}` : null;

    const columns: ExcelColumn[] = [
        { header: 'No.', width: 5 },
        { header: 'Surname', type: 'text' },
        { header: 'First name', type: 'text' },
        { header: 'ID number', type: 'text' },
        { header: 'Date of birth', type: 'date' },
        { header: 'Gender', type: 'text' },
    ];
    if (withParents) {
        columns.push({ header: 'Parent or guardian', type: 'text' }, { header: 'Parent phone', type: 'text' }, { header: 'Parent email', type: 'text' });
    }

    const rows = learners.map((l, i) => {
        const { birth, gender } = fromSaId(l.user.idNumber);
        const row: (string | number | null)[] = [i + 1, l.user.lastName, l.user.firstName, l.user.idNumber ?? '', birth, gender];
        if (withParents) {
            const ps = l.parentIds.map((id) => parents.get(id)).filter((p): p is ParentInfo => !!p);
            row.push(ps.map((p) => p.name).join('\n'), ps.map((p) => p.phone).filter(Boolean).join('\n'), ps.map((p) => p.email).filter(Boolean).join('\n'));
        }
        return row;
    });

    return {
        name: sheetName ?? klass.name,
        title: `Class list: ${klass.name} (Grade ${klass.grade})`,
        subtitle: `${learners.length} learner${learners.length === 1 ? '' : 's'}${teacher ? ` · Class teacher: ${teacher}` : ''}`,
        columns,
        rows,
    };
}

/** One class's list. */
export async function classListExport(auth: AuthContext, classId: string): Promise<ExportFile> {
    const klass = await prisma.class.findFirst({ where: { id: classId, schoolId: auth.schoolId! }, select: { id: true, name: true } });
    if (!klass || !(await canAccessClass(auth, classId))) throw new ExportError('Class not found', 404);
    const sheet = await classSheet(classId, await maySeeParentContacts(auth, classId));
    return { fileName: `Class list ${klass.name}`, sheets: [sheet] };
}

/** Every class, one sheet each (managers). */
export async function allClassListsExport(auth: AuthContext): Promise<ExportFile> {
    if (!canManageSchool(auth.role)) throw new ExportError('Forbidden', 403);
    const classes = (await prisma.class.findMany({ where: { schoolId: auth.schoolId! }, select: { id: true, name: true } })).sort(classOrder);
    if (!classes.length) throw new ExportError('There are no classes yet');
    const sheets: ExcelSheet[] = [];
    for (const c of classes) sheets.push(await classSheet(c.id, true));
    return { fileName: 'Class lists', sheets };
}

/** Everyone at the school: learners, parents and staff (managers). */
export async function peopleExport(auth: AuthContext): Promise<ExportFile> {
    if (!canManageSchool(auth.role)) throw new ExportError('Forbidden', 403);
    const schoolId = auth.schoolId!;

    const [learners, parents, staff] = await Promise.all([
        prisma.learnerProfile.findMany({
            where: { user: { schoolId } },
            select: { ...learnerSelect, grade: true, class: { select: { name: true } } },
        }),
        prisma.user.findMany({
            where: { schoolId, role: 'PARENT' },
            select: { id: true, firstName: true, lastName: true, email: true, phoneNumber: true, isActive: true, parentProfile: { select: { learnerIds: true } } },
        }),
        prisma.user.findMany({
            where: { schoolId, role: { in: ['SCHOOL_OWNER', 'PRINCIPAL', 'SCHOOL_ADMIN', 'HOD', 'TEACHER'] } },
            select: {
                firstName: true, lastName: true, email: true, phoneNumber: true, role: true, isActive: true,
                teacherProfile: {
                    select: {
                        managedClasses: { select: { name: true } },
                        classSubjects: { select: { class: { select: { name: true } }, subject: { select: { name: true } } } },
                    },
                },
            },
        }),
    ]);

    const parentMap = new Map(parents.map((p) => [p.id, p]));
    const learnerName = new Map(learners.map((l) => [l.id, `${l.user.firstName} ${l.user.lastName} (${l.class?.name ?? `Grade ${l.grade}`})`]));
    const status = (active: boolean) => (active ? 'Active' : 'Inactive');

    const learnerRows = [...learners]
        .sort((a, b) => (a.class?.name ?? '').localeCompare(b.class?.name ?? '', undefined, { numeric: true }) || byName(a, b))
        .map((l) => {
            const { birth, gender } = fromSaId(l.user.idNumber);
            const ps = l.parentIds.map((id) => parentMap.get(id)).filter((p): p is (typeof parents)[number] => !!p);
            return [
                l.user.lastName, l.user.firstName, l.user.idNumber ?? '', birth, gender, l.grade, l.class?.name ?? '',
                ps.map((p) => `${p.firstName} ${p.lastName}`).join('\n'),
                ps.map((p) => p.phoneNumber ?? '').filter(Boolean).join('\n'),
                ps.map((p) => p.email ?? '').filter(Boolean).join('\n'),
                status(l.user.isActive),
            ];
        });

    const parentRows = [...parents]
        .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName))
        .map((p) => [
            p.lastName, p.firstName, p.phoneNumber ?? '', p.email ?? '',
            (p.parentProfile?.learnerIds ?? []).map((id) => learnerName.get(id)).filter(Boolean).join('\n'),
            status(p.isActive),
        ]);

    const staffRows = [...staff]
        .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName))
        .map((s) => {
            const teaching = new Map<string, string[]>();
            for (const cs of s.teacherProfile?.classSubjects ?? []) {
                teaching.set(cs.subject.name, [...(teaching.get(cs.subject.name) ?? []), cs.class.name]);
            }
            return [
                s.lastName, s.firstName, roleLabel(s.role), s.phoneNumber ?? '', s.email ?? '',
                (s.teacherProfile?.managedClasses ?? []).map((c) => c.name).sort().join(', '),
                [...teaching.entries()].map(([subj, cls]) => `${subj}: ${cls.sort().join(', ')}`).join('\n'),
                status(s.isActive),
            ];
        });

    const t = (header: string): ExcelColumn => ({ header, type: 'text' });
    return {
        fileName: 'Learners, parents and staff',
        sheets: [
            {
                name: 'Learners',
                title: 'Learners',
                columns: [t('Surname'), t('First name'), t('ID number'), { header: 'Date of birth', type: 'date' }, t('Gender'), t('Grade'), t('Class'), t('Parent or guardian'), t('Parent phone'), t('Parent email'), t('Status')],
                rows: learnerRows,
            },
            { name: 'Parents', title: 'Parents and guardians', columns: [t('Surname'), t('First name'), t('Phone'), t('Email'), t('Children'), t('Status')], rows: parentRows },
            { name: 'Staff', title: 'Staff', columns: [t('Surname'), t('First name'), t('Role'), t('Phone'), t('Email'), t('Class teacher of'), t('Teaches'), t('Status')], rows: staffRows },
        ],
    };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/**
 * A month's attendance register for a class: one row per learner, one column
 * per school day (weekdays, plus any weekend day with a record), and totals.
 * Days use the same calendar-day rule as the attendance screen.
 */
export async function attendanceRegisterExport(auth: AuthContext, classId: string, month: string): Promise<ExportFile> {
    const m = /^(\d{4})-(\d{2})$/.exec(month);
    if (!m) throw new ExportError('Choose a month');
    const year = Number(m[1]);
    const mon = Number(m[2]) - 1;
    if (mon < 0 || mon > 11) throw new ExportError('Choose a month');

    const klass = await prisma.class.findFirst({ where: { id: classId, schoolId: auth.schoolId! }, select: { name: true, grade: true } });
    if (!klass || !(await canAccessClass(auth, classId))) throw new ExportError('Class not found', 404);

    const start = new Date(year, mon, 1);
    const end = new Date(year, mon + 1, 1);
    const [learners, records] = await Promise.all([
        prisma.learnerProfile.findMany({ where: { classId, user: { isActive: true } }, select: learnerSelect }),
        prisma.attendance.findMany({
            where: { learner: { classId }, date: { gte: start, lt: end } },
            select: { learnerId: true, date: true, status: true, reason: true },
        }),
    ]);

    const recorded = new Set(records.map((r) => r.date.getDate()));
    const days: number[] = [];
    for (let d = 1; d <= new Date(year, mon + 1, 0).getDate(); d++) {
        const wd = new Date(year, mon, d).getDay();
        if ((wd !== 0 && wd !== 6) || recorded.has(d)) days.push(d);
    }

    const mark: Record<string, string> = { PRESENT: '/', ABSENT: 'A', LATE: 'L' };
    const byLearner = new Map<string, Map<number, { status: string; reason: string | null }>>();
    for (const r of records) {
        const mapForLearner = byLearner.get(r.learnerId) ?? new Map();
        mapForLearner.set(r.date.getDate(), { status: r.status, reason: r.reason });
        byLearner.set(r.learnerId, mapForLearner);
    }

    const sorted = [...learners].sort(byName);
    const rows = sorted.map((l, i) => {
        const mine = byLearner.get(l.id) ?? new Map();
        let present = 0, absent = 0, late = 0;
        const cells = days.map((d) => {
            const rec = mine.get(d);
            if (!rec) return '';
            if (rec.status === 'PRESENT') present++;
            else if (rec.status === 'ABSENT') absent++;
            else if (rec.status === 'LATE') late++;
            return mark[rec.status] ?? rec.status;
        });
        const taken = present + absent + late;
        const reasons = [...mine.entries()]
            .filter(([, r]) => r.reason && r.status !== 'PRESENT')
            .sort((a, b) => a[0] - b[0])
            .map(([d, r]) => `${d} ${MONTHS[mon].slice(0, 3)}: ${r.reason}`)
            .join('\n');
        return [
            i + 1, l.user.lastName, l.user.firstName, ...cells, present, absent, late,
            taken ? Math.round(((present + late) / taken) * 1000) / 10 : '', reasons,
        ];
    });

    // Daily totals at the bottom.
    const totals = days.map((_, di) => rows.filter((r) => r[3 + di] === '/' || r[3 + di] === 'L').length);
    rows.push(['', 'Present that day', '', ...totals, '', '', '', '', '']);

    return {
        fileName: `Attendance ${klass.name} ${MONTHS[mon]} ${year}`,
        sheets: [{
            name: `${klass.name} ${MONTHS[mon].slice(0, 3)} ${year}`,
            title: `Attendance register: ${klass.name}, ${MONTHS[mon]} ${year}`,
            subtitle: '/ present · A absent · L late · empty: not taken',
            columns: [
                { header: 'No.', width: 5 },
                { header: 'Surname', type: 'text' },
                { header: 'First name', type: 'text' },
                ...days.map((d) => ({ header: `${DAY[new Date(year, mon, d).getDay()]}\n${d}`, type: 'text' as const, width: 4.5 })),
                { header: 'Present', type: 'number' as const, width: 9 },
                { header: 'Absent', type: 'number' as const, width: 8 },
                { header: 'Late', type: 'number' as const, width: 6 },
                { header: 'Attendance %', type: 'percent' as const, width: 13 },
                { header: 'Reasons', type: 'text' as const, width: 40 },
            ],
            rows,
        }],
    };
}

/** One homework: who handed in, when, and their marks. */
export async function homeworkExport(auth: AuthContext, homeworkId: string): Promise<ExportFile> {
    const hw = await canViewHomework(auth, homeworkId);
    if (!hw) throw new ExportError('Homework not found', 404);

    const [meta, submissions, learners] = await Promise.all([
        prisma.homework.findUnique({ where: { id: homeworkId }, select: { subject: { select: { name: true } }, class: { select: { name: true } } } }),
        prisma.homeworkSubmission.findMany({ where: { homeworkId }, include: { learner: { select: learnerSelect } } }),
        hw.classId ? prisma.learnerProfile.findMany({ where: { classId: hw.classId, user: { isActive: true } }, select: learnerSelect }) : Promise.resolve([]),
    ]);

    const subs = new Map(submissions.map((s) => [s.learnerId, s]));
    const everyone = [...learners, ...submissions.filter((s) => !learners.some((l) => l.id === s.learnerId)).map((s) => s.learner)].sort(byName);
    const rows = everyone.map((l, i) => {
        const s = subs.get(l.id);
        const state = !s ? 'Not handed in' : s.submittedAt > hw.dueDate ? 'Late' : 'Handed in';
        return [i + 1, l.user.lastName, l.user.firstName, state, s ? s.submittedAt.toISOString() : null, s?.grade ?? null, s?.feedback ?? '', s?.note ?? ''];
    });

    const label = [meta?.subject?.name, meta?.class?.name].filter(Boolean).join(' ');
    return {
        fileName: `Homework ${label} ${hw.title}`.slice(0, 120),
        sheets: [{
            name: meta?.class?.name ?? 'Homework',
            title: `${hw.title}${label ? ` (${label})` : ''}`,
            subtitle: `Due ${formatDateTime(hw.dueDate)} · ${submissions.length} of ${everyone.length} handed in`,
            columns: [
                { header: 'No.', width: 5 },
                { header: 'Surname', type: 'text' },
                { header: 'First name', type: 'text' },
                { header: 'Status', type: 'text' },
                { header: 'Handed in', type: 'datetime' },
                { header: 'Mark %', type: 'percent' },
                { header: 'Feedback', type: 'text' },
                { header: "Learner's note", type: 'text' },
            ],
            rows,
        }],
    };
}
