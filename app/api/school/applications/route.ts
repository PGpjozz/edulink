import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { canManageAdmissions } from '@/lib/permissions';
import { approveApplication, ApprovalError } from '@/lib/admissions';
import { createNotification } from '@/lib/notifications';
import { parseLearnerId } from '@/lib/sign-in-id';
import { sendEmail } from '@/lib/email';
import { checkLearnerCapacity } from '@/lib/school-subscription';
import { BRAND } from '@/lib/branding';
import { escapeHtml } from '@/lib/escape-html';

export async function GET() {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    if (!canManageAdmissions(auth)) {
        return new NextResponse('Forbidden', { status: 403 });
    }

    try {
        const applications = await prisma.application.findMany({
            where: { schoolId: auth.schoolId as string },
            orderBy: { createdAt: 'desc' },
        });
        return NextResponse.json(applications);
    } catch {
        return new NextResponse('Internal Error', { status: 500 });
    }
}

export async function PATCH(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    if (!canManageAdmissions(auth)) {
        return new NextResponse('Forbidden', { status: 403 });
    }

    try {
        const body = await readJson<{
            id?: string;
            status?: string;
            classId?: string;
            idNumber?: string;
            parentFirstName?: string;
            parentLastName?: string;
        }>(req);
        if (body instanceof NextResponse) return body;
        const { id, status, classId, idNumber } = body;

        if (!id || !status) {
            return new NextResponse('Missing required fields', { status: 400 });
        }

        const allowedStatuses = ['PENDING', 'APPROVED', 'REJECTED'];
        if (!allowedStatuses.includes(status)) {
            return new NextResponse('Invalid status', { status: 400 });
        }

        const application = await prisma.application.findUnique({
            where: { id },
            include: { school: true },
        });

        if (!application) return new NextResponse('Application not found', { status: 404 });
        if (application.schoolId !== auth.schoolId) {
            return new NextResponse('Forbidden', { status: 403 });
        }

        if (status === 'APPROVED' && application.status !== 'APPROVED') {
            const id = parseLearnerId(idNumber ?? application.idNumber);
            if (!id.ok) return new NextResponse(id.error, { status: 400 });

            const capacity = await checkLearnerCapacity(application.schoolId);
            if (!capacity.allowed) {
                return NextResponse.json({ error: capacity.message }, { status: 403 });
            }

            const accounts = await approveApplication(application, {
                idNumber: id.id,
                classId: classId || undefined,
                parentFirstName: body.parentFirstName,
                parentLastName: body.parentLastName,
            });
            const { learner, parent } = accounts;

            if (parent?.otherSchool) {
                await createNotification({
                    userId: parent.userId,
                    title: 'Child linked to your account',
                    message: `${application.school.name} linked ${application.firstName} ${application.lastName} to your account. Choose the child on your dashboard to see their school.`,
                    type: 'SYSTEM',
                    link: '/dashboard/parent',
                }).catch((e) => console.error('admission notify', e));
            }

            const signInUrl = `${process.env.NEXTAUTH_URL ?? 'http://localhost:3000'}/auth/signin${application.school.subdomain ? `?school=${encodeURIComponent(application.school.subdomain)}` : ''}`;
            const child = escapeHtml(application.firstName);
            // The details are also shown on screen once, for families we can't email.
            const email = application.email
                ? await sendEmail({
                      to: application.email,
                      subject: `Welcome to ${application.school.name}`,
                      html: `
                    <p>Dear ${escapeHtml(parent?.name || 'parent')},</p>
                    <p>${child}'s application to <strong>${escapeHtml(application.school.name)}</strong> has been approved.</p>
                    <p>${child} signs in with <strong>${escapeHtml(learner.login)}</strong> and the temporary password <strong>${learner.password}</strong>.</p>
                    ${parent?.password ? `<p>You sign in with <strong>${escapeHtml(parent.login)}</strong> and the temporary password <strong>${parent.password}</strong>.</p>` : ''}
                    ${parent && !parent.password ? `<p>${child} is now on your existing ${BRAND.name} account. Sign in as you always do.</p>` : ''}
                    <p><a href="${signInUrl}">Sign in to ${BRAND.name}</a></p>
                    <p>New passwords are changed at the first sign-in.</p>
                `,
                  })
                : { sent: false };

            await writeAuditLog({
                schoolId: application.schoolId,
                userId: auth.userId,
                action: 'APPROVE_APPLICATION',
                entity: 'APPLICATION',
                entityId: application.id,
                details: { learnerUserId: learner.userId, className: learner.className, parentUserId: parent?.userId ?? null },
            });

            return NextResponse.json(
                { id: application.id, status: 'APPROVED', learner, parent, parentNote: accounts.parentNote, emailed: email.sent },
                { headers: { 'Cache-Control': 'no-store' } },
            );
        }

        if (status === 'REJECTED' && application.status !== 'REJECTED') {
            await writeAuditLog({
                schoolId: application.schoolId,
                userId: auth.userId,
                action: 'REJECT_APPLICATION',
                entity: 'APPLICATION',
                entityId: application.id,
                details: { message: `Rejected application for ${application.firstName} ${application.lastName}` },
            });
        }

        const updated = await prisma.application.update({
            where: { id },
            data: {
                status: status as 'PENDING' | 'APPROVED' | 'REJECTED',
            },
        });

        return NextResponse.json(updated);
    } catch (error) {
        if (error instanceof ApprovalError) return new NextResponse(error.message, { status: error.status });
        console.error(error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
