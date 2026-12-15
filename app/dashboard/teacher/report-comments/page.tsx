'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    CircularProgress,
    Container,
    FormControl,
    InputLabel,
    MenuItem,
    Select,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
    Typography,
} from '@mui/material';
import { AutoFixHigh, Save } from '@mui/icons-material';
import { useSearchParams } from 'next/navigation';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import ContentPanel from '@/app/components/ui/ContentPanel';
import { useFeedback } from '@/app/components/ui/Feedback';

type Option = { id: string; name: string; grade: string };
type Row = {
    id: string;
    name: string;
    className: string | null;
    mark: number | null;
    previousMark: number | null;
    attendanceRate: number | null;
    comment: string;
    draft: string;
};
type Data = { title: string; kind: 'subject' | 'class'; term: number; year: number; learners: Row[] };

const MAX = 600;

function ReportCommentsInner() {
    const sp = useSearchParams();
    const { confirm } = useFeedback();
    const [options, setOptions] = useState<{ subjects: Option[]; classes: Option[] } | null>(null);
    const [kind, setKind] = useState<'subject' | 'class'>(sp.get('classId') ? 'class' : 'subject');
    const [targetId, setTargetId] = useState(sp.get('subjectId') || sp.get('classId') || '');
    const [term, setTerm] = useState<number>(0);
    const [year, setYear] = useState<number>(new Date().getFullYear());
    const [tone, setTone] = useState<'formal' | 'encouraging' | 'brief'>('formal');
    const [data, setData] = useState<Data | null>(null);
    const [comments, setComments] = useState<Record<string, string>>({});
    const [saved, setSaved] = useState<Record<string, string>>({});
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

    useEffect(() => {
        fetch('/api/report-comments/options')
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
                if (!d) return;
                setOptions({ subjects: d.subjects, classes: d.classes });
                setTerm((t) => t || d.current.term);
                setYear(d.current.year);
                if (!targetId) {
                    if (d.subjects.length) { setKind('subject'); setTargetId(d.subjects[0].id); }
                    else if (d.classes.length) { setKind('class'); setTargetId(d.classes[0].id); }
                }
            });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const toneRef = useRef(tone);
    toneRef.current = tone;

    const load = useCallback(async () => {
        if (!targetId || !term) return;
        setLoading(true);
        setMessage(null);
        try {
            const qs = new URLSearchParams({ term: String(term), year: String(year), tone: toneRef.current });
            qs.set(kind === 'subject' ? 'subjectId' : 'classId', targetId);
            const res = await fetch(`/api/report-comments?${qs}`);
            if (!res.ok) throw new Error((await res.text()) || 'Could not load');
            const d: Data = await res.json();
            setData(d);
            const c: Record<string, string> = {};
            d.learners.forEach((l) => (c[l.id] = l.comment));
            setComments(c);
            setSaved(c);
        } catch (err) {
            setData(null);
            setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Could not load' });
        } finally {
            setLoading(false);
        }
    }, [kind, targetId, term, year]);

    useEffect(() => {
        load();
    }, [load]);

    // A new draft style only refreshes the drafts, never the comments being typed.
    const changeTone = async (next: typeof tone) => {
        setTone(next);
        if (!data) return;
        const qs = new URLSearchParams({ term: String(term), year: String(year), tone: next });
        qs.set(kind === 'subject' ? 'subjectId' : 'classId', targetId);
        const res = await fetch(`/api/report-comments?${qs}`);
        if (!res.ok) return;
        const d: Data = await res.json();
        const drafts = new Map(d.learners.map((l) => [l.id, l.draft]));
        setData((cur) => (cur ? { ...cur, learners: cur.learners.map((l) => ({ ...l, draft: drafts.get(l.id) ?? l.draft })) } : cur));
    };

    const okToLeave = async () =>
        changed.length === 0 ||
        confirm({
            title: 'Leave without saving?',
            message: `You have ${changed.length} unsaved comment(s). They will be lost.`,
            confirmLabel: 'Leave without saving',
            cancelLabel: 'Stay',
            danger: true,
        });

    const changed = useMemo(
        () => Object.keys(comments).filter((id) => (comments[id] ?? '').trim() !== (saved[id] ?? '').trim()),
        [comments, saved]
    );

    const fillEmpty = () => {
        if (!data) return;
        const next = { ...comments };
        let n = 0;
        data.learners.forEach((l) => {
            if (!(next[l.id] ?? '').trim()) {
                next[l.id] = l.draft;
                n++;
            }
        });
        setComments(next);
        setMessage({ type: 'info', text: n ? `Drafted ${n} comment(s). Read and edit them, then save.` : 'Every learner already has a comment.' });
    };

    const save = async () => {
        if (!data || changed.length === 0) return;
        setSaving(true);
        setMessage(null);
        try {
            const res = await fetch('/api/report-comments', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    [kind === 'subject' ? 'subjectId' : 'classId']: targetId,
                    term,
                    year,
                    comments: changed.map((id) => ({ learnerId: id, comment: comments[id] ?? '' })),
                }),
            });
            if (!res.ok) throw new Error((await res.text()) || 'Not saved');
            setSaved({ ...comments });
            setMessage({ type: 'success', text: `Saved ${changed.length} comment(s). They appear on the Term ${term} report card.` });
        } catch (err) {
            setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Not saved' });
        } finally {
            setSaving(false);
        }
    };

    const list = kind === 'subject' ? options?.subjects ?? [] : options?.classes ?? [];

    return (
        <PageTransition>
            <Container maxWidth="xl">
                <PageHeader
                    title="Report comments"
                    subtitle="Write each learner's comment for the term report card. Drafts are built from the learner's real marks and attendance; always read and edit them."
                    actions={
                        <Box display="flex" gap={1}>
                            <Button startIcon={<AutoFixHigh />} onClick={fillEmpty} disabled={!data || loading}>
                                Draft empty comments
                            </Button>
                            <Button variant="contained" startIcon={<Save />} onClick={save} disabled={saving || changed.length === 0}>
                                {saving ? 'Saving...' : changed.length ? `Save ${changed.length}` : 'Saved'}
                            </Button>
                        </Box>
                    }
                />

                <Box display="flex" gap={2} flexWrap="wrap" alignItems="center" mb={2}>
                    <ToggleButtonGroup
                        size="small"
                        exclusive
                        value={kind}
                        onChange={async (_, v) => {
                            if (!v || !options || !(await okToLeave())) return;
                            setKind(v);
                            const first = v === 'subject' ? options.subjects[0] : options.classes[0];
                            setTargetId(first?.id ?? '');
                        }}
                    >
                        <ToggleButton value="subject" disabled={!options?.subjects.length}>Subject comments</ToggleButton>
                        <ToggleButton value="class" disabled={!options?.classes.length}>Class teacher comments</ToggleButton>
                    </ToggleButtonGroup>

                    <FormControl size="small" sx={{ minWidth: 220 }}>
                        <InputLabel>{kind === 'subject' ? 'Subject' : 'Class'}</InputLabel>
                        <Select value={targetId} label={kind === 'subject' ? 'Subject' : 'Class'} onChange={async (e) => {
                            const next = e.target.value;
                            if (await okToLeave()) setTargetId(next);
                        }}>
                            {list.map((o) => (
                                <MenuItem key={o.id} value={o.id}>
                                    {kind === 'subject' ? `${o.name} (Gr ${o.grade})` : `${o.name} (Gr ${o.grade})`}
                                </MenuItem>
                            ))}
                        </Select>
                    </FormControl>

                    <ToggleButtonGroup size="small" exclusive value={term} onChange={async (_, v) => {
                        if (v && (await okToLeave())) setTerm(v);
                    }}>
                        {[1, 2, 3, 4].map((t) => (
                            <ToggleButton key={t} value={t}>Term {t}</ToggleButton>
                        ))}
                    </ToggleButtonGroup>

                    <FormControl size="small" sx={{ minWidth: 150 }}>
                        <InputLabel>Draft style</InputLabel>
                        <Select value={tone} label="Draft style" onChange={(e) => changeTone(e.target.value as typeof tone)}>
                            <MenuItem value="formal">Formal</MenuItem>
                            <MenuItem value="encouraging">Encouraging</MenuItem>
                            <MenuItem value="brief">Brief</MenuItem>
                        </Select>
                    </FormControl>
                </Box>

                {message && (
                    <Alert severity={message.type} sx={{ mb: 2 }} onClose={() => setMessage(null)}>
                        {message.text}
                    </Alert>
                )}

                {options && !options.subjects.length && !options.classes.length && (
                    <Alert severity="info">You are not assigned to any subject or class yet.</Alert>
                )}

                {loading ? (
                    <Box display="flex" justifyContent="center" py={8}><CircularProgress /></Box>
                ) : data ? (
                    <ContentPanel title={`${data.title} · Term ${data.term}, ${data.year}`} noPadding>
                        <Table size="small">
                            <TableHead>
                                <TableRow>
                                    <TableCell>Learner</TableCell>
                                    <TableCell align="center">{data.kind === 'subject' ? 'Term mark' : 'Average'}</TableCell>
                                    <TableCell align="center">Last term</TableCell>
                                    <TableCell align="center">Attendance</TableCell>
                                    <TableCell sx={{ width: '50%' }}>Comment</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {data.learners.map((l) => {
                                    const value = comments[l.id] ?? '';
                                    return (
                                        <TableRow key={l.id} sx={{ verticalAlign: 'top' }}>
                                            <TableCell>
                                                <Typography fontWeight={600}>{l.name}</Typography>
                                                {l.className && <Typography variant="caption" color="text.secondary">{l.className}</Typography>}
                                            </TableCell>
                                            <TableCell align="center">
                                                {l.mark == null ? '—' : (
                                                    <Typography fontWeight={700} color={l.mark >= 50 ? 'success.main' : 'error.main'}>{l.mark}%</Typography>
                                                )}
                                            </TableCell>
                                            <TableCell align="center">{l.previousMark == null ? '—' : `${l.previousMark}%`}</TableCell>
                                            <TableCell align="center">{l.attendanceRate == null ? '—' : `${l.attendanceRate}%`}</TableCell>
                                            <TableCell>
                                                <TextField
                                                    multiline
                                                    minRows={2}
                                                    fullWidth
                                                    size="small"
                                                    value={value}
                                                    placeholder="No comment yet"
                                                    onChange={(e) => setComments({ ...comments, [l.id]: e.target.value.slice(0, MAX) })}
                                                    helperText={`${value.length}/${MAX}`}
                                                />
                                                <Tooltip title={l.draft}>
                                                    <Button size="small" onClick={() => setComments({ ...comments, [l.id]: l.draft })}>
                                                        Use draft
                                                    </Button>
                                                </Tooltip>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                                {data.learners.length === 0 && (
                                    <TableRow>
                                        <TableCell colSpan={5} align="center" sx={{ py: 4, color: 'text.secondary' }}>
                                            No learners here yet.
                                        </TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </ContentPanel>
                ) : null}
            </Container>
        </PageTransition>
    );
}

export default function ReportCommentsPage() {
    return (
        <Suspense fallback={null}>
            <ReportCommentsInner />
        </Suspense>
    );
}
