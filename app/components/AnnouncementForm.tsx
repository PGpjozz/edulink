'use client';

import { useState } from 'react';
import { Alert, Box, Button, MenuItem, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { AutoAwesome, Schedule, Send } from '@mui/icons-material';
import { useRouter } from 'next/navigation';
import AiNoticeDialog from '@/app/components/AiNoticeDialog';
import { useAiDrafts } from '@/app/components/useAiDrafts';
import AudiencePicker, { DEFAULT_TARGET } from '@/app/components/AudiencePicker';
import ChannelPicker from '@/app/components/ChannelPicker';
import { useFeedback } from '@/app/components/ui/Feedback';
import { unfilledGaps } from '@/lib/ai-tools-input';
import type { AudienceTarget } from '@/lib/audience-rules';
import { ANNOUNCEMENT_KINDS, KIND_LABELS, usesWhatsApp, type AnnouncementKind, type Channel } from '@/lib/whatsapp/rules';

/** A datetime-local value for "in one hour", rounded to the quarter hour. */
function soon(): string {
    const d = new Date(Date.now() + 60 * 60_000);
    d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AnnouncementForm({ afterPost = '/dashboard/announcements' }: { afterPost?: string }) {
    const router = useRouter();
    const { toast, confirm } = useFeedback();
    const [title, setTitle] = useState('');
    const [content, setContent] = useState('');
    const [target, setTarget] = useState<AudienceTarget>(DEFAULT_TARGET);
    const [kind, setKind] = useState<AnnouncementKind>('GENERAL');
    const [channel, setChannel] = useState<Channel>('IN_APP');
    const [when, setWhen] = useState<'NOW' | 'LATER'>('NOW');
    const [scheduledFor, setScheduledFor] = useState('');
    const [expiresAt, setExpiresAt] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [aiRemaining, setAiRemaining] = useAiDrafts();
    const [aiOpen, setAiOpen] = useState(false);
    const [fromAi, setFromAi] = useState(false);

    const send = async (confirmDuplicate = false): Promise<void> => {
        setLoading(true);
        setError('');
        const res = await fetch('/api/announcements', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title,
                content,
                ...target,
                kind,
                channel,
                scheduledFor: when === 'LATER' && scheduledFor ? new Date(scheduledFor).toISOString() : undefined,
                expiresAt: expiresAt || undefined,
                confirmDuplicate,
            }),
        });
        const data = await res.json().catch(() => ({}));
        setLoading(false);
        if (res.status === 409 && data.duplicate) {
            const again = await confirm({ title: 'Send it again?', message: data.error, confirmLabel: 'Send again' });
            if (again) return send(true);
            return;
        }
        if (!res.ok) {
            setError(data.error || 'Could not post the announcement');
            return;
        }
        if (data.status === 'SCHEDULED') {
            toast(`Scheduled for ${new Date(data.scheduledFor).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })} · ${data.recipients ?? 0} people`, { severity: 'success' });
        } else {
            const wa = data.stats?.whatsappQueued ? ` · ${data.stats.whatsappQueued} on WhatsApp` : '';
            toast(`Announcement sent to ${data.recipients ?? 0} people${wa}`, { severity: 'success' });
        }
        router.push(afterPost);
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (when === 'LATER' && !scheduledFor) {
            setError('Choose when to send it');
            return;
        }
        const gaps = fromAi ? unfilledGaps(`${title}\n${content}`) : [];
        if (gaps.length) {
            setError(`Fill in or remove ${gaps.join(', ')} first`);
            return;
        }
        void send();
    };

    return (
        <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: 3 }}>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            <Box component="form" onSubmit={handleSubmit}>
                <Stack spacing={2.5}>
                    {typeof aiRemaining === 'number' && (
                        <Button variant="outlined" startIcon={<AutoAwesome />} sx={{ alignSelf: 'flex-start' }} onClick={() => setAiOpen(true)}>
                            Draft with AI
                        </Button>
                    )}
                    {fromAi && (
                        <Alert severity="warning">AI wrote this draft and can make mistakes. Check every detail, and fill in anything in [square brackets].</Alert>
                    )}
                    <Stack direction={{ xs: 'column', sm: 'row' }} gap={2}>
                        <TextField label="Title" required value={title} onChange={(e) => setTitle(e.target.value)} sx={{ flex: 1 }} />
                        <TextField select label="Kind" value={kind} onChange={(e) => setKind(e.target.value as AnnouncementKind)} sx={{ minWidth: 180 }}>
                            {ANNOUNCEMENT_KINDS.map((k) => (
                                <MenuItem key={k} value={k}>{KIND_LABELS[k]}</MenuItem>
                            ))}
                        </TextField>
                    </Stack>
                    <TextField label="Message" required multiline minRows={5} value={content} onChange={(e) => setContent(e.target.value)} />
                    <AudiencePicker value={target} onChange={setTarget} whatsappPurpose={usesWhatsApp(channel) ? kind : null} />
                    <ChannelPicker value={channel} onChange={setChannel} />

                    <Box>
                        <Typography variant="subtitle2" gutterBottom>When</Typography>
                        <Stack direction={{ xs: 'column', sm: 'row' }} gap={2} alignItems={{ sm: 'center' }}>
                            <ToggleButtonGroup
                                size="small"
                                exclusive
                                value={when}
                                onChange={(_, v) => {
                                    if (!v) return;
                                    setWhen(v);
                                    if (v === 'LATER' && !scheduledFor) setScheduledFor(soon());
                                }}
                            >
                                <ToggleButton value="NOW"><Send fontSize="small" sx={{ mr: 0.75 }} /> Now</ToggleButton>
                                <ToggleButton value="LATER"><Schedule fontSize="small" sx={{ mr: 0.75 }} /> Later</ToggleButton>
                            </ToggleButtonGroup>
                            {when === 'LATER' && (
                                <TextField
                                    label="Send at"
                                    type="datetime-local"
                                    size="small"
                                    value={scheduledFor}
                                    onChange={(e) => setScheduledFor(e.target.value)}
                                    slotProps={{ inputLabel: { shrink: true } }}
                                />
                            )}
                            <TextField
                                label="Hide after (optional)"
                                type="date"
                                size="small"
                                value={expiresAt}
                                onChange={(e) => setExpiresAt(e.target.value)}
                                slotProps={{ inputLabel: { shrink: true } }}
                            />
                        </Stack>
                    </Box>

                    <Box display="flex" gap={2}>
                        <Button type="submit" variant="contained" disabled={loading} startIcon={when === 'LATER' ? <Schedule /> : <Send />}>
                            {when === 'LATER' ? 'Schedule' : 'Publish'}
                        </Button>
                        <Button variant="outlined" onClick={() => router.back()}>Cancel</Button>
                    </Box>
                </Stack>
            </Box>
            {aiOpen && (
                <AiNoticeDialog
                    remaining={aiRemaining ?? 0}
                    replaces={Boolean(title.trim() || content.trim())}
                    onClose={() => setAiOpen(false)}
                    onDraft={(draft, remaining) => {
                        setAiOpen(false);
                        setAiRemaining(remaining);
                        setError('');
                        setTitle(draft.title);
                        setContent(draft.content);
                        setFromAi(true);
                    }}
                />
            )}
        </Paper>
    );
}
