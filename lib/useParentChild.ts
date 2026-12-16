'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';

export type ParentChild = {
    id: string;
    profileId: string;
    name: string;
    grade?: string;
    className?: string;
    schoolId?: string;
    schoolName?: string;
    currentSchool?: boolean;
};

let cache: { at: number; list: ParentChild[] } | null = null;

/** Clears the cached list, e.g. after switching school. */
export function forgetParentChildren() {
    cache = null;
}

/**
 * The parent's children and the selected one (?childId=). A parent can have children at
 * different schools: choosing a child at another school switches the session to that school,
 * so fees, announcements, messages and meetings all come from the child's school.
 */
export function useParentChild() {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const { data: session, update } = useSession();
    const [children, setChildren] = useState<ParentChild[]>(cache?.list ?? []);
    const [loading, setLoading] = useState(!cache);
    const [switching, setSwitching] = useState(false);

    const childUserId = searchParams.get('childId');
    const activeSchoolId = session?.user?.schoolId ?? null;

    const switchSchool = useCallback(async (schoolId: string, childId: string) => {
        setSwitching(true);
        try {
            await update({ schoolId });
            forgetParentChildren();
            const params = new URLSearchParams(window.location.search);
            params.set('childId', childId);
            // A full reload so every panel reloads with the other school's information.
            window.location.assign(`${window.location.pathname}?${params.toString()}`);
        } catch {
            setSwitching(false);
        }
    }, [update]);

    useEffect(() => {
        // A fresh cached list was already used as the initial state.
        if (cache && Date.now() - cache.at < 60_000) return;
        let alive = true;
        fetch('/api/parent/children')
            .then((r) => (r.ok ? r.json() : []))
            .then((kids) => {
                const list: ParentChild[] = Array.isArray(kids) ? kids : [];
                cache = { at: Date.now(), list };
                if (!alive) return;
                setChildren(list);
                // Signed in at a school where none of the children are now (e.g. a child moved school).
                const here = list.some((c) => !c.schoolId || c.schoolId === activeSchoolId);
                if (activeSchoolId && list.length > 0 && !here && list[0].schoolId) {
                    void switchSchool(list[0].schoolId, list[0].id);
                }
            })
            .finally(() => alive && setLoading(false));
        return () => { alive = false; };
    }, [activeSchoolId, switchSchool]);

    const inSchool = children.filter((c) => !c.schoolId || c.schoolId === activeSchoolId);
    const selected =
        children.find((c) => c.id === childUserId && (!c.schoolId || c.schoolId === activeSchoolId)) ??
        inSchool[0] ??
        null;

    const multiSchool = new Set(children.map((c) => c.schoolId).filter(Boolean)).size > 1;

    const setChildId = useCallback(async (userId: string) => {
        const child = children.find((c) => c.id === userId);
        if (child?.schoolId && activeSchoolId && child.schoolId !== activeSchoolId) {
            await switchSchool(child.schoolId, userId);
            return;
        }
        const params = new URLSearchParams(searchParams.toString());
        params.set('childId', userId);
        router.push(`${pathname}?${params.toString()}`);
    }, [children, activeSchoolId, pathname, router, searchParams, switchSchool]);

    useEffect(() => {
        if (!loading && selected && childUserId !== selected.id) {
            const params = new URLSearchParams(searchParams.toString());
            params.set('childId', selected.id);
            router.replace(`${pathname}?${params.toString()}`);
        }
    }, [loading, selected, childUserId, pathname, router, searchParams]);

    return {
        children,
        selected,
        loading,
        switching,
        multiSchool,
        setChildId,
        childUserId: selected?.id ?? null,
        learnerProfileId: selected?.profileId ?? null,
    };
}
