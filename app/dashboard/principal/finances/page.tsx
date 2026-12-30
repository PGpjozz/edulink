'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Container, FormControl, InputLabel, LinearProgress, MenuItem, Paper, Select, Tab, Tabs, Typography } from '@mui/material';
import PageHeader from '@/app/components/ui/PageHeader';
import PageTransition from '@/app/components/ui/PageTransition';
import ReportPanel from '@/app/components/finances/ReportPanel';
import EntriesPanel from '@/app/components/finances/EntriesPanel';
import BudgetPanel from '@/app/components/finances/BudgetPanel';
import CategoriesPanel from '@/app/components/finances/CategoriesPanel';
import { cents } from '@/app/components/finances/shared';
import type { FinanceYear } from '@/lib/finances';
import { buildReport } from '@/lib/finance-math';

function Tile({ label, value, note, color }: { label: string; value: string; note?: string; color?: string }) {
    return (
        <Paper variant="outlined" sx={{ p: { xs: 1.5, sm: 2 }, borderRadius: 2 }}>
            <Typography variant="caption" color="text.secondary" fontWeight={700} sx={{ textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</Typography>
            <Typography variant="h5" fontWeight={800} sx={{ color, fontSize: { xs: '1.05rem', sm: '1.5rem' } }}>{value}</Typography>
            {note && <Typography variant="caption" color="text.secondary">{note}</Typography>}
        </Paper>
    );
}

export default function SchoolFinancesPage() {
    const [tab, setTab] = useState('report');
    const [year, setYear] = useState<number | null>(null);
    const [data, setData] = useState<FinanceYear | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const latest = useRef(0);

    const load = useCallback((y: number | null) => {
        const mine = ++latest.current; // Only the newest answer counts, so a slow one never shows another year's money.
        setLoading(true);
        fetch(`/api/finances${y ? `?year=${y}` : ''}`, { cache: 'no-store' })
            .then(async (r) => {
                const d = await r.json().catch(() => ({}));
                if (!r.ok) throw new Error(d.error || 'Could not load the school finances');
                return d as FinanceYear;
            })
            .then((d) => { if (mine === latest.current) { setData(d); setYear(d.year); setError(''); } })
            .catch((e) => { if (mine === latest.current) setError(e instanceof Error ? e.message : 'Could not load the school finances'); })
            .finally(() => { if (mine === latest.current) setLoading(false); });
    }, []);
    useEffect(() => { load(null); }, [load]);

    const report = data ? buildReport(data.lines, null) : null;
    const reload = (y?: number) => load(y ?? data?.year ?? null);

    return (
        <PageTransition>
            <Container maxWidth="xl" sx={{ pb: 6 }}>
                <PageHeader title="School finances" subtitle="What comes in, what goes out, and how it compares with the budget."
                    actions={data && (
                        <FormControl size="small" sx={{ minWidth: 110 }}>
                            <InputLabel id="finance-year">Year</InputLabel>
                            <Select labelId="finance-year" value={year ?? data.year} label="Year" onChange={(e) => { setYear(Number(e.target.value)); load(Number(e.target.value)); }}>
                                {data.years.map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
                            </Select>
                        </FormControl>
                    )} />
                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                {loading && <LinearProgress sx={{ mb: 2 }} />}

                {data && report && (
                    <>
                        <Box display="grid" gridTemplateColumns={{ xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' }} gap={1.5} mb={2} className="no-print">
                            <Tile label={`Money in, ${data.year}`} value={cents(report.income.total.toDate)} note={`School fees ${cents(report.income.rows.find((r) => r.key === 'FEES')?.toDate ?? 0)}`} />
                            <Tile label={`Money out, ${data.year}`} value={cents(report.expense.total.toDate)} />
                            <Tile label="Difference" value={cents(report.net.toDate)} color={report.net.toDate === 0 ? undefined : report.net.toDate < 0 ? 'error.dark' : 'success.dark'} note={report.net.toDate === 0 ? undefined : report.net.toDate < 0 ? 'More went out than came in' : 'More came in than went out'} />
                            <Tile label="Budget left to spend" value={report.expense.total.left == null ? 'No budget' : cents(report.expense.total.left)} color={(report.expense.total.left ?? 0) < 0 ? 'error.dark' : undefined}
                                note={report.expense.total.budget == null ? 'Set one under Budget' : `Of ${cents(report.expense.total.budget)}`} />
                        </Box>
                        <Paper variant="outlined" sx={{ borderRadius: 2 }}>
                            <Tabs value={tab} onChange={(_e, v) => setTab(v)} variant="scrollable" scrollButtons="auto" sx={{ borderBottom: 1, borderColor: 'divider', px: 1 }}>
                                <Tab value="report" label="Report" />
                                <Tab value="expenses" label="Expenses" />
                                <Tab value="income" label="Other income" />
                                <Tab value="budget" label="Budget" />
                                <Tab value="categories" label="Categories" />
                            </Tabs>
                            <Box sx={{ p: 2 }} key={data.year}>
                                {tab === 'report' && <ReportPanel data={data} />}
                                {tab === 'expenses' && <EntriesPanel key="e" kind="EXPENSE" data={data} onChanged={reload} />}
                                {tab === 'income' && <EntriesPanel key="i" kind="INCOME" data={data} onChanged={reload} />}
                                {/* Kept open behind the other tabs, so a half-typed budget is not lost. */}
                                <Box hidden={tab !== 'budget'}><BudgetPanel data={data} onChanged={() => reload()} /></Box>
                                {tab === 'categories' && <CategoriesPanel data={data} onChanged={() => reload()} />}
                            </Box>
                        </Paper>
                    </>
                )}
            </Container>
        </PageTransition>
    );
}
