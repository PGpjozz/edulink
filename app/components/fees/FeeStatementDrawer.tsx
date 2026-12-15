'use client';

import { useCallback, useEffect, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    CircularProgress,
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
    MenuItem,
    Select,
    Stack,
    TextField,
    Typography,
} from '@mui/material';
import { Close, Print } from '@mui/icons-material';
import { useFeedback } from '@/app/components/ui/Feedback';
import { formatDate, formatMoney } from '@/lib/format';
import { METHOD_LABEL, PAYMENT_METHODS } from '@/lib/fees-math';
import type { FeeStatement } from '@/lib/fees';
import StatementTable from './StatementTable';

const today = () => new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 86400000 + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);

async function send(url: string, method: string, body: unknown) {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not save');
    return data;
}

type Mode = null | 'payment' | 'charge' | 'discount' | 'remind' | { voidInvoice: string } | { reversePayment: string };

/** A learner's fee statement, with everything staff do on an account. */
export default function FeeStatementDrawer({ learnerId, onClose, onChanged }: { learnerId: string | null; onClose: () => void; onChanged: () => void }) {
    const { toast } = useFeedback();
    const [data, setData] = useState<FeeStatement | null>(null);
    const [loading, setLoading] = useState(false);
    const [mode, setMode] = useState<Mode>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [form, setForm] = useState<Record<string, string>>({});
    const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

    const load = useCallback(() => {
        if (!learnerId) return;
        setLoading(true);
        fetch(`/api/fees/learners/${learnerId}`)
            .then((r) => r.json())
            .then((d) => setData(d?.learner ? d : null))
            .finally(() => setLoading(false));
    }, [learnerId]);

    useEffect(() => {
        setData(null);
        load();
    }, [load]);

    const open = (m: Mode) => {
        setError('');
        setMode(m);
        if (m === 'payment') setForm({ amount: data?.totals.outstanding ? String(data.totals.outstanding) : '', method: 'EFT', paidAt: today(), reference: '', note: '' });
        else if (m === 'charge') setForm({ title: '', amount: '', dueDate: inDays(14), note: '' });
        else if (m === 'discount') setForm({ pct: String(data?.learner.discountPercent ?? 0), reason: data?.learner.discountReason ?? '' });
        else setForm({ reason: '', note: '' });
    };

    const run = async (fn: () => Promise<string>) => {
        setBusy(true);
        setError('');
        try {
            const msg = await fn();
            toast(msg);
            setMode(null);
            load();
            onChanged();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not save');
        } finally {
            setBusy(false);
        }
    };

    const submit = () => {
        if (!data) return;
        const id = data.learner.id;
        if (mode === 'payment') {
            return run(async () => {
                const p = await send('/api/fees/payments', 'POST', { learnerId: id, amount: form.amount, method: form.method, paidAt: form.paidAt, reference: form.reference, note: form.note });
                return `Payment of ${formatMoney(p.amount)} recorded, receipt ${p.receiptNo}`;
            });
        }
        if (mode === 'charge') {
            return run(async () => {
                await send('/api/fees/invoices', 'POST', { learnerId: id, title: form.title, amount: form.amount, dueDate: form.dueDate, note: form.note });
                return 'Charge added';
            });
        }
        if (mode === 'discount') {
            return run(async () => {
                await send(`/api/fees/learners/${id}`, 'PATCH', { discountPercent: Number(form.pct), discountReason: form.reason });
                return 'Discount saved. It applies to invoices made from now on.';
            });
        }
        if (mode === 'remind') {
            return run(async () => {
                const r = await send('/api/fees/remind', 'POST', { learnerIds: [id], note: form.note });
                return r.parents ? `Reminder sent to ${r.parents} parent${r.parents === 1 ? '' : 's'}` : r.skippedNoParent ? 'No parent is linked to this learner' : 'Nothing is owed, so no reminder was sent';
            });
        }
        if (mode && typeof mode === 'object' && 'voidInvoice' in mode) {
            return run(async () => {
                await send('/api/fees/invoices', 'PATCH', { id: mode.voidInvoice, reason: form.reason });
                return 'Invoice cancelled';
            });
        }
        if (mode && typeof mode === 'object' && 'reversePayment' in mode) {
            return run(async () => {
                await send('/api/fees/payments', 'PATCH', { id: mode.reversePayment, reason: form.reason });
                return 'Payment reversed';
            });
        }
    };

    const t = data?.totals;
    const title =
        mode === 'payment' ? 'Record a payment'
        : mode === 'charge' ? 'Add a charge'
        : mode === 'discount' ? 'Fee discount'
        : mode === 'remind' ? 'Send a reminder'
        : mode && typeof mode === 'object' && 'voidInvoice' in mode ? 'Cancel this invoice?'
        : mode && typeof mode === 'object' ? 'Reverse this payment?' : '';

    return (
        <Drawer anchor="right" open={!!learnerId} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', md: 720 } } } }}>
            <Box id="fee-statement" sx={{ p: { xs: 2, sm: 3 } }}>
                <Box display="flex" justifyContent="space-between" alignItems="flex-start" gap={1}>
                    <Box>
                        <Typography variant="overline" color="text.secondary">{data?.school.name ?? 'Statement'}</Typography>
                        <Typography variant="h6" fontWeight={800}>{data?.learner.name ?? 'Loading…'}</Typography>
                        {data && (
                            <Typography variant="body2" color="text.secondary">
                                Grade {data.learner.grade}{data.learner.className ? ` · ${data.learner.className}` : ''} · Payment reference <b>{data.learner.reference}</b>
                                {!data.learner.isActive && ' · Has left the school'}
                            </Typography>
                        )}
                    </Box>
                    <IconButton onClick={onClose} aria-label="Close" className="no-print"><Close /></IconButton>
                </Box>

                {loading && !data && <Box py={6} textAlign="center"><CircularProgress /></Box>}

                {data && t && (
                    <>
                        <Box display="grid" gridTemplateColumns={{ xs: '1fr 1fr', sm: 'repeat(4, 1fr)' }} gap={1.5} my={2}>
                            {[
                                [t.balance < 0 ? 'Credit' : 'Balance', formatMoney(Math.abs(t.balance)), t.balance > 0 ? 'error.dark' : 'success.dark'],
                                ['Overdue', formatMoney(t.overdue), t.overdue > 0 ? 'error.dark' : undefined],
                                ['Billed', formatMoney(t.billed), undefined],
                                ['Paid', formatMoney(t.paid), undefined],
                            ].map(([label, value, color]) => (
                                <Box key={label} sx={{ border: 1, borderColor: 'divider', borderRadius: 2, p: 1.5 }}>
                                    <Typography variant="caption" color="text.secondary">{label}</Typography>
                                    <Typography variant="h6" fontWeight={800} sx={{ color }}>{value}</Typography>
                                </Box>
                            ))}
                        </Box>

                        {t.outstanding > 0 && (
                            <Typography variant="body2" color="text.secondary" mb={1}>
                                Overdue by age: 1–30 days {formatMoney(t.aging.d30)} · 31–60 {formatMoney(t.aging.d60)} · 61–90 {formatMoney(t.aging.d90)} · over 90 {formatMoney(t.aging.d90plus)} · not yet due {formatMoney(t.aging.current)}
                            </Typography>
                        )}
                        {data.learner.discountPercent > 0 && (
                            <Alert severity="info" sx={{ mb: 1 }}>
                                {data.learner.discountPercent >= 100 ? 'Exempt from fees' : `${data.learner.discountPercent}% discount`}: {data.learner.discountReason}
                            </Alert>
                        )}

                        <Stack direction="row" gap={1} flexWrap="wrap" my={2} className="no-print">
                            <Button variant="contained" onClick={() => open('payment')}>Record payment</Button>
                            <Button variant="outlined" onClick={() => open('charge')}>Add charge</Button>
                            <Button variant="outlined" onClick={() => open('discount')}>Discount</Button>
                            <Button variant="outlined" onClick={() => open('remind')} disabled={t.outstanding <= 0 || data.parents.length === 0}>Send reminder</Button>
                            <Button variant="outlined" startIcon={<Print />} onClick={() => window.print()}>Print statement</Button>
                        </Stack>
                        {data.learner.lastReminder && (
                            <Typography variant="caption" color="text.secondary" display="block" mb={1} className="no-print">
                                Last reminder sent {formatDate(data.learner.lastReminder)}
                            </Typography>
                        )}

                        <Divider sx={{ mb: 1 }} />
                        <StatementTable
                            lines={data.lines}
                            onVoidInvoice={(id) => open({ voidInvoice: id })}
                            onReversePayment={(id) => open({ reversePayment: id })}
                        />

                        <Divider sx={{ my: 2 }} />
                        <Typography variant="subtitle2" fontWeight={800}>Parents</Typography>
                        {data.parents.length === 0 ? (
                            <Typography variant="body2" color="warning.main">No parent linked, so reminders cannot be sent.</Typography>
                        ) : (
                            data.parents.map((p) => (
                                <Typography key={p.name} variant="body2">{p.name}{p.phone ? ` · ${p.phone}` : ''}{p.email ? ` · ${p.email}` : ''}</Typography>
                            ))
                        )}
                        {data.school.bankDetails && (
                            <Box mt={2}>
                                <Typography variant="subtitle2" fontWeight={800}>Pay by EFT</Typography>
                                <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>{data.school.bankDetails}</Typography>
                                <Typography variant="body2">Reference: <b>{data.learner.reference}</b></Typography>
                            </Box>
                        )}
                        {data.school.feeNote && <Typography variant="body2" color="text.secondary" mt={1}>{data.school.feeNote}</Typography>}
                        <Typography variant="caption" color="text.disabled" display="block" mt={2}>Statement printed {formatDate(new Date())}</Typography>
                    </>
                )}
            </Box>

            <Dialog open={!!mode} onClose={() => !busy && setMode(null)} maxWidth="xs" fullWidth>
                <DialogTitle>{title}</DialogTitle>
                <DialogContent>
                    {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                    {mode === 'payment' && (
                        <>
                            <TextField margin="dense" fullWidth label="Amount" value={form.amount ?? ''} onChange={(e) => set('amount', e.target.value)} inputMode="decimal"
                                slotProps={{ input: { startAdornment: <InputAdornment position="start">R</InputAdornment> } }}
                                helperText={t?.outstanding ? `Outstanding: ${formatMoney(t.outstanding)}. More than this stays as credit.` : 'Nothing is owed now: this will be credit.'} />
                            <FormControl fullWidth margin="dense">
                                <InputLabel>Paid by</InputLabel>
                                <Select value={form.method ?? 'EFT'} label="Paid by" onChange={(e) => set('method', e.target.value)}>
                                    {PAYMENT_METHODS.map((m) => <MenuItem key={m} value={m}>{METHOD_LABEL[m]}</MenuItem>)}
                                </Select>
                            </FormControl>
                            <TextField margin="dense" fullWidth type="date" label="Date paid" value={form.paidAt ?? ''} onChange={(e) => set('paidAt', e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today() } }} />
                            <TextField margin="dense" fullWidth label="Bank reference (optional)" value={form.reference ?? ''} onChange={(e) => set('reference', e.target.value)} />
                            <TextField margin="dense" fullWidth label="Note (optional)" value={form.note ?? ''} onChange={(e) => set('note', e.target.value)} />
                        </>
                    )}
                    {mode === 'charge' && (
                        <>
                            <TextField margin="dense" fullWidth label="What it is for" placeholder="Grade 10 camp" value={form.title ?? ''} onChange={(e) => set('title', e.target.value)} />
                            <TextField margin="dense" fullWidth label="Amount" value={form.amount ?? ''} onChange={(e) => set('amount', e.target.value)} inputMode="decimal"
                                slotProps={{ input: { startAdornment: <InputAdornment position="start">R</InputAdornment> } }} />
                            <TextField margin="dense" fullWidth type="date" label="Due" value={form.dueDate ?? ''} onChange={(e) => set('dueDate', e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
                            <TextField margin="dense" fullWidth label="Note (optional)" value={form.note ?? ''} onChange={(e) => set('note', e.target.value)} />
                        </>
                    )}
                    {mode === 'discount' && (
                        <>
                            <Typography variant="body2" color="text.secondary" mb={1}>
                                Taken off every fee billed from now on. 100% means exempt. Invoices already made stay as they are; cancel and re-bill them if needed.
                            </Typography>
                            <TextField margin="dense" fullWidth label="Discount" value={form.pct ?? ''} onChange={(e) => set('pct', e.target.value)} inputMode="decimal"
                                slotProps={{ input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }} />
                            <TextField margin="dense" fullWidth label="Reason" placeholder="Sibling discount, fee exemption, staff child…" value={form.reason ?? ''} onChange={(e) => set('reason', e.target.value)} />
                        </>
                    )}
                    {mode === 'remind' && (
                        <>
                            <Typography variant="body2" color="text.secondary" mb={1}>
                                The parents get a message with what is outstanding and the payment reference.
                            </Typography>
                            <TextField margin="dense" fullWidth multiline minRows={2} label="Add a note (optional)" value={form.note ?? ''} onChange={(e) => set('note', e.target.value)} />
                        </>
                    )}
                    {mode && typeof mode === 'object' && (
                        <>
                            <Typography variant="body2" color="text.secondary" mb={1}>
                                It stays on the statement, crossed out, so there is a record. The balance changes straight away.
                            </Typography>
                            <TextField margin="dense" fullWidth label="Reason" value={form.reason ?? ''} onChange={(e) => set('reason', e.target.value)} autoFocus />
                        </>
                    )}
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setMode(null)} disabled={busy}>Back</Button>
                    <Button variant="contained" onClick={submit} disabled={busy} color={mode && typeof mode === 'object' ? 'error' : 'primary'}>
                        {mode === 'payment' ? 'Record payment' : mode === 'charge' ? 'Add charge' : mode === 'remind' ? 'Send' : mode && typeof mode === 'object' ? ('voidInvoice' in mode ? 'Cancel invoice' : 'Reverse payment') : 'Save'}
                    </Button>
                </DialogActions>
            </Dialog>

            <style>{`
                @media print {
                    body * { visibility: hidden; }
                    #fee-statement, #fee-statement * { visibility: visible; }
                    #fee-statement { position: absolute; left: 0; top: 0; width: 100%; }
                    .no-print { display: none !important; }
                    @page { size: A4; margin: 14mm; }
                }
            `}</style>
        </Drawer>
    );
}
