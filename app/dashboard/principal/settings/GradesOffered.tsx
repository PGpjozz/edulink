'use client';

import { useEffect, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Chip, Typography } from '@mui/material';
import { School } from '@mui/icons-material';
import { ALL_GRADES, cleanGrades } from '@/lib/grades-offered';

/** The grades families can choose on the public application form. */
export default function GradesOffered() {
    const [grades, setGrades] = useState<string[] | null>(null);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    useEffect(() => {
        fetch('/api/school/branding')
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => d && setGrades(cleanGrades(d.gradesOffered)))
            .catch(() => {});
    }, []);

    if (!grades) return null;
    const toggle = (g: string) => setGrades(ALL_GRADES.filter((x) => (x === g ? !grades.includes(g) : grades.includes(x))));

    const save = async () => {
        setSaving(true);
        setMessage(null);
        try {
            const res = await fetch('/api/school/branding', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ gradesOffered: grades }),
            });
            if (!res.ok) throw new Error();
            setMessage({ type: 'success', text: 'Saved. Your application form now shows these grades.' });
        } catch {
            setMessage({ type: 'error', text: 'Not saved. Please try again.' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card id="grades" sx={{ scrollMarginTop: 80 }}>
            <CardContent>
                <Box display="flex" alignItems="center" gap={1} mb={1}>
                    <School color="primary" />
                    <Typography variant="h6" fontWeight="bold">Grades on your application form</Typography>
                </Box>
                <Typography variant="body2" color="text.secondary" mb={2}>
                    Click the grades families can apply for. With none chosen, the form shows the grades you have classes in.
                </Typography>
                {message && <Alert severity={message.type} sx={{ mb: 2 }}>{message.text}</Alert>}
                <Box display="flex" flexWrap="wrap" gap={1} mb={2}>
                    {ALL_GRADES.map((g) => {
                        const on = grades.includes(g);
                        return (
                            <Chip
                                key={g}
                                label={`Grade ${g}`}
                                color={on ? 'primary' : 'default'}
                                variant={on ? 'filled' : 'outlined'}
                                aria-pressed={on}
                                onClick={() => toggle(g)}
                            />
                        );
                    })}
                </Box>
                <Box display="flex" justifyContent="flex-end">
                    <Button variant="contained" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save grades'}</Button>
                </Box>
            </CardContent>
        </Card>
    );
}
