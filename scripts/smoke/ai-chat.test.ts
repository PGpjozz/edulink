import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import Anthropic from '@anthropic-ai/sdk';
import { chatJob } from '../../lib/ai-chat';
import { checkChatRequest, type ChatMessage } from '../../lib/ai-chat-input';
import { runAiJob } from '../../lib/ai-client';
import { NameCodes } from '../../lib/ai-names';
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
            records: null,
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

describe('names in the chat', () => {
    const learner = (learnerId: string, firstName: string, lastName: string, visible = true) => ({ learnerId, firstName, lastName, visible });
    const codes = () => new NameCodes([
        learner('a', 'Thabo James', 'Mokoena'), learner('b', 'Lerato', 'Dlamini'), learner('c', 'Lerato', 'van der Merwe'),
        learner('d', 'Zinhle', 'Nkosi', false), learner('e', 'Grace', 'Zulu'), { learnerId: null, firstName: 'Sipho', lastName: 'Radebe', visible: false },
    ]);
    it('hides names however they are typed, and puts them back', () => {
        for (const typed of ['Thabo Mokoena', 'mokoena, thabo', 'THABO', 'Thabo James Mokoena', 'Mokoena']) {
            const c = codes();
            assert.equal(c.hide(`How is ${typed}'s maths?`), "How is Learner_1's maths?", typed);
            assert.deepEqual(c.learnersFor('Learner_1'), ['a']);
            assert.equal(c.restore('Learner_1 did well.'), `${typed} did well.`);
        }
        assert.equal(codes().hide('Compare Lerato van der Merwe and Thabo'), 'Compare Learner_1 and Learner_2');
    });
    it('uses one code for a learner, with the full name once looked up', () => {
        const c = codes();
        assert.equal(c.hide('thabo and Thabo Mokoena'), 'Learner_1 and Learner_1');
        assert.equal(c.learner('a'), 'Learner_1');
        assert.equal(c.restore('Learner_1 and Learner_99'), 'Thabo James Mokoena and a learner');
    });
    it('knows when a name is shared, out of reach, or not a learner', () => {
        const c = codes();
        assert.equal(c.hide('Lerato, Zinhle, Sipho Radebe, Mrs Dlamini'), 'Learner_1, Learner_2, Learner_3, Mrs Learner_4');
        assert.deepEqual([1, 2, 3, 4].map((n) => c.learnersFor(`Learner_${n}`)), [['b', 'c'], [], [], []]);
        assert.equal(c.restore('Learner_2'), 'Zinhle');
    });
    it('leaves everyday words alone but takes out numbers and emails', () => {
        assert.equal(codes().hide('The Zulu kingdom and saving grace in Grade 8'), 'The Zulu kingdom and saving grace in Grade 8');
        assert.equal(codes().hide('Grace Zulu'), 'Learner_1');
        assert.equal(codes().hide('0801015001085, 082 123 4567, +27821234567, a.b@c.co.za, 1500 x 2'), '[ID number removed], [phone number removed], [phone number removed], [email removed], 1500 x 2');
    });
});

describe('lookups in the school records', () => {
    type Sent = { messages: { role: string; content: unknown }[]; tools?: { name: string; strict: boolean; input_schema: Record<string, unknown> }[]; tool_choice?: { type: string } };
    const run = async (contents: { stop: string; content: unknown[] }[]) => {
        const sent: Sent[] = [];
        const client = new Anthropic({
            apiKey: 'test', maxRetries: 0,
            fetch: async (_url, init) => {
                sent.push(JSON.parse(String(init?.body)));
                const next = contents[Math.min(sent.length, contents.length) - 1];
                return Response.json({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: next.stop, stop_sequence: null, content: next.content, usage: { input_tokens: 10, output_tokens: 5 } });
            },
        });
        const names = new NameCodes([{ learnerId: 'a', firstName: 'Thabo', lastName: 'Mokoena', visible: true }]);
        const asked: unknown[] = [];
        const result = await runAiJob(chatJob({
            messages: [person('How is Thabo?')], role: 'TEACHER', teaches: true, subject: null, documents: [],
            records: {
                names, about: ['Their classes: 8A'],
                lookups: [{ name: 'learner', label: 'a record', description: 'One learner', input: z.object({ learner: z.string() }), run: async (input) => { asked.push(input); return { ok: true, text: JSON.stringify({ learner: names.learner('a'), average: 38 }) }; } }],
            },
        }), client);
        return { sent, asked, result };
    };
    const call = { type: 'tool_use', id: 't1', name: 'learner', input: { learner: 'Learner_1' } };
    const answer = { stop: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ documentsCoverTopic: true, answer: 'Learner_1 is on 38%.', pages: [] }), citations: null }] };

    it('looks things up without sending a name, then answers with the name', async () => {
        const thinking = { type: 'thinking', thinking: '', signature: 's' };
        const { sent, asked, result } = await run([{ stop: 'tool_use', content: [thinking, call] }, answer]);
        assert.deepEqual(result.draft, { text: 'Thabo Mokoena is on 38%.', pages: [] });
        assert.deepEqual([result.lookedUp, result.inputTokens, result.outputTokens, asked], [['a record'], 20, 10, [{ learner: 'Learner_1' }]]);
        assert.doesNotMatch(JSON.stringify(sent), /Thabo|Mokoena/);
        assert.deepEqual(sent[1].messages.slice(0, 2), sent[0].messages);
        assert.deepEqual(sent[1].messages[2].content, [thinking, call]);
        assert.equal(sent[0].tools![0].strict, true);
        assert.equal(sent[0].tools![0].input_schema.additionalProperties, false);
    });
    it('leaves out what the first model started when another one took over', async () => {
        const fallback = { type: 'fallback', from: { model: 'a' }, to: { model: 'b' } };
        const { sent, asked } = await run([{ stop: 'tool_use', content: [{ ...call, id: 't0' }, fallback, call] }, answer]);
        assert.deepEqual(sent[1].messages[2].content, [fallback, call]);
        assert.equal(asked.length, 1);
    });
    it('stops looking things up after three rounds', async () => {
        const { sent, result } = await run([{ stop: 'tool_use', content: [call] }]);
        assert.deepEqual(sent.map((s) => s.tool_choice!.type), ['auto', 'auto', 'auto', 'none']);
        assert.equal(result.draft, null);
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
