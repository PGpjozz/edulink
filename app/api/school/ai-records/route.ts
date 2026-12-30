import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { aiUnavailable } from '@/lib/ai-allowance';

/** PUT { on }: the principal or owner decides whether the AI chat may look things up in the school's records. */
export async function PUT(req: Request) {
    const auth = await requireAuth({ roles: ['PRINCIPAL', 'SCHOOL_OWNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const body = await readJson<{ on?: unknown }>(req);
    if (body instanceof NextResponse) return body;
    if (typeof body?.on !== 'boolean') return NextResponse.json({ error: 'Say whether to turn this on or off' }, { status: 400 });
    const schoolId = auth.schoolId as string;

    try {
        if (body.on) {
            const unavailable = await aiUnavailable(schoolId);
            if (unavailable) return unavailable;
        }
        const { count } = await prisma.school.updateMany({
            where: { id: schoolId, aiRecordsSince: body.on ? null : { not: null } },
            data: { aiRecordsSince: body.on ? new Date() : null },
        });
        if (count) {
            await writeAuditLog({ schoolId, userId: auth.userId, action: body.on ? 'AI_RECORDS_ON' : 'AI_RECORDS_OFF', entity: 'SCHOOL', entityId: schoolId });
        }
        return NextResponse.json({ records: body.on });
    } catch (error) {
        console.error('AI records setting error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
