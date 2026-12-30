'use client';

import { useMemo, useState } from 'react';
import {
    Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputAdornment, InputLabel, MenuItem, Paper, Select, Table, TableBody, TableCell, TableContainer,
    TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { ContentCopy } from '@mui/icons-material';
import { useFeedback } from '@/app/components/ui/Feedback';
import type { FinanceYear } from '@/lib/finances';
import { centsToDecimal, parseRand, sum, type FinanceKind } from '@/lib/finance-math';
import { cents, send } from './shared';

/** The yearly budget, one amount per category. Only lines that were changed are saved. */
export default function BudgetPanel({ data, onChanged }: { data: FinanceYear; onChanged: () => void }) {
    const { toast } = useFeedback();
    const [edits, setEdits] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [copyOpen, setCopyOpen] = useState(false);
    const [source, setSource] = useState<'budget' | 'actual'>('actual');
    const [increase, setIncrease] = useState('0');

    const lines = useMemo(() => data.lines.filter((l) => l.active || l.budget != null || sum(l.months) !== 0), [data]);
    const saved = (key: string) => { const b = data.lines.find((l) => l.key === key)?.budget; return b == null ? '' : centsToDecimal(b).replace(/\.00$/, ''); };
    const valueOf = (key: string) => edits[key] ?? saved(key);
    const centsOf = (key: string) => { const r = parseRand(valueOf(key)); return r.ok ? r.cents : 0; };
    const invalid = (key: string) => { const v = valueOf(key); if (!v.trim()) return ''; const r = parseRand(v); return r.ok ? '' : r.error; };
    const changed = Object.keys(edits).filter((k) => edits[k].trim() !== saved(k));
    const total = (kind: FinanceKind) => sum(lines.filter((l) => l.kind === kind).map((l) => centsOf(l.key)));
    const last = data.lastYear;

    const save = async () => {
        setBusy(true);
        setError('');
        try {
            await send('/api/finances/budget', 'PUT', { year: data.year, lines: Object.fromEntries(changed.map((k) => [k, edits[k]])) });
            toast(`Budget for ${data.year} saved`);
            setEdits({});
            onChanged();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not save');
        } finally {
            setBusy(false);
        }
    };

    const pct = Number(increase.replace(',', '.'));
    const pctOk = increase.trim() !== '' && Number.isFinite(pct) && pct >= -100 && pct <= 1000;
    const copy = () => {
        const next = { ...edits };
        let filled = 0;
        for (const l of lines) {
            const from = last[source][l.key];
            if (!from || valueOf(l.key).trim()) continue;
            next[l.key] = String(Math.round((from * (100 + pct)) / 10000)); // whole rand
            filled++;
        }
        setEdits(next);
        setCopyOpen(false);
        toast(filled ? `${filled} empty line${filled === 1 ? '' : 's'} filled in. Check them, then save.` : `Nothing to fill in from ${data.year - 1}.`, { severity: filled ? 'success' : 'info' });
    };

    const section = (kind: FinanceKind, title: string) => (
        <TableContainer component={Paper} variant="outlined" sx={{ borderRadius: 2, mb: 2 }}>
            <Table size="small">
                <TableHead>
                    <TableRow sx={{ '& th': { fontWeight: 700 } }}>
                        <TableCell>{title}</TableCell>
                        <TableCell sx={{ width: 220 }}>Budget {data.year}</TableCell>
                        <TableCell align="right">{kind === 'EXPENSE' ? 'Spent' : 'Received'} so far</TableCell>
                        <TableCell align="right">Budget {data.year - 1}</TableCell>
                        <TableCell align="right">{kind === 'EXPENSE' ? 'Spent' : 'Received'} {data.year - 1}</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {lines.filter((l) => l.kind === kind).map((l) => (
                        <TableRow key={l.key}>
                            <TableCell>{l.name}{!l.active && ' (off)'}</TableCell>
                            <TableCell>
                                <TextField size="small" value={valueOf(l.key)} onChange={(e) => setEdits((x) => ({ ...x, [l.key]: e.target.value }))} inputMode="decimal" placeholder="No budget" error={!!invalid(l.key)} helperText={invalid(l.key) || undefined}
                                    slotProps={{ input: { startAdornment: <InputAdornment position="start">R</InputAdornment> }, htmlInput: { 'aria-label': `Budget for ${l.name}`, style: { textAlign: 'right' } } }} />
                            </TableCell>
                            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{cents(sum(l.months))}</TableCell>
                            <TableCell align="right" sx={{ whiteSpace: 'nowrap', color: 'text.secondary' }}>{last.budget[l.key] == null ? '—' : cents(last.budget[l.key])}</TableCell>
                            <TableCell align="right" sx={{ whiteSpace: 'nowrap', color: 'text.secondary' }}>{last.actual[l.key] ? cents(last.actual[l.key]) : '—'}</TableCell>
                        </TableRow>
                    ))}
                    <TableRow sx={{ '& td': { fontWeight: 800 } }}>
                        <TableCell>Total</TableCell>
                        <TableCell align="right" sx={{ pr: 4 }}>{cents(total(kind))}</TableCell>
                        <TableCell align="right">{cents(sum(data.lines.filter((l) => l.kind === kind).flatMap((l) => l.months)))}</TableCell>
                        <TableCell /><TableCell />
                    </TableRow>
                </TableBody>
            </Table>
        </TableContainer>
    );

    const net = total('INCOME') - total('EXPENSE');
    return (
        <Box>
            <Box display="flex" gap={1.5} flexWrap="wrap" alignItems="center" mb={2}>
                <Button variant="contained" onClick={save} disabled={busy || !changed.length || changed.some((k) => !!invalid(k))}>Save budget</Button>
                <Button variant="outlined" startIcon={<ContentCopy />} onClick={() => setCopyOpen(true)}>Fill in from {data.year - 1}</Button>
                {changed.length > 0 && <Typography variant="body2" color="warning.dark">{changed.length} change{changed.length === 1 ? '' : 's'} not saved</Typography>}
            </Box>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            {section('INCOME', 'Money in')}
            {section('EXPENSE', 'Money out')}
            <Typography fontWeight={700}>
                {net >= 0 ? `This budget leaves ${cents(net)} over.` : `This budget spends ${cents(-net)} more than comes in.`}
            </Typography>

            <Dialog open={copyOpen} onClose={() => setCopyOpen(false)} maxWidth="xs" fullWidth>
                <DialogTitle>Fill in from {data.year - 1}</DialogTitle>
                <DialogContent>
                    <FormControl fullWidth margin="dense" size="small">
                        <InputLabel id="budget-source">Use</InputLabel>
                        <Select labelId="budget-source" label="Use" value={source} onChange={(e) => setSource(e.target.value as 'budget' | 'actual')}>
                            <MenuItem value="actual">What was really received and spent</MenuItem>
                            <MenuItem value="budget">The {data.year - 1} budget</MenuItem>
                        </Select>
                    </FormControl>
                    <TextField margin="dense" fullWidth label="Increase" value={increase} onChange={(e) => setIncrease(e.target.value)} inputMode="decimal" error={!pctOk}
                        slotProps={{ input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }} helperText="Rounded to whole rand. Only empty lines are filled, and nothing is saved until you press Save budget." />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setCopyOpen(false)}>Back</Button>
                    <Button variant="contained" onClick={copy} disabled={!pctOk}>Fill in</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
