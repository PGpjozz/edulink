'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Autocomplete,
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
import { AssignmentReturn, LibraryAdd, Numbers, ReportProblem, Search } from '@mui/icons-material';
import { useFeedback } from '@/app/components/ui/Feedback';
import { formatDate } from '@/lib/format';
import { daysLate } from '@/lib/asset-loan-rules';
import CopyNumberFields from './CopyNumberFields';

type Loan = {
    id: string;
    status: string;
    issuedAt: string;
    dueAt: string | null;
    returnedAt: string | null;
    condition: string | null;
    invoiceId: string | null;
    asset: { id: string; name: string; category: string; identifier: string | null; replacementPrice: number };
    learner: { id: string; user: { firstName: string; lastName: string; isActive: boolean }; class: { id: string; name: string } | null };
};

type ClassOpt = { id: string; name: string; grade: string };
type LearnerOpt = { id: string; name: string; class: ClassOpt | null };
type ItemOpt = { name: string; category: string; price: number };
type Issue = {
    to: 'CLASS' | 'LEARNERS';
    classId: string;
    learnerIds: string[];
    name: string;
    category: string;
    price: string;
    dueAt: string;
    useStock: boolean;
    showNumbers: boolean;
    copies: Record<string, string>;
};

const KINDS = ['BOOKS', 'ELECTRONICS', 'SPORTS', 'OTHER'];

const rand = (n: number) => `R${n.toFixed(2)}`;

/** Lend books and devices to one learner, a few, or a whole class, and record returns and losses. */
export default function AssetLoansPanel() {
    const { toast, confirm } = useFeedback();
    const [status, setStatus] = useState('OUT');
    const [classId, setClassId] = useState('');
    const [q, setQ] = useState('');
    const [loans, setLoans] = useState<Loan[]>([]);
    const [learners, setLearners] = useState<LearnerOpt[]>([]);
    const [items, setItems] = useState<ItemOpt[]>([]);
    const [loading, setLoading] = useState(true);
    const [selection, setSelection] = useState<string[]>([]);
    const [issue, setIssue] = useState<Issue | null>(null);
    const [issueError, setIssueError] = useState('');
    const [copyErrors, setCopyErrors] = useState<Record<string, string>>({});
    const [numbering, setNumbering] = useState<Record<string, string> | null>(null);
    const [leftCount, setLeftCount] = useState(0);
    const [busy, setBusy] = useState(false);

    const load = useCallback(() => {
        setLoading(true);
        fetch('/api/school/assets/loans?status=LEFT').then((r) => (r.ok ? r.json() : [])).then((d) => setLeftCount(Array.isArray(d) ? d.length : 0)).catch(() => {});
        const qs = new URLSearchParams({ status });
        if (classId) qs.set('classId', classId);
        fetch(`/api/school/assets/loans?${qs}`)
            .then((r) => (r.ok ? r.json() : []))
            .then((d) => setLoans(Array.isArray(d) ? d : []))
            .finally(() => setLoading(false));
    }, [status, classId]);

    useEffect(() => { load(); setSelection([]); }, [load]);
    const loadOptions = useCallback(() => {
        fetch('/api/school/assets/loans/options').then((r) => (r.ok ? r.json() : null)).then((d) => {
            setLearners(d?.learners ?? []);
            setItems(d?.items ?? []);
        }).catch(() => {});
    }, []);
    useEffect(() => { loadOptions(); }, [loadOptions]);

    const classes = useMemo(() => {
        const byId = new Map<string, ClassOpt>();
        for (const l of learners) if (l.class) byId.set(l.class.id, l.class);
        return [...byId.values()].sort((a, b) => (Number(a.grade) || 0) - (Number(b.grade) || 0) || a.name.localeCompare(b.name));
    }, [learners]);
    const lendTo = useMemo(() => {
        if (!issue) return [];
        if (issue.to === 'CLASS') return learners.filter((l) => l.class?.id === issue.classId);
        return issue.learnerIds.map((id) => learners.find((l) => l.id === id)).filter((l): l is LearnerOpt => !!l);
    }, [issue, learners]);
    const isOutView = status === 'OUT' || status === 'LEFT';

    const rows = useMemo(() => {
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        return loans.filter((l) => words.every((w) => `${l.learner.user.firstName} ${l.learner.user.lastName} ${l.asset.name} ${l.asset.identifier ?? ''} ${l.learner.class?.name ?? ''}`.toLowerCase().includes(w)));
    }, [loans, q]);

    const overdue = (l: Loan) => l.status === 'OUT' && daysLate(l.dueAt) > 0;

    const columns: GridColDef<Loan>[] = [
        { field: 'learner', headerName: 'Learner', flex: 1, minWidth: 160, valueGetter: (_v, r) => `${r.learner.user.firstName} ${r.learner.user.lastName}` },
        { field: 'class', headerName: 'Class', width: 80, valueGetter: (_v, r) => (r.learner.user.isActive ? r.learner.class?.name ?? '—' : 'Left') },
        { field: 'item', headerName: 'Item', flex: 1.2, minWidth: 180, valueGetter: (_v, r) => r.asset.name },
        { field: 'identifier', headerName: 'Copy', width: 110, valueGetter: (_v, r) => r.asset.identifier ?? '—' },
        { field: 'fee', headerName: 'If lost', width: 95, valueGetter: (_v, r) => (r.asset.replacementPrice ? rand(r.asset.replacementPrice) : '—') },
        { field: 'issuedAt', headerName: 'Lent', width: 120, valueFormatter: (v: string) => formatDate(v) },
        {
            field: 'dueAt', headerName: 'Due back', width: 125,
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

    const saveNumbers = async () => {
        if (!numbering) return;
        setBusy(true);
        setCopyErrors({});
        setIssueError('');
        const res = await fetch('/api/school/assets/loans', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loanIds: Object.keys(numbering), action: 'NUMBER', numbers: numbering }) });
        const out = await res.json().catch(() => ({}));
        setBusy(false);
        if (!res.ok) {
            setCopyErrors(out.copyErrors ?? {});
            return setIssueError(out.error || 'Could not save the numbers');
        }
        toast(out.updated ? `${out.updated} book number(s) saved` : 'No numbers changed', { severity: 'success' });
        setNumbering(null);
        setSelection([]);
        load();
    };

    const submitIssue = async () => {
        if (!issue) return;
        setBusy(true);
        setIssueError('');
        setCopyErrors({});
        const copies = issue.showNumbers ? Object.fromEntries(lendTo.map((l) => [l.id, issue.copies[l.id] ?? '']).filter(([, n]) => n.trim())) : {};
        const res = await fetch('/api/school/assets/loans', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...(issue.to === 'CLASS' ? { classId: issue.classId } : { learnerIds: issue.learnerIds }), copies, name: issue.name, category: issue.category, replacementPrice: Number(issue.price || 0), dueAt: issue.dueAt || undefined, useStock: issue.useStock }),
        });
        const out = await res.json().catch(() => ({}));
        setBusy(false);
        if (!res.ok) {
            setCopyErrors(out.copyErrors ?? {});
            return setIssueError(out.error || 'Could not lend the items');
        }
        toast(`Lent to ${out.issued} learner(s): ${out.fromStock} from the asset register, ${out.newCopies} new${out.skipped ? `. ${out.skipped} already had one` : ''}.`, { severity: 'success' });
        setIssue(null);
        setStatus('OUT');
        load();
        loadOptions();
    };

    return (
        <Box>
            <Stack direction={{ xs: 'column', md: 'row' }} gap={2} mb={2} alignItems={{ md: 'center' }} flexWrap={{ md: 'wrap' }}>
                <ToggleButtonGroup size="small" exclusive sx={{ '& .MuiToggleButton-root': { whiteSpace: 'nowrap' } }} value={status} onChange={(_, v) => v && setStatus(v)}>
                    <ToggleButton value="OUT">On loan</ToggleButton>
                    <ToggleButton value="RETURNED">Returned</ToggleButton>
                    <ToggleButton value="LOST">Lost</ToggleButton>
                    {(leftCount > 0 || status === 'LEFT') && <ToggleButton value="LEFT">Left school</ToggleButton>}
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
                <Button variant="contained" startIcon={<LibraryAdd />} sx={{ whiteSpace: 'nowrap', flexShrink: 0 }} disabled={!learners.length}
                    onClick={() => { setIssueError(''); setCopyErrors({}); setIssue({ to: classes.length ? 'CLASS' : 'LEARNERS', classId: classId || classes[0]?.id || '', learnerIds: [], name: '', category: 'BOOKS', price: '', dueAt: '', useStock: true, showNumbers: false, copies: {} }); }}>
                    Lend items
                </Button>
            </Stack>

            {leftCount > 0 && status !== 'LEFT' && (
                <Alert severity="warning" sx={{ mb: 2 }} action={<Button size="small" color="inherit" onClick={() => setStatus('LEFT')}>Show</Button>}>
                    {leftCount} item{leftCount === 1 ? ' is' : 's are'} still out with learners who have left the school.
                </Alert>
            )}

            {isOutView && selection.length > 0 && (
                <Alert severity="info" sx={{ mb: 2 }} action={
                    <Stack direction="row" gap={1} flexWrap="wrap">
                        <Button size="small" color="inherit" startIcon={<Numbers />} disabled={busy}
                            onClick={() => { setIssueError(''); setCopyErrors({}); setNumbering(Object.fromEntries(loans.filter((l) => selection.includes(l.id)).map((l) => [l.id, l.asset.identifier ?? '']))); }}>
                            Book numbers
                        </Button>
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
                    checkboxSelection={isOutView}
                    disableRowSelectionOnClick
                    rowSelectionModel={{ type: 'include', ids: new Set(selection) } as GridRowSelectionModel}
                    onRowSelectionModelChange={(m) => setSelection([...(m as { ids: Set<string> }).ids].map(String))}
                    sx={{ border: 0 }}
                    localeText={{ noRowsLabel: status === 'OUT' ? 'Nothing on loan. Use "Lend items" to hand out textbooks.' : 'Nothing here.' }}
                />
            </Paper>

            <Dialog open={!!issue} onClose={() => !busy && setIssue(null)} fullWidth maxWidth="sm">
                <DialogTitle>Lend items</DialogTitle>
                {issue && (
                    <DialogContent dividers>
                        {issueError && <Alert severity="error" sx={{ mb: 2 }}>{issueError}</Alert>}
                        <Stack spacing={2}>
                            <ToggleButtonGroup size="small" exclusive fullWidth value={issue.to} onChange={(_, v) => v && setIssue({ ...issue, to: v })}>
                                <ToggleButton value="CLASS" disabled={!classes.length}>A whole class</ToggleButton>
                                <ToggleButton value="LEARNERS">One or more learners</ToggleButton>
                            </ToggleButtonGroup>
                            {issue.to === 'CLASS' ? (
                                <FormControl fullWidth>
                                    <InputLabel>Class</InputLabel>
                                    <Select label="Class" value={issue.classId} onChange={(e) => setIssue({ ...issue, classId: e.target.value })}>
                                        {classes.map((c) => <MenuItem key={c.id} value={c.id}>{c.name} (Grade {c.grade})</MenuItem>)}
                                    </Select>
                                </FormControl>
                            ) : (
                                <Autocomplete
                                    multiple
                                    options={learners}
                                    value={lendTo}
                                    onChange={(_, v) => setIssue({ ...issue, learnerIds: v.map((l) => l.id) })}
                                    getOptionLabel={(l) => `${l.name}${l.class ? ` (${l.class.name})` : ''}`}
                                    getOptionKey={(l) => l.id}
                                    isOptionEqualToValue={(a, b) => a.id === b.id}
                                    renderInput={(p) => <TextField {...p} label="Learners" placeholder={issue.learnerIds.length ? '' : 'Type a name'} />}
                                />
                            )}
                            <Autocomplete
                                freeSolo
                                options={items}
                                getOptionLabel={(o) => (typeof o === 'string' ? o : o.name)}
                                getOptionKey={(o) => (typeof o === 'string' ? o : `${o.name}|${o.category}`)}
                                inputValue={issue.name}
                                onInputChange={(_, v) => setIssue((cur) => cur && { ...cur, name: v })}
                                onChange={(_, v) => {
                                    if (v && typeof v !== 'string') setIssue((cur) => cur && { ...cur, name: v.name, category: KINDS.includes(v.category) ? v.category : 'OTHER', price: v.price ? String(v.price) : cur.price });
                                }}
                                renderInput={(p) => <TextField {...p} label="Item" placeholder="e.g. Platinum Mathematics Grade 9" />}
                            />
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
                            <FormControlLabel control={<Switch checked={issue.showNumbers} onChange={(e) => setIssue({ ...issue, showNumbers: e.target.checked })} />}
                                label="Type in the number written inside each book" />
                            {issue.showNumbers && (
                                <CopyNumberFields
                                    rows={lendTo.map((l) => ({ id: l.id, label: l.name }))}
                                    values={issue.copies}
                                    errors={copyErrors}
                                    onChange={(id, v) => { setCopyErrors({}); setIssue((cur) => cur && { ...cur, copies: { ...cur.copies, [id]: v } }); }}
                                    emptyText={issue.to === 'CLASS' ? 'There are no learners in this class.' : 'Choose the learners first.'}
                                    hint="Leave a number empty and the app picks one."
                                />
                            )}
                            <Typography variant="caption" color="text.secondary">
                                Each learner gets one numbered copy. Learners who already have this item are skipped. Learners and parents are told, reminded if it is late,
                                and if a copy is marked lost the replacement fee goes onto the learner&apos;s school fees account.
                            </Typography>
                        </Stack>
                    </DialogContent>
                )}
                <DialogActions>
                    <Button onClick={() => setIssue(null)} disabled={busy}>Cancel</Button>
                    <Button variant="contained" onClick={submitIssue} disabled={busy || !issue?.name.trim() || !lendTo.length}>{busy ? 'Lending…' : 'Lend'}</Button>
                </DialogActions>
            </Dialog>

            <Dialog open={!!numbering} onClose={() => !busy && setNumbering(null)} fullWidth maxWidth="sm">
                <DialogTitle>Book numbers</DialogTitle>
                {numbering && (
                    <DialogContent dividers>
                        {issueError && <Alert severity="error" sx={{ mb: 2 }}>{issueError}</Alert>}
                        <CopyNumberFields
                            rows={loans.filter((l) => l.id in numbering).map((l) => ({ id: l.id, label: `${l.learner.user.firstName} ${l.learner.user.lastName}`, detail: l.asset.name }))}
                            values={numbering}
                            errors={copyErrors}
                            onChange={(id, v) => { setCopyErrors({}); setNumbering((cur) => cur && { ...cur, [id]: v }); }}
                            hint="Type the number written inside each book. Press Enter for the next one."
                        />
                    </DialogContent>
                )}
                <DialogActions>
                    <Button onClick={() => setNumbering(null)} disabled={busy}>Cancel</Button>
                    <Button variant="contained" onClick={saveNumbers} disabled={busy}>{busy ? 'Saving…' : 'Save numbers'}</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
