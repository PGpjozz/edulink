'use client';

import { useEffect, useState } from 'react';

let pending: Promise<number | null> | null = null;

/** Asks once when several parts of a page want to know at the same time. */
function fetchRemaining(): Promise<number | null> {
    pending ??= fetch('/api/school/ai-drafts')
        .then((res) => (res.ok ? res.json() : null))
        .then((json) => (typeof json?.remaining === 'number' ? json.remaining : null))
        .catch(() => null)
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
        fetchRemaining().then((n) => { if (current) setRemaining(n); });
        return () => { current = false; };
    }, [ask]);
    return [remaining, setRemaining] as const;
}

export const draftsLeftText = (remaining: number) => `Your school has ${remaining} AI draft${remaining === 1 ? '' : 's'} left this month.`;
