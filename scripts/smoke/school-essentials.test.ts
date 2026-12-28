import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkYearTerms, parseTermCalendar, termForDate, termRange } from '../../lib/terms';
import { assessmentTerm } from '../../lib/grading';
import { draftComment } from '../../lib/report-comments';
import { checkFileLink, checkUpload, schoolOfPath, blobPath, fileUrlFor, UPLOAD_KINDS } from '../../lib/uploads';
import { checkMessageAttachment, messageFileFolder } from '../../lib/message-files';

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
    it('recognises the path of every kind of upload', () => {
        for (const kind of UPLOAD_KINDS) assert.equal(schoolOfPath(blobPath('school-a', kind, 'x.pdf', 'abc-1')), 'school-a', kind);
        assert.equal(schoolOfPath('schools/school-a/other/abc-1/x.pdf'), null);
    });
    it('lets people attach only message files they uploaded themselves', () => {
        const mine = fileUrlFor(blobPath('school-a', 'message', 'Letter home.pdf', messageFileFolder('teacher-1')));
        assert.deepEqual(checkMessageAttachment(mine, 'school-a', 'teacher-1'), { ok: true, url: mine });
        assert.equal(checkMessageAttachment(mine, 'school-a', 'learner-1').ok, false);
        assert.equal(checkMessageAttachment(mine, 'school-b', 'teacher-1').ok, false);
        assert.equal(checkMessageAttachment(fileUrlFor(blobPath('school-a', 'handin', 'x.pdf', 'abc-1')), 'school-a', 'teacher-1').ok, false);
        assert.equal(checkMessageAttachment('https://drive.google.com/file/1', 'school-a', 'teacher-1').ok, true);
        assert.equal(checkMessageAttachment('javascript:alert(1)', 'school-a', 'teacher-1').ok, false);
        // the same link spelled another way is stored in the one spelling the access check looks for
        const loose = mine.replaceAll('%2F', '/');
        assert.deepEqual(checkMessageAttachment(loose, 'school-a', 'teacher-1'), { ok: true, url: mine });
        // a private message file cannot be reused as homework, a resource or a logo
        assert.equal(checkFileLink(mine, 'school-a').ok, false);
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

import { CHOOSE, LEAVE, chunk, gradeNum, isUsualLeavingGrade, suggestTarget, topGrade, yearRisk } from '../../lib/year-end';

describe('year end', () => {
    const classes = [
        { id: 'r', name: 'Grade R', grade: 'R' },
        { id: '8a', name: '8A', grade: '8' },
        { id: '8b', name: '8B', grade: '8' },
        { id: '9b', name: '9B', grade: '9' },
        { id: '9a', name: '9A', grade: '9' },
        { id: '11a', name: '11A', grade: '11' },
        { id: '12a', name: '12A', grade: '12' },
    ];
    it('reads grades', () => {
        assert.equal(gradeNum('R'), 0);
        assert.equal(gradeNum('Grade R'), 0);
        assert.equal(gradeNum('Grade 9'), 9);
        assert.equal(topGrade(classes), 12);
    });
    it('keeps the class letter when moving up', () => {
        assert.equal(suggestTarget(classes[1], classes), '9a');
        assert.equal(suggestTarget(classes[2], classes), '9b');
    });
    it('only the last grade leaves; a missing next class must be chosen', () => {
        assert.equal(suggestTarget(classes[6], classes), LEAVE);
        assert.equal(suggestTarget(classes[3], classes), CHOOSE); // no Grade 10 class yet
        assert.equal(suggestTarget(classes[0], classes), CHOOSE); // no Grade 1 class
        assert.equal(isUsualLeavingGrade('7'), true);
        assert.equal(isUsualLeavingGrade('9'), false);
    });
    it('flags learners from their year marks', () => {
        assert.equal(yearRisk([]).risk, 'no-marks');
        assert.equal(yearRisk([{ name: 'Maths', mark: null }]).risk, 'no-marks');
        assert.equal(yearRisk([{ name: 'Maths', mark: 60 }, { name: 'English', mark: 70 }]).risk, 'ok');
        const check = yearRisk([{ name: 'Maths', mark: 35 }, { name: 'English', mark: 65 }]);
        assert.equal(check.risk, 'check');
        assert.equal(check.average, 50);
        assert.equal(yearRisk([{ name: 'Maths', mark: 25 }, { name: 'English', mark: 80 }]).risk, 'high');
        const many = yearRisk(['A', 'B', 'C', 'D'].map((name) => ({ name, mark: 38 })));
        assert.equal(many.risk, 'high');
        assert.equal(many.below40.length, 4);
    });
    it('splits moves into batches', () => {
        assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
        assert.deepEqual(chunk([], 2), []);
    });
});
