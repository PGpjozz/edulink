'use client';

import { Suspense } from 'react';
import ReportCardScreen from '@/app/components/ReportCardScreen';

export default function LearnerReportPage() {
    return (
        <Suspense fallback={null}>
            <ReportCardScreen backHref="/dashboard/learner" />
        </Suspense>
    );
}
