'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
    Alert,
    Box,
    Button,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Divider,
    Drawer,
    FormControl,
    IconButton,
    InputAdornment,
    InputLabel,
    Link as MuiLink,
    MenuItem,
    Paper,
    Select,
    Stack,
    Tab,
    Tabs,
    TextField,
    Typography,
} from '@mui/material';
import { Close, FileDownload, Search } from '@mui/icons-material';
import {
    DataGrid,
    GridColDef,
    GridToolbarColumnsButton,
    GridToolbarContainer,
    GridToolbarDensitySelector,
    type GridRowSelectionModel,
} from '@mui/x-data-grid';
import { useFeedback } from '@/app/components/ui/Feedback';
import { useExcelDownload } from '@/app/components/useExcelDownload';
import { formatDate, formatMoney } from '@/lib/format';
import type { LearnerOverviewRow } from '@/lib/learner-overview';
import OpenLoansWarning, { findOpenLoans } from '@/app/components/OpenLoansWarning';
import { useResetPassword } from '../../_components/useResetPassword';
import type { ClassOption } from '../../_components/types';

type Row = LearnerOverviewRow;
type Quick = 'all' | 'noClass' | 'noParent' | 'lowAttendance' | 'lowMarks' | 'owing';

const LOW_ATTENDANCE = 80;
const LOW_MARK = 50;
const NONE = '__none__';

const QUICK: { key: Quick; label: string; test: (r: Row) => boolean }[] = [
    { key: 'all', label: 'All learners', test: () => true },
    { key: 'noClass', label: 'Not in a class', test: (r) => !r.classId },
    { key: 'noParent', label: 'No parent linked', test: (r) => r.parents.length === 0 },
    { key: 'lowAttendance', label: `Attendance under ${LOW_ATTENDANCE}%`, test: (r) => r.attendanceRate !== null && r.attendanceRate < LOW_ATTENDANCE },
    { key: 'lowMarks', label: `Average under ${LOW_MARK}%`, test: (r) => r.averageMark !== null && r.averageMark < LOW_MARK },
    { key: 'owing', label: 'Owe school fees', test: (r) => r.feesOwed > 0 },
];

const gradeOrder = (g: string) => (g === 'R' ? 0 : Number(g) || 99);
const pct = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('en-ZA', { maximumFractionDigits: 1 })}%`);
const fullName = (r: Row) => `${r.firstName} ${r.lastName}`;
const asPerson = (r: Row) => ({ id: r.userId, firstName: r.firstName, lastName: r.lastName, role: 'LEARNER', isActive: r.isActive });
const mean = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x !== null);
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null;
};

function errorText(msg: string) {
    try {
        const parsed = JSON.parse(msg);
        if (parsed?.error) return parsed.error;
    } catch {
        /* plain text */
    }
    return msg;
}

function RateChip({ value, low }: { value: number | null; low: number }) {
    if (value === null) return <Typography variant="body2" color="text.secondary">—</Typography>;
    const color = value < low ? 'error' : value < low + 10 ? 'warning' : 'success';
    return <Chip size="small" variant="outlined" color={color} label={pct(value)} />;
}

function GridTools() {
    return (
        <GridToolbarContainer>
            <GridToolbarColumnsButton />
            <GridToolbarDensitySelector />
        </GridToolbarContainer>
    );
}

export default function PrincipalLearnersPage() {
    const { toast, confirm } = useFeedback();
    const excel = useExcelDownload();
    const { canReset, resetPassword, resetting, resetDialog } = useResetPassword();
    const [rows, setRows] = useState<Row[]>([]);
    const [classes, setClasses] = useState<ClassOption[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [view, setView] = useState<'learners' | 'classes'>('learners');

    // Quick search and the Data hub link here with ?q=name or ?show=noParent.
    const params = useSearchParams();
    const [search, setSearch] = useState(params.get('q') ?? '');
    const [grade, setGrade] = useState('');
    const [classId, setClassId] = useState('');
    const [gender, setGender] = useState('');
    const [status, setStatus] = useState<'active' | 'inactive' | 'all'>('active');
    const [quick, setQuick] = useState<Quick>(QUICK.find((x) => x.key === params.get('show'))?.key ?? 'all');

    const [selection, setSelection] = useState<GridRowSelectionModel>({ type: 'include', ids: new Set() });
    const [moveOpen, setMoveOpen] = useState(false);
    const [moveTo, setMoveTo] = useState('');
    const [busy, setBusy] = useState(false);
    const [actionError, setActionError] = useState('');
    const [openRow, setOpenRow] = useState<Row | null>(null);

    const load = useCallback(() => {
        setLoading(true);
        setLoadError('');
        fetch('/api/principal/learners')
            .then(async (r) => {
                if (!r.ok) throw new Error(errorText(await r.text()) || 'Could not load the learners');
                return r.json();
            })
            .then((data) => setRows(Array.isArray(data) ? data : []))
            .catch((e) => setLoadError(e instanceof Error ? e.message : 'Could not load the learners'))
            .finally(() => setLoading(false));
    }, []);

    useEffect(() => {
        load();
        fetch('/api/classes')
            .then((r) => r.json())
            .then((data) => setClasses(Array.isArray(data) ? data.map((c) => ({ id: c.id, name: c.name, grade: String(c.grade) })) : []))
            .catch(() => setClasses([]));
    }, [load]);

    const grades = useMemo(
        () => [...new Set([...rows.map((r) => r.grade), ...classes.map((c) => c.grade)])].sort((a, b) => gradeOrder(a) - gradeOrder(b)),
        [rows, classes]
    );
    const classChoices = useMemo(
        () => classes.filter((c) => !grade || c.grade === grade).sort((a, b) => gradeOrder(a.grade) - gradeOrder(b.grade) || a.name.localeCompare(b.name)),
        [classes, grade]
    );

    // Everything except the quick filter, so the counts on the quick-filter chips match the other filters.
    const baseRows = useMemo(() => {
        const q = search.trim().toLowerCase();
        return rows.filter((r) => {
            if (status === 'active' && !r.isActive) return false;
            if (status === 'inactive' && r.isActive) return false;
            if (grade && r.grade !== grade) return false;
            if (classId === NONE ? !!r.classId : classId && r.classId !== classId) return false;
            if (gender && r.gender !== gender) return false;
            if (q) {
                const hay = [r.firstName, r.lastName, fullName(r), r.idNumber ?? '', r.className ?? '', ...r.parents.flatMap((p) => [p.name, p.phone, p.email])]
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [rows, search, status, grade, classId, gender]);

    const quickTest = QUICK.find((x) => x.key === quick)!.test;
    const shown = useMemo(() => baseRows.filter(quickTest), [baseRows, quickTest]);

    const selectedIds = useMemo(() => {
        if (selection.type === 'include') return shown.filter((r) => selection.ids.has(r.id)).map((r) => r.id);
        return shown.filter((r) => !selection.ids.has(r.id)).map((r) => r.id);
    }, [selection, shown]);

    const clearSelection = () => setSelection({ type: 'include', ids: new Set() });
    const filtersOn = !!(search || grade || classId || gender || status !== 'active' || quick !== 'all');
    const resetFilters = () => {
        setSearch('');
        setGrade('');
        setClassId('');
        setGender('');
        setStatus('active');
        setQuick('all');
        clearSelection();
    };

    const runBulk = async (body: Record<string, unknown>, done: string) => {
        setBusy(true);
        setActionError('');
        try {
            const res = await fetch('/api/principal/learners', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ learnerIds: body.learnerIds ?? selectedIds, ...body }),
            });
            if (!res.ok) throw new Error(errorText(await res.text()) || 'Could not save the change');
            toast(done);
            clearSelection();
            setMoveOpen(false);
            setOpenRow(null);
            load();
            return true;
        } catch (e) {
            setActionError(e instanceof Error ? e.message : 'Could not save the change');
            return false;
        } finally {
            setBusy(false);
        }
    };

    const n = selectedIds.length;
    const plural = (k: number) => `${k} learner${k === 1 ? '' : 's'}`;

    const setActive = async (ids: string[], active: boolean) => {
        if (!active) {
            const openLoans = await findOpenLoans(ids);
            const ok = await confirm({
                title: `Deactivate ${plural(ids.length)}?`,
                message: (
                    <>
                        <DialogContentText>They will not be able to sign in, and they leave class lists and registers. Their marks and records are kept, and you can switch them back on later.</DialogContentText>
                        <OpenLoansWarning loans={openLoans} />
                    </>
                ),
                confirmLabel: 'Deactivate',
                danger: true,
            });
            if (!ok) return;
        }
        await runBulk({ learnerIds: ids, action: active ? 'activate' : 'deactivate' }, `${plural(ids.length)} ${active ? 'switched on' : 'deactivated'}`);
    };

    const download = async (list: Row[], label: string) => {
        if (list.length === 0) {
            toast('No learners to download', { severity: 'warning' });
            return;
        }
        try {
            await excel({
                fileName: `Learners ${label}`,
                sheets: [
                    {
                        name: 'Learners',
                        title: `Learners: ${label}`,
                        columns: [
                            { header: 'Last name' },
                            { header: 'First name' },
                            { header: 'ID number', type: 'text' },
                            { header: 'Date of birth', type: 'date' },
                            { header: 'Age', type: 'number' },
                            { header: 'Gender' },
                            { header: 'Grade', type: 'text' },
                            { header: 'Class' },
                            { header: 'Parents' },
                            { header: 'Parent phone numbers', type: 'text' },
                            { header: 'Parent emails' },
                            { header: 'Attendance this year (%)', type: 'number' },
                            { header: 'Absent, last 30 days', type: 'number' },
                            { header: 'Average mark this year (%)', type: 'number' },
                            { header: 'Merits', type: 'number' },
                            { header: 'Demerits', type: 'number' },
                            { header: 'Fees owed (R)', type: 'number' },
                            { header: 'Enrolled', type: 'date' },
                            { header: 'Status' },
                        ],
                        rows: list.map((r) => [
                            r.lastName,
                            r.firstName,
                            r.idNumber ?? '',
                            r.birthDate ? new Date(r.birthDate) : null,
                            r.age,
                            r.gender ?? '',
                            r.grade,
                            r.className ?? 'Not in a class',
                            r.parents.map((p) => p.name).join('; '),
                            r.parents.map((p) => p.phone).filter(Boolean).join('; '),
                            r.parents.map((p) => p.email).filter(Boolean).join('; '),
                            r.attendanceRate,
                            r.absentLast30,
                            r.averageMark,
                            r.merits,
                            r.demerits,
                            r.feesOwed || null,
                            new Date(r.enrolled),
                            r.isActive ? 'Active' : 'Deactivated',
                        ]),
                    },
                ],
            });
        } catch {
            toast('Could not prepare the download', { severity: 'error' });
        }
    };

    const describeFilters = () => {
        const parts: string[] = [];
        if (quick !== 'all') parts.push(QUICK.find((x) => x.key === quick)!.label);
        if (grade) parts.push(`Grade ${grade}`);
        if (classId === NONE) parts.push('not in a class');
        else if (classId) parts.push(classes.find((c) => c.id === classId)?.name ?? 'class');
        if (gender) parts.push(gender);
        if (status === 'inactive') parts.push('deactivated');
        if (search.trim()) parts.push(`"${search.trim()}"`);
        return parts.length ? parts.join(', ') : 'everyone';
    };

    // One line per class, for the "By class" view.
    const classSummary = useMemo(() => {
        const groups = new Map<string, Row[]>();
        for (const r of baseRows) {
            const key = r.classId ?? `${NONE}${r.grade}`;
            groups.set(key, [...(groups.get(key) ?? []), r]);
        }
        return [...groups.entries()]
            .map(([key, list]) => ({
                id: key,
                className: list[0].className ?? `Grade ${list[0].grade}: not in a class`,
                grade: list[0].grade,
                learners: list.length,
                boys: list.filter((r) => r.gender === 'Male').length,
                girls: list.filter((r) => r.gender === 'Female').length,
                attendance: mean(list.map((r) => r.attendanceRate)),
                average: mean(list.map((r) => r.averageMark)),
                lowAttendance: list.filter((r) => r.attendanceRate !== null && r.attendanceRate < LOW_ATTENDANCE).length,
                lowMarks: list.filter((r) => r.averageMark !== null && r.averageMark < LOW_MARK).length,
                noParent: list.filter((r) => r.parents.length === 0).length,
                feesOwed: Math.round(list.reduce((s, r) => s + r.feesOwed, 0) * 100) / 100,
            }))
            .sort((a, b) => gradeOrder(a.grade) - gradeOrder(b.grade) || a.className.localeCompare(b.className));
    }, [baseRows]);

    const columns: GridColDef<Row>[] = [
        { field: 'lastName', headerName: 'Last name', flex: 1, minWidth: 120 },
        { field: 'firstName', headerName: 'First name', flex: 1, minWidth: 120 },
        { field: 'grade', headerName: 'Grade', width: 80, sortComparator: (a, b) => gradeOrder(String(a)) - gradeOrder(String(b)) },
        {
            field: 'className',
            headerName: 'Class',
            width: 110,
            renderCell: (p) => p.row.className ?? <Typography variant="body2" color="warning.main">None</Typography>,
        },
        { field: 'gender', headerName: 'Gender', width: 90, valueGetter: (v) => v ?? '—' },
        { field: 'age', headerName: 'Age', width: 70, type: 'number' },
        { field: 'idNumber', headerName: 'ID number', width: 140 },
        {
            field: 'parents',
            headerName: 'Parents',
            flex: 1.3,
            minWidth: 150,
            sortComparator: (a, b) => String(a).localeCompare(String(b)),
            valueGetter: (_v, row) => row.parents.map((p) => p.name).join(', '),
            renderCell: (p) => p.row.parents.length
                ? p.value
                : <Typography variant="body2" color="warning.main">None linked</Typography>,
        },
        {
            field: 'parentPhone',
            headerName: 'Parent phone',
            width: 140,
            valueGetter: (_v, row) => row.parents.map((p) => p.phone).filter(Boolean).join(', '),
        },
        {
            field: 'attendanceRate',
            headerName: 'Attendance',
            width: 110,
            type: 'number',
            renderCell: (p) => <RateChip value={p.row.attendanceRate} low={LOW_ATTENDANCE} />,
        },
        { field: 'absentLast30', headerName: 'Absent (30 days)', width: 130, type: 'number' },
        {
            field: 'averageMark',
            headerName: 'Average mark',
            width: 120,
            type: 'number',
            renderCell: (p) => <RateChip value={p.row.averageMark} low={LOW_MARK} />,
        },
        { field: 'merits', headerName: 'Merits', width: 80, type: 'number' },
        { field: 'demerits', headerName: 'Demerits', width: 90, type: 'number' },
        {
            field: 'feesOwed',
            headerName: 'Fees owed',
            width: 110,
            type: 'number',
            renderCell: (p) => (p.row.feesOwed > 0 ? formatMoney(p.row.feesOwed) : '—'),
        },
        { field: 'enrolled', headerName: 'Enrolled', width: 110, valueFormatter: (v) => formatDate(v as string) },
        {
            field: 'isActive',
            headerName: 'Status',
            width: 110,
            renderCell: (p) => <Chip size="small" label={p.row.isActive ? 'Active' : 'Deactivated'} color={p.row.isActive ? 'default' : 'warning'} variant="outlined" />,
        },
    ];

    const summaryColumns: GridColDef<(typeof classSummary)[number]>[] = [
        { field: 'className', headerName: 'Class', flex: 1, minWidth: 140 },
        { field: 'grade', headerName: 'Grade', width: 80, sortComparator: (a, b) => gradeOrder(String(a)) - gradeOrder(String(b)) },
        { field: 'learners', headerName: 'Learners', width: 90, type: 'number' },
        { field: 'boys', headerName: 'Boys', width: 70, type: 'number' },
        { field: 'girls', headerName: 'Girls', width: 70, type: 'number' },
        { field: 'attendance', headerName: 'Attendance', width: 110, type: 'number', renderCell: (p) => <RateChip value={p.row.attendance} low={LOW_ATTENDANCE} /> },
        { field: 'average', headerName: 'Average mark', width: 120, type: 'number', renderCell: (p) => <RateChip value={p.row.average} low={LOW_MARK} /> },
        { field: 'lowAttendance', headerName: `Under ${LOW_ATTENDANCE}% attendance`, width: 170, type: 'number' },
        { field: 'lowMarks', headerName: `Under ${LOW_MARK}% average`, width: 150, type: 'number' },
        { field: 'noParent', headerName: 'No parent linked', width: 140, type: 'number' },
        { field: 'feesOwed', headerName: 'Fees owed', width: 120, type: 'number', renderCell: (p) => (p.row.feesOwed > 0 ? formatMoney(p.row.feesOwed) : '—') },
    ];

    const downloadSummary = async () => {
        try {
            await excel({
                fileName: 'Learners by class',
                sheets: [
                    {
                        name: 'By class',
                        title: 'Learners by class',
                        columns: [
                            { header: 'Class' },
                            { header: 'Grade', type: 'text' },
                            { header: 'Learners', type: 'number' },
                            { header: 'Boys', type: 'number' },
                            { header: 'Girls', type: 'number' },
                            { header: 'Attendance (%)', type: 'number' },
                            { header: 'Average mark (%)', type: 'number' },
                            { header: `Under ${LOW_ATTENDANCE}% attendance`, type: 'number' },
                            { header: `Under ${LOW_MARK}% average`, type: 'number' },
                            { header: 'No parent linked', type: 'number' },
                            { header: 'Fees owed (R)', type: 'number' },
                        ],
                        rows: classSummary.map((c) => [
                            c.className, c.grade, c.learners, c.boys, c.girls, c.attendance, c.average, c.lowAttendance, c.lowMarks, c.noParent, c.feesOwed || null,
                        ]),
                    },
                ],
            });
        } catch {
            toast('Could not prepare the download', { severity: 'error' });
        }
    };

    return (
        <Box>
            <Box display="flex" justifyContent="space-between" alignItems="flex-start" flexWrap="wrap" gap={1} mb={2}>
                <Box>
                    <Typography variant="h6">Learners</Typography>
                    <Typography variant="body2" color="text.secondary">
                        Sort and filter your learners, see who needs attention, and move or deactivate several at once. Figures are for this year; the average mark is a plain average of every mark, so it can differ a little from the weighted mark on the report card. Click a learner for their details.
                    </Typography>
                </Box>
                <Button
                    variant="outlined"
                    startIcon={<FileDownload />}
                    onClick={() => (view === 'classes' ? downloadSummary() : download(shown, describeFilters()))}
                    disabled={loading}
                >
                    {view === 'classes' ? 'Download by class' : `Download ${shown.length === rows.length ? 'all' : `these ${shown.length}`}`}
                </Button>
            </Box>

            {loadError && <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" size="small" onClick={load}>Try again</Button>}>{loadError}</Alert>}

            <Stack direction="row" gap={1} flexWrap="wrap" mb={2}>
                {QUICK.map((x) => {
                    const count = baseRows.filter(x.test).length;
                    const attention = x.key !== 'all' && count > 0;
                    return (
                        <Chip
                            key={x.key}
                            label={`${x.label}: ${count}`}
                            clickable
                            onClick={() => { setQuick(x.key); clearSelection(); setView('learners'); }}
                            color={quick === x.key ? 'primary' : attention ? 'warning' : 'default'}
                            variant={quick === x.key ? 'filled' : 'outlined'}
                        />
                    );
                })}
            </Stack>

            <Box display="flex" gap={1.5} flexWrap="wrap" mb={2} alignItems="center">
                <TextField
                    size="small"
                    placeholder="Search name, ID, class or parent"
                    value={search}
                    onChange={(e) => { setSearch(e.target.value); clearSelection(); }}
                    sx={{ minWidth: 260, flex: '1 1 260px', maxWidth: 380 }}
                    slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }}
                />
                <FormControl size="small" sx={{ minWidth: 120 }}>
                    <InputLabel>Grade</InputLabel>
                    <Select value={grade} label="Grade" onChange={(e) => { setGrade(e.target.value); setClassId(''); clearSelection(); }}>
                        <MenuItem value="">All grades</MenuItem>
                        {grades.map((g) => <MenuItem key={g} value={g}>Grade {g}</MenuItem>)}
                    </Select>
                </FormControl>
                <FormControl size="small" sx={{ minWidth: 140 }}>
                    <InputLabel>Class</InputLabel>
                    <Select value={classId} label="Class" onChange={(e) => { setClassId(e.target.value); clearSelection(); }}>
                        <MenuItem value="">All classes</MenuItem>
                        <MenuItem value={NONE}>Not in a class</MenuItem>
                        {classChoices.map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
                    </Select>
                </FormControl>
                <FormControl size="small" sx={{ minWidth: 120 }}>
                    <InputLabel>Gender</InputLabel>
                    <Select value={gender} label="Gender" onChange={(e) => { setGender(e.target.value); clearSelection(); }}>
                        <MenuItem value="">Any</MenuItem>
                        <MenuItem value="Female">Female</MenuItem>
                        <MenuItem value="Male">Male</MenuItem>
                    </Select>
                </FormControl>
                <FormControl size="small" sx={{ minWidth: 140 }}>
                    <InputLabel>Status</InputLabel>
                    <Select value={status} label="Status" onChange={(e) => { setStatus(e.target.value as typeof status); clearSelection(); }}>
                        <MenuItem value="active">Active</MenuItem>
                        <MenuItem value="inactive">Deactivated</MenuItem>
                        <MenuItem value="all">Everyone</MenuItem>
                    </Select>
                </FormControl>
                {filtersOn && <Button size="small" onClick={resetFilters}>Clear filters</Button>}
            </Box>

            <Tabs value={view} onChange={(_e, v) => setView(v)} sx={{ mb: 1 }}>
                <Tab value="learners" label={`Learners (${shown.length})`} />
                <Tab value="classes" label="By class" />
            </Tabs>

            {view === 'learners' ? (
                <>
                    {n > 0 && (
                        <Paper variant="outlined" sx={{ p: 1.5, mb: 1.5, display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                            <Typography variant="body2" sx={{ fontWeight: 600, mr: 1 }}>{plural(n)} selected</Typography>
                            <Button size="small" variant="contained" onClick={() => { setMoveTo(''); setActionError(''); setMoveOpen(true); }}>Move to class</Button>
                            <Button size="small" variant="outlined" startIcon={<FileDownload />} onClick={() => download(rows.filter((r) => selectedIds.includes(r.id)), `${n} selected`)}>Download</Button>
                            <Button size="small" variant="outlined" onClick={() => setActive(selectedIds, true)} disabled={busy}>Switch on</Button>
                            <Button size="small" variant="outlined" color="error" onClick={() => setActive(selectedIds, false)} disabled={busy}>Deactivate</Button>
                            <Button size="small" onClick={clearSelection}>Clear</Button>
                        </Paper>
                    )}
                    {actionError && !moveOpen && !openRow && <Alert severity="error" sx={{ mb: 1.5 }}>{actionError}</Alert>}
                    <Box sx={{ height: 600, width: '100%' }}>
                        <DataGrid
                            rows={shown}
                            columns={columns}
                            loading={loading}
                            checkboxSelection
                            disableRowSelectionOnClick
                            rowSelectionModel={selection}
                            onRowSelectionModelChange={setSelection}
                            onRowClick={(p) => { setActionError(''); setOpenRow(p.row); }}
                            initialState={{
                                columns: { columnVisibilityModel: { idNumber: false, parentPhone: false, enrolled: false, merits: false, demerits: false } },
                                sorting: { sortModel: [{ field: 'lastName', sort: 'asc' }] },
                                pagination: { paginationModel: { pageSize: 50 } },
                            }}
                            pageSizeOptions={[25, 50, 100]}
                            slots={{ toolbar: GridTools }}
                            showToolbar
                            localeText={{
                                noRowsLabel: rows.length ? 'No learners match these filters.' : 'No learners yet. Use Import to add them from a spreadsheet.',
                            }}
                            sx={{ '& .MuiDataGrid-row': { cursor: 'pointer' } }}
                        />
                    </Box>
                </>
            ) : (
                <Box sx={{ height: 600, width: '100%' }}>
                    <DataGrid
                        rows={classSummary}
                        columns={summaryColumns}
                        loading={loading}
                        disableRowSelectionOnClick
                        onRowClick={(p) => {
                            const id = String(p.id);
                            if (id.startsWith(NONE)) {
                                setClassId(NONE);
                                setGrade(id.slice(NONE.length));
                            } else {
                                setClassId(id);
                                setGrade('');
                            }
                            setQuick('all');
                            clearSelection();
                            setView('learners');
                        }}
                        hideFooter={classSummary.length <= 100}
                        localeText={{ noRowsLabel: 'No learners match these filters.' }}
                        sx={{ '& .MuiDataGrid-row': { cursor: 'pointer' } }}
                    />
                </Box>
            )}

            <Dialog open={moveOpen} onClose={() => setMoveOpen(false)} maxWidth="xs" fullWidth>
                <DialogTitle>Move {plural(n)}</DialogTitle>
                <DialogContent>
                    {actionError && <Alert severity="error" sx={{ mb: 2 }}>{actionError}</Alert>}
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                        They join the new class&apos;s register and subjects from now on. Their grade changes to the class&apos;s grade. Past marks and attendance stay with them.
                    </Typography>
                    <FormControl fullWidth>
                        <InputLabel>New class</InputLabel>
                        <Select value={moveTo} label="New class" onChange={(e) => setMoveTo(e.target.value)}>
                            {[...classes].sort((a, b) => gradeOrder(a.grade) - gradeOrder(b.grade) || a.name.localeCompare(b.name)).map((c) => (
                                <MenuItem key={c.id} value={c.id}>{c.name} (Grade {c.grade})</MenuItem>
                            ))}
                            <MenuItem value={NONE}><em>Take out of their class</em></MenuItem>
                        </Select>
                    </FormControl>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setMoveOpen(false)}>Cancel</Button>
                    <Button
                        variant="contained"
                        disabled={!moveTo || busy}
                        onClick={() => {
                            const target = classes.find((c) => c.id === moveTo);
                            runBulk(
                                { action: 'move', classId: moveTo === NONE ? null : moveTo },
                                target ? `${plural(n)} moved to ${target.name}` : `${plural(n)} taken out of their class`
                            );
                        }}
                    >
                        Move
                    </Button>
                </DialogActions>
            </Dialog>

            <Drawer anchor="right" open={!!openRow} onClose={() => setOpenRow(null)} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 420 } } } }}>
                {openRow && (
                    <LearnerDetails
                        row={openRow}
                        classes={classes}
                        busy={busy}
                        error={actionError}
                        onClose={() => setOpenRow(null)}
                        onMove={(id) => runBulk({ learnerIds: [openRow.id], action: 'move', classId: id }, `${fullName(openRow)} moved`)}
                        onActive={(active) => setActive([openRow.id], active)}
                        resetting={resetting}
                        onResetPassword={canReset(asPerson(openRow)) ? () => resetPassword(asPerson(openRow)) : undefined}
                    />
                )}
            </Drawer>
            {resetDialog}
        </Box>
    );
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <Box display="flex" justifyContent="space-between" gap={2} py={0.75}>
            <Typography variant="body2" color="text.secondary">{label}</Typography>
            <Typography variant="body2" component="div" sx={{ textAlign: 'right', fontWeight: 500 }}>{value}</Typography>
        </Box>
    );
}

function LearnerDetails({
    row, classes, busy, error, onClose, onMove, onActive, resetting, onResetPassword,
}: {
    row: Row;
    classes: ClassOption[];
    busy: boolean;
    error: string;
    onClose: () => void;
    onMove: (classId: string | null) => void;
    onActive: (active: boolean) => void;
    resetting: boolean;
    onResetPassword?: () => void;
}) {
    const [moveTo, setMoveTo] = useState(row.classId ?? '');
    const sameGrade = classes.filter((c) => c.grade === row.grade);
    const others = classes.filter((c) => c.grade !== row.grade).sort((a, b) => gradeOrder(a.grade) - gradeOrder(b.grade) || a.name.localeCompare(b.name));

    return (
        <Box sx={{ p: 3 }}>
            <Box display="flex" justifyContent="space-between" alignItems="flex-start" mb={1}>
                <Box>
                    <Typography variant="h6">{fullName(row)}</Typography>
                    <Typography variant="body2" color="text.secondary">
                        Grade {row.grade}{row.className ? ` · ${row.className}` : ' · not in a class'}
                    </Typography>
                </Box>
                <IconButton onClick={onClose} aria-label="Close"><Close /></IconButton>
            </Box>
            {!row.isActive && <Alert severity="warning" sx={{ mb: 2 }}>This learner is deactivated and cannot sign in.</Alert>}
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

            <Typography variant="overline" color="text.secondary">This year</Typography>
            <Fact label="Attendance" value={row.attendanceRate === null ? 'No register taken yet' : `${pct(row.attendanceRate)} of ${row.daysMarked} days`} />
            <Fact label="Absent in the last 30 days" value={row.absentLast30} />
            <Fact label="Average mark" value={row.averageMark === null ? 'No marks yet' : `${pct(row.averageMark)} over ${row.marksCount} assessment${row.marksCount === 1 ? '' : 's'}`} />
            <Fact label="Merits / demerits" value={`${row.merits} / ${row.demerits}`} />
            <Fact label="Fees owed" value={row.feesOwed > 0 ? formatMoney(row.feesOwed) : 'Nothing owed'} />

            <Divider sx={{ my: 2 }} />
            <Typography variant="overline" color="text.secondary">Details</Typography>
            <Fact label="ID number" value={row.idNumber || '—'} />
            <Fact label="Date of birth" value={row.birthDate ? `${formatDate(row.birthDate)}${row.age !== null ? ` (${row.age})` : ''}` : '—'} />
            <Fact label="Gender" value={row.gender ?? '—'} />
            <Fact label="Enrolled" value={formatDate(row.enrolled)} />

            <Divider sx={{ my: 2 }} />
            <Typography variant="overline" color="text.secondary">Parents</Typography>
            {row.parents.length === 0 ? (
                <Typography variant="body2" color="warning.main" sx={{ py: 0.75 }}>
                    No parent linked. Link one on the People &amp; accounts page with the parent&apos;s Children button.
                </Typography>
            ) : (
                row.parents.map((p, i) => (
                    <Box key={i} sx={{ py: 0.75 }}>
                        <Typography variant="body2" sx={{ fontWeight: 500 }}>{p.name}</Typography>
                        <Typography variant="body2" color="text.secondary">
                            {p.phone ? <MuiLink href={`tel:${p.phone.replace(/\s/g, '')}`}>{p.phone}</MuiLink> : 'No phone'}
                            {' · '}
                            {p.email ? <MuiLink href={`mailto:${p.email}`}>{p.email}</MuiLink> : 'No email'}
                        </Typography>
                    </Box>
                ))
            )}

            <Divider sx={{ my: 2 }} />
            <Typography variant="overline" color="text.secondary">Class</Typography>
            <Box display="flex" gap={1} mt={1}>
                <FormControl size="small" fullWidth>
                    <InputLabel>Class</InputLabel>
                    <Select value={moveTo} label="Class" onChange={(e) => setMoveTo(e.target.value)}>
                        {sameGrade.map((c) => <MenuItem key={c.id} value={c.id}>{c.name} (Grade {c.grade})</MenuItem>)}
                        {others.map((c) => <MenuItem key={c.id} value={c.id}>{c.name} (Grade {c.grade})</MenuItem>)}
                    </Select>
                </FormControl>
                <Button variant="contained" disabled={busy || !moveTo || moveTo === row.classId} onClick={() => onMove(moveTo)}>Move</Button>
            </Box>

            <Box mt={3} display="flex" gap={1} flexWrap="wrap">
                {onResetPassword && (
                    <Button variant="outlined" disabled={busy || resetting} onClick={onResetPassword}>Reset password</Button>
                )}
                {row.isActive ? (
                    <Button color="error" variant="outlined" disabled={busy} onClick={() => onActive(false)}>Deactivate learner</Button>
                ) : (
                    <Button variant="outlined" disabled={busy} onClick={() => onActive(true)}>Switch learner back on</Button>
                )}
            </Box>
        </Box>
    );
}
