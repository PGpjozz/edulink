/**
 * Report-card comments: drafting from real marks, and loading the numbers a
 * teacher needs to write them. The draft is only a starting point; teachers
 * edit it before saving. No outside AI service is used.
 */

import { capsLevel } from './caps';

export const GENERAL_KEY = 'GENERAL';
export const MAX_COMMENT_LENGTH = 600;

export type DraftInput = {
    firstName: string;
    mark: number | null; // weighted term mark, %
    previousMark: number | null; // previous term, %
    attendanceRate: number | null; // %, this term
    subjectName?: string | null; // null for the class teacher's general comment
    tone?: 'formal' | 'encouraging' | 'brief';
};

/** Writes a short, factual comment from the learner's numbers. Avoids pronouns. */
export function draftComment(input: DraftInput): string {
    const { firstName: name, mark, previousMark, attendanceRate, subjectName } = input;
    const tone = input.tone ?? 'formal';
    const where = subjectName ? ` in ${subjectName}` : '';
    const parts: string[] = [];

    if (mark == null) {
        parts.push(`There are not enough marks yet to comment on ${name}'s progress${where} this term.`);
    } else {
        const level = capsLevel(mark);
        if (mark >= 80) parts.push(`${name} achieved an outstanding ${mark}%${where} this term.`);
        else if (mark >= 70) parts.push(`${name} achieved a meritorious ${mark}%${where} this term.`);
        else if (mark >= 60) parts.push(`${name} achieved a substantial ${mark}%${where} this term.`);
        else if (mark >= 50) parts.push(`${name} achieved an adequate ${mark}%${where} this term.`);
        else if (mark >= 40) parts.push(`${name} achieved ${mark}%${where} this term (moderate achievement, level ${level.level}).`);
        else parts.push(`${name} achieved ${mark}%${where} this term, which is below the expected level.`);

        if (previousMark != null) {
            const diff = mark - previousMark;
            if (diff >= 5) parts.push(`This is an improvement of ${diff} percentage points on last term.`);
            else if (diff <= -5) parts.push(`This is ${Math.abs(diff)} percentage points lower than last term.`);
            else parts.push('Results are in line with last term.');
        }

        if (tone !== 'brief') {
            if (mark >= 70) parts.push(tone === 'encouraging' ? 'Keep up the excellent work!' : 'This standard should be maintained.');
            else if (mark >= 50) {
                parts.push(
                    tone === 'encouraging'
                        ? `With regular revision, ${name} can reach an even higher level.`
                        : 'Regular revision and practice will help to raise this further.'
                );
            } else {
                parts.push(
                    tone === 'encouraging'
                        ? `${name} can improve with extra practice and by asking for help early. We believe it is possible.`
                        : `Extra support and consistent practice are needed. Please contact the ${subjectName ? 'subject' : 'class'} teacher to discuss a plan.`
                );
            }
        }
    }

    if (attendanceRate != null && attendanceRate < 85 && tone !== 'brief') {
        parts.push(`Attendance was ${attendanceRate}% this term; regular attendance will help.`);
    }

    return parts.join(' ').slice(0, MAX_COMMENT_LENGTH);
}

export function cleanComment(raw: unknown): string {
    return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, MAX_COMMENT_LENGTH) : '';
}
