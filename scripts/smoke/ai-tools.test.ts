import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { runAiJob } from '../../lib/ai-client';
import { assessmentJob, lessonJob, noticeJob, worksheetJob } from '../../lib/ai-tools';
import { checkAiToolRequest, cleanAssessment, cleanLessonPlan, cleanWorksheet, marksByLevel, totalMarks, unfilledGaps } from '../../lib/ai-tools-input';
import { learnersDocument, lessonPlanDocument, memorandumDocument } from '../../lib/ai-tools-docx';
import { buildDocx } from '../../lib/docx';
import { isStaffOnlyPath, uploadedPath, fileUrlFor } from '../../lib/uploads';
import { lessonDocumentPath } from '../../lib/ai-quiz-input';
import { openPdf, parsePages } from '../../lib/pdf-pages';
import { PDFDocument } from 'pdf-lib';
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

const exam = {
    documentsCoverTopic: true, title: 'Term 1 test', instructions: 'Answer all the questions.',
    sections: [
        { title: 'Multiple choice', instructions: '', questions: [{ ...sheet.questions[1], level: 'LEVELKNOW' }] },
        { title: 'Fractions', instructions: 'Show your working.', questions: [{ ...sheet.questions[0], level: 'LEVELROUTINE' }, { ...sheet.questions[0], text: 'What is 2/3 + 1/6?', level: 'LEVELROUTINE' }] },
    ],
};

function fakeClient(reply: unknown) {
    const sent: { system: string; messages: unknown; output_config: { effort: string }; max_tokens: number }[] = [];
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
            { tool: 'ASSESSMENT', ...subject, marks: 50, minutes: 60, exam: true, resourceIds: ['a', 'b', 'c', 'd', 'e'] },
            { tool: 'NOTICE', about: 'Sports day' },
        ]) assert.equal(checkAiToolRequest(good).ok, true);
        for (const bad of [
            null, { tool: 'ESSAY', ...subject }, { tool: 'LESSON_PLAN', ...subject, minutes: 500 }, { tool: 'LESSON_PLAN', topic: 'Fractions', minutes: 45 },
            { tool: 'ASSESSMENT', ...subject, marks: 51, minutes: 60 }, { tool: 'ASSESSMENT', ...subject, marks: 50, minutes: 60, resourceIds: ['a', 'b', 'c', 'd', 'e', 'f'] },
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
        assert.equal((await runAiJob(job, client)).draft?.sections[0].questions.length, 2);
        assert.match(JSON.stringify(sent[0].messages), /homework, done alone/);
        assert.equal(cleanWorksheet(sheet, 3), null);
        const change = (q: object) => ({ ...sheet, questions: [sheet.questions[0], { ...sheet.questions[1], ...q }] });
        assert.equal(cleanWorksheet(change({ answer: ' ' }), 2), null);
        assert.equal(cleanWorksheet(change({ options: ['1/2', '1/2'] }), 2), null);
    });
    it('drafts a test with sections, marks and levels', async () => {
        const { client, sent } = fakeClient(exam);
        const { draft } = await runAiJob(assessmentJob({ ...input, exam: false, marks: 5, minutes: 30 }), client);
        assert.equal(totalMarks(draft!), 5);
        assert.deepEqual(marksByLevel(draft!), [{ level: 'LEVELKNOW', marks: 1 }, { level: 'LEVELROUTINE', marks: 4 }]);
        assert.match(JSON.stringify(sent[0].messages), /class test.*Total: 5 marks.*30 minutes/);
        assert.equal(sent[0].max_tokens, 24000);
        assert.equal(cleanAssessment({ ...exam, sections: [] }), null);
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
        const learners = await text(learnersDocument(cleanWorksheet(sheet, 2)!, 'Mathematics, Grade 6', true));
        assert.match(learners, /1\. What is 1\/2 \+ 1\/4\? {2}\(2 marks\)/);
        assert.match(learners, /A\. 1\/2\nB\. 1\/3/);
        assert.doesNotMatch(learners, /SECRET/);
        assert.match(await text(memorandumDocument(cleanWorksheet(sheet, 2)!, 'Mathematics, Grade 6')), /SECRET 3\/4[\s\S]*SECRET 1\/2/);
    });
    it('numbers a test by section and keeps answers and levels out of the learners’ copy', async () => {
        const paper = cleanAssessment(exam)!;
        const learners = await text(learnersDocument(paper, 'Mathematics, Grade 6    Time: 30 minutes', false));
        assert.match(learners, /Total: 5 marks[\s\S]*Question 2: Fractions {2}\(4 marks\)[\s\S]*2\.2 What is 2\/3/);
        assert.doesNotMatch(learners, /SECRET|LEVEL/);
        assert.match(await text(memorandumDocument(paper, 'Mathematics')), /SECRET 3\/4\nLevel: LEVELROUTINE[\s\S]*LEVELROUTINE: 4 of 5/);
    });
    it('escapes text and drops characters Word refuses', async () => {
        const draft = cleanLessonPlan({ ...plan, homework: 'x < 3\u0000 & y > 2\nNext line' })!;
        assert.match(await text(lessonPlanDocument(draft, 'Maths')), /Halves & quarters[\s\S]*x < 3 & y > 2\nNext line/);
    });
});

describe('teacher-only documents', () => {
    it('knows them by where they are stored, and lets the AI read them', () => {
        const url = fileUrlFor('schools/s1/staffdoc/abc-1/memo.pdf');
        assert.equal(isStaffOnlyPath(uploadedPath(url)!), true);
        assert.equal(isStaffOnlyPath('schools/s1/resource/abc-1/notes.pdf'), false);
        assert.equal(lessonDocumentPath(url), 'schools/s1/staffdoc/abc-1/memo.pdf');
    });
    it('reads page ranges', () => {
        assert.deepEqual(parsePages('3-5, 1,4', 10), { ok: true, pages: [1, 3, 4, 5] });
        for (const bad of ['', 'x', '0-2', '5-3', '9-11', '1-41', '1-30,40-60']) assert.equal(parsePages(bad, 100 - 90 * Number(bad === '9-11')).ok, false);
    });
    it('cuts only the chosen pages out of a PDF', async () => {
        const book = await PDFDocument.create();
        for (let n = 1; n <= 6; n++) book.addPage([100 + n, 200]);
        const pdf = await openPdf(new Uint8Array(await book.save()).buffer);
        const cut = await PDFDocument.load(await pdf.extract([2, 5]));
        assert.deepEqual([pdf.pageCount, ...cut.getPages().map((p) => p.getWidth())], [6, 102, 105]);
        await assert.rejects(openPdf(new TextEncoder().encode('not a pdf').buffer));
    });
});
