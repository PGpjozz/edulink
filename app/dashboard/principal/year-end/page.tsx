'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    MenuItem,
    Select,
    Table,
    TableBody,
    TableCell,
    TableRow,
    Typography,
} from '@mui/material';
import { ExpandMore, School as SchoolIcon, Undo } from '@mui/icons-material';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';

type Klass = {
    id: string;
    name: string;
    grade: string;
    learners: { id: string; user: { firstName: string; lastName: string } }[];
};
type Done = { learnerId: string; className: string; grade: string; outcome: string };
const LEAVE = '__leave__';

const gradeNum = (g: string) => (/^r$/i.test(g.trim()) ? 0 : parseInt(g.replace(/\D/g, ''), 10));
const suffix = (name: string, grade: string) => name.replace(grade, '').replace(/^\s*grade\s*/i, '').trim().toLowerCase();

/** Suggest the next-grade class with the same letter (8A -> 9A), or any next-grade class, or leaving. */
function suggestTarget(k: Klass, all: Klass[]): string {
    const next = all.filter((c) => gradeNum(c.grade) === gradeNum(k.grade) + 1);
    if (next.length === 0) return LEAVE;
    const same = next.find((c) => suffix(c.name, c.grade) === suffix(k.name, k.grade));
    return (same ?? next[0]).id;
}

export default function YearEndPage() {
    const [year, setYear] = useState(new Date().getFullYear());
    const [classes, setClasses] = useState<Klass[]>([]);
    const [done, setDone] = useState<Done[]>([]);
    const [classTarget, setClassTarget] = useState<Record<string, string>>({});
    const [learnerTarget, setLearnerTarget] = useState<Record<string, string>>({});
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [confirm, setConfirm] = useState<'run' | 'undo' | null>(null);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch(`/api/year-end?year=${year}`);
            if (!res.ok) throw new Error(await res.text());
            const d: { classes: Klass[]; done: Done[] } = await res.json();
            setClasses(d.classes);
            setDone(d.done);
            const t: Record<string, string> = {};
            d.classes.forEach((k) => (t[k.id] = suggestTarget(k, d.classes)));
            setClassTarget(t);
            setLearnerTarget({});
        } catch (err) {
            setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Could not load' });
        } finally {
            setLoading(false);
        }
    }, [year]);

    useEffect(() => {
        load();
    }, [load]);

    const doneIds = useMemo(() => new Set(done.map((d) => d.learnerId)), [done]);
    const targetOf = (k: Klass, learnerId: string) => learnerTarget[learnerId] ?? classTarget[k.id] ?? LEAVE;
    const className = (id: string) => (id === LEAVE ? 'Leaves the school' : classes.find((c) => c.id === id)?.name ?? '?');

    const plan = useMemo(() => {
        const moves: { learnerId: string; toClassId: string | null }[] = [];
        let promote = 0, repeat = 0, leave = 0;
        for (const k of classes) {
            for (const l of k.learners) {
                if (doneIds.has(l.id)) continue;
                const t = targetOf(k, l.id);
                moves.push({ learnerId: l.id, toClassId: t === LEAVE ? null : t });
                if (t === LEAVE) leave++;
                else if (gradeNum(classes.find((c) => c.id === t)?.grade ?? '') > gradeNum(k.grade)) promote++;
                else repeat++;
            }
        }
        return { moves, promote, repeat, leave };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [classes, classTarget, learnerTarget, doneIds]);

    const run = async () => {
        setConfirm(null);
        setBusy(true);
        setMessage(null);
        try {
            const res = await fetch('/api/year-end', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ year, moves: plan.moves }),
            });
            if (!res.ok) throw new Error((await res.text()) || 'Not done');
            const r = await res.json();
            setMessage({
                type: r.problems?.length ? 'error' : 'success',
                text: `Done: ${r.promoted} promoted, ${r.repeated} repeating, ${r.left} left the school${r.skipped ? `, ${r.skipped} already moved` : ''}.${r.problems?.length ? ` Problems: ${r.problems.join('; ')}` : ''}`,
            });
            await load();
        } catch (err) {
            setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Not done' });
        } finally {
            setBusy(false);
        }
    };

    const undo = async () => {
        setConfirm(null);
        setBusy(true);
        try {
            const res = await fetch(`/api/year-end?year=${year}`, { method: 'DELETE' });
            if (!res.ok) throw new Error((await res.text()) || 'Not undone');
            const r = await res.json();
            setMessage({ type: 'success', text: `Undone: ${r.restored} learner(s) are back in their ${year} classes.` });
            await load();
        } catch (err) {
            setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Not undone' });
        } finally {
            setBusy(false);
        }
    };

    const targets = (k: Klass) => [
        ...classes.filter((c) => gradeNum(c.grade) >= gradeNum(k.grade)),
        ...classes.filter((c) => gradeNum(c.grade) < gradeNum(k.grade)),
    ];

    return (
        <PageTransition>
            <Container maxWidth="lg">
                <PageHeader
                    title="Year end"
                    subtitle="Move learners to next year's classes. Marks, reports and history stay with each learner."
                    actions={
                        <Select size="small" value={year} onChange={(e) => setYear(Number(e.target.value))}>
                            {[year - 1, year, year + 1].filter((v, i, a) => a.indexOf(v) === i).map((y) => (
                                <MenuItem key={y} value={y}>Closing {y}</MenuItem>
                            ))}
                        </Select>
                    }
                />

                <Alert severity="info" sx={{ mb: 2 }}>
                    Before you start: create next year&apos;s classes (for example 9A, 9B) under Classes, and make sure every term mark
                    and report comment for {year} is captured. {year} reports keep showing the class each learner was in.
                    Learners who leave can no longer sign in; their records are kept. You can undo this.
                </Alert>

                {message && <Alert severity={message.type} sx={{ mb: 2 }} onClose={() => setMessage(null)}>{message.text}</Alert>}

                {loading ? (
                    <Box display="flex" justifyContent="center" py={8}><CircularProgress /></Box>
                ) : (
                    <>
                        <Box display="flex" gap={1} flexWrap="wrap" alignItems="center" mb={2}>
                            <Chip label={`${plan.promote} to promote`} color="success" />
                            <Chip label={`${plan.repeat} repeating`} />
                            <Chip label={`${plan.leave} leaving`} color="warning" />
                            {done.length > 0 && <Chip label={`${done.length} already moved for ${year}`} color="info" />}
                            <Box flexGrow={1} />
                            {done.length > 0 && (
                                <Button startIcon={<Undo />} onClick={() => setConfirm('undo')} disabled={busy}>
                                    Undo {year} year end
                                </Button>
                            )}
                            <Button
                                variant="contained"
                                startIcon={<SchoolIcon />}
                                onClick={() => setConfirm('run')}
                                disabled={busy || plan.moves.length === 0}
                            >
                                {busy ? 'Working...' : `Move ${plan.moves.length} learner(s)`}
                            </Button>
                        </Box>

                        {classes.map((k) => {
                            const waiting = k.learners.filter((l) => !doneIds.has(l.id));
                            return (
                                <Accordion key={k.id} disableGutters>
                                    <AccordionSummary expandIcon={<ExpandMore />}>
                                        <Box display="flex" alignItems="center" gap={2} width="100%" flexWrap="wrap">
                                            <Typography fontWeight={700} minWidth={90}>{k.name}</Typography>
                                            <Typography color="text.secondary" minWidth={120}>
                                                {waiting.length} learner(s){k.learners.length !== waiting.length ? `, ${k.learners.length - waiting.length} moved` : ''}
                                            </Typography>
                                            <Typography color="text.secondary">→</Typography>
                                            <Select
                                                size="small"
                                                value={classTarget[k.id] ?? LEAVE}
                                                onClick={(e) => e.stopPropagation()}
                                                onChange={(e) => setClassTarget({ ...classTarget, [k.id]: e.target.value })}
                                                sx={{ minWidth: 200 }}
                                            >
                                                {targets(k).map((c) => (
                                                    <MenuItem key={c.id} value={c.id}>{c.name} (Gr {c.grade})</MenuItem>
                                                ))}
                                                <MenuItem value={LEAVE}>Leaves the school</MenuItem>
                                            </Select>
                                        </Box>
                                    </AccordionSummary>
                                    <AccordionDetails>
                                        <Table size="small">
                                            <TableBody>
                                                {k.learners.map((l) => (
                                                    <TableRow key={l.id}>
                                                        <TableCell>{l.user.firstName} {l.user.lastName}</TableCell>
                                                        <TableCell align="right">
                                                            {doneIds.has(l.id) ? (
                                                                <Chip size="small" label="Already moved" />
                                                            ) : (
                                                                <Select
                                                                    size="small"
                                                                    value={targetOf(k, l.id)}
                                                                    onChange={(e) => setLearnerTarget({ ...learnerTarget, [l.id]: e.target.value })}
                                                                    sx={{ minWidth: 200 }}
                                                                >
                                                                    {targets(k).map((c) => (
                                                                        <MenuItem key={c.id} value={c.id}>
                                                                            {c.name} (Gr {c.grade}){c.id === k.id ? ': repeats' : ''}
                                                                        </MenuItem>
                                                                    ))}
                                                                    <MenuItem value={LEAVE}>Leaves the school</MenuItem>
                                                                </Select>
                                                            )}
                                                        </TableCell>
                                                    </TableRow>
                                                ))}
                                                {k.learners.length === 0 && (
                                                    <TableRow><TableCell colSpan={2} sx={{ color: 'text.secondary' }}>No learners in this class.</TableCell></TableRow>
                                                )}
                                            </TableBody>
                                        </Table>
                                    </AccordionDetails>
                                </Accordion>
                            );
                        })}
                    </>
                )}

                <Dialog open={confirm === 'run'} onClose={() => setConfirm(null)}>
                    <DialogTitle>Close {year} and move learners?</DialogTitle>
                    <DialogContent>
                        <DialogContentText>
                            {plan.promote} learner(s) move up a grade, {plan.repeat} stay in the same grade and {plan.leave} leave the
                            school (their accounts are switched off). Teachers will see the learners in their new classes straight away.
                            {' '}You can undo this from this page.
                        </DialogContentText>
                        {Object.entries(classTarget).length > 0 && (
                            <Box mt={2}>
                                {classes.filter((k) => k.learners.some((l) => !doneIds.has(l.id))).map((k) => (
                                    <Typography key={k.id} variant="body2">{k.name} → {className(classTarget[k.id] ?? LEAVE)}</Typography>
                                ))}
                            </Box>
                        )}
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setConfirm(null)}>Cancel</Button>
                        <Button variant="contained" onClick={run}>Move learners</Button>
                    </DialogActions>
                </Dialog>

                <Dialog open={confirm === 'undo'} onClose={() => setConfirm(null)}>
                    <DialogTitle>Undo the {year} year end?</DialogTitle>
                    <DialogContent>
                        <DialogContentText>
                            {done.length} learner(s) go back to the classes they were in during {year}, and learners who left can sign in again.
                        </DialogContentText>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setConfirm(null)}>Cancel</Button>
                        <Button color="warning" variant="contained" onClick={undo}>Undo</Button>
                    </DialogActions>
                </Dialog>
            </Container>
        </PageTransition>
    );
}
