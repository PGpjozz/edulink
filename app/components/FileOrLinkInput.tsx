'use client';

import { useEffect, useRef, useState } from 'react';
import { Box, Button, TextField, Typography, LinearProgress, Alert, Chip } from '@mui/material';
import { CloudUpload, InsertDriveFile } from '@mui/icons-material';
import { ACCEPT_ATTR, MAX_UPLOAD_BYTES, isUploadedFileUrl } from '@/lib/uploads';

let enabledCache: boolean | null = null;

/** Whether this school can upload files (file storage is switched on). */
export function useUploadsEnabled(): boolean | null {
    const [enabled, setEnabled] = useState<boolean | null>(enabledCache);
    useEffect(() => {
        if (enabledCache !== null) return;
        fetch('/api/uploads')
            .then((r) => (r.ok ? r.json() : { enabled: false }))
            .then((d) => {
                enabledCache = !!d.enabled;
                setEnabled(enabledCache);
            })
            .catch(() => setEnabled(false));
    }, []);
    return enabled;
}

type Props = {
    kind: 'handin' | 'homework' | 'resource' | 'logo';
    value: string;
    onChange: (url: string) => void;
    /** Called with the original file name after an upload. */
    onFileName?: (name: string) => void;
    label?: string;
    disabled?: boolean;
};

/** Lets the user upload a file (when storage is on) or paste a link. */
export default function FileOrLinkInput({ kind, value, onChange, onFileName, label = 'Link to the file', disabled }: Props) {
    const enabled = useUploadsEnabled();
    const inputRef = useRef<HTMLInputElement>(null);
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState('');
    const [fileName, setFileName] = useState('');

    const uploaded = isUploadedFileUrl(value);

    const pick = async (file: File | undefined) => {
        if (!file) return;
        setError('');
        if (file.size > MAX_UPLOAD_BYTES) {
            setError('The file is bigger than 4 MB. Make it smaller or share a link instead.');
            return;
        }
        setUploading(true);
        try {
            const form = new FormData();
            form.append('file', file);
            form.append('kind', kind);
            const res = await fetch('/api/uploads', { method: 'POST', body: form });
            if (!res.ok) throw new Error((await res.text()) || 'The upload failed.');
            const data: { url: string; name: string } = await res.json();
            setFileName(data.name);
            onFileName?.(data.name);
            onChange(data.url);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'The upload failed.');
        } finally {
            setUploading(false);
            if (inputRef.current) inputRef.current.value = '';
        }
    };

    return (
        <Box display="flex" flexDirection="column" gap={1.5}>
            {error && <Alert severity="error">{error}</Alert>}

            {enabled && (
                <Box display="flex" alignItems="center" gap={1} flexWrap="wrap">
                    <input
                        ref={inputRef}
                        type="file"
                        hidden
                        accept={ACCEPT_ATTR}
                        onChange={(e) => pick(e.target.files?.[0])}
                    />
                    <Button
                        variant="outlined"
                        startIcon={<CloudUpload />}
                        onClick={() => inputRef.current?.click()}
                        disabled={disabled || uploading}
                    >
                        {uploaded ? 'Choose a different file' : 'Upload a file'}
                    </Button>
                    {uploaded && (
                        <Chip
                            icon={<InsertDriveFile />}
                            label={fileName || 'File uploaded'}
                            onDelete={disabled ? undefined : () => { onChange(''); setFileName(''); }}
                        />
                    )}
                    <Typography variant="caption" color="text.secondary" width="100%">
                        PDF, Word, Excel, PowerPoint, images, audio or zip, up to 4 MB.
                    </Typography>
                </Box>
            )}
            {uploading && <LinearProgress />}

            {!uploaded && (
                <TextField
                    label={enabled ? `Or paste a link` : label}
                    placeholder="https://..."
                    fullWidth
                    value={value}
                    disabled={disabled || uploading}
                    onChange={(e) => onChange(e.target.value)}
                    helperText="A Google Drive, OneDrive or other share link"
                />
            )}
        </Box>
    );
}
