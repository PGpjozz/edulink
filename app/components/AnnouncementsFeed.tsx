'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, IconButton, Paper, Stack, Tooltip, Typography } from '@mui/material';
import { Campaign as CampaignIcon, DeleteOutline, PriorityHigh, Schedule, WhatsApp } from '@mui/icons-material';
import { KIND_LABELS, type AnnouncementKind } from '@/lib/whatsapp/rules';
import { WHATSAPP_GREEN } from '@/app/components/ChannelPicker';
import { formatDateTime } from '@/lib/format';
import { useFeedback } from '@/app/components/ui/Feedback';

type Announcement = {
    id: string;
    title: string;
    content: string;
    audience: string;
    audienceLabel?: string;
    grade?: string;
    publishedAt: string;
    canDelete?: boolean;
    kind?: string;
    channel?: string;
    status?: string;
    scheduledFor?: string | null;
    stats?: { recipients: number; inApp: number; whatsappQueued: number; whatsappSkipped: number; skippedReasons?: Record<string, number> } | null;
    whatsapp?: Record<string, number> | null;
    author?: { firstName: string; lastName: string; role: string };
    class?: { name: string };
};

export default function AnnouncementsFeed({ compact = false, limit }: { compact?: boolean; limit?: number }) {
    const { toast, confirm } = useFeedback();
    const [items, setItems] = useState<Announcement[]>([]);
    const [loading, setLoading] = useState(true);
    const [expanded, setExpanded] = useState<string | null>(null);

    const load = useCallback(() => {
        fetch('/api/announcements')
            .then((r) => r.json())
            .then((d) => setItems(Array.isArray(d) ? d : []))
            .finally(() => setLoading(false));
    }, []);

    useEffect(() => { load(); }, [load]);

    const remove = async (a: Announcement) => {
        if (!(await confirm({ title: `Delete "${a.title}"?`, message: 'Everyone who could see it will no longer see it.', confirmLabel: 'Delete', danger: true }))) return;
        const res = await fetch(`/api/announcements?id=${a.id}`, { method: 'DELETE' });
        if (res.ok) {
            toast('Announcement deleted', { severity: 'success' });
            load();
        } else toast('Could not delete it', { severity: 'error' });
    };

    const changeScheduled = async (a: Announcement, action: 'CANCEL' | 'SEND_NOW') => {
        if (action === 'CANCEL' && !(await confirm({ title: `Cancel "${a.title}"?`, message: 'It will not be sent.', confirmLabel: 'Cancel it', cancelLabel: 'Keep it', danger: true }))) return;
        const res = await fetch('/api/announcements', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: a.id, action }),
        });
        const d = await res.json().catch(() => ({}));
        if (res.ok) {
            toast(action === 'CANCEL' ? 'Scheduled announcement cancelled' : 'Announcement sent', { severity: 'success' });
            load();
        } else toast(d.error || 'Could not change it', { severity: 'error' });
    };

    if (loading) {
        return (
            <Box display="flex" justifyContent="center" py={compact ? 2 : 4}>
                <CircularProgress size={compact ? 24 : 32} />
            </Box>
        );
    }

    if (items.length === 0) {
        return (
            <Alert severity="info" icon={<CampaignIcon />}>
                No announcements right now.
            </Alert>
        );
    }

    const shown = limit ? items.slice(0, limit) : items;

    return (
        <Stack spacing={compact ? 1.5 : 2}>
            {shown.map((a) => {
                const long = compact && a.content.length > 180;
                const open = expanded === a.id;
                return (
                    <Paper key={a.id} variant="outlined" sx={{ p: compact ? 1.5 : 2, borderRadius: 2 }}>
                        <Box display="flex" justifyContent="space-between" alignItems="flex-start" gap={1} mb={0.75}>
                            <Typography variant="subtitle1" fontWeight="bold" lineHeight={1.3}>{a.title}</Typography>
                            <Box display="flex" alignItems="center" gap={0.5} flexShrink={0}>
                                {a.kind && a.kind !== 'GENERAL' && (
                                    <Chip
                                        size="small"
                                        color={a.kind === 'IMPORTANT' ? 'error' : 'default'}
                                        icon={a.kind === 'IMPORTANT' ? <PriorityHigh /> : undefined}
                                        label={KIND_LABELS[a.kind as AnnouncementKind] ?? a.kind}
                                    />
                                )}
                                {a.channel && a.channel !== 'IN_APP' && a.canDelete && (
                                    <Tooltip title={a.channel === 'BOTH' ? 'In the app and on WhatsApp' : 'On WhatsApp'}>
                                        <WhatsApp fontSize="small" sx={{ color: WHATSAPP_GREEN }} aria-label="Sent on WhatsApp" />
                                    </Tooltip>
                                )}
                                <Chip size="small" variant="outlined" color="primary" label={a.audienceLabel ?? 'Whole school'} />
                                {a.canDelete && !compact && (
                                    <Tooltip title="Delete">
                                        <IconButton size="small" onClick={() => remove(a)} aria-label="Delete announcement"><DeleteOutline fontSize="small" /></IconButton>
                                    </Tooltip>
                                )}
                            </Box>
                        </Box>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 1, whiteSpace: 'pre-wrap' }}>
                            {long && !open ? `${a.content.slice(0, 180)}…` : a.content}
                            {long && (
                                <Box component="button" onClick={() => setExpanded(open ? null : a.id)} sx={{ ml: 0.5, border: 0, bgcolor: 'transparent', color: 'primary.main', cursor: 'pointer', p: 0, font: 'inherit' }}>
                                    {open ? 'Show less' : 'Read more'}
                                </Box>
                            )}
                        </Typography>
                        {a.status === 'SCHEDULED' && (
                            <Alert
                                severity="info"
                                icon={<Schedule />}
                                sx={{ mb: 1, py: 0 }}
                                action={
                                    a.canDelete && !compact ? (
                                        <Stack direction="row" gap={0.5}>
                                            <Button size="small" onClick={() => changeScheduled(a, 'SEND_NOW')}>Send now</Button>
                                            <Button size="small" color="inherit" onClick={() => changeScheduled(a, 'CANCEL')}>Cancel</Button>
                                        </Stack>
                                    ) : undefined
                                }
                            >
                                Scheduled for {formatDateTime(a.scheduledFor ?? a.publishedAt)}
                            </Alert>
                        )}
                        {a.status === 'CANCELLED' && <Alert severity="warning" sx={{ mb: 1, py: 0 }}>Cancelled: not sent</Alert>}
                        <Typography variant="caption" color="text.secondary">
                            {a.author ? `${a.author.firstName} ${a.author.lastName}` : 'Staff'}
                            {' · '}
                            {formatDateTime(a.publishedAt)}
                        </Typography>
                        {!compact && a.canDelete && a.status !== 'SCHEDULED' && a.stats && <DeliveryStats stats={a.stats} whatsapp={a.whatsapp ?? null} />}
                    </Paper>
                );
            })}
        </Stack>
    );
}

/** For the sender: how many got it in the app and how WhatsApp delivery is going. */
function DeliveryStats({ stats, whatsapp }: { stats: NonNullable<Announcement['stats']>; whatsapp: Record<string, number> | null }) {
    const wa = whatsapp ?? {};
    const delivered = (wa.DELIVERED ?? 0) + (wa.READ ?? 0);
    const pending = (wa.QUEUED ?? 0) + (wa.SENDING ?? 0) + (wa.SENT ?? 0);
    const reasons = Object.entries(stats.skippedReasons ?? {}).map(([r, n]) => `${n} · ${r.toLowerCase()}`).join('; ');
    return (
        <Stack direction="row" gap={0.75} flexWrap="wrap" mt={1} alignItems="center">
            <Chip size="small" variant="outlined" label={`${stats.recipients} recipients`} />
            {stats.inApp > 0 && <Chip size="small" variant="outlined" label={`${stats.inApp} in app`} />}
            {stats.whatsappQueued > 0 && (
                <>
                    <Chip size="small" icon={<WhatsApp sx={{ color: `${WHATSAPP_GREEN} !important` }} />} variant="outlined" label={`${delivered} delivered`} />
                    {(wa.READ ?? 0) > 0 && <Chip size="small" variant="outlined" label={`${wa.READ} read`} />}
                    {pending > 0 && <Chip size="small" variant="outlined" label={`${pending} sending`} />}
                    {(wa.FAILED ?? 0) > 0 && <Chip size="small" color="error" variant="outlined" label={`${wa.FAILED} failed`} />}
                </>
            )}
            {stats.whatsappSkipped > 0 && (
                <Tooltip title={reasons || 'Not sent on WhatsApp'}>
                    <Chip size="small" variant="outlined" label={`${stats.whatsappSkipped} app only`} />
                </Tooltip>
            )}
        </Stack>
    );
}
