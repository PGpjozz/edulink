import { createTheme, ThemeOptions, alpha, darken, lighten, getContrastRatio } from '@mui/material/styles';
import { Inter, Outfit } from 'next/font/google';
import type {} from '@mui/x-data-grid/themeAugmentation';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
});

const outfit = Outfit({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-outfit',
});

/** A safe brand colour: falls back to the default if the saved value is not a colour. */
function safeColor(c: string): string {
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c) ? c : '#f59e0b';
}

/** The brand colour, darkened (light mode) or lightened (dark mode) until text in it is readable. */
function readableBrand(c: string, isDark: boolean): string {
  const bg = isDark ? '#1e293b' : '#ffffff';
  let out = c;
  for (let i = 1; i <= 8 && getContrastRatio(out, bg) < 4.5; i++) {
    out = isDark ? lighten(c, i * 0.1) : darken(c, i * 0.1);
  }
  return out;
}

export const getTheme = (mode: 'light' | 'dark', rawPrimary: string = '#f59e0b') => {
  const isDark = mode === 'dark';
  const primaryColor = safeColor(rawPrimary);
  // Dark text on light school colours (yellow, light green), white on dark ones.
  const primaryText = getContrastRatio(primaryColor, '#ffffff') >= 3 ? '#ffffff' : '#0f172a';
  const brandText = readableBrand(primaryColor, isDark);

  const themeOptions: ThemeOptions = {
    typography: {
      fontFamily: `${inter.style.fontFamily}, sans-serif`,
      h1: { fontFamily: `${outfit.style.fontFamily}, sans-serif`, fontWeight: 700, letterSpacing: '-0.02em' },
      h2: { fontFamily: `${outfit.style.fontFamily}, sans-serif`, fontWeight: 700, letterSpacing: '-0.02em' },
      h3: { fontFamily: `${outfit.style.fontFamily}, sans-serif`, fontWeight: 600, letterSpacing: '-0.01em' },
      h4: { fontFamily: `${outfit.style.fontFamily}, sans-serif`, fontWeight: 600, letterSpacing: '-0.01em' },
      h5: { fontFamily: `${outfit.style.fontFamily}, sans-serif`, fontWeight: 600 },
      h6: { fontFamily: `${outfit.style.fontFamily}, sans-serif`, fontWeight: 600 },
      body1: { lineHeight: 1.6 },
      body2: { lineHeight: 1.55 },
      button: { fontWeight: 600 },
    },
    palette: {
      mode,
      primary: {
        main: primaryColor,
        light: lighten(primaryColor, 0.25),
        dark: darken(primaryColor, 0.2),
        contrastText: primaryText,
      },
      secondary: {
        main: '#06b6d4',
        light: '#67e8f9',
        dark: '#0891b2',
        contrastText: '#ffffff',
      },
      success: { main: '#10b981' },
      warning: { main: '#f59e0b' },
      error: { main: '#ef4444' },
      info: { main: '#3b82f6' },
      background: {
        default: isDark ? '#0f172a' : '#f1f5f9',
        paper: isDark ? '#1e293b' : '#ffffff',
      },
      text: {
        primary: isDark ? '#f1f5f9' : '#0f172a',
        secondary: isDark ? '#94a3b8' : '#64748b',
      },
      divider: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.08)',
      action: {
        hover: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.04)',
      },
    },
    shape: {
      borderRadius: 12,
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: {
            scrollBehavior: 'smooth',
          },
          // A clear ring for keyboard users; mouse clicks do not show it.
          ':focus-visible': {
            outline: `2px solid ${brandText}`,
            outlineOffset: 2,
          },
          '@media (prefers-reduced-motion: reduce)': {
            '*, *::before, *::after': {
              animationDuration: '0.01ms !important',
              transitionDuration: '0.01ms !important',
              scrollBehavior: 'auto !important',
            },
          },
        },
      },
      MuiDataGrid: {
        defaultProps: {
          localeText: {
            noRowsLabel: 'Nothing here yet',
            noResultsOverlayLabel: 'No matches. Try a different search.',
            toolbarQuickFilterPlaceholder: 'Search…',
          },
        },
      },
      MuiButtonBase: {
        styleOverrides: {
          root: {
            '&.Mui-focusVisible': {
              outline: `2px solid ${brandText}`,
              outlineOffset: 2,
            },
          },
        },
      },
      MuiButton: {
        styleOverrides: {
          root: {
            textTransform: 'none',
            fontWeight: 600,
            borderRadius: 10,
            padding: '8px 20px',
            boxShadow: 'none',
          },
          containedPrimary: {
            background: `linear-gradient(135deg, ${primaryColor} 0%, ${alpha(primaryColor, 0.85)} 100%)`,
            boxShadow: `0px 4px 14px ${alpha(primaryColor, isDark ? 0.45 : 0.28)}`,
            '&:hover': {
              boxShadow: `0px 6px 20px ${alpha(primaryColor, isDark ? 0.55 : 0.35)}`,
            },
          },
          outlined: {
            borderWidth: 1.5,
            '&:hover': { borderWidth: 1.5 },
          },
          textPrimary: { color: brandText },
          outlinedPrimary: { color: brandText, borderColor: alpha(brandText, 0.5) },
        },
      },
      MuiPaper: {
        styleOverrides: {
          root: { backgroundImage: 'none' },
          elevation1: {
            boxShadow: isDark ? '0px 4px 24px rgba(0, 0, 0, 0.35)' : '0px 2px 16px rgba(15, 23, 42, 0.06)',
            border: isDark ? '1px solid rgba(255, 255, 255, 0.06)' : '1px solid rgba(15, 23, 42, 0.06)',
          },
        },
      },
      MuiCard: {
        styleOverrides: {
          root: {
            borderRadius: 16,
            border: isDark ? '1px solid rgba(255, 255, 255, 0.06)' : '1px solid rgba(15, 23, 42, 0.06)',
            boxShadow: isDark ? '0px 4px 20px rgba(0,0,0,0.25)' : '0px 2px 12px rgba(15, 23, 42, 0.04)',
          },
        },
      },
      MuiTextField: {
        defaultProps: { size: 'small' },
        styleOverrides: {
          root: {
            '& .MuiOutlinedInput-root': {
              borderRadius: 10,
              '&.Mui-focused fieldset': {
                borderWidth: 2,
                borderColor: primaryColor,
              },
            },
          },
        },
      },
      MuiSelect: {
        styleOverrides: {
          root: {
            borderRadius: 10,
          },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: 10,
            '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
              borderWidth: 2,
              borderColor: primaryColor,
            },
          },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: { fontWeight: 600, borderRadius: 8 },
          outlined: { borderWidth: 1.5 },
        },
      },
      MuiTableHead: {
        styleOverrides: {
          root: {
            '& .MuiTableCell-head': {
              fontWeight: 700,
              bgcolor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15, 23, 42, 0.03)',
            },
          },
        },
      },
      MuiTableRow: {
        styleOverrides: {
          root: {
            '&:hover': {
              bgcolor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(15, 23, 42, 0.02)',
            },
          },
        },
      },
      MuiAlert: {
        styleOverrides: {
          root: { borderRadius: 12 },
          standardSuccess: {
            bgcolor: isDark ? alpha('#10b981', 0.12) : alpha('#10b981', 0.08),
          },
          standardError: {
            bgcolor: isDark ? alpha('#ef4444', 0.12) : alpha('#ef4444', 0.08),
          },
          standardWarning: {
            bgcolor: isDark ? alpha('#f59e0b', 0.12) : alpha('#f59e0b', 0.08),
          },
          standardInfo: {
            bgcolor: isDark ? alpha('#3b82f6', 0.12) : alpha('#3b82f6', 0.08),
          },
        },
      },
      MuiSkeleton: {
        styleOverrides: {
          root: {
            borderRadius: 8,
            bgcolor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15, 23, 42, 0.06)',
          },
        },
      },
      MuiListItemButton: {
        styleOverrides: {
          root: {
            borderRadius: 10,
            '&.Mui-selected': {
              bgcolor: alpha(primaryColor, isDark ? 0.18 : 0.1),
              color: brandText,
              '&:hover': {
                bgcolor: alpha(primaryColor, isDark ? 0.22 : 0.14),
              },
              '& .MuiListItemIcon-root': {
                color: brandText,
              },
            },
          },
        },
      },
      MuiAppBar: {
        styleOverrides: {
          root: {
            backgroundColor: isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.85)',
            color: isDark ? '#f1f5f9' : '#0f172a',
          },
        },
      },
      MuiDrawer: {
        styleOverrides: {
          paper: {
            backgroundColor: isDark ? '#1e293b' : 'rgba(255, 255, 255, 0.92)',
          },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: { borderRadius: 16 },
        },
      },
      MuiTabs: {
        styleOverrides: {
          indicator: { height: 3, borderRadius: 3 },
        },
      },
    },
  };

  return createTheme(themeOptions);
};

const defaultTheme = getTheme('light');
export default defaultTheme;
