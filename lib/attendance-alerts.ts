import { notifyParent } from './notifications-delivery';
import { sendWhatsAppAlert } from './whatsapp/service';
import { prisma } from './prisma';

export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';

/** Learners whose parents should hear: newly absent or late, not those who already were when the register was last saved. */
export function newlyAbsentOrLate<T extends { learnerId: string; status: string }>(records: T[], before: { learnerId: string; status: string }[]): T[] {
    const was = new Map(before.map((b) => [b.learnerId, b.status]));
    return records.filter((r) => (r.status === 'ABSENT' || r.status === 'LATE') && was.get(r.learnerId) !== r.status);
}

export type AttendanceAlert = { parentIds: string[]; title: string; heading: string; message: string };

const PER_SECOND = 5; // Resend allows 10 a second for the whole platform.

/** Emails, SMSes and WhatsApps for a saved register. Runs after the teacher's save has finished, so nothing here may throw. */
export async function deliverAttendanceAlerts(schoolId: string, alerts: AttendanceAlert[]) {
    try {
        const parents = await prisma.user.findMany({
            where: { id: { in: alerts.flatMap((a) => a.parentIds) } },
            select: { id: true, firstName: true, lastName: true, phoneNumber: true, email: true },
        });
        const byId = new Map(parents.map((p) => [p.id, p]));
        const link = `${process.env.NEXTAUTH_URL ?? 'http://localhost:3000'}/dashboard/parent/notifications`;
        const jobs = alerts.flatMap((a) =>
            a.parentIds.flatMap((id) => {
                const p = byId.get(id);
                return p ? [{ parentName: `${p.firstName} ${p.lastName}`, phoneNumber: p.phoneNumber, email: p.email, title: a.title, message: a.message, link }] : [];
            }),
        );
        for (let i = 0; i < jobs.length; i += PER_SECOND) {
            const pause = i + PER_SECOND < jobs.length ? new Promise((r) => setTimeout(r, 1000)) : null;
            await Promise.allSettled(jobs.slice(i, i + PER_SECOND).map(notifyParent));
            await pause;
        }
    } catch (e) {
        console.error('Attendance alerts failed', e);
    }
    for (const a of alerts) {
        await sendWhatsAppAlert({ schoolId, parentIds: a.parentIds, kind: 'attendance', heading: a.heading, details: a.message });
    }
}
