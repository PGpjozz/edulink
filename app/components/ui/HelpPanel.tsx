'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Box, Collapse, IconButton, Paper, Typography } from '@mui/material';
import { ExpandLess, ExpandMore, HelpOutline } from '@mui/icons-material';

/**
 * "How this works" box for pages people use rarely. Open the first time,
 * then it remembers whether the user closed it.
 */
export default function HelpPanel({ id, title = 'How this works', children }: { id: string; title?: string; children: ReactNode }) {
    const key = `help:${id}`;
    const [open, setOpen] = useState(true);

    useEffect(() => {
        try {
            if (localStorage.getItem(key) === 'closed') setOpen(false);
        } catch {}
    }, [key]);

    const toggle = () => {
        const next = !open;
        setOpen(next);
        try {
            localStorage.setItem(key, next ? 'open' : 'closed');
        } catch {}
    };

    return (
        <Paper variant="outlined" sx={{ mb: 2, borderRadius: 2, bgcolor: 'action.hover' }}>
            <Box
                display="flex"
                alignItems="center"
                gap={1}
                px={2}
                py={1}
                onClick={toggle}
                sx={{ cursor: 'pointer' }}
            >
                <HelpOutline fontSize="small" color="primary" />
                <Typography fontWeight={600} flexGrow={1}>{title}</Typography>
                <IconButton size="small" aria-label={open ? 'Hide help' : 'Show help'} aria-expanded={open}>
                    {open ? <ExpandLess /> : <ExpandMore />}
                </IconButton>
            </Box>
            <Collapse in={open}>
                <Box px={2} pb={2} sx={{ '& ol, & ul': { pl: 2.5, my: 0.5 }, '& li': { mb: 0.5 } }}>
                    <Typography component="div" variant="body2" color="text.secondary">
                        {children}
                    </Typography>
                </Box>
            </Collapse>
        </Paper>
    );
}
