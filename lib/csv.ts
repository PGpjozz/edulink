/**
 * Small CSV reader/writer for imports and exports (RFC 4180: quotes, commas and
 * new lines inside quotes). Also reads semicolon files, which Excel saves in
 * some South African regional settings.
 */

export function parseCsv(text: string): string[][] {
    const src = text.replace(/^\uFEFF/, '');
    const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
    const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';

    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < src.length; i++) {
        const c = src[i];
        if (inQuotes) {
            if (c === '"') {
                if (src[i + 1] === '"') {
                    field += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                field += c;
            }
            continue;
        }
        if (c === '"') inQuotes = true;
        else if (c === delimiter) {
            row.push(field);
            field = '';
        } else if (c === '\n' || c === '\r') {
            if (c === '\r' && src[i + 1] === '\n') i++;
            row.push(field);
            rows.push(row);
            row = [];
            field = '';
        } else field += c;
    }
    if (field !== '' || row.length) {
        row.push(field);
        rows.push(row);
    }
    return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

/** Reads a CSV with a header row into objects keyed by normalised header (lower case, underscores). */
export function parseCsvObjects(text: string): { headers: string[]; rows: Record<string, string>[] } {
    return rowsToObjects(parseCsv(text));
}

/** Turns rows with a header row (from a CSV or an Excel sheet) into objects keyed by normalised header. */
export function rowsToObjects(all: string[][]): { headers: string[]; rows: Record<string, string>[] } {
    if (all.length === 0) return { headers: [], rows: [] };
    const headers = all[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
    const rows = all.slice(1).map((r) => {
        const o: Record<string, string> = {};
        headers.forEach((h, i) => (o[h] = (r[i] ?? '').trim()));
        return o;
    });
    return { headers, rows };
}

function cell(v: unknown): string {
    const s = v == null ? '' : String(v);
    // Stop spreadsheet formulas running when the file is opened in Excel.
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: unknown[][]): string {
    return rows.map((r) => r.map(cell).join(',')).join('\r\n');
}
