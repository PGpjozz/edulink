'use client';

import { useEffect, useState } from 'react';
import { Container } from '@mui/material';
import { Assignment, EmojiEvents, Message, QuestionAnswer, Summarize, MenuBook } from '@mui/icons-material';
import { useSession } from 'next-auth/react';
import LearnerProgressView from '@/app/components/LearnerProgressView';
import LearnerTodayPanel from '@/app/components/LearnerTodayPanel';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import ContentPanel from '@/app/components/ui/ContentPanel';
import QuickActions from '@/app/components/QuickActions';
import MyLoansCard from '@/app/components/MyLoansCard';
import { getTimeGreeting } from '@/lib/greeting';

export default function LearnerDashboard() {
    const { data: session } = useSession();
    const firstName = session?.user?.name?.split(' ')[0] ?? 'Learner';
    const [unreadMessages, setUnreadMessages] = useState(0);

    useEffect(() => {
        fetch('/api/messages?unreadOnly=true')
            .then((r) => (r.ok ? r.json() : []))
            .then((d) => setUnreadMessages(Array.isArray(d) ? d.length : 0))
            .catch(() => undefined);
    }, []);

    return (
        <PageTransition>
            <Container maxWidth="xl" sx={{ mb: 6 }}>
                <PageHeader
                    title={`${getTimeGreeting()}, ${firstName}`}
                    subtitle="Your marks, homework, report card and timetable in one place."
                />
                <QuickActions
                    items={[
                        { label: 'Report card', hint: 'Any term or the year', href: '/dashboard/learner/report', icon: <Summarize /> },
                        { label: 'Homework', hint: 'What is due', href: '/dashboard/learner/homework', icon: <Assignment /> },
                        { label: 'Quizzes', hint: 'Practise and test', href: '/dashboard/learner/quizzes', icon: <QuestionAnswer /> },
                        { label: 'Library', hint: 'Notes and resources', href: '/dashboard/learner/library', icon: <MenuBook /> },
                        { label: 'House points', hint: 'Merits and badges', href: '/dashboard/learner/badges', icon: <EmojiEvents /> },
                        { label: 'Messages', hint: 'Ask a teacher', href: '/dashboard/messages', icon: <Message />, badge: unreadMessages || null },
                    ]}
                />
                <LearnerTodayPanel />
                <MyLoansCard />
                <ContentPanel title="My progress" subtitle="Pick a term to see your marks, then open the report card." noPadding>
                    <div style={{ padding: 16 }}>
                        <LearnerProgressView hideHeader />
                    </div>
                </ContentPanel>
            </Container>
        </PageTransition>
    );
}
