const STAFF_MESSAGE_ROLES = ['TEACHER', 'PRINCIPAL', 'SCHOOL_ADMIN', 'HOD', 'SCHOOL_OWNER'] as const;

const isStaff = (role: string) => STAFF_MESSAGE_ROLES.includes(role as (typeof STAFF_MESSAGE_ROLES)[number]);

/** Staff message each other, parents and learners; parents and learners message staff only. */
export function canMessage(senderRole: string, recipientRole: string): boolean {
    if (isStaff(senderRole)) return isStaff(recipientRole) || recipientRole === 'PARENT' || recipientRole === 'LEARNER';
    if (senderRole === 'PARENT' || senderRole === 'LEARNER') return isStaff(recipientRole);
    return false;
}

export function isMessagingRole(role: string): boolean {
    return role === 'PARENT' || role === 'LEARNER' || isStaff(role);
}
