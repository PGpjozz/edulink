'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Card,
    CardContent,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    FormControl,
    Grid,
    IconButton,
    InputLabel,
    List,
    ListItem,
    ListItemText,
    Menu,
    MenuItem,
    Select,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import { Add, Cancel, CheckCircle, EditCalendar, Event, MoreVert, Place, Schedule } from '@mui/icons-material';
import { formatLongDay, formatTime } from '@/lib/format';
import { useFeedback } from '@/app/components/ui/Feedback';
import EmptyState from '@/app/components/ui/EmptyState';

type Booking = {
    id: string;
    startTime: string;
    endTime: string;
    status?: string;
    mine?: boolean;
    learnerId?: string;
    parent?: { firstName: string; lastName: string; phoneNumber?: string | null };
    learner?: { user: { firstName: string; lastName: string }; class?: { name: string } | null };
};
type Session = {
    id: string;
    startTime: string;
    endTime: string;
    slotDuration: number;
    location?: string | null;
    note?: string | null;
    teacher: { id: string; firstName: string; lastName: string };
    bookings: Booking[];
};
type Data = { role: string; userId: string; sessions: Session[]; children?: { id: string; name: string }[] };

const pad = (n: number) => String(n).padStart(2, '0');
const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const timeOnly = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function slotsOf(s: Session) {
    const out: Date[] = [];
    const ms = s.slotDuration * 60_000;
    for (let t = new Date(s.startTime).getTime(); t + ms <= new Date(s.endTime).getTime(); t += ms) out.push(new Date(t));
    return out;
}

type Form = { id?: string; date: string; start: string; end: string; slot: number; location: string; note: string };

export default function PTMScheduler({ role }: { role: string }) {
    const { toast, confirm } = useFeedback();
    const [data, setData] = useState<Data | null>(null);
    const [loading, setLoading] = useState(true);
    const [form, setForm] = useState<Form | null>(null);
    const [formError, setFormError] = useState('');
    const [saving, setSaving] = useState(false);
    const [booking, setBooking] = useState<Session | null>(null);
    const [slot, setSlot] = useState<Date | null>(null);
    const [childId, setChildId] = useState('');
    const [menu, setMenu] = useState<{ el: HTMLElement; booking: Booking } | null>(null);

    const isStaff = role !== 'PARENT';

    const load = useCallback(async () => {
        try {
            const res = await fetch('/api/school/ptm');
            const d = await res.json();
            setData(d);
            if (d.children?.length) setChildId((c) => c || d.children[0].id);
        } catch {
            toast('Could not load meetings', { severity: 'error' });
        } finally {
            setLoading(false);
        }
    }, [toast]);

    useEffect(() => { load(); }, [load]);

    const { upcoming, past } = useMemo(() => {
        const now = Date.now();
        const s = data?.sessions ?? [];
        return { upcoming: s.filter((x) => new Date(x.endTime).getTime() >= now), past: s.filter((x) => new Date(x.endTime).getTime() < now) };
    }, [data]);

    const openNew = () => {
        const d = new Date();
        d.setDate(d.getDate() + 7);
        setFormError('');
        setForm({ date: toLocalInput(d).slice(0, 10), start: '14:00', end: '17:00', slot: 10, location: '', note: '' });
    };
    const openEdit = (s: Session) => {
        const st = new Date(s.startTime);
        setFormError('');
        setForm({ id: s.id, date: toLocalInput(st).slice(0, 10), start: timeOnly(st), end: timeOnly(new Date(s.endTime)), slot: s.slotDuration, location: s.location ?? '', note: s.note ?? '' });
    };

    const saveForm = async () => {
        if (!form) return;
        setSaving(true);
        setFormError('');
        const startTime = new Date(`${form.date}T${form.start}`);
        const endTime = new Date(`${form.date}T${form.end}`);
        const res = await fetch('/api/school/ptm', {
            method: form.id ? 'PUT' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: form.id, startTime, endTime, slotDuration: form.slot, location: form.location, note: form.note }),
        });
        const out = await res.json().catch(() => ({}));
        setSaving(false);
        if (!res.ok) return setFormError(out.error || 'Could not save');
        toast(form.id
            ? `Session moved.${out.moved ? ` ${out.moved} parent(s) told the new time.` : ''}${out.cancelled ? ` ${out.cancelled} booking(s) no longer fit and were cancelled.` : ''}`
            : 'Session created. Parents of your learners can now book.', { severity: 'success' });
        setForm(null);
        load();
    };

    const cancelSession = async (s: Session) => {
        const n = s.bookings.length;
        if (!(await confirm({ title: 'Cancel this session?', message: n ? `${n} parent(s) have booked. They will be told it is cancelled.` : 'Nobody has booked yet.', confirmLabel: 'Cancel session', danger: true }))) return;
        const res = await fetch(`/api/school/ptm?sessionId=${s.id}`, { method: 'DELETE' });
        if (res.ok) { toast('Session cancelled', { severity: 'success' }); load(); } else toast('Could not cancel', { severity: 'error' });
    };

    const cancelBooking = async (b: Booking) => {
        if (!(await confirm({ title: 'Cancel this booking?', message: isStaff ? 'The parent will be told.' : 'The teacher will be told. You can book another slot afterwards.', confirmLabel: 'Cancel booking', danger: true }))) return;
        const res = await fetch(`/api/school/ptm?bookingId=${b.id}`, { method: 'DELETE' });
        if (res.ok) { toast('Booking cancelled', { severity: 'success' }); load(); } else toast('Could not cancel', { severity: 'error' });
    };

    const mark = async (b: Booking, status: string) => {
        setMenu(null);
        const res = await fetch('/api/school/ptm', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bookingId: b.id, status }) });
        if (res.ok) load(); else toast('Could not update', { severity: 'error' });
    };

    const book = async () => {
        if (!booking || !slot) return;
        setSaving(true);
        const res = await fetch('/api/school/ptm', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: booking.id, learnerId: childId, startTime: slot }) });
        const out = await res.json().catch(() => ({}));
        setSaving(false);
        if (!res.ok) return toast(out.error || 'Could not book', { severity: 'error' });
        toast(`Booked for ${formatTime(slot)}`, { severity: 'success' });
        setBooking(null);
        setSlot(null);
        load();
    };

    if (loading) return <Box display="flex" justifyContent="center" py={8}><CircularProgress /></Box>;

    const sessionCard = (s: Session, isPast = false) => {
        const mine = s.bookings.filter((b) => b.mine);
        const free = slotsOf(s).filter((t) => t.getTime() > Date.now() && !s.bookings.some((b) => new Date(b.startTime).getTime() === t.getTime())).length;
        const canManage = isStaff && (s.teacher.id === data?.userId || role !== 'TEACHER');
        return (
            <Grid size={{ xs: 12, md: 6 }} key={s.id}>
                <Card variant="outlined" sx={{ height: '100%', borderRadius: 3, opacity: isPast ? 0.75 : 1 }}>
                    <CardContent>
                        <Box display="flex" justifyContent="space-between" alignItems="flex-start" gap={1}>
                            <Box>
                                <Typography variant="h6" fontWeight="bold">{isStaff && s.teacher.id === data?.userId ? formatLongDay(s.startTime) : `${s.teacher.firstName} ${s.teacher.lastName}`}</Typography>
                                {!(isStaff && s.teacher.id === data?.userId) && <Typography color="text.secondary">{formatLongDay(s.startTime)}</Typography>}
                            </Box>
                            <Stack direction="row" gap={0.5} alignItems="center">
                                <Chip icon={<Event />} label={`${s.slotDuration} min`} size="small" variant="outlined" />
                                {canManage && !isPast && (
                                    <>
                                        <Tooltip title="Reschedule"><IconButton size="small" onClick={() => openEdit(s)} aria-label="Reschedule"><EditCalendar fontSize="small" /></IconButton></Tooltip>
                                        <Tooltip title="Cancel session"><IconButton size="small" color="error" onClick={() => cancelSession(s)} aria-label="Cancel session"><Cancel fontSize="small" /></IconButton></Tooltip>
                                    </>
                                )}
                            </Stack>
                        </Box>
                        <Stack direction="row" gap={2} mt={1} color="text.secondary" flexWrap="wrap">
                            <Box display="flex" alignItems="center" gap={0.5}><Schedule fontSize="small" /><Typography variant="body2">{formatTime(s.startTime)} – {formatTime(s.endTime)}</Typography></Box>
                            {s.location && <Box display="flex" alignItems="center" gap={0.5}><Place fontSize="small" /><Typography variant="body2">{s.location}</Typography></Box>}
                        </Stack>
                        {s.note && <Typography variant="body2" sx={{ mt: 1 }}>{s.note}</Typography>}
                        <Divider sx={{ my: 2 }} />

                        {isStaff ? (
                            <>
                                <Typography variant="subtitle2" fontWeight="bold">Bookings ({s.bookings.length}) · {free} free</Typography>
                                {s.bookings.length === 0 && <Typography variant="body2" color="text.secondary">No bookings yet.</Typography>}
                                <List dense sx={{ p: 0 }}>
                                    {s.bookings.map((b) => (
                                        <ListItem
                                            key={b.id}
                                            divider
                                            sx={{ px: 0 }}
                                            secondaryAction={canManage && (
                                                <IconButton edge="end" size="small" onClick={(e) => setMenu({ el: e.currentTarget, booking: b })} aria-label="Booking options"><MoreVert fontSize="small" /></IconButton>
                                            )}
                                        >
                                            <ListItemText
                                                primary={`${formatTime(b.startTime)} · ${b.parent?.firstName} ${b.parent?.lastName}`}
                                                secondary={`About ${b.learner?.user.firstName} ${b.learner?.user.lastName}${b.learner?.class ? ` (${b.learner.class.name})` : ''}${b.parent?.phoneNumber ? ` · ${b.parent.phoneNumber}` : ''}`}
                                            />
                                            {b.status && b.status !== 'BOOKED' && <Chip size="small" sx={{ mr: 4 }} label={b.status === 'COMPLETED' ? 'Met' : 'No-show'} color={b.status === 'COMPLETED' ? 'success' : 'warning'} />}
                                        </ListItem>
                                    ))}
                                </List>
                            </>
                        ) : (
                            <>
                                {mine.map((b) => (
                                    <Alert key={b.id} severity="success" icon={<CheckCircle />} sx={{ mb: 1 }}
                                        action={!isPast && <Button color="inherit" size="small" onClick={() => cancelBooking(b)}>Cancel</Button>}>
                                        Booked: {formatTime(b.startTime)}{data?.children && data.children.length > 1 ? ` · ${data.children.find((c) => c.id === b.learnerId)?.name ?? ''}` : ''}
                                    </Alert>
                                ))}
                                {!isPast && (
                                    <Button fullWidth variant={mine.length ? 'outlined' : 'contained'} disabled={free === 0} onClick={() => { setBooking(s); setSlot(null); }}>
                                        {free === 0 ? 'Fully booked' : mine.length ? 'Book for another child' : `Choose a time (${free} free)`}
                                    </Button>
                                )}
                            </>
                        )}
                    </CardContent>
                </Card>
            </Grid>
        );
    };

    return (
        <Box>
            <Box display="flex" justifyContent="space-between" alignItems="center" gap={2} flexWrap="wrap" mb={3}>
                <Box>
                    <Typography variant="h5" fontWeight="bold">Parent-teacher meetings</Typography>
                    <Typography color="text.secondary">
                        {isStaff ? 'Open meeting times for parents to book, and move or cancel them when plans change.' : "Book a time with your child's teachers."}
                    </Typography>
                </Box>
                {isStaff && <Button variant="contained" startIcon={<Add />} onClick={openNew}>New session</Button>}
            </Box>

            {upcoming.length === 0 ? (
                <EmptyState
                    title="No upcoming meetings"
                    description={isStaff ? 'Create a session and parents of the learners you teach can book a slot.' : "Your children's teachers have not opened any meeting times yet."}
                    actionLabel={isStaff ? 'New session' : undefined}
                    onAction={isStaff ? openNew : undefined}
                />
            ) : (
                <Grid container spacing={2.5}>{upcoming.map((s) => sessionCard(s))}</Grid>
            )}

            {past.length > 0 && (
                <>
                    <Typography variant="subtitle1" fontWeight="bold" mt={4} mb={1.5}>Past sessions</Typography>
                    <Grid container spacing={2.5}>{past.slice(-6).reverse().map((s) => sessionCard(s, true))}</Grid>
                </>
            )}

            <Menu anchorEl={menu?.el} open={!!menu} onClose={() => setMenu(null)}>
                <MenuItem onClick={() => menu && mark(menu.booking, 'COMPLETED')}>Mark as met</MenuItem>
                <MenuItem onClick={() => menu && mark(menu.booking, 'NOSHOW')}>Mark as no-show</MenuItem>
                <MenuItem onClick={() => menu && mark(menu.booking, 'BOOKED')}>Clear outcome</MenuItem>
                <Divider />
                <MenuItem sx={{ color: 'error.main' }} onClick={() => { const b = menu!.booking; setMenu(null); cancelBooking(b); }}>Cancel booking</MenuItem>
            </Menu>

            <Dialog open={!!form} onClose={() => !saving && setForm(null)} fullWidth maxWidth="sm">
                <DialogTitle>{form?.id ? 'Reschedule session' : 'New meeting session'}</DialogTitle>
                {form && (
                    <DialogContent dividers>
                        {formError && <Alert severity="error" sx={{ mb: 2 }}>{formError}</Alert>}
                        {form.id && <Alert severity="info" sx={{ mb: 2 }}>Booked parents keep their place in the order of slots and are told the new time. Bookings that no longer fit are cancelled and those parents are told.</Alert>}
                        <Grid container spacing={2}>
                            <Grid size={{ xs: 12, sm: 6 }}><TextField fullWidth type="date" label="Date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} /></Grid>
                            <Grid size={{ xs: 12, sm: 6 }}>
                                <FormControl fullWidth>
                                    <InputLabel>Slot length</InputLabel>
                                    <Select label="Slot length" value={form.slot} onChange={(e) => setForm({ ...form, slot: Number(e.target.value) })}>
                                        {[5, 10, 15, 20, 30, 45, 60].map((m) => <MenuItem key={m} value={m}>{m} minutes</MenuItem>)}
                                    </Select>
                                </FormControl>
                            </Grid>
                            <Grid size={{ xs: 6 }}><TextField fullWidth type="time" label="From" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} /></Grid>
                            <Grid size={{ xs: 6 }}><TextField fullWidth type="time" label="To" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} /></Grid>
                            <Grid size={{ xs: 12 }}><TextField fullWidth label="Where (optional)" placeholder="e.g. Room 12, or online" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></Grid>
                            <Grid size={{ xs: 12 }}><TextField fullWidth multiline minRows={2} label="Note for parents (optional)" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Grid>
                        </Grid>
                    </DialogContent>
                )}
                <DialogActions>
                    <Button onClick={() => setForm(null)} disabled={saving}>Close</Button>
                    <Button variant="contained" onClick={saveForm} disabled={saving}>{form?.id ? 'Save new time' : 'Create session'}</Button>
                </DialogActions>
            </Dialog>

            <Dialog open={!!booking} onClose={() => !saving && setBooking(null)} fullWidth maxWidth="sm">
                <DialogTitle>Choose a time{booking ? ` with ${booking.teacher.firstName} ${booking.teacher.lastName}` : ''}</DialogTitle>
                <DialogContent dividers>
                    {data?.children && data.children.length > 1 && (
                        <FormControl fullWidth sx={{ mb: 2 }}>
                            <InputLabel>About which child?</InputLabel>
                            <Select label="About which child?" value={childId} onChange={(e) => setChildId(e.target.value)}>
                                {data.children.map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
                            </Select>
                        </FormControl>
                    )}
                    <Grid container spacing={1}>
                        {booking && slotsOf(booking).map((t) => {
                            const taken = booking.bookings.some((b) => new Date(b.startTime).getTime() === t.getTime()) || t.getTime() < Date.now();
                            const chosen = slot?.getTime() === t.getTime();
                            return (
                                <Grid size={{ xs: 4, sm: 3 }} key={t.toISOString()}>
                                    <Button fullWidth size="small" variant={chosen ? 'contained' : 'outlined'} disabled={taken} onClick={() => setSlot(t)} sx={{ py: 1 }}>
                                        {formatTime(t)}
                                    </Button>
                                </Grid>
                            );
                        })}
                    </Grid>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setBooking(null)}>Close</Button>
                    <Button variant="contained" disabled={!slot || !childId || saving} onClick={book}>{saving ? 'Booking…' : 'Confirm booking'}</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
