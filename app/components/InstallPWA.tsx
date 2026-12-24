'use client';

import { useState, useEffect } from 'react';
import { Box, Button, Typography, IconButton, Paper, Slide } from '@mui/material';
import { Close } from '@mui/icons-material';

const DISMISSED_KEY = 'brightcampus.installDismissedAt';
const ASK_AGAIN_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

// Storage can be blocked (private mode), in which case the banner just shows again next time.
function recentlyDismissed() {
    try {
        return Date.now() - Number(localStorage.getItem(DISMISSED_KEY)) < ASK_AGAIN_AFTER_MS;
    } catch {
        return false;
    }
}

function rememberDismissed() {
    try {
        localStorage.setItem(DISMISSED_KEY, String(Date.now()));
    } catch {}
}

export default function InstallPWA() {
    const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
    const [showBanner, setShowBanner] = useState(false);

    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;

        const handleBeforeInstallPrompt = (e: any) => {
            e.preventDefault();
            if (recentlyDismissed()) return;
            setDeferredPrompt(e);
            clearTimeout(timer);
            timer = setTimeout(() => setShowBanner(true), 3000);
        };
        // Installed from the browser's own menu.
        const handleInstalled = () => {
            clearTimeout(timer);
            setShowBanner(false);
        };

        window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
        window.addEventListener('appinstalled', handleInstalled);

        return () => {
            clearTimeout(timer);
            window.removeEventListener('appinstalled', handleInstalled);
            window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
        };
    }, []);

    const handleInstallClick = async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'dismissed') rememberDismissed();
        setDeferredPrompt(null);
        setShowBanner(false);
    };

    const handleClose = () => {
        rememberDismissed();
        setShowBanner(false);
    };

    return (
        <Slide direction="up" in={showBanner} mountOnEnter unmountOnExit>
            <Paper
                sx={{
                    position: 'fixed',
                    bottom: 16,
                    left: { xs: 16, md: 'auto' },
                    right: { xs: 16, md: 32 },
                    p: 2,
                    zIndex: 9999,
                    borderRadius: 3,
                    bgcolor: 'primary.main',
                    color: 'primary.contrastText',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 2,
                    boxShadow: 10
                }}
            >
                <Box
                    component="img"
                    src="/icon-192x192.png"
                    alt=""
                    sx={{ width: 40, height: 40, borderRadius: 1, bgcolor: 'white', objectFit: 'contain' }}
                />
                <Box>
                    <Typography variant="subtitle2" fontWeight="bold">BrightCampus is better in-app</Typography>
                    <Typography variant="caption" sx={{ opacity: 0.9 }}>Add to your home screen for instant access.</Typography>
                </Box>
                <Box display="flex" gap={1} ml="auto">
                    <Button
                        size="small"
                        variant="contained"
                        color="secondary"
                        onClick={handleInstallClick}
                        sx={{ borderRadius: 2, fontWeight: 'bold' }}
                    >
                        Install
                    </Button>
                    <IconButton size="small" color="inherit" onClick={handleClose} aria-label="Close">
                        <Close fontSize="small" />
                    </IconButton>
                </Box>
            </Paper>
        </Slide>
    );
}
