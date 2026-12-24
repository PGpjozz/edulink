/** Cuts pages out of a PDF in the browser, so a chapter can be uploaded without the whole textbook. */

/** Keeps an extract within what one AI draft can read. */
export const MAX_EXTRACT_PAGES = 40;

/** Turns "12-20, 25" into page numbers counted from 1, in order and without repeats. */
export function parsePages(input: string, pageCount: number): { ok: true; pages: number[] } | { ok: false; error: string } {
    const pages = new Set<number>();
    for (const part of input.split(',').map((p) => p.trim()).filter(Boolean)) {
        const m = /^(\d{1,5})(?:\s*[-–]\s*(\d{1,5}))?$/.exec(part);
        if (!m) return { ok: false, error: 'Write pages like 12-20, 25' };
        const from = Number(m[1]);
        const to = Number(m[2] ?? m[1]);
        if (from < 1 || to < from || to > pageCount) return { ok: false, error: `Choose pages between 1 and ${pageCount}` };
        if (to - from >= MAX_EXTRACT_PAGES) return { ok: false, error: `Choose up to ${MAX_EXTRACT_PAGES} pages` };
        for (let n = from; n <= to; n++) pages.add(n);
    }
    if (!pages.size) return { ok: false, error: 'Say which pages to use, like 12-20' };
    if (pages.size > MAX_EXTRACT_PAGES) return { ok: false, error: `Choose up to ${MAX_EXTRACT_PAGES} pages` };
    return { ok: true, pages: [...pages].sort((a, b) => a - b) };
}

/** Opens a PDF. Throws when it is damaged or locked with a password. */
export async function openPdf(data: ArrayBuffer) {
    const { PDFDocument } = await import('pdf-lib');
    const source = await PDFDocument.load(data, { updateMetadata: false });
    return {
        pageCount: source.getPageCount(),
        async extract(pages: number[]): Promise<Uint8Array<ArrayBuffer>> {
            const out = await PDFDocument.create();
            for (const page of await out.copyPages(source, pages.map((n) => n - 1))) out.addPage(page);
            return new Uint8Array(await out.save());
        },
    };
}
