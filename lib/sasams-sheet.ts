/**
 * Lines BrightCampus marks up with a mark sheet that SA-SAMS exported to Excel (menu 12.3.12.1).
 * SA-SAMS only imports its own file back (12.3.12.2), and refuses it when anything except the
 * marks has changed. So we never write that file: the user copies the sheet into BrightCampus,
 * and gets the marks back in the sheet's own row order to paste into its mark columns.
 *
 * Layout, from the Free State Department of Education guide (T.I. Lebone, 2022):
 *   Total Mark                       30          50
 *   Date                             2016/02/25  2016/03/16
 *   No | Acc No | Learner | Gender | T1        | T2
 *   1  | 0160204 | SURNAME, First | Female | 20 |
 * Marks are whole numbers from 0 to the total, or -1 for absent with a valid reason.
 */

export type SheetTask = { column: number; label: string; total: number; date: string };
export type SheetRow = { no: string; accNo: string; learner: string; cells: string[] };
export type SaSamsSheet = {
    /** The lines above the table, e.g. "Economic Management Sciences (Gr 07)". */
    heading: string[];
    term: number | null;
    tasks: SheetTask[];
    /** null is an empty line between learners: it has to stay in the pasted column. */
    rows: (SheetRow | null)[];
};

/** Reads cells copied from Excel: tabs between cells, quotes around cells that hold new lines. */
export function parseClipboard(text: string): string[][] {
    const rows: string[][] = [[]];
    let field = '';
    let quoted = false;
    let start = true;
    const end = () => {
        rows[rows.length - 1].push(field.trim());
        field = '';
        start = true;
    };
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c !== '"') field += c;
            else if (text[i + 1] === '"') field += text[i++];
            else quoted = false;
        } else if (c === '"' && start) {
            quoted = true;
            start = false;
        } else if (c === '\t') end();
        else if (c === '\n' || c === '\r') {
            if (c === '\r' && text[i + 1] === '\n') i++;
            end();
            rows.push([]);
        } else {
            field += c;
            start = false;
        }
    }
    end();
    return rows;
}

export function readSheet(text: string): { ok: true; sheet: SaSamsSheet } | { ok: false; error: string } {
    const grid = parseClipboard(text);
    const find = (row: string[], re: RegExp) => row.findIndex((c) => re.test(c));
    const headerAt = grid.findIndex((r) => find(r, /^acc\.?\s*no\.?$/i) >= 0 && find(r, /^learner$/i) >= 0);
    if (headerAt < 0) {
        return { ok: false, error: 'This does not look like a SA-SAMS mark sheet. Open the exported file, press Ctrl+A, then Ctrl+C, and paste here.' };
    }
    const header = grid[headerAt];
    const acc = find(header, /^acc\.?\s*no\.?$/i);
    const name = find(header, /^learner$/i);
    const no = find(header, /^no\.?$/i);
    const above = grid.slice(0, headerAt);
    const totals = above.find((r) => find(r, /^total mark/i) >= 0);
    const dates = above.find((r) => find(r, /^date$/i) >= 0);
    if (!totals) {
        return { ok: false, error: 'The "Total Mark" line is missing. Copy the whole sheet: press Ctrl+A, then Ctrl+C.' };
    }

    // Only task columns (T1, T2, ...) with a total can take a mark.
    const tasks: SheetTask[] = [];
    header.forEach((label, column) => {
        const total = Number(totals[column]);
        if (column > name && /^T\s*\d/i.test(label) && Number.isInteger(total) && total > 0) {
            tasks.push({ column, label, total, date: dates?.[column] ?? '' });
        }
    });
    if (tasks.length === 0) return { ok: false, error: 'No task columns (T1, T2, ...) with a total mark were found on this sheet. Check in SA-SAMS that the tasks for the term are open, then export it again.' };

    const rows: (SheetRow | null)[] = grid.slice(headerAt + 1).map((r) =>
        r[name] && (r[acc] || (no >= 0 && r[no])) ? { no: r[no] ?? '', accNo: r[acc] ?? '', learner: r[name], cells: r } : null
    );
    while (rows.length && !rows[rows.length - 1]) rows.pop();
    if (rows.length === 0) return { ok: false, error: 'No learners were found under the headings. Copy the whole sheet: press Ctrl+A, then Ctrl+C.' };

    const heading = above
        .flatMap((r) => r[0]?.split(/[\r\n]+/) ?? [])
        .map((s) => s.trim())
        .filter((s) => /^term\b|^grade\b|\(gr/i.test(s));
    const term = /^term\s*([1-4])\b/i.exec(heading.find((h) => /^term/i.test(h)) ?? '');
    return { ok: true, sheet: { heading, term: term ? Number(term[1]) : null, tasks, rows } };
}

export type SchoolLearner = { id: string; surname: string; firstName: string };

const letters = (s: string) => s.normalize('NFD').replace(/[^\p{L}]/gu, '').toLowerCase();

/**
 * Pairs sheet rows with our learners by name (SA-SAMS accession numbers are not in BrightCampus).
 * Returns a learner id per row, or null when no single learner clearly fits: a person then picks.
 */
export function matchLearners(rows: (SheetRow | null)[], learners: SchoolLearner[]): (string | null)[] {
    const out: (string | null)[] = rows.map(() => null);
    const split = (s: string) => {
        const at = s.indexOf(',');
        return at < 0 ? null : { surname: s.slice(0, at), firstName: s.slice(at + 1) };
    };
    const full = (n: { surname: string; firstName: string }) => `${letters(n.surname)}|${letters(n.firstName)}`;
    const short = (n: { surname: string; firstName: string }) => `${letters(n.surname)}|${letters(n.firstName.trim().split(/\s+/)[0] ?? '')}`;

    // The full name first; then surname and first name, for second names left out on one side.
    for (const key of [full, short]) {
        const used = new Set(out.filter(Boolean));
        const byKey = new Map<string, { rows: number[]; ids: string[] }>();
        const at = (k: string) => byKey.get(k) ?? byKey.set(k, { rows: [], ids: [] }).get(k)!;
        rows.forEach((r, i) => {
            const n = r && !out[i] ? split(r.learner) : null;
            if (n) at(key(n)).rows.push(i);
        });
        learners.filter((l) => !used.has(l.id)).forEach((l) => at(key(l)).ids.push(l.id));
        for (const m of byKey.values()) if (m.rows.length === 1 && m.ids.length === 1) out[m.rows[0]] = m.ids[0];
    }
    return out;
}

export type OurTask = { id: string; title: string; totalMarks: number; date: string };

/** First guess at which assessment belongs to each sheet task. Both lists are in date order. The user can change it. */
export function suggestTasks(tasks: SheetTask[], ours: OurTask[]): (string | null)[] {
    // As many tasks on both sides: pair them in order, but only where the totals agree.
    if (tasks.length === ours.length) return tasks.map((t, i) => (t.total === ours[i].totalMarks ? ours[i].id : null));
    return tasks.map((t) => {
        const same = ours.filter((o) => o.totalMarks === t.total);
        return same.length === 1 && tasks.filter((x) => x.total === t.total).length === 1 ? same[0].id : null;
    });
}

export type SheetMark = { value: number | null; note?: 'rounded' | 'converted' | 'too-high' };

/** Our score as the whole number SA-SAMS takes, converted when the task is out of a different total there. */
export function sheetMark(score: number | null | undefined, ourTotal: number, sheetTotal: number): SheetMark {
    if (score == null || !Number.isFinite(score) || score < 0 || ourTotal <= 0) return { value: null };
    if (score > ourTotal) return { value: null, note: 'too-high' };
    const exact = ourTotal === sheetTotal ? score : (score * sheetTotal) / ourTotal;
    const value = Math.floor(exact + 0.5 + 1e-9);
    if (ourTotal !== sheetTotal) return { value, note: 'converted' };
    return value === score ? { value } : { value, note: 'rounded' };
}

/** Side-by-side mark columns that can be pasted in one go. Columns not filled by us are never covered. */
export function pasteBlocks(tasks: SheetTask[], filled: boolean[]): number[][] {
    const blocks: number[][] = [];
    tasks.forEach((t, i) => {
        if (!filled[i]) return;
        const last = blocks[blocks.length - 1];
        const prev = last?.[last.length - 1];
        if (prev != null && prev === i - 1 && tasks[prev].column === t.column - 1) last.push(i);
        else blocks.push([i]);
    });
    return blocks;
}

/** Text to paste into Excel: one line per sheet row, so the rows stay lined up. */
export const toPaste = (rows: (number | string | null)[][]) => rows.map((r) => r.map((v) => v ?? '').join('\t')).join('\r\n');
