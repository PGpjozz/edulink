import { NextResponse } from 'next/server';
import { get } from '@vercel/blob';
import { requireAuth } from '@/lib/api-auth';
import { canOpenMessageFile } from '@/lib/message-files';
import { canManageFinance, isStaffRole } from '@/lib/permissions';
import { fileExtension, INLINE_TYPES, isMessagePath, isSlipPath, isStaffOnlyPath, schoolOfPath, uploadsConfigured } from '@/lib/uploads';

export const runtime = 'nodejs';

/** Serves an uploaded file to signed-in users of the same school. Teacher-only files need a staff account; message files open only for the sender and recipient; slips only for people who manage finances. */
export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    if (!uploadsConfigured()) return new NextResponse('File storage is not configured', { status: 503 });

    const path = new URL(req.url).searchParams.get('path') ?? '';
    const school = schoolOfPath(path);
    if (!school) return new NextResponse('Not found', { status: 404 });
    if (school !== auth.schoolId) return new NextResponse('Forbidden', { status: 403 });
    if (isStaffOnlyPath(path) && !isStaffRole(auth.role)) return new NextResponse('Forbidden', { status: 403 });
    const slip = isSlipPath(path);
    if (slip && !canManageFinance(auth)) return new NextResponse('Forbidden', { status: 403 });

    const inMessage = isMessagePath(path);

    try {
        if (inMessage && !(await canOpenMessageFile(school, auth.userId, path))) return new NextResponse('Forbidden', { status: 403 });

        const result = await get(path, { access: 'private' });
        if (!result || result.statusCode !== 200) return new NextResponse('Not found', { status: 404 });

        const type = result.blob.contentType || 'application/octet-stream';
        const name = path.split('/').pop() ?? `file.${fileExtension(path)}`;
        const disposition = INLINE_TYPES.has(type) ? 'inline' : 'attachment';

        return new NextResponse(result.stream, {
            headers: {
                'Content-Type': type,
                'Content-Length': String(result.blob.size),
                'Content-Disposition': `${disposition}; filename="${name.replace(/"/g, '')}"`,
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
                // Phones are often shared: the next person to sign in must not get a private file from the cache.
                'Cache-Control': inMessage || slip ? 'private, no-store' : 'private, max-age=300',
            },
        });
    } catch (error) {
        console.error('File download failed:', error);
        return new NextResponse('Not found', { status: 404 });
    }
}
