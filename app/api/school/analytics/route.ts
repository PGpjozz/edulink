import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { dataHub } from '@/lib/data-hub';

/** The Data hub, for the owner, principal and school admin. ?term=1..4|year&grade=10 */
export async function GET(req: Request) {
    const auth = await requireAuth({ schoolAdmin: true, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const params = new URL(req.url).searchParams;
    const grade = params.get('grade');
    try {
        const hub = await dataHub(auth, { term: params.get('term'), grade: grade && grade.length < 20 ? grade : null });
        return hub ? NextResponse.json(hub) : NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    } catch (error) {
        console.error('Error building the data hub:', error);
        return NextResponse.json({ error: 'Could not load the data hub' }, { status: 500 });
    }
}
