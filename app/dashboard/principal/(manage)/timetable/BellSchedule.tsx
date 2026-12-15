'use client';

import { useEffect, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    FormControlLabel,
    FormGroup,
    IconButton,
    MenuItem,
    Select,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import { ArrowDownward, ArrowUpward, Delete } from '@mui/icons-material';
import { ALL_DAYS, DEFAULT_TIMETABLE_CONFIG, parseTimetableConfig } from '@/lib/timetable/config';
import type { BellPeriod, TimetableConfig } from '@/lib/timetable/types';

function addMinutes(time: string, minutes: number) {
    const [h, m] = time.split(':').map(Number);
    const total = Math.min(23 * 60 + 59, h * 60 + m + minutes);
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Days, lesson periods and breaks. Every school day uses the same periods. */
export default function BellSchedule({
    config,
    onSave,
}: {
    config: TimetableConfig;
    onSave: (config: TimetableConfig) => Promise<void>;
}) {
    const [days, setDays] = useState<string[]>(config.days);
    const [periods, setPeriods] = useState<BellPeriod[]>(config.periods);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [saved, setSaved] = useState(false);

    useEffect(() => {
        setDays(config.days);
        setPeriods(config.periods);
    }, [config]);

    const lessonCount = periods.filter((p) => p.kind === 'LESSON').length;
    const before = config.periods.filter((p) => p.kind === 'LESSON').length;

    const update = (i: number, patch: Partial<BellPeriod>) => {
        setSaved(false);
        setPeriods((ps) => ps.map((p, k) => (k === i ? { ...p, ...patch } : p)));
    };

    const add = (kind: BellPeriod['kind']) => {
        setSaved(false);
        setPeriods((ps) => {
            const start = ps.length ? ps[ps.length - 1].end : '07:45';
            const n = ps.filter((p) => p.kind === 'LESSON').length + 1;
            return [
                ...ps,
                { kind, label: kind === 'BREAK' ? 'Break' : `Period ${n}`, start, end: addMinutes(start, kind === 'BREAK' ? 20 : 45) },
            ];
        });
    };

    const move = (i: number, dir: -1 | 1) => {
        const j = i + dir;
        if (j < 0 || j >= periods.length) return;
        setSaved(false);
        setPeriods((ps) => {
            const next = [...ps];
            [next[i], next[j]] = [next[j], next[i]];
            return next;
        });
    };

    const save = async () => {
        const parsed = parseTimetableConfig({ days, periods });
        if (!parsed.config) {
            setError(parsed.error ?? 'Check the periods');
            return;
        }
        setError('');
        setSaving(true);
        try {
            await onSave(parsed.config);
            setSaved(true);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save');
        } finally {
            setSaving(false);
        }
    };

    return (
        <Box maxWidth={760}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                Set the school day once. The generator fills the lesson periods; breaks stay empty.
            </Typography>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            {saved && <Alert severity="success" sx={{ mb: 2 }}>Bell schedule saved.</Alert>}
            {lessonCount < before && (
                <Alert severity="warning" sx={{ mb: 2 }}>
                    You are removing lesson periods. Lessons in the removed periods are dropped from every class.
                </Alert>
            )}

            <Typography variant="subtitle2">School days</Typography>
            <FormGroup row sx={{ mb: 2 }}>
                {ALL_DAYS.map((d) => (
                    <FormControlLabel
                        key={d}
                        label={d}
                        control={
                            <Checkbox
                                checked={days.includes(d)}
                                onChange={(e) => {
                                    setSaved(false);
                                    setDays((ds) => (e.target.checked ? ALL_DAYS.filter((x) => ds.includes(x) || x === d) : ds.filter((x) => x !== d)));
                                }}
                            />
                        }
                    />
                ))}
            </FormGroup>

            <Typography variant="subtitle2" gutterBottom>
                Periods ({lessonCount} lessons a day, {lessonCount * days.length} a week)
            </Typography>
            {periods.map((p, i) => (
                <Box key={i} display="flex" gap={1} alignItems="center" mb={1} flexWrap="wrap">
                    <Select size="small" value={p.kind} onChange={(e) => update(i, { kind: e.target.value as BellPeriod['kind'] })} sx={{ width: 110 }}>
                        <MenuItem value="LESSON">Lesson</MenuItem>
                        <MenuItem value="BREAK">Break</MenuItem>
                    </Select>
                    <TextField size="small" label="Name" value={p.label} onChange={(e) => update(i, { label: e.target.value })} sx={{ width: 150 }} />
                    <TextField size="small" type="time" label="Start" value={p.start} onChange={(e) => update(i, { start: e.target.value })} InputLabelProps={{ shrink: true }} sx={{ width: 120 }} />
                    <TextField size="small" type="time" label="End" value={p.end} onChange={(e) => update(i, { end: e.target.value })} InputLabelProps={{ shrink: true }} sx={{ width: 120 }} />
                    <Tooltip title="Move up"><span><IconButton size="small" aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUpward fontSize="small" /></IconButton></span></Tooltip>
                    <Tooltip title="Move down"><span><IconButton size="small" aria-label="Move down" onClick={() => move(i, 1)} disabled={i === periods.length - 1}><ArrowDownward fontSize="small" /></IconButton></span></Tooltip>
                    <Tooltip title="Remove"><IconButton size="small" aria-label="Remove" onClick={() => { setSaved(false); setPeriods((ps) => ps.filter((_, k) => k !== i)); }}><Delete fontSize="small" /></IconButton></Tooltip>
                </Box>
            ))}

            <Box display="flex" gap={1} mt={1} flexWrap="wrap">
                <Button onClick={() => add('LESSON')}>Add lesson period</Button>
                <Button onClick={() => add('BREAK')}>Add break</Button>
                <Button
                    color="inherit"
                    onClick={() => {
                        setSaved(false);
                        setDays(DEFAULT_TIMETABLE_CONFIG.days);
                        setPeriods(DEFAULT_TIMETABLE_CONFIG.periods);
                    }}
                >
                    Use a standard day
                </Button>
                <Box flex={1} />
                <Button variant="contained" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save bell schedule'}</Button>
            </Box>
        </Box>
    );
}
