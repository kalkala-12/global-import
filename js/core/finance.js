/**
 * כספי פרויקט — פונקציות טהורות, נבדקות ב-tests/finance-project.test.js
 *
 * עקרונות:
 *  - ערך הסחורה הוא של הלקוח מול היצרן, ולעולם אינו הכנסה שלי. הכנסה שלי = עמלה (ושירותים).
 *  - כל הדיווח בשקלים. כל תנועה שומרת מטבע מקורי + שער מוקפא + סכום בשקלים.
 *  - ארבעה מצבי עמלה נפרדים: צפויה / אושרה / חויבה / התקבלה.
 *  - רווח בפועל = עמלות שהתקבלו − הוצאות ששולמו. רווח צפוי = עמלה צפויה − כל ההוצאות.
 *  - כל הסכומים "לפני מס".
 */
import { computeCommission, commissionStatus } from './commission.js';
import { goodsValueMinor, convertMinor, sumMinor } from './money.js';
import { allocateByWeights, allocateExpense, perUnit4 } from './profit.js';

const flatten = (plan) => (plan?.method === 'combined' ? plan.parts : plan ? [plan] : []);

/**
 * עמלה צפויה לפרויקט, מפורקת לפי מוצר.
 * products: [{ id, qty }]
 * selected: Map(productId → { unitPrice4, currency, qty? })  — הצעת הספק שנבחרה ידנית לכל מוצר
 */
export function projectCommission(plan, products, selected) {
  const warnings = [];
  const quotes = products.map((p) => selected.get(p.id)).filter(Boolean);
  const currencies = [...new Set(quotes.map((q) => q.currency))];
  if (currencies.length > 1) {
    return { error: `ההצעות הנבחרות במטבעות שונים (${currencies.join(', ')}). יש לבחור הצעות באותו מטבע כדי לחשב עמלה.`, rows: [], totalMinor: 0, goodsMinor: 0 };
  }
  const amountParts = flatten(plan).some((p) => ['fixed', 'custom'].includes(p.method) || (p.method === 'percent' && p.base === 'custom') || p.method === 'per_unit');
  if (plan?.currency && currencies[0] && plan.currency !== currencies[0] && amountParts) {
    return { error: `סכומי העמלה הוגדרו ב-${plan.currency} אבל הצעות הספק הנבחרות ב-${currencies[0]}. יש להגדיר את העמלה באותו מטבע.`, rows: [], totalMinor: 0, goodsMinor: 0 };
  }
  const currency = currencies[0] || plan?.currency || 'USD';

  const rows = products.map((p) => {
    const q = selected.get(p.id);
    const qty = q?.qty ?? p.qty ?? 0;
    const goodsMinor = q ? goodsValueMinor(qty, q.unitPrice4, currency) : null;
    return { productId: p.id, qty, unitPrice4: q?.unitPrice4 ?? null, goodsMinor, commissionMinor: 0, parts: [] };
  });
  const missing = rows.filter((r) => r.goodsMinor === null).length;
  if (!plan) return { currency, rows, goodsMinor: sumMinor(rows.map((r) => r.goodsMinor)), totalMinor: 0, unallocatedMinor: 0, warnings: ['לא הוגדרה שיטת עמלה'], missing };

  // משקלות לחלוקת רכיבים קבועים: לפי ערך סחורה; אם אין מחירים — לפי כמות
  const goodsWeights = rows.map((r) => r.goodsMinor ?? 0);
  const weights = goodsWeights.some((w) => w > 0) ? goodsWeights : rows.map((r) => r.qty || 0);
  let unallocatedMinor = 0;

  for (const part of flatten(plan)) {
    if ((part.method === 'percent' && part.base !== 'custom')) {
      if (missing) warnings.push(`ל-${missing} מוצרים אין הצעת ספק נבחרת — העמלה באחוזים לא כוללת אותם`);
      rows.forEach((r) => {
        if (r.goodsMinor === null) return;
        const c = computeCommission(part, { qty: r.qty, unitPrice4: r.unitPrice4, currency }).totalMinor;
        r.commissionMinor += c; r.parts.push({ method: part.method, amountMinor: c });
      });
    } else if (part.method === 'per_unit') {
      rows.forEach((r) => {
        const c = computeCommission(part, { qty: r.qty || 0, currency }).totalMinor;
        r.commissionMinor += c; r.parts.push({ method: part.method, amountMinor: c });
      });
    } else {
      // סכום קבוע / מותאם / אחוז מבסיס מותאם — מחושב כסכום כולל ומחולק בין המוצרים
      const total = computeCommission(part, { currency }).totalMinor;
      if (!weights.some((w) => w > 0)) { unallocatedMinor += total; continue; }
      const shares = allocateByWeights(total, weights);
      rows.forEach((r, i) => { r.commissionMinor += shares[i]; r.parts.push({ method: part.method, amountMinor: shares[i] }); });
    }
  }
  return {
    currency, rows, missing, warnings: [...new Set(warnings)],
    goodsMinor: sumMinor(rows.map((r) => r.goodsMinor)),
    totalMinor: sumMinor(rows.map((r) => r.commissionMinor)) + unallocatedMinor,
    unallocatedMinor,
  };
}

const active = (t) => t.status !== 'cancelled' && !t.archivedAt;
export const isIncome = (t) => t.kind === 'income';
export const isExpense = (t) => t.kind === 'expense';
export const isReceived = (t) => isIncome(t) && t.status === 'received';
export const isPaid = (t) => isExpense(t) && t.status === 'paid';

/**
 * תמונת מצב כספית לפרויקט, בשקלים.
 * commission: תוצאת projectCommission · planRate6: שער לתכנון (אם המטבע אינו שקל)
 * approvedIlsMinor: עמלה שאושרה ע"י הלקוח (נשמרת בפרויקט ברגע האישור)
 * txs: תנועות כספיות של הפרויקט · allocationMethod: 'value' | 'quantity'
 */
export function projectFinance({ commission, planRate6, approvedIlsMinor = null, txs = [], allocationMethod = 'value' }) {
  const t = txs.filter(active);
  const cur = commission?.currency || 'ILS';
  let expectedIls = null;
  if (commission && !commission.error) {
    if (cur === 'ILS') expectedIls = commission.totalMinor;
    else if (planRate6) expectedIls = convertMinor(commission.totalMinor, planRate6, cur, 'ILS');
  }
  const invoicedIls = sumMinor(t.filter(isIncome).map((x) => x.amountIlsMinor));
  const receivedIls = sumMinor(t.filter(isReceived).map((x) => x.amountIlsMinor));
  const expensesIls = sumMinor(t.filter(isExpense).map((x) => x.amountIlsMinor));
  const paidIls = sumMinor(t.filter(isPaid).map((x) => x.amountIlsMinor));

  const status = commissionStatus({
    expectedMinor: expectedIls ?? 0, approvedMinor: approvedIlsMinor ?? 0, invoicedMinor: invoicedIls, receivedMinor: receivedIls,
  });

  // רווח לפי מוצר: חלוקת העמלה הצפויה (בשקלים) לפי חלקו של כל מוצר בעמלה, והוצאות ישירות + משותפות
  let products = [];
  const rows = commission?.rows || [];
  if (rows.length) {
    const commWeights = rows.map((r) => Math.max(0, r.commissionMinor));
    const commIls = expectedIls !== null && commWeights.some((w) => w > 0)
      ? allocateByWeights(expectedIls - (commission.unallocatedMinor && cur !== 'ILS' ? convertMinor(commission.unallocatedMinor, planRate6, cur, 'ILS') : commission.unallocatedMinor || 0), commWeights)
      : rows.map(() => null);
    const direct = new Map(rows.map((r) => [r.productId, 0]));
    let shared = 0;
    for (const x of t.filter(isExpense)) {
      if (x.productId && direct.has(x.productId)) direct.set(x.productId, direct.get(x.productId) + x.amountIlsMinor);
      else shared += x.amountIlsMinor;
    }
    let sharedShares = rows.map(() => 0);
    if (shared) {
      const items = rows.map((r) => ({ id: r.productId, qty: r.qty || 0, valueMinor: r.goodsMinor || 0 }));
      const method = allocationMethod === 'quantity' || !items.some((i) => i.valueMinor > 0) ? 'quantity' : 'value';
      if (items.some((i) => (method === 'quantity' ? i.qty : i.valueMinor) > 0)) sharedShares = allocateExpense(shared, items, method).map((s) => s.amountMinor);
    }
    products = rows.map((r, i) => {
      const expenses = direct.get(r.productId) + sharedShares[i];
      const comm = commIls[i];
      return {
        productId: r.productId, qty: r.qty, goodsMinor: r.goodsMinor, commissionMinor: r.commissionMinor,
        commissionIlsMinor: comm, expensesIlsMinor: expenses,
        profitIlsMinor: comm === null ? null : comm - expenses,
        commissionPerUnit4: comm === null ? null : perUnit4(comm, r.qty, 'ILS'),
        expensesPerUnit4: perUnit4(expenses, r.qty, 'ILS'),
        profitPerUnit4: comm === null ? null : perUnit4(comm - expenses, r.qty, 'ILS'),
      };
    });
  }

  return {
    expectedIlsMinor: expectedIls,
    approvedIlsMinor,
    invoicedIlsMinor: invoicedIls,
    receivedIlsMinor: receivedIls,
    toInvoiceIlsMinor: status.toInvoiceMinor,
    outstandingIlsMinor: status.outstandingMinor,
    expensesIlsMinor: expensesIls,
    paidExpensesIlsMinor: paidIls,
    unpaidExpensesIlsMinor: expensesIls - paidIls,
    actualProfitIlsMinor: receivedIls - paidIls,
    expectedProfitIlsMinor: expectedIls === null ? null : expectedIls - expensesIls,
    products,
  };
}

/**
 * תזרים חודשי (בסיס מזומן): הכנסות שהתקבלו והוצאות ששולמו, לפי תאריך התשלום.
 * months: מספר חודשים אחורה כולל הנוכחי
 */
export function monthlyCashflow(txs, today, months = 12) {
  const out = [];
  const [y, m] = today.slice(0, 7).split('-').map(Number);
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push({ month: d.toISOString().slice(0, 7), incomeIlsMinor: 0, expenseIlsMinor: 0 });
  }
  const idx = new Map(out.map((r, i) => [r.month, i]));
  for (const x of txs.filter(active)) {
    if (!(isReceived(x) || isPaid(x))) continue;
    const k = (x.paidDate || '').slice(0, 7);
    if (!idx.has(k)) continue;
    const row = out[idx.get(k)];
    if (isIncome(x)) row.incomeIlsMinor += x.amountIlsMinor; else row.expenseIlsMinor += x.amountIlsMinor;
  }
  return out.map((r) => ({ ...r, netIlsMinor: r.incomeIlsMinor - r.expenseIlsMinor }));
}

/** סיכומי עסק לתקופה (בשקלים) */
export function businessTotals(txs, today) {
  const t = txs.filter(active);
  const month = today.slice(0, 7);
  const year = today.slice(0, 4);
  const sum = (f) => sumMinor(t.filter(f).map((x) => x.amountIlsMinor));
  return {
    incomeMonth: sum((x) => isReceived(x) && (x.paidDate || '').startsWith(month)),
    incomeYear: sum((x) => isReceived(x) && (x.paidDate || '').startsWith(year)),
    expensesMonth: sum((x) => isExpense(x) && (x.txDate || '').startsWith(month)),
    expensesYear: sum((x) => isExpense(x) && (x.txDate || '').startsWith(year)),
    commissionsToReceive: sum((x) => isIncome(x) && x.status !== 'received'),
    unpaidExpenses: sum((x) => isExpense(x) && x.status !== 'paid'),
    actualProfitYear: sum((x) => isReceived(x) && (x.paidDate || '').startsWith(year)) - sum((x) => isPaid(x) && (x.paidDate || '').startsWith(year)),
  };
}

/** סכום שורות הצעת מחיר ללקוח (במטבע ההצעה) */
export function quoteTotals(lines = [], extras = [], commissionMinor = 0, currency = 'USD') {
  const goods = sumMinor(lines.map((l) => (l.qty && l.unitPrice4 !== null && l.unitPrice4 !== undefined ? goodsValueMinor(l.qty, l.unitPrice4, currency) : 0)));
  const extrasMinor = sumMinor(extras.map((e) => e.amountMinor || 0));
  return { goodsMinor: goods, extrasMinor, commissionMinor, totalMinor: goods + extrasMinor + commissionMinor };
}
