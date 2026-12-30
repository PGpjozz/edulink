'use client';

import { useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    Typography,
} from '@mui/material';
import { ContentCopy as CopyIcon } from '@mui/icons-material';

export type Credential = {
    /** e.g. "Learner: Lerato Mokoena" */
    who: string;
    /** What they type in the sign-in box: an email, ID number, learner number or cellphone number. */
    login: string;
    /** Only for accounts created just now; omitted for an existing parent who was linked. */
    password?: string;
    note?: string;
};

function asText(items: Credential[], signInUrl: string) {
    return [
        `Sign in at ${signInUrl}`,
        '',
        ...items.flatMap((c) => [
            c.who,
            `  Sign in with: ${c.login}`,
            ...(c.password ? [`  Password: ${c.password} (you'll be asked to change it)`] : []),
            ...(c.note ? [`  ${c.note}`] : []),
            '',
        ]),
    ].join('\n');
}

/** Shows the sign-in details for accounts that were just created, with one-click copy. */
export default function CredentialsDialog({
    open,
    title,
    items,
    onClose,
    onAddAnother,
    notice,
}: {
    open: boolean;
    title: string;
    items: Credential[];
    onClose: () => void;
    onAddAnother?: () => void;
    /** Something the person must know before they close this. */
    notice?: string;
}) {
    const [copied, setCopied] = useState(false);
    const signInUrl = typeof window !== 'undefined' ? `${window.location.origin}/auth/signin` : '/auth/signin';

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(asText(items, signInUrl));
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
        } catch {
            /* clipboard blocked: the details stay on screen to copy by hand */
        }
    };

    return (
        <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
            <DialogTitle>{title}</DialogTitle>
            <DialogContent>
                <Alert severity="info" sx={{ mb: 2 }}>
                    Share these details now. Passwords are not shown again.
                </Alert>
                {notice && <Alert severity="warning" sx={{ mb: 2 }}>{notice}</Alert>}
                <Typography variant="body2" color="text.secondary" gutterBottom>
                    Sign in at <strong>{signInUrl}</strong>
                </Typography>
                {items.map((c, i) => (
                    <Box key={i} sx={{ mt: 1.5 }}>
                        {i > 0 && <Divider sx={{ mb: 1.5 }} />}
                        <Typography variant="subtitle2">{c.who}</Typography>
                        <Typography variant="body2">
                            Sign in with: <Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 600 }}>{c.login}</Box>
                        </Typography>
                        {c.password && (
                            <Typography variant="body2">
                                Password: <Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 600 }}>{c.password}</Box>
                            </Typography>
                        )}
                        {c.note && (
                            <Typography variant="caption" color="text.secondary">{c.note}</Typography>
                        )}
                    </Box>
                ))}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button startIcon={<CopyIcon />} onClick={copy}>{copied ? 'Copied' : 'Copy details'}</Button>
                <Box flex={1} />
                {onAddAnother && <Button onClick={onAddAnother}>Add another</Button>}
                <Button variant="contained" onClick={onClose}>Done</Button>
            </DialogActions>
        </Dialog>
    );
}
