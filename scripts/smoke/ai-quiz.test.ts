import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import JSZip from 'jszip';
import { checkAiQuizRequest, cleanAiQuiz, lessonDocumentPath, monthlyLimit, monthStart } from '../../lib/ai-quiz-input';
import { checkDocumentLength, DocumentsTooLongError, draftQuiz } from '../../lib/ai-quiz';
import { toAiDocument, UnreadableDocumentError } from '../../lib/ai-documents';
import { fileUrlFor } from '../../lib/uploads';

const question = (text = 'What is 2 + 2?') => ({
    text,
    options: [{ text: '3', isCorrect: false }, { text: '4', isCorrect: true }, { text: '5', isCorrect: false }, { text: '22', isCorrect: false }],
});
const quiz = { documentsCoverTopic: false, title: 'Adding', description: 'Adding small numbers', questions: [question(), question('What is 1 + 3?')] };
const input = { subjectName: 'Mathematics', grade: '4', topic: 'Adding', questionCount: 2, difficulty: 'easy' as const, documents: [] };

/** A real SDK client whose network call is answered here, so the request it builds can be checked. */
function fakeClient(reply: { stop_reason: string; text?: string; count?: number }) {
    const sent: Record<string, unknown>[] = [];
    const client = new Anthropic({
        apiKey: 'test',
        maxRetries: 0,
        fetch: async (url, init) => {
            sent.push(JSON.parse(String(init?.body)));
            if (String(url).includes('count_tokens')) return Response.json({ input_tokens: reply.count });
            return Response.json({
                id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6',
                content: reply.text === undefined ? [] : [{ type: 'text', text: reply.text, citations: null }],
                stop_reason: reply.stop_reason, stop_sequence: null,
                usage: { input_tokens: 700, output_tokens: 900 },
            });
        },
    });
    return { client, sent };
}

describe('AI quiz request', () => {
    const good = { subjectId: 's1', topic: 'Fractions', questionCount: 10, difficulty: 'mixed' };
    it('accepts a good request and rejects bad ones', () => {
        assert.equal(checkAiQuizRequest(good).ok, true);
        for (const bad of [null, { ...good, subjectId: '' }, { ...good, topic: ' ' }, { ...good, topic: 'x'.repeat(501) }, { ...good, questionCount: 16 }, { ...good, questionCount: 2.5 }, { ...good, difficulty: 'hard' }]) {
            assert.equal(checkAiQuizRequest(bad).ok, false);
        }
    });
    it('starts the month at midnight in South Africa', () => {
        assert.equal(monthStart(new Date('2026-12-31T21:59:00Z')).toISOString(), '2026-11-30T22:00:00.000Z');
        assert.equal(monthStart(new Date('2026-12-31T22:00:00Z')).toISOString(), '2026-12-31T22:00:00.000Z');
    });
    it('reads the monthly limit, and allows 0', () => {
        assert.equal(monthlyLimit(''), 200);
        assert.equal(monthlyLimit('0'), 0);
        assert.equal(monthlyLimit('50'), 50);
        assert.equal(monthlyLimit('lots'), 200);
    });
});

describe('AI quiz reply', () => {
    it('rejects drafts with no single right answer, repeated options or too few questions', () => {
        assert.ok(cleanAiQuiz(quiz, 2));
        assert.equal(cleanAiQuiz(quiz, 3), null);
        const twoRight = structuredClone(quiz);
        twoRight.questions[0].options[0].isCorrect = true;
        assert.equal(cleanAiQuiz(twoRight, 2), null);
        const repeated = structuredClone(quiz);
        repeated.questions[0].options[0].text = '4';
        assert.equal(cleanAiQuiz(repeated, 2), null);
    });
    it('returns a draft and its token counts', async () => {
        const { client, sent } = fakeClient({ stop_reason: 'end_turn', text: JSON.stringify(quiz) });
        const result = await draftQuiz(input, client);
        assert.equal(result.draft?.questions.length, 2);
        assert.equal(result.outputTokens, 900);
        assert.equal(sent[0].model, 'claude-opus-5-6');
        assert.equal((sent[0].output_config as { format: { type: string } }).format.type, 'json_schema');
        assert.match(JSON.stringify(sent[0].messages), /Mathematics.*Grade: 4/);
    });
    it('gives no draft when Claude declines or the reply is cut off', async () => {
        const declined = await draftQuiz(input, fakeClient({ stop_reason: 'refusal' }).client);
        assert.deepEqual([declined.draft, declined.declined], [null, true]);
        for (const reply of [{ stop_reason: 'max_tokens', text: '{"title":' }, { stop_reason: 'end_turn', text: 'not json' }]) {
            const result = await draftQuiz(input, fakeClient(reply).client);
            assert.deepEqual([result.draft, result.declined], [null, false]);
        }
    });
});

describe('school documents', () => {
    const file = (kind: string, name: string) => fileUrlFor(`schools/s1/${kind}/abc-1/${name}`);
    const zip = async (files: Record<string, string>) => {
        const z = new JSZip();
        for (const [name, body] of Object.entries(files)) z.file(name, body);
        return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    };

    it('reads only files uploaded as subject resources', () => {
        assert.equal(lessonDocumentPath(file('resource', 'notes.pdf')), 'schools/s1/resource/abc-1/notes.pdf');
        assert.equal(lessonDocumentPath(file('handin', 'essay.pdf')), null);
        assert.equal(lessonDocumentPath(file('resource', 'video.mp4')), null);
        assert.equal(lessonDocumentPath('https://example.com/notes.pdf'), null);
        assert.equal(lessonDocumentPath('/api/files?path=%'), null);
    });
    it('allows up to three documents', () => {
        const ask = (resourceIds: unknown) => checkAiQuizRequest({ subjectId: 's1', topic: 'Fractions', questionCount: 5, difficulty: 'easy', resourceIds });
        assert.equal(ask(['a', 'b', 'c']).ok, true);
        assert.equal(ask(['a', 'b', 'c', 'd']).ok, false);
        assert.equal(ask([1]).ok, false);
    });
    it('reads Word text and PowerPoint slides in order', async () => {
        const docx = await zip({ 'word/document.xml': '<w:p><w:r><w:t xml:space="preserve">Salt &amp; </w:t></w:r><w:r><w:t>water</w:t></w:r></w:p><w:p><w:r><w:tab/><w:t>2 &lt; 3</w:t></w:r></w:p>' });
        assert.deepEqual(await toAiDocument('Notes', 'docx', docx), { title: 'Notes', kind: 'text', text: 'Salt & water\n\t2 < 3' });
        const slide = (t: string) => `<a:p><a:r><a:t>${t}</a:t></a:r></a:p>`;
        const pptx = await zip({ 'ppt/slides/slide10.xml': slide('Ten'), 'ppt/slides/slide2.xml': slide('Two') });
        assert.deepEqual(await toAiDocument('Slides', 'pptx', pptx), { title: 'Slides', kind: 'text', text: 'Two\n\nTen' });
    });
    it('refuses empty, damaged and over-large files', async () => {
        const bomb = await zip({ 'word/document.xml': `<w:p><w:t>${'a'.repeat(21 * 1024 * 1024)}</w:t></w:p>` });
        for (const [ext, data] of [['docx', Buffer.from('not a zip')], ['txt', Buffer.from(' ')], ['docx', bomb]] as const) {
            await assert.rejects(toAiDocument('File', ext, data), UnreadableDocumentError);
        }
    });
    it('sends the documents, and says when they miss the topic', async () => {
        const { client, sent } = fakeClient({ stop_reason: 'end_turn', text: JSON.stringify(quiz), count: 100_001 });
        const withDocs = { ...input, documents: [{ title: 'Notes', kind: 'text' as const, text: 'Adding is counting on.' }, { title: 'Book', kind: 'pdf' as const, base64: 'JVBERi0=' }] };
        await assert.rejects(checkDocumentLength(withDocs, client), DocumentsTooLongError);
        const result = await draftQuiz(withDocs, client);
        assert.equal(result.documentsCoverTopic, false);
        const content = (sent[1].messages as { content: { type: string }[] }[])[0].content;
        assert.deepEqual(content.map((c) => c.type), ['document', 'document', 'text']);
        assert.equal((await draftQuiz(input, client)).documentsCoverTopic, true);
    });
});
