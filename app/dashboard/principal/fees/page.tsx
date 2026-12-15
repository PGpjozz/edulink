'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Chip,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControl,
    InputAdornment,
    InputLabel,
    LinearProgress,
    MenuItem,
    Paper,
    Select,
    Stack,
    Tab,
    Tabs,
    TextField,
    Typography,
} from '@mui/material';
import { FileDownload, NotificationsActive, Search } from '@mui/icons-material';
import { DataGrid, GridColDef, GridToolbarColumnsButton, GridToolbarContainer, type GridRowSelectionModel } from '@mui/x-data-grid';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import { useFeedback } from '@/app/components/ui/Feedback';
import { useExcelDownload } from '@/app/components/useExcelDownload';
import FeeStatementDrawer from '@/app/components/fees/FeeStatementDrawer';
import FeeStructure from '@/app/components/fees/FeeStructure';
import BillingPanel from '@/app/components/fees/BillingPanel';
import { formatDate, formatMoney } from '@/lib/format';
import { MONTHS } from '@/lib/fees-math';
import type { FeeAccount } from '@/lib/fees';

type Totals = {
    learners: number; owing: number; outstanding: number; overdue: number; credit: number; fromEarlierYears: number;
    billedThisYear: number; collectedThisYear: number; collectionRate: number | null;
    aging: { current: number; d30: number; d60: number; d90: number; d90plus: number };
};
type Data = { accounts: FeeAccount[]; totals: Totals; months: { month: number; billed: number; collected: number }[]; settings: { bankDetails: string; feeNote: string } };
type Show = 'owing' | 'overdue' | 'd90' | 'earlier' | 'credit' | 'paid' | 'all';

const SHOW: { key: Show; label: string; test: (a: FeeAccount) => boolean }[] = [
    { key: 'owing', label: 'Owe money', test: (a) => a.outstanding > 0 },
    { key: 'overdue', label: 'Overdue', test: (a) => a.overdue > 0 },
    { key: 'd90', label: 'Over 90 days', test: (a) => a.aging.d90plus > 0 },
    { key: 'earlier', label: 'Owe from earlier years', test: (a) => a.fromEarlierYears > 0 },
    { key: 'credit', label: 'In credit', test: (a) => a.credit > 0 },
    { key: 'paid', label: 'Paid up', test: (a) => a.balance === 0 && a.billed > 0 },
    { key: 'all', label: 'Everyone', test: () => true },
];
const gradeOrder = (g: string) => (g === 'R' ? 0 : Number(g) || 99);
const moneyCol = (field: string, headerName: string, width = 120, danger = false): GridColDef<FeeAccount> => ({
    field, headerName, width, type: 'number',
    renderCell: (p) => {
        const v = p.value as number;
        if (!v) return <Typography variant="body2" color="text.disabled">—</Typography>;
        return <Typography variant="body2" sx={{ fontWeight: danger ? 700 : 400, color: danger ? 'error.dark' : 'text.primary' }}>{formatMoney(v)}</Typography>;
    },
});

function Tile({ label, value, note, color }: { label: string; value: string; note?: string; color?: string }) {
    return (
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
            <Typography variant="caption" color="text.secondary" fontWeight={700} sx={{ textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</Typography>
            <Typography variant="h5" fontWeight={800} sx={{ color }}>{value}</Typography>
            {note && <Typography variant="caption" color="text.secondary">{note}</Typography>}
        </Paper>
    );
}

function Tools() {
    return <GridToolbarContainer sx={{ px: 1, pt: 1 }}><GridToolbarColumnsButton /></GridToolbarContainer>;
}

export default function SchoolFeesPage() {
    const { toast } = useFeedback();
    const excel = useExcelDownload();
    const [tab, setTab] = useState('accounts');
    const [data, setData] = useState<Data | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [search, setSearch] = useState('');
    const [grade, setGrade] = useState('');
    const [show, setShow] = useState<Show>('owing');
    const [selection, setSelection] = useState<GridRowSelectionModel>({ type: 'include', ids: new Set() });
    const [openId, setOpenId] = useState<string | null>(null);
    const [remindOpen, setRemindOpen] = useState(false);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [settings, setSettings] = useState({ bankDetails: '', feeNote: '' });

    const load = useCallback(() => {
        setLoading(true);
        fetch('/api/fees/accounts')
            .then(async (r) => {
                const d = await r.json().catch(() => ({}));
                if (!r.ok) throw new Error(d.error || 'Could not load school fees');
                return d as Data;
            })
            .then((d) => { setData(d); setSettings(d.settings); setError(''); })
            .catch((e) => setError(e instanceof Error ? e.message : 'Could not load school fees'))
            .finally(() => setLoading(false));
    }, []);
    useEffect(() => { load(); }, [load]);

    const accounts = useMemo(() => data?.accounts ?? [], [data]);
    const grades = useMemo(() => [...new Set(accounts.map((a) => a.grade))].sort((a, b) => gradeOrder(a) - gradeOrder(b)), [accounts]);
    const base = useMemo(() => {
        const q = search.trim().toLowerCase();
        return accounts.filter((a) => {
            if (grade && a.grade !== grade) return false;
            if (q && ![a.firstName, a.lastName, `${a.firstName} ${a.lastName}`, a.reference, a.className ?? '', ...a.parents].join(' ').toLowerCase().includes(q)) return false;
            return true;
        });
    }, [accounts, search, grade]);
    const shown = useMemo(() => base.filter(SHOW.find((s) => s.key === show)!.test), [base, show]);
    const selectedIds = useMemo(
        () => (selection.type === 'include' ? shown.filter((a) => selection.ids.has(a.id)) : shown.filter((a) => !selection.ids.has(a.id))).map((a) => a.id),
        [selection, shown]
    );
    const clearSelection = () => setSelection({ type: 'include', ids: new Set() });
    const targets = selectedIds.length ? selectedIds : shown.filter((a) => a.outstanding > 0).map((a) => a.id);
    const targetsWithoutParent = accounts.filter((a) => targets.includes(a.id) && !a.hasParent).length;

    const columns: GridColDef<FeeAccount>[] = [
        { field: 'lastName', headerName: 'Last name', flex: 1, minWidth: 120 },
        { field: 'firstName', headerName: 'First name', flex: 1, minWidth: 110 },
        { field: 'grade', headerName: 'Grade', width: 75, sortComparator: (a, b) => gradeOrder(String(a)) - gradeOrder(String(b)) },
        { field: 'className', headerName: 'Class', width: 90, valueGetter: (v, row) => v ?? (row.isActive ? '—' : 'Left') },
        moneyCol('outstanding', 'Owes', 120, true),
        moneyCol('overdue', 'Overdue', 120),
        { field: 'd30', headerName: '1–30 days', width: 105, type: 'number', valueGetter: (_v, row) => row.aging.d30, valueFormatter: (v) => (v ? formatMoney(v as number) : '—') },
        { field: 'd60', headerName: '31–60', width: 100, type: 'number', valueGetter: (_v, row) => row.aging.d60, valueFormatter: (v) => (v ? formatMoney(v as number) : '—') },
        { field: 'd90', headerName: '61–90', width: 100, type: 'number', valueGetter: (_v, row) => row.aging.d90, valueFormatter: (v) => (v ? formatMoney(v as number) : '—') },
        { field: 'd90plus', headerName: '90+', width: 100, type: 'number', valueGetter: (_v, row) => row.aging.d90plus, valueFormatter: (v) => (v ? formatMoney(v as number) : '—') },
        moneyCol('fromEarlierYears', 'Earlier years', 120),
        moneyCol('credit', 'Credit', 100),
        moneyCol('billedThisYear', 'Billed this year', 130),
        moneyCol('paid', 'Paid (all time)', 130),
        { field: 'lastPayment', headerName: 'Last payment', width: 120, valueFormatter: (v) => (v ? formatDate(v as string) : 'Never') },
        { field: 'lastReminder', headerName: 'Last reminder', width: 120, valueFormatter: (v) => (v ? formatDate(v as string) : '—') },
        { field: 'discountPercent', headerName: 'Discount', width: 95, type: 'number', valueFormatter: (v) => (v ? `${v}%` : '—') },
        { field: 'reference', headerName: 'Reference', width: 150 },
        { field: 'parents', headerName: 'Parents', flex: 1, minWidth: 150, valueGetter: (_v, row) => (row.parents.length ? row.parents.join(', ') : 'None linked') },
        { field: 'parentPhones', headerName: 'Parent phone', width: 140, valueGetter: (_v, row) => row.parentPhones.join(', ') },
    ];

    const remind = async () => {
        setBusy(true);
        try {
            const res = await fetch('/api/fees/remind', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ learnerIds: targets, note }) });
            const r = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(r.error || 'Could not send');
            toast(`Reminders sent to ${r.parents} parent${r.parents === 1 ? '' : 's'} of ${r.learners} learner${r.learners === 1 ? '' : 's'}${r.skippedNoParent ? `. ${r.skippedNoParent} have no parent linked.` : ''}`);
            setRemindOpen(false);
            setNote('');
            clearSelection();
            load();
        } catch (e) {
            toast(e instanceof Error ? e.message : 'Could not send', { severity: 'error' });
        } finally {
            setBusy(false);
        }
    };

    const download = async () => {
        const list = selectedIds.length ? accounts.filter((a) => selectedIds.includes(a.id)) : shown;
        await excel({
            fileName: `School fees ${new Date().toISOString().slice(0, 10)}`,
            sheets: [{
                name: 'Accounts',
                title: `School fee accounts: ${SHOW.find((s) => s.key === show)!.label}${grade ? `, Grade ${grade}` : ''}`,
                columns: [
                    'Last name', 'First name', { header: 'Grade', type: 'text' }, 'Class', { header: 'Reference', type: 'text' },
                    { header: 'Owes (R)', type: 'number' }, { header: 'Overdue (R)', type: 'number' }, { header: '1-30 days', type: 'number' }, { header: '31-60', type: 'number' },
                    { header: '61-90', type: 'number' }, { header: '90+', type: 'number' }, { header: 'Earlier years (R)', type: 'number' }, { header: 'Credit (R)', type: 'number' },
                    { header: 'Billed this year (R)', type: 'number' }, { header: 'Paid all time (R)', type: 'number' }, { header: 'Last payment', type: 'date' },
                    { header: 'Discount (%)', type: 'number' }, 'Parents', { header: 'Parent phones', type: 'text' },
                ],
                rows: list.map((a) => [
                    a.lastName, a.firstName, a.grade, a.className ?? (a.isActive ? '' : 'Left'), a.reference,
                    a.outstanding, a.overdue, a.aging.d30, a.aging.d60, a.aging.d90, a.aging.d90plus, a.fromEarlierYears, a.credit,
                    a.billedThisYear, a.paid, a.lastPayment ? new Date(a.lastPayment) : null, a.discountPercent || null, a.parents.join('; '), a.parentPhones.join('; '),
                ]),
            }],
        }).catch(() => toast('Could not prepare the download', { severity: 'error' }));
    };

    const saveSettings = async () => {
        setBusy(true);
        try {
            const res = await fetch('/api/fees/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) });
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not save');
            toast('Saved. Parents see this on their statements.');
            load();
        } catch (e) {
            toast(e instanceof Error ? e.message : 'Could not save', { severity: 'error' });
        } finally {
            setBusy(false);
        }
    };

    const t = data?.totals;
    const maxMonth = Math.max(1, ...(data?.months ?? []).flatMap((m) => [m.billed, m.collected]));

    return (
        <PageTransition>
            <Container maxWidth="xl" sx={{ pb: 6 }}>
                <PageHeader title="School fees" subtitle="Set fees per grade, bill, record payments and follow up what is outstanding." />
                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                {loading && <LinearProgress sx={{ mb: 2 }} />}

                {t && (
                    <Box display="grid" gridTemplateColumns={{ xs: '1fr 1fr', md: 'repeat(3, 1fr)', lg: 'repeat(6, 1fr)' }} gap={1.5} mb={2}>
                        <Tile label="Outstanding" value={formatMoney(t.outstanding)} note={`${t.owing} learner${t.owing === 1 ? '' : 's'} owe money`} color={t.outstanding > 0 ? 'error.dark' : undefined} />
                        <Tile label="Overdue" value={formatMoney(t.overdue)} note={`Over 90 days: ${formatMoney(t.aging.d90plus)}`} />
                        <Tile label="Billed this year" value={formatMoney(t.billedThisYear)} />
                        <Tile label="Collected this year" value={formatMoney(t.collectedThisYear)} note={t.collectionRate == null ? undefined : `${t.collectionRate}% of what was billed`} />
                        <Tile label="From earlier years" value={formatMoney(t.fromEarlierYears)} note="Still unpaid" />
                        <Tile label="Credit" value={formatMoney(t.credit)} note="Paid in advance" />
                    </Box>
                )}

                <Paper variant="outlined" sx={{ borderRadius: 2 }}>
                    <Tabs value={tab} onChange={(_e, v) => setTab(v)} variant="scrollable" scrollButtons="auto" sx={{ borderBottom: 1, borderColor: 'divider', px: 1 }}>
                        <Tab value="accounts" label="Accounts" />
                        <Tab value="bill" label="Create invoices" />
                        <Tab value="structure" label="Fee structure" />
                        <Tab value="months" label="By month" />
                        <Tab value="settings" label="Payment details" />
                    </Tabs>
                    <Box sx={{ p: 2 }}>
                        {tab === 'accounts' && (
                            <>
                                <Stack direction="row" gap={1} flexWrap="wrap" mb={2}>
                                    {SHOW.map((s) => (
                                        <Chip key={s.key} clickable label={`${s.label}: ${base.filter(s.test).length}`} color={show === s.key ? 'primary' : 'default'} variant={show === s.key ? 'filled' : 'outlined'}
                                            onClick={() => { setShow(s.key); clearSelection(); }} />
                                    ))}
                                </Stack>
                                <Box display="flex" gap={1.5} flexWrap="wrap" alignItems="center" mb={1.5}>
                                    <TextField size="small" placeholder="Search learner, reference or parent" value={search} onChange={(e) => { setSearch(e.target.value); clearSelection(); }} sx={{ minWidth: 260 }}
                                        slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }} />
                                    <FormControl size="small" sx={{ minWidth: 120 }}>
                                        <InputLabel>Grade</InputLabel>
                                        <Select value={grade} label="Grade" onChange={(e) => { setGrade(e.target.value); clearSelection(); }}>
                                            <MenuItem value="">All grades</MenuItem>
                                            {grades.map((g) => <MenuItem key={g} value={g}>Grade {g}</MenuItem>)}
                                        </Select>
                                    </FormControl>
                                    <Box flex={1} />
                                    <Button variant="contained" startIcon={<NotificationsActive />} disabled={!targets.length} onClick={() => setRemindOpen(true)}>
                                        {selectedIds.length ? `Remind parents of ${selectedIds.length}` : 'Remind everyone shown who owes'}
                                    </Button>
                                    <Button variant="outlined" startIcon={<FileDownload />} onClick={download} disabled={!shown.length}>Download</Button>
                                </Box>
                                <Box sx={{ height: 600 }}>
                                    <DataGrid
                                        rows={shown}
                                        columns={columns}
                                        loading={loading}
                                        checkboxSelection
                                        disableRowSelectionOnClick
                                        rowSelectionModel={selection}
                                        onRowSelectionModelChange={setSelection}
                                        onRowClick={(p) => setOpenId(String(p.id))}
                                        density="compact"
                                        slots={{ toolbar: Tools }}
                                        showToolbar
                                        initialState={{
                                            sorting: { sortModel: [{ field: 'outstanding', sort: 'desc' }] },
                                            columns: { columnVisibilityModel: { d30: false, d60: false, d90: false, billedThisYear: false, paid: false, reference: false, parentPhones: false, lastReminder: false, discountPercent: false } },
                                            pagination: { paginationModel: { pageSize: 50 } },
                                        }}
                                        pageSizeOptions={[25, 50, 100]}
                                        localeText={{ noRowsLabel: accounts.length ? 'No learners match.' : 'No fees billed yet. Set the fee structure, then create invoices.' }}
                                        sx={{ '& .MuiDataGrid-row': { cursor: 'pointer' } }}
                                    />
                                </Box>
                                <Typography variant="caption" color="text.secondary" display="block" mt={1}>
                                    Click a learner to see their statement, record a payment or add a charge. Payments always cover the oldest unpaid fees first.
                                </Typography>
                            </>
                        )}

                        {tab === 'bill' && <BillingPanel onBilled={load} />}
                        {tab === 'structure' && <FeeStructure />}

                        {tab === 'months' && data && (
                            <Box>
                                <Typography variant="body2" color="text.secondary" mb={2}>Fees billed (by due date) and money received (by payment date), {new Date().getFullYear()}.</Typography>
                                <Stack spacing={1.5} sx={{ maxWidth: 720 }}>
                                    {data.months.map((m) => (
                                        <Box key={m.month} display="grid" gridTemplateColumns="48px 1fr 130px" gap={1.5} alignItems="center">
                                            <Typography variant="body2" fontWeight={700}>{MONTHS[m.month - 1]}</Typography>
                                            <Box>
                                                <Box sx={{ height: 8, borderRadius: 1, bgcolor: 'action.selected', width: `${(m.billed / maxMonth) * 100}%`, minWidth: m.billed ? 4 : 0 }} title={`Billed ${formatMoney(m.billed)}`} />
                                                <Box sx={{ height: 8, mt: 0.5, borderRadius: 1, bgcolor: 'primary.main', width: `${(m.collected / maxMonth) * 100}%`, minWidth: m.collected ? 4 : 0 }} title={`Received ${formatMoney(m.collected)}`} />
                                            </Box>
                                            <Box textAlign="right">
                                                <Typography variant="caption" display="block" color="text.secondary">Billed {formatMoney(m.billed, { whole: true })}</Typography>
                                                <Typography variant="caption" display="block" fontWeight={700}>Received {formatMoney(m.collected, { whole: true })}</Typography>
                                            </Box>
                                        </Box>
                                    ))}
                                </Stack>
                                <Typography variant="caption" color="text.secondary" display="block" mt={2}>Grey bar: billed. Coloured bar: received.</Typography>
                            </Box>
                        )}

                        {tab === 'settings' && (
                            <Box sx={{ maxWidth: 560 }}>
                                <Typography variant="body2" color="text.secondary" mb={2}>
                                    Parents see these on their statements and in reminders, with each learner&apos;s own payment reference.
                                </Typography>
                                <TextField fullWidth multiline minRows={4} label="Banking details" placeholder={'Bank: …\nAccount name: …\nAccount number: …\nBranch code: …'} value={settings.bankDetails} onChange={(e) => setSettings({ ...settings, bankDetails: e.target.value })} sx={{ mb: 2 }} />
                                <TextField fullWidth multiline minRows={2} label="Note on statements (optional)" placeholder="Fees are due by the 7th of each month. Please use the reference shown." value={settings.feeNote} onChange={(e) => setSettings({ ...settings, feeNote: e.target.value })} sx={{ mb: 2 }} />
                                <Button variant="contained" onClick={saveSettings} disabled={busy}>Save</Button>
                            </Box>
                        )}
                    </Box>
                </Paper>

                <FeeStatementDrawer learnerId={openId} onClose={() => setOpenId(null)} onChanged={load} />

                <Dialog open={remindOpen} onClose={() => !busy && setRemindOpen(false)} maxWidth="sm" fullWidth>
                    <DialogTitle>Send fee reminders</DialogTitle>
                    <DialogContent>
                        <Typography variant="body2" mb={1}>
                            Parents of <b>{targets.length}</b> learner{targets.length === 1 ? '' : 's'} get a message with what is outstanding, what is overdue and the payment reference. Learners who owe nothing are skipped.
                        </Typography>
                        {targetsWithoutParent > 0 && <Alert severity="warning" sx={{ mb: 1 }}>{targetsWithoutParent} of them have no parent linked, so they will be skipped.</Alert>}
                        <Typography variant="caption" color="text.secondary" display="block" mb={1}>
                            Messages appear in the parent&apos;s BrightCampus notifications. Email is sent too once the school&apos;s email sending is set up.
                        </Typography>
                        <TextField fullWidth multiline minRows={2} label="Add a note (optional)" placeholder="Please contact the office if you need a payment plan." value={note} onChange={(e) => setNote(e.target.value)} />
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setRemindOpen(false)} disabled={busy}>Cancel</Button>
                        <Button variant="contained" onClick={remind} disabled={busy}>Send reminders</Button>
                    </DialogActions>
                </Dialog>
            </Container>
        </PageTransition>
    );
}
