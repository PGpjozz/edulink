'use client';

import { Box, Button, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { formatDate, formatMoney } from '@/lib/format';

export type StatementLine = {
    id: string;
    kind: 'invoice' | 'payment';
    date: string;
    description: string;
    charge: number;
    payment: number;
    balance: number;
    voided: boolean;
};

/** Invoices and payments in date order with a running balance. Staff get undo buttons. */
export default function StatementTable({
    lines,
    onVoidInvoice,
    onReversePayment,
}: {
    lines: StatementLine[];
    onVoidInvoice?: (id: string) => void;
    onReversePayment?: (id: string) => void;
}) {
    if (!lines.length) {
        return <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>No invoices or payments yet.</Typography>;
    }
    const staff = !!(onVoidInvoice || onReversePayment);
    return (
        <Box sx={{ overflowX: 'auto' }}>
            <Table size="small" sx={{ '& td, & th': { px: 1 } }}>
                <TableHead>
                    <TableRow>
                        <TableCell sx={{ fontWeight: 700 }}>Date</TableCell>
                        <TableCell sx={{ fontWeight: 700 }}>Description</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700 }}>Charge</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700 }}>Paid</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700 }}>Balance</TableCell>
                        {staff && <TableCell className="no-print" />}
                    </TableRow>
                </TableHead>
                <TableBody>
                    {lines.map((l) => (
                        <TableRow key={`${l.kind}-${l.id}`} sx={{ opacity: l.voided ? 0.55 : 1 }}>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDate(l.date)}</TableCell>
                            <TableCell sx={{ textDecoration: l.voided ? 'line-through' : 'none' }}>
                                {l.description}
                                {l.voided && (
                                    <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1, textDecoration: 'none', display: 'inline-block' }}>
                                        {l.kind === 'invoice' ? '(cancelled)' : '(reversed)'}
                                    </Typography>
                                )}
                            </TableCell>
                            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{l.kind === 'invoice' && !l.voided ? formatMoney(l.charge) : ''}</TableCell>
                            <TableCell align="right" sx={{ whiteSpace: 'nowrap', color: 'success.dark' }}>{l.kind === 'payment' && !l.voided ? formatMoney(l.payment) : ''}</TableCell>
                            <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontWeight: 700 }}>
                                {l.balance < 0 ? `${formatMoney(-l.balance)} credit` : formatMoney(l.balance)}
                            </TableCell>
                            {staff && (
                                <TableCell align="right" className="no-print" sx={{ whiteSpace: 'nowrap' }}>
                                    {!l.voided && l.kind === 'invoice' && onVoidInvoice && (
                                        <Button size="small" color="inherit" onClick={() => onVoidInvoice(l.id)}>Cancel</Button>
                                    )}
                                    {!l.voided && l.kind === 'payment' && onReversePayment && (
                                        <Button size="small" color="inherit" onClick={() => onReversePayment(l.id)}>Reverse</Button>
                                    )}
                                </TableCell>
                            )}
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </Box>
    );
}
