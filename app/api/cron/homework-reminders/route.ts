import { NextResponse } from 'next/server';
import { isAuthorizedCronRequest } from '@/lib/cron-auth';
import { sendHomeworkReminders } from '@/lib/homework-notify';

export const maxDuration = 60;

/** Daily (Vercel Cron): remind learners and parents about homework due tomorrow that is not handed in. */
export async function GET(req: Request) {
    if (!isAuthorizedCronRequest(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    try {
        const result = await sendHomeworkReminders();
        return NextResponse.json({ ok: true, ...result });
    } catch (e) {
        console.error('homework reminders', e);
        return NextResponse.json({ error: 'Failed' }, { status: 500 });
    }
}
