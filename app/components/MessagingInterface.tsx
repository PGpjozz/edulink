'use client';

import { useState, useEffect, useRef, useCallback, useMemo, type ReactNode } from 'react';
import {
    Alert,
    Autocomplete,
    Avatar,
    Badge,
    Box,
    Button,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    IconButton,
    InputAdornment,
    List,
    ListItem,
    ListItemAvatar,
    ListItemButton,
    ListItemText,
    Paper,
    Tab,
    Tabs,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import {
    Add,
    ArrowBack,
    AttachFile,
    Close,
    Done,
    DoneAll,
    ErrorOutline,
    Forum,
    Groups,
    InsertDriveFile,
    Person,
    PhoneIphone,
    RemoveCircleOutline,
    Schedule,
    Search,
    Send,
    WhatsApp,
} from '@mui/icons-material';
import { useSession } from 'next-auth/react';
import { useSearchParams } from 'next/navigation';
import { format, isToday, isYesterday } from 'date-fns';
import EmptyState from '@/app/components/ui/EmptyState';
import AudiencePicker from '@/app/components/AudiencePicker';
import { useFeedback } from '@/app/components/ui/Feedback';
import ChannelPicker, { useWhatsAppAvailable, WHATSAPP_GREEN } from '@/app/components/ChannelPicker';
import type { AudienceTarget } from '@/lib/audience-rules';
import type { Channel } from '@/lib/whatsapp/rules';
import { ACCEPT_ATTR, checkUpload } from '@/lib/uploads';

type Attachment = { kind: string; name: string; url?: string; mediaId?: string; mimeType?: string };

type UserLite = { id: string; firstName: string; lastName: string; role: string };

interface Message {
    id: string;
    senderId: string;
    recipientId: string;
    content: string;
    subject: string;
    readAt: string | null;
    createdAt: string;
    sender: UserLite;
    recipient: UserLite;
    channel?: string;
    waStatus?: string | null;
    waError?: string | null;
    attachments?: Attachment[] | null;
}

interface Conversation {
    id: string;
    user: UserLite;
    lastMessage: string;
    timestamp: string;
    subject: string;
    unreadCount: number;
    whatsapp: boolean;
}

type ListFilter = 'ALL' | 'UNREAD' | 'PARENTS' | 'STAFF' | 'LEARNERS' | 'WHATSAPP';
const FILTERS: { value: ListFilter; label: string }[] = [
    { value: 'ALL', label: 'All' },
    { value: 'UNREAD', label: 'Unread' },
    { value: 'PARENTS', label: 'Parents' },
    { value: 'STAFF', label: 'Staff' },
    { value: 'LEARNERS', label: 'Learners' },
    { value: 'WHATSAPP', label: 'WhatsApp' },
];

type Recipient = UserLite & { label: string; group: 'Staff' | 'Parents' | 'Learners' };

const POLL_INTERVAL_MS = 15000;
const STAFF = ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'];
const ROLE_WORD: Record<string, string> = {
    TEACHER: 'Teacher', HOD: 'HOD', PRINCIPAL: 'Principal', SCHOOL_ADMIN: 'Admin', SCHOOL_OWNER: 'Owner', PARENT: 'Parent', LEARNER: 'Learner',
};

const onWhatsApp = (m: { channel?: string }) => m.channel === 'WHATSAPP' || m.channel === 'BOTH';

/** Ticks for a message I sent: WhatsApp delivery when it went on WhatsApp, otherwise read in the app. */
function DeliveryMark({ msg }: { msg: Message }) {
    const s = msg.waStatus;
    const wa = onWhatsApp(msg);
    let icon: ReactNode = null;
    let label = '';
    if (wa && s) {
        switch (s) {
            case 'QUEUED':
            case 'SENDING': icon = <Schedule sx={{ fontSize: 14 }} />; label = 'Sending on WhatsApp'; break;
            case 'SENT': icon = <Done sx={{ fontSize: 14 }} />; label = 'Sent on WhatsApp'; break;
            case 'DELIVERED': icon = <DoneAll sx={{ fontSize: 14 }} />; label = 'Delivered on WhatsApp'; break;
            case 'READ': icon = <DoneAll sx={{ fontSize: 14, color: '#53bdeb' }} />; label = 'Read on WhatsApp'; break;
            case 'FAILED': icon = <ErrorOutline sx={{ fontSize: 14, color: '#ffb4ab' }} />; label = `WhatsApp failed: ${msg.waError ?? 'not delivered'}. It was shown in the app instead.`; break;
            case 'SKIPPED': icon = <RemoveCircleOutline sx={{ fontSize: 14 }} />; label = `Not sent on WhatsApp: ${msg.waError ?? ''}. Sent in the app.`; break;
        }
    }
    return (
        <>
            {icon && (
                <Tooltip title={label}>
                    <Box component="span" sx={{ display: 'inline-flex', verticalAlign: 'middle', ml: 0.5 }} aria-label={label}>{icon}</Box>
                </Tooltip>
            )}
            {msg.readAt && (!wa || !s || s === 'SKIPPED' || s === 'FAILED') ? ' · Read' : ''}
        </>
    );
}

function AttachmentList({ msg, mine }: { msg: Message; mine: boolean }) {
    const list = Array.isArray(msg.attachments) ? msg.attachments : [];
    if (!list.length) return null;
    return (
        <Box display="flex" flexDirection="column" gap={0.5} mt={msg.content ? 1 : 0}>
            {list.map((a, i) => {
                const href = a.url ?? (a.mediaId ? `/api/whatsapp/media?messageId=${msg.id}&i=${i}` : undefined);
                const isImage = a.kind === 'image' && href;
                return isImage ? (
                    <Box key={i} component="a" href={href} target="_blank" rel="noopener noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={href} alt={a.name} style={{ maxWidth: 240, maxHeight: 240, borderRadius: 8, display: 'block' }} loading="lazy" />
                    </Box>
                ) : (
                    <Chip
                        key={i}
                        size="small"
                        icon={<InsertDriveFile />}
                        label={a.name}
                        component="a"
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        clickable
                        sx={{ maxWidth: 260, bgcolor: mine ? 'rgba(255,255,255,0.18)' : undefined, color: 'inherit', '& .MuiChip-icon': { color: 'inherit' } }}
                    />
                );
            })}
        </Box>
    );
}

const when = (iso: string) => {
    const d = new Date(iso);
    return isToday(d) ? format(d, 'HH:mm') : isYesterday(d) ? 'Yesterday' : format(d, 'd MMM');
};

export default function MessagingInterface() {
    const { data: session } = useSession();
    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('md'));
    const searchParams = useSearchParams();
    const { toast, confirm } = useFeedback();
    const whatsappOn = useWhatsAppAvailable();
    const me = session?.user?.id;
    const isStaff = STAFF.includes(String(session?.user?.role ?? ''));

    const [conversations, setConversations] = useState<Conversation[]>([]);
    const [messages, setMessages] = useState<Message[]>([]);
    const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
    const [newMessage, setNewMessage] = useState('');
    const [loadingList, setLoadingList] = useState(true);
    const [loadingThread, setLoadingThread] = useState(false);
    const [sending, setSending] = useState(false);
    const [filter, setFilter] = useState('');
    const [listFilter, setListFilter] = useState<ListFilter>('ALL');
    const [channel, setChannel] = useState<Channel>('IN_APP');
    const [files, setFiles] = useState<{ name: string; url: string }[]>([]);
    const [uploading, setUploading] = useState(false);
    const [uploadsOn, setUploadsOn] = useState(false);
    const fileInput = useRef<HTMLInputElement>(null);

    const [recipients, setRecipients] = useState<Recipient[]>([]);
    const [dialog, setDialog] = useState<null | 'person' | 'group'>(null);
    const [pick, setPick] = useState<Recipient | null>(null);
    const [draft, setDraft] = useState('');
    const [subject, setSubject] = useState('');
    const [target, setTarget] = useState<AudienceTarget>({ group: 'PARENTS', scope: 'SCHOOL', grades: [], classIds: [] });
    const [dialogError, setDialogError] = useState('');

    const scrollRef = useRef<HTMLDivElement>(null);
    const labelById = useMemo(() => new Map(recipients.map((r) => [r.id, r.label])), [recipients]);

    const buildConversations = useCallback((data: Message[]) => {
        const convos: Record<string, Conversation> = {};
        for (const msg of data) {
            const other = msg.senderId === me ? msg.recipient : msg.sender;
            const unread = msg.recipientId === me && !msg.readAt;
            const preview = msg.content || (msg.attachments?.length ? `📎 ${msg.attachments[0].name}` : '');
            if (!convos[other.id]) {
                convos[other.id] = { id: other.id, user: other, lastMessage: preview, timestamp: msg.createdAt, subject: msg.subject, unreadCount: unread ? 1 : 0, whatsapp: onWhatsApp(msg) };
            } else {
                if (unread) convos[other.id].unreadCount += 1;
                if (onWhatsApp(msg)) convos[other.id].whatsapp = true;
            }
        }
        return Object.values(convos);
    }, [me]);

    const fetchConversations = useCallback(() => {
        return fetch('/api/messages')
            .then((res) => (res.ok ? res.json() : []))
            .then((data: Message[]) => setConversations(buildConversations(Array.isArray(data) ? data : [])))
            .finally(() => setLoadingList(false));
    }, [buildConversations]);

    useEffect(() => {
        if (!me) return;
        fetchConversations();
        fetch('/api/users/recipients').then((r) => (r.ok ? r.json() : [])).then((d) => setRecipients(Array.isArray(d) ? d : []));
        fetch('/api/uploads').then((r) => (r.ok ? r.json() : { enabled: false })).then((d) => setUploadsOn(!!d.enabled)).catch(() => {});
    }, [fetchConversations, me]);

    useEffect(() => {
        const interval = setInterval(fetchConversations, POLL_INTERVAL_MS);
        return () => clearInterval(interval);
    }, [fetchConversations]);

    // ?to=<userId> opens (or starts) a conversation with that person.
    const toParam = searchParams.get('to');
    useEffect(() => {
        if (toParam && toParam !== me) setSelectedUserId(toParam);
    }, [toParam, me]);

    useEffect(() => {
        if (!selectedUserId) return;
        let alive = true;
        setLoadingThread(true);
        setFiles([]);
        fetch(`/api/messages?userId=${selectedUserId}`)
            .then((res) => (res.ok ? res.json() : []))
            .then((data: Message[]) => {
                if (!alive) return;
                setMessages(Array.isArray(data) ? data : []);
                fetch('/api/messages', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ senderId: selectedUserId }),
                }).then(() => setConversations((prev) => prev.map((c) => (c.id === selectedUserId ? { ...c, unreadCount: 0 } : c))));
            })
            .finally(() => alive && setLoadingThread(false));
        return () => { alive = false; };
    }, [selectedUserId]);

    // Keep the open chat fresh: new replies (including WhatsApp ones) and delivery ticks.
    useEffect(() => {
        if (!selectedUserId) return;
        const t = setInterval(() => {
            fetch(`/api/messages?userId=${selectedUserId}`)
                .then((res) => (res.ok ? res.json() : null))
                .then((data: Message[] | null) => {
                    if (!Array.isArray(data)) return;
                    setMessages((prev) => {
                        const changed = data.length !== prev.length || data.some((m, i) => m.id !== prev[i]?.id || m.waStatus !== prev[i]?.waStatus || m.readAt !== prev[i]?.readAt);
                        return changed ? data : prev;
                    });
                })
                .catch(() => {});
        }, POLL_INTERVAL_MS);
        return () => clearInterval(t);
    }, [selectedUserId]);

    const lastId = messages[messages.length - 1]?.id;
    useEffect(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }, [lastId]);

    const selectedConvo = conversations.find((c) => c.id === selectedUserId);
    const selectedRecipient = recipients.find((r) => r.id === selectedUserId);
    const selectedUser: UserLite | undefined = selectedConvo?.user ?? selectedRecipient;
    // WhatsApp is offered when staff write to a parent and the school has it connected.
    const canWhatsApp = (role?: string) => isStaff && !!whatsappOn && role === 'PARENT';
    const threadWhatsApp = canWhatsApp(selectedUser?.role);

    /** POSTs a message; on "you just sent this" asks once and resends. Returns null if the person chose not to resend. */
    const post = async (payload: Record<string, unknown>): Promise<Response | null> => {
        const go = (confirmDuplicate: boolean) =>
            fetch('/api/messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, confirmDuplicate }) });
        let res = await go(false);
        if (res.status === 409) {
            const d = await res.json().catch(() => ({}));
            if (!d.duplicate || !(await confirm({ title: 'Send it again?', message: d.error, confirmLabel: 'Send again' }))) return null;
            res = await go(true);
        }
        if (!res.ok) {
            const text = await res.text();
            let msg = text;
            try { msg = JSON.parse(text).error ?? text; } catch { /* plain text */ }
            throw new Error(msg || 'Could not send');
        }
        return res;
    };

    const send = async (recipientId: string, content: string, subj: string | undefined, ch: Channel, attachments: { name: string; url: string }[]) => {
        const res = await post({ recipientId, subject: subj || messages[0]?.subject || 'General', content, channel: ch, attachments });
        if (!res) return null;
        const msg = (await res.json()) as Message;
        if (msg.waStatus === 'SKIPPED' && msg.waError) toast(`Not sent on WhatsApp: ${msg.waError}. Sent in the app.`, { severity: 'warning' });
        return msg;
    };

    // The chat that is open now, for uploads that finish after the person has switched to another one.
    const openChat = useRef(selectedUserId);
    useEffect(() => { openChat.current = selectedUserId; }, [selectedUserId]);

    const uploadFile = async (file: File) => {
        const check = checkUpload(file);
        if (!check.ok) {
            toast(check.error, { severity: 'error' });
            if (fileInput.current) fileInput.current.value = '';
            return;
        }
        const chat = selectedUserId;
        setUploading(true);
        try {
            const form = new FormData();
            form.append('file', file);
            form.append('kind', 'message');
            const res = await fetch('/api/uploads', { method: 'POST', body: form });
            if (!res.ok) throw new Error((await res.text()) || 'Upload failed');
            const d = await res.json();
            if (openChat.current === chat) setFiles((prev) => [...prev, { name: d.name, url: d.url }].slice(0, 5));
        } catch (err) {
            toast(err instanceof Error ? err.message : 'Upload failed', { severity: 'error' });
        } finally {
            setUploading(false);
            if (fileInput.current) fileInput.current.value = '';
        }
    };

    const handleSendMessage = async () => {
        if ((!newMessage.trim() && !files.length) || !selectedUserId || sending || uploading) return;
        setSending(true);
        try {
            const msg = await send(selectedUserId, newMessage.trim(), undefined, threadWhatsApp ? channel : 'IN_APP', files);
            if (msg) {
                setMessages((prev) => [...prev, msg]);
                setNewMessage('');
                setFiles([]);
                fetchConversations();
            }
        } catch (err) {
            toast(err instanceof Error ? err.message : 'Could not send', { severity: 'error' });
        } finally {
            setSending(false);
        }
    };

    const openDialog = (kind: 'person' | 'group') => {
        setDialog(kind);
        setDialogError('');
        setDraft('');
        setSubject('');
        setPick(null);
        setChannel('IN_APP');
    };

    const handleDialogSend = async () => {
        if (!draft.trim()) return;
        setSending(true);
        setDialogError('');
        try {
            if (dialog === 'person') {
                if (!pick) return;
                const msg = await send(pick.id, draft.trim(), subject.trim() || 'General', canWhatsApp(pick.role) ? channel : 'IN_APP', []);
                if (!msg) return;
                setSelectedUserId(pick.id);
                if (msg.waStatus !== 'SKIPPED') toast('Message sent', { severity: 'success' });
            } else {
                const res = await post({ target, subject: subject.trim() || undefined, content: draft.trim(), channel: whatsappOn ? channel : 'IN_APP' });
                if (!res) return;
                const out = await res.json();
                const wa = out.whatsappQueued ? ` ${out.whatsappQueued} also on WhatsApp.` : '';
                const skipped = (out.whatsappSkipped ?? []) as { reason: string; count: number }[];
                const note = skipped.length ? ` Not on WhatsApp: ${skipped.map((x) => `${x.count} (${x.reason.toLowerCase()})`).join(', ')}.` : '';
                toast(`Sent to ${out.sent} people (${out.audience}).${wa}${note} Each reply comes back to you privately.`, { severity: 'success' });
            }
            setDialog(null);
            fetchConversations();
        } catch (err) {
            setDialogError(err instanceof Error ? err.message : 'Could not send');
        } finally {
            setSending(false);
        }
    };

    const totalUnread = conversations.reduce((sum, c) => sum + c.unreadCount, 0);
    const shownConvos = useMemo(() => {
        const q = filter.trim().toLowerCase();
        return conversations.filter((c) => {
            if (listFilter === 'UNREAD' && c.unreadCount === 0) return false;
            if (listFilter === 'PARENTS' && c.user.role !== 'PARENT') return false;
            if (listFilter === 'LEARNERS' && c.user.role !== 'LEARNER') return false;
            if (listFilter === 'STAFF' && !STAFF.includes(c.user.role)) return false;
            if (listFilter === 'WHATSAPP' && !c.whatsapp) return false;
            return !q || `${c.user.firstName} ${c.user.lastName} ${labelById.get(c.id) ?? ''} ${c.lastMessage} ${c.subject}`.toLowerCase().includes(q);
        });
    }, [conversations, filter, labelById, listFilter]);
    const filters = FILTERS.filter((f) => (f.value !== 'WHATSAPP' || whatsappOn || conversations.some((c) => c.whatsapp)) && (isStaff || ['ALL', 'UNREAD'].includes(f.value)));

    const showList = !isMobile || !selectedUserId;
    const showThread = !isMobile || !!selectedUserId;

    return (
        <Paper sx={{ height: { xs: 'calc(100vh - 220px)', md: '72vh' }, minHeight: 460, display: 'flex', overflow: 'hidden', borderRadius: 2 }}>
            {showList && (
                <Box sx={{ width: { xs: '100%', md: 340 }, borderRight: { md: 1 }, borderColor: 'divider', display: 'flex', flexDirection: 'column' }}>
                    <Box p={2} pb={1} display="flex" justifyContent="space-between" alignItems="center" gap={1}>
                        <Typography variant="h6" fontWeight="bold">
                            Chats{totalUnread > 0 ? ` (${totalUnread})` : ''}
                        </Typography>
                        <Box display="flex" gap={0.5}>
                            {isStaff && (
                                <Button size="small" variant="outlined" startIcon={<Groups />} onClick={() => openDialog('group')}>
                                    Group
                                </Button>
                            )}
                            <Button size="small" variant="contained" startIcon={<Add />} onClick={() => openDialog('person')} disabled={recipients.length === 0}>
                                New
                            </Button>
                        </Box>
                    </Box>
                    <Box px={2} pb={1}>
                        <TextField
                            size="small"
                            fullWidth
                            placeholder="Search chats"
                            value={filter}
                            onChange={(e) => setFilter(e.target.value)}
                            slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }}
                        />
                    </Box>
                    <Box px={2} pb={1.25} display="flex" gap={0.75} sx={{ overflowX: 'auto', scrollbarWidth: 'none' }}>
                        {filters.map((f) => (
                            <Chip
                                key={f.value}
                                size="small"
                                label={f.value === 'UNREAD' && totalUnread ? `Unread (${totalUnread})` : f.label}
                                icon={f.value === 'WHATSAPP' ? <WhatsApp sx={{ color: `${WHATSAPP_GREEN} !important` }} /> : undefined}
                                color={listFilter === f.value ? 'primary' : 'default'}
                                variant={listFilter === f.value ? 'filled' : 'outlined'}
                                onClick={() => setListFilter(f.value)}
                            />
                        ))}
                    </Box>
                    <Divider />
                    <List sx={{ flexGrow: 1, overflowY: 'auto', py: 0.5 }}>
                        {loadingList && <Box display="flex" justifyContent="center" py={4}><CircularProgress size={28} /></Box>}
                        {!loadingList && conversations.length === 0 && (
                            <Box px={1} py={2}>
                                <EmptyState
                                    illustration="messages"
                                    title="No conversations yet"
                                    description={isStaff ? 'Message a parent, learner or colleague, or send to a whole class or grade.' : 'Message your child’s teachers or the school.'}
                                    actionLabel="New message"
                                    onAction={() => openDialog('person')}
                                />
                            </Box>
                        )}
                        {!loadingList && conversations.length > 0 && shownConvos.length === 0 && (
                            <Typography variant="body2" color="text.secondary" textAlign="center" py={3}>
                                {filter ? `No chats match “${filter}”.` : 'No chats here.'}
                            </Typography>
                        )}
                        {shownConvos.map((convo) => (
                            <ListItem key={convo.id} disablePadding sx={{ px: 1 }}>
                                <ListItemButton selected={selectedUserId === convo.id} onClick={() => setSelectedUserId(convo.id)} sx={{ borderRadius: 2, alignItems: 'flex-start' }}>
                                    <ListItemAvatar>
                                        <Badge color="error" badgeContent={convo.unreadCount} invisible={convo.unreadCount === 0}>
                                            <Avatar sx={{ bgcolor: convo.user.role === 'PARENT' ? 'secondary.main' : convo.user.role === 'LEARNER' ? 'success.main' : 'primary.main' }}>
                                                {convo.user.firstName[0]}
                                            </Avatar>
                                        </Badge>
                                    </ListItemAvatar>
                                    <ListItemText
                                        primary={
                                            <Box display="flex" justifyContent="space-between" gap={1}>
                                                <Typography variant="body2" fontWeight={convo.unreadCount > 0 ? 800 : 600} noWrap>
                                                    {convo.user.firstName} {convo.user.lastName}
                                                </Typography>
                                                <Typography variant="caption" color="text.secondary" flexShrink={0}>{when(convo.timestamp)}</Typography>
                                            </Box>
                                        }
                                        secondary={
                                            <>
                                                <Typography component="span" variant="caption" color="primary" display="flex" alignItems="center" gap={0.5} noWrap>
                                                    {convo.whatsapp && <WhatsApp sx={{ fontSize: 13, color: WHATSAPP_GREEN }} aria-label="WhatsApp" />}
                                                    {labelById.get(convo.id) ?? ROLE_WORD[convo.user.role] ?? convo.user.role}
                                                </Typography>
                                                <Typography component="span" variant="body2" color="text.secondary" display="block" noWrap>
                                                    {convo.lastMessage}
                                                </Typography>
                                            </>
                                        }
                                    />
                                </ListItemButton>
                            </ListItem>
                        ))}
                    </List>
                </Box>
            )}

            {showThread && (
                <Box sx={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column', bgcolor: theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.015)' }}>
                    {selectedUserId ? (
                        <>
                            <Box p={1.5} sx={{ bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider', display: 'flex', alignItems: 'center', gap: 1.5 }}>
                                {isMobile && (
                                    <IconButton onClick={() => setSelectedUserId(null)} aria-label="Back to chats"><ArrowBack /></IconButton>
                                )}
                                <Avatar sx={{ bgcolor: 'primary.main' }}>{selectedUser?.firstName?.[0] ?? '?'}</Avatar>
                                <Box minWidth={0}>
                                    <Typography variant="subtitle1" fontWeight="bold" noWrap>
                                        {selectedUser ? `${selectedUser.firstName} ${selectedUser.lastName}` : 'Conversation'}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" noWrap display="block">
                                        {(selectedUserId && labelById.get(selectedUserId)) ?? (selectedUser ? ROLE_WORD[selectedUser.role] : '')}
                                    </Typography>
                                </Box>
                            </Box>

                            <Box ref={scrollRef} sx={{ flexGrow: 1, p: { xs: 2, md: 3 }, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                                {loadingThread ? (
                                    <Box display="flex" justifyContent="center" py={4}><CircularProgress /></Box>
                                ) : messages.length === 0 ? (
                                    <Typography color="text.secondary" textAlign="center" mt={6}>No messages yet. Say hello below.</Typography>
                                ) : (
                                    messages.map((msg, i) => {
                                        const isMe = msg.senderId === me;
                                        const newSubject = msg.subject && !['General', 'WhatsApp'].includes(msg.subject) && msg.subject !== messages[i - 1]?.subject;
                                        return (
                                            <Box key={msg.id} sx={{ alignSelf: isMe ? 'flex-end' : 'flex-start', maxWidth: { xs: '88%', md: '72%' } }}>
                                                {newSubject && (
                                                    <Chip size="small" label={msg.subject} sx={{ mb: 0.5 }} variant="outlined" />
                                                )}
                                                <Paper
                                                    sx={{
                                                        p: 1.5,
                                                        px: 2,
                                                        bgcolor: isMe ? 'primary.main' : 'background.paper',
                                                        color: isMe ? 'primary.contrastText' : 'text.primary',
                                                        borderRadius: isMe ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
                                                        boxShadow: 1,
                                                    }}
                                                >
                                                    {msg.content && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{msg.content}</Typography>}
                                                    <AttachmentList msg={msg} mine={isMe} />
                                                    <Typography variant="caption" sx={{ mt: 0.5, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 0.5, opacity: 0.75 }}>
                                                        {onWhatsApp(msg) && (
                                                            <Tooltip title={msg.channel === 'BOTH' ? 'App and WhatsApp' : isMe ? 'Sent on WhatsApp' : 'Came in on WhatsApp'}>
                                                                <WhatsApp sx={{ fontSize: 13, color: isMe ? 'inherit' : WHATSAPP_GREEN }} aria-label="WhatsApp" />
                                                            </Tooltip>
                                                        )}
                                                        {format(new Date(msg.createdAt), isToday(new Date(msg.createdAt)) ? 'HH:mm' : 'd MMM, HH:mm')}
                                                        {isMe && <DeliveryMark msg={msg} />}
                                                    </Typography>
                                                </Paper>
                                            </Box>
                                        );
                                    })
                                )}
                            </Box>

                            <Box p={1.5} sx={{ bgcolor: 'background.paper', borderTop: 1, borderColor: 'divider' }}>
                                {(threadWhatsApp || files.length > 0) && (
                                    <Box display="flex" gap={1} alignItems="center" flexWrap="wrap" mb={1}>
                                        {threadWhatsApp && (
                                            <ToggleButtonGroup size="small" exclusive value={channel} onChange={(_, v) => v && setChannel(v)} aria-label="Send by">
                                                <ToggleButton value="IN_APP" sx={{ py: 0.25 }}><PhoneIphone sx={{ fontSize: 16, mr: 0.5 }} />App</ToggleButton>
                                                <ToggleButton value="WHATSAPP" sx={{ py: 0.25 }}><WhatsApp sx={{ fontSize: 16, mr: 0.5, color: channel === 'WHATSAPP' ? WHATSAPP_GREEN : undefined }} />WhatsApp</ToggleButton>
                                                <ToggleButton value="BOTH" sx={{ py: 0.25 }}>Both</ToggleButton>
                                            </ToggleButtonGroup>
                                        )}
                                        {files.map((f, i) => (
                                            <Chip
                                                key={f.url}
                                                size="small"
                                                icon={<InsertDriveFile />}
                                                label={f.name}
                                                onDelete={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                                                deleteIcon={<Close />}
                                                sx={{ maxWidth: 220 }}
                                            />
                                        ))}
                                    </Box>
                                )}
                                <Box display="flex" gap={1} alignItems="flex-end">
                                    {uploadsOn && (
                                        <>
                                            <input
                                                ref={fileInput}
                                                type="file"
                                                hidden
                                                accept={ACCEPT_ATTR}
                                                onChange={(e) => {
                                                    const f = e.target.files?.[0];
                                                    if (f) void uploadFile(f);
                                                }}
                                            />
                                            <Tooltip title="Attach a file">
                                                <span>
                                                    <IconButton aria-label="Attach a file" onClick={() => fileInput.current?.click()} disabled={uploading || files.length >= 5}>
                                                        {uploading ? <CircularProgress size={20} /> : <AttachFile />}
                                                    </IconButton>
                                                </span>
                                            </Tooltip>
                                        </>
                                    )}
                                    <TextField
                                        fullWidth
                                        size="small"
                                        multiline
                                        maxRows={5}
                                        placeholder="Type a message (Enter to send, Shift+Enter for a new line)"
                                        value={newMessage}
                                        onChange={(e) => setNewMessage(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' && !e.shiftKey) {
                                                e.preventDefault();
                                                handleSendMessage();
                                            }
                                        }}
                                        sx={{ '& .MuiOutlinedInput-root': { borderRadius: 3 } }}
                                    />
                                    <IconButton
                                        aria-label="Send"
                                        disabled={(!newMessage.trim() && !files.length) || sending || uploading}
                                        onClick={handleSendMessage}
                                        sx={{ bgcolor: 'primary.main', color: 'white', '&:hover': { bgcolor: 'primary.dark' }, '&.Mui-disabled': { bgcolor: 'action.disabledBackground' } }}
                                    >
                                        {sending ? <CircularProgress size={22} color="inherit" /> : <Send />}
                                    </IconButton>
                                </Box>
                            </Box>
                        </>
                    ) : (
                        <Box display="flex" flexDirection="column" alignItems="center" justifyContent="center" height="100%" color="text.secondary" p={3} textAlign="center">
                            <Forum sx={{ fontSize: 64, mb: 2, opacity: 0.15 }} />
                            <Typography variant="h6">Choose a chat, or start a new one</Typography>
                            <Box display="flex" gap={1} mt={2}>
                                <Button variant="contained" startIcon={<Person />} onClick={() => openDialog('person')} disabled={!recipients.length}>Message someone</Button>
                                {isStaff && <Button variant="outlined" startIcon={<Groups />} onClick={() => openDialog('group')}>Message a group</Button>}
                            </Box>
                        </Box>
                    )}
                </Box>
            )}

            <Dialog open={!!dialog} onClose={() => !sending && setDialog(null)} fullWidth maxWidth="sm" fullScreen={isMobile}>
                <DialogTitle sx={{ pb: 0 }}>New message</DialogTitle>
                {isStaff && (
                    <Tabs value={dialog ?? 'person'} onChange={(_, v) => setDialog(v)} sx={{ px: 3 }}>
                        <Tab value="person" label="One person" icon={<Person fontSize="small" />} iconPosition="start" />
                        <Tab value="group" label="A group" icon={<Groups fontSize="small" />} iconPosition="start" />
                    </Tabs>
                )}
                <DialogContent dividers>
                    {dialogError && <Alert severity="error" sx={{ mb: 2 }}>{dialogError}</Alert>}
                    <Box display="flex" flexDirection="column" gap={2}>
                        {dialog === 'person' ? (
                            <Autocomplete
                                options={recipients}
                                value={pick}
                                onChange={(_, v) => setPick(v)}
                                groupBy={(o) => o.group}
                                getOptionLabel={(o) => `${o.firstName} ${o.lastName}`}
                                filterOptions={(opts, state) => {
                                    const words = state.inputValue.toLowerCase().split(/\s+/).filter(Boolean);
                                    const hits = words.length ? opts.filter((o) => words.every((w) => `${o.firstName} ${o.lastName} ${o.label}`.toLowerCase().includes(w))) : opts;
                                    return hits.slice(0, 200);
                                }}
                                isOptionEqualToValue={(a, b) => a.id === b.id}
                                renderOption={(props, o) => {
                                    const { key, ...rest } = props as typeof props & { key: string };
                                    return (
                                        <li key={key} {...rest}>
                                            <Box>
                                                <Typography variant="body2" fontWeight={600}>{o.firstName} {o.lastName}</Typography>
                                                <Typography variant="caption" color="text.secondary">{o.label}</Typography>
                                            </Box>
                                        </li>
                                    );
                                }}
                                renderInput={(params) => (
                                    <TextField {...params} label="To" placeholder="Search by name, class, subject or child" autoFocus />
                                )}
                                noOptionsText="Nobody found"
                            />
                        ) : (
                            <AudiencePicker value={target} onChange={setTarget} />
                        )}
                        {(dialog === 'group' || canWhatsApp(pick?.role)) && (
                            <ChannelPicker
                                value={channel}
                                onChange={setChannel}
                                note={dialog === 'group' ? 'WhatsApp goes to the parents in this group who agreed to it; everyone else gets it in the app.' : 'If WhatsApp cannot reach this parent, they still get it in the app.'}
                            />
                        )}
                        <TextField fullWidth label="Subject (optional)" value={subject} onChange={(e) => setSubject(e.target.value)} />
                        <TextField fullWidth label="Message" multiline minRows={4} value={draft} onChange={(e) => setDraft(e.target.value)} />
                        {dialog === 'group' && (
                            <Typography variant="caption" color="text.secondary">
                                Everyone gets it as a private message from you, so replies come only to you.
                            </Typography>
                        )}
                    </Box>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setDialog(null)} disabled={sending}>Cancel</Button>
                    <Button variant="contained" onClick={handleDialogSend} disabled={sending || !draft.trim() || (dialog === 'person' && !pick)} startIcon={<Send />}>
                        {sending ? 'Sending…' : 'Send'}
                    </Button>
                </DialogActions>
            </Dialog>
        </Paper>
    );
}
