import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildExcel, excelValue, readExcelRows, safeSheetName } from '../../lib/excel';
import { rowsToObjects } from '../../lib/csv';

test('ID and phone numbers stay text; marks become numbers', () => {
    assert.equal(excelValue('0012045800087'), '0012045800087');
    assert.equal(excelValue('9001015009087'), '9001015009087');
    assert.equal(excelValue('0821234567'), '0821234567');
    assert.equal(excelValue('45'), 45);
    assert.equal(excelValue('72,5'), 72.5);
    assert.equal(excelValue(''), null);
    assert.equal(excelValue('45', 'text'), '45');
});

test('sheet names follow Excel rules', () => {
    const used = new Set<string>();
    assert.equal(safeSheetName('Maths: Term 1/2', used), 'Maths  Term 1 2');
    assert.equal(safeSheetName('Maths: Term 1/2', used), 'Maths  Term 1 2 (2)');
    assert.ok(safeSheetName('x'.repeat(40)).length <= 31);
});

test('workbook has title, styled frozen header, filter and typed cells', async () => {
    const buf = await buildExcel({
        color: '#1565c0',
        sheets: [{
            name: 'Marks',
            title: '10A Maths',
            subtitle: 'Test school',
            columns: [{ header: 'Surname', type: 'text' }, { header: 'ID number', type: 'text' }, { header: 'Mark %', type: 'percent' }],
            rows: [['Mokoena', '0012045800087', '67.5'], ['Dlamini', '9001015009087', '']],
        }],
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.getWorksheet('Marks')!;
    assert.equal(ws.getCell('A1').value, '10A Maths');
    assert.equal(ws.getCell('A4').value, 'Surname');
    assert.equal(ws.getCell('A4').font?.bold, true);
    assert.equal(ws.getCell('B5').value, '0012045800087');
    assert.equal(ws.getCell('C5').value, 67.5);
    assert.equal(ws.getCell('C6').value, null);
    assert.equal(ws.views[0].state, 'frozen');
    assert.ok(ws.autoFilter);
});

test('a downloaded template reads back for import', async () => {
    const buf = await buildExcel({
        sheets: [{ name: 'Learners', columns: [{ header: 'First name' }, { header: 'ID number', type: 'text' }], rows: [['Thandi', '0012045800087']] }],
    });
    const rows = await readExcelRows(new Blob([buf]));
    const parsed = rowsToObjects(rows);
    assert.deepEqual(parsed.headers, ['first_name', 'id_number']);
    assert.equal(parsed.rows[0].id_number, '0012045800087');
});
