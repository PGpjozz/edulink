'use client';

import { useEffect, useState } from 'react';
import {
    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    TextField,
    Button,
    FormControl,
    InputLabel,
    Select,
    MenuItem,
    Alert,
    Box,
    FormControlLabel,
    Switch,
    Typography,
} from '@mui/material';
import { termForDate, type TermCalendar } from '@/lib/terms';

export type AssessmentFormValue = {
    id: string;
    title: string;
    type: string;
    totalMarks: number;
    weight: number;
    date: string;
    term?: number;
    year?: number;
    released?: boolean;
};

interface AddAssessmentModalProps {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
    subjectId: string;
    /** When given, the dialog edits this assessment instead of creating one. */
    assessment?: AssessmentFormValue | null;
}

const TYPES = [
    { value: 'TEST', label: 'Test' },
    { value: 'EXAM', label: 'Exam' },
    { value: 'ASSIGNMENT', label: 'Assignment (learners hand in work)' },
    { value: 'PROJECT', label: 'Project (learners hand in work)' },
    { value: 'PRACTICAL', label: 'Practical (learners hand in work)' },
    { value: 'ORAL', label: 'Oral' },
];

let calendarCache: TermCalendar | null = null;

function termOf(dateStr: string): { term: number; year: number } {
    const d = dateStr ? new Date(`${dateStr}T12:00:00`) : new Date();
    return termForDate(d, calendarCache);
}

const today = () => new Date().toISOString().slice(0, 10);

export default function AddAssessmentModal({ open, onClose, onSuccess, subjectId, assessment }: AddAssessmentModalProps) {
    const editing = !!assessment;
    const [title, setTitle] = useState('');
    const [type, setType] = useState('TEST');
    const [totalMarks, setTotalMarks] = useState('');
    const [weight, setWeight] = useState('');
    const [date, setDate] = useState(today());
    const [term, setTerm] = useState<number>(termOf(today()).term);
    const [termTouched, setTermTouched] = useState(false);
    const [released, setReleased] = useState(true);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!open || calendarCache) return;
        fetch('/api/school/terms')
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
                if (!d) return;
                calendarCache = d.calendar ?? {};
                if (!termTouched && date) setTerm(termOf(date).term);
            })
            .catch(() => undefined);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    useEffect(() => {
        if (!open) return;
        setError('');
        if (assessment) {
            setTitle(assessment.title);
            setType(assessment.type);
            setTotalMarks(String(assessment.totalMarks));
            setWeight(String(assessment.weight));
            const d = assessment.date.slice(0, 10);
            setDate(d);
            setTerm(assessment.term ?? termOf(d).term);
            setTermTouched(true);
            setReleased(assessment.released ?? true);
        } else {
            setTitle('');
            setType('TEST');
            setTotalMarks('');
            setWeight('');
            setDate(today());
            setTerm(termOf(today()).term);
            setTermTouched(false);
            setReleased(true);
        }
    }, [open, assessment]);

    const onDateChange = (value: string) => {
        setDate(value);
        if (!termTouched && value) setTerm(termOf(value).term);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');

        const total = Number(totalMarks);
        const w = Number(weight);
        if (!Number.isInteger(total) || total < 1) return setError('Total marks must be a whole number of at least 1.');
        if (!Number.isFinite(w) || w < 0 || w > 100) return setError('Weight must be from 0 to 100.');

        setLoading(true);
        try {
            const payload = {
                subjectId,
                title: title.trim(),
                type,
                totalMarks: total,
                weight: w,
                date,
                term,
                year: termOf(date).year,
                released,
            };
            const res = await fetch(editing ? `/api/assessments/${assessment!.id}` : '/api/assessments', {
                method: editing ? 'PATCH' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });

            if (!res.ok) {
                const text = await res.text();
                throw new Error(text || 'Could not save the assessment.');
            }

            onSuccess();
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save the assessment.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
            <DialogTitle>{editing ? 'Edit assessment' : 'Create assessment'}</DialogTitle>
            <form onSubmit={handleSubmit}>
                <DialogContent>
                    {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

                    <TextField
                        autoFocus
                        margin="dense"
                        label="Title (e.g. Term 1 Test)"
                        fullWidth
                        required
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        inputProps={{ maxLength: 120 }}
                    />

                    <FormControl fullWidth margin="dense" sx={{ mt: 2 }}>
                        <InputLabel>Type</InputLabel>
                        <Select value={type} label="Type" onChange={(e) => setType(e.target.value)}>
                            {TYPES.map((t) => (
                                <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>
                            ))}
                        </Select>
                    </FormControl>

                    <Box display="flex" gap={2} mt={1}>
                        <TextField
                            margin="dense"
                            label="Total marks"
                            type="number"
                            fullWidth
                            required
                            value={totalMarks}
                            onChange={(e) => setTotalMarks(e.target.value)}
                            inputProps={{ min: 1, max: 1000, step: 1 }}
                            helperText={editing ? 'Cannot go below the highest mark already given' : ' '}
                        />
                        <TextField
                            margin="dense"
                            label="Weight"
                            type="number"
                            fullWidth
                            required
                            value={weight}
                            onChange={(e) => setWeight(e.target.value)}
                            inputProps={{ min: 0, max: 100 }}
                            helperText="How much it counts in the term mark"
                        />
                    </Box>

                    <Box display="flex" gap={2} mt={1}>
                        <TextField
                            margin="dense"
                            label="Date"
                            type="date"
                            fullWidth
                            required
                            InputLabelProps={{ shrink: true }}
                            value={date}
                            onChange={(e) => onDateChange(e.target.value)}
                        />
                        <FormControl fullWidth margin="dense">
                            <InputLabel>Term</InputLabel>
                            <Select
                                value={term}
                                label="Term"
                                onChange={(e) => {
                                    setTerm(Number(e.target.value));
                                    setTermTouched(true);
                                }}
                            >
                                {[1, 2, 3, 4].map((t) => (
                                    <MenuItem key={t} value={t}>Term {t}</MenuItem>
                                ))}
                            </Select>
                        </FormControl>
                    </Box>

                    <FormControlLabel
                        sx={{ mt: 2 }}
                        control={<Switch checked={released} onChange={(e) => setReleased(e.target.checked)} />}
                        label="Learners and parents can see the marks"
                    />
                    <Typography variant="caption" color="text.secondary" display="block">
                        Turn this off while you are still marking or moderating, then switch it on to release the marks.
                    </Typography>
                </DialogContent>
                <DialogActions sx={{ p: 3 }}>
                    <Button onClick={onClose} disabled={loading}>Cancel</Button>
                    <Button type="submit" variant="contained" disabled={loading}>
                        {editing ? 'Save changes' : 'Create'}
                    </Button>
                </DialogActions>
            </form>
        </Dialog>
    );
}
