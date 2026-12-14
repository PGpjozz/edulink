import { prisma } from './prisma';
import { parseTermCalendar, type TermCalendar } from './terms';

const cache = new Map<string, { at: number; cal: TermCalendar }>();
const TTL_MS = 60_000;

/** The school's term dates (cached for a minute). */
export async function loadTermCalendar(schoolId: string): Promise<TermCalendar> {
    const hit = cache.get(schoolId);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.cal;
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { termCalendar: true } });
    const cal = parseTermCalendar(school?.termCalendar);
    cache.set(schoolId, { at: Date.now(), cal });
    return cal;
}

export function forgetTermCalendar(schoolId: string) {
    cache.delete(schoolId);
}
