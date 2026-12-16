'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
    Alert,
    AlertTitle,
    Box,
    Button,
    Chip,
    CircularProgress,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    Grid,
    LinearProgress,
    Link,
    List,
    ListItem,
    ListItemText,
    MenuItem,
    Skeleton,
    Stack,
    Switch,
    Tab,
    Tabs,
    TextField,
    Typography,
} from '@mui/material';
import { CheckCircle, ContentCopy, ErrorOutline, LinkOff, Refresh, Send, Sync, WhatsApp } from '@mui/icons-material';
import { DataGrid, type GridColDef, type GridRowSelectionModel } from '@mui/x-data-grid';
import PageHeader from '@/app/components/ui/PageHeader';
import ContentPanel from '@/app/components/ui/ContentPanel';
import { useFeedback } from '@/app/components/ui/Feedback';
import { WHATSAPP_GREEN } from '@/app/components/ChannelPicker';
import { formatDateTime } from '@/lib/format';
import { PURPOSE_LABELS, TEMPLATE_PURPOSES, type TemplatePurpose } from '@/lib/whatsapp/rules';

type Settings = {
    setup: { ready: boolean; missing: string[]; embeddedSignup: boolean; appId: string | null; configId: string | null; graphVersion: string };
    webhookUrl: string;
    integration: null | {
        status: 'CONNECTED' | 'DISCONNECTED' | 'ERROR';
        phoneNumberId: string;
        wabaId: string;
        displayNumber: string | null;
        verifiedName: string | null;
        qualityRating: string | null;
        connectedVia: string;
        connectedAt: string;
        disconnectedAt: string | null;
        lastError: string | null;
        monthlyLimit: number;
        autoNotify: Record<string, boolean>;
    };
    usage: { used: number; byStatus: Record<string, number>; recentFailures: { error: string | null; updatedAt: string; source: string; toPhone: string }[] };
    templates: { id: string; name: string; language: string; category: string; status: string; body: string; paramCount: number; purpose: string; rejectedReason: string | null }[];
    consent: { parents: number; optedIn: number; optedOut: number };
    unmatched: { summary: string | null; createdAt: string }[];
};

type ParentRow = { id: string; name: string; email: string | null; phone: string | null; status: 'OPTED_IN' | 'OPTED_OUT' | 'NOT_ASKED'; source: string | null; updatedAt: string | null };

const STATUS_CHIP: Record<string, { label: string; color: 'success' | 'default' | 'error' | 'warning' }> = {
    CONNECTED: { label: 'Connected', color: 'success' },
    DISCONNECTED: { label: 'Disconnected', color: 'default' },
    ERROR: { label: 'Needs attention', color: 'error' },
};
const TEMPLATE_CHIP: Record<string, 'success' | 'warning' | 'error' | 'default'> = { APPROVED: 'success', PENDING: 'warning', REJECTED: 'error', PAUSED: 'error', DISABLED: 'error' };

/* Meta's JavaScript SDK, loaded only when a school starts Embedded Signup. */
type FbLoginResponse = { authResponse?: { code?: string } | null };
type Fb = {
    init: (o: Record<string, unknown>) => void;
    login: (cb: (r: FbLoginResponse) => void, o: Record<string, unknown>) => void;
};
declare global {
    interface Window { FB?: Fb; fbAsyncInit?: () => void }
}

function loadFacebook(appId: string, version: string): Promise<Fb> {
    return new Promise((resolve, reject) => {
        if (window.FB) return resolve(window.FB);
        window.fbAsyncInit = () => {
            window.FB!.init({ appId, autoLogAppEvents: true, xfbml: false, version });
            resolve(window.FB!);
        };
        const s = document.createElement('script');
        s.src = 'https://connect.facebook.net/en_US/sdk.js';
        s.async = true;
        s.defer = true;
        s.crossOrigin = 'anonymous';
        s.onerror = () => reject(new Error('Could not load Facebook sign-in. Check that pop-ups and facebook.net are not blocked.'));
        document.body.appendChild(s);
    });
}

async function call(action: string, body: Record<string, unknown> = {}) {
    const res = await fetch('/api/whatsapp/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...body }),
    });
    if (!res.ok) throw new Error((await res.text()) || 'Something went wrong');
    return res.json();
}

export default function WhatsAppSettingsPage() {
    const { toast, confirm } = useFeedback();
    const [data, setData] = useState<Settings | null>(null);
    const [loadError, setLoadError] = useState('');
    const [busy, setBusy] = useState<string | null>(null);
    const [tab, setTab] = useState(0);

    const load = useCallback(async () => {
        try {
            const res = await fetch('/api/whatsapp/settings');
            if (!res.ok) throw new Error((await res.text()) || 'Could not load WhatsApp settings');
            setData(await res.json());
            setLoadError('');
        } catch (e) {
            setLoadError(e instanceof Error ? e.message : 'Could not load WhatsApp settings');
        }
    }, []);
    useEffect(() => { void load(); }, [load]);

    const run = async (key: string, fn: () => Promise<unknown>, success?: string) => {
        setBusy(key);
        try {
            await fn();
            if (success) toast(success, { severity: 'success' });
            await load();
        } catch (e) {
            toast(e instanceof Error ? e.message : 'Something went wrong', { severity: 'error' });
        } finally {
            setBusy(null);
        }
    };

    if (loadError) {
        return (
            <Container maxWidth="lg">
                <PageHeader title="WhatsApp" />
                <Alert severity="error" action={<Button onClick={() => void load()}>Try again</Button>}>{loadError}</Alert>
            </Container>
        );
    }
    if (!data) {
        return (
            <Container maxWidth="lg">
                <PageHeader title="WhatsApp" subtitle="Send messages and announcements to parents on the school's own WhatsApp Business number." />
                <Stack gap={2}>
                    <Skeleton variant="rounded" height={160} />
                    <Skeleton variant="rounded" height={260} />
                </Stack>
            </Container>
        );
    }

    const i = data.integration;
    const connected = i?.status === 'CONNECTED';
    const statusChip = STATUS_CHIP[i?.status ?? 'DISCONNECTED'];

    return (
        <Container maxWidth="lg">
            <PageHeader
                title="WhatsApp"
                subtitle="Send messages and announcements to parents on the school's own WhatsApp Business number. The app stays the default; WhatsApp is optional."
                actions={<Chip icon={<WhatsApp sx={{ color: connected ? `${WHATSAPP_GREEN} !important` : undefined }} />} label={statusChip.label} color={statusChip.color} variant={connected ? 'filled' : 'outlined'} />}
            />

            {!data.setup.ready && <ServerSetup data={data} />}

            <Stack gap={3}>
                <ConnectionPanel data={data} busy={busy} run={run} confirm={confirm} />

                {i && i.status !== 'DISCONNECTED' && (
                    <>
                        <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" allowScrollButtonsMobile>
                            <Tab label="Usage & alerts" />
                            <Tab label={`Templates (${data.templates.length})`} />
                            <Tab label={`Parent consent (${data.consent.optedIn}/${data.consent.parents})`} />
                        </Tabs>
                        {tab === 0 && <UsagePanel data={data} busy={busy} run={run} />}
                        {tab === 1 && <TemplatesPanel data={data} busy={busy} run={run} />}
                        {tab === 2 && <ConsentPanel onChange={load} />}
                    </>
                )}
            </Stack>
        </Container>
    );
}

type Run = (key: string, fn: () => Promise<unknown>, success?: string) => Promise<void>;

/** Shown until BrightCampus's Meta app settings are on the server (a one-off job for the BrightCampus team). */
function ServerSetup({ data }: { data: Settings }) {
    return (
        <Alert severity="info" sx={{ mb: 3 }}>
            <AlertTitle>WhatsApp is not switched on for BrightCampus yet</AlertTitle>
            Schools can connect their numbers once these server settings are added: <strong>{data.setup.missing.join(', ')}</strong>.
            In-app messages and announcements work as normal in the meantime.
        </Alert>
    );
}

function CopyField({ label, value }: { label: string; value: string }) {
    const { toast } = useFeedback();
    return (
        <TextField
            label={label}
            value={value}
            size="small"
            fullWidth
            slotProps={{
                input: {
                    readOnly: true,
                    endAdornment: (
                        <Button size="small" startIcon={<ContentCopy />} onClick={() => { void navigator.clipboard.writeText(value); toast('Copied', { severity: 'success' }); }}>
                            Copy
                        </Button>
                    ),
                },
            }}
        />
    );
}

function ConnectionPanel({ data, busy, run, confirm }: { data: Settings; busy: string | null; run: Run; confirm: ReturnType<typeof useFeedback>['confirm'] }) {
    const i = data.integration;
    const connected = i?.status === 'CONNECTED';
    const [manual, setManual] = useState({ phoneNumberId: '', wabaId: '', accessToken: '' });
    const [pinOpen, setPinOpen] = useState<null | 'embedded' | 'register'>(null);
    const [pin, setPin] = useState('');
    const [testPhone, setTestPhone] = useState('');
    const signup = useRef<{ phoneNumberId?: string; wabaId?: string; code?: string }>({});

    // Meta's Embedded Signup sends the chosen number and account to this window.
    useEffect(() => {
        const onMessage = (event: MessageEvent) => {
            if (!/(^|\.)facebook\.com$/.test(new URL(event.origin).hostname)) return;
            try {
                const msg = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
                if (msg?.type === 'WA_EMBEDDED_SIGNUP' && msg.data?.phone_number_id) {
                    signup.current.phoneNumberId = msg.data.phone_number_id;
                    signup.current.wabaId = msg.data.waba_id;
                }
            } catch {
                /* other Facebook messages */
            }
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, []);

    const startEmbedded = async () => {
        setPinOpen(null);
        const { appId, configId, graphVersion } = data.setup;
        if (!appId || !configId) return;
        await run('embedded', async () => {
            const FB = await loadFacebook(appId, graphVersion);
            const code = await new Promise<string>((resolve, reject) =>
                FB.login(
                    (r) => (r.authResponse?.code ? resolve(r.authResponse.code) : reject(new Error('Sign-up was closed before it finished.'))),
                    { config_id: configId, response_type: 'code', override_default_response_type: true, extras: { setup: {}, sessionInfoVersion: '3' } },
                ),
            );
            // The number and account arrive by message a moment before or after the code.
            for (let t = 0; t < 20 && !signup.current.phoneNumberId; t++) await new Promise((r) => setTimeout(r, 250));
            if (!signup.current.phoneNumberId || !signup.current.wabaId) throw new Error('Meta did not say which number was chosen. Try again, or connect with the IDs below.');
            await call('CONNECT_EMBEDDED', { code, phoneNumberId: signup.current.phoneNumberId, wabaId: signup.current.wabaId, pin: pin || undefined });
        }, 'WhatsApp connected');
        setPin('');
    };

    return (
        <ContentPanel title="Connection" subtitle={connected ? undefined : 'Each school connects its own WhatsApp Business number. Messages never go out from a shared number.'}>
            {i && i.status !== 'DISCONNECTED' ? (
                <Grid container spacing={3}>
                    <Grid size={{ xs: 12, md: 7 }}>
                        <Stack gap={1.25}>
                            <Box display="flex" alignItems="center" gap={1.5}>
                                <WhatsApp sx={{ fontSize: 40, color: WHATSAPP_GREEN }} />
                                <Box>
                                    <Typography variant="h6" fontWeight={700}>{i.displayNumber ?? 'Number connected'}</Typography>
                                    <Typography variant="body2" color="text.secondary">{i.verifiedName ?? 'Display name not approved yet'}</Typography>
                                </Box>
                            </Box>
                            {i.status === 'ERROR' && (
                                <Alert severity="error" icon={<ErrorOutline />}>
                                    {i.lastError ?? 'WhatsApp stopped working for this school.'} Messages are going out in the app only until it is fixed.
                                </Alert>
                            )}
                            <Stack direction="row" gap={1} flexWrap="wrap">
                                {i.qualityRating && (
                                    <Chip size="small" variant="outlined" label={`Quality: ${i.qualityRating.toLowerCase()}`} color={i.qualityRating === 'GREEN' ? 'success' : i.qualityRating === 'RED' ? 'error' : 'warning'} />
                                )}
                                <Chip size="small" variant="outlined" label={i.connectedVia === 'EMBEDDED_SIGNUP' ? 'Connected with Facebook' : 'Connected with IDs'} />
                                <Chip size="small" variant="outlined" label={`Since ${formatDateTime(i.connectedAt)}`} />
                            </Stack>
                            <Typography variant="caption" color="text.secondary">Phone number ID {i.phoneNumberId} · WhatsApp Business account {i.wabaId}</Typography>
                        </Stack>
                    </Grid>
                    <Grid size={{ xs: 12, md: 5 }}>
                        <Stack gap={1} alignItems={{ md: 'flex-end' }}>
                            <Button startIcon={busy === 'check' ? <CircularProgress size={16} /> : <Refresh />} variant="outlined" disabled={!!busy} onClick={() => run('check', () => call('CHECK'), 'Connection is working')}>
                                Check connection
                            </Button>
                            <Button variant="text" disabled={!!busy} onClick={() => { setPin(''); setPinOpen('register'); }}>Register number (PIN)</Button>
                            <Button
                                color="error"
                                startIcon={<LinkOff />}
                                disabled={!!busy}
                                onClick={async () => {
                                    if (!(await confirm({ title: 'Disconnect WhatsApp?', message: 'Nothing more will go out on WhatsApp and parents’ replies will stop arriving. Queued WhatsApp messages are cancelled. Everything stays in the app. You will need a new token to reconnect.', confirmLabel: 'Disconnect', danger: true }))) return;
                                    await run('disconnect', () => call('DISCONNECT'), 'WhatsApp disconnected');
                                }}
                            >
                                Disconnect
                            </Button>
                        </Stack>
                    </Grid>
                    {connected && (
                        <Grid size={12}>
                            <Stack direction={{ xs: 'column', sm: 'row' }} gap={1} alignItems={{ sm: 'center' }}>
                                <TextField size="small" label="Send a test to (your mobile)" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="082 123 4567" />
                                <Button startIcon={<Send />} disabled={!!busy || !testPhone.trim()} onClick={() => run('test', () => call('TEST', { phone: testPhone }), 'Test sent. Check WhatsApp on that phone.')}>
                                    Send test
                                </Button>
                            </Stack>
                        </Grid>
                    )}
                </Grid>
            ) : (
                <Stack gap={3}>
                    {i?.status === 'DISCONNECTED' && (
                        <Alert severity="info">WhatsApp was disconnected{i.disconnectedAt ? ` on ${formatDateTime(i.disconnectedAt)}` : ''}. Connect again below.</Alert>
                    )}
                    {data.setup.embeddedSignup && (
                        <Box>
                            <Typography variant="subtitle2" gutterBottom>Quickest: connect with Facebook</Typography>
                            <Typography variant="body2" color="text.secondary" mb={1.5}>
                                Sign in with the Facebook account that manages the school’s Meta Business, then choose or add the school’s WhatsApp number.
                            </Typography>
                            <Button
                                variant="contained"
                                startIcon={busy === 'embedded' ? <CircularProgress size={16} color="inherit" /> : <WhatsApp />}
                                disabled={!data.setup.ready || !!busy}
                                onClick={() => { setPin(''); setPinOpen('embedded'); }}
                                sx={{ bgcolor: WHATSAPP_GREEN, '&:hover': { bgcolor: '#1da851' } }}
                            >
                                Connect WhatsApp
                            </Button>
                        </Box>
                    )}
                    <Box>
                        <Typography variant="subtitle2" gutterBottom>{data.setup.embeddedSignup ? 'Or connect with IDs' : 'Connect with IDs'}</Typography>
                        <Typography variant="body2" color="text.secondary" mb={1.5}>
                            From Meta Business Suite → WhatsApp Manager → your number (API setup), and a permanent token from a system user with
                            whatsapp_business_messaging and whatsapp_business_management permission. The token is stored encrypted and is never shown again.
                        </Typography>
                        <Grid container spacing={2}>
                            <Grid size={{ xs: 12, sm: 6 }}>
                                <TextField fullWidth size="small" label="Phone number ID" value={manual.phoneNumberId} onChange={(e) => setManual({ ...manual, phoneNumberId: e.target.value.trim() })} />
                            </Grid>
                            <Grid size={{ xs: 12, sm: 6 }}>
                                <TextField fullWidth size="small" label="WhatsApp Business account ID" value={manual.wabaId} onChange={(e) => setManual({ ...manual, wabaId: e.target.value.trim() })} />
                            </Grid>
                            <Grid size={12}>
                                <TextField fullWidth size="small" type="password" autoComplete="off" label="Permanent access token" value={manual.accessToken} onChange={(e) => setManual({ ...manual, accessToken: e.target.value.trim() })} />
                            </Grid>
                        </Grid>
                        <Button
                            sx={{ mt: 2 }}
                            variant={data.setup.embeddedSignup ? 'outlined' : 'contained'}
                            disabled={!data.setup.ready || !!busy || !manual.phoneNumberId || !manual.wabaId || !manual.accessToken}
                            startIcon={busy === 'manual' ? <CircularProgress size={16} /> : <CheckCircle />}
                            onClick={() => run('manual', async () => { await call('CONNECT_MANUAL', manual); setManual({ phoneNumberId: '', wabaId: '', accessToken: '' }); }, 'WhatsApp connected')}
                        >
                            Connect
                        </Button>
                    </Box>
                </Stack>
            )}

            <Box mt={3}>
                <Typography variant="subtitle2" gutterBottom>Webhook (for the BrightCampus team, set once in the Meta app)</Typography>
                <Grid container spacing={2}>
                    <Grid size={{ xs: 12, md: 8 }}><CopyField label="Callback URL" value={data.webhookUrl} /></Grid>
                    <Grid size={{ xs: 12, md: 4 }}><TextField size="small" fullWidth label="Fields" value="messages, message_template_status_update" slotProps={{ input: { readOnly: true } }} /></Grid>
                </Grid>
            </Box>

            <Dialog open={!!pinOpen} onClose={() => setPinOpen(null)} maxWidth="xs" fullWidth>
                <DialogTitle>{pinOpen === 'register' ? 'Register the number' : 'Two-step verification PIN'}</DialogTitle>
                <DialogContent>
                    <Typography variant="body2" color="text.secondary" mb={2}>
                        {pinOpen === 'register'
                            ? 'A new number must be registered for the Cloud API once. Enter its 6-digit two-step verification PIN (or choose one if it has none).'
                            : 'If this is a new number, choose a 6-digit PIN to register it. Leave it empty if the number is already registered for the Cloud API.'}
                    </Typography>
                    <TextField
                        autoFocus
                        fullWidth
                        label="6-digit PIN"
                        value={pin}
                        onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setPinOpen(null)}>Cancel</Button>
                    {pinOpen === 'register' ? (
                        <Button variant="contained" disabled={pin.length !== 6} onClick={() => { setPinOpen(null); void run('register', () => call('REGISTER', { pin }), 'Number registered'); }}>
                            Register
                        </Button>
                    ) : (
                        <Button variant="contained" disabled={pin.length > 0 && pin.length !== 6} onClick={() => void startEmbedded()}>Continue to Facebook</Button>
                    )}
                </DialogActions>
            </Dialog>
        </ContentPanel>
    );
}

function UsagePanel({ data, busy, run }: { data: Settings; busy: string | null; run: Run }) {
    const i = data.integration!;
    const [limit, setLimit] = useState(String(i.monthlyLimit));
    const [auto, setAuto] = useState({ attendance: !!i.autoNotify.attendance, fees: !!i.autoNotify.fees });
    const pct = i.monthlyLimit > 0 ? Math.min(100, (data.usage.used / i.monthlyLimit) * 100) : 100;
    const s = data.usage.byStatus;
    const changed = Number(limit) !== i.monthlyLimit || auto.attendance !== !!i.autoNotify.attendance || auto.fees !== !!i.autoNotify.fees;

    return (
        <Grid container spacing={3}>
            <Grid size={{ xs: 12, md: 7 }}>
                <ContentPanel title="This month" subtitle="Meta bills the school's own WhatsApp account; this limit stops surprises.">
                    <Typography variant="h4" fontWeight={800}>
                        {data.usage.used}
                        <Typography component="span" variant="h6" color="text.secondary"> / {i.monthlyLimit} messages</Typography>
                    </Typography>
                    <LinearProgress variant="determinate" value={pct} color={pct >= 90 ? 'error' : pct >= 70 ? 'warning' : 'primary'} sx={{ height: 8, borderRadius: 4, my: 1.5 }} aria-label="Share of monthly limit used" />
                    <Stack direction="row" gap={1} flexWrap="wrap">
                        {(['READ', 'DELIVERED', 'SENT', 'QUEUED', 'FAILED'] as const).map((k) =>
                            s[k] ? (
                                <Chip key={k} size="small" variant="outlined" color={k === 'FAILED' ? 'error' : 'default'} label={`${s[k]} ${k.toLowerCase()}`} />
                            ) : null,
                        )}
                        {!Object.keys(s).length && <Typography variant="body2" color="text.secondary">Nothing sent on WhatsApp this month yet.</Typography>}
                    </Stack>
                    {data.usage.recentFailures.length > 0 && (
                        <Box mt={2}>
                            <Typography variant="subtitle2" gutterBottom>Recent failures</Typography>
                            <List dense disablePadding>
                                {data.usage.recentFailures.map((f, n) => (
                                    <ListItem key={n} disableGutters>
                                        <ListItemText primary={f.error ?? 'Not delivered'} secondary={`${f.toPhone} · ${f.source.toLowerCase()} · ${formatDateTime(f.updatedAt)}`} />
                                    </ListItem>
                                ))}
                            </List>
                        </Box>
                    )}
                </ContentPanel>
            </Grid>
            <Grid size={{ xs: 12, md: 5 }}>
                <ContentPanel title="Limits and automatic alerts">
                    <Stack gap={2}>
                        <TextField
                            label="Most WhatsApp messages a month"
                            type="number"
                            size="small"
                            value={limit}
                            onChange={(e) => setLimit(e.target.value)}
                            helperText="0 switches WhatsApp sending off. Sends that would go over the limit are refused (announcements) or go in the app only."
                            slotProps={{ htmlInput: { min: 0, max: 1000000 } }}
                        />
                        <FormControlLabel control={<Switch checked={auto.attendance} onChange={(e) => setAuto({ ...auto, attendance: e.target.checked })} />} label="WhatsApp parents when a learner is marked absent or late" />
                        <FormControlLabel control={<Switch checked={auto.fees} onChange={(e) => setAuto({ ...auto, fees: e.target.checked })} />} label="WhatsApp parents when a once-off charge is added" />
                        <Typography variant="caption" color="text.secondary">Alerts need an approved template for that purpose, and only go to parents who agreed to WhatsApp.</Typography>
                        <Box>
                            <Button variant="contained" disabled={!changed || !!busy} onClick={() => run('settings', () => call('SETTINGS', { monthlyLimit: Number(limit), autoNotify: auto }), 'Saved')}>
                                Save
                            </Button>
                        </Box>
                    </Stack>
                </ContentPanel>
                {data.unmatched.length > 0 && (
                    <ContentPanel title="From unknown numbers" subtitle="Replies from numbers that do not match a parent at this school. Add the number to the parent's profile to link future replies." sx={{ mt: 3 }}>
                        <List dense disablePadding>
                            {data.unmatched.map((u, n) => (
                                <ListItem key={n} disableGutters>
                                    <ListItemText primary={u.summary} secondary={formatDateTime(u.createdAt)} />
                                </ListItem>
                            ))}
                        </List>
                    </ContentPanel>
                )}
            </Grid>
        </Grid>
    );
}

function TemplatesPanel({ data, busy, run }: { data: Settings; busy: string | null; run: Run }) {
    const { toast } = useFeedback();
    const approved = data.templates.filter((t) => t.status === 'APPROVED');
    const missing = (['MESSAGE', 'GENERAL'] as TemplatePurpose[]).filter((p) => !approved.some((t) => t.purpose === p));

    const createRecommended = async () => {
        await run('recommended', async () => {
            const r = await call('CREATE_RECOMMENDED');
            if (r.failed?.length) toast(`${r.created.length} sent to Meta; ${r.failed.length} failed: ${r.failed[0].error}`, { severity: 'warning' });
            else toast(r.created.length ? `${r.created.length} templates sent to Meta for review` : 'All recommended templates are already there', { severity: 'success' });
        });
    };

    return (
        <ContentPanel
            title="Message templates"
            subtitle="WhatsApp only lets a school start a conversation with an approved template. Meta reviews new templates, usually within a day."
            actions={
                <Stack direction="row" gap={1}>
                    <Button size="small" startIcon={busy === 'sync' ? <CircularProgress size={14} /> : <Sync />} disabled={!!busy} onClick={() => run('sync', () => call('SYNC_TEMPLATES'), 'Templates updated from Meta')}>
                        Refresh
                    </Button>
                    <Button size="small" variant="contained" disabled={!!busy} onClick={() => void createRecommended()}>
                        Add recommended templates
                    </Button>
                </Stack>
            }
            noPadding
        >
            {missing.length > 0 && (
                <Alert severity="warning" sx={{ m: 2 }}>
                    No approved template for: {missing.map((p) => PURPOSE_LABELS[p]).join(', ')}.
                    {missing.includes('MESSAGE') && ' Messages to parents who have not written in the last 24 hours will go in the app only.'}
                </Alert>
            )}
            {data.templates.length === 0 ? (
                <Box p={3}>
                    <Typography color="text.secondary">No templates yet. Add the recommended ones; Meta reviews them before they can be used.</Typography>
                </Box>
            ) : (
                <List disablePadding>
                    {data.templates.map((t) => (
                        <ListItem key={t.id} divider sx={{ px: 3, py: 1.5, alignItems: 'flex-start', flexWrap: { xs: 'wrap', sm: 'nowrap' }, gap: 2 }}>
                            <ListItemText
                                primary={
                                    <Box display="flex" alignItems="center" gap={1} flexWrap="wrap">
                                        <Typography fontWeight={700} variant="body2">{t.name}</Typography>
                                        <Chip size="small" label={t.status.toLowerCase()} color={TEMPLATE_CHIP[t.status] ?? 'default'} />
                                        <Typography variant="caption" color="text.secondary">{t.language} · {t.category.toLowerCase()}</Typography>
                                    </Box>
                                }
                                secondary={
                                    <>
                                        <Typography component="span" variant="body2" color="text.secondary" display="block" sx={{ whiteSpace: 'pre-wrap', mt: 0.5 }}>{t.body}</Typography>
                                        {t.rejectedReason && <Typography component="span" variant="caption" color="error" display="block">Rejected: {t.rejectedReason}</Typography>}
                                    </>
                                }
                            />
                            <TextField
                                select
                                size="small"
                                label="Used for"
                                value={t.purpose}
                                sx={{ minWidth: 190, flexShrink: 0 }}
                                onChange={(e) => run(`purpose-${t.id}`, () => call('SET_PURPOSE', { templateId: t.id, purpose: e.target.value }), 'Saved')}
                            >
                                {TEMPLATE_PURPOSES.map((p) => <MenuItem key={p} value={p}>{PURPOSE_LABELS[p]}</MenuItem>)}
                            </TextField>
                        </ListItem>
                    ))}
                </List>
            )}
            <Box px={3} py={1.5}>
                <Typography variant="caption" color="text.secondary">
                    Values are filled in this order: school name, heading (title or sender), details. Edit or delete templates in{' '}
                    <Link href="https://business.facebook.com/wa/manage/message-templates/" target="_blank" rel="noopener noreferrer">WhatsApp Manager</Link>.
                </Typography>
            </Box>
        </ContentPanel>
    );
}

function ConsentPanel({ onChange }: { onChange: () => void }) {
    const { toast } = useFeedback();
    const [rows, setRows] = useState<ParentRow[] | null>(null);
    const [selection, setSelection] = useState<GridRowSelectionModel>({ type: 'include', ids: new Set() });
    const [q, setQ] = useState('');
    const [saving, setSaving] = useState(false);

    const load = useCallback(() => {
        fetch('/api/whatsapp/consent')
            .then((r) => (r.ok ? r.json() : { parents: [] }))
            .then((d) => setRows(d.parents ?? []));
    }, []);
    useEffect(() => { load(); }, [load]);

    const record = async (optedIn: boolean) => {
        const userIds = [...selection.ids].map(String);
        setSaving(true);
        try {
            const res = await fetch('/api/whatsapp/consent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userIds, optedIn }) });
            if (!res.ok) throw new Error((await res.text()) || 'Could not save');
            const d = await res.json();
            toast(`${d.changed} updated${d.keptOff ? `; ${d.keptOff} kept off because the parent turned WhatsApp off themselves` : ''}`, { severity: 'success' });
            setSelection({ type: 'include', ids: new Set() });
            load();
            onChange();
        } catch (e) {
            toast(e instanceof Error ? e.message : 'Could not save', { severity: 'error' });
        } finally {
            setSaving(false);
        }
    };

    const columns: GridColDef<ParentRow>[] = [
        { field: 'name', headerName: 'Parent', flex: 1, minWidth: 160 },
        { field: 'phone', headerName: 'Mobile', width: 160, valueGetter: (v) => v ?? '—' },
        {
            field: 'status',
            headerName: 'WhatsApp',
            width: 150,
            renderCell: (p) =>
                p.value === 'OPTED_IN' ? <Chip size="small" color="success" label="Agreed" /> : p.value === 'OPTED_OUT' ? <Chip size="small" label="Turned off" /> : <Chip size="small" variant="outlined" label="Not asked" />,
        },
        { field: 'source', headerName: 'Recorded by', width: 130, valueGetter: (v) => (v === 'PARENT' ? 'Parent (app)' : v === 'WHATSAPP' ? 'Parent (reply)' : v === 'SCHOOL' ? 'School' : '—') },
        { field: 'updatedAt', headerName: 'Updated', width: 170, valueGetter: (v) => (v ? formatDateTime(v) : '—') },
    ];

    const shown = (rows ?? []).filter((r) => !q || `${r.name} ${r.email ?? ''} ${r.phone ?? ''}`.toLowerCase().includes(q.toLowerCase()));
    const count = selection.ids.size;

    return (
        <ContentPanel
            title="Parent consent"
            subtitle="WhatsApp only goes to parents who agreed. Parents can switch it on in BrightCampus or reply START; replying STOP switches it off. Record consent you collected on paper here."
        >
            <Stack direction={{ xs: 'column', sm: 'row' }} gap={1} mb={2} alignItems={{ sm: 'center' }}>
                <TextField size="small" placeholder="Search parents" value={q} onChange={(e) => setQ(e.target.value)} sx={{ minWidth: 240 }} />
                <Box flexGrow={1} />
                <Button disabled={!count || saving} variant="contained" onClick={() => void record(true)}>Record agreed ({count})</Button>
                <Button disabled={!count || saving} variant="outlined" onClick={() => void record(false)}>Record turned off</Button>
            </Stack>
            {!rows ? (
                <Skeleton variant="rounded" height={300} />
            ) : (
                <Box sx={{ height: 460 }}>
                    <DataGrid
                        rows={shown}
                        columns={columns}
                        checkboxSelection
                        disableRowSelectionOnClick
                        rowSelectionModel={selection}
                        onRowSelectionModelChange={setSelection}
                        density="compact"
                        localeText={{ noRowsLabel: 'No parents linked to this school yet' }}
                    />
                </Box>
            )}
        </ContentPanel>
    );
}
