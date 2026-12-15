'use client';

import { Box, Paper, Tooltip, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { Lock as LockIcon, SwapHoriz } from '@mui/icons-material';
import type { Lesson, TimetableConfig } from '@/lib/timetable/types';
import { subjectColour } from './shared';

export type CellRef = { day: string; slot: number };

/**
 * A week drawn from the school's bell schedule. Lesson cells are clickable when `onCellClick`
 * is given; breaks span the whole row.
 */
export default function TimetableGrid({
    config,
    cell,
    onCellClick,
    clashAt,
    swapFrom,
}: {
    config: TimetableConfig;
    /** The lesson at a day and lesson slot (or a label for read-only views). */
    cell: (day: string, slot: number) => (Lesson & { label?: string }) | null;
    onCellClick?: (ref: CellRef, el: HTMLElement) => void;
    /** A message when this cell has a teacher clash. */
    clashAt?: (day: string, slot: number) => string | undefined;
    swapFrom?: CellRef | null;
}) {
    let slot = -1;
    return (
        <Paper variant="outlined" sx={{ overflowX: 'auto', p: { xs: 1, sm: 2 } }} className="timetable-print">
            <Box sx={{ minWidth: 110 + config.days.length * 140 }}>
                <Box display="flex" pb={1} mb={1} borderBottom={1} borderColor="divider">
                    <Box width={110} />
                    {config.days.map((d) => (
                        <Box key={d} flex={1} textAlign="center" fontWeight={700}>{d}</Box>
                    ))}
                </Box>
                {config.periods.map((p, i) => {
                    if (p.kind === 'BREAK') {
                        return (
                            <Box key={i} display="flex" alignItems="center" mb={0.75}>
                                <Box width={110}><Typography variant="caption" color="text.secondary">{p.start} – {p.end}</Typography></Box>
                                <Box flex={1} textAlign="center" py={0.4} sx={{ bgcolor: 'action.hover', borderRadius: 1 }}>
                                    <Typography variant="caption" fontWeight={600} color="text.secondary">{p.label}</Typography>
                                </Box>
                            </Box>
                        );
                    }
                    slot++;
                    const s = slot;
                    return (
                        <Box key={i} display="flex" alignItems="stretch" mb={0.75}>
                            <Box width={110} display="flex" flexDirection="column" justifyContent="center">
                                <Typography variant="caption" fontWeight={700}>{p.label}</Typography>
                                <Typography variant="caption" color="text.secondary">{p.start} – {p.end}</Typography>
                            </Box>
                            {config.days.map((day) => {
                                const lesson = cell(day, s);
                                const clash = clashAt?.(day, s);
                                const isSwapSource = swapFrom?.day === day && swapFrom?.slot === s;
                                const colour = lesson ? subjectColour(lesson.subjectName) : null;
                                const box = (
                                    <Box
                                        onClick={onCellClick ? (e) => onCellClick({ day, slot: s }, e.currentTarget) : undefined}
                                        sx={{
                                            minHeight: 56,
                                            height: '100%',
                                            p: 0.75,
                                            borderRadius: 1.5,
                                            border: '1.5px solid',
                                            borderColor: clash ? 'error.main' : isSwapSource ? 'primary.main' : colour?.border ?? 'divider',
                                            borderStyle: lesson || isSwapSource ? 'solid' : 'dashed',
                                            bgcolor: clash ? (t) => alpha(t.palette.error.main, 0.14) : colour?.bg ?? 'transparent',
                                            cursor: onCellClick ? 'pointer' : 'default',
                                            position: 'relative',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            justifyContent: 'center',
                                            alignItems: 'center',
                                            textAlign: 'center',
                                            transition: 'transform .08s',
                                            '&:hover': onCellClick ? { transform: 'scale(1.02)', boxShadow: 1 } : undefined,
                                            outline: isSwapSource ? '2px solid' : 'none',
                                            outlineColor: 'primary.main',
                                        }}
                                    >
                                        {lesson ? (
                                            <>
                                                <Typography variant="body2" fontWeight={700} lineHeight={1.2} sx={{ color: '#1f2933' }}>
                                                    {lesson.label ?? lesson.subjectName}
                                                </Typography>
                                                <Typography variant="caption" sx={{ color: lesson.teacherName ? '#52606d' : '#b45309' }} lineHeight={1.2}>
                                                    {lesson.teacherName ?? 'No teacher'}
                                                </Typography>
                                                {lesson.locked && (
                                                    <LockIcon sx={{ position: 'absolute', top: 3, right: 3, fontSize: 13, color: '#52606d' }} />
                                                )}
                                            </>
                                        ) : (
                                            <Typography variant="caption" color="text.disabled">
                                                {isSwapSource ? <SwapHoriz fontSize="small" /> : 'Free'}
                                            </Typography>
                                        )}
                                    </Box>
                                );
                                return (
                                    <Box key={day} flex={1} px={0.4}>
                                        {clash ? <Tooltip title={clash}>{box}</Tooltip> : box}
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
