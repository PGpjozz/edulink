import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchLearners, pasteBlocks, readSheet, sheetMark, suggestTasks, toPaste } from '../../lib/sasams-sheet';

// The layout in the Free State Department of Education guide, as Excel copies it. Names are made up.
const SHEET = [
    '"Term 1 : 2026/01/13 - 2026/03/18\nEconomic Management Sciences (Gr 07)\nGrade: 7A, Class: 7A"\t\t\tTASKS\t"TASK\n1"\t"TASK\n2"',
    '"Capturing Marks in Excel:\nOnly change Marks"\t\t\tActivities\t\t',
    'Marks: -1 = Absent\t\t\tTotal Mark\t30\t50',
    '\t\t\tDate\t2026/02/25\t2026/03/16',
    'No\tAcc No\tLearner\tGender\tT1\tT2',
    '1\t0160204\tDUBE, Thabo Sipho\tMale\t\t',
    '2\t0110234\tNAIDOO, Zoë\tFemale\t15\t',
    '',
    '3\t0160208\tVAN WYK, Anna\tFemale\t\t',
    '',
].join('\r\n');

const sheet = () => {
    const r = readSheet(SHEET);
    assert.ok(r.ok);
    return r.sheet;
};

test('reads the SA-SAMS sheet: term, tasks, totals and every row in place', () => {
    const s = sheet();
    assert.equal(s.term, 1);
    assert.ok(s.heading.includes('Economic Management Sciences (Gr 07)'));
    assert.deepEqual(s.tasks.map((t) => [t.label, t.total, t.date, t.column]), [['T1', 30, '2026/02/25', 4], ['T2', 50, '2026/03/16', 5]]);
    assert.deepEqual(s.rows.map((r) => r?.accNo ?? null), ['0160204', '0110234', null, '0160208']);
});

test('refuses something else, and a copy without the totals', () => {
    assert.equal(readSheet('Name\tMark\nThabo\t5').ok, false);
    assert.equal(readSheet('').ok, false);
    assert.equal(readSheet(SHEET.replace('Total Mark', '')).ok, false);
});

test('matches by name, and never guesses between two learners', () => {
    const l = (id: string, surname: string, firstName: string) => ({ id, surname, firstName });
    const { rows } = sheet();
    assert.deepEqual(matchLearners(rows, [l('a', 'Dube', 'Thabo'), l('b', 'Naidoo', 'Zoe'), l('c', 'van Wyk', 'Anna')]), ['a', 'b', null, 'c']);
    assert.deepEqual(matchLearners(rows, [l('a', 'Dube', 'Thabo'), l('a2', 'Dube', 'Thabo')])[0], null);
    assert.deepEqual(matchLearners(rows, [l('a', 'Dube', 'Themba')])[0], null);
    // The full name wins over a shorter one.
    assert.deepEqual(matchLearners(rows, [l('a', 'Dube', 'Thabo'), l('a2', 'Dube', 'Thabo Sipho')])[0], 'a2');
});

test('suggests tasks only when the totals leave no doubt', () => {
    const { tasks } = sheet();
    const o = (id: string, totalMarks: number) => ({ id, title: id, totalMarks, date: '2026-02-25' });
    assert.deepEqual(suggestTasks(tasks, [o('x', 30), o('y', 50)]), ['x', 'y']);
    assert.deepEqual(suggestTasks(tasks, [o('x', 50), o('y', 30), o('z', 20)]), ['y', 'x']);
    assert.deepEqual(suggestTasks(tasks, [o('x', 30), o('y', 30), o('z', 50)]), [null, 'z']);
    assert.deepEqual(suggestTasks(tasks, [o('x', 30), o('y', 30)]), ['x', null]);
});

test('marks become whole numbers within the total, and a missing mark stays missing', () => {
    assert.deepEqual(sheetMark(20, 30, 30), { value: 20 });
    assert.deepEqual(sheetMark(20.5, 30, 30), { value: 21, note: 'rounded' });
    assert.deepEqual(sheetMark(45, 60, 30), { value: 23, note: 'converted' });
    assert.deepEqual(sheetMark(0, 30, 30), { value: 0 });
    assert.deepEqual(sheetMark(null, 30, 30), { value: null });
    assert.deepEqual(sheetMark(31, 30, 30), { value: null, note: 'too-high' });
});

test('paste blocks never cover a column we do not fill', () => {
    const t = (column: number) => ({ column, label: `T${column}`, total: 10, date: '' });
    assert.deepEqual(pasteBlocks([t(4), t(5), t(6)], [true, true, true]), [[0, 1, 2]]);
    assert.deepEqual(pasteBlocks([t(4), t(5), t(6)], [true, false, true]), [[0], [2]]);
    assert.deepEqual(pasteBlocks([t(4), t(6)], [true, true]), [[0], [1]]);
    assert.equal(toPaste([[20, -1], [null, null], [5, 6]]), '20\t-1\r\n\t\r\n5\t6');
});
