import { NextResponse } from 'next/server';
import { requireFinance } from '@/lib/fees-auth';
import { financeYear } from '@/lib/finances';
import { saDay } from '@/lib/finance-math';

/** GET ?year=2026: categories, entries, budget and report lines for the year. Amounts are in cents. */
export async function GET(req: Request) {
    const auth = await requireFinance();
    if (auth instanceof NextResponse) return auth;
    const y = Number(new URL(req.url).searchParams.get('year'));
    const year = Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : Number(saDay(new Date()).slice(0, 4));
    try {
        return NextResponse.json(await financeYear(auth.schoolId!, year));
    } catch (error) {
        console.error('Error loading school finances:', error);
        return NextResponse.json({ error: 'Could not load the school finances' }, { status: 500 });
    }
}
