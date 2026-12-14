'use client';

import { Suspense, useState, useEffect } from 'react';
import {
    Container,
    Button,
    CircularProgress,
    Alert,
    Box,
    Typography,
    ToggleButton,
    ToggleButtonGroup,
} from '@mui/material';
import { useSearchParams } from 'next/navigation';
import ReportCard from '@/app/components/ReportCard';
import { useSchoolTermDefault } from '@/app/components/useSchoolTerm';
import { ArrowBack } from '@mui/icons-material';
import { useRouter } from 'next/navigation';

const currentTerm = () => {
    const m = new Date().getMonth() + 1;
    return String(m <= 3 ? 1 : m <= 6 ? 2 : m <= 9 ? 3 : 4);
};

function LearnerReportPageInner() {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const searchParams = useSearchParams();
    const router = useRouter();
    const childId = searchParams.get('childId');
    const [period, setPeriod] = useState(() => {
        const t = searchParams.get('term');
        return t && ['1', '2', '3', '4', 'year'].includes(t) ? t : currentTerm();
    });
    const markPeriodChosen = useSchoolTermDefault<string>(
        (v) => { if (!searchParams.get('term')) setPeriod(v); },
        (t) => String(t)
    );

    useEffect(() => {
        const qs = new URLSearchParams();
        if (childId) qs.set('childId', childId);
        qs.set('term', period);
        setLoading(true);
        setError('');
        fetch(`/api/learner/report?${qs.toString()}`)
            .then(async (res) => {
                if (!res.ok) throw new Error((await res.text()) || 'Failed to load report data');
                return res.json();
            })
            .then(setData)
            .catch((err) => {
                setData(null);
                setError(err.message);
            })
            .finally(() => setLoading(false));
    }, [childId, period]);

    return (
        <Container maxWidth="xl" sx={{ mt: 4, mb: 8 }}>
            <Box mb={4} display="flex" alignItems="center" gap={2} flexWrap="wrap" className="no-print">
                <Button startIcon={<ArrowBack />} onClick={() => router.back()}>
                    Back to Dashboard
                </Button>
                <Typography variant="h5" fontWeight="bold" sx={{ flexGrow: 1 }}>
                    Academic Report Card
                </Typography>
                <ToggleButtonGroup size="small" exclusive value={period} onChange={(_, v) => { if (v) { markPeriodChosen(); setPeriod(v); } }}>
                    {['1', '2', '3', '4'].map((t) => (
                        <ToggleButton key={t} value={t}>Term {t}</ToggleButton>
                    ))}
                    <ToggleButton value="year">Full year</ToggleButton>
                </ToggleButtonGroup>
            </Box>

            {loading && (
                <Box display="flex" justifyContent="center" py={10}>
                    <CircularProgress />
                </Box>
            )}

            {error && <Alert severity="error">{error}</Alert>}

            {data && !loading && <ReportCard data={data} />}
        </Container>
    );
}

export default function LearnerReportPage() {
    return (
        <Suspense fallback={null}>
            <LearnerReportPageInner />
        </Suspense>
    );
}
