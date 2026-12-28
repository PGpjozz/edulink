'use client';

import { useState, useEffect } from 'react';
import {
    Box,
    Paper,
    Typography,
    Grid,
    Button,
    List,
    ListItem,
    ListItemText,
    ListItemIcon,
    Divider,
    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    TextField,
    Chip,
    IconButton,
    CircularProgress,
    Alert
} from '@mui/material';

import FileOrLinkInput, { useUploadsEnabled } from './FileOrLinkInput';
import TeacherDocumentDialog from './TeacherDocumentDialog';
import { useFeedback } from './ui/Feedback';

const HAND_IN_TYPES = ['ASSIGNMENT', 'PROJECT', 'PRACTICAL'];
import {
    CloudUpload,
    InsertDriveFile,
    Download,
    Delete,
    Lock,
    Assignment,
    CheckCircle,
    Error as ErrorIcon
} from '@mui/icons-material';

import { formatDate } from '@/lib/format';
interface SubjectHubProps {
    subjectId: string;
    role: string;
}

export default function SubjectHub({ subjectId, role }: SubjectHubProps) {
    const [resources, setResources] = useState<any[]>([]);
    const [assessments, setAssessments] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [uploadOpen, setUploadOpen] = useState(false);

    // New Resource State
    const [newTitle, setNewTitle] = useState('');
    const [newFileUrl, setNewFileUrl] = useState('');
    const [uploading, setUploading] = useState(false);
    const [teacherUploadOpen, setTeacherUploadOpen] = useState(false);
    const uploadsEnabled = useUploadsEnabled();
    const { toast, confirm } = useFeedback();
    const canUpload = role === 'TEACHER' || role === 'PRINCIPAL';

    const fetchData = async () => {
        setLoading(true);
        try {
            const [resRes, assessRes] = await Promise.all([
                fetch(`/api/subjects/${subjectId}/resources`),
                fetch(`/api/assessments?subjectId=${subjectId}`)
            ]);
            const resData = resRes.ok ? await resRes.json() : [];
            setResources(Array.isArray(resData) ? resData : []);
            const allAssess = assessRes.ok ? await assessRes.json() : [];
            setAssessments(Array.isArray(allAssess) ? allAssess : []);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, [subjectId]);

    const handleUploadResource = async () => {
        if (!newTitle.trim() || !newFileUrl.trim()) return;
        setUploading(true);
        try {
            const res = await fetch(`/api/subjects/${subjectId}/resources`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    title: newTitle.trim(),
                    fileUrl: newFileUrl.trim(),
                    fileType: 'PDF'
                })
            });
            if (res.ok) {
                setUploadOpen(false);
                setNewTitle('');
                setNewFileUrl('');
                fetchData();
            }
        } catch (err) {
            console.error(err);
        } finally {
            setUploading(false);
        }
    };

    const handleDeleteResource = async (resource: { id: string; title: string }) => {
        const ok = await confirm({
            title: `Delete "${resource.title}"?`,
            message: 'The document is removed for everyone and links to it stop working. This cannot be undone.',
            confirmLabel: 'Delete',
            danger: true,
        });
        if (!ok) return;
        const res = await fetch(`/api/subjects/${subjectId}/resources?resourceId=${resource.id}`, { method: 'DELETE' });
        if (res.ok) fetchData();
        else toast((await res.text()) || 'Could not delete the document', { severity: 'error' });
    };

    // Submission State
    const [submittingAssessment, setSubmittingAssessment] = useState<any>(null);
    const [submissionFile, setSubmissionFile] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState('');

    const handleSubmitWork = async () => {
        if (!submittingAssessment || !submissionFile) return;
        setIsSubmitting(true);
        setSubmitError('');
        try {
            const res = await fetch(`/api/assessments/${submittingAssessment.id}/submissions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fileUrl: submissionFile })
            });
            if (res.ok) {
                setSubmittingAssessment(null);
                setSubmissionFile('');
                fetchData();
            } else {
                setSubmitError((await res.text()) || 'Your work was not handed in. Try again.');
            }
        } catch (err) {
            console.error(err);
            setSubmitError('Your work was not handed in. Try again.');
        } finally {
            setIsSubmitting(false);
        }
    };

    // Upcoming tasks and anything from the last 60 days, soonest first.
    const cutoff = Date.now() - 60 * 24 * 60 * 60 * 1000;
    const visibleTasks = assessments
        .filter((a: any) => new Date(a.date).getTime() >= cutoff)
        .sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime());

    if (loading) return <CircularProgress />;

    return (
        <Box>
            <Grid container spacing={4}>
                {/* Resources Section */}
                <Grid size={{ xs: 12, md: 6 }}>
                    <Paper sx={{ p: 3, borderRadius: 2, height: '100%' }}>
                        <Box display="flex" justifyContent="space-between" alignItems="center" mb={2}>
                            <Typography variant="h6" fontWeight="bold">Learning Resources</Typography>
                            {canUpload && (
                                <Box display="flex" gap={1} flexWrap="wrap" justifyContent="flex-end">
                                    {uploadsEnabled && (
                                        <Button size="small" startIcon={<Lock />} variant="outlined" onClick={() => setTeacherUploadOpen(true)}>
                                            Teachers only
                                        </Button>
                                    )}
                                    <Button size="small" startIcon={<CloudUpload />} variant="contained" onClick={() => setUploadOpen(true)}>
                                        Share with learners
                                    </Button>
                                </Box>
                            )}
                        </Box>
                        <Divider sx={{ mb: 2 }} />
                        <List>
                            {resources.map((res: any) => (
                                <ListItem
                                    key={res.id}
                                    secondaryAction={
                                        <>
                                        {canUpload && (
                                            <IconButton aria-label={`Delete ${res.title}`} onClick={() => handleDeleteResource(res)}>
                                                <Delete />
                                            </IconButton>
                                        )}
                                        <IconButton edge="end" component="a" href={res.fileUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open ${res.title ?? "resource"}`}>
                                            <Download />
                                        </IconButton>
                                        </>
                                    }
                                >
                                    <ListItemIcon>{res.staffOnly ? <Lock /> : <InsertDriveFile />}</ListItemIcon>
                                    <ListItemText
                                        primary={res.title}
                                        secondary={`${formatDate(res.createdAt)}${res.staffOnly ? ' · Teachers only' : ''}`}
                                        sx={{ pr: canUpload ? 5 : 0 }}
                                    />
                                </ListItem>
                            ))}
                            {resources.length === 0 && (
                                <Typography variant="body2" color="text.secondary" textAlign="center" py={4}>
                                    No resources uploaded yet.
                                </Typography>
                            )}
                        </List>
                    </Paper>
                </Grid>

                {/* Submissions/Assessments Section */}
                <Grid size={{ xs: 12, md: 6 }}>
                    <Paper sx={{ p: 3, borderRadius: 2, height: '100%' }}>
                        <Typography variant="h6" fontWeight="bold" gutterBottom>Active Tasks</Typography>
                        <Divider sx={{ mb: 2 }} />
                        <List>
                            {visibleTasks.map((assess: any) => {
                                const handIn = HAND_IN_TYPES.includes(assess.type);
                                const mine = assess.mySubmission;
                                const marked = mine && mine.grade != null;
                                return (
                                    <ListItem key={assess.id}>
                                        <ListItemIcon><Assignment /></ListItemIcon>
                                        <ListItemText
                                            primary={assess.title}
                                            secondary={
                                                <>
                                                    {`${assess.type} · ${handIn ? 'Due' : 'Date'}: ${formatDate(assess.date)} · out of ${assess.totalMarks}`}
                                                    {marked && (
                                                        <Typography component="span" display="block" variant="body2" color="success.main">
                                                            Marked: {mine.grade}/{assess.totalMarks}
                                                            {mine.feedback ? ` · "${mine.feedback}"` : ''}
                                                        </Typography>
                                                    )}
                                                </>
                                            }
                                        />
                                        {role === 'LEARNER' && handIn ? (
                                            mine ? (
                                                marked ? (
                                                    <Chip size="small" color="success" icon={<CheckCircle />} label="Marked" />
                                                ) : (
                                                    <Button size="small" onClick={() => { setSubmissionFile(mine.fileUrl); setSubmittingAssessment(assess); }}>
                                                        Handed in · change
                                                    </Button>
                                                )
                                            ) : (
                                                <Button
                                                    variant="outlined"
                                                    size="small"
                                                    onClick={() => { setSubmissionFile(''); setSubmittingAssessment(assess); }}
                                                >
                                                    Hand in work
                                                </Button>
                                            )
                                        ) : null}
                                        {role !== 'LEARNER' && handIn ? (
                                            <Chip size="small" variant="outlined" label={`${assess._count?.submissions ?? 0} handed in`} />
                                        ) : null}
                                    </ListItem>
                                );
                            })}
                            {visibleTasks.length === 0 && (
                                <Typography variant="body2" color="text.secondary" textAlign="center" py={4}>
                                    No assessments scheduled.
                                </Typography>
                            )}
                        </List>
                    </Paper>
                </Grid>
            </Grid>

            {teacherUploadOpen && (
                <TeacherDocumentDialog
                    subjectId={subjectId}
                    onClose={() => setTeacherUploadOpen(false)}
                    onSaved={() => { setTeacherUploadOpen(false); fetchData(); }}
                />
            )}

            {/* Upload Dialog */}
            <Dialog open={uploadOpen} onClose={() => setUploadOpen(false)} fullWidth maxWidth="xs">
                <DialogTitle>Share with learners</DialogTitle>
                <DialogContent>
                    <Box mt={2} display="flex" flexDirection="column" gap={2}>
                        <TextField
                            label="Resource Title"
                            fullWidth
                            value={newTitle}
                            onChange={(e) => setNewTitle(e.target.value)}
                        />
                        <FileOrLinkInput
                            kind="resource"
                            value={newFileUrl}
                            onChange={setNewFileUrl}
                            onFileName={(name) => !newTitle && setNewTitle(name.replace(/\.[^.]+$/, ''))}
                        />
                    </Box>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setUploadOpen(false)}>Cancel</Button>
                    <Button
                        variant="contained"
                        onClick={handleUploadResource}
                        disabled={uploading || !newTitle.trim() || !newFileUrl.trim()}
                    >
                        {uploading ? 'Uploading...' : 'Upload'}
                    </Button>
                </DialogActions>
            </Dialog>

            {/* Submission Dialog */}
            <Dialog open={!!submittingAssessment} onClose={() => setSubmittingAssessment(null)} fullWidth maxWidth="xs">
                <DialogTitle>Hand in: {submittingAssessment?.title}</DialogTitle>
                <DialogContent>
                    <Box mt={2} display="flex" flexDirection="column" gap={2}>
                        {submitError && <Alert severity="error">{submitError}</Alert>}
                        <FileOrLinkInput
                            kind="handin"
                            value={submissionFile}
                            onChange={setSubmissionFile}
                            label="Link to your work"
                        />
                    </Box>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setSubmittingAssessment(null)}>Cancel</Button>
                    <Button
                        variant="contained"
                        onClick={handleSubmitWork}
                        disabled={isSubmitting || !submissionFile}
                    >
                        {isSubmitting ? 'Handing in...' : 'Hand in'}
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
