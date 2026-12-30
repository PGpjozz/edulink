'use client';

import { useState, useEffect } from 'react';
import {
    Box,
    Container,
    Typography,
    Grid,
    Card,
    CardContent,
    Button,
    Paper,
    Chip,
    Divider,
    Stack,
    CircularProgress,
    Alert,
    List,
    ListItem,
    ListItemText,
} from '@mui/material';
import {
    CreditCard,
    CheckCircleOutline,
    ErrorOutline,
    OpenInNew,
} from '@mui/icons-material';
import { DataGrid, GridColDef } from '@mui/x-data-grid';
import { motion } from 'framer-motion';
import PayFastRedirect from '@/app/components/PayFastRedirect';
import { startPayFastCheckout } from '@/lib/payfast-client';

import { formatDate, formatMoney } from '@/lib/format';
import { CHAT_QUESTIONS_PER_DRAFT } from '@/lib/provider-pricing';
type SubscriptionData = {
    school: {
        name: string;
        tier: string;
        isActive: boolean;
        subscriptionStatus: string;
        trialEndsAt: string | null;
        currentPeriodEnd: string | null;
    };
    pricing: {
        effectiveMonthlyFee: number;
        perLearner: boolean;
        pricePerLearner: number;
        features: { key: string; label: string }[];
    };
    pro: { active: boolean; freeUntil: string | null; requested: boolean; pricePerLearner: number; monthlyFee: number; monthlyDrafts: number } | null;
    usage: { learnerCount: number };
    estimate: {
        baseAmount: number;
        extraLearners: number;
        extraAmount: number;
        proAmount: number;
        totalAmount: number;
    };
    openBill: { id: string; totalAmount: number } | null;
    trialDaysLeft: number | null;
    statusLabel: string;
    billings: any[];
};

export default function SchoolSubscription() {
    const [data, setData] = useState<SubscriptionData | null>(null);
    const [loading, setLoading] = useState(true);
    const [paying, setPaying] = useState<string | null>(null);
    const [askingPro, setAskingPro] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [payfast, setPayfast] = useState<{ action: string; fields: Record<string, string> } | null>(null);

    const fetchData = async () => {
        setLoading(true);
        setError('');
        try {
            const res = await fetch('/api/school/subscription');
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'Failed to load subscription');
            setData(json);
        } catch (e: any) {
            setError(e.message);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    const handlePay = async (billingId: string) => {
        setPaying(billingId);
        setMessage('');
        try {
            const result = await startPayFastCheckout(
                { type: 'SCHOOL_SUBSCRIPTION', billingId },
                (d) => setPayfast({ action: d.action, fields: d.fields }),
                async () => {
                    const res = await fetch('/api/school/subscription', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ billingId }),
                    });
                    if (res.ok) {
                        setMessage('Payment simulated (PayFast not configured).');
                        fetchData();
                    }
                },
            );
            if (!result.ok) setError(result.error || 'Payment failed');
        } catch {
            setError('Payment failed');
        } finally {
            setPaying(null);
        }
    };

    const askForPro = async () => {
        setAskingPro(true);
        setError('');
        try {
            const res = await fetch('/api/school/subscription/pro-request', { method: 'POST' });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                setError(json.error || 'Could not send your request');
                return;
            }
            setMessage('Your request was sent. BrightCampus will turn on Pro for your school.');
            await fetchData();
        } catch {
            setError('Could not send your request');
        } finally {
            setAskingPro(false);
        }
    };

    if (payfast) {
        return <PayFastRedirect action={payfast.action} fields={payfast.fields} />;
    }

    if (loading) {
        return (
            <Box display="flex" justifyContent="center" py={10}>
                <CircularProgress />
            </Box>
        );
    }

    if (!data) {
        return <Alert severity="error">{error || 'Failed to load subscription'}</Alert>;
    }

    const { school, pricing, pro, usage, estimate, billings } = data;

    const columns: GridColDef[] = [
        {
            field: 'periodLabel',
            headerName: 'Billing period',
            flex: 1,
            minWidth: 180,
        },
        {
            field: 'totalAmount',
            headerName: 'Amount',
            width: 120,
            valueFormatter: (v) => formatMoney(v),
        },
        {
            field: 'baseAmount',
            headerName: 'Base',
            width: 100,
            valueFormatter: (v) => formatMoney(v),
        },
        {
            field: 'proAmount',
            headerName: 'Pro',
            width: 100,
            valueFormatter: (v) => (Number(v) > 0 ? formatMoney(v) : '—'),
        },
        {
            field: 'extraAmount',
            headerName: 'Overage',
            width: 100,
            valueFormatter: (v) => (Number(v) > 0 ? formatMoney(v) : '—'),
        },
        {
            field: 'statusLabel',
            headerName: 'Status',
            width: 110,
            renderCell: (p) => (
                <Chip
                    label={p.value}
                    color={p.row.status === 'ACTIVE' ? 'success' : 'warning'}
                    size="small"
                    variant="outlined"
                />
            ),
        },
        {
            field: 'actions',
            headerName: 'Actions',
            width: 220,
            sortable: false,
            renderCell: (p) => (
                <Stack direction="row" spacing={1}>
                    <Button
                        size="small"
                        variant="contained"
                        disabled={p.row.status === 'ACTIVE' || paying === p.row.id}
                        onClick={() => handlePay(p.row.id)}
                        startIcon={<CreditCard />}
                    >
                        {p.row.status === 'ACTIVE' ? 'Paid' : paying === p.row.id ? '…' : 'Pay'}
                    </Button>
                    <Button
                        size="small"
                        variant="outlined"
                        href={p.row.invoiceUrl}
                        target="_blank"
                        startIcon={<OpenInNew />}
                    >
                        Invoice
                    </Button>
                </Stack>
            ),
        },
    ];

    const statusColor =
        school.subscriptionStatus === 'ACTIVE' || school.subscriptionStatus === 'TRIALING'
            ? 'success'
            : school.subscriptionStatus === 'PAST_DUE'
              ? 'warning'
              : 'error';

    return (
        <Container maxWidth="xl" sx={{ mt: 4, mb: 4 }} component={motion.div} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <Box mb={4} display="flex" justifyContent="space-between" alignItems="flex-start" flexWrap="wrap" gap={2}>
                <Box>
                    <Typography variant="h4" fontWeight="bold">
                        Subscription
                    </Typography>
                    <Typography color="text.secondary">
                        Manage your BrightCampus platform license and billing.
                    </Typography>
                </Box>
            </Box>

            {message && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setMessage('')}>{message}</Alert>}
            {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}

            {data.trialDaysLeft !== null && (
                <Alert severity={data.trialDaysLeft <= 3 ? 'warning' : 'info'} sx={{ mb: 3 }}>
                    {data.trialDaysLeft > 0
                        ? `Free trial — ${data.trialDaysLeft} day(s) remaining. Your first invoice will be issued after the trial.`
                        : 'Your free trial has ended. Please pay any outstanding invoice to keep your school active.'}
                </Alert>
            )}

            <Grid container spacing={3}>
                <Grid size={{ xs: 12, md: 6 }}>
                    <Card sx={{ height: '100%' }}>
                        <CardContent>
                            <Box display="flex" justifyContent="space-between" alignItems="center" mb={2}>
                                <Typography variant="h6" fontWeight="bold">
                                    Your price
                                </Typography>
                                <Chip label={pro?.active ? 'Pro' : 'Standard'} color="primary" size="small" />
                            </Box>
                            <Typography variant="h3" fontWeight="bold" gutterBottom>
                                {formatMoney(pricing.effectiveMonthlyFee)}
                                <Typography component="span" variant="subtitle1" color="text.secondary">
                                    {' '}
                                    /month
                                </Typography>
                            </Typography>
                            <Typography variant="body2" color="text.secondary" gutterBottom>
                                {pricing.perLearner
                                    ? `${usage.learnerCount} active learner${usage.learnerCount === 1 ? '' : 's'} × ${formatMoney(pricing.pricePerLearner)} per learner per month.`
                                    : 'A flat monthly fee agreed with BrightCampus.'}
                                {pro?.active && !pro.freeUntil && ` Pro adds ${formatMoney(pro.monthlyFee)} (${formatMoney(pro.pricePerLearner)} per learner).`}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" display="block" mb={2}>
                                Learners who have left or been deactivated are not charged.
                            </Typography>
                            <Divider sx={{ my: 2 }} />
                            <Typography variant="subtitle2" fontWeight={700} gutterBottom>
                                Included features
                            </Typography>
                            <Stack direction="row" gap={0.5} flexWrap="wrap">
                                {pricing.features.map((f) => (
                                    <Chip key={f.key} label={f.label} size="small" variant="outlined" />
                                ))}
                            </Stack>
                        </CardContent>
                    </Card>
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                    <Card sx={{ height: '100%' }}>
                        <CardContent>
                            <Typography variant="h6" fontWeight="bold" gutterBottom>
                                Subscription status
                            </Typography>
                            <Stack direction="row" spacing={2} alignItems="center" mt={2}>
                                {school.isActive && school.subscriptionStatus !== 'SUSPENDED' ? (
                                    <CheckCircleOutline color="success" sx={{ fontSize: 40 }} />
                                ) : (
                                    <ErrorOutline color="error" sx={{ fontSize: 40 }} />
                                )}
                                <Box>
                                    <Typography variant="h6" color={`${statusColor}.main`}>
                                        {data.statusLabel}
                                    </Typography>
                                    <Typography variant="body2" color="text.secondary">
                                        {school.currentPeriodEnd
                                            ? `Current period ends ${formatDate(school.currentPeriodEnd)}`
                                            : school.subscriptionStatus === 'TRIALING'
                                              ? 'Trial period active'
                                              : 'Manage payment below'}
                                    </Typography>
                                </Box>
                            </Stack>

                            <Paper variant="outlined" sx={{ p: 2, mt: 3, bgcolor: 'action.hover' }}>
                                <Typography variant="subtitle2" fontWeight={700} gutterBottom>
                                    Estimated next invoice
                                </Typography>
                                <List dense disablePadding>
                                    <ListItem disableGutters>
                                        <ListItemText
                                            primary={pricing.perLearner ? `${usage.learnerCount} learners × ${formatMoney(pricing.pricePerLearner)}` : 'Flat monthly fee'}
                                            secondary={formatMoney(estimate.baseAmount)}
                                        />
                                    </ListItem>
                                    {estimate.proAmount > 0 && (
                                        <ListItem disableGutters>
                                            <ListItemText primary="Pro (AI features)" secondary={formatMoney(estimate.proAmount)} />
                                        </ListItem>
                                    )}
                                    <ListItem disableGutters>
                                        <ListItemText
                                            primary={<Typography fontWeight={700}>Estimated total</Typography>}
                                            secondary={formatMoney(estimate.totalAmount)}
                                        />
                                    </ListItem>
                                </List>
                                <Typography variant="caption" color="text.secondary">
                                    Worked out from today&apos;s active learners. The invoice uses the count on the day it is issued.
                                </Typography>
                            </Paper>

                            {data.openBill && (
                                <Button
                                    fullWidth
                                    variant="contained"
                                    sx={{ mt: 2 }}
                                    onClick={() => handlePay(data.openBill!.id)}
                                    disabled={paying === data.openBill.id}
                                >
                                    Pay open invoice — R {data.openBill.totalAmount.toFixed(2)}
                                </Button>
                            )}
                        </CardContent>
                    </Card>
                </Grid>

                {pro && (
                    <Grid size={{ xs: 12 }}>
                        <Card>
                            <CardContent>
                                <Box display="flex" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={2}>
                                    <Box sx={{ maxWidth: 720 }}>
                                        <Typography variant="h6" fontWeight="bold">BrightCampus Pro</Typography>
                                        <Typography variant="body2" color="text.secondary">
                                            Teachers draft quizzes, tests, exam papers, lesson plans, worksheets and homework with AI, based on your school&apos;s own lesson documents. Staff can draft notices with it too, and ask the Ask BrightCampus chat for help with a topic, with the app or, if you turn that on, about your school&apos;s records.
                                            {pro.active
                                                ? ` Your staff share ${pro.monthlyDrafts} AI drafts a month (a test or exam uses 2, and ${CHAT_QUESTIONS_PER_DRAFT} chat questions use 1, or 1 each when they look things up).${pro.freeUntil ? ` Pro is free until ${new Date(pro.freeUntil).toLocaleDateString('en-ZA')}, then ${formatMoney(pro.monthlyFee)} a month at your current size.` : ''}`
                                                : ` ${formatMoney(pro.pricePerLearner)} more per learner a month: ${formatMoney(pro.monthlyFee)} for your ${usage.learnerCount} learners, with ${pro.monthlyDrafts} AI drafts a month to share (a test or exam uses 2, and ${CHAT_QUESTIONS_PER_DRAFT} chat questions use 1, or 1 each when they look things up).`}
                                        </Typography>
                                        {!pro.active && (
                                            <Typography variant="caption" color="text.secondary">
                                                It is added to your next monthly invoice after BrightCampus turns it on.
                                            </Typography>
                                        )}
                                    </Box>
                                    {pro.active ? (
                                        <Chip label="On" color="success" />
                                    ) : (
                                        <Button variant="contained" onClick={askForPro} disabled={askingPro || pro.requested}>
                                            {pro.requested ? 'Requested' : 'Ask for Pro'}
                                        </Button>
                                    )}
                                </Box>
                            </CardContent>
                        </Card>
                    </Grid>
                )}

                <Grid size={{ xs: 12 }}>
                    <Paper sx={{ p: 2 }}>
                        <Typography variant="h6" fontWeight="bold" gutterBottom sx={{ p: 1 }}>
                            BrightCampus invoices
                        </Typography>
                        <Box sx={{ height: 420, width: '100%' }}>
                            <DataGrid rows={billings} columns={columns} getRowId={(r) => r.id} disableRowSelectionOnClick />
                        </Box>
                    </Paper>
                </Grid>
            </Grid>

        </Container>
    );
}
