'use client';

import { Container } from '@mui/material';
import PageHeader from '@/app/components/ui/PageHeader';
import AnnouncementForm from '@/app/components/AnnouncementForm';

export default function PostAnnouncementPage() {
    return (
        <Container maxWidth="md" sx={{ mb: 4 }}>
            <PageHeader title="Post announcement" subtitle="Choose exactly who should get it." />
            <AnnouncementForm afterPost="/dashboard/school-owner" />
        </Container>
    );
}
