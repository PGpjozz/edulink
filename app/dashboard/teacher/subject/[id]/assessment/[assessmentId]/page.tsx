'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import {
    Box,
    Container,
    Typography,
    Button,
    TextField,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Avatar,
    Alert,
    Chip,
    InputAdornment,
    Link as MuiLink,
    FormControlLabel,
    Switch,
    MenuItem,
    Select,
} from '@mui/material';
import { Save as SaveIcon, ArrowBack as ArrowBackIcon } from '@mui/icons-material';
import { useRouter, useParams } from 'next/navigation';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import ContentPanel from '@/app/components/ui/ContentPanel';
import LoadingSkeleton from '@/app/components/ui/LoadingSkeleton';
import { normaliseMark, useMarkGrid, useUnsavedWarning } from '@/app/components/useMarkGrid';
import { formatDate } from '@/lib/format';
import EmptyState from '@/app/components/ui/EmptyState';

type Learner = {
    id: string;
    classId?: string | null;
    class?: { id: string; name: string } | null;
    user: { firstName: string; lastName: string };
};
type GradeItem = { learnerId: string; score: number; comments?: string | null };
type Submission = { learnerId: string; fileUrl: string; submittedAt: string };
type Assessment = {
    id: string;
    title: string;
    type: string;
    totalMarks: number;
    weight: number;
    term: number;
    year: number;
    released: boolean;
    subject?: { name: string; grade: string };
};

function checkMark(raw: string, total: number): string | null {
    if (raw.trim() === '') return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return 'Not a number';
    if (n < 0) return 'Cannot be negative';
    if (n > total) return `Max ${total}`;
    return null;
}

export default function AssessmentGrading() {
    const router = useRouter();
    const params = useParams();
    const { id: subjectId, assessmentId } = params as { id: string; assessmentId: string };

    const [assessment, setAssessment] = useState<Assessment | null>(null);
    const [learners, setLearners] = useState<Learner[]>([]);
    const [marks, setMarks] = useState<Record<string, string>>({});
    const [comments, setComments] = useState<Record<string, string>>({});
    const [saved, setSaved] = useState<Record<string, { mark: string; comment: string }>>({});
    const [submissions, setSubmissions] = useState<Record<string, Submission>>({});
    const [classFilter, setClassFilter] = useState('all');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const load = useCallback(async () => {
        try {
            const [assessmentRes, gradesRes, learnersRes, subsRes] = await Promise.all([
                fetch(`/api/assessments/${assessmentId}`),
                fetch(`/api/grades?assessmentId=${assessmentId}`),
                fetch(`/api/subjects/${subjectId}/learners?assessmentId=${assessmentId}`),
                fetch(`/api/assessments/${assessmentId}/submissions`),
            ]);

            if (assessmentRes.ok) setAssessment(await assessmentRes.json());

            if (learnersRes.ok) {
                const data = await learnersRes.json();
                if (Array.isArray(data)) setLearners(data);
            }

            if (gradesRes.ok) {
                const data: GradeItem[] = await gradesRes.json();
                if (Array.isArray(data)) {
                    const m: Record<string, string> = {};
                    const c: Record<string, string> = {};
                    const s: Record<string, { mark: string; comment: string }> = {};
                    data.forEach((g) => {
                        m[g.learnerId] = String(g.score);
                        c[g.learnerId] = g.comments || '';
                        s[g.learnerId] = { mark: String(g.score), comment: g.comments || '' };
                    });
                    setMarks(m);
                    setComments(c);
                    setSaved(s);
                }
            }

            if (subsRes.ok) {
                const data: Submission[] = await subsRes.json();
                if (Array.isArray(data)) {
                    const map: Record<string, Submission> = {};
                    data.forEach((s) => (map[s.learnerId] = s));
                    setSubmissions(map);
                }
            }
        } catch {
            setMessage({ type: 'error', text: 'Could not load this assessment.' });
        } finally {
            setLoading(false);
        }
    }, [assessmentId, subjectId]);

    useEffect(() => {
        load();
    }, [load]);

    const total = assessment?.totalMarks ?? 100;

    const errors = useMemo(() => {
        const out: Record<string, string> = {};
        for (const l of learners) {
            const err = checkMark(marks[l.id] ?? '', total);
            if (err) out[l.id] = err;
        }
        return out;
    }, [learners, marks, total]);

    const classes = useMemo(() => {
        const map = new Map<string, string>();
        learners.forEach((l) => l.class && map.set(l.class.id, l.class.name));
        return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    }, [learners]);
    const visible = classFilter === 'all' ? learners : learners.filter((l) => l.classId === classFilter);

    const changed = learners.filter((l) => {
        const mark = (marks[l.id] ?? '').trim();
        const comment = (comments[l.id] ?? '').trim();
        const before = saved[l.id];
        if (!before) return mark !== '';
        return mark !== before.mark || comment !== before.comment;
    });

    useUnsavedWarning(changed.length > 0);

    // Column 0 = mark, column 1 = feedback.
    const grid = useMarkGrid({
        rows: visible.length,
        cols: 2,
        onPaste: (row, col, block) => {
            const m = { ...marks };
            const c = { ...comments };
            block.forEach((cells, r) => {
                const learner = visible[row + r];
                if (!learner) return;
                cells.forEach((value, k) => {
                    if (col + k === 0) m[learner.id] = normaliseMark(value);
                    else if (col + k === 1) c[learner.id] = value.slice(0, 1000);
                });
            });
            setMarks(m);
            setComments(c);
            setMessage({ type: 'success', text: `Pasted ${block.length} row(s). Check them, then save.` });
        },
    });

    const stats = useMemo(() => {
        const nums = learners
            .map((l) => marks[l.id])
            .filter((v) => v !== undefined && v.trim() !== '' && Number.isFinite(Number(v)))
            .map((v) => (Number(v) / total) * 100);
        if (nums.length === 0) return null;
        return {
            count: nums.length,
            avg: Math.round(nums.reduce((a, b) => a + b, 0) / nums.length),
            passed: nums.filter((p) => p >= 50).length,
        };
    }, [learners, marks, total]);

    const handleSave = async () => {
        setMessage(null);
        if (Object.keys(errors).length > 0) {
            setMessage({ type: 'error', text: 'Fix the marks shown in red first.' });
            return;
        }
        if (changed.length === 0) {
            setMessage({ type: 'success', text: 'Nothing new to save.' });
            return;
        }

        setSaving(true);
        const payload = changed.map((l) => {
            const mark = (marks[l.id] ?? '').trim();
            return {
                learnerId: l.id,
                score: mark === '' ? null : Number(mark),
                comments: comments[l.id] ?? '',
            };
        });

        try {
            const res = await fetch('/api/grades', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ assessmentId, grades: payload }),
            });

            if (!res.ok) {
                let text = 'Marks were not saved.';
                try {
                    const body = await res.json();
                    if (Array.isArray(body?.problems)) {
                        const names = body.problems
                            .map((p: { learnerId: string; error: string }) => {
                                const l = learners.find((x) => x.id === p.learnerId);
                                return `${l ? `${l.user.firstName} ${l.user.lastName}` : 'A learner'}: ${p.error}`;
                            })
                            .slice(0, 5);
                        text = `Marks were not saved. ${names.join('; ')}`;
                    }
                } catch {
                    // plain-text error
                }
                throw new Error(text);
            }
            const removed = payload.filter((p) => p.score === null).length;
            setMessage({
                type: 'success',
                text: `Saved ${payload.length - removed} mark(s)${removed ? `, cleared ${removed}` : ''}.`,
            });
            await load();
        } catch (err) {
            setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Marks were not saved.' });
        } finally {
            setSaving(false);
        }
    };

    const toggleRelease = async () => {
        if (!assessment) return;
        const res = await fetch(`/api/assessments/${assessmentId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ released: !assessment.released }),
        });
        if (res.ok) {
            setAssessment({ ...assessment, released: !assessment.released });
        } else {
            setMessage({ type: 'error', text: 'Could not change who can see the marks.' });
        }
    };

    if (loading) {
        return (
            <Container maxWidth="lg">
                <LoadingSkeleton variant="page" />
            </Container>
        );
    }

    const handInType = assessment && ['ASSIGNMENT', 'PROJECT', 'PRACTICAL'].includes(assessment.type);

    return (
        <PageTransition>
            <Container maxWidth="lg">
                <PageHeader
                    title={assessment ? assessment.title : 'Marking'}
                    subtitle={
                        assessment
                            ? `${assessment.subject?.name ?? ''} · ${assessment.type} · out of ${assessment.totalMarks} · weight ${assessment.weight} · Term ${assessment.term}, ${assessment.year}`
                            : 'Enter marks and feedback for each learner.'
                    }
                    breadcrumbs={[
                        { label: 'Subject', href: `/dashboard/teacher/subject/${subjectId}` },
                        { label: 'Marking' },
                    ]}
                    actions={
                        <Box display="flex" gap={1} flexWrap="wrap" alignItems="center">
                            <Button startIcon={<ArrowBackIcon />} onClick={() => router.back()}>
                                Back
                            </Button>
                            <Button
                                variant="contained"
                                startIcon={<SaveIcon />}
                                onClick={handleSave}
                                disabled={saving}
                            >
                                {saving ? 'Saving...' : changed.length ? `Save ${changed.length} change(s)` : 'Save marks'}
                            </Button>
                        </Box>
                    }
                />

                {message && (
                    <Alert severity={message.type} sx={{ mb: 2 }} onClose={() => setMessage(null)}>
                        {message.text}
                    </Alert>
                )}

                {assessment && (
                    <Box display="flex" gap={2} alignItems="center" flexWrap="wrap" mb={2}>
                        <FormControlLabel
                            control={<Switch checked={assessment.released} onChange={toggleRelease} />}
                            label={assessment.released ? 'Learners and parents can see these marks' : 'Marks are hidden from learners and parents'}
                        />
                        {stats && (
                            <Typography variant="body2" color="text.secondary">
                                {stats.count} marked · class average {stats.avg}% · {stats.passed} of {stats.count} at 50% or more
                            </Typography>
                        )}
                    </Box>
                )}

                {learners.length === 0 ? (
                    <EmptyState
                        title="No learners found"
                        description="No learners in your classes take this subject yet. Check that the subject is set up for the class under Classes."
                    />
                ) : (
                    <ContentPanel
                        title={`${visible.length} learners`}
                        actions={
                            classes.length > 1 ? (
                                <Select size="small" value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
                                    <MenuItem value="all">All classes</MenuItem>
                                    {classes.map(([id, name]) => (
                                        <MenuItem key={id} value={id}>{name}</MenuItem>
                                    ))}
                                </Select>
                            ) : undefined
                        }
                        noPadding
                    >
                        <Box ref={grid.ref} sx={{ overflowX: 'auto' }}>
                        <Table size="small">
                            <TableHead>
                                <TableRow>
                                    <TableCell>Learner</TableCell>
                                    {handInType && <TableCell>Hand-in</TableCell>}
                                    <TableCell width={170}>Mark</TableCell>
                                    <TableCell width={70}>%</TableCell>
                                    <TableCell>Feedback</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {visible.map((learner, rowIndex) => {
                                    const raw = marks[learner.id] ?? '';
                                    const err = errors[learner.id];
                                    const pct =
                                        raw.trim() !== '' && !err ? Math.round((Number(raw) / total) * 100) : null;
                                    const sub = submissions[learner.id];
                                    return (
                                        <TableRow key={learner.id}>
                                            <TableCell>
                                                <Box display="flex" alignItems="center" gap={1.5}>
                                                    <Avatar sx={{ width: 32, height: 32 }}>{learner.user.firstName[0]}</Avatar>
                                                    <Typography>
                                                        {learner.user.firstName} {learner.user.lastName}
                                                    </Typography>
                                                </Box>
                                            </TableCell>
                                            {handInType && (
                                                <TableCell>
                                                    {sub ? (
                                                        <MuiLink href={sub.fileUrl} target="_blank" rel="noopener noreferrer">
                                                            Open ({formatDate(sub.submittedAt)})
                                                        </MuiLink>
                                                    ) : (
                                                        <Chip size="small" label="Not handed in" />
                                                    )}
                                                </TableCell>
                                            )}
                                            <TableCell>
                                                <TextField
                                                    size="small"
                                                    value={raw}
                                                    error={!!err}
                                                    helperText={err ?? undefined}
                                                    onChange={(e) => setMarks({ ...marks, [learner.id]: normaliseMark(e.target.value) })}
                                                    onKeyDown={grid.cellProps(rowIndex, 0).onKeyDown}
                                                    onPaste={grid.cellProps(rowIndex, 0).onPaste}
                                                    inputProps={{
                                                        inputMode: 'decimal',
                                                        'data-mark-cell': `${rowIndex}:0`,
                                                        'aria-label': `Mark for ${learner.user.firstName} ${learner.user.lastName}, out of ${total}`,
                                                    }}
                                                    sx={{ width: 130 }}
                                                    InputProps={{
                                                        endAdornment: <InputAdornment position="end">/ {total}</InputAdornment>,
                                                    }}
                                                />
                                            </TableCell>
                                            <TableCell>
                                                {pct != null && (
                                                    <Typography fontWeight={600} color={pct >= 50 ? 'success.main' : 'error.main'}>
                                                        {pct}%
                                                    </Typography>
                                                )}
                                            </TableCell>
                                            <TableCell>
                                                <TextField
                                                    size="small"
                                                    fullWidth
                                                    placeholder="Optional"
                                                    value={comments[learner.id] || ''}
                                                    onChange={(e) => setComments({ ...comments, [learner.id]: e.target.value })}
                                                    onKeyDown={grid.cellProps(rowIndex, 1).onKeyDown}
                                                    onPaste={grid.cellProps(rowIndex, 1).onPaste}
                                                    inputProps={{
                                                        maxLength: 1000,
                                                        'data-mark-cell': `${rowIndex}:1`,
                                                        'aria-label': `Feedback for ${learner.user.firstName} ${learner.user.lastName}`,
                                                    }}
                                                />
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                        </Box>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', p: 2 }}>
                            Leave a mark empty if the learner has not been marked. Clearing a saved mark removes it.
                            Enter moves to the next learner; you can paste a column of marks from Excel or Google Sheets.
                        </Typography>
                    </ContentPanel>
                )}
            </Container>
        </PageTransition>
    );
}
