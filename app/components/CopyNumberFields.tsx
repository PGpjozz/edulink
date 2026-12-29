'use client';

import { useRef } from 'react';
import { Box, Stack, TextField, Typography } from '@mui/material';

type Props = {
    rows: { id: string; label: string; detail?: string }[];
    values: Record<string, string>;
    errors: Record<string, string>;
    onChange: (id: string, value: string) => void;
    hint: string;
    emptyText?: string;
};

/** One number box per learner. Enter goes to the next learner, so a pile of books can be typed in quickly. */
export default function CopyNumberFields({ rows, values, errors, onChange, hint, emptyText }: Props) {
    const inputs = useRef<(HTMLInputElement | null)[]>([]);
    if (!rows.length) return <Typography variant="body2" color="text.secondary">{emptyText}</Typography>;
    return (
        <Box>
            <Typography variant="caption" color="text.secondary">{hint}</Typography>
            <Stack spacing={1} mt={1}>
                {rows.map((r, i) => (
                    <Box key={r.id} display="flex" alignItems="center" gap={2}>
                        <Box flex={1} minWidth={0}>
                            <Typography variant="body2" noWrap>{r.label}</Typography>
                            {r.detail && <Typography variant="caption" color="text.secondary" noWrap display="block">{r.detail}</Typography>}
                        </Box>
                        <TextField
                            size="small"
                            sx={{ width: { xs: 150, sm: 230 }, flexShrink: 0 }}
                            value={values[r.id] ?? ''}
                            error={!!errors[r.id]}
                            helperText={errors[r.id]}
                            onChange={(e) => onChange(r.id, e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key !== 'Enter') return;
                                e.preventDefault();
                                inputs.current[i + 1]?.focus();
                            }}
                            inputRef={(el: HTMLInputElement | null) => { inputs.current[i] = el; }}
                            slotProps={{ htmlInput: { 'aria-label': `Book number for ${r.label}`, maxLength: 40 } }}
                        />
                    </Box>
                ))}
            </Stack>
        </Box>
    );
}
