import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { canManageHomework, canManageSchool, isStaffRole } from '@/lib/permissions';
import { teachingPairs } from '@/lib/homework';

/** GET: the classes and subjects the signed-in teacher can set homework for. */
export async function GET() {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const pairs = canManageHomework(auth) ? await teachingPairs(auth) : [];
    return NextResponse.json({ pairs, canSeeAll: canManageSchool(auth.role) });
}
