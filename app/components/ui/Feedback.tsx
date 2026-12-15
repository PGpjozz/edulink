'use client';

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import {
    Alert,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Snackbar,
} from '@mui/material';

type Severity = 'success' | 'error' | 'info' | 'warning';
type ToastOptions = { severity?: Severity; undo?: () => void | Promise<void>; duration?: number };
type ConfirmOptions = {
    title: string;
    message?: ReactNode;
    confirmLabel?: string;
    cancelLabel?: string;
    danger?: boolean;
};

type FeedbackApi = {
    /** A short message at the bottom of the screen, optionally with an Undo button. */
    toast: (message: string, options?: ToastOptions) => void;
    /** A styled yes/no dialog. Resolves true when confirmed. */
    confirm: (options: ConfirmOptions) => Promise<boolean>;
};

const FeedbackContext = createContext<FeedbackApi | null>(null);

type ToastState = { key: number; message: string; severity: Severity; undo?: () => void | Promise<void>; duration: number };

export function FeedbackProvider({ children }: { children: ReactNode }) {
    const [toastState, setToastState] = useState<ToastState | null>(null);
    const [open, setOpen] = useState(false);
    const [dialog, setDialog] = useState<ConfirmOptions | null>(null);
    const resolver = useRef<((v: boolean) => void) | null>(null);

    const toast = useCallback((message: string, options: ToastOptions = {}) => {
        setToastState({
            key: Date.now(),
            message,
            severity: options.severity ?? 'success',
            undo: options.undo,
            duration: options.duration ?? (options.undo ? 8000 : options.severity === 'error' ? 8000 : 4000),
        });
        setOpen(true);
    }, []);

    const confirm = useCallback((options: ConfirmOptions) => {
        resolver.current?.(false);
        setDialog(options);
        return new Promise<boolean>((resolve) => {
            resolver.current = resolve;
        });
    }, []);

    const close = (value: boolean) => {
        resolver.current?.(value);
        resolver.current = null;
        setDialog(null);
    };

    return (
        <FeedbackContext.Provider value={{ toast, confirm }}>
            {children}
            <Snackbar
                key={toastState?.key}
                open={open}
                autoHideDuration={toastState?.duration}
                onClose={(_, reason) => reason !== 'clickaway' && setOpen(false)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
                sx={{ mb: { xs: 8, md: 0 } }}
            >
                <Alert
                    severity={toastState?.severity}
                    variant="filled"
                    onClose={() => setOpen(false)}
                    sx={{ alignItems: 'center' }}
                    action={
                        toastState?.undo ? (
                            <Button
                                color="inherit"
                                size="small"
                                onClick={async () => {
                                    setOpen(false);
                                    await toastState.undo?.();
                                }}
                            >
                                Undo
                            </Button>
                        ) : undefined
                    }
                >
                    {toastState?.message}
                </Alert>
            </Snackbar>
            <Dialog open={!!dialog} onClose={() => close(false)} maxWidth="xs" fullWidth>
                <DialogTitle>{dialog?.title}</DialogTitle>
                {dialog?.message && (
                    <DialogContent>
                        {typeof dialog.message === 'string' ? <DialogContentText>{dialog.message}</DialogContentText> : dialog.message}
                    </DialogContent>
                )}
                <DialogActions>
                    <Button onClick={() => close(false)}>{dialog?.cancelLabel ?? 'Cancel'}</Button>
                    <Button
                        variant="contained"
                        color={dialog?.danger ? 'error' : 'primary'}
                        onClick={() => close(true)}
                        autoFocus
                    >
                        {dialog?.confirmLabel ?? 'OK'}
                    </Button>
                </DialogActions>
            </Dialog>
        </FeedbackContext.Provider>
    );
}

export function useFeedback(): FeedbackApi {
    const ctx = useContext(FeedbackContext);
    if (!ctx) throw new Error('useFeedback must be used inside FeedbackProvider');
    return ctx;
}
