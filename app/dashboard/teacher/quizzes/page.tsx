'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Card,
    CardContent,
    Checkbox,
    Chip,
    CircularProgress,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControl,
    Grid,
    IconButton,
    InputAdornment,
    InputLabel,
    MenuItem,
    Paper,
    Select,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import {
    Add,
    AutoAwesome,
    Close,
    ContentCopy,
    Delete,
    Edit,
    ListAlt,
    Lock,
    Publish,
    QuestionAnswer,
    Search,
    Timer,
    Unpublished,
} from '@mui/icons-material';
import { useRouter } from 'next/navigation';
import { useFeedback } from '@/app/components/ui/Feedback';
import AiDraftDialog from './AiDraftDialog';

type QuizSummary = {
    id: string;
    title: string;
    description?: string | null;
    isPublished?: boolean;
    timeLimit: number | null;
    subjectId: string;
    subject?: { name?: string; grade?: string };
    _count: { questions: number; attempts: number };
};

type SubjectSummary = { id: string; name: string; grade: string };

type DraftOption = { id?: string; text: string; isCorrect: boolean };
type DraftQuestion = { id?: string; text: string; points: number; options: DraftOption[] };
type Draft = {
    id?: string;
    subjectId: string;
    title: string;
    description: string;
    timeLimit: string;
    questions: DraftQuestion[];
    attempts: number;
    fromAi?: boolean;
    /** The chosen school documents said little about the topic. */
    documentsMissedTopic?: boolean;
};

const blankQuestion = (): DraftQuestion => ({
    text: '',
    points: 1,
    options: [{ text: '', isCorrect: true }, { text: '', isCorrect: false }],
});

const blankDraft = (): Draft => ({ subjectId: '', title: '', description: '', timeLimit: '30', questions: [blankQuestion()], attempts: 0 });

type StoredQuiz = {
    id: string;
    title: string;
    description: string | null;
    timeLimit: number | null;
    subjectId: string;
    _count?: { attempts: number };
    questions: { id: string; text: string; points: number; options: { id: string; text: string; isCorrect: boolean }[] }[];
};

export default function QuizManager() {
    const router = useRouter();
    const { toast, confirm } = useFeedback();
    const [quizzes, setQuizzes] = useState<QuizSummary[]>([]);
    const [subjects, setSubjects] = useState<SubjectSummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [subjectFilter, setSubjectFilter] = useState('');
    const [draft, setDraft] = useState<Draft | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    /** AI drafts left this month, or null when AI drafting is not set up. */
    const [aiRemaining, setAiRemaining] = useState<number | null>(null);
    const [aiOpen, setAiOpen] = useState(false);

    const fetchData = useCallback(async () => {
        try {
            const [quizRes, subRes] = await Promise.all([fetch('/api/school/quizzes'), fetch('/api/subjects')]);
            const quizzesJson = await quizRes.json();
            const subjectsJson = await subRes.json();
            setQuizzes(Array.isArray(quizzesJson) ? quizzesJson : []);
            setSubjects(Array.isArray(subjectsJson) ? subjectsJson : []);
        } catch {
            toast('Could not load quizzes', { severity: 'error' });
        } finally {
            setLoading(false);
        }
    }, [toast]);

    useEffect(() => { fetchData(); }, [fetchData]);

    useEffect(() => {
        fetch('/api/school/quizzes/ai-draft')
            .then((res) => (res.ok ? res.json() : null))
            .then((json) => { if (json?.enabled) setAiRemaining(json.remaining); })
            .catch(() => undefined);
    }, []);

    const visible = useMemo(() => {
        const q = search.trim().toLowerCase();
        return quizzes.filter((quiz) =>
            (!subjectFilter || quiz.subjectId === subjectFilter) &&
            (!q || `${quiz.title} ${quiz.description ?? ''} ${quiz.subject?.name ?? ''}`.toLowerCase().includes(q))
        );
    }, [quizzes, search, subjectFilter]);

    const locked = !!draft?.id && draft.attempts > 0;

    const update = (fn: (d: Draft) => Draft) => setDraft((d) => (d ? fn(structuredClone(d)) : d));

    const openEditor = async (quiz: QuizSummary, mode: 'edit' | 'copy') => {
        const res = await fetch(`/api/school/quizzes/${quiz.id}`);
        if (!res.ok) {
            toast('Could not open the quiz', { severity: 'error' });
            return;
        }
        const stored: StoredQuiz = await res.json();
        const copy = mode === 'copy';
        setError('');
        setDraft({
            id: copy ? undefined : stored.id,
            subjectId: stored.subjectId,
            title: copy ? `${stored.title} (copy)` : stored.title,
            description: stored.description ?? '',
            timeLimit: stored.timeLimit != null ? String(stored.timeLimit) : '',
            attempts: copy ? 0 : stored._count?.attempts ?? quiz._count.attempts,
            questions: stored.questions.map((q) => ({
                id: copy ? undefined : q.id,
                text: q.text,
                points: q.points,
                options: q.options.map((o) => ({ id: copy ? undefined : o.id, text: o.text, isCorrect: o.isCorrect })),
            })),
        });
    };

    const save = async (publish?: boolean) => {
        if (!draft) return;
        setSaving(true);
        setError('');
        try {
            const body = {
                subjectId: draft.subjectId,
                title: draft.title,
                description: draft.description,
                timeLimit: draft.timeLimit,
                questions: draft.questions,
                ...(publish !== undefined ? { publish } : {}),
            };
            const res = await fetch(draft.id ? `/api/school/quizzes/${draft.id}` : '/api/school/quizzes', {
                method: draft.id ? 'PUT' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                setError(json.error || 'Could not save the quiz');
                return;
            }
            toast(draft.id ? 'Quiz saved' : publish ? 'Quiz created and published' : 'Quiz saved as a draft', { severity: 'success' });
            setDraft(null);
            fetchData();
        } finally {
            setSaving(false);
        }
    };

    const togglePublish = async (quiz: QuizSummary) => {
        const res = await fetch('/api/school/quizzes', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ quizId: quiz.id, isPublished: !quiz.isPublished }),
        });
        if (res.ok) {
            toast(quiz.isPublished ? 'Quiz hidden from learners' : 'Quiz is live for learners', { severity: 'success' });
            fetchData();
        } else toast('Could not change the quiz', { severity: 'error' });
    };

    const remove = async (quiz: QuizSummary) => {
        const ok = await confirm({
            title: `Delete "${quiz.title}"?`,
            message: quiz._count.attempts
                ? `${quiz._count.attempts} learner attempt(s) and their scores will be deleted too. This cannot be undone.`
                : 'This cannot be undone.',
            confirmLabel: 'Delete',
            danger: true,
        });
        if (!ok) return;
        const res = await fetch(`/api/school/quizzes/${quiz.id}`, { method: 'DELETE' });
        if (res.ok) {
            toast('Quiz deleted', { severity: 'success' });
            fetchData();
        } else toast('Could not delete the quiz', { severity: 'error' });
    };

    if (loading) return <Box display="flex" justifyContent="center" py={10}><CircularProgress /></Box>;

    return (
        <Container maxWidth="xl" sx={{ mt: 4, mb: 6 }}>
            <Box display="flex" justifyContent="space-between" alignItems="center" mb={3} gap={2} flexWrap="wrap">
                <Box>
                    <Typography variant="h4" fontWeight="bold">Quizzes</Typography>
                    <Typography color="text.secondary">Create, edit and publish quizzes for the subjects you teach.</Typography>
                </Box>
                <Stack direction="row" gap={1.5} flexWrap="wrap">
                    {aiRemaining !== null && (
                        <Button variant="outlined" startIcon={<AutoAwesome />} onClick={() => setAiOpen(true)} sx={{ borderRadius: 2, px: 3 }}>
                            Draft with AI
                        </Button>
                    )}
                    <Button variant="contained" startIcon={<Add />} onClick={() => { setError(''); setDraft(blankDraft()); }} sx={{ borderRadius: 2, px: 3 }}>
                        New quiz
                    </Button>
                </Stack>
            </Box>

            <Stack direction={{ xs: 'column', sm: 'row' }} gap={2} mb={3}>
                <TextField
                    size="small"
                    placeholder="Search quizzes"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    sx={{ minWidth: 260 }}
                    slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }}
                />
                <FormControl size="small" sx={{ minWidth: 220 }}>
                    <InputLabel>Subject</InputLabel>
                    <Select value={subjectFilter} label="Subject" onChange={(e) => setSubjectFilter(e.target.value)}>
                        <MenuItem value="">All subjects</MenuItem>
                        {subjects.map((s) => <MenuItem key={s.id} value={s.id}>{s.name} (Grade {s.grade})</MenuItem>)}
                    </Select>
                </FormControl>
            </Stack>

            <Grid container spacing={3}>
                {visible.map((quiz) => (
                    <Grid size={{ xs: 12, md: 6, lg: 4 }} key={quiz.id}>
                        <Card variant="outlined" sx={{ borderRadius: 3, height: '100%', display: 'flex', flexDirection: 'column' }}>
                            <CardContent sx={{ flexGrow: 1 }}>
                                <Box display="flex" justifyContent="space-between" alignItems="flex-start" gap={1} mb={1}>
                                    <Typography variant="h6" fontWeight="bold">{quiz.title}</Typography>
                                    <Chip label={quiz.isPublished ? 'Live' : 'Draft'} color={quiz.isPublished ? 'success' : 'default'} size="small" variant="outlined" />
                                </Box>
                                <Typography variant="body2" color="text.secondary" sx={{ minHeight: 40, mb: 2 }}>
                                    {quiz.description || 'No description.'}
                                </Typography>
                                <Stack direction="row" gap={1} flexWrap="wrap">
                                    <Chip icon={<QuestionAnswer fontSize="small" />} label={`${quiz._count.questions} questions`} size="small" variant="outlined" />
                                    <Chip icon={<Timer fontSize="small" />} label={quiz.timeLimit ? `${quiz.timeLimit} min` : 'No time limit'} size="small" variant="outlined" />
                                    <Chip label={`${quiz._count.attempts} attempts`} size="small" variant="outlined" />
                                    <Chip label={`${quiz.subject?.name ?? 'Subject'}${quiz.subject?.grade ? ` · Gr ${quiz.subject.grade}` : ''}`} size="small" color="primary" variant="outlined" />
                                </Stack>
                            </CardContent>
                            <Box px={2} pb={2} display="flex" gap={0.5} alignItems="center" flexWrap="wrap">
                                <Button size="small" variant="outlined" startIcon={<ListAlt />} onClick={() => router.push(`/dashboard/teacher/quizzes/${quiz.id}/results`)}>
                                    Results
                                </Button>
                                <Button size="small" startIcon={quiz.isPublished ? <Unpublished /> : <Publish />} onClick={() => togglePublish(quiz)}>
                                    {quiz.isPublished ? 'Unpublish' : 'Publish'}
                                </Button>
                                <Box flexGrow={1} />
                                <Tooltip title="Edit"><IconButton size="small" onClick={() => openEditor(quiz, 'edit')} aria-label="Edit quiz"><Edit fontSize="small" /></IconButton></Tooltip>
                                <Tooltip title="Duplicate"><IconButton size="small" onClick={() => openEditor(quiz, 'copy')} aria-label="Duplicate quiz"><ContentCopy fontSize="small" /></IconButton></Tooltip>
                                <Tooltip title="Delete"><IconButton size="small" color="error" onClick={() => remove(quiz)} aria-label="Delete quiz"><Delete fontSize="small" /></IconButton></Tooltip>
                            </Box>
                        </Card>
                    </Grid>
                ))}
                {visible.length === 0 && (
                    <Grid size={{ xs: 12 }}>
                        <Paper variant="outlined" sx={{ p: 6, textAlign: 'center', borderRadius: 3 }}>
                            <QuestionAnswer sx={{ fontSize: 56, color: 'text.disabled', mb: 1 }} />
                            <Typography variant="h6" color="text.secondary">
                                {quizzes.length ? 'No quizzes match your search.' : 'No quizzes yet.'}
                            </Typography>
                            {!quizzes.length && <Button variant="contained" sx={{ mt: 2 }} onClick={() => setDraft(blankDraft())}>Create your first quiz</Button>}
                        </Paper>
                    </Grid>
                )}
            </Grid>

            {aiOpen && (
                <AiDraftDialog
                    subjects={subjects}
                    remaining={aiRemaining ?? 0}
                    onClose={() => setAiOpen(false)}
                    onDraft={(subjectId, ai, remaining, documentsCoverTopic) => {
                        setAiOpen(false);
                        setAiRemaining(remaining);
                        setError('');
                        setDraft({ ...blankDraft(), subjectId, title: ai.title, description: ai.description, questions: ai.questions, fromAi: true, documentsMissedTopic: !documentsCoverTopic });
                    }}
                />
            )}

            <Dialog open={!!draft} onClose={() => !saving && setDraft(null)} maxWidth="md" fullWidth slotProps={{ paper: { sx: { borderRadius: 3 } } }}>
                <DialogTitle sx={{ fontWeight: 'bold' }}>{draft?.id ? 'Edit quiz' : 'New quiz'}</DialogTitle>
                {draft && (
                    <DialogContent dividers>
                        {locked && (
                            <Alert severity="info" icon={<Lock />} sx={{ mb: 2 }}>
                                {draft.attempts} learner(s) have written this quiz, so you can fix wording, the title, description and time limit,
                                but not add or remove questions or options, or change points or answers. Use Duplicate to make a new version.
                            </Alert>
                        )}
                        {draft.fromAi && (
                            <Alert severity="warning" sx={{ mb: 2 }}>
                                AI wrote this draft and can make mistakes. Check every question and the ticked answer before you publish. It is not saved yet.
                                {draft.documentsMissedTopic && ' The documents you chose say little about this topic, so the questions come from general knowledge of the curriculum.'}
                            </Alert>
                        )}
                        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                        <Grid container spacing={2.5} sx={{ mt: 0 }}>
                            <Grid size={{ xs: 12, md: 6 }}>
                                <FormControl fullWidth disabled={locked}>
                                    <InputLabel>Subject</InputLabel>
                                    <Select value={draft.subjectId} label="Subject" onChange={(e) => update((d) => ({ ...d, subjectId: e.target.value }))}>
                                        {subjects.map((s) => <MenuItem key={s.id} value={s.id}>{s.name} (Grade {s.grade})</MenuItem>)}
                                    </Select>
                                </FormControl>
                            </Grid>
                            <Grid size={{ xs: 12, md: 6 }}>
                                <TextField fullWidth label="Title" value={draft.title} onChange={(e) => update((d) => ({ ...d, title: e.target.value }))} />
                            </Grid>
                            <Grid size={{ xs: 12, md: 9 }}>
                                <TextField fullWidth multiline rows={2} label="Description" value={draft.description} onChange={(e) => update((d) => ({ ...d, description: e.target.value }))} />
                            </Grid>
                            <Grid size={{ xs: 12, md: 3 }}>
                                <TextField fullWidth type="number" label="Time limit (min)" helperText="Leave empty for none" value={draft.timeLimit} onChange={(e) => update((d) => ({ ...d, timeLimit: e.target.value }))} />
                            </Grid>

                            <Grid size={{ xs: 12 }}>
                                <Typography variant="subtitle1" fontWeight="bold" gutterBottom>Questions</Typography>
                                {draft.questions.map((q, qIdx) => (
                                    <Paper key={q.id ?? `new-${qIdx}`} variant="outlined" sx={{ p: 2.5, mb: 2, borderRadius: 2, bgcolor: 'background.default' }}>
                                        <Stack direction="row" gap={1.5} alignItems="flex-start">
                                            <TextField
                                                fullWidth
                                                variant="standard"
                                                label={`Question ${qIdx + 1}`}
                                                value={q.text}
                                                onChange={(e) => update((d) => { d.questions[qIdx].text = e.target.value; return d; })}
                                            />
                                            <TextField
                                                type="number"
                                                size="small"
                                                label="Points"
                                                sx={{ width: 90 }}
                                                disabled={locked}
                                                value={q.points}
                                                onChange={(e) => update((d) => { d.questions[qIdx].points = parseInt(e.target.value) || 1; return d; })}
                                            />
                                            {!locked && draft.questions.length > 1 && (
                                                <IconButton aria-label="Remove question" color="error" onClick={() => update((d) => { d.questions.splice(qIdx, 1); return d; })}>
                                                    <Delete fontSize="small" />
                                                </IconButton>
                                            )}
                                        </Stack>
                                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2, mb: 1 }}>Options (tick the correct answer)</Typography>
                                        {q.options.map((o, oIdx) => (
                                            <Stack key={o.id ?? `new-${oIdx}`} direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                                                <Checkbox
                                                    checked={o.isCorrect}
                                                    color="success"
                                                    disabled={locked}
                                                    onChange={() => update((d) => {
                                                        d.questions[qIdx].options = d.questions[qIdx].options.map((opt, idx) => ({ ...opt, isCorrect: idx === oIdx }));
                                                        return d;
                                                    })}
                                                />
                                                <TextField
                                                    size="small"
                                                    fullWidth
                                                    placeholder={`Option ${oIdx + 1}`}
                                                    value={o.text}
                                                    onChange={(e) => update((d) => { d.questions[qIdx].options[oIdx].text = e.target.value; return d; })}
                                                />
                                                {!locked && q.options.length > 2 && (
                                                    <IconButton size="small" color="error" aria-label="Remove option" onClick={() => update((d) => {
                                                        const opts = d.questions[qIdx].options;
                                                        const wasCorrect = opts[oIdx].isCorrect;
                                                        opts.splice(oIdx, 1);
                                                        if (wasCorrect && opts.length) opts[0].isCorrect = true;
                                                        return d;
                                                    })}><Close fontSize="small" /></IconButton>
                                                )}
                                            </Stack>
                                        ))}
                                        {!locked && (
                                            <Button size="small" startIcon={<Add />} onClick={() => update((d) => { d.questions[qIdx].options.push({ text: '', isCorrect: false }); return d; })}>
                                                Add option
                                            </Button>
                                        )}
                                    </Paper>
                                ))}
                                {!locked && (
                                    <Button fullWidth variant="outlined" startIcon={<Add />} onClick={() => update((d) => { d.questions.push(blankQuestion()); return d; })} sx={{ py: 1.25, borderStyle: 'dashed', borderRadius: 2 }}>
                                        Add question
                                    </Button>
                                )}
                            </Grid>
                        </Grid>
                    </DialogContent>
                )}
                <DialogActions sx={{ p: 2.5 }}>
                    <Button onClick={() => setDraft(null)} color="inherit" disabled={saving}>Cancel</Button>
                    {draft?.id ? (
                        <Button variant="contained" onClick={() => save()} disabled={saving || !draft.title || !draft.subjectId}>Save changes</Button>
                    ) : (
                        <>
                            <Button variant="outlined" onClick={() => save(false)} disabled={saving || !draft?.title || !draft?.subjectId}>Save as draft</Button>
                            <Button variant="contained" onClick={() => save(true)} disabled={saving || !draft?.title || !draft?.subjectId}>Save and publish</Button>
                        </>
                    )}
                </DialogActions>
            </Dialog>
        </Container>
    );
}
