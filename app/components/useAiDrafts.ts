'use client';

import { useEffect, useState } from 'react';

type AiStatus = { remaining: number | null; records: boolean };

let pending: Promise<AiStatus> | null = null;

/** Asks once when several parts of a page want to know at the same time. */
export function fetchAiStatus(): Promise<AiStatus> {
    pending ??= fetch('/api/school/ai-drafts')
        .then((res) => (res.ok ? res.json() : null))
        .then((json) => ({ remaining: typeof json?.remaining === 'number' ? json.remaining : null, records: json?.records === true }))
        .catch(() => ({ remaining: null, records: false }))
        .finally(() => { pending = null; });
    return pending;
}

/**
 * AI drafts the school has left this month: undefined while loading, null when the school can't use AI.
 * Pass false to skip asking, for people who never see AI tools.
 */
export function useAiDrafts(ask = true) {
    const [remaining, setRemaining] = useState<number | null | undefined>(undefined);
    useEffect(() => {
        if (!ask) return;
        let current = true;
        fetchAiStatus().then((s) => { if (current) setRemaining(s.remaining); });
        return () => { current = false; };
    }, [ask]);
    return [remaining, setRemaining] as const;
}

export const draftsLeftText = (remaining: number) => `Your school has ${remaining} AI draft${remaining === 1 ? '' : 's'} left this month.`;
