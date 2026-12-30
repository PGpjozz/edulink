'use client';

import { useMemo, useState } from 'react';
import {
    Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, IconButton, InputAdornment, InputLabel, Link as MuiLink, MenuItem, Paper, Select,
    Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { Add, Block, Edit, ReceiptLong, Search } from '@mui/icons-material';
import EmptyState from '@/app/components/ui/EmptyState';
import { useFeedback } from '@/app/components/ui/Feedback';
import type { FinanceEntryView, FinanceYear } from '@/lib/finances';
import { sum, type FinanceKind } from '@/lib/finance-math';
import { METHOD_LABEL, MONTHS } from '@/lib/fees-math';
import { formatDate } from '@/lib/format';
import EntryDialog from './EntryDialog';
import { cents, send } from './shared';

/** The year's expenses, or its income other than fees. */
export default function EntriesPanel({ kind, data, onChanged }: { kind: FinanceKind; data: FinanceYear; onChanged: (year?: number) => void }) {
    const { toast } = useFeedback();
    const expense = kind === 'EXPENSE';
    const [search, setSearch] = useState('');
    const [category, setCategory] = useState('');
    const [month, setMonth] = useState(0);
    const [noSlip, setNoSlip] = useState(false);
    const [page, setPage] = useState(0);
    const [dialog, setDialog] = useState<{ entry?: FinanceEntryView; from?: FinanceEntryView } | null>(null);
    const [cancelling, setCancelling] = useState<FinanceEntryView | null>(null);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const nameOf = useMemo(() => new Map(data.categories.map((c) => [c.id, c.name])), [data]);
    const all = useMemo(() => data.entries.filter((e) => e.kind === kind), [data, kind]);
    const missing = all.filter((e) => !e.cancelled && !e.slipUrl).length;
    const shown = useMemo(() => {
        const q = search.trim().toLowerCase();
        return all.filter((e) =>
            (!category || e.categoryId === category) &&
            (!month || Number(e.date.slice(5, 7)) === month) &&
            (!noSlip || (!e.cancelled && !e.slipUrl)) &&
            (!q || [e.no, e.party, e.description, e.reference, nameOf.get(e.categoryId)].join(' ').toLowerCase().includes(q)));
    }, [all, search, category, month, noSlip, nameOf]);
    const total = sum(shown.filter((e) => !e.cancelled).map((e) => e.cents));
    const rows = shown.slice(page * 50, page * 50 + 50);
    const filter = (f: () => void) => { f(); setPage(0); };

    const cancel = async (again: boolean) => {
        if (!cancelling) return;
        setBusy(true);
        setError('');
        try {
            await send('/api/finances/entries', 'PATCH', { id: cancelling.id, cancel: true, reason });
            toast(`${cancelling.no} cancelled`);
            if (again) setDialog({ from: cancelling });
            setCancelling(null);
            onChanged();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not cancel');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Box>
            <Box display="flex" gap={1.5} flexWrap="wrap" alignItems="center" mb={2}>
                <Button variant="contained" startIcon={<Add />} onClick={() => setDialog({})}>{expense ? 'Record an expense' : 'Record income'}</Button>
                <TextField size="small" placeholder={expense ? 'Search supplier, slip number…' : 'Search name, reference…'} value={search} onChange={(e) => filter(() => setSearch(e.target.value))} sx={{ minWidth: 230 }}
                    slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> }, htmlInput: { 'aria-label': 'Search' } }} />
                <FormControl size="small" sx={{ minWidth: 170 }}>
                    <InputLabel id={`${kind}-cat`}>Category</InputLabel>
                    <Select labelId={`${kind}-cat`} value={category} label="Category" onChange={(e) => filter(() => setCategory(e.target.value))}>
                        <MenuItem value="">All categories</MenuItem>
                        {data.categories.filter((c) => c.kind === kind).map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
                    </Select>
                </FormControl>
                <FormControl size="small" sx={{ minWidth: 120 }}>
                    <InputLabel id={`${kind}-month`}>Month</InputLabel>
                    <Select labelId={`${kind}-month`} value={month} label="Month" onChange={(e) => filter(() => setMonth(Number(e.target.value)))}>
                        <MenuItem value={0}>All months</MenuItem>
                        {MONTHS.map((m, i) => <MenuItem key={m} value={i + 1}>{m}</MenuItem>)}
                    </Select>
                </FormControl>
                {expense && missing > 0 && <Chip clickable label={`No slip: ${missing}`} color={noSlip ? 'primary' : 'default'} variant={noSlip ? 'filled' : 'outlined'} onClick={() => filter(() => setNoSlip(!noSlip))} />}
            </Box>

            {!all.length ? (
                <EmptyState title={expense ? `No expenses recorded for ${data.year}` : `No other income recorded for ${data.year}`}
                    description={expense ? 'Record what the school pays, with a photo of each slip.' : 'Donations, fundraising, uniform sales and government allocations go here. School fees are counted by themselves.'} />
            ) : (
                <>
                    <Typography variant="body2" mb={1}><b>{cents(total)}</b> in {shown.filter((e) => !e.cancelled).length} {expense ? 'expenses' : 'entries'} shown{shown.some((e) => e.cancelled) ? ', not counting cancelled ones' : ''}.</Typography>
                    <TableContainer component={Paper} variant="outlined" sx={{ borderRadius: 2 }}>
                        <Table size="small">
                            <TableHead>
                                <TableRow sx={{ '& th': { fontWeight: 700, whiteSpace: 'nowrap' } }}>
                                    <TableCell>Date</TableCell><TableCell>No.</TableCell><TableCell>{expense ? 'Paid to' : 'Received from'}</TableCell>
                                    <TableCell>Category</TableCell><TableCell>Paid by</TableCell><TableCell align="right">Amount</TableCell><TableCell align="right" />
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {rows.map((e) => (
                                    <TableRow key={e.id} hover sx={e.cancelled ? { '& td': { color: 'text.disabled' } } : undefined}>
                                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDate(e.date)}</TableCell>
                                        <TableCell><Tooltip title={`Recorded by ${e.recordedBy ?? 'someone'} on ${formatDate(e.recordedAt)}`}><span>{e.no}</span></Tooltip></TableCell>
                                        <TableCell sx={{ minWidth: 180 }}>
                                            <Typography variant="body2" fontWeight={600} sx={{ textDecoration: e.cancelled ? 'line-through' : undefined }}>{e.party}</Typography>
                                            <Typography variant="caption" color={e.cancelled ? 'inherit' : 'text.secondary'}>{[e.description, e.reference].filter(Boolean).join(' · ')}</Typography>
                                            {e.cancelled && <Typography variant="caption" display="block">Cancelled{e.cancelledBy ? ` by ${e.cancelledBy}` : ''}: {e.cancelReason}</Typography>}
                                        </TableCell>
                                        <TableCell>{nameOf.get(e.categoryId)}</TableCell>
                                        <TableCell>{METHOD_LABEL[e.method] ?? e.method}</TableCell>
                                        <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontWeight: 700, textDecoration: e.cancelled ? 'line-through' : undefined }}>{cents(e.cents)}</TableCell>
                                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                            {e.slipUrl && <Tooltip title="Open the slip"><IconButton size="small" component={MuiLink} href={e.slipUrl} target="_blank" rel="noopener" aria-label={`Open the slip for ${e.no}`}><ReceiptLong fontSize="small" /></IconButton></Tooltip>}
                                            {!e.cancelled && (
                                                <>
                                                    <Tooltip title="Change details or add a slip"><IconButton size="small" onClick={() => setDialog({ entry: e })} aria-label={`Change ${e.no}`}><Edit fontSize="small" /></IconButton></Tooltip>
                                                    <Tooltip title="Cancel"><IconButton size="small" onClick={() => { setReason(''); setError(''); setCancelling(e); }} aria-label={`Cancel ${e.no}`}><Block fontSize="small" /></IconButton></Tooltip>
                                                </>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ))}
                                {!rows.length && <TableRow><TableCell colSpan={7} sx={{ py: 3, color: 'text.secondary' }}>Nothing matches.</TableCell></TableRow>}
                            </TableBody>
                        </Table>
                    </TableContainer>
                    {shown.length > 50 && <TablePagination component="div" count={shown.length} page={page} rowsPerPage={50} rowsPerPageOptions={[50]} onPageChange={(_e, p) => setPage(p)} />}
                </>
            )}

            {dialog && (
                <EntryDialog key={dialog.entry?.id ?? dialog.from?.id ?? 'new'} kind={kind} data={data} entry={dialog.entry} from={dialog.from} onClose={() => setDialog(null)}
                    onSaved={(message, date) => {
                        setDialog(null);
                        const year = Number(date.slice(0, 4));
                        toast(year === data.year ? message : `${message}. It is in ${year}.`);
                        onChanged(year);
                    }} />
            )}

            <Dialog open={!!cancelling} onClose={() => !busy && setCancelling(null)} maxWidth="xs" fullWidth>
                <DialogTitle>Cancel {cancelling?.no}?</DialogTitle>
                <DialogContent>
                    {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
                    <Typography variant="body2" color="text.secondary" mb={1}>
                        {cancelling && <><b>{cents(cancelling.cents)}</b>, {cancelling.party}, {formatDate(cancelling.date)}. </>}It stays in the list, crossed out, and stops counting in every total.
                    </Typography>
                    <TextField autoFocus margin="dense" fullWidth label="Reason" placeholder="Wrong amount, recorded twice…" value={reason} onChange={(e) => setReason(e.target.value)} />
                </DialogContent>
                <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
                    <Button onClick={() => setCancelling(null)} disabled={busy}>Back</Button>
                    <Button onClick={() => cancel(true)} disabled={busy || !reason.trim()}>Cancel and record again</Button>
                    <Button variant="contained" color="error" onClick={() => cancel(false)} disabled={busy || !reason.trim()}>Cancel entry</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
