import { NextResponse } from 'next/server';
import { isAuthorizedCronRequest } from '@/lib/cron-auth';
import { sendLoanReminders } from '@/lib/asset-loans';

export const maxDuration = 60;

/** Daily (Vercel Cron): remind learners, parents and the lender about books and items past their return date. */
export async function GET(req: Request) {
    if (!isAuthorizedCronRequest(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    try {
        const result = await sendLoanReminders();
        return NextResponse.json({ ok: true, ...result });
    } catch (e) {
        console.error('loan reminders', e);
        return NextResponse.json({ error: 'Failed' }, { status: 500 });
    }
}
