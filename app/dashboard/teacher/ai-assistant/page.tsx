import { redirect } from 'next/navigation';

/** The old "AI Assistant" became Report comments. */
export default function AIAssistantMoved() {
    redirect('/dashboard/teacher/report-comments');
}
