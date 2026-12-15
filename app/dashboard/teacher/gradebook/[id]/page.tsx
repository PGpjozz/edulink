'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import {
    Container,
    Typography,
    Box,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Button,
    CircularProgress,
    Tooltip,
    Alert,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Select,
    MenuItem,
    Chip,
} from '@mui/material';
import { FileDownload, Refresh, Save } from '@mui/icons-material';
import { useParams } from 'next/navigation';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import ContentPanel from '@/app/components/ui/ContentPanel';
import { toPercent, weightedAverage } from '@/lib/grading';
import { useSchoolTermDefault } from '@/app/components/useSchoolTerm';
import { normaliseMark, useMarkGrid, useUnsavedWarning } from '@/app/components/useMarkGrid';
import { useExcelDownload } from '@/app/components/useExcelDownload';

type Assessment = {
    id: string;
    title: string;
    type: string;
    weight: number;
    totalMarks: number;
    term: number;
    year: number;
    released: boolean;
};
type Learner = {
    id: string;
    classId?: string | null;
    class?: { id: string; name: string } | null;
    user: { firstName: string; lastName: string; idNumber?: string | null };
};
type Grade = { learnerId: string; assessmentId: string; score: number };
type GradebookData = {
    subject?: { name: string; grade: string };
    classes?: { id: string; name: string }[];
    assessments: Assessment[];
    learners: Learner[];
    grades: Grade[];
};

const currentTerm = () => {
    const m = new Date().getMonth() + 1;
    return m <= 3 ? 1 : m <= 6 ? 2 : m <= 9 ? 3 : 4;
};


export default function MasterGradebook() {
    const params = useParams();
    const subjectId = params.id as string;
    const year = new Date().getFullYear();

    const [data, setData] = useState<GradebookData | null>(null);
    const [scores, setScores] = useState<Record<string, string>>({});
    const [savedScores, setSavedScores] = useState<Record<string, string>>({});
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [termFilter, setTermFilter] = useState<number | 'all'>(currentTerm());
    const [classFilter, setClassFilter] = useState('all');
    const markTermChosen = useSchoolTermDefault<number | 'all'>(setTermFilter, (t) => t);

    const cellKey = (learnerId: string, assessmentId: string) => `${learnerId}:${assessmentId}`;

    const fetchData = useCallback(async (quiet = false) => {
        if (!quiet) setLoading(true);
        try {
            const res = await fetch(`/api/subjects/${subjectId}/grades?year=${year}`);
            if (!res.ok) throw new Error(await res.text());
            const json: GradebookData = await res.json();
            setData(json);
            const next: Record<string, string> = {};
            json.grades?.forEach((g) => {
                next[`${g.learnerId}:${g.assessmentId}`] = String(g.score);
            });
            setScores(next);
            setSavedScores(next);
        } catch (err) {
            console.error('Error fetching master gradebook:', err);
            setData(null);
        } finally {
            setLoading(false);
        }
    }, [subjectId, year]);

    useEffect(() => {
        if (subjectId) fetchData();
    }, [subjectId, fetchData]);

    const assessments = useMemo(
        () =>
            (data?.assessments ?? []).filter((a) =>
                termFilter === 'all' ? a.year === year : a.year === year && a.term === termFilter
            ),
        [data, termFilter, year]
    );

    const learners = useMemo(
        () =>
            (data?.learners ?? []).filter((l) => classFilter === 'all' || l.classId === classFilter),
        [data, classFilter]
    );

    const dirtyCount = useMemo(
        () =>
            [...new Set([...Object.keys(scores), ...Object.keys(savedScores)])].filter(
                (k) => (scores[k] ?? '').trim() !== (savedScores[k] ?? '')
            ).length,
        [scores, savedScores]
    );
    useUnsavedWarning(dirtyCount > 0);

    const grid = useMarkGrid({
        rows: learners.length,
        cols: assessments.length,
        onPaste: (row, col, block) => {
            setScores((current) => {
                const next = { ...current };
                block.forEach((cells, r) =>
                    cells.forEach((value, c) => {
                        const learner = learners[row + r];
                        const a = assessments[col + c];
                        if (learner && a) next[cellKey(learner.id, a.id)] = normaliseMark(value);
                    })
                );
                return next;
            });
            const n = block.reduce((sum, r) => sum + r.length, 0);
            setMessage({ type: 'success', text: `Pasted ${n} mark(s). Check them, then save.` });
        },
    });

    const cellError = (raw: string | undefined, total: number): string | null => {
        if (raw === undefined || raw.trim() === '') return null;
        const n = Number(raw);
        if (!Number.isFinite(n)) return 'Not a number';
        if (n < 0) return 'Cannot be negative';
        if (n > total) return `Max ${total}`;
        return null;
    };

    const termMark = (learnerId: string): number | null => {
        const avg = weightedAverage(
            assessments.map((a) => {
                const raw = scores[cellKey(learnerId, a.id)];
                const score = raw === undefined || raw.trim() === '' ? null : Number(raw);
                return {
                    percent: score == null || cellError(raw, a.totalMarks) ? null : toPercent(score, a.totalMarks),
                    weight: a.weight,
                };
            })
        );
        return avg == null ? null : Math.round(avg);
    };

    const errorCount = useMemo(() => {
        if (!data) return 0;
        let n = 0;
        for (const l of data.learners) {
            for (const a of data.assessments) {
                if (cellError(scores[cellKey(l.id, a.id)], a.totalMarks)) n++;
            }
        }
        return n;
    }, [data, scores]);

    const saveGrades = async () => {
        if (!data) return;
        setMessage(null);
        if (errorCount > 0) {
            setMessage({ type: 'error', text: `Fix the ${errorCount} mark(s) shown in red first.` });
            return;
        }
        setSaving(true);
        let savedCount = 0;
        try {
            for (const assessment of data.assessments) {
                const grades = data.learners.flatMap((learner) => {
                    const key = cellKey(learner.id, assessment.id);
                    const now = (scores[key] ?? '').trim();
                    const before = savedScores[key] ?? '';
                    if (now === before) return [];
                    return [{ learnerId: learner.id, score: now === '' ? null : Number(now) }];
                });
                if (grades.length === 0) continue;
                const res = await fetch('/api/grades', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ assessmentId: assessment.id, grades }),
                });
                if (!res.ok) throw new Error(`"${assessment.title}" was not saved.`);
                savedCount += grades.length;
            }
            setMessage({
                type: 'success',
                text: savedCount ? `Saved ${savedCount} change(s).` : 'Nothing new to save.',
            });
            await fetchData(true);
        } catch (err) {
            setMessage({
                type: 'error',
                text: `${err instanceof Error ? err.message : 'Marks were not saved.'} Changes before it were saved. Try again.`,
            });
        } finally {
            setSaving(false);
        }
    };

    const excel = useExcelDownload();
    const exportExcel = () => {
        if (!data) return;
        const period = termFilter === 'all' ? `${year}` : `Term ${termFilter} ${year}`;
        const subject = data.subject?.name ?? 'Gradebook';
        const markOf = (v: string | number | undefined) => {
            if (v === undefined || v === '') return '';
            const n = Number(String(v).replace(',', '.'));
            return Number.isFinite(n) ? n : String(v);
        };
        excel({
            fileName: `${subject} ${period} marks`,
            sheets: [{
                name: subject,
                title: `${subject}: marks for ${period}`,
                columns: [
                    { header: 'Surname', type: 'text' },
                    { header: 'First name', type: 'text' },
                    { header: 'ID number', type: 'text' },
                    { header: 'Class', type: 'text' },
                    ...assessments.map((a) => ({ header: `${a.title}\n(out of ${a.totalMarks}, weight ${a.weight})`, type: 'number' as const })),
                    { header: termFilter === 'all' ? 'Year mark %' : `Term ${termFilter} mark %`, type: 'percent' as const },
                ],
                rows: learners.map((l) => [
                    l.user.lastName,
                    l.user.firstName,
                    l.user.idNumber ?? '',
                    l.class?.name ?? '',
                    ...assessments.map((a) => markOf(scores[cellKey(l.id, a.id)])),
                    termMark(l.id) ?? '',
                ]),
            }],
        });
    };

    if (loading) return <Box display="flex" justifyContent="center" py={10}><CircularProgress /></Box>;
    if (!data) return <Alert severity="error">Failed to load the gradebook.</Alert>;

    const periodLabel = termFilter === 'all' ? `Year ${year}` : `Term ${termFilter}`;

    return (
        <PageTransition>
            <Container maxWidth="xl">
                <PageHeader
                    title={data.subject ? `${data.subject.name} gradebook` : 'Master gradebook'}
                    subtitle="Enter a mark in any cell. Empty means not marked yet. The term mark is weighted by each assessment's weight."
                    breadcrumbs={[
                        { label: 'Gradebook', href: '/dashboard/teacher/gradebook' },
                        { label: 'Subject grades' },
                    ]}
                    actions={
                        <Box display="flex" gap={1}>
                            <Button startIcon={<Refresh />} onClick={() => fetchData()} disabled={saving}>Refresh</Button>
                            <Button variant="outlined" startIcon={<FileDownload />} onClick={exportExcel}>Download Excel</Button>
                            <Button variant="contained" startIcon={<Save />} onClick={saveGrades} disabled={saving}>
                                {saving ? 'Saving...' : dirtyCount ? `Save ${dirtyCount} change(s)` : 'Save marks'}
                            </Button>
                        </Box>
                    }
                />

                {message && (
                    <Alert severity={message.type} sx={{ mb: 2 }} onClose={() => setMessage(null)}>
                        {message.text}
                    </Alert>
                )}

                <Box display="flex" gap={2} mb={2} flexWrap="wrap" alignItems="center">
                    <ToggleButtonGroup
                        size="small"
                        exclusive
                        value={termFilter}
                        onChange={(_, v) => { if (v !== null) { markTermChosen(); setTermFilter(v); } }}
                    >
                        {[1, 2, 3, 4].map((t) => (
                            <ToggleButton key={t} value={t}>Term {t}</ToggleButton>
                        ))}
                        <ToggleButton value="all">Year</ToggleButton>
                    </ToggleButtonGroup>
                    {(data.classes?.length ?? 0) > 1 && (
                        <Select size="small" value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
                            <MenuItem value="all">All classes</MenuItem>
                            {data.classes!.map((c) => (
                                <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>
                            ))}
                        </Select>
                    )}
                </Box>

                <ContentPanel noPadding>
                    {assessments.length === 0 ? (
                        <Typography color="text.secondary" sx={{ p: 4, textAlign: 'center' }}>
                            No assessments in {periodLabel.toLowerCase()} yet.
                        </Typography>
                    ) : (
                        <TableContainer ref={grid.ref} sx={{ overflowX: 'auto', maxHeight: '70vh' }}>
                            <Table size="small" stickyHeader>
                                <TableHead sx={{ bgcolor: 'action.hover' }}>
                                    <TableRow>
                                        <TableCell sx={{ fontWeight: 'bold', minWidth: 200 }}>Learner</TableCell>
                                        {assessments.map((a) => (
                                            <TableCell key={a.id} align="center" sx={{ fontWeight: 'bold', minWidth: 100 }}>
                                                <Tooltip title={`${a.type} · weight ${a.weight}${a.released ? '' : ' · hidden from learners'}`}>
                                                    <Box>
                                                        <Typography variant="body2" fontWeight="bold">{a.title}</Typography>
                                                        <Typography variant="caption" color="text.secondary">
                                                            /{a.totalMarks} · w{a.weight}
                                                        </Typography>
                                                        {!a.released && (
                                                            <Box><Chip size="small" color="warning" label="Hidden" sx={{ mt: 0.5 }} /></Box>
                                                        )}
                                                    </Box>
                                                </Tooltip>
                                            </TableCell>
                                        ))}
                                        <TableCell align="center" sx={{ fontWeight: 'bold', minWidth: 90 }}>
                                            {termFilter === 'all' ? 'Year mark' : 'Term mark'}
                                        </TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {learners.map((learner, rowIndex) => {
                                        const mark = termMark(learner.id);
                                        return (
                                            <TableRow key={learner.id} hover>
                                                <TableCell
                                                    component="th"
                                                    scope="row"
                                                    sx={{ fontWeight: 'medium', position: 'sticky', left: 0, zIndex: 1, bgcolor: 'background.paper', minWidth: 160 }}
                                                >
                                                    {learner.user.firstName} {learner.user.lastName}
                                                    {learner.class && (
                                                        <Typography variant="caption" color="text.secondary" display="block">
                                                            {learner.class.name}
                                                        </Typography>
                                                    )}
                                                </TableCell>
                                                {assessments.map((a, colIndex) => {
                                                    const key = cellKey(learner.id, a.id);
                                                    const err = cellError(scores[key], a.totalMarks);
                                                    return (
                                                        <TableCell key={a.id} align="center">
                                                            <Tooltip title={err ?? ''} disableHoverListener={!err}>
                                                                <TextField
                                                                    size="small"
                                                                    placeholder="—"
                                                                    error={!!err}
                                                                    value={scores[key] ?? ''}
                                                                    onChange={(e) =>
                                                                        setScores((current) => ({ ...current, [key]: normaliseMark(e.target.value) }))
                                                                    }
                                                                    onKeyDown={grid.cellProps(rowIndex, colIndex).onKeyDown}
                                                                    onPaste={grid.cellProps(rowIndex, colIndex).onPaste}
                                                                    inputProps={{
                                                                        inputMode: 'decimal',
                                                                        'data-mark-cell': `${rowIndex}:${colIndex}`,
                                                                        'aria-label': `${a.title} mark for ${learner.user.firstName} ${learner.user.lastName}, out of ${a.totalMarks}`,
                                                                    }}
                                                                    sx={{ width: 88 }}
                                                                />
                                                            </Tooltip>
                                                        </TableCell>
                                                    );
                                                })}
                                                <TableCell align="center">
                                                    {mark == null ? (
                                                        <Typography color="text.secondary">—</Typography>
                                                    ) : (
                                                        <Typography fontWeight="bold" color={mark >= 50 ? 'success.main' : 'error.main'}>
                                                            {mark}%
                                                        </Typography>
                                                    )}
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    )}
                    {assessments.length > 0 && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 2, py: 1.5 }}>
                            Tip: Enter moves to the next learner. You can paste a column of marks copied from Excel or Google Sheets.
                        </Typography>
                    )}
                </ContentPanel>
            </Container>
        </PageTransition>
    );
}
