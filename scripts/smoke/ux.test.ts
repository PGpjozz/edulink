import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatDate, formatMoney, formatRelativeDay, formatTime } from '../../lib/format';
import { normaliseMark, parseClipboardGrid } from '../../app/components/useMarkGrid';

const nbsp = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

describe('South African formats', () => {
    it('formats money in rand with spaces and a decimal comma', () => {
        assert.equal(nbsp(formatMoney(1250.5)), 'R 1 250,50');
        assert.equal(nbsp(formatMoney(1250, { whole: true })), 'R 1 250');
        assert.equal(nbsp(formatMoney('99')), 'R 99,00');
    });
    it('formats dates in South African time', () => {
        // 23:30 UTC on 14 Dec is already 15 Dec in Johannesburg.
        assert.match(formatDate('2026-12-14T23:30:00Z'), /^0?15 Dec 2026$/);
        assert.equal(formatTime('2026-12-15T06:05:00Z'), '08:05');
        assert.equal(formatDate(null), '—');
        assert.equal(formatDate('not a date'), '—');
    });
    it('says today, yesterday and tomorrow', () => {
        const now = new Date('2026-12-15T10:00:00Z');
        assert.equal(formatRelativeDay('2026-12-15T21:00:00Z', now), 'today');
        assert.equal(formatRelativeDay('2026-12-14T08:00:00Z', now), 'yesterday');
        assert.equal(formatRelativeDay('2026-12-16T08:00:00Z', now), 'tomorrow');
        assert.equal(formatRelativeDay('2026-12-12T08:00:00Z', now), '3 days ago');
    });
});

describe('mark entry', () => {
    it('accepts a decimal comma', () => {
        assert.equal(normaliseMark('12,5'), '12.5');
        assert.equal(normaliseMark(' 40 '), '40');
    });
    it('reads a block pasted from Excel', () => {
        assert.deepEqual(parseClipboardGrid('12\t14\r\n15\t\r\n'), [['12', '14'], ['15', '']]);
        assert.deepEqual(parseClipboardGrid('7\n8\n9\n'), [['7'], ['8'], ['9']]);
    });
});

describe('phone install', () => {
    const file = (path: string) => readFileSync(new URL(`../../public${path}`, import.meta.url));

    it('has a manifest whose icons are really the size they claim', () => {
        const manifest = JSON.parse(file('/manifest.json').toString('utf8'));
        assert.deepEqual(
            manifest.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes} ${i.purpose}`),
            ['192x192 any', '512x512 any', '512x512 maskable'],
        );
        for (const icon of manifest.icons) {
            const png = file(icon.src);
            assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes, icon.src);
        }
    });
    it('never stores pages or school data on the phone', () => {
        const sw = file('/sw.js').toString('utf8');
        assert.doesNotMatch(sw, /cache\.put|\.add\(/);
        assert.match(sw, /OFFLINE_FILES = \[OFFLINE_URL, '\/icon-192x192\.png'\]/);
    });
});
