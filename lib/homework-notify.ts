import { prisma } from './prisma';
import { createNotifications, type CreateNotificationInput } from './notifications';
import { formatDateTime, formatRelativeDay } from './format';

const LEARNER_LINK = '/dashboard/learner/homework';
const PARENT_LINK = '/dashboard/parent/homework';

type Learner = { id: string; userId: string; parentIds: string[]; user: { firstName: string } };

const learnerSelect = { id: true, userId: true, parentIds: true, user: { select: { firstName: true } } } as const;

async function activeLearners(where: { classId?: string; id?: { in: string[] } }): Promise<Learner[]> {
    return prisma.learnerProfile.findMany({ where: { ...where, user: { isActive: true } }, select: learnerSelect });
}

/** Parents who are still active (deactivated parents get nothing). */
async function activeParentIds(learners: Learner[]): Promise<Set<string>> {
    const ids = [...new Set(learners.flatMap((l) => l.parentIds))];
    if (!ids.length) return new Set();
    const rows = await prisma.user.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true } });
    return new Set(rows.map((r) => r.id));
}

/**
 * One notice per learner, and one per parent per child. A parent with two
 * children in the class gets one notice for each, naming the child.
 */
async function toLearnersAndParents(
    learners: Learner[],
    title: string,
    learnerMessage: (l: Learner) => string,
    parentMessage: (l: Learner) => string
): Promise<number> {
    const parents = await activeParentIds(learners);
    const out: CreateNotificationInput[] = [];
    for (const l of learners) {
        out.push({ userId: l.userId, title, message: learnerMessage(l), type: 'ACADEMIC', link: LEARNER_LINK });
        for (const p of l.parentIds) {
            if (parents.has(p)) out.push({ userId: p, title, message: parentMessage(l), type: 'ACADEMIC', link: PARENT_LINK });
        }
    }
    await createNotifications(out);
    return out.length;
}

type HomeworkInfo = { title: string; dueDate: Date; classId: string | null; subject: { name: string } | null };

async function info(homeworkId: string): Promise<HomeworkInfo | null> {
    return prisma.homework.findUnique({
        where: { id: homeworkId },
        select: { title: true, dueDate: true, classId: true, subject: { select: { name: true } } },
    });
}

const subjectPrefix = (h: HomeworkInfo) => (h.subject ? `${h.subject.name}: ` : '');

/** New homework: tell the class and their parents. */
export async function notifyHomeworkSet(homeworkId: string): Promise<number> {
    const h = await info(homeworkId);
    if (!h?.classId) return 0;
    const learners = await activeLearners({ classId: h.classId });
    const due = formatDateTime(h.dueDate);
    return toLearnersAndParents(
        learners,
        `New homework: ${h.subject?.name ?? h.title}`,
        () => `${subjectPrefix(h)}"${h.title}" is due ${due}.`,
        (l) => `${l.user.firstName} has new ${h.subject ? `${h.subject.name} ` : ''}homework: "${h.title}", due ${due}.`
    );
}

/** The due date moved: tell those who have not handed in yet. */
export async function notifyHomeworkDueChanged(homeworkId: string): Promise<number> {
    const h = await info(homeworkId);
    if (!h?.classId) return 0;
    const done = await prisma.homeworkSubmission.findMany({ where: { homeworkId }, select: { learnerId: true } });
    const doneIds = new Set(done.map((d) => d.learnerId));
    const learners = (await activeLearners({ classId: h.classId })).filter((l) => !doneIds.has(l.id));
    const due = formatDateTime(h.dueDate);
    return toLearnersAndParents(
        learners,
        `Due date changed: ${h.subject?.name ?? h.title}`,
        () => `${subjectPrefix(h)}"${h.title}" is now due ${due}.`,
        (l) => `${l.user.firstName}'s homework "${h.title}" is now due ${due}.`
    );
}

/** Marks saved: tell each learner (and their parents) their mark. */
export async function notifyHomeworkMarked(homeworkId: string, learnerIds: string[]): Promise<number> {
    if (!learnerIds.length) return 0;
    const h = await info(homeworkId);
    if (!h) return 0;
    const subs = await prisma.homeworkSubmission.findMany({
        where: { homeworkId, learnerId: { in: learnerIds }, grade: { not: null } },
        select: { learnerId: true, grade: true },
    });
    const grade = new Map(subs.map((s) => [s.learnerId, s.grade as number]));
    const learners = (await activeLearners({ id: { in: [...grade.keys()] } }));
    const pct = (l: Learner) => `${Math.round((grade.get(l.id) ?? 0) * 10) / 10}%`;
    return toLearnersAndParents(
        learners,
        `Homework marked: ${h.subject?.name ?? h.title}`,
        (l) => `You got ${pct(l)} for "${h.title}".`,
        (l) => `${l.user.firstName} got ${pct(l)} for "${h.title}".`
    );
}

/** "YYYY-MM-DD" for a moment, on the South African calendar. */
function saDay(d: Date): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/**
 * Daily reminder: homework due tomorrow (South African date) that a learner
 * has not handed in yet. Each homework is reminded about once.
 */
export async function sendHomeworkReminders(now = new Date()): Promise<{ homework: number; notices: number }> {
    const tomorrow = saDay(new Date(now.getTime() + 24 * 60 * 60 * 1000));
    // Wide window, then keep only those due on tomorrow's SA date.
    const candidates = await prisma.homework.findMany({
        where: {
            reminderSentAt: null,
            classId: { not: null },
            dueDate: { gt: now, lt: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000) },
            school: { isActive: true },
        },
        select: { id: true, title: true, dueDate: true, classId: true, subject: { select: { name: true } }, submissions: { select: { learnerId: true } } },
    });
    const due = candidates.filter((h) => saDay(h.dueDate) === tomorrow);

    let notices = 0;
    for (const h of due) {
        // Claim it first, so a second run cannot send it twice.
        const claimed = await prisma.homework.updateMany({ where: { id: h.id, reminderSentAt: null }, data: { reminderSentAt: now } });
        if (claimed.count === 0) continue;

        const done = new Set(h.submissions.map((s) => s.learnerId));
        const learners = (await activeLearners({ classId: h.classId! })).filter((l) => !done.has(l.id));
        const when = formatRelativeDay(h.dueDate, now).toLowerCase();
        const time = formatDateTime(h.dueDate);
        notices += await toLearnersAndParents(
            learners,
            `Due ${when}: ${h.subject?.name ?? h.title}`,
            () => `Reminder: "${h.title}" is due ${time} and has not been handed in yet.`,
            (l) => `Reminder: ${l.user.firstName}'s homework "${h.title}" is due ${time} and has not been handed in yet.`
        );
    }
    return { homework: due.length, notices };
}
