import { prisma } from './prisma';
import type { AuthContext } from './api-auth';
import { canManageSchool, hasPermission } from './permissions';
import { getStaffContext } from './staff-context';
import { createNotifications, type CreateNotificationInput } from './notifications';
import { groupBy, listItems, reminderDue, REMIND_EVERY_DAYS, STOP_REMINDING_AFTER_DAYS } from './asset-loan-rules';

const DAY_MS = 86_400_000;
const CLAIM_BATCH = 500;

/** Learner profile ids this staff member may lend to: all (null) for leaders and asset managers, else the learners they teach. */
export async function lendableLearners(auth: AuthContext): Promise<string[] | null> {
    if (canManageSchool(auth.role) || hasPermission(auth, 'MANAGE_ASSETS')) return null;
    return (await getStaffContext(auth)).learnerIds;
}

/**
 * Daily: tell learners and parents about items past their return date, the day after
 * and then weekly, and tell the person who lent them. Parents of learners who have
 * left are still told, because the book is still out.
 */
export async function sendLoanReminders(now = new Date()): Promise<{ loans: number; notices: number }> {
    const schools = await prisma.school.findMany({ where: { isActive: true }, select: { id: true } });
    const late = (await prisma.assetLoan.findMany({
        where: {
            schoolId: { in: schools.map((s) => s.id) },
            status: 'OUT',
            // A little wide; reminderDue then compares South African dates.
            dueAt: { lt: now, gt: new Date(now.getTime() - (STOP_REMINDING_AFTER_DAYS + 2) * DAY_MS) },
        },
        select: {
            id: true, dueAt: true, remindedAt: true, issuedById: true,
            asset: { select: { name: true, identifier: true } },
            learner: { select: { id: true, userId: true, parentIds: true, user: { select: { firstName: true, isActive: true } } } },
        },
        orderBy: { dueAt: 'asc' },
    })).filter((l) => reminderDue(l, now));
    if (!late.length) return { loans: 0, notices: 0 };

    // Claim them first, so a second run at the same time cannot remind twice.
    const claimed = new Set<string>();
    const staleBefore = new Date(now.getTime() - (REMIND_EVERY_DAYS - 1) * DAY_MS);
    for (let i = 0; i < late.length; i += CLAIM_BATCH) {
        const rows = await prisma.assetLoan.updateManyAndReturn({
            where: { id: { in: late.slice(i, i + CLAIM_BATCH).map((l) => l.id) }, status: 'OUT', OR: [{ remindedAt: null }, { remindedAt: { lt: staleBefore } }] },
            data: { remindedAt: now },
            select: { id: true },
        });
        for (const r of rows) claimed.add(r.id);
    }
    const loans = late.filter((l) => claimed.has(l.id));

    const peopleIds = [...new Set(loans.flatMap((l) => [...l.learner.parentIds, ...(l.issuedById ? [l.issuedById] : [])]))];
    const people = new Map(
        (await prisma.user.findMany({ where: { id: { in: peopleIds }, isActive: true, deletedAt: null }, select: { id: true, role: true } })).map((u) => [u.id, u.role])
    );

    const byLearner = groupBy(loans, (l) => l.learner.id);
    const out: CreateNotificationInput[] = [];
    for (const mine of byLearner.values()) {
        const { learner } = mine[0];
        const items = listItems(mine.map((l) => l.asset));
        const were = mine.length === 1 ? 'was' : 'were';
        const title = mine.length === 1 ? 'Late: please return a school item' : `Late: please return ${mine.length} school items`;
        if (learner.user.isActive) {
            out.push({ userId: learner.userId, title, message: `${items} ${were} due back at school. Please return ${mine.length === 1 ? 'it' : 'them'}.`, type: 'SYSTEM', link: '/dashboard/learner' });
        }
        for (const p of learner.parentIds) {
            if (people.has(p)) out.push({ userId: p, title, message: `${learner.user.firstName} still has ${items}, which ${were} due back at school.`, type: 'SYSTEM', link: '/dashboard/parent' });
        }
    }
    for (const [staffId, theirs] of groupBy(loans, (l) => l.issuedById)) {
        const role = staffId ? people.get(staffId) : undefined;
        if (!staffId || !role) continue;
        const titles = [...groupBy(theirs, (l) => l.asset.name)].map(([name, ls]) => `${name} (${ls.length})`);
        out.push({
            userId: staffId,
            title: `${theirs.length} item${theirs.length === 1 ? '' : 's'} you lent ${theirs.length === 1 ? 'is' : 'are'} late`,
            message: `${titles.slice(0, 5).join(', ')}${titles.length > 5 ? ' and others' : ''}. The learners and their parents have been reminded.`,
            type: 'SYSTEM',
            link: canManageSchool(role) ? '/dashboard/principal/assets?tab=loans' : '/dashboard/teacher/assets',
        });
    }
    await createNotifications(out);
    return { loans: loans.length, notices: out.length };
}
