'use client';

import { Suspense } from 'react';
import ReportCardScreen from '@/app/components/ReportCardScreen';

export default function ParentReportPage() {
    return (
        <Suspense fallback={null}>
            <ReportCardScreen backHref="/dashboard/parent" />
        </Suspense>
    );
}
