/**
 * מנוע עמלות.
 *
 * תוכנית עמלה (commissionPlan) היא אחת מהצורות:
 *  { method: 'fixed',    amountMinor }                         סכום קבוע
 *  { method: 'percent',  bps, base: 'goods' | 'custom', baseMinor? }  אחוז (bps: 1000 = 10%)
 *  { method: 'per_unit', perUnit4 }                            סכום ליחידה (4 ספרות)
 *  { method: 'combined', parts: [plan, plan, ...] }            שילוב — סכום הרכיבים
 *  { method: 'custom',   amountMinor, note }                   מותאם אישית — סכום ידני + נימוק
 *
 * הקשר (ctx): { qty, unitPrice4, currency }
 * המטבע של העמלה הוא מטבע העסקה. המרה לשקלים נעשית ברשומה הכספית.
 */
import { divRound, goodsValueMinor, assertCurrency, assertQty, sumMinor, PRICE_SCALE } from './money.js';

export const COMMISSION_METHODS = Object.freeze({
  fixed: 'סכום קבוע',
  percent: 'אחוז מערך העסקה',
  per_unit: 'סכום ליחידה',
  combined: 'שילוב שיטות',
  custom: 'מותאם אישית',
});

/** שיטת העמלה כשלא הוגדרה אחרת לפרויקט: 5% מערך הסחורה */
export const DEFAULT_COMMISSION_PLAN = Object.freeze({ method: 'percent', bps: 500, base: 'goods' });
export const effectivePlan = (plan) => (plan && plan.method ? plan : DEFAULT_COMMISSION_PLAN);

export const PERCENT_BASES = Object.freeze({
  goods: 'ערך הסחורה',
  custom: 'בסיס מותאם',
});

/** "10" / "2.5" → bps (1000 / 250) */
export function percentToBps(percentText) {
  const s = String(percentText).trim();
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new Error('אחוז לא תקין (עד 2 ספרות אחרי הנקודה)');
  return Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
}

export function computeCommission(plan, ctx = {}) {
  if (!plan || !plan.method) throw new Error('לא הוגדרה שיטת עמלה');
  const currency = ctx.currency || 'USD';
  const digits = assertCurrency(currency).minorDigits;
  const label = COMMISSION_METHODS[plan.method];

  switch (plan.method) {
    case 'fixed': {
      requireInt(plan.amountMinor, 'סכום עמלה');
      return result([{ method: 'fixed', label, amountMinor: plan.amountMinor }]);
    }
    case 'custom': {
      requireInt(plan.amountMinor, 'סכום עמלה');
      if (!plan.note) throw new Error('עמלה מותאמת אישית דורשת נימוק');
      return result([{ method: 'custom', label, amountMinor: plan.amountMinor, note: plan.note }]);
    }
    case 'percent': {
      requireInt(plan.bps, 'אחוז עמלה');
      let baseMinor;
      if (plan.base === 'custom') {
        requireInt(plan.baseMinor, 'בסיס החישוב');
        baseMinor = plan.baseMinor;
      } else {
        assertQty(ctx.qty);
        requireInt(ctx.unitPrice4, 'מחיר ספק ליחידה');
        baseMinor = goodsValueMinor(ctx.qty, ctx.unitPrice4, currency);
      }
      const amountMinor = Number(divRound(BigInt(baseMinor) * BigInt(plan.bps), 10000n));
      return result([{ method: 'percent', label, amountMinor, baseMinor, bps: plan.bps, base: plan.base || 'goods' }]);
    }
    case 'per_unit': {
      assertQty(ctx.qty);
      requireInt(plan.perUnit4, 'עמלה ליחידה');
      const amountMinor = Number(divRound(BigInt(ctx.qty) * BigInt(plan.perUnit4), 10n ** BigInt(PRICE_SCALE - digits)));
      return result([{ method: 'per_unit', label, amountMinor, perUnit4: plan.perUnit4, qty: ctx.qty }]);
    }
    case 'combined': {
      if (!Array.isArray(plan.parts) || plan.parts.length === 0) throw new Error('שילוב שיטות דורש לפחות רכיב אחד');
      const parts = plan.parts.flatMap((p) => {
        if (p.method === 'combined') throw new Error('אין לקנן שילוב בתוך שילוב');
        return computeCommission(p, ctx).breakdown;
      });
      return result(parts);
    }
    default:
      throw new Error(`שיטת עמלה לא מוכרת: ${plan.method}`);
  }
}

function result(breakdown) {
  return { totalMinor: sumMinor(breakdown.map((b) => b.amountMinor)), breakdown };
}

function requireInt(v, name) {
  if (!Number.isSafeInteger(v) || v < 0) throw new Error(`${name}: חסר או לא תקין`);
}

/**
 * ארבעת מצבי העמלה מוצגים בנפרד, ואסור לערבב ביניהם.
 *  expected  — צפויה (מחושבת מהתוכנית)
 *  approved  — אושרה ע"י הלקוח
 *  invoiced  — חויבה (נשלחה דרישת תשלום / חשבונית)
 *  received  — התקבלה בפועל  ← רק זו נספרת כהכנסה בפועל
 */
export function commissionStatus({ expectedMinor = 0, approvedMinor = 0, invoicedMinor = 0, receivedMinor = 0 }) {
  return {
    expectedMinor,
    approvedMinor,
    invoicedMinor,
    receivedMinor,
    toInvoiceMinor: Math.max(0, approvedMinor - invoicedMinor),   // אושרה וטרם חויבה
    outstandingMinor: Math.max(0, invoicedMinor - receivedMinor), // חויבה וטרם התקבלה
    remainingMinor: Math.max(0, expectedMinor - receivedMinor),   // יתרה לעומת הצפוי
    overpaidMinor: Math.max(0, receivedMinor - invoicedMinor),    // התקבל יותר מהחיוב — לבדיקה
  };
}
