'use client';

import { useRef, useState } from 'react';
import { Alert, Box, Button, Chip, LinearProgress, Typography } from '@mui/material';
import { InsertDriveFile, PhotoCamera } from '@mui/icons-material';
import { useUploadsEnabled } from '@/app/components/FileOrLinkInput';
import { MAX_UPLOAD_BYTES } from '@/lib/uploads';
import { shrinkPhoto } from './shared';

type Slip = { url: string; name: string };

/** A photo or PDF of the slip or invoice. */
export default function SlipInput({ value, onChange, onBusy }: { value: Slip; onChange: (slip: Slip) => void; onBusy: (busy: boolean) => void }) {
    const enabled = useUploadsEnabled();
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const pick = async (chosen?: File) => {
        if (!chosen) return;
        setError('');
        setBusy(true);
        onBusy(true);
        try {
            const file = await shrinkPhoto(chosen);
            if (file.size > MAX_UPLOAD_BYTES) throw new Error('The file is bigger than 4 MB. Take a smaller photo or scan it again.');
            const form = new FormData();
            form.append('file', file);
            form.append('kind', 'slip');
            const res = await fetch('/api/uploads', { method: 'POST', body: form });
            if (!res.ok) throw new Error((await res.text()) || 'The upload failed');
            const data: { url: string; name: string } = await res.json();
            onChange({ url: data.url, name: data.name });
        } catch (e) {
            setError(e instanceof Error ? e.message : 'The upload failed');
        } finally {
            setBusy(false);
            onBusy(false);
            if (input.current) input.current.value = '';
        }
    };

    if (enabled === false) return <Typography variant="caption" color="text.secondary">File storage is not switched on, so slips cannot be added yet.</Typography>;
    return (
        <Box mt={1}>
            {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
            <input ref={input} type="file" hidden accept="image/*,application/pdf" aria-label="Slip file" onChange={(e) => pick(e.target.files?.[0])} />
            <Box display="flex" gap={1} alignItems="center" flexWrap="wrap">
                <Button variant="outlined" startIcon={<PhotoCamera />} onClick={() => input.current?.click()} disabled={busy || !enabled}>
                    {value.url ? 'Replace the slip' : 'Add a photo of the slip'}
                </Button>
                {value.url && <Chip icon={<InsertDriveFile />} label={value.name || 'Slip'} component="a" clickable href={value.url} target="_blank" rel="noopener" onDelete={(e) => { e.preventDefault(); onChange({ url: '', name: '' }); }} sx={{ maxWidth: 260 }} />}
            </Box>
            <Typography variant="caption" color="text.secondary">A photo or a PDF. Only people who manage the school&apos;s finances can open it.</Typography>
            {busy && <LinearProgress sx={{ mt: 1 }} />}
        </Box>
    );
}
