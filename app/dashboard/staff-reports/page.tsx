'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Autocomplete,
    Avatar,
    Box,
    Button,
    Chip,
    CircularProgress,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    Drawer,
    FormControl,
    IconButton,
    InputAdornment,
    InputLabel,
    List,
    ListItemButton,
    ListItemText,
    MenuItem,
    Paper,
    Select,
    Stack,
    Tab,
    Tabs,
    TextField,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import { Add, Close, PriorityHigh, Search, Send, Summarize } from '@mui/icons-material';
import { useRouter, useSearchParams } from 'next/navigation';
import PageHeader from '@/app/components/ui/PageHeader';
import EmptyState from '@/app/components/ui/EmptyState';
import { useFeedback } from '@/app/components/ui/Feedback';
import { formatDateTime } from '@/lib/format';

type Person = { id: string; firstName: string; lastName: string; role: string };
type ReportRow = {
    id: string;
    type: string;
    priority: string;
    title: string;
    status: string;
    createdAt: string;
    updatedAt: string;
    readAt: string | null;
    recipientId: string;
    author: Person;
    recipient: Person;
    _count: { responses: number };
};
type ReportFull = ReportRow & {
    content: string;
    cc: Person[];
    learnerName: string | null;
    className: string | null;
    subjectName: string | null;
    canManage: boolean;
    isAuthor: boolean;
    responses: { id: string; content: string; status: string | null; createdAt: string; author: Person }[];
};
type Recipient = { id: string; name: string; detail: string; suggested: boolean };

const TYPES: Record<string, string> = { WEEKLY: 'Weekly report', TERM: 'Term report', INCIDENT: 'Incident', CONCERN: 'Concern', REQUEST: 'Request', OTHER: 'Other' };
const STATUS: Record<string, { label: string; color: 'default' | 'info' | 'warning' | 'success' }> = {
    SUBMITTED: { label: 'New', color: 'info' },
    ACKNOWLEDGED: { label: 'Seen', color: 'default' },
    ACTION_REQUIRED: { label: 'Action needed', color: 'warning' },
    RESOLVED: { label: 'Resolved', color: 'success' },
};
const PRIORITY_COLOR: Record<string, 'default' | 'warning' | 'error'> = { LOW: 'default', NORMAL: 'default', HIGH: 'warning', URGENT: 'error' };
const name = (p: Person) => `${p.firstName} ${p.lastName}`;

function StaffReportsInner() {
    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('md'));
    const router = useRouter();
    const params = useSearchParams();
    const { toast } = useFeedback();
    const [box, setBox] = useState('inbox');
    const [rows, setRows] = useState<ReportRow[]>([]);
    const [canSeeAll, setCanSeeAll] = useState(false);
    const [loading, setLoading] = useState(true);
    const [q, setQ] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [openId, setOpenId] = useState<string | null>(params.get('id'));
    const [report, setReport] = useState<ReportFull | null>(null);
    const [reply, setReply] = useState('');
    const [busy, setBusy] = useState(false);
    const [recipients, setRecipients] = useState<Recipient[]>([]);
    const [compose, setCompose] = useState(false);
    const [form, setForm] = useState({ recipient: null as Recipient | null, cc: [] as Recipient[], type: 'WEEKLY', priority: 'NORMAL', title: '', content: '' });
    const [formError, setFormError] = useState('');

    const load = useCallback(() => {
        setLoading(true);
        fetch(`/api/staff-reports?box=${box}`)
            .then((r) => (r.ok ? r.json() : { reports: [] }))
            .then((d) => { setRows(d.reports ?? []); setCanSeeAll(!!d.canSeeAll); })
            .finally(() => setLoading(false));
    }, [box]);
    useEffect(() => { load(); }, [load]);
    useEffect(() => { fetch('/api/staff-reports?recipients=1').then((r) => (r.ok ? r.json() : [])).then(setRecipients); }, []);

    const openReport = useCallback((id: string | null) => {
        setOpenId(id);
        setReply('');
        router.replace(id ? `/dashboard/staff-reports?id=${id}` : '/dashboard/staff-reports');
    }, [router]);

    useEffect(() => {
        if (!openId) { setReport(null); return; }
        fetch(`/api/staff-reports?id=${openId}`).then((r) => (r.ok ? r.json() : null)).then(setReport);
    }, [openId]);

    const shown = useMemo(() => {
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        return rows.filter((r) => (!statusFilter || r.status === statusFilter) && words.every((w) => `${r.title} ${name(r.author)} ${name(r.recipient)} ${TYPES[r.type]}`.toLowerCase().includes(w)));
    }, [rows, q, statusFilter]);

    const patch = async (body: Record<string, unknown>) => {
        if (!report) return;
        setBusy(true);
        const res = await fetch('/api/staff-reports', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: report.id, ...body }) });
        setBusy(false);
        if (!res.ok) return toast((await res.json().catch(() => ({}))).error || 'Could not update', { severity: 'error' });
        setReply('');
        const fresh = await fetch(`/api/staff-reports?id=${report.id}`).then((r) => r.json());
        setReport(fresh);
        load();
    };

    const submit = async () => {
        setBusy(true);
        setFormError('');
        const res = await fetch('/api/staff-reports', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ recipientId: form.recipient?.id, ccIds: form.cc.map((c) => c.id), type: form.type, priority: form.priority, title: form.title, content: form.content }),
        });
        setBusy(false);
        const out = await res.json().catch(() => ({}));
        if (!res.ok) return setFormError(out.error || 'Could not send the report');
        toast('Report sent', { severity: 'success' });
        setCompose(false);
        setForm({ recipient: null, cc: [], type: 'WEEKLY', priority: 'NORMAL', title: '', content: '' });
        setBox('sent');
        load();
    };

    const openCompose = () => {
        setFormError('');
        setForm((f) => ({ ...f, recipient: f.recipient ?? recipients.find((r) => r.suggested) ?? null }));
        setCompose(true);
    };

    return (
        <Container maxWidth="xl" sx={{ mb: 6 }}>
            <PageHeader
                title="Staff reports"
                subtitle="Report to your HOD or the principal: weekly and term reports, incidents, concerns and requests. Track replies and what was done."
                actions={<Button variant="contained" startIcon={<Add />} onClick={openCompose}>New report</Button>}
            />

            <Paper variant="outlined" sx={{ borderRadius: 2 }}>
                <Tabs value={box} onChange={(_, v) => setBox(v)} sx={{ borderBottom: 1, borderColor: 'divider', px: 1 }}>
                    <Tab value="inbox" label="Sent to me" />
                    <Tab value="sent" label="My reports" />
                    {canSeeAll && <Tab value="all" label="All reports" />}
                </Tabs>
                <Stack direction={{ xs: 'column', sm: 'row' }} gap={2} p={2}>
                    <TextField size="small" placeholder="Search reports" value={q} onChange={(e) => setQ(e.target.value)} sx={{ minWidth: 240 }}
                        slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }} />
                    <FormControl size="small" sx={{ minWidth: 170 }}>
                        <InputLabel>Status</InputLabel>
                        <Select label="Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                            <MenuItem value="">Any status</MenuItem>
                            {Object.entries(STATUS).map(([k, v]) => <MenuItem key={k} value={k}>{v.label}</MenuItem>)}
                        </Select>
                    </FormControl>
                </Stack>
                <Divider />
                {loading ? (
                    <Box display="flex" justifyContent="center" py={6}><CircularProgress /></Box>
                ) : shown.length === 0 ? (
                    <Box p={3}>
                        <EmptyState icon={<Summarize sx={{ fontSize: 56 }} />} title={rows.length ? 'No reports match' : 'No reports yet'}
                            description={box === 'inbox' ? 'Reports staff send to you appear here.' : 'Write a report to your HOD or the principal.'}
                            actionLabel={rows.length ? undefined : 'New report'} onAction={rows.length ? undefined : openCompose} />
                    </Box>
                ) : (
                    <List disablePadding>
                        {shown.map((r) => {
                            const unread = !r.readAt && box === 'inbox';
                            return (
                                <ListItemButton key={r.id} divider onClick={() => openReport(r.id)} sx={{ py: 1.5 }}>
                                    <Avatar sx={{ mr: 2, bgcolor: r.priority === 'URGENT' ? 'error.main' : 'primary.main' }}>
                                        {r.priority === 'URGENT' ? <PriorityHigh /> : (box === 'sent' ? r.recipient : r.author).firstName[0]}
                                    </Avatar>
                                    <ListItemText
                                        primary={
                                            <Box display="flex" alignItems="center" gap={1} flexWrap="wrap">
                                                <Typography fontWeight={unread ? 800 : 600}>{r.title}</Typography>
                                                <Chip size="small" label={STATUS[r.status]?.label ?? r.status} color={STATUS[r.status]?.color ?? 'default'} />
                                                <Chip size="small" variant="outlined" label={TYPES[r.type] ?? r.type} />
                                                {r.priority !== 'NORMAL' && <Chip size="small" variant="outlined" color={PRIORITY_COLOR[r.priority]} label={r.priority.toLowerCase()} />}
                                            </Box>
                                        }
                                        secondary={`${box === 'sent' ? `To ${name(r.recipient)}` : box === 'all' ? `${name(r.author)} → ${name(r.recipient)}` : `From ${name(r.author)}`} · ${formatDateTime(r.updatedAt)}${r._count.responses ? ` · ${r._count.responses} repl${r._count.responses === 1 ? 'y' : 'ies'}` : ''}`}
                                    />
                                </ListItemButton>
                            );
                        })}
                    </List>
                )}
            </Paper>

            <Drawer anchor="right" open={!!openId} onClose={() => openReport(null)} slotProps={{ paper: { sx: { width: isMobile ? '100%' : 560 } } }}>
                {!report ? (
                    <Box display="flex" justifyContent="center" py={8}><CircularProgress /></Box>
                ) : (
                    <Box display="flex" flexDirection="column" height="100%">
                        <Box p={2.5} display="flex" alignItems="flex-start" gap={1} sx={{ borderBottom: 1, borderColor: 'divider' }}>
                            <Box flexGrow={1}>
                                <Typography variant="h6" fontWeight={800}>{report.title}</Typography>
                                <Stack direction="row" gap={1} mt={0.5} flexWrap="wrap">
                                    <Chip size="small" label={STATUS[report.status]?.label} color={STATUS[report.status]?.color} />
                                    <Chip size="small" variant="outlined" label={TYPES[report.type]} />
                                    {report.priority !== 'NORMAL' && <Chip size="small" variant="outlined" color={PRIORITY_COLOR[report.priority]} label={report.priority.toLowerCase()} />}
                                </Stack>
                                <Typography variant="body2" color="text.secondary" mt={1}>
                                    {name(report.author)} → {name(report.recipient)}{report.cc.length ? ` · also ${report.cc.map(name).join(', ')}` : ''} · {formatDateTime(report.createdAt)}
                                </Typography>
                                {(report.learnerName || report.className || report.subjectName) && (
                                    <Typography variant="body2" color="text.secondary">
                                        About: {[report.learnerName, report.className, report.subjectName].filter(Boolean).join(' · ')}
                                    </Typography>
                                )}
                            </Box>
                            <IconButton onClick={() => openReport(null)} aria-label="Close"><Close /></IconButton>
                        </Box>
                        <Box p={2.5} sx={{ overflowY: 'auto', flexGrow: 1 }}>
                            <Typography sx={{ whiteSpace: 'pre-wrap' }}>{report.content}</Typography>
                            {report.responses.length > 0 && <Divider sx={{ my: 2 }}>Replies</Divider>}
                            <Stack spacing={1.5}>
                                {report.responses.map((r) => (
                                    <Paper key={r.id} variant="outlined" sx={{ p: 1.5, borderRadius: 2, bgcolor: r.author.id === report.author.id ? 'background.default' : 'background.paper' }}>
                                        <Typography variant="caption" color="text.secondary">
                                            {name(r.author)} · {formatDateTime(r.createdAt)}{r.status ? ` · marked ${STATUS[r.status]?.label.toLowerCase()}` : ''}
                                        </Typography>
                                        {r.content && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', mt: 0.5 }}>{r.content}</Typography>}
                                    </Paper>
                                ))}
                            </Stack>
                        </Box>
                        <Box p={2} sx={{ borderTop: 1, borderColor: 'divider' }}>
                            <TextField fullWidth multiline minRows={2} maxRows={6} placeholder="Write a reply" value={reply} onChange={(e) => setReply(e.target.value)} />
                            <Stack direction="row" gap={1} mt={1} flexWrap="wrap" alignItems="center">
                                <Button variant="contained" size="small" startIcon={<Send />} disabled={busy || !reply.trim()} onClick={() => patch({ response: reply })}>Reply</Button>
                                {report.canManage && report.status !== 'ACKNOWLEDGED' && report.status !== 'RESOLVED' && (
                                    <Button size="small" disabled={busy} onClick={() => patch({ status: 'ACKNOWLEDGED', response: reply || undefined })}>Mark seen</Button>
                                )}
                                {report.canManage && report.status !== 'ACTION_REQUIRED' && report.status !== 'RESOLVED' && (
                                    <Button size="small" color="warning" disabled={busy} onClick={() => patch({ status: 'ACTION_REQUIRED', response: reply || undefined })}>Needs action</Button>
                                )}
                                {(report.canManage || report.isAuthor) && report.status !== 'RESOLVED' && (
                                    <Button size="small" color="success" disabled={busy} onClick={() => patch({ status: 'RESOLVED', response: reply || undefined })}>Resolve</Button>
                                )}
                                {report.canManage && report.status === 'RESOLVED' && (
                                    <Button size="small" disabled={busy} onClick={() => patch({ status: 'SUBMITTED', response: reply || 'Reopened' })}>Reopen</Button>
                                )}
                                <Box flexGrow={1} />
                                <Autocomplete
                                    size="small"
                                    sx={{ width: 200 }}
                                    options={recipients.filter((r) => r.id !== report.recipient.id && !report.cc.some((c) => c.id === r.id))}
                                    getOptionLabel={(o) => o.name}
                                    onChange={(_, v) => v && patch({ escalateTo: v.id })}
                                    renderInput={(p) => <TextField {...p} placeholder="Pass on / add…" />}
                                />
                            </Stack>
                        </Box>
                    </Box>
                )}
            </Drawer>

            <Dialog open={compose} onClose={() => !busy && setCompose(false)} fullWidth maxWidth="md" fullScreen={isMobile}>
                <DialogTitle>New report</DialogTitle>
                <DialogContent dividers>
                    {formError && <Alert severity="error" sx={{ mb: 2 }}>{formError}</Alert>}
                    <Stack spacing={2}>
                        <Autocomplete
                            options={recipients}
                            value={form.recipient}
                            onChange={(_, v) => setForm({ ...form, recipient: v })}
                            groupBy={(o) => (o.suggested ? 'Your HOD and school leaders' : 'Other staff')}
                            getOptionLabel={(o) => o.name}
                            isOptionEqualToValue={(a, b) => a.id === b.id}
                            renderOption={(props, o) => {
                                const { key, ...rest } = props as typeof props & { key: string };
                                return <li key={key} {...rest}><Box><Typography variant="body2" fontWeight={600}>{o.name}</Typography><Typography variant="caption" color="text.secondary" sx={{ textTransform: 'capitalize' }}>{o.detail}</Typography></Box></li>;
                            }}
                            renderInput={(p) => <TextField {...p} label="To" />}
                        />
                        <Autocomplete
                            multiple
                            options={recipients.filter((r) => r.id !== form.recipient?.id)}
                            value={form.cc}
                            onChange={(_, v) => setForm({ ...form, cc: v })}
                            getOptionLabel={(o) => o.name}
                            isOptionEqualToValue={(a, b) => a.id === b.id}
                            renderInput={(p) => <TextField {...p} label="Also send to (optional)" />}
                        />
                        <Stack direction={{ xs: 'column', sm: 'row' }} gap={2}>
                            <FormControl fullWidth>
                                <InputLabel>Kind of report</InputLabel>
                                <Select label="Kind of report" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                                    {Object.entries(TYPES).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
                                </Select>
                            </FormControl>
                            <FormControl fullWidth>
                                <InputLabel>Priority</InputLabel>
                                <Select label="Priority" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                                    <MenuItem value="LOW">Low</MenuItem>
                                    <MenuItem value="NORMAL">Normal</MenuItem>
                                    <MenuItem value="HIGH">High</MenuItem>
                                    <MenuItem value="URGENT">Urgent</MenuItem>
                                </Select>
                            </FormControl>
                        </Stack>
                        <TextField label="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Grade 9 Maths: week 6 progress" />
                        <TextField label="Report" multiline minRows={8} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })}
                            placeholder={form.type === 'INCIDENT' ? 'What happened, when, where, who was involved, and what you did.' : form.type === 'WEEKLY' ? 'What was covered, how learners are doing, problems, and what you need.' : ''} />
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setCompose(false)} disabled={busy}>Cancel</Button>
                    <Button variant="contained" startIcon={<Send />} disabled={busy || !form.recipient || !form.title.trim() || !form.content.trim()} onClick={submit}>Send report</Button>
                </DialogActions>
            </Dialog>
        </Container>
    );
}

export default function StaffReportsPage() {
    return (
        <Suspense fallback={null}>
            <StaffReportsInner />
        </Suspense>
    );
}
