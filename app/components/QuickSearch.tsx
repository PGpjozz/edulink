'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import {
    Box,
    CircularProgress,
    Dialog,
    InputAdornment,
    List,
    ListItemButton,
    ListItemIcon,
    ListItemText,
    ListSubheader,
    TextField,
    Typography,
} from '@mui/material';
import { Class, Book, Person, Search, ArrowForward, ChildCare } from '@mui/icons-material';
import { useAiDrafts } from '@/app/components/useAiDrafts';
import { isStaffRole } from '@/lib/permissions';
import { flatNav, getNavSections } from '@/app/components/nav-config';

const OPEN_EVENT = 'quicksearch:open';

/** Open quick search from anywhere (sidebar button, top bar). */
export function openQuickSearch() {
    window.dispatchEvent(new Event(OPEN_EVENT));
}

type Hit = { kind: 'person' | 'class' | 'subject' | 'child'; id: string; label: string; detail: string; href: string };
type Row = { key: string; label: string; detail?: string; href: string; icon: React.ReactNode; group: string };

const KIND_ICON: Record<Hit['kind'], React.ReactNode> = {
    person: <Person />,
    class: <Class />,
    subject: <Book />,
    child: <ChildCare />,
};
const KIND_GROUP: Record<Hit['kind'], string> = {
    person: 'People',
    class: 'Classes',
    subject: 'Subjects',
    child: 'Children',
};

/**
 * Ctrl+K / Cmd+K search: jump to any page in the user's menu, or (for staff
 * and parents) to a person, class, subject or child.
 */
export default function QuickSearch() {
    const router = useRouter();
    const { data: session } = useSession();
    const [open, setOpen] = useState(false);
    const [q, setQ] = useState('');
    const [hits, setHits] = useState<Hit[]>([]);
    const [loading, setLoading] = useState(false);
    const [index, setIndex] = useState(0);
    const listRef = useRef<HTMLUListElement>(null);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                setOpen((o) => !o);
            }
        };
        const onOpen = () => setOpen(true);
        window.addEventListener('keydown', onKey);
        window.addEventListener(OPEN_EVENT, onOpen);
        return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener(OPEN_EVENT, onOpen);
        };
    }, []);

    useEffect(() => {
        if (!open) {
            setQ('');
            setHits([]);
        }
    }, [open]);

    // Search people, classes and subjects as the user types (debounced).
    useEffect(() => {
        const term = q.trim();
        if (term.length < 2) {
            setHits([]);
            setLoading(false);
            return;
        }
        setLoading(true);
        const ctrl = new AbortController();
        const t = setTimeout(() => {
            fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
                .then((r) => (r.ok ? r.json() : { hits: [] }))
                .then((d: { hits?: Hit[] }) => setHits(Array.isArray(d.hits) ? d.hits : []))
                .catch(() => {})
                .finally(() => setLoading(false));
        }, 200);
        return () => {
            clearTimeout(t);
            ctrl.abort();
        };
    }, [q]);

    const [aiDrafts] = useAiDrafts(isStaffRole(session?.user?.primaryRole ?? session?.user?.role ?? ''));
    const hasAi = typeof aiDrafts === 'number';
    const pages = useMemo(() => {
        if (!session) return [];
        const primary = session.user.primaryRole ?? session.user.role;
        const active = session.user.activeRole ?? primary;
        return flatNav(getNavSections(active, primary, Boolean(session.user.hasTeacherProfile), hasAi));
    }, [session, hasAi]);

    const rows: Row[] = useMemo(() => {
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        const pageRows = pages
            .filter((p) => {
                const hay = `${p.label} ${p.section ?? ''} ${p.keywords ?? ''}`.toLowerCase();
                return words.every((w) => hay.includes(w));
            })
            .filter((p, i, all) => all.findIndex((x) => x.path === p.path) === i)
            .slice(0, words.length ? 6 : 8)
            .map((p) => ({ key: `page:${p.path}`, label: p.label, detail: p.section, href: p.path, icon: p.icon, group: 'Pages' }));
        const hitRows = hits.map((h) => ({
            key: `${h.kind}:${h.id}`,
            label: h.label,
            detail: h.detail,
            href: h.href,
            icon: KIND_ICON[h.kind],
            group: KIND_GROUP[h.kind],
        }));
        return [...hitRows, ...pageRows];
    }, [pages, hits, q]);

    useEffect(() => setIndex(0), [rows.length, q]);

    useEffect(() => {
        listRef.current?.querySelector(`[data-row="${index}"]`)?.scrollIntoView({ block: 'nearest' });
    }, [index]);

    const go = (row?: Row) => {
        if (!row) return;
        setOpen(false);
        // Same page with a new ?q= (e.g. another person on the users page): reload so the filter applies.
        if (row.href.split('?')[0] === window.location.pathname && row.href.includes('?')) {
            window.location.assign(row.href);
            return;
        }
        router.push(row.href);
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setIndex((i) => Math.min(rows.length - 1, i + 1));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setIndex((i) => Math.max(0, i - 1));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            go(rows[index]);
        }
    };

    if (!session) return null;
    const isStaffOrParent = !['LEARNER', 'PROVIDER'].includes(session.user.activeRole ?? session.user.role);

    let lastGroup = '';
    return (
        <Dialog
            open={open}
            onClose={() => setOpen(false)}
            fullWidth
            maxWidth="sm"
            PaperProps={{ sx: { position: 'fixed', top: { xs: 16, sm: 80 }, m: { xs: 1, sm: 2 }, borderRadius: 3 } }}
            aria-label="Quick search"
        >
            <Box p={1.5} borderBottom={1} borderColor="divider">
                <TextField
                    autoFocus
                    fullWidth
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={onKeyDown}
                    placeholder={isStaffOrParent ? 'Search pages, people, classes...' : 'Search pages...'}
                    inputProps={{ 'aria-label': 'Search', role: 'combobox', 'aria-expanded': true, 'aria-controls': 'quick-search-list' }}
                    InputProps={{
                        startAdornment: (
                            <InputAdornment position="start">
                                {loading ? <CircularProgress size={20} /> : <Search />}
                            </InputAdornment>
                        ),
                    }}
                />
            </Box>
            <List id="quick-search-list" ref={listRef} role="listbox" sx={{ maxHeight: 420, overflowY: 'auto', py: 0 }}>
                {rows.map((row, i) => {
                    const header = row.group !== lastGroup ? row.group : null;
                    lastGroup = row.group;
                    return (
                        <Box key={row.key}>
                            {header && <ListSubheader sx={{ lineHeight: '32px' }}>{header}</ListSubheader>}
                            <ListItemButton
                                data-row={i}
                                role="option"
                                aria-selected={i === index}
                                selected={i === index}
                                onMouseEnter={() => setIndex(i)}
                                onClick={() => go(row)}
                            >
                                <ListItemIcon sx={{ minWidth: 40, color: 'text.secondary' }}>{row.icon}</ListItemIcon>
                                <ListItemText primary={row.label} secondary={row.detail} />
                                {i === index && <ArrowForward fontSize="small" color="action" />}
                            </ListItemButton>
                        </Box>
                    );
                })}
                {rows.length === 0 && (
                    <Box p={3} textAlign="center">
                        <Typography color="text.secondary">{loading ? 'Searching...' : `Nothing found for "${q}"`}</Typography>
                    </Box>
                )}
            </List>
            <Box px={2} py={1} borderTop={1} borderColor="divider" display={{ xs: 'none', sm: 'flex' }} gap={2}>
                <Typography variant="caption" color="text.secondary">↑ ↓ to move</Typography>
                <Typography variant="caption" color="text.secondary">Enter to open</Typography>
                <Typography variant="caption" color="text.secondary">Esc to close</Typography>
            </Box>
        </Dialog>
    );
}
