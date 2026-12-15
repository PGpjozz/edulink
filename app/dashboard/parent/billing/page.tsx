'use client';

import { useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, Container, LinearProgress, Paper, Stack, Typography } from '@mui/material';
import { ContentCopy } from '@mui/icons-material';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import StatementTable, { type StatementLine } from '@/app/components/fees/StatementTable';
import { useFeedback } from '@/app/components/ui/Feedback';
import { formatDate, formatMoney } from '@/lib/format';

type ChildFees = {
    learner: { id: string; name: string; grade: string; className: string | null; reference: string };
    school: { name: string; bankDetails: string | null; feeNote: string | null };
    totals: { billed: number; paid: number; balance: number; outstanding: number; credit: number; overdue: number };
    invoices: { id: string; title: string; amount: number; dueDate: string; outstanding: number; state: string }[];
    lines: StatementLine[];
};

/** A parent's school fees: what each child owes, what is due next and how to pay. */
export default function ParentFeesPage() {
    const { toast } = useFeedback();
    const [children, setChildren] = useState<ChildFees[] | null>(null);
    const [error, setError] = useState('');

    useEffect(() => {
        fetch('/api/parent/fees')
            .then(async (r) => {
                const d = await r.json().catch(() => ({}));
                if (!r.ok) throw new Error(d.error || 'Could not load school fees');
                return d as ChildFees[];
            })
            .then(setChildren)
            .catch((e) => setError(e instanceof Error ? e.message : 'Could not load school fees'));
    }, []);

    const copy = (text: string) => {
        navigator.clipboard?.writeText(text).then(() => toast('Reference copied')).catch(() => undefined);
    };

    return (
        <PageTransition>
            <Container maxWidth="lg" sx={{ pb: 6 }}>
                <PageHeader title="School fees" subtitle="What is owed, what is due next and how to pay." />
                {error && <Alert severity="error">{error}</Alert>}
                {!children && !error && <LinearProgress />}
                {children && children.length === 0 && <Alert severity="info">No children are linked to your account yet. Ask the school office to link them.</Alert>}

                <Stack spacing={3}>
                    {children?.map((c) => {
                        const next = c.invoices
                            .filter((i) => i.outstanding > 0)
                            .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
                        return (
                            <Paper key={c.learner.id} id={`fees-${c.learner.id}`} variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 3 }}>
                                <Box display="flex" justifyContent="space-between" flexWrap="wrap" gap={1}>
                                    <Box>
                                        <Typography variant="h6" fontWeight={800}>{c.learner.name}</Typography>
                                        <Typography variant="body2" color="text.secondary">Grade {c.learner.grade}{c.learner.className ? ` · ${c.learner.className}` : ''}</Typography>
                                    </Box>
                                    <Box textAlign="right">
                                        <Typography variant="caption" color="text.secondary">{c.totals.balance < 0 ? 'In credit' : 'Balance'}</Typography>
                                        <Typography variant="h5" fontWeight={800} sx={{ color: c.totals.overdue > 0 ? 'error.dark' : c.totals.balance <= 0 ? 'success.dark' : 'text.primary' }}>
                                            {formatMoney(Math.abs(c.totals.balance))}
                                        </Typography>
                                        {c.totals.overdue > 0 && <Chip size="small" color="error" variant="outlined" label={`${formatMoney(c.totals.overdue)} overdue`} />}
                                        {c.totals.balance <= 0 && c.totals.billed > 0 && <Chip size="small" color="success" variant="outlined" label="Paid up" />}
                                    </Box>
                                </Box>

                                {next && (
                                    <Alert severity={next.state === 'OVERDUE' ? 'warning' : 'info'} sx={{ mt: 2 }}>
                                        {next.state === 'OVERDUE' ? 'Overdue' : 'Next due'}: {next.title}, {formatMoney(next.outstanding)} {next.state === 'OVERDUE' ? 'was due' : 'due'} {formatDate(next.dueDate)}.
                                    </Alert>
                                )}

                                <Box display="grid" gridTemplateColumns={{ xs: '1fr', md: '1fr 1fr' }} gap={2} mt={2}>
                                    <Box sx={{ p: 2, borderRadius: 2, bgcolor: 'action.hover' }}>
                                        <Typography variant="subtitle2" fontWeight={800}>How to pay</Typography>
                                        {c.school.bankDetails ? (
                                            <Typography variant="body2" sx={{ whiteSpace: 'pre-line', mt: 0.5 }}>{c.school.bankDetails}</Typography>
                                        ) : (
                                            <Typography variant="body2" color="text.secondary" mt={0.5}>Ask the school office for their banking details.</Typography>
                                        )}
                                        <Box display="flex" alignItems="center" gap={1} mt={1}>
                                            <Typography variant="body2">Reference: <b>{c.learner.reference}</b></Typography>
                                            <Button size="small" startIcon={<ContentCopy fontSize="small" />} onClick={() => copy(c.learner.reference)}>Copy</Button>
                                        </Box>
                                        <Typography variant="caption" color="text.secondary">Use this reference so the school can match your payment to {c.learner.name.split(' ')[0]}. Payments show here once the school has recorded them.</Typography>
                                    </Box>
                                    <Box sx={{ p: 2, borderRadius: 2, border: 1, borderColor: 'divider' }}>
                                        <Typography variant="subtitle2" fontWeight={800}>Summary</Typography>
                                        <Typography variant="body2" mt={0.5}>Billed: {formatMoney(c.totals.billed)}</Typography>
                                        <Typography variant="body2">Paid: {formatMoney(c.totals.paid)}</Typography>
                                        {c.school.feeNote && <Typography variant="body2" color="text.secondary" mt={1}>{c.school.feeNote}</Typography>}
                                    </Box>
                                </Box>

                                <Typography variant="subtitle2" fontWeight={800} mt={3} mb={1}>Statement</Typography>
                                <StatementTable lines={c.lines} />
                            </Paper>
                        );
                    })}
                </Stack>
            </Container>
        </PageTransition>
    );
}
