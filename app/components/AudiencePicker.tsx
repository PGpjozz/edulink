'use client';

import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Chip, Skeleton, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { Groups, WhatsApp } from '@mui/icons-material';
import { describeTarget, GROUP_LABELS, type AudienceGroup, type AudienceScope, type AudienceTarget } from '@/lib/audience-rules';

type Options = {
    leader: boolean;
    canSchool: boolean;
    canStaff: boolean;
    grades: string[];
    classes: { id: string; name: string; grade: string }[];
};

/**
 * Who a message or announcement goes to: a group (parents, learners, staff…)
 * and where (whole school, some grades, some classes), with a live count.
 */
export default function AudiencePicker({
    value,
    onChange,
    groups = ['ALL', 'PARENTS', 'LEARNERS', 'PARENTS_LEARNERS', 'TEACHERS', 'STAFF'],
    whatsappPurpose = null,
}: {
    value: AudienceTarget;
    onChange: (t: AudienceTarget) => void;
    groups?: AudienceGroup[];
    /** When sending on WhatsApp too: the kind of message (picks the template), to show how many parents it reaches. */
    whatsappPurpose?: string | null;
}) {
    const [options, setOptions] = useState<Options | null>(null);
    const [count, setCount] = useState<{ n: number | null; error?: string; whatsapp?: WhatsAppReach }>({ n: null });

    useEffect(() => {
        fetch('/api/audience')
            .then((r) => (r.ok ? r.json() : null))
            .then((o: Options | null) => {
                setOptions(o);
                // Teachers cannot send to the whole school: start them on their classes.
                if (o && !o.canSchool && value.scope === 'SCHOOL' && value.group !== 'STAFF') {
                    onChange({ ...value, scope: 'CLASS', classIds: o.classes[0] ? [o.classes[0].id] : [] });
                }
            });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const key = JSON.stringify(value);
    useEffect(() => {
        const t = setTimeout(() => {
            const wa = whatsappPurpose ? `&whatsapp=${encodeURIComponent(whatsappPurpose)}` : '';
            fetch(`/api/audience?preview=${encodeURIComponent(key)}${wa}`)
                .then((r) => r.json())
                .then((d) => setCount({ n: typeof d.count === 'number' ? d.count : null, error: d.error, whatsapp: d.whatsapp }))
                .catch(() => setCount({ n: null }));
        }, 250);
        return () => clearTimeout(t);
    }, [key, whatsappPurpose]);

    const classNames = useMemo(() => Object.fromEntries((options?.classes ?? []).map((c) => [c.id, c.name])), [options]);

    if (!options) return <Skeleton variant="rounded" height={140} />;

    const allowedGroups = groups.filter((g) => g !== 'STAFF' || options.canStaff);
    const setGroup = (group: AudienceGroup) =>
        onChange(group === 'STAFF' ? { group, scope: 'SCHOOL', grades: [], classIds: [] } : { ...value, group });
    const setScope = (scope: AudienceScope) =>
        onChange({
            ...value,
            scope,
            grades: scope === 'GRADE' ? (value.grades.length ? value.grades : options.grades.slice(0, 1)) : [],
            classIds: scope === 'CLASS' ? (value.classIds.length ? value.classIds : options.classes.slice(0, 1).map((c) => c.id)) : [],
        });
    const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

    const classesByGrade = options.classes.reduce<Record<string, Options['classes']>>((acc, c) => {
        (acc[c.grade] ??= []).push(c);
        return acc;
    }, {});

    return (
        <Box>
            <Typography variant="subtitle2" gutterBottom>Who should get it?</Typography>
            <Stack direction="row" gap={1} flexWrap="wrap" mb={2}>
                {allowedGroups.map((g) => (
                    <Chip
                        key={g}
                        label={GROUP_LABELS[g]}
                        clickable
                        color={value.group === g ? 'primary' : 'default'}
                        variant={value.group === g ? 'filled' : 'outlined'}
                        onClick={() => setGroup(g)}
                    />
                ))}
            </Stack>

            {value.group !== 'STAFF' && (
                <>
                    <Typography variant="subtitle2" gutterBottom>Where?</Typography>
                    <ToggleButtonGroup size="small" exclusive value={value.scope} onChange={(_, v) => v && setScope(v)} sx={{ mb: 2, flexWrap: 'wrap' }}>
                        {options.canSchool && <ToggleButton value="SCHOOL">Whole school</ToggleButton>}
                        <ToggleButton value="GRADE" disabled={!options.grades.length}>Grades</ToggleButton>
                        <ToggleButton value="CLASS" disabled={!options.classes.length}>Classes</ToggleButton>
                    </ToggleButtonGroup>

                    {value.scope === 'GRADE' && (
                        <Stack direction="row" gap={1} flexWrap="wrap" mb={2}>
                            {options.grades.map((g) => (
                                <Chip
                                    key={g}
                                    label={`Grade ${g}`}
                                    clickable
                                    color={value.grades.includes(g) ? 'primary' : 'default'}
                                    variant={value.grades.includes(g) ? 'filled' : 'outlined'}
                                    onClick={() => onChange({ ...value, grades: toggle(value.grades, g) })}
                                />
                            ))}
                        </Stack>
                    )}

                    {value.scope === 'CLASS' && (
                        <Stack gap={1} mb={2}>
                            {Object.entries(classesByGrade).map(([grade, list]) => (
                                <Stack key={grade} direction="row" gap={1} flexWrap="wrap" alignItems="center">
                                    <Typography variant="caption" color="text.secondary" sx={{ width: 64 }}>Grade {grade}</Typography>
                                    {list.map((c) => (
                                        <Chip
                                            key={c.id}
                                            label={c.name}
                                            size="small"
                                            clickable
                                            color={value.classIds.includes(c.id) ? 'primary' : 'default'}
                                            variant={value.classIds.includes(c.id) ? 'filled' : 'outlined'}
                                            onClick={() => onChange({ ...value, classIds: toggle(value.classIds, c.id) })}
                                        />
                                    ))}
                                </Stack>
                            ))}
                        </Stack>
                    )}
                </>
            )}

            {count.error ? (
                <Alert severity="warning" sx={{ py: 0 }}>{count.error}</Alert>
            ) : (
                <Alert severity="info" icon={<Groups />} sx={{ py: 0 }}>
                    <strong>{describeTarget(value, classNames)}</strong>
                    {count.n != null && ` · ${count.n} ${count.n === 1 ? 'person' : 'people'}`}
                </Alert>
            )}
            {whatsappPurpose && count.whatsapp && !count.error && <WhatsAppReachNote reach={count.whatsapp} />}
        </Box>
    );
}

type WhatsAppReach = { reachable: number; hasTemplate: boolean; remaining: number; skipped: { reason: string; count: number }[] };

/** How many parents WhatsApp reaches and why others will not get it there (they still see it in the app). */
function WhatsAppReachNote({ reach }: { reach: WhatsAppReach }) {
    const problem = !reach.hasTemplate
        ? 'There is no approved WhatsApp template for this kind of message, so it will only go in the app.'
        : reach.reachable > reach.remaining
          ? `Only ${reach.remaining} WhatsApp messages are left this month; sending will be refused. Raise the limit in WhatsApp settings.`
          : null;
    return (
        <Alert severity={problem ? 'warning' : 'success'} icon={<WhatsApp />} sx={{ py: 0, mt: 1 }}>
            {problem ?? (
                <>
                    WhatsApp reaches <strong>{reach.reachable}</strong> {reach.reachable === 1 ? 'parent' : 'parents'}
                </>
            )}
            {reach.skipped.length > 0 && (
                <Typography variant="caption" display="block" color="text.secondary">
                    Not on WhatsApp (app only): {reach.skipped.map((s) => `${s.count} · ${s.reason.toLowerCase()}`).join('; ')}
                </Typography>
            )}
        </Alert>
    );
}

export const DEFAULT_TARGET: AudienceTarget = { group: 'ALL', scope: 'SCHOOL', grades: [], classIds: [] };
