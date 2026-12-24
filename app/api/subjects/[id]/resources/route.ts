import { NextResponse } from 'next/server';
import { del } from '@vercel/blob';
import { checkFileLink, isStaffOnlyPath, uploadedPath, uploadsConfigured } from '@/lib/uploads';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { canManageSchool, isStaffRole } from '@/lib/permissions';
import { canAccessSubject } from '@/lib/staff-context';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const { id } = await params;

        const subject = await prisma.subject.findFirst({
            where: { id, schoolId: auth.schoolId as string },
            select: { id: true }
        });

        if (!subject) {
            return new NextResponse('Subject not found', { status: 404 });
        }

        const resources = await prisma.resource.findMany({
            where: { subjectId: id, ...(isStaffRole(auth.role) ? {} : { staffOnly: false }) },
            orderBy: { createdAt: 'desc' }
        });
        return NextResponse.json(resources);
    } catch (error) {
        return new NextResponse('Internal Error', { status: 500 });
    }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ roles: ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const { id } = await params;

        const subject = await prisma.subject.findFirst({
            where: { id, schoolId: auth.schoolId as string },
            select: { id: true, teacherId: true }
        });

        if (!subject) {
            return new NextResponse('Subject not found', { status: 404 });
        }

        if (!canManageSchool(auth.role) && !(await canAccessSubject(auth, id))) {
            return new NextResponse('Forbidden', { status: 403 });
        }

        const body = await readJson<{ title?: string; fileUrl?: string; fileType?: string; fileSize?: number }>(req);
        if (body instanceof NextResponse) return body;
        const { title, fileUrl, fileType, fileSize } = body;

        if (!title?.trim() || !fileUrl) {
            return new NextResponse('Missing required fields', { status: 400 });
        }
        const link = checkFileLink(fileUrl, auth.schoolId as string);
        if (!link.ok) return new NextResponse(link.error, { status: 400 });

        const path = uploadedPath(link.url);
        const resource = await prisma.resource.create({
            data: {
                subjectId: id,
                title: title.trim().slice(0, 200),
                fileUrl: link.url,
                fileType: fileType || 'OTHER',
                fileSize,
                staffOnly: path !== null && isStaffOnlyPath(path)
            }
        });

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'CREATE_RESOURCE',
            entity: 'RESOURCE',
            entityId: resource.id,
            details: { subjectId: id, title }
        });

        return NextResponse.json(resource);
    } catch (error) {
        return new NextResponse('Internal Error', { status: 500 });
    }
}

/** DELETE ?resourceId=: removes a document and its uploaded file. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ roles: ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const { id } = await params;
        const resourceId = new URL(req.url).searchParams.get('resourceId') ?? '';
        const resource = await prisma.resource.findFirst({
            where: { id: resourceId, subjectId: id, subject: { schoolId: auth.schoolId as string } },
            select: { id: true, title: true, fileUrl: true }
        });
        if (!resource) return new NextResponse('Document not found', { status: 404 });
        if (!(await canAccessSubject(auth, id))) return new NextResponse('Forbidden', { status: 403 });

        // The file goes first: if that fails, the document stays listed and can be removed again.
        const path = uploadedPath(resource.fileUrl);
        if (path && uploadsConfigured()) await del(path);
        await prisma.resource.delete({ where: { id: resource.id } });

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'DELETE_RESOURCE',
            entity: 'RESOURCE',
            entityId: resource.id,
            details: { subjectId: id, title: resource.title }
        });
        return NextResponse.json({ ok: true });
    } catch (error) {
        console.error('Could not delete a resource:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
