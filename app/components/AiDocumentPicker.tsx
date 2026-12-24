'use client';

import { useEffect, useState } from 'react';
import { Box, Checkbox, CircularProgress, FormControlLabel, Stack, Typography } from '@mui/material';
import { lessonDocumentPath, MAX_AI_DOCUMENTS } from '@/lib/ai-quiz-input';

type LessonDocument = { id: string; title: string; fileUrl: string };
type Props = { subjectId: string; chosen: string[]; onChange: (ids: string[]) => void; disabled: boolean };

/** Ticks which of a subject's uploaded documents the AI reads. Give it key={subjectId}, so it starts again for each subject. */
export default function AiDocumentPicker({ subjectId, chosen, onChange, disabled }: Props) {
    /** Null while loading. */
    const [documents, setDocuments] = useState<LessonDocument[] | null>(null);

    useEffect(() => {
        let current = true;
        fetch(`/api/subjects/${subjectId}/resources`)
            .then((res) => (res.ok ? res.json() : []))
            .then((rows: LessonDocument[]) => { if (current) setDocuments(rows.filter((r) => lessonDocumentPath(r.fileUrl))); })
            .catch(() => { if (current) setDocuments([]); });
        return () => { current = false; };
    }, [subjectId]);

    return (
        <Box>
            <Typography variant="subtitle2">School documents to use (up to {MAX_AI_DOCUMENTS})</Typography>
            {documents === null && <CircularProgress size={18} sx={{ mt: 1 }} />}
            {documents?.length === 0 && (
                <Typography variant="body2" color="text.secondary">
                    No documents yet. Upload PDF, Word, PowerPoint or text files under Learning Resources on the subject page, and the AI can base its work on them.
                </Typography>
            )}
            {!!documents?.length && (
                <>
                    <Stack sx={{ maxHeight: 180, overflowY: 'auto' }}>
                        {documents.map((d) => (
                            <FormControlLabel
                                key={d.id}
                                label={d.title}
                                control={
                                    <Checkbox
                                        size="small"
                                        checked={chosen.includes(d.id)}
                                        disabled={disabled || (!chosen.includes(d.id) && chosen.length >= MAX_AI_DOCUMENTS)}
                                        onChange={(e) => onChange(e.target.checked ? [...chosen, d.id] : chosen.filter((id) => id !== d.id))}
                                    />
                                }
                            />
                        ))}
                    </Stack>
                    <Typography variant="caption" color="text.secondary">
                        The documents you tick are sent to Claude, an outside AI service. Don&apos;t choose any with learners&apos; names, marks or details.
                    </Typography>
                </>
            )}
        </Box>
    );
}
