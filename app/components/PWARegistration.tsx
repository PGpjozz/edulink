'use client';

import { useEffect } from 'react';

export default function PWARegistration() {
    useEffect(() => {
        // Production only, so it never gets in the way of local development.
        if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;

        navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch((error) => {
            console.warn('Service worker registration failed:', error);
        });
    }, []);

    return null;
}
