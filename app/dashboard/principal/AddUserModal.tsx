'use client';

import { useState, useEffect } from 'react';
import {
    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    TextField,
    Button,
    FormControl,
    InputLabel,
    Select,
    MenuItem,
    Alert,
    Box,
    InputAdornment,
    IconButton,
    Typography
} from '@mui/material';
import { Refresh as RefreshIcon } from '@mui/icons-material';
import { isLearnerNumber, parseLearnerId, phoneLogin } from '@/lib/sign-in-id';
import LearnerMultiSelect, { useSchoolLearners } from './_components/LearnerMultiSelect';
import CredentialsDialog, { type Credential } from './_components/CredentialsDialog';
import { generateFriendlyPassword } from '@/lib/friendly-password';

interface AddUserModalProps {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
}

const ROLE_LABELS: Record<string, string> = {
    TEACHER: 'Teacher',
    HOD: 'Head of department',
    LEARNER: 'Learner',
    PARENT: 'Parent',
    SCHOOL_ADMIN: 'Admin',
};

function gradeOrder(g: string) {
    return g === 'R' ? 0 : Number(g) || 99;
}

export default function AddUserModal({ open, onClose, onSuccess }: AddUserModalProps) {
    const [firstName, setFirstName] = useState('');
    const [lastName, setLastName] = useState('');
    const [email, setEmail] = useState('');
    const [role, setRole] = useState('TEACHER');
    const [idNumber, setIdNumber] = useState('');
    const [phone, setPhone] = useState('');
    const [grade, setGrade] = useState('');
    const [childIds, setChildIds] = useState<string[]>([]);
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [created, setCreated] = useState<Credential[] | null>(null);
    const [alsoTeaches, setAlsoTeaches] = useState(false);
    const [classes, setClasses] = useState<{ id: string; name: string; grade: string }[]>([]);
    const [classId, setClassId] = useState('');
    const { learners, loading: learnersLoading } = useSchoolLearners(open && role === 'PARENT');

    useEffect(() => {
        if (!open) return;
        setPassword(generateFriendlyPassword());
        setCreated(null);
        fetch('/api/classes')
            .then((r) => r.json())
            .then((data) => setClasses(Array.isArray(data) ? data.map((c) => ({ id: c.id, name: c.name, grade: String(c.grade) })) : []))
            .catch(() => setClasses([]));
    }, [open]);

    // Only offer grades that have a class, so a learner always lands on a register.
    const grades = [...new Set(classes.map((c) => c.grade))].sort((a, b) => gradeOrder(a) - gradeOrder(b));
    useEffect(() => {
        if (!grade && grades.length) setGrade(grades[0]);
    }, [grade, grades]);

    const reset = () => {
        setFirstName(''); setLastName(''); setEmail(''); setIdNumber(''); setPhone('');
        setChildIds([]); setClassId(''); setPassword(generateFriendlyPassword()); setError('');
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError('');

        const finalPassword = password.trim();
        if (!finalPassword) {
            setError('Password is required');
            setLoading(false);
            return;
        }

        if (role === 'LEARNER') {
            const check = parseLearnerId(idNumber);
            if (!check.ok) {
                setError(check.error);
                setLoading(false);
                return;
            }
        }

        if (role === 'PARENT' && !email.trim() && !phoneLogin(phone)) {
            setError('Enter an email or a full cellphone number');
            setLoading(false);
            return;
        }

        if (role === 'LEARNER' && !classId) {
            setError('Choose a class. Create the class first if this grade has none.');
            setLoading(false);
            return;
        }

        try {
            const res = await fetch('/api/users', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    firstName,
                    lastName,
                    email: role === 'LEARNER' ? undefined : (email || undefined),
                    role,
                    idNumber: role === 'LEARNER' ? idNumber.trim() : undefined,
                    phone: role === 'PARENT' ? phone.trim() : undefined,
                    password: finalPassword,
                    grade: role === 'LEARNER' ? grade : undefined,
                    classId: role === 'LEARNER' ? classId : undefined,
                    learnerProfileIds: role === 'PARENT' ? childIds : undefined,
                    alsoTeaches: role === 'SCHOOL_ADMIN' ? alsoTeaches : undefined,
                }),
            });

            if (!res.ok) {
                const msg = await res.text();
                let display = msg;
                try {
                    const parsed = JSON.parse(msg);
                    if (parsed?.error) display = parsed.error;
                } catch {
                    /* plain-text error */
                }
                throw new Error(display || 'Failed to create user');
            }

            const data = await res.json();
            const label = ROLE_LABELS[role] ?? role;
            const children = learners.filter((l) => childIds.includes(l.profileId)).map((l) => l.name);
            setCreated([{
                who: `${label}: ${firstName.trim()} ${lastName.trim()}`,
                login: (role === 'LEARNER' ? data.idNumber : data.email ?? data.idNumber) ?? '',
                password: data.linkedExisting ? undefined : finalPassword,
                note: data.linkedExisting
                    ? data.message
                    : role === 'PARENT' && children.length
                      ? `Linked to ${children.join(', ')}`
                      : isLearnerNumber(data.idNumber)
                        ? 'This is their learner number. You can add an ID later with Edit.'
                        : undefined,
            }]);
            onSuccess();
        } catch (err: any) {
            setError(err?.message || 'Error creating user.');
        } finally {
            setLoading(false);
        }
    };

    if (created) {
        return (
            <CredentialsDialog
                open={open}
                title="Account created"
                items={created}
                onClose={() => { reset(); onClose(); }}
                onAddAnother={() => { reset(); setCreated(null); }}
            />
        );
    }

    return (
        <>
            <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
                <DialogTitle>Add a person</DialogTitle>
                <form onSubmit={handleSubmit}>
                    <DialogContent>
                        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

                        <Box display="flex" gap={2}>
                            <TextField
                                margin="dense"
                                label="First Name"
                                fullWidth
                                required
                                value={firstName}
                                onChange={(e) => setFirstName(e.target.value)}
                            />
                            <TextField
                                margin="dense"
                                label="Last Name"
                                fullWidth
                                required
                                value={lastName}
                                onChange={(e) => setLastName(e.target.value)}
                            />
                        </Box>

                        <FormControl fullWidth margin="dense" sx={{ mt: 2 }}>
                            <InputLabel>Role</InputLabel>
                            <Select value={role} label="Role" onChange={(e) => {
                                const next = e.target.value;
                                setRole(next);
                                if (next === 'LEARNER') setEmail('');
                                setError('');
                            }}>
                                <MenuItem value="TEACHER">Teacher</MenuItem>
                                <MenuItem value="HOD">Head of Department (HOD)</MenuItem>
                                <MenuItem value="LEARNER">Learner</MenuItem>
                                <MenuItem value="PARENT">Parent / Guardian</MenuItem>
                                <MenuItem value="SCHOOL_ADMIN">Admin</MenuItem>
                            </Select>
                        </FormControl>

                        {role === 'SCHOOL_ADMIN' && (
                            <Box sx={{ mt: 1 }}>
                                <Typography variant="body2" color="text.secondary">
                                    <label>
                                        <input
                                            type="checkbox"
                                            checked={alsoTeaches}
                                            onChange={(e) => setAlsoTeaches(e.target.checked)}
                                        />{' '}
                                        This admin also teaches classes
                                    </label>
                                </Typography>
                            </Box>
                        )}

                        {role !== 'LEARNER' && (
                            <TextField
                                margin="dense"
                                label="Email Address"
                                type="email"
                                fullWidth
                                required={role !== 'PARENT'}
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                helperText={role === 'PARENT' ? 'No email? Leave it empty and fill in the cellphone number.' : undefined}
                            />
                        )}
                        {role === 'PARENT' && (
                            <TextField
                                margin="dense"
                                label="Cellphone"
                                type="tel"
                                fullWidth
                                required={!email.trim()}
                                value={phone}
                                onChange={(e) => setPhone(e.target.value)}
                                helperText={email.trim() ? 'Optional.' : 'Without an email, the parent signs in with this number.'}
                            />
                        )}

                        {role === 'LEARNER' && (
                            <>
                                <TextField
                                    margin="dense"
                                    label="ID Number"
                                    fullWidth
                                    value={idNumber}
                                    onChange={(e) => setIdNumber(e.target.value)}
                                    helperText="SA ID or passport number. Learners sign in with it. Leave empty if there is none: they get a learner number."
                                />
                                {grades.length === 0 && (
                                    <Alert severity="warning" sx={{ mt: 1 }}>
                                        Create a class first (Classes). Every learner is placed in a class.
                                    </Alert>
                                )}
                                <FormControl fullWidth margin="dense">
                                    <InputLabel>Grade</InputLabel>
                                    <Select
                                        value={grade}
                                        label="Grade"
                                        onChange={(e) => {
                                            setGrade(e.target.value);
                                            setClassId('');
                                        }}
                                        required
                                    >
                                        {grades.map(g => <MenuItem key={g} value={g}>Grade {g}</MenuItem>)}
                                    </Select>
                                </FormControl>
                                <FormControl fullWidth margin="dense" required>
                                    <InputLabel>Class</InputLabel>
                                    <Select
                                        value={classId}
                                        label="Class"
                                        onChange={(e) => setClassId(e.target.value)}
                                    >
                                        {classes.filter((c) => c.grade === grade).map((c) => (
                                            <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>
                                        ))}
                                    </Select>
                                    <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, ml: 1 }}>
                                        The learner is placed in this class so teachers can mark the register.
                                    </Typography>
                                </FormControl>
                            </>
                        )}

                        {role === 'PARENT' && (
                            <LearnerMultiSelect
                                learners={learners}
                                loading={learnersLoading}
                                value={childIds}
                                onChange={setChildIds}
                                label="Their children (optional)"
                                helperText="Pick every child at this school. You can change this later from Users."
                            />
                        )}

                        <TextField
                            margin="dense"
                            label="First password"
                            fullWidth
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            helperText="Easy to read out. They choose their own at first sign-in."
                            InputProps={{
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton onClick={() => setPassword(generateFriendlyPassword())} edge="end" aria-label="Generate a new password">
                                            <RefreshIcon />
                                        </IconButton>
                                    </InputAdornment>
                                )
                            }}
                        />

                    </DialogContent>
                    <DialogActions sx={{ p: 3 }}>
                        <Button onClick={onClose} disabled={loading}>Cancel</Button>
                        <Button type="submit" variant="contained" disabled={loading}>
                            {loading ? 'Creating…' : 'Create'}
                        </Button>
                    </DialogActions>
                </form>
            </Dialog>
        </>
    );
}
