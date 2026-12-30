import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { requireAuth, writeAuditLog } from '@/lib/api-auth';
import { canManageUsers, canResetPasswordOf } from '@/lib/permissions';
import { generateFriendlyPassword } from '@/lib/friendly-password';

/**
 * Give someone at this school a temporary password, for people who can't use the emailed
 * reset link. They must choose their own password at the next sign-in.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageUsers(auth)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id } = await params;
    const user = await prisma.user.findFirst({
        where: { id, schoolId: auth.schoolId as string, role: { not: 'PROVIDER' } },
        select: { id: true, role: true, firstName: true, lastName: true, email: true, idNumber: true, isActive: true },
    });
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    if (user.id === auth.userId) {
        return NextResponse.json({ error: 'Use Change password to change your own password' }, { status: 400 });
    }
    if (!canResetPasswordOf(auth.role, user.role)) {
        return NextResponse.json({ error: 'Only someone in the same or a more senior role can reset this password' }, { status: 403 });
    }
    if (!user.isActive) {
        return NextResponse.json({ error: 'This account is deactivated. Switch it on first, then reset the password.' }, { status: 400 });
    }
    const login = user.role === 'LEARNER' ? user.idNumber || user.email : user.email || user.idNumber;
    if (!login) {
        return NextResponse.json({ error: 'This person has no email or ID number to sign in with. Add one first.' }, { status: 400 });
    }

    const password = generateFriendlyPassword();
    await prisma.user.update({
        where: { id: user.id },
        data: { password: await bcrypt.hash(password, 10), mustChangePassword: true },
    });

    await writeAuditLog({
        schoolId: auth.schoolId,
        userId: auth.userId,
        action: 'RESET_PASSWORD',
        entity: 'USER',
        entityId: user.id,
        details: {
            role: user.role,
            ...(auth.session.user.impersonatedBy ? { impersonatedBy: auth.session.user.impersonatedBy } : {}),
        },
    });

    return NextResponse.json(
        { name: `${user.firstName} ${user.lastName}`, login, temporaryPassword: password },
        { headers: { 'Cache-Control': 'no-store' } },
    );
}
