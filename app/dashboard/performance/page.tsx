'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Chip,
    Container,
    FormControl,
    InputLabel,
    LinearProgress,
    MenuItem,
    Paper,
    Select,
    Stack,
    Tab,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Tabs,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
    useTheme,
} from '@mui/material';
import { ArrowDropDown, ArrowDropUp, FileDownload, Remove } from '@mui/icons-material';
import { DataGrid, GridColDef, GridToolbarColumnsButton, GridToolbarContainer, GridToolbarQuickFilter } from '@mui/x-data-grid';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import { useExcelDownload } from '@/app/components/useExcelDownload';
import { useFeedback } from '@/app/components/ui/Feedback';
import { useSchoolTermDefault } from '@/app/components/useSchoolTerm';
import { formatDate } from '@/lib/format';
import type { PerformanceReport } from '@/lib/performance';

type Period = '1' | '2' | '3' | '4' | 'year';

const pct = (n: number | null | undefined) => (n == null ? '—' : `${n.toLocaleString('en-ZA', { maximumFractionDigits: 1 })}%`);
const currentTerm = (): Period => {
    const m = new Date().getMonth() + 1;
    return m <= 3 ? '1' : m <= 6 ? '2' : m <= 9 ? '3' : '4';
};

function Change({ value, suffix = '' }: { value: number | null | undefined; suffix?: string }) {
    if (value == null) return <Typography component="span" variant="body2" color="text.disabled">—</Typography>;
    const up = value > 0, down = value < 0;
    const Icon = up ? ArrowDropUp : down ? ArrowDropDown : Remove;
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', fontWeight: 700, fontSize: '0.85rem', color: up ? 'success.dark' : down ? 'error.dark' : 'text.secondary' }}>
            <Icon fontSize="small" aria-hidden />
            {up ? '+' : ''}{value.toLocaleString('en-ZA', { maximumFractionDigits: 1 })}{suffix}
            <Box component="span" sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
                {up ? ' up' : down ? ' down' : ' no change'}
            </Box>
        </Box>
    );
}

function Mark({ value }: { value: number | null | undefined }) {
    if (value == null) return <Typography component="span" variant="body2" color="text.disabled">—</Typography>;
    const color = value >= 50 ? 'success.dark' : value >= 40 ? 'warning.dark' : 'error.dark';
    return <Typography component="span" variant="body2" sx={{ fontWeight: 700, color }}>{pct(value)}</Typography>;
}

function Tile({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
    return (
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, height: '100%' }}>
            <Typography variant="caption" color="text.secondary" fontWeight={700} sx={{ textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</Typography>
            <Typography variant="h5" fontWeight={800} sx={{ my: 0.25 }}>{value}</Typography>
            <Box sx={{ color: 'text.secondary', fontSize: '0.8rem' }}>{children}</Box>
        </Paper>
    );
}

function GridTools() {
    return (
        <GridToolbarContainer sx={{ justifyContent: 'space-between', px: 1, pt: 1 }}>
            <GridToolbarColumnsButton />
            <GridToolbarQuickFilter debounceMs={200} />
        </GridToolbarContainer>
    );
}

function CompareTable({ title, note, rows }: { title: string; note: string; rows: { group: string; learners: number; average: number | null; passRate: number | null }[] }) {
    const max = Math.max(1, ...rows.map((r) => r.average ?? 0));
    return (
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, height: '100%' }}>
            <Typography variant="subtitle2" fontWeight={800}>{title}</Typography>
            <Typography variant="caption" color="text.secondary" display="block" mb={1}>{note}</Typography>
            {rows.length === 0 ? (
                <Typography variant="body2" color="text.secondary">Not enough data yet.</Typography>
            ) : (
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            <TableCell sx={{ pl: 0 }}>Group</TableCell>
                            <TableCell align="right">Learners</TableCell>
                            <TableCell sx={{ width: '40%' }}>Average</TableCell>
                            <TableCell align="right" sx={{ pr: 0 }}>50%+</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {rows.map((r) => (
                            <TableRow key={r.group} sx={{ '&:last-child td': { border: 0 } }}>
                                <TableCell sx={{ pl: 0, fontWeight: 600 }}>{r.group}</TableCell>
                                <TableCell align="right">{r.learners}</TableCell>
                                <TableCell>
                                    <Box display="flex" alignItems="center" gap={1}>
                                        <LinearProgress variant="determinate" value={((r.average ?? 0) / max) * 100} sx={{ flex: 1, height: 6, borderRadius: 3 }} aria-hidden />
                                        <Box sx={{ minWidth: 48, textAlign: 'right' }}><Mark value={r.average} /></Box>
                                    </Box>
                                </TableCell>
                                <TableCell align="right" sx={{ pr: 0 }}>{pct(r.passRate)}</TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}
        </Paper>
    );
}

const termCols = (prefix: string): GridColDef[] =>
    [1, 2, 3, 4].map((t) => ({
        field: `${prefix}${t}`,
        headerName: `T${t}`,
        width: 70,
        type: 'number',
        valueGetter: (_v, row) => (row.terms as (number | null)[])[t - 1],
        renderCell: (p) => <Mark value={p.value as number | null} />,
    }));

const markCol = (field: string, headerName: string, width = 100): GridColDef => ({
    field, headerName, width, type: 'number', renderCell: (p) => <Mark value={p.value as number | null} />,
});
const changeCol = (field: string, headerName: string, width = 110, description?: string): GridColDef => ({
    field, headerName, width, type: 'number', description, renderCell: (p) => <Change value={p.value as number | null} />,
});
const pctCol = (field: string, headerName: string, width = 90, description?: string): GridColDef => ({
    field, headerName, width, type: 'number', description, valueFormatter: (v) => pct(v as number | null),
});

export default function PerformancePage() {
    const theme = useTheme();
    const excel = useExcelDownload();
    const { toast } = useFeedback();
    const [period, setPeriod] = useState<Period>(currentTerm);
    const [year, setYear] = useState<number | ''>('');
    const [grade, setGrade] = useState('');
    const [classId, setClassId] = useState('');
    const [subjectId, setSubjectId] = useState('');
    const [data, setData] = useState<PerformanceReport | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [tab, setTab] = useState('subjects');

    const markChosen = useSchoolTermDefault<string>((v) => setPeriod(v as Period), (t) => String(t));

    const load = useCallback(() => {
        const qs = new URLSearchParams({ term: period });
        if (year) qs.set('year', String(year));
        if (grade) qs.set('grade', grade);
        if (classId) qs.set('classId', classId);
        if (subjectId) qs.set('subjectId', subjectId);
        setLoading(true);
        fetch(`/api/analytics/performance?${qs}`)
            .then(async (r) => {
                const body = await r.json().catch(() => ({}));
                if (!r.ok) throw new Error(body.error || 'Could not load the analytics');
                return body as PerformanceReport;
            })
            .then((d) => { setData(d); setError(''); })
            .catch((e) => setError(e instanceof Error ? e.message : 'Could not load the analytics'))
            .finally(() => setLoading(false));
    }, [period, year, grade, classId, subjectId]);

    useEffect(() => { load(); }, [load]);

    const k = data?.kpis;
    const isTeacher = data?.scope.kind === 'teacher';
    const filtersOn = !!(grade || classId || subjectId);
    const classChoices = useMemo(() => (data?.options.classes ?? []).filter((c) => !grade || c.grade === grade), [data, grade]);
    const subjectChoices = useMemo(() => (data?.options.subjects ?? []).filter((s) => !grade || s.grade === grade), [data, grade]);
    const prevLabel = period === 'year' || period === '1' ? null : `Term ${Number(period) - 1}`;

    const subjectColumns: GridColDef[] = [
        { field: 'subjectName', headerName: 'Subject', flex: 1, minWidth: 150 },
        { field: 'grade', headerName: 'Grade', width: 70 },
        { field: 'department', headerName: 'Department', width: 130, valueGetter: (v) => v ?? '—' },
        { field: 'classes', headerName: 'Classes', width: 80, type: 'number' },
        { field: 'withMarks', headerName: 'Learners marked', width: 130, type: 'number' },
        markCol('average', 'Average'),
        pctCol('passRate', '50%+', 80, 'Share of learners averaging 50% or more'),
        { field: 'below40', headerName: 'Below 40%', width: 95, type: 'number' },
        changeCol('change', 'vs last term', 110, 'Change in average since the previous term'),
        markCol('lastYear', 'Last year', 95),
        changeCol('vsLastYear', 'vs last year', 110, 'Change against the same period last year'),
        { field: 'spread', headerName: 'Class gap', width: 95, type: 'number', description: 'Points between the best and weakest class in this subject', valueFormatter: (v) => (v == null ? '—' : `${v}`) },
        ...termCols('st'),
        { field: 'assessments', headerName: 'Assessments', width: 110, type: 'number' },
    ];

    const classColumns: GridColDef[] = [
        { field: 'className', headerName: 'Class', width: 110 },
        { field: 'grade', headerName: 'Grade', width: 70 },
        { field: 'classTeacher', headerName: 'Class teacher', flex: 1, minWidth: 140, valueGetter: (v) => v ?? '—' },
        { field: 'learners', headerName: 'Learners', width: 90, type: 'number' },
        markCol('average', 'Average'),
        pctCol('passRate', '50%+', 80),
        changeCol('change', 'vs last term'),
        markCol('gradeAverage', 'Grade avg', 95),
        changeCol('vsGrade', 'vs grade', 100, 'Points above or below the average of the whole grade'),
        { field: 'learnersNeedingSupport', headerName: 'Need support', width: 115, type: 'number', description: 'Learners below 40% in at least one subject' },
        pctCol('attendance', 'Attendance', 100),
        ...termCols('ct'),
    ];

    const pairColumns: GridColDef[] = [
        { field: 'className', headerName: 'Class', width: 100 },
        { field: 'subjectName', headerName: 'Subject', flex: 1, minWidth: 150 },
        ...(isTeacher ? [] : [{ field: 'teacher', headerName: 'Teacher', width: 150, valueGetter: (v: string | null) => v ?? 'No teacher' } as GridColDef]),
        { field: 'learners', headerName: 'Learners', width: 85, type: 'number' },
        { field: 'withMarks', headerName: 'Marked', width: 80, type: 'number' },
        markCol('average', 'Average'),
        pctCol('passRate', '50%+', 80),
        { field: 'below40', headerName: 'Below 40%', width: 95, type: 'number' },
        changeCol('change', 'vs last term'),
        markCol('gradeAverage', 'Grade avg', 95),
        changeCol('vsGrade', 'vs grade', 100, 'Points above or below every class taking this subject'),
        ...termCols('pt'),
        { field: 'assessments', headerName: 'Assessments', width: 105, type: 'number' },
        { field: 'lastAssessment', headerName: 'Last marked', width: 115, valueFormatter: (v) => (v ? formatDate(v as string) : 'None yet') },
    ];

    const teacherColumns: GridColDef[] = [
        { field: 'teacher', headerName: 'Teacher', flex: 1, minWidth: 160 },
        { field: 'classesTaught', headerName: 'Class subjects', width: 120, type: 'number' },
        { field: 'learners', headerName: 'Learners', width: 90, type: 'number' },
        markCol('average', 'Average'),
        pctCol('passRate', '50%+', 80),
        changeCol('vsGrade', 'vs grade', 100, 'Average points above or below the grade, across their classes'),
        { field: 'assessments', headerName: 'Assessments', width: 110, type: 'number' },
        { field: 'withoutMarks', headerName: 'No marks yet', width: 115, type: 'number', description: 'Class subjects with no marks in this period' },
    ];

    const supportColumns: GridColDef[] = [
        { field: 'name', headerName: 'Learner', flex: 1, minWidth: 160 },
        { field: 'className', headerName: 'Class', width: 90 },
        { field: 'subjectsBelow40', headerName: 'Subjects below 40%', width: 150, type: 'number' },
        { field: 'lowSubjects', headerName: 'Subjects', flex: 1.5, minWidth: 220 },
        markCol('average', 'Average'),
        changeCol('change', 'vs last term'),
        pctCol('attendance', 'Attendance', 100),
    ];

    const learnerColumns: GridColDef[] = [
        { field: 'rank', headerName: '#', width: 60, type: 'number', valueFormatter: (v: number) => (v ? v : '—') },
        { field: 'name', headerName: 'Learner', flex: 1, minWidth: 160 },
        { field: 'className', headerName: 'Class', width: 80 },
        markCol('average', 'Average'),
        changeCol('change', 'vs last term'),
        { field: 'subjects', headerName: 'Subjects', width: 90, type: 'number' },
        { field: 'best', headerName: 'Best', flex: 1, minWidth: 150 },
        { field: 'weakest', headerName: 'Weakest', flex: 1, minWidth: 150 },
        pctCol('attendance', 'Attendance', 100),
    ];

    const download = async () => {
        if (!data) return;
        const scopeText = [data.period.label, data.scope.label, grade && `Grade ${grade}`, classChoices.find((c) => c.id === classId)?.name, subjectChoices.find((s) => s.id === subjectId)?.name]
            .filter(Boolean).join(' · ');
        const n = (x: number | null) => x;
        try {
            await excel({
                fileName: `Performance ${data.period.label}`,
                sheets: [
                    {
                        name: 'Summary',
                        title: `Performance: ${scopeText}`,
                        columns: [{ header: 'Measure' }, { header: 'Value' }],
                        rows: [
                            ['Learners', k!.learners],
                            ['Average (%)', n(k!.average)],
                            ['Change since last term (points)', n(k!.change)],
                            ['Same period last year (%)', n(k!.lastYear)],
                            ['Learners on 50% or more (%)', n(k!.passRate)],
                            ['Learners below 40% in a subject', k!.learnersNeedingSupport],
                            ['Attendance (%)', n(k!.attendance)],
                            ['Assessments marked', k!.assessments],
                            ['Class subjects with no marks', k!.pairsWithoutMarks],
                            [],
                            ...data.insights.map((i) => ['Finding', i.text]),
                        ],
                    },
                    {
                        name: 'Subjects',
                        title: `Subjects: ${scopeText}`,
                        columns: ['Subject', { header: 'Grade', type: 'text' }, 'Department', 'Classes', 'Learners marked', 'Average (%)', '50%+ (%)', 'Below 40%', 'vs last term', 'Last year (%)', 'vs last year', 'Class gap', 'T1', 'T2', 'T3', 'T4', 'Assessments'],
                        rows: data.subjects.map((s) => [s.subjectName, s.grade, s.department ?? '', s.classes, s.withMarks, s.average, s.passRate, s.below40, s.change, s.lastYear, s.vsLastYear, s.spread, ...s.terms, s.assessments]),
                    },
                    {
                        name: 'Classes',
                        title: `Classes: ${scopeText}`,
                        columns: ['Class', { header: 'Grade', type: 'text' }, 'Class teacher', 'Learners', 'Average (%)', '50%+ (%)', 'vs last term', 'Grade average (%)', 'vs grade', 'Need support', 'Attendance (%)', 'T1', 'T2', 'T3', 'T4'],
                        rows: data.classes.map((c) => [c.className, c.grade, c.classTeacher ?? '', c.learners, c.average, c.passRate, c.change, c.gradeAverage, c.vsGrade, c.learnersNeedingSupport, c.attendance, ...c.terms]),
                    },
                    {
                        name: 'Class subjects',
                        title: `Class subjects: ${scopeText}`,
                        columns: ['Class', 'Subject', 'Teacher', 'Learners', 'Marked', 'Average (%)', '50%+ (%)', 'Below 40%', 'vs last term', 'Grade average (%)', 'vs grade', 'T1', 'T2', 'T3', 'T4', 'Assessments', { header: 'Last marked', type: 'date' }],
                        rows: data.pairs.map((p) => [p.className, p.subjectName, p.teacher ?? '', p.learners, p.withMarks, p.average, p.passRate, p.below40, p.change, p.gradeAverage, p.vsGrade, ...p.terms, p.assessments, p.lastAssessment ? new Date(p.lastAssessment) : null]),
                    },
                    ...(data.teachers.length ? [{
                        name: 'Teachers',
                        title: `Teachers: ${scopeText}`,
                        columns: ['Teacher', 'Class subjects', 'Learners', 'Average (%)', '50%+ (%)', 'vs grade', 'Assessments', 'No marks yet'],
                        rows: data.teachers.map((t) => [t.teacher, t.classesTaught, t.learners, t.average, t.passRate, t.vsGrade, t.assessments, t.withoutMarks]),
                    }] : []),
                    {
                        name: 'Need support',
                        title: `Learners below 40% in a subject: ${scopeText}`,
                        columns: ['Learner', 'Class', 'Subjects below 40%', 'Subjects', 'Average (%)', 'vs last term', 'Attendance (%)'],
                        rows: data.support.map((s) => [s.name, s.className, s.subjectsBelow40, s.lowSubjects, s.average, s.change, s.attendance]),
                    },
                ],
            });
        } catch {
            toast('Could not prepare the download', { severity: 'error' });
        }
    };

    const thisYearColor = theme.palette.primary.main;
    const lastYearColor = theme.palette.text.secondary;
    const hasLastYear = data?.termTrend.some((t) => t.lastYear != null);

    return (
        <PageTransition>
            <Container maxWidth="xl" sx={{ pb: 6 }}>
                <PageHeader
                    title="Performance"
                    subtitle={data ? `${data.scope.label} · ${data.period.label}` : 'Marks, attendance and trends'}
                />

                {/* Filters */}
                <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: 2 }}>
                    <Box display="flex" gap={1.5} flexWrap="wrap" alignItems="center">
                        <ToggleButtonGroup size="small" exclusive value={period} onChange={(_e, v) => { if (v) { markChosen(); setPeriod(v); } }}>
                            {(['1', '2', '3', '4'] as const).map((t) => <ToggleButton key={t} value={t}>Term {t}</ToggleButton>)}
                            <ToggleButton value="year">Year</ToggleButton>
                        </ToggleButtonGroup>
                        {(data?.years.length ?? 0) > 1 && (
                            <FormControl size="small" sx={{ minWidth: 100 }}>
                                <InputLabel>Year</InputLabel>
                                <Select value={year || data?.period.year || ''} label="Year" onChange={(e) => setYear(Number(e.target.value))}>
                                    {data!.years.map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
                                </Select>
                            </FormControl>
                        )}
                        <FormControl size="small" sx={{ minWidth: 110 }}>
                            <InputLabel>Grade</InputLabel>
                            <Select value={grade} label="Grade" onChange={(e) => { setGrade(e.target.value); setClassId(''); setSubjectId(''); }}>
                                <MenuItem value="">All grades</MenuItem>
                                {(data?.options.grades ?? []).map((g) => <MenuItem key={g} value={g}>Grade {g}</MenuItem>)}
                            </Select>
                        </FormControl>
                        <FormControl size="small" sx={{ minWidth: 120 }}>
                            <InputLabel>Class</InputLabel>
                            <Select value={classId} label="Class" onChange={(e) => setClassId(e.target.value)}>
                                <MenuItem value="">All classes</MenuItem>
                                {classChoices.map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
                            </Select>
                        </FormControl>
                        <FormControl size="small" sx={{ minWidth: 170 }}>
                            <InputLabel>Subject</InputLabel>
                            <Select value={subjectId} label="Subject" onChange={(e) => setSubjectId(e.target.value)}>
                                <MenuItem value="">All subjects</MenuItem>
                                {subjectChoices.map((s) => <MenuItem key={s.id} value={s.id}>{s.name} (Gr {s.grade})</MenuItem>)}
                            </Select>
                        </FormControl>
                        {filtersOn && <Button size="small" onClick={() => { setGrade(''); setClassId(''); setSubjectId(''); }}>Clear</Button>}
                        <Box flex={1} />
                        <Button variant="outlined" startIcon={<FileDownload />} onClick={download} disabled={!data || loading}>Download Excel</Button>
                    </Box>
                </Paper>

                {loading && <LinearProgress sx={{ mb: 2 }} />}
                {error && <Alert severity={data ? 'error' : 'info'} sx={{ mb: 2 }}>{error}</Alert>}

                {data && k && (
                    <Box sx={{ opacity: loading ? 0.6 : 1, transition: 'opacity .2s' }}>
                        {/* Headline figures */}
                        <Box display="grid" gridTemplateColumns={{ xs: '1fr 1fr', md: 'repeat(3, 1fr)', lg: 'repeat(6, 1fr)' }} gap={1.5} mb={2}>
                            <Tile label="Average" value={pct(k.average)}>
                                {prevLabel && <Box>vs {prevLabel}: <Change value={k.change} /></Box>}
                                <Box>vs last year: {k.lastYear == null ? '—' : <Change value={k.vsLastYear} />}</Box>
                                {k.schoolAverage != null && <Box>School: {pct(k.schoolAverage)}</Box>}
                            </Tile>
                            <Tile label="On 50% or more" value={pct(k.passRate)}>Share of learner subject marks at 50%+</Tile>
                            <Tile label="Need support" value={String(k.learnersNeedingSupport)}>Learners below 40% in a subject</Tile>
                            <Tile label="Attendance" value={pct(k.attendance)}>{data.period.label}</Tile>
                            <Tile label="Learners" value={String(k.learners)}>In the classes shown</Tile>
                            <Tile label="Marks captured" value={`${k.pairs - k.pairsWithoutMarks} / ${k.pairs}`}>
                                Class subjects with marks · {k.assessments} assessments
                            </Tile>
                        </Box>

                        {/* Findings */}
                        {data.insights.length > 0 && (
                            <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: 2 }}>
                                <Typography variant="subtitle2" fontWeight={800} mb={1}>What stands out</Typography>
                                <Stack spacing={1}>
                                    {data.insights.map((i, n) => (
                                        <Alert key={n} severity={i.severity} variant="outlined" sx={{ py: 0 }}>{i.text}</Alert>
                                    ))}
                                </Stack>
                            </Paper>
                        )}

                        {/* Charts */}
                        <Box display="grid" gridTemplateColumns={{ xs: '1fr', md: '3fr 2fr' }} gap={2} mb={2}>
                            <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                                <Typography variant="subtitle2" fontWeight={800}>Average by term, {data.period.year}</Typography>
                                <Typography variant="caption" color="text.secondary">
                                    {hasLastYear ? `Dashed line: the same terms in ${data.period.year - 1}.` : 'Each term’s average mark.'}
                                </Typography>
                                <Box sx={{ height: 240, mt: 1 }}>
                                    <ResponsiveContainer>
                                        <LineChart data={data.termTrend} margin={{ top: 16, right: 16, left: -8, bottom: 0 }}>
                                            <CartesianGrid stroke={theme.palette.divider} vertical={false} />
                                            <XAxis dataKey="term" tick={{ fontSize: 12, fill: theme.palette.text.secondary }} axisLine={false} tickLine={false} />
                                            <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: theme.palette.text.secondary }} axisLine={false} tickLine={false} unit="%" />
                                            <Tooltip formatter={(v) => (v == null ? '—' : `${v}%`)} />
                                            {hasLastYear && <Legend wrapperStyle={{ fontSize: 12 }} />}
                                            <Line name={String(data.period.year)} dataKey="average" stroke={thisYearColor} strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} connectNulls={false} label={{ position: 'top', fontSize: 11, fill: theme.palette.text.primary, formatter: (v: unknown) => (v == null ? '' : `${v}%`) }} />
                                            {hasLastYear && <Line name={String(data.period.year - 1)} dataKey="lastYear" stroke={lastYearColor} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 4 }} connectNulls={false} />}
                                        </LineChart>
                                    </ResponsiveContainer>
                                </Box>
                            </Paper>
                            <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                                <Typography variant="subtitle2" fontWeight={800}>Marks by CAPS level</Typography>
                                <Typography variant="caption" color="text.secondary">Each learner’s average per subject. Level 4 and up is 50%+.</Typography>
                                <Box sx={{ height: 240, mt: 1 }}>
                                    <ResponsiveContainer>
                                        <BarChart data={data.levels} margin={{ top: 16, right: 8, left: -16, bottom: 0 }}>
                                            <CartesianGrid stroke={theme.palette.divider} vertical={false} />
                                            <XAxis dataKey="level" tick={{ fontSize: 12, fill: theme.palette.text.secondary }} axisLine={false} tickLine={false} tickFormatter={(l) => `L${l}`} />
                                            <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: theme.palette.text.secondary }} axisLine={false} tickLine={false} />
                                            <Tooltip formatter={(v) => [`${v}`, 'Learner subject marks']} labelFormatter={(l) => `Level ${l}`} cursor={{ fill: theme.palette.action.hover }} />
                                            <Bar dataKey="count" fill={thisYearColor} radius={[4, 4, 0, 0]} maxBarSize={36} label={{ position: 'top', fontSize: 11, fill: theme.palette.text.primary }} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                </Box>
                            </Paper>
                        </Box>

                        {/* Top performers and most improved */}
                        {(data.topLearners.length > 0 || data.mostImproved.length > 0) && (
                            <Box display="grid" gridTemplateColumns={{ xs: '1fr', md: '1fr 1fr' }} gap={2} mb={2}>
                                <LeaderList title="Top performers" note={`Highest averages across the subjects in view, ${data.period.label}.`} rows={data.topLearners.map((r) => ({ id: r.id, name: r.name, detail: `${r.className}${r.best ? ` · best: ${r.best}` : ''}`, value: r.average != null ? `${r.average}%` : '—' }))} />
                                <LeaderList title="Most improved" note="Biggest rise in average since last term." rows={data.mostImproved.map((r) => ({ id: r.id, name: r.name, detail: `${r.className} · now ${r.average ?? '—'}%`, value: `+${r.change}` }))} empty="No rises to show for this period." />
                            </Box>
                        )}

                        {/* Comparisons */}
                        <Box display="grid" gridTemplateColumns={{ xs: '1fr', md: 'repeat(3, 1fr)' }} gap={2} mb={2}>
                            <CompareTable title="Attendance and marks" note="Learners' average mark, by how often they were at school." rows={data.comparisons.attendanceBands} />
                            <CompareTable title="Girls and boys" note="From learners' ID numbers. Learners without one are left out." rows={data.comparisons.gender} />
                            <CompareTable title="By type of assessment" note="Average when only that type of assessment counts." rows={data.comparisons.types} />
                        </Box>

                        {/* Tables */}
                        <Paper variant="outlined" sx={{ borderRadius: 2 }}>
                            <Tabs value={tab} onChange={(_e, v) => setTab(v)} variant="scrollable" scrollButtons="auto" sx={{ borderBottom: 1, borderColor: 'divider', px: 1 }}>
                                <Tab value="subjects" label={`Subjects (${data.subjects.length})`} />
                                <Tab value="classes" label={`Classes (${data.classes.length})`} />
                                <Tab value="pairs" label={`Class subjects (${data.pairs.length})`} />
                                {data.teachers.length > 0 && <Tab value="teachers" label={`Teachers (${data.teachers.length})`} />}
                                <Tab value="learners" label={`Learners (${data.learners.length})`} />
                                <Tab value="support" label={`Need support (${data.support.length})`} />
                            </Tabs>
                            <Typography variant="caption" color="text.secondary" display="block" sx={{ px: 2, pt: 1 }}>
                                {tab === 'subjects' && 'Click a subject to look at it on its own. T1–T4 show each term this year.'}
                                {tab === 'classes' && 'Click a class to look at it on its own. "vs grade" compares the class with every class in its grade.'}
                                {tab === 'pairs' && 'Each class and subject. "vs grade" compares it with every class that takes the same subject.'}
                                {tab === 'teachers' && 'Averages of the classes each teacher teaches. Read with care: classes differ.'}
                                {tab === 'support' && 'Learners below 40% in at least one subject, most subjects first.'}
                                {tab === 'learners' && 'Every learner in this view, ranked by their average across the subjects in view.'}
                            </Typography>
                            <Box sx={{ height: 560, p: 1 }}>
                                {tab === 'subjects' && (
                                    <DataGrid rows={data.subjects} columns={subjectColumns} density="compact" disableRowSelectionOnClick slots={{ toolbar: GridTools }} showToolbar
                                        onRowClick={(p) => { setSubjectId(String(p.id)); setGrade(''); setClassId(''); setTab('pairs'); }}
                                        initialState={{ columns: { columnVisibilityModel: { department: false, assessments: false } } }}
                                        sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }} localeText={{ noRowsLabel: 'No subjects in this view.' }} />
                                )}
                                {tab === 'classes' && (
                                    <DataGrid rows={data.classes} columns={classColumns} density="compact" disableRowSelectionOnClick slots={{ toolbar: GridTools }} showToolbar
                                        onRowClick={(p) => { setClassId(String(p.id)); setGrade(''); setSubjectId(''); setTab('pairs'); }}
                                        sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }} localeText={{ noRowsLabel: 'No classes in this view.' }} />
                                )}
                                {tab === 'pairs' && (
                                    <DataGrid rows={data.pairs} columns={pairColumns} density="compact" disableRowSelectionOnClick slots={{ toolbar: GridTools }} showToolbar
                                        initialState={{ sorting: { sortModel: [{ field: 'average', sort: 'asc' }] } }}
                                        sx={{ border: 0 }} localeText={{ noRowsLabel: 'No class subjects in this view.' }} />
                                )}
                                {tab === 'teachers' && (
                                    <DataGrid rows={data.teachers} columns={teacherColumns} density="compact" disableRowSelectionOnClick slots={{ toolbar: GridTools }} showToolbar
                                        sx={{ border: 0 }} localeText={{ noRowsLabel: 'No teachers in this view.' }} />
                                )}
                                {tab === 'learners' && (
                                    <DataGrid rows={data.learners} columns={learnerColumns} density="compact" disableRowSelectionOnClick slots={{ toolbar: GridTools }} showToolbar
                                        sx={{ border: 0 }} localeText={{ noRowsLabel: 'No learners in this view.' }} />
                                )}
                                {tab === 'support' && (
                                    <DataGrid rows={data.support} columns={supportColumns} density="compact" disableRowSelectionOnClick slots={{ toolbar: GridTools }} showToolbar
                                        sx={{ border: 0 }} localeText={{ noRowsLabel: 'No learner is below 40% in any subject. ' }} />
                                )}
                            </Box>
                        </Paper>

                        <Stack direction="row" gap={1} flexWrap="wrap" mt={2}>
                            <Chip size="small" variant="outlined" label="Weighted term marks, as on report cards (staff also see marks not yet released)" />
                            <Chip size="small" variant="outlined" label="50%+ and below 40% count each learner's average per subject" />
                            <Chip size="small" variant="outlined" label="Last year compares the same subjects and period" />
                        </Stack>
                    </Box>
                )}
            </Container>
        </PageTransition>
    );
}

function LeaderList({ title, note, rows, empty = 'No marks yet.' }: { title: string; note: string; rows: { id: string; name: string; detail: string; value: string }[]; empty?: string }) {
    return (
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
            <Typography variant="subtitle2" fontWeight={800}>{title}</Typography>
            <Typography variant="caption" color="text.secondary">{note}</Typography>
            {rows.length === 0 ? (
                <Typography variant="body2" color="text.secondary" mt={1}>{empty}</Typography>
            ) : (
                <Stack mt={1} divider={<Box sx={{ borderBottom: 1, borderColor: 'divider' }} />}>
                    {rows.map((r, i) => (
                        <Box key={r.id} display="flex" alignItems="center" gap={1.5} py={0.75}>
                            <Typography variant="body2" fontWeight={800} color="text.secondary" sx={{ width: 22, textAlign: 'right' }}>{i + 1}</Typography>
                            <Box flexGrow={1} minWidth={0}>
                                <Typography variant="body2" fontWeight={700} noWrap>{r.name}</Typography>
                                <Typography variant="caption" color="text.secondary" noWrap display="block">{r.detail}</Typography>
                            </Box>
                            <Typography variant="body2" fontWeight={800}>{r.value}</Typography>
                        </Box>
                    ))}
                </Stack>
            )}
        </Paper>
    );
}
