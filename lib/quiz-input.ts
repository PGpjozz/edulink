/** Checks a quiz sent from the quiz builder. No database code, so it can be tested. */

export type QuizOptionInput = { id?: string; text: string; isCorrect: boolean };
export type QuizQuestionInput = { id?: string; text: string; points?: number; options: QuizOptionInput[] };
export type QuizInput = {
    title?: string;
    description?: string | null;
    subjectId?: string;
    timeLimit?: string | number | null;
    questions?: QuizQuestionInput[];
};

export type CleanQuestion = { id?: string; text: string; points: number; options: { id?: string; text: string; isCorrect: boolean }[] };
export type CleanQuiz = {
    title: string;
    description: string | null;
    subjectId: string;
    timeLimit: number | null;
    questions: CleanQuestion[];
};

export type QuizCheck = { ok: true; quiz: CleanQuiz } | { ok: false; error: string };

/** Every question needs text, at least two options with text, and exactly one correct option. */
export function checkQuizInput(body: QuizInput): QuizCheck {
    const title = String(body.title ?? '').trim();
    if (!title) return { ok: false, error: 'Give the quiz a title' };
    const subjectId = String(body.subjectId ?? '').trim();
    if (!subjectId) return { ok: false, error: 'Choose a subject' };
    if (!Array.isArray(body.questions) || body.questions.length === 0) {
        return { ok: false, error: 'Add at least one question' };
    }

    const rawLimit = body.timeLimit;
    let timeLimit: number | null = null;
    if (rawLimit != null && rawLimit !== '') {
        const n = Math.round(Number(rawLimit));
        if (!Number.isFinite(n) || n < 1 || n > 600) return { ok: false, error: 'Time limit must be between 1 and 600 minutes' };
        timeLimit = n;
    }

    const questions: CleanQuestion[] = [];
    for (const [i, q] of body.questions.entries()) {
        const label = `Question ${i + 1}`;
        const text = String(q?.text ?? '').trim();
        if (!text) return { ok: false, error: `${label} has no text` };
        const points = Math.round(Number(q.points ?? 1));
        if (!Number.isFinite(points) || points < 1 || points > 100) return { ok: false, error: `${label}: points must be between 1 and 100` };
        const options = (Array.isArray(q.options) ? q.options : [])
            .map((o) => ({ id: o?.id || undefined, text: String(o?.text ?? '').trim(), isCorrect: Boolean(o?.isCorrect) }))
            .filter((o) => o.text);
        if (options.length < 2) return { ok: false, error: `${label} needs at least two options` };
        const correct = options.filter((o) => o.isCorrect).length;
        if (correct !== 1) return { ok: false, error: `${label} needs exactly one correct option` };
        questions.push({ id: q.id || undefined, text, points, options });
    }

    const description = String(body.description ?? '').trim() || null;
    return { ok: true, quiz: { title, description, subjectId, timeLimit, questions } };
}

type StoredQuestion = { id: string; points: number; options: { id: string; isCorrect: boolean }[] };

/**
 * Once learners have written a quiz, its questions, options, points and answers are fixed,
 * so their scores stay right. Wording, title, description and time limit can still change.
 * Returns the reason a change is not allowed, or null.
 */
export function lockedQuizChange(stored: StoredQuestion[], next: CleanQuestion[]): string | null {
    if (stored.length !== next.length) return 'Learners have already written this quiz, so questions cannot be added or removed. Duplicate it to make a new version.';
    const byId = new Map(stored.map((q) => [q.id, q]));
    for (const [i, q] of next.entries()) {
        const old = q.id ? byId.get(q.id) : undefined;
        if (!old) return 'Learners have already written this quiz, so questions cannot be added or removed. Duplicate it to make a new version.';
        if (old.points !== q.points) return `Question ${i + 1}: points cannot change after learners have written the quiz.`;
        if (old.options.length !== q.options.length) return `Question ${i + 1}: options cannot be added or removed after learners have written the quiz.`;
        const oldOptions = new Map(old.options.map((o) => [o.id, o]));
        for (const o of q.options) {
            const was = o.id ? oldOptions.get(o.id) : undefined;
            if (!was) return `Question ${i + 1}: options cannot be added or removed after learners have written the quiz.`;
            if (was.isCorrect !== o.isCorrect) return `Question ${i + 1}: the correct answer cannot change after learners have written the quiz.`;
        }
    }
    return null;
}
