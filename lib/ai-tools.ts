import { z } from 'zod';
import type { AiJob } from './ai-client';
import type { AiDocument } from './ai-documents';
import type { AiDifficulty } from './ai-quiz-input';
import {
    ASSESSMENT_SYSTEM_PROMPT, assessmentPrompt, cleanAssessment, cleanLessonPlan, cleanNotice, cleanWorksheet, LESSON_SYSTEM_PROMPT, lessonPrompt, NOTICE_SYSTEM_PROMPT, WORKSHEET_SYSTEM_PROMPT, worksheetPrompt,
    type LessonPlanDraft, type NoticeDraft, type PaperDraft,
} from './ai-tools-input';

const LessonSchema = z.object({
    documentsCoverTopic: z.boolean(),
    title: z.string(),
    objectives: z.string(),
    priorKnowledge: z.string(),
    materials: z.string(),
    steps: z.array(z.object({
        name: z.string().describe('Such as Introduction, Teaching, Practice or Closing'),
        minutes: z.number(),
        activity: z.string().describe('What the teacher does and what learners do, with the examples and answers'),
    })),
    assessment: z.string().describe('How the teacher checks understanding during the lesson'),
    support: z.string(),
    extension: z.string(),
    homework: z.string(),
});

const question = {
    text: z.string(),
    options: z.array(z.string()),
    marks: z.number(),
    answer: z.string().describe('For the memorandum'),
};

const AssessmentSchema = z.object({
    documentsCoverTopic: z.boolean(),
    title: z.string(),
    instructions: z.string().describe('Instructions to learners for the whole paper, one per line'),
    sections: z.array(z.object({
        title: z.string(),
        instructions: z.string().describe('Empty when the section needs none'),
        questions: z.array(z.object({ ...question, level: z.string().describe('CAPS cognitive level') })),
    })),
});

const WorksheetSchema = z.object({
    documentsCoverTopic: z.boolean(),
    title: z.string(),
    instructions: z.string().describe('One or two sentences to learners'),
    questions: z.array(z.object(question)),
});

const NoticeSchema = z.object({ title: z.string().describe('At most ten words'), content: z.string() });

type SubjectInput = { subjectName: string; grade: string; topic: string; documents: AiDocument[] };

export function lessonJob(input: SubjectInput & { minutes: number }): AiJob<z.infer<typeof LessonSchema>, LessonPlanDraft> {
    return { system: LESSON_SYSTEM_PROMPT, prompt: lessonPrompt(input), documents: input.documents, effort: 'medium', schema: LessonSchema, clean: cleanLessonPlan };
}

export function worksheetJob(
    input: SubjectInput & { questionCount: number; difficulty: AiDifficulty; forHome: boolean }
): AiJob<z.infer<typeof WorksheetSchema>, PaperDraft> {
    return {
        system: WORKSHEET_SYSTEM_PROMPT,
        prompt: worksheetPrompt(input),
        documents: input.documents,
        effort: 'medium',
        schema: WorksheetSchema,
        clean: (raw) => cleanWorksheet(raw, input.questionCount),
    };
}

export function assessmentJob(
    input: SubjectInput & { exam: boolean; marks: number; minutes: number }
): AiJob<z.infer<typeof AssessmentSchema>, PaperDraft> {
    return {
        system: ASSESSMENT_SYSTEM_PROMPT,
        prompt: assessmentPrompt(input),
        documents: input.documents,
        effort: 'medium',
        long: true,
        schema: AssessmentSchema,
        clean: cleanAssessment,
    };
}

export function noticeJob(about: string): AiJob<z.infer<typeof NoticeSchema>, NoticeDraft> {
    return { system: NOTICE_SYSTEM_PROMPT, prompt: `What the notice is about: ${about}`, documents: [], effort: 'low', schema: NoticeSchema, clean: cleanNotice };
}
