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
    LinearProgress,
    MenuItem,
    Select,
    Table,
    TableBody,
    TableCell,
    TableRow,
    Tooltip,
    Typography,
} from '@mui/material';
import { ExpandMore, School as SchoolIcon, Undo } from '@mui/icons-material';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import { CHOOSE, LEAVE, chunk, gradeNum, isUsualLeavingGrade, suggestTarget, type YearRisk } from '@/lib/year-end';

import OpenLoansWarning, { findOpenLoans, type OpenLoans } from '@/app/components/OpenLoansWarning';
import HelpPanel from '@/app/components/ui/HelpPanel';
type Klass = {
    id: string;
    name: string;
    grade: string;
    learners: { id: string; user: { firstName: string; lastName: string } }[];
};
type Done = { learnerId: string; className: string; grade: string; outcome: string };
type MoveResult = { promoted: number; repeated: number; left: number; skipped: number; problems: string[] };

const BATCH = 100;

function RiskChip({ r }: { r?: YearRisk }) {
    if (!r || r.risk === 'no-marks') return <Chip size="small" variant="outlined" label="No marks" />;
    const low = r.below40.map((m) => `${m.name} ${m.mark}%`).join(', ');
    const label = `${r.average}% avg`;
    if (r.risk === 'ok') return <Chip size="small" variant="outlined" label={label} />;
    return (
        <Tooltip title={`Below 40%: ${low}`}>
            <Chip
                size="small"
                color={r.risk === 'high' ? 'error' : 'warning'}
                label={`${label} · ${r.below40.length} below 40%`}
            />
        </Tooltip>
    );
}

export default function YearEndPage() {
    const [year, setYear] = useState(new Date().getFullYear());
    const [classes, setClasses] = useState<Klass[]>([]);
    const [done, setDone] = useState<Done[]>([]);
    const [results, setResults] = useState<Record<string, YearRisk>>({});
    const [progress, setProgress] = useState<{ sent: number; total: number } | null>(null);
    const [classTarget, setClassTarget] = useState<Record<string, string>>({});
    const [learnerTarget, setLearnerTarget] = useState<Record<string, string>>({});
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [confirm, setConfirm] = useState<'run' | 'undo' | null>(null);
    const [openLoans, setOpenLoans] = useState<OpenLoans | null | undefined>(undefined);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch(`/api/year-end?year=${year}`);
            if (!res.ok) throw new Error(await res.text());
            const d: { classes: Klass[]; done: Done[]; results?: Record<string, YearRisk> } = await res.json();
            setClasses(d.classes);
            setDone(d.done);
            setResults(d.results ?? {});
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
    const targetOf = (k: Klass, learnerId: string) => learnerTarget[learnerId] ?? classTarget[k.id] ?? CHOOSE;
    const className = (id: string) =>
        id === LEAVE ? 'Leaves the school' : id === CHOOSE ? 'Not chosen yet' : classes.find((c) => c.id === id)?.name ?? '?';
    const nextGradeLabel = (k: Klass) => {
        const n = gradeNum(k.grade);
        return Number.isFinite(n) ? `Grade ${n + 1}` : 'next grade';
    };

    const plan = useMemo(() => {
        const moves: { learnerId: string; toClassId: string | null }[] = [];
        let promote = 0, repeat = 0, leave = 0, unchosen = 0;
        const flaggedPromoted: string[] = [];
        // Learners leaving from a grade where learners do not usually finish (not 7 or 12).
        const earlyLeavers = new Map<string, number>();
        for (const k of classes) {
            for (const l of k.learners) {
                if (doneIds.has(l.id)) continue;
                const t = targetOf(k, l.id);
                if (t === CHOOSE) {
                    unchosen++;
                    continue;
                }
                moves.push({ learnerId: l.id, toClassId: t === LEAVE ? null : t });
                if (t === LEAVE) {
                    leave++;
                    if (!isUsualLeavingGrade(k.grade)) earlyLeavers.set(k.name, (earlyLeavers.get(k.name) ?? 0) + 1);
                } else if (gradeNum(classes.find((c) => c.id === t)?.grade ?? '') > gradeNum(k.grade)) {
                    promote++;
                    if (results[l.id]?.risk === 'high') flaggedPromoted.push(`${l.user.firstName} ${l.user.lastName}`);
                } else repeat++;
            }
        }
        return { moves, promote, repeat, leave, unchosen, flaggedPromoted, earlyLeavers: [...earlyLeavers] };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [classes, classTarget, learnerTarget, doneIds, results]);

    const highRisk = useMemo(
        // Flagged learners not already set to repeat or leave.
        () =>
            classes.flatMap((k) =>
                k.learners
                    .filter((l) => {
                        if (doneIds.has(l.id) || results[l.id]?.risk !== 'high') return false;
                        const t = learnerTarget[l.id] ?? classTarget[k.id] ?? CHOOSE;
                        return t !== k.id && t !== LEAVE;
                    })
                    .map((l) => ({ k, l }))
            ),
        [classes, doneIds, results, learnerTarget, classTarget]
    );
    const repeatHighRisk = () => {
        const next = { ...learnerTarget };
        for (const { k, l } of highRisk) next[l.id] = k.id;
        setLearnerTarget(next);
        setMessage({ type: 'success', text: `${highRisk.length} learner(s) set to repeat their grade. Check each one before you move learners.` });
    };

    const askToRun = async () => {
        const leaving = plan.moves.filter((m) => !m.toClassId).map((m) => m.learnerId);
        setBusy(true);
        setOpenLoans(leaving.length ? await findOpenLoans(leaving) : undefined);
        setBusy(false);
        setConfirm('run');
    };

    const run = async () => {
        setConfirm(null);
        setBusy(true);
        setMessage(null);
        // Send in batches so large schools do not hit the server time limit.
        // Learners already moved are skipped, so running again after an error is safe.
        const total: MoveResult = { promoted: 0, repeated: 0, left: 0, skipped: 0, problems: [] };
        const batches = chunk(plan.moves, BATCH);
        let sent = 0;
        setProgress({ sent, total: plan.moves.length });
        try {
            for (const batch of batches) {
                const res = await fetch('/api/year-end', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ year, moves: batch }),
                });
                if (!res.ok) throw new Error((await res.text()) || 'Not done');
                const r: MoveResult = await res.json();
                total.promoted += r.promoted;
                total.repeated += r.repeated;
                total.left += r.left;
                total.skipped += r.skipped;
                total.problems.push(...(r.problems ?? []));
                sent += batch.length;
                setProgress({ sent, total: plan.moves.length });
            }
            setMessage({
                type: total.problems.length ? 'error' : 'success',
                text: `Done: ${total.promoted} promoted, ${total.repeated} repeating, ${total.left} left the school${total.skipped ? `, ${total.skipped} already moved` : ''}.${total.problems.length ? ` Problems: ${total.problems.join('; ')}` : ''}`,
            });
        } catch (err) {
            const base = err instanceof Error ? err.message : 'Not done';
            setMessage({
                type: 'error',
                text: sent > 0
                    ? `Stopped after ${sent} of ${plan.moves.length} learners: ${base}. Those already moved are kept; run again to finish the rest.`
                    : base,
            });
        } finally {
            setProgress(null);
            setBusy(false);
            await load();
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

                <HelpPanel id="year-end">
                    <ol>
                        <li>Make sure every {year} mark and report comment is captured, and reports are printed.</li>
                        <li>Create next year&apos;s classes under Classes (for example 9A, 9B). Each class here suggests the next-grade class with the same letter.</li>
                        <li>Open each class to check learners one by one. The year mark next to each name is a guide: learners flagged red have a subject under 30% or four subjects under 40%.</li>
                        <li>Choose &quot;repeats&quot; for learners staying in their grade and &quot;Leaves the school&quot; for those leaving. Learners in your last grade leave by default.</li>
                        <li>Click Move learners. {year} reports, mark schedules and comments keep the {year} class lists.</li>
                    </ol>
                    Learners who leave can no longer sign in; their records are kept. Made a mistake? Use Undo on this page.
                </HelpPanel>

                {progress && (
                    <Box mb={2}>
                        <Typography variant="body2" mb={0.5}>Moving learners: {progress.sent} of {progress.total}</Typography>
                        <LinearProgress variant="determinate" value={(progress.sent / Math.max(1, progress.total)) * 100} />
                    </Box>
                )}

                {!loading && plan.unchosen > 0 && (
                    <Alert severity="warning" sx={{ mb: 2 }}>
                        {plan.unchosen} learner(s) have no class for next year because the next grade has no class yet. Create those
                        classes under Classes (then reload this page), or choose a class or &quot;Leaves the school&quot; for them below.
                    </Alert>
                )}

                {!loading && highRisk.length > 0 && (
                    <Alert
                        severity="info"
                        sx={{ mb: 2 }}
                        action={<Button color="inherit" size="small" onClick={repeatHighRisk}>Set them to repeat</Button>}
                    >
                        {highRisk.length} learner(s) set to move up have a {year} year mark under 30% in a subject, or under 40% in four or more
                        subjects. This is a guide from the captured marks, not the official promotion rules: check each one.
                    </Alert>
                )}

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
                                onClick={askToRun}
                                disabled={busy || plan.moves.length === 0 || plan.unchosen > 0}
                            >
                                {busy ? 'Working...' : `Move ${plan.moves.length} learner(s)`}
                            </Button>
                        </Box>

                        {classes.map((k) => {
                            const waiting = k.learners.filter((l) => !doneIds.has(l.id));
                            const flagged = waiting.filter((l) => results[l.id]?.risk === 'high').length;
                            const needsChoice = waiting.length > 0 && (classTarget[k.id] ?? CHOOSE) === CHOOSE;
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
                                                displayEmpty
                                                error={needsChoice}
                                                value={classTarget[k.id] ?? CHOOSE}
                                                onClick={(e) => e.stopPropagation()}
                                                onChange={(e) => setClassTarget({ ...classTarget, [k.id]: e.target.value })}
                                                sx={{ minWidth: 200 }}
                                            >
                                                <MenuItem value={CHOOSE} disabled>Choose a class</MenuItem>
                                                {targets(k).map((c) => (
                                                    <MenuItem key={c.id} value={c.id}>{c.name} (Gr {c.grade})</MenuItem>
                                                ))}
                                                <MenuItem value={LEAVE}>Leaves the school</MenuItem>
                                            </Select>
                                            {needsChoice && (
                                                <Typography variant="body2" color="error">
                                                    No {nextGradeLabel(k)} class yet: create it first
                                                </Typography>
                                            )}
                                            {flagged > 0 && <Chip size="small" color="error" label={`${flagged} to check`} />}
                                        </Box>
                                    </AccordionSummary>
                                    <AccordionDetails>
                                        <Table size="small">
                                            <TableBody>
                                                {k.learners.map((l) => (
                                                    <TableRow key={l.id}>
                                                        <TableCell>{l.user.firstName} {l.user.lastName}</TableCell>
                                                        <TableCell>
                                                            <RiskChip r={results[l.id]} />
                                                            {results[l.id]?.below40.length ? (
                                                                <Typography variant="caption" color="text.secondary" display="block" mt={0.5}>
                                                                    {results[l.id].below40.map((m) => `${m.name} ${m.mark}%`).join(', ')}
                                                                </Typography>
                                                            ) : null}
                                                        </TableCell>
                                                        <TableCell align="right">
                                                            {doneIds.has(l.id) ? (
                                                                <Chip size="small" label="Already moved" />
                                                            ) : (
                                                                <Select
                                                                    size="small"
                                                                    displayEmpty
                                                                    error={targetOf(k, l.id) === CHOOSE}
                                                                    value={targetOf(k, l.id)}
                                                                    onChange={(e) => setLearnerTarget({ ...learnerTarget, [l.id]: e.target.value })}
                                                                    sx={{ minWidth: 200 }}
                                                                >
                                                                    <MenuItem value={CHOOSE} disabled>Choose a class</MenuItem>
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
                                                    <TableRow><TableCell colSpan={3} sx={{ color: 'text.secondary' }}>No learners in this class.</TableCell></TableRow>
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
                        <OpenLoansWarning loans={openLoans} />
                        {plan.earlyLeavers.length > 0 && (
                            <Alert severity="warning" sx={{ mt: 2 }}>
                                Leaving the school, not from Grade 7 or 12:{' '}
                                {plan.earlyLeavers.map(([name, n]) => `${n} from ${name}`).join(', ')}. Their accounts are switched off.
                                If they should move up instead, create next year&apos;s class first.
                            </Alert>
                        )}
                        {plan.flaggedPromoted.length > 0 && (
                            <Alert severity="info" sx={{ mt: 2 }}>
                                {plan.flaggedPromoted.length} learner(s) flagged by their marks are being promoted:{' '}
                                {plan.flaggedPromoted.slice(0, 10).join(', ')}{plan.flaggedPromoted.length > 10 ? ' and others' : ''}.
                            </Alert>
                        )}
                        {Object.entries(classTarget).length > 0 && (
                            <Box mt={2}>
                                {classes.filter((k) => k.learners.some((l) => !doneIds.has(l.id))).map((k) => (
                                    <Typography key={k.id} variant="body2">{k.name} → {className(classTarget[k.id] ?? CHOOSE)}</Typography>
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
