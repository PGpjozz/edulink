'use client';

import { useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Box,
    Chip,
    Container,
    FormControl,
    IconButton,
    InputAdornment,
    InputLabel,
    LinearProgress,
    MenuItem,
    Paper,
    Select,
    Stack,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
    Typography,
} from '@mui/material';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { EmojiEvents, Message, Search, TrendingUp, WarningAmber } from '@mui/icons-material';
import Link from 'next/link';
import PageHeader from '@/app/components/ui/PageHeader';
import StatCard from '@/app/components/ui/StatCard';
import type { PerformanceReport } from '@/lib/performance';

type Row = PerformanceReport['learners'][number];

const markColor = (v: number | null) => (v == null ? 'text.disabled' : v >= 50 ? 'success.dark' : v >= 40 ? 'warning.dark' : 'error.dark');

/** The learners a teacher teaches (an HOD: their department too), with how each is doing. */
export default function MyLearnersPage() {
    const [term, setTerm] = useState('year');
    const [classId, setClassId] = useState('');
    const [subjectId, setSubjectId] = useState('');
    const [q, setQ] = useState(() => (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('q') ?? '' : ''));
    const [data, setData] = useState<PerformanceReport | null>(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let alive = true;
        const qs = new URLSearchParams({ term });
        if (classId) qs.set('classId', classId);
        if (subjectId) qs.set('subjectId', subjectId);
        setLoading(true);
        fetch(`/api/analytics/performance?${qs}`)
            .then(async (r) => {
                const d = await r.json();
                if (!r.ok) throw new Error(d.error || 'Could not load your learners');
                return d;
            })
            .then((d) => { if (alive) { setData(d); setError(''); } })
            .catch((e) => alive && setError(e.message))
            .finally(() => alive && setLoading(false));
        return () => { alive = false; };
    }, [term, classId, subjectId]);

    const rows = useMemo(() => {
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        return (data?.learners ?? []).filter((r) => words.every((w) => `${r.name} ${r.className}`.toLowerCase().includes(w)));
    }, [data, q]);

    const columns: GridColDef<Row>[] = [
        { field: 'rank', headerName: '#', width: 60, type: 'number', valueFormatter: (v: number) => (v ? v : '—') },
        { field: 'name', headerName: 'Learner', flex: 1, minWidth: 170 },
        { field: 'className', headerName: 'Class', width: 80 },
        {
            field: 'average', headerName: 'Average', width: 100, type: 'number',
            renderCell: (p) => <Typography variant="body2" fontWeight={800} sx={{ color: markColor(p.value as number | null), lineHeight: 'inherit' }}>{p.value == null ? '—' : `${p.value}%`}</Typography>,
        },
        {
            field: 'change', headerName: 'vs last term', width: 110, type: 'number',
            renderCell: (p) => p.value == null ? '—' : <Typography variant="body2" sx={{ color: (p.value as number) >= 0 ? 'success.dark' : 'error.dark', lineHeight: 'inherit' }}>{(p.value as number) > 0 ? '+' : ''}{p.value as number}</Typography>,
        },
        { field: 'best', headerName: 'Best subject', flex: 1, minWidth: 150 },
        { field: 'weakest', headerName: 'Weakest subject', flex: 1, minWidth: 150 },
        { field: 'below40', headerName: 'Below 40%', width: 95, type: 'number' },
        { field: 'attendance', headerName: 'Attendance', width: 105, type: 'number', valueFormatter: (v: number | null) => (v == null ? '—' : `${v}%`) },
        {
            field: 'actions', headerName: '', width: 60, sortable: false, filterable: false,
            renderCell: (p) => p.row.userId ? (
                <Tooltip title="Message learner"><IconButton size="small" component={Link} href={`/dashboard/messages?to=${p.row.userId}`}><Message fontSize="small" /></IconButton></Tooltip>
            ) : null,
        },
    ];

    const k = data?.kpis;
    const top = data?.topLearners.slice(0, 5) ?? [];
    const improved = data?.mostImproved.slice(0, 5) ?? [];

    return (
        <Container maxWidth="xl" sx={{ mb: 6 }}>
            <PageHeader
                title="My learners"
                subtitle={data?.scope.label ?? 'The learners you teach, how they are doing and who needs help.'}
            />

            <Stack direction={{ xs: 'column', md: 'row' }} gap={2} mb={2} alignItems={{ md: 'center' }}>
                <ToggleButtonGroup size="small" exclusive value={term} onChange={(_, v) => v && setTerm(v)}>
                    {['1', '2', '3', '4'].map((t) => <ToggleButton key={t} value={t}>Term {t}</ToggleButton>)}
                    <ToggleButton value="year">Year</ToggleButton>
                </ToggleButtonGroup>
                <FormControl size="small" sx={{ minWidth: 160 }}>
                    <InputLabel>Class</InputLabel>
                    <Select label="Class" value={classId} onChange={(e) => setClassId(e.target.value)}>
                        <MenuItem value="">All my classes</MenuItem>
                        {data?.options.classes.map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
                    </Select>
                </FormControl>
                <FormControl size="small" sx={{ minWidth: 200 }}>
                    <InputLabel>Subject</InputLabel>
                    <Select label="Subject" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
                        <MenuItem value="">All my subjects</MenuItem>
                        {data?.options.subjects.map((s) => <MenuItem key={s.id} value={s.id}>{s.name} (Gr {s.grade})</MenuItem>)}
                    </Select>
                </FormControl>
                <TextField
                    size="small"
                    placeholder="Search learners"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }}
                />
            </Stack>

            {loading && <LinearProgress sx={{ mb: 2, borderRadius: 1 }} />}
            {error && <Alert severity="info" sx={{ mb: 2 }}>{error}</Alert>}

            {data && (
                <>
                    <Box display="grid" gridTemplateColumns={{ xs: '1fr 1fr', md: 'repeat(4, 1fr)' }} gap={2} mb={2}>
                        <StatCard label="Learners" value={String(k?.learners ?? 0)} />
                        <StatCard label="Average" value={k?.average != null ? `${k.average}%` : '—'} />
                        <StatCard label="On 50% or more" value={k?.passRate != null ? `${k.passRate}%` : '—'} />
                        <StatCard label="Need support" value={String(k?.learnersNeedingSupport ?? 0)} variant={k?.learnersNeedingSupport ? 'warning' : 'default'} />
                    </Box>

                    <Box display="grid" gridTemplateColumns={{ xs: '1fr', md: 'repeat(3, 1fr)' }} gap={2} mb={2}>
                        <MiniList icon={<EmojiEvents color="warning" />} title="Top performers" rows={top.map((r) => [r.name, r.className, r.average != null ? `${r.average}%` : '—'])} />
                        <MiniList icon={<TrendingUp color="success" />} title="Most improved" rows={improved.map((r) => [r.name, r.className, `+${r.change}`])} empty="No rises since last term." />
                        <MiniList icon={<WarningAmber color="error" />} title="Need support" rows={data.support.slice(0, 5).map((r) => [r.name, r.lowSubjects, r.average != null ? `${r.average}%` : '—'])} empty="Nobody below 40%." />
                    </Box>

                    <Paper variant="outlined" sx={{ height: 600, borderRadius: 2 }}>
                        <DataGrid
                            rows={rows}
                            columns={columns}
                            density="compact"
                            disableRowSelectionOnClick
                            sx={{ border: 0 }}
                            localeText={{ noRowsLabel: 'No learners in this view.' }}
                            initialState={{ pagination: { paginationModel: { pageSize: 50 } } }}
                            pageSizeOptions={[25, 50, 100]}
                        />
                    </Paper>
                    <Stack direction="row" gap={1} mt={1.5} flexWrap="wrap">
                        <Chip size="small" variant="outlined" label="Averages use only the subjects you can see" />
                        <Chip size="small" variant="outlined" label="Attendance is shown for your classes' registers" />
                    </Stack>
                </>
            )}
        </Container>
    );
}

function MiniList({ icon, title, rows, empty = 'No marks yet.' }: { icon: React.ReactNode; title: string; rows: string[][]; empty?: string }) {
    return (
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
            <Box display="flex" alignItems="center" gap={1} mb={1}>{icon}<Typography variant="subtitle2" fontWeight={800}>{title}</Typography></Box>
            {rows.length === 0 ? <Typography variant="body2" color="text.secondary">{empty}</Typography> : rows.map(([a, b, c], i) => (
                <Box key={i} display="flex" justifyContent="space-between" gap={1} py={0.5}>
                    <Box minWidth={0}>
                        <Typography variant="body2" fontWeight={700} noWrap>{a}</Typography>
                        <Typography variant="caption" color="text.secondary" noWrap display="block">{b}</Typography>
                    </Box>
                    <Typography variant="body2" fontWeight={800}>{c}</Typography>
                </Box>
            ))}
        </Paper>
    );
}
