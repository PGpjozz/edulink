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

const HAND_IN_TYPES = ['ASSIGNMENT', 'PROJECT', 'PRACTICAL'];
import {
    CloudUpload,
    InsertDriveFile,
    Download,
    Delete,
    Assignment,
    CheckCircle,
    Error as ErrorIcon
} from '@mui/icons-material';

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
                            {(role === 'TEACHER' || role === 'PRINCIPAL') && (
                                <Button
                                    size="small"
                                    startIcon={<CloudUpload />}
                                    variant="contained"
                                    onClick={() => setUploadOpen(true)}
                                >
                                    Upload
                                </Button>
                            )}
                        </Box>
                        <Divider sx={{ mb: 2 }} />
                        <List>
                            {resources.map((res: any) => (
                                <ListItem
                                    key={res.id}
                                    secondaryAction={
                                        <IconButton edge="end" component="a" href={res.fileUrl} target="_blank">
                                            <Download />
                                        </IconButton>
                                    }
                                >
                                    <ListItemIcon><InsertDriveFile /></ListItemIcon>
                                    <ListItemText
                                        primary={res.title}
                                        secondary={new Date(res.createdAt).toLocaleDateString()}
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
                                                    {`${assess.type} · ${handIn ? 'Due' : 'Date'}: ${new Date(assess.date).toLocaleDateString()} · out of ${assess.totalMarks}`}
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

            {/* Upload Dialog */}
            <Dialog open={uploadOpen} onClose={() => setUploadOpen(false)} fullWidth maxWidth="xs">
                <DialogTitle>Share Resource</DialogTitle>
                <DialogContent>
                    <Box mt={2} display="flex" flexDirection="column" gap={2}>
                        <TextField
                            label="Resource Title"
                            fullWidth
                            value={newTitle}
                            onChange={(e) => setNewTitle(e.target.value)}
                        />
                        <TextField
                            label="Link to the file"
                            placeholder="https://..."
                            fullWidth
                            value={newFileUrl}
                            onChange={(e) => setNewFileUrl(e.target.value)}
                            helperText="Paste a Google Drive or OneDrive link. File upload from this device is not available yet."
                        />
                    </Box>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setUploadOpen(false)}>Cancel</Button>
                    <Button
                        variant="contained"
                        onClick={handleUploadResource}
                        disabled={uploading || !newTitle}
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
                        <TextField
                            label="Link to your work"
                            fullWidth
                            value={submissionFile}
                            onChange={(e) => setSubmissionFile(e.target.value)}
                            placeholder="https://..."
                            helperText="Paste a share link (Google Drive, OneDrive). For written homework, use the Homework page instead."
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
