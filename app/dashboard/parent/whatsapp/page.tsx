'use client';

import { useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Container, FormControlLabel, Paper, Skeleton, Stack, Switch, TextField, Typography } from '@mui/material';
import { WhatsApp } from '@mui/icons-material';
import PageHeader from '@/app/components/ui/PageHeader';
import { useFeedback } from '@/app/components/ui/Feedback';
import { WHATSAPP_GREEN } from '@/app/components/ChannelPicker';

type Consent = { connected: boolean; schoolNumber: string | null; optedIn: boolean; phone: string; updatedAt: string | null };

/** A parent's choice to get the school's messages on WhatsApp (per school, since each school has its own number). */
export default function ParentWhatsAppPage() {
    const { toast } = useFeedback();
    const [data, setData] = useState<Consent | null>(null);
    const [error, setError] = useState('');
    const [optedIn, setOptedIn] = useState(false);
    const [phone, setPhone] = useState('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        fetch('/api/whatsapp/consent')
            .then(async (r) => {
                if (!r.ok) throw new Error((await r.text()) || 'Could not load');
                return r.json();
            })
            .then((d: Consent) => {
                setData(d);
                setOptedIn(d.optedIn);
                setPhone(d.phone ?? '');
            })
            .catch((e) => setError(e instanceof Error ? e.message : 'Could not load'));
    }, []);

    const save = async () => {
        setSaving(true);
        try {
            const res = await fetch('/api/whatsapp/consent', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ optedIn, phone }),
            });
            if (!res.ok) throw new Error((await res.text()) || 'Could not save');
            setData((d) => (d ? { ...d, optedIn, phone } : d));
            toast(optedIn ? 'You will get school messages on WhatsApp' : 'WhatsApp messages are off', { severity: 'success' });
        } catch (e) {
            toast(e instanceof Error ? e.message : 'Could not save', { severity: 'error' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <Container maxWidth="sm">
            <PageHeader title="WhatsApp updates" subtitle="Choose whether the school may send you messages and announcements on WhatsApp." />
            {error && <Alert severity="error">{error}</Alert>}
            {!data && !error && <Skeleton variant="rounded" height={220} />}
            {data && !data.connected && (
                <Alert severity="info" icon={<WhatsApp />}>
                    Your child’s school does not send messages on WhatsApp. You get everything here in BrightCampus.
                </Alert>
            )}
            {data && data.connected && (
                <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 3 }}>
                    <Stack gap={2.5}>
                        <Box display="flex" gap={1.5} alignItems="center">
                            <WhatsApp sx={{ fontSize: 40, color: WHATSAPP_GREEN }} />
                            <Box>
                                <Typography fontWeight={700}>The school’s WhatsApp number</Typography>
                                <Typography variant="body2" color="text.secondary">{data.schoolNumber ?? 'Connected'}</Typography>
                            </Box>
                        </Box>
                        <FormControlLabel
                            control={<Switch checked={optedIn} onChange={(e) => setOptedIn(e.target.checked)} />}
                            label="Send me school messages and announcements on WhatsApp"
                        />
                        {optedIn && (
                            <TextField
                                label="My WhatsApp number"
                                value={phone}
                                onChange={(e) => setPhone(e.target.value)}
                                placeholder="082 123 4567"
                                helperText="Leave as is to use the number on your profile."
                                slotProps={{ htmlInput: { inputMode: 'tel' } }}
                            />
                        )}
                        <Typography variant="body2" color="text.secondary">
                            You can reply to the school on WhatsApp and your reply arrives in BrightCampus. Reply <strong>STOP</strong> at any time to switch it off,
                            or <strong>START</strong> to switch it on again. Everything still appears here in the app.
                        </Typography>
                        <Box>
                            <Button
                                variant="contained"
                                onClick={() => void save()}
                                disabled={saving || (optedIn === data.optedIn && phone === (data.phone ?? ''))}
                                startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
                            >
                                Save
                            </Button>
                        </Box>
                    </Stack>
                </Paper>
            )}
        </Container>
    );
}
