'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
    Box,
    Button,
    Collapse,
    IconButton,
    LinearProgress,
    List,
    ListItem,
    ListItemIcon,
    ListItemText,
    Paper,
    Typography,
} from '@mui/material';
import { CheckCircle, RadioButtonUnchecked, Close, ExpandLess, ExpandMore, RocketLaunch } from '@mui/icons-material';

type Step = { key: string; label: string; detail: string; done: boolean; href: string; action: string };
const HIDE_KEY = 'setupChecklist:hidden';

/**
 * Getting-started list for a new school. Disappears when every step is done,
 * or when the principal hides it.
 */
export default function SetupChecklist() {
    const [steps, setSteps] = useState<Step[] | null>(null);
    const [hidden, setHidden] = useState(true);
    const [open, setOpen] = useState(true);

    useEffect(() => {
        let alive = true;
        try {
            setHidden(localStorage.getItem(HIDE_KEY) === '1');
        } catch {
            setHidden(false);
        }
        fetch('/api/school/setup-status')
            .then((r) => (r.ok ? r.json() : null))
            .then((d: { steps?: Step[] } | null) => alive && setSteps(d?.steps ?? null))
            .catch(() => {});
        return () => {
            alive = false;
        };
    }, []);

    if (!steps || hidden) return null;
    const done = steps.filter((s) => s.done).length;
    if (done === steps.length) return null;
    const next = steps.find((s) => !s.done);

    const hide = () => {
        setHidden(true);
        try {
            localStorage.setItem(HIDE_KEY, '1');
        } catch {}
    };

    return (
        <Paper variant="outlined" sx={{ mb: 2, borderRadius: 3, overflow: 'hidden', borderColor: 'primary.main' }}>
            <Box display="flex" alignItems="center" gap={1.5} px={2} py={1.5}>
                <RocketLaunch color="primary" />
                <Box flexGrow={1} minWidth={0}>
                    <Typography fontWeight={700}>Get your school ready</Typography>
                    <Typography variant="body2" color="text.secondary">
                        {done} of {steps.length} done{next ? ` · Next: ${next.label.toLowerCase()}` : ''}
                    </Typography>
                </Box>
                {next && (
                    <Button component={Link} href={next.href} variant="contained" size="small" sx={{ display: { xs: 'none', sm: 'inline-flex' } }}>
                        {next.action}
                    </Button>
                )}
                <IconButton size="small" onClick={() => setOpen(!open)} aria-label={open ? 'Fold the checklist' : 'Show the checklist'} aria-expanded={open}>
                    {open ? <ExpandLess /> : <ExpandMore />}
                </IconButton>
                <IconButton size="small" onClick={hide} aria-label="Hide the checklist">
                    <Close fontSize="small" />
                </IconButton>
            </Box>
            <LinearProgress variant="determinate" value={(done / steps.length) * 100} sx={{ height: 4 }} />
            <Collapse in={open}>
                <List dense sx={{ py: 0.5 }}>
                    {steps.map((s) => (
                        <ListItem
                            key={s.key}
                            secondaryAction={
                                s.done ? null : (
                                    <Button component={Link} href={s.href} size="small">
                                        {s.action}
                                    </Button>
                                )
                            }
                        >
                            <ListItemIcon sx={{ minWidth: 36 }}>
                                {s.done ? <CheckCircle color="success" /> : <RadioButtonUnchecked color="disabled" />}
                            </ListItemIcon>
                            <ListItemText
                                primary={s.label}
                                secondary={s.detail}
                                primaryTypographyProps={{
                                    fontWeight: s.done ? 400 : 600,
                                    sx: s.done ? { textDecoration: 'line-through', color: 'text.secondary' } : undefined,
                                }}
                                sx={{ pr: 12 }}
                            />
                        </ListItem>
                    ))}
                </List>
            </Collapse>
        </Paper>
    );
}
