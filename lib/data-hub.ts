/**
 * The Data hub: what school managers should act on, from marks, registers, behaviour and fees together.
 * Marks come from the Performance report, so both pages always show the same figures.
 */
import type { AuthContext } from './api-auth';
import {
    absenceByWeekday, attendanceRate, registersByClass, warningSigns, weeklyAttendance, worstWeekday, type RegisterRow,
} from './data-hub-math';
import { feeAccounts } from './fees';
import { formatMoney } from './format';
import { parseTermQuery, termDateRange } from './grading';
import { performanceReport, performanceScope } from './performance';
import { diff, gradeOrder } from './performance-math';
import { canManageFinance, canManageSchool } from './permissions';
import { prisma } from './prisma';
import { loadTermCalendar } from './terms-server';

export type HubTab = 'learners' | 'attendance' | 'records' | 'behaviour' | 'fees';
export type HubAction = { severity: 'error' | 'warning' | 'info' | 'success'; text: string; tab?: HubTab; href?: string; button?: string };

const people = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The calendar day a register was saved for (saved as midnight, server time). */
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Null when this person does not manage the school. Covers this year only: past years are on Performance. */
export async function dataHub(auth: AuthContext, input: { term: string | null; grade: string | null }, now = new Date()) {
    if (!canManageSchool(auth.role)) return null;
    const schoolId = auth.schoolId!;
    const calendar = await loadTermCalendar(schoolId);
    const query = new URLSearchParams(input.term ? { term: input.term } : {});
    const period = parseTermQuery(query, now, calendar);
    const range = termDateRange(period.term, period.year, calendar);
    const before = period.term != null && period.term > 1 ? termDateRange(period.term - 1, period.year, calendar) : null;
    const from = before?.from ?? range.from;
    const inGrade = (g: string) => !input.grade || g === input.grade;
    const scope = (await performanceScope(auth))!;

    const [report, allClasses, learners, registers, attendance, behaviour, fees] = await Promise.all([
        performanceReport(auth, scope, query, { grade: input.grade }),
        prisma.class.findMany({
            where: { schoolId },
            select: { id: true, name: true, grade: true, teacher: { select: { user: { select: { id: true, firstName: true, lastName: true } } } } },
        }),
        prisma.learnerProfile.findMany({
            where: { user: { schoolId, isActive: true, deletedAt: null } },
            select: { id: true, grade: true, classId: true, parentIds: true, user: { select: { firstName: true, lastName: true } } },
        }),
        // Counted in the database: a big school has tens of thousands of register entries a term.
        prisma.$queryRaw<{ classId: string; date: Date; status: string; count: number }[]>`
            SELECT l."classId", a."date", a."status", COUNT(*)::int AS "count"
            FROM "attendance" a
            JOIN "learner_profiles" l ON l."id" = a."learnerId"
            JOIN "users" u ON u."id" = l."userId"
            WHERE u."schoolId" = ${schoolId} AND u."isActive" AND u."deletedAt" IS NULL AND l."classId" IS NOT NULL
              AND a."date" >= ${from} AND a."date" < ${range.to}
            GROUP BY 1, 2, 3`,
        prisma.attendance.groupBy({
            by: ['learnerId', 'status'],
            where: { learner: { user: { schoolId, isActive: true, deletedAt: null } }, date: { gte: range.from, lt: range.to } },
            _count: { _all: true },
        }),
        prisma.behaviorRecord.groupBy({
            by: ['learnerId', 'type', 'category'],
            where: { learner: { user: { schoolId, isActive: true, deletedAt: null } }, createdAt: { gte: range.from, lt: range.to } },
            _count: { _all: true },
        }),
        canManageFinance(auth) ? feeAccounts(schoolId, now) : null,
    ]);

    const parentIds = [...new Set(learners.flatMap((l) => l.parentIds))];
    const parents = new Map(
        (parentIds.length
            ? await prisma.user.findMany({ where: { id: { in: parentIds }, schoolId, isActive: true, deletedAt: null }, select: { id: true, firstName: true, lastName: true } })
            : []
        ).map((p) => [p.id, { id: p.id, name: `${p.firstName} ${p.lastName}` }])
    );

    const classes = allClasses
        .filter((c) => inGrade(c.grade))
        .sort((a, b) => gradeOrder(a.grade) - gradeOrder(b.grade) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    const classById = new Map(classes.map((c) => [c.id, c]));
    const shown = learners.filter((l) => inGrade((l.classId && allClasses.find((c) => c.id === l.classId)?.grade) || l.grade));
    const shownIds = new Set(shown.map((l) => l.id));

    // ---- Attendance
    const rows: (RegisterRow & { date: Date })[] = registers.map((r) => ({ ...r, day: dayOf(r.date) }));
    const current = rows.filter((r) => r.date >= range.from);
    const own = current.filter((r) => classById.has(r.classId));
    const previousRate = before ? attendanceRate(rows.filter((r) => r.date < before.to && classById.has(r.classId))) : null;
    const rate = attendanceRate(own);
    const weekdays = absenceByWeekday(own);
    const learnersIn = new Map<string, number>();
    for (const l of shown) if (l.classId) learnersIn.set(l.classId, (learnersIn.get(l.classId) ?? 0) + 1);
    const byClass = registersByClass(classes.map((c) => c.id), own, current.map((r) => r.day));
    const classRows = classes
        .filter((c) => learnersIn.has(c.id)) // a class without learners has no register to take
        .map((c) => ({
            id: c.id,
            className: c.name,
            grade: c.grade,
            teacher: c.teacher ? `${c.teacher.user.firstName} ${c.teacher.user.lastName}` : null,
            teacherUserId: c.teacher?.user.id ?? null,
            learners: learnersIn.get(c.id)!,
            ...byClass.get(c.id)!,
        }));
    const schoolDays = classRows[0]?.expected ?? 0;

    const attendanceOf = new Map<string, { attended: number; absent: number; total: number }>();
    for (const r of attendance) {
        const a = attendanceOf.get(r.learnerId) ?? { attended: 0, absent: 0, total: 0 };
        a.total += r._count._all;
        if (r.status === 'PRESENT' || r.status === 'LATE') a.attended += r._count._all;
        if (r.status === 'ABSENT') a.absent += r._count._all;
        attendanceOf.set(r.learnerId, a);
    }

    // ---- Behaviour
    const demerits = new Map<string, number>();
    const categories = new Map<string, { category: string; merits: number; demerits: number }>();
    for (const b of behaviour) {
        if (!shownIds.has(b.learnerId)) continue;
        const n = b._count._all;
        const c = categories.get(b.category) ?? { category: b.category, merits: 0, demerits: 0 };
        if (b.type === 'MERIT') c.merits += n;
        else {
            c.demerits += n;
            demerits.set(b.learnerId, (demerits.get(b.learnerId) ?? 0) + n);
        }
        categories.set(b.category, c);
    }
    const categoryRows = [...categories.values()].sort((a, b) => b.merits + b.demerits - (a.merits + a.demerits));

    // ---- Learners to follow up
    const marksOf = new Map(report.learners.map((l) => [l.id, l]));
    const followUp = shown
        .map((l) => {
            const m = marksOf.get(l.id);
            const a = attendanceOf.get(l.id) ?? null;
            const signs = warningSigns({
                attendance: a, subjectsBelow40: m?.below40 ?? 0, average: m?.average ?? null, change: m?.change ?? null, demerits: demerits.get(l.id) ?? 0,
            });
            return {
                id: l.id,
                name: `${l.user.firstName} ${l.user.lastName}`,
                className: (l.classId && classById.get(l.classId)?.name) || 'Not in a class',
                signs,
                signCount: signs.length,
                average: m?.average ?? null,
                change: m?.change ?? null,
                attendance: a?.total ? Math.round((a.attended / a.total) * 1000) / 10 : null,
                daysAbsent: a?.absent ?? 0,
                demerits: demerits.get(l.id) ?? 0,
                parents: l.parentIds.flatMap((id) => parents.get(id) ?? []),
            };
        })
        .filter((l) => l.signCount > 0)
        .sort((a, b) => b.signCount - a.signCount || (a.attendance ?? 101) - (b.attendance ?? 101) || (a.average ?? 101) - (b.average ?? 101) || a.name.localeCompare(b.name));

    // ---- Missing marks
    const noMarks = report.pairs
        .filter((p) => p.withMarks === 0 && p.learners > 0)
        .map((p) => ({ id: p.id, className: p.className, grade: p.grade, subjectName: p.subjectName, teacher: p.teacher, learners: p.learners }));
    const pairs = report.pairs.filter((p) => p.learners > 0).length;

    // ---- Fees by grade (as things stand today, not by term)
    const feeTotals = new Map<string, { grade: string; learners: number; owing: number; billed: number; paid: number; owed: number; overdue: number }>();
    for (const a of fees ?? []) {
        if (!inGrade(a.grade)) continue;
        const t = feeTotals.get(a.grade) ?? { grade: a.grade, learners: 0, owing: 0, billed: 0, paid: 0, owed: 0, overdue: 0 };
        t.learners++;
        if (a.outstanding > 0) t.owing++;
        t.billed += a.billed;
        t.paid += a.paid;
        t.owed += a.outstanding;
        t.overdue += a.overdue;
        feeTotals.set(a.grade, t);
    }
    const feeRows = [...feeTotals.values()].sort((a, b) => gradeOrder(a.grade) - gradeOrder(b.grade));
    const sum = (key: 'owed' | 'overdue' | 'owing') => feeRows.reduce((n, r) => n + r[key], 0);

    // ---- What to do, most urgent first
    const actions: HubAction[] = [];
    const urgent = followUp.filter((l) => l.signCount >= 2).length;
    const gaps = classRows.filter((c) => c.missing > 0);
    const noParent = shown.filter((l) => !l.parentIds.some((id) => parents.has(id))).length;
    const attendanceChange = diff(rate, previousRate);
    const worst = worstWeekday(weekdays);
    if (urgent) actions.push({ severity: 'error', text: `${people(urgent, 'learner shows', 'learners show')} two or more warning signs. Start with them.`, tab: 'learners', button: 'See who' });
    if (!own.length && classRows.length) {
        actions.push({ severity: 'warning', text: `No registers were taken for ${period.label}, so attendance can't be worked out.`, tab: 'records', button: 'See classes' });
    } else if (gaps.length) {
        const most = gaps.reduce((m, c) => (c.missing > m.missing ? c : m));
        actions.push({ severity: 'warning', text: `${people(gaps.length, 'class', 'classes')} missed registers. Most: ${most.className}, ${most.missing} of ${schoolDays} days.`, tab: 'records', button: 'See classes' });
    }
    if (noMarks.length) actions.push({ severity: 'warning', text: `${noMarks.length} of ${people(pairs, 'class subject')} have no marks for ${period.label}.`, tab: 'records', button: 'See which' });
    if (attendanceChange != null && Math.abs(attendanceChange) >= 1) {
        actions.push({
            severity: attendanceChange < 0 ? 'warning' : 'success',
            text: `Attendance is ${attendanceChange < 0 ? 'down' : 'up'} ${Math.abs(attendanceChange)} points since Term ${period.term! - 1}, to ${rate}%.`, tab: 'attendance', button: 'See attendance',
        });
    }
    if (worst) actions.push({ severity: 'info', text: `${worst.day}s stand out: ${worst.absent}% of learners are absent, against ${worst.usual}% on other days.`, tab: 'attendance', button: 'See attendance' });
    if (fees && sum('overdue') > 0) actions.push({ severity: 'info', text: `${formatMoney(sum('overdue'), { whole: true })} in school fees is overdue.`, tab: 'fees', button: 'See fees' });
    if (noParent) actions.push({ severity: 'info', text: `${people(noParent, 'learner has', 'learners have')} no parent linked, so nobody at home gets alerts.`, href: '/dashboard/principal/learners?show=noParent', button: 'Open learners' });

    return {
        period: { term: period.term, year: period.year, label: period.label },
        grades: [...new Set(allClasses.map((c) => c.grade))].sort((a, b) => gradeOrder(a) - gradeOrder(b)),
        kpis: {
            learners: shown.length,
            followUp: followUp.length,
            urgent,
            attendance: rate,
            attendanceChange,
            average: report.kpis.average,
            averageChange: report.kpis.change,
            registersTaken: classRows.reduce((n, c) => n + c.taken, 0),
            registersExpected: classRows.reduce((n, c) => n + c.expected, 0),
            pairsWithMarks: pairs - noMarks.length,
            pairs,
            merits: categoryRows.reduce((n, c) => n + c.merits, 0),
            demerits: categoryRows.reduce((n, c) => n + c.demerits, 0),
            feesOwed: fees ? sum('owed') : null,
            learnersOwing: fees ? sum('owing') : null,
        },
        actions,
        followUp,
        attendance: { weekly: weeklyAttendance(own), weekdays },
        classes: classRows,
        noMarks,
        behaviour: categoryRows,
        fees: fees ? feeRows : null,
    };
}

export type DataHub = NonNullable<Awaited<ReturnType<typeof dataHub>>>;
