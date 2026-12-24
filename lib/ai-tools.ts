import { z } from 'zod';
import type { AiJob } from './ai-client';
import type { AiDocument } from './ai-documents';
import type { AiDifficulty } from './ai-quiz-input';
import {
    cleanLessonPlan, cleanNotice, cleanWorksheet, LESSON_SYSTEM_PROMPT, lessonPrompt, NOTICE_SYSTEM_PROMPT, WORKSHEET_SYSTEM_PROMPT, worksheetPrompt,
    type LessonPlanDraft, type NoticeDraft, type WorksheetDraft,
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

const WorksheetSchema = z.object({
    documentsCoverTopic: z.boolean(),
    title: z.string(),
    instructions: z.string().describe('One or two sentences to learners'),
    questions: z.array(z.object({
        text: z.string(),
        options: z.array(z.string()),
        marks: z.number(),
        answer: z.string().describe('For the memorandum'),
    })),
});

const NoticeSchema = z.object({ title: z.string().describe('At most ten words'), content: z.string() });

type SubjectInput = { subjectName: string; grade: string; topic: string; documents: AiDocument[] };

export function lessonJob(input: SubjectInput & { minutes: number }): AiJob<z.infer<typeof LessonSchema>, LessonPlanDraft> {
    return { system: LESSON_SYSTEM_PROMPT, prompt: lessonPrompt(input), documents: input.documents, effort: 'medium', schema: LessonSchema, clean: cleanLessonPlan };
}

export function worksheetJob(
    input: SubjectInput & { questionCount: number; difficulty: AiDifficulty; forHome: boolean }
): AiJob<z.infer<typeof WorksheetSchema>, WorksheetDraft> {
    return {
        system: WORKSHEET_SYSTEM_PROMPT,
        prompt: worksheetPrompt(input),
        documents: input.documents,
        effort: 'medium',
        schema: WorksheetSchema,
        clean: (raw) => cleanWorksheet(raw, input.questionCount),
    };
}

export function noticeJob(about: string): AiJob<z.infer<typeof NoticeSchema>, NoticeDraft> {
    return { system: NOTICE_SYSTEM_PROMPT, prompt: `What the notice is about: ${about}`, documents: [], effort: 'low', schema: NoticeSchema, clean: cleanNotice };
}
