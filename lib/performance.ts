/**
 * Performance analytics for staff. Everyone uses the same maths; what changes is
 * the scope: managers see the whole school, an HOD their department's subjects,
 * a teacher the classes and subjects they teach (and their own register class).
 * Benchmarks (grade and school averages) are aggregates only, never names.
 */
import { prisma } from './prisma';
import type { AuthContext } from './api-auth';
import { canManageSchool } from './permissions';
import { getStaffContext } from './staff-context';
import { teachingPairs, pairKey } from './homework';
import { inTerm, assessmentTerm, parseTermQuery, termDateRange } from './grading';
import { SUPPORT_MARK, diff, gradeOrder, learnerSubjectAverages, levelOf, mean, passRate, round1, summarise } from './performance-math';
import { loadTermCalendar } from './terms-server';
import { fromSaId } from './exports';

export { PASS_MARK, SUPPORT_MARK } from './performance-math';

export type ScopeKind = 'school' | 'department' | 'teacher';

type Scope = {
    kind: ScopeKind;
    label: string;
    /** Null: every class and subject. */
    allows: ((classId: string, subjectId: string) => boolean) | null;
    /** Classes whose register (attendance) this person may see. Null: all. */
    classIds: Set<string> | null;
};

export async function performanceScope(auth: AuthContext): Promise<Scope | null> {
    // HODs have VIEW_ANALYTICS by default for their department; only a grant made to this
    // person (or a school-management role) opens the whole school.
    if (canManageSchool(auth.role) || auth.permissions.includes('VIEW_ANALYTICS')) {
        return { kind: 'school', label: 'Whole school', allows: null, classIds: null };
    }
    if (auth.role !== 'HOD' && auth.role !== 'TEACHER' && !auth.hasTeacherProfile) return null;

    const [ctx, pairs] = await Promise.all([getStaffContext(auth), teachingPairs(auth)]);
    const pairSet = new Set(pairs.map((p) => pairKey(p.classId, p.subjectId)));
    const formClasses = new Set(ctx.formClassIds);
    const isHod = auth.role === 'HOD' && ctx.departmentIdsLed.length > 0;

    let deptSubjects = new Set<string>();
    let deptClasses = new Set<string>();
    if (isHod) {
        const subjects = await prisma.subject.findMany({
            where: { schoolId: auth.schoolId!, departmentId: { in: ctx.departmentIdsLed } },
            select: { id: true, grade: true, classSubjects: { select: { classId: true } } },
        });
        deptSubjects = new Set(subjects.map((s) => s.id));
        const gradesWithoutRows = [...new Set(subjects.filter((s) => s.classSubjects.length === 0).map((s) => s.grade))];
        const gradeClasses = gradesWithoutRows.length
            ? await prisma.class.findMany({ where: { schoolId: auth.schoolId!, grade: { in: gradesWithoutRows } }, select: { id: true } })
            : [];
        deptClasses = new Set([...subjects.flatMap((s) => s.classSubjects.map((c) => c.classId)), ...gradeClasses.map((c) => c.id)]);
    }

    if (!isHod && pairSet.size === 0 && formClasses.size === 0) return null;

    return {
        kind: isHod ? 'department' : 'teacher',
        label: isHod ? 'Your department and your own classes' : 'The classes and subjects you teach',
        allows: (classId, subjectId) => pairSet.has(pairKey(classId, subjectId)) || formClasses.has(classId) || deptSubjects.has(subjectId),
        classIds: new Set<string>([...pairs.map((p) => p.classId), ...formClasses, ...deptClasses]),
    };
}

export type PerformanceFilters = { grade?: string | null; classId?: string | null; subjectId?: string | null };

type Avg = { learnerId: string; classId: string; subjectId: string; avg: number };

export async function performanceReport(auth: AuthContext, scope: Scope, query: URLSearchParams, filters: PerformanceFilters) {
    const schoolId = auth.schoolId!;
    const calendar = await loadTermCalendar(schoolId);
    const period = parseTermQuery(query, new Date(), calendar);
    const currentYear = parseTermQuery(new URLSearchParams(), new Date(), calendar).year;

    /**
     * Who was in which class. This year: current learners in their class now. A past year:
     * the class each learner was in that year (saved at year end), including those who have left.
     */
    async function loadLearners() {
        if (period.year >= currentYear) {
            return prisma.learnerProfile.findMany({
                where: { user: { schoolId, deletedAt: null, isActive: true }, classId: { not: null } },
                select: { id: true, userId: true, classId: true, user: { select: { firstName: true, lastName: true, idNumber: true } } },
            });
        }
        const history = await prisma.learnerClassHistory.findMany({
            where: { schoolId, year: period.year, classId: { not: null } },
            select: { learnerId: true, classId: true },
        });
        const classOf = new Map(history.map((h) => [h.learnerId, h.classId]));
        const profiles = await prisma.learnerProfile.findMany({
            where: { id: { in: [...classOf.keys()] }, user: { schoolId, deletedAt: null } },
            select: { id: true, userId: true, user: { select: { firstName: true, lastName: true, idNumber: true } } },
        });
        return profiles.map((p) => ({ ...p, classId: classOf.get(p.id) ?? null }));
    }

    const [classes, subjects, classSubjects, learners] = await Promise.all([
        prisma.class.findMany({
            where: { schoolId },
            select: { id: true, name: true, grade: true, teacher: { select: { user: { select: { firstName: true, lastName: true } } } } },
        }),
        prisma.subject.findMany({
            where: { schoolId },
            select: {
                id: true, name: true, code: true, grade: true, offering: true,
                department: { select: { name: true } },
                teacher: { select: { user: { select: { firstName: true, lastName: true } } } },
            },
        }),
        prisma.classSubject.findMany({
            where: { class: { schoolId } },
            select: { classId: true, subjectId: true, teacher: { select: { user: { select: { firstName: true, lastName: true } } } } },
        }),
        loadLearners(),
    ]);

    const classById = new Map(classes.map((c) => [c.id, c]));
    const subjectById = new Map(subjects.map((s) => [s.id, s]));
    const learnerById = new Map(learners.map((l) => [l.id, l]));
    const genderOf = new Map(learners.map((l) => [l.id, fromSaId(l.user.idNumber).gender]));
    const personName = (u?: { user: { firstName: string; lastName: string } } | null) => (u ? `${u.user.firstName} ${u.user.lastName}` : null);

    // Every class and subject taught together, and who teaches it.
    const pairs = new Map<string, { classId: string; subjectId: string; teacher: string | null }>();
    for (const cs of classSubjects) {
        pairs.set(pairKey(cs.classId, cs.subjectId), {
            classId: cs.classId,
            subjectId: cs.subjectId,
            teacher: personName(cs.teacher) ?? personName(subjectById.get(cs.subjectId)?.teacher),
        });
    }
    const withRows = new Set(classSubjects.map((cs) => cs.subjectId));
    for (const s of subjects) {
        if (s.offering !== 'COMPULSORY' || withRows.has(s.id)) continue;
        for (const c of classes.filter((k) => k.grade === s.grade)) pairs.set(pairKey(c.id, s.id), { classId: c.id, subjectId: s.id, teacher: personName(s.teacher) });
    }

    const allowed = (classId: string, subjectId: string) => !scope.allows || scope.allows(classId, subjectId);
    const inScope = (classId: string, subjectId: string) => {
        if (!allowed(classId, subjectId)) return false;
        if (filters.classId && classId !== filters.classId) return false;
        if (filters.grade && classById.get(classId)?.grade !== filters.grade) return false;
        if (filters.subjectId && subjectId !== filters.subjectId) return false;
        return true;
    };
    const visiblePairs = [...pairs.values()].filter((p) => inScope(p.classId, p.subjectId));

    // Filter choices: only what this person can see at all.
    const allVisible = [...pairs.values()].filter((p) => allowed(p.classId, p.subjectId));
    const options = {
        grades: [...new Set(allVisible.map((p) => classById.get(p.classId)?.grade).filter((g): g is string => !!g))].sort((a, b) => gradeOrder(a) - gradeOrder(b)),
        classes: [...new Set(allVisible.map((p) => p.classId))]
            .map((id) => classById.get(id))
            .filter((c): c is NonNullable<typeof c> => !!c)
            .map((c) => ({ id: c.id, name: c.name, grade: c.grade }))
            .sort((a, b) => gradeOrder(a.grade) - gradeOrder(b.grade) || a.name.localeCompare(b.name, undefined, { numeric: true })),
        subjects: [...new Set(allVisible.map((p) => p.subjectId))]
            .map((id) => subjectById.get(id))
            .filter((s): s is NonNullable<typeof s> => !!s)
            .map((s) => ({ id: s.id, name: s.name, grade: s.grade }))
            .sort((a, b) => a.name.localeCompare(b.name) || gradeOrder(a.grade) - gradeOrder(b.grade)),
    };

    const subjectIds = [...new Set(visiblePairs.map((p) => p.subjectId))];
    const scopedClassIds = new Set(visiblePairs.map((p) => p.classId));
    const learnersByClass = new Map<string, string[]>();
    for (const l of learners) {
        if (!l.classId) continue;
        const list = learnersByClass.get(l.classId);
        if (list) list.push(l.id);
        else learnersByClass.set(l.classId, [l.id]);
    }
    const canSeeRegister = (classId: string) => !scope.classIds || scope.classIds.has(classId);

    const fetchYear = (year: number) =>
        subjectIds.length
            ? prisma.assessment.findMany({
                  where: {
                      subjectId: { in: subjectIds },
                      OR: [{ year }, { year: null, date: { gte: new Date(Date.UTC(year - 1, 11, 1)), lt: new Date(Date.UTC(year + 1, 1, 1)) } }],
                  },
                  select: {
                      id: true, subjectId: true, date: true, term: true, year: true, weight: true, totalMarks: true, type: true,
                      grades: { select: { learnerId: true, score: true } },
                  },
              })
            : Promise.resolve([]);

    const range = termDateRange(period.term, period.year, calendar);
    const registerLearners = [...scopedClassIds].filter(canSeeRegister).flatMap((id) => learnersByClass.get(id) ?? []);

    const [thisYearRaw, lastYearRaw, attendance] = await Promise.all([
        fetchYear(period.year),
        fetchYear(period.year - 1),
        registerLearners.length
            ? prisma.attendance.groupBy({
                  by: ['learnerId', 'status'],
                  where: { learnerId: { in: registerLearners }, date: { gte: range.from, lt: range.to } },
                  _count: { _all: true },
              })
            : Promise.resolve([]),
    ]);
    const thisYear = thisYearRaw.filter((a) => inTerm(a, null, period.year, calendar));
    const lastYear = lastYearRaw.filter((a) => inTerm(a, period.term, period.year - 1, calendar));

    /**
     * Averages for one term (or the year) of current learners in their current class.
     * `scoped` false gives the benchmark across every class taking the subject.
     */
    const averagesFor = (term: number | null, scoped: boolean): Avg[] =>
        learnerSubjectAverages(thisYear.filter((a) => term == null || assessmentTerm(a, calendar).term === term))
            .map((x) => ({ ...x, classId: learnerById.get(x.learnerId)?.classId ?? '' }))
            .filter((x) => x.classId && (scoped ? inScope(x.classId, x.subjectId) : true));

    const byTerm = new Map<number, Avg[]>([1, 2, 3, 4].map((t) => [t, averagesFor(t, true)]));
    const current = period.term != null ? byTerm.get(period.term)! : averagesFor(null, true);
    const previous = period.term != null && period.term > 1 ? byTerm.get(period.term - 1)! : [];
    const benchmark = period.term != null ? averagesFor(period.term, false) : averagesFor(null, false);
    // Last year, same period, same subjects (whoever took them then; no class split).
    const lastYearAvgs = learnerSubjectAverages(lastYear);

    const attByLearner = new Map<string, { attended: number; total: number; absent: number }>();
    for (const r of attendance) {
        const a = attByLearner.get(r.learnerId) ?? { attended: 0, total: 0, absent: 0 };
        a.total += r._count._all;
        if (r.status === 'PRESENT' || r.status === 'LATE') a.attended += r._count._all;
        if (r.status === 'ABSENT') a.absent += r._count._all;
        attByLearner.set(r.learnerId, a);
    }
    const attendanceRate = (ids: string[]) => {
        let attended = 0, total = 0;
        for (const id of ids) {
            const a = attByLearner.get(id);
            if (a) { attended += a.attended; total += a.total; }
        }
        return total ? round1((attended / total) * 100) : null;
    };
    const learnerAttendance = (id: string) => {
        const a = attByLearner.get(id);
        return a?.total ? (a.attended / a.total) * 100 : null;
    };

    const periodAssessments = thisYear.filter((a) => period.term == null || assessmentTerm(a, calendar).term === period.term);
    const pick = (list: Avg[], f: (x: Avg) => boolean) => list.filter(f).map((x) => x.avg);
    const history = (f: (x: Avg) => boolean) => [1, 2, 3, 4].map((t) => round1(mean(pick(byTerm.get(t)!, f))));

    // ---- By class and subject
    const pairRows = visiblePairs.map((p) => {
        const cls = classById.get(p.classId)!;
        const sub = subjectById.get(p.subjectId)!;
        const f = (x: Avg) => x.classId === p.classId && x.subjectId === p.subjectId;
        const s = summarise(pick(current, f));
        const gradeAvg = round1(mean(pick(benchmark, (x) => x.subjectId === p.subjectId)));
        const assessed = periodAssessments.filter((a) => a.subjectId === p.subjectId && a.grades.some((g) => learnerById.get(g.learnerId)?.classId === p.classId));
        const lastDate = assessed.reduce<Date | null>((m, a) => (!m || a.date > m ? a.date : m), null);
        return {
            id: pairKey(p.classId, p.subjectId),
            classId: p.classId,
            className: cls.name,
            grade: cls.grade,
            subjectId: p.subjectId,
            subjectName: sub.name,
            teacher: p.teacher,
            learners: learnersByClass.get(p.classId)?.length ?? 0,
            ...s,
            change: diff(s.average, round1(mean(pick(previous, f)))),
            gradeAverage: gradeAvg,
            vsGrade: diff(s.average, gradeAvg),
            terms: history(f),
            assessments: assessed.length,
            lastAssessment: lastDate?.toISOString() ?? null,
        };
    });

    // ---- By subject
    const subjectRows = subjectIds.map((id) => {
        const sub = subjectById.get(id)!;
        const rows = pairRows.filter((r) => r.subjectId === id);
        const f = (x: Avg) => x.subjectId === id;
        const s = summarise(pick(current, f));
        const lastYearAvg = round1(mean(lastYearAvgs.filter((x) => x.subjectId === id).map((x) => x.avg)));
        const classAvgs = rows.map((r) => r.average).filter((a): a is number => a != null);
        return {
            id,
            subjectName: sub.name,
            code: sub.code,
            grade: sub.grade,
            department: sub.department?.name ?? null,
            classes: rows.length,
            learners: rows.reduce((n, r) => n + r.learners, 0),
            ...s,
            change: diff(s.average, round1(mean(pick(previous, f)))),
            lastYear: lastYearAvg,
            vsLastYear: diff(s.average, lastYearAvg),
            spread: classAvgs.length > 1 ? round1(Math.max(...classAvgs) - Math.min(...classAvgs)) : null,
            terms: history(f),
            assessments: periodAssessments.filter((a) => a.subjectId === id).length,
        };
    }).sort((a, b) => gradeOrder(a.grade) - gradeOrder(b.grade) || a.subjectName.localeCompare(b.subjectName));

    // ---- By class
    const schoolAvg = round1(mean(benchmark.map((x) => x.avg)));
    const classRows = [...scopedClassIds].map((id) => {
        const cls = classById.get(id)!;
        const ids = learnersByClass.get(id) ?? [];
        const f = (x: Avg) => x.classId === id;
        const own = current.filter(f);
        const perLearner = new Map<string, number[]>();
        for (const x of own) perLearner.set(x.learnerId, [...(perLearner.get(x.learnerId) ?? []), x.avg]);
        const s = summarise(own.map((x) => x.avg));
        const gradeAvg = round1(mean(pick(benchmark, (x) => classById.get(x.classId)?.grade === cls.grade)));
        return {
            id,
            className: cls.name,
            grade: cls.grade,
            classTeacher: personName(cls.teacher),
            learners: ids.length,
            subjects: pairRows.filter((r) => r.classId === id).length,
            average: s.average,
            passRate: s.passRate,
            change: diff(s.average, round1(mean(pick(previous, f)))),
            gradeAverage: gradeAvg,
            vsGrade: diff(s.average, gradeAvg),
            terms: history(f),
            learnersNeedingSupport: [...perLearner.values()].filter((xs) => xs.some((a) => a < SUPPORT_MARK)).length,
            attendance: canSeeRegister(id) ? attendanceRate(ids) : null,
        };
    }).sort((a, b) => gradeOrder(a.grade) - gradeOrder(b.grade) || a.className.localeCompare(b.className, undefined, { numeric: true }));

    // ---- By teacher (not for a teacher looking at their own work)
    const teacherRows = scope.kind === 'teacher' ? [] : [...new Set(pairRows.map((r) => r.teacher ?? 'No teacher'))].map((t) => {
        const rows = pairRows.filter((r) => (r.teacher ?? 'No teacher') === t);
        const keys = new Set(rows.map((r) => r.id));
        const avgs = pick(current, (x) => keys.has(pairKey(x.classId, x.subjectId)));
        const vs = rows.map((r) => r.vsGrade).filter((v): v is number => v != null);
        return {
            id: t,
            teacher: t,
            classesTaught: rows.length,
            learners: rows.reduce((n, r) => n + r.learners, 0),
            average: round1(mean(avgs)),
            passRate: passRate(avgs),
            vsGrade: round1(mean(vs)),
            assessments: rows.reduce((n, r) => n + r.assessments, 0),
            withoutMarks: rows.filter((r) => r.withMarks === 0).length,
        };
    }).sort((a, b) => a.teacher.localeCompare(b.teacher));

    // ---- Learners who need support: a subject below 40%.
    const byLearner = new Map<string, { avg: number; subjectId: string }[]>();
    for (const x of current) byLearner.set(x.learnerId, [...(byLearner.get(x.learnerId) ?? []), { avg: x.avg, subjectId: x.subjectId }]);
    const previousByLearner = new Map<string, number[]>();
    for (const x of previous) previousByLearner.set(x.learnerId, [...(previousByLearner.get(x.learnerId) ?? []), x.avg]);
    const support = [...byLearner.entries()]
        .map(([learnerId, list]) => {
            const l = learnerById.get(learnerId)!;
            const low = list.filter((x) => x.avg < SUPPORT_MARK).sort((a, b) => a.avg - b.avg);
            const avg = round1(mean(list.map((x) => x.avg)));
            return {
                id: learnerId,
                name: `${l.user.firstName} ${l.user.lastName}`,
                className: classById.get(l.classId!)?.name ?? '',
                average: avg,
                change: diff(avg, round1(mean(previousByLearner.get(learnerId) ?? []))),
                subjectsBelow40: low.length,
                lowSubjects: low.map((x) => `${subjectById.get(x.subjectId)?.name ?? '?'} ${Math.round(x.avg)}%`).join(', '),
                attendance: canSeeRegister(l.classId!) ? round1(learnerAttendance(learnerId)) : null,
            };
        })
        .filter((r) => r.subjectsBelow40 > 0)
        .sort((a, b) => b.subjectsBelow40 - a.subjectsBelow40 || (a.average ?? 0) - (b.average ?? 0));

    // ---- Every learner in view, ranked by their average across the subjects in view.
    const learnerRows = [...scopedClassIds]
        .flatMap((cid) => learnersByClass.get(cid) ?? [])
        .filter((id, i, all) => all.indexOf(id) === i)
        .map((learnerId) => {
            const l = learnerById.get(learnerId)!;
            const list = byLearner.get(learnerId) ?? [];
            const sorted = [...list].sort((a, b) => b.avg - a.avg);
            const avg = round1(mean(list.map((x) => x.avg)));
            const name = (x?: { subjectId: string; avg: number }) => (x ? `${subjectById.get(x.subjectId)?.name ?? '?'} ${Math.round(x.avg)}%` : null);
            return {
                id: learnerId,
                userId: (l as { userId?: string }).userId ?? null,
                name: `${l.user.firstName} ${l.user.lastName}`,
                classId: l.classId ?? '',
                className: classById.get(l.classId!)?.name ?? '',
                grade: classById.get(l.classId!)?.grade ?? '',
                gender: genderOf.get(learnerId) ?? null,
                average: avg,
                change: diff(avg, round1(mean(previousByLearner.get(learnerId) ?? []))),
                subjects: list.length,
                best: name(sorted[0]),
                weakest: sorted.length > 1 ? name(sorted[sorted.length - 1]) : null,
                below40: list.filter((x) => x.avg < SUPPORT_MARK).length,
                attendance: canSeeRegister(l.classId!) ? round1(learnerAttendance(learnerId)) : null,
                rank: 0,
            };
        })
        .sort((a, b) => (b.average ?? -1) - (a.average ?? -1) || a.name.localeCompare(b.name));
    let rank = 0;
    for (const [i, r] of learnerRows.entries()) {
        if (r.average == null) continue;
        rank = i > 0 && learnerRows[i - 1].average === r.average ? rank : i + 1;
        r.rank = rank;
    }
    const mostImproved = learnerRows
        .filter((r) => r.change != null && r.change > 0)
        .sort((a, b) => (b.change ?? 0) - (a.change ?? 0))
        .slice(0, 10);

    // ---- Comparisons
    const learnerOverall = new Map<string, number>();
    for (const [id, list] of byLearner) learnerOverall.set(id, mean(list.map((x) => x.avg))!);
    const gender = ['Female', 'Male'].map((g) => {
        const avgs = pick(current, (x) => genderOf.get(x.learnerId) === g);
        return { group: g === 'Female' ? 'Girls' : 'Boys', learners: new Set(current.filter((x) => genderOf.get(x.learnerId) === g).map((x) => x.learnerId)).size, average: round1(mean(avgs)), passRate: passRate(avgs) };
    });
    const bands: { label: string; test: (p: number) => boolean }[] = [
        { label: 'Under 80%', test: (p) => p < 80 },
        { label: '80% to 89%', test: (p) => p >= 80 && p < 90 },
        { label: '90% and over', test: (p) => p >= 90 },
    ];
    const attendanceBands = bands.map((b) => {
        const ids = [...learnerOverall.keys()].filter((id) => {
            const l = learnerById.get(id);
            const rate = l?.classId && canSeeRegister(l.classId) ? learnerAttendance(id) : null;
            return rate != null && b.test(rate);
        });
        const avgs = ids.map((id) => learnerOverall.get(id)!);
        return { group: b.label, learners: ids.length, average: round1(mean(avgs)), passRate: passRate(avgs) };
    });
    const types = [...new Set(periodAssessments.map((a) => a.type))].map((type) => {
        const avgs = learnerSubjectAverages(periodAssessments.filter((a) => a.type === type))
            .filter((x) => { const c = learnerById.get(x.learnerId)?.classId; return !!c && inScope(c, x.subjectId); })
            .map((x) => x.avg);
        return { group: type.charAt(0) + type.slice(1).toLowerCase(), learners: avgs.length, average: round1(mean(avgs)), passRate: passRate(avgs) };
    }).filter((t) => t.learners > 0);

    const levels = [1, 2, 3, 4, 5, 6, 7].map((level) => ({ level, count: current.filter((x) => levelOf(x.avg) === level).length }));
    const termTrend = [1, 2, 3, 4].map((t) => {
        const avgs = byTerm.get(t)!.map((x) => x.avg);
        const lastYearTerm = learnerSubjectAverages(lastYearRaw.filter((a) => inTerm(a, t, period.year - 1, calendar)));
        return {
            term: `Term ${t}`,
            average: round1(mean(avgs)),
            passRate: passRate(avgs),
            lastYear: round1(mean(lastYearTerm.map((x) => x.avg))),
        };
    });

    const overall = summarise(current.map((x) => x.avg));
    const prevOverall = round1(mean(previous.map((x) => x.avg)));
    const lastYearOverall = round1(mean(lastYearAvgs.map((x) => x.avg)));
    const scopedLearnerCount = [...scopedClassIds].reduce((n, id) => n + (learnersByClass.get(id)?.length ?? 0), 0);
    const markedPeriodAssessments = periodAssessments.filter((a) =>
        a.grades.some((g) => { const c = learnerById.get(g.learnerId)?.classId; return !!c && inScope(c, a.subjectId); })
    );

    // ---- Plain-language findings, most important first.
    const insights: { severity: 'error' | 'warning' | 'success' | 'info'; text: string }[] = [];
    const withMarks = pairRows.filter((r) => r.average != null);
    const without = pairRows.filter((r) => r.withMarks === 0);
    if (!current.length) {
        insights.push({ severity: 'info', text: `No marks captured for ${period.label} yet in this view.` });
    }
    const weakest = [...withMarks].filter((r) => (r.passRate ?? 100) < 50).sort((a, b) => (a.passRate ?? 0) - (b.passRate ?? 0));
    if (weakest.length) {
        insights.push({
            severity: 'error',
            text: `${weakest.length} class${weakest.length === 1 ? '' : 'es'} with fewer than half the learners on 50% or more. Lowest: ${weakest.slice(0, 3).map((r) => `${r.className} ${r.subjectName} (${r.passRate}% on 50%+)`).join('; ')}.`,
        });
    }
    const drops = [...subjectRows].filter((s) => (s.change ?? 0) <= -5).sort((a, b) => (a.change ?? 0) - (b.change ?? 0));
    if (drops.length) {
        insights.push({ severity: 'warning', text: `Down since last term: ${drops.slice(0, 4).map((s) => `Grade ${s.grade} ${s.subjectName} ${s.change}`).join(', ')} points.` });
    }
    const gaps = [...subjectRows].filter((s) => (s.spread ?? 0) >= 15).sort((a, b) => (b.spread ?? 0) - (a.spread ?? 0));
    if (gaps.length) {
        insights.push({ severity: 'warning', text: `Big gaps between classes in the same subject: ${gaps.slice(0, 3).map((s) => `Grade ${s.grade} ${s.subjectName} (${s.spread} points)`).join(', ')}. Compare how these classes are taught and assessed.` });
    }
    if (support.length) {
        insights.push({ severity: 'warning', text: `${support.length} learner${support.length === 1 ? '' : 's'} below 40% in at least one subject; ${support.filter((s) => s.subjectsBelow40 >= 3).length} of them in three or more.` });
    }
    const lowBand = attendanceBands[0];
    const highBand = attendanceBands[2];
    if (lowBand.average != null && highBand.average != null && highBand.average - lowBand.average >= 5) {
        insights.push({ severity: 'info', text: `Learners at school 90% of days or more average ${highBand.average}%, against ${lowBand.average}% for those under 80%.` });
    }
    if (without.length && period.term != null) {
        insights.push({ severity: 'info', text: `${without.length} of ${pairRows.length} class subjects have no marks for ${period.label} yet.` });
    }
    const rises = [...subjectRows].filter((s) => (s.change ?? 0) >= 5).sort((a, b) => (b.change ?? 0) - (a.change ?? 0));
    if (rises.length) {
        insights.push({ severity: 'success', text: `Up since last term: ${rises.slice(0, 4).map((s) => `Grade ${s.grade} ${s.subjectName} +${s.change}`).join(', ')} points.` });
    }
    if (overall.average != null && lastYearOverall != null) {
        const d = round1(overall.average - lastYearOverall)!;
        insights.push({ severity: d >= 0 ? 'success' : 'warning', text: `Average ${overall.average}% against ${lastYearOverall}% for the same period last year (${d >= 0 ? '+' : ''}${d} points).` });
    }

    const pastYears = await prisma.learnerClassHistory.findMany({ where: { schoolId }, distinct: ['year'], select: { year: true } });

    return {
        scope: { kind: scope.kind, label: scope.label },
        period: { term: period.term, year: period.year, label: period.label },
        years: [...new Set([currentYear, period.year, ...pastYears.map((p) => p.year)])].sort((a, b) => b - a),
        options,
        kpis: {
            learners: scopedLearnerCount,
            average: overall.average,
            change: diff(overall.average, prevOverall),
            lastYear: lastYearOverall,
            vsLastYear: diff(overall.average, lastYearOverall),
            schoolAverage: scope.kind === 'school' && !filters.classId && !filters.grade && !filters.subjectId ? null : schoolAvg,
            passRate: overall.passRate,
            learnersNeedingSupport: support.length,
            attendance: attendanceRate(registerLearners),
            assessments: markedPeriodAssessments.length,
            pairsWithoutMarks: without.length,
            pairs: pairRows.length,
        },
        insights,
        termTrend,
        levels,
        comparisons: { gender, attendanceBands, types },
        subjects: subjectRows,
        classes: classRows,
        pairs: pairRows,
        teachers: teacherRows,
        support: support.slice(0, 300),
        learners: learnerRows,
        topLearners: learnerRows.filter((r) => r.average != null).slice(0, 10),
        mostImproved,
    };
}

export type PerformanceReport = Awaited<ReturnType<typeof performanceReport>>;
