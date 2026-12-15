import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';
import { feeStatement } from '@/lib/fees';

/** A parent's view of their children's school fees: statements, balances and how to pay. */
export async function GET() {
    const auth = await requireAuth({ roles: ['PARENT'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId!;

    try {
        // Same rule as the rest of the app: the parent's own list of children, in this school.
        const profile = await prisma.parentProfile.findUnique({ where: { userId: auth.userId }, select: { learnerIds: true } });
        const children = profile?.learnerIds.length
            ? await prisma.learnerProfile.findMany({
                  where: { id: { in: profile.learnerIds }, user: { schoolId } },
                  select: { id: true },
              })
            : [];
        const statements = (await Promise.all(children.map((c) => feeStatement(schoolId, c.id)))).filter((s) => !!s);
        // Parents see their own children's accounts, without staff-only notes.
        return NextResponse.json(
            statements.map((s) => ({
                learner: { id: s.learner.id, name: s.learner.name, grade: s.learner.grade, className: s.learner.className, reference: s.learner.reference },
                school: s.school,
                totals: s.totals,
                invoices: s.invoices.map(({ id, title, amount, dueDate, status, paid, outstanding, state }) => ({ id, title, amount, dueDate, status, paid, outstanding, state })),
                lines: s.lines,
            }))
        );
    } catch (error) {
        console.error('Error loading parent fees:', error);
        return NextResponse.json({ error: 'Could not load school fees' }, { status: 500 });
    }
}
