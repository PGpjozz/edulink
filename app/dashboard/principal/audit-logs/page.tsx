'use client';

import { useState, useEffect } from 'react';
import {
    Container,
    Typography,
    Box,
    Paper,
    Chip,
    CircularProgress,
    Stack,
    IconButton,
    Tooltip,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TablePagination
} from '@mui/material';
import {
    History,
    FilterList,
    GetApp,
    Info,
    Refresh
} from '@mui/icons-material';
import { motion } from 'framer-motion';

import { formatDateTime } from '@/lib/format';
import { useExcelDownload } from '@/app/components/useExcelDownload';

/** Details as readable lines ("title: Maths test") instead of raw JSON. */
function detailsText(d: unknown): string {
    if (d == null) return '';
    if (typeof d !== 'object') return String(d);
    return Object.entries(d as Record<string, unknown>)
        .filter(([, v]) => v !== null && v !== undefined && v !== '')
        .map(([k, v]) => `${k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
        .join('\n');
}
export default function AuditLogsPage() {
    const [logs, setLogs] = useState<any[]>([]);

    const excel = useExcelDownload();
    const [exporting, setExporting] = useState(false);

    const exportExcel = async () => {
        setExporting(true);
        try {
            // The most recent 1000 entries, not only the page on screen.
            const res = await fetch('/api/audit-logs?limit=1000&offset=0');
            const data = res.ok ? await res.json() : null;
            const all: any[] = data?.logs ?? logs;
            await excel({
                fileName: `audit-log-${new Date().toISOString().slice(0, 10)}`,
                sheets: [{
                    name: 'Audit log',
                    title: 'Audit log',
                    columns: [
                        { header: 'When', type: 'datetime' },
                        'User',
                        'Role',
                        'Action',
                        'Record',
                        { header: 'Details', type: 'text', width: 70 },
                    ],
                    rows: all.map((l: any) => [
                        new Date(l.createdAt),
                        `${l.user?.firstName ?? ''} ${l.user?.lastName ?? ''}`.trim(),
                        l.user?.role ? String(l.user.role).replace(/_/g, ' ').toLowerCase().replace(/^./, (c: string) => c.toUpperCase()) : '',
                        String(l.action ?? '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()),
                        String(l.entity ?? '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()),
                        detailsText(l.details),
                    ]),
                }],
            });
        } finally {
            setExporting(false);
        }
    };
    const [loading, setLoading] = useState(true);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useState(10);

    const fetchLogs = async () => {
        setLoading(true);
        try {
            const res = await fetch(`/api/audit-logs?limit=${rowsPerPage}&offset=${page * rowsPerPage}`);
            const data = await res.json();
            setLogs(data.logs);
            setTotal(data.total);
        } catch (err) {
            console.error('Failed to fetch logs:', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchLogs();
    }, [page, rowsPerPage]);

    const getActionColor = (action: string) => {
        if (action.includes('Delete') || action.includes('Remove')) return 'error';
        if (action.includes('Update') || action.includes('Modify') || action.includes('Branding')) return 'warning';
        if (action.includes('Create') || action.includes('Add')) return 'success';
        return 'primary';
    };

    return (
        <Container maxWidth="lg" sx={{ mt: 4, mb: 4 }} component={motion.div} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <Box display="flex" justifyContent="space-between" alignItems="center" mb={4}>
                <Box>
                    <Typography variant="h4" fontWeight="bold" sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                        <History color="primary" fontSize="large" />
                        Audit log
                    </Typography>
                    <Typography color="text.secondary">Who changed what, and when.</Typography>
                </Box>
                <Stack direction="row" spacing={1}>
                    <Tooltip title="Refresh">
                        <IconButton onClick={fetchLogs} size="large" aria-label="Refresh">
                            <Refresh />
                        </IconButton>
                    </Tooltip>
                    <Tooltip title="Download as Excel">
                        <IconButton size="large" aria-label="Download audit log as Excel" onClick={exportExcel} disabled={!logs.length || exporting}>
                            <GetApp />
                        </IconButton>
                    </Tooltip>
                </Stack>
            </Box>

            <TableContainer component={Paper} sx={{ borderRadius: 3, border: 1, borderColor: 'divider' }}>
                <Table>
                    <TableHead sx={{ bgcolor: 'action.hover' }}>
                        <TableRow>
                            <TableCell sx={{ fontWeight: 'bold' }}>When</TableCell>
                            <TableCell sx={{ fontWeight: 'bold' }}>User</TableCell>
                            <TableCell sx={{ fontWeight: 'bold' }}>Action</TableCell>
                            <TableCell sx={{ fontWeight: 'bold' }}>Record</TableCell>
                            <TableCell sx={{ fontWeight: 'bold' }}>Details</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {loading ? (
                            <TableRow>
                                <TableCell colSpan={5} align="center" sx={{ py: 10 }}>
                                    <CircularProgress />
                                </TableCell>
                            </TableRow>
                        ) : (
                            logs.map((log: any) => (
                                <TableRow key={log.id} hover>
                                    <TableCell>
                                        <Typography variant="body2">{formatDateTime(log.createdAt)}</Typography>
                                    </TableCell>
                                    <TableCell>
                                        <Box>
                                            <Typography variant="subtitle2" fontWeight="bold">
                                                {log.user?.firstName} {log.user?.lastName}
                                            </Typography>
                                            <Typography variant="caption" color="text.secondary">
                                                {log.user?.role}
                                            </Typography>
                                        </Box>
                                    </TableCell>
                                    <TableCell>
                                        <Chip
                                            label={log.action}
                                            size="small"
                                            color={getActionColor(log.action) as any}
                                            variant="outlined"
                                            sx={{ fontWeight: 'bold', fontSize: '0.7rem' }}
                                        />
                                    </TableCell>
                                    <TableCell>
                                        <Typography variant="body2" sx={{ fontFamily: 'monospace', bgcolor: 'action.selected', px: 1, borderRadius: 1 }}>
                                            {log.entity}
                                        </Typography>
                                    </TableCell>
                                    <TableCell>
                                        <Tooltip title={JSON.stringify(log.details, null, 2)}>
                                            <IconButton size="small" aria-label="Details">
                                                <Info fontSize="small" color="action" />
                                            </IconButton>
                                        </Tooltip>
                                    </TableCell>
                                </TableRow>
                            ))
                        )}
                        {!loading && logs.length === 0 && (
                            <TableRow>
                                <TableCell colSpan={5} align="center" sx={{ py: 10 }}>
                                    <Typography color="text.secondary">No audit logs found.</Typography>
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
                <TablePagination
                    rowsPerPageOptions={[10, 25, 50]}
                    component="div"
                    count={total}
                    rowsPerPage={rowsPerPage}
                    page={page}
                    onPageChange={(_, newPage) => setPage(newPage)}
                    onRowsPerPageChange={(e) => {
                        setRowsPerPage(parseInt(e.target.value, 10));
                        setPage(0);
                    }}
                />
            </TableContainer>
        </Container>
    );
}
