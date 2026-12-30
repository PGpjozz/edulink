/**
 * What Ask BrightCampus can look up in the school's records. Read-only, and never more than the person asking
 * can already see in the app: the same scope as the Performance page. Learners leave here as codes (lib/ai-names.ts).
 * Left out on purpose: ID numbers, contact details, messages, teachers' names, comments, and reasons for absence or behaviour.
 */
import { z } from 'zod';
import type { AuthContext } from './api-auth';
import type { AiLookup } from './ai-client';
import { NameCodes } from './ai-names';
import { behaviorListWhere } from './behavior';
import { feeAccounts } from './fees';
import { inTerm, parseTermQuery, termDateRange, toPercent } from './grading';
import { staffHomeworkWhere } from './homework';
import { performanceReport, performanceScope } from './performance';
import { gradeOrder, learnerSubjectAverages, mean, round1 } from './performance-math';
import { canManageFinance } from './permissions';
import { prisma } from './prisma';
import { loadTermCalendar } from './terms-server';

const MAX_ROWS = 40;
const DAY_MS = 24 * 60 * 60 * 1000;

const period = {
    term: z.enum(['current', '1', '2', '3', '4', 'year']).describe('A school term, or year for the whole year'),
    year: z.number().describe('Such as 2026, or 0 for this year'),
};
const where = {
    grade: z.string().describe('Such as 8, or empty for every grade'),
    className: z.string().describe('Such as 8A, or empty for every class'),
};
const subjectName = z.string().describe('Such as Mathematics, or empty for every subject');

/** Told to Claude as the result of a lookup, so it can correct itself or explain. */
class LookupProblem extends Error {}

const lookup = <T>(l: { name: string; label: string; description: string; input: z.ZodType<T>; run: (input: T) => Promise<unknown> }): AiLookup => ({
    name: l.name,
    label: l.label,
    description: l.description,
    input: l.input,
    run: async (raw) => {
        const input = l.input.safeParse(raw);
        if (!input.success) return { ok: false, text: 'The input was not valid.' };
        try {
            const result = await l.run(input.data);
            // Leaving out empty values keeps the result short.
            return { ok: true, text: JSON.stringify(result, (_k, v) => (v === null ? undefined : v)) };
        } catch (error) {
            if (error instanceof LookupProblem) return { ok: false, text: error.message };
            console.error(`AI lookup ${l.name}:`, error);
            return { ok: false, text: 'These records could not be read just now.' };
        }
    },
});

const plain = (s: string) => s.toLowerCase().replace(/\b(grade|class)\b/g, '').replace(/[^\p{L}\p{N}]/gu, '');
const firstRows = <T>(rows: T[], max = MAX_ROWS) => ({ showing: `${Math.min(max, rows.length)} of ${rows.length}`, rows: rows.slice(0, max) });

export type SchoolRecords = { names: NameCodes; about: string[]; lookups: AiLookup[] };

export async function schoolRecords(auth: AuthContext, now = new Date()): Promise<SchoolRecords> {
    const schoolId = auth.schoolId as string;
    const [scope, users, allClasses, allSubjects, calendar] = await Promise.all([
        performanceScope(auth),
        prisma.user.findMany({
            where: { schoolId, deletedAt: null },
            select: { firstName: true, lastName: true, isActive: true, learnerProfile: { select: { id: true, classId: true } } },
        }),
        prisma.class.findMany({ where: { schoolId }, select: { id: true, name: true, grade: true } }),
        prisma.subject.findMany({ where: { schoolId }, select: { id: true, name: true, grade: true } }),
        loadTermCalendar(schoolId),
    ]);

    const classes = allClasses
        .filter((c) => scope && (!scope.classIds || scope.classIds.has(c.id)))
        .sort((a, b) => gradeOrder(a.grade) - gradeOrder(b.grade) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    const classById = new Map(classes.map((c) => [c.id, c]));
    const allows = (classId: string, subjectId: string) => !!scope && (!scope.allows || scope.allows(classId, subjectId));
    const subjects = allSubjects.filter((s) => scope && (!scope.allows || classes.some((c) => c.grade === s.grade && allows(c.id, s.id))));
    const subjectById = new Map(subjects.map((s) => [s.id, s]));

    /** A learner without a class is only seen by people who see the whole school. */
    const canSee = (classId: string | null) => (classId ? classById.has(classId) : !!scope && !scope.classIds);
    const learners = users.flatMap((u) => (u.learnerProfile && canSee(u.learnerProfile.classId) ? [{ ...u.learnerProfile, isActive: u.isActive }] : []));
    const learnerById = new Map(learners.map((l) => [l.id, l]));
    const names = new NameCodes(
        users.map((u) => ({
            firstName: u.firstName,
            lastName: u.lastName,
            learnerId: u.learnerProfile?.id ?? null,
            visible: !!u.learnerProfile && learnerById.has(u.learnerProfile.id),
        }))
    );
    const classNameOf = (learnerId: string) => classById.get(learnerById.get(learnerId)?.classId ?? '')?.name ?? null;

    const periodOf = (p: { term: string; year: number }) => {
        const query = new URLSearchParams();
        if (p.term !== 'current') query.set('term', p.term);
        if (p.year) query.set('year', String(p.year));
        return { query, ...parseTermQuery(query, now, calendar) };
    };

    /** The classes meant by a grade and class name. */
    const classesFor = (w: { grade: string; className: string }) => {
        const grade = plain(w.grade);
        const name = plain(w.className);
        const found = classes.filter((c) => (!grade || plain(c.grade) === grade) && (!name || plain(c.name) === name || plain(c.grade + c.name) === name));
        if (!found.length) throw new LookupProblem(`There is no such grade or class among those this person can see. Theirs are: ${classes.map((c) => c.name).join(', ') || 'none'}.`);
        return found;
    };
    const subjectsFor = (name: string, among: typeof classes) => {
        const wanted = plain(name);
        const grades = new Set(among.map((c) => c.grade));
        const inGrades = subjects.filter((s) => grades.has(s.grade));
        const exact = inGrades.filter((s) => plain(s.name) === wanted);
        const found = exact.length ? exact : inGrades.filter((s) => plain(s.name).includes(wanted));
        if (!found.length) throw new LookupProblem(`There is no such subject among those this person can see. Theirs are: ${[...new Set(inGrades.map((s) => s.name))].join(', ') || 'none'}.`);
        return found;
    };
    const activeIn = (among: typeof classes) => {
        const ids = new Set(among.map((c) => c.id));
        return learners.filter((l) => l.isActive && l.classId && ids.has(l.classId));
    };

    const lookups = [
        lookup({
            name: 'results',
            label: 'marks',
            description:
                'Marks, all as percentages, with changes in percentage points. "summary" gives averages, pass rates (share on 50% or more), trends and comparisons by subject, class, and class with subject. ' +
                'The other views list learners by their average over the chosen subjects: "needs_support" (below 40% in a subject), "lowest", "highest", "most_improved" and "biggest_drop" (since the term before).',
            input: z.object({ view: z.enum(['summary', 'needs_support', 'lowest', 'highest', 'most_improved', 'biggest_drop']), ...period, ...where, subject: subjectName }),
            run: async (input) => {
                const among = classesFor(input);
                if (input.className && among.length > 1) throw new LookupProblem(`Give the grade too. That class name is used in: ${among.map((c) => `grade ${c.grade}`).join(', ')}.`);
                const chosen = input.subject ? subjectsFor(input.subject, among) : null;
                if (chosen && chosen.length > 1 && input.view !== 'summary') {
                    throw new LookupProblem(`Look up one at a time: ${chosen.map((s) => `${s.name} in grade ${s.grade}`).join(', ')}.`);
                }
                const oneSubject = chosen?.length === 1 ? chosen[0] : null;
                const report = await performanceReport(auth, scope!, periodOf(input).query, {
                    grade: input.grade ? among[0].grade : null,
                    classId: input.className ? among[0].id : null,
                    subjectId: oneSubject?.id ?? null,
                });
                const base = { period: report.period.label };

                if (input.view === 'summary') {
                    const wanted = (subjectId: string) => !chosen || chosen.some((s) => s.id === subjectId);
                    const wholeView = !chosen || oneSubject;
                    const { kpis } = report;
                    return {
                        ...base,
                        ...(wholeView && {
                            overall: {
                                learners: kpis.learners, average: kpis.average, passRate: kpis.passRate, changeSinceLastTerm: kpis.change,
                                samePeriodLastYear: kpis.lastYear, learnersBelow40InASubject: kpis.learnersNeedingSupport,
                                attendancePercent: kpis.attendance, classSubjectsWithoutMarks: kpis.pairsWithoutMarks,
                            },
                            terms: report.termTrend,
                            findings: report.insights.map((i) => i.text),
                            byAttendance: report.comparisons.attendanceBands,
                        }),
                        subjects: firstRows(
                            report.subjects.filter((s) => wanted(s.id)).map((s) => ({
                                subject: s.subjectName, grade: s.grade, average: s.average, passRate: s.passRate, below40: s.below40,
                                changeSinceLastTerm: s.change, vsLastYear: s.vsLastYear, gapBetweenClasses: s.spread, terms: s.terms,
                            }))
                        ),
                        ...(wholeView && {
                            classes: firstRows(
                                report.classes.map((c) => ({
                                    class: c.className, learners: c.learners, average: c.average, passRate: c.passRate, changeSinceLastTerm: c.change,
                                    vsGrade: c.vsGrade, learnersBelow40InASubject: c.learnersNeedingSupport, attendancePercent: c.attendance,
                                }))
                            ),
                        }),
                        classSubjectsLowestFirst: firstRows(
                            report.pairs
                                .filter((p) => wanted(p.subjectId))
                                .sort((a, b) => (a.average ?? 101) - (b.average ?? 101))
                                .map((p) => ({ class: p.className, subject: p.subjectName, average: p.average, passRate: p.passRate, below40: p.below40, vsGrade: p.vsGrade, assessments: p.assessments }))
                        ),
                    };
                }

                if (input.view === 'needs_support') {
                    return {
                        ...base,
                        learners: firstRows(
                            report.support.map((l) => ({
                                learner: names.learner(l.id), class: l.className, average: l.average, changeSinceLastTerm: l.change,
                                below40In: l.lowSubjects, attendancePercent: l.attendance,
                            }))
                        ),
                    };
                }
                const marked = report.learners.filter((l) => l.average != null);
                const change = (l: { change: number | null }) => l.change ?? 0;
                const ranked =
                    input.view === 'lowest' ? [...marked].reverse()
                    : input.view === 'most_improved' ? marked.filter((l) => change(l) > 0).sort((a, b) => change(b) - change(a))
                    : input.view === 'biggest_drop' ? marked.filter((l) => change(l) < 0).sort((a, b) => change(a) - change(b))
                    : marked;
                return {
                    ...base,
                    learners: firstRows(
                        ranked.map((l) => ({
                            learner: names.learner(l.id), class: l.className, average: l.average, changeSinceLastTerm: l.change,
                            best: l.best, weakest: l.weakest, subjectsBelow40: l.below40, attendancePercent: l.attendance,
                        }))
                    ),
                };
            },
        }),
        lookup({
            name: 'learner',
            label: 'a learner’s record',
            description: 'One learner by code, such as Learner_1: marks per subject and assessment, attendance, homework, merits and demerits. When a typed name fits several learners, it lists them with their classes instead.',
            input: z.object({ learner: z.string().describe('The code, such as Learner_1'), ...period }),
            run: async (input) => {
                const ids = names.learnersFor(input.learner);
                if (!ids.length) throw new LookupProblem('This person cannot see a learner by that name. The name may be spelled differently, or the learner may not be in their classes.');
                if (ids.length > 1) {
                    return { severalLearnersShareThisName: firstRows(ids.map((id) => ({ learner: names.learner(id), class: classNameOf(id) })), 15) };
                }
                const [learnerId] = ids;
                const { term, year, label } = periodOf(input);
                const range = termDateRange(term, year, calendar);
                const learner = learnerById.get(learnerId)!;
                // The subjects this person may see for the learner, through the class the learner is in now.
                const visibleSubjects = subjects.filter((s) => !scope!.allows || (learner.classId && allows(learner.classId, s.id))).map((s) => s.id);

                const [assessments, attendance, homework, behaviour] = await Promise.all([
                    prisma.assessment.findMany({
                        where: { subjectId: { in: visibleSubjects }, grades: { some: { learnerId } } },
                        select: {
                            subjectId: true, title: true, type: true, date: true, term: true, year: true, weight: true, totalMarks: true,
                            grades: { where: { learnerId }, select: { learnerId: true, score: true } },
                        },
                        orderBy: { date: 'asc' },
                    }),
                    prisma.attendance.groupBy({ by: ['status'], where: { learnerId, date: { gte: range.from, lt: range.to } }, _count: { _all: true } }),
                    learner.classId
                        ? prisma.homework.findMany({
                              where: { AND: [await staffHomeworkWhere(auth), { classId: learner.classId, dueDate: { gte: range.from, lt: range.to < now ? range.to : now } }] },
                              select: { subjectId: true, submissions: { where: { learnerId }, select: { id: true } } },
                          })
                        : [],
                    prisma.behaviorRecord.groupBy({
                        by: ['type', 'category'],
                        where: { AND: [(await behaviorListWhere(auth)) ?? { id: '' }, { learnerId, createdAt: { gte: range.from, lt: range.to } }] },
                        _count: { _all: true },
                    }),
                ]);
                const inPeriod = assessments.filter((a) => inTerm(a, term, year, calendar));
                const averages = learnerSubjectAverages(inPeriod);
                return {
                    learner: names.learner(learnerId),
                    class: classNameOf(learnerId),
                    period: label,
                    averageAcrossSubjects: round1(mean(averages.map((a) => a.avg))),
                    subjects: averages.map((a) => ({
                        subject: subjectById.get(a.subjectId)?.name,
                        average: round1(a.avg),
                        assessments: inPeriod
                            .filter((x) => x.subjectId === a.subjectId)
                            .slice(-12)
                            .map((x) => ({ title: names.hide(x.title), type: x.type, date: x.date.toISOString().slice(0, 10), percent: round1(toPercent(x.grades[0].score, x.totalMarks)), weight: x.weight })),
                    })),
                    attendanceDays: Object.fromEntries(attendance.map((a) => [a.status, a._count._all])),
                    homework: { due: homework.length, handedInInTheApp: homework.filter((h) => h.submissions.length).length },
                    behaviour: behaviour.map((b) => ({ type: b.type, category: names.hide(b.category), times: b._count._all })),
                };
            },
        }),
        lookup({
            name: 'attendance',
            label: 'attendance',
            description: 'Attendance from the registers: percentage and days absent for each class, the last day each class had a register, and the learners who were absent most.',
            input: z.object({ ...period, lastDays: z.number().describe('Only this many days back from today, or 0 to use the term'), ...where }),
            run: async (input) => {
                const among = classesFor(input);
                const chosen = activeIn(among);
                const { term, year, label } = periodOf(input);
                const days = Math.min(366, Math.max(0, Math.round(input.lastDays)));
                const range = days ? { from: new Date(now.getTime() - days * DAY_MS), to: now } : termDateRange(term, year, calendar);
                const rows = await prisma.attendance.groupBy({
                    by: ['learnerId', 'status'],
                    where: { learnerId: { in: chosen.map((l) => l.id) }, date: { gte: range.from, lt: range.to } },
                    _count: { _all: true },
                    _max: { date: true },
                });
                const byLearner = new Map<string, { absent: number; late: number; total: number }>();
                const byClass = new Map<string, { absent: number; attended: number; total: number; last: Date | null }>();
                for (const r of rows) {
                    const n = r._count._all;
                    const l = byLearner.get(r.learnerId) ?? { absent: 0, late: 0, total: 0 };
                    const classId = learnerById.get(r.learnerId)!.classId!;
                    const c = byClass.get(classId) ?? { absent: 0, attended: 0, total: 0, last: null };
                    l.total += n;
                    c.total += n;
                    if (r.status === 'ABSENT') { l.absent += n; c.absent += n; }
                    if (r.status === 'LATE') l.late += n;
                    if (r.status === 'PRESENT' || r.status === 'LATE') c.attended += n;
                    if (r._max.date && (!c.last || r._max.date > c.last)) c.last = r._max.date;
                    byLearner.set(r.learnerId, l);
                    byClass.set(classId, c);
                }
                return {
                    period: days ? `Last ${days} days` : label,
                    classes: firstRows(
                        among.map((c) => {
                            const a = byClass.get(c.id);
                            return {
                                class: c.name,
                                attendancePercent: a ? round1((a.attended / a.total) * 100) : 'no register taken',
                                daysAbsent: a?.absent ?? null,
                                lastRegister: a?.last?.toISOString().slice(0, 10) ?? null,
                            };
                        }),
                        80
                    ),
                    mostAbsent: firstRows(
                        [...byLearner].filter(([, a]) => a.absent > 0).sort(([, a], [, b]) => b.absent - a.absent).map(([id, a]) => ({
                            learner: names.learner(id), class: classNameOf(id), daysAbsent: a.absent, daysLate: a.late, daysMarked: a.total,
                        })),
                        25
                    ),
                };
            },
        }),
        lookup({
            name: 'homework',
            label: 'homework',
            description: 'Homework that was due: how many learners handed in through the app, and the learners who missed the most. Work handed in on paper is not counted.',
            input: z.object({ lastDays: z.number().describe('How many days back from today, such as 30'), ...where, subject: subjectName }),
            run: async (input) => {
                const among = classesFor(input);
                const chosen = input.subject ? subjectsFor(input.subject, among) : null;
                const days = Math.min(366, Math.max(1, Math.round(input.lastDays)));
                const found = await prisma.homework.findMany({
                    where: {
                        AND: [
                            await staffHomeworkWhere(auth),
                            {
                                classId: { in: among.map((c) => c.id) },
                                dueDate: { gte: new Date(now.getTime() - days * DAY_MS), lt: now },
                                ...(chosen && { subjectId: { in: chosen.map((s) => s.id) } }),
                            },
                        ],
                    },
                    select: { title: true, dueDate: true, classId: true, subject: { select: { name: true } }, submissions: { select: { learnerId: true } } },
                    orderBy: { dueDate: 'desc' },
                    take: 300,
                });
                const missed = new Map<string, { missed: number; due: number }>();
                const rows = found.map((h) => {
                    const inClass = learners.filter((l) => l.isActive && l.classId === h.classId);
                    const handedIn = new Set(h.submissions.map((s) => s.learnerId));
                    for (const l of inClass) {
                        const m = missed.get(l.id) ?? { missed: 0, due: 0 };
                        m.due++;
                        if (!handedIn.has(l.id)) m.missed++;
                        missed.set(l.id, m);
                    }
                    return {
                        title: names.hide(h.title), subject: h.subject?.name ?? null, class: classById.get(h.classId!)!.name, due: h.dueDate.toISOString().slice(0, 10),
                        handedIn: `${inClass.filter((l) => handedIn.has(l.id)).length} of ${inClass.length}`,
                    };
                });
                return {
                    period: `Last ${days} days`,
                    homework: firstRows(rows),
                    missedMost: firstRows(
                        [...missed].filter(([, m]) => m.missed > 0).sort(([, a], [, b]) => b.missed - a.missed).map(([id, m]) => ({ learner: names.learner(id), class: classNameOf(id), missed: `${m.missed} of ${m.due}` })),
                        25
                    ),
                };
            },
        }),
        lookup({
            name: 'behaviour',
            label: 'behaviour',
            description: 'Merits and demerits: how many there were in each category, and the learners with the most of each. The reasons are not included.',
            input: z.object({ ...period, ...where }),
            run: async (input) => {
                const { term, year, label } = periodOf(input);
                const range = termDateRange(term, year, calendar);
                const rows = await prisma.behaviorRecord.groupBy({
                    by: ['learnerId', 'type', 'category'],
                    where: {
                        AND: [
                            (await behaviorListWhere(auth)) ?? { id: '' },
                            { learnerId: { in: activeIn(classesFor(input)).map((l) => l.id) }, createdAt: { gte: range.from, lt: range.to } },
                        ],
                    },
                    _count: { _all: true },
                });
                const summary = (type: 'MERIT' | 'DEMERIT') => {
                    const categories = new Map<string, number>();
                    const perLearner = new Map<string, number>();
                    for (const r of rows.filter((x) => x.type === type)) {
                        categories.set(r.category, (categories.get(r.category) ?? 0) + r._count._all);
                        perLearner.set(r.learnerId, (perLearner.get(r.learnerId) ?? 0) + r._count._all);
                    }
                    const most = <K>(m: Map<K, number>) => [...m].sort(([, a], [, b]) => b - a);
                    return {
                        categories: most(categories).slice(0, 15).map(([c, times]) => ({ category: names.hide(c), times })),
                        learnersWithMost: firstRows(most(perLearner).map(([id, times]) => ({ learner: names.learner(id), class: classNameOf(id), times })), 15),
                    };
                };
                return { period: label, merits: summary('MERIT'), demerits: summary('DEMERIT') };
            },
        }),
        ...(canManageFinance(auth)
            ? [
                  lookup({
                      name: 'fees',
                      label: 'school fee totals',
                      description: 'School fees in rand, as totals for each grade only: billed, paid, still owed, overdue, and how many learners owe. It does not say who owes.',
                      input: z.object({}),
                      run: async () => {
                          const totals = new Map<string, { learners: number; learnersWhoOwe: number; billed: number; paid: number; owed: number; overdue: number }>();
                          for (const a of await feeAccounts(schoolId, now)) {
                              const t = totals.get(a.grade) ?? { learners: 0, learnersWhoOwe: 0, billed: 0, paid: 0, owed: 0, overdue: 0 };
                              t.learners++;
                              if (a.outstanding > 0) t.learnersWhoOwe++;
                              t.billed += a.billed;
                              t.paid += a.paid;
                              t.owed += a.outstanding;
                              t.overdue += a.overdue;
                              totals.set(a.grade, t);
                          }
                          return [...totals].sort(([a], [b]) => gradeOrder(a) - gradeOrder(b)).map(([grade, t]) => ({
                              grade, ...t, billed: Math.round(t.billed), paid: Math.round(t.paid), owed: Math.round(t.owed), overdue: Math.round(t.overdue),
                          }));
                      },
                  }),
              ]
            : []),
    ];

    const current = parseTermQuery(new URLSearchParams(), now, calendar);
    return {
        names,
        about: [
            `Today: ${now.toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' })}, ${current.label}`,
            `Records they can see: ${scope ? scope.label : 'none, because they are not linked to any classes or subjects'}`,
            ...(classes.length ? [`Their classes: ${classes.map((c) => c.name).join(', ')}`, `Their subjects: ${[...new Set(subjects.map((s) => s.name))].sort().join(', ')}`] : []),
        ],
        lookups,
    };
}
