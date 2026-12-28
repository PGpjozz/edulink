'use client';

import { useState, type ReactNode } from 'react';
import { useSession } from 'next-auth/react';
import { useFeedback } from '@/app/components/ui/Feedback';
import { canResetPasswordOf } from '@/lib/permissions';
import CredentialsDialog, { type Credential } from './CredentialsDialog';

type Person = { id: string; firstName: string; lastName: string; role: string; isActive: boolean; otherSchool?: boolean };

/** "Reset password" for the people pages: asks first, then shows the temporary password once. */
export function useResetPassword(): {
    canReset: (person: Person) => boolean;
    resetPassword: (person: Person) => Promise<void>;
    resetting: boolean;
    resetDialog: ReactNode;
} {
    const { data: session } = useSession();
    const { toast, confirm } = useFeedback();
    const [resetting, setResetting] = useState(false);
    const [open, setOpen] = useState(false);
    const [credential, setCredential] = useState<Credential | null>(null);

    const canReset = (person: Person) =>
        !!session?.user &&
        person.isActive &&
        !person.otherSchool &&
        person.id !== session.user.id &&
        canResetPasswordOf(session.user.role, person.role);

    const resetPassword = async (person: Person) => {
        const name = `${person.firstName} ${person.lastName}`;
        const ok = await confirm({
            title: `Reset the password for ${name}?`,
            message: 'Their current password stops working. You get a temporary password to give them, and they choose their own when they next sign in.',
            confirmLabel: 'Reset password',
        });
        if (!ok) return;
        setResetting(true);
        try {
            const res = await fetch(`/api/users/${person.id}/reset-password`, { method: 'POST' });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.temporaryPassword) throw new Error(data?.error || 'Could not reset the password');
            setCredential({ who: data.name, login: data.login, password: data.temporaryPassword });
            setOpen(true);
        } catch (e) {
            toast(e instanceof Error ? e.message : 'Could not reset the password', { severity: 'error' });
        } finally {
            setResetting(false);
        }
    };

    return {
        canReset,
        resetPassword,
        resetting,
        resetDialog: (
            <CredentialsDialog
                open={open}
                title="Password reset"
                items={credential ? [credential] : []}
                onClose={() => setOpen(false)}
            />
        ),
    };
}
