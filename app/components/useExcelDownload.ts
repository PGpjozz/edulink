'use client';

import { useCallback } from 'react';
import { useTheme } from '@mui/material/styles';
import { useThemeContext } from '@/app/theme/ThemeContext';
import { downloadExcel, type ExcelOptions } from '@/lib/excel';
import { formatDateTime } from '@/lib/format';

/**
 * Downloads an Excel file in the school's colour. A sheet with a title also
 * gets a line with the school name and when it was downloaded. Sheets meant to
 * be uploaded again (templates) should have no title, so the header stays on row 1.
 */
export function useExcelDownload() {
    const theme = useTheme();
    const { schoolName } = useThemeContext();
    return useCallback(
        (opts: ExcelOptions) =>
            downloadExcel({
                color: theme.palette.primary.main,
                ...opts,
                sheets: opts.sheets.map((s) =>
                    s.title && !s.subtitle
                        ? { ...s, subtitle: [schoolName, `Downloaded ${formatDateTime(new Date())}`].filter(Boolean).join(' · ') }
                        : s
                ),
            }),
        [theme.palette.primary.main, schoolName]
    );
}
