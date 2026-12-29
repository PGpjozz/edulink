'use client';

import { useEffect, useState } from 'react';
import { Box, Chip, Stack, Typography } from '@mui/material';
import { LibraryBooks } from '@mui/icons-material';
import ContentPanel from '@/app/components/ui/ContentPanel';
import { formatDate } from '@/lib/format';
import { daysLate } from '@/lib/asset-loan-rules';

type Loan = {
    id: string;
    dueAt: string | null;
    asset: { name: string; identifier: string | null; replacementPrice: number };
    learner: { id: string; user: { firstName: string } };
};

/** Books and devices a learner (or a parent's child) has on loan from the school. */
export default function MyLoansCard({ learnerProfileId }: { learnerProfileId?: string | null }) {
    const [loans, setLoans] = useState<Loan[] | null>(null);
    useEffect(() => {
        fetch('/api/school/assets/loans?status=OUT').then((r) => (r.ok ? r.json() : [])).then((d) => setLoans(Array.isArray(d) ? d : []));
    }, []);
    const list = (loans ?? []).filter((l) => !learnerProfileId || l.learner.id === learnerProfileId);
    if (!list.length) return null;
    return (
        <ContentPanel title="Books & items on loan" subtitle="Look after these: a replacement fee applies if they are lost." sx={{ mb: 3 }}>
            <Stack spacing={1}>
                {list.map((l) => {
                    const late = daysLate(l.dueAt) > 0;
                    return (
                        <Box key={l.id} display="flex" alignItems="center" gap={1.5}>
                            <LibraryBooks color="primary" fontSize="small" />
                            <Box flexGrow={1} minWidth={0}>
                                <Typography variant="body2" fontWeight={700} noWrap>{l.asset.name}</Typography>
                                <Typography variant="caption" color="text.secondary">
                                    {l.asset.identifier ? `Copy ${l.asset.identifier}` : ''}
                                    {l.asset.replacementPrice ? ` · R${l.asset.replacementPrice.toFixed(2)} if lost` : ''}
                                </Typography>
                            </Box>
                            {l.dueAt && <Chip size="small" color={late ? 'error' : 'default'} variant="outlined" label={`${late ? 'Overdue' : 'Return by'} ${formatDate(l.dueAt)}`} />}
                        </Box>
                    );
                })}
            </Stack>
        </ContentPanel>
    );
}
