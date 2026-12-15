'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
    Box,
    Container,
    Button,
    Chip,
    IconButton,
    Tooltip,
    Dialog,
    DialogTitle,
    DialogContent,
    DialogContentText,
    DialogActions,
    Alert,
    ToggleButton,
    ToggleButtonGroup,
} from '@mui/material';
import {
    Add as AddIcon,
    Edit as EditIcon,
    Delete as DeleteIcon,
    Visibility,
    VisibilityOff,
    TableChart,
} from '@mui/icons-material';
import { DataGrid, GridColDef } from '@mui/x-data-grid';
import { useRouter, useParams } from 'next/navigation';
import AddAssessmentModal, { type AssessmentFormValue } from './AddAssessmentModal';
import SubjectHub from '@/app/components/SubjectHub';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import ContentPanel from '@/app/components/ui/ContentPanel';
import { useSchoolTermDefault } from '@/app/components/useSchoolTerm';

import { formatDate } from '@/lib/format';
interface AssessmentData extends AssessmentFormValue {
    term: number;
    year: number;
    released: boolean;
    _count?: { grades: number; submissions: number };
}

const currentTerm = () => {
    const m = new Date().getMonth() + 1;
    return m <= 3 ? 1 : m <= 6 ? 2 : m <= 9 ? 3 : 4;
};

export default function SubjectDetail() {
    const router = useRouter();
    const params = useParams();
    const subjectId = params.id as string;

    const [assessments, setAssessments] = useState<AssessmentData[]>([]);
    const [loading, setLoading] = useState(true);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editing, setEditing] = useState<AssessmentData | null>(null);
    const [deleting, setDeleting] = useState<AssessmentData | null>(null);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [termFilter, setTermFilter] = useState<number | 'all'>(currentTerm());
    const year = new Date().getFullYear();
    const markTermChosen = useSchoolTermDefault<number | 'all'>(setTermFilter, (t) => t);

    const fetchAssessments = useCallback(() => {
        Promise.resolve().then(() => setLoading(true));
        fetch(`/api/assessments?subjectId=${subjectId}`)
            .then((res) => (res.ok ? res.json() : []))
            .then((data) => setAssessments(Array.isArray(data) ? data : []))
            .catch(console.error)
            .finally(() => setLoading(false));
    }, [subjectId]);

    useEffect(() => {
        if (subjectId) {
            fetchAssessments();
        }
    }, [subjectId, fetchAssessments]);

    const shown = useMemo(
        () =>
            assessments.filter((a) =>
                termFilter === 'all' ? a.year === year : a.year === year && a.term === termFilter
            ),
        [assessments, termFilter, year]
    );

    const toggleRelease = async (a: AssessmentData) => {
        setBusy(true);
        setMessage(null);
        try {
            const res = await fetch(`/api/assessments/${a.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ released: !a.released }),
            });
            if (!res.ok) throw new Error(await res.text());
            setMessage({
                type: 'success',
                text: a.released
                    ? `Marks for "${a.title}" are now hidden from learners and parents.`
                    : `Marks for "${a.title}" are released to learners and parents.`,
            });
            fetchAssessments();
        } catch (err) {
            setMessage({ type: 'error', text: err instanceof Error && err.message ? err.message : 'Could not change it.' });
        } finally {
            setBusy(false);
        }
    };

    const confirmDelete = async () => {
        if (!deleting) return;
        setBusy(true);
        setMessage(null);
        try {
            const res = await fetch(`/api/assessments/${deleting.id}`, { method: 'DELETE' });
            if (!res.ok) throw new Error(await res.text());
            setMessage({ type: 'success', text: `"${deleting.title}" was deleted.` });
            setDeleting(null);
            fetchAssessments();
        } catch (err) {
            setMessage({ type: 'error', text: err instanceof Error && err.message ? err.message : 'Could not delete it.' });
        } finally {
            setBusy(false);
        }
    };

    const columns: GridColDef<AssessmentData>[] = [
        { field: 'title', headerName: 'Title', flex: 1, minWidth: 160 },
        {
            field: 'type',
            headerName: 'Type',
            width: 120,
            renderCell: (p) => <Chip label={p.value} size="small" variant="outlined" />,
        },
        {
            field: 'date',
            headerName: 'Date',
            width: 110,
            valueFormatter: (value) => formatDate(value as string),
        },
        { field: 'term', headerName: 'Term', width: 70 },
        { field: 'totalMarks', headerName: 'Out of', width: 80 },
        { field: 'weight', headerName: 'Weight', width: 80 },
        {
            field: 'marked',
            headerName: 'Marked',
            width: 90,
            valueGetter: (_v, row) => row._count?.grades ?? 0,
        },
        {
            field: 'released',
            headerName: 'Learners see',
            width: 120,
            renderCell: (p) =>
                p.row.released ? (
                    <Chip size="small" color="success" label="Released" />
                ) : (
                    <Chip size="small" color="warning" label="Hidden" />
                ),
        },
        {
            field: 'actions',
            headerName: '',
            width: 230,
            sortable: false,
            renderCell: (p) => (
                <Box display="flex" alignItems="center" gap={0.5}>
                    <Button
                        variant="contained"
                        size="small"
                        onClick={() => router.push(`/dashboard/teacher/subject/${subjectId}/assessment/${p.row.id}`)}
                    >
                        Mark
                    </Button>
                    <Tooltip title="Edit">
                        <IconButton size="small" aria-label="Edit assessment" onClick={() => { setEditing(p.row); setIsModalOpen(true); }}>
                            <EditIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                    <Tooltip title={p.row.released ? 'Hide marks from learners and parents' : 'Release marks to learners and parents'}>
                        <span>
                            <IconButton size="small" disabled={busy} aria-label={p.row.released ? 'Hide marks from learners' : 'Release marks to learners'} onClick={() => toggleRelease(p.row)}>
                                {p.row.released ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                            </IconButton>
                        </span>
                    </Tooltip>
                    <Tooltip title="Delete">
                        <IconButton size="small" color="error" aria-label="Delete assessment" onClick={() => setDeleting(p.row)}>
                            <DeleteIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                </Box>
            ),
        },
    ];

    return (
        <PageTransition>
            <Container maxWidth="xl">
                <PageHeader
                    title="Subject management"
                    subtitle="Create assessments, enter marks and release them to learners and parents."
                    breadcrumbs={[
                        { label: 'My Classroom', href: '/dashboard/teacher' },
                        { label: 'Subject' },
                    ]}
                    actions={
                        <Box display="flex" gap={1}>
                            <Button
                                variant="outlined"
                                startIcon={<TableChart />}
                                onClick={() => router.push(`/dashboard/teacher/gradebook/${subjectId}`)}
                            >
                                Gradebook
                            </Button>
                            <Button
                                variant="contained"
                                startIcon={<AddIcon />}
                                onClick={() => { setEditing(null); setIsModalOpen(true); }}
                            >
                                Create assessment
                            </Button>
                        </Box>
                    }
                />

                <Box mb={4}>
                    <SubjectHub subjectId={subjectId} role="TEACHER" />
                </Box>

                {message && (
                    <Alert severity={message.type} sx={{ mb: 2 }} onClose={() => setMessage(null)}>
                        {message.text}
                    </Alert>
                )}

                <ContentPanel
                    title={`Assessments ${year}`}
                    actions={
                        <ToggleButtonGroup
                            size="small"
                            exclusive
                            value={termFilter}
                            onChange={(_, v) => { if (v !== null) { markTermChosen(); setTermFilter(v); } }}
                        >
                            {[1, 2, 3, 4].map((t) => (
                                <ToggleButton key={t} value={t}>Term {t}</ToggleButton>
                            ))}
                            <ToggleButton value="all">Year</ToggleButton>
                        </ToggleButtonGroup>
                    }
                    noPadding
                >
                    <Box sx={{ height: 500, width: '100%' }}>
                        <DataGrid
                            rows={shown}
                            columns={columns}
                            loading={loading}
                            disableRowSelectionOnClick
                            localeText={{ noRowsLabel: 'No assessments in this term yet' }}
                        />
                    </Box>
                </ContentPanel>

                <AddAssessmentModal
                    open={isModalOpen}
                    onClose={() => { setIsModalOpen(false); setEditing(null); }}
                    onSuccess={fetchAssessments}
                    subjectId={subjectId}
                    assessment={editing}
                />

                <Dialog open={!!deleting} onClose={() => !busy && setDeleting(null)}>
                    <DialogTitle>Delete &ldquo;{deleting?.title}&rdquo;?</DialogTitle>
                    <DialogContent>
                        <DialogContentText>
                            This also deletes {deleting?._count?.grades ?? 0} mark(s)
                            {deleting?._count?.submissions ? ` and ${deleting._count.submissions} hand-in(s)` : ''}.
                            This cannot be undone.
                        </DialogContentText>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setDeleting(null)} disabled={busy}>Cancel</Button>
                        <Button color="error" variant="contained" onClick={confirmDelete} disabled={busy}>
                            Delete
                        </Button>
                    </DialogActions>
                </Dialog>
            </Container>
        </PageTransition>
    );
}
