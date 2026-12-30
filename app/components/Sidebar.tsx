'use client';

import {
    Box,
    Drawer,
    List,
    ListItem,
    ListItemButton,
    ListItemIcon,
    ListItemText,
    Typography,
    Divider,
    Collapse,
    useTheme,
    Badge
} from '@mui/material';
import { Logout, Brightness4, Brightness7, ExpandLess, ExpandMore, Search } from '@mui/icons-material';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { signOut, useSession } from 'next-auth/react';
import { BRAND, BRAND_DEFAULTS } from '@/lib/branding';
import { useThemeContext } from '@/app/theme/ThemeContext';
import { useEffect, useMemo, useState } from 'react';
import RoleSwitcher from '@/app/components/RoleSwitcher';
import RoleChip from '@/app/components/ui/RoleChip';
import { useAiDrafts } from '@/app/components/useAiDrafts';
import { isStaffRole } from '@/lib/permissions';
import { getNavSections, type NavLink } from '@/app/components/nav-config';
import { openQuickSearch } from '@/app/components/QuickSearch';

const DRAWER_WIDTH = 280;
const COLLAPSE_KEY = 'nav:folded';

interface SidebarProps {
    mobileOpen?: boolean;
    onClose?: () => void;
}

export default function Sidebar({ mobileOpen = false, onClose }: SidebarProps) {
    const theme = useTheme();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const currentTab = searchParams.get('tab');
    const router = useRouter();
    const { data: session } = useSession();
    const { mode, toggleTheme, logoUrl, schoolName } = useThemeContext();
    const [unreadCount, setUnreadCount] = useState(0);
    const [unreadMessages, setUnreadMessages] = useState(0);
    // Section titles the user folded or unfolded (overrides the default).
    const [folded, setFolded] = useState<Record<string, boolean>>({});

    useEffect(() => {
        try {
            const saved = JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '{}');
            if (saved && typeof saved === 'object') setFolded(saved);
        } catch {}
    }, []);

    useEffect(() => {
        if (session?.user?.role === 'PARENT') {
            fetch('/api/notifications')
                .then(res => res.json())
                .then(data => {
                    const unread = Array.isArray(data) ? data.filter((n: { isRead?: boolean }) => !n.isRead).length : 0;
                    setUnreadCount(unread);
                })
                .catch(err => console.error('Failed to fetch unread count', err));
        }
    }, [session]);

    useEffect(() => {
        const role = session?.user?.role;
        const messagingRoles = ['PARENT', 'TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN'];
        if (role && messagingRoles.includes(role)) {
            fetch('/api/messages?unreadOnly=true')
                .then(res => res.json())
                .then(data => {
                    if (Array.isArray(data)) setUnreadMessages(data.length);
                })
                .catch(() => {});
        }
    }, [session]);

    const primaryRole = session?.user?.primaryRole ?? session?.user?.role ?? '';
    const activeRole = session?.user?.activeRole ?? primaryRole;
    const teaches = Boolean(session?.user?.hasTeacherProfile);
    const [aiDrafts] = useAiDrafts(isStaffRole(primaryRole));
    const hasAi = typeof aiDrafts === 'number';
    const sections = useMemo(
        () => getNavSections(activeRole, primaryRole, teaches, hasAi),
        [activeRole, primaryRole, teaches, hasAi]
    );

    if (!session) return null;

    // The menu entry whose path is the longest match for the current page.
    const activePath = sections
        .flatMap((sec) => sec.items.map((it) => it.path))
        .filter((p) => pathname === p || pathname.startsWith(`${p}/`))
        .sort((x, y) => y.length - x.length)[0];
    const isActivePath = (path: string) =>
        path === activePath && !(path === '/dashboard/principal' && currentTab);

    const toggleSection = (title: string, isOpen: boolean) => {
        const next = { ...folded, [title]: isOpen };
        setFolded(next);
        try {
            localStorage.setItem(COLLAPSE_KEY, JSON.stringify(next));
        } catch {}
    };

    const renderItem = (item: NavLink) => {
        const isActive = isActivePath(item.path);
        const count = item.badge === 'alerts' ? unreadCount : item.badge === 'messages' ? unreadMessages : 0;
        return (
            <ListItem key={item.path} disablePadding sx={{ mb: 0.25 }}>
                <ListItemButton
                    selected={isActive}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                        router.push(item.path);
                        requestAnimationFrame(() => (document.activeElement as HTMLElement | null)?.blur?.());
                        if (onClose) onClose();
                    }}
                    sx={{
                        borderRadius: 2,
                        mx: 1.5,
                        py: 0.75,
                        borderLeft: isActive ? 3 : 0,
                        borderColor: 'primary.main',
                        pl: isActive ? 1.5 : 2,
                    }}
                >
                    <ListItemIcon sx={{ minWidth: 40, color: isActive ? 'primary.main' : 'text.secondary' }}>
                        {count > 0 ? (
                            <Badge badgeContent={count} color="error">
                                {item.icon}
                            </Badge>
                        ) : (
                            item.icon
                        )}
                    </ListItemIcon>
                    <ListItemText
                        primary={item.label}
                        primaryTypographyProps={{ fontWeight: isActive ? 700 : 500, fontSize: '0.92rem' }}
                    />
                </ListItemButton>
            </ListItem>
        );
    };

    const drawerContent = (
        <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
            <Box p={2.5} display="flex" alignItems="center" gap={2}>
                {logoUrl ? (
                    <Box component="img" src={logoUrl} alt="School logo" sx={{ width: 40, height: 40, borderRadius: 1, objectFit: 'contain' }} />
                ) : (
                    <Box
                        component="img"
                        src={BRAND.logoIconUrl}
                        alt={`${BRAND_DEFAULTS.appName} logo`}
                        sx={{ width: 40, height: 40, borderRadius: 1, objectFit: 'contain' }}
                    />
                )}
                <Typography variant="h6" fontWeight="bold" sx={{ color: 'primary.main' }} noWrap>
                    {schoolName || BRAND_DEFAULTS.appName}
                </Typography>
            </Box>

            <Divider sx={{ mb: 1.5 }} />

            <RoleSwitcher />

            <Box px={2} mb={2}>
                <Box p={2} sx={{ bgcolor: 'action.hover', borderRadius: 2 }}>
                    <Typography variant="subtitle2" fontWeight="bold">{session.user.name}</Typography>
                    <Box mt={0.5}>
                        <RoleChip role={activeRole} />
                    </Box>
                </Box>
            </Box>

            <Box px={2} mb={1}>
                <ListItemButton
                    onClick={() => {
                        onClose?.();
                        openQuickSearch();
                    }}
                    sx={{ borderRadius: 2, border: 1, borderColor: 'divider', py: 0.75 }}
                    aria-label="Search (Ctrl+K)"
                >
                    <ListItemIcon sx={{ minWidth: 36 }}><Search fontSize="small" /></ListItemIcon>
                    <ListItemText primary="Search" primaryTypographyProps={{ color: 'text.secondary', fontSize: '0.9rem' }} />
                    <Typography variant="caption" color="text.secondary" sx={{ border: 1, borderColor: 'divider', borderRadius: 1, px: 0.75 }}>
                        Ctrl K
                    </Typography>
                </ListItemButton>
            </Box>

            <List component="div" sx={{ flexGrow: 1, overflowY: 'auto', py: 0 }}>
                {sections.map((section, i) => {
                    if (!section.title) return <Box key={`s${i}`}>{section.items.map(renderItem)}</Box>;
                    const hasActive = section.items.some((it) => isActivePath(it.path));
                    const isOpen = hasActive || (folded[section.title] ?? !section.collapsedByDefault);
                    return (
                        <Box key={section.title} mt={1}>
                            <ListItemButton
                                onClick={() => toggleSection(section.title as string, !isOpen)}
                                aria-expanded={isOpen}
                                sx={{ mx: 1.5, borderRadius: 2, py: 0.25 }}
                            >
                                <Typography
                                    variant="caption"
                                    color="text.secondary"
                                    fontWeight={700}
                                    sx={{ flexGrow: 1, textTransform: 'uppercase', letterSpacing: '0.06em' }}
                                >
                                    {section.title}
                                </Typography>
                                {isOpen ? <ExpandLess fontSize="small" color="action" /> : <ExpandMore fontSize="small" color="action" />}
                            </ListItemButton>
                            <Collapse in={isOpen} unmountOnExit>
                                {section.items.map(renderItem)}
                            </Collapse>
                        </Box>
                    );
                })}
            </List>

            <Box p={1.5} sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, borderTop: 1, borderColor: 'divider' }}>
                <ListItemButton
                    onClick={() => toggleTheme()}
                    sx={{
                        borderRadius: 2,
                        bgcolor: 'action.hover',
                        '&:hover': { bgcolor: 'action.selected' }
                    }}
                >
                    <ListItemIcon>
                        {mode === 'dark' ? <Brightness7 sx={{ color: 'warning.main' }} /> : <Brightness4 />}
                    </ListItemIcon>
                    <ListItemText primary={mode === 'dark' ? 'Light mode' : 'Dark mode'} />
                </ListItemButton>

                <ListItemButton onClick={() => signOut()} sx={{ borderRadius: 2, color: 'error.main' }}>
                    <ListItemIcon sx={{ color: 'error.main' }}><Logout /></ListItemIcon>
                    <ListItemText primary="Sign out" />
                </ListItemButton>
            </Box>
        </Box>
    );

    return (
        <Box component="nav" sx={{ width: { md: DRAWER_WIDTH }, flexShrink: { md: 0 } }}>
            {/* Mobile Drawer */}
            <Drawer
                variant="temporary"
                open={mobileOpen}
                onClose={onClose}
                ModalProps={{ keepMounted: true, disableScrollLock: true }} // Better open performance on mobile.
                sx={{
                    display: { xs: 'block', md: 'none' },
                    '& .MuiDrawer-paper': {
                        width: DRAWER_WIDTH,
                        boxSizing: 'border-box',
                        bgcolor: 'background.paper',
                        backgroundImage: 'none'
                    },
                }}
            >
                {drawerContent}
            </Drawer>

            {/* Desktop Drawer */}
            <Drawer
                variant="permanent"
                sx={{
                    display: { xs: 'none', md: 'block' },
                    '& .MuiDrawer-paper': {
                        width: DRAWER_WIDTH,
                        boxSizing: 'border-box',
                        bgcolor: mode === 'dark' ? '#1e293b' : 'rgba(255, 255, 255, 0.8)',
                        backdropFilter: 'blur(12px)',
                        borderRight: mode === 'dark' ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(0, 0, 0, 0.12)',
                        color: theme.palette.text.primary
                    },
                }}
                open
            >
                {drawerContent}
            </Drawer>
        </Box>
    );
}
