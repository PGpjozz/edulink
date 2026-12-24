/** Lays out AI lesson plans, worksheets, tests and exam papers as Word documents. */

import { marksByLevel, questionNumber, sectionMarks, totalMarks, type LessonPlanDraft, type PaperDraft, type PaperSection } from './ai-tools-input';
import type { DocxParagraph } from './docx';

const letter = (i: number) => String.fromCharCode(65 + i);
const marks = (n: number) => `(${n} mark${n === 1 ? '' : 's'})`;
const sectionHeading = (s: PaperSection, i: number): DocxParagraph => ({ text: `Question ${i + 1}: ${s.title}  ${marks(sectionMarks(s))}`, style: 'heading' });

export function lessonPlanDocument(plan: LessonPlanDraft, subject: string): DocxParagraph[] {
    return [
        { text: plan.title, style: 'title' },
        { text: subject },
        ...plan.sections.filter((s) => s.body.trim()).flatMap((s): DocxParagraph[] => [{ text: s.heading, style: 'heading' }, { text: s.body }]),
    ];
}

/** The learners' copy. It never holds the answers or cognitive levels. details is the line under the title, such as subject and time. */
export function learnersDocument(paper: PaperDraft, details: string, answerLines: boolean): DocxParagraph[] {
    const out: DocxParagraph[] = [
        { text: paper.title, style: 'title' },
        { text: `${details}    Total: ${totalMarks(paper)} marks` },
        { text: 'Name: ______________________________    Class: __________    Date: ______________' },
    ];
    if (paper.instructions.trim()) out.push({ text: paper.instructions });
    paper.sections.forEach((s, si) => {
        if (s.title) out.push(sectionHeading(s, si));
        if (s.instructions.trim()) out.push({ text: s.instructions });
        s.questions.forEach((q, qi) => {
            out.push({ text: `${questionNumber(paper, si, qi)}${s.title ? '' : '.'} ${q.text}  ${marks(q.marks)}` });
            if (q.options.length) out.push({ text: q.options.map((o, n) => `${letter(n)}. ${o}`).join('\n'), indent: true });
            else if (answerLines) out.push({ text: Array(Math.min(8, q.marks + 1)).fill('_'.repeat(75)).join('\n'), indent: true });
        });
    });
    return out;
}

export function memorandumDocument(paper: PaperDraft, details: string): DocxParagraph[] {
    const levels = marksByLevel(paper);
    return [
        { text: `Memorandum: ${paper.title}`, style: 'title' },
        { text: `${details}    Total: ${totalMarks(paper)} marks    For teachers only` },
        ...paper.sections.flatMap((s, si): DocxParagraph[] => [
            ...(s.title ? [sectionHeading(s, si)] : []),
            ...s.questions.flatMap((q, qi): DocxParagraph[] => [
                { text: `${questionNumber(paper, si, qi)}${s.title ? '' : '.'} ${q.text}  ${marks(q.marks)}`, bold: true },
                { text: q.level ? `${q.answer}\nLevel: ${q.level}` : q.answer, indent: true },
            ]),
        ]),
        ...(levels.length
            ? [{ text: 'Marks for each cognitive level', style: 'heading' as const }, { text: levels.map((l) => `${l.level}: ${l.marks} of ${totalMarks(paper)}`).join('\n') }]
            : []),
    ];
}
