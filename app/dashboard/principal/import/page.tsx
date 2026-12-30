'use client';

import { useRef, useState } from 'react';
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
import { alpha, useTheme } from '@mui/material/styles';
import { CloudUpload, Download, PlaylistAddCheck } from '@mui/icons-material';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import { parseCsvObjects, rowsToObjects } from '@/lib/csv';
import { downloadExcel, readExcelRows, type ExcelColumn } from '@/lib/excel';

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
        ['Tariro', 'Moyo', '(passport number, or empty)', '8', '8B', 'Rudo', 'Moyo', '', '0731234567'],
    ],
    staff: [
        ['Nomsa', 'Dlamini', 'nomsa.dlamini@example.com', 'TEACHER', '0831234567'],
        ['Pieter', 'van Wyk', 'pieter.vanwyk@example.com', 'HOD', ''],
    ],
};
const CHUNK = 25;

/** Column headings people read ("Parent email"); the import reads them back as parent_email. */
const TEXT_COLUMNS = new Set(['id_number', 'parent_phone', 'phone']);
function templateColumn(key: string): ExcelColumn {
    const label = key.replace(/_/g, ' ').replace(/^id\b|\bid\b/g, 'ID');
    return { header: label.charAt(0).toUpperCase() + label.slice(1), type: TEXT_COLUMNS.has(key) ? 'text' : 'auto' };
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
    const brand = useTheme().palette.primary.main;
    const today = new Date().toISOString().slice(0, 10);

    const downloadTemplate = () =>
        downloadExcel({
            fileName: `${kind}-import-template`,
            color: brand,
            sheets: [{ name: kind === 'learners' ? 'Learners' : 'Staff', columns: COLUMNS[kind].map(templateColumn), rows: EXAMPLE[kind] }],
        });

    const downloadCredentials = () =>
        created &&
        downloadExcel({
            fileName: `sign-in-details-${today}`,
            color: brand,
            sheets: [{
                name: 'Sign-in details',
                title: 'New sign-in details',
                subtitle: `Made ${today}. Keep this private: share each person's details with them only.`,
                columns: ['Row', 'Role', 'Name', { header: 'Sign in with', type: 'text' }, { header: 'First-time password', type: 'text' }, 'Note'],
                rows: created.map((c) => [c.row, c.role, c.name, c.signIn, c.password ?? '(existing account)', c.note ?? '']),
            }],
        });

    const downloadRowsToFix = () =>
        downloadExcel({
            fileName: `rows-to-fix-${today}`,
            color: brand,
            sheets: [{
                name: 'Rows to fix',
                columns: [{ header: 'Row' }, { header: 'Problem' }, ...COLUMNS[kind].map(templateColumn)],
                rows: failed.map((f) => {
                    const d = rows[f.row - 2] ?? {};
                    return [f.row, f.errors.join('; '), ...COLUMNS[kind].map((c) => d[c] ?? '')];
                }),
            }],
        });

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
        let parsed: ReturnType<typeof rowsToObjects>;
        try {
            if (/\.xlsx$/i.test(file.name)) parsed = rowsToObjects(await readExcelRows(file));
            else if (/\.csv$/i.test(file.name)) parsed = parseCsvObjects(await file.text());
            else {
                setError('Upload an Excel file (.xlsx) or a CSV file. Older .xls files: open in Excel and save as .xlsx.');
                return;
            }
        } catch {
            setError('Could not read that file. Open it in Excel, save it again as .xlsx, and upload it.');
            return;
        }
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


    return (
        <PageTransition>
            <Container maxWidth="lg">
                <PageHeader
                    title="Import from a spreadsheet"
                    subtitle="Add many learners (with their parents) or staff at once."
                />

                <HelpPanel id="import">
                    <ol>
                        <li>Download the Excel template for learners or staff and fill it in (Excel or Google Sheets).</li>
                        <li>Upload it. Every row is checked first: nothing is saved until you confirm.</li>
                        <li>Fix rows shown in red in your spreadsheet and upload again, or import only the good rows.</li>
                        <li>Download the list of new sign-in details and share them privately with each person.</li>
                    </ol>
                    The template&apos;s ID number and phone columns are already set to text, so Excel keeps the full number. CSV files work too.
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
                                ? 'Parent columns are optional. A parent without an email signs in with their cellphone number. Brothers and sisters with the same parent email, or the same parent name and cellphone, share one parent account. Classes must exist already (e.g. class 8A in grade 8).'
                                : 'Role is TEACHER, HOD or SCHOOL_ADMIN (TEACHER if empty).'}
                        </Typography>
                        {kind === 'learners' && (
                            <Alert severity="info" sx={{ mb: 2 }}>
                                Use the template: its ID number column is set to text, so Excel keeps all 13 digits and leading zeros.
                                When pasting IDs from another file, use Paste Values. A passport number works too. Learners with no ID get a learner number to sign in with.
                            </Alert>
                        )}
                        <Button
                            startIcon={<Download />}
                            onClick={downloadTemplate}
                            sx={{ mb: 3 }}
                        >
                            Download template
                        </Button>

                        <Typography fontWeight={600} gutterBottom>2. Upload the filled-in file</Typography>
                        <input ref={inputRef} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => onFile(e.target.files?.[0])} />
                        <Button variant="contained" startIcon={<CloudUpload />} onClick={() => inputRef.current?.click()} disabled={busy}>
                            Choose Excel or CSV file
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
                                                    {kind === 'learners' ? `${d.id_number || 'No ID'} · ${d.class}` : `${d.email} · ${d.role || 'TEACHER'}`}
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
                            password when they first sign in. The Sign in with column shows what each person types to sign in.
                        </Alert>
                        <Box display="flex" gap={1} mb={2}>
                            <Button variant="contained" startIcon={<Download />} onClick={downloadCredentials}>
                                Download sign-in details
                            </Button>
                            {failed.length > 0 && (
                                <Button
                                    onClick={downloadRowsToFix}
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
