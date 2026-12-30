/** Checks for the Ask BrightCampus chat, used by the page and the server. */

import { MAX_AI_DOCUMENTS } from './ai-quiz-input';

export const MAX_CHAT_QUESTION = 1500;
/** Earlier messages sent along with each question, so a long chat doesn't cost more and more. */
const MAX_CHAT_HISTORY = 8;
const MAX_HISTORY_ANSWER = 6000;

export type ChatMessage = { from: 'person' | 'ai'; text: string };
export type ChatAnswer = { text: string; pages: string[] };
export type ChatRequest = { messages: ChatMessage[]; subjectId: string | null; resourceIds: string[] };

/** Checks a chat and keeps only its latest messages. The last one is the question to answer. */
export function checkChatRequest(body: unknown): { ok: true; request: ChatRequest } | { ok: false; error: string } {
    const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const invalid = { ok: false as const, error: 'Type a question' };
    if (!Array.isArray(b.messages) || !b.messages.length) return invalid;

    const messages: ChatMessage[] = [];
    for (const m of b.messages.slice(-(MAX_CHAT_HISTORY + 1))) {
        const text = typeof m?.text === 'string' ? m.text.trim() : '';
        if (!text || (m.from !== 'person' && m.from !== 'ai')) return invalid;
        if (m.from === 'person' && text.length > MAX_CHAT_QUESTION) return { ok: false, error: `Keep your question under ${MAX_CHAT_QUESTION} characters` };
        messages.push({ from: m.from, text: text.slice(0, MAX_HISTORY_ANSWER) });
    }
    while (messages[0]?.from === 'ai') messages.shift();
    if (messages.at(-1)?.from !== 'person') return invalid;

    const subjectId = typeof b.subjectId === 'string' && b.subjectId.trim() ? b.subjectId.trim() : null;
    const ids = b.resourceIds ?? [];
    if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === 'string')) return { ok: false, error: 'Invalid documents' };
    const resourceIds = [...new Set(ids)];
    if (resourceIds.length > MAX_AI_DOCUMENTS) return { ok: false, error: `Choose up to ${MAX_AI_DOCUMENTS} documents` };
    if (resourceIds.length && !subjectId) return { ok: false, error: 'Choose the subject the documents belong to' };
    return { ok: true, request: { messages, subjectId, resourceIds } };
}
