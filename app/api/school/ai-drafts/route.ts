import { NextResponse } from 'next/server';
import { requireAuth, readJson } from '@/lib/api-auth';
import { AI_STAFF, aiDraftsLeft, aiMaySeeRecords, aiUnavailable, respondWithDraft, subjectForAi } from '@/lib/ai-allowance';
import { assessmentJob, lessonJob, noticeJob, worksheetJob } from '@/lib/ai-tools';
import { chatJob } from '@/lib/ai-chat';
import { schoolRecords } from '@/lib/ai-records';
import { checkChatRequest } from '@/lib/ai-chat-input';
import { checkAiToolRequest } from '@/lib/ai-tools-input';
import { canManageAnnouncements } from '@/lib/permissions';

export const maxDuration = 300;

/** GET: AI drafts the school has left this month (remaining is null when it can't use AI), and whether the chat may use school records. */
export async function GET() {
    const auth = await requireAuth({ roles: AI_STAFF, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    try {
        const schoolId = auth.schoolId as string;
        const [remaining, records] = await Promise.all([aiDraftsLeft(schoolId), aiMaySeeRecords(schoolId)]);
        return NextResponse.json({ remaining, records });
    } catch (error) {
        console.error('AI status error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

/** POST { tool: LESSON_PLAN | WORKSHEET | ASSESSMENT | NOTICE | CHAT, ... }: returns a draft for the person to edit, or the answer in a chat. Saves nothing but the count. */
export async function POST(req: Request) {
    const auth = await requireAuth({ roles: AI_STAFF, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const body = await readJson(req);
    if (body instanceof NextResponse) return body;

    try {
        const unavailable = await aiUnavailable(auth.schoolId as string);
        if (unavailable) return unavailable;

        if ((body as { tool?: unknown } | null)?.tool === 'CHAT') {
            const chat = checkChatRequest(body);
            if (!chat.ok) return NextResponse.json({ error: chat.error }, { status: 400 });
            const { messages, subjectId, resourceIds } = chat.request;
            const subject = subjectId ? await subjectForAi(auth, { subjectId, resourceIds }) : null;
            if (subject instanceof NextResponse) return subject;
            const records = (await aiMaySeeRecords(auth.schoolId as string)) ? await schoolRecords(auth) : null;
            return await respondWithDraft(auth, 'CHAT', subject?.files ?? [], (documents) =>
                chatJob({ messages, role: auth.role, teaches: auth.hasTeacherProfile, subject, documents, records })
            );
        }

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
