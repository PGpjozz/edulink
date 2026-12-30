import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { put } from '@vercel/blob';
import { requireAuth, writeAuditLog, type AuthContext } from '@/lib/api-auth';
import { canManageFinance, canManageSchool } from '@/lib/permissions';
import { checkRateLimit } from '@/lib/rate-limit';
import { messageFileFolder } from '@/lib/message-files';
import { blobPath, checkUpload, fileExtension, fileUrlFor, SLIP_TYPES, UPLOAD_KINDS, uploadsConfigured, type UploadKind } from '@/lib/uploads';

export const runtime = 'nodejs';

/** Who may upload which kind of file. */
const KIND_ROLES: Record<UploadKind, (role: string, auth: AuthContext) => boolean> = {
    handin: (r) => r === 'LEARNER',
    homework: (r) => r === 'LEARNER',
    resource: (r) => ['TEACHER', 'HOD'].includes(r) || canManageSchool(r),
    staffdoc: (r) => ['TEACHER', 'HOD'].includes(r) || canManageSchool(r),
    logo: (r) => canManageSchool(r),
    // Files attached to a message: anyone who can send messages.
    message: () => true,
    slip: (_r, auth) => canManageFinance(auth),
};

/** GET: tells the page whether uploads are switched on. */
export async function GET() {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    return NextResponse.json({ enabled: uploadsConfigured() });
}

/** POST multipart form: file, kind. Returns { url, name, size }. */
export async function POST(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    if (!uploadsConfigured()) {
        return new NextResponse('File uploads are not switched on yet. Share a link instead.', { status: 503 });
    }

    const limit = checkRateLimit(`upload:${auth.userId}`, 30, 15 * 60 * 1000);
    if (!limit.allowed) {
        return new NextResponse('Too many uploads. Try again in a few minutes.', { status: 429 });
    }

    let form: FormData;
    try {
        form = await req.formData();
    } catch {
        return new NextResponse('The file is too big or the upload was cut off. Files must be under 4 MB.', { status: 400 });
    }

    const kind = String(form.get('kind') ?? '') as UploadKind;
    if (!(UPLOAD_KINDS as readonly string[]).includes(kind)) {
        return new NextResponse('Unknown upload type', { status: 400 });
    }
    if (!KIND_ROLES[kind](auth.role, auth)) {
        return new NextResponse('Forbidden', { status: 403 });
    }

    const file = form.get('file');
    if (!(file instanceof File)) {
        return new NextResponse('Choose a file to upload', { status: 400 });
    }

    const check = checkUpload(file);
    if (!check.ok) return new NextResponse(check.error, { status: 400 });
    if (kind === 'slip' && !SLIP_TYPES.includes(fileExtension(file.name))) {
        return new NextResponse('A slip must be a photo or a PDF', { status: 400 });
    }

    try {
        const folder = kind === 'message' ? messageFileFolder(auth.userId) : randomUUID();
        const pathname = blobPath(auth.schoolId as string, kind, file.name, folder);
        const blob = await put(pathname, file, {
            access: 'private',
            contentType: check.contentType,
            addRandomSuffix: false,
        });

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'UPLOAD_FILE',
            entity: 'FILE',
            entityId: blob.pathname,
            details: { kind, size: file.size, name: file.name },
        });

        return NextResponse.json({ url: fileUrlFor(blob.pathname), name: file.name, size: file.size });
    } catch (error) {
        console.error('Upload failed:', error);
        return new NextResponse('The upload failed. Try again.', { status: 502 });
    }
}
