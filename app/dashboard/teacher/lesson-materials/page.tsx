'use client';

import { useEffect, useState } from 'react';
import {
    Alert, Button, CircularProgress, Container, FormControl, IconButton, InputLabel, MenuItem, Paper, Select, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { AutoAwesome, Delete, Download } from '@mui/icons-material';
import AiDocumentPicker from '@/app/components/AiDocumentPicker';
import { draftsLeftText, useAiDrafts } from '@/app/components/useAiDrafts';
import { useFeedback } from '@/app/components/ui/Feedback';
import PageHeader from '@/app/components/ui/PageHeader';
import { MAX_AI_QUESTIONS, MAX_TOPIC_LENGTH, type AiDifficulty } from '@/lib/ai-quiz-input';
import { LESSON_MINUTES, type LessonPlanDraft, type WorksheetDraft, type WorksheetQuestion } from '@/lib/ai-tools-input';
import { lessonPlanDocument, memorandumDocument, totalMarks, worksheetDocument } from '@/lib/ai-tools-docx';
import { DOCX_TYPE, type DocxParagraph } from '@/lib/docx';
import { safeFileName } from '@/lib/uploads';

type Kind = 'LESSON_PLAN' | 'WORKSHEET' | 'HOMEWORK';
type Subject = { id: string; name: string; grade: string };
type Result = { subject: string; documentsMissedTopic: boolean } & (
    | { kind: 'LESSON_PLAN'; draft: LessonPlanDraft }
    | { kind: 'WORKSHEET' | 'HOMEWORK'; draft: WorksheetDraft }
);

const NOUN: Record<Kind, string> = { LESSON_PLAN: 'lesson plan', WORKSHEET: 'worksheet', HOMEWORK: 'homework' };

async function downloadWord(paragraphs: DocxParagraph[], name: string) {
    const { buildDocx } = await import('@/lib/docx');
    const blob = await buildDocx(paragraphs).generateAsync({ type: 'blob', mimeType: DOCX_TYPE, compression: 'DEFLATE' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = safeFileName(`${name}.docx`);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export default function LessonMaterialsPage() {
    const { toast, confirm } = useFeedback();
    const [remaining, setRemaining] = useAiDrafts();
    const [subjects, setSubjects] = useState<Subject[]>([]);
    const [kind, setKind] = useState<Kind>('LESSON_PLAN');
    const [subjectId, setSubjectId] = useState('');
    const [topic, setTopic] = useState('');
    const [chosen, setChosen] = useState<string[]>([]);
    const [minutes, setMinutes] = useState<number>(45);
    const [questionCount, setQuestionCount] = useState(10);
    const [difficulty, setDifficulty] = useState<AiDifficulty>('mixed');
    const [working, setWorking] = useState(false);
    const [error, setError] = useState('');
    const [result, setResult] = useState<Result | null>(null);

    useEffect(() => {
        fetch('/api/subjects')
            .then((res) => (res.ok ? res.json() : []))
            .then((rows: Subject[]) => {
                setSubjects(rows);
                if (rows.length === 1) setSubjectId(rows[0].id);
            })
            .catch(() => toast('Could not load your subjects', { severity: 'error' }));
    }, [toast]);

    const submit = async () => {
        if (result) {
            const ok = await confirm({
                title: 'Replace the draft on this page?',
                message: `The ${NOUN[result.kind]} below is not saved in BrightCampus. Download it first if you want to keep it.`,
                confirmLabel: 'Replace it',
            });
            if (!ok) return;
        }
        setWorking(true);
        setError('');
        try {
            const shared = { subjectId, topic, resourceIds: chosen };
            const res = await fetch('/api/school/ai-drafts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(
                    kind === 'LESSON_PLAN'
                        ? { tool: 'LESSON_PLAN', ...shared, minutes }
                        : { tool: 'WORKSHEET', ...shared, questionCount, difficulty, forHome: kind === 'HOMEWORK' }
                ),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json.draft) {
                setError(json.error || `Could not draft the ${NOUN[kind]}. Please try again.`);
                return;
            }
            const subject = subjects.find((s) => s.id === subjectId);
            setRemaining(json.remaining);
            setResult({ kind, draft: json.draft, subject: subject ? `${subject.name}, Grade ${subject.grade}` : '', documentsMissedTopic: json.documentsCoverTopic === false });
        } catch {
            setError(`Could not draft the ${NOUN[kind]}. Check your connection and try again.`);
        } finally {
            setWorking(false);
        }
    };

    const save = (paragraphs: DocxParagraph[], name: string) => {
        downloadWord(paragraphs, name).catch(() => toast('Could not make the Word file', { severity: 'error' }));
    };

    const editPlan = (change: (draft: LessonPlanDraft) => LessonPlanDraft) =>
        setResult((r) => (r?.kind === 'LESSON_PLAN' ? { ...r, draft: change(r.draft) } : r));
    const editSheet = (change: (draft: WorksheetDraft) => WorksheetDraft) =>
        setResult((r) => (r && r.kind !== 'LESSON_PLAN' ? { ...r, draft: change(r.draft) } : r));
    const editQuestion = (index: number, change: Partial<WorksheetQuestion>) =>
        editSheet((d) => ({ ...d, questions: d.questions.map((q, i) => (i === index ? { ...q, ...change } : q)) }));

    if (remaining === undefined) return <Stack alignItems="center" py={10}><CircularProgress /></Stack>;

    return (
        <Container maxWidth="md" sx={{ mt: 4, mb: 6 }}>
            <PageHeader title="Lesson materials" subtitle="Draft lesson plans, worksheets and homework with AI, based on your school's own documents." />
            {remaining === null ? (
                <Alert severity="info">AI lesson materials are not switched on for your school. Ask your principal about BrightCampus Pro.</Alert>
            ) : (
                <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: 3 }}>
                    <Stack gap={2.5}>
                        {error && <Alert severity="error">{error}</Alert>}
                        <ToggleButtonGroup exclusive size="small" value={kind} disabled={working} onChange={(_, v) => v && setKind(v)} aria-label="What to write">
                            <ToggleButton value="LESSON_PLAN">Lesson plan</ToggleButton>
                            <ToggleButton value="WORKSHEET">Worksheet</ToggleButton>
                            <ToggleButton value="HOMEWORK">Homework</ToggleButton>
                        </ToggleButtonGroup>
                        <FormControl fullWidth disabled={working}>
                            <InputLabel id="ai-subject">Subject</InputLabel>
                            <Select labelId="ai-subject" value={subjectId} label="Subject" onChange={(e) => { setSubjectId(e.target.value); setChosen([]); }}>
                                {subjects.map((s) => <MenuItem key={s.id} value={s.id}>{s.name} (Grade {s.grade})</MenuItem>)}
                            </Select>
                        </FormControl>
                        <TextField
                            label="What should it cover?"
                            placeholder="e.g. Adding fractions with different denominators"
                            helperText="Don't include learners' names or details."
                            multiline
                            minRows={2}
                            disabled={working}
                            value={topic}
                            onChange={(e) => setTopic(e.target.value)}
                            slotProps={{ htmlInput: { maxLength: MAX_TOPIC_LENGTH } }}
                        />
                        {subjectId && <AiDocumentPicker key={subjectId} subjectId={subjectId} chosen={chosen} onChange={setChosen} disabled={working} />}
                        {kind === 'LESSON_PLAN' ? (
                            <FormControl disabled={working} sx={{ maxWidth: 220 }}>
                                <InputLabel id="ai-minutes">Lesson length</InputLabel>
                                <Select labelId="ai-minutes" value={minutes} label="Lesson length" onChange={(e) => setMinutes(Number(e.target.value))}>
                                    {LESSON_MINUTES.map((m) => <MenuItem key={m} value={m}>{m} minutes</MenuItem>)}
                                </Select>
                            </FormControl>
                        ) : (
                            <Stack direction={{ xs: 'column', sm: 'row' }} gap={2}>
                                <FormControl fullWidth disabled={working}>
                                    <InputLabel id="ai-count">Questions</InputLabel>
                                    <Select labelId="ai-count" value={questionCount} label="Questions" onChange={(e) => setQuestionCount(Number(e.target.value))}>
                                        {[5, 10, MAX_AI_QUESTIONS].map((n) => <MenuItem key={n} value={n}>{n}</MenuItem>)}
                                    </Select>
                                </FormControl>
                                <FormControl fullWidth disabled={working}>
                                    <InputLabel id="ai-difficulty">Difficulty</InputLabel>
                                    <Select labelId="ai-difficulty" value={difficulty} label="Difficulty" onChange={(e) => setDifficulty(e.target.value as AiDifficulty)}>
                                        <MenuItem value="easy">Easy</MenuItem>
                                        <MenuItem value="mixed">Mixed</MenuItem>
                                        <MenuItem value="challenging">Challenging</MenuItem>
                                    </Select>
                                </FormControl>
                            </Stack>
                        )}
                        <Stack direction="row" gap={2} alignItems="center" flexWrap="wrap">
                            <Button
                                variant="contained"
                                onClick={submit}
                                disabled={working || !subjectId || topic.trim().length < 3 || remaining < 1}
                                startIcon={working ? <CircularProgress size={16} color="inherit" /> : <AutoAwesome />}
                            >
                                {working ? 'Drafting…' : `Draft ${NOUN[kind]}`}
                            </Button>
                            <Typography variant="body2" color="text.secondary">
                                {working ? 'This can take a minute or two.' : draftsLeftText(remaining)}
                            </Typography>
                        </Stack>
                    </Stack>
                </Paper>
            )}

            {result && (
                <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, mt: 3, borderRadius: 3 }}>
                    <Stack gap={2.5}>
                        <Alert severity="warning">
                            AI wrote this draft and can make mistakes, so check it before you use it. It is not saved in BrightCampus: download it to keep it.
                            {result.documentsMissedTopic && ' The documents you chose say little about this topic, so it comes from general knowledge of the curriculum.'}
                        </Alert>
                        <Typography variant="body2" color="text.secondary">{result.subject}</Typography>
                        {result.kind === 'LESSON_PLAN' ? (
                            <>
                                <TextField label="Title" value={result.draft.title} onChange={(e) => editPlan((d) => ({ ...d, title: e.target.value }))} />
                                {result.draft.sections.map((s, i) => (
                                    <TextField
                                        key={i}
                                        label={s.heading}
                                        multiline
                                        value={s.body}
                                        onChange={(e) => editPlan((d) => ({ ...d, sections: d.sections.map((x, n) => (n === i ? { ...x, body: e.target.value } : x)) }))}
                                    />
                                ))}
                                <Button variant="contained" startIcon={<Download />} sx={{ alignSelf: 'flex-start' }} onClick={() => save(lessonPlanDocument(result.draft, result.subject), `Lesson plan ${result.draft.title}`)}>
                                    Download for Word
                                </Button>
                            </>
                        ) : (
                            <>
                                <TextField label="Title" value={result.draft.title} onChange={(e) => editSheet((d) => ({ ...d, title: e.target.value }))} />
                                <TextField label="Instructions" multiline value={result.draft.instructions} onChange={(e) => editSheet((d) => ({ ...d, instructions: e.target.value }))} />
                                {result.draft.questions.map((q, i) => (
                                    <Paper key={i} variant="outlined" sx={{ p: 2, borderRadius: 2, bgcolor: 'background.default' }}>
                                        <Stack gap={2}>
                                            <Stack direction="row" gap={1.5} alignItems="flex-start">
                                                <TextField fullWidth multiline label={`Question ${i + 1}`} value={q.text} onChange={(e) => editQuestion(i, { text: e.target.value })} />
                                                <TextField type="number" label="Marks" sx={{ width: 90, flexShrink: 0 }} value={q.marks} onChange={(e) => editQuestion(i, { marks: Math.max(1, parseInt(e.target.value) || 1) })} />
                                                {result.draft.questions.length > 1 && (
                                                    <IconButton color="error" aria-label={`Remove question ${i + 1}`} onClick={() => editSheet((d) => ({ ...d, questions: d.questions.filter((_, n) => n !== i) }))}>
                                                        <Delete fontSize="small" />
                                                    </IconButton>
                                                )}
                                            </Stack>
                                            {q.options.map((o, n) => (
                                                <TextField
                                                    key={n}
                                                    size="small"
                                                    label={`Option ${String.fromCharCode(65 + n)}`}
                                                    value={o}
                                                    onChange={(e) => editQuestion(i, { options: q.options.map((x, m) => (m === n ? e.target.value : x)) })}
                                                />
                                            ))}
                                            <TextField multiline color="success" focused label="Answer (memorandum only)" value={q.answer} onChange={(e) => editQuestion(i, { answer: e.target.value })} />
                                        </Stack>
                                    </Paper>
                                ))}
                                <Stack direction="row" gap={1.5} flexWrap="wrap" alignItems="center">
                                    <Button variant="contained" startIcon={<Download />} onClick={() => save(worksheetDocument(result.draft, result.subject, result.kind === 'WORKSHEET'), result.draft.title)}>
                                        Learners&apos; copy (Word)
                                    </Button>
                                    <Button variant="outlined" startIcon={<Download />} onClick={() => save(memorandumDocument(result.draft, result.subject), `Memorandum ${result.draft.title}`)}>
                                        Memorandum (Word)
                                    </Button>
                                    <Typography variant="body2" color="text.secondary">Total: {totalMarks(result.draft)} marks</Typography>
                                </Stack>
                                <Typography variant="body2" color="text.secondary">
                                    The learners&apos; copy has no answers in it. To hand it out in the app, attach it when you set homework.
                                </Typography>
                            </>
                        )}
                    </Stack>
                </Paper>
            )}
        </Container>
    );
}
