import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { isStaffRole } from '@/lib/permissions';
import {
    ExportError,
    allClassListsExport,
    attendanceRegisterExport,
    classListExport,
    homeworkExport,
    peopleExport,
} from '@/lib/exports';

export const maxDuration = 60;

/**
 * GET ?type=class-list&classId= | class-lists | people | attendance&classId=&month=YYYY-MM | homework&id=
 * Returns the rows for an Excel download; the browser builds the file.
 */
export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const q = new URL(req.url).searchParams;
    try {
        switch (q.get('type')) {
            case 'class-list':
                return NextResponse.json(await classListExport(auth, q.get('classId') ?? ''));
            case 'class-lists':
                return NextResponse.json(await allClassListsExport(auth));
            case 'people':
                return NextResponse.json(await peopleExport(auth));
            case 'attendance':
                return NextResponse.json(await attendanceRegisterExport(auth, q.get('classId') ?? '', q.get('month') ?? ''));
            case 'homework':
                return NextResponse.json(await homeworkExport(auth, q.get('id') ?? ''));
            default:
                return NextResponse.json({ error: 'Unknown download' }, { status: 400 });
        }
    } catch (e) {
        if (e instanceof ExportError) return NextResponse.json({ error: e.message }, { status: e.status });
        console.error('export', e);
        return NextResponse.json({ error: 'Could not prepare the download' }, { status: 500 });
    }
}
