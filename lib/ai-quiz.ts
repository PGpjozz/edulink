import { z } from 'zod';
import type { AiJob } from './ai-client';
import type { AiDocument } from './ai-documents';
import { cleanAiQuiz, QUIZ_SYSTEM_PROMPT, quizPrompt, type AiDifficulty, type AiQuizDraft } from './ai-quiz-input';

const QuizSchema = z.object({
    documentsCoverTopic: z.boolean(),
    title: z.string(),
    description: z.string().describe('One sentence for learners on what the quiz covers'),
    questions: z.array(
        z.object({
            text: z.string(),
            options: z.array(z.object({ text: z.string(), isCorrect: z.boolean() })),
        })
    ),
});

type QuizInput = {
    subjectName: string;
    grade: string;
    topic: string;
    questionCount: number;
    difficulty: AiDifficulty;
    documents: AiDocument[];
};

export function quizJob(input: QuizInput): AiJob<z.infer<typeof QuizSchema>, AiQuizDraft> {
    return {
        system: QUIZ_SYSTEM_PROMPT,
        prompt: quizPrompt(input),
        documents: input.documents,
        effort: 'medium',
        schema: QuizSchema,
        clean: (raw) => cleanAiQuiz(raw, input.questionCount),
    };
}
