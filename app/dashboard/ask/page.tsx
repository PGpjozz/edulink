'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { Alert, Box, Button, Chip, CircularProgress, Collapse, Container, FormControl, InputLabel, MenuItem, Paper, Select, Stack, TextField, Typography } from '@mui/material';
import { ExpandLess, ExpandMore, OpenInNew, Send } from '@mui/icons-material';
import AiDocumentPicker from '@/app/components/AiDocumentPicker';
import { flatNav, getNavSections } from '@/app/components/nav-config';
import { draftsLeftText, useAiDrafts } from '@/app/components/useAiDrafts';
import PageHeader from '@/app/components/ui/PageHeader';
import { MAX_CHAT_QUESTION, type ChatAnswer, type ChatMessage } from '@/lib/ai-chat-input';
import { CHAT_COST_TEXT } from '@/lib/provider-pricing';

type Subject = { id: string; name: string; grade: string };
type Message = ChatMessage & { pages?: string[]; missedTopic?: boolean };
type Chat = { messages: Message[]; subjectId: string; documents: string[] };

const NEW_CHAT: Chat = { messages: [], subjectId: '', documents: [] };

/**
 * Keeps the chat while its owner opens another page and comes back. It is only in this tab's memory,
 * so it is gone after a refresh and never shown to the next person on a shared device.
 */
let kept: { userId: string; chat: Chat } | null = null;

const TEACHER_EXAMPLES = ['Explain photosynthesis so that a Grade 6 class understands it', 'What mistakes do learners make when adding fractions?', 'How do I release marks to parents?'];
const ADMIN_EXAMPLES = ['How do I add many learners at once?', 'How do I link a parent to their child?', 'How do I make the timetable?'];

export default function AskPage() {
    const { data: session } = useSession();
    if (!session?.user) return <Stack alignItems="center" py={10}><CircularProgress /></Stack>;
    return <AskChat key={session.user.id} user={session.user} />;
}

type User = { id: string; role: string; primaryRole?: string; activeRole?: string; hasTeacherProfile?: boolean };

function AskChat({ user }: { user: User }) {
    const [remaining, setRemaining] = useAiDrafts();
    const [chat, setChat] = useState<Chat>(() => (kept?.userId === user.id ? kept.chat : NEW_CHAT));
    const [subjects, setSubjects] = useState<Subject[]>([]);
    const [question, setQuestion] = useState('');
    const [topicOpen, setTopicOpen] = useState(Boolean(chat.subjectId));
    const [working, setWorking] = useState(false);
    const [error, setError] = useState('');
    const endRef = useRef<HTMLDivElement>(null);
    const { messages, subjectId, documents } = chat;

    useEffect(() => { kept = { userId: user.id, chat }; }, [user.id, chat]);

    useEffect(() => {
        fetch('/api/subjects')
            .then((res) => (res.ok ? res.json() : []))
            .then((rows: Subject[]) => setSubjects(Array.isArray(rows) ? rows : []))
            .catch(() => setSubjects([]));
    }, []);

    useEffect(() => {
        if (messages.length) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, [messages.length, working]);

    const teaches = Boolean(user.hasTeacherProfile);
    /** Names of the pages in this person's own menu, so an answer never links to a page they can't open. */
    const menu = useMemo(() => {
        const primary = user.primaryRole ?? user.role;
        return new Map(flatNav(getNavSections(user.activeRole ?? primary, primary, teaches, true)).map((p) => [p.path, p.label]));
    }, [user, teaches]);

    const ask = async (text: string) => {
        const asked: Message[] = [...messages, { from: 'person', text: text.trim() }];
        setWorking(true);
        setError('');
        setQuestion('');
        setChat((c) => ({ ...c, messages: asked }));
        /** Puts the question back in the box, so it can be sent again. */
        const fail = (message: string) => {
            setError(message);
            setQuestion(text);
            setChat((c) => ({ ...c, messages }));
        };
        try {
            const res = await fetch('/api/school/ai-drafts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    tool: 'CHAT',
                    messages: asked.map((m) => ({ from: m.from, text: m.text })),
                    subjectId: subjectId || null,
                    resourceIds: documents,
                }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json.draft) {
                fail(json.error || 'Could not get an answer. Please try again.');
                return;
            }
            const answer: ChatAnswer = json.draft;
            setRemaining(json.remaining);
            setChat((c) => ({ ...c, messages: [...asked, { from: 'ai', ...answer, missedTopic: json.documentsCoverTopic === false }] }));
        } catch {
            fail('Could not get an answer. Check your connection and try again.');
        } finally {
            setWorking(false);
        }
    };

    if (remaining === undefined) return <Stack alignItems="center" py={10}><CircularProgress /></Stack>;

    const canSend = !working && question.trim().length > 1;
    const subject = subjects.find((s) => s.id === subjectId);
    const topicLabel = subject
        ? `${subject.name}, Grade ${subject.grade}${documents.length ? `, ${documents.length} document${documents.length === 1 ? '' : 's'}` : ''}`
        : 'Choose a subject and documents (optional)';

    return (
        <Container maxWidth="md" sx={{ mt: { xs: 1, md: 4 }, mb: 4 }}>
            <PageHeader
                title="Ask BrightCampus"
                subtitle="Get help with a topic you teach, or with how to do something in the app."
                actions={messages.length > 0 && <Button variant="outlined" disabled={working} onClick={() => { setChat((c) => ({ ...c, messages: [] })); setError(''); }}>New chat</Button>}
            />
            {remaining === null ? (
                <Alert severity="info">Ask BrightCampus is not switched on for your school. It is part of BrightCampus Pro.</Alert>
            ) : (
                <Stack gap={2}>
                    {messages.length === 0 && (
                        <Box>
                            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>For example:</Typography>
                            <Stack direction="row" gap={1} flexWrap="wrap">
                                {(teaches ? TEACHER_EXAMPLES : ADMIN_EXAMPLES).map((e) => (
                                    <Chip key={e} label={e} variant="outlined" onClick={() => setQuestion(e)} sx={{ height: 'auto', py: 0.75, '& .MuiChip-label': { whiteSpace: 'normal' } }} />
                                ))}
                            </Stack>
                        </Box>
                    )}

                    <Stack gap={2} role="log" aria-label="Chat">
                        {messages.map((m, i) => (
                            <Paper
                                key={i}
                                variant="outlined"
                                sx={{
                                    p: 2,
                                    borderRadius: 3,
                                    maxWidth: m.from === 'person' ? '85%' : '100%',
                                    alignSelf: m.from === 'person' ? 'flex-end' : 'stretch',
                                    bgcolor: m.from === 'person' ? 'action.selected' : 'background.paper',
                                }}
                            >
                                <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.text}</Typography>
                                {m.missedTopic && (
                                    <Typography variant="body2" color="warning.main" sx={{ mt: 1 }}>The documents you chose say little about this, so the answer comes from general knowledge.</Typography>
                                )}
                                {m.pages?.some((p) => menu.has(p)) && (
                                    <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mt: 1.5 }}>
                                        {m.pages.filter((p) => menu.has(p)).map((p) => (
                                            <Button key={p} component={Link} href={p} size="small" variant="outlined" startIcon={<OpenInNew />}>Open {menu.get(p)}</Button>
                                        ))}
                                    </Stack>
                                )}
                            </Paper>
                        ))}
                        {working && (
                            <Stack direction="row" gap={1.5} alignItems="center">
                                <CircularProgress size={18} />
                                <Typography variant="body2" color="text.secondary">{documents.length ? 'Reading your documents…' : 'Thinking…'}</Typography>
                            </Stack>
                        )}
                    </Stack>

                    {error && <Alert severity="error">{error}</Alert>}

                    <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
                        <Box
                            component="form"
                            onSubmit={(e) => { e.preventDefault(); if (canSend) ask(question); }}
                        >
                            <TextField
                                fullWidth
                                multiline
                                maxRows={8}
                                label="Your question"
                                helperText="Don't include learners' or parents' names or details."
                                value={question}
                                disabled={working}
                                onChange={(e) => setQuestion(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                                    e.preventDefault();
                                    if (canSend) ask(question);
                                }}
                                slotProps={{ htmlInput: { maxLength: MAX_CHAT_QUESTION } }}
                            />
                            <Stack direction="row" gap={1} justifyContent="space-between" alignItems="center" flexWrap="wrap" sx={{ mt: 1 }}>
                                {subjects.length > 0 ? (
                                    <Button size="small" onClick={() => setTopicOpen((o) => !o)} aria-expanded={topicOpen} endIcon={topicOpen ? <ExpandLess /> : <ExpandMore />}>
                                        {topicLabel}
                                    </Button>
                                ) : <span />}
                                <Button type="submit" variant="contained" disabled={!canSend} startIcon={<Send />}>Ask</Button>
                            </Stack>
                        </Box>
                        <Collapse in={topicOpen && subjects.length > 0} unmountOnExit>
                            <Stack gap={2} sx={{ mt: 2 }}>
                                <FormControl fullWidth size="small" disabled={working}>
                                    <InputLabel id="ask-subject">Subject</InputLabel>
                                    <Select labelId="ask-subject" value={subject ? subjectId : ''} label="Subject" onChange={(e) => setChat((c) => ({ ...c, subjectId: e.target.value, documents: [] }))}>
                                        <MenuItem value="">No subject</MenuItem>
                                        {subjects.map((s) => <MenuItem key={s.id} value={s.id}>{s.name} (Grade {s.grade})</MenuItem>)}
                                    </Select>
                                </FormControl>
                                {subject && <AiDocumentPicker key={subjectId} subjectId={subjectId} chosen={documents} onChange={(ids) => setChat((c) => ({ ...c, documents: ids }))} disabled={working} />}
                            </Stack>
                        </Collapse>
                    </Paper>

                    <Typography variant="caption" color="text.secondary">
                        Answers come from Claude, an outside AI service, and can be wrong, so check them. The chat can&apos;t see school records, and it is not saved.
                        {' '}{CHAT_COST_TEXT} {draftsLeftText(remaining)}
                    </Typography>
                    <div ref={endRef} />
                </Stack>
            )}
        </Container>
    );
}
