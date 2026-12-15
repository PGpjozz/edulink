'use client';

import { useEffect, useState } from 'react';
import { Box, Chip, Link as MuiLink, MenuItem, Paper, Select, Stack, Tab, Tabs, Typography } from '@mui/material';
import { MarkEmailUnread } from '@mui/icons-material';
import PageHeader from '@/app/components/ui/PageHeader';
import EmptyState from '@/app/components/ui/EmptyState';
import { useFeedback } from '@/app/components/ui/Feedback';
import { formatDateTime } from '@/lib/format';

type Enquiry = {
    id: string;
    name: string;
    school: string | null;
    role: string | null;
    email: string;
    phone: string | null;
    learners: number | null;
    message: string;
    status: string;
    createdAt: string;
};

const STATUS: Record<string, { label: string; color: 'warning' | 'info' | 'default' }> = {
    NEW: { label: 'New', color: 'warning' },
    CONTACTED: { label: 'Contacted', color: 'info' },
    CLOSED: { label: 'Closed', color: 'default' },
};

export default function ProviderEnquiriesPage() {
    const { toast } = useFeedback();
    const [items, setItems] = useState<Enquiry[]>([]);
    const [loaded, setLoaded] = useState(false);
    const [tab, setTab] = useState<'open' | 'all'>('open');

    useEffect(() => {
        fetch('/api/enquiries')
            .then((r) => (r.ok ? r.json() : []))
            .then((d) => setItems(Array.isArray(d) ? d : []))
            .finally(() => setLoaded(true));
    }, []);

    const setStatus = async (e: Enquiry, status: string) => {
        const res = await fetch(`/api/enquiries/${e.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status }),
        });
        if (res.ok) setItems((prev) => prev.map((x) => (x.id === e.id ? { ...x, status } : x)));
        else toast('Could not update', { severity: 'error' });
    };

    const visible = tab === 'open' ? items.filter((e) => e.status !== 'CLOSED') : items;
    const fresh = items.filter((e) => e.status === 'NEW').length;

    return (
        <Box>
            <PageHeader title="Website enquiries" subtitle="Messages from the contact form on the public website." />
            <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
                <Tab value="open" label={`Open${fresh ? ` (${fresh} new)` : ''}`} />
                <Tab value="all" label="All" />
            </Tabs>
            <Stack spacing={2}>
                {visible.map((e) => (
                    <Paper key={e.id} variant="outlined" sx={{ p: 2.5, borderRadius: 3 }}>
                        <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={1} mb={1}>
                            <Box>
                                <Typography fontWeight={700}>
                                    {e.name}
                                    {e.school ? ` · ${e.school}` : ''}
                                </Typography>
                                <Typography variant="body2" color="text.secondary">
                                    {[e.role, e.learners ? `${e.learners} learners` : null, formatDateTime(e.createdAt)].filter(Boolean).join(' · ')}
                                </Typography>
                            </Box>
                            <Stack direction="row" spacing={1} alignItems="center">
                                <Chip size="small" color={STATUS[e.status]?.color ?? 'default'} label={STATUS[e.status]?.label ?? e.status} />
                                <Select size="small" value={e.status} onChange={(ev) => setStatus(e, ev.target.value)} inputProps={{ 'aria-label': `Status of ${e.name}'s enquiry` }}>
                                    {Object.entries(STATUS).map(([k, v]) => <MenuItem key={k} value={k}>{v.label}</MenuItem>)}
                                </Select>
                            </Stack>
                        </Stack>
                        <Typography sx={{ whiteSpace: 'pre-wrap', mb: 1.5 }}>{e.message}</Typography>
                        <Stack direction="row" spacing={2} flexWrap="wrap">
                            <MuiLink href={`mailto:${e.email}?subject=${encodeURIComponent('Your BrightCampus enquiry')}`}>{e.email}</MuiLink>
                            {e.phone && <MuiLink href={`tel:${e.phone.replace(/\s/g, '')}`}>{e.phone}</MuiLink>}
                        </Stack>
                    </Paper>
                ))}
                {loaded && visible.length === 0 && (
                    <EmptyState icon={<MarkEmailUnread sx={{ fontSize: 56 }} />} title="No enquiries" description="Messages sent from the website's contact form show here." />
                )}
            </Stack>
        </Box>
    );
}
