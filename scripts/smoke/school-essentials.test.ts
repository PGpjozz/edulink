import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkYearTerms, parseTermCalendar, termForDate, termRange } from '../../lib/terms';
import { assessmentTerm } from '../../lib/grading';
import { draftComment } from '../../lib/report-comments';
import { checkFileLink, checkUpload, schoolOfPath, blobPath, fileUrlFor } from '../../lib/uploads';

const cal = parseTermCalendar({
    '2026': [
        { term: 1, start: '2026-01-14', end: '2026-03-27' },
        { term: 2, start: '2026-04-08', end: '2026-06-26' },
        { term: 3, start: '2026-07-21', end: '2026-10-02' },
        { term: 4, start: '2026-10-13', end: '2026-12-09' },
    ],
});

describe('term calendar', () => {
    it('places dates in the school terms', () => {
        assert.deepEqual(termForDate(new Date(2026, 3, 10), cal), { term: 2, year: 2026 });
        // 31 March is in the holiday after term 1: it still counts as term 1
        assert.deepEqual(termForDate(new Date(2026, 2, 31), cal), { term: 1, year: 2026 });
        // 7 April is still holiday: term 1; 8 April term 2 starts
        assert.equal(termForDate(new Date(2026, 3, 7), cal).term, 1);
        assert.equal(termForDate(new Date(2026, 3, 8), cal).term, 2);
    });
    it('falls back to quarters without dates', () => {
        assert.equal(termForDate(new Date(2025, 3, 10), cal).term, 2);
        assert.equal(termForDate(new Date(2026, 3, 10)).term, 2);
        assert.equal(termForDate(new Date(2026, 6, 1)).term, 3);
    });
    it('uses the calendar for assessments without a stored term', () => {
        assert.equal(assessmentTerm({ date: new Date(2026, 6, 10) }, cal).term, 2); // 10 July: holiday after term 2
    });
    it('gives term ranges that cover the holiday after each term', () => {
        const r = termRange(2, 2026, cal);
        assert.equal(r.from.getMonth(), 3);
        assert.equal(r.from.getDate(), 8);
        assert.equal(r.to.getMonth(), 6);
        assert.equal(r.to.getDate(), 21);
    });
    it('rejects bad term dates', () => {
        assert.equal(checkYearTerms(2026, [{ term: 1, start: '2026-03-01', end: '2026-02-01' }]).ok, false);
        assert.equal(checkYearTerms(2026, [{ term: 1, start: '2025-03-01', end: '2026-04-01' }]).ok, false);
        assert.equal(
            checkYearTerms(2026, [
                { term: 1, start: '2026-01-10', end: '2026-04-10' },
                { term: 2, start: '2026-04-01', end: '2026-06-10' },
            ]).ok,
            false
        );
        assert.equal(checkYearTerms(2026, [{ term: 5, start: '2026-01-10', end: '2026-02-10' }]).ok, false);
    });
});

describe('report comment drafts', () => {
    it('uses the real mark and change', () => {
        const c = draftComment({ firstName: 'Thandi', mark: 72, previousMark: 60, attendanceRate: 95, subjectName: 'Mathematics' });
        assert.match(c, /Thandi achieved a meritorious 72% in Mathematics/);
        assert.match(c, /improvement of 12 percentage points/);
        assert.doesNotMatch(c, /Attendance/);
    });
    it('mentions low attendance and asks for contact when marks are low', () => {
        const c = draftComment({ firstName: 'Sipho', mark: 35, previousMark: null, attendanceRate: 70 });
        assert.match(c, /35%/);
        assert.match(c, /contact the class teacher/);
        assert.match(c, /Attendance was 70%/);
    });
    it('says so when there are no marks', () => {
        assert.match(draftComment({ firstName: 'Lebo', mark: null, previousMark: null, attendanceRate: null }), /not enough marks/);
    });
    it('treats 0% as a mark', () => {
        assert.match(draftComment({ firstName: 'A', mark: 0, previousMark: null, attendanceRate: null }), /0%/);
    });
});

describe('uploads and links', () => {
    it('accepts documents and refuses risky or large files', () => {
        assert.equal(checkUpload({ name: 'essay.docx', size: 1000 }).ok, true);
        assert.equal(checkUpload({ name: 'page.html', size: 1000 }).ok, false);
        assert.equal(checkUpload({ name: 'logo.svg', size: 1000 }).ok, false);
        assert.equal(checkUpload({ name: 'big.pdf', size: 5 * 1024 * 1024 }).ok, false);
    });
    it('only accepts web links or this school\'s files', () => {
        const mine = fileUrlFor(blobPath('school-a', 'handin', 'My Essay.pdf', 'abc-123'));
        assert.equal(schoolOfPath(blobPath('school-a', 'handin', 'x.pdf', 'abc')), 'school-a');
        assert.equal(checkFileLink(mine, 'school-a').ok, true);
        assert.equal(checkFileLink(mine, 'school-b').ok, false);
        assert.equal(checkFileLink('https://drive.google.com/file/1', 'school-a').ok, true);
        assert.equal(checkFileLink('javascript:alert(1)', 'school-a').ok, false);
        assert.equal(checkFileLink('data:text/html,hi', 'school-a').ok, false);
        assert.equal(checkFileLink('/api/files?path=%E0%A4%A', 'school-a').ok, false);
    });
});

import { parseCsv, parseCsvObjects, toCsv } from '../../lib/csv';

describe('csv', () => {
    it('reads quotes, commas and new lines inside quotes', () => {
        const rows = parseCsv('a,b\r\n"x, y","line1\nline2"\r\n"say ""hi""",2\n');
        assert.deepEqual(rows, [['a', 'b'], ['x, y', 'line1\nline2'], ['say "hi"', '2']]);
    });
    it('reads semicolon files and a BOM, and normalises headers', () => {
        const { headers, rows } = parseCsvObjects('\uFEFFFirst Name;ID Number\nThandi;0801015800080\n');
        assert.deepEqual(headers, ['first_name', 'id_number']);
        assert.equal(rows[0].id_number, '0801015800080');
    });
    it('writes safe CSV that will not run formulas in Excel', () => {
        assert.equal(toCsv([['=SUM(A1)', 'a,b', 'ok']]), `'=SUM(A1),"a,b",ok`);
    });
});
