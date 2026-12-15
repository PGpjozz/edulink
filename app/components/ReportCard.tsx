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
    Divider,
    Button,
    Grid,
    Stack,
    useTheme,
    alpha,
} from '@mui/material';
import { Print, CalendarMonth } from '@mui/icons-material';
import { BRAND } from '@/lib/branding';
import { formatDate } from '@/lib/format';

interface ReportCardProps {
    data: any;
}

export default function ReportCard({ data }: ReportCardProps) {
    const theme = useTheme();

    if (!data) return null;

    const scoreBg = (avg: number | null) =>
        avg == null
            ? theme.palette.action.hover
            : avg >= 50 ? alpha(theme.palette.success.main, 0.12) : alpha(theme.palette.error.main, 0.12);
    const scoreColor = (avg: number | null) =>
        avg == null
            ? theme.palette.text.secondary
            : avg >= 50 ? theme.palette.success.dark : theme.palette.error.dark;

    return (
        <Paper
            id="report-card"
            sx={{
                p: { xs: 3, md: 8 },
                borderRadius: 4,
                boxShadow: theme.shadows[4],
                maxWidth: 1000,
                mx: 'auto',
                bgcolor: 'background.paper',
                position: 'relative',
                overflow: 'hidden',
                border: 1,
                borderColor: 'divider',
            }}
        >
            <Box
                sx={{
                    position: 'absolute',
                    top: 0,
                    right: 0,
                    width: 300,
                    height: 300,
                    background: `radial-gradient(circle, ${alpha(theme.palette.primary.main, 0.06)} 0%, transparent 70%)`,
                    zIndex: 0,
                }}
            />

            <Box display="flex" justifyContent="space-between" alignItems="flex-start" mb={6} sx={{ position: 'relative', zIndex: 1 }}>
                <Box>
                    <Box display="flex" alignItems="center" gap={2} mb={1}>
                        {data.learner.schoolLogoUrl && (
                            <Box
                                component="img"
                                src={data.learner.schoolLogoUrl}
                                alt={`${data.learner.schoolName} logo`}
                                sx={{ height: 72, width: 72, objectFit: 'contain' }}
                            />
                        )}
                        <Box>
                            <Typography variant="h4" fontWeight="900" color="text.primary">
                                {data.learner.schoolName}
                            </Typography>
                            <Typography variant="h6" color="primary" fontWeight="bold">
                                Learner Report
                            </Typography>
                        </Box>
                    </Box>
                </Box>
                <Box textAlign="right">
                    <Typography variant="h6" fontWeight="bold">{data.term ?? 'Current term'}</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.5 }}>
                        <CalendarMonth fontSize="small" /> Issued: {formatDate(new Date())}
                    </Typography>
                </Box>
            </Box>

            <Divider sx={{ mb: 6, opacity: 0.6 }} />

            <Grid container spacing={4} sx={{ mb: 8, position: 'relative', zIndex: 1 }}>
                <Grid size={{ xs: 12, md: 7 }}>
                    <Typography variant="overline" color="primary" sx={{ fontWeight: '900', letterSpacing: 2 }}>
                        LEARNER IDENTITY
                    </Typography>
                    <Typography variant="h4" fontWeight="800" sx={{ mt: 1 }}>
                        {data.learner.name}
                    </Typography>
                    <Typography variant="h6" color="text.secondary">
                        Grade {data.learner.grade} &bull; {data.learner.className}
                    </Typography>
                </Grid>
                <Grid size={{ xs: 12, md: 5 }}>
                    <Box sx={{ bgcolor: 'action.hover', p: 3, borderRadius: 3, border: 1, borderColor: 'divider' }}>
                        <Stack spacing={1}>
                            <Box display="flex" justifyContent="space-between">
                                <Typography variant="body2" color="text.secondary">Attendance Rate</Typography>
                                <Typography variant="h6" fontWeight="bold">
                                    {data.stats.attendanceRate == null ? 'Not recorded' : `${data.stats.attendanceRate}%`}
                                </Typography>
                            </Box>
                            <Box display="flex" justifyContent="space-between">
                                <Typography variant="body2" color="text.secondary">Academic Average</Typography>
                                <Typography variant="h6" fontWeight="bold" color="primary">
                                    {data.stats.overallAverage == null ? 'No marks yet' : `${data.stats.overallAverage}%`}
                                </Typography>
                            </Box>
                        </Stack>
                    </Box>
                </Grid>
            </Grid>

            {/* Phones: one card per subject. Printing always uses the table. */}
            <Stack spacing={1.5} sx={{ mb: 6, display: { xs: 'flex', sm: 'none' }, '@media print': { display: 'none' }, position: 'relative', zIndex: 1 }}>
                {data.subjects.map((sub: any) => (
                    <Box key={sub.subjectId ?? sub.subjectName} sx={{ border: 1, borderColor: 'divider', borderRadius: 2, p: 2 }}>
                        <Box display="flex" justifyContent="space-between" alignItems="center" gap={1}>
                            <Box minWidth={0}>
                                <Typography fontWeight={700}>{sub.subjectName}</Typography>
                                <Typography variant="caption" color="text.secondary">
                                    {sub.level != null ? `CAPS level ${sub.level}` : 'No level yet'}
                                </Typography>
                            </Box>
                            <Box
                                sx={{
                                    px: 1.5,
                                    py: 0.5,
                                    borderRadius: 2,
                                    bgcolor: scoreBg(sub.average),
                                    color: scoreColor(sub.average),
                                    fontWeight: 800,
                                    whiteSpace: 'nowrap',
                                }}
                            >
                                {sub.average != null ? `${sub.average}%` : 'No marks'}
                            </Box>
                        </Box>
                        {(sub.comment || sub.descriptor) && (
                            <Typography variant="body2" color={sub.comment ? 'text.primary' : 'text.secondary'} fontStyle={sub.comment ? 'normal' : 'italic'} mt={1}>
                                {sub.comment || sub.descriptor}
                            </Typography>
                        )}
                    </Box>
                ))}
            </Stack>

            <TableContainer
                component={Box}
                sx={{ mb: 8, position: 'relative', zIndex: 1, display: { xs: 'none', sm: 'block' }, '@media print': { display: 'block' } }}
            >
                <Table>
                    <TableHead>
                        <TableRow>
                            <TableCell sx={{ fontWeight: '900', color: 'text.secondary', fontSize: '0.8rem', textTransform: 'uppercase' }}>
                                Subject
                            </TableCell>
                            <TableCell align="center" sx={{ fontWeight: '900', color: 'text.secondary', fontSize: '0.8rem', textTransform: 'uppercase' }}>
                                CAPS level
                            </TableCell>
                            <TableCell align="center" sx={{ fontWeight: '900', color: 'text.secondary', fontSize: '0.8rem', textTransform: 'uppercase' }}>
                                Mark (%)
                            </TableCell>
                            <TableCell sx={{ fontWeight: '900', color: 'text.secondary', fontSize: '0.8rem', textTransform: 'uppercase' }}>
                                Teacher&apos;s comment
                            </TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {data.subjects.map((sub: any) => (
                            <TableRow key={sub.subjectId ?? sub.subjectName} sx={{ '&:last-child td': { border: 0 } }}>
                                <TableCell sx={{ fontWeight: '700', py: 3 }}>{sub.subjectName}</TableCell>
                                <TableCell align="center" sx={{ fontWeight: 700 }}>
                                    {sub.level != null ? `Level ${sub.level}` : '—'}
                                </TableCell>
                                <TableCell align="center">
                                    <Box
                                        sx={{
                                            display: 'inline-block',
                                            px: 2,
                                            py: 0.5,
                                            borderRadius: 2,
                                            bgcolor: scoreBg(sub.average),
                                            color: scoreColor(sub.average),
                                            fontWeight: '800',
                                        }}
                                    >
                                        {sub.average != null ? `${sub.average}%` : 'No marks'}
                                    </Box>
                                </TableCell>
                                <TableCell sx={{ fontSize: '0.95rem' }}>
                                    {sub.comment ? (
                                        sub.comment
                                    ) : (
                                        <Typography component="span" variant="body2" color="text.secondary" fontStyle="italic">
                                            {sub.descriptor ?? ''}
                                        </Typography>
                                    )}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </TableContainer>

            {data.generalComment && (
                <Box sx={{ mb: 6, p: 3, borderRadius: 2, border: 1, borderColor: 'divider', position: 'relative', zIndex: 1 }}>
                    <Typography variant="overline" color="primary" sx={{ fontWeight: 900, letterSpacing: 2 }}>
                        Class teacher&apos;s comment
                    </Typography>
                    <Typography variant="body1" sx={{ mt: 1 }}>{data.generalComment}</Typography>
                </Box>
            )}

            <Box mt={10} display="flex" justifyContent="space-between" alignItems="flex-end" gap={2} sx={{ position: 'relative', zIndex: 1 }}>
                <Box borderTop={2} borderColor="divider" px={2} pt={2} width={220} textAlign="center">
                    <Typography variant="body2" fontWeight="bold">{data.classTeacher ?? '\u00a0'}</Typography>
                    <Typography variant="caption" color="text.secondary">Class teacher</Typography>
                </Box>

                <Box
                    sx={{ width: 140, height: 100, border: '1px dashed', borderColor: 'divider', borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                    <Typography variant="caption" color="text.disabled">School stamp</Typography>
                </Box>

                <Box borderTop={2} borderColor="divider" px={2} pt={2} width={220} textAlign="center">
                    <Typography variant="body2" fontWeight="bold">{data.principal ?? '\u00a0'}</Typography>
                    <Typography variant="caption" color="text.secondary">Principal</Typography>
                </Box>
            </Box>

            <Typography variant="caption" color="text.disabled" display="block" textAlign="center" mt={6}>
                Marks are weighted term marks. CAPS levels: 7 (80–100%), 6 (70–79%), 5 (60–69%), 4 (50–59%), 3 (40–49%), 2 (30–39%), 1 (0–29%).
                Produced with {BRAND.name}.
            </Typography>

            <Box mt={8} display="flex" justifyContent="center" className="no-print" sx={{ position: 'relative', zIndex: 2 }}>
                <Button
                    variant="contained"
                    size="large"
                    startIcon={<Print />}
                    onClick={() => window.print()}
                    sx={{ borderRadius: 3, px: 6, py: 1.5, fontWeight: 'bold' }}
                >
                    Print or save as PDF
                </Button>
            </Box>

            <style>{`
                @media print {
                    @page { size: A4; margin: 20mm; }
                    .no-print { display: none !important; }
                    body { background: white !important; -webkit-print-color-adjust: exact; }
                    body * { visibility: hidden; }
                    #report-card, #report-card * { visibility: visible; }
                    #report-card { 
                        position: absolute; 
                        left: 0; top: 0; 
                        width: 100%; 
                        box-shadow: none !important; 
                        border: none !important;
                        padding: 0 !important;
                    }
                }
            `}</style>
        </Paper>
    );
}
