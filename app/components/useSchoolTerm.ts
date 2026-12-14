'use client';

import { useEffect, useRef, useState } from 'react';

let cached: { term: number; year: number } | null = null;
let pending: Promise<{ term: number; year: number } | null> | null = null;

function fetchCurrent() {
    if (!pending) {
        pending = fetch('/api/school/terms')
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => (cached = d?.current ?? null))
            .catch(() => null);
    }
    return pending;
}

/**
 * Keeps a term picker on the school's current term (from its term dates)
 * until the user picks a term themselves. Returns a setter that marks the
 * choice as the user's own.
 */
export function useSchoolTermDefault<T extends number | string>(
    setValue: (v: T) => void,
    toValue: (term: number) => T
): () => void {
    const touched = useRef(false);
    const [, force] = useState(0);
    useEffect(() => {
        let alive = true;
        const apply = (c: { term: number } | null) => {
            if (alive && c && !touched.current) setValue(toValue(c.term));
        };
        if (cached) apply(cached);
        else fetchCurrent().then((c) => { apply(c); force((n) => n + 1); });
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return () => {
        touched.current = true;
    };
}
