'use client';

import { Suspense } from 'react';
import { Container } from '@mui/material';
import MessagingInterface from '@/app/components/MessagingInterface';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import ContentPanel from '@/app/components/ui/ContentPanel';
import LoadingSkeleton from '@/app/components/ui/LoadingSkeleton';

export default function MessagesPage() {
    return (
        <PageTransition>
            <Container maxWidth="xl">
                <PageHeader
                    title="Messages"
                    subtitle="Talk to teachers, parents, learners and colleagues, or message a whole class or grade."
                    breadcrumbs={[{ label: 'Messages' }]}
                />
                <ContentPanel noPadding>
                    <Suspense fallback={<LoadingSkeleton variant="page" />}>
                        <MessagingInterface />
                    </Suspense>
                </ContentPanel>
            </Container>
        </PageTransition>
    );
}
