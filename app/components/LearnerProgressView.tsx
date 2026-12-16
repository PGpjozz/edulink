'use client';

import { useState, useEffect } from 'react';
import {
    Box,
    Typography,
    Card,
    CardContent,
    Grid,
    LinearProgress,
    Divider,
    Alert,
    Tabs,
    Tab,
    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    Button,
    Paper,
    ToggleButton,
    ToggleButtonGroup
} from '@mui/material';
import Link from 'next/link';
import { motion } from 'framer-motion';
import AnalyticsChart from './AnalyticsChart';
import TimetableView from './TimetableView';
import SubjectHub from './SubjectHub';
import { useSchoolTermDefault } from './useSchoolTerm';
import BehaviorTracker from './BehaviorTracker';
import AIInsightsSection from './AIInsightsSection';
import { MenuBook, EmojiEvents, HistoryEdu, AutoAwesome } from '@mui/icons-material';

interface AssessmentView {
    id: string;
    title: string;
    type?: string;
    userScore: number | null;
    totalMarks: number;
    percentage: number | null;
    weight?: number;
}

interface SubjectView {
    id: string;
    name: string;
    code?: string;
    average: number | null;
    assessments: AssessmentView[];
}

interface LearnerProgressViewProps {
    childId?: string;
    hideHeader?: boolean;
}

export default function LearnerProgressView({ childId, hideHeader }: LearnerProgressViewProps) {
    const [data, setData] = useState<{ learner: any, subjects: SubjectView[] } | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [tabValue, setTabValue] = useState(0);
    const [hubOpen, setHubOpen] = useState(false);
    const [selectedSubject, setSelectedSubject] = useState<SubjectView | null>(null);
    const [period, setPeriod] = useState<string>(() => {
        const m = new Date().getMonth() + 1;
        return String(m <= 3 ? 1 : m <= 6 ? 2 : m <= 9 ? 3 : 4);
    });
    const markPeriodChosen = useSchoolTermDefault<string>(setPeriod, (t) => String(t));

    const [refreshing, setRefreshing] = useState(false);

    useEffect(() => {
        // Ignore answers to earlier clicks: only the latest term chosen may fill the page.
        let current = true;
        const qs = new URLSearchParams();
        if (childId) qs.set('childId', childId);
        qs.set('term', period);
        setRefreshing(true);
        setError('');

        fetch(`/api/learner/dashboard?${qs.toString()}`)
            .then(res => {
                if (!res.ok) throw new Error('Could not load progress');
                return res.json();
            })
            .then((d) => { if (current) setData(d); })
            .catch(err => { if (current) setError(err.message); })
            .finally(() => { if (current) { setLoading(false); setRefreshing(false); } });
        return () => { current = false; };
    }, [childId, period]);

    if (loading) return <LinearProgress />;
    if (error) return <Alert severity="error">{error}</Alert>;
    if (!data) return <Typography sx={{ m: 4 }}>No data available.</Typography>;
    if (!data.learner) return <Typography sx={{ m: 4 }}>No data available.</Typography>;

    const handleTabsWheelCapture = (e: React.WheelEvent) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.stopPropagation();
        }
    };

    const overallAverage = (() => {
        const withAvg = data.subjects.filter((s) => s.average !== null);
        if (withAvg.length === 0) return null;
        return Math.round(withAvg.reduce((sum, s) => sum + (s.average ?? 0), 0) / withAvg.length);
    })();

    // Parents have their own report page: the learner pages are closed to them.
    const reportHref = childId
        ? `/dashboard/parent/report?childId=${childId}&term=${period}`
        : `/dashboard/learner/report?term=${period}`;

    const periodPicker = (
        <ToggleButtonGroup
            size="small"
            exclusive
            value={period}
            onChange={(_, v) => { if (v) { markPeriodChosen(); setPeriod(v); } }}
            sx={{ flexWrap: 'wrap' }}
        >
            {['1', '2', '3', '4'].map((t) => (
                <ToggleButton key={t} value={t}>Term {t}</ToggleButton>
            ))}
            <ToggleButton value="year">Year</ToggleButton>
        </ToggleButtonGroup>
    );

    const tabBar = (
        <Box sx={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: { md: 'flex-end' }, gap: 1 }}>
            <Tabs
                value={tabValue}
                onChange={(_, v) => {
                    setTabValue(v);
                    requestAnimationFrame(() => (document.activeElement as HTMLElement | null)?.blur?.());
                }}
                onWheelCapture={handleTabsWheelCapture}
                variant="scrollable"
                scrollButtons="auto"
                sx={{ borderBottom: 1, borderColor: 'divider', width: '100%' }}
            >
                <Tab label="Performance" icon={<EmojiEvents />} iconPosition="start" />
                <Tab label="Weekly Schedule" icon={<MenuBook />} iconPosition="start" />
                <Tab label="Behaviour" icon={<HistoryEdu />} iconPosition="start" />
                <Tab label="Study advice" icon={<AutoAwesome />} iconPosition="start" />
            </Tabs>
            <Box display="flex" gap={1} alignItems="center" flexWrap="wrap" sx={{ mt: { xs: 1, md: 0 } }}>
                {periodPicker}
                <Button variant="contained" size="small" component={Link} href={reportHref}>
                    {period === 'year' ? 'Open year report' : `Open Term ${period} report`}
                </Button>
            </Box>
            {refreshing && <LinearProgress sx={{ width: '100%', borderRadius: 1 }} />}
        </Box>
    );

    const headerBlock = !hideHeader && (
        <Box
            mb={4}
            display="flex"
            flexDirection={{ xs: 'column', md: 'row' }}
            justifyContent="space-between"
            alignItems={{ xs: 'flex-start', md: 'flex-end' }}
            gap={2}
        >
            <Box>
                <Typography variant="h5" fontWeight="bold">
                    {childId ? `${data.learner.name}'s Progress` : 'Academic Overview'}
                </Typography>
                <Typography variant="body1" color="primary">
                    {data.learner.className} · Grade {data.learner.grade}
                    {overallAverage !== null && ` · ${overallAverage}% average`}
                </Typography>
            </Box>
            {tabBar}
        </Box>
    );

    const tabsOnly = hideHeader && (
        <Box
            mb={3}
            display="flex"
            flexDirection={{ xs: 'column', md: 'row' }}
            justifyContent="space-between"
            alignItems={{ xs: 'flex-start', md: 'center' }}
            gap={2}
        >
            <Typography variant="body1" color="primary">
                {data.learner.className} · Grade {data.learner.grade}
                {overallAverage !== null && ` · ${overallAverage}% average`}
            </Typography>
            {tabBar}
        </Box>
    );

    const chartData = data?.subjects.map(sub => ({
        name: sub.code || sub.name.substring(0, 3),
        score: sub.average || 0,
        fullSubjectName: sub.name
    })) || [];

    const container = {
        hidden: { opacity: 0 },
        show: {
            opacity: 1,
            transition: { staggerChildren: 0.1 }
        }
    };

    const handleOpenHub = (subject: SubjectView) => {
        setSelectedSubject(subject);
        setHubOpen(true);
    };

    return (
        <Box>
            {headerBlock}
            {tabsOnly}

            {tabValue === 0 && (
                <>
                    {data.subjects.length === 0 ? (
                        <Paper sx={{ p: 4, textAlign: 'center', borderRadius: 2 }}>
                            <Typography color="text.secondary">
                                No subjects are set up for this class yet.
                            </Typography>
                        </Paper>
                    ) : (
                    <>
                    {data.subjects.length > 0 && (
                        <Box mb={4} component={motion.div} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
                            <AnalyticsChart
                                title="Subject Performance Overview"
                                data={chartData}
                                xKey="name"
                                yKey="score"
                                color="#1976d2"
                            />
                        </Box>
                    )}

                    <Grid container spacing={3} component={motion.div} variants={container} initial="hidden" animate="show">
                        {data.subjects.map((subject) => (
                            <Grid size={{ xs: 12, md: 6, lg: 4 }} key={subject.id} component={motion.div}>
                                <Card sx={{ height: '100%', transition: '0.3s', '&:hover': { transform: 'translateY(-4px)', boxShadow: 4 } }}>
                                    <CardContent>
                                        <Box display="flex" justifyContent="space-between" alignItems="center" mb={2}>
                                            <Typography variant="h6" fontWeight="bold">
                                                {subject.name}
                                            </Typography>
                                            {subject.average != null && (
                                                <Box
                                                    sx={{
                                                        bgcolor: subject.average >= 50 ? 'success.light' : 'error.light',
                                                        color: 'white',
                                                        borderRadius: '50%',
                                                        width: 40,
                                                        height: 40,
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        fontWeight: 'bold'
                                                    }}
                                                >
                                                    {subject.average}%
                                                </Box>
                                            )}
                                        </Box>

                                        <Divider sx={{ my: 2 }} />

                                        <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                                            Recent Results
                                        </Typography>

                                        {subject.assessments.slice(0, 4).map((assessment) => (
                                            <Box key={assessment.id} mb={1} display="flex" justifyContent="space-between" gap={1}>
                                                <Typography variant="body2">{assessment.title}</Typography>
                                                <Typography variant="body2" fontWeight="bold" whiteSpace="nowrap">
                                                    {assessment.userScore !== null
                                                        ? `${assessment.userScore}/${assessment.totalMarks}${assessment.percentage != null ? ` (${Math.round(assessment.percentage)}%)` : ''}`
                                                        : 'Not marked'}
                                                </Typography>
                                            </Box>
                                        ))}
                                        {subject.assessments.length === 0 && (
                                            <Typography variant="body2" color="text.secondary">
                                                No marks released {period === 'year' ? 'this year' : 'this term'}.
                                            </Typography>
                                        )}

                                        <Box mt={3}>
                                            <Button
                                                variant="outlined"
                                                fullWidth
                                                size="small"
                                                startIcon={<MenuBook />}
                                                onClick={() => handleOpenHub(subject)}
                                            >
                                                View Resources
                                            </Button>
                                        </Box>
                                    </CardContent>
                                </Card>
                            </Grid>
                        ))}
                    </Grid>
                    </>
                    )}
                </>
            )}

            {tabValue === 1 && (
                <Box component={motion.div} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                    <Typography variant="h5" fontWeight="bold" gutterBottom>Weekly Schedule</Typography>
                    <TimetableView timetable={data.learner.timetable} showTeacher />
                </Box>
            )}

            {tabValue === 2 && (
                <Box component={motion.div} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                    <BehaviorTracker learnerId={childId || (data.learner.id as string)} />
                </Box>
            )}

            {tabValue === 3 && (
                <Box component={motion.div} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                    <AIInsightsSection childId={childId || (data.learner.id as string)} />
                </Box>
            )}

            <Dialog
                open={hubOpen}
                onClose={() => setHubOpen(false)}
                maxWidth="md"
                fullWidth
            >
                <DialogTitle sx={{ fontWeight: 'bold' }}>
                    {selectedSubject?.name} - Study Materials & Tasks
                </DialogTitle>
                <DialogContent dividers>
                    {selectedSubject && (
                        <SubjectHub subjectId={selectedSubject.id} role={childId ? 'PARENT' : 'LEARNER'} />
                    )}
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setHubOpen(false)}>Close</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
