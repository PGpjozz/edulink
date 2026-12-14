import { NextResponse } from 'next/server';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { canManageUsers } from '@/lib/permissions';
import { checkRateLimit } from '@/lib/rate-limit';
import { checkRows, importRows, MAX_ROWS_PER_REQUEST, type ImportKind } from '@/lib/bulk-import';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST { kind: 'learners' | 'staff', rows: [...], firstRowNumber, dryRun }
 * dryRun: checks every row and says what would happen. Otherwise creates the
 * accounts (send at most 50 rows per call) and returns their passwords once.
 */
export async function POST(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageUsers(auth)) return new NextResponse('Forbidden', { status: 403 });

    const body = await readJson<{ kind?: unknown; rows?: unknown; firstRowNumber?: unknown; dryRun?: unknown }>(req);
    if (body instanceof NextResponse) return body;

    const kind = body.kind === 'learners' || body.kind === 'staff' ? (body.kind as ImportKind) : null;
    if (!kind) return new NextResponse('kind must be learners or staff', { status: 400 });
    if (!Array.isArray(body.rows) || body.rows.length === 0) return new NextResponse('No rows to import', { status: 400 });
    const firstRowNumber = Number.isInteger(Number(body.firstRowNumber)) ? Number(body.firstRowNumber) : 2;
    const rows = body.rows.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object');

    try {
        if (body.dryRun) {
            if (rows.length > 2000) return new NextResponse('At most 2000 rows per file', { status: 400 });
            return NextResponse.json(await checkRows(auth.schoolId as string, kind, rows, firstRowNumber));
        }

        if (rows.length > MAX_ROWS_PER_REQUEST) {
            return new NextResponse(`Send at most ${MAX_ROWS_PER_REQUEST} rows at a time`, { status: 400 });
        }
        const limit = checkRateLimit(`import:${auth.userId}`, 120, 15 * 60 * 1000);
        if (!limit.allowed) return new NextResponse('Too many imports. Wait a few minutes.', { status: 429 });

        const result = await importRows({
            schoolId: auth.schoolId as string,
            actorUserId: auth.userId,
            kind,
            rows,
            firstRowNumber,
        });

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'BULK_IMPORT',
            entity: 'USER',
            entityId: kind,
            details: {
                kind,
                rows: rows.length,
                created: result.created.filter((c) => c.password).length,
                skipped: result.results.filter((r) => !r.ok).length,
            },
        });

        return NextResponse.json(result);
    } catch (error) {
        console.error('Import failed:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
