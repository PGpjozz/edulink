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
import EmptyState from '@/app/components/ui/EmptyState';

export default function AdmissionsManager() {
    const [applications, setApplications] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [actioning, setActioning] = useState<string | null>(null);
    const [askId, setAskId] = useState<{ id: string; name: string } | null>(null);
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
        fetch('/api/school/branding')
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => setSubdomain(d?.subdomain ?? null))
            .catch(() => {});
    }, []);

    const send = async (id: string, status: string, idNumber?: string) => {
        setActioning(id);
        try {
            const res = await fetch('/api/school/applications', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id, status, idNumber }),
            });
            if (!res.ok) {
                toast((await res.text()) || 'That did not work. Please try again.', { severity: 'error' });
            } else {
                toast(status === 'APPROVED' ? 'Application approved. The learner account was created.' : 'Application rejected.');
                fetchApplications();
            }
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
        if (!app?.idNumber) {
            setIdInput('');
            setAskId({ id, name });
            return;
        }
        await send(id, status, app.idNumber);
    };

    const idValid = /^\d{13}$/.test(idInput.trim());

    const columns: GridColDef[] = [
        { field: 'createdAt', headerName: 'Applied', width: 120, valueFormatter: (value) => formatDate(value) },
        { field: 'firstName', headerName: 'First name', width: 130 },
        { field: 'lastName', headerName: 'Surname', width: 130 },
        { field: 'email', headerName: 'Email', width: 200 },
        { field: 'grade', headerName: 'Grade', width: 100 },
        { field: 'idNumber', headerName: 'SA ID', width: 130 },
        {
            field: 'status',
            headerName: 'Status',
            width: 120,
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
            flex: 1,
            renderCell: (params) => (
                <Box display="flex" gap={1}>
                    <Button
                        size="small"
                        variant="contained"
                        color="success"
                        disabled={params.row.status !== 'PENDING' || actioning === params.row.id}
                        onClick={() => handleAction(params.row.id, 'APPROVED')}
                    >
                        Approve
                    </Button>
                    <Button
                        size="small"
                        variant="outlined"
                        color="error"
                        disabled={params.row.status !== 'PENDING' || actioning === params.row.id}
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
            </Box>

            <Grid container spacing={3} mb={4}>
                <Grid size={{ xs: 12, md: 3 }}>
                    <Card>
                        <CardContent>
                            <Typography variant="subtitle2" color="text.secondary">New applications</Typography>
                            <Typography variant="h4" fontWeight="bold">
                                {applications.filter(a => a.status === 'PENDING').length}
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
                                    ? Math.round((applications.filter(a => a.status !== 'PENDING').length / applications.length) * 100)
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

            <Dialog open={!!askId} onClose={() => setAskId(null)} maxWidth="xs" fullWidth>
                <DialogTitle>Approve {askId?.name}</DialogTitle>
                <DialogContent>
                    <DialogContentText mb={2}>
                        The application has no ID number. Enter the learner&apos;s 13-digit SA ID number: they use it to sign in.
                    </DialogContentText>
                    <TextField
                        autoFocus
                        fullWidth
                        label="SA ID number"
                        value={idInput}
                        onChange={(e) => setIdInput(e.target.value.replace(/\D/g, '').slice(0, 13))}
                        inputProps={{ inputMode: 'numeric' }}
                        error={idInput.length > 0 && !idValid}
                        helperText={idInput.length > 0 && !idValid ? `${idInput.length} of 13 digits` : ' '}
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setAskId(null)}>Cancel</Button>
                    <Button
                        variant="contained"
                        color="success"
                        disabled={!idValid}
                        onClick={() => {
                            const target = askId;
                            setAskId(null);
                            if (target) send(target.id, 'APPROVED', idInput.trim());
                        }}
                    >
                        Approve
                    </Button>
                </DialogActions>
            </Dialog>
        </Container>
    );
}
