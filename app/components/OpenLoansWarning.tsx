'use client';

import { Alert, Box } from '@mui/material';

export type OpenLoans = { items: number; learners: { name: string; items: string }[] };

const SHOWN = 8;

/** Books and items these learners still have (learner or user ids). null when it could not be checked. */
export async function findOpenLoans(learnerIds: string[]): Promise<OpenLoans | null> {
    try {
        const res = await fetch('/api/school/assets/loans/check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ learnerIds }),
        });
        return res.ok ? await res.json() : null;
    } catch {
        return null;
    }
}

/** Shown before learners are marked as leaving, while there is still time to get the books back. */
export default function OpenLoansWarning({ loans }: { loans: OpenLoans | null | undefined }) {
    if (loans === undefined) return null;
    if (loans === null) return <Alert severity="warning" sx={{ mt: 2 }}>Could not check whether they still have school books. Look under Library &amp; assets first.</Alert>;
    if (!loans.items) return null;
    const more = loans.learners.length - SHOWN;
    return (
        <Alert severity="warning" sx={{ mt: 2 }}>
            {loans.items} school item{loans.items === 1 ? ' is' : 's are'} not back yet:
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {loans.learners.slice(0, SHOWN).map((l, i) => <li key={i}>{l.name}: {l.items}</li>)}
                {more > 0 && <li>and {more} more learner{more === 1 ? '' : 's'}</li>}
            </Box>
            You can go ahead now and find them later under Library &amp; assets, On loan to learners.
        </Alert>
    );
}
