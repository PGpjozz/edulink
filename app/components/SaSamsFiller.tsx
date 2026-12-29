'use client';

import { useMemo, useState } from 'react';
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Alert,
    Box,
    Button,
    FormControl,
    InputLabel,
    MenuItem,
    Paper,
    Select,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TextField,
    Typography,
} from '@mui/material';
import { ContentCopy, ExpandMore } from '@mui/icons-material';
import { matchLearners, pasteBlocks, readSheet, sheetMark, suggestTasks, toPaste, type OurTask, type SaSamsSheet } from '@/lib/sasams-sheet';

type Learner = { id: string; surname: string; firstName: string; scores: (number | null)[] };

/** Puts BrightCampus marks in the row order of a mark sheet exported from SA-SAMS, to paste back into it. Nothing pasted here leaves the browser. */
export default function SaSamsFiller({ title, term, tasks, learners }: { title: string; term: number; tasks: OurTask[]; learners: Learner[] }) {
    const [text, setText] = useState('');
    const [sheet, setSheet] = useState<SaSamsSheet | null>(null);
    const [error, setError] = useState('');
    const [rowLearner, setRowLearner] = useState<(string | null)[]>([]);
    const [taskFor, setTaskFor] = useState<(string | null)[]>([]);
    /** Missing marks the user says are absent with a valid reason, as "row-task". */
    const [absent, setAbsent] = useState<Set<string>>(new Set());
    const [copied, setCopied] = useState('');

    const read = (value: string) => {
        setText(value);
        setCopied('');
        setAbsent(new Set());
        const result = value.trim() ? readSheet(value) : null;
        setError(result && !result.ok ? result.error : '');
        const next = result?.ok ? result.sheet : null;
        setSheet(next);
        if (next) {
            setRowLearner(matchLearners(next.rows, learners));
            setTaskFor(suggestTasks(next.tasks, tasks));
        }
    };

    const cells = useMemo(() => {
        if (!sheet) return [];
        const byId = new Map(learners.map((l) => [l.id, l]));
        return sheet.rows.map((row, r) =>
            sheet.tasks.map((t, i) => {
                const ours = tasks.findIndex((o) => o.id === taskFor[i]);
                if (!row || ours < 0) return { value: null as number | null };
                const mark = sheetMark(byId.get(rowLearner[r] ?? '')?.scores[ours], tasks[ours].totalMarks, t.total);
                return mark.value == null && absent.has(`${r}-${i}`) ? { value: -1 } : mark;
            })
        );
    }, [sheet, learners, tasks, taskFor, rowLearner, absent]);

    const filled = taskFor.map(Boolean);
    const all = cells.flatMap((row, r) => (sheet?.rows[r] ? row.filter((_, i) => filled[i]) : []));
    const missing = all.filter((c) => c.value == null).length;
    const converted = all.filter((c) => 'note' in c && c.note === 'converted').length;
    const rounded = all.filter((c) => 'note' in c && c.note === 'rounded').length;
    const unmatched = sheet ? sheet.rows.filter((r, i) => r && !rowLearner[i]).length : 0;
    const replaced = sheet
        ? cells.flatMap((row, r) => row.map((c, i) => ({ c, old: sheet.rows[r]?.cells[sheet.tasks[i].column] ?? '', on: filled[i] })))
            .filter(({ c, old, on }) => on && old !== '' && Number(old) !== c.value).length
        : 0;
    const leftOut = sheet ? learners.filter((l) => !rowLearner.includes(l.id)) : [];
    const wrongTerm = sheet?.term != null && sheet.term !== term;

    const copy = async (block: number[]) => {
        const label = block.map((i) => sheet!.tasks[i].label).join(', ');
        try {
            await navigator.clipboard.writeText(toPaste(cells.map((row) => block.map((i) => row[i].value))));
            setCopied(label);
        } catch {
            setCopied('');
            setError('The browser did not allow copying. Allow clipboard access for this site and try again.');
        }
    };

    return (
        <Accordion className="no-print" variant="outlined" disableGutters sx={{ mb: 2, borderRadius: 2, '&:before': { display: 'none' } }}>
            <AccordionSummary expandIcon={<ExpandMore />}>
                <Box>
                    <Typography fontWeight={700}>Fill a SA-SAMS mark sheet</Typography>
                    <Typography variant="body2" color="text.secondary">Paste these marks into the Excel sheet SA-SAMS exports, instead of retyping them.</Typography>
                </Box>
            </AccordionSummary>
            <AccordionDetails>
                <Box component="ol" sx={{ mt: 0, pl: 3, '& li': { mb: 0.5 } }}>
                    <li>In SA-SAMS, open menu <strong>12.3.12.1</strong> and export the mark sheet for this class, subject and term. The tasks must be open. If you don&apos;t see the menu, an administrator can switch it on (menus 16.13 and 16.11).</li>
                    <li>Open the exported file in Excel. Press <strong>Ctrl+A</strong>, then <strong>Ctrl+C</strong>, and paste into the box below.</li>
                </Box>
                <TextField
                    label="Paste the SA-SAMS sheet here"
                    value={text}
                    onChange={(e) => read(e.target.value)}
                    multiline
                    minRows={3}
                    maxRows={5}
                    fullWidth
                    slotProps={{ htmlInput: { style: { whiteSpace: 'pre', overflowX: 'auto', fontSize: 12 } } }}
                    helperText="The sheet stays on this computer. BrightCampus does not save it."
                />
                {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}

                {sheet && wrongTerm && (
                    <Alert severity="error" sx={{ mt: 2 }}>
                        This sheet is for term {sheet.term}, but you chose term {term}. Choose term {sheet.term} above, or export the right sheet.
                    </Alert>
                )}

                {sheet && !wrongTerm && (
                    <Box mt={2}>
                        <Alert severity="info" sx={{ mb: 2 }}>
                            <strong>Check that these are the same class and subject.</strong><br />
                            SA-SAMS sheet: {sheet.heading.join(' · ') || 'no heading found'}<br />
                            BrightCampus: {title}
                        </Alert>

                        <Typography fontWeight={700} mb={1}>Which task is which?</Typography>
                        <Box display="flex" gap={2} flexWrap="wrap" mb={2}>
                            {sheet.tasks.map((t, i) => (
                                <FormControl key={t.column} size="small" sx={{ minWidth: 240 }}>
                                    <InputLabel shrink>{`${t.label}, out of ${t.total}${t.date ? `, ${t.date}` : ''}`}</InputLabel>
                                    <Select
                                        value={taskFor[i] ?? ''}
                                        label={`${t.label}, out of ${t.total}${t.date ? `, ${t.date}` : ''}`}
                                        displayEmpty
                                        notched
                                        onChange={(e) => {
                                            setTaskFor(taskFor.map((v, j) => (j === i ? e.target.value || null : v)));
                                            setAbsent(new Set([...absent].filter((k) => !k.endsWith(`-${i}`))));
                                            setCopied('');
                                        }}
                                    >
                                        <MenuItem value="">Don&apos;t fill this task</MenuItem>
                                        {tasks.map((o) => (
                                            <MenuItem key={o.id} value={o.id} disabled={taskFor.some((v, j) => j !== i && v === o.id)}>
                                                {o.title} (/{o.totalMarks}, {o.date})
                                            </MenuItem>
                                        ))}
                                    </Select>
                                </FormControl>
                            ))}
                        </Box>

                        {unmatched > 0 && (
                            <Alert severity="warning" sx={{ mb: 1 }}>
                                {unmatched} {unmatched === 1 ? 'learner on the sheet has' : 'learners on the sheet have'} no clear match by name. Choose who they are in the table.
                            </Alert>
                        )}
                        {leftOut.length > 0 && (
                            <Alert severity="warning" sx={{ mb: 1 }}>
                                In BrightCampus but not matched to the sheet: {leftOut.map((l) => `${l.firstName} ${l.surname}`).join(', ')}.
                            </Alert>
                        )}
                        {missing > 0 && (
                            <Alert severity="warning" sx={{ mb: 1 }}>
                                {missing} {missing === 1 ? 'mark is' : 'marks are'} missing. SA-SAMS does not want empty cells: enter the marks in BrightCampus, or click &quot;No mark&quot; if the learner was absent with a valid reason (-1).
                            </Alert>
                        )}
                        {(converted > 0 || rounded > 0) && (
                            <Alert severity="warning" sx={{ mb: 1 }}>
                                {converted > 0 && `${converted} marks were converted because the task is out of a different total in SA-SAMS. `}
                                {rounded > 0 && `${rounded} marks were rounded, because SA-SAMS only takes whole numbers.`}
                            </Alert>
                        )}
                        {replaced > 0 && (
                            <Alert severity="warning" sx={{ mb: 1 }}>
                                {replaced} {replaced === 1 ? 'cell' : 'cells'} on the sheet already {replaced === 1 ? 'has a mark that differs' : 'have marks that differ'}. Pasting replaces them.
                            </Alert>
                        )}

                        <TableContainer component={Paper} variant="outlined" sx={{ maxHeight: 440, my: 2 }}>
                            <Table size="small" stickyHeader>
                                <TableHead>
                                    <TableRow>
                                        <TableCell>Acc No</TableCell>
                                        <TableCell>On the SA-SAMS sheet</TableCell>
                                        <TableCell>In BrightCampus</TableCell>
                                        {sheet.tasks.map((t) => <TableCell key={t.column} align="center">{t.label} (/{t.total})</TableCell>)}
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {sheet.rows.map((row, r) => row && (
                                        <TableRow key={r}>
                                            <TableCell>{row.accNo}</TableCell>
                                            <TableCell>{row.learner}</TableCell>
                                            <TableCell>
                                                <Select
                                                    size="small"
                                                    variant="standard"
                                                    displayEmpty
                                                    value={rowLearner[r] ?? ''}
                                                    error={!rowLearner[r]}
                                                    inputProps={{ 'aria-label': `BrightCampus learner for ${row.learner}` }}
                                                    onChange={(e) => {
                                                        setRowLearner(rowLearner.map((v, j) => (j === r ? e.target.value || null : v)));
                                                        setAbsent(new Set([...absent].filter((k) => !k.startsWith(`${r}-`))));
                                                        setCopied('');
                                                    }}
                                                >
                                                    <MenuItem value="">Not matched</MenuItem>
                                                    {learners.filter((l) => l.id === rowLearner[r] || !rowLearner.includes(l.id)).map((l) => (
                                                        <MenuItem key={l.id} value={l.id}>{l.surname}, {l.firstName}</MenuItem>
                                                    ))}
                                                </Select>
                                            </TableCell>
                                            {sheet.tasks.map((t, i) => {
                                                const { value } = cells[r][i];
                                                const key = `${r}-${i}`;
                                                return (
                                                    <TableCell key={t.column} align="center">
                                                        {!filled[i] ? '' : value != null && !absent.has(key) ? value : (
                                                            <Button
                                                                size="small"
                                                                sx={{ whiteSpace: 'nowrap' }}
                                                                color={value === -1 ? 'inherit' : 'warning'}
                                                                onClick={() => {
                                                                    const next = new Set(absent);
                                                                    if (!next.delete(key)) next.add(key);
                                                                    setAbsent(next);
                                                                    setCopied('');
                                                                }}
                                                            >
                                                                {value === -1 ? '-1 absent' : 'No mark'}
                                                            </Button>
                                                        )}
                                                    </TableCell>
                                                );
                                            })}
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </TableContainer>

                        <Box display="flex" gap={1} flexWrap="wrap" mb={1}>
                            {pasteBlocks(sheet.tasks, filled).map((block) => (
                                <Button key={block.join()} variant="contained" startIcon={<ContentCopy />} onClick={() => copy(block)}>
                                    Copy {block.map((i) => sheet.tasks[i].label).join(', ')}
                                </Button>
                            ))}
                        </Box>
                        {!filled.some(Boolean) && <Typography color="text.secondary">Choose at least one task above to copy its marks.</Typography>}
                        {copied && (
                            <Alert severity="success">
                                Marks copied. In the SA-SAMS file, click the {copied.split(', ')[0]} cell of the first learner ({sheet.rows.find(Boolean)?.learner}),
                                right-click and choose <strong>Paste Special, then Text</strong> (or Match Destination Formatting). Check a few learners, save the file as it is (.xls, same name), then import it in SA-SAMS with menu <strong>12.3.12.2</strong>.
                                Change nothing else on the sheet, or SA-SAMS will refuse it. A sheet can be imported only once.
                            </Alert>
                        )}
                    </Box>
                )}
            </AccordionDetails>
        </Accordion>
    );
}
