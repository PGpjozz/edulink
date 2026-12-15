'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControl,
    FormControlLabel,
    FormGroup,
    InputAdornment,
    InputLabel,
    MenuItem,
    Paper,
    Select,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    TextField,
    Typography,
} from '@mui/material';
import { Add, ContentCopy } from '@mui/icons-material';
import { useFeedback } from '@/app/components/ui/Feedback';
import { formatMoney } from '@/lib/format';
import { FREQUENCIES, FREQUENCY_LABEL, MONTHS, timesPerYear, yearlyTotal, type Frequency } from '@/lib/fees-math';

type Item = { id: string; grade: string; name: string; amount: number; frequency: Frequency; months: number[]; dueDay: number; active: boolean; invoices: number };
type Data = { year: number; years: number[]; grades: string[]; learnersByGrade: Record<string, number>; items: Item[] };

const gradeOrder = (g: string) => (g === 'R' ? 0 : Number(g) || 99);
const emptyForm = { name: '', amount: '', frequency: 'MONTHLY' as Frequency, months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], dueDay: '7', grades: [] as string[] };

async function send(url: string, method: string, body: unknown) {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not save');
    return data;
}

/** The fees each grade pays in a year. */
export default function FeeStructure({ onChanged }: { onChanged?: () => void }) {
    const { toast, confirm } = useFeedback();
    const [year, setYear] = useState(new Date().getFullYear());
    const [data, setData] = useState<Data | null>(null);
    const [editing, setEditing] = useState<Item | 'new' | null>(null);
    const [form, setForm] = useState(emptyForm);
    const [copyOpen, setCopyOpen] = useState(false);
    const [copyFrom, setCopyFrom] = useState(year - 1);
    const [increase, setIncrease] = useState('6');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const load = useCallback(() => {
        fetch(`/api/fees/items?year=${year}`).then((r) => r.json()).then((d) => setData(d?.items ? d : null));
    }, [year]);
    useEffect(() => { load(); }, [load]);

    const active = useMemo(() => (data?.items ?? []).filter((i) => i.active), [data]);
    const summary = useMemo(() => {
        if (!data) return [];
        return data.grades.map((g) => {
            const items = active.filter((i) => i.grade === g);
            const perLearner = items.reduce((s, i) => s + yearlyTotal(i), 0);
            const learners = data.learnersByGrade[g] ?? 0;
            return { grade: g, items: items.length, perLearner, learners, expected: perLearner * learners, monthly: items.filter((i) => i.frequency === 'MONTHLY').reduce((s, i) => s + i.amount, 0) };
        });
    }, [data, active]);
    const expectedTotal = summary.reduce((s, r) => s + r.expected, 0);

    const openNew = () => { setForm({ ...emptyForm, grades: [] }); setError(''); setEditing('new'); };
    const openEdit = (i: Item) => {
        setForm({ name: i.name, amount: String(i.amount), frequency: i.frequency, months: i.months.length ? i.months : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], dueDay: String(i.dueDay), grades: [i.grade] });
        setError('');
        setEditing(i);
    };

    const save = async () => {
        setBusy(true);
        setError('');
        try {
            const months = form.months.length === 12 ? [] : form.months;
            if (editing === 'new') {
                const r = await send('/api/fees/items', 'POST', { year, grades: form.grades, name: form.name, amount: form.amount, frequency: form.frequency, months, dueDay: Number(form.dueDay) });
                toast(`Added to ${r.created} grade${r.created === 1 ? '' : 's'}`);
            } else if (editing) {
                await send('/api/fees/items', 'PATCH', { id: editing.id, name: form.name, amount: form.amount, frequency: form.frequency, months, dueDay: Number(form.dueDay) });
                toast('Fee updated. Invoices already made keep their amounts.');
            }
            setEditing(null);
            load();
            onChanged?.();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not save');
        } finally {
            setBusy(false);
        }
    };

    const remove = async (i: Item) => {
        const ok = await confirm({
            title: `Remove ${i.name} for Grade ${i.grade}?`,
            message: i.invoices ? `It has been billed ${i.invoices} times, so it will be switched off instead: no new invoices, and old ones stay.` : 'It has not been billed yet.',
            confirmLabel: i.invoices ? 'Switch off' : 'Remove',
            danger: true,
        });
        if (!ok) return;
        try {
            await send('/api/fees/items', 'DELETE', { id: i.id });
            load();
            onChanged?.();
        } catch (e) {
            toast(e instanceof Error ? e.message : 'Could not remove', { severity: 'error' });
        }
    };

    const copy = async () => {
        setBusy(true);
        setError('');
        try {
            const r = await send('/api/fees/items/copy', 'POST', { fromYear: copyFrom, toYear: year, increasePercent: Number(increase) || 0 });
            toast(`Copied ${r.copied} fee${r.copied === 1 ? '' : 's'}${r.skipped ? `; ${r.skipped} already existed` : ''}`);
            setCopyOpen(false);
            load();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not copy');
        } finally {
            setBusy(false);
        }
    };

    const byGrade = useMemo(() => {
        const list = [...(data?.items ?? [])].sort((a, b) => gradeOrder(a.grade) - gradeOrder(b.grade) || a.name.localeCompare(b.name));
        return list;
    }, [data]);

    return (
        <Box>
            <Box display="flex" gap={1.5} alignItems="center" flexWrap="wrap" mb={2}>
                <FormControl size="small" sx={{ minWidth: 110 }}>
                    <InputLabel>Year</InputLabel>
                    <Select value={year} label="Year" onChange={(e) => setYear(Number(e.target.value))}>
                        {(data?.years ?? [year]).map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
                    </Select>
                </FormControl>
                <Button variant="contained" startIcon={<Add />} onClick={openNew} disabled={!data?.grades.length}>Add a fee</Button>
                <Button variant="outlined" startIcon={<ContentCopy />} onClick={() => { setCopyFrom(year - 1); setError(''); setCopyOpen(true); }}>Copy from another year</Button>
            </Box>
            {data && !data.grades.length && <Alert severity="info">Create your classes first: fees are set per grade.</Alert>}

            {data && data.grades.length > 0 && (
                <>
                    <Paper variant="outlined" sx={{ mb: 2, borderRadius: 2, overflowX: 'auto' }}>
                        <Table size="small">
                            <TableHead>
                                <TableRow>
                                    <TableCell sx={{ fontWeight: 700 }}>Grade</TableCell>
                                    <TableCell align="right" sx={{ fontWeight: 700 }}>Fees</TableCell>
                                    <TableCell align="right" sx={{ fontWeight: 700 }}>Monthly fees</TableCell>
                                    <TableCell align="right" sx={{ fontWeight: 700 }}>Per learner, {year}</TableCell>
                                    <TableCell align="right" sx={{ fontWeight: 700 }}>Learners</TableCell>
                                    <TableCell align="right" sx={{ fontWeight: 700 }}>Expected for the year</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {summary.map((r) => (
                                    <TableRow key={r.grade}>
                                        <TableCell>Grade {r.grade}</TableCell>
                                        <TableCell align="right">{r.items || <Typography component="span" variant="body2" color="warning.main">None set</Typography>}</TableCell>
                                        <TableCell align="right">{r.monthly ? formatMoney(r.monthly) : '—'}</TableCell>
                                        <TableCell align="right" sx={{ fontWeight: 700 }}>{formatMoney(r.perLearner)}</TableCell>
                                        <TableCell align="right">{r.learners}</TableCell>
                                        <TableCell align="right">{formatMoney(r.expected)}</TableCell>
                                    </TableRow>
                                ))}
                                <TableRow sx={{ '& td': { fontWeight: 800 } }}>
                                    <TableCell colSpan={5}>Total before discounts</TableCell>
                                    <TableCell align="right">{formatMoney(expectedTotal)}</TableCell>
                                </TableRow>
                            </TableBody>
                        </Table>
                    </Paper>

                    <Paper variant="outlined" sx={{ borderRadius: 2, overflowX: 'auto' }}>
                        <Table size="small">
                            <TableHead>
                                <TableRow>
                                    <TableCell sx={{ fontWeight: 700 }}>Grade</TableCell>
                                    <TableCell sx={{ fontWeight: 700 }}>Fee</TableCell>
                                    <TableCell align="right" sx={{ fontWeight: 700 }}>Amount</TableCell>
                                    <TableCell sx={{ fontWeight: 700 }}>Billed</TableCell>
                                    <TableCell align="right" sx={{ fontWeight: 700 }}>Per year</TableCell>
                                    <TableCell align="right" sx={{ fontWeight: 700 }}>Due day</TableCell>
                                    <TableCell />
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {byGrade.length === 0 && (
                                    <TableRow><TableCell colSpan={7} sx={{ color: 'text.secondary', py: 3 }}>No fees for {year} yet. Add one, or copy last year&apos;s.</TableCell></TableRow>
                                )}
                                {byGrade.map((i) => (
                                    <TableRow key={i.id} sx={{ opacity: i.active ? 1 : 0.5 }}>
                                        <TableCell>Grade {i.grade}</TableCell>
                                        <TableCell>{i.name}{!i.active && <Chip size="small" label="Off" sx={{ ml: 1 }} />}</TableCell>
                                        <TableCell align="right">{formatMoney(i.amount)}</TableCell>
                                        <TableCell>
                                            {FREQUENCY_LABEL[i.frequency]}
                                            {i.frequency === 'MONTHLY' && i.months.length > 0 && i.months.length < 12 && (
                                                <Typography component="span" variant="caption" color="text.secondary"> ({i.months.map((m) => MONTHS[m - 1]).join(', ')})</Typography>
                                            )}
                                        </TableCell>
                                        <TableCell align="right">{formatMoney(yearlyTotal(i))}</TableCell>
                                        <TableCell align="right">{i.frequency === 'MONTHLY' ? i.dueDay : '—'}</TableCell>
                                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                            <Button size="small" onClick={() => openEdit(i)}>Edit</Button>
                                            {i.active ? (
                                                <Button size="small" color="error" onClick={() => remove(i)}>Remove</Button>
                                            ) : (
                                                <Button size="small" onClick={async () => { await send('/api/fees/items', 'PATCH', { id: i.id, active: true }); load(); }}>Switch on</Button>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </Paper>
                </>
            )}

            <Dialog open={!!editing} onClose={() => !busy && setEditing(null)} maxWidth="sm" fullWidth>
                <DialogTitle>{editing === 'new' ? `Add a fee for ${year}` : editing ? `Edit ${editing.name}, Grade ${editing.grade}` : ''}</DialogTitle>
                <DialogContent>
                    {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                    <TextField margin="dense" fullWidth label="Name" placeholder="Tuition, Sport levy, Stationery" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                    <Box display="flex" gap={2}>
                        <TextField margin="dense" label="Amount" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} inputMode="decimal" sx={{ flex: 1 }}
                            slotProps={{ input: { startAdornment: <InputAdornment position="start">R</InputAdornment> } }} />
                        <FormControl margin="dense" sx={{ flex: 1 }}>
                            <InputLabel>Billed</InputLabel>
                            <Select value={form.frequency} label="Billed" onChange={(e) => setForm({ ...form, frequency: e.target.value as Frequency })}>
                                {FREQUENCIES.map((f) => <MenuItem key={f} value={f}>{FREQUENCY_LABEL[f]}</MenuItem>)}
                            </Select>
                        </FormControl>
                    </Box>
                    {form.frequency === 'MONTHLY' && (
                        <>
                            <Typography variant="subtitle2" mt={2}>Months billed</Typography>
                            <Stack direction="row" gap={0.75} flexWrap="wrap" my={1}>
                                {MONTHS.map((m, idx) => {
                                    const on = form.months.includes(idx + 1);
                                    return (
                                        <Chip key={m} label={m} clickable color={on ? 'primary' : 'default'} variant={on ? 'filled' : 'outlined'}
                                            onClick={() => setForm({ ...form, months: on ? form.months.filter((x) => x !== idx + 1) : [...form.months, idx + 1].sort((a, b) => a - b) })} />
                                    );
                                })}
                            </Stack>
                            <TextField margin="dense" label="Due on day of the month" value={form.dueDay} onChange={(e) => setForm({ ...form, dueDay: e.target.value })} inputMode="numeric" sx={{ width: 220 }} helperText="1 to 28" />
                        </>
                    )}
                    {editing === 'new' && (
                        <>
                            <Box display="flex" justifyContent="space-between" alignItems="center" mt={2}>
                                <Typography variant="subtitle2">Grades</Typography>
                                <Button size="small" onClick={() => setForm({ ...form, grades: form.grades.length === data?.grades.length ? [] : [...(data?.grades ?? [])] })}>
                                    {form.grades.length === data?.grades.length ? 'None' : 'All grades'}
                                </Button>
                            </Box>
                            <FormGroup row>
                                {(data?.grades ?? []).map((g) => (
                                    <FormControlLabel key={g} label={`Grade ${g}`}
                                        control={<Checkbox checked={form.grades.includes(g)} onChange={() => setForm({ ...form, grades: form.grades.includes(g) ? form.grades.filter((x) => x !== g) : [...form.grades, g] })} />} />
                                ))}
                            </FormGroup>
                        </>
                    )}
                    {Number(form.amount) > 0 && (
                        <Typography variant="body2" color="text.secondary" mt={1}>
                            Per learner per year: <b>{formatMoney(Number(form.amount.replace(',', '.')) * timesPerYear({ frequency: form.frequency, months: form.months.length === 12 ? [] : form.months }))}</b>
                        </Typography>
                    )}
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setEditing(null)} disabled={busy}>Cancel</Button>
                    <Button variant="contained" onClick={save} disabled={busy}>Save</Button>
                </DialogActions>
            </Dialog>

            <Dialog open={copyOpen} onClose={() => !busy && setCopyOpen(false)} maxWidth="xs" fullWidth>
                <DialogTitle>Copy fees into {year}</DialogTitle>
                <DialogContent>
                    {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                    <FormControl fullWidth margin="dense">
                        <InputLabel>From</InputLabel>
                        <Select value={copyFrom} label="From" onChange={(e) => setCopyFrom(Number(e.target.value))}>
                            {[...new Set([year - 1, ...(data?.years ?? [])])].filter((y) => y !== year).map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
                        </Select>
                    </FormControl>
                    <TextField margin="dense" fullWidth label="Increase" value={increase} onChange={(e) => setIncrease(e.target.value)} inputMode="decimal"
                        slotProps={{ input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }}
                        helperText="Amounts are rounded to whole rand. Fees that already exist in this year are left alone." />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setCopyOpen(false)} disabled={busy}>Cancel</Button>
                    <Button variant="contained" onClick={copy} disabled={busy}>Copy</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
