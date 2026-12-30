'use client';

import { Container } from '@mui/material';
import PageHeader from '@/app/components/ui/PageHeader';
import AssetLoansPanel from '@/app/components/AssetLoansPanel';

export default function TeacherAssetsPage() {
    return (
        <Container maxWidth="xl" sx={{ mb: 6 }}>
            <PageHeader
                title="Books & assets"
                subtitle="Hand textbooks or devices to a class or a single learner, and record what comes back, what is damaged and what is lost."
            />
            <AssetLoansPanel />
        </Container>
    );
}
