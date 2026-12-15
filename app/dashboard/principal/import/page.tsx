'use client';

import { useMemo, useRef, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Chip,
    Container,
    LinearProgress,
    Paper,
    Step,
    StepLabel,
    Stepper,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { CloudUpload, Download, PlaylistAddCheck } from '@mui/icons-material';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import { parseCsvObjects, toCsv } from '@/lib/csv';

import HelpPanel from '@/app/components/ui/HelpPanel';
type Kind = 'learners' | 'staff';
type RowResult = { row: number; ok: boolean; errors: string[]; notes: string[] };
type Created = { row: number; role: string; name: string; signIn: string; password: string | null; note?: string };

const COLUMNS: Record<Kind, string[]> = {
    learners: ['first_name', 'last_name', 'id_number', 'grade', 'class', 'parent_first_name', 'parent_last_name', 'parent_email', 'parent_phone'],
    staff: ['first_name', 'last_name', 'email', 'role', 'phone'],
};
const REQUIRED: Record<Kind, string[]> = {
    learners: ['first_name', 'last_name', 'id_number', 'class'],
    staff: ['first_name', 'last_name', 'email'],
};
const EXAMPLE: Record<Kind, string[][]> = {
    learners: [
        ['Thandi', 'Mokoena', '(13-digit SA ID)', '8', '8A', 'Lerato', 'Mokoena', 'lerato.mokoena@example.com', '0821234567'],
        ['Sipho', 'Mokoena', '(13-digit SA ID)', '8', '8B', 'Lerato', 'Mokoena', 'lerato.mokoena@example.com', '0821234567'],
    ],
    staff: [
        ['Nomsa', 'Dlamini', 'nomsa.dlamini@example.com', 'TEACHER', '0831234567'],
        ['Pieter', 'van Wyk', 'pieter.vanwyk@example.com', 'HOD', ''],
    ],
};
const CHUNK = 25;

function download(name: string, text: string) {
    const blob = new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
}

export default function ImportPage() {
    const [kind, setKind] = useState<Kind>('learners');
    const [fileName, setFileName] = useState('');
    const [rows, setRows] = useState<Record<string, string>[]>([]);
    const [missingColumns, setMissingColumns] = useState<string[]>([]);
    const [check, setCheck] = useState<{ results: RowResult[]; capacity: { allowed: boolean; message?: string } | null } | null>(null);
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState(0);
    const [created, setCreated] = useState<Created[] | null>(null);
    const [failed, setFailed] = useState<RowResult[]>([]);
    const [error, setError] = useState('');
    const inputRef = useRef<HTMLInputElement>(null);

    const step = created ? 2 : check ? 1 : 0;
    const okCount = check?.results.filter((r) => r.ok).length ?? 0;
    const badCount = (check?.results.length ?? 0) - okCount;

    const reset = () => {
        setRows([]);
        setFileName('');
        setCheck(null);
        setCreated(null);
        setFailed([]);
        setError('');
        setMissingColumns([]);
    };

    const onFile = async (file: File | undefined) => {
        if (!file) return;
        reset();
        setFileName(file.name);
        if (!/\.csv$/i.test(file.name)) {
            setError('Save the spreadsheet as CSV first (in Excel: File → Save As → CSV UTF-8).');
            return;
        }
        const text = await file.text();
        const parsed = parseCsvObjects(text);
        const missing = REQUIRED[kind].filter((c) => !parsed.headers.includes(c));
        setMissingColumns(missing);
        if (missing.length) return;
        if (parsed.rows.length === 0) {
            setError('The file has no rows under the header.');
            return;
        }
        setRows(parsed.rows);
        setBusy(true);
        try {
            const res = await fetch('/api/users/import', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ kind, rows: parsed.rows, firstRowNumber: 2, dryRun: true }),
            });
            if (!res.ok) throw new Error((await res.text()) || 'Could not check the file');
            setCheck(await res.json());
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not check the file');
        } finally {
            setBusy(false);
            if (inputRef.current) inputRef.current.value = '';
        }
    };

    const runImport = async () => {
        if (!check) return;
        setBusy(true);
        setError('');
        setProgress(0);
        const okRows = check.results.map((r, i) => ({ r, data: rows[i] })).filter((x) => x.r.ok);
        const allCreated: Created[] = [];
        const allFailed: RowResult[] = check.results.filter((r) => !r.ok);
        try {
            for (let i = 0; i < okRows.length; i += CHUNK) {
                const chunk = okRows.slice(i, i + CHUNK);
                // Each chunk keeps its spreadsheet row numbers.
                for (const item of chunk) {
                    const res = await fetch('/api/users/import', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ kind, rows: [item.data], firstRowNumber: item.r.row }),
                    });
                    if (!res.ok) throw new Error((await res.text()) || 'Import stopped');
                    const out: { results: RowResult[]; created: Created[] } = await res.json();
                    allCreated.push(...out.created);
                    allFailed.push(...out.results.filter((r) => !r.ok));
                }
                setProgress(Math.min(100, Math.round(((i + chunk.length) / okRows.length) * 100)));
            }
        } catch (err) {
            setError(
                `${err instanceof Error ? err.message : 'Import stopped'}. The accounts listed below were created; download their sign-in details now, then fix the file and import the rest.`
            );
        } finally {
            setCreated(allCreated);
            setFailed(allFailed);
            setBusy(false);
        }
    };

    const credentialsCsv = useMemo(() => {
        if (!created) return '';
        return toCsv([
            ['Row', 'Role', 'Name', 'Sign in with', 'First-time password', 'Note'],
            ...created.map((c) => [c.row, c.role, c.name, c.signIn, c.password ?? '(existing account)', c.note ?? '']),
        ]);
    }, [created]);

    return (
        <PageTransition>
            <Container maxWidth="lg">
                <PageHeader
                    title="Import from a spreadsheet"
                    subtitle="Add many learners (with their parents) or staff at once."
                />

                <HelpPanel id="import">
                    <ol>
                        <li>Download the template for learners or staff and fill it in (Excel or Google Sheets), then save it as CSV.</li>
                        <li>Upload it. Every row is checked first: nothing is saved until you confirm.</li>
                        <li>Fix rows shown in red in your spreadsheet and upload again, or import only the good rows.</li>
                        <li>Download the list of new sign-in details and share them privately with each person.</li>
                    </ol>
                    Tip: format the ID number column as Text in Excel, or long ID numbers turn into 8.01E+12.
                </HelpPanel>

                <Stepper activeStep={step} sx={{ mb: 3 }}>
                    <Step><StepLabel>Upload the file</StepLabel></Step>
                    <Step><StepLabel>Check the rows</StepLabel></Step>
                    <Step><StepLabel>Hand out sign-in details</StepLabel></Step>
                </Stepper>

                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

                {step === 0 && (
                    <Paper variant="outlined" sx={{ p: 3, borderRadius: 3 }}>
                        <ToggleButtonGroup exclusive value={kind} onChange={(_, v) => { if (v) { setKind(v); reset(); } }} sx={{ mb: 3 }}>
                            <ToggleButton value="learners">Learners and parents</ToggleButton>
                            <ToggleButton value="staff">Teachers and staff</ToggleButton>
                        </ToggleButtonGroup>

                        <Typography fontWeight={600} gutterBottom>1. Download the template and fill it in</Typography>
                        <Typography variant="body2" color="text.secondary" mb={1}>
                            Columns: <code>{COLUMNS[kind].join(', ')}</code>.{' '}
                            {kind === 'learners'
                                ? 'Parent columns are optional. Brothers and sisters with the same parent email share one parent account. Classes must exist already (e.g. class 8A in grade 8).'
                                : 'Role is TEACHER, HOD or SCHOOL_ADMIN (TEACHER if empty).'}
                        </Typography>
                        {kind === 'learners' && (
                            <Alert severity="warning" sx={{ mb: 2 }}>
                                In Excel, format the <b>id_number</b> column as <b>Text</b> before typing or pasting IDs, or Excel changes them
                                (e.g. 9.3E+12) and drops leading zeros.
                            </Alert>
                        )}
                        <Button
                            startIcon={<Download />}
                            onClick={() => download(`${kind}-template.csv`, toCsv([COLUMNS[kind], ...EXAMPLE[kind]]))}
                            sx={{ mb: 3 }}
                        >
                            Download template
                        </Button>

                        <Typography fontWeight={600} gutterBottom>2. Save it as CSV and upload it</Typography>
                        <input ref={inputRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => onFile(e.target.files?.[0])} />
                        <Button variant="contained" startIcon={<CloudUpload />} onClick={() => inputRef.current?.click()} disabled={busy}>
                            Choose CSV file
                        </Button>
                        {fileName && <Typography variant="body2" sx={{ mt: 1 }}>{fileName}</Typography>}
                        {busy && <LinearProgress sx={{ mt: 2 }} />}
                        {missingColumns.length > 0 && (
                            <Alert severity="error" sx={{ mt: 2 }}>
                                The file is missing these columns: <b>{missingColumns.join(', ')}</b>. Use the template headings.
                            </Alert>
                        )}
                    </Paper>
                )}

                {step === 1 && check && (
                    <>
                        <Box display="flex" gap={1} alignItems="center" flexWrap="wrap" mb={2}>
                            <Chip color="success" label={`${okCount} ready`} />
                            {badCount > 0 && <Chip color="error" label={`${badCount} with problems (will be skipped)`} />}
                            <Box flexGrow={1} />
                            <Button onClick={reset} disabled={busy}>Start again</Button>
                            <Button
                                variant="contained"
                                startIcon={<PlaylistAddCheck />}
                                onClick={runImport}
                                disabled={busy || okCount === 0 || (check.capacity ? !check.capacity.allowed : false)}
                            >
                                Create {okCount} account{okCount === 1 ? '' : 's'}
                            </Button>
                        </Box>
                        {check.capacity?.message && <Alert severity="warning" sx={{ mb: 2 }}>{check.capacity.message}</Alert>}
                        {busy && <LinearProgress variant="determinate" value={progress} sx={{ mb: 2 }} />}
                        <TableContainer component={Paper} variant="outlined" sx={{ maxHeight: 520 }}>
                            <Table size="small" stickyHeader>
                                <TableHead>
                                    <TableRow>
                                        <TableCell>Row</TableCell>
                                        <TableCell>Name</TableCell>
                                        <TableCell>{kind === 'learners' ? 'ID / class' : 'Email / role'}</TableCell>
                                        <TableCell>Result</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {check.results.map((r, i) => {
                                        const d = rows[i] ?? {};
                                        return (
                                            <TableRow key={r.row} sx={{ bgcolor: r.ok ? undefined : (t) => alpha(t.palette.error.main, 0.08) }}>
                                                <TableCell>{r.row}</TableCell>
                                                <TableCell>{d.first_name} {d.last_name}</TableCell>
                                                <TableCell>
                                                    {kind === 'learners' ? `${d.id_number} · ${d.class}` : `${d.email} · ${d.role || 'TEACHER'}`}
                                                </TableCell>
                                                <TableCell>
                                                    {r.ok ? (
                                                        <Typography variant="body2" color="success.main">
                                                            Ready{r.notes.length ? ` · ${r.notes.join(' · ')}` : ''}
                                                        </Typography>
                                                    ) : (
                                                        <Typography variant="body2" color="error.main">{r.errors.join(' · ')}</Typography>
                                                    )}
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    </>
                )}

                {step === 2 && created && (
                    <Paper variant="outlined" sx={{ p: 3, borderRadius: 3 }}>
                        <Alert severity="success" sx={{ mb: 2 }}>
                            Created {created.filter((c) => c.password).length} account(s).
                            {failed.length > 0 && ` ${failed.length} row(s) were skipped; fix them and import those rows again.`}
                        </Alert>
                        <Alert severity="warning" sx={{ mb: 2 }}>
                            Download the sign-in details now. The passwords are shown only once. Everyone is asked to choose their own
                            password when they first sign in. Learners sign in with their ID number.
                        </Alert>
                        <Box display="flex" gap={1} mb={2}>
                            <Button variant="contained" startIcon={<Download />} onClick={() => download('sign-in-details.csv', credentialsCsv)}>
                                Download sign-in details
                            </Button>
                            {failed.length > 0 && (
                                <Button
                                    onClick={() =>
                                        download(
                                            'rows-to-fix.csv',
                                            toCsv([
                                                ['row', 'problem', ...COLUMNS[kind]],
                                                ...failed.map((f) => {
                                                    const d = rows[f.row - 2] ?? {};
                                                    return [f.row, f.errors.join('; '), ...COLUMNS[kind].map((c) => d[c] ?? '')];
                                                }),
                                            ])
                                        )
                                    }
                                >
                                    Download rows to fix
                                </Button>
                            )}
                            <Box flexGrow={1} />
                            <Button onClick={reset}>Import another file</Button>
                        </Box>
                        <TableContainer sx={{ maxHeight: 420 }}>
                            <Table size="small" stickyHeader>
                                <TableHead>
                                    <TableRow>
                                        <TableCell>Role</TableCell>
                                        <TableCell>Name</TableCell>
                                        <TableCell>Sign in with</TableCell>
                                        <TableCell>Password</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {created.map((c, i) => (
                                        <TableRow key={i}>
                                            <TableCell>{c.role}</TableCell>
                                            <TableCell>{c.name}{c.note ? <Typography variant="caption" display="block" color="text.secondary">{c.note}</Typography> : null}</TableCell>
                                            <TableCell>{c.signIn}</TableCell>
                                            <TableCell sx={{ fontFamily: 'monospace' }}>{c.password ?? '—'}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    </Paper>
                )}
            </Container>
        </PageTransition>
    );
}
