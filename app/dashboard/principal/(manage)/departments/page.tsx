'use client';

import { useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControl,
    FormControlLabel,
    InputLabel,
    MenuItem,
    Select,
    TextField,
    Typography,
} from '@mui/material';
import { DataGrid } from '@mui/x-data-grid';
import AssignHodModal from '../../AssignHodModal';
import { useFeedback } from '@/app/components/ui/Feedback';
import type { UserData, HodCandidate, SubjectData } from '../../_components/types';

type DepartmentRow = {
    id: string;
    name: string;
    code?: string | null;
    hodUserId?: string | null;
    hod?: { id: string; firstName: string; lastName: string } | null;
    _count?: { subjects: number; teachers: number };
};

export default function PrincipalDepartmentsPage() {
    const { toast } = useFeedback();
    const [departments, setDepartments] = useState<DepartmentRow[]>([]);
    const [users, setUsers] = useState<UserData[]>([]);
    const [subjects, setSubjects] = useState<SubjectData[]>([]);
    const [loading, setLoading] = useState(false);
    const [newDeptName, setNewDeptName] = useState('');
    const [newDeptHodUserId, setNewDeptHodUserId] = useState('');
    const [error, setError] = useState('');
    const [hodModalOpen, setHodModalOpen] = useState(false);
    const [hodDepartment, setHodDepartment] = useState<{ id: string; name: string; hodUserId: string | null } | null>(null);
    const [subjectsFor, setSubjectsFor] = useState<DepartmentRow | null>(null);
    const [chosen, setChosen] = useState<string[]>([]);
    const [saving, setSaving] = useState(false);
    const [dialogError, setDialogError] = useState('');

    const fetchDepartments = () => {
        setLoading(true);
        fetch('/api/departments').then((r) => r.json()).then((d) => setDepartments(Array.isArray(d) ? d : [])).finally(() => setLoading(false));
    };

    const fetchUsers = () => {
        fetch('/api/users').then((r) => r.json()).then((d) => setUsers(Array.isArray(d) ? d : []));
    };

    const fetchSubjects = () => {
        fetch('/api/subjects').then((r) => r.json()).then((d) => setSubjects(Array.isArray(d) ? d : [])).catch(() => setSubjects([]));
    };

    useEffect(() => {
        fetchDepartments();
        fetchUsers();
        fetchSubjects();
    }, []);

    const hodCandidates: HodCandidate[] = users
        .filter((u) => ['TEACHER', 'PRINCIPAL', 'HOD', 'SCHOOL_ADMIN'].includes(u.role))
        .map((u) => ({ userId: u.id, name: `${u.firstName} ${u.lastName}`, role: u.role }));

    // Subjects listed grade by grade, so "Mathematics" for Grade 8 and Grade 9 are easy to tell apart.
    const subjectsByGrade = useMemo(() => {
        const groups = new Map<string, SubjectData[]>();
        for (const s of subjects) {
            const list = groups.get(s.grade) ?? [];
            list.push(s);
            groups.set(s.grade, list);
        }
        const order = (g: string) => (g === 'R' ? 0 : Number(g) || 99);
        return [...groups.entries()].sort((a, b) => order(a[0]) - order(b[0]));
    }, [subjects]);

    const handleSaveHod = async (hodUserId: string | null) => {
        if (!hodDepartment) return;
        const res = await fetch('/api/departments', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ departmentId: hodDepartment.id, hodUserId }),
        });
        if (!res.ok) throw new Error(await res.text());
        fetchDepartments();
        fetchUsers();
    };

    const addDepartment = async () => {
        setError('');
        if (!newDeptName.trim()) {
            setError('Type a name for the department.');
            return;
        }
        const res = await fetch('/api/departments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: newDeptName.trim(), hodUserId: newDeptHodUserId || null }),
        });
        if (!res.ok) {
            setError((await res.text()) || 'Could not add the department.');
            return;
        }
        toast(`${newDeptName.trim()} added. Use Choose subjects to put subjects in it.`);
        setNewDeptName('');
        setNewDeptHodUserId('');
        fetchDepartments();
        fetchUsers();
    };

    const openSubjects = (dept: DepartmentRow) => {
        setSubjectsFor(dept);
        setChosen(subjects.filter((s) => s.departmentId === dept.id).map((s) => s.id));
        setDialogError('');
    };

    const toggle = (id: string) => setChosen((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

    const toggleGrade = (list: SubjectData[]) => {
        const ids = list.map((s) => s.id);
        const allOn = ids.every((id) => chosen.includes(id));
        setChosen((prev) => (allOn ? prev.filter((id) => !ids.includes(id)) : [...new Set([...prev, ...ids])]));
    };

    const saveSubjects = async () => {
        if (!subjectsFor) return;
        setSaving(true);
        setDialogError('');
        try {
            const res = await fetch('/api/departments', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ departmentId: subjectsFor.id, subjectIds: chosen }),
            });
            if (!res.ok) throw new Error((await res.text()) || 'Could not save the subjects.');
            toast(`${subjectsFor.name}: ${chosen.length} subject${chosen.length === 1 ? '' : 's'}`);
            setSubjectsFor(null);
            fetchDepartments();
            fetchSubjects();
        } catch (err) {
            setDialogError(err instanceof Error ? err.message : 'Could not save the subjects.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <Box>
            <Typography variant="h6" gutterBottom>Departments</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                Group subjects into departments and choose each department&apos;s Head of Department (HOD). An HOD can follow the classes, marks and homework of the subjects in their department.
            </Typography>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            <Box display="flex" gap={2} mb={3} flexWrap="wrap" alignItems="center">
                <TextField size="small" label="Department name" value={newDeptName} onChange={(e) => setNewDeptName(e.target.value)} placeholder="Mathematics" />
                <FormControl size="small" sx={{ minWidth: 220 }}>
                    <InputLabel>HOD (optional)</InputLabel>
                    <Select value={newDeptHodUserId} label="HOD (optional)" onChange={(e) => setNewDeptHodUserId(e.target.value)}>
                        <MenuItem value=""><em>Assign later</em></MenuItem>
                        {hodCandidates.map((c) => <MenuItem key={c.userId} value={c.userId}>{c.name}</MenuItem>)}
                    </Select>
                </FormControl>
                <Button variant="contained" onClick={addDepartment}>Add department</Button>
            </Box>
            <Box sx={{ height: 400, width: '100%' }}>
                <DataGrid
                    rows={departments}
                    loading={loading}
                    disableRowSelectionOnClick
                    localeText={{ noRowsLabel: 'No departments yet. Add one above.' }}
                    columns={[
                        { field: 'name', headerName: 'Name', flex: 1 },
                        { field: 'hod', headerName: 'HOD', flex: 1, valueGetter: (_v, row: DepartmentRow) => row?.hod ? `${row.hod.firstName} ${row.hod.lastName}` : 'Unassigned' },
                        {
                            field: 'subjectNames',
                            headerName: 'Subjects',
                            flex: 1.5,
                            valueGetter: (_v, row: DepartmentRow) => {
                                const names = subjects
                                    .filter((s) => s.departmentId === row.id)
                                    .map((s) => `${s.name} (Gr ${s.grade})`);
                                return names.length ? names.join(', ') : 'None yet';
                            },
                        },
                        {
                            field: 'deptActions', headerName: 'Actions', width: 280, sortable: false,
                            renderCell: (params) => (
                                <Box display="flex" gap={1}>
                                    <Button size="small" variant="outlined" onClick={() => openSubjects(params.row)}>Choose subjects</Button>
                                    <Button size="small" variant="outlined" onClick={() => {
                                        setHodDepartment({ id: params.row.id, name: params.row.name, hodUserId: params.row.hodUserId ?? params.row.hod?.id ?? null });
                                        setHodModalOpen(true);
                                    }}>Assign HOD</Button>
                                </Box>
                            ),
                        },
                    ]}
                />
            </Box>
            <AssignHodModal open={hodModalOpen} onClose={() => setHodModalOpen(false)} departmentName={hodDepartment?.name ?? ''} candidates={hodCandidates} initialHodUserId={hodDepartment?.hodUserId ?? null} onSave={handleSaveHod} />

            <Dialog open={!!subjectsFor} onClose={() => setSubjectsFor(null)} maxWidth="sm" fullWidth>
                <DialogTitle>Subjects in {subjectsFor?.name}</DialogTitle>
                <DialogContent dividers>
                    {dialogError && <Alert severity="error" sx={{ mb: 2 }}>{dialogError}</Alert>}
                    {subjects.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">Add subjects on the Subjects page first.</Typography>
                    ) : (
                        subjectsByGrade.map(([grade, list]) => {
                            const on = list.filter((s) => chosen.includes(s.id)).length;
                            return (
                                <Box key={grade} sx={{ mb: 2 }}>
                                    <FormControlLabel
                                        control={
                                            <Checkbox
                                                checked={on === list.length}
                                                indeterminate={on > 0 && on < list.length}
                                                onChange={() => toggleGrade(list)}
                                            />
                                        }
                                        label={<Typography variant="subtitle2">Grade {grade}</Typography>}
                                    />
                                    <Box sx={{ pl: 4, display: 'flex', flexDirection: 'column' }}>
                                        {list.map((s) => {
                                            const elsewhere = s.department && s.department.id !== subjectsFor?.id && !chosen.includes(s.id)
                                                ? s.department.name
                                                : null;
                                            const moving = s.department && s.department.id !== subjectsFor?.id && chosen.includes(s.id)
                                                ? s.department.name
                                                : null;
                                            return (
                                                <FormControlLabel
                                                    key={s.id}
                                                    control={<Checkbox size="small" checked={chosen.includes(s.id)} onChange={() => toggle(s.id)} />}
                                                    label={
                                                        <Box component="span">
                                                            {s.name}{s.code ? ` (${s.code})` : ''}
                                                            {elsewhere && <Typography component="span" variant="caption" color="text.secondary"> · in {elsewhere}</Typography>}
                                                            {moving && <Typography component="span" variant="caption" color="warning.main"> · moves from {moving}</Typography>}
                                                        </Box>
                                                    }
                                                />
                                            );
                                        })}
                                    </Box>
                                </Box>
                            );
                        })
                    )}
                    <Typography variant="caption" color="text.secondary">
                        A subject belongs to one department. Ticking a subject that is in another department moves it here.
                    </Typography>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setSubjectsFor(null)}>Cancel</Button>
                    <Button variant="contained" onClick={saveSubjects} disabled={saving || subjects.length === 0}>
                        Save {chosen.length} subject{chosen.length === 1 ? '' : 's'}
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
