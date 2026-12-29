'use client';

import { useEffect, useState } from 'react';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    IconButton,
    InputAdornment,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
    Typography,
} from '@mui/material';
import { Refresh as RefreshIcon } from '@mui/icons-material';
import { isLearnerNumber, parseLearnerId, phoneLogin } from '@/lib/sign-in-id';
import { generateFriendlyPassword } from '@/lib/friendly-password';
import CredentialsDialog, { type Credential } from './_components/CredentialsDialog';

interface AddLearnerModalProps {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
    classInfo: { id: string; name: string; grade: string } | null;
}

type ParentMode = 'none' | 'existing' | 'new';
type ParentOption = { id: string; name: string; email: string; login: string; children: string[] };

function errorText(msg: string) {
    try {
        const parsed = JSON.parse(msg);
        if (parsed?.error) return parsed.error as string;
    } catch {
        /* plain text */
    }
    return msg;
}

export default function AddLearnerModal({ open, onClose, onSuccess, classInfo }: AddLearnerModalProps) {
    const [firstName, setFirstName] = useState('');
    const [lastName, setLastName] = useState('');
    const [idNumber, setIdNumber] = useState('');
    const [password, setPassword] = useState('');

    const [parentMode, setParentMode] = useState<ParentMode>('none');
    const [parents, setParents] = useState<ParentOption[]>([]);
    const [existingParent, setExistingParent] = useState<ParentOption | null>(null);
    const [parentFirst, setParentFirst] = useState('');
    const [parentLast, setParentLast] = useState('');
    const [parentLastTouched, setParentLastTouched] = useState(false);
    const [parentEmail, setParentEmail] = useState('');
    const [parentPhone, setParentPhone] = useState('');
    const [parentPassword, setParentPassword] = useState('');

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [created, setCreated] = useState<Credential[] | null>(null);

    const resetForm = () => {
        setFirstName('');
        setLastName('');
        setIdNumber('');
        setPassword(generateFriendlyPassword());
        setParentMode('none');
        setExistingParent(null);
        setParentFirst('');
        setParentLast('');
        setParentLastTouched(false);
        setParentEmail('');
        setParentPhone('');
        setParentPassword(generateFriendlyPassword());
        setError('');
    };

    useEffect(() => {
        if (!open) return;
        resetForm();
        setCreated(null);
        fetch('/api/users')
            .then((r) => r.json())
            .then((data) =>
                setParents(
                    Array.isArray(data)
                        ? data
                              .filter((u) => u.role === 'PARENT' && u.isActive)
                              .map((u) => ({
                                  id: u.id,
                                  name: `${u.firstName} ${u.lastName}`,
                                  email: u.email ?? '',
                                  login: u.email ?? u.idNumber ?? '',
                                  children: u.children ?? [],
                              }))
                        : [],
                ),
            )
            .catch(() => setParents([]));
    }, [open, classInfo?.id]);

    // A new parent usually shares the learner's surname: fill it in until the principal edits it.
    useEffect(() => {
        if (!parentLastTouched) setParentLast(lastName);
    }, [lastName, parentLastTouched]);

    const idCheck = parseLearnerId(idNumber);
    const idHelper = !idNumber.trim()
        ? 'SA ID or passport number. The learner signs in with it. Leave empty if there is none: they get a learner number.'
        : idCheck.ok
          ? 'The learner signs in with this number.'
          : idCheck.error;

    const emailMatchesParent = parentMode === 'new'
        ? parents.find((p) => p.email && p.email.toLowerCase() === parentEmail.trim().toLowerCase())
        : undefined;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!classInfo) return;
        setError('');

        if (!idCheck.ok) {
            setError(idCheck.error);
            return;
        }
        if (parentMode === 'new' && !parentEmail.trim() && !phoneLogin(parentPhone)) {
            setError('Enter an email or a full cellphone number for the parent');
            return;
        }
        if (parentMode === 'existing' && !existingParent) {
            setError('Choose the parent, or pick "No parent yet"');
            return;
        }

        const parent =
            parentMode === 'existing' && existingParent
                ? { userId: existingParent.id }
                : parentMode === 'new'
                  ? emailMatchesParent
                      ? { userId: emailMatchesParent.id }
                      : { firstName: parentFirst.trim(), lastName: parentLast.trim(), email: parentEmail.trim(), phone: parentPhone.trim(), password: parentPassword }
                  : undefined;

        setLoading(true);
        try {
            const res = await fetch('/api/users', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    firstName: firstName.trim(),
                    lastName: lastName.trim(),
                    role: 'LEARNER',
                    idNumber: idNumber.trim(),
                    password,
                    grade: classInfo.grade,
                    classId: classInfo.id,
                    parent,
                }),
            });
            if (!res.ok) throw new Error(errorText(await res.text()) || 'Could not add the learner');
            const data = await res.json();

            const items: Credential[] = [
                { who: `Learner: ${firstName.trim()} ${lastName.trim()} (${classInfo.name})`, login: data.idNumber, password, note: isLearnerNumber(data.idNumber) ? 'This is their learner number. You can add an ID later under People & accounts.' : undefined },
            ];
            if (data.parent) {
                items.push(
                    data.parent.created
                        ? { who: `Parent: ${data.parent.name}`, login: data.parent.login, password: parentPassword }
                        : {
                              who: `Parent: ${data.parent.name}`,
                              login: data.parent.login,
                              note: 'Existing account: this child now also shows when they sign in.',
                          },
                );
            }
            setCreated(items);
            onSuccess();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not add the learner');
        } finally {
            setLoading(false);
        }
    };

    const regenerate = (setter: (v: string) => void) => (
        <InputAdornment position="end">
            <Tooltip title="New password">
                <IconButton onClick={() => setter(generateFriendlyPassword())} edge="end" aria-label="Generate a new password">
                    <RefreshIcon />
                </IconButton>
            </Tooltip>
        </InputAdornment>
    );

    if (created) {
        return (
            <CredentialsDialog
                open={open}
                title="Learner added"
                items={created}
                onClose={onClose}
                onAddAnother={() => {
                    resetForm();
                    setCreated(null);
                }}
            />
        );
    }

    return (
        <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
            <DialogTitle>Add learner to {classInfo?.name ?? 'class'}</DialogTitle>
            <form onSubmit={handleSubmit}>
                <DialogContent>
                    {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

                    <Typography variant="subtitle2" color="text.secondary">Learner · Grade {classInfo?.grade}</Typography>
                    <Box display="flex" gap={2}>
                        <TextField autoFocus margin="dense" label="First name" fullWidth required value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                        <TextField margin="dense" label="Last name" fullWidth required value={lastName} onChange={(e) => setLastName(e.target.value)} />
                    </Box>
                    <TextField
                        margin="dense"
                        label="ID number"
                        fullWidth
                        value={idNumber}
                        onChange={(e) => setIdNumber(e.target.value)}
                        error={!idCheck.ok}
                        helperText={idHelper}
                    />
                    <TextField
                        margin="dense"
                        label="First password"
                        fullWidth
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        helperText="Easy to read out. They choose their own at first sign-in."
                        InputProps={{ endAdornment: regenerate(setPassword) }}
                    />

                    <Divider sx={{ my: 2 }} />

                    <Typography variant="subtitle2" color="text.secondary" gutterBottom>Parent or guardian</Typography>
                    <ToggleButtonGroup
                        exclusive
                        size="small"
                        value={parentMode}
                        onChange={(_e, v: ParentMode | null) => v && setParentMode(v)}
                        sx={{ mb: 1 }}
                    >
                        <ToggleButton value="none">Not now</ToggleButton>
                        <ToggleButton value="existing" disabled={parents.length === 0}>Already at the school</ToggleButton>
                        <ToggleButton value="new">New parent</ToggleButton>
                    </ToggleButtonGroup>

                    {parentMode === 'none' && (
                        <Typography variant="body2" color="text.secondary">
                            You can link a parent later from Users.
                        </Typography>
                    )}

                    {parentMode === 'existing' && (
                        <Autocomplete
                            options={parents}
                            value={existingParent}
                            onChange={(_e, v) => setExistingParent(v)}
                            getOptionLabel={(p) => `${p.name} (${p.login})`}
                            isOptionEqualToValue={(a, b) => a.id === b.id}
                            renderOption={(props, p) => {
                                const { key, ...rest } = props as typeof props & { key: string };
                                return (
                                    <li key={key} {...rest}>
                                        <Box>
                                            <Typography variant="body2">{p.name}</Typography>
                                            <Typography variant="caption" color="text.secondary">
                                                {p.login}{p.children.length ? ` · parent of ${p.children.join(', ')}` : ''}
                                            </Typography>
                                        </Box>
                                    </li>
                                );
                            }}
                            renderInput={(params) => (
                                <TextField {...params} margin="dense" label="Parent" placeholder="Type a name or email" helperText="For brothers and sisters: the parent sees every linked child." />
                            )}
                        />
                    )}

                    {parentMode === 'new' && (
                        <>
                            <Box display="flex" gap={2}>
                                <TextField margin="dense" label="Parent first name" fullWidth required value={parentFirst} onChange={(e) => setParentFirst(e.target.value)} />
                                <TextField
                                    margin="dense"
                                    label="Parent last name"
                                    fullWidth
                                    required
                                    value={parentLast}
                                    onChange={(e) => {
                                        setParentLastTouched(true);
                                        setParentLast(e.target.value);
                                    }}
                                />
                            </Box>
                            <TextField
                                margin="dense"
                                label="Parent email"
                                type="email"
                                fullWidth
                                value={parentEmail}
                                onChange={(e) => setParentEmail(e.target.value)}
                                helperText={
                                    emailMatchesParent
                                        ? `${emailMatchesParent.name} already has this email. They will be linked to this child instead.`
                                        : 'The parent signs in with this email. No email? Leave it empty.'
                                }
                            />
                            {!emailMatchesParent && (
                                <TextField
                                    margin="dense"
                                    label="Parent cellphone"
                                    type="tel"
                                    fullWidth
                                    required={!parentEmail.trim()}
                                    value={parentPhone}
                                    onChange={(e) => setParentPhone(e.target.value)}
                                    helperText={parentEmail.trim() ? 'Optional.' : 'Without an email, the parent signs in with this number.'}
                                />
                            )}
                            {!emailMatchesParent && (
                                <TextField
                                    margin="dense"
                                    label="Parent first password"
                                    fullWidth
                                    required
                                    value={parentPassword}
                                    onChange={(e) => setParentPassword(e.target.value)}
                                    InputProps={{ endAdornment: regenerate(setParentPassword) }}
                                />
                            )}
                        </>
                    )}
                </DialogContent>
                <DialogActions sx={{ p: 3 }}>
                    <Button onClick={onClose} disabled={loading}>Cancel</Button>
                    <Button type="submit" variant="contained" disabled={loading || !classInfo}>
                        {loading ? 'Adding…' : parentMode === 'none' ? 'Add learner' : 'Add learner and parent'}
                    </Button>
                </DialogActions>
            </form>
        </Dialog>
    );
}
