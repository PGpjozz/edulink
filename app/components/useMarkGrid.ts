'use client';

import { useCallback, useEffect, useRef } from 'react';

/** Turn "12,5" into "12.5" (South African decimal comma) and drop stray spaces. */
export function normaliseMark(raw: string): string {
    return raw.replace(/\s+/g, '').replace(',', '.');
}

/** Split text copied from Excel or Google Sheets into rows and cells. */
export function parseClipboardGrid(text: string): string[][] {
    const rows = text.replace(/\r\n?/g, '\n').split('\n');
    while (rows.length && rows[rows.length - 1].trim() === '') rows.pop();
    return rows.map((r) => r.split('\t').map((c) => c.trim()));
}

/**
 * Keyboard and paste handling for a grid of mark inputs:
 * - Enter or ↓ moves down, Shift+Enter or ↑ moves up (Tab moves across as usual);
 * - pasting a block copied from a spreadsheet fills cells down and across.
 * Give each input cellProps(row, col).
 */
export function useMarkGrid(opts: {
    rows: number;
    cols: number;
    onPaste: (startRow: number, startCol: number, block: string[][]) => void;
}) {
    const ref = useRef<HTMLDivElement | null>(null);
    const { rows, cols, onPaste } = opts;

    const focusCell = useCallback((row: number, col: number) => {
        const el = ref.current?.querySelector<HTMLInputElement>(`[data-mark-cell="${row}:${col}"]`);
        if (el) {
            el.focus();
            el.select();
        }
    }, []);

    const cellProps = useCallback(
        (row: number, col: number) => ({
            'data-mark-cell': `${row}:${col}`,
            onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
                if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    const up = e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey);
                    const next = up ? row - 1 : row + 1;
                    if (next >= 0 && next < rows) focusCell(next, col);
                }
            },
            onPaste: (e: React.ClipboardEvent<HTMLElement>) => {
                const text = e.clipboardData.getData('text/plain');
                const block = parseClipboardGrid(text);
                if (block.length <= 1 && (block[0]?.length ?? 0) <= 1) return; // one value: normal paste
                e.preventDefault();
                onPaste(row, col, block.map((r) => r.slice(0, Math.max(0, cols - col))).slice(0, Math.max(0, rows - row)));
            },
        }),
        [rows, cols, onPaste, focusCell]
    );

    return { ref, cellProps };
}

/** Ask the browser to warn before closing or reloading the tab with unsaved work. */
export function useUnsavedWarning(dirty: boolean) {
    useEffect(() => {
        if (!dirty) return;
        const handler = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', handler);
        return () => window.removeEventListener('beforeunload', handler);
    }, [dirty]);
}
