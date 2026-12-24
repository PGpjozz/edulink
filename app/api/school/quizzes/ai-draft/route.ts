import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson } from '@/lib/api-auth';
import { canAccessSubject } from '@/lib/staff-context';
import { checkDocumentLength, DocumentsTooLongError, draftQuiz } from '@/lib/ai-quiz';
import { loadLessonDocument, UnreadableDocumentError } from '@/lib/ai-documents';
import { checkAiQuizRequest, monthStart } from '@/lib/ai-quiz-input';
import { isAiConfigured } from '@/lib/env';
import { getLearnerCount } from '@/lib/provider-billing';
import { proMonthlyDrafts } from '@/lib/provider-pricing';

export const maxDuration = 300;

const STAFF = ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'];
const FEATURE = 'QUIZ_DRAFT';

const usedThisMonth = (schoolId: string) =>
    prisma.aiUsage.count({ where: { schoolId, feature: FEATURE, createdAt: { gte: monthStart() } } });

async function isOnPro(schoolId: string) {
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { proSince: true } });
    return Boolean(school?.proSince);
}

/** GET: whether AI drafting is set up, and how many drafts the school has left this month. */
export async function GET() {
    const auth = await requireAuth({ roles: STAFF, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isAiConfigured()) return NextResponse.json({ enabled: false, remaining: 0 });

    try {
        const schoolId = auth.schoolId as string;
        if (!(await isOnPro(schoolId))) return NextResponse.json({ enabled: false, remaining: 0 });
        const [used, learnerCount] = await Promise.all([usedThisMonth(schoolId), getLearnerCount(schoolId)]);
        return NextResponse.json({ enabled: true, remaining: Math.max(0, proMonthlyDrafts(learnerCount) - used) });
    } catch (error) {
        console.error('AI quiz status error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

/** POST { subjectId, topic, questionCount, difficulty, resourceIds }: returns a draft for the quiz editor. Saves no quiz. */
export async function POST(req: Request) {
    const auth = await requireAuth({ roles: STAFF, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId as string;
    if (!isAiConfigured()) return NextResponse.json({ error: 'AI drafting is not set up yet' }, { status: 503 });

    const body = await readJson(req);
    if (body instanceof NextResponse) return body;
    const checked = checkAiQuizRequest(body);
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
    const { subjectId, topic, questionCount, difficulty, resourceIds } = checked.request;

    try {
        if (!(await isOnPro(schoolId))) return NextResponse.json({ error: 'AI drafting is part of BrightCampus Pro. Ask your principal about it.' }, { status: 403 });

        const subject = await prisma.subject.findFirst({ where: { id: subjectId, schoolId }, select: { name: true, grade: true } });
        if (!subject) return NextResponse.json({ error: 'Subject not found' }, { status: 404 });
        if (!(await canAccessSubject(auth, subjectId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

        const resources = resourceIds.length
            ? await prisma.resource.findMany({ where: { id: { in: resourceIds }, subjectId }, select: { title: true, fileUrl: true } })
            : [];
        if (resources.length !== resourceIds.length) return NextResponse.json({ error: 'A document was not found in this subject' }, { status: 404 });

        const limit = proMonthlyDrafts(await getLearnerCount(schoolId));

        // Take a place first and then count, so requests at the same moment can't pass the limit together.
        const usage = await prisma.aiUsage.create({ data: { schoolId, userId: auth.userId, feature: FEATURE }, select: { id: true } });
        const releasePlace = () => prisma.aiUsage.delete({ where: { id: usage.id } });

        const used = await usedThisMonth(schoolId);
        if (used > limit) {
            await releasePlace();
            return NextResponse.json({ error: `Your school has used its ${limit} AI drafts for this month` }, { status: 429 });
        }

        let result;
        try {
            const documents = await Promise.all(resources.map((r) => loadLessonDocument(r, schoolId)));
            const input = { subjectName: subject.name, grade: subject.grade, topic, questionCount, difficulty, documents };
            await checkDocumentLength(input);
            result = await draftQuiz(input);
        } catch (error) {
            await releasePlace();
            if (error instanceof UnreadableDocumentError) return NextResponse.json({ error: error.message }, { status: 422 });
            if (error instanceof DocumentsTooLongError) {
                return NextResponse.json({ error: 'The documents are too long to read together. Choose fewer or shorter ones.' }, { status: 422 });
            }
            if (error instanceof Anthropic.BadRequestError && resources.length) {
                console.error('AI quiz draft: Claude rejected the documents', error.message);
                return NextResponse.json({ error: 'A document could not be read. It may be damaged or locked with a password.' }, { status: 422 });
            }
            if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
                console.error('AI quiz draft: the ANTHROPIC_API_KEY was rejected', error.status);
            } else if (error instanceof Anthropic.APIError) {
                console.error('AI quiz draft: Claude API error', error.status, error.message);
            } else {
                throw error;
            }
            return NextResponse.json({ error: 'The AI service is not available right now. Try again in a few minutes.' }, { status: 502 });
        }

        await prisma.aiUsage.update({
            where: { id: usage.id },
            data: { model: result.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens },
        });

        if (!result.draft) {
            const error = result.declined
                ? 'The AI could not write a quiz on this topic. Try wording it differently.'
                : 'The AI draft was not usable. Please try again.';
            return NextResponse.json({ error }, { status: 422 });
        }
        return NextResponse.json({ draft: result.draft, documentsCoverTopic: result.documentsCoverTopic, remaining: Math.max(0, limit - used) });
    } catch (error) {
        console.error('AI quiz draft error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
