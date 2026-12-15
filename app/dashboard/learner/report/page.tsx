'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Container,
    FormControl,
    InputLabel,
    MenuItem,
    Paper,
    Select,
    Stack,
    Typography,
} from '@mui/material';
import { ArrowBack, FileDownload, Print } from '@mui/icons-material';
import { useRouter, useSearchParams } from 'next/navigation';
import ReportCard, { combineReport, type ReportColumn, type ReportPeriodData } from '@/app/components/ReportCard';
import { useSchoolTermDefault } from '@/app/components/useSchoolTerm';
import { useExcelDownload } from '@/app/components/useExcelDownload';
import { useFeedback } from '@/app/components/ui/Feedback';

const PERIODS = ['1', '2', '3', '4', 'year'] as const;
type Period = (typeof PERIODS)[number];

const currentTerm = (): Period => {
    const m = new Date().getMonth() + 1;
    return m <= 3 ? '1' : m <= 6 ? '2' : m <= 9 ? '3' : '4';
};

const periodLabel = (p: Period) => (p === 'year' ? 'Full year' : `Term ${p}`);

function initialPeriods(params: URLSearchParams): Period[] | null {
    const raw = params.get('terms') ?? params.get('term');
    if (!raw) return null;
    const picked = raw.split(',').filter((t): t is Period => (PERIODS as readonly string[]).includes(t));
    return picked.length ? picked : null;
}

function LearnerReportPageInner() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const excel = useExcelDownload();
    const { toast } = useFeedback();
    const childId = searchParams.get('childId');

    const [periods, setPeriods] = useState<Period[]>(() => initialPeriods(searchParams) ?? [currentTerm()]);
    const [year, setYear] = useState<number | null>(() => {
        const y = Number(searchParams.get('year'));
        return Number.isInteger(y) && y > 2000 ? y : null;
    });
    const [years, setYears] = useState<number[]>([]);
    const [results, setResults] = useState<Partial<Record<Period, ReportPeriodData>>>({});
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const markPeriodChosen = useSchoolTermDefault<string>(
        (v) => { if (!initialPeriods(searchParams)) setPeriods([v as Period]); },
        (t) => String(t)
    );

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError('');
        Promise.all(
            periods.map(async (p) => {
                const qs = new URLSearchParams();
                if (childId) qs.set('childId', childId);
                qs.set('term', p);
                if (year) qs.set('year', String(year));
                const res = await fetch(`/api/learner/report?${qs.toString()}`);
                if (!res.ok) throw new Error((await res.text()) || 'Could not load the report');
                return [p, (await res.json()) as ReportPeriodData] as const;
            })
        )
            .then((pairs) => {
                if (cancelled) return;
                setResults(Object.fromEntries(pairs));
                const ys = pairs[0]?.[1].years;
                if (ys?.length) setYears(ys);
            })
            .catch((err) => {
                if (cancelled) return;
                setResults({});
                setError(err instanceof Error ? err.message : 'Could not load the report');
            })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [childId, periods, year]);

    const columns: ReportColumn[] = useMemo(
        () => PERIODS.filter((p) => periods.includes(p) && results[p]).map((p) => ({ key: p, label: results[p]!.term, data: results[p]! })),
        [periods, results]
    );

    const toggle = (p: Period) => {
        markPeriodChosen();
        setPeriods((prev) => {
            if (prev.includes(p)) return prev.length > 1 ? prev.filter((x) => x !== p) : prev;
            return PERIODS.filter((x) => x === p || prev.includes(x));
        });
    };
    const allTerms = () => { markPeriodChosen(); setPeriods(['1', '2', '3', '4', 'year']); };

    const downloadExcel = async () => {
        if (!columns.length) return;
        const first = columns[0].data;
        const r = combineReport(columns);
        const periodCols = columns.map((c) => ({ header: c.data.period.term != null ? `Term ${c.data.period.term} (%)` : 'Year (%)', type: 'number' as const }));
        try {
            await excel({
                fileName: `Report ${first.learner.name} ${first.period.year} ${columns.map((c) => (c.data.period.term != null ? `T${c.data.period.term}` : 'Year')).join(' ')}`,
                sheets: [
                    {
                        name: 'Report',
                        title: `${first.learner.name}: Grade ${first.learner.grade} ${first.learner.className}, ${columns.map((c) => c.label).join(' · ')}`,
                        subtitle: [first.learner.schoolName, first.classTeacher ? `Class teacher: ${first.classTeacher}` : null].filter(Boolean).join(' · '),
                        columns: [
                            { header: 'Subject' },
                            ...periodCols,
                            ...(r.showChange ? [{ header: 'Change', type: 'number' as const }] : []),
                            { header: 'CAPS level', type: 'number' },
                            { header: 'Comment', width: 60 },
                        ],
                        rows: [
                            ...r.rows.map((row) => [row.name, ...row.marks, ...(r.showChange ? [row.change] : []), row.level, row.comment ?? '']),
                            ['Average', ...columns.map((c) => c.data.stats.overallAverage), ...(r.showChange ? [null] : []), null, ''],
                            ['Attendance (%)', ...columns.map((c) => c.data.stats.attendanceRate), ...(r.showChange ? [null] : []), null, ''],
                            ['Days absent', ...columns.map((c) => (c.data.stats.daysMarked ? c.data.stats.daysAbsent ?? 0 : null)), ...(r.showChange ? [null] : []), null, ''],
                            ...(r.generalComment ? [[`Class teacher's comment`, ...columns.map(() => null), ...(r.showChange ? [null] : []), null, r.generalComment]] : []),
                        ],
                    },
                ],
            });
        } catch {
            toast('Could not prepare the download', { severity: 'error' });
        }
    };

    return (
        <Container maxWidth="xl" sx={{ mt: 4, mb: 8 }}>
            <Box mb={2} display="flex" alignItems="center" gap={2} flexWrap="wrap" className="no-print">
                <Button startIcon={<ArrowBack />} onClick={() => router.back()}>Back</Button>
                <Typography variant="h5" fontWeight="bold" sx={{ flexGrow: 1 }}>Report card</Typography>
            </Box>

            <Paper variant="outlined" className="no-print" sx={{ p: 2, mb: 3, maxWidth: 1050, mx: 'auto', borderRadius: 3 }}>
                <Box display="flex" gap={2} flexWrap="wrap" alignItems="center" justifyContent="space-between">
                    <Box>
                        <Typography variant="subtitle2" gutterBottom>Show on the report</Typography>
                        <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
                            {PERIODS.map((p) => (
                                <Chip
                                    key={p}
                                    label={periodLabel(p)}
                                    clickable
                                    color={periods.includes(p) ? 'primary' : 'default'}
                                    variant={periods.includes(p) ? 'filled' : 'outlined'}
                                    onClick={() => toggle(p)}
                                />
                            ))}
                            <Button size="small" onClick={allTerms}>All</Button>
                            {years.length > 1 && (
                                <FormControl size="small" sx={{ minWidth: 110, ml: 1 }}>
                                    <InputLabel>Year</InputLabel>
                                    <Select value={year ?? columns[0]?.data.period.year ?? ''} label="Year" onChange={(e) => setYear(Number(e.target.value))}>
                                        {years.map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
                                    </Select>
                                </FormControl>
                            )}
                        </Stack>
                    </Box>
                    <Stack direction="row" gap={1} flexWrap="wrap">
                        <Button variant="contained" startIcon={<Print />} onClick={() => window.print()} disabled={loading || !columns.length}>
                            Print or save as PDF
                        </Button>
                        <Button variant="outlined" startIcon={<FileDownload />} onClick={downloadExcel} disabled={loading || !columns.length}>
                            Excel
                        </Button>
                    </Stack>
                </Box>
                <Typography variant="caption" color="text.secondary" display="block" mt={1}>
                    Pick one term, several terms side by side, or the full year. To save a PDF, choose &quot;Save as PDF&quot; in the print window.
                </Typography>
            </Paper>

            {loading && (
                <Box display="flex" justifyContent="center" py={10}>
                    <CircularProgress />
                </Box>
            )}
            {error && !loading && <Alert severity="error" sx={{ maxWidth: 1050, mx: 'auto' }}>{error}</Alert>}
            {!loading && !error && <ReportCard columns={columns} />}
        </Container>
    );
}

export default function LearnerReportPage() {
    return (
        <Suspense fallback={null}>
            <LearnerReportPageInner />
        </Suspense>
    );
}
