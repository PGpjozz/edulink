'use client';

import { Box, Paper, Typography, alpha, useTheme } from '@mui/material';
import Link from 'next/link';
import type { ReactNode } from 'react';

export type QuickAction = { label: string; hint?: string; href: string; icon: ReactNode; badge?: string | number | null };

/** Big, thumb-friendly shortcuts for the pages parents and learners use most. */
export default function QuickActions({ items }: { items: QuickAction[] }) {
    const theme = useTheme();
    return (
        <Box display="grid" gridTemplateColumns={{ xs: 'repeat(2, 1fr)', sm: 'repeat(3, 1fr)', lg: `repeat(${Math.min(items.length, 6)}, 1fr)` }} gap={1.5} mb={3}>
            {items.map((a) => (
                <Paper
                    key={a.href}
                    component={Link}
                    href={a.href}
                    variant="outlined"
                    sx={{
                        p: 2,
                        borderRadius: 3,
                        textDecoration: 'none',
                        color: 'inherit',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 1,
                        position: 'relative',
                        transition: 'transform .15s, box-shadow .15s, border-color .15s',
                        '&:hover': { transform: 'translateY(-2px)', boxShadow: 3, borderColor: 'primary.main' },
                        '&:focus-visible': { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: 2 },
                    }}
                >
                    <Box sx={{ width: 40, height: 40, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: alpha(theme.palette.primary.main, 0.1), color: 'primary.main' }}>
                        {a.icon}
                    </Box>
                    <Box>
                        <Typography variant="subtitle2" fontWeight={800} lineHeight={1.2}>{a.label}</Typography>
                        {a.hint && <Typography variant="caption" color="text.secondary">{a.hint}</Typography>}
                    </Box>
                    {a.badge != null && a.badge !== 0 && a.badge !== '' && (
                        <Box sx={{ position: 'absolute', top: 10, right: 10, px: 1, py: 0.25, borderRadius: 5, bgcolor: 'error.main', color: 'error.contrastText', fontSize: 12, fontWeight: 800 }}>
                            {a.badge}
                        </Box>
                    )}
                </Paper>
            ))}
        </Box>
    );
}
