import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { buildXlsx, buildCsv, minorToNumber } from '../js/core/export.js';

test('CSV: BOM, מירכאות ושורות חדשות', () => {
  const csv = buildCsv([['שם', 'הערה'], ['משה "אופק"', 'שורה1\nשורה2'], ['א,ב', 5]]);
  assert.ok(csv.startsWith('﻿'));
  assert.ok(csv.includes('"משה ""אופק"""'));
  assert.ok(csv.includes('"א,ב",5'));
});

test('XLSX תקין שנפתח ב-openpyxl, כולל עברית, מספרים ו-RTL', () => {
  const bytes = buildXlsx([
    { name: 'כספים', rows: [['פרויקט', 'סכום ₪'], ['ייצור משאפים', minorToNumber(370000)], ['<script>&', null]] },
    { name: 'גיליון/עם:תווים*', rows: [['א'], [1]] },
  ]);
  const path = '/tmp/test-export.xlsx';
  writeFileSync(path, bytes);
  const out = execFileSync('python3', ['-I', '-c', `
import openpyxl, json
wb = openpyxl.load_workbook('${path}')
ws = wb.worksheets[0]
print(json.dumps({"names": wb.sheetnames, "a2": ws["A2"].value, "b2": ws["B2"].value, "a3": ws["A3"].value, "rtl": ws.sheet_view.rightToLeft, "bold": ws["A1"].font.b}, ensure_ascii=False))
`]).toString();
  const r = JSON.parse(out);
  assert.equal(r.names[0], 'כספים');
  assert.equal(r.names[1], 'גיליון עם תווים ');
  assert.equal(r.a2, 'ייצור משאפים');
  assert.equal(r.b2, 3700);
  assert.equal(r.a3, '<script>&');
  assert.equal(r.rtl, true);
  assert.equal(r.bold, true);
});
