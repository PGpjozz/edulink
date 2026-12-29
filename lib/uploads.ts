/**
 * File uploads (hand-ins, homework, class resources) stored privately in
 * Vercel Blob. Files are served back through /api/files, which checks that the
 * person asking belongs to the same school, so learner work is never public.
 * Files attached to a message open only for the sender and the recipient (lib/message-files.ts).
 */

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // Vercel functions accept bodies up to ~4.5 MB

/** Allowed file types: documents, spreadsheets, slides, images, text and zip. No HTML or SVG (they can run scripts). */
export const ALLOWED_UPLOADS: Record<string, string> = {
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    odt: 'application/vnd.oasis.opendocument.text',
    ods: 'application/vnd.oasis.opendocument.spreadsheet',
    odp: 'application/vnd.oasis.opendocument.presentation',
    txt: 'text/plain',
    csv: 'text/csv',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    heic: 'image/heic',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    mp4: 'video/mp4',
    zip: 'application/zip',
};

/** Types a browser may show inline; everything else downloads. */
export const INLINE_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'text/plain']);

export const UPLOAD_KINDS = ['handin', 'homework', 'resource', 'logo', 'message', 'staffdoc', 'slip'] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

export const ACCEPT_ATTR = Object.keys(ALLOWED_UPLOADS)
    .map((e) => `.${e}`)
    .join(',');

export function fileExtension(name: string): string {
    const m = /\.([a-z0-9]+)$/i.exec(name.trim());
    return m ? m[1].toLowerCase() : '';
}

export function safeFileName(name: string): string {
    const ext = fileExtension(name);
    const base = name
        .replace(/\.[^.]*$/, '')
        .normalize('NFKD')
        .replace(/[^\w\- ]+/g, '')
        .trim()
        .replace(/\s+/g, '-')
        .slice(0, 60);
    return `${base || 'file'}${ext ? `.${ext}` : ''}`;
}

export function checkUpload(file: { name: string; size: number }): { ok: true; contentType: string } | { ok: false; error: string } {
    if (!file.name) return { ok: false, error: 'The file has no name' };
    if (file.size <= 0) return { ok: false, error: 'The file is empty' };
    if (file.size > MAX_UPLOAD_BYTES) return { ok: false, error: 'The file is bigger than 4 MB. Make it smaller or share a link instead.' };
    const ext = fileExtension(file.name);
    const contentType = ALLOWED_UPLOADS[ext];
    if (!contentType) return { ok: false, error: `Files of type .${ext || '?'} cannot be uploaded` };
    return { ok: true, contentType };
}

/** A slip is a photo or a PDF. */
export const SLIP_TYPES = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic'];

/** Path inside the store: schools/<schoolId>/<kind>/<random>/<name>. */
export function blobPath(schoolId: string, kind: UploadKind, fileName: string, random: string): string {
    return `schools/${schoolId}/${kind}/${random}/${safeFileName(fileName)}`;
}

/** The school a stored file belongs to, from its path (null if the path is not one of ours). */
export function schoolOfPath(pathname: string): string | null {
    const m = /^schools\/([^/]+)\/([^/]+)\/[A-Za-z0-9-]+\/[^/]+$/.exec(pathname);
    return m && (UPLOAD_KINDS as readonly string[]).includes(m[2]) ? m[1] : null;
}

/** Storage path behind an uploaded file's URL, or null for outside links. */
export function uploadedPath(fileUrl: string): string | null {
    if (!isUploadedFileUrl(fileUrl)) return null;
    try {
        const path = decodeURIComponent(fileUrl.slice('/api/files?path='.length));
        return schoolOfPath(path) ? path : null;
    } catch {
        return null;
    }
}

/** Past papers, memorandums and other files that learners and parents may never open. */
export function isStaffOnlyPath(pathname: string): boolean {
    return schoolOfPath(pathname) !== null && pathname.split('/')[2] === 'staffdoc';
}

/** Files attached to a message: only the people in that conversation may open them. */
export function isMessagePath(pathname: string): boolean {
    return schoolOfPath(pathname) !== null && pathname.split('/')[2] === 'message';
}

/** Slips and invoices on School finances: only people who manage the school's money may open them. */
export function isSlipPath(pathname: string): boolean {
    return schoolOfPath(pathname) !== null && pathname.split('/')[2] === 'slip';
}

/** App URL that serves a stored file. */
export function fileUrlFor(pathname: string): string {
    return `/api/files?path=${encodeURIComponent(pathname)}`;
}

/** True for links made by fileUrlFor (an uploaded file rather than an outside link). */
export function isUploadedFileUrl(url: string): boolean {
    return url.startsWith('/api/files?path=');
}

export function uploadsConfigured(): boolean {
    return !!process.env.BLOB_READ_WRITE_TOKEN;
}

/**
 * A link a user may attach: a normal web address (http/https) or a file
 * uploaded to this school. Anything else (javascript:, data:, other schools'
 * files, files from a private message) is refused.
 */
export function checkFileLink(raw: unknown, schoolId: string): { ok: true; url: string } | { ok: false; error: string } {
    const url = typeof raw === 'string' ? raw.trim() : '';
    if (!url) return { ok: false, error: 'Add a file or a link' };
    if (url.length > 2000) return { ok: false, error: 'The link is too long' };
    if (isUploadedFileUrl(url)) {
        let path = '';
        try {
            path = decodeURIComponent(url.slice('/api/files?path='.length));
        } catch {
            return { ok: false, error: 'Invalid file link' };
        }
        const school = schoolOfPath(path);
        if (!school) return { ok: false, error: 'Invalid file link' };
        if (school !== schoolId) return { ok: false, error: 'That file belongs to another school' };
        if (isMessagePath(path)) return { ok: false, error: 'That file was sent in a private message. Upload it here instead.' };
        if (isSlipPath(path)) return { ok: false, error: 'That file belongs to School finances. Upload it here instead.' };
        return { ok: true, url };
    }
    try {
        const parsed = new URL(url);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return { ok: true, url };
    } catch {
        // fall through
    }
    return { ok: false, error: 'The link must be a full web address (https://...)' };
}
