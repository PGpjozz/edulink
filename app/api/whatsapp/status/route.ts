import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { isStaffRole } from '@/lib/permissions';
import { whatsappAvailable } from '@/lib/whatsapp/service';

/** Whether staff can choose WhatsApp when writing (the composer and announcements show the choice). */
export async function GET() {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const available = isStaffRole(auth.role) && (await whatsappAvailable(auth.schoolId as string));
    return NextResponse.json({ available });
}
