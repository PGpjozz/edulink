'use client';

import { Container } from '@mui/material';
import PageHeader from '@/app/components/ui/PageHeader';
import AnnouncementForm from '@/app/components/AnnouncementForm';

export default function NewAnnouncementPage() {
    return (
        <Container maxWidth="md" sx={{ mb: 4 }}>
            <PageHeader
                title="Post announcement"
                subtitle="Send to the whole school, or only to the parents, learners or teachers of some grades or classes."
                breadcrumbs={[{ label: 'Announcements', href: '/dashboard/announcements' }, { label: 'New' }]}
            />
            <AnnouncementForm />
        </Container>
    );
}
