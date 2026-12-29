import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { matchParent, type ParentCandidate, type ParentDetails, type ParentMatch } from './parent-match';
import { phoneLogin, randomLearnerNumber } from './sign-in-id';

type Db = Prisma.TransactionClient | typeof prisma;

/** A learner number nobody has yet. */
export async function newLearnerNumber(db: Db = prisma): Promise<string> {
    for (let i = 0; i < 10; i++) {
        const id = randomLearnerNumber();
        if (!(await db.user.findUnique({ where: { idNumber: id }, select: { id: true } }))) return id;
    }
    throw new Error('Could not make a learner number');
}

/** Accounts that could be one of these parents. */
export async function parentCandidates(schoolId: string, parents: ParentDetails[]): Promise<ParentCandidate[]> {
    const emails = [...new Set(parents.map((p) => p.email.trim()).filter(Boolean))];
    const logins = [...new Set(parents.map((p) => phoneLogin(p.phone)).filter((v): v is string => !!v))];
    if (!emails.length && !logins.length) return [];
    return prisma.user.findMany({
        where: {
            OR: [
                ...(emails.length ? [{ email: { in: emails, mode: 'insensitive' as const } }] : []),
                ...(logins.length ? [{ idNumber: { in: logins } }, { schoolId, role: 'PARENT' as const, phoneNumber: { not: null } }] : []),
            ],
        },
        select: { id: true, role: true, schoolId: true, firstName: true, lastName: true, email: true, idNumber: true, phoneNumber: true },
    });
}

export async function findParent(schoolId: string, parent: ParentDetails): Promise<ParentMatch> {
    return matchParent(parent, await parentCandidates(schoolId, [parent]), schoolId);
}
