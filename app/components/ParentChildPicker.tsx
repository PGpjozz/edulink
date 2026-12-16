'use client';

import { FormControl, InputLabel, Select, MenuItem } from '@mui/material';
import type { ParentChild } from '@/lib/useParentChild';

export default function ParentChildPicker({
    options,
    value,
    onChange,
}: {
    options: ParentChild[];
    value: string;
    onChange: (userId: string) => void;
}) {
    if (options.length <= 1) return null;
    const multiSchool = new Set(options.map((c) => c.schoolId).filter(Boolean)).size > 1;

    return (
        <FormControl sx={{ mb: 2, minWidth: 220 }}>
            <InputLabel>Child</InputLabel>
            <Select value={value} label="Child" onChange={(e) => onChange(e.target.value)}>
                {options.map((c) => (
                    <MenuItem key={c.id} value={c.id}>{c.name}{multiSchool && c.schoolName ? ` · ${c.schoolName}` : ''}</MenuItem>
                ))}
            </Select>
        </FormControl>
    );
}
