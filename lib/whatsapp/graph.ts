import { whatsappEnv } from './config';
import { explainError, isRetryableError } from './rules';

/** A failed Graph API call, with Meta's error code and whether trying again later may help. */
export class GraphError extends Error {
    constructor(
        message: string,
        public code: number | undefined,
        public httpStatus: number,
        public retryable: boolean,
        public detail?: string,
    ) {
        super(message);
    }
}

type GraphOptions = { method?: 'GET' | 'POST' | 'DELETE'; token: string; body?: unknown; query?: Record<string, string>; attempts?: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Calls graph.facebook.com, retrying rate limits and temporary faults with backoff. Server only. */
export async function graph<T = Record<string, unknown>>(path: string, opts: GraphOptions): Promise<T> {
    const { graphVersion } = whatsappEnv();
    const url = new URL(`https://graph.facebook.com/${graphVersion}/${path.replace(/^\//, '')}`);
    for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, v);
    const attempts = opts.attempts ?? 3;

    let last: GraphError | null = null;
    for (let i = 0; i < attempts; i++) {
        if (i > 0) await sleep(400 * 2 ** (i - 1) + Math.random() * 200);
        let res: Response;
        try {
            res = await fetch(url, {
                method: opts.method ?? 'GET',
                headers: {
                    Authorization: `Bearer ${opts.token}`,
                    ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
                },
                body: opts.body ? JSON.stringify(opts.body) : undefined,
                signal: AbortSignal.timeout(15_000),
                cache: 'no-store',
            });
        } catch (e) {
            last = new GraphError('Could not reach WhatsApp. It will be tried again.', undefined, 0, true, String(e));
            continue;
        }
        const json = (await res.json().catch(() => ({}))) as { error?: { code?: number; message?: string; error_data?: { details?: string } } };
        if (res.ok && !json.error) return json as T;
        const code = json.error?.code;
        const retryable = isRetryableError(code, res.status);
        last = new GraphError(
            explainError(code, json.error?.message ?? `WhatsApp error ${res.status}`),
            code,
            res.status,
            retryable,
            json.error?.error_data?.details ?? json.error?.message,
        );
        if (!retryable) break;
    }
    throw last ?? new GraphError('WhatsApp request failed', undefined, 0, true);
}

export type PhoneInfo = { id: string; display_phone_number?: string; verified_name?: string; quality_rating?: string; code_verification_status?: string };

export function getPhoneNumber(phoneNumberId: string, token: string) {
    return graph<PhoneInfo>(phoneNumberId, {
        token,
        query: { fields: 'display_phone_number,verified_name,quality_rating,code_verification_status' },
        attempts: 2,
    });
}

/** Tells Meta to send this WhatsApp Business account's webhooks to BrightCampus's app. */
export function subscribeApp(wabaId: string, token: string) {
    return graph(`${wabaId}/subscribed_apps`, { method: 'POST', token, attempts: 2 });
}

export function unsubscribeApp(wabaId: string, token: string) {
    return graph(`${wabaId}/subscribed_apps`, { method: 'DELETE', token, attempts: 1 });
}

/** Registers a number for the Cloud API (needed once after Embedded Signup). The pin becomes its two-step verification pin. */
export function registerPhone(phoneNumberId: string, token: string, pin: string) {
    return graph(`${phoneNumberId}/register`, { method: 'POST', token, body: { messaging_product: 'whatsapp', pin }, attempts: 1 });
}

/** Embedded Signup: swaps the code from the browser for a business token (uses the app secret, so server only). */
export async function exchangeCode(code: string): Promise<string> {
    const env = whatsappEnv();
    if (!env.appId || !env.appSecret) throw new GraphError('META_APP_ID and META_APP_SECRET must be set.', undefined, 0, false);
    const url = new URL(`https://graph.facebook.com/${env.graphVersion}/oauth/access_token`);
    url.searchParams.set('client_id', env.appId);
    url.searchParams.set('client_secret', env.appSecret);
    url.searchParams.set('code', code);
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    const json = (await res.json().catch(() => ({}))) as { access_token?: string; error?: { code?: number; message?: string } };
    if (!res.ok || !json.access_token) {
        throw new GraphError(explainError(json.error?.code, json.error?.message ?? 'Meta did not accept the sign-up code'), json.error?.code, res.status, false);
    }
    return json.access_token;
}

type SendResult = { messages?: { id: string }[] };

function sentId(r: SendResult): string {
    const id = r.messages?.[0]?.id;
    if (!id) throw new GraphError('WhatsApp did not return a message id', undefined, 200, true);
    return id;
}

export async function sendText(phoneNumberId: string, token: string, to: string, text: string, contextId?: string) {
    const r = await graph<SendResult>(`${phoneNumberId}/messages`, {
        method: 'POST',
        token,
        body: {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to,
            type: 'text',
            text: { body: text.slice(0, 4096), preview_url: true },
            ...(contextId ? { context: { message_id: contextId } } : {}),
        },
    });
    return sentId(r);
}

export async function sendTemplate(phoneNumberId: string, token: string, to: string, name: string, language: string, params: string[]) {
    const r = await graph<SendResult>(`${phoneNumberId}/messages`, {
        method: 'POST',
        token,
        body: {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to,
            type: 'template',
            template: {
                name,
                language: { code: language },
                ...(params.length ? { components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }] } : {}),
            },
        },
    });
    return sentId(r);
}

/** Sends a file by its public link (documents keep their name; images show inline). */
export async function sendMediaLink(phoneNumberId: string, token: string, to: string, kind: 'image' | 'document', link: string, name?: string, caption?: string) {
    const media: Record<string, string> = { link };
    if (caption) media.caption = caption.slice(0, 1024);
    if (kind === 'document' && name) media.filename = name;
    const r = await graph<SendResult>(`${phoneNumberId}/messages`, {
        method: 'POST',
        token,
        body: { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: kind, [kind]: media },
    });
    return sentId(r);
}

export type MetaTemplate = {
    id: string;
    name: string;
    language: string;
    status: string;
    category: string;
    rejected_reason?: string;
    components?: { type: string; text?: string }[];
};

export async function listTemplates(wabaId: string, token: string): Promise<MetaTemplate[]> {
    const out: MetaTemplate[] = [];
    let after: string | undefined;
    for (let page = 0; page < 10; page++) {
        const r = await graph<{ data?: MetaTemplate[]; paging?: { cursors?: { after?: string }; next?: string } }>(`${wabaId}/message_templates`, {
            token,
            query: { fields: 'id,name,language,status,category,rejected_reason,components', limit: '100', ...(after ? { after } : {}) },
        });
        out.push(...(r.data ?? []));
        after = r.paging?.cursors?.after;
        if (!r.paging?.next || !after) break;
    }
    return out;
}

export function createTemplate(wabaId: string, token: string, t: { name: string; category: string; language: string; body: string; example: string[] }) {
    return graph<{ id: string; status: string; category: string }>(`${wabaId}/message_templates`, {
        method: 'POST',
        token,
        attempts: 1,
        body: {
            name: t.name,
            category: t.category,
            language: t.language,
            components: [{ type: 'BODY', text: t.body, ...(t.example.length ? { example: { body_text: [t.example] } } : {}) }],
        },
    });
}

/** The short-lived download link for media someone sent the school. */
export function getMedia(mediaId: string, token: string) {
    return graph<{ url: string; mime_type: string; file_size?: number }>(mediaId, { token, attempts: 2 });
}

/** Marks an incoming message as read (blue ticks for the parent). Errors are ignored. */
export async function markRead(phoneNumberId: string, token: string, waMessageId: string) {
    try {
        await graph(`${phoneNumberId}/messages`, {
            method: 'POST',
            token,
            attempts: 1,
            body: { messaging_product: 'whatsapp', status: 'read', message_id: waMessageId },
        });
    } catch {
        /* not important */
    }
}
