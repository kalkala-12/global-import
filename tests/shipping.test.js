import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shipmentTotals, projectShippingTotals, chargeableKg3, parseKg3, formatKg3, arrivingSoon } from '../js/core/shipping.js';
import { createStore } from '../js/data/store.js';
import { createMemoryAdapter } from '../js/data/adapters/memory.js';

test('משלוח: CBM, קרטונים, משקלים ועלויות', () => {
  const s = {
    packages: [
      { lengthCm: '50', widthCm: '40', heightCm: '30', cartons: 10, grossKgPerCarton3: parseKg3('12.5'), netKgPerCarton3: parseKg3('11') },
      { lengthCm: '60', widthCm: '40', heightCm: '40', cartons: 5, grossKgPerCarton3: parseKg3('8') },
    ],
    freightMinor: 80000, customsMinor: 12050, insuranceMinor: null,
  };
  const t = shipmentTotals(s);
  assert.equal(t.cbm4, 6000 + 4800);       // 1.08 CBM
  assert.equal(t.cartons, 15);
  assert.equal(t.grossG, 125000 + 40000);  // 165 ק"ג
  assert.equal(t.netG, 110000);
  assert.equal(t.costMinor, 92050);
  assert.equal(formatKg3(t.grossG), '165 ק"ג');
});

test('משלוחים לפרויקט — מבוטל לא נספר', () => {
  const p = { lengthCm: 100, widthCm: 100, heightCm: 100, cartons: 1 };
  const t = projectShippingTotals([{ packages: [p] }, { packages: [p], status: 'cancelled' }]);
  assert.equal(t.cbm4, 10000);
  assert.equal(t.count, 1);
});

test('משקל לחיוב באווירי', () => {
  // 1.08 CBM × 167 = 180.36 ק"ג > 165 ברוטו
  assert.equal(chargeableKg3({ cbm4: 10800, grossG: 165000 }, 'air'), 180360);
  assert.equal(chargeableKg3({ cbm4: 100, grossG: 165000 }, 'air'), 165000);
  assert.equal(chargeableKg3({ cbm4: 100, grossG: 1 }, 'sea'), null);
});

test('צפוי להגיע', () => {
  assert.equal(arrivingSoon({ etaDate: '2026-11-30', status: 'in_transit' }, '2026-11-26'), true);
  assert.equal(arrivingSoon({ etaDate: '2026-12-30', status: 'in_transit' }, '2026-11-26'), false);
  assert.equal(arrivingSoon({ etaDate: '2026-11-30', status: 'delivered' }, '2026-11-26'), false);
});

test('קבצים: שמירה, גבול גודל, וגיבוי כולל קבצים', async () => {
  const s = createStore(createMemoryAdapter());
  const meta = await s.saveFile(new Blob(['שלום'], { type: 'text/plain' }));
  assert.equal(meta.mime, 'text/plain');
  assert.equal(await (await s.getFile(meta.fileId)).text(), 'שלום');
  await assert.rejects(() => s.saveFile(new Blob(['x'.repeat(20)]), { maxBytes: 10 }), /גדול מדי/);
  const backup = await s.exportAll();
  const t = createStore(createMemoryAdapter());
  await t.importAll(JSON.parse(JSON.stringify(backup)));
  assert.equal(await (await t.getFile(meta.fileId)).text(), 'שלום');
});
