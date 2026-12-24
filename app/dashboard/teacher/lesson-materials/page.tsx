'use client';

import { Fragment, useEffect, useState } from 'react';
import {
    Alert, Button, CircularProgress, Container, FormControl, IconButton, InputLabel, MenuItem, Paper, Select, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { AutoAwesome, Delete, Download } from '@mui/icons-material';
import AiDocumentPicker from '@/app/components/AiDocumentPicker';
import { draftsLeftText, useAiDrafts } from '@/app/components/useAiDrafts';
import { useFeedback } from '@/app/components/ui/Feedback';
import PageHeader from '@/app/components/ui/PageHeader';
import { MAX_AI_DOCUMENTS, MAX_AI_QUESTIONS, MAX_TOPIC_LENGTH, type AiDifficulty } from '@/lib/ai-quiz-input';
import {
    LESSON_MINUTES, marksByLevel, MAX_ASSESSMENT_DOCUMENTS, PAPER_MARKS, PAPER_MINUTES, questionNumber, sectionMarks, totalMarks,
    type LessonPlanDraft, type PaperDraft, type PaperQuestion, type PaperSection,
} from '@/lib/ai-tools-input';
import { learnersDocument, lessonPlanDocument, memorandumDocument } from '@/lib/ai-tools-docx';
import { DOCX_TYPE, type DocxParagraph } from '@/lib/docx';
import { DRAFTS_PER_ASSESSMENT } from '@/lib/provider-pricing';
import { safeFileName } from '@/lib/uploads';

type Kind = 'LESSON_PLAN' | 'WORKSHEET' | 'HOMEWORK' | 'ASSESSMENT';
type Subject = { id: string; name: string; grade: string };
/** details: the subject, and the time for a test or exam. asked: the marks the teacher asked for. */
type Result = { details: string; documentsMissedTopic: boolean } & (
    | { kind: 'LESSON_PLAN'; draft: LessonPlanDraft }
    | { kind: Exclude<Kind, 'LESSON_PLAN'>; draft: PaperDraft; asked?: number }
);

const NOUN: Record<Kind, string> = { LESSON_PLAN: 'lesson plan', WORKSHEET: 'worksheet', HOMEWORK: 'homework', ASSESSMENT: 'paper' };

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
    const [exam, setExam] = useState(false);
    const [paperMarks, setPaperMarks] = useState<number>(50);
    const [paperMinutes, setPaperMinutes] = useState<number>(60);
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

    const maxDocuments = kind === 'ASSESSMENT' ? MAX_ASSESSMENT_DOCUMENTS : MAX_AI_DOCUMENTS;
    const cost = kind === 'ASSESSMENT' ? DRAFTS_PER_ASSESSMENT : 1;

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
                        : kind === 'ASSESSMENT'
                        ? { tool: 'ASSESSMENT', ...shared, exam, marks: paperMarks, minutes: paperMinutes }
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
            const subjectName = subject ? `${subject.name}, Grade ${subject.grade}` : '';
            setResult({
                kind,
                draft: json.draft,
                details: kind === 'ASSESSMENT' ? `${subjectName}    Time: ${paperMinutes} minutes` : subjectName,
                documentsMissedTopic: json.documentsCoverTopic === false,
                ...(kind === 'ASSESSMENT' ? { asked: paperMarks } : {}),
            });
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
    const editPaper = (change: (draft: PaperDraft) => PaperDraft) =>
        setResult((r) => (r && r.kind !== 'LESSON_PLAN' ? { ...r, draft: change(r.draft) } : r));
    const editSection = (index: number, change: (section: PaperSection) => PaperSection) =>
        editPaper((d) => ({ ...d, sections: d.sections.map((s, i) => (i === index ? change(s) : s)) }));
    const editQuestion = (section: number, index: number, change: Partial<PaperQuestion>) =>
        editSection(section, (s) => ({ ...s, questions: s.questions.map((q, i) => (i === index ? { ...q, ...change } : q)) }));
    const removeQuestion = (section: number, index: number) =>
        editPaper((d) => ({
            ...d,
            sections: d.sections
                .map((s, i) => (i === section ? { ...s, questions: s.questions.filter((_, n) => n !== index) } : s))
                .filter((s) => s.questions.length),
        }));

    if (remaining === undefined) return <Stack alignItems="center" py={10}><CircularProgress /></Stack>;

    return (
        <Container maxWidth="md" sx={{ mt: 4, mb: 6 }}>
            <PageHeader title="Lesson materials" subtitle="Draft lesson plans, worksheets, homework, tests and exam papers with AI, based on your school's own documents." />
            {remaining === null ? (
                <Alert severity="info">AI lesson materials are not switched on for your school. Ask your principal about BrightCampus Pro.</Alert>
            ) : (
                <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: 3 }}>
                    <Stack gap={2.5}>
                        {error && <Alert severity="error">{error}</Alert>}
                        <ToggleButtonGroup exclusive size="small" sx={{ flexWrap: 'wrap' }} value={kind} disabled={working} onChange={(_, v: Kind | null) => { if (v) { setKind(v); setChosen((c) => c.slice(0, v === 'ASSESSMENT' ? MAX_ASSESSMENT_DOCUMENTS : MAX_AI_DOCUMENTS)); } }} aria-label="What to write">
                            <ToggleButton value="LESSON_PLAN">Lesson plan</ToggleButton>
                            <ToggleButton value="WORKSHEET">Worksheet</ToggleButton>
                            <ToggleButton value="HOMEWORK">Homework</ToggleButton>
                            <ToggleButton value="ASSESSMENT">Test or exam</ToggleButton>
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
                        {subjectId && <AiDocumentPicker key={subjectId} subjectId={subjectId} chosen={chosen} onChange={setChosen} disabled={working} max={maxDocuments} />}
                        {kind === 'LESSON_PLAN' ? (
                            <FormControl disabled={working} sx={{ maxWidth: 220 }}>
                                <InputLabel id="ai-minutes">Lesson length</InputLabel>
                                <Select labelId="ai-minutes" value={minutes} label="Lesson length" onChange={(e) => setMinutes(Number(e.target.value))}>
                                    {LESSON_MINUTES.map((m) => <MenuItem key={m} value={m}>{m} minutes</MenuItem>)}
                                </Select>
                            </FormControl>
                        ) : kind === 'ASSESSMENT' ? (
                            <>
                                <Typography variant="body2" color="text.secondary">
                                    Tick past papers and their memorandums to set the style and standard, and textbook pages or notes to set the content. The AI writes new questions.
                                </Typography>
                                <Stack direction={{ xs: 'column', sm: 'row' }} gap={2}>
                                    <FormControl fullWidth disabled={working}>
                                        <InputLabel id="ai-paper">Paper</InputLabel>
                                        <Select labelId="ai-paper" value={exam ? 'EXAM' : 'TEST'} label="Paper" onChange={(e) => setExam(e.target.value === 'EXAM')}>
                                            <MenuItem value="TEST">Class test</MenuItem>
                                            <MenuItem value="EXAM">Exam paper</MenuItem>
                                        </Select>
                                    </FormControl>
                                    <FormControl fullWidth disabled={working}>
                                        <InputLabel id="ai-marks">Total marks</InputLabel>
                                        <Select labelId="ai-marks" value={paperMarks} label="Total marks" onChange={(e) => setPaperMarks(Number(e.target.value))}>
                                            {PAPER_MARKS.map((m) => <MenuItem key={m} value={m}>{m}</MenuItem>)}
                                        </Select>
                                    </FormControl>
                                    <FormControl fullWidth disabled={working}>
                                        <InputLabel id="ai-time">Time</InputLabel>
                                        <Select labelId="ai-time" value={paperMinutes} label="Time" onChange={(e) => setPaperMinutes(Number(e.target.value))}>
                                            {PAPER_MINUTES.map((m) => <MenuItem key={m} value={m}>{m} minutes</MenuItem>)}
                                        </Select>
                                    </FormControl>
                                </Stack>
                            </>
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
                                disabled={working || !subjectId || topic.trim().length < 3 || remaining < cost}
                                startIcon={working ? <CircularProgress size={16} color="inherit" /> : <AutoAwesome />}
                            >
                                {working ? 'Drafting…' : `Draft ${NOUN[kind]}`}
                            </Button>
                            <Typography variant="body2" color="text.secondary">
                                {working ? kind === 'ASSESSMENT' ? 'This can take up to five minutes. Keep this page open.' : 'This can take a minute or two.' : `${cost > 1 ? `A test or exam uses ${cost} drafts. ` : ''}${draftsLeftText(remaining)}`}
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
                        <Typography variant="body2" color="text.secondary">{result.details}</Typography>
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
                                <Button variant="contained" startIcon={<Download />} sx={{ alignSelf: 'flex-start' }} onClick={() => save(lessonPlanDocument(result.draft, result.details), `Lesson plan ${result.draft.title}`)}>
                                    Download for Word
                                </Button>
                            </>
                        ) : (
                            <>
                                <TextField label="Title" value={result.draft.title} onChange={(e) => editPaper((d) => ({ ...d, title: e.target.value }))} />
                                <TextField label="Instructions" multiline value={result.draft.instructions} onChange={(e) => editPaper((d) => ({ ...d, instructions: e.target.value }))} />
                                {result.draft.sections.map((section, si) => (
                                    <Fragment key={si}>
                                        {section.title && (
                                            <Stack gap={1.5} sx={{ mt: 1 }}>
                                                <Typography variant="subtitle1" fontWeight="bold">Question {si + 1} ({sectionMarks(section)} marks)</Typography>
                                                <TextField size="small" label="Section title" value={section.title} onChange={(e) => editSection(si, (s) => ({ ...s, title: e.target.value || ' ' }))} />
                                                {section.instructions && (
                                                    <TextField size="small" multiline label="Section instructions" value={section.instructions} onChange={(e) => editSection(si, (s) => ({ ...s, instructions: e.target.value }))} />
                                                )}
                                            </Stack>
                                        )}
                                        {section.questions.map((q, i) => {
                                            const number = questionNumber(result.draft, si, i);
                                            return (
                                                <Paper key={i} variant="outlined" sx={{ p: 2, borderRadius: 2, bgcolor: 'background.default' }}>
                                                    <Stack gap={2}>
                                                        <Stack direction="row" gap={1.5} alignItems="flex-start">
                                                            <TextField fullWidth multiline label={`Question ${number}`} value={q.text} onChange={(e) => editQuestion(si, i, { text: e.target.value })} />
                                                            <TextField type="number" label="Marks" sx={{ width: 90, flexShrink: 0 }} value={q.marks} onChange={(e) => editQuestion(si, i, { marks: Math.max(1, parseInt(e.target.value) || 1) })} />
                                                            {(result.draft.sections.length > 1 || section.questions.length > 1) && (
                                                                <IconButton color="error" aria-label={`Remove question ${number}`} onClick={() => removeQuestion(si, i)}>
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
                                                                onChange={(e) => editQuestion(si, i, { options: q.options.map((x, m) => (m === n ? e.target.value : x)) })}
                                                            />
                                                        ))}
                                                        <TextField multiline color="success" focused label="Answer (memorandum only)" value={q.answer} onChange={(e) => editQuestion(si, i, { answer: e.target.value })} />
                                                        {q.level && <Typography variant="caption" color="text.secondary">Cognitive level: {q.level}</Typography>}
                                                    </Stack>
                                                </Paper>
                                            );
                                        })}
                                    </Fragment>
                                ))}
                                {result.asked !== undefined && totalMarks(result.draft) !== result.asked && (
                                    <Alert severity="warning">The marks add up to {totalMarks(result.draft)}, but you asked for {result.asked}. Change the marks or questions before you use the paper.</Alert>
                                )}
                                {marksByLevel(result.draft).length > 0 && (
                                    <Typography variant="body2" color="text.secondary">
                                        Marks for each cognitive level: {marksByLevel(result.draft).map((l) => `${l.level} ${l.marks}`).join(', ')}. Compare this with the CAPS weighting for your subject.
                                    </Typography>
                                )}
                                <Stack direction="row" gap={1.5} flexWrap="wrap" alignItems="center">
                                    <Button variant="contained" startIcon={<Download />} onClick={() => save(learnersDocument(result.draft, result.details, result.kind === 'WORKSHEET'), result.draft.title)}>
                                        Learners&apos; copy (Word)
                                    </Button>
                                    <Button variant="outlined" startIcon={<Download />} onClick={() => save(memorandumDocument(result.draft, result.details), `Memorandum ${result.draft.title}`)}>
                                        Memorandum (Word)
                                    </Button>
                                    <Typography variant="body2" color="text.secondary">Total: {totalMarks(result.draft)} marks</Typography>
                                </Stack>
                                <Typography variant="body2" color="text.secondary">
                                    {result.kind === 'ASSESSMENT'
                                        ? 'Nothing here is saved in BrightCampus, so learners can\'t find the paper before they write it. Print it, and add diagrams in Word if you need them.'
                                        : 'The learners\' copy has no answers in it. To hand it out in the app, attach it when you set homework.'}
                                </Typography>
                            </>
                        )}
                    </Stack>
                </Paper>
            )}
        </Container>
    );
}
