import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson } from '@/lib/api-auth';

const STATUSES = ['NEW', 'CONTACTED', 'CLOSED'];

/** PATCH (provider): { status }. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ roles: ['PROVIDER'] });
    if (auth instanceof NextResponse) return auth;
    const { id } = await params;
    const body = await readJson<{ status?: string }>(req);
    if (body instanceof NextResponse) return body;
    if (!body.status || !STATUSES.includes(body.status)) return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
    const found = await prisma.enquiry.findUnique({ where: { id }, select: { id: true } });
    if (!found) return new NextResponse('Not found', { status: 404 });
    return NextResponse.json(await prisma.enquiry.update({ where: { id }, data: { status: body.status } }));
}
