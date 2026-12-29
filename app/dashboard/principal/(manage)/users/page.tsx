'use client';

import { useEffect, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControl,
    FormControlLabel,
    InputLabel,
    MenuItem,
    Select,
    Switch,
    TextField,
    Typography,
} from '@mui/material';
import { Add as AddIcon } from '@mui/icons-material';
import { DataGrid, GridColDef, GridToolbar } from '@mui/x-data-grid';
import AddUserModal from '../../AddUserModal';
import LearnerMultiSelect, { useSchoolLearners } from '../../_components/LearnerMultiSelect';
import { useUrlQuickFilter } from '@/app/components/useUrlQuickFilter';
import { isLearnerNumber } from '@/lib/sign-in-id';
import type { ClassOption, UserData } from '../../_components/types';
import { useFeedback } from '@/app/components/ui/Feedback';
import OpenLoansWarning, { findOpenLoans } from '@/app/components/OpenLoansWarning';
import { useResetPassword } from '../../_components/useResetPassword';
import ExcelDownloadButton from '@/app/components/ExcelDownloadButton';


function errorText(msg: string) {
    try {
        const parsed = JSON.parse(msg);
        if (parsed?.error) return parsed.error;
    } catch {
        /* plain text */
    }
    return msg;
}

export default function PrincipalUsersPage() {
    const quickFilter = useUrlQuickFilter();
    const [users, setUsers] = useState<UserData[]>([]);
    const [classes, setClasses] = useState<ClassOption[]>([]);
    const [loading, setLoading] = useState(false);
    const [isUserModalOpen, setIsUserModalOpen] = useState(false);
    const [editing, setEditing] = useState<UserData | null>(null);
    const [firstName, setFirstName] = useState('');
    const [lastName, setLastName] = useState('');
    const [email, setEmail] = useState('');
    const [classId, setClassId] = useState('');
    const [idNumber, setIdNumber] = useState('');
    const [phone, setPhone] = useState('');
    const [isActive, setIsActive] = useState(true);
    const [alsoTeaches, setAlsoTeaches] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const { confirm } = useFeedback();
    const [linking, setLinking] = useState<UserData | null>(null);
    const [linkIds, setLinkIds] = useState<string[]>([]);
    const [linkError, setLinkError] = useState('');
    const { learners, loading: learnersLoading } = useSchoolLearners(!!linking);

    const { canReset, resetPassword, resetting, resetDialog } = useResetPassword();

    const fetchUsers = () => {
        setLoading(true);
        fetch('/api/users').then((r) => r.json()).then((data) => setUsers(Array.isArray(data) ? data : [])).finally(() => setLoading(false));
    };

    useEffect(() => {
        fetchUsers();
        fetch('/api/classes')
            .then((r) => r.json())
            .then((data) => setClasses(Array.isArray(data) ? data.map((c) => ({ id: c.id, name: c.name, grade: String(c.grade) })) : []))
            .catch(() => setClasses([]));
    }, []);

    const openEdit = (row: UserData) => {
        setEditing(row);
        setFirstName(row.firstName);
        setLastName(row.lastName);
        setEmail(row.email || '');
        setClassId(row.classId || '');
        setIdNumber(isLearnerNumber(row.idNumber) ? '' : row.idNumber || '');
        setPhone(row.phoneNumber || row.idNumber || '');
        setIsActive(row.isActive);
        setAlsoTeaches(Boolean(row.teacherProfileId));
        setError('');
    };

    const saveEdit = async () => {
        if (!editing) return;
        if (editing.role === 'LEARNER' && editing.isActive && !isActive) {
            const openLoans = await findOpenLoans([editing.id]);
            if (openLoans === null || openLoans.items > 0) {
                const ok = await confirm({
                    title: `Deactivate ${editing.firstName} ${editing.lastName}?`,
                    message: <OpenLoansWarning loans={openLoans} />,
                    confirmLabel: 'Deactivate',
                    danger: true,
                });
                if (!ok) return;
            }
        }
        setSaving(true);
        setError('');
        try {
            const res = await fetch(`/api/users/${editing.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    firstName,
                    lastName,
                    email: editing.role === 'LEARNER' ? undefined : email,
                    idNumber: editing.role === 'LEARNER' ? idNumber : undefined,
                    phone: editing.role === 'PARENT' && !email.trim() && (phone.trim() || editing.idNumber) ? phone : undefined,
                    isActive,
                    classId: editing.role === 'LEARNER' ? classId || null : undefined,
                    alsoTeaches: ['PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER', 'HOD'].includes(editing.role) ? alsoTeaches : undefined,
                }),
            });
            if (!res.ok) throw new Error(errorText(await res.text()) || 'Could not update this person');
            setEditing(null);
            fetchUsers();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not update this person');
        } finally {
            setSaving(false);
        }
    };

    const openLink = (row: UserData) => {
        setLinking(row);
        setLinkIds(row.childLearnerProfileIds ?? []);
        setLinkError('');
    };

    const saveLink = async () => {
        if (!linking) return;
        setSaving(true);
        setLinkError('');
        try {
            const res = await fetch(`/api/users/${linking.id}/children`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ learnerProfileIds: linkIds }),
            });
            if (!res.ok) throw new Error(errorText(await res.text()) || 'Could not save the children');
            setLinking(null);
            fetchUsers();
        } catch (err) {
            setLinkError(err instanceof Error ? err.message : 'Could not save the children');
        } finally {
            setSaving(false);
        }
    };

    const userColumns: GridColDef[] = [
        { field: 'firstName', headerName: 'First Name', flex: 1 },
        { field: 'lastName', headerName: 'Last Name', flex: 1 },
        { field: 'email', headerName: 'Signs in with', flex: 1.5, valueGetter: (_v, row) => (row?.role === 'LEARNER' ? row?.idNumber || row?.email : row?.email || row?.idNumber) || '-' },
        { field: 'role', headerName: 'Role', width: 130 },
        {
            field: 'className',
            headerName: 'Class',
            flex: 1,
            valueGetter: (_v, row) => (row?.role === 'LEARNER' ? row?.className || 'Not in a class' : '—'),
        },
        {
            field: 'family',
            headerName: 'Children / Parents',
            flex: 1.5,
            valueGetter: (_v, row) => {
                if (row?.role === 'PARENT') return row.children?.length ? row.children.join(', ') : 'No children linked';
                if (row?.role === 'LEARNER') return row.parents?.length ? row.parents.join(', ') : 'No parent linked';
                return '—';
            },
        },
        { field: 'isActive', headerName: 'Active', width: 90, type: 'boolean' },
        {
            field: 'actions',
            headerName: 'Actions',
            width: 340,
            renderCell: (params) => (
                <Box display="flex" gap={1} alignItems="center" height="100%">
                    <Button size="small" variant="outlined" onClick={() => openEdit(params.row)}>Edit</Button>
                    {params.row.role === 'PARENT' && (
                        <Button size="small" variant="outlined" onClick={() => openLink(params.row)}>Children</Button>
                    )}
                    {canReset(params.row) && (
                        <Button size="small" variant="outlined" disabled={resetting} onClick={() => resetPassword(params.row)}>Reset password</Button>
                    )}
                </Box>
            ),
        },
    ];

    const isLearner = editing?.role === 'LEARNER';

    return (
        <Box>
            <Box display="flex" justifyContent="space-between" mb={2}>
                <Box>
                    <Typography variant="h6">School Users</Typography>
                    <Typography variant="body2" color="text.secondary">Edit learners and staff, move a learner to another class, link parents to their children, reset a forgotten password, or deactivate an account.</Typography>
                </Box>
                <Box display="flex" gap={1} alignItems="flex-start" flexWrap="wrap" justifyContent="flex-end">
                    <ExcelDownloadButton query={{ type: 'people' }} label="Download everyone" />
                    <Button variant="contained" startIcon={<AddIcon />} onClick={() => setIsUserModalOpen(true)}>Add user</Button>
                </Box>
            </Box>
            <Box sx={{ height: 480, width: '100%' }}>
                <DataGrid rows={users} columns={userColumns} loading={loading} showToolbar disableRowSelectionOnClick {...quickFilter} localeText={{ noRowsLabel: 'No people yet. Use Import to add learners, parents and staff from a spreadsheet.' }} slots={{ toolbar: GridToolbar }} slotProps={{ toolbar: { showQuickFilter: true } }} />
            </Box>
            <Dialog open={!!linking} onClose={() => setLinking(null)} maxWidth="sm" fullWidth>
                <DialogTitle>Children of {linking?.firstName} {linking?.lastName}</DialogTitle>
                <DialogContent>
                    {linkError && <Alert severity="error" sx={{ mb: 2 }}>{linkError}</Alert>}
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                        Add every child this parent looks after. They see each one when they sign in and get their attendance alerts.
                    </Typography>
                    <LearnerMultiSelect learners={learners} loading={learnersLoading} value={linkIds} onChange={setLinkIds} />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setLinking(null)}>Cancel</Button>
                    <Button variant="contained" onClick={saveLink} disabled={saving}>Save</Button>
                </DialogActions>
            </Dialog>

            <AddUserModal open={isUserModalOpen} onClose={() => setIsUserModalOpen(false)} onSuccess={fetchUsers} />

            {resetDialog}

            <Dialog open={!!editing} onClose={() => setEditing(null)} maxWidth="xs" fullWidth>
                <DialogTitle>Edit {editing?.role === 'LEARNER' ? 'learner' : editing?.role === 'PARENT' ? 'parent' : 'staff'}</DialogTitle>
                <DialogContent>
                    {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                    <TextField margin="dense" label="First name" fullWidth value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                    <TextField margin="dense" label="Last name" fullWidth value={lastName} onChange={(e) => setLastName(e.target.value)} />
                    {isLearner ? (
                        <>
                        <TextField
                            margin="dense"
                            label="ID or passport number"
                            fullWidth
                            value={idNumber}
                            onChange={(e) => setIdNumber(e.target.value)}
                            helperText={
                                isLearnerNumber(editing?.idNumber)
                                    ? `Signs in with learner number ${editing?.idNumber}. Once you add an ID, they sign in with that instead.`
                                    : 'The learner signs in with this number. Tell them if you change it.'
                            }
                        />
                        <FormControl fullWidth margin="dense">
                            <InputLabel>Class</InputLabel>
                            <Select value={classId} label="Class" onChange={(e) => setClassId(e.target.value)}>
                                {classes.map((c) => (
                                    <MenuItem key={c.id} value={c.id}>{c.name} (Grade {c.grade})</MenuItem>
                                ))}
                            </Select>
                        </FormControl>
                        </>
                    ) : (
                        <TextField margin="dense" label="Email" type="email" fullWidth value={email} onChange={(e) => setEmail(e.target.value)} />
                    )}
                    {editing?.role === 'PARENT' && !email.trim() && (
                        <TextField
                            margin="dense"
                            label="Cellphone"
                            type="tel"
                            fullWidth
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            helperText="Without an email, the parent signs in with this number. Tell them if you change it."
                        />
                    )}
                    {editing && ['PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER', 'HOD'].includes(editing.role) && (
                        <FormControlLabel
                            control={<Switch checked={alsoTeaches} onChange={(e) => setAlsoTeaches(e.target.checked)} />}
                            label="Also teaches"
                        />
                    )}
                    <FormControlLabel
                        control={<Switch checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />}
                        label={isActive ? 'Active' : 'Deactivated'}
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setEditing(null)}>Cancel</Button>
                    <Button variant="contained" onClick={saveEdit} disabled={saving}>Save</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
