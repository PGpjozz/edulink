import { NextResponse } from 'next/server';
import { requireAuth, readJson } from '@/lib/api-auth';
import { AI_STAFF, aiDraftsLeft, aiUnavailable, respondWithDraft, subjectForAi } from '@/lib/ai-allowance';
import { assessmentJob, lessonJob, noticeJob, worksheetJob } from '@/lib/ai-tools';
import { checkAiToolRequest } from '@/lib/ai-tools-input';
import { canManageAnnouncements } from '@/lib/permissions';

export const maxDuration = 300;

/** GET: AI drafts the school has left this month. remaining is null when it can't use AI. */
export async function GET() {
    const auth = await requireAuth({ roles: AI_STAFF, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    try {
        return NextResponse.json({ remaining: await aiDraftsLeft(auth.schoolId as string) });
    } catch (error) {
        console.error('AI status error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

/** POST { tool: LESSON_PLAN | WORKSHEET | ASSESSMENT | NOTICE, ... }: returns a draft for the person to edit. Saves nothing. */
export async function POST(req: Request) {
    const auth = await requireAuth({ roles: AI_STAFF, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const body = await readJson(req);
    if (body instanceof NextResponse) return body;

    try {
        const unavailable = await aiUnavailable(auth.schoolId as string);
        if (unavailable) return unavailable;
        const checked = checkAiToolRequest(body);
        if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });

        if (checked.tool === 'NOTICE') {
            if (!canManageAnnouncements(auth)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
            const { about } = checked.request;
            return await respondWithDraft(auth, 'NOTICE', [], () => noticeJob(about));
        }

        const subject = await subjectForAi(auth, checked.request);
        if (subject instanceof NextResponse) return subject;
        if (checked.tool === 'LESSON_PLAN') {
            const { request } = checked;
            return await respondWithDraft(auth, 'LESSON_PLAN', subject.files, (documents) => lessonJob({ ...request, ...subject, documents }));
        }
        if (checked.tool === 'ASSESSMENT') {
            const { request } = checked;
            return await respondWithDraft(auth, 'ASSESSMENT', subject.files, (documents) => assessmentJob({ ...request, ...subject, documents }));
        }
        const { request } = checked;
        return await respondWithDraft(auth, 'WORKSHEET', subject.files, (documents) => worksheetJob({ ...request, ...subject, documents }));
    } catch (error) {
        console.error('AI draft error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
