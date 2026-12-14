'use client';

import { useEffect, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    FormControl,
    InputLabel,
    MenuItem,
    Select,
    Typography,
} from '@mui/material';
import type { SubjectData, TeacherOption } from './types';

function errorText(msg: string) {
    try {
        const parsed = JSON.parse(msg);
        if (parsed?.error) return parsed.error as string;
    } catch {
        /* plain text */
    }
    return msg;
}

/**
 * Choose who teaches a subject: one teacher for every class that takes it,
 * or a different teacher per class. Saves straight to the classes, so teachers
 * see the subject, its learners and its mark book right away.
 */
export default function SubjectTeachersDialog({
    subject,
    teachers,
    onClose,
    onSaved,
}: {
    subject: SubjectData | null;
    teachers: TeacherOption[];
    onClose: () => void;
    onSaved: () => void;
}) {
    const classes = subject?.classSubjects ?? [];
    const [perClass, setPerClass] = useState<Record<string, string>>({});
    const [allTeacher, setAllTeacher] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!subject) return;
        const initial: Record<string, string> = {};
        for (const cs of subject.classSubjects ?? []) initial[cs.classId] = cs.teacherProfileId ?? '';
        setPerClass(initial);
        const distinct = [...new Set(Object.values(initial))];
        setAllTeacher(distinct.length === 1 ? distinct[0] : '');
        setError('');
    }, [subject]);

    const applyToAll = (teacherProfileId: string) => {
        setAllTeacher(teacherProfileId);
        setPerClass(Object.fromEntries(classes.map((cs) => [cs.classId, teacherProfileId])));
    };

    const save = async () => {
        if (!subject) return;
        setSaving(true);
        setError('');
        try {
            const sameForAll = classes.every((cs) => (perClass[cs.classId] ?? '') === allTeacher);
            // One teacher for everything: also make them the subject's default, so classes added later get them too.
            if (sameForAll) {
                const res = await fetch('/api/subjects', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ subjectId: subject.id, teacherProfileId: allTeacher || null }),
                });
                if (!res.ok) throw new Error(errorText(await res.text()) || 'Could not save');
            }

            for (const cs of classes) {
                const wanted = perClass[cs.classId] ?? '';
                if (wanted === (cs.teacherProfileId ?? '')) continue;
                const r = await fetch('/api/class-subjects', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ classId: cs.classId, subjectId: subject.id, teacherProfileId: wanted || null }),
                });
                if (!r.ok) throw new Error(errorText(await r.text()) || `Could not save the teacher for ${cs.class?.name ?? 'a class'}`);
            }
            onSaved();
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save');
        } finally {
            setSaving(false);
        }
    };

    const teacherSelect = (value: string, onChange: (v: string) => void, label: string) => (
        <FormControl fullWidth size="small" margin="dense">
            <InputLabel>{label}</InputLabel>
            <Select value={value} label={label} onChange={(e) => onChange(e.target.value)}>
                <MenuItem value=""><em>No teacher yet</em></MenuItem>
                {teachers.map((t) => (
                    <MenuItem key={t.teacherProfileId} value={t.teacherProfileId}>{t.name}</MenuItem>
                ))}
            </Select>
        </FormControl>
    );

    return (
        <Dialog open={!!subject} onClose={onClose} maxWidth="sm" fullWidth>
            <DialogTitle>Who teaches {subject?.name} (Grade {subject?.grade})</DialogTitle>
            <DialogContent>
                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                {teachers.length === 0 && (
                    <Alert severity="info" sx={{ mb: 2 }}>Add teachers first (Users → Add a person).</Alert>
                )}

                {teacherSelect(allTeacher, applyToAll, 'Same teacher for every class')}

                <Divider sx={{ my: 2 }}>or per class</Divider>

                {classes.length === 0 ? (
                    <Typography variant="body2" color="text.secondary">
                        No class takes this subject yet. Create the Grade {subject?.grade} classes, or edit the subject to choose its classes.
                    </Typography>
                ) : (
                    classes.map((cs) => (
                        <Box key={cs.classId} display="flex" alignItems="center" gap={2}>
                            <Typography sx={{ minWidth: 70 }} fontWeight={600}>{cs.class?.name ?? 'Class'}</Typography>
                            {teacherSelect(perClass[cs.classId] ?? '', (v) => {
                                setPerClass((prev) => ({ ...prev, [cs.classId]: v }));
                                setAllTeacher('');
                            }, 'Teacher')}
                        </Box>
                    ))
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>Cancel</Button>
                <Button variant="contained" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
            </DialogActions>
        </Dialog>
    );
}
