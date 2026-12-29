import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { prisma } from './prisma';
import type { AuthContext } from './api-auth';
import { checkDocumentLength, DocumentsTooLongError, runAiJob, type AiJob, type AiResult } from './ai-client';
import { loadLessonDocument, UnreadableDocumentError, type AiDocument } from './ai-documents';
import { monthStart } from './ai-quiz-input';
import { isAiConfigured } from './env';
import { getLearnerCount } from './provider-billing';
import { CHAT_QUESTIONS_PER_DRAFT, DRAFTS_PER_ASSESSMENT, proMonthlyDrafts } from './provider-pricing';
import { canAccessSubject } from './staff-context';

export const AI_STAFF = ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'];
export type AiFeature = 'QUIZ_DRAFT' | 'LESSON_PLAN' | 'WORKSHEET' | 'NOTICE' | 'ASSESSMENT' | 'CHAT';

/** Every AI tool draws on the same monthly drafts, so this counts all of them. */
async function usedThisMonth(schoolId: string): Promise<number> {
    const thisMonth = { schoolId, createdAt: { gte: monthStart() } };
    const [used, chatQuestions] = await Promise.all([
        prisma.aiUsage.aggregate({ where: thisMonth, _sum: { drafts: true } }),
        // Saved with 0 drafts, because a few of them share one.
        prisma.aiUsage.count({ where: { ...thisMonth, feature: 'CHAT', drafts: 0 } }),
    ]);
    return (used._sum.drafts ?? 0) + Math.ceil(chatQuestions / CHAT_QUESTIONS_PER_DRAFT);
}

function draftsFor(feature: AiFeature, hasDocuments: boolean): number {
    if (feature === 'ASSESSMENT') return DRAFTS_PER_ASSESSMENT;
    return feature === 'CHAT' && !hasDocuments ? 0 : 1;
}

async function isOnPro(schoolId: string) {
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { proSince: true } });
    return Boolean(school?.proSince);
}

/** Whether the school lets the chat look things up in its records. */
export async function aiMaySeeRecords(schoolId: string): Promise<boolean> {
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { aiRecordsSince: true } });
    return Boolean(school?.aiRecordsSince);
}

/** Drafts the school has left this month, or null when it can't use AI. */
export async function aiDraftsLeft(schoolId: string): Promise<number | null> {
    if (!isAiConfigured() || !(await isOnPro(schoolId))) return null;
    const [used, learnerCount] = await Promise.all([usedThisMonth(schoolId), getLearnerCount(schoolId)]);
    return Math.max(0, proMonthlyDrafts(learnerCount) - used);
}

/** A response explaining why this school can't use AI, or null when it can. */
export async function aiUnavailable(schoolId: string): Promise<NextResponse | null> {
    if (!isAiConfigured()) return NextResponse.json({ error: 'AI drafting is not set up yet' }, { status: 503 });
    if (await isOnPro(schoolId)) return null;
    return NextResponse.json({ error: 'AI drafting is part of BrightCampus Pro. Ask your principal about it.' }, { status: 403 });
}

type LessonFile = { title: string; fileUrl: string };

/** The subject and the chosen documents, once the person is known to teach it. */
export async function subjectForAi(
    auth: AuthContext,
    { subjectId, resourceIds }: { subjectId: string; resourceIds: string[] }
): Promise<{ subjectName: string; grade: string; files: LessonFile[] } | NextResponse> {
    const subject = await prisma.subject.findFirst({ where: { id: subjectId, schoolId: auth.schoolId as string }, select: { name: true, grade: true } });
    if (!subject) return NextResponse.json({ error: 'Subject not found' }, { status: 404 });
    if (!(await canAccessSubject(auth, subjectId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const files = resourceIds.length
        ? await prisma.resource.findMany({ where: { id: { in: resourceIds }, subjectId }, select: { title: true, fileUrl: true } })
        : [];
    if (files.length !== resourceIds.length) return NextResponse.json({ error: 'A document was not found in this subject' }, { status: 404 });
    return { subjectName: subject.name, grade: subject.grade, files };
}

/** Uses the school's monthly drafts to run a job. They are given back when the AI service fails. */
export async function respondWithDraft<Raw, Draft>(
    auth: AuthContext,
    feature: AiFeature,
    files: LessonFile[],
    makeJob: (documents: AiDocument[]) => AiJob<Raw, Draft>
): Promise<NextResponse> {
    const schoolId = auth.schoolId as string;
    const drafts = draftsFor(feature, files.length > 0);
    const limit = proMonthlyDrafts(await getLearnerCount(schoolId));

    // Take a place first and then count, so requests at the same moment can't pass the limit together.
    const usage = await prisma.aiUsage.create({ data: { schoolId, userId: auth.userId, feature, drafts }, select: { id: true } });
    const releasePlace = () => prisma.aiUsage.delete({ where: { id: usage.id } });

    const used = await usedThisMonth(schoolId);
    if (used > limit) {
        await releasePlace();
        const left = Math.max(0, limit - used + drafts);
        const error = drafts > 1 && left > 0
            ? `This needs ${drafts} AI drafts and your school has ${left} left this month`
            : `Your school has used its ${limit} AI drafts for this month`;
        return NextResponse.json({ error }, { status: 429 });
    }

    let result: AiResult<Draft>;
    try {
        const job = makeJob(await Promise.all(files.map((f) => loadLessonDocument(f, schoolId))));
        await checkDocumentLength(job);
        result = await runAiJob(job);
    } catch (error) {
        await releasePlace();
        if (error instanceof UnreadableDocumentError) return NextResponse.json({ error: error.message }, { status: 422 });
        if (error instanceof DocumentsTooLongError) {
            return NextResponse.json({ error: 'The documents are too long to read together. Choose fewer or shorter ones.' }, { status: 422 });
        }
        if (error instanceof Anthropic.BadRequestError && files.length) {
            console.error('AI draft: Claude rejected the documents', error.message);
            return NextResponse.json({ error: 'A document could not be read. It may be damaged or locked with a password.' }, { status: 422 });
        }
        if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
            console.error('AI draft: the ANTHROPIC_API_KEY was rejected', error.status);
        } else if (error instanceof Anthropic.APIError) {
            console.error('AI draft: Claude API error', error.status, error.message);
        } else {
            throw error;
        }
        return NextResponse.json({ error: 'The AI service is not available right now. Try again in a few minutes.' }, { status: 502 });
    }

    await prisma.aiUsage.update({
        where: { id: usage.id },
        data: {
            model: result.model,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
            // Looking things up takes several requests, so that question costs a whole draft.
            ...(result.lookedUp.length && drafts === 0 && { drafts: 1 }),
        },
    });

    if (!result.draft) {
        const chat = feature === 'CHAT';
        const error = result.declined
            ? `The AI could not ${chat ? 'answer' : 'write about'} this. Try wording it differently.`
            : chat ? 'The AI did not finish its answer. Try a shorter or simpler question.' : 'The AI draft was not usable. Please try again.';
        return NextResponse.json({ error }, { status: 422 });
    }
    const nowUsed = result.lookedUp.length ? await usedThisMonth(schoolId) : used;
    return NextResponse.json({ draft: result.draft, documentsCoverTopic: result.documentsCoverTopic, lookedUp: result.lookedUp, remaining: Math.max(0, limit - nowUsed) });
}
