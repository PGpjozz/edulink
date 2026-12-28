'use client';

import { useState } from 'react';
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { AutoAwesome } from '@mui/icons-material';
import { MAX_NOTICE_LENGTH, type NoticeDraft } from '@/lib/ai-tools-input';
import { draftsLeftText } from './useAiDrafts';

type Props = {
    remaining: number;
    /** The form already has text, which the draft will replace. */
    replaces: boolean;
    onClose: () => void;
    onDraft: (draft: NoticeDraft, remaining: number) => void;
};

export default function AiNoticeDialog({ remaining, replaces, onClose, onDraft }: Props) {
    const [about, setAbout] = useState('');
    const [working, setWorking] = useState(false);
    const [error, setError] = useState('');

    const submit = async () => {
        setWorking(true);
        setError('');
        try {
            const res = await fetch('/api/school/ai-drafts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ tool: 'NOTICE', about }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json.draft) {
                setError(json.error || 'Could not draft the notice. Please try again.');
                return;
            }
            onDraft(json.draft, json.remaining);
        } catch {
            setError('Could not draft the notice. Check your connection and try again.');
        } finally {
            setWorking(false);
        }
    };

    return (
        <Dialog open onClose={() => !working && onClose()} maxWidth="sm" fullWidth slotProps={{ paper: { sx: { borderRadius: 3 } } }}>
            <DialogTitle sx={{ fontWeight: 'bold' }}>Draft a notice with AI</DialogTitle>
            <DialogContent dividers>
                <Stack gap={2} sx={{ pt: 1 }}>
                    {error && <Alert severity="error">{error}</Alert>}
                    <TextField
                        label="What is the notice about?"
                        placeholder="e.g. Parents' evening on Thursday 4 February at 18:00 in the hall. Ask parents to book a time in the app."
                        helperText="Sent to Claude, an outside AI service. Don't include learners' names or details. You can ask for another language."
                        multiline
                        minRows={4}
                        disabled={working}
                        value={about}
                        onChange={(e) => setAbout(e.target.value)}
                        slotProps={{ htmlInput: { maxLength: MAX_NOTICE_LENGTH } }}
                    />
                    <Typography variant="body2" color="text.secondary">
                        {replaces && 'The draft replaces the title and message you have typed. '}
                        Nothing is sent until you check it and publish. {draftsLeftText(remaining)}
                    </Typography>
                </Stack>
            </DialogContent>
            <DialogActions sx={{ p: 2.5 }}>
                <Button onClick={onClose} color="inherit" disabled={working}>Cancel</Button>
                <Button
                    variant="contained"
                    onClick={submit}
                    disabled={working || about.trim().length < 3 || remaining < 1}
                    startIcon={working ? <CircularProgress size={16} color="inherit" /> : <AutoAwesome />}
                >
                    {working ? 'Drafting…' : 'Draft notice'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
