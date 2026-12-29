/**
 * Excel (.xlsx) files made in the browser: a title, a coloured header row that
 * stays in view, filters, columns sized to fit, and ID or phone numbers kept as
 * text so Excel does not turn them into 9.0E+12. exceljs is loaded only when a
 * file is made or read, so pages stay light.
 */

export type ExcelCell = string | number | Date | null | undefined;

export type ExcelColumn = {
    header: string;
    /** text: keep exactly as written. number/percent/money: a number (money always shows cents). date/datetime: an Excel date. auto (default): numbers stay numbers, long digit strings stay text. */
    type?: 'auto' | 'text' | 'number' | 'percent' | 'money' | 'date' | 'datetime';
    /** Width in characters. Worked out from the content when left out. */
    width?: number;
};

export type ExcelSheet = {
    name: string;
    columns: (ExcelColumn | string)[];
    rows: ExcelCell[][];
    /** Big heading above the table, e.g. "Grade 10A: Mathematics marks". */
    title?: string;
    /** Smaller line under the title, e.g. the school and date. */
    subtitle?: string;
};

export type ExcelOptions = {
    fileName: string;
    sheets: ExcelSheet[];
    /** Brand colour for the header row, as #rrggbb. */
    color?: string;
};

const DEFAULT_COLOR = '#1F3A5F';
const SA_OFFSET_MS = 2 * 60 * 60 * 1000;

function hex(color: string | undefined) {
    const c = /^#?([0-9a-f]{6})$/i.exec((color ?? '').trim())?.[1];
    return (c ?? DEFAULT_COLOR.slice(1)).toUpperCase();
}

/** Black or white, whichever reads better on the colour. */
function textOn(rgb: string) {
    const [r, g, b] = [0, 2, 4].map((i) => {
        const v = parseInt(rgb.slice(i, i + 2), 16) / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum > 0.4 ? '000000' : 'FFFFFF';
}

/** A light tint of the colour for striped rows. */
function tint(rgb: string, amount = 0.92) {
    return [0, 2, 4]
        .map((i) => Math.round(parseInt(rgb.slice(i, i + 2), 16) + (255 - parseInt(rgb.slice(i, i + 2), 16)) * amount))
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
}

/** Excel's sheet name rules: at most 31 characters, none of : \ / ? * [ ]. */
export function safeSheetName(name: string, used: Set<string> = new Set()) {
    const base = (name.replace(/[:\\/?*[\]]/g, ' ').trim() || 'Sheet').slice(0, 31);
    let out = base;
    for (let i = 2; used.has(out.toLowerCase()); i++) out = `${base.slice(0, 28)} (${i})`;
    used.add(out.toLowerCase());
    return out;
}

/** Turns a cell into what Excel should hold, keeping ID and phone numbers as text. */
export function excelValue(v: ExcelCell, type: ExcelColumn['type'] = 'auto'): string | number | Date | null {
    if (v == null || v === '') return null;
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
    if (type === 'text') return String(v);
    if (type === 'date' || type === 'datetime') {
        const d = new Date(v);
        return Number.isNaN(d.getTime()) ? String(v) : d;
    }
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const s = String(v).trim();
    // Plain numbers become numbers; leading zeros and long digit runs (ID, phone, account numbers) stay text.
    if (/^-?\d+([.,]\d+)?$/.test(s) && !/^-?0\d/.test(s) && s.replace(/\D/g, '').length <= 10) {
        return Number(s.replace(',', '.'));
    }
    if (type === 'number' || type === 'percent' || type === 'money') {
        const n = Number(s.replace(',', '.'));
        return Number.isFinite(n) && s !== '' ? n : s;
    }
    return s;
}

function displayLength(v: string | number | Date | null): number {
    if (v == null) return 0;
    if (v instanceof Date) return 16;
    return String(v)
        .split(/\r?\n/)
        .reduce((m, line) => Math.max(m, line.length), 0);
}

/** Builds the workbook and returns its bytes. */
export async function buildExcel({ sheets, color }: Omit<ExcelOptions, 'fileName'>): Promise<ArrayBuffer> {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'BrightCampus';
    wb.created = new Date();

    const brand = hex(color);
    const onBrand = textOn(brand);
    const stripe = tint(brand);
    const border = { style: 'thin' as const, color: { argb: 'FFD0D5DD' } };
    const used = new Set<string>();

    for (const sheet of sheets) {
        const cols: ExcelColumn[] = sheet.columns.map((c) => (typeof c === 'string' ? { header: c } : c));
        const ws = wb.addWorksheet(safeSheetName(sheet.name, used), {
            pageSetup: {
                orientation: cols.length > 6 ? 'landscape' : 'portrait',
                paperSize: 9, // A4
                fitToPage: true,
                fitToWidth: 1,
                fitToHeight: 0,
                margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
            },
            headerFooter: { oddFooter: '&LBrightCampus&RPage &P of &N' },
        });

        let r = 1;
        if (sheet.title) {
            const t = ws.getCell(r, 1);
            t.value = sheet.title;
            t.font = { bold: true, size: 14, color: { argb: `FF${brand}` } };
            r++;
        }
        if (sheet.subtitle) {
            const s = ws.getCell(r, 1);
            s.value = sheet.subtitle;
            s.font = { size: 10, color: { argb: 'FF6B7280' } };
            r++;
        }
        if (sheet.title || sheet.subtitle) r++; // a blank line before the table

        const headerRow = r;
        const header = ws.getRow(headerRow);
        cols.forEach((c, i) => {
            const cell = header.getCell(i + 1);
            cell.value = c.header;
            cell.font = { bold: true, color: { argb: `FF${onBrand}` } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${brand}` } };
            cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
            cell.border = { top: border, bottom: border, left: border, right: border };
        });
        const headerLines = Math.max(1, ...cols.map((c) => c.header.split('\n').length));
        header.height = 8 + 15 * headerLines;

        const widths = cols.map((c) => Math.min(Math.max(displayLength(c.header), 6), 40));

        sheet.rows.forEach((row, ri) => {
            const xr = ws.getRow(headerRow + 1 + ri);
            cols.forEach((c, ci) => {
                let value = excelValue(row[ci], c.type);
                // Excel has no time zones: show times as South African clock time (UTC+2, no daylight saving).
                if (value instanceof Date && c.type !== 'date') value = new Date(value.getTime() + SA_OFFSET_MS);
                const cell = xr.getCell(ci + 1);
                cell.value = value;
                cell.border = { top: border, bottom: border, left: border, right: border };
                cell.alignment = { vertical: 'top', wrapText: typeof value === 'string' && value.length > 50 };
                if (value instanceof Date) {
                    cell.numFmt = c.type === 'date' ? 'yyyy-mm-dd' : 'yyyy-mm-dd hh:mm';
                } else if (typeof value === 'number') {
                    cell.numFmt = c.type === 'money' ? '#,##0.00' : c.type === 'percent' ? '0.0' : Number.isInteger(value) ? '0' : '0.0#';
                    cell.alignment = { ...cell.alignment, horizontal: 'right' };
                } else if (typeof value === 'string') {
                    cell.numFmt = '@';
                }
                if (ri % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${stripe}` } };
                widths[ci] = Math.max(widths[ci], Math.min(displayLength(value), 60));
            });
        });

        cols.forEach((c, i) => {
            const col = ws.getColumn(i + 1);
            col.width = c.width ?? Math.min(widths[i] + 3, 62);
            // Text columns stay text for anything typed in later too (ID numbers in a template).
            if (c.type === 'text') {
                for (let rr = headerRow + 1 + sheet.rows.length; rr <= headerRow + 500; rr++) ws.getCell(rr, i + 1).numFmt = '@';
            }
        });

        ws.views = [{ state: 'frozen', ySplit: headerRow, xSplit: 0, topLeftCell: `A${headerRow + 1}`, activeCell: `A${headerRow + 1}` }];
        if (cols.length) {
            ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow + Math.max(sheet.rows.length, 1), column: cols.length } };
        }
        ws.pageSetup.printTitlesRow = `${headerRow}:${headerRow}`;
    }

    return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}

/** Makes the workbook and downloads it. */
export async function downloadExcel(opts: ExcelOptions): Promise<void> {
    const data = await buildExcel(opts);
    const blob = new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = opts.fileName.replace(/\.(xlsx|csv)$/i, '').replace(/[^\w\- ]+/g, '_').trim() || 'export';
    a.download = `${base}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Reads the first sheet of an .xlsx file into rows of text (for imports). */
export async function readExcelRows(file: Blob): Promise<string[][]> {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const ws = wb.worksheets[0];
    if (!ws) return [];

    const out: string[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
        const cells: string[] = [];
        for (let i = 1; i <= ws.columnCount; i++) {
            const v = row.getCell(i).value;
            let s = '';
            if (v == null) s = '';
            else if (v instanceof Date) s = v.toISOString().slice(0, 10);
            else if (typeof v === 'object') {
                const o = v as { text?: string; result?: unknown; richText?: { text: string }[]; hyperlink?: string };
                if (o.richText) s = o.richText.map((t) => t.text).join('');
                else if (o.text !== undefined) s = String(o.text);
                else if (o.result !== undefined) s = String(o.result);
                else if (o.hyperlink) s = o.hyperlink;
            } else s = String(v);
            cells.push(s.trim());
        }
        out.push(cells);
    });
    return out.filter((r) => r.some((v) => v !== ''));
}
