'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Box, Button, Chip, Grid, Paper, Skeleton, Stack, Typography } from '@mui/material';
import { AssignmentLate, Assignment, Grade, EventAvailable, CheckCircle } from '@mui/icons-material';
import { formatRelativeDay } from '@/lib/format';

type Hw = { id: string; title: string; subject: string | null; dueDate: string };
type Mark = { id: string; title: string; subject: string; percent: number | null; date: string };
type Today = {
    child: { id: string; firstName: string } | null;
    overdue: Hw[];
    dueSoon: Hw[];
    marks: Mark[];
    attendance: { today: string | null; absentThisWeek: number; lateThisWeek: number };
};

const STATUS: Record<string, { label: string; color: 'success' | 'error' | 'warning' }> = {
    PRESENT: { label: 'At school today', color: 'success' },
    ABSENT: { label: 'Marked absent today', color: 'error' },
    LATE: { label: 'Arrived late today', color: 'warning' },
};

function Tile({ icon, title, children, href, action }: { icon: React.ReactNode; title: string; children: React.ReactNode; href?: string; action?: string }) {
    return (
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, height: '100%', display: 'flex', flexDirection: 'column' }}>
            <Box display="flex" alignItems="center" gap={1} mb={1}>
                {icon}
                <Typography fontWeight={700}>{title}</Typography>
            </Box>
            <Box flexGrow={1}>{children}</Box>
            {href && action && (
                <Button component={Link} href={href} size="small" sx={{ alignSelf: 'flex-start', mt: 1 }}>
                    {action}
                </Button>
            )}
        </Paper>
    );
}

/** "Today" for one child: attendance, homework to do, and new marks. */
export default function ParentTodayPanel({ childId }: { childId: string }) {
    const [data, setData] = useState<Today | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let alive = true;
        setLoading(true);
        fetch(`/api/parent/today?childId=${encodeURIComponent(childId)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => alive && setData(d))
            .catch(() => {})
            .finally(() => alive && setLoading(false));
        return () => {
            alive = false;
        };
    }, [childId]);

    if (loading) {
        return (
            <Grid container spacing={2} sx={{ mb: 3 }}>
                {[0, 1, 2].map((i) => (
                    <Grid key={i} size={{ xs: 12, md: 4 }}>
                        <Skeleton variant="rounded" height={140} />
                    </Grid>
                ))}
            </Grid>
        );
    }
    if (!data?.child) return null;

    const q = `?childId=${data.child.id}`;
    const status = data.attendance.today ? STATUS[data.attendance.today] : null;
    const todo = [...data.overdue, ...data.dueSoon];

    return (
        <Box mb={3}>
            <Typography variant="h6" mb={1.5}>Today for {data.child.firstName}</Typography>
            <Grid container spacing={2}>
                <Grid size={{ xs: 12, md: 4 }}>
                    <Tile icon={<EventAvailable color="primary" />} title="Attendance">
                        {status ? (
                            <Chip color={status.color} label={status.label} sx={{ mb: 1 }} />
                        ) : (
                            <Typography variant="body2" color="text.secondary" mb={1}>Not marked yet today.</Typography>
                        )}
                        <Typography variant="body2" color="text.secondary">
                            Last 7 days: {data.attendance.absentThisWeek} absent, {data.attendance.lateThisWeek} late
                        </Typography>
                    </Tile>
                </Grid>
                <Grid size={{ xs: 12, md: 4 }}>
                    <Tile
                        icon={data.overdue.length ? <AssignmentLate color="error" /> : <Assignment color="primary" />}
                        title="Homework"
                        href={`/dashboard/parent/homework${q}`}
                        action="All homework"
                    >
                        {todo.length === 0 ? (
                            <Box display="flex" alignItems="center" gap={1}>
                                <CheckCircle color="success" fontSize="small" />
                                <Typography variant="body2">Nothing due this week.</Typography>
                            </Box>
                        ) : (
                            <Stack spacing={0.75}>
                                {todo.slice(0, 4).map((h) => {
                                    const late = data.overdue.some((o) => o.id === h.id);
                                    return (
                                        <Box key={h.id}>
                                            <Typography variant="body2" fontWeight={600} noWrap>{h.title}</Typography>
                                            <Typography variant="caption" color={late ? 'error.main' : 'text.secondary'}>
                                                {h.subject ? `${h.subject} · ` : ''}
                                                {late ? `Late: was due ${formatRelativeDay(h.dueDate)}` : `Due ${formatRelativeDay(h.dueDate)}`}
                                            </Typography>
                                        </Box>
                                    );
                                })}
                                {todo.length > 4 && <Typography variant="caption" color="text.secondary">and {todo.length - 4} more</Typography>}
                            </Stack>
                        )}
                    </Tile>
                </Grid>
                <Grid size={{ xs: 12, md: 4 }}>
                    <Tile icon={<Grade color="primary" />} title="New marks">
                        {data.marks.length === 0 ? (
                            <Typography variant="body2" color="text.secondary">No new marks in the last two weeks.</Typography>
                        ) : (
                            <Stack spacing={0.75}>
                                {data.marks.slice(0, 4).map((m) => (
                                    <Box key={m.id} display="flex" justifyContent="space-between" gap={1}>
                                        <Box minWidth={0}>
                                            <Typography variant="body2" fontWeight={600} noWrap>{m.subject}</Typography>
                                            <Typography variant="caption" color="text.secondary" noWrap display="block">
                                                {m.title} · {formatRelativeDay(m.date)}
                                            </Typography>
                                        </Box>
                                        {m.percent != null && (
                                            <Typography fontWeight={700} color={m.percent >= 50 ? 'success.main' : 'error.main'}>
                                                {m.percent}%
                                            </Typography>
                                        )}
                                    </Box>
                                ))}
                            </Stack>
                        )}
                    </Tile>
                </Grid>
            </Grid>
        </Box>
    );
}
