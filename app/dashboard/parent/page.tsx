'use client';

import { Suspense, useEffect, useState } from 'react';
import { Alert, Avatar, Box, Button, Chip, Container, Paper, Typography, alpha, useTheme } from '@mui/material';
import {
    Assignment,
    Event,
    Grade,
    Message,
    Notifications,
    Person as PersonIcon,
    ReceiptLong,
    School,
    Summarize,
} from '@mui/icons-material';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import AnnouncementsFeed from '@/app/components/AnnouncementsFeed';
import { useParentChild } from '@/lib/useParentChild';
import PageTransition from '@/app/components/ui/PageTransition';
import LoadingSkeleton from '@/app/components/ui/LoadingSkeleton';
import EmptyState from '@/app/components/ui/EmptyState';
import ContentPanel from '@/app/components/ui/ContentPanel';
import ParentChildBar from '@/app/components/ParentChildBar';
import ParentTodayPanel from '@/app/components/ParentTodayPanel';
import QuickActions from '@/app/components/QuickActions';
import MyLoansCard from '@/app/components/MyLoansCard';
import { getTimeGreeting } from '@/lib/greeting';

type Fees = { learner: { id: string }; totals: { outstanding?: number; balance?: number } }[];

function ParentDashboardInner() {
    const theme = useTheme();
    const { data: session } = useSession();
    const { children, selected, loading, multiSchool } = useParentChild();
    const [unread, setUnread] = useState(0);
    const [unreadMessages, setUnreadMessages] = useState(0);
    const [owing, setOwing] = useState<number | null>(null);

    useEffect(() => {
        fetch('/api/notifications')
            .then((r) => r.json())
            .then((data) => { if (Array.isArray(data)) setUnread(data.filter((n: { isRead: boolean }) => !n.isRead).length); })
            .catch(() => undefined);
        fetch('/api/messages?unreadOnly=true')
            .then((r) => (r.ok ? r.json() : []))
            .then((d) => setUnreadMessages(Array.isArray(d) ? d.length : 0))
            .catch(() => undefined);
    }, []);

    useEffect(() => {
        if (!selected) return;
        fetch('/api/parent/fees')
            .then((r) => (r.ok ? r.json() : []))
            .then((d: Fees) => {
                const mine = Array.isArray(d) ? d.find((s) => s.learner.id === selected.profileId) : null;
                const t = mine?.totals;
                setOwing(t ? Number(t.outstanding ?? t.balance ?? 0) : null);
            })
            .catch(() => setOwing(null));
    }, [selected]);

    if (loading) return <LoadingSkeleton variant="page" />;

    if (children.length === 0 || !selected) {
        return (
            <EmptyState
                icon={<PersonIcon sx={{ fontSize: 56 }} />}
                title="No children linked"
                description="Please contact your school to link your account to your children."
            />
        );
    }

    const q = `?childId=${selected.id}`;
    const firstName = session?.user?.name?.split(' ')[0] ?? '';

    return (
        <PageTransition>
            {/* Child hero */}
            <Paper
                elevation={0}
                sx={{
                    p: { xs: 2.5, md: 3 },
                    mb: 3,
                    mt: { xs: 1, md: 2 },
                    borderRadius: 4,
                    color: 'primary.contrastText',
                    background: `linear-gradient(135deg, ${theme.palette.primary.main} 0%, ${theme.palette.primary.dark} 100%)`,
                }}
            >
                <Typography variant="body2" sx={{ opacity: 0.85 }}>{getTimeGreeting()}{firstName ? `, ${firstName}` : ''}</Typography>
                <Box display="flex" alignItems="center" gap={2} mt={1} flexWrap="wrap">
                    <Avatar sx={{ width: 56, height: 56, bgcolor: alpha('#fff', 0.2), fontSize: 24, fontWeight: 800 }}>{selected.name[0]}</Avatar>
                    <Box flexGrow={1} minWidth={0}>
                        <Typography variant="h5" fontWeight={900} lineHeight={1.2}>{selected.name}</Typography>
                        <Typography sx={{ opacity: 0.9 }}>
                            Grade {selected.grade} · {selected.className}
                            {multiSchool && selected.schoolName ? ` · ${selected.schoolName}` : ''}
                        </Typography>
                    </Box>
                    <Box display="flex" gap={1} flexWrap="wrap">
                        <Button component={Link} href={`/dashboard/parent/report${q}`} variant="contained" color="inherit" sx={{ color: 'primary.main', bgcolor: '#fff', '&:hover': { bgcolor: alpha('#fff', 0.9) } }} startIcon={<Summarize />}>
                            Report card
                        </Button>
                        <Button component={Link} href={`/dashboard/parent/progress${q}`} variant="outlined" color="inherit" startIcon={<Grade />}>
                            Progress
                        </Button>
                    </Box>
                </Box>
                {owing != null && owing > 0 && (
                    <Chip
                        component={Link}
                        href="/dashboard/parent/billing"
                        clickable
                        icon={<ReceiptLong sx={{ color: 'inherit !important' }} />}
                        label={`School fees due: R${owing.toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                        sx={{ mt: 2, bgcolor: alpha('#fff', 0.18), color: 'inherit', fontWeight: 700 }}
                    />
                )}
            </Paper>

            {/* Phones already show this above the page (dashboard layout). */}
            <Box sx={{ display: { xs: 'none', md: 'block' } }}>
                <ParentChildBar />
            </Box>

            {unread > 0 && (
                <Alert
                    severity="info"
                    sx={{ mb: 3, borderRadius: 3 }}
                    action={<Button component={Link} href={`/dashboard/parent/notifications${q}`} color="inherit" size="small">View</Button>}
                >
                    You have <strong>{unread}</strong> unread alert{unread > 1 ? 's' : ''}.
                </Alert>
            )}

            <QuickActions
                items={[
                    { label: 'Progress', hint: 'Marks by subject', href: `/dashboard/parent/progress${q}`, icon: <Grade /> },
                    { label: 'Report card', hint: 'Terms side by side', href: `/dashboard/parent/report${q}`, icon: <Summarize /> },
                    { label: 'Homework', hint: 'Due and late', href: `/dashboard/parent/homework${q}`, icon: <Assignment /> },
                    { label: 'Messages', hint: 'Talk to teachers', href: '/dashboard/messages', icon: <Message />, badge: unreadMessages || null },
                    { label: 'Meetings', hint: 'Book a teacher', href: '/dashboard/parent/meetings', icon: <Event /> },
                    { label: 'School fees', hint: 'Statement and pay', href: '/dashboard/parent/billing', icon: <ReceiptLong /> },
                ]}
            />

            <ParentTodayPanel childId={selected.id} />

            <MyLoansCard learnerProfileId={selected.profileId} />

            <ContentPanel
                title="Announcements"
                actions={<Button size="small" component={Link} href="/dashboard/announcements" startIcon={<Notifications />}>All</Button>}
                sx={{ mb: 3 }}
            >
                <AnnouncementsFeed compact limit={3} />
            </ContentPanel>

            {multiSchool && (
                <Alert severity="info" icon={<School />} sx={{ borderRadius: 3 }}>
                    Your children are at different schools. Choose a child above to see that school&apos;s fees, announcements, messages and meetings.
                </Alert>
            )}
        </PageTransition>
    );
}

export default function ParentDashboard() {
    return (
        <Container maxWidth="lg" sx={{ mb: 6 }}>
            <Suspense fallback={<LoadingSkeleton variant="page" />}>
                <ParentDashboardInner />
            </Suspense>
        </Container>
    );
}
