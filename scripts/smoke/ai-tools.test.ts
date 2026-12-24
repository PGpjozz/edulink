import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { runAiJob } from '../../lib/ai-client';
import { lessonJob, noticeJob, worksheetJob } from '../../lib/ai-tools';
import { checkAiToolRequest, cleanLessonPlan, cleanWorksheet, unfilledGaps } from '../../lib/ai-tools-input';
import { lessonPlanDocument, memorandumDocument, worksheetDocument } from '../../lib/ai-tools-docx';
import { buildDocx } from '../../lib/docx';
import { officeText } from '../../lib/ai-documents';

const plan = {
    documentsCoverTopic: true, title: 'Fractions', objectives: '- Add fractions', priorKnowledge: '', materials: 'Board',
    steps: [{ name: 'Introduction', minutes: 10, activity: 'Halves & quarters' }, { name: 'Practice', minutes: 35, activity: 'Page work' }],
    assessment: 'Exit question', support: 'Fraction strips', extension: 'Mixed numbers', homework: 'Three sums',
};
const sheet = {
    documentsCoverTopic: true, title: 'Fractions', instructions: 'Show your working.',
    questions: [
        { text: 'What is 1/2 + 1/4?', options: [], marks: 2, answer: 'SECRET 3/4' },
        { text: 'Which is biggest?', options: ['1/2', '1/3', '1/4'], marks: 1, answer: 'SECRET 1/2' },
    ],
};

function fakeClient(reply: unknown) {
    const sent: { system: string; messages: unknown; output_config: { effort: string } }[] = [];
    const client = new Anthropic({
        apiKey: 'test',
        maxRetries: 0,
        fetch: async (_url, init) => {
            sent.push(JSON.parse(String(init?.body)));
            return Response.json({
                id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', stop_sequence: null,
                content: [{ type: 'text', text: JSON.stringify(reply), citations: null }], usage: { input_tokens: 1, output_tokens: 1 },
            });
        },
    });
    return { client, sent };
}

describe('AI tool requests', () => {
    const subject = { subjectId: 's1', topic: 'Fractions' };
    it('accepts good requests and rejects bad ones', () => {
        for (const good of [
            { tool: 'LESSON_PLAN', ...subject, minutes: 45 },
            { tool: 'WORKSHEET', ...subject, questionCount: 10, difficulty: 'mixed', forHome: true },
            { tool: 'NOTICE', about: 'Sports day' },
        ]) assert.equal(checkAiToolRequest(good).ok, true);
        for (const bad of [
            null, { tool: 'ESSAY', ...subject }, { tool: 'LESSON_PLAN', ...subject, minutes: 500 }, { tool: 'LESSON_PLAN', topic: 'Fractions', minutes: 45 },
            { tool: 'WORKSHEET', ...subject, questionCount: 16, difficulty: 'mixed' }, { tool: 'NOTICE', about: ' ' }, { tool: 'NOTICE', about: 'x'.repeat(1001) },
        ]) assert.equal(checkAiToolRequest(bad).ok, false);
    });
});

describe('AI tool replies', () => {
    const input = { subjectName: 'Mathematics', grade: '6', topic: 'Fractions', documents: [] };
    it('drafts a lesson plan, leaving out empty sections', async () => {
        const { client, sent } = fakeClient(plan);
        const { draft } = await runAiJob(lessonJob({ ...input, minutes: 45 }), client);
        assert.deepEqual(draft?.sections.slice(0, 3).map((s) => s.heading), ['What learners will be able to do', 'What you need', 'Introduction (10 min)']);
        assert.match(JSON.stringify(sent[0].messages), /Mathematics.*Grade: 6.*45 minutes/);
        assert.equal(cleanLessonPlan({ ...plan, steps: [] }), null);
    });
    it('drafts a worksheet and rejects one that is short, unanswered or has repeated options', async () => {
        const job = worksheetJob({ ...input, questionCount: 2, difficulty: 'easy', forHome: true });
        const { client, sent } = fakeClient(sheet);
        assert.equal((await runAiJob(job, client)).draft?.questions.length, 2);
        assert.match(JSON.stringify(sent[0].messages), /homework, done alone/);
        assert.equal(cleanWorksheet(sheet, 3), null);
        const change = (q: object) => ({ ...sheet, questions: [sheet.questions[0], { ...sheet.questions[1], ...q }] });
        assert.equal(cleanWorksheet(change({ answer: ' ' }), 2), null);
        assert.equal(cleanWorksheet(change({ options: ['1/2', '1/2'] }), 2), null);
    });
    it('drafts a notice and finds the gaps left to fill in', async () => {
        const { client, sent } = fakeClient({ title: 'Sports day', content: 'Join us on [date] at [time]. See you on [date].' });
        const { draft } = await runAiJob(noticeJob('Sports day'), client);
        assert.deepEqual(unfilledGaps(draft!.content), ['[date]', '[time]']);
        assert.equal(sent[0].output_config.effort, 'low');
    });
});

describe('Word files', () => {
    const text = async (paragraphs: Parameters<typeof buildDocx>[0]) =>
        officeText(await buildDocx(paragraphs).generateAsync({ type: 'uint8array' }), 'docx');
    it('keeps the answers out of the learners’ copy', async () => {
        const learners = await text(worksheetDocument(sheet, 'Mathematics, Grade 6', true));
        assert.match(learners, /1\. What is 1\/2 \+ 1\/4\? {2}\(2 marks\)/);
        assert.match(learners, /A\. 1\/2\nB\. 1\/3/);
        assert.doesNotMatch(learners, /SECRET/);
        assert.match(await text(memorandumDocument(sheet, 'Mathematics, Grade 6')), /SECRET 3\/4[\s\S]*SECRET 1\/2/);
    });
    it('escapes text and drops characters Word refuses', async () => {
        const draft = cleanLessonPlan({ ...plan, homework: 'x < 3\u0000 & y > 2\nNext line' })!;
        assert.match(await text(lessonPlanDocument(draft, 'Maths')), /Halves & quarters[\s\S]*x < 3 & y > 2\nNext line/);
    });
});
