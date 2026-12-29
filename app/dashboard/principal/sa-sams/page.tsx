'use client';

import { useEffect, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    CircularProgress,
    Container,
    FormControl,
    InputLabel,
    MenuItem,
    Paper,
    Select,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from '@mui/material';
import { Download, Print } from '@mui/icons-material';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import { useSchoolTermDefault } from '@/app/components/useSchoolTerm';
import { toCsv } from '@/lib/csv';
import type { OurTask } from '@/lib/sasams-sheet';
import { useExcelDownload } from '@/app/components/useExcelDownload';

import SaSamsFiller from '@/app/components/SaSamsFiller';
import HelpPanel from '@/app/components/ui/HelpPanel';
type Schedule = {
    title: string;
    fileName: string;
    columns: string[];
    rows: (string | number)[][];
    subjects?: { id: string; name: string }[];
    learnerIds?: string[];
    assessments?: OurTask[];
};

export default function MarkSchedulesPage() {
    const year = new Date().getFullYear();
    const [classes, setClasses] = useState<{ id: string; name: string; grade: string }[]>([]);
    const [classId, setClassId] = useState('');
    const [subjectId, setSubjectId] = useState('');
    const [term, setTerm] = useState(1);
    const markTermChosen = useSchoolTermDefault<number>(setTerm, (t) => t);
    const [subjects, setSubjects] = useState<{ id: string; name: string }[]>([]);
    const [data, setData] = useState<Schedule | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        fetch('/api/classes')
            .then((r) => (r.ok ? r.json() : []))
            .then((d) => {
                const list = (Array.isArray(d) ? d : d.classes ?? []).map((c: { id: string; name: string; grade: string }) => ({
                    id: c.id,
                    name: c.name,
                    grade: c.grade,
                }));
                setClasses(list);
                if (list[0]) setClassId(list[0].id);
            });
    }, []);

    useEffect(() => {
        if (!classId) return;
        setLoading(true);
        setError('');
        const qs = new URLSearchParams({ classId, term: String(term), year: String(year) });
        if (subjectId) qs.set('subjectId', subjectId);
        fetch(`/api/mark-schedule?${qs}`)
            .then(async (r) => {
                if (!r.ok) throw new Error((await r.text()) || 'Could not load');
                return r.json();
            })
            .then((d: Schedule) => {
                setData(d);
                if (d.subjects) setSubjects(d.subjects);
            })
            .catch((e) => {
                setData(null);
                setError(e.message);
            })
            .finally(() => setLoading(false));
    }, [classId, subjectId, term, year]);

    const excel = useExcelDownload();
    const downloadExcelFile = () => {
        if (!data) return;
        excel({
            fileName: data.fileName,
            sheets: [{
                name: classes.find((c) => c.id === classId)?.name ?? 'Marks',
                title: data.title,
                columns: data.columns.map((c) => ({
                    header: c,
                    type: /id\s*(number|no)|surname|name/i.test(c) ? ('text' as const) : ('auto' as const),
                })),
                rows: data.rows,
            }],
        });
    };

    /** Plain CSV, for systems that only take CSV. */
    const downloadCsv = () => {
        if (!data) return;
        const blob = new Blob(['\uFEFF' + toCsv([data.columns, ...data.rows])], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${data.fileName.replace(/[^\w-]+/g, '_')}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <PageTransition>
            <Container maxWidth="xl">
                <PageHeader
                    title="Mark schedules"
                    subtitle="Term marks per class or per subject, with ID numbers, ready to paste into a SA-SAMS mark sheet, print or file."
                    actions={
                        <Box display="flex" gap={1} className="no-print">
                            <Button startIcon={<Print />} onClick={() => window.print()} disabled={!data}>Print</Button>
                            <Button startIcon={<Download />} onClick={downloadCsv} disabled={!data}>
                                CSV
                            </Button>
                            <Button variant="contained" startIcon={<Download />} onClick={downloadExcelFile} disabled={!data}>
                                Download Excel
                            </Button>
                        </Box>
                    }
                />

                <Box className="no-print">
                    <HelpPanel id="sa-sams">
                        <ol>
                            <li>Pick a class and term. Leave Subject empty for the class schedule (every subject&apos;s term mark), or pick a subject to see each task.</li>
                            <li>Check the marks, then Download Excel or Print. CSV is there for systems that only take CSV files.</li>
                            <li>To get the marks into SA-SAMS without retyping them, pick a subject and use <strong>Fill a SA-SAMS mark sheet</strong> below. You can also capture them by hand from the schedule.</li>
                        </ol>
                        Term marks are weighted averages of the term&apos;s tasks, using the weights set on each assessment.
                    </HelpPanel>
                </Box>

                <Box display="flex" gap={2} flexWrap="wrap" alignItems="center" mb={2} className="no-print">
                    <FormControl size="small" sx={{ minWidth: 160 }}>
                        <InputLabel>Class</InputLabel>
                        <Select value={classId} label="Class" onChange={(e) => { setClassId(e.target.value); setSubjectId(''); }}>
                            {classes.map((c) => (
                                <MenuItem key={c.id} value={c.id}>{c.name} (Gr {c.grade})</MenuItem>
                            ))}
                        </Select>
                    </FormControl>
                    <FormControl size="small" sx={{ minWidth: 220 }}>
                        <InputLabel>Schedule</InputLabel>
                        <Select value={subjectId} label="Schedule" onChange={(e) => setSubjectId(e.target.value)}>
                            <MenuItem value="">Whole class (all subjects)</MenuItem>
                            {subjects.map((s) => (
                                <MenuItem key={s.id} value={s.id}>{s.name}: every task</MenuItem>
                            ))}
                        </Select>
                    </FormControl>
                    <ToggleButtonGroup size="small" exclusive value={term} onChange={(_, v) => { if (v) { markTermChosen(); setTerm(v); } }}>
                        {[1, 2, 3, 4].map((t) => (
                            <ToggleButton key={t} value={t}>Term {t}</ToggleButton>
                        ))}
                    </ToggleButtonGroup>
                </Box>

                <Alert severity="info" sx={{ mb: 2 }} className="no-print">
                    Term marks are weighted by each assessment&apos;s weight, including marks not yet released to parents.
                    Empty cells mean no mark has been captured.
                </Alert>

                {!loading && data?.learnerIds && data.assessments && (
                    <SaSamsFiller
                        key={`${classId}-${subjectId}-${term}`}
                        title={data.title}
                        term={term}
                        tasks={data.assessments}
                        learners={data.learnerIds.map((id, i) => ({
                            id,
                            surname: String(data.rows[i][0]),
                            firstName: String(data.rows[i][1]),
                            scores: data.assessments!.map((_, j) => {
                                const v = data.rows[i][3 + j];
                                return typeof v === 'number' ? v : null;
                            }),
                        }))}
                    />
                )}

                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                {loading ? (
                    <Box display="flex" justifyContent="center" py={8}><CircularProgress /></Box>
                ) : data ? (
                    <Paper variant="outlined" sx={{ borderRadius: 2 }}>
                        <Typography variant="h6" fontWeight={700} sx={{ p: 2 }}>{data.title}</Typography>
                        <TableContainer>
                            <Table size="small">
                                <TableHead>
                                    <TableRow>
                                        {data.columns.map((c) => (
                                            <TableCell key={c} sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{c}</TableCell>
                                        ))}
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {data.rows.map((r, i) => (
                                        <TableRow key={i}>
                                            {r.map((v, j) => (
                                                <TableCell key={j} align={j < 3 ? 'left' : 'center'}>{v === '' ? '—' : v}</TableCell>
                                            ))}
                                        </TableRow>
                                    ))}
                                    {data.rows.length === 0 && (
                                        <TableRow>
                                            <TableCell colSpan={data.columns.length} align="center" sx={{ py: 4, color: 'text.secondary' }}>
                                                No learners in this class.
                                            </TableCell>
                                        </TableRow>
                                    )}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    </Paper>
                ) : null}
            </Container>
        </PageTransition>
    );
}
