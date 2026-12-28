import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import type { AiDocument } from './ai-documents';
import { MAX_INPUT_TOKENS } from './ai-quiz-input';

const MODEL = 'claude-opus-5-6';

/** One thing to ask Claude for, and how to check the reply. */
export type AiJob<Raw, Draft> = {
    system: string;
    prompt: string;
    /** Chats only: the messages after the prompt, ending with the question to answer. */
    conversation?: { role: 'user' | 'assistant'; content: string }[];
    documents: AiDocument[];
    effort: 'low' | 'medium';
    /** Set for long papers, which need more room and time to write. */
    long?: boolean;
    /** Lower limits for jobs that should cost less than a draft. */
    maxTokens?: number;
    maxInputTokens?: number;
    /** Set when the next request will likely repeat the instructions and documents: Claude then reads them again at a lower price. */
    reuse?: boolean;
    schema: z.ZodType<Raw>;
    /** Null means the reply can't be used. */
    clean: (raw: Raw) => Draft | null;
};

export type AiResult<Draft> = {
    /** Null when Claude replied but the reply can't be used. */
    draft: Draft | null;
    declined: boolean;
    /** False when documents were attached but say little about the topic. */
    documentsCoverTopic: boolean;
    model: string;
    inputTokens: number;
    outputTokens: number;
};

/** Thrown before anything is billed when the chosen documents are too long. */
export class DocumentsTooLongError extends Error {}

const newClient = () => new Anthropic({ maxRetries: 1, timeout: 130_000 });

type Question = Pick<AiJob<unknown, unknown>, 'system' | 'prompt' | 'conversation' | 'documents' | 'maxInputTokens' | 'reuse'>;

function promptParts({ system, prompt, conversation = [], documents, reuse }: Question) {
    const cached = reuse ? { cache_control: { type: 'ephemeral' as const } } : {};
    const blocks = documents.map((d, i): Anthropic.Beta.BetaRequestDocumentBlock => ({
        type: 'document',
        title: d.title,
        ...(i === documents.length - 1 ? cached : {}),
        source:
            d.kind === 'pdf'
                ? { type: 'base64', media_type: 'application/pdf', data: d.base64 }
                : { type: 'text', media_type: 'text/plain', data: d.text },
    }));
    return {
        model: MODEL,
        system: [{ type: 'text' as const, text: system, ...cached }],
        messages: [{ role: 'user' as const, content: [...blocks, { type: 'text' as const, text: prompt }] }, ...conversation],
    };
}

/** Counting is free, so long documents are turned away before they cost anything. */
export async function checkDocumentLength(job: Question, client = newClient()): Promise<void> {
    if (!job.documents.length) return;
    const { input_tokens } = await client.beta.messages.countTokens(promptParts(job));
    if (input_tokens > (job.maxInputTokens ?? MAX_INPUT_TOKENS)) throw new DocumentsTooLongError();
}

/** Sends the job's prompt and documents. Throws when the request itself fails. */
export async function runAiJob<Raw, Draft>(job: AiJob<Raw, Draft>, client = newClient()): Promise<AiResult<Draft>> {
    // create() rather than parse(): parse() throws on a cut-off reply, which would lose the token counts.
    const response = await client.beta.messages.create({
        ...promptParts(job),
        max_tokens: job.maxTokens ?? (job.long ? 24000 : 16000),
        betas: ['server-side-fallback-2026-07-01'],
        // If a safety check wrongly declines a topic (some biology, for example), another Claude model tries it.
        fallbacks: 'default',
        output_config: { effort: job.effort, format: betaZodOutputFormat(job.schema) },
        // A second try at a long paper would run past the 300 seconds the server allows.
    }, job.long ? { timeout: 270_000, maxRetries: 0 } : undefined);

    const result: AiResult<Draft> = {
        draft: null,
        documentsCoverTopic: true,
        declined: response.stop_reason === 'refusal',
        model: response.model,
        inputTokens: response.usage.input_tokens + (response.usage.cache_creation_input_tokens ?? 0) + (response.usage.cache_read_input_tokens ?? 0),
        outputTokens: response.usage.output_tokens,
    };
    if (response.stop_reason !== 'end_turn') return result;

    const text = response.content.findLast((b) => b.type === 'text')?.text ?? '';
    try {
        const parsed = job.schema.safeParse(JSON.parse(text));
        if (parsed.success) {
            result.draft = job.clean(parsed.data);
            const missed = (parsed.data as { documentsCoverTopic?: boolean }).documentsCoverTopic === false;
            result.documentsCoverTopic = !job.documents.length || !missed;
        }
    } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
    }
    return result;
}
