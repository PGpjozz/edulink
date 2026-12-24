import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import type { AiDocument } from './ai-documents';
import { cleanAiQuiz, MAX_INPUT_TOKENS, QUIZ_SYSTEM_PROMPT, quizPrompt, type AiDifficulty, type AiQuizDraft } from './ai-quiz-input';

const MODEL = 'claude-opus-5-6';

const QuizSchema = z.object({
    documentsCoverTopic: z.boolean(),
    title: z.string(),
    description: z.string().describe('One sentence for learners on what the quiz covers'),
    questions: z.array(
        z.object({
            text: z.string(),
            options: z.array(z.object({ text: z.string(), isCorrect: z.boolean() })),
        })
    ),
});

export function isAiConfigured(): boolean {
    return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

export type AiQuizResult = {
    /** Null when Claude replied but the reply can't be used. */
    draft: AiQuizDraft | null;
    declined: boolean;
    /** False when documents were attached but say little about the topic. */
    documentsCoverTopic: boolean;
    model: string;
    inputTokens: number;
    outputTokens: number;
};

type QuizInput = {
    subjectName: string;
    grade: string;
    topic: string;
    questionCount: number;
    difficulty: AiDifficulty;
    documents: AiDocument[];
};

/** Thrown before anything is billed when the chosen documents are too long. */
export class DocumentsTooLongError extends Error {}

const newClient = () => new Anthropic({ maxRetries: 1, timeout: 130_000 });

function promptParts(input: QuizInput) {
    const documents = input.documents.map((d): Anthropic.Beta.BetaRequestDocumentBlock => ({
        type: 'document',
        title: d.title,
        source:
            d.kind === 'pdf'
                ? { type: 'base64', media_type: 'application/pdf', data: d.base64 }
                : { type: 'text', media_type: 'text/plain', data: d.text },
    }));
    return {
        model: MODEL,
        system: QUIZ_SYSTEM_PROMPT,
        messages: [{ role: 'user' as const, content: [...documents, { type: 'text' as const, text: quizPrompt(input) }] }],
    };
}

/** Counting is free, so long documents are turned away before they cost anything. */
export async function checkDocumentLength(input: QuizInput, client = newClient()): Promise<void> {
    if (!input.documents.length) return;
    const { input_tokens } = await client.beta.messages.countTokens(promptParts(input));
    if (input_tokens > MAX_INPUT_TOKENS) throw new DocumentsTooLongError();
}

/** Sends the subject name, grade, topic and chosen documents. Throws when the request itself fails. */
export async function draftQuiz(
    input: QuizInput,
    client = newClient()
): Promise<AiQuizResult> {
    // create() rather than parse(): parse() throws on a cut-off reply, which would lose the token counts.
    const response = await client.beta.messages.create({
        ...promptParts(input),
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        // If a safety check wrongly declines a topic (some biology, for example), another Claude model tries it.
        fallbacks: 'default',
        output_config: { effort: 'medium', format: betaZodOutputFormat(QuizSchema) },
    });

    const result: AiQuizResult = {
        draft: null,
        documentsCoverTopic: true,
        declined: response.stop_reason === 'refusal',
        model: response.model,
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
    };
    if (response.stop_reason !== 'end_turn') return result;

    const text = response.content.findLast((b) => b.type === 'text')?.text ?? '';
    try {
        const parsed = QuizSchema.safeParse(JSON.parse(text));
        if (parsed.success) {
            result.draft = cleanAiQuiz(parsed.data, input.questionCount);
            result.documentsCoverTopic = !input.documents.length || parsed.data.documentsCoverTopic;
        }
    } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
    }
    return result;
}
