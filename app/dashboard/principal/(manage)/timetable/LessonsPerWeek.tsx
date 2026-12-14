'use client';

import { useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Chip,
    Paper,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    TextField,
    Typography,
} from '@mui/material';
import type { PlannedRequirement, TimetableData } from './shared';

/**
 * How many lessons each class has of each subject. Blank means "use the suggestion",
 * which shares the week out with a little more time for Maths and languages.
 */
export default function LessonsPerWeek({
    data,
    onSave,
}: {
    data: TimetableData;
    onSave: (values: Record<string, number | null>) => Promise<void>;
}) {
    const [values, setValues] = useState<Record<string, string>>({});
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [saved, setSaved] = useState(false);

    useEffect(() => {
        setValues(Object.fromEntries(data.requirements.map((r) => [r.classSubjectId, r.savedPerWeek === null ? '' : String(r.savedPerWeek)])));
    }, [data.requirements]);

    const week = data.config.days.length * data.config.periods.filter((p) => p.kind === 'LESSON').length;
    const effective = (r: PlannedRequirement) => (values[r.classSubjectId] === '' || values[r.classSubjectId] === undefined ? r.suggestedPerWeek : Number(values[r.classSubjectId]) || 0);

    const teacherLoad = useMemo(() => {
        const m = new Map<string, { name: string; lessons: number }>();
        for (const r of data.requirements) {
            if (!r.teacherProfileId) continue;
            const e = m.get(r.teacherProfileId) ?? { name: r.teacherName ?? 'Teacher', lessons: 0 };
            e.lessons += effective(r);
            m.set(r.teacherProfileId, e);
        }
        return [...m.values()].sort((a, b) => b.lessons - a.lessons);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [data.requirements, values]);

    const unassigned = data.requirements.filter((r) => !r.teacherProfileId);

    const save = async () => {
        setSaving(true);
        setError('');
        try {
            const changed: Record<string, number | null> = {};
            for (const r of data.requirements) {
                const v = values[r.classSubjectId] ?? '';
                const next = v === '' ? null : Math.max(0, Math.round(Number(v) || 0));
                if (next !== r.savedPerWeek) changed[r.classSubjectId] = next;
            }
            await onSave(changed);
            setSaved(true);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save');
        } finally {
            setSaving(false);
        }
    };

    if (data.classes.length === 0) {
        return <Alert severity="info">Create classes and give them subjects first (Classes & Grades, Subjects).</Alert>;
    }

    return (
        <Box>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                Leave a box blank to use the suggestion (shown greyed). The week has {week} lesson periods per class.
            </Typography>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            {saved && <Alert severity="success" sx={{ mb: 2 }}>Saved. Generate the timetable again to use the new numbers.</Alert>}
            {unassigned.length > 0 && (
                <Alert severity="warning" sx={{ mb: 2 }}>
                    {unassigned.length} subject{unassigned.length === 1 ? ' has' : 's have'} no teacher yet. They can still be placed, but clashes cannot be checked. Assign teachers on Subjects.
                </Alert>
            )}

            <Box display="grid" gridTemplateColumns={{ xs: '1fr', lg: '2fr 1fr' }} gap={3}>
                <Box display="grid" gap={2}>
                    {data.classes.map((klass) => {
                        const reqs = data.requirements.filter((r) => r.classId === klass.id);
                        const total = reqs.reduce((n, r) => n + effective(r), 0);
                        return (
                            <Paper key={klass.id} variant="outlined" sx={{ p: 2 }}>
                                <Box display="flex" alignItems="center" gap={1} mb={1}>
                                    <Typography fontWeight={700}>{klass.name}</Typography>
                                    <Typography variant="body2" color="text.secondary">Grade {klass.grade}</Typography>
                                    <Box flex={1} />
                                    <Chip
                                        size="small"
                                        color={total > week ? 'error' : total === week ? 'success' : 'default'}
                                        label={`${total} / ${week} periods`}
                                    />
                                </Box>
                                {reqs.length === 0 ? (
                                    <Typography variant="body2" color="text.secondary">No subjects yet.</Typography>
                                ) : (
                                    <Table size="small">
                                        <TableHead>
                                            <TableRow>
                                                <TableCell>Subject</TableCell>
                                                <TableCell>Teacher</TableCell>
                                                <TableCell width={130}>Lessons a week</TableCell>
                                            </TableRow>
                                        </TableHead>
                                        <TableBody>
                                            {reqs.map((r) => (
                                                <TableRow key={r.classSubjectId}>
                                                    <TableCell>{r.subjectName}</TableCell>
                                                    <TableCell sx={{ color: r.teacherName ? undefined : 'warning.main' }}>{r.teacherName ?? 'No teacher yet'}</TableCell>
                                                    <TableCell>
                                                        <TextField
                                                            size="small"
                                                            type="number"
                                                            value={values[r.classSubjectId] ?? ''}
                                                            placeholder={String(r.suggestedPerWeek)}
                                                            onChange={(e) => {
                                                                setSaved(false);
                                                                setValues((v) => ({ ...v, [r.classSubjectId]: e.target.value }));
                                                            }}
                                                            inputProps={{ min: 0, max: 40 }}
                                                            sx={{ width: 90 }}
                                                        />
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                )}
                            </Paper>
                        );
                    })}
                </Box>

                <Box>
                    <Paper variant="outlined" sx={{ p: 2, position: { lg: 'sticky' }, top: 16 }}>
                        <Typography fontWeight={700} gutterBottom>Teacher workload</Typography>
                        {teacherLoad.length === 0 ? (
                            <Typography variant="body2" color="text.secondary">No teachers assigned yet.</Typography>
                        ) : (
                            teacherLoad.map((t) => (
                                <Box key={t.name} display="flex" justifyContent="space-between" py={0.5}>
                                    <Typography variant="body2">{t.name}</Typography>
                                    <Typography variant="body2" color={t.lessons > week ? 'error.main' : 'text.secondary'} fontWeight={t.lessons > week ? 700 : 400}>
                                        {t.lessons} / {week}
                                    </Typography>
                                </Box>
                            ))
                        )}
                        <Box display="flex" gap={1} mt={2} flexWrap="wrap">
                            <Button
                                color="inherit"
                                onClick={() => {
                                    setSaved(false);
                                    setValues(Object.fromEntries(data.requirements.map((r) => [r.classSubjectId, ''])));
                                }}
                            >
                                Use suggestions
                            </Button>
                            <Box flex={1} />
                            <Button variant="contained" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
                        </Box>
                    </Paper>
                </Box>
            </Box>
        </Box>
    );
}
