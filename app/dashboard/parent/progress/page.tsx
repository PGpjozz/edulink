'use client';

import { Suspense } from 'react';
import { Box, Container } from '@mui/material';
import { Person } from '@mui/icons-material';
import LearnerProgressView from '@/app/components/LearnerProgressView';
import ParentChildBar from '@/app/components/ParentChildBar';
import PageHeader from '@/app/components/ui/PageHeader';
import LoadingSkeleton from '@/app/components/ui/LoadingSkeleton';
import EmptyState from '@/app/components/ui/EmptyState';
import { useParentChild } from '@/lib/useParentChild';

function ProgressInner() {
    const { children, selected, loading } = useParentChild();
    if (loading) return <LoadingSkeleton variant="page" />;
    if (!children.length || !selected) {
        return <EmptyState icon={<Person sx={{ fontSize: 56 }} />} title="No children linked" description="Ask the school to link your account to your children." />;
    }
    return (
        <>
            <PageHeader title={`${selected.name}'s progress`} subtitle={`Grade ${selected.grade} · ${selected.className} — marks by subject, timetable, behaviour and the report card.`} />
            {/* Phones already show this above the page (dashboard layout). */}
            <Box sx={{ display: { xs: 'none', md: 'block' } }}>
                <ParentChildBar />
            </Box>
            <LearnerProgressView key={selected.id} childId={selected.id} hideHeader />
        </>
    );
}

export default function ParentProgressPage() {
    return (
        <Container maxWidth="xl" sx={{ mb: 6 }}>
            <Suspense fallback={<LoadingSkeleton variant="page" />}>
                <ProgressInner />
            </Suspense>
        </Container>
    );
}
