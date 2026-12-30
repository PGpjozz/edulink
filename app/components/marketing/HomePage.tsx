'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Alert,
    AppBar,
    Box,
    Button,
    Chip,
    Container,
    Divider,
    Drawer,
    FormControlLabel,
    Grid,
    IconButton,
    List,
    ListItemButton,
    ListItemText,
    MenuItem,
    Paper,
    Stack,
    Switch,
    TextField,
    Toolbar,
    Typography,
} from '@mui/material';
import { createTheme, ThemeProvider, alpha } from '@mui/material/styles';
import { AutoAwesome, CheckCircle, Close, DoneAll, ExpandMore, Menu as MenuIcon, WhatsApp } from '@mui/icons-material';
import { getTheme } from '@/app/theme/theme';
import { BRAND } from '@/lib/branding';
import BrandLogo from '@/app/components/BrandLogo';
import { AI_TOOLS, AUDIENCES, COMMUNICATION, faq, FEATURE_GROUPS, navItems, SCREENS, STEPS, WHY, type Screen } from './content';
import { TERMS_PUBLISHED } from '@/lib/legal';

// The public site keeps its own palette: the signed-in school theme (and dark
// mode) would put light text on these light backgrounds.
const BRAND_MAIN = '#9a3412';
const NAVY = '#0f2744';
const WA_GREEN = '#1a7f4b'; // WhatsApp-like green, dark enough for white text and AA on white
const siteTheme = createTheme(getTheme('light', BRAND_MAIN), {
    palette: {
        primary: { main: BRAND_MAIN, dark: '#7c2d12', light: '#c2410c', contrastText: '#ffffff' },
        text: { primary: '#0f172a', secondary: '#334155' },
    },
});

const section = { py: { xs: 7, md: 10 }, scrollMarginTop: 72 };

function SectionTitle({ kicker, title, desc, light }: { kicker: string; title: string; desc?: string; light?: boolean }) {
    return (
        <Box sx={{ mb: 5, maxWidth: 720 }}>
            <Typography variant="overline" fontWeight={700} letterSpacing={1.2} sx={{ color: light ? '#fdba74' : 'primary.main' }}>
                {kicker}
            </Typography>
            <Typography variant="h3" component="h2" sx={{ fontSize: { xs: '1.9rem', md: '2.5rem' }, fontWeight: 800, mt: 0.5, mb: 1.5 }}>
                {title}
            </Typography>
            {desc && (
                <Typography sx={{ color: light ? 'rgba(248,250,252,0.85)' : 'text.secondary', fontSize: '1.1rem' }}>{desc}</Typography>
            )}
        </Box>
    );
}

/** A small, stylised view of the product for the hero: not a screenshot, just the idea. */
function ProductPreview() {
    const row = (name: string, status: 'Present' | 'Late' | 'Absent') => (
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ py: 0.75 }}>
            <Typography variant="body2">{name}</Typography>
            <Chip
                size="small"
                label={status}
                color={status === 'Present' ? 'success' : status === 'Late' ? 'warning' : 'error'}
                variant={status === 'Present' ? 'outlined' : 'filled'}
                sx={{ height: 22, fontSize: 12 }}
            />
        </Stack>
    );
    return (
        <Box aria-hidden sx={{ position: 'relative', minHeight: { xs: 360, md: 460 } }}>
            <Box sx={{ position: 'absolute', inset: { xs: '0 0 60px 0', md: '0 60px 40px 0' }, borderRadius: 5, overflow: 'hidden', boxShadow: '0 30px 60px rgba(15,39,68,0.22)' }}>
                <Image src="/marketing/hero-courtyard.jpg" alt="" fill priority sizes="(max-width: 900px) 100vw, 50vw" style={{ objectFit: 'cover' }} />
            </Box>
            <Paper
                elevation={8}
                sx={{ position: 'absolute', left: { xs: 12, md: -28 }, bottom: { xs: 0, md: 0 }, width: { xs: 230, sm: 260 }, p: 2, borderRadius: 3 }}
            >
                <Typography variant="caption" color="text.secondary" fontWeight={700}>GRADE 8A · REGISTER</Typography>
                {row('Thandi M.', 'Present')}
                {row('Sipho D.', 'Late')}
                {row('Priya N.', 'Present')}
                {row('Pieter v. W.', 'Absent')}
            </Paper>
            <Paper
                elevation={8}
                sx={{ position: 'absolute', right: { xs: 12, md: 0 }, top: { xs: 16, md: 48 }, width: { xs: 220, sm: 250 }, p: 2, borderRadius: 3 }}
            >
                <Stack direction="row" spacing={1} alignItems="center" mb={0.5}>
                    <WhatsApp sx={{ fontSize: 18, color: WA_GREEN }} />
                    <Typography variant="caption" fontWeight={700}>Your school · WhatsApp</Typography>
                </Stack>
                <Typography variant="body2">Attendance notice: Sipho arrived late today, 08:25.</Typography>
                <Stack direction="row" spacing={0.5} alignItems="center" justifyContent="flex-end" sx={{ mt: 0.5 }}>
                    <Typography variant="caption" color="text.secondary">08:26</Typography>
                    <DoneAll sx={{ fontSize: 16, color: '#2563eb' }} />
                </Stack>
            </Paper>
            <Paper
                elevation={8}
                sx={{ position: 'absolute', right: { xs: 24, md: 24 }, bottom: { xs: 70, md: 90 }, width: { xs: 200, sm: 230 }, p: 2, borderRadius: 3, display: { xs: 'none', sm: 'block' } }}
            >
                <Stack direction="row" spacing={1} alignItems="center" mb={0.5}>
                    <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'primary.main' }} />
                    <Typography variant="caption" fontWeight={700}>New homework: Mathematics</Typography>
                </Stack>
                <Typography variant="body2">Algebra worksheet 3</Typography>
                <Typography variant="caption" color="text.secondary">Due tomorrow, 08:00</Typography>
            </Paper>
        </Box>
    );
}

/** A stylised WhatsApp conversation: an announcement out, a parent's reply back into BrightCampus. Not a screenshot. */
function WhatsAppPreview() {
    const bubble = (mine: boolean, text: string, time: string) => (
        <Box sx={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '85%', bgcolor: mine ? '#d9fdd3' : '#ffffff', borderRadius: 2, px: 1.5, py: 1, boxShadow: '0 1px 1px rgba(0,0,0,0.08)' }}>
            <Typography variant="body2" sx={{ color: '#0f172a' }}>{text}</Typography>
            <Stack direction="row" spacing={0.5} alignItems="center" justifyContent="flex-end">
                <Typography variant="caption" sx={{ color: '#475569' }}>{time}</Typography>
                {mine && <DoneAll sx={{ fontSize: 15, color: '#2563eb' }} />}
            </Stack>
        </Box>
    );
    return (
        <Paper aria-hidden elevation={6} sx={{ borderRadius: 4, overflow: 'hidden', maxWidth: 440, mx: 'auto' }}>
            <Stack direction="row" spacing={1.5} alignItems="center" sx={{ bgcolor: WA_GREEN, color: '#fff', px: 2, py: 1.5 }}>
                <Box sx={{ width: 36, height: 36, borderRadius: '50%', bgcolor: 'rgba(255,255,255,0.2)', display: 'grid', placeItems: 'center' }}>
                    <WhatsApp fontSize="small" />
                </Box>
                <Box>
                    <Typography fontWeight={700} variant="body2">Your school</Typography>
                    <Typography variant="caption" sx={{ opacity: 0.85 }}>Business account</Typography>
                </Box>
            </Stack>
            <Stack spacing={1} sx={{ bgcolor: '#efeae2', p: 2 }}>
                {bubble(false, 'Announcement from Your school: Sports day is on Friday 14 March. Learners wear house colours. More details are in BrightCampus.', '09:02')}
                {bubble(true, 'Thank you. Does she need to bring lunch?', '09:15')}
                {bubble(false, 'Yes please, and a water bottle. – Mrs Dlamini', '09:18')}
            </Stack>
        </Paper>
    );
}

/** A stylised AI draft: the documents chosen and the start of a paper to check. Not a screenshot, and not real AI output. */
function AiDraftPreview() {
    return (
        <Paper aria-hidden elevation={6} sx={{ borderRadius: 4, p: { xs: 2.5, sm: 3 }, maxWidth: 460, mx: 'auto' }}>
            <Typography variant="caption" color="text.secondary" fontWeight={700}>MATHEMATICS · GRADE 10</Typography>
            <Typography fontWeight={700} sx={{ mb: 1.5 }}>Class test: algebra, 25 marks</Typography>
            <Stack direction="row" flexWrap="wrap" useFlexGap gap={1} sx={{ mb: 2.5 }}>
                {['Past paper, June', 'Term 2 notes'].map((d) => (
                    <Chip key={d} size="small" icon={<CheckCircle />} label={d} variant="outlined" color="primary" />
                ))}
            </Stack>
            <Divider />
            {[
                { q: '1.1  Factorise x² + 5x + 6.', marks: 3, memo: '(x + 2)(x + 3)' },
                { q: '1.2  Solve for x: 2x + 3 = 11.', marks: 2, memo: 'x = 4' },
            ].map((i) => (
                <Box key={i.q} sx={{ mt: 2 }}>
                    <Stack direction="row" justifyContent="space-between" spacing={2}>
                        <Typography variant="body2" fontWeight={600}>{i.q}</Typography>
                        <Typography variant="body2" color="text.secondary">({i.marks})</Typography>
                    </Stack>
                    <Typography variant="body2" sx={{ mt: 0.75, px: 1.5, py: 0.75, borderRadius: 1.5, bgcolor: alpha(BRAND_MAIN, 0.07), color: 'primary.dark' }}>
                        Memorandum: {i.memo}
                    </Typography>
                </Box>
            ))}
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 2.5 }}>
                <AutoAwesome sx={{ fontSize: 18, color: 'primary.main' }} />
                <Typography variant="body2" fontWeight={600}>Draft ready. Check it before you use it.</Typography>
            </Stack>
        </Paper>
    );
}

/** A real screen in a simple device frame. */
function DeviceShot({ shot }: { shot: Screen }) {
    const phone = shot.device === 'phone';
    const frame = phone
        ? { p: 1, borderRadius: 5, bgcolor: '#0f172a', maxWidth: 260, mx: 'auto' }
        : { p: shot.device === 'tablet' ? 1.25 : 0, pt: shot.device === 'laptop' ? 3 : 1.25, borderRadius: 3, bgcolor: shot.device === 'tablet' ? '#0f172a' : '#e2e8f0', position: 'relative' as const, maxWidth: shot.device === 'tablet' ? 380 : undefined, mx: 'auto' };
    return (
        <Box sx={{ ...frame, boxShadow: '0 20px 45px rgba(15,39,68,0.18)' }}>
            {shot.device === 'laptop' && (
                <Stack direction="row" spacing={0.75} sx={{ position: 'absolute', top: 9, left: 12 }} aria-hidden>
                    {['#f87171', '#fbbf24', '#34d399'].map((c) => <Box key={c} sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: c }} />)}
                </Stack>
            )}
            <Box sx={{ borderRadius: phone ? 4 : shot.device === 'tablet' ? 2 : '0 0 12px 12px', overflow: 'hidden', bgcolor: '#fff', lineHeight: 0 }}>
                <Image
                    src={shot.src}
                    alt={shot.alt}
                    width={shot.width}
                    height={shot.height}
                    sizes={phone ? '260px' : shot.device === 'tablet' ? '380px' : '(max-width: 900px) 100vw, 760px'}
                    style={{ width: '100%', height: 'auto' }}
                />
            </Box>
        </Box>
    );
}

function ContactForm() {
    const [form, setForm] = useState({ name: '', school: '', role: '', email: '', phone: '', learners: '', message: '', website: '' });
    const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
    const [error, setError] = useState('');
    const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        setError('');
        setState('sending');
        try {
            const res = await fetch('/api/enquiries', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(form),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Could not send');
            setState('sent');
        } catch (e) {
            setError(`${e instanceof Error ? e.message : 'Could not send'}. You can also email ${BRAND.contactEmail}.`);
            setState('idle');
        }
    };

    if (state === 'sent') {
        return (
            <Stack spacing={2} alignItems="flex-start" sx={{ py: 4 }}>
                <CheckCircle color="success" sx={{ fontSize: 48 }} />
                <Typography variant="h5" fontWeight={700}>Thank you, {form.name.split(' ')[0]}.</Typography>
                <Typography color="text.secondary">We have your message and will reply to {form.email} soon.</Typography>
            </Stack>
        );
    }

    return (
        <Box component="form" onSubmit={submit}>
            <Grid container spacing={2}>
                {error && <Grid size={12}><Alert severity="error">{error}</Alert></Grid>}
                <Grid size={{ xs: 12, sm: 6 }}><TextField label="Your name" required value={form.name} onChange={set('name')} fullWidth autoComplete="name" /></Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField select label="You are" value={form.role} onChange={set('role')} fullWidth>
                        {['Principal', 'Deputy principal', 'School administrator', 'Teacher', 'School owner or board', 'Parent', 'Other'].map((r) => (
                            <MenuItem key={r} value={r}>{r}</MenuItem>
                        ))}
                    </TextField>
                </Grid>
                <Grid size={{ xs: 12, sm: 8 }}><TextField label="School" value={form.school} onChange={set('school')} fullWidth autoComplete="organization" /></Grid>
                <Grid size={{ xs: 12, sm: 4 }}><TextField label="Learners" type="number" value={form.learners} onChange={set('learners')} fullWidth inputProps={{ min: 1 }} /></Grid>
                <Grid size={{ xs: 12, sm: 6 }}><TextField label="Email" type="email" required value={form.email} onChange={set('email')} fullWidth autoComplete="email" /></Grid>
                <Grid size={{ xs: 12, sm: 6 }}><TextField label="Phone (optional)" type="tel" value={form.phone} onChange={set('phone')} fullWidth autoComplete="tel" /></Grid>
                <Grid size={12}>
                    <TextField label="How can we help?" required multiline minRows={4} value={form.message} onChange={set('message')} fullWidth placeholder="For example: we are a primary school with 350 learners and would like a demo." />
                </Grid>
                {/* Hidden from people; catches bots. */}
                <Box sx={{ position: 'absolute', left: -10000, width: 1, height: 1, overflow: 'hidden' }} aria-hidden>
                    <TextField label="Website" value={form.website} onChange={set('website')} tabIndex={-1} autoComplete="off" />
                </Box>
                <Grid size={12}>
                    <Button type="submit" variant="contained" size="large" disabled={state === 'sending'}>
                        {state === 'sending' ? 'Sending…' : 'Send message'}
                    </Button>
                    <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
                        We use your details only to reply to you. See our <Link href="/privacy">privacy notice</Link>.
                    </Typography>
                </Grid>
            </Grid>
        </Box>
    );
}

function PriceCalculator({ price, proPrice }: { price: number; proPrice: number | null }) {
    const [learners, setLearners] = useState('400');
    const [withPro, setWithPro] = useState(false);
    const n = Math.max(0, Math.floor(Number(learners) || 0));
    const total = n * (price + (withPro && proPrice ? proPrice : 0));
    const fmt = (v: number) => new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(v);
    return (
        <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, bgcolor: alpha(BRAND_MAIN, 0.04) }}>
            <Typography fontWeight={700} gutterBottom>What would my school pay?</Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }}>
                <TextField label="Number of learners" type="number" value={learners} onChange={(e) => setLearners(e.target.value)} inputProps={{ min: 0 }} sx={{ maxWidth: 200 }} />
                <Box>
                    <Typography variant="h4" fontWeight={800} color="primary.dark">{fmt(total)}</Typography>
                    <Typography variant="body2" color="text.secondary">per month ({fmt(total * 12)} a year)</Typography>
                </Box>
            </Stack>
            {proPrice && (
                <FormControlLabel sx={{ mt: 1.5 }} control={<Switch checked={withPro} onChange={(e) => setWithPro(e.target.checked)} />} label="Add Pro (AI tools)" />
            )}
        </Paper>
    );
}

export default function HomePage({ pricePerLearner, proPricePerLearner }: { pricePerLearner: number; proPricePerLearner: number | null }) {
    const [menuOpen, setMenuOpen] = useState(false);
    const nav = navItems(proPricePerLearner !== null);
    const price = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(pricePerLearner);
    const proPrice = proPricePerLearner && new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(proPricePerLearner);

    return (
        <ThemeProvider theme={siteTheme}>
            <Box minHeight="100vh" bgcolor="background.default" color="text.primary">
                <a href="#main" className="skip-link" style={{ position: 'absolute', left: -10000 }} onFocus={(e) => (e.currentTarget.style.left = '8px')} onBlur={(e) => (e.currentTarget.style.left = '-10000px')}>
                    Skip to content
                </a>
                <AppBar position="sticky" elevation={0} sx={{ bgcolor: 'rgba(255,255,255,0.94)', color: '#0f172a', borderBottom: '1px solid', borderColor: 'divider', backdropFilter: 'blur(10px)' }}>
                    <Container maxWidth="lg">
                        <Toolbar disableGutters sx={{ gap: 1, minHeight: { xs: 64, md: 72 } }}>
                            <Box component={Link} href="/" aria-label={`${BRAND.name} home`} sx={{ display: 'flex', mr: 'auto' }}>
                                <BrandLogo height={52} />
                            </Box>
                            <Stack direction="row" spacing={0.5} component="nav" aria-label="Main" sx={{ display: { xs: 'none', lg: 'flex' } }}>
                                {nav.map((item) => (
                                    <Button key={item.href} href={item.href} color="inherit" size="small">{item.label}</Button>
                                ))}
                            </Stack>
                            <Button component={Link} href="/auth/signin" color="inherit" sx={{ display: { xs: 'none', sm: 'inline-flex' } }}>Sign in</Button>
                            <Button href="#contact" variant="contained">Book a demo</Button>
                            <IconButton aria-label="Open menu" onClick={() => setMenuOpen(true)} sx={{ display: { lg: 'none' } }}>
                                <MenuIcon />
                            </IconButton>
                        </Toolbar>
                    </Container>
                </AppBar>

                <Drawer anchor="right" open={menuOpen} onClose={() => setMenuOpen(false)}>
                    <Box sx={{ width: 280, p: 2 }} role="navigation" aria-label="Menu">
                        <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1}>
                            <BrandLogo height={32} />
                            <IconButton aria-label="Close menu" onClick={() => setMenuOpen(false)}><Close /></IconButton>
                        </Stack>
                        <List>
                            {nav.map((item) => (
                                <ListItemButton key={item.href} component="a" href={item.href} onClick={() => setMenuOpen(false)}>
                                    <ListItemText primary={item.label} />
                                </ListItemButton>
                            ))}
                            <Divider sx={{ my: 1 }} />
                            <ListItemButton component={Link} href="/auth/signin"><ListItemText primary="Sign in" /></ListItemButton>
                        </List>
                    </Box>
                </Drawer>

                <Box component="main" id="main">
                    {/* Hero */}
                    <Box sx={{ background: 'linear-gradient(150deg, #fff7ed 0%, #ffffff 45%, #e8eef6 100%)', py: { xs: 6, md: 10 } }}>
                        <Container maxWidth="lg">
                            <Grid container spacing={{ xs: 5, md: 6 }} alignItems="center">
                                <Grid size={{ xs: 12, md: 6 }}>
                                    <Chip label="School management for South African schools" sx={{ bgcolor: alpha(BRAND_MAIN, 0.1), color: 'primary.dark', fontWeight: 700, mb: 2.5 }} />
                                    <Typography variant="h1" sx={{ fontSize: { xs: '2.4rem', md: '3.6rem' }, fontWeight: 800, lineHeight: 1.08, letterSpacing: '-0.02em', mb: 2.5 }}>
                                        The whole school day, in one simple app.
                                    </Typography>
                                    <Typography sx={{ fontSize: { xs: '1.1rem', md: '1.25rem' }, color: 'text.secondary', maxWidth: 560, mb: 4 }}>
                                        Registers, homework, marks, reports, fees and parent updates, with messages reaching parents on WhatsApp from your school&apos;s own number. It works on any phone, carries your school&apos;s own look, and costs {price} per learner a month.
                                    </Typography>
                                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} mb={4}>
                                        <Button href="#contact" variant="contained" size="large" sx={{ px: 4 }}>Book a demo</Button>
                                        <Button href="#pricing" variant="outlined" size="large" sx={{ px: 4 }}>See pricing</Button>
                                    </Stack>
                                    <Stack direction="row" flexWrap="wrap" useFlexGap gap={2}>
                                        {[proPrice ? 'One price per learner' : 'Every feature included', 'WhatsApp on your own number', 'No app download needed', 'SA-SAMS mark schedules'].map((t) => (
                                            <Stack key={t} direction="row" spacing={0.75} alignItems="center">
                                                <CheckCircle sx={{ fontSize: 18, color: 'success.main' }} />
                                                <Typography variant="body2" fontWeight={600}>{t}</Typography>
                                            </Stack>
                                        ))}
                                    </Stack>
                                </Grid>
                                <Grid size={{ xs: 12, md: 6 }}>
                                    <ProductPreview />
                                </Grid>
                            </Grid>
                        </Container>
                    </Box>

                    {/* Features */}
                    <Box id="features" sx={section}>
                        <Container maxWidth="lg">
                            <SectionTitle kicker="Features" title="From the morning register to the year-end report" desc="Everything a school uses between the first bell and the parent at home, in one place instead of five." />
                            <Stack spacing={5}>
                                {FEATURE_GROUPS.map((g) => (
                                    <Box key={g.title}>
                                        <Typography variant="h6" component="h3" fontWeight={800} sx={{ mb: 2 }}>{g.title}</Typography>
                                        <Grid container spacing={2.5}>
                                            {g.items.map((f) => (
                                                <Grid size={{ xs: 12, sm: 6, md: 4 }} key={f.title}>
                                                    <Paper variant="outlined" sx={{ p: 3, height: '100%', borderRadius: 3, transition: 'border-color .2s, box-shadow .2s', '&:hover': { borderColor: 'primary.light', boxShadow: '0 8px 24px rgba(15,39,68,0.08)' } }}>
                                                        <Box sx={{ width: 44, height: 44, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: alpha(BRAND_MAIN, 0.1), color: 'primary.main', mb: 2 }}>
                                                            {f.icon}
                                                        </Box>
                                                        <Typography fontWeight={700} gutterBottom component="h4">{f.title}</Typography>
                                                        <Typography variant="body2" color="text.secondary">{f.desc}</Typography>
                                                    </Paper>
                                                </Grid>
                                            ))}
                                        </Grid>
                                    </Box>
                                ))}
                            </Stack>
                        </Container>
                    </Box>

                    {/* Real screens */}
                    <Box id="screens" sx={{ ...section, bgcolor: 'grey.50' }}>
                        <Container maxWidth="lg">
                            <SectionTitle kicker="See it working" title="Real screens, not drawings" desc="These are from our demo school, with made-up learners and staff. Your school sees its own name, logo and colours." />
                            <Grid container spacing={{ xs: 6, md: 5 }} alignItems="center">
                                {SCREENS.map((shot) => (
                                    <Grid key={shot.src} size={{ xs: 12, md: shot.device === 'laptop' ? 8 : 4 }}>
                                        <DeviceShot shot={shot} />
                                        <Box sx={{ mt: 2.5, maxWidth: shot.device === 'laptop' ? 620 : 360, mx: shot.device === 'laptop' ? 0 : 'auto' }}>
                                            <Typography fontWeight={700} component="h3" gutterBottom>{shot.title}</Typography>
                                            <Typography variant="body2" color="text.secondary">{shot.desc}</Typography>
                                        </Box>
                                    </Grid>
                                ))}
                            </Grid>
                        </Container>
                    </Box>

                    {/* Communication Centre */}
                    <Box id="communication" sx={{ ...section, bgcolor: '#f0f7f3' }}>
                        <Container maxWidth="lg">
                            <Grid container spacing={{ xs: 5, md: 6 }} alignItems="center">
                                <Grid size={{ xs: 12, md: 6 }}>
                                    <SectionTitle kicker="Communication Centre" title="Reach parents where they already are" desc="Parents read WhatsApp. BrightCampus sends messages, announcements and alerts there from your school's own number, and brings their replies back to the right teacher." />
                                    <Grid container spacing={2.5}>
                                        {COMMUNICATION.points.map((p) => (
                                            <Grid size={{ xs: 12, sm: 6 }} key={p.title}>
                                                <Box sx={{ width: 40, height: 40, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: alpha(WA_GREEN, 0.12), color: WA_GREEN, mb: 1.5 }}>
                                                    {p.icon}
                                                </Box>
                                                <Typography fontWeight={700} gutterBottom component="h3">{p.title}</Typography>
                                                <Typography variant="body2" color="text.secondary">{p.desc}</Typography>
                                            </Grid>
                                        ))}
                                    </Grid>
                                </Grid>
                                <Grid size={{ xs: 12, md: 6 }}>
                                    <WhatsAppPreview />
                                    <Stack spacing={1} sx={{ mt: 3 }}>
                                        {COMMUNICATION.trust.map((t) => (
                                            <Stack key={t} direction="row" spacing={1} alignItems="flex-start">
                                                <CheckCircle sx={{ fontSize: 18, color: WA_GREEN, mt: 0.2 }} />
                                                <Typography variant="body2" fontWeight={600}>{t}</Typography>
                                            </Stack>
                                        ))}
                                    </Stack>
                                </Grid>
                            </Grid>
                        </Container>
                    </Box>

                    {/* AI tools: hidden until schools can buy Pro */}
                    {proPrice && (
                        <Box id="ai" sx={section}>
                            <Container maxWidth="lg">
                                <Grid container spacing={{ xs: 5, md: 6 }} alignItems="center">
                                    <Grid size={{ xs: 12, md: 6 }} order={{ xs: 2, md: 1 }}>
                                        <AiDraftPreview />
                                        <Stack spacing={1} sx={{ mt: 3, maxWidth: 460, mx: 'auto' }}>
                                            {AI_TOOLS.trust.map((t) => (
                                                <Stack key={t} direction="row" spacing={1} alignItems="flex-start">
                                                    <CheckCircle sx={{ fontSize: 18, color: 'primary.main', mt: 0.2 }} />
                                                    <Typography variant="body2" fontWeight={600}>{t}</Typography>
                                                </Stack>
                                            ))}
                                        </Stack>
                                    </Grid>
                                    <Grid size={{ xs: 12, md: 6 }} order={{ xs: 1, md: 2 }}>
                                        <SectionTitle kicker="AI tools · Pro" title="A first draft to start from, checked by the teacher" desc={`Teachers choose their own notes, past papers or textbook pages, and AI drafts from them. An optional extra at ${proPrice} per learner a month.`} />
                                        <Grid container spacing={2.5}>
                                            {AI_TOOLS.points.map((p) => (
                                                <Grid size={{ xs: 12, sm: 6 }} key={p.title}>
                                                    <Box sx={{ width: 40, height: 40, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: alpha(BRAND_MAIN, 0.1), color: 'primary.main', mb: 1.5 }}>
                                                        {p.icon}
                                                    </Box>
                                                    <Typography fontWeight={700} gutterBottom component="h3">{p.title}</Typography>
                                                    <Typography variant="body2" color="text.secondary">{p.desc}</Typography>
                                                </Grid>
                                            ))}
                                        </Grid>
                                    </Grid>
                                </Grid>
                            </Container>
                        </Box>
                    )}

                    {/* For whom */}
                    <Box sx={{ ...section, bgcolor: NAVY, color: '#f8fafc' }}>
                        <Container maxWidth="lg">
                            <SectionTitle light kicker="For everyone at school" title="Each person sees what they need" desc="Principals see the whole school. Teachers see their own classes. Parents see their own children." />
                            <Grid container spacing={2.5}>
                                {AUDIENCES.map((a) => (
                                    <Grid size={{ xs: 12, md: 4 }} key={a.title}>
                                        <Box sx={{ height: '100%', borderRadius: 3, overflow: 'hidden', bgcolor: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)' }}>
                                            <Box sx={{ position: 'relative', height: 210 }}>
                                                <Image src={a.image} alt={a.alt} fill sizes="(max-width: 900px) 100vw, 33vw" style={{ objectFit: 'cover' }} />
                                            </Box>
                                            <Box sx={{ p: 3 }}>
                                                <Typography variant="h6" component="h3" fontWeight={700} gutterBottom>{a.title}</Typography>
                                                <Typography variant="body2" sx={{ color: 'rgba(248,250,252,0.85)' }}>{a.desc}</Typography>
                                            </Box>
                                        </Box>
                                    </Grid>
                                ))}
                            </Grid>
                        </Container>
                    </Box>

                    {/* Why */}
                    <Box id="why" sx={section}>
                        <Container maxWidth="lg">
                            <SectionTitle kicker="Why BrightCampus" title="Built for the way South African schools work" />
                            <Grid container spacing={2.5}>
                                {WHY.map((w) => (
                                    <Grid size={{ xs: 12, sm: 6 }} key={w.title}>
                                        <Stack direction="row" spacing={2}>
                                            <CheckCircle sx={{ color: 'primary.main', mt: 0.3 }} />
                                            <Box>
                                                <Typography fontWeight={700} gutterBottom component="h3">{w.title}</Typography>
                                                <Typography color="text.secondary">{w.desc}</Typography>
                                            </Box>
                                        </Stack>
                                    </Grid>
                                ))}
                            </Grid>

                            <Divider sx={{ my: { xs: 6, md: 8 } }} />

                            <Typography variant="h5" component="h3" fontWeight={800} gutterBottom>How a school starts</Typography>
                            <Typography color="text.secondary" sx={{ mb: 3, maxWidth: 640 }}>A school starts with one grade, not the whole campus on the first day.</Typography>
                            <Grid container spacing={2.5}>
                                {STEPS.map((s) => (
                                    <Grid size={{ xs: 12, md: 4 }} key={s.n}>
                                        <Paper variant="outlined" sx={{ p: 3, height: '100%', borderRadius: 3 }}>
                                            <Box sx={{ width: 36, height: 36, borderRadius: '50%', bgcolor: 'primary.main', color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 800, mb: 2 }}>{s.n}</Box>
                                            <Typography fontWeight={700} gutterBottom component="h4">{s.title}</Typography>
                                            <Typography variant="body2" color="text.secondary">{s.desc}</Typography>
                                        </Paper>
                                    </Grid>
                                ))}
                            </Grid>
                        </Container>
                    </Box>

                    {/* Pricing */}
                    <Box id="pricing" sx={{ ...section, bgcolor: 'grey.50' }}>
                        <Container maxWidth="lg">
                            <SectionTitle kicker="Pricing" title="One simple price" desc={proPrice ? 'You pay for the learners at your school. AI tools for teachers are an optional extra.' : 'No plans to compare, no features held back. You pay for the learners at your school, and that is it.'} />
                            <Grid container spacing={3} alignItems="stretch">
                                <Grid size={{ xs: 12, md: 5 }}>
                                    <Paper sx={{ p: { xs: 3, md: 4 }, height: '100%', borderRadius: 4, border: '2px solid', borderColor: 'primary.main' }}>
                                        <Typography variant="overline" fontWeight={700} color="primary.main">Every school</Typography>
                                        <Stack direction="row" alignItems="baseline" spacing={1} sx={{ my: 1 }}>
                                            <Typography sx={{ fontSize: { xs: '3rem', md: '3.6rem' }, fontWeight: 800, lineHeight: 1 }}>{price}</Typography>
                                        </Stack>
                                        <Typography color="text.secondary" mb={3}>per active learner, per month</Typography>
                                        <Stack spacing={1.25} mb={3}>
                                            {[
                                                proPrice ? 'Everything your school needs day to day' : 'Every feature, for every school',
                                                'Unlimited staff and parent accounts',
                                                'Pay only for active learners',
                                                'Help to set up your classes and learners',
                                                'Your school’s logo, colours and web address',
                                                'WhatsApp from your school’s own number',
                                            ].map((t) => (
                                                <Stack key={t} direction="row" spacing={1} alignItems="flex-start">
                                                    <CheckCircle sx={{ fontSize: 20, color: 'success.main', mt: 0.2 }} />
                                                    <Typography>{t}</Typography>
                                                </Stack>
                                            ))}
                                        </Stack>
                                        {proPrice && (
                                            <Paper variant="outlined" sx={{ p: 2, mb: 3, borderRadius: 3 }}>
                                                <Typography fontWeight={700}>Pro: add {proPrice} per learner, per month</Typography>
                                                <Typography variant="body2" color="text.secondary">Teachers draft quizzes, tests, exam papers, lesson plans, worksheets and homework with AI from your school&apos;s own lesson documents, and staff draft notices to parents. A chat helps staff with lesson topics and with using the app. They check every draft before anyone else sees it.</Typography>
                                                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>{AI_TOOLS.allowance}</Typography>
                                            </Paper>
                                        )}
                                        <Button href="#contact" variant="contained" size="large" fullWidth>Book a demo</Button>
                                    </Paper>
                                </Grid>
                                <Grid size={{ xs: 12, md: 7 }}>
                                    <Stack spacing={3} height="100%">
                                        <PriceCalculator price={pricePerLearner} proPrice={proPricePerLearner} />
                                        <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, flexGrow: 1 }}>
                                            <Typography fontWeight={700} gutterBottom>Everything included</Typography>
                                            <Grid container spacing={1}>
                                                {FEATURE_GROUPS.flatMap((g) => g.items).map((f) => (
                                                    <Grid size={{ xs: 12, sm: 6 }} key={f.title}>
                                                        <Stack direction="row" spacing={1} alignItems="center">
                                                            <CheckCircle sx={{ fontSize: 16, color: 'primary.main' }} />
                                                            <Typography variant="body2">{f.title}</Typography>
                                                        </Stack>
                                                    </Grid>
                                                ))}
                                            </Grid>
                                        </Paper>
                                    </Stack>
                                </Grid>
                            </Grid>
                        </Container>
                    </Box>

                    {/* FAQ */}
                    <Box id="faq" sx={section}>
                        <Container maxWidth="md">
                            <SectionTitle kicker="Questions" title="Frequently asked questions" />
                            {faq(proPrice || null).map((f, i) => (
                                <Accordion key={f.q} disableGutters elevation={0} defaultExpanded={i === 0} sx={{ border: '1px solid', borderColor: 'divider', '&:not(:last-of-type)': { borderBottom: 0 }, '&::before': { display: 'none' } }}>
                                    <AccordionSummary expandIcon={<ExpandMore />}>
                                        <Typography fontWeight={700} component="h3">{f.q}</Typography>
                                    </AccordionSummary>
                                    <AccordionDetails>
                                        <Typography color="text.secondary">{f.a}</Typography>
                                    </AccordionDetails>
                                </Accordion>
                            ))}
                        </Container>
                    </Box>

                    {/* Contact */}
                    <Box id="contact" sx={{ ...section, bgcolor: NAVY, color: '#f8fafc' }}>
                        <Container maxWidth="lg">
                            <Grid container spacing={{ xs: 4, md: 6 }}>
                                <Grid size={{ xs: 12, md: 5 }}>
                                    <SectionTitle light kicker="Contact" title="See it working at your school" desc="Tell us about your school. We reply by email and can walk you through a live class." />
                                    <Typography fontWeight={700}>Email</Typography>
                                    <Typography component="a" href={`mailto:${BRAND.contactEmail}`} sx={{ color: '#fdba74', display: 'inline-block', mb: 3, wordBreak: 'break-all' }}>
                                        {BRAND.contactEmail}
                                    </Typography>
                                    <Typography variant="body2" sx={{ color: 'rgba(248,250,252,0.75)' }}>{BRAND.vision}</Typography>
                                </Grid>
                                <Grid size={{ xs: 12, md: 7 }}>
                                    <Paper sx={{ p: { xs: 2.5, md: 4 }, borderRadius: 4, position: 'relative' }}>
                                        <ContactForm />
                                    </Paper>
                                </Grid>
                            </Grid>
                        </Container>
                    </Box>
                </Box>

                <Box component="footer" sx={{ py: 5, borderTop: '1px solid', borderColor: 'divider' }}>
                    <Container maxWidth="lg">
                        <Stack direction={{ xs: 'column', md: 'row' }} spacing={3} justifyContent="space-between" alignItems={{ md: 'center' }}>
                            <Box>
                                <BrandLogo height={36} />
                                <Typography variant="body2" color="text.secondary" sx={{ mt: 1, maxWidth: 360 }}>{BRAND.tagline}</Typography>
                            </Box>
                            <Stack direction="row" flexWrap="wrap" useFlexGap gap={0.5} component="nav" aria-label="Footer">
                                {nav.map((item) => (
                                    <Button key={item.href} href={item.href} color="inherit" size="small">{item.label}</Button>
                                ))}
                                <Button component={Link} href="/privacy" color="inherit" size="small">Privacy</Button>
                                {TERMS_PUBLISHED && <Button component={Link} href="/terms" color="inherit" size="small">Terms</Button>}
                                <Button component={Link} href="/auth/signin" color="inherit" size="small">Sign in</Button>
                            </Stack>
                        </Stack>
                        <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 3 }}>
                            © {new Date().getFullYear()} {BRAND.name}. Prices in South African rand.
                        </Typography>
                    </Container>
                </Box>
            </Box>
        </ThemeProvider>
    );
}
