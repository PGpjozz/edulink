import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { isMessagingRole } from '@/lib/messaging';
import { messagingDirectory } from '@/lib/directory';

/**
 * People this user may message, each with a label saying who they are to them
 * (e.g. "Parent of Lindiwe Dube (11B)"). ?q= filters by name, label or child.
 */
export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    if (!isMessagingRole(auth.role)) {
        return new NextResponse('Forbidden', { status: 403 });
    }

    try {
        const q = (new URL(req.url).searchParams.get('q') ?? '').trim().toLowerCase();
        const words = q.split(/\s+/).filter(Boolean);
        const all = await messagingDirectory(auth);
        const list = words.length
            ? all.filter((e) => {
                  const hay = `${e.firstName} ${e.lastName} ${e.label}`.toLowerCase();
                  return words.every((w) => hay.includes(w));
              })
            : all;
        const order = { Staff: 0, Parents: 1, Learners: 2 } as const;
        list.sort((a, b) => order[a.group] - order[b.group] || a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
        return NextResponse.json(list);
    } catch (error) {
        console.error('Recipients error:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
