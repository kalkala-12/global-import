import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMinor, parsePrice4, parseRate6, goodsValueMinor, convertMinor, moneyRecord,
  divRound, scaledToString, formatMinor,
} from '../js/core/money.js';
import { computeCommission, commissionStatus, percentToBps } from '../js/core/commission.js';
import { allocateByWeights, allocateExpense, productProfit } from '../js/core/profit.js';
import { cartonCbm4, totalCbm4 } from '../js/core/cbm.js';

test('קלט כסף: ללא נקודה צפה, עם עיגול', () => {
  assert.equal(parseMinor('1,234.56'), 123456);
  assert.equal(parseMinor('0.1'), 10);
  assert.equal(parseMinor('0.105'), 11);       // עיגול חצי-למעלה
  assert.equal(parseMinor('-0.105'), -11);
  assert.equal(parseMinor('$12'), 1200);
  assert.equal(parseMinor(''), null);
  assert.throws(() => parseMinor('abc'));
  assert.equal(parsePrice4('0.035'), 350);
  assert.equal(parseRate6('3.712345'), 3712345);
  // 0.1 + 0.2 — הבעיה הקלאסית של float לא קיימת
  assert.equal(parseMinor('0.1') + parseMinor('0.2'), parseMinor('0.3'));
});

test('divRound: חצי-הרחק-מאפס', () => {
  assert.equal(divRound(5n, 2n), 3n);
  assert.equal(divRound(-5n, 2n), -3n);
  assert.equal(divRound(4n, 3n), 1n);
});

test('scaledToString', () => {
  assert.equal(scaledToString(123456, 2), '1234.56');
  assert.equal(scaledToString(5, 2), '0.05');
  assert.equal(scaledToString(-5, 4), '-0.0005');
});

test('דוגמת האפיון: 20,000 × 0.50$ ועמלה 10%', () => {
  const qty = 20000, unitPrice4 = parsePrice4('0.50');
  assert.equal(goodsValueMinor(qty, unitPrice4, 'USD'), 1_000_000); // $10,000.00
  const c = computeCommission({ method: 'percent', bps: percentToBps('10'), base: 'goods' }, { qty, unitPrice4, currency: 'USD' });
  assert.equal(c.totalMinor, 100_000); // $1,000.00
  assert.equal(c.breakdown[0].baseMinor, 1_000_000);
});

test('ערך סחורה עם מחיר תת-סנטי', () => {
  // 15,000 × 0.0355$ = 532.50$
  assert.equal(goodsValueMinor(15000, parsePrice4('0.0355')), 53250);
  // 3 × 0.3333$ = 0.9999$ → 1.00$
  assert.equal(goodsValueMinor(3, parsePrice4('0.3333')), 100);
});

test('שיטות עמלה', () => {
  const ctx = { qty: 20000, unitPrice4: parsePrice4('0.50'), currency: 'USD' };
  assert.equal(computeCommission({ method: 'fixed', amountMinor: 50000 }, ctx).totalMinor, 50000);
  assert.equal(computeCommission({ method: 'per_unit', perUnit4: parsePrice4('0.02') }, ctx).totalMinor, 40000); // $400
  assert.equal(computeCommission({ method: 'percent', bps: 250, base: 'custom', baseMinor: 2_000_000 }, ctx).totalMinor, 50000); // 2.5% מ-$20,000
  const combo = computeCommission({ method: 'combined', parts: [
    { method: 'fixed', amountMinor: 30000 },
    { method: 'percent', bps: 500, base: 'goods' },
  ] }, ctx);
  assert.equal(combo.totalMinor, 30000 + 50000);
  assert.equal(combo.breakdown.length, 2);
  assert.throws(() => computeCommission({ method: 'custom', amountMinor: 100 }, ctx), /נימוק/);
  assert.equal(computeCommission({ method: 'custom', amountMinor: 100, note: 'הסכם מיוחד' }, ctx).totalMinor, 100);
  assert.throws(() => computeCommission({ method: 'percent', bps: 1000 }, { currency: 'USD' }));
  assert.equal(percentToBps('2.5'), 250);
  assert.throws(() => percentToBps('2.555'));
});

test('ארבעת מצבי העמלה נפרדים', () => {
  const s = commissionStatus({ expectedMinor: 100000, approvedMinor: 100000, invoicedMinor: 60000, receivedMinor: 40000 });
  assert.equal(s.toInvoiceMinor, 40000);
  assert.equal(s.outstandingMinor, 20000);
  assert.equal(s.remainingMinor, 60000);
  assert.equal(s.overpaidMinor, 0);
});

test('המרת מטבע והקפאת שער', () => {
  // $1,000.00 × 3.71 = ₪3,710.00
  assert.equal(convertMinor(100000, parseRate6('3.71'), 'USD', 'ILS'), 371000);
  // ¥0.01 × 0.512345 → ₪0.005 → 0.01 (עיגול)
  assert.equal(convertMinor(1, parseRate6('0.5'), 'CNY', 'ILS'), 1);
  const rec = moneyRecord(100000, 'USD', parseRate6('3.71'));
  assert.deepEqual(rec, { amountMinor: 100000, currency: 'USD', rate6: 3710000, amountIlsMinor: 371000 });
  // שער חדש לא משנה רשומה קיימת: הרשומה מחזיקה את השער שלה
  const later = moneyRecord(100000, 'USD', parseRate6('3.90'));
  assert.equal(rec.amountIlsMinor, 371000);
  assert.equal(later.amountIlsMinor, 390000);
  assert.throws(() => moneyRecord(100, 'USD'));
  assert.equal(moneyRecord(500, 'ILS').amountIlsMinor, 500);
});

test('חלוקת הוצאה: סכום החלקים שווה בדיוק לסך', () => {
  const shares = allocateByWeights(10000, [1, 1, 1]);
  assert.deepEqual(shares, [3334, 3333, 3333]);
  assert.equal(shares.reduce((a, b) => a + b), 10000);
  const items = [
    { id: 'mint', qty: 5000, valueMinor: 250000 },
    { id: 'lav', qty: 5000, valueMinor: 250000 },
    { id: 'green', qty: 10000, valueMinor: 300000 },
  ];
  const byQty = allocateExpense(20000, items, 'quantity');
  assert.deepEqual(byQty.map((x) => x.amountMinor), [5000, 5000, 10000]);
  const byVal = allocateExpense(20001, items, 'value');
  assert.equal(byVal.reduce((a, b) => a + b.amountMinor, 0), 20001);
  assert.throws(() => allocateExpense(100, items.map((i) => ({ ...i, manualMinor: 30 })), 'manual'));
  assert.throws(() => allocateByWeights(100, [0, 0]));
});

test('רווח למוצר וליחידה', () => {
  // 20,000 יח', עמלה $1,000, הוצאות מיוחסות $200 → רווח $800, ‎$0.04 ליחידה
  const p = productProfit({ qty: 20000, commissionMinor: 100000, expensesMinor: 20000, currency: 'USD' });
  assert.equal(p.profitMinor, 80000);
  assert.equal(p.commissionPerUnit4, 500);   // $0.05
  assert.equal(p.expensesPerUnit4, 100);     // $0.01
  assert.equal(p.profitPerUnit4, 400);       // $0.04
  const adj = productProfit({ qty: 20000, commissionMinor: 100000, expensesMinor: 20000, adjustmentsMinor: -5000 });
  assert.equal(adj.profitMinor, 75000);
});

test('CBM', () => {
  // 50×40×30 ס"מ = 0.06 מ"ק × 10 קרטונים = 0.6
  assert.equal(cartonCbm4({ lengthCm: '50', widthCm: '40', heightCm: '30', cartons: 10 }), 6000);
  assert.equal(cartonCbm4({ lengthCm: '45.5', widthCm: '32', heightCm: '28', cartons: 1 }), 408); // 0.040768 → 0.0408
  assert.equal(totalCbm4([
    { lengthCm: 50, widthCm: 40, heightCm: 30, cartons: 10 },
    { lengthCm: 60, widthCm: 40, heightCm: 40, cartons: 5 },
  ]), 6000 + 4800);
  assert.throws(() => cartonCbm4({ lengthCm: 0, widthCm: 1, heightCm: 1, cartons: 1 }));
});

test('תצוגה בעברית', () => {
  const s = formatMinor(100000, 'USD');
  assert.match(s, /1,000\.00/);
});
