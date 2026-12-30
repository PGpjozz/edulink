import { NextResponse } from 'next/server';
import { requireAuth, type AuthContext } from './api-auth';
import { parseRand } from './finance-math';
import { canManageFinance } from './permissions';

/** Principal, owner and school admin (or anyone given the finance permission) manage fees. */
export async function requireFinance(): Promise<AuthContext | NextResponse> {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageFinance(auth)) {
        return NextResponse.json({ error: 'Only the principal or a school admin can manage school fees.' }, { status: 403 });
    }
    return auth;
}

export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** A rand amount from user input: above 0, at most R1 000 000. Typed amounts that could mean two things (1,250) are refused. */
export function parseAmount(v: unknown): number | null {
    if (typeof v === 'number') return Number.isFinite(v) && v > 0 && v <= 1_000_000 ? Math.round(v * 100) / 100 : null;
    const r = parseRand(v);
    return r.ok && r.cents > 0 && r.cents <= 100_000_000 ? r.cents / 100 : null;
}

/** "YYYY-MM-DD" to a date at midday SA time, so it never slips a day. */
export function parseDay(v: unknown): Date | null {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
    const d = new Date(`${v}T10:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d;
}
