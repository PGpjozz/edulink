'use client';

import { useEffect, useState } from 'react';
import { Box, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import { PhoneIphone, WhatsApp, Sync } from '@mui/icons-material';
import type { Channel } from '@/lib/whatsapp/rules';

let cached: { at: number; available: boolean } | null = null;

/** Whether this school has WhatsApp connected (staff only). Cached for a minute. */
export function useWhatsAppAvailable(): boolean | null {
    const [available, setAvailable] = useState<boolean | null>(() => (cached && Date.now() - cached.at < 60_000 ? cached.available : null));
    useEffect(() => {
        if (cached && Date.now() - cached.at < 60_000) return;
        let alive = true;
        fetch('/api/whatsapp/status')
            .then((r) => (r.ok ? r.json() : { available: false }))
            .then((d) => {
                cached = { at: Date.now(), available: !!d.available };
                if (alive) setAvailable(!!d.available);
            })
            .catch(() => alive && setAvailable(false));
        return () => { alive = false; };
    }, []);
    return available;
}

export const WHATSAPP_GREEN = '#25D366';

/** In the app, on WhatsApp, or both. Shown only when the school has WhatsApp connected. */
export default function ChannelPicker({
    value,
    onChange,
    note = 'WhatsApp goes to parents who agreed to it. Everyone else gets it in the app.',
    size = 'small',
}: {
    value: Channel;
    onChange: (c: Channel) => void;
    note?: string;
    size?: 'small' | 'medium';
}) {
    const available = useWhatsAppAvailable();
    if (!available) return null;
    return (
        <Box>
            <Typography variant="subtitle2" gutterBottom>Send by</Typography>
            <ToggleButtonGroup size={size} exclusive value={value} onChange={(_, v) => v && onChange(v)} aria-label="Send by">
                <ToggleButton value="IN_APP" aria-label="In the app only">
                    <PhoneIphone fontSize="small" sx={{ mr: 0.75 }} /> App
                </ToggleButton>
                <ToggleButton value="WHATSAPP" aria-label="WhatsApp only">
                    <WhatsApp fontSize="small" sx={{ mr: 0.75, color: value === 'WHATSAPP' ? WHATSAPP_GREEN : undefined }} /> WhatsApp
                </ToggleButton>
                <Tooltip title="In the app and on WhatsApp">
                    <ToggleButton value="BOTH" aria-label="App and WhatsApp">
                        <Sync fontSize="small" sx={{ mr: 0.75 }} /> Both
                    </ToggleButton>
                </Tooltip>
            </ToggleButtonGroup>
            {value !== 'IN_APP' && (
                <Typography variant="caption" color="text.secondary" display="block" mt={0.5}>{note}</Typography>
            )}
        </Box>
    );
}
