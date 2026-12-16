/**
 * Target groups for announcements and group messages, e.g. "Parents of Grade 11",
 * "8B parents only", "Learners only" or "All staff". No database code, so it can be tested.
 */

export const AUDIENCE_GROUPS = ['ALL', 'PARENTS', 'LEARNERS', 'PARENTS_LEARNERS', 'STAFF', 'TEACHERS'] as const;
export type AudienceGroup = (typeof AUDIENCE_GROUPS)[number];
export type AudienceScope = 'SCHOOL' | 'GRADE' | 'CLASS';

export type AudienceTarget = {
    group: AudienceGroup;
    scope: AudienceScope;
    grades: string[];
    classIds: string[];
};

export const GROUP_LABELS: Record<AudienceGroup, string> = {
    ALL: 'Everyone',
    PARENTS: 'Parents only',
    LEARNERS: 'Learners only',
    PARENTS_LEARNERS: 'Parents and learners',
    STAFF: 'All staff',
    TEACHERS: 'Teachers',
};

const LEADERS = ['SCHOOL_OWNER', 'PRINCIPAL', 'SCHOOL_ADMIN'];

export type TargetCheck = { ok: true; target: AudienceTarget } | { ok: false; error: string };

/** Cleans a target sent by a form. */
export function parseTarget(raw: unknown): TargetCheck {
    const r = (raw ?? {}) as Partial<AudienceTarget> & { grade?: string; classId?: string };
    const group = (AUDIENCE_GROUPS as readonly string[]).includes(String(r.group)) ? (r.group as AudienceGroup) : 'ALL';
    const scope: AudienceScope = r.scope === 'GRADE' || r.scope === 'CLASS' ? r.scope : 'SCHOOL';
    const list = (v: unknown, one?: string) =>
        [...new Set([...(Array.isArray(v) ? v : []), ...(one ? [one] : [])].map((x) => String(x).trim()).filter(Boolean))];
    const grades = scope === 'GRADE' ? list(r.grades, r.grade) : [];
    const classIds = scope === 'CLASS' ? list(r.classIds, r.classId) : [];
    if (scope === 'GRADE' && grades.length === 0) return { ok: false, error: 'Choose at least one grade' };
    if (scope === 'CLASS' && classIds.length === 0) return { ok: false, error: 'Choose at least one class' };
    if (group === 'STAFF' && scope !== 'SCHOOL') return { ok: false, error: 'All staff is for the whole school; choose Teachers for a grade or class' };
    return { ok: true, target: { group, scope, grades, classIds } };
}

/** What a staff member may send to. Leaders: anyone. HODs and teachers: the grades and classes they teach. */
export function canTarget(
    role: string,
    ctx: { classIds: string[]; gradesTaught: string[] },
    target: AudienceTarget,
): string | null {
    if (LEADERS.includes(role)) return null;
    if (target.group === 'STAFF') return role === 'HOD' ? null : 'Only school leaders and HODs can send to all staff';
    if (target.scope === 'SCHOOL') return 'Choose the grades or classes you teach';
    if (target.scope === 'GRADE') {
        const outside = target.grades.filter((g) => !ctx.gradesTaught.includes(g));
        return outside.length ? `You do not teach Grade ${outside.join(', ')}` : null;
    }
    const outside = target.classIds.filter((c) => !ctx.classIds.includes(c));
    return outside.length ? 'You can only send to classes you teach' : null;
}

/** A short description, e.g. "Parents · Grade 11, 12" or "Learners · 8B". */
export function describeTarget(target: AudienceTarget, classNames: Record<string, string> = {}): string {
    const who =
        target.group === 'ALL' ? (target.scope === 'SCHOOL' ? 'Whole school' : 'Everyone')
            : target.group === 'PARENTS' ? 'Parents'
                : target.group === 'LEARNERS' ? 'Learners'
                    : target.group === 'PARENTS_LEARNERS' ? 'Parents and learners'
                        : target.group === 'STAFF' ? 'All staff'
                            : 'Teachers';
    if (target.scope === 'GRADE') return `${who} · Grade ${target.grades.join(', ')}`;
    if (target.scope === 'CLASS') return `${who} · ${target.classIds.map((id) => classNames[id] ?? 'Class').join(', ')}`;
    return who;
}

/** Older announcements stored PARENTS and LEARNERS as the audience; read them as targets. */
export function targetFromAnnouncement(a: {
    audience: string;
    recipientGroup?: string | null;
    grade?: string | null;
    classId?: string | null;
    grades?: string[];
    classIds?: string[];
}): AudienceTarget {
    if (a.audience === 'PARENTS') return { group: 'PARENTS', scope: 'SCHOOL', grades: [], classIds: [] };
    if (a.audience === 'LEARNERS') return { group: 'LEARNERS', scope: 'SCHOOL', grades: [], classIds: [] };
    const group = (AUDIENCE_GROUPS as readonly string[]).includes(String(a.recipientGroup)) ? (a.recipientGroup as AudienceGroup) : 'ALL';
    if (a.audience === 'GRADE') {
        return { group, scope: 'GRADE', grades: a.grades?.length ? a.grades : a.grade ? [a.grade] : [], classIds: [] };
    }
    if (a.audience === 'CLASS') {
        return { group, scope: 'CLASS', grades: [], classIds: a.classIds?.length ? a.classIds : a.classId ? [a.classId] : [] };
    }
    return { group, scope: 'SCHOOL', grades: [], classIds: [] };
}

/** Whether a parent, learner or staff member is among the readers of a target. */
export function targetIncludes(
    target: AudienceTarget,
    viewer: { kind: 'PARENT' | 'LEARNER' | 'STAFF'; grades: string[]; classIds: string[] },
): boolean {
    const groupOk =
        target.group === 'ALL' ||
        (viewer.kind === 'PARENT' && (target.group === 'PARENTS' || target.group === 'PARENTS_LEARNERS')) ||
        (viewer.kind === 'LEARNER' && (target.group === 'LEARNERS' || target.group === 'PARENTS_LEARNERS')) ||
        (viewer.kind === 'STAFF' && (target.group === 'STAFF' || target.group === 'TEACHERS'));
    if (!groupOk) return false;
    if (viewer.kind === 'STAFF') return true;
    if (target.scope === 'GRADE') return target.grades.some((g) => viewer.grades.includes(g));
    if (target.scope === 'CLASS') return target.classIds.some((c) => viewer.classIds.includes(c));
    return true;
}
