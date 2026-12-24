/** Lays out AI lesson plans and worksheets as Word documents. */

import type { LessonPlanDraft, WorksheetDraft } from './ai-tools-input';
import type { DocxParagraph } from './docx';

const letter = (i: number) => String.fromCharCode(65 + i);
const marks = (n: number) => `(${n} mark${n === 1 ? '' : 's'})`;
export const totalMarks = (sheet: WorksheetDraft) => sheet.questions.reduce((sum, q) => sum + q.marks, 0);

export function lessonPlanDocument(plan: LessonPlanDraft, subject: string): DocxParagraph[] {
    return [
        { text: plan.title, style: 'title' },
        { text: subject },
        ...plan.sections.filter((s) => s.body.trim()).flatMap((s): DocxParagraph[] => [{ text: s.heading, style: 'heading' }, { text: s.body }]),
    ];
}

/** The learners' copy. It never holds the answers. */
export function worksheetDocument(sheet: WorksheetDraft, subject: string, answerLines: boolean): DocxParagraph[] {
    const out: DocxParagraph[] = [
        { text: sheet.title, style: 'title' },
        { text: `${subject}    Total: ${totalMarks(sheet)} marks` },
        { text: 'Name: ______________________________    Class: __________    Date: ______________' },
    ];
    if (sheet.instructions.trim()) out.push({ text: sheet.instructions });
    sheet.questions.forEach((q, i) => {
        out.push({ text: `${i + 1}. ${q.text}  ${marks(q.marks)}` });
        if (q.options.length) out.push({ text: q.options.map((o, n) => `${letter(n)}. ${o}`).join('\n'), indent: true });
        else if (answerLines) out.push({ text: Array(Math.min(8, q.marks + 1)).fill('_'.repeat(75)).join('\n'), indent: true });
    });
    return out;
}

export function memorandumDocument(sheet: WorksheetDraft, subject: string): DocxParagraph[] {
    return [
        { text: `Memorandum: ${sheet.title}`, style: 'title' },
        { text: `${subject}    Total: ${totalMarks(sheet)} marks    For teachers only` },
        ...sheet.questions.flatMap((q, i): DocxParagraph[] => [
            { text: `${i + 1}. ${q.text}  ${marks(q.marks)}`, bold: true },
            { text: q.answer, indent: true },
        ]),
    ];
}
