'use client';

import { useEffect, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    FormControl,
    FormControlLabel,
    InputLabel,
    MenuItem,
    Paper,
    Select,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from '@mui/material';
import { useFeedback } from '@/app/components/ui/Feedback';
import { formatMoney } from '@/lib/format';
import { FREQUENCY_LABEL, type Frequency } from '@/lib/fees-math';

type Preview = { period: string; label: string; items: number; invoices: number; total: number; alreadyBilled: number; exempt: number; byGrade: { grade: string; learners: number; total: number }[] };

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const iso = (d: Date) => d.toISOString().slice(0, 10);

function defaultDue(frequency: Frequency, year: number, part: number) {
    if (frequency === 'MONTHLY') return iso(new Date(Date.UTC(year, part - 1, 7)));
    return iso(new Date(Date.now() + 14 * 86400000));
}

/** Makes the invoices for a month, term or year, after showing what will be billed. */
export default function BillingPanel({ onBilled }: { onBilled: () => void }) {
    const { toast } = useFeedback();
    const now = new Date();
    const [frequency, setFrequency] = useState<Frequency>('MONTHLY');
    const [year, setYear] = useState(now.getFullYear());
    const [part, setPart] = useState(now.getMonth() + 1);
    const [dueDate, setDueDate] = useState(defaultDue('MONTHLY', now.getFullYear(), now.getMonth() + 1));
    const [notify, setNotify] = useState(true);
    const [preview, setPreview] = useState<Preview | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        setPreview(null);
        setDueDate(defaultDue(frequency, year, part));
    }, [frequency, year, part]);

    const body = (dryRun: boolean) => ({ year, frequency, part: frequency === 'MONTHLY' || frequency === 'TERM' ? part : null, dueDate, dryRun, notify });

    const run = async (dryRun: boolean) => {
        setBusy(true);
        setError('');
        try {
            const res = await fetch('/api/fees/bill', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body(dryRun)) });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Could not bill');
            if (dryRun) setPreview(data);
            else {
                toast(`${data.invoices} invoice${data.invoices === 1 ? '' : 's'} made for ${data.label}, ${formatMoney(data.total)}${data.notified?.parents ? `. ${data.notified.parents} parents told.` : ''}`);
                setPreview(null);
                onBilled();
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not bill');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
            <Typography variant="subtitle1" fontWeight={800}>Create invoices</Typography>
            <Typography variant="body2" color="text.secondary" mb={2}>
                Bills every current learner the fees set for their grade. A learner is never billed twice for the same fee and period, so running it again only adds learners who joined since. Discounts are taken off.
            </Typography>
            <Box display="flex" gap={1.5} flexWrap="wrap" alignItems="center" mb={2}>
                <ToggleButtonGroup size="small" exclusive value={frequency} onChange={(_e, v) => v && setFrequency(v)}>
                    {(['MONTHLY', 'TERM', 'YEAR', 'ONCE'] as Frequency[]).map((f) => <ToggleButton key={f} value={f}>{FREQUENCY_LABEL[f]}</ToggleButton>)}
                </ToggleButtonGroup>
                <FormControl size="small" sx={{ minWidth: 100 }}>
                    <InputLabel>Year</InputLabel>
                    <Select value={year} label="Year" onChange={(e) => setYear(Number(e.target.value))}>
                        {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
                    </Select>
                </FormControl>
                {frequency === 'MONTHLY' && (
                    <FormControl size="small" sx={{ minWidth: 140 }}>
                        <InputLabel>Month</InputLabel>
                        <Select value={part} label="Month" onChange={(e) => setPart(Number(e.target.value))}>
                            {MONTH_NAMES.map((m, i) => <MenuItem key={m} value={i + 1}>{m}</MenuItem>)}
                        </Select>
                    </FormControl>
                )}
                {frequency === 'TERM' && (
                    <FormControl size="small" sx={{ minWidth: 110 }}>
                        <InputLabel>Term</InputLabel>
                        <Select value={Math.min(part, 4)} label="Term" onChange={(e) => setPart(Number(e.target.value))}>
                            {[1, 2, 3, 4].map((t) => <MenuItem key={t} value={t}>Term {t}</MenuItem>)}
                        </Select>
                    </FormControl>
                )}
                <TextField size="small" type="date" label="Due" value={dueDate} onChange={(e) => { setDueDate(e.target.value); setPreview(null); }} slotProps={{ inputLabel: { shrink: true } }} />
                <FormControlLabel control={<Checkbox checked={notify} onChange={(e) => setNotify(e.target.checked)} />} label="Tell parents" />
                <Button variant="outlined" onClick={() => run(true)} disabled={busy}>Preview</Button>
            </Box>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            {preview && (
                <Box>
                    {preview.items === 0 ? (
                        <Alert severity="info">No fees for {preview.label} are billed {FREQUENCY_LABEL[frequency].toLowerCase()}. Check the fee structure for {year}.</Alert>
                    ) : preview.invoices === 0 ? (
                        <Alert severity="success">Everyone is already billed for {preview.label}{preview.alreadyBilled ? ` (${preview.alreadyBilled} invoices)` : ''}.</Alert>
                    ) : (
                        <>
                            <Table size="small" sx={{ maxWidth: 520, mb: 2 }}>
                                <TableHead>
                                    <TableRow>
                                        <TableCell sx={{ fontWeight: 700 }}>Grade</TableCell>
                                        <TableCell align="right" sx={{ fontWeight: 700 }}>Learners</TableCell>
                                        <TableCell align="right" sx={{ fontWeight: 700 }}>Amount</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {preview.byGrade.map((g) => (
                                        <TableRow key={g.grade}>
                                            <TableCell>Grade {g.grade}</TableCell>
                                            <TableCell align="right">{g.learners}</TableCell>
                                            <TableCell align="right">{formatMoney(g.total)}</TableCell>
                                        </TableRow>
                                    ))}
                                    <TableRow sx={{ '& td': { fontWeight: 800 } }}>
                                        <TableCell>{preview.invoices} invoices</TableCell>
                                        <TableCell />
                                        <TableCell align="right">{formatMoney(preview.total)}</TableCell>
                                    </TableRow>
                                </TableBody>
                            </Table>
                            <Typography variant="body2" color="text.secondary" mb={1}>
                                {preview.alreadyBilled ? `${preview.alreadyBilled} already billed and skipped. ` : ''}
                                {preview.exempt ? `${preview.exempt} skipped because the learner is exempt. ` : ''}
                                Learners without a class are not billed.
                            </Typography>
                            <Button variant="contained" onClick={() => run(false)} disabled={busy}>
                                Create {preview.invoices} invoices for {preview.label}
                            </Button>
                        </>
                    )}
                </Box>
            )}
        </Paper>
    );
}
