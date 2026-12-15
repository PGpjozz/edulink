'use client';

import { useState } from 'react';
import {
    Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, TextField, type ButtonProps,
} from '@mui/material';
import { FileDownload } from '@mui/icons-material';
import { useExcelDownload } from '@/app/components/useExcelDownload';
import { useFeedback } from '@/app/components/ui/Feedback';
import type { ExcelSheet } from '@/lib/excel';

type Props = Omit<ButtonProps, 'onClick'> & {
    /** Query for /api/exports, e.g. { type: 'class-list', classId }. */
    query: Record<string, string>;
    label?: string;
};

/** Fetches an export from the server and downloads it as a formatted Excel file. */
export default function ExcelDownloadButton({ query, label = 'Download Excel', ...button }: Props) {
    const excel = useExcelDownload();
    const { toast } = useFeedback();
    const [busy, setBusy] = useState(false);

    const run = async () => {
        setBusy(true);
        try {
            const res = await fetch(`/api/exports?${new URLSearchParams(query)}`);
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Could not prepare the download');
            await excel({ fileName: data.fileName, sheets: data.sheets as ExcelSheet[] });
        } catch (e) {
            toast(e instanceof Error ? e.message : 'Could not prepare the download', { severity: 'error' });
        } finally {
            setBusy(false);
        }
    };

    return (
        <Button
            startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <FileDownload />}
            disabled={busy || button.disabled}
            {...button}
            onClick={run}
        >
            {label}
        </Button>
    );
}

/** Asks which month, then downloads that month's attendance register for a class. */
export function AttendanceRegisterButton({ classId, label = 'Attendance register', ...button }: Omit<ButtonProps, 'onClick'> & { classId: string; label?: string }) {
    const [open, setOpen] = useState(false);
    const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
    return (
        <>
            <Button startIcon={<FileDownload />} {...button} onClick={() => setOpen(true)}>
                {label}
            </Button>
            <Dialog open={open} onClose={() => setOpen(false)} maxWidth="xs" fullWidth>
                <DialogTitle>Attendance register</DialogTitle>
                <DialogContent>
                    <TextField
                        type="month"
                        label="Month"
                        value={month}
                        onChange={(e) => setMonth(e.target.value)}
                        fullWidth
                        sx={{ mt: 1 }}
                        InputLabelProps={{ shrink: true }}
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setOpen(false)}>Cancel</Button>
                    <ExcelDownloadButton variant="contained" query={{ type: 'attendance', classId, month }} disabled={!month} />
                </DialogActions>
            </Dialog>
        </>
    );
}
