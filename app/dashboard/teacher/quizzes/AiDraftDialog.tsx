'use client';

import { useState } from 'react';
import {
    Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputLabel, MenuItem, Select, Stack, TextField, Typography,
} from '@mui/material';
import { AutoAwesome } from '@mui/icons-material';
import AiDocumentPicker from '@/app/components/AiDocumentPicker';
import { draftsLeftText } from '@/app/components/useAiDrafts';
import { MAX_AI_QUESTIONS, MAX_TOPIC_LENGTH, type AiDifficulty, type AiQuizDraft } from '@/lib/ai-quiz-input';

type Props = {
    subjects: { id: string; name: string; grade: string }[];
    remaining: number;
    onClose: () => void;
    onDraft: (subjectId: string, draft: AiQuizDraft, remaining: number, documentsCoverTopic: boolean) => void;
};

export default function AiDraftDialog({ subjects, remaining, onClose, onDraft }: Props) {
    const [subjectId, setSubjectId] = useState(subjects.length === 1 ? subjects[0].id : '');
    const [topic, setTopic] = useState('');
    const [questionCount, setQuestionCount] = useState(10);
    const [difficulty, setDifficulty] = useState<AiDifficulty>('mixed');
    const [working, setWorking] = useState(false);
    const [error, setError] = useState('');
    const [chosen, setChosen] = useState<string[]>([]);

    const changeSubject = (id: string) => {
        setSubjectId(id);
        setChosen([]);
    };

    const submit = async () => {
        setWorking(true);
        setError('');
        try {
            const res = await fetch('/api/school/quizzes/ai-draft', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ subjectId, topic, questionCount, difficulty, resourceIds: chosen }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json.draft) {
                setError(json.error || 'Could not draft the quiz. Please try again.');
                return;
            }
            onDraft(subjectId, json.draft, json.remaining, json.documentsCoverTopic !== false);
        } catch {
            setError('Could not draft the quiz. Check your connection and try again.');
        } finally {
            setWorking(false);
        }
    };

    return (
        <Dialog open onClose={() => !working && onClose()} maxWidth="sm" fullWidth slotProps={{ paper: { sx: { borderRadius: 3 } } }}>
            <DialogTitle sx={{ fontWeight: 'bold' }}>Draft a quiz with AI</DialogTitle>
            <DialogContent dividers>
                <Stack gap={2.5} sx={{ pt: 1 }}>
                    {error && <Alert severity="error">{error}</Alert>}
                    <FormControl fullWidth disabled={working}>
                        <InputLabel id="ai-subject">Subject</InputLabel>
                        <Select labelId="ai-subject" value={subjectId} label="Subject" onChange={(e) => changeSubject(e.target.value)}>
                            {subjects.map((s) => <MenuItem key={s.id} value={s.id}>{s.name} (Grade {s.grade})</MenuItem>)}
                        </Select>
                    </FormControl>
                    <TextField
                        label="What should the quiz cover?"
                        placeholder="e.g. Photosynthesis: the reactants, the products and why light matters"
                        helperText="Don't include learners' names or details."
                        multiline
                        minRows={3}
                        disabled={working}
                        value={topic}
                        onChange={(e) => setTopic(e.target.value)}
                        slotProps={{ htmlInput: { maxLength: MAX_TOPIC_LENGTH } }}
                    />
                    {subjectId && (
                        <AiDocumentPicker key={subjectId} subjectId={subjectId} chosen={chosen} onChange={setChosen} disabled={working} />
                    )}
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
                    <Typography variant="body2" color="text.secondary">
                        {working
                            ? 'Writing your quiz. This can take a minute or two.'
                            : `AI can make mistakes, so check every question and answer before you publish. ${draftsLeftText(remaining)}`}
                    </Typography>
                </Stack>
            </DialogContent>
            <DialogActions sx={{ p: 2.5 }}>
                <Button onClick={onClose} color="inherit" disabled={working}>Cancel</Button>
                <Button
                    variant="contained"
                    onClick={submit}
                    disabled={working || !subjectId || topic.trim().length < 3 || remaining < 1}
                    startIcon={working ? <CircularProgress size={16} color="inherit" /> : <AutoAwesome />}
                >
                    {working ? 'Drafting…' : 'Draft quiz'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
