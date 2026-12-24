'use client';

import { useRef, useState } from 'react';
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { CloudUpload } from '@mui/icons-material';
import { MAX_EXTRACT_PAGES, openPdf, parsePages } from '@/lib/pdf-pages';
import { fileExtension, MAX_UPLOAD_BYTES } from '@/lib/uploads';

type Props = { subjectId: string; onClose: () => void; onSaved: (resource: { id: string }) => void };
type Pdf = Awaited<ReturnType<typeof openPdf>>;

/** Uploads a past paper, memorandum or textbook pages that only staff can open. */
export default function TeacherDocumentDialog({ subjectId, onClose, onSaved }: Props) {
    const input = useRef<HTMLInputElement>(null);
    const [file, setFile] = useState<File | null>(null);
    /** Set when the file is a PDF, whose pages can be chosen. */
    const [pdf, setPdf] = useState<Pdf | null>(null);
    const [title, setTitle] = useState('');
    const [pages, setPages] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const mustChoosePages = !!pdf && !!file && (pdf.pageCount > MAX_EXTRACT_PAGES || file.size > MAX_UPLOAD_BYTES);

    const pick = async (chosen: File | undefined) => {
        if (input.current) input.current.value = '';
        if (!chosen) return;
        setError('');
        setFile(null);
        setPdf(null);
        setPages('');
        const isPdf = fileExtension(chosen.name) === 'pdf';
        if (!isPdf && chosen.size > MAX_UPLOAD_BYTES) {
            setError('The file is bigger than 4 MB. Save it as a PDF, and you can then choose only the pages you need.');
            return;
        }
        setBusy(true);
        try {
            if (isPdf) setPdf(await openPdf(await chosen.arrayBuffer()));
            setFile(chosen);
            setTitle((t) => t || chosen.name.replace(/\.[^.]+$/, ''));
        } catch (err) {
            console.error(err);
            setError('This PDF could not be opened. It may be damaged or locked with a password.');
        } finally {
            setBusy(false);
        }
    };

    const save = async () => {
        if (!file) return;
        setBusy(true);
        setError('');
        try {
            let upload = file;
            let name = title.trim();
            if (pdf && (pages.trim() || mustChoosePages)) {
                const chosen = parsePages(pages, pdf.pageCount);
                if (!chosen.ok) return setError(chosen.error);
                upload = new File([await pdf.extract(chosen.pages)], file.name, { type: 'application/pdf' });
                if (upload.size > MAX_UPLOAD_BYTES) return setError('Those pages come to more than 4 MB. Choose fewer pages.');
                name = `${name} (pages ${pages.trim()})`;
            }
            const form = new FormData();
            form.append('file', upload);
            form.append('kind', 'staffdoc');
            const uploaded = await fetch('/api/uploads', { method: 'POST', body: form });
            if (!uploaded.ok) return setError((await uploaded.text()) || 'The upload failed.');
            const { url } = await uploaded.json();
            const res = await fetch(`/api/subjects/${subjectId}/resources`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title: name, fileUrl: url, fileType: fileExtension(file.name).toUpperCase(), fileSize: upload.size }),
            });
            if (!res.ok) return setError((await res.text()) || 'The document could not be saved.');
            onSaved(await res.json());
        } catch (err) {
            console.error(err);
            setError('The upload failed. Check your connection and try again.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open onClose={() => !busy && onClose()} fullWidth maxWidth="sm" slotProps={{ paper: { sx: { borderRadius: 3 } } }}>
            <DialogTitle sx={{ fontWeight: 'bold' }}>Upload for teachers only</DialogTitle>
            <DialogContent dividers>
                <Stack gap={2}>
                    <Typography variant="body2" color="text.secondary">
                        For past papers, memorandums and textbook pages. Learners and parents can&apos;t see or open these.
                    </Typography>
                    {error && <Alert severity="error">{error}</Alert>}
                    <input ref={input} type="file" hidden accept=".pdf,.docx,.pptx,.txt" onChange={(e) => pick(e.target.files?.[0])} />
                    <Button variant="outlined" startIcon={busy ? <CircularProgress size={16} /> : <CloudUpload />} disabled={busy} onClick={() => input.current?.click()} sx={{ alignSelf: 'flex-start' }}>
                        {file ? 'Choose a different file' : 'Choose a file'}
                    </Button>
                    {file && <Typography variant="body2">{file.name}{pdf ? `, ${pdf.pageCount} page${pdf.pageCount === 1 ? '' : 's'}` : ''}</Typography>}
                    {pdf && (
                        <TextField
                            label={mustChoosePages ? 'Pages to use' : 'Pages to use (optional)'}
                            required={mustChoosePages}
                            placeholder="e.g. 45-62"
                            value={pages}
                            disabled={busy}
                            onChange={(e) => setPages(e.target.value)}
                            helperText={`Up to ${MAX_EXTRACT_PAGES} pages, counted from the first page of the file, which may differ from the printed numbers. Only these pages leave your device.`}
                        />
                    )}
                    <TextField label="Title" value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} slotProps={{ htmlInput: { maxLength: 150 } }} />
                    <Alert severity="info">
                        Only upload what your school may copy. Textbook pages are usually under copyright, and may need permission from the publisher or DALRO before you upload them or use them with AI.
                    </Alert>
                </Stack>
            </DialogContent>
            <DialogActions sx={{ p: 2.5 }}>
                <Button color="inherit" onClick={onClose} disabled={busy}>Cancel</Button>
                <Button variant="contained" onClick={save} disabled={busy || !file || !title.trim() || (mustChoosePages && !pages.trim())}>
                    {busy && file ? 'Uploading…' : 'Upload'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
