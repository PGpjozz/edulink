'use client';

import { useEffect, useState } from 'react';
import { Autocomplete, Chip, TextField } from '@mui/material';

export type LearnerPick = { profileId: string; name: string; className: string };

type ApiLearner = {
    id: string;
    grade?: string;
    user?: { firstName?: string; lastName?: string; idNumber?: string | null };
    class?: { name: string; grade: string } | null;
};

/** Load every learner in the school once, for pickers. */
export function useSchoolLearners(enabled: boolean) {
    const [learners, setLearners] = useState<LearnerPick[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!enabled) return;
        setLoading(true);
        fetch('/api/learners')
            .then((r) => r.json())
            .then((data: ApiLearner[]) =>
                setLearners(
                    Array.isArray(data)
                        ? data.map((l) => ({
                              profileId: l.id,
                              name: `${l.user?.firstName ?? ''} ${l.user?.lastName ?? ''}`.trim(),
                              className: l.class ? `${l.class.name}` : `Grade ${l.grade ?? '?'}`,
                          }))
                        : [],
                ),
            )
            .catch(() => setLearners([]))
            .finally(() => setLoading(false));
    }, [enabled]);

    return { learners, loading };
}

/** Searchable picker for one or more children. */
export default function LearnerMultiSelect({
    learners,
    loading,
    value,
    onChange,
    label = 'Children',
    helperText,
}: {
    learners: LearnerPick[];
    loading?: boolean;
    value: string[];
    onChange: (profileIds: string[]) => void;
    label?: string;
    helperText?: string;
}) {
    const selected = learners.filter((l) => value.includes(l.profileId));

    return (
        <Autocomplete
            multiple
            options={learners}
            loading={loading}
            value={selected}
            onChange={(_e, picked) => onChange(picked.map((p) => p.profileId))}
            getOptionLabel={(o) => `${o.name} (${o.className})`}
            isOptionEqualToValue={(a, b) => a.profileId === b.profileId}
            filterSelectedOptions
            renderTags={(items, getTagProps) =>
                items.map((o, i) => {
                    const { key, ...rest } = getTagProps({ index: i });
                    return <Chip key={key} label={`${o.name} · ${o.className}`} size="small" {...rest} />;
                })
            }
            renderInput={(params) => (
                <TextField
                    {...params}
                    margin="dense"
                    label={label}
                    placeholder={selected.length ? '' : 'Type a learner’s name'}
                    helperText={helperText}
                />
            )}
            noOptionsText={loading ? 'Loading learners…' : 'No learners found. Add the learner first.'}
        />
    );
}
