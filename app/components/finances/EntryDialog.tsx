'use client';

import { useState } from 'react';
import {
    Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputAdornment, InputLabel, MenuItem, Select, TextField, Typography,
} from '@mui/material';
import type { FinanceEntryView, FinanceYear } from '@/lib/finances';
import { centsToDecimal, parseRand, type FinanceKind } from '@/lib/finance-math';
import { METHOD_LABEL, PAYMENT_METHODS } from '@/lib/fees-math';
import { formatDate } from '@/lib/format';
import SlipInput from './SlipInput';
import { cents, RepeatError, send } from './shared';

type Props = {
    kind: FinanceKind;
    data: FinanceYear;
    /** Change this entry's details. */
    entry?: FinanceEntryView;
    /** Start a new entry from a cancelled one. */
    from?: FinanceEntryView;
    onClose: () => void;
    onSaved: (message: string, date: string) => void;
};

/** Record an expense or other income, or change what describes one. */
export default function EntryDialog({ kind, data, entry, from, onClose, onSaved }: Props) {
    const expense = kind === 'EXPENSE';
    const start = entry ?? from;
    const [form, setForm] = useState({
        amount: from ? centsToDecimal(from.cents) : '', date: from?.date ?? data.today, categoryId: start?.categoryId ?? '', party: start?.party ?? '',
        method: start?.method ?? 'EFT', reference: start?.reference ?? '', description: start?.description ?? '',
    });
    const [slip, setSlip] = useState({ url: start?.slipUrl ?? '', name: start?.slipName ?? '' });
    const [requestKey] = useState(() => crypto.randomUUID());
    const [busy, setBusy] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState('');
    const [repeat, setRepeat] = useState('');
    const set = (k: keyof typeof form, v: string) => { setForm((f) => ({ ...f, [k]: v })); setRepeat(''); setError(''); };

    const categories = data.categories.filter((c) => c.kind === kind && (c.active || c.id === entry?.categoryId));
    const amount = parseRand(form.amount);

    const save = async (allowRepeat = false) => {
        setBusy(true);
        setError('');
        const details = { categoryId: form.categoryId, party: form.party, method: form.method, reference: form.reference, description: form.description, slipUrl: slip.url, slipName: slip.name };
        try {
            if (entry) {
                await send('/api/finances/entries', 'PATCH', { id: entry.id, ...details });
                onSaved(`${entry.no} updated`, entry.date);
            } else {
                const r = await send('/api/finances/entries', 'POST', { kind, amount: form.amount, date: form.date, ...details, requestKey, allowRepeat });
                onSaved(`${r.no} recorded${amount.ok ? `: ${cents(amount.cents)}` : ''}`, form.date);
            }
        } catch (e) {
            if (e instanceof RepeatError) setRepeat(e.message);
            else setError(e instanceof Error ? e.message : 'Could not save');
            setBusy(false);
        }
    };

    return (
        <Dialog open onClose={() => !busy && !uploading && onClose()} maxWidth="sm" fullWidth>
            <DialogTitle>{entry ? `Change ${entry.no}` : expense ? 'Record an expense' : 'Record other income'}</DialogTitle>
            <DialogContent>
                {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
                {!expense && !entry && <Alert severity="info" sx={{ mb: 1 }}>Do not record school fees here. They are counted from the payments on School fees.</Alert>}
                {entry ? (
                    <Typography variant="body2" color="text.secondary" mb={1}>
                        <b>{cents(entry.cents)}</b> on {formatDate(entry.date)}. If the amount or date is wrong, cancel this entry and record it again.
                    </Typography>
                ) : (
                    <Box display="flex" gap={2} flexWrap={{ xs: 'wrap', sm: 'nowrap' }}>
                        <TextField margin="dense" fullWidth autoFocus label="Amount" value={form.amount} onChange={(e) => set('amount', e.target.value)} inputMode="decimal"
                            error={!!form.amount && !amount.ok}
                            helperText={!form.amount ? (expense ? 'The full amount paid, with VAT' : ' ') : amount.ok ? cents(amount.cents) : amount.error}
                            slotProps={{ input: { startAdornment: <InputAdornment position="start">R</InputAdornment> } }} />
                        <TextField margin="dense" fullWidth type="date" label={expense ? 'Date paid' : 'Date received'} value={form.date} onChange={(e) => set('date', e.target.value)}
                            slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: data.today } }} />
                    </Box>
                )}
                <FormControl fullWidth margin="dense" size="small">
                    <InputLabel id="finance-category">Category</InputLabel>
                    <Select labelId="finance-category" value={form.categoryId} label="Category" onChange={(e) => set('categoryId', e.target.value)}>
                        {categories.map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
                    </Select>
                </FormControl>
                <Autocomplete freeSolo options={data.parties[kind]} inputValue={form.party} onInputChange={(_e, v) => set('party', v)}
                    renderInput={(p) => <TextField {...p} margin="dense" label={expense ? 'Paid to' : 'Received from'} placeholder={expense ? 'Supplier or person' : 'Person or organisation'} />} />
                <TextField margin="dense" fullWidth label="What it was for (optional)" value={form.description} onChange={(e) => set('description', e.target.value)} />
                <Box display="flex" gap={2} flexWrap={{ xs: 'wrap', sm: 'nowrap' }}>
                    <FormControl fullWidth margin="dense" size="small">
                        <InputLabel id="finance-method">Paid by</InputLabel>
                        <Select labelId="finance-method" value={form.method} label="Paid by" onChange={(e) => set('method', e.target.value)}>
                            {PAYMENT_METHODS.map((m) => <MenuItem key={m} value={m}>{METHOD_LABEL[m]}</MenuItem>)}
                        </Select>
                    </FormControl>
                    <TextField margin="dense" fullWidth label={expense ? 'Invoice or slip number (optional)' : 'Reference (optional)'} value={form.reference} onChange={(e) => set('reference', e.target.value)} />
                </Box>
                <SlipInput value={slip} onChange={setSlip} onBusy={setUploading} />
                {repeat && <Alert severity="warning" sx={{ mt: 2 }}>{repeat} Is this a second payment?</Alert>}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose} disabled={busy || uploading}>Back</Button>
                {repeat
                    ? <Button variant="contained" color="warning" onClick={() => save(true)} disabled={busy || uploading}>Yes, record it as well</Button>
                    : <Button variant="contained" onClick={() => save()} disabled={busy || uploading || (!entry && !amount.ok)}>{entry ? 'Save' : expense ? 'Record expense' : 'Record income'}</Button>}
            </DialogActions>
        </Dialog>
    );
}
