import { redirect } from 'next/navigation';

/** Timetables are now built and edited for the whole school, so teachers never clash. */
export default async function ClassTimetableRedirect({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    redirect(`/dashboard/principal/timetable?class=${encodeURIComponent(id)}`);
}
