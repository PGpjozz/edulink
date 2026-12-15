'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Old link: school fees now live at /dashboard/principal/fees. */
export default function PrincipalFinanceRedirect() {
    const router = useRouter();
    useEffect(() => {
        router.replace('/dashboard/principal/fees');
    }, [router]);
    return null;
}
