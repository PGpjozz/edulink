'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Container, Typography, Box, Button, Stack, Chip, Dialog,
    DialogTitle, DialogContent, DialogActions, TextField, FormControl,
    InputLabel, Select, MenuItem, Alert, Table, TableHead, TableRow, TableCell, TableBody,
    Link as MuiLink, Tabs, Tab, FormGroup, FormControlLabel, Checkbox, IconButton, Tooltip,
    LinearProgress, useMediaQuery, useTheme,
} from '@mui/material';
import { Assignment, Edit, Delete } from '@mui/icons-material';
import FileOrLinkInput from '@/app/components/FileOrLinkInput';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import ContentPanel from '@/app/components/ui/ContentPanel';
import EmptyState from '@/app/components/ui/EmptyState';
import { useFeedback } from '@/app/components/ui/Feedback';
import ExcelDownloadButton from '@/app/components/ExcelDownloadButton';
import { formatDate, formatDateTime } from '@/lib/format';

type HomeworkItem = {
    id: string;
    title: string;
    description?: string | null;
    dueDate: string;
    fileUrl?: string | null;
    subjectId?: string | null;
    classId?: string | null;
    subject?: { name: string } | null;
    class?: { name: string; grade?: string } | null;
    teacher?: { firstName: string; lastName: string } | null;
    _count?: { submissions: number };
    ungraded?: number;
    classSize?: number | null;
    canEdit?: boolean;
};

type Pair = { classId: string; className: string; grade: string; subjectId: string; subjectName: string };

type Row = {
    learnerId: string;
    firstName: string;
    lastName: string;
    submission: {
        note?: string | null;
        fileUrl?: string | null;
        submittedAt: string;
        late: boolean;
        grade?: number | null;
        feedback?: string | null;
    } | null;
};

type Draft = { grade: string; feedback: string };

/** Value for a datetime-local input, in the browser's own time. */
function toLocalInput(d: Date) {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function tomorrowMorning() {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(8, 0, 0, 0);
    return toLocalInput(d);
}

export default function TeacherHomeworkPage() {
    const { toast, confirm } = useFeedback();
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));

    const [items, setItems] = useState<HomeworkItem[]>([]);
    const [pairs, setPairs] = useState<Pair[]>([]);
    const [canSeeAll, setCanSeeAll] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [now, setNow] = useState(() => Date.now());

    const [tab, setTab] = useState<'upcoming' | 'past' | 'all'>('upcoming');
    const [filterSubject, setFilterSubject] = useState('');
    const [filterClass, setFilterClass] = useState('');

    // Create / edit form
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<HomeworkItem | null>(null);
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [dueDate, setDueDate] = useState('');
    const [subjectId, setSubjectId] = useState('');
    const [classIds, setClassIds] = useState<string[]>([]);
    const [attachment, setAttachment] = useState('');
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);

    // Review
    const [review, setReview] = useState<HomeworkItem | null>(null);
    const [rows, setRows] = useState<Row[]>([]);
    const [subLoading, setSubLoading] = useState(false);
    const [drafts, setDrafts] = useState<Record<string, Draft>>({});
    const [savingMarks, setSavingMarks] = useState(false);

    const load = useCallback(() => {
        return fetch('/api/homework')
            .then((r) => r.json())
            .then((d) => {
                setItems(Array.isArray(d) ? d : []);
                setNow(Date.now());
            })
            .finally(() => setLoaded(true));
    }, []);

    useEffect(() => {
        load();
        fetch('/api/homework/options')
            .then((r) => (r.ok ? r.json() : { pairs: [] }))
            .then((d) => {
                setPairs(Array.isArray(d.pairs) ? d.pairs : []);
                setCanSeeAll(!!d.canSeeAll);
            });
    }, [load]);

    // Subjects I teach, each with the classes I teach it to.
    const mySubjects = useMemo(() => {
        const m = new Map<string, { id: string; name: string; classes: Pair[] }>();
        for (const p of pairs) {
            const s = m.get(p.subjectId) ?? { id: p.subjectId, name: p.subjectName, classes: [] };
            s.classes.push(p);
            m.set(p.subjectId, s);
        }
        return [...m.values()];
    }, [pairs]);

    const classesForSubject = mySubjects.find((s) => s.id === subjectId)?.classes ?? [];

    const subjectOptions = useMemo(() => {
        const m = new Map<string, string>();
        items.forEach((h) => h.subjectId && h.subject && m.set(h.subjectId, h.subject.name));
        return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    }, [items]);
    const classOptions = useMemo(() => {
        const m = new Map<string, string>();
        items.forEach((h) => h.classId && h.class && m.set(h.classId, h.class.name));
        return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true }));
    }, [items]);

    const visible = useMemo(() => {
        const list = items.filter((h) => {
            if (filterSubject && h.subjectId !== filterSubject) return false;
            if (filterClass && h.classId !== filterClass) return false;
            const due = new Date(h.dueDate).getTime();
            if (tab === 'upcoming') return due >= now;
            if (tab === 'past') return due < now;
            return true;
        });
        // Upcoming: soonest first. Past: most recent first.
        return tab === 'upcoming' ? list : [...list].reverse();
    }, [items, filterSubject, filterClass, tab, now]);

    const openCreate = () => {
        setEditing(null);
        setTitle('');
        setDescription('');
        setAttachment('');
        setDueDate(tomorrowMorning());
        const only = mySubjects.length === 1 ? mySubjects[0] : null;
        setSubjectId(only?.id ?? '');
        setClassIds(only && only.classes.length === 1 ? [only.classes[0].classId] : []);
        setError('');
        setFormOpen(true);
    };

    const openEdit = (h: HomeworkItem) => {
        setEditing(h);
        setTitle(h.title);
        setDescription(h.description ?? '');
        setAttachment(h.fileUrl ?? '');
        setDueDate(toLocalInput(new Date(h.dueDate)));
        setError('');
        setFormOpen(true);
    };

    const chooseSubject = (id: string) => {
        setSubjectId(id);
        const classes = mySubjects.find((s) => s.id === id)?.classes ?? [];
        setClassIds(classes.length === 1 ? [classes[0].classId] : []);
    };

    const toggleClass = (id: string) =>
        setClassIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

    const handleSave = async () => {
        setError('');
        if (!title.trim()) return setError('Give the homework a title.');
        if (!dueDate) return setError('Choose a due date.');
        if (!editing && (!subjectId || classIds.length === 0)) return setError('Choose the subject and at least one class.');

        setSaving(true);
        const due = new Date(dueDate).toISOString();
        const res = editing
            ? await fetch(`/api/homework/${editing.id}`, {
                  method: 'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ title, description, dueDate: due, fileUrl: attachment.trim() || null }),
              })
            : await fetch('/api/homework', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ title, description, dueDate: due, subjectId, classIds, fileUrl: attachment.trim() || undefined }),
              });
        const data = await res.json().catch(() => ({}));
        setSaving(false);
        if (!res.ok) {
            setError(data.error || 'Could not save');
            return;
        }
        setFormOpen(false);
        toast(editing ? 'Homework updated' : data.created > 1 ? `Homework set for ${data.created} classes` : 'Homework set', { severity: 'success' });
        load();
    };

    const handleDelete = async (h: HomeworkItem) => {
        const n = h._count?.submissions ?? 0;
        const ok = await confirm({
            title: 'Delete this homework?',
            message: n > 0
                ? `"${h.title}" for ${h.class?.name ?? 'the class'} has ${n} handed-in piece${n === 1 ? '' : 's'} of work and marks. They will be deleted too.`
                : `"${h.title}" for ${h.class?.name ?? 'the class'} will be removed for learners and parents.`,
            confirmLabel: 'Delete',
            danger: true,
        });
        if (!ok) return;
        const res = await fetch(`/api/homework/${h.id}`, { method: 'DELETE' });
        if (res.ok) {
            toast('Homework deleted', { severity: 'success' });
            load();
        } else {
            const d = await res.json().catch(() => ({}));
            toast(d.error || 'Could not delete', { severity: 'error' });
        }
    };

    const openReview = async (h: HomeworkItem) => {
        setReview(h);
        setSubLoading(true);
        setRows([]);
        const res = await fetch(`/api/homework/${h.id}/submissions`);
        const data = await res.json().catch(() => ({}));
        const list: Row[] = Array.isArray(data.rows) ? data.rows : [];
        setRows(list);
        const d: Record<string, Draft> = {};
        list.forEach((r) => {
            d[r.learnerId] = {
                grade: r.submission?.grade != null ? String(r.submission.grade) : '',
                feedback: r.submission?.feedback ?? '',
            };
        });
        setDrafts(d);
        setSubLoading(false);
    };

    const changed = rows.filter((r) => {
        const d = drafts[r.learnerId];
        if (!d) return false;
        const g = r.submission?.grade != null ? String(r.submission.grade) : '';
        return d.grade.trim() !== g || d.feedback.trim() !== (r.submission?.feedback ?? '');
    });

    const badMark = changed.some((r) => {
        const g = drafts[r.learnerId].grade.trim().replace(',', '.');
        if (g === '') return false;
        const n = Number(g);
        return !Number.isFinite(n) || n < 0 || n > 100;
    });

    const saveMarks = async () => {
        if (!review || changed.length === 0) return;
        setSavingMarks(true);
        const res = await fetch(`/api/homework/${review.id}/submissions`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                marks: changed.map((r) => {
                    const g = drafts[r.learnerId].grade.trim().replace(',', '.');
                    return { learnerId: r.learnerId, grade: g === '' ? null : Number(g), feedback: drafts[r.learnerId].feedback };
                }),
            }),
        });
        setSavingMarks(false);
        if (res.ok) {
            toast(`Saved ${changed.length} mark${changed.length === 1 ? '' : 's'}`, { severity: 'success' });
            openReview(review);
            load();
        } else {
            const d = await res.json().catch(() => ({}));
            toast(d.error || 'Could not save marks', { severity: 'error' });
        }
    };

    const closeReview = async () => {
        if (changed.length > 0) {
            const ok = await confirm({
                title: 'Leave without saving?',
                message: `${changed.length} mark${changed.length === 1 ? ' has' : 's have'} not been saved.`,
                confirmLabel: 'Leave',
                danger: true,
            });
            if (!ok) return;
        }
        setReview(null);
    };

    const setDraft = (learnerId: string, patch: Partial<Draft>) =>
        setDrafts((prev) => ({ ...prev, [learnerId]: { ...(prev[learnerId] ?? { grade: '', feedback: '' }), ...patch } }));

    const handedIn = rows.filter((r) => r.submission).length;
    const noTeaching = loaded && pairs.length === 0;

    return (
        <PageTransition>
            <Container maxWidth="lg">
                <PageHeader
                    title="Homework"
                    subtitle={canSeeAll ? 'Homework set across the school, and work you set for your own classes.' : 'Set homework for the classes and subjects you teach, and mark what learners hand in.'}
                    actions={
                        pairs.length > 0 ? (
                            <Button variant="contained" onClick={openCreate}>
                                Set homework
                            </Button>
                        ) : undefined
                    }
                />

                {noTeaching && !canSeeAll && (
                    <Alert severity="info" sx={{ mb: 2 }}>
                        You are not assigned to teach any class yet, so you cannot set homework. Ask your principal to give you
                        your subjects on the Classes page (each class lists its subjects and who teaches them).
                    </Alert>
                )}

                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }} sx={{ mb: 2 }}>
                    <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ flexGrow: 1, minHeight: 40 }}>
                        <Tab value="upcoming" label="Upcoming" sx={{ minHeight: 40 }} />
                        <Tab value="past" label="Past due" sx={{ minHeight: 40 }} />
                        <Tab value="all" label="All" sx={{ minHeight: 40 }} />
                    </Tabs>
                    {subjectOptions.length > 1 && (
                        <FormControl size="small" sx={{ minWidth: 160 }}>
                            <InputLabel>Subject</InputLabel>
                            <Select value={filterSubject} label="Subject" onChange={(e) => setFilterSubject(e.target.value)}>
                                <MenuItem value="">All subjects</MenuItem>
                                {subjectOptions.map(([id, name]) => <MenuItem key={id} value={id}>{name}</MenuItem>)}
                            </Select>
                        </FormControl>
                    )}
                    {classOptions.length > 1 && (
                        <FormControl size="small" sx={{ minWidth: 120 }}>
                            <InputLabel>Class</InputLabel>
                            <Select value={filterClass} label="Class" onChange={(e) => setFilterClass(e.target.value)}>
                                <MenuItem value="">All classes</MenuItem>
                                {classOptions.map(([id, name]) => <MenuItem key={id} value={id}>{name}</MenuItem>)}
                            </Select>
                        </FormControl>
                    )}
                </Stack>

                <Stack spacing={2}>
                    {visible.map((h) => {
                        const n = h._count?.submissions ?? 0;
                        const overdue = new Date(h.dueDate).getTime() < now;
                        return (
                            <ContentPanel
                                key={h.id}
                                title={h.title}
                                subtitle={h.description ?? undefined}
                                actions={
                                    <Stack direction="row" spacing={0.5} alignItems="center">
                                        <Button size="small" onClick={() => openReview(h)}>
                                            {(h.ungraded ?? 0) > 0 ? `Mark (${h.ungraded})` : 'Open'}
                                        </Button>
                                        {h.canEdit && (
                                            <>
                                                <Tooltip title="Edit">
                                                    <IconButton size="small" aria-label={`Edit ${h.title}`} onClick={() => openEdit(h)}>
                                                        <Edit fontSize="small" />
                                                    </IconButton>
                                                </Tooltip>
                                                <Tooltip title="Delete">
                                                    <IconButton size="small" aria-label={`Delete ${h.title}`} onClick={() => handleDelete(h)}>
                                                        <Delete fontSize="small" />
                                                    </IconButton>
                                                </Tooltip>
                                            </>
                                        )}
                                    </Stack>
                                }
                            >
                                <Box display="flex" gap={1} flexWrap="wrap" alignItems="center">
                                    {h.subject && <Chip size="small" label={h.subject.name} />}
                                    {h.class && <Chip size="small" label={h.class.name} />}
                                    <Chip size="small" color={overdue ? 'default' : 'primary'} variant={overdue ? 'filled' : 'outlined'} label={`Due ${formatDateTime(h.dueDate)}`} />
                                    <Chip
                                        size="small"
                                        variant="outlined"
                                        color={n > 0 ? 'success' : 'default'}
                                        label={h.classSize ? `${n} of ${h.classSize} handed in` : `${n} handed in`}
                                    />
                                    {!h.canEdit && h.teacher && (
                                        <Typography variant="caption" color="text.secondary">
                                            Set by {h.teacher.firstName} {h.teacher.lastName}
                                        </Typography>
                                    )}
                                    {h.fileUrl && (
                                        <MuiLink href={h.fileUrl} target="_blank" rel="noopener" variant="body2">
                                            Attachment
                                        </MuiLink>
                                    )}
                                </Box>
                            </ContentPanel>
                        );
                    })}
                    {loaded && visible.length === 0 && (
                        <EmptyState
                            icon={<Assignment sx={{ fontSize: 56 }} />}
                            title={items.length === 0 ? 'No homework yet' : tab === 'upcoming' ? 'Nothing due' : 'Nothing here'}
                            description={
                                items.length === 0
                                    ? pairs.length > 0
                                        ? 'Set homework for one of your classes. Learners and parents see it straight away.'
                                        : 'Homework will show here once it is set.'
                                    : 'Try another tab or filter.'
                            }
                            actionLabel={items.length === 0 && pairs.length > 0 ? 'Set homework' : undefined}
                            onAction={items.length === 0 && pairs.length > 0 ? openCreate : undefined}
                        />
                    )}
                </Stack>

                {/* Review and mark */}
                <Dialog open={!!review} onClose={closeReview} maxWidth="md" fullWidth fullScreen={phone}>
                    <DialogTitle>
                        {review?.title}
                        <Typography variant="body2" color="text.secondary">
                            {[review?.subject?.name, review?.class?.name, review ? `due ${formatDateTime(review.dueDate)}` : null].filter(Boolean).join(' · ')}
                        </Typography>
                    </DialogTitle>
                    <DialogContent dividers>
                        {subLoading ? (
                            <LinearProgress />
                        ) : rows.length === 0 ? (
                            <Typography color="text.secondary">No learners in this class.</Typography>
                        ) : (
                            <>
                                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                                    {handedIn} of {rows.length} handed in. Marks are percentages (0 to 100). You can also mark work handed in on paper.
                                </Typography>
                                <Table size="small">
                                    <TableHead>
                                        <TableRow>
                                            <TableCell>Learner</TableCell>
                                            <TableCell>Work</TableCell>
                                            <TableCell sx={{ width: 90 }}>Mark %</TableCell>
                                            <TableCell>Feedback</TableCell>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {rows.map((r) => {
                                            const s = r.submission;
                                            return (
                                                <TableRow key={r.learnerId}>
                                                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                                        {r.lastName}, {r.firstName}
                                                    </TableCell>
                                                    <TableCell>
                                                        {s ? (
                                                            <>
                                                                <Chip size="small" color={s.late ? 'warning' : 'success'} variant="outlined" label={s.late ? 'Late' : 'Handed in'} sx={{ mb: 0.5 }} />
                                                                {s.note && <Typography variant="body2">{s.note}</Typography>}
                                                                {s.fileUrl && (
                                                                    <MuiLink href={s.fileUrl} target="_blank" rel="noopener" variant="body2" display="block">
                                                                        Attachment
                                                                    </MuiLink>
                                                                )}
                                                                <Typography variant="caption" color="text.secondary">
                                                                    {formatDateTime(s.submittedAt)}
                                                                </Typography>
                                                            </>
                                                        ) : (
                                                            <Chip size="small" label="Not handed in" />
                                                        )}
                                                    </TableCell>
                                                    <TableCell>
                                                        <TextField
                                                            size="small"
                                                            inputProps={{ inputMode: 'decimal', 'aria-label': `Mark for ${r.firstName} ${r.lastName}` }}
                                                            value={drafts[r.learnerId]?.grade ?? ''}
                                                            onChange={(e) => setDraft(r.learnerId, { grade: e.target.value })}
                                                            sx={{ width: 72 }}
                                                        />
                                                    </TableCell>
                                                    <TableCell>
                                                        <TextField
                                                            size="small"
                                                            fullWidth
                                                            inputProps={{ 'aria-label': `Feedback for ${r.firstName} ${r.lastName}` }}
                                                            value={drafts[r.learnerId]?.feedback ?? ''}
                                                            onChange={(e) => setDraft(r.learnerId, { feedback: e.target.value })}
                                                        />
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                            </>
                        )}
                    </DialogContent>
                    <DialogActions>
                        {badMark && (
                            <Typography variant="caption" color="error" sx={{ mr: 'auto', pl: 1 }}>
                                Marks must be between 0 and 100.
                            </Typography>
                        )}
                        {review && rows.length > 0 && (
                            <ExcelDownloadButton query={{ type: 'homework', id: review.id }} label="Excel" />
                        )}
                        <Button onClick={closeReview}>Close</Button>
                        <Button variant="contained" disabled={changed.length === 0 || badMark || savingMarks} onClick={saveMarks}>
                            {changed.length > 0 ? `Save ${changed.length} change${changed.length === 1 ? '' : 's'}` : 'Saved'}
                        </Button>
                    </DialogActions>
                </Dialog>

                {/* Set or edit homework */}
                <Dialog open={formOpen} onClose={() => setFormOpen(false)} maxWidth="sm" fullWidth fullScreen={phone}>
                    <DialogTitle>{editing ? 'Edit homework' : 'Set homework'}</DialogTitle>
                    <DialogContent>
                        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                        <Stack spacing={2} sx={{ mt: 1 }}>
                            {editing ? (
                                <Typography variant="body2" color="text.secondary">
                                    {[editing.subject?.name, editing.class?.name].filter(Boolean).join(' · ')}
                                </Typography>
                            ) : (
                                <>
                                    <FormControl fullWidth required>
                                        <InputLabel>Subject</InputLabel>
                                        <Select value={subjectId} label="Subject" onChange={(e) => chooseSubject(e.target.value)}>
                                            {mySubjects.map((s) => (
                                                <MenuItem key={s.id} value={s.id}>
                                                    {s.name} (Grade {s.classes[0]?.grade})
                                                </MenuItem>
                                            ))}
                                        </Select>
                                    </FormControl>
                                    {subjectId && (
                                        <Box>
                                            <Stack direction="row" alignItems="center" justifyContent="space-between">
                                                <Typography variant="subtitle2">Classes</Typography>
                                                {classesForSubject.length > 1 && (
                                                    <Button
                                                        size="small"
                                                        onClick={() =>
                                                            setClassIds(classIds.length === classesForSubject.length ? [] : classesForSubject.map((c) => c.classId))
                                                        }
                                                    >
                                                        {classIds.length === classesForSubject.length ? 'Clear' : 'Select all'}
                                                    </Button>
                                                )}
                                            </Stack>
                                            <FormGroup row>
                                                {classesForSubject.map((c) => (
                                                    <FormControlLabel
                                                        key={c.classId}
                                                        control={<Checkbox checked={classIds.includes(c.classId)} onChange={() => toggleClass(c.classId)} />}
                                                        label={c.className}
                                                    />
                                                ))}
                                            </FormGroup>
                                            <Typography variant="caption" color="text.secondary">
                                                Only classes you teach {mySubjects.find((s) => s.id === subjectId)?.name} to are listed.
                                            </Typography>
                                        </Box>
                                    )}
                                </>
                            )}
                            <TextField label="Title" required value={title} onChange={(e) => setTitle(e.target.value)} fullWidth inputProps={{ maxLength: 200 }} />
                            <TextField label="Instructions" multiline minRows={3} value={description} onChange={(e) => setDescription(e.target.value)} fullWidth />
                            <FileOrLinkInput kind="resource" value={attachment} onChange={setAttachment} label="Worksheet or attachment link (optional)" />
                            <TextField
                                label="Due"
                                type="datetime-local"
                                required
                                value={dueDate}
                                onChange={(e) => setDueDate(e.target.value)}
                                fullWidth
                                InputLabelProps={{ shrink: true }}
                                helperText={dueDate ? formatDate(new Date(dueDate)) : undefined}
                            />
                        </Stack>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setFormOpen(false)}>Cancel</Button>
                        <Button variant="contained" onClick={handleSave} disabled={saving}>
                            {editing ? 'Save' : classIds.length > 1 ? `Set for ${classIds.length} classes` : 'Set homework'}
                        </Button>
                    </DialogActions>
                </Dialog>
            </Container>
        </PageTransition>
    );
}
