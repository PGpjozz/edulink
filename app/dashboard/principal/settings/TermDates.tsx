'use client';

import { useEffect, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, MenuItem, Select, TextField, Typography } from '@mui/material';
import { CalendarMonth } from '@mui/icons-material';
import type { TermCalendar, TermDates as TermRow } from '@/lib/terms';

const empty = (): { start: string; end: string }[] => [1, 2, 3, 4].map(() => ({ start: '', end: '' }));

/** Principal enters the school's term dates per year. */
export default function TermDates() {
    const thisYear = new Date().getFullYear();
    const [year, setYear] = useState(thisYear);
    const [calendar, setCalendar] = useState<TermCalendar>({});
    const [rows, setRows] = useState(empty());
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    useEffect(() => {
        fetch('/api/school/terms')
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => d && setCalendar(d.calendar ?? {}));
    }, []);

    useEffect(() => {
        const saved: TermRow[] = calendar[String(year)] ?? [];
        setRows([1, 2, 3, 4].map((t) => {
            const found = saved.find((x) => x.term === t);
            return { start: found?.start ?? '', end: found?.end ?? '' };
        }));
    }, [calendar, year]);

    const save = async () => {
        setMessage(null);
        const terms = rows
            .map((r, i) => ({ term: i + 1, start: r.start, end: r.end }))
            .filter((t) => t.start || t.end);
        setSaving(true);
        try {
            const res = await fetch('/api/school/terms', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ year, terms }),
            });
            if (!res.ok) throw new Error((await res.text()) || 'Not saved');
            const d = await res.json();
            setCalendar(d.calendar);
            setMessage({
                type: 'success',
                text: terms.length
                    ? `Term dates for ${year} saved. Today is in Term ${d.current.term}.`
                    : `Term dates for ${year} removed. Terms now follow calendar quarters.`,
            });
        } catch (err) {
            setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Not saved' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card>
            <CardContent>
                <Box display="flex" alignItems="center" gap={1} mb={1}>
                    <CalendarMonth color="primary" />
                    <Typography variant="h6" fontWeight="bold">Term dates</Typography>
                    <Box flexGrow={1} />
                    <Select size="small" value={year} onChange={(e) => setYear(Number(e.target.value))}>
                        {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
                            <MenuItem key={y} value={y}>{y}</MenuItem>
                        ))}
                    </Select>
                </Box>
                <Typography variant="body2" color="text.secondary" mb={2}>
                    Used to place assessments in a term, and for term reports and attendance. School holidays count
                    toward the term just finished. Without dates, terms follow calendar quarters (Jan–Mar, Apr–Jun, Jul–Sep, Oct–Dec).
                </Typography>

                {message && <Alert severity={message.type} sx={{ mb: 2 }}>{message.text}</Alert>}

                {rows.map((r, i) => (
                    <Box key={i} display="flex" gap={2} alignItems="center" mb={1.5} flexWrap="wrap">
                        <Typography width={60} fontWeight={600}>Term {i + 1}</Typography>
                        <TextField
                            size="small"
                            type="date"
                            label="Opens"
                            InputLabelProps={{ shrink: true }}
                            value={r.start}
                            inputProps={{ min: `${year}-01-01`, max: `${year}-12-31` }}
                            onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))}
                        />
                        <TextField
                            size="small"
                            type="date"
                            label="Closes"
                            InputLabelProps={{ shrink: true }}
                            value={r.end}
                            inputProps={{ min: `${year}-01-01`, max: `${year}-12-31` }}
                            onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))}
                        />
                    </Box>
                ))}

                <Box display="flex" justifyContent="flex-end" gap={1}>
                    <Button onClick={() => setRows(empty())} disabled={saving}>Clear</Button>
                    <Button variant="contained" onClick={save} disabled={saving}>
                        {saving ? 'Saving...' : `Save ${year} term dates`}
                    </Button>
                </Box>
            </CardContent>
        </Card>
    );
}
