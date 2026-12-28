import { NextResponse } from 'next/server';
import { requireAuth, readJson } from '@/lib/api-auth';
import { AI_STAFF, aiUnavailable, respondWithDraft, subjectForAi } from '@/lib/ai-allowance';
import { quizJob } from '@/lib/ai-quiz';
import { checkAiQuizRequest } from '@/lib/ai-quiz-input';

export const maxDuration = 300;

/** POST { subjectId, topic, questionCount, difficulty, resourceIds }: returns a draft for the quiz editor. Saves no quiz. */
export async function POST(req: Request) {
    const auth = await requireAuth({ roles: AI_STAFF, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const body = await readJson(req);
    if (body instanceof NextResponse) return body;

    try {
        const unavailable = await aiUnavailable(auth.schoolId as string);
        if (unavailable) return unavailable;
        const checked = checkAiQuizRequest(body);
        if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });

        const subject = await subjectForAi(auth, checked.request);
        if (subject instanceof NextResponse) return subject;
        return await respondWithDraft(auth, 'QUIZ_DRAFT', subject.files, (documents) => quizJob({ ...checked.request, ...subject, documents }));
    } catch (error) {
        console.error('AI quiz draft error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
