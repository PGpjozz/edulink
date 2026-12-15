'use client';

import { useState, useEffect, useCallback } from 'react';
import {
    Box,
    Container,
    Typography,
    Paper,
    Table,
    TableHead,
    TableRow,
    TableCell,
    TableBody,
    Button,
    TextField,
    LinearProgress,
    Alert,
    IconButton,
    Chip,
    Stack,
} from '@mui/material';
import { ArrowBack, CheckCircle, PersonAdd } from '@mui/icons-material';
import { useParams, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { canManageUsers } from '@/lib/permissions';
import AddLearnerModal from '@/app/dashboard/principal/AddLearnerModal';
import { motion, AnimatePresence } from 'framer-motion';
import PageHeader from '@/app/components/ui/PageHeader';
import ExcelDownloadButton, { AttendanceRegisterButton } from '@/app/components/ExcelDownloadButton';
import PageTransition from '@/app/components/ui/PageTransition';
import ContentPanel from '@/app/components/ui/ContentPanel';
import LoadingSkeleton from '@/app/components/ui/LoadingSkeleton';

const STATUS_OPTIONS = [
    { value: 'PRESENT', label: 'Present', color: 'success' as const },
    { value: 'LATE', label: 'Late', color: 'warning' as const },
    { value: 'ABSENT', label: 'Absent', color: 'error' as const },
];

export default function AttendancePage() {
    const { id: classId } = useParams();
    const router = useRouter();
    const { data: session } = useSession();
    const mayAddLearners = canManageUsers({
        role: session?.user?.primaryRole ?? session?.user?.role ?? '',
        permissions: session?.user?.permissions ?? [],
    });
    const [classInfo, setClassInfo] = useState<{ id: string; name: string; grade: string } | null>(null);
    const [addLearnerOpen, setAddLearnerOpen] = useState(false);

    const [date, setDate] = useState(() => {
        const now = new Date();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        return `${now.getFullYear()}-${month}-${day}`;
    });
    type ClassLearner = { id: string; firstName: string; lastName: string; idNumber?: string };
    const [learners, setLearners] = useState<ClassLearner[]>([]);
    const [attendance, setAttendance] = useState<Record<string, string>>({});
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [success, setSuccess] = useState(false);
    const [error, setError] = useState('');
    const [recentTap, setRecentTap] = useState<string | null>(null);

    const fetchLearnersAndAttendance = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const learnersRes = await fetch(`/api/classes/${classId}/learners`);
            if (!learnersRes.ok) throw new Error('Could not load this class. Ask the principal to assign you to it.');
            const classLearners: ClassLearner[] = await learnersRes.json();
            if (!Array.isArray(classLearners)) throw new Error('Could not load learners');

            const attRes = await fetch(`/api/attendance?classId=${classId}&date=${date}`);
            const existingAtt: { learnerId: string; status: string }[] = attRes.ok ? await attRes.json() : [];

            const attMap: Record<string, string> = {};
            classLearners.forEach((l) => {
                const found = existingAtt.find((a) => a.learnerId === l.id);
                attMap[l.id] = found ? found.status : 'PRESENT';
            });

            setLearners(classLearners);
            setAttendance(attMap);
        } catch (err) {
            setLearners([]);
            setError(err instanceof Error ? err.message : 'Could not load the register');
        } finally {
            setLoading(false);
        }
    }, [classId, date]);

    useEffect(() => {
        fetchLearnersAndAttendance();
    }, [fetchLearnersAndAttendance]);

    useEffect(() => {
        if (!mayAddLearners || !classId) return;
        fetch('/api/classes')
            .then((res) => res.json())
            .then((data) => {
                const match = Array.isArray(data) ? data.find((row: { id: string }) => row.id === classId) : null;
                if (match) setClassInfo({ id: match.id, name: match.name, grade: String(match.grade) });
            })
            .catch(() => setClassInfo(null));
    }, [mayAddLearners, classId]);

    const setStatus = (learnerId: string, status: string) => {
        setAttendance({ ...attendance, [learnerId]: status });
        setRecentTap(learnerId);
        setTimeout(() => setRecentTap(null), 300);
    };

    const handleSave = async () => {
        setSaving(true);
        setSuccess(false);
        setError('');
        try {
            const records = learners.map((l) => ({
                learnerId: l.id,
                status: attendance[l.id],
                reason: '',
            }));

            const res = await fetch('/api/attendance', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ classId, date, records }),
            });

            if (!res.ok) {
                setError(res.status === 403
                    ? 'You are not assigned to this class, so the register was not saved.'
                    : 'The register was not saved. Try again.');
                return;
            }

            setSuccess(true);
            setTimeout(() => setSuccess(false), 3000);
        } catch {
            setError('The register was not saved. Try again.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <PageTransition>
            <Container maxWidth="lg">
                <PageHeader
                    title="Class attendance"
                    subtitle="Mark each learner present, late, or absent."
                    breadcrumbs={[
                        { label: 'My Classroom', href: '/dashboard/teacher' },
                        { label: 'Attendance' },
                    ]}
                    actions={
                        <Stack direction="row" spacing={1} alignItems="center">
                            <ExcelDownloadButton query={{ type: 'class-list', classId: String(classId) }} label="Class list" />
                            <AttendanceRegisterButton classId={String(classId)} label="Monthly register" variant="outlined" />
                            <IconButton onClick={() => router.back()} aria-label="Back">
                                <ArrowBack />
                            </IconButton>
                        </Stack>
                    }
                />

                <ContentPanel
                    title="Register"
                    actions={
                        <Stack direction="row" spacing={1} flexWrap="wrap">
                            <TextField
                                label="Date"
                                type="date"
                                size="small"
                                value={date}
                                onChange={(e) => setDate(e.target.value)}
                                InputLabelProps={{ shrink: true }}
                            />
                            <Button
                                variant="outlined"
                                onClick={() => {
                                    const all: Record<string, string> = {};
                                    learners.forEach((l) => { all[l.id] = 'PRESENT'; });
                                    setAttendance(all);
                                }}
                            >
                                All present
                            </Button>
                            {mayAddLearners && classInfo && (
                                <Button variant="outlined" startIcon={<PersonAdd />} onClick={() => setAddLearnerOpen(true)}>
                                    Add learner
                                </Button>
                            )}
                            <Button variant="contained" onClick={handleSave} disabled={saving} component={motion.button} whileTap={{ scale: 0.97 }}>
                                {saving ? 'Saving…' : 'Save'}
                            </Button>
                        </Stack>
                    }
                >
                    <AnimatePresence>
                        {error && (
                            <Alert severity="error" sx={{ mb: 2 }}>
                                {error}
                            </Alert>
                        )}
                        {success && (
                            <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                                <Alert severity="success" icon={<CheckCircle />} sx={{ mb: 2 }}>
                                    Attendance saved successfully.
                                </Alert>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {loading ? (
                        <LoadingSkeleton variant="table" count={6} />
                    ) : (
                        <Table>
                            <TableHead>
                                <TableRow>
                                    <TableCell>Learner</TableCell>
                                    <TableCell>Status</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {learners.map((learner) => (
                                    <TableRow
                                        key={learner.id}
                                        sx={{
                                            bgcolor: recentTap === learner.id ? 'action.selected' : undefined,
                                            transition: 'background-color 0.25s',
                                        }}
                                    >
                                        <TableCell>
                                            <Typography variant="subtitle1" fontWeight="bold">
                                                {learner.firstName} {learner.lastName}
                                            </Typography>
                                            {learner.idNumber && (
                                                <Typography variant="caption" color="text.secondary">{learner.idNumber}</Typography>
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            <Stack direction="row" spacing={1} flexWrap="wrap">
                                                {STATUS_OPTIONS.map((opt) => (
                                                    <Chip
                                                        key={opt.value}
                                                        label={opt.label}
                                                        color={attendance[learner.id] === opt.value ? opt.color : 'default'}
                                                        variant={attendance[learner.id] === opt.value ? 'filled' : 'outlined'}
                                                        onClick={() => setStatus(learner.id, opt.value)}
                                                        sx={{
                                                            minHeight: 40,
                                                            minWidth: 80,
                                                            fontWeight: 600,
                                                            cursor: 'pointer',
                                                            transition: 'transform 0.12s ease',
                                                            '&:active': { transform: 'scale(0.94)' },
                                                        }}
                                                    />
                                                ))}
                                            </Stack>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </ContentPanel>
            </Container>
            <AddLearnerModal
                open={addLearnerOpen}
                onClose={() => setAddLearnerOpen(false)}
                classInfo={classInfo}
                onSuccess={() => { fetchLearnersAndAttendance(); }}
            />
        </PageTransition>
    );
}
