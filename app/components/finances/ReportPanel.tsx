'use client';

import { useMemo, useState } from 'react';
import { Box, Button, FormControl, InputLabel, MenuItem, Select, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { FileDownload, Print } from '@mui/icons-material';
import { useThemeContext } from '@/app/theme/ThemeContext';
import { useFeedback } from '@/app/components/ui/Feedback';
import { useExcelDownload } from '@/app/components/useExcelDownload';
import type { FinanceYear } from '@/lib/finances';
import { financeSheets, supplierTotals } from '@/lib/finance-export';
import { buildReport, monthTotals, sum, type ReportRow, type ReportSection } from '@/lib/finance-math';
import { MONTHS } from '@/lib/fees-math';
import { formatDate } from '@/lib/format';
import { cents } from './shared';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const cell = { whiteSpace: 'nowrap' } as const;

function Left({ row, expense }: { row: ReportRow; expense: boolean }) {
    if (row.left == null) return <>—</>;
    if (row.left >= 0) return <>{cents(row.left)}</>;
    return <Box component="span" sx={expense ? { color: 'error.dark', fontWeight: 700 } : undefined}>{cents(-row.left)} {expense ? 'over' : 'more'}</Box>;
}

function Section({ section, kind, month, year }: { section: ReportSection; kind: 'INCOME' | 'EXPENSE'; month: number | null; year: number }) {
    const expense = kind === 'EXPENSE';
    const row = (r: ReportRow, total = false) => (
        <TableRow key={r.key} sx={total ? { '& td': { fontWeight: 800, borderTop: 2, borderTopColor: 'text.primary' } } : undefined}>
            <TableCell>{r.name}</TableCell>
            {month && <TableCell align="right" sx={cell}>{cents(r.month!)}</TableCell>}
            <TableCell align="right" sx={cell}>{cents(r.toDate)}</TableCell>
            <TableCell align="right" sx={cell}>{r.budget == null ? '—' : cents(r.budget)}</TableCell>
            <TableCell align="right" sx={cell}><Left row={r} expense={expense} /></TableCell>
            <TableCell align="right" sx={cell}>{r.percent == null ? '—' : `${String(r.percent).replace('.', ',')}%`}</TableCell>
        </TableRow>
    );
    return (
        <Box sx={{ overflowX: 'auto', mb: 3 }}>
            <Table size="small">
                <TableHead>
                    <TableRow sx={{ '& th': { fontWeight: 700 } }}>
                        <TableCell sx={{ width: '32%' }}>{expense ? 'Money out' : 'Money in'}</TableCell>
                        {month && <TableCell align="right">{MONTH_NAMES[month - 1]}</TableCell>}
                        <TableCell align="right">{month ? (month === 1 ? 'Year to date' : `January to ${MONTH_NAMES[month - 1]}`) : expense ? 'Spent' : 'Received'}</TableCell>
                        <TableCell align="right">Budget {year}</TableCell>
                        <TableCell align="right">{expense ? 'Left to spend' : 'Still to come'}</TableCell>
                        <TableCell align="right">Of budget</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {section.rows.map((r) => row(r))}
                    {row(section.total, true)}
                </TableBody>
            </Table>
        </Box>
    );
}

/** Money in and out for a month or the whole year against the budget: print it or download it for the governing body. */
export default function ReportPanel({ data }: { data: FinanceYear }) {
    const { schoolName } = useThemeContext();
    const { toast } = useFeedback();
    const excel = useExcelDownload();
    const [month, setMonth] = useState(0);
    const chosen = month || null;
    const report = useMemo(() => buildReport(data.lines, chosen), [data, chosen]);
    const months = useMemo(() => monthTotals(data.lines), [data]);
    const suppliers = useMemo(() => supplierTotals(data.entries, chosen), [data, chosen]);
    const period = chosen ? `${MONTH_NAMES[chosen - 1]} ${data.year}` : String(data.year);
    const running = data.today.startsWith(`${data.year}-`) && (!chosen || Number(data.today.slice(5, 7)) === chosen);
    const counted = data.entries.filter((e) => !chosen || Number(e.date.slice(5, 7)) === chosen);
    const noSlip = counted.filter((e) => e.kind === 'EXPENSE' && !e.cancelled && !e.slipUrl).length;
    const cancelled = counted.filter((e) => e.cancelled).length;
    const net = (label: string, value: number) => (
        <Typography variant="h6" fontWeight={800}>{label}: {value === 0 ? 'money in and money out are equal' : value > 0 ? `${cents(value)} more came in than went out` : `${cents(-value)} more went out than came in`}</Typography>
    );

    const download = () =>
        excel({ fileName: `School finances ${period}`, sheets: financeSheets(data, chosen) }).catch(() => toast('Could not prepare the download', { severity: 'error' }));

    return (
        <Box>
            <Box display="flex" gap={1.5} flexWrap="wrap" alignItems="center" mb={3} className="no-print">
                <FormControl size="small" sx={{ minWidth: 170 }}>
                    <InputLabel id="report-period">Period</InputLabel>
                    <Select labelId="report-period" value={month} label="Period" onChange={(e) => setMonth(Number(e.target.value))}>
                        <MenuItem value={0}>Whole of {data.year}</MenuItem>
                        {MONTH_NAMES.map((m, i) => <MenuItem key={m} value={i + 1}>{m} {data.year}</MenuItem>)}
                    </Select>
                </FormControl>
                <Button variant="contained" startIcon={<Print />} onClick={() => window.print()}>Print</Button>
                <Button variant="outlined" startIcon={<FileDownload />} onClick={download}>Download Excel</Button>
            </Box>

            <Box id="finance-report">
                <Typography variant="overline" color="text.secondary">{schoolName}</Typography>
                <Typography variant="h5" fontWeight={800}>Money in and money out, {period}</Typography>
                <Typography variant="body2" color="text.secondary" mb={2}>
                    {running ? `Up to ${formatDate(data.today)}. ` : ''}Money is counted on the day it was received or paid. Fees billed but not yet paid are not included.
                </Typography>

                <Section section={report.income} kind="INCOME" month={chosen} year={data.year} />
                <Section section={report.expense} kind="EXPENSE" month={chosen} year={data.year} />

                <Box mb={3} sx={{ breakInside: 'avoid' }}>
                    {chosen && net(MONTH_NAMES[chosen - 1], report.net.month!)}
                    {net(chosen ? 'Year to date' : String(data.year), report.net.toDate)}
                    <Typography variant="body2" color="text.secondary">This is the difference for the period, not the balance in the bank.</Typography>
                </Box>

                {!chosen && (
                    <Box sx={{ overflowX: 'auto', mb: 3, breakInside: 'avoid' }}>
                        <Typography fontWeight={800} mb={0.5}>Month by month</Typography>
                        <Table size="small">
                            <TableHead>
                                <TableRow sx={{ '& th': { fontWeight: 700 } }}><TableCell>Month</TableCell><TableCell align="right">Money in</TableCell><TableCell align="right">Money out</TableCell><TableCell align="right">Difference</TableCell></TableRow>
                            </TableHead>
                            <TableBody>
                                {months.map((m) => (
                                    <TableRow key={m.month}>
                                        <TableCell>{MONTHS[m.month - 1]}</TableCell><TableCell align="right" sx={cell}>{cents(m.in)}</TableCell><TableCell align="right" sx={cell}>{cents(m.out)}</TableCell>
                                        <TableCell align="right" sx={{ ...cell, color: m.net < 0 ? 'error.dark' : undefined }}>{cents(m.net)}</TableCell>
                                    </TableRow>
                                ))}
                                <TableRow sx={{ '& td': { fontWeight: 800, borderTop: 2, borderTopColor: 'text.primary' } }}>
                                    <TableCell>Total</TableCell><TableCell align="right" sx={cell}>{cents(sum(months.map((m) => m.in)))}</TableCell><TableCell align="right" sx={cell}>{cents(sum(months.map((m) => m.out)))}</TableCell>
                                    <TableCell align="right" sx={cell}>{cents(sum(months.map((m) => m.net)))}</TableCell>
                                </TableRow>
                            </TableBody>
                        </Table>
                    </Box>
                )}

                {suppliers.length > 0 && (
                    <Box sx={{ overflowX: 'auto', mb: 3, breakInside: 'avoid' }}>
                        <Typography fontWeight={800} mb={0.5}>{suppliers.length > 10 ? 'Ten biggest suppliers' : 'Suppliers'}</Typography>
                        <Table size="small">
                            <TableHead><TableRow sx={{ '& th': { fontWeight: 700 } }}><TableCell>Paid to</TableCell><TableCell align="right">Payments</TableCell><TableCell align="right">Total</TableCell></TableRow></TableHead>
                            <TableBody>
                                {suppliers.slice(0, 10).map((s) => <TableRow key={s.name}><TableCell>{s.name}</TableCell><TableCell align="right">{s.count}</TableCell><TableCell align="right" sx={cell}>{cents(s.cents)}</TableCell></TableRow>)}
                            </TableBody>
                        </Table>
                    </Box>
                )}

                <Typography variant="body2" color="text.secondary">
                    {noSlip ? `${noSlip} expense${noSlip === 1 ? ' has' : 's have'} no slip attached. ` : ''}
                    {cancelled ? `${cancelled} cancelled entr${cancelled === 1 ? 'y is' : 'ies are'} not counted. ` : ''}
                    Made with BrightCampus on {formatDate(data.today)}. These figures have not been audited.
                </Typography>
            </Box>

            <style>{`
                @media print {
                    body * { visibility: hidden; }
                    #finance-report, #finance-report * { visibility: visible; color: #000 !important; }
                    #finance-report { position: absolute; left: 0; top: 0; width: 100%; }
                    #finance-report td, #finance-report th { padding: 3px 6px; font-size: 9.5pt; }
                    @page { size: A4; margin: 14mm; }
                }
            `}</style>
        </Box>
    );
}
