'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControl,
    FormControlLabel,
    InputAdornment,
    InputLabel,
    MenuItem,
    Paper,
    Select,
    Stack,
    Switch,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from '@mui/material';
import { DataGrid, type GridColDef, type GridRowSelectionModel } from '@mui/x-data-grid';
import { AssignmentReturn, LibraryAdd, ReportProblem, Search } from '@mui/icons-material';
import { useFeedback } from '@/app/components/ui/Feedback';
import { formatDate } from '@/lib/format';

type Loan = {
    id: string;
    status: string;
    issuedAt: string;
    dueAt: string | null;
    returnedAt: string | null;
    condition: string | null;
    invoiceId: string | null;
    asset: { id: string; name: string; category: string; identifier: string | null; replacementPrice: number };
    learner: { id: string; user: { firstName: string; lastName: string }; class: { id: string; name: string } | null };
};

type ClassOpt = { id: string; name: string; grade: string };

const rand = (n: number) => `R${n.toFixed(2)}`;

/** Lend books and devices to learners (a whole class at once), and record returns and losses. */
export default function AssetLoansPanel() {
    const { toast, confirm } = useFeedback();
    const [status, setStatus] = useState('OUT');
    const [classId, setClassId] = useState('');
    const [q, setQ] = useState('');
    const [loans, setLoans] = useState<Loan[]>([]);
    const [classes, setClasses] = useState<ClassOpt[]>([]);
    const [loading, setLoading] = useState(true);
    const [selection, setSelection] = useState<string[]>([]);
    const [issue, setIssue] = useState<null | { classId: string; name: string; category: string; price: string; dueAt: string; useStock: boolean }>(null);
    const [issueError, setIssueError] = useState('');
    const [busy, setBusy] = useState(false);

    const load = useCallback(() => {
        setLoading(true);
        const qs = new URLSearchParams({ status });
        if (classId) qs.set('classId', classId);
        fetch(`/api/school/assets/loans?${qs}`)
            .then((r) => (r.ok ? r.json() : []))
            .then((d) => setLoans(Array.isArray(d) ? d : []))
            .finally(() => setLoading(false));
    }, [status, classId]);

    useEffect(() => { load(); setSelection([]); }, [load]);
    useEffect(() => {
        fetch('/api/audience').then((r) => (r.ok ? r.json() : null)).then((d) => setClasses(d?.classes ?? []));
    }, []);

    const rows = useMemo(() => {
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        return loans.filter((l) => words.every((w) => `${l.learner.user.firstName} ${l.learner.user.lastName} ${l.asset.name} ${l.asset.identifier ?? ''} ${l.learner.class?.name ?? ''}`.toLowerCase().includes(w)));
    }, [loans, q]);

    const overdue = (l: Loan) => l.status === 'OUT' && l.dueAt && new Date(l.dueAt) < new Date();

    const columns: GridColDef<Loan>[] = [
        { field: 'learner', headerName: 'Learner', flex: 1, minWidth: 160, valueGetter: (_v, r) => `${r.learner.user.firstName} ${r.learner.user.lastName}` },
        { field: 'class', headerName: 'Class', width: 80, valueGetter: (_v, r) => r.learner.class?.name ?? '—' },
        { field: 'item', headerName: 'Item', flex: 1.2, minWidth: 180, valueGetter: (_v, r) => r.asset.name },
        { field: 'identifier', headerName: 'Copy', width: 110, valueGetter: (_v, r) => r.asset.identifier ?? '—' },
        { field: 'fee', headerName: 'If lost', width: 95, valueGetter: (_v, r) => (r.asset.replacementPrice ? rand(r.asset.replacementPrice) : '—') },
        { field: 'issuedAt', headerName: 'Lent', width: 105, valueFormatter: (v: string) => formatDate(v) },
        {
            field: 'dueAt', headerName: 'Due back', width: 115,
            renderCell: (p) => p.row.dueAt ? <Typography variant="body2" sx={{ lineHeight: 'inherit', color: overdue(p.row) ? 'error.main' : undefined, fontWeight: overdue(p.row) ? 700 : 400 }}>{formatDate(p.row.dueAt)}</Typography> : '—',
        },
        {
            field: 'status', headerName: 'Status', width: 120,
            valueGetter: (_v, r) => (r.status === 'OUT' ? (overdue(r) ? 'Overdue' : 'On loan') : r.status === 'RETURNED' ? `Returned${r.condition === 'DAMAGED' ? ' (damaged)' : ''}` : r.invoiceId ? 'Lost · charged' : 'Lost'),
        },
    ];

    const act = async (action: 'RETURN' | 'LOST', condition?: string) => {
        const chosen = loans.filter((l) => selection.includes(l.id));
        if (!chosen.length) return;
        if (action === 'LOST') {
            const total = chosen.reduce((n, l) => n + (l.asset.replacementPrice || 0), 0);
            const ok = await confirm({
                title: `Mark ${chosen.length} item(s) as lost?`,
                message: total > 0 ? `Replacement fees totalling ${rand(total)} will be added to the learners' school fees accounts, and parents will be told.` : 'No replacement fee is set for these items, so nothing will be charged.',
                confirmLabel: 'Mark lost',
                danger: true,
            });
            if (!ok) return;
        }
        setBusy(true);
        const res = await fetch('/api/school/assets/loans', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loanIds: chosen.map((l) => l.id), action, condition }) });
        const out = await res.json().catch(() => ({}));
        setBusy(false);
        if (!res.ok) return toast(out.error || 'Could not update', { severity: 'error' });
        toast(action === 'RETURN' ? `${out.updated} item(s) returned` : `${out.updated} item(s) marked lost${out.charged ? `, ${out.charged} charged` : ''}`, { severity: 'success' });
        setSelection([]);
        load();
    };

    const submitIssue = async () => {
        if (!issue) return;
        setBusy(true);
        setIssueError('');
        const res = await fetch('/api/school/assets/loans', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ classId: issue.classId, name: issue.name, category: issue.category, replacementPrice: Number(issue.price || 0), dueAt: issue.dueAt || undefined, useStock: issue.useStock }),
        });
        const out = await res.json().catch(() => ({}));
        setBusy(false);
        if (!res.ok) return setIssueError(out.error || 'Could not lend the items');
        toast(`Lent to ${out.issued} learner(s): ${out.fromStock} from stock, ${out.newCopies} new copies${out.skipped ? `. ${out.skipped} already had one` : ''}.`, { severity: 'success' });
        setIssue(null);
        setStatus('OUT');
        load();
    };

    return (
        <Box>
            <Stack direction={{ xs: 'column', md: 'row' }} gap={2} mb={2} alignItems={{ md: 'center' }}>
                <ToggleButtonGroup size="small" exclusive value={status} onChange={(_, v) => v && setStatus(v)}>
                    <ToggleButton value="OUT">On loan</ToggleButton>
                    <ToggleButton value="RETURNED">Returned</ToggleButton>
                    <ToggleButton value="LOST">Lost</ToggleButton>
                    <ToggleButton value="ALL">All</ToggleButton>
                </ToggleButtonGroup>
                <FormControl size="small" sx={{ minWidth: 150 }}>
                    <InputLabel>Class</InputLabel>
                    <Select label="Class" value={classId} onChange={(e) => setClassId(e.target.value)}>
                        <MenuItem value="">All classes</MenuItem>
                        {classes.map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
                    </Select>
                </FormControl>
                <TextField size="small" placeholder="Search learner or item" value={q} onChange={(e) => setQ(e.target.value)}
                    slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }} />
                <Box flexGrow={1} />
                <Button variant="contained" startIcon={<LibraryAdd />} disabled={!classes.length}
                    onClick={() => { setIssueError(''); setIssue({ classId: classId || classes[0]?.id || '', name: '', category: 'BOOKS', price: '', dueAt: '', useStock: true }); }}>
                    Lend to a class
                </Button>
            </Stack>

            {status === 'OUT' && selection.length > 0 && (
                <Alert severity="info" sx={{ mb: 2 }} action={
                    <Stack direction="row" gap={1}>
                        <Button size="small" color="inherit" startIcon={<AssignmentReturn />} disabled={busy} onClick={() => act('RETURN')}>Returned</Button>
                        <Button size="small" color="inherit" disabled={busy} onClick={() => act('RETURN', 'DAMAGED')}>Returned damaged</Button>
                        <Button size="small" color="error" startIcon={<ReportProblem />} disabled={busy} onClick={() => act('LOST')}>Lost</Button>
                    </Stack>
                }>
                    {selection.length} selected
                </Alert>
            )}

            <Paper variant="outlined" sx={{ height: 560, borderRadius: 2 }}>
                <DataGrid
                    rows={rows}
                    columns={columns}
                    loading={loading}
                    density="compact"
                    checkboxSelection={status === 'OUT'}
                    disableRowSelectionOnClick
                    rowSelectionModel={{ type: 'include', ids: new Set(selection) } as GridRowSelectionModel}
                    onRowSelectionModelChange={(m) => setSelection([...(m as { ids: Set<string> }).ids].map(String))}
                    sx={{ border: 0 }}
                    localeText={{ noRowsLabel: status === 'OUT' ? 'Nothing on loan. Use "Lend to a class" to hand out textbooks.' : 'Nothing here.' }}
                />
            </Paper>

            <Dialog open={!!issue} onClose={() => !busy && setIssue(null)} fullWidth maxWidth="sm">
                <DialogTitle>Lend to a class</DialogTitle>
                {issue && (
                    <DialogContent dividers>
                        {issueError && <Alert severity="error" sx={{ mb: 2 }}>{issueError}</Alert>}
                        <Stack spacing={2}>
                            <FormControl fullWidth>
                                <InputLabel>Class</InputLabel>
                                <Select label="Class" value={issue.classId} onChange={(e) => setIssue({ ...issue, classId: e.target.value })}>
                                    {classes.map((c) => <MenuItem key={c.id} value={c.id}>{c.name} (Grade {c.grade})</MenuItem>)}
                                </Select>
                            </FormControl>
                            <TextField label="Item" placeholder="e.g. Platinum Mathematics Grade 9" value={issue.name} onChange={(e) => setIssue({ ...issue, name: e.target.value })} />
                            <Stack direction="row" gap={2}>
                                <FormControl fullWidth>
                                    <InputLabel>Kind</InputLabel>
                                    <Select label="Kind" value={issue.category} onChange={(e) => setIssue({ ...issue, category: e.target.value })}>
                                        <MenuItem value="BOOKS">Textbook / book</MenuItem>
                                        <MenuItem value="ELECTRONICS">Device</MenuItem>
                                        <MenuItem value="SPORTS">Sports kit</MenuItem>
                                        <MenuItem value="OTHER">Other</MenuItem>
                                    </Select>
                                </FormControl>
                                <TextField fullWidth label="Replacement fee if lost" type="number" value={issue.price} onChange={(e) => setIssue({ ...issue, price: e.target.value })}
                                    slotProps={{ input: { startAdornment: <InputAdornment position="start">R</InputAdornment> } }} />
                            </Stack>
                            <TextField label="Return by (optional)" type="date" value={issue.dueAt} onChange={(e) => setIssue({ ...issue, dueAt: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
                            <FormControlLabel control={<Switch checked={issue.useStock} onChange={(e) => setIssue({ ...issue, useStock: e.target.checked })} />}
                                label="Use copies already in the asset register first (same name), and record new copies for the rest" />
                            <Typography variant="caption" color="text.secondary">
                                Each learner gets one numbered copy. Learners who already have this item are skipped. Learners and parents are told,
                                and if a copy is marked lost the replacement fee goes onto the learner&apos;s school fees account.
                            </Typography>
                        </Stack>
                    </DialogContent>
                )}
                <DialogActions>
                    <Button onClick={() => setIssue(null)} disabled={busy}>Cancel</Button>
                    <Button variant="contained" onClick={submitIssue} disabled={busy || !issue?.name.trim() || !issue?.classId}>{busy ? 'Lending…' : 'Lend'}</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
