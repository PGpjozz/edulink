'use client';

import { useState } from 'react';
import { Box, Paper, ToggleButton, ToggleButtonGroup, Typography, useMediaQuery, useTheme } from '@mui/material';
import { alpha } from '@mui/material/styles';

type Period = { label: string; start: string; end: string; kind: 'LESSON' | 'BREAK' };
type Slot = { period: number; subjectName: string; teacherName?: string | null; time?: string };

const LEGACY_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const LEGACY_PERIODS: Period[] = [
    { label: 'Period 1', start: '08:00', end: '09:00', kind: 'LESSON' },
    { label: 'Period 2', start: '09:00', end: '10:00', kind: 'LESSON' },
    { label: 'Period 3', start: '10:00', end: '11:00', kind: 'LESSON' },
    { label: 'Period 4', start: '11:30', end: '12:30', kind: 'LESSON' },
    { label: 'Period 5', start: '12:30', end: '13:30', kind: 'LESSON' },
];

interface TimetableViewProps {
    timetable: unknown;
    /** Show the teacher under each subject (useful for learners and parents). */
    showTeacher?: boolean;
}

function readTimetable(raw: unknown): { days: string[]; periods: Period[]; slots: Record<string, Slot[]> } | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const t = raw as Record<string, unknown>;
    const v2 = t.version === 2 && Array.isArray(t.days) && Array.isArray(t.periods);
    const days = v2 ? (t.days as string[]) : LEGACY_DAYS;
    const periods = v2 ? (t.periods as Period[]) : LEGACY_PERIODS;

    const slots: Record<string, Slot[]> = {};
    let any = false;
    for (const day of days) {
        const row = t[day];
        if (!Array.isArray(row)) continue;
        slots[day] = row
            .map((s) => s as Record<string, unknown>)
            .map((s) => ({
                period: Number(s.period ?? s.p),
                subjectName: String(s.subjectName ?? s.subject ?? ''),
                teacherName: (s.teacherName as string | null | undefined) ?? null,
                time: s.time as string | undefined,
            }))
            .filter((s) => s.period > 0 && s.subjectName);
        if (slots[day].length) any = true;
    }
    return any ? { days, periods, slots } : null;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function TimetableView({ timetable, showTeacher = false }: TimetableViewProps) {
    const data = readTimetable(timetable);
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const today = WEEKDAYS[new Date().getDay()];
    const [day, setDay] = useState<string | null>(null);

    if (!data) {
        return (
            <Paper sx={{ p: 4, textAlign: 'center', borderRadius: 2 }}>
                <Typography color="text.secondary">No timetable scheduled yet.</Typography>
            </Paper>
        );
    }

    const slotBg = alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.18 : 0.08);

    // Phones: one day at a time, starting on today (or the first school day).
    if (phone) {
        const shown = day ?? (data.days.includes(today) ? today : data.days[0]);
        let n = 0;
        return (
            <Paper sx={{ p: 1.5, borderRadius: 2 }}>
                <ToggleButtonGroup
                    exclusive
                    size="small"
                    value={shown}
                    onChange={(_, v) => v && setDay(v)}
                    sx={{ mb: 1.5, width: '100%', '& .MuiToggleButton-root': { flex: 1, px: 0.5 } }}
                    aria-label="Day"
                >
                    {data.days.map((d) => (
                        <ToggleButton key={d} value={d} aria-label={d}>
                            {d.slice(0, 3)}
                        </ToggleButton>
                    ))}
                </ToggleButtonGroup>
                {data.periods.map((period, i) => {
                    if (period.kind === 'BREAK') {
                        return (
                            <Box key={`b${i}`} py={0.5} mb={1} textAlign="center" sx={{ bgcolor: 'action.hover', borderRadius: 1 }}>
                                <Typography variant="caption" color="text.secondary">
                                    {period.label} · {period.start} – {period.end}
                                </Typography>
                            </Box>
                        );
                    }
                    n++;
                    const num = n;
                    const slot = data.slots[shown]?.find((s) => s.period === num);
                    return (
                        <Box
                            key={`p${i}`}
                            display="flex"
                            gap={1.5}
                            alignItems="center"
                            p={1.25}
                            mb={1}
                            sx={{ border: 1, borderColor: slot ? 'primary.main' : 'divider', borderRadius: 1.5, bgcolor: slot ? slotBg : 'transparent' }}
                        >
                            <Box minWidth={64}>
                                <Typography variant="caption" fontWeight="bold" display="block">{period.start}</Typography>
                                <Typography variant="caption" color="text.secondary">{period.end}</Typography>
                            </Box>
                            <Box minWidth={0}>
                                <Typography fontWeight={slot ? 700 : 400} color={slot ? 'text.primary' : 'text.secondary'} noWrap>
                                    {slot ? slot.subjectName : 'Free'}
                                </Typography>
                                {showTeacher && slot?.teacherName && (
                                    <Typography variant="caption" color="text.secondary">{slot.teacherName}</Typography>
                                )}
                            </Box>
                        </Box>
                    );
                })}
            </Paper>
        );
    }

    let lessonNumber = 0;
    return (
        <Paper sx={{ overflowX: 'auto', p: { xs: 1.5, sm: 3 }, borderRadius: 2 }}>
            <Box sx={{ minWidth: 120 + data.days.length * 130 }}>
                <Box display="flex" borderBottom={1} borderColor="divider" pb={1.5} mb={1.5}>
                    <Box width={110} fontWeight="bold" color="text.secondary">Time</Box>
                    {data.days.map((day) => (
                        <Box key={day} flex={1} textAlign="center" fontWeight="bold">{day}</Box>
                    ))}
                </Box>

                {data.periods.map((period, i) => {
                    if (period.kind === 'BREAK') {
                        return (
                            <Box key={`b${i}`} display="flex" alignItems="center" mb={1}>
                                <Box width={110}>
                                    <Typography variant="caption" color="text.secondary">{period.start} – {period.end}</Typography>
                                </Box>
                                <Box flex={1} textAlign="center" py={0.5} sx={{ bgcolor: 'action.hover', borderRadius: 1 }}>
                                    <Typography variant="caption" fontWeight={600} color="text.secondary">{period.label}</Typography>
                                </Box>
                            </Box>
                        );
                    }
                    lessonNumber++;
                    const num = lessonNumber;
                    return (
                        <Box key={`p${i}`} display="flex" mb={1} alignItems="stretch">
                            <Box width={110} display="flex" flexDirection="column" justifyContent="center">
                                <Typography variant="caption" fontWeight="bold">{period.label}</Typography>
                                <Typography variant="caption" color="text.secondary">{period.start} – {period.end}</Typography>
                            </Box>
                            {data.days.map((day) => {
                                const slot = data.slots[day]?.find((s) => s.period === num);
                                return (
                                    <Box key={day} flex={1} px={0.5}>
                                        <Paper
                                            variant="outlined"
                                            sx={{
                                                p: 1,
                                                height: '100%',
                                                minHeight: 52,
                                                display: 'flex',
                                                flexDirection: 'column',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                bgcolor: slot ? slotBg : 'transparent',
                                                borderColor: slot ? 'primary.main' : 'divider',
                                            }}
                                        >
                                            <Typography variant="body2" fontWeight={slot ? 'bold' : 'normal'} textAlign="center">
                                                {slot ? slot.subjectName : '–'}
                                            </Typography>
                                            {showTeacher && slot?.teacherName && (
                                                <Typography variant="caption" color="text.secondary" textAlign="center">{slot.teacherName}</Typography>
                                            )}
                                        </Paper>
                                    </Box>
                                );
                            })}
                        </Box>
                    );
                })}
            </Box>
        </Paper>
    );
}
