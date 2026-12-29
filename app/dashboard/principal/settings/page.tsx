'use client';

import { useState, useEffect } from 'react';
import {
    Container,
    Typography,
    Box,
    Card,
    CardContent,
    TextField,
    Button,
    Grid,
    Alert,
    CircularProgress,
    Divider
} from '@mui/material';
import { useThemeContext } from '@/app/theme/ThemeContext';
import { Palette, CloudUpload } from '@mui/icons-material';
import FileOrLinkInput from '@/app/components/FileOrLinkInput';
import TermDates from './TermDates';
import GradesOffered from './GradesOffered';

export default function BrandingSettings() {
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [branding, setBranding] = useState({ logoUrl: '', primaryColor: '' });
    const [message, setMessage] = useState({ type: 'success', text: '' });
    const { setPrimaryColor, setLogoUrl } = useThemeContext();

    useEffect(() => {
        fetch('/api/school/branding')
            .then(res => res.json())
            .then(data => {
                setBranding({
                    logoUrl: data.logoUrl || '',
                    primaryColor: data.primaryColor || '#f59e0b'
                });
                setLoading(false);
            })
            .catch(() => setLoading(false));
    }, []);

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        setMessage({ type: 'success', text: '' });

        try {
            const res = await fetch('/api/school/branding', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(branding)
            });

            if (res.ok) {
                setMessage({ type: 'success', text: 'Saved.' });
                setPrimaryColor(branding.primaryColor); // Instant update in UI
                if (branding.logoUrl) setLogoUrl(branding.logoUrl);
            } else {
                const d = await res.json().catch(() => ({}));
                setMessage({ type: 'error', text: d.error || 'Failed to update branding.' });
            }
        } catch (err) {
            setMessage({ type: 'error', text: 'An unexpected error occurred.' });
        } finally {
            setSaving(false);
        }
    };

    if (loading) return <Box display="flex" justifyContent="center" py={10}><CircularProgress /></Box>;

    return (
        <Container maxWidth="md" sx={{ mt: 4 }}>
            <Box mb={4}>
                <Typography variant="h4" fontWeight="bold">School settings</Typography>
                <Typography color="text.secondary">Logo, colours, term dates and the grades on your application form.</Typography>
            </Box>

            {message.text && (
                <Alert severity={message.type as any} sx={{ mb: 3 }}>
                    {message.text}
                </Alert>
            )}

            <form onSubmit={handleSave}>
                <Grid container spacing={3}>
                    <Grid size={{ xs: 12, md: 6 }}>
                        <Card>
                            <CardContent>
                                <Box display="flex" alignItems="center" gap={1} mb={2}>
                                    <CloudUpload color="primary" />
                                    <Typography variant="h6" fontWeight="bold">Logo & Identity</Typography>
                                </Box>
                                {branding.logoUrl && (
                                    <Box
                                        component="img"
                                        src={branding.logoUrl}
                                        alt="School logo"
                                        sx={{ height: 80, width: 80, objectFit: 'contain', mb: 2, display: 'block' }}
                                    />
                                )}
                                <FileOrLinkInput
                                    kind="logo"
                                    value={branding.logoUrl}
                                    onChange={(url) => setBranding({ ...branding, logoUrl: url })}
                                    label="Logo link"
                                />
                                <Typography variant="caption" color="text.secondary">
                                    A square PNG or JPG works best (about 200×200 px). It appears on report cards.
                                </Typography>
                            </CardContent>
                        </Card>
                    </Grid>

                    <Grid size={{ xs: 12, md: 6 }}>
                        <Card>
                            <CardContent>
                                <Box display="flex" alignItems="center" gap={1} mb={2}>
                                    <Palette color="primary" />
                                    <Typography variant="h6" fontWeight="bold">Color Scheme</Typography>
                                </Box>
                                <TextField
                                    fullWidth
                                    label="Primary Theme Color"
                                    type="color"
                                    variant="outlined"
                                    value={branding.primaryColor}
                                    onChange={(e) => setBranding({ ...branding, primaryColor: e.target.value })}
                                    sx={{ mb: 2 }}
                                />
                                <Box
                                    sx={{
                                        width: '100%',
                                        height: 40,
                                        bgcolor: branding.primaryColor,
                                        borderRadius: 1,
                                        mb: 1
                                    }}
                                />
                                <Typography variant="caption" color="text.secondary">
                                    Select your school's primary color. This will update buttons, links, and icons.
                                </Typography>
                            </CardContent>
                        </Card>
                    </Grid>

                    <Grid size={{ xs: 12 }}>
                        <Divider sx={{ my: 2 }} />
                        <Box display="flex" justifyContent="flex-end">
                            <Button
                                type="submit"
                                variant="contained"
                                size="large"
                                disabled={saving}
                                startIcon={saving && <CircularProgress size={20} />}
                            >
                                {saving ? 'Saving...' : 'Save Branding Changes'}
                            </Button>
                        </Box>
                    </Grid>
                </Grid>
            </form>

            <Box mt={4} mb={6} display="grid" gap={3}>
                <GradesOffered />
                <TermDates />
            </Box>
        </Container>
    );
}
