/**
 * WhatsApp rules with no database or network: phone numbers, statuses, templates, keywords.
 * Kept pure so they can be unit tested (scripts/smoke/whatsapp.test.ts).
 */

export const CHANNELS = ['IN_APP', 'WHATSAPP', 'BOTH'] as const;
export type Channel = (typeof CHANNELS)[number];

export function parseChannel(raw: unknown): Channel {
    return (CHANNELS as readonly string[]).includes(String(raw)) ? (raw as Channel) : 'IN_APP';
}

export const usesWhatsApp = (c: Channel) => c === 'WHATSAPP' || c === 'BOTH';
export const usesInApp = (c: Channel) => c === 'IN_APP' || c === 'BOTH';

export const ANNOUNCEMENT_KINDS = ['GENERAL', 'IMPORTANT', 'ATTENDANCE', 'EXAM', 'PERFORMANCE', 'EVENT', 'FEES'] as const;
export type AnnouncementKind = (typeof ANNOUNCEMENT_KINDS)[number];
export const KIND_LABELS: Record<AnnouncementKind, string> = {
    GENERAL: 'General',
    IMPORTANT: 'Important',
    ATTENDANCE: 'Attendance',
    EXAM: 'Exams',
    PERFORMANCE: 'Performance',
    EVENT: 'Event',
    FEES: 'Fees',
};

export function parseKind(raw: unknown): AnnouncementKind {
    return (ANNOUNCEMENT_KINDS as readonly string[]).includes(String(raw)) ? (raw as AnnouncementKind) : 'GENERAL';
}

export const TEMPLATE_PURPOSES = ['MESSAGE', ...ANNOUNCEMENT_KINDS, 'NONE'] as const;
export type TemplatePurpose = (typeof TEMPLATE_PURPOSES)[number];
export const PURPOSE_LABELS: Record<TemplatePurpose, string> = {
    MESSAGE: 'New message alert',
    ...KIND_LABELS,
    NONE: 'Not used',
};

/**
 * A South African or international number as WhatsApp wants it: digits with the country code, no "+".
 * 082 123 4567 → 27821234567. Returns null when it cannot be a mobile number.
 */
export function normalizePhone(raw: string | null | undefined, defaultCountry = '27'): string | null {
    if (!raw) return null;
    let digits = String(raw).replace(/[^\d+]/g, '');
    if (digits.startsWith('+')) digits = digits.slice(1);
    else if (digits.startsWith('00')) digits = digits.slice(2);
    else if (digits.startsWith('0')) digits = defaultCountry + digits.slice(1);
    digits = digits.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) return null;
    return digits;
}

/** "27821234567" → "+27 82 123 4567" for display. */
export function formatPhone(digits: string | null | undefined): string {
    if (!digits) return '';
    const d = digits.replace(/\D/g, '');
    if (d.startsWith('27') && d.length === 11) return `+27 ${d.slice(2, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
    return `+${d}`;
}

/** Delivery statuses in order: a later webhook never moves a message backwards (Meta can send them out of order). */
const STATUS_RANK: Record<string, number> = { QUEUED: 0, SENDING: 1, SENT: 2, DELIVERED: 3, READ: 4, FAILED: 5 };

export function nextStatus(current: string | null | undefined, incoming: string): string {
    const now = STATUS_RANK[current ?? 'QUEUED'] ?? 0;
    const next = STATUS_RANK[incoming] ?? -1;
    if (next < 0) return current ?? 'QUEUED';
    // A failure after delivery (rare) does not undo "delivered".
    if (incoming === 'FAILED' && now >= STATUS_RANK.DELIVERED) return current as string;
    return next > now ? incoming : (current as string);
}

/** Meta webhook status words → ours. */
export function mapWebhookStatus(s: string): string | null {
    switch (s) {
        case 'sent': return 'SENT';
        case 'delivered': return 'DELIVERED';
        case 'read': return 'READ';
        case 'failed': return 'FAILED';
        default: return null;
    }
}

/** Free-form text may only be sent within 24 hours of the person's last message to the school's number. */
export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;
export function inServiceWindow(lastInboundAt: Date | null | undefined, now = new Date()): boolean {
    return !!lastInboundAt && now.getTime() - lastInboundAt.getTime() < SERVICE_WINDOW_MS - 5 * 60 * 1000;
}

/** Template values may not have new lines, tabs or more than four spaces in a row, and are capped in length. */
export function templateValue(text: string, max = 900): string {
    const clean = String(text ?? '')
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/ {4,}/g, '   ')
        .trim();
    const cut = clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
    return cut || '-';
}

/** Counts {{1}}, {{2}}… in a template body. */
export function countParams(body: string): number {
    const found = [...String(body).matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1]));
    return found.length ? Math.max(...found) : 0;
}

/**
 * Values for a template, always in the order [school, heading, details]: a template with one value
 * gets the details, two get heading and details, three get all.
 */
export function templateParams(paramCount: number, values: { school: string; heading: string; details: string }): string[] {
    const all = [values.school, values.heading, values.details].map((v, i) => templateValue(v, i === 2 ? 900 : 120));
    if (paramCount <= 0) return [];
    if (paramCount === 1) return [all[2]];
    if (paramCount === 2) return [all[1], all[2]];
    return [...all, ...Array(Math.max(0, paramCount - 3)).fill('-')].slice(0, paramCount);
}

export type TemplateChoice = { name: string; language: string; paramCount: number; purpose: string; status: string };

/** The approved template for a purpose, falling back to the general announcement one. */
export function pickTemplate<T extends TemplateChoice>(templates: T[], purpose: string): T | null {
    const approved = templates.filter((t) => t.status === 'APPROVED');
    const order = purpose === 'MESSAGE' ? ['MESSAGE'] : purpose === 'IMPORTANT' ? ['IMPORTANT', 'GENERAL'] : [purpose, 'GENERAL'];
    for (const p of order) {
        const hit = approved.find((t) => t.purpose === p);
        if (hit) return hit;
    }
    return null;
}

/** Replies that switch WhatsApp messages off or on. */
export function consentKeyword(text: string): 'STOP' | 'START' | null {
    const t = String(text ?? '').trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (['STOP', 'UNSUBSCRIBE', 'OPTOUT', 'CANCEL', 'QUIT', 'END'].includes(t)) return 'STOP';
    if (['START', 'SUBSCRIBE', 'OPTIN', 'YES', 'UNSTOP'].includes(t)) return 'START';
    return null;
}

/** Meta error codes worth trying again later (rate limits, temporary faults). */
export function isRetryableError(code: number | undefined, httpStatus: number): boolean {
    if (httpStatus === 429 || httpStatus >= 500) return true;
    return [1, 2, 4, 17, 341, 130429, 131000, 131016, 131056, 133004].includes(code ?? -1);
}

/** A sentence a school admin can act on, for Meta's common error codes. */
export function explainError(code: number | undefined, fallback: string): string {
    switch (code) {
        case 190: return 'The WhatsApp access token has expired or was revoked. Reconnect WhatsApp in settings.';
        case 10:
        case 200: return 'The token does not have permission for this WhatsApp number. Reconnect with whatsapp_business_messaging permission.';
        case 131047: return 'More than 24 hours since this person last wrote to the school, so only an approved template can be sent.';
        case 131026: return 'This number cannot receive WhatsApp messages (not on WhatsApp, or an old app version).';
        case 131051: return 'WhatsApp does not support this kind of message.';
        case 131052:
        case 131053: return 'The attachment could not be sent.';
        case 132000: return 'The template needs a different number of values.';
        case 132001: return 'The template does not exist in this language, or is not approved yet.';
        case 132007: return 'The template text breaks WhatsApp policy.';
        case 132015:
        case 132016: return 'The template has been paused or disabled by WhatsApp because of low quality.';
        case 133010: return 'The phone number is not registered with the WhatsApp Cloud API yet.';
        case 130429:
        case 131056: return 'WhatsApp rate limit reached; it will be tried again.';
        case 131048: return 'WhatsApp limited sending because recipients marked messages as spam.';
        case 368: return 'The WhatsApp Business account is restricted by Meta.';
        default: return fallback || 'WhatsApp could not send this message.';
    }
}

/** Templates BrightCampus can create in a school's account (they still need Meta's approval). */
export const RECOMMENDED_TEMPLATES: { name: string; purpose: TemplatePurpose; category: 'UTILITY'; body: string; example: string[] }[] = [
    {
        name: 'brightcampus_message',
        purpose: 'MESSAGE',
        category: 'UTILITY',
        body: 'New message from {{1}}. {{2}} wrote: "{{3}}". Reply here to answer, or open BrightCampus.',
        example: ['Ridgeview Secondary', 'Mr Dlamini', 'Please remember to sign the trip form.'],
    },
    {
        name: 'brightcampus_announcement',
        purpose: 'GENERAL',
        category: 'UTILITY',
        body: 'Announcement from {{1}}: {{2}}. {{3}} More details are in BrightCampus.',
        example: ['Ridgeview Secondary', 'Sports day', 'Sports day is on Friday 14 March. Learners may wear sports kit.'],
    },
    {
        name: 'brightcampus_important',
        purpose: 'IMPORTANT',
        category: 'UTILITY',
        body: 'Important notice from {{1}}: {{2}}. {{3}} Please read it in BrightCampus.',
        example: ['Ridgeview Secondary', 'School closes early', 'School closes at 11:00 on Thursday because of a water outage.'],
    },
    {
        name: 'brightcampus_attendance',
        purpose: 'ATTENDANCE',
        category: 'UTILITY',
        body: 'Attendance notice from {{1}}: {{2}}. {{3}} Contact the school if this is not right.',
        example: ['Ridgeview Secondary', 'Absent today', 'Thandi was marked absent in register today.'],
    },
    {
        name: 'brightcampus_exams',
        purpose: 'EXAM',
        category: 'UTILITY',
        body: 'Exam update from {{1}}: {{2}}. {{3}} The details are in BrightCampus.',
        example: ['Ridgeview Secondary', 'June exam timetable', 'The June exam timetable is now available in BrightCampus.'],
    },
    {
        name: 'brightcampus_performance',
        purpose: 'PERFORMANCE',
        category: 'UTILITY',
        body: 'Progress update from {{1}}: {{2}}. {{3}} You can see the details in BrightCampus.',
        example: ['Ridgeview Secondary', 'Term 1 reports', 'Term 1 report cards can now be viewed in BrightCampus.'],
    },
    {
        name: 'brightcampus_event',
        purpose: 'EVENT',
        category: 'UTILITY',
        body: 'Event from {{1}}: {{2}}. {{3}} See BrightCampus for details.',
        example: ['Ridgeview Secondary', 'Parents evening', 'Parents evening is on 20 March at 18:00 in the school hall.'],
    },
    {
        name: 'brightcampus_fees',
        purpose: 'FEES',
        category: 'UTILITY',
        body: 'Fee reminder from {{1}}: {{2}}. {{3}} Thank you.',
        example: ['Ridgeview Secondary', 'March fees', 'R1 250.00 is due by 7 March. View your statement in BrightCampus.'],
    },
];

/** The first day of this month (usage counts reset monthly). */
export function monthStart(now = new Date()): Date {
    return new Date(now.getFullYear(), now.getMonth(), 1);
}

/** Can this many more WhatsApp messages go out this month? */
export function checkMonthlyLimit(used: number, adding: number, limit: number): { ok: true } | { ok: false; error: string } {
    if (limit <= 0) return { ok: false, error: 'WhatsApp sending is switched off for this school (monthly limit is 0).' };
    if (used + adding > limit) {
        return {
            ok: false,
            error: `This would send ${adding} WhatsApp messages, but only ${Math.max(0, limit - used)} of this month's ${limit} are left. Raise the limit in WhatsApp settings or send in the app only.`,
        };
    }
    return { ok: true };
}
