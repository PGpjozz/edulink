'use client';

import { useState } from 'react';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Alert, List, ListItem, ListItemText, Paper, TextField, Typography } from '@mui/material';
import { Add } from '@mui/icons-material';
import { useFeedback } from '@/app/components/ui/Feedback';
import type { FinanceYear } from '@/lib/finances';
import type { FinanceKind } from '@/lib/finance-math';
import { send } from './shared';

type Category = FinanceYear['categories'][number];

/** Add, rename and switch off the categories money is grouped by. */
export default function CategoriesPanel({ data, onChanged }: { data: FinanceYear; onChanged: () => void }) {
    const { toast } = useFeedback();
    const [editing, setEditing] = useState<{ kind: FinanceKind; category?: Category } | null>(null);
    const [name, setName] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    const save = async () => {
        if (!editing) return;
        setBusy(true);
        setError('');
        try {
            if (editing.category) await send('/api/finances/categories', 'PATCH', { id: editing.category.id, name });
            else await send('/api/finances/categories', 'POST', { kind: editing.kind, name });
            setEditing(null);
            onChanged();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not save');
        } finally {
            setBusy(false);
        }
    };
    const toggle = async (c: Category) => {
        try {
            await send('/api/finances/categories', 'PATCH', { id: c.id, active: !c.active });
            toast(c.active ? `${c.name} switched off. Past entries stay in the reports.` : `${c.name} switched on`);
            onChanged();
        } catch (e) {
            toast(e instanceof Error ? e.message : 'Could not save', { severity: 'error' });
        }
    };

    return (
        <Box display="grid" gridTemplateColumns={{ xs: '1fr', md: '1fr 1fr' }} gap={2} alignItems="start">
            {(['EXPENSE', 'INCOME'] as const).map((kind) => (
                <Paper key={kind} variant="outlined" sx={{ borderRadius: 2, p: 2 }}>
                    <Box display="flex" justifyContent="space-between" alignItems="center">
                        <Typography fontWeight={800}>{kind === 'EXPENSE' ? 'Expenses' : 'Other income'}</Typography>
                        <Button size="small" startIcon={<Add />} onClick={() => { setName(''); setError(''); setEditing({ kind }); }}>Add</Button>
                    </Box>
                    <List dense>
                        {data.categories.filter((c) => c.kind === kind).map((c) => (
                            <ListItem key={c.id} disableGutters divider secondaryAction={
                                <>
                                    <Button size="small" onClick={() => { setName(c.name); setError(''); setEditing({ kind, category: c }); }}>Rename</Button>
                                    <Button size="small" color={c.active ? 'inherit' : 'primary'} onClick={() => toggle(c)}>{c.active ? 'Switch off' : 'Switch on'}</Button>
                                </>
                            } sx={{ pr: 22 }}>
                                <ListItemText primary={<>{c.name}{!c.active && <Chip size="small" label="Off" sx={{ ml: 1 }} />}</>} />
                            </ListItem>
                        ))}
                    </List>
                </Paper>
            ))}
            <Dialog open={!!editing} onClose={() => !busy && setEditing(null)} maxWidth="xs" fullWidth>
                <DialogTitle>{editing?.category ? 'Rename category' : editing?.kind === 'INCOME' ? 'Add an income category' : 'Add an expense category'}</DialogTitle>
                <DialogContent>
                    {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
                    <TextField autoFocus margin="dense" fullWidth label="Name" value={name} onChange={(e) => setName(e.target.value)} helperText={editing?.category ? 'Earlier entries and reports get the new name too.' : undefined} />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setEditing(null)} disabled={busy}>Back</Button>
                    <Button variant="contained" onClick={save} disabled={busy || !name.trim()}>Save</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
