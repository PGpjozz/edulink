'use client';

import { useEffect, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    Drawer,
    Grid,
    MenuItem,
    TextField,
    Typography,
} from '@mui/material';
import {
    PLAN_FEATURE_LABELS,
    TIER_PLANS,
    PRICE_PER_LEARNER,
    PRO_PRICE_PER_LEARNER,
    proMonthlyDrafts,
    proMonthlyFee,
    getTierDefaultFee,
    type BillingTier,
    type PlanFeature,
} from '@/lib/provider-pricing';
import { BRAND_DEFAULTS } from '@/lib/branding';

type SchoolDetail = {
    id: string;
    name: string;
    tier: BillingTier;
    monthlyFee: number;
    contactEmail: string | null;
    subdomain: string | null;
    isActive: boolean;
    gradesOffered: string[];
    learnerCount: number;
    staffCount: number;
    effectiveMonthlyFee: number;
    applyUrl: string | null;
    signInUrl: string | null;
    subscriptionStatus: string;
    trialEndsAt: string | null;
    proSince: string | null;
    proFreeUntil: string | null;
    proRequestedAt: string | null;
    health: { score: number; label: string; reasons: string[] };
    owner: { email: string; firstName: string; lastName: string } | null;
    principal: { email: string; firstName: string; lastName: string } | null;
    billings: { id: string; status: string; totalAmount: number; createdAt: string }[];
    tierPlan: { features: PlanFeature[] };
};

export default function SchoolDetailDrawer({
    schoolId,
    open,
    onClose,
    onUpdated,
}: {
    schoolId: string | null;
    open: boolean;
    onClose: () => void;
    onUpdated: () => void;
}) {
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [detail, setDetail] = useState<SchoolDetail | null>(null);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [form, setForm] = useState({
        name: '',
        tier: 'SMALL' as BillingTier,
        monthlyFee: '',
        contactEmail: '',
        subdomain: '',
        isActive: true,
    });

    const [trialEnd, setTrialEnd] = useState('');
    const [reloadKey, setReloadKey] = useState(0);

    const copy = async (text: string) => {
        try {
            await navigator.clipboard.writeText(text);
            setMessage('Link copied');
        } catch {
            setError('Could not copy. Select the link and copy it.');
        }
    };

    const setTrial = async () => {
        if (!schoolId || !trialEnd) return;
        setError('');
        setMessage('');
        const res = await fetch(`/api/provider/schools/${schoolId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ trialEndsAt: trialEnd }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return setError(data.error || 'Could not set the trial');
        setMessage(`Free until ${trialEnd}. No invoice is issued before then.`);
        setReloadKey((k) => k + 1);
        onUpdated();
    };

    const setPro = async (pro: boolean, proFreeMonth = false) => {
        if (!schoolId) return;
        setError('');
        setMessage('');
        const res = await fetch(`/api/provider/schools/${schoolId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pro, proFreeMonth }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return setError(data.error || 'Could not change Pro');
        setMessage(!pro ? 'Pro is off.' : proFreeMonth ? 'Pro is on, free for the first month.' : 'Pro is on. It is added to the next invoice.');
        setReloadKey((k) => k + 1);
        onUpdated();
    };

    const [settling, setSettling] = useState<{ billId: string; action: 'paid' | 'cancel'; amount: number } | null>(null);
    const [note, setNote] = useState('');

    const settleBill = async () => {
        if (!settling) return;
        const { billId, action } = settling;
        setSettling(null);
        setError('');
        setMessage('');
        const res = await fetch(`/api/provider/billing/${billId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(action === 'paid' ? { action, reference: note } : { action, reason: note }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return setError(data.error || 'Could not update the invoice');
        setMessage(action === 'paid' ? 'Payment recorded' : 'Invoice cancelled');
        setReloadKey((k) => k + 1);
        onUpdated();
    };

    useEffect(() => {
        if (!open || !schoolId) return;
        setLoading(true);
        setError('');
        fetch(`/api/provider/schools/${schoolId}`)
            .then((r) => r.json())
            .then((data) => {
                if (!data.school) throw new Error(data.error || 'Failed to load');
                const s = data.school as SchoolDetail;
                setDetail(s);
                setTrialEnd(s.trialEndsAt ? new Date(s.trialEndsAt).toISOString().slice(0, 10) : '');
                setForm({
                    name: s.name,
                    tier: s.tier,
                    monthlyFee: String(s.monthlyFee),
                    contactEmail: s.contactEmail ?? '',
                    subdomain: s.subdomain ?? '',
                    isActive: s.isActive,
                });
            })
            .catch((e) => setError(e.message))
            .finally(() => setLoading(false));
    }, [open, schoolId, reloadKey]);

    const save = async () => {
        if (!schoolId) return;
        setSaving(true);
        setMessage('');
        setError('');
        const res = await fetch(`/api/provider/schools/${schoolId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: form.name,
                tier: form.tier,
                monthlyFee: Number(form.monthlyFee),
                contactEmail: form.contactEmail,
                subdomain: form.subdomain || null,
                isActive: form.isActive,
            }),
        });
        const data = await res.json();
        setSaving(false);
        if (!res.ok) {
            setError(data.error || 'Save failed');
            return;
        }
        setMessage('School updated');
        onUpdated();
    };

    const impersonate = async () => {
        if (!schoolId) return;
        const res = await fetch('/api/provider/impersonate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ schoolId }),
        });
        const data = await res.json();
        if (!res.ok) {
            setError(data.error || 'Impersonation failed');
            return;
        }
        window.open(data.impersonateUrl, '_blank', 'noopener,noreferrer');
    };

    const issueBill = async () => {
        if (!schoolId) return;
        const res = await fetch('/api/admin/billing', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ schoolId }),
        });
        if (!res.ok) {
            const data = await res.json();
            setError(data.error || 'Failed to issue bill');
            return;
        }
        setMessage('Bill issued');
        onUpdated();
    };

    return (
        <Drawer anchor="right" open={open} onClose={onClose} PaperProps={{ sx: { width: { xs: '100%', sm: 480 } } }}>
            <Box p={3}>
                <Typography variant="h6" fontWeight={800} gutterBottom>
                    School details
                </Typography>

                {loading && (
                    <Box display="flex" justifyContent="center" py={6}>
                        <CircularProgress />
                    </Box>
                )}

                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                {message && <Alert severity="success" sx={{ mb: 2 }}>{message}</Alert>}

                {!loading && detail && (
                    <>
                        <Box display="flex" gap={1} flexWrap="wrap" mb={2}>
                            <Chip
                                label={detail.health.label}
                                color={
                                    detail.health.label === 'Healthy'
                                        ? 'success'
                                        : detail.health.label === 'Attention'
                                          ? 'warning'
                                          : 'error'
                                }
                                size="small"
                            />
                            <Chip label={`${detail.learnerCount} learners`} size="small" />
                            <Chip label={`${detail.staffCount} staff`} size="small" />
                            <Chip
                                label={detail.isActive ? 'Active' : 'Suspended'}
                                color={detail.isActive ? 'success' : 'default'}
                                size="small"
                            />
                        </Box>

                        {detail.health.reasons.length > 0 && (
                            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                                {detail.health.reasons.join(' · ')}
                            </Typography>
                        )}

                        <Grid container spacing={2}>
                            <Grid size={{ xs: 12 }}>
                                <TextField
                                    fullWidth
                                    label="School name"
                                    value={form.name}
                                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                                />
                            </Grid>
                            <Grid size={{ xs: 12, md: 6 }}>
                                <TextField
                                    select
                                    fullWidth
                                    label="School size"
                                    value={form.tier}
                                    onChange={(e) => {
                                        const tier = e.target.value as BillingTier;
                                        setForm({
                                            ...form,
                                            tier,
                                            monthlyFee: String(getTierDefaultFee(tier)),
                                        });
                                    }}
                                >
                                    {(Object.keys(TIER_PLANS) as BillingTier[]).map((tier) => (
                                        <MenuItem key={tier} value={tier}>
                                            {TIER_PLANS[tier].label}
                                        </MenuItem>
                                    ))}
                                </TextField>
                            </Grid>
                            <Grid size={{ xs: 12, md: 6 }}>
                                <TextField
                                    fullWidth
                                    label="Flat monthly fee (ZAR, optional)"
                                    type="number"
                                    value={form.monthlyFee}
                                    onChange={(e) => setForm({ ...form, monthlyFee: e.target.value })}
                                    helperText={`0: bill R${PRICE_PER_LEARNER.toFixed(2)} per learner (R${(detail.learnerCount * PRICE_PER_LEARNER).toFixed(2)} now). Old plan amounts (2500, 5500, 12000) also mean per learner.`}
                                />
                            </Grid>
                            <Grid size={{ xs: 12 }}>
                                <TextField
                                    fullWidth
                                    label="Contact email"
                                    value={form.contactEmail}
                                    onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                                />
                            </Grid>
                            <Grid size={{ xs: 12 }}>
                                <TextField
                                    fullWidth
                                    label="Subdomain"
                                    value={form.subdomain}
                                    onChange={(e) => setForm({ ...form, subdomain: e.target.value })}
                                    helperText={`.${BRAND_DEFAULTS.tenantRootDomain}`}
                                />
                            </Grid>
                            <Grid size={{ xs: 12 }}>
                                <TextField
                                    select
                                    fullWidth
                                    label="Status"
                                    value={form.isActive ? 'active' : 'suspended'}
                                    onChange={(e) =>
                                        setForm({ ...form, isActive: e.target.value === 'active' })
                                    }
                                >
                                    <MenuItem value="active">Active</MenuItem>
                                    <MenuItem value="suspended">Suspended</MenuItem>
                                </TextField>
                            </Grid>
                        </Grid>

                        <Typography variant="subtitle2" fontWeight={700} mt={3} mb={1}>
                            Features (every school)
                        </Typography>
                        <Box display="flex" gap={0.5} flexWrap="wrap" mb={2}>
                            {detail.tierPlan.features.map((f) => (
                                <Chip key={f} label={PLAN_FEATURE_LABELS[f]} size="small" variant="outlined" />
                            ))}
                        </Box>

                        <Divider sx={{ my: 2 }} />

                        <Typography variant="body2" color="text.secondary">
                            Owner: {detail.owner?.email ?? 'Not assigned'}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                            Principal: {detail.principal?.email ?? '—'}
                        </Typography>
                        {[
                            { label: 'Sign-in link for staff, parents and learners', url: detail.signInUrl },
                            { label: 'Online admissions link for new parents', url: detail.applyUrl },
                        ].map((l) =>
                            l.url ? (
                                <Box key={l.label} sx={{ mb: 1.5 }}>
                                    <Typography variant="caption" color="text.secondary">{l.label}</Typography>
                                    <Box display="flex" gap={1} alignItems="center">
                                        <Typography variant="body2" sx={{ wordBreak: 'break-all', flexGrow: 1 }}>{l.url}</Typography>
                                        <Button size="small" onClick={() => copy(l.url!)}>Copy</Button>
                                    </Box>
                                </Box>
                            ) : null
                        )}
                        {!detail.signInUrl && (
                            <Alert severity="info" sx={{ mb: 2 }}>Set a subdomain (for example the school&apos;s short name) to get the school&apos;s own sign-in and admissions links.</Alert>
                        )}

                        <Divider sx={{ my: 2 }} />

                        <Typography variant="subtitle2" fontWeight={700} gutterBottom>Pro (AI features)</Typography>
                        {detail.proRequestedAt && <Alert severity="info" sx={{ mb: 1 }}>This school asked for Pro on {new Date(detail.proRequestedAt).toLocaleDateString('en-ZA')}.</Alert>}
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                            {detail.proSince ? `On since ${new Date(detail.proSince).toLocaleDateString('en-ZA')}. ` : 'Off. '}
                            {detail.proFreeUntil && new Date(detail.proFreeUntil) > new Date() && `Free until ${new Date(detail.proFreeUntil).toLocaleDateString('en-ZA')}. `}
                            {`R${PRO_PRICE_PER_LEARNER.toFixed(2)} per learner: R${proMonthlyFee(detail.learnerCount).toFixed(2)} a month now, with ${proMonthlyDrafts(detail.learnerCount)} AI drafts.`}
                        </Typography>
                        <Box display="flex" flexWrap="wrap" gap={1} mb={2}>
                            {detail.proSince ? (
                                <Button variant="outlined" onClick={() => setPro(false)}>Turn off Pro</Button>
                            ) : (
                                <>
                                    <Button variant="outlined" onClick={() => setPro(true, true)}>Turn on, first month free</Button>
                                    <Button variant="outlined" onClick={() => setPro(true)}>Turn on Pro</Button>
                                </>
                            )}
                            {detail.proRequestedAt && <Button color="inherit" onClick={() => setPro(false)}>Decline</Button>}
                        </Box>

                        <Divider sx={{ my: 2 }} />

                        <Typography variant="subtitle2" fontWeight={700} gutterBottom>Free trial or pilot</Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                            {detail.subscriptionStatus === 'TRIALING' && detail.trialEndsAt
                                ? `Free until ${new Date(detail.trialEndsAt).toLocaleDateString('en-ZA')}. The first invoice is issued after that.`
                                : `Status: ${detail.subscriptionStatus.toLowerCase().replace('_', ' ')}.`}
                        </Typography>
                        <Box display="flex" gap={1} alignItems="center" mb={2}>
                            <TextField size="small" type="date" label="Free until" value={trialEnd} onChange={(e) => setTrialEnd(e.target.value)} InputLabelProps={{ shrink: true }} />
                            <Button variant="outlined" onClick={setTrial} disabled={!trialEnd}>Set</Button>
                        </Box>

                        <Typography variant="subtitle2" fontWeight={700} gutterBottom>Invoices</Typography>
                        {detail.billings.length === 0 && (
                            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>No invoices yet.</Typography>
                        )}
                        {detail.billings.map((b) => (
                            <Box key={b.id} display="flex" alignItems="center" gap={1} flexWrap="wrap" sx={{ py: 0.75, borderBottom: '1px solid', borderColor: 'divider' }}>
                                <Typography variant="body2" sx={{ minWidth: 90 }}>{new Date(b.createdAt).toLocaleDateString('en-ZA')}</Typography>
                                <Typography variant="body2" fontWeight={600} sx={{ minWidth: 90 }}>R {b.totalAmount.toFixed(2)}</Typography>
                                <Chip size="small" label={b.status === 'ACTIVE' ? 'Paid' : b.status === 'PAST_DUE' ? 'Unpaid' : 'Cancelled'} color={b.status === 'ACTIVE' ? 'success' : b.status === 'PAST_DUE' ? 'warning' : 'default'} />
                                <Box flexGrow={1} />
                                {b.status === 'PAST_DUE' && (
                                    <>
                                        <Button size="small" onClick={() => { setNote(''); setSettling({ billId: b.id, action: 'paid', amount: b.totalAmount }); }}>Record payment</Button>
                                        <Button size="small" color="inherit" onClick={() => { setNote(''); setSettling({ billId: b.id, action: 'cancel', amount: b.totalAmount }); }}>Cancel</Button>
                                    </>
                                )}
                                <Button size="small" component="a" href={`/api/billing/${b.id}/invoice`} target="_blank" rel="noopener">Invoice</Button>
                            </Box>
                        ))}
                        <Box sx={{ mb: 2 }} />

                        <Box display="flex" flexWrap="wrap" gap={1}>
                            <Button variant="contained" onClick={save} disabled={saving}>
                                {saving ? 'Saving…' : 'Save changes'}
                            </Button>
                            <Button variant="outlined" onClick={issueBill}>
                                Issue bill
                            </Button>
                            <Button variant="outlined" color="secondary" onClick={impersonate}>
                                Impersonate admin
                            </Button>
                        </Box>
                    </>
                )}
            </Box>
            <Dialog open={!!settling} onClose={() => setSettling(null)} maxWidth="xs" fullWidth>
                <DialogTitle>{settling?.action === 'paid' ? 'Record a payment' : 'Cancel this invoice'}</DialogTitle>
                <DialogContent>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                        {settling?.action === 'paid'
                            ? `Mark the R ${settling?.amount.toFixed(2)} invoice as paid, for a payment made by EFT or another way outside the app.`
                            : `The R ${settling?.amount.toFixed(2)} invoice will not need to be paid.`}
                    </Typography>
                    <TextField
                        autoFocus
                        fullWidth
                        label={settling?.action === 'paid' ? 'Payment reference (optional)' : 'Reason (optional)'}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setSettling(null)}>Back</Button>
                    <Button variant="contained" color={settling?.action === 'cancel' ? 'error' : 'primary'} onClick={settleBill}>
                        {settling?.action === 'paid' ? 'Record payment' : 'Cancel invoice'}
                    </Button>
                </DialogActions>
            </Dialog>
        </Drawer>
    );
}
