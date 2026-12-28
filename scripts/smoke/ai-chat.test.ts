import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { chatJob } from '../../lib/ai-chat';
import { checkChatRequest, type ChatMessage } from '../../lib/ai-chat-input';
import { runAiJob } from '../../lib/ai-client';
import { APP_GUIDE } from '../../lib/app-guide';
import { canAccessDashboardPath } from '../../lib/dashboard-roles';
import { flatNav, getNavSections } from '../../app/components/nav-config';

const person = (text: string): ChatMessage => ({ from: 'person', text });
const ai = (text: string): ChatMessage => ({ from: 'ai', text });

describe('chat requests', () => {
    it('rejects chats without a question, and documents without a subject', () => {
        for (const bad of [
            null, {}, { messages: [] }, { messages: [ai('Hello')] }, { messages: [person(' ')] }, { messages: [{ from: 'system', text: 'x' }, person('Hi')] },
            { messages: [person('x'.repeat(1501))] }, { messages: [person('Hi')], resourceIds: ['a'] },
            { messages: [person('Hi')], subjectId: 's1', resourceIds: ['a', 'b', 'c', 'd'] },
        ]) assert.equal(checkChatRequest(bad).ok, false);
    });
    it('keeps only the latest messages and starts with a question', () => {
        const messages = Array.from({ length: 21 }, (_, i) => (i % 2 ? ai(`a${i}`) : person(`q${i}`)));
        const checked = checkChatRequest({ messages });
        assert.ok(checked.ok);
        assert.deepEqual([checked.request.messages.length, checked.request.messages[0], checked.request.messages.at(-1)], [9, person('q12'), person('q20')]);
    });
});

describe('chat answers', () => {
    it('sends the documents first and marks what can be reused, then returns only real pages', async () => {
        let sent: { system: unknown; messages: { role: string; content: unknown }[]; max_tokens: number } | undefined;
        const client = new Anthropic({
            apiKey: 'test',
            maxRetries: 0,
            fetch: async (_url, init) => {
                sent = JSON.parse(String(init?.body));
                const reply = { documentsCoverTopic: false, answer: ' Open Messages. ', pages: ['/dashboard/messages', '/dashboard/made-up', '/dashboard/messages'] };
                return Response.json({
                    id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', stop_sequence: null,
                    content: [{ type: 'text', text: JSON.stringify(reply), citations: null }],
                    usage: { input_tokens: 10, cache_creation_input_tokens: 200, cache_read_input_tokens: 3000, output_tokens: 5 },
                });
            },
        });
        const result = await runAiJob(chatJob({
            messages: [person('One'), ai('Two'), person('Three')], role: 'HOD', teaches: true,
            subject: { subjectName: 'Mathematics', grade: '6' },
            documents: [{ title: 'Notes', kind: 'text', text: 'Fractions' }, { title: 'Paper', kind: 'text', text: 'Sums' }],
        }), client);
        assert.deepEqual(result.draft, { text: 'Open Messages.', pages: ['/dashboard/messages'] });
        assert.equal(result.documentsCoverTopic, false);
        assert.equal(result.inputTokens, 3210);
        assert.equal(sent!.max_tokens, 6000);
        assert.deepEqual(sent!.messages.map((m) => m.role), ['user', 'user', 'assistant', 'user']);
        const first = sent!.messages[0].content as { type: string; cache_control?: unknown; text?: string }[];
        assert.deepEqual(first.map((b) => [b.type, Boolean(b.cache_control)]), [['document', false], ['document', true], ['text', false]]);
        assert.match(first[2].text!, /Head of Department, who also teaches\nSubject they chose: Mathematics, Grade 6/);
        assert.match(JSON.stringify(sent!.system), /cache_control/);
    });
});

describe('the guide to the app', () => {
    const staff = [['SCHOOL_OWNER', true], ['PRINCIPAL', true], ['SCHOOL_ADMIN', false], ['HOD', true], ['HOD', false], ['TEACHER', true]] as const;
    it('covers every page in the staff menus, under the same name', () => {
        const guide = new Map(APP_GUIDE.map((p) => [p.path, p.name]));
        for (const [role, teaches] of staff) {
            for (const page of flatNav(getNavSections(role, role, teaches, true))) {
                if (page.path !== '/dashboard/ask') assert.equal(guide.get(page.path), page.label, page.path);
            }
        }
    });
    it('puts the chat in every staff menu, but only for schools with AI, and never for learners or parents', () => {
        const hasChat = (role: string, teaches: boolean, hasAi: boolean) => flatNav(getNavSections(role, role, teaches, hasAi)).some((p) => p.path === '/dashboard/ask');
        for (const [role, teaches] of staff) assert.deepEqual([hasChat(role, teaches, true), hasChat(role, teaches, false)], [true, false]);
        for (const role of ['LEARNER', 'PARENT'] as const) {
            assert.equal(hasChat(role, false, true), false);
            assert.equal(canAccessDashboardPath('/dashboard/ask', [role]), false);
        }
    });
});
