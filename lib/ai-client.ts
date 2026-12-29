import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import type { AiDocument } from './ai-documents';
import { MAX_INPUT_TOKENS } from './ai-quiz-input';

const MODEL = 'claude-opus-5-6';

/** Something Claude can look up on our server before it answers. */
export type AiLookup = {
    name: string;
    /** For the person, who sees what an answer was based on. */
    label: string;
    description: string;
    input: z.ZodType;
    run: (input: unknown) => Promise<{ ok: boolean; text: string }>;
};

/** After this many rounds of lookups Claude has to answer, which limits the cost and the wait. */
const MAX_LOOKUP_ROUNDS = 3;
const MAX_LOOKUPS_PER_ROUND = 4;
/** All rounds together must fit in the 300 seconds the server allows. */
const LOOKUP_JOB_MS = 270_000;

/** One thing to ask Claude for, and how to check the reply. */
export type AiJob<Raw, Draft> = {
    system: string;
    prompt: string;
    /** Chats only: the messages after the prompt, ending with the question to answer. */
    conversation?: { role: 'user' | 'assistant'; content: string }[];
    documents: AiDocument[];
    lookups?: AiLookup[];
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
    /** Labels of what Claude looked up for this answer. */
    lookedUp: string[];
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
        messages: [{ role: 'user' as const, content: [...blocks, { type: 'text' as const, text: prompt }] }, ...conversation] as Anthropic.Beta.BetaMessageParam[],
    };
}

const toolFor = (l: AiLookup): Anthropic.Beta.BetaTool => ({
    name: l.name,
    description: l.description,
    // The same conversion as for replies: it leaves out what Claude's strict schemas don't support.
    input_schema: betaZodOutputFormat(l.input).schema as Anthropic.Beta.BetaTool.InputSchema,
    strict: true,
});

/** Claude's turn as it has to be sent back. Where another model took over, the first model's thinking and calls are left out. */
function turnToSendBack(content: Anthropic.Beta.BetaContentBlock[]) {
    const takeover = content.findLastIndex((b) => b.type === 'fallback');
    return content.filter((b, i) => i >= takeover || !['thinking', 'redacted_thinking', 'tool_use'].includes(b.type));
}

/** Counting is free, so long documents are turned away before they cost anything. */
export async function checkDocumentLength(job: Question, client = newClient()): Promise<void> {
    if (!job.documents.length) return;
    const { input_tokens } = await client.beta.messages.countTokens(promptParts(job));
    if (input_tokens > (job.maxInputTokens ?? MAX_INPUT_TOKENS)) throw new DocumentsTooLongError();
}

/** Sends the job's prompt and documents. Throws when the request itself fails. */
export async function runAiJob<Raw, Draft>(job: AiJob<Raw, Draft>, client = newClient()): Promise<AiResult<Draft>> {
    const { messages, ...parts } = promptParts(job);
    const lookups = job.lookups ?? [];
    const deadline = Date.now() + LOOKUP_JOB_MS;
    const result: AiResult<Draft> = { draft: null, documentsCoverTopic: true, declined: false, model: MODEL, inputTokens: 0, outputTokens: 0, lookedUp: [] };

    const ask = (round: number) =>
        // create() rather than parse(): parse() throws on a cut-off reply, which would lose the token counts.
        client.beta.messages.create({
            ...parts,
            messages,
            max_tokens: job.maxTokens ?? (job.long ? 24000 : 16000),
            betas: ['server-side-fallback-2026-07-01'],
            // If a safety check wrongly declines a topic (some biology, for example), another Claude model tries it.
            fallbacks: 'default',
            output_config: { effort: job.effort, format: betaZodOutputFormat(job.schema) },
            ...(lookups.length && {
                tools: lookups.map(toolFor),
                tool_choice: { type: round < MAX_LOOKUP_ROUNDS ? ('auto' as const) : ('none' as const) },
                // Each round repeats the ones before it, which Claude then reads at a lower price.
                cache_control: { type: 'ephemeral' as const },
            }),
        }, {
            // A second try at a long paper would run past the 300 seconds the server allows.
            ...(job.long && { timeout: 270_000, maxRetries: 0 }),
            // Half of what is left, so that one retry still fits.
            ...(lookups.length && { timeout: Math.max(5_000, Math.floor((deadline - Date.now()) / 2)) }),
        });

    let response = await ask(0);
    for (let round = 1; ; round++) {
        result.model = response.model;
        result.inputTokens += response.usage.input_tokens + (response.usage.cache_creation_input_tokens ?? 0) + (response.usage.cache_read_input_tokens ?? 0);
        result.outputTokens += response.usage.output_tokens;
        if (response.stop_reason !== 'tool_use' || round > MAX_LOOKUP_ROUNDS) break;

        const turn = turnToSendBack(response.content);
        const calls = turn.filter((b) => b.type === 'tool_use');
        const results = await Promise.all(
            calls.map(async (call, i): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
                const found = lookups.find((l) => l.name === call.name);
                const { ok, text } =
                    !found ? { ok: false, text: 'There is no such lookup.' }
                    : i >= MAX_LOOKUPS_PER_ROUND ? { ok: false, text: 'Too many lookups at once. Answer with what you have, or look this up next.' }
                    : await found.run(call.input);
                if (ok && found && !result.lookedUp.includes(found.label)) result.lookedUp.push(found.label);
                return { type: 'tool_result', tool_use_id: call.id, content: text, is_error: !ok };
            })
        );
        messages.push({ role: 'assistant', content: turn as Anthropic.Beta.BetaContentBlockParam[] }, { role: 'user', content: results });
        response = await ask(round);
    }
    result.declined = response.stop_reason === 'refusal';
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
