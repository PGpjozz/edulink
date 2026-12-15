import type { AuthContext } from './api-auth';
import { canManageSchool } from './permissions';
import { assessmentTerm, parseTermQuery } from './grading';
import { loadTermCalendar } from './terms-server';

/**
 * Past school years are kept as they were. Teachers cannot change an earlier
 * year's marks, assessments or registers; the principal and admins still can
 * (and every change is in the audit log). Returns a message when blocked.
 */
export async function closedYearMessage(
    auth: Pick<AuthContext, 'role' | 'schoolId'>,
    when: { date: Date | string; term?: number | null; year?: number | null }
): Promise<string | null> {
    if (canManageSchool(auth.role) || !auth.schoolId) return null;
    const calendar = await loadTermCalendar(auth.schoolId);
    const current = parseTermQuery(new URLSearchParams(), new Date(), calendar).year;
    const { year } = assessmentTerm(when, calendar);
    if (year >= current) return null;
    return `${year} is closed, so its records stay as they were. Ask the principal or a school admin if something must change.`;
}
