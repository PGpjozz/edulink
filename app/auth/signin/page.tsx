'use client';

import { useState, useEffect, Suspense } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Box,
  Button,
  TextField,
  Typography,
  Alert,
  CircularProgress,
  InputAdornment,
  IconButton,
  Divider,
  Stack,
} from '@mui/material';
import { Visibility, VisibilityOff } from '@mui/icons-material';
import { useThemeContext } from '@/app/theme/ThemeContext';
import { BRAND } from '@/lib/branding';
import BrandLogo from '@/app/components/BrandLogo';
import { TERMS_PUBLISHED } from '@/lib/legal';

type PublicBranding = {
  schoolName: string;
  logoUrl: string | null;
};

const DEMO_ACCOUNTS = [
  { role: 'Principal', identifier: 'principal@westview.edu.za', password: 'password123' },
  { role: 'Teacher', identifier: 'jvanzyl@westview.edu.za', password: 'password123' },
  { role: 'Parent', identifier: 'mnkosi@parent.co.za', password: 'password123' },
  { role: 'Learner', identifier: '0801015001085', password: 'password123' },
] as const;

/** Demo logins are only shown when ENABLE_DEMO_ACCOUNTS=true at build time (see next.config.ts). */
const SHOW_DEMO_ACCOUNTS = process.env.NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS === 'true';

function SignInPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { schoolName, logoUrl, setPrimaryColor } = useThemeContext();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [branding, setBranding] = useState<PublicBranding | null>(null);

  useEffect(() => {
    if (searchParams.get('reason') === 'suspended') {
      setError('This school is suspended. Contact BrightCampus to restore access.');
    }
  }, [searchParams]);

  // Links from the school (e.g. /auth/signin?school=westview) show its name, logo and colour.
  const schoolParam = searchParams.get('school')?.trim().toLowerCase() ?? '';
  useEffect(() => {
    if (!schoolParam) return;
    fetch(`/api/school/branding/public?subdomain=${encodeURIComponent(schoolParam)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { name?: string | null; logoUrl?: string | null; primaryColor?: string | null } | null) => {
        if (data?.name) setBranding({ schoolName: data.name, logoUrl: data.logoUrl ?? null });
        if (data?.primaryColor && /^#[0-9a-f]{6}$/i.test(data.primaryColor)) setPrimaryColor(data.primaryColor);
      })
      .catch(() => {});
  }, [schoolParam, setPrimaryColor]);

  const displayName = branding?.schoolName || schoolName || BRAND.name;
  const displayLogo = branding?.logoUrl || logoUrl;
  const isSchoolBranded = Boolean(branding?.schoolName || schoolName);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const result = await signIn('credentials', {
        identifier: identifier.trim(),
        password,
        redirect: false,
      });

      if (result?.error) {
        const raw = result.error.toLowerCase();
        setError(
          raw.includes('too many')
            ? 'Too many sign-in attempts. Please wait 15 minutes and try again.'
            : raw.includes('suspended') || raw.includes('inactive')
              ? 'This school is suspended. Contact BrightCampus to restore access.'
              : 'That sign-in name or password is not right. Ask your school to reset it if you are stuck.',
        );
      } else {
        router.push('/dashboard');
        router.refresh();
      }
    } catch {
      setError('An error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        bgcolor: 'background.default',
      }}
    >
      <Box
        sx={{
          display: { xs: 'none', md: 'flex' },
          width: '42%',
          minHeight: '100vh',
          background: (theme) =>
            `linear-gradient(145deg, ${theme.palette.primary.main} 0%, ${theme.palette.primary.dark} 55%, #0f172a 100%)`,
          color: 'primary.contrastText',
          flexDirection: 'column',
          justifyContent: 'center',
          px: 6,
          py: 8,
        }}
      >
        <Box sx={{ maxWidth: 400 }}>
          {displayLogo ? (
            <Box
              component="img"
              src={displayLogo}
              alt={`${displayName} logo`}
              sx={{
                height: isSchoolBranded ? 56 : 64,
                mb: 3,
                objectFit: 'contain',
                ...(isSchoolBranded ? { filter: 'brightness(0) invert(1)' } : {}),
              }}
            />
          ) : (
            <Box mb={3}>
              <BrandLogo variant="full" height={64} onDark />
            </Box>
          )}
          <Typography variant="h3" fontWeight={800} gutterBottom sx={{ letterSpacing: '-0.03em' }}>
            {displayName}
          </Typography>
          <Typography variant="h6" sx={{ opacity: 0.88, fontWeight: 400, lineHeight: 1.6 }}>
            One place for grades, attendance, homework, and school communication.
          </Typography>
        </Box>
      </Box>

      <Box
        sx={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          p: { xs: 2, sm: 4 },
        }}
      >
        <Box sx={{ width: '100%', maxWidth: 420 }}>
          <Box sx={{ display: { xs: 'block', md: 'none' }, textAlign: 'center', mb: 3 }}>
            {displayLogo ? (
              <Box component="img" src={displayLogo} alt={`${displayName} logo`} sx={{ height: 48, mb: 1, objectFit: 'contain' }} />
            ) : (
              <Box display="flex" justifyContent="center" mb={1}>
                <BrandLogo variant="full" height={48} />
              </Box>
            )}
            <Typography variant="h5" fontWeight={700}>
              {displayName}
            </Typography>
          </Box>

          <Typography variant="h4" fontWeight={700} gutterBottom sx={{ display: { xs: 'none', md: 'block' } }}>
            Sign in
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            Sign in with your email, ID or learner number, or cellphone number
          </Typography>

          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}

          <Box component="form" onSubmit={handleSubmit}>
            <TextField
              fullWidth
              label="Email, ID or cellphone number"
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              required
              autoComplete="username"
              sx={{ mb: 2 }}
            />
            <TextField
              fullWidth
              label="Password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              sx={{ mb: 1 }}
              InputProps={{
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton onClick={() => setShowPassword(!showPassword)} edge="end" aria-label="toggle password">
                      {showPassword ? <VisibilityOff /> : <Visibility />}
                    </IconButton>
                  </InputAdornment>
                ),
              }}
            />
            <Box sx={{ textAlign: 'right', mb: 3 }}>
              <Link href="/auth/forgot-password" style={{ fontSize: '0.875rem' }}>
                Forgot password?
              </Link>
            </Box>
            <Button type="submit" fullWidth variant="contained" size="large" disabled={loading} sx={{ py: 1.5, mb: 2 }}>
              {loading ? <CircularProgress size={24} color="inherit" /> : 'Sign in'}
            </Button>
          </Box>

          {SHOW_DEMO_ACCOUNTS && (
          <Box
            sx={{
              mt: 1,
              mb: 2,
              p: 2,
              borderRadius: 2,
              border: 1,
              borderColor: 'divider',
              bgcolor: 'action.hover',
            }}
          >
            <Typography variant="subtitle2" fontWeight={700} gutterBottom>
              Try the demo
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.5 }}>
              Click a role to fill the form. Password for every account is password123.
            </Typography>
            <Stack spacing={1}>
              {DEMO_ACCOUNTS.map((account) => (
                <Button
                  key={account.role}
                  type="button"
                  variant="outlined"
                  size="small"
                  disabled={loading}
                  onClick={() => {
                    setError('');
                    setIdentifier(account.identifier);
                    setPassword(account.password);
                  }}
                  sx={{
                    justifyContent: 'space-between',
                    textTransform: 'none',
                    px: 1.5,
                    py: 0.75,
                  }}
                >
                  <Typography variant="body2" fontWeight={600} component="span">
                    {account.role}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" component="span" sx={{ ml: 1 }}>
                    {account.identifier}
                  </Typography>
                </Button>
              ))}
            </Stack>
          </Box>
          )}

          <Divider sx={{ my: 2 }} />
          <Typography variant="body2" color="text.secondary" textAlign="center">
            <Link href="/privacy">Privacy policy</Link>
            {TERMS_PUBLISHED && <>{' · '}<Link href="/terms">Terms of use</Link></>}
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}

export default function SignInPageSuspense() {
  return (
    <Suspense fallback={null}>
      <SignInPage />
    </Suspense>
  );
}
