'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import NextLink from 'next/link';
import {
    Alert, Box, Button, Chip, Container, FormControl, InputLabel, LinearProgress, Link as MuiLink, MenuItem, Paper, Select, Stack,
    Tab, Tabs, ToggleButton, ToggleButtonGroup, Typography, useTheme,
} from '@mui/material';
import { FileDownload } from '@mui/icons-material';
import { DataGrid, GridToolbarContainer, GridToolbarQuickFilter, type GridColDef } from '@mui/x-data-grid';
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import { useExcelDownload } from '@/app/components/useExcelDownload';
import { useFeedback } from '@/app/components/ui/Feedback';
import { formatDate, formatMoney, formatNumber } from '@/lib/format';
import { LOW_ATTENDANCE, MANY_DEMERITS, MARK_DROP } from '@/lib/data-hub-math';
import type { DataHub, HubTab } from '@/lib/data-hub';

type Learner = DataHub['followUp'][number];
type ClassRow = DataHub['classes'][number];

const pct = (n: number | null | undefined) => (n == null ? '—' : `${n.toLocaleString('en-ZA', { maximumFractionDigits: 1 })}%`);
const rand = (n: number) => formatMoney(n, { whole: true });
const points = (n: number | null, since: string) => (n == null ? null : n === 0 ? `Same as ${since}` : `${n > 0 ? 'Up' : 'Down'} ${Math.abs(n)} points since ${since}`);
const category = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
const number = (field: string, headerName: string, width: number): GridColDef => ({ field, headerName, width, type: 'number' });
const percent = (field: string, headerName: string, width: number): GridColDef => ({ field, headerName, width, type: 'number', valueFormatter: (v) => pct(v as number | null) });
const money = (field: string, headerName: string, width = 130): GridColDef => ({ field, headerName, width, type: 'number', valueFormatter: (v) => rand(v as number) });

function Tile({ label, value, note, onClick }: { label: string; value: string; note?: string | null; onClick: () => void }) {
    return (
        <Paper
            variant="outlined"
            component="button"
            onClick={onClick}
            sx={{ p: 2, borderRadius: 2, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left', font: 'inherit', color: 'inherit', cursor: 'pointer', '&:hover, &:focus-visible': { borderColor: 'primary.main' } }}
        >
            <Typography variant="body2" color="text.secondary">{label}</Typography>
            <Typography variant="h5" fontWeight={800} sx={{ my: 0.25 }}>{value}</Typography>
            <Typography variant="caption" color="text.secondary" display="block">{note}</Typography>
        </Paper>
    );
}

function Search() {
    return <GridToolbarContainer sx={{ px: 1, pt: 1 }}><GridToolbarQuickFilter debounceMs={200} /></GridToolbarContainer>;
}

function Grid({ rows, columns, empty, getRowId }: { rows: readonly object[]; columns: GridColDef[]; empty: string; getRowId?: (r: never) => string }) {
    return (
        <Box sx={{ height: rows.length ? Math.min(600, 170 + rows.length * 52) : 220 }}>
            <DataGrid
                rows={rows}
                columns={columns}
                getRowId={getRowId as never}
                disableRowSelectionOnClick
                initialState={{ pagination: { paginationModel: { pageSize: 25 } } }}
                pageSizeOptions={[25, 50, 100]}
                slots={{ toolbar: Search }}
                showToolbar
                localeText={{ noRowsLabel: empty }}
                sx={{ border: 0 }}
            />
        </Box>
    );
}

const Heading = ({ title, children }: { title: string; children?: React.ReactNode }) => (
    <Box sx={{ px: 2, pt: 2 }}>
        <Typography variant="subtitle1" component="h2" fontWeight={800}>{title}</Typography>
        <Typography variant="body2" color="text.secondary">{children}</Typography>
    </Box>
);

export default function DataHubPage() {
    const theme = useTheme();
    const excel = useExcelDownload();
    const { toast } = useFeedback();
    const [term, setTerm] = useState('');
    const [grade, setGrade] = useState('');
    const [data, setData] = useState<DataHub | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [tab, setTab] = useState<HubTab>('learners');
    const [urgentOnly, setUrgentOnly] = useState(false);
    const details = useRef<HTMLDivElement>(null);
    const latest = useRef(0);

    const load = useCallback(() => {
        const request = ++latest.current;
        const qs = new URLSearchParams();
        if (term) qs.set('term', term);
        if (grade) qs.set('grade', grade);
        setLoading(true);
        fetch(`/api/school/analytics?${qs}`)
            .then(async (r) => {
                const body = await r.json().catch(() => ({}));
                if (!r.ok) throw new Error(body.error || 'Could not load the data hub');
                return body as DataHub;
            })
            .then((d) => { if (request === latest.current) { setData(d); setError(''); } })
            .catch((e) => { if (request === latest.current) setError(e instanceof Error ? e.message : 'Could not load the data hub'); })
            .finally(() => { if (request === latest.current) setLoading(false); });
    }, [term, grade]);

    useEffect(() => { load(); }, [load]);

    const go = (to: HubTab, urgent = false) => {
        setTab(to);
        setUrgentOnly(urgent);
        requestAnimationFrame(() => details.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    };

    const k = data?.kpis;
    const lastTerm = data?.period.term && data.period.term > 1 ? `Term ${data.period.term - 1}` : null;
    const since = (n: number | null) => (lastTerm ? points(n, lastTerm) : null);
    const learners = data ? (urgentOnly ? data.followUp.filter((l) => l.signCount >= 2) : data.followUp) : [];
    const missedRegisters = data?.classes.filter((c) => c.missing > 0 || !c.expected) ?? [];

    const learnerColumns: GridColDef<Learner>[] = [
        {
            field: 'name', headerName: 'Learner', flex: 1, minWidth: 160,
            renderCell: (p) => <MuiLink component={NextLink} href={`/dashboard/principal/learners?q=${encodeURIComponent(p.row.name)}`}>{p.row.name}</MuiLink>,
        },
        { field: 'className', headerName: 'Class', width: 90 },
        {
            field: 'signCount', headerName: 'Warning signs', flex: 2, minWidth: 310,
            renderCell: (p) => (
                <Stack direction="row" gap={0.5} alignItems="center" height="100%" sx={{ overflowX: 'auto' }}>
                    {p.row.signs.map((s) => <Chip key={s.sign} size="small" variant="outlined" label={s.text} />)}
                </Stack>
            ),
        },
        percent('average', 'Average', 85),
        percent('attendance', 'Attendance', 105),
        {
            field: 'parents', headerName: 'Parent', width: 190, sortable: false, valueGetter: (_v, row) => row.parents.map((x) => x.name).join(', '),
            renderCell: (p) =>
                p.row.parents.length ? (
                    <Stack justifyContent="center" height="100%">
                        {p.row.parents.slice(0, 2).map((x) => (
                            <MuiLink key={x.id} component={NextLink} href={`/dashboard/messages?to=${x.id}`} variant="body2" noWrap>Message {x.name}</MuiLink>
                        ))}
                    </Stack>
                ) : 'No parent linked',
        },
    ];
    const attendanceColumns: GridColDef<ClassRow>[] = [
        { field: 'className', headerName: 'Class', width: 100 },
        { field: 'teacher', headerName: 'Class teacher', flex: 1, minWidth: 150, valueGetter: (v) => v ?? 'No class teacher' },
        number('learners', 'Learners', 90),
        percent('attendance', 'Attendance', 110),
        number('daysAbsent', 'Learner days absent', 160),
    ];
    const registerColumns: GridColDef<ClassRow>[] = [
        { field: 'className', headerName: 'Class', width: 100 },
        {
            field: 'teacher', headerName: 'Class teacher', flex: 1, minWidth: 180, valueGetter: (v) => v ?? 'No class teacher',
            renderCell: (p) => p.row.teacherUserId ? <MuiLink component={NextLink} href={`/dashboard/messages?to=${p.row.teacherUserId}`}>Message {p.row.teacher}</MuiLink> : 'No class teacher',
        },
        number('missing', 'Days missed', 110),
        { field: 'taken', headerName: 'Registers taken', width: 135, type: 'number', valueFormatter: (_v, row) => `${row.taken} of ${row.expected}` },
        { field: 'last', headerName: 'Last register', width: 130, valueFormatter: (v) => (v ? formatDate(v as string) : 'None') },
    ];
    const noMarksColumns: GridColDef[] = [
        { field: 'className', headerName: 'Class', width: 100 },
        { field: 'subjectName', headerName: 'Subject', flex: 1, minWidth: 150 },
        { field: 'teacher', headerName: 'Teacher', flex: 1, minWidth: 150, valueGetter: (v) => v ?? 'No teacher' },
        number('learners', 'Learners', 90),
    ];
    const behaviourColumns: GridColDef[] = [
        { field: 'category', headerName: 'Category', flex: 1, minWidth: 140, valueFormatter: (v) => category(String(v)) },
        number('merits', 'Merits', 110),
        number('demerits', 'Demerits', 110),
    ];
    const feeColumns: GridColDef[] = [
        { field: 'grade', headerName: 'Grade', width: 80 },
        number('learners', 'Learners', 90),
        number('owing', 'Learners who owe', 145),
        money('billed', 'Billed'),
        money('paid', 'Paid'),
        money('owed', 'Still owed'),
        money('overdue', 'Overdue'),
    ];

    const download = async () => {
        if (!data || !k) return;
        const view = [data.period.label, grade && `Grade ${grade}`].filter(Boolean).join(' · ');
        try {
            await excel({
                fileName: `Data hub ${view.replace(/[,·]/g, '').replace(/ +/g, ' ')}`,
                sheets: [
                    {
                        name: 'Summary', title: `Data hub: ${view}`, columns: ['Measure', 'Value'],
                        rows: [
                            ['Learners', k.learners], ['Learners to follow up', k.followUp], ['With two or more warning signs', k.urgent],
                            ['Attendance (%)', k.attendance], ['Average mark (%)', k.average],
                            ['Registers taken', `${k.registersTaken} of ${k.registersExpected}`], ['Class subjects with marks', `${k.pairsWithMarks} of ${k.pairs}`],
                            ['Merits', k.merits], ['Demerits', k.demerits],
                            ...(k.feesOwed != null ? [['Fees owed today (R)', k.feesOwed]] : []),
                            [], ...data.actions.map((a) => ['To do', a.text]),
                        ],
                    },
                    {
                        name: 'Learners to follow up', title: `Learners to follow up: ${view}`,
                        columns: ['Learner', 'Class', 'Number of signs', 'Warning signs', 'Average (%)', 'Change since last term', 'Attendance (%)', 'Days absent', 'Demerits', 'Parents'],
                        rows: data.followUp.map((l) => [l.name, l.className, l.signCount, l.signs.map((s) => s.text).join('; '), l.average, l.change, l.attendance, l.daysAbsent, l.demerits, l.parents.map((p) => p.name).join('; ')]),
                    },
                    {
                        name: 'Classes', title: `Attendance and registers: ${view}`,
                        columns: ['Class', { header: 'Grade', type: 'text' }, 'Class teacher', 'Learners', 'Attendance (%)', 'Learner days absent', 'Registers taken', 'School days', 'Days missed', { header: 'Last register', type: 'date' }],
                        rows: data.classes.map((c) => [c.className, c.grade, c.teacher ?? '', c.learners, c.attendance, c.daysAbsent, c.taken, c.expected, c.missing, c.last ? new Date(c.last) : null]),
                    },
                    {
                        name: 'No marks yet', title: `Class subjects without marks: ${view}`,
                        columns: ['Class', 'Subject', 'Teacher', 'Learners'], rows: data.noMarks.map((p) => [p.className, p.subjectName, p.teacher ?? '', p.learners]),
                    },
                    {
                        name: 'Behaviour', title: `Merits and demerits: ${view}`,
                        columns: ['Category', 'Merits', 'Demerits'], rows: data.behaviour.map((b) => [category(b.category), b.merits, b.demerits]),
                    },
                    ...(data.fees ? [{
                        name: 'School fees', title: `School fees today${grade ? `: Grade ${grade}` : ''}`,
                        columns: [{ header: 'Grade', type: 'text' as const }, 'Learners', 'Learners who owe', 'Billed (R)', 'Paid (R)', 'Still owed (R)', 'Overdue (R)'],
                        rows: data.fees.map((f) => [f.grade, f.learners, f.owing, f.billed, f.paid, f.owed, f.overdue]),
                    }] : []),
                ],
            });
        } catch {
            toast('Could not prepare the download', { severity: 'error' });
        }
    };

    const tick = { fontSize: 12, fill: theme.palette.text.secondary };
    const tooltip = { contentStyle: { background: theme.palette.background.paper, border: `1px solid ${theme.palette.divider}`, borderRadius: 8 }, itemStyle: { color: theme.palette.text.primary } };
    const weekly = data?.attendance.weekly ?? [];
    const lowest = Math.min(100, ...weekly.map((w) => w.rate ?? 100));

    return (
        <PageTransition>
            <Container maxWidth="xl" sx={{ pb: 6 }}>
                <PageHeader
                    title="Data hub"
                    subtitle="What needs your attention, from marks, registers, behaviour and fees."
                    actions={<Button variant="outlined" startIcon={<FileDownload />} onClick={download} disabled={!data || loading}>Download Excel</Button>}
                />

                <Box display="flex" gap={1.5} flexWrap="wrap" mb={2}>
                    <TermPicker value={term || String(data?.period.term ?? '')} onChange={setTerm} />
                    <FormControl size="small" sx={{ minWidth: 130 }}>
                        <InputLabel shrink>Grade</InputLabel>
                        <Select value={grade} label="Grade" displayEmpty notched onChange={(e) => setGrade(e.target.value)}>
                            <MenuItem value="">All grades</MenuItem>
                            {(data?.grades ?? []).map((g) => <MenuItem key={g} value={g}>Grade {g}</MenuItem>)}
                        </Select>
                    </FormControl>
                </Box>

                {loading && <LinearProgress sx={{ mb: 2 }} />}
                {error && <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" size="small" onClick={load}>Try again</Button>}>{error}</Alert>}

                {data && k && (
                    <Box sx={{ opacity: loading ? 0.6 : 1 }}>
                        <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: 2 }}>
                            <Typography variant="subtitle1" component="h2" fontWeight={800} mb={1}>What needs attention: {data.period.label}</Typography>
                            <Stack spacing={1}>
                                {data.actions.map((a) => (
                                    <Alert
                                        key={a.text}
                                        severity={a.severity}
                                        variant="outlined"
                                        sx={{ py: 0, alignItems: 'center' }}
                                        action={a.href
                                            ? <Button component={NextLink} href={a.href} size="small">{a.button}</Button>
                                            : <Button size="small" onClick={() => go(a.tab!, a.severity === 'error')}>{a.button}</Button>}
                                    >
                                        {a.text}
                                    </Alert>
                                ))}
                                {!data.actions.length && (
                                    <Alert severity={k.learners ? 'success' : 'info'} variant="outlined">
                                        {k.learners ? 'Nothing stands out right now.' : 'Add learners and classes first. This page fills up as teachers take registers and capture marks.'}
                                    </Alert>
                                )}
                            </Stack>
                        </Paper>

                        <Box display="grid" gridTemplateColumns={{ xs: '1fr 1fr', md: 'repeat(3, 1fr)', lg: 'repeat(6, 1fr)' }} gap={1.5} mb={2}>
                            <Tile label="Learners to follow up" value={formatNumber(k.followUp)} note={`of ${formatNumber(k.learners)} learners`} onClick={() => go('learners')} />
                            <Tile label="Attendance" value={pct(k.attendance)} note={since(k.attendanceChange)} onClick={() => go('attendance')} />
                            <Tile label="Average mark" value={pct(k.average)} note={since(k.averageChange)} onClick={() => go('learners')} />
                            <Tile label="Registers taken" value={k.registersExpected ? pct(Math.floor((k.registersTaken / k.registersExpected) * 1000) / 10) : '—'} note={`${formatNumber(k.registersTaken)} of ${formatNumber(k.registersExpected)}`} onClick={() => go('records')} />
                            <Tile label="Demerits" value={formatNumber(k.demerits)} note={`${formatNumber(k.merits)} merits`} onClick={() => go('behaviour')} />
                            {k.feesOwed != null && <Tile label="Fees owed today" value={rand(k.feesOwed)} note={`${formatNumber(k.learnersOwing)} learners owe`} onClick={() => go('fees')} />}
                        </Box>

                        <Paper ref={details} variant="outlined" sx={{ borderRadius: 2, overflow: 'hidden', scrollMarginTop: 80 }}>
                            <Tabs value={tab} onChange={(_e, v) => { setTab(v); setUrgentOnly(false); }} variant="scrollable" scrollButtons="auto" sx={{ borderBottom: 1, borderColor: 'divider', px: 1 }}>
                                <Tab value="learners" label={`Learners to follow up (${data.followUp.length})`} />
                                <Tab value="attendance" label="Attendance" />
                                <Tab value="records" label={`Missing records (${missedRegisters.length + data.noMarks.length})`} />
                                <Tab value="behaviour" label="Behaviour" />
                                {data.fees && <Tab value="fees" label="School fees" />}
                            </Tabs>

                            {tab === 'learners' && (
                                <>
                                    <Heading title={`Learners to follow up, ${data.period.label}`}>
                                        A warning sign is attendance under {LOW_ATTENDANCE}%, a subject below 40%, an average that fell {MARK_DROP} points or more since last term, or {MANY_DEMERITS} or more demerits. Learners with the most signs come first.
                                    </Heading>
                                    <Stack direction="row" gap={1} sx={{ px: 2, pt: 1.5 }} flexWrap="wrap">
                                        <Chip label={`All: ${data.followUp.length}`} onClick={() => setUrgentOnly(false)} color={urgentOnly ? 'default' : 'primary'} variant={urgentOnly ? 'outlined' : 'filled'} />
                                        <Chip label={`Two or more signs: ${k.urgent}`} onClick={() => setUrgentOnly(true)} color={urgentOnly ? 'primary' : 'default'} variant={urgentOnly ? 'filled' : 'outlined'} />
                                    </Stack>
                                    <Grid rows={learners} columns={learnerColumns as GridColDef[]} empty="No learner shows a warning sign in this view." />
                                </>
                            )}

                            {tab === 'attendance' && (
                                <>
                                    <Box display="grid" gridTemplateColumns={{ xs: '1fr', md: '3fr 2fr' }} gap={2} sx={{ p: 2 }}>
                                        <Box minWidth={0}>
                                            <Typography variant="subtitle2" component="h2" fontWeight={800}>Attendance by week</Typography>
                                            <Typography variant="caption" color="text.secondary">Share of learners present or late. Weeks start on Monday.</Typography>
                                            <Box sx={{ height: 240, mt: 1 }}>
                                                <ResponsiveContainer>
                                                    <LineChart data={weekly} margin={{ top: 8, right: 16, left: -8, bottom: 0 }}>
                                                        <CartesianGrid stroke={theme.palette.divider} vertical={false} />
                                                        <XAxis dataKey="week" tickFormatter={shortDay} tick={tick} axisLine={false} tickLine={false} minTickGap={24} />
                                                        <YAxis domain={[Math.max(0, Math.floor(lowest / 10) * 10 - 10), 100]} tick={tick} axisLine={false} tickLine={false} unit="%" />
                                                        <Tooltip {...tooltip} formatter={(v) => [pct(v as number), 'Attendance']} labelFormatter={(d) => `Week of ${shortDay(String(d))}`} />
                                                        <Line dataKey="rate" stroke={theme.palette.primary.main} strokeWidth={2} dot={weekly.length < 15 ? { r: 4 } : false} activeDot={{ r: 6 }} />
                                                    </LineChart>
                                                </ResponsiveContainer>
                                            </Box>
                                        </Box>
                                        <Box minWidth={0}>
                                            <Typography variant="subtitle2" component="h2" fontWeight={800}>Absent by day of the week</Typography>
                                            <Typography variant="caption" color="text.secondary">Share of learners marked absent.</Typography>
                                            <Box sx={{ height: 240, mt: 1 }}>
                                                <ResponsiveContainer>
                                                    <BarChart data={data.attendance.weekdays} margin={{ top: 20, right: 8, left: 8, bottom: 0 }}>
                                                        <XAxis dataKey="day" tickFormatter={(d) => String(d).slice(0, 3)} tick={tick} axisLine={false} tickLine={false} />
                                                        <YAxis hide domain={[0, 'auto']} />
                                                        <Tooltip {...tooltip} formatter={(v) => [pct(v as number), 'Absent']} cursor={{ fill: theme.palette.action.hover }} />
                                                        <Bar dataKey="absent" fill={theme.palette.primary.main} radius={[4, 4, 0, 0]} maxBarSize={40}>
                                                            <LabelList dataKey="absent" position="top" formatter={(v: unknown) => (v == null ? '' : pct(v as number))} style={{ fontSize: 12, fill: theme.palette.text.primary }} />
                                                        </Bar>
                                                    </BarChart>
                                                </ResponsiveContainer>
                                            </Box>
                                        </Box>
                                    </Box>
                                    <Grid rows={[...data.classes].sort((a, b) => (a.attendance ?? 101) - (b.attendance ?? 101))} columns={attendanceColumns as GridColDef[]} empty="No classes in this view." />
                                </>
                            )}

                            {tab === 'records' && (
                                <>
                                    <Heading title="Registers not taken">
                                        A day counts when at least one class at the school took a register, so weekends and holidays are left out.
                                    </Heading>
                                    <Grid rows={[...missedRegisters].sort((a, b) => b.missing - a.missing)} columns={registerColumns as GridColDef[]} empty="Every class took a register on every school day." />
                                    <Heading title="Subjects without marks">Classes where no learner has a mark for {data.period.label} yet.</Heading>
                                    <Grid rows={data.noMarks} columns={noMarksColumns} empty="Every class subject has marks." />
                                </>
                            )}

                            {tab === 'behaviour' && (
                                <>
                                    <Heading title={`Merits and demerits, ${data.period.label}`}>
                                        How many were given, by category. <MuiLink component={NextLink} href="/dashboard/principal/behavior">Open Behaviour</MuiLink> for each record.
                                    </Heading>
                                    <Grid rows={data.behaviour} columns={behaviourColumns} getRowId={(r: { category: string }) => r.category} empty="No merits or demerits in this view." />
                                </>
                            )}

                            {tab === 'fees' && data.fees && (
                                <>
                                    <Heading title="School fees by grade">
                                        As things stand today, whichever term you chose, including learners who left and still owe. <MuiLink component={NextLink} href="/dashboard/principal/fees">Open School fees</MuiLink> to see who owes and send reminders.
                                    </Heading>
                                    <Grid rows={data.fees} columns={feeColumns} getRowId={(r: { grade: string }) => r.grade} empty="No fee accounts yet." />
                                </>
                            )}
                        </Paper>
                    </Box>
                )}
            </Container>
        </PageTransition>
    );
}

function TermPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
    return (
        <ToggleButtonGroup size="small" exclusive value={value} onChange={(_e, v) => { if (v) onChange(v); }} aria-label="Term">
            {['1', '2', '3', '4'].map((t) => <ToggleButton key={t} value={t}>Term {t}</ToggleButton>)}
            <ToggleButton value="year">Year</ToggleButton>
        </ToggleButtonGroup>
    );
}
