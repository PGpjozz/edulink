'use client';

import { useState, useEffect } from 'react';
import {
    Box,
    Container,
    Typography,
    Paper,
    Chip,
    Button,
    Grid,
    Card,
    CardContent,
    Stack,
    Divider,
    IconButton,
    CircularProgress,
    Alert,
    Dialog,
    MenuItem,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    TextField,
} from '@mui/material';
import {
    CheckCircle,
    Cancel,
    Email,
    History,
    AssignmentInd
} from '@mui/icons-material';
import { DataGrid, GridColDef } from '@mui/x-data-grid';
import { useFeedback } from '@/app/components/ui/Feedback';
import { formatDate } from '@/lib/format';
import { parseLearnerId } from '@/lib/sign-in-id';
import CredentialsDialog, { type Credential } from '../_components/CredentialsDialog';
import EmptyState from '@/app/components/ui/EmptyState';

/** Applications that still need a decision. */
const OPEN = ['PENDING', 'REVIEWING'];

export default function AdmissionsManager() {
    const [applications, setApplications] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [actioning, setActioning] = useState<string | null>(null);
    const [approving, setApproving] = useState<any | null>(null);
    const [approveError, setApproveError] = useState('');
    const [parentFirst, setParentFirst] = useState('');
    const [parentLast, setParentLast] = useState('');
    const [classId, setClassId] = useState('');
    const [classes, setClasses] = useState<{ id: string; name: string; grade: string }[]>([]);
    const [created, setCreated] = useState<Credential[] | null>(null);
    const [notice, setNotice] = useState('');
    const [idInput, setIdInput] = useState('');
    const [subdomain, setSubdomain] = useState<string | null>(null);
    const { toast, confirm } = useFeedback();

    const fetchApplications = async () => {
        setLoading(true);
        try {
            const res = await fetch('/api/school/applications');
            const data = await res.json();
            setApplications(data);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchApplications();
        fetch('/api/classes')
            .then((r) => (r.ok ? r.json() : []))
            .then((d) => setClasses(Array.isArray(d) ? d.map((c) => ({ id: c.id, name: c.name, grade: String(c.grade) })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) : []))
            .catch(() => {});
        fetch('/api/school/branding')
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => setSubdomain(d?.subdomain ?? null))
            .catch(() => {});
    }, []);

    const send = async (id: string, status: string, approval?: { idNumber: string; classId: string; parentFirstName: string; parentLastName: string }) => {
        setActioning(id);
        try {
            const res = await fetch('/api/school/applications', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id, status, ...approval }),
            });
            if (!res.ok) {
                const text = await res.text();
                let message = text;
                try { message = JSON.parse(text).error ?? text; } catch { /* plain text */ }
                if (approval) setApproveError(message || 'That did not work. Please try again.');
                else toast(message || 'That did not work. Please try again.', { severity: 'error' });
                return;
            }
            if (status === 'APPROVED') {
                const data = await res.json();
                const items: Credential[] = [{
                    who: `Learner: ${approving?.firstName} ${approving?.lastName}${data.learner.className ? ` (${data.learner.className})` : ''}`,
                    login: data.learner.login,
                    password: data.learner.password,
                    note: data.learner.className ? undefined : 'Not in a class yet: this grade has no classes.',
                }];
                if (data.parent) {
                    items.push({
                        who: `Parent: ${data.parent.name}`,
                        login: data.parent.login,
                        password: data.parent.password ?? undefined,
                        note: data.parent.password ? undefined : 'Existing account: this child now also shows when they sign in.',
                    });
                }
                setNotice([data.parentNote, data.emailed ? null : 'These details were not emailed. Please give them to the family.'].filter(Boolean).join(' '));
                setApproving(null);
                setCreated(items);
            } else {
                toast('Application rejected.');
            }
            fetchApplications();
        } catch {
            toast('Could not reach the server. Check your connection and try again.', { severity: 'error' });
        } finally {
            setActioning(null);
        }
    };

    const handleAction = async (id: string, status: string) => {
        const app = applications.find((a) => a.id === id);
        const name = app ? `${app.firstName} ${app.lastName}` : 'this learner';
        if (status === 'REJECTED') {
            const ok = await confirm({
                title: `Reject ${name}?`,
                message: 'The application is marked as rejected. This cannot be undone.',
                confirmLabel: 'Reject',
                danger: true,
            });
            if (ok) await send(id, status);
            return;
        }
        if (!app) return;
        const first = classes.find((c) => c.grade === app.grade);
        setIdInput(app.idNumber ?? '');
        setParentFirst(app.parentFirstName ?? '');
        setParentLast(app.parentLastName ?? '');
        setClassId(first?.id ?? '');
        setApproveError('');
        setApproving(app);
    };

    const idCheck = parseLearnerId(idInput);
    const gradeClasses = classes.filter((c) => c.grade === approving?.grade);

    const columns: GridColDef[] = [
        { field: 'createdAt', headerName: 'Applied', width: 110, valueFormatter: (value) => formatDate(value) },
        { field: 'learner', headerName: 'Learner', flex: 1, minWidth: 120, valueGetter: (_v, row) => `${row?.firstName} ${row?.lastName}` },
        { field: 'grade', headerName: 'Grade', width: 70 },
        { field: 'parent', headerName: 'Parent', flex: 1, minWidth: 110, valueGetter: (_v, row) => [row?.parentFirstName, row?.parentLastName].filter(Boolean).join(' ') || '—' },
        { field: 'contact', headerName: 'Contact', flex: 1.2, minWidth: 130, valueGetter: (_v, row) => [row?.parentPhone, row?.email].filter(Boolean).join(', ') || '—' },
        {
            field: 'status',
            headerName: 'Status',
            width: 110,
            renderCell: (params) => (
                <Chip
                    label={params.value}
                    color={params.value === 'APPROVED' ? 'success' : params.value === 'REJECTED' ? 'error' : 'warning'}
                    size="small"
                />
            )
        },
        {
            field: 'actions',
            headerName: 'Decision',
            width: 180,
            sortable: false,
            renderCell: (params) => (
                <Box display="flex" gap={1}>
                    <Button
                        size="small"
                        variant="contained"
                        color="success"
                        disabled={!OPEN.includes(params.row.status) || actioning === params.row.id}
                        onClick={() => handleAction(params.row.id, 'APPROVED')}
                    >
                        Approve
                    </Button>
                    <Button
                        size="small"
                        variant="outlined"
                        color="error"
                        disabled={!OPEN.includes(params.row.status) || actioning === params.row.id}
                        onClick={() => handleAction(params.row.id, 'REJECTED')}
                    >
                        Reject
                    </Button>
                </Box>
            )
        }
    ];

    return (
        <Container maxWidth="xl" sx={{ mt: 4 }}>
            <Box mb={4}>
                <Typography variant="h4" fontWeight="bold">Admissions</Typography>
                <Typography color="text.secondary">Review and approve applications from new learners.</Typography>
                {subdomain && (
                    <Button
                        variant="outlined"
                        size="small"
                        sx={{ mt: 1 }}
                        href={`/apply?school=${encodeURIComponent(subdomain)}`}
                        target="_blank"
                        rel="noopener"
                    >
                        Open your public application form
                    </Button>
                )}
                <Button size="small" sx={{ mt: 1, ml: 1 }} href="/dashboard/principal/settings#grades">Choose the grades on the form</Button>
            </Box>

            <Grid container spacing={3} mb={4}>
                <Grid size={{ xs: 12, md: 3 }}>
                    <Card>
                        <CardContent>
                            <Typography variant="subtitle2" color="text.secondary">New applications</Typography>
                            <Typography variant="h4" fontWeight="bold">
                                {applications.filter(a => OPEN.includes(a.status)).length}
                            </Typography>
                        </CardContent>
                    </Card>
                </Grid>
                <Grid size={{ xs: 12, md: 3 }}>
                    <Card>
                        <CardContent>
                            <Typography variant="subtitle2" color="text.secondary">Reviewed</Typography>
                            <Typography variant="h4" fontWeight="bold">
                                {applications.length > 0
                                    ? Math.round((applications.filter(a => !OPEN.includes(a.status)).length / applications.length) * 100)
                                    : 0}%
                            </Typography>
                        </CardContent>
                    </Card>
                </Grid>
            </Grid>

            {!loading && applications.length === 0 ? (
                <EmptyState
                    title="No applications yet"
                    description={subdomain ? 'Share your public application form with families. New applications appear here.' : 'New applications from your public form appear here.'}
                />
            ) : (
                <Paper sx={{ p: 2 }}>
                    <Box sx={{ height: 600, width: '100%' }}>
                        <DataGrid
                            rows={applications}
                            columns={columns}
                            loading={loading}
                            disableRowSelectionOnClick
                        />
                    </Box>
                </Paper>
            )}

            <Dialog open={!!approving} onClose={() => setApproving(null)} maxWidth="xs" fullWidth>
                <DialogTitle>Approve {approving?.firstName} {approving?.lastName}</DialogTitle>
                <DialogContent>
                    {approveError && <Alert severity="error" sx={{ mb: 2 }}>{approveError}</Alert>}
                    <DialogContentText mb={1}>
                        This creates the learner&apos;s account in Grade {approving?.grade} and links their parent. A parent who already has an account keeps it.
                    </DialogContentText>
                    <TextField
                        margin="dense"
                        fullWidth
                        label="Learner's SA ID or passport number"
                        value={idInput}
                        onChange={(e) => setIdInput(e.target.value)}
                        error={!idCheck.ok}
                        helperText={idCheck.ok ? 'They sign in with it. Leave empty if there is none: they get a learner number.' : idCheck.error}
                    />
                    <TextField
                        margin="dense"
                        select
                        fullWidth
                        label="Class"
                        value={classId}
                        onChange={(e) => setClassId(e.target.value)}
                        disabled={gradeClasses.length === 0}
                        helperText={gradeClasses.length === 0 ? `There are no Grade ${approving?.grade} classes yet. You can choose the class later.` : ' '}
                    >
                        {gradeClasses.map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
                    </TextField>
                    <Box display="flex" gap={2}>
                        <TextField margin="dense" fullWidth label="Parent first name" value={parentFirst} onChange={(e) => setParentFirst(e.target.value)} />
                        <TextField margin="dense" fullWidth label="Parent last name" value={parentLast} onChange={(e) => setParentLast(e.target.value)} />
                    </Box>
                    <Typography variant="caption" color="text.secondary">
                        {approving?.email ? `The parent signs in with ${approving.email}.` : `The parent signs in with their cellphone number, ${approving?.parentPhone ?? ''}.`}
                    </Typography>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setApproving(null)}>Cancel</Button>
                    <Button
                        variant="contained"
                        color="success"
                        disabled={!idCheck.ok || !parentFirst.trim() || !parentLast.trim() || actioning === approving?.id}
                        onClick={() => {
                            setApproveError('');
                            send(approving.id, 'APPROVED', { idNumber: idInput.trim(), classId, parentFirstName: parentFirst.trim(), parentLastName: parentLast.trim() });
                        }}
                    >
                        Approve
                    </Button>
                </DialogActions>
            </Dialog>

            {created && (
                <CredentialsDialog open title="Application approved" items={created} notice={notice} onClose={() => setCreated(null)} />
            )}
        </Container>
    );
}
