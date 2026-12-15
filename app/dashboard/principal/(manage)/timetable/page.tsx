'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Divider,
    FormControl,
    InputLabel,
    ListItemIcon,
    ListItemText,
    ListSubheader,
    Menu,
    MenuItem,
    Select,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from '@mui/material';
import { useFeedback } from '@/app/components/ui/Feedback';
import {
    AutoFixHigh,
    Clear,
    Lock as LockIcon,
    LockOpen,
    Print,
    Save,
    SwapHoriz,
} from '@mui/icons-material';
import { findIssues } from '@/lib/timetable/validate';
import type { Lesson } from '@/lib/timetable/types';
import TimetableGrid, { type CellRef } from './TimetableGrid';
import BellSchedule from './BellSchedule';
import LessonsPerWeek from './LessonsPerWeek';
import { cloneGrids, errorText, type ClassGrid, type TimetableConfig, type TimetableData, type Unplaced } from './shared';

import HelpPanel from '@/app/components/ui/HelpPanel';
type Section = 'timetable' | 'lessons' | 'bells';

export default function TimetablePage() {
    const { confirm } = useFeedback();
    const searchParams = useSearchParams();
    const [section, setSection] = useState<Section>('timetable');
    const [data, setData] = useState<TimetableData | null>(null);
    const [grids, setGrids] = useState<Record<string, ClassGrid>>({});
    const [dirty, setDirty] = useState(false);
    const [view, setView] = useState('');
    const [busy, setBusy] = useState<'' | 'generate' | 'save'>('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [unplaced, setUnplaced] = useState<Unplaced[]>([]);
    const [menu, setMenu] = useState<{ ref: CellRef; el: HTMLElement } | null>(null);
    const [swapFrom, setSwapFrom] = useState<CellRef | null>(null);

    const apply = useCallback((next: TimetableData, keepGrids = false) => {
        setData(next);
        if (!keepGrids) {
            setGrids(cloneGrids(next.grids));
            setDirty(false);
        }
        setView((v) => {
            if (v && (v.startsWith('teacher:') || next.classes.some((c) => `class:${c.id}` === v))) return v;
            const wanted = searchParams.get('class');
            const first = next.classes.find((c) => c.id === wanted) ?? next.classes[0];
            return first ? `class:${first.id}` : '';
        });
    }, [searchParams]);

    const load = useCallback(async () => {
        setError('');
        const res = await fetch('/api/timetable');
        if (!res.ok) {
            setError(errorText(await res.text()) || 'Could not load the timetable');
            return;
        }
        apply(await res.json());
    }, [apply]);

    useEffect(() => {
        load();
    }, [load]);

    // Warn before leaving with unsaved changes.
    useEffect(() => {
        if (!dirty) return;
        const handler = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener('beforeunload', handler);
        return () => window.removeEventListener('beforeunload', handler);
    }, [dirty]);

    const classNames = useMemo(() => Object.fromEntries((data?.classes ?? []).map((c) => [c.id, c.name])), [data]);
    const issues = useMemo(
        () => (data ? findIssues(data.config, grids, data.requirements, classNames) : []),
        [data, grids, classNames],
    );

    const teachers = useMemo(() => {
        const m = new Map<string, string>();
        for (const r of data?.requirements ?? []) if (r.teacherProfileId) m.set(r.teacherProfileId, r.teacherName ?? 'Teacher');
        return [...m.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
    }, [data]);

    const classId = view.startsWith('class:') ? view.slice(6) : null;
    const teacherId = view.startsWith('teacher:') ? view.slice(8) : null;
    const config = data?.config;

    /** Where each teacher is, per "day|slot", across all classes. */
    const teacherWhere = useMemo(() => {
        const m = new Map<string, { classId: string; lesson: Lesson }[]>();
        for (const [cid, grid] of Object.entries(grids)) {
            for (const [day, row] of Object.entries(grid)) {
                row.forEach((lesson, slot) => {
                    if (!lesson?.teacherProfileId) return;
                    const key = `${lesson.teacherProfileId}|${day}|${slot}`;
                    m.set(key, [...(m.get(key) ?? []), { classId: cid, lesson }]);
                });
            }
        }
        return m;
    }, [grids]);

    const edit = (classIdToEdit: string, change: (grid: ClassGrid) => void) => {
        setGrids((g) => {
            const next = cloneGrids(g);
            change(next[classIdToEdit]);
            return next;
        });
        setDirty(true);
        setNotice('');
    };

    const generate = async (scope: 'all' | 'class') => {
        if (!data) return;
        const ids = scope === 'class' && classId ? [classId] : data.classes.map((c) => c.id);
        const what = scope === 'class' ? classNames[classId!] : 'every class';
        const ok = await confirm({
            title: `Build a new timetable for ${what}?`,
            message: 'Locked lessons stay where they are; everything else is replaced. Nothing is saved until you click Save.',
            confirmLabel: 'Build timetable',
        });
        if (!ok) return;
        setBusy('generate');
        setError('');
        try {
            const res = await fetch('/api/timetable/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ classIds: ids, grids }),
            });
            if (!res.ok) throw new Error(errorText(await res.text()) || 'Could not generate');
            const out = await res.json();
            setGrids((g) => ({ ...cloneGrids(g), ...out.grids }));
            setUnplaced(out.unplaced ?? []);
            setDirty(true);
            const missing = (out.unplaced ?? []).reduce((n: number, u: Unplaced) => n + u.missing, 0);
            setNotice(
                missing
                    ? `Timetable built. ${missing} lesson${missing === 1 ? '' : 's'} could not be placed (see below). Review, then Save.`
                    : 'Timetable built with no clashes. Review it, change anything you like, then Save.',
            );
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not generate');
        } finally {
            setBusy('');
        }
    };

    const save = async () => {
        setBusy('save');
        setError('');
        try {
            const res = await fetch('/api/timetable', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ grids }),
            });
            if (!res.ok) throw new Error(errorText(await res.text()) || 'Could not save');
            apply(await res.json());
            setUnplaced([]);
            setNotice('Saved. Teachers, learners and parents now see this timetable.');
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save');
        } finally {
            setBusy('');
        }
    };

    const saveSettings = async (body: { config?: TimetableConfig; periodsPerWeek?: Record<string, number | null> }) => {
        if (
            dirty &&
            body.config &&
            !(await confirm({
                title: 'Drop unsaved timetable changes?',
                message: 'Saving the bell schedule reloads the timetable, so your unsaved lesson changes are lost.',
                confirmLabel: 'Save bell schedule',
                danger: true,
            }))
        ) {
            throw new Error('Cancelled');
        }
        const res = await fetch('/api/timetable', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        if (!res.ok) throw new Error(errorText(await res.text()) || 'Could not save');
        // Lessons-per-week changes keep unsaved edits on the timetable.
        apply(await res.json(), dirty && !body.config);
    };

    if (!data || !config) {
        return error ? <Alert severity="error">{error}</Alert> : <Box p={4} textAlign="center"><CircularProgress /></Box>;
    }

    const grid = classId ? grids[classId] : null;
    const classReqs = classId ? data.requirements.filter((r) => r.classId === classId) : [];

    const clashAt = (day: string, slot: number) => {
        if (classId) {
            const lesson = grid?.[day]?.[slot];
            if (!lesson?.teacherProfileId) return undefined;
            const others = (teacherWhere.get(`${lesson.teacherProfileId}|${day}|${slot}`) ?? []).filter((o) => o.classId !== classId);
            return others.length ? `${lesson.teacherName} is also with ${others.map((o) => classNames[o.classId]).join(', ')} now` : undefined;
        }
        if (teacherId) {
            const here = teacherWhere.get(`${teacherId}|${day}|${slot}`) ?? [];
            return here.length > 1 ? `Booked in ${here.map((o) => classNames[o.classId]).join(' and ')}` : undefined;
        }
        return undefined;
    };

    const onCellClick = (ref: CellRef, el: HTMLElement) => {
        if (!classId) return;
        if (swapFrom) {
            if (swapFrom.day !== ref.day || swapFrom.slot !== ref.slot) {
                edit(classId, (g) => {
                    const a = g[swapFrom.day][swapFrom.slot];
                    g[swapFrom.day][swapFrom.slot] = g[ref.day][ref.slot];
                    g[ref.day][ref.slot] = a;
                });
            }
            setSwapFrom(null);
            return;
        }
        setMenu({ ref, el });
    };

    const menuLesson = menu && grid ? grid[menu.ref.day][menu.ref.slot] : null;
    const scheduledCount = (subjectId: string) =>
        grid ? Object.values(grid).flat().filter((l) => l?.subjectId === subjectId).length : 0;

    const classIssues = issues.filter((i) => !classId || i.classId === classId || i.kind === 'TEACHER_CLASH');
    const clashCount = issues.filter((i) => i.kind === 'TEACHER_CLASH').length;
    const hasAnyLesson = Object.values(grids).some((g) => Object.values(g).some((row) => row.some(Boolean)));

    return (
        <Box>
            <HelpPanel id="timetable">
                <ol>
                    <li>Bell schedule: set your school days, periods and breaks.</li>
                    <li>Lessons per week: say how many lessons each class has of each subject.</li>
                    <li>Timetable: click Generate. Lock lessons you want to keep, then generate again to fill the rest.</li>
                    <li>Click a lesson to change it or swap it with another. Clashes show in red. Click Save when it looks right.</li>
                </ol>
                Teachers, learners and parents see the saved timetable straight away.
            </HelpPanel>
            <ToggleButtonGroup exclusive size="small" value={section} onChange={(_e, v: Section | null) => v && setSection(v)} sx={{ mb: 3 }}>
                <ToggleButton value="timetable">Timetable</ToggleButton>
                <ToggleButton value="lessons">Lessons per week</ToggleButton>
                <ToggleButton value="bells">Bell schedule</ToggleButton>
            </ToggleButtonGroup>

            {section === 'bells' && (
                <BellSchedule config={config} onSave={(c) => saveSettings({ config: c })} />
            )}

            {section === 'lessons' && (
                <LessonsPerWeek data={data} onSave={(v) => saveSettings({ periodsPerWeek: v })} />
            )}

            {section === 'timetable' && (
                <Box>
                    {data.classes.length === 0 ? (
                        <Alert severity="info">Create classes and give them subjects first (Classes & Grades, Subjects). Then come back and click Generate.</Alert>
                    ) : (
                        <>
                            <Box display="flex" gap={1} alignItems="center" flexWrap="wrap" mb={2} className="no-print">
                                <FormControl size="small" sx={{ minWidth: 220 }}>
                                    <InputLabel>Show</InputLabel>
                                    <Select value={view} label="Show" onChange={(e) => { setView(e.target.value); setSwapFrom(null); }}>
                                        <ListSubheader>Classes</ListSubheader>
                                        {data.classes.map((c) => (
                                            <MenuItem key={c.id} value={`class:${c.id}`}>{c.name} (Grade {c.grade})</MenuItem>
                                        ))}
                                        {teachers.length > 0 && <ListSubheader>Teachers</ListSubheader>}
                                        {teachers.map((t) => (
                                            <MenuItem key={t.id} value={`teacher:${t.id}`}>{t.name}</MenuItem>
                                        ))}
                                    </Select>
                                </FormControl>
                                <Button variant="contained" startIcon={busy === 'generate' ? <CircularProgress size={16} color="inherit" /> : <AutoFixHigh />} onClick={() => generate('all')} disabled={!!busy}>
                                    Generate all classes
                                </Button>
                                {classId && (
                                    <Button variant="outlined" onClick={() => generate('class')} disabled={!!busy}>Generate {classNames[classId]} only</Button>
                                )}
                                <Box flex={1} />
                                <Button startIcon={<Print />} onClick={() => window.print()}>Print</Button>
                                <Button
                                    variant="contained"
                                    color="success"
                                    startIcon={busy === 'save' ? <CircularProgress size={16} color="inherit" /> : <Save />}
                                    onClick={save}
                                    disabled={!dirty || !!busy}
                                >
                                    {dirty ? 'Save' : 'Saved'}
                                </Button>
                            </Box>

                            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                            {notice && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice('')}>{notice}</Alert>}
                            {!hasAnyLesson && !notice && (
                                <Alert severity="info" sx={{ mb: 2 }}>
                                    No timetable yet. Check <strong>Lessons per week</strong> and <strong>Bell schedule</strong>, then click <strong>Generate all classes</strong>.
                                    You can change any lesson afterwards.
                                </Alert>
                            )}
                            {swapFrom && (
                                <Alert severity="info" sx={{ mb: 2 }} action={<Button color="inherit" size="small" onClick={() => setSwapFrom(null)}>Cancel</Button>}>
                                    Now click the period to swap with.
                                </Alert>
                            )}

                            {classId && grid && (
                                <>
                                    <Box display="flex" gap={1} alignItems="center" flexWrap="wrap" mb={1.5} className="no-print">
                                        <Typography variant="body2" color="text.secondary">Click a period to change, swap or lock it.</Typography>
                                        <Box flex={1} />
                                        <Button size="small" startIcon={<LockIcon />} onClick={() => edit(classId, (g) => Object.values(g).forEach((row) => row.forEach((l) => l && (l.locked = true))))}>Lock all</Button>
                                        <Button size="small" startIcon={<LockOpen />} onClick={() => edit(classId, (g) => Object.values(g).forEach((row) => row.forEach((l) => l && (l.locked = false))))}>Unlock all</Button>
                                        <Button size="small" color="inherit" startIcon={<Clear />} onClick={() => edit(classId, (g) => Object.values(g).forEach((row) => row.forEach((l, i) => { if (l && !l.locked) row[i] = null; })))}>Clear unlocked</Button>
                                    </Box>
                                    <Typography variant="h6" sx={{ display: 'none', '@media print': { display: 'block' } }}>{classNames[classId]} timetable</Typography>
                                    <TimetableGrid config={config} cell={(d, s) => grid[d]?.[s] ?? null} onCellClick={onCellClick} clashAt={clashAt} swapFrom={swapFrom} />
                                    <Box display="flex" gap={1} flexWrap="wrap" mt={1.5}>
                                        {classReqs.map((r) => {
                                            const n = scheduledCount(r.subjectId);
                                            return (
                                                <Chip
                                                    key={r.subjectId}
                                                    size="small"
                                                    variant={n === r.perWeek ? 'outlined' : 'filled'}
                                                    color={n === r.perWeek ? 'success' : n < r.perWeek ? 'warning' : 'error'}
                                                    label={`${r.subjectName} ${n}/${r.perWeek}`}
                                                />
                                            );
                                        })}
                                    </Box>
                                </>
                            )}

                            {teacherId && (
                                <>
                                    <Typography variant="body2" color="text.secondary" mb={1.5}>
                                        {teachers.find((t) => t.id === teacherId)?.name}&apos;s week, across every class. To change it, open the class.
                                    </Typography>
                                    <TimetableGrid
                                        config={config}
                                        clashAt={clashAt}
                                        cell={(d, s) => {
                                            const here = teacherWhere.get(`${teacherId}|${d}|${s}`) ?? [];
                                            if (!here.length) return null;
                                            return { ...here[0].lesson, teacherName: here.map((o) => classNames[o.classId]).join(' + '), locked: false };
                                        }}
                                    />
                                </>
                            )}

                            {(unplaced.length > 0 || classIssues.length > 0) && (
                                <Box mt={3} className="no-print">
                                    <Typography variant="subtitle2" gutterBottom>
                                        Needs attention{clashCount ? ` · ${clashCount} teacher clash${clashCount === 1 ? '' : 'es'}` : ''}
                                    </Typography>
                                    {unplaced.map((u) => (
                                        <Alert key={`${u.classId}${u.subjectId}`} severity="warning" sx={{ mb: 1 }}>
                                            {u.className}: {u.missing} {u.subjectName} lesson{u.missing === 1 ? '' : 's'} not placed. {u.reason}.
                                        </Alert>
                                    ))}
                                    {classIssues.slice(0, 12).map((i, k) => (
                                        <Alert key={k} severity={i.kind === 'TEACHER_CLASH' || i.kind === 'OVER_CAPACITY' ? 'error' : 'info'} sx={{ mb: 1 }}>
                                            {i.message}
                                        </Alert>
                                    ))}
                                    {classIssues.length > 12 && (
                                        <Typography variant="caption" color="text.secondary">and {classIssues.length - 12} more</Typography>
                                    )}
                                </Box>
                            )}
                        </>
                    )}
                </Box>
            )}

            <Menu anchorEl={menu?.el} open={!!menu} onClose={() => setMenu(null)}>
                {menu && classId && [
                    <ListSubheader key="h">{menu.ref.day}, period {menu.ref.slot + 1}</ListSubheader>,
                    ...classReqs.map((r) => {
                        const busyWith = r.teacherProfileId
                            ? (teacherWhere.get(`${r.teacherProfileId}|${menu.ref.day}|${menu.ref.slot}`) ?? []).filter((o) => o.classId !== classId)
                            : [];
                        const n = scheduledCount(r.subjectId);
                        return (
                            <MenuItem
                                key={r.subjectId}
                                selected={menuLesson?.subjectId === r.subjectId}
                                onClick={() => {
                                    edit(classId, (g) => {
                                        g[menu.ref.day][menu.ref.slot] = {
                                            subjectId: r.subjectId,
                                            subjectName: r.subjectName,
                                            teacherProfileId: r.teacherProfileId,
                                            teacherName: r.teacherName,
                                            locked: menuLesson?.locked ?? false,
                                        };
                                    });
                                    setMenu(null);
                                }}
                            >
                                <ListItemText
                                    primary={`${r.subjectName}  ${n}/${r.perWeek}`}
                                    secondary={busyWith.length ? `${r.teacherName} is with ${busyWith.map((o) => classNames[o.classId]).join(', ')} then` : r.teacherName ?? 'No teacher'}
                                    secondaryTypographyProps={{ color: busyWith.length ? 'error' : 'text.secondary' }}
                                />
                            </MenuItem>
                        );
                    }),
                    <Divider key="d" />,
                    menuLesson && (
                        <MenuItem key="lock" onClick={() => { edit(classId, (g) => { const l = g[menu.ref.day][menu.ref.slot]; if (l) l.locked = !l.locked; }); setMenu(null); }}>
                            <ListItemIcon>{menuLesson.locked ? <LockOpen fontSize="small" /> : <LockIcon fontSize="small" />}</ListItemIcon>
                            {menuLesson.locked ? 'Unlock' : 'Lock (keep when generating)'}
                        </MenuItem>
                    ),
                    <MenuItem key="swap" onClick={() => { setSwapFrom(menu.ref); setMenu(null); }}>
                        <ListItemIcon><SwapHoriz fontSize="small" /></ListItemIcon>
                        Swap with another period…
                    </MenuItem>,
                    menuLesson && (
                        <MenuItem key="clear" onClick={() => { edit(classId, (g) => { g[menu.ref.day][menu.ref.slot] = null; }); setMenu(null); }}>
                            <ListItemIcon><Clear fontSize="small" /></ListItemIcon>
                            Make free period
                        </MenuItem>
                    ),
                ]}
            </Menu>
        </Box>
    );
}
