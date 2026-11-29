import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectCommission, projectFinance, monthlyCashflow, businessTotals, quoteTotals } from '../js/core/finance.js';
import { parsePrice4, parseRate6, moneyRecord } from '../js/core/money.js';

const P = (id, qty) => ({ id, qty });
const Q = (price, currency = 'USD', qty) => ({ unitPrice4: parsePrice4(price), currency, qty });

test('עמלה 10% על 4 מוצרים — סכום המוצרים שווה לסך', () => {
  const products = [P('a', 5000), P('b', 5000), P('c', 5000), P('d', 5000)];
  const sel = new Map(products.map((p) => [p.id, Q('0.50')]));
  const c = projectCommission({ method: 'percent', bps: 1000, base: 'goods' }, products, sel);
  assert.equal(c.goodsMinor, 1_000_000);   // $10,000
  assert.equal(c.totalMinor, 100_000);     // $1,000
  assert.deepEqual(c.rows.map((r) => r.commissionMinor), [25000, 25000, 25000, 25000]);
});

test('עמלה משולבת: קבוע מחולק לפי ערך + ליחידה', () => {
  const products = [P('a', 1000), P('b', 3000)];
  const sel = new Map([['a', Q('1.00')], ['b', Q('1.00')]]);
  const c = projectCommission({ method: 'combined', parts: [
    { method: 'fixed', amountMinor: 40000 },
    { method: 'per_unit', perUnit4: parsePrice4('0.01') },
  ] }, products, sel);
  assert.deepEqual(c.rows.map((r) => r.commissionMinor), [10000 + 1000, 30000 + 3000]);
  assert.equal(c.totalMinor, 44000);
});

test('מוצר בלי הצעה נבחרת — אזהרה, ועמלה באחוזים לא כוללת אותו', () => {
  const products = [P('a', 1000), P('b', 1000)];
  const c = projectCommission({ method: 'percent', bps: 1000 }, products, new Map([['a', Q('2.00')]]));
  assert.equal(c.totalMinor, 20000);
  assert.equal(c.missing, 1);
  assert.match(c.warnings[0], /אין הצעת ספק/);
});

test('הצעות במטבעות שונים — שגיאה ולא חישוב שגוי', () => {
  const c = projectCommission({ method: 'percent', bps: 1000 }, [P('a', 1), P('b', 1)], new Map([['a', Q('1', 'USD')], ['b', Q('1', 'CNY')]]));
  assert.ok(c.error);
});

test('סכום עמלה במטבע שונה ממטבע ההצעות — שגיאה', () => {
  const c = projectCommission({ method: 'fixed', amountMinor: 100, currency: 'ILS' }, [P('a', 1)], new Map([['a', Q('1', 'USD')]]));
  assert.match(c.error, /מטבע/);
  // אחוז מערך הסחורה לא תלוי במטבע התוכנית
  const ok = projectCommission({ method: 'percent', bps: 1000, currency: 'ILS' }, [P('a', 100)], new Map([['a', Q('1', 'USD')]]));
  assert.equal(ok.totalMinor, 1000);
});

test('סכום קבוע בלי הצעות ובלי כמויות — לא הולך לאיבוד', () => {
  const c = projectCommission({ method: 'fixed', amountMinor: 50000 }, [P('a', 0)], new Map());
  assert.equal(c.totalMinor, 50000);
  assert.equal(c.unallocatedMinor, 50000);
});

const tx = (o) => ({ status: 'received', ...o, ...moneyRecord(o.amountMinor, o.currency || 'ILS', o.rate6) });

test('ארבעת מצבי העמלה ורווח צפוי מול בפועל (בשקלים)', () => {
  const products = [P('a', 20000)];
  const commission = projectCommission({ method: 'percent', bps: 1000 }, products, new Map([['a', Q('0.50')]]));
  const txs = [
    tx({ kind: 'income', amountMinor: 50000, currency: 'USD', rate6: parseRate6('3.70'), status: 'received', paidDate: '2026-11-10' }), // ₪1,850
    tx({ kind: 'income', amountMinor: 30000, currency: 'USD', rate6: parseRate6('3.70'), status: 'invoiced' }),                       // ₪1,110
    tx({ kind: 'expense', amountMinor: 20000, status: 'paid', productId: 'a', paidDate: '2026-11-05' }),                              // ₪200
    tx({ kind: 'expense', amountMinor: 10000, status: 'unpaid' }),                                                                     // ₪100
    tx({ kind: 'income', amountMinor: 99999, status: 'cancelled' }),
  ];
  const f = projectFinance({ commission, planRate6: parseRate6('3.70'), approvedIlsMinor: 370000, txs });
  assert.equal(f.expectedIlsMinor, 370000);        // $1,000 × 3.70
  assert.equal(f.invoicedIlsMinor, 296000);
  assert.equal(f.receivedIlsMinor, 185000);
  assert.equal(f.outstandingIlsMinor, 111000);
  assert.equal(f.toInvoiceIlsMinor, 74000);
  assert.equal(f.expensesIlsMinor, 30000);
  assert.equal(f.actualProfitIlsMinor, 185000 - 20000);
  assert.equal(f.expectedProfitIlsMinor, 370000 - 30000);
  // לפי מוצר: עמלה ₪3,700, הוצאות ₪300 (ישירה 200 + משותפת 100) → רווח ₪3,400, 0.17 ₪ ליחידה
  const p = f.products[0];
  assert.equal(p.commissionIlsMinor, 370000);
  assert.equal(p.expensesIlsMinor, 30000);
  assert.equal(p.profitIlsMinor, 340000);
  assert.equal(p.profitPerUnit4, 1700);
  // ערך הסחורה ($10,000) לא מופיע בשום מקום כהכנסה
  assert.ok(f.receivedIlsMinor < 3_700_000);
});

test('בלי שער לתכנון — עמלה צפויה בשקלים לא מומצאת', () => {
  const commission = projectCommission({ method: 'fixed', amountMinor: 1000 }, [P('a', 1)], new Map([['a', Q('1')]]));
  const f = projectFinance({ commission, planRate6: null, txs: [] });
  assert.equal(f.expectedIlsMinor, null);
  assert.equal(f.expectedProfitIlsMinor, null);
});

test('הוצאה משותפת מחולקת לפי ערך, סכום מדויק', () => {
  const products = [P('a', 100), P('b', 100), P('c', 100)];
  const sel = new Map([['a', Q('1')], ['b', Q('1')], ['c', Q('1')]]);
  const commission = projectCommission({ method: 'percent', bps: 1000 }, products, sel);
  const f = projectFinance({ commission, planRate6: parseRate6('1'), txs: [tx({ kind: 'expense', amountMinor: 100, status: 'paid' })] });
  assert.deepEqual(f.products.map((p) => p.expensesIlsMinor), [34, 33, 33]);
});

test('תזרים חודשי וסיכומי עסק', () => {
  const txs = [
    tx({ kind: 'income', amountMinor: 1000, status: 'received', paidDate: '2026-11-03', txDate: '2026-10-20' }),
    tx({ kind: 'income', amountMinor: 500, status: 'received', paidDate: '2026-10-03' }),
    tx({ kind: 'income', amountMinor: 700, status: 'invoiced', txDate: '2026-11-01' }),
    tx({ kind: 'expense', amountMinor: 300, status: 'paid', paidDate: '2026-11-04', txDate: '2026-11-04' }),
    tx({ kind: 'expense', amountMinor: 200, status: 'unpaid', txDate: '2026-11-05' }),
  ];
  const m = monthlyCashflow(txs, '2026-11-25', 3);
  assert.deepEqual(m.map((r) => r.month), ['2026-09', '2026-10', '2026-11']);
  assert.deepEqual(m[2], { month: '2026-11', incomeIlsMinor: 1000, expenseIlsMinor: 300, netIlsMinor: 700 });
  const t = businessTotals(txs, '2026-11-25');
  assert.equal(t.incomeMonth, 1000);
  assert.equal(t.incomeYear, 1500);
  assert.equal(t.commissionsToReceive, 700);
  assert.equal(t.expensesMonth, 500);
  assert.equal(t.unpaidExpenses, 200);
  assert.equal(t.actualProfitYear, 1500 - 300);
});

test('סכום הצעת מחיר ללקוח', () => {
  const t = quoteTotals([{ qty: 20000, unitPrice4: parsePrice4('0.50') }], [{ amountMinor: 15000 }], 100000, 'USD');
  assert.deepEqual(t, { goodsMinor: 1_000_000, extrasMinor: 15000, commissionMinor: 100000, totalMinor: 1_115_000 });
});

test('ברירת מחדל: 5% מערך הסחורה כשלא הוגדרה שיטת עמלה', async () => {
  const { effectivePlan, DEFAULT_COMMISSION_PLAN } = await import('../js/core/commission.js');
  const { projectCommission: pc } = await import('../js/core/finance.js');
  assert.equal(effectivePlan(null), DEFAULT_COMMISSION_PLAN);
  const r = pc(effectivePlan(undefined), [{ id: 'a', qty: 1000 }], new Map([['a', { unitPrice4: 20000, currency: 'USD' }]]));
  assert.equal(r.goodsMinor, 200000); // $2,000
  assert.equal(r.totalMinor, 10000); // $100 = 5%
  const own = { method: 'percent', bps: 1000, base: 'goods' };
  assert.equal(effectivePlan(own), own);
});

test('מקדמה לספק: אחוז מערך ההצעה', async () => {
  const { depositMinor } = await import('../js/core/deposit.js');
  assert.equal(depositMinor(200000, 30), 60000);
  assert.equal(depositMinor(null, 30), null);
  assert.equal(depositMinor(200000, 0), null);
});
