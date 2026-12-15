'use client';

import {
    Box,
    Paper,
    Typography,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TableFooter,
    Stack,
    useTheme,
    alpha,
} from '@mui/material';
import { ArrowDropDown, ArrowDropUp } from '@mui/icons-material';
import { BRAND } from '@/lib/branding';
import { formatDate } from '@/lib/format';
import { combineReport, capsLevelFor, LEVEL_WORDS, type ReportColumn } from '@/lib/report-combine';

export type { ReportPeriodData, ReportColumn, ReportSubjectRow } from '@/lib/report-combine';
export { combineReport, capsLevelFor } from '@/lib/report-combine';

const pct = (n: number | null) => (n == null ? '—' : `${n}%`);

export default function ReportCard({ columns }: { columns: ReportColumn[] }) {
    const theme = useTheme();
    if (!columns.length) return null;

    const first = columns[0].data;
    const report = combineReport(columns);
    const periodTitle = columns.map((c) => c.label).join(' · ');

    const markColor = (m: number | null) =>
        m == null ? theme.palette.text.disabled : m >= 50 ? theme.palette.success.dark : m >= 40 ? theme.palette.warning.dark : theme.palette.error.dark;
    const markBg = (m: number | null) =>
        m == null ? 'transparent' : alpha(m >= 50 ? theme.palette.success.main : m >= 40 ? theme.palette.warning.main : theme.palette.error.main, 0.1);
    const head = { fontWeight: 800, fontSize: '0.72rem', letterSpacing: 0.5, textTransform: 'uppercase' as const, color: theme.palette.primary.contrastText, bgcolor: 'primary.main', py: 1.25, borderBottom: 'none' };

    const tiles: { label: string; value: string; note?: string; color?: string }[] = [
        { label: 'Average', value: pct(report.latestAverage), note: columns[columns.length - 1].label, color: markColor(report.latestAverage) },
        {
            label: 'Attendance',
            value: pct(report.latestAttendance),
            note: columns[columns.length - 1].data.stats.daysMarked
                ? `${columns[columns.length - 1].data.stats.daysAbsent ?? 0} days absent`
                : 'Not recorded',
        },
        { label: 'Best subject', value: report.best ? report.best.name : '—', note: report.best ? pct(report.best.latest) : undefined },
        {
            label: 'Below 50%',
            value: String(report.below50.length),
            note: report.below50.length ? report.below50.map((r) => r.name).slice(0, 3).join(', ') + (report.below50.length > 3 ? '…' : '') : 'None',
            color: report.below50.length ? theme.palette.error.dark : theme.palette.success.dark,
        },
    ];

    return (
        <Paper
            id="report-card"
            variant="outlined"
            sx={{ p: { xs: 2.5, md: 6 }, borderRadius: 3, maxWidth: 1050, mx: 'auto', bgcolor: 'background.paper' }}
        >
            {/* Header */}
            <Box display="flex" justifyContent="space-between" alignItems="flex-start" gap={2} flexWrap="wrap" pb={2} sx={{ borderBottom: 3, borderColor: 'primary.main' }}>
                <Box display="flex" alignItems="center" gap={2}>
                    {first.learner.schoolLogoUrl && (
                        <Box component="img" src={first.learner.schoolLogoUrl} alt="" sx={{ height: 64, width: 64, objectFit: 'contain' }} />
                    )}
                    <Box>
                        <Typography variant="h5" fontWeight={900} lineHeight={1.2}>{first.learner.schoolName}</Typography>
                        <Typography variant="subtitle1" color="primary" fontWeight={700}>Learner report · {first.period.year}</Typography>
                    </Box>
                </Box>
                <Box textAlign="right">
                    <Typography variant="body2" fontWeight={700}>{periodTitle}</Typography>
                    <Typography variant="caption" color="text.secondary">Issued {formatDate(new Date())}</Typography>
                </Box>
            </Box>

            {/* Learner details */}
            <Box display="grid" gridTemplateColumns={{ xs: '1fr 1fr', md: 'repeat(4, 1fr)' }} gap={2} py={2.5}>
                {[
                    ['Learner', first.learner.name],
                    ['Grade and class', `Grade ${first.learner.grade} · ${first.learner.className}`],
                    ['Class teacher', first.classTeacher ?? '—'],
                    ['Principal', first.principal ?? '—'],
                ].map(([k, v]) => (
                    <Box key={k}>
                        <Typography variant="caption" color="text.secondary" display="block">{k}</Typography>
                        <Typography variant="body1" fontWeight={700}>{v}</Typography>
                    </Box>
                ))}
            </Box>

            {/* Summary */}
            <Box display="grid" gridTemplateColumns={{ xs: '1fr 1fr', md: 'repeat(4, 1fr)' }} gap={1.5} mb={3}>
                {tiles.map((t) => (
                    <Box key={t.label} sx={{ p: 1.75, borderRadius: 2, border: 1, borderColor: 'divider', bgcolor: alpha(theme.palette.primary.main, 0.03), breakInside: 'avoid' }}>
                        <Typography variant="caption" color="text.secondary" fontWeight={700} sx={{ textTransform: 'uppercase', letterSpacing: 0.5 }}>{t.label}</Typography>
                        <Typography variant="h6" fontWeight={800} sx={{ color: t.color, lineHeight: 1.3, wordBreak: 'break-word' }}>{t.value}</Typography>
                        {t.note && <Typography variant="caption" color="text.secondary">{t.note}</Typography>}
                    </Box>
                ))}
            </Box>

            {/* Results */}
            <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 2, mb: 3, overflowX: 'auto' }}>
                <Table size="small" sx={{ '& td, & th': { borderColor: 'divider' } }}>
                    <TableHead>
                        <TableRow>
                            <TableCell sx={head}>Subject</TableCell>
                            {columns.map((c) => (
                                <TableCell key={c.key} align="center" sx={{ ...head, whiteSpace: 'nowrap' }}>
                                    {c.data.period.term != null ? `Term ${c.data.period.term}` : 'Year'}
                                </TableCell>
                            ))}
                            {report.showChange && <TableCell align="center" sx={head}>Change</TableCell>}
                            <TableCell align="center" sx={head}>Level</TableCell>
                            <TableCell sx={{ ...head, minWidth: 220 }}>
                                Comment{columns.length > 1 && report.commentTerm ? ` (${report.commentTerm.split(',')[0]})` : ''}
                            </TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {report.rows.length === 0 && (
                            <TableRow>
                                <TableCell colSpan={columns.length + 4} align="center" sx={{ py: 4, color: 'text.secondary' }}>
                                    No subjects on this report yet.
                                </TableCell>
                            </TableRow>
                        )}
                        {report.rows.map((r, i) => (
                            <TableRow key={r.key} sx={{ bgcolor: i % 2 ? alpha(theme.palette.primary.main, 0.025) : 'transparent', breakInside: 'avoid' }}>
                                <TableCell sx={{ fontWeight: 700 }}>{r.name}</TableCell>
                                {r.marks.map((m, j) => (
                                    <TableCell key={j} align="center" sx={{ whiteSpace: 'nowrap' }}>
                                        <Box component="span" sx={{ px: 1, py: 0.25, borderRadius: 1, fontWeight: 800, color: markColor(m), bgcolor: markBg(m) }}>
                                            {pct(m)}
                                        </Box>
                                    </TableCell>
                                ))}
                                {report.showChange && (
                                    <TableCell align="center" sx={{ whiteSpace: 'nowrap', fontWeight: 700, color: r.change == null || r.change === 0 ? 'text.secondary' : r.change > 0 ? 'success.dark' : 'error.dark' }}>
                                        {r.change == null ? '—' : (
                                            <Box component="span" display="inline-flex" alignItems="center">
                                                {r.change > 0 ? <ArrowDropUp fontSize="small" /> : r.change < 0 ? <ArrowDropDown fontSize="small" /> : null}
                                                {r.change > 0 ? '+' : ''}{r.change}
                                            </Box>
                                        )}
                                    </TableCell>
                                )}
                                <TableCell align="center" sx={{ whiteSpace: 'nowrap' }}>
                                    {r.level == null ? '—' : (
                                        <>
                                            <Typography component="span" fontWeight={800}>{r.level}</Typography>
                                            <Typography component="span" variant="caption" color="text.secondary" display="block">{LEVEL_WORDS[r.level]}</Typography>
                                        </>
                                    )}
                                </TableCell>
                                <TableCell sx={{ fontSize: '0.85rem' }}>
                                    {r.comment ?? <Typography component="span" variant="body2" color="text.disabled">—</Typography>}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                    <TableFooter>
                        <TableRow sx={{ bgcolor: alpha(theme.palette.primary.main, 0.08), '& td': { fontWeight: 800, color: 'text.primary', fontSize: '0.875rem' } }}>
                            <TableCell>Average</TableCell>
                            {columns.map((c) => <TableCell key={c.key} align="center">{pct(c.data.stats.overallAverage)}</TableCell>)}
                            {report.showChange && <TableCell />}
                            <TableCell align="center">{capsLevelFor(report.latestAverage) ?? '—'}</TableCell>
                            <TableCell />
                        </TableRow>
                        <TableRow sx={{ '& td': { color: 'text.primary', fontSize: '0.8rem' } }}>
                            <TableCell sx={{ fontWeight: 700 }}>Attendance</TableCell>
                            {columns.map((c) => (
                                <TableCell key={c.key} align="center" sx={{ whiteSpace: 'nowrap' }}>
                                    {c.data.stats.attendanceRate == null ? '—' : (
                                        <>
                                            <b>{c.data.stats.attendanceRate}%</b>
                                            {c.data.stats.daysMarked ? (
                                                <Typography component="span" variant="caption" color="text.secondary" display="block">
                                                    {c.data.stats.daysAbsent ?? 0} absent · {c.data.stats.daysLate ?? 0} late
                                                </Typography>
                                            ) : null}
                                        </>
                                    )}
                                </TableCell>
                            ))}
                            <TableCell colSpan={report.showChange ? 3 : 2} />
                        </TableRow>
                    </TableFooter>
                </Table>
            </TableContainer>

            {report.generalComment && (
                <Box sx={{ mb: 3, p: 2, borderRadius: 2, borderLeft: 4, borderColor: 'primary.main', bgcolor: alpha(theme.palette.primary.main, 0.04), breakInside: 'avoid' }}>
                    <Typography variant="caption" color="primary" fontWeight={800} sx={{ textTransform: 'uppercase', letterSpacing: 0.5 }}>
                        Class teacher&apos;s comment{columns.length > 1 && report.commentTerm ? ` · ${report.commentTerm}` : ''}
                    </Typography>
                    <Typography variant="body1" sx={{ mt: 0.5 }}>{report.generalComment}</Typography>
                </Box>
            )}

            {/* Signatures */}
            <Box mt={6} display="flex" justifyContent="space-between" alignItems="flex-end" gap={2} sx={{ breakInside: 'avoid' }}>
                {[['Class teacher', first.classTeacher], ['Principal', first.principal], ['Parent', null]].map(([role, name]) => (
                    <Box key={role} borderTop={1.5} borderColor="text.secondary" pt={1} width={200} textAlign="center">
                        <Typography variant="body2" fontWeight={700}>{name ?? ' '}</Typography>
                        <Typography variant="caption" color="text.secondary">{role}</Typography>
                    </Box>
                ))}
            </Box>

            <Stack spacing={0.5} mt={4} sx={{ color: 'text.secondary' }}>
                <Typography variant="caption">
                    CAPS levels: 7 Outstanding (80–100%) · 6 Meritorious (70–79%) · 5 Substantial (60–69%) · 4 Adequate (50–59%) · 3 Moderate (40–49%) · 2 Elementary (30–39%) · 1 Not achieved (0–29%).
                </Typography>
                <Typography variant="caption">
                    Marks are weighted term marks. Change compares the first and last term shown. Produced with {BRAND.name}.
                </Typography>
            </Stack>

            <style>{`
                @media print {
                    @page { size: A4; margin: 14mm; }
                    .no-print { display: none !important; }
                    body { background: white !important; }
                    body * { visibility: hidden; }
                    #report-card, #report-card * { visibility: visible; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                    #report-card { position: absolute; left: 0; top: 0; width: 100%; max-width: none; border: none !important; padding: 0 !important; }
                    #report-card .MuiTableContainer-root { overflow: visible !important; }
                }
            `}</style>
        </Paper>
    );
}
