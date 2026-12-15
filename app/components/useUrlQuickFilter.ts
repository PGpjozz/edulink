'use client';

import { useState } from 'react';
import type { GridFilterModel } from '@mui/x-data-grid';

function fromAddress(): GridFilterModel {
    if (typeof window === 'undefined') return { items: [] };
    const q = new URLSearchParams(window.location.search).get('q');
    return q ? { items: [], quickFilterValues: q.split(/\s+/).filter(Boolean) } : { items: [] };
}

/**
 * A DataGrid filter that starts from ?q= in the address (quick search links
 * here) and then follows what the user types in the grid's search box.
 */
export function useUrlQuickFilter() {
    const [filterModel, setFilterModel] = useState<GridFilterModel>(fromAddress);
    return { filterModel, onFilterModelChange: setFilterModel };
}
