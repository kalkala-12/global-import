/**
 * רווחיות לפי מוצר ויחידה, וחלוקת הוצאות משותפות.
 *
 * רווח ליחידה = עמלה ליחידה − הוצאות מיוחסות ליחידה
 * רווח כולל   = עמלה כוללת − הוצאות מיוחסות ± התאמות
 * (החישוב נעשה על סכומים כוללים, ולכן אין שגיאת עיגול מצטברת. ערכי "ליחידה" מוצגים בדיוק של 4 ספרות.)
 */
import { divRound, sumMinor, PRICE_SCALE, assertCurrency } from './money.js';

export const ALLOCATION_METHODS = Object.freeze({
  quantity: 'לפי כמות',
  value: 'לפי ערך',
  manual: 'חלוקה ידנית',
});

/**
 * מחלק סכום שלם לפי משקלות בשיטת "השארית הגדולה".
 * מבטיח שסכום החלקים שווה בדיוק לסכום המקורי.
 */
export function allocateByWeights(totalMinor, weights) {
  if (!Number.isSafeInteger(totalMinor)) throw new Error('סכום לחלוקה לא תקין');
  if (!weights.length) throw new Error('אין פריטים לחלוקה');
  const w = weights.map((x) => {
    if (!Number.isSafeInteger(x) || x < 0) throw new Error('משקל חלוקה לא תקין');
    return BigInt(x);
  });
  const sumW = w.reduce((a, b) => a + b, 0n);
  if (sumW === 0n) throw new Error('סכום המשקלות הוא אפס — אי אפשר לחלק');

  const total = BigInt(totalMinor);
  const sign = total < 0n ? -1n : 1n;
  const abs = total * sign;
  const base = w.map((wi) => (abs * wi) / sumW);
  const rems = w.map((wi, i) => ({ i, r: (abs * wi) % sumW }));
  let left = abs - base.reduce((a, b) => a + b, 0n);
  rems.sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : a.i - b.i));
  for (let k = 0; left > 0n; k++, left--) base[rems[k].i] += 1n;
  return base.map((b) => Number(b * sign));
}

/** חלוקת הוצאה משותפת לפי שיטה. items: [{ id, qty, valueMinor, manualMinor }] */
export function allocateExpense(totalMinor, items, method) {
  let shares;
  if (method === 'quantity') shares = allocateByWeights(totalMinor, items.map((i) => i.qty));
  else if (method === 'value') shares = allocateByWeights(totalMinor, items.map((i) => i.valueMinor));
  else if (method === 'manual') {
    shares = items.map((i) => i.manualMinor ?? 0);
    const s = sumMinor(shares);
    if (s !== totalMinor) throw new Error(`החלוקה הידנית (${s}) אינה שווה לסכום ההוצאה (${totalMinor})`);
  } else throw new Error(`שיטת חלוקה לא מוכרת: ${method}`);
  return items.map((item, idx) => ({ id: item.id, amountMinor: shares[idx] }));
}

/** ערך כולל (מינור) ← ערך ליחידה בדיוק 4 ספרות */
export function perUnit4(totalMinor, qty, currency = 'USD') {
  if (!qty) return null;
  const digits = assertCurrency(currency).minorDigits;
  return Number(divRound(BigInt(totalMinor) * 10n ** BigInt(PRICE_SCALE - digits), BigInt(qty)));
}

export function productProfit({ qty, commissionMinor, expensesMinor = 0, adjustmentsMinor = 0, currency = 'USD' }) {
  const profitMinor = commissionMinor - expensesMinor + adjustmentsMinor;
  return {
    qty,
    commissionMinor,
    expensesMinor,
    adjustmentsMinor,
    profitMinor,
    commissionPerUnit4: perUnit4(commissionMinor, qty, currency),
    expensesPerUnit4: perUnit4(expensesMinor, qty, currency),
    profitPerUnit4: perUnit4(commissionMinor - expensesMinor, qty, currency),
  };
}
