import { prisma } from '@/lib/prisma';
import { fromSaId } from '@/lib/exports';

export type LearnerOverviewRow = {
    id: string; // learner profile id
    userId: string;
    firstName: string;
    lastName: string;
    idNumber: string | null;
    birthDate: string | null;
    age: number | null;
    gender: string | null;
    grade: string;
    classId: string | null;
    className: string | null;
    enrolled: string;
    isActive: boolean;
    parents: { name: string; phone: string; email: string }[];
    /** Present or late, out of days marked, this year. Null when no register was taken. */
    attendanceRate: number | null;
    daysMarked: number;
    absentLast30: number;
    /** Mean of the learner's marks this year, each as a percentage of its total. */
    averageMark: number | null;
    marksCount: number;
    merits: number;
    demerits: number;
    feesOwed: number;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

function ageOn(birth: string | null, today: Date) {
    if (!birth) return null;
    const [y, m, d] = birth.split('-').map(Number);
    let age = today.getFullYear() - y;
    if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) age--;
    return age >= 0 && age < 40 ? age : null;
}

/** Every learner in the school with the figures a principal sorts and filters by. */
export async function learnerOverview(schoolId: string, today = new Date()): Promise<LearnerOverviewRow[]> {
    const yearStart = new Date(Date.UTC(today.getFullYear(), 0, 1));
    const thirtyDaysAgo = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);
    const inSchool = { user: { schoolId, deletedAt: null } };

    const [learners, attendance, recentAbsences, marks, behaviour, invoices] = await Promise.all([
        prisma.learnerProfile.findMany({
            where: inSchool,
            select: {
                id: true,
                userId: true,
                grade: true,
                classId: true,
                parentIds: true,
                enrollmentDate: true,
                class: { select: { name: true } },
                user: { select: { firstName: true, lastName: true, idNumber: true, isActive: true } },
            },
            orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }],
        }),
        prisma.attendance.groupBy({
            by: ['learnerId', 'status'],
            where: { learner: inSchool, date: { gte: yearStart } },
            _count: { _all: true },
        }),
        prisma.attendance.groupBy({
            by: ['learnerId'],
            where: { learner: inSchool, date: { gte: thirtyDaysAgo }, status: 'ABSENT' },
            _count: { _all: true },
        }),
        prisma.grade.findMany({
            where: { learner: inSchool, assessment: { date: { gte: yearStart } } },
            select: { learnerId: true, score: true, assessment: { select: { totalMarks: true } } },
        }),
        prisma.behaviorRecord.groupBy({
            by: ['learnerId', 'type'],
            where: { learner: inSchool, createdAt: { gte: yearStart } },
            _sum: { points: true },
        }),
        prisma.feeInvoice.findMany({
            where: { schoolId, status: { not: 'VOID' } },
            select: { learnerId: true, amount: true },
        }),
    ]);
    const payments = await prisma.payment.findMany({
        where: { status: 'COMPLETED', OR: [{ schoolId }, { invoice: { schoolId } }] },
        select: { learnerId: true, amount: true, invoice: { select: { learnerId: true } } },
    });

    const parentIds = [...new Set(learners.flatMap((l) => l.parentIds))];
    const parents = parentIds.length
        ? await prisma.user.findMany({
              where: { id: { in: parentIds }, schoolId, deletedAt: null },
              select: { id: true, firstName: true, lastName: true, phoneNumber: true, email: true },
          })
        : [];
    const parentById = new Map(
        parents.map((p) => [p.id, { name: `${p.firstName} ${p.lastName}`.trim(), phone: p.phoneNumber ?? '', email: p.email ?? '' }])
    );

    const att = new Map<string, { attended: number; total: number }>();
    for (const row of attendance) {
        const a = att.get(row.learnerId) ?? { attended: 0, total: 0 };
        a.total += row._count._all;
        if (row.status === 'PRESENT' || row.status === 'LATE') a.attended += row._count._all;
        att.set(row.learnerId, a);
    }
    const absent30 = new Map(recentAbsences.map((r) => [r.learnerId, r._count._all]));

    const markSum = new Map<string, { sum: number; n: number }>();
    for (const g of marks) {
        if (!g.assessment.totalMarks) continue;
        const m = markSum.get(g.learnerId) ?? { sum: 0, n: 0 };
        m.sum += (g.score / g.assessment.totalMarks) * 100;
        m.n += 1;
        markSum.set(g.learnerId, m);
    }

    const merits = new Map<string, number>();
    const demerits = new Map<string, number>();
    for (const b of behaviour) {
        const pts = Math.abs(b._sum.points ?? 0);
        (b.type === 'MERIT' ? merits : demerits).set(b.learnerId, pts);
    }

    // Balance = everything billed (not cancelled) minus everything paid; payments cover the oldest invoices first.
    const owed = new Map<string, number>();
    for (const inv of invoices) owed.set(inv.learnerId, (owed.get(inv.learnerId) ?? 0) + inv.amount);
    for (const p of payments) {
        const id = p.learnerId ?? p.invoice?.learnerId;
        if (id) owed.set(id, (owed.get(id) ?? 0) - p.amount);
    }

    return learners.map((l) => {
        const { birth, gender } = fromSaId(l.user.idNumber, today);
        const a = att.get(l.id);
        const m = markSum.get(l.id);
        return {
            id: l.id,
            userId: l.userId,
            firstName: l.user.firstName,
            lastName: l.user.lastName,
            idNumber: l.user.idNumber,
            birthDate: birth,
            age: ageOn(birth, today),
            gender,
            grade: l.grade,
            classId: l.classId,
            className: l.class?.name ?? null,
            enrolled: l.enrollmentDate.toISOString(),
            isActive: l.user.isActive,
            parents: l.parentIds.map((id) => parentById.get(id)).filter((p): p is NonNullable<typeof p> => !!p),
            attendanceRate: a && a.total ? round1((a.attended / a.total) * 100) : null,
            daysMarked: a?.total ?? 0,
            absentLast30: absent30.get(l.id) ?? 0,
            averageMark: m && m.n ? round1(m.sum / m.n) : null,
            marksCount: m?.n ?? 0,
            merits: merits.get(l.id) ?? 0,
            demerits: demerits.get(l.id) ?? 0,
            feesOwed: Math.max(0, Math.round((owed.get(l.id) ?? 0) * 100) / 100),
        };
    });
}
