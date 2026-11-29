/**
 * טעינת נתוני כספים של פרויקט וחישובם — משותף לכרטיס פרויקט, כרטיס מוצר, מסך כספים וכרטיס לקוח.
 * כאן גם עורך שיטת העמלה ורישום "עמלה אושרה".
 */
import { h } from '../ui/dom.js';
import { toast } from '../ui/components.js';
import { modalForm } from '../ui/entity.js';
import { projectCommission, projectFinance } from '../core/finance.js';
import { COMMISSION_METHODS, PERCENT_BASES, percentToBps, DEFAULT_COMMISSION_PLAN, effectivePlan } from '../core/commission.js';
import { CURRENCIES, parseMinor, scaledToString, formatMinor, formatPrice4 } from '../core/money.js';

const CUR = Object.values(CURRENCIES).map((c) => ({ key: c.code, label: c.code }));

/** טוען הכול פעם אחת ומחשב לכל הפרויקטים (יעיל למסך כספים) */
export async function loadAllFinance(store) {
  const [projects, products, quotes, txs] = await Promise.all([
    store.list('projects', { includeArchived: true }), store.list('products'), store.list('supplier_quotes'), store.list('financial_transactions'),
  ]);
  const byProject = new Map();
  for (const p of projects) byProject.set(p.id, computeFor(p, products, quotes, txs));
  return { projects, products, quotes, txs, byProject };
}

export async function loadProjectFinance(store, projectId) {
  const [project, products, quotes, txs] = await Promise.all([
    store.get('projects', projectId), store.list('products'), store.list('supplier_quotes'), store.list('financial_transactions'),
  ]);
  return project ? computeFor(project, products, quotes, txs) : null;
}

function computeFor(project, products, quotes, txs) {
  const myProducts = products.filter((p) => p.projectId === project.id);
  const selected = new Map();
  for (const q of quotes) if (q.status === 'selected' && myProducts.some((p) => p.id === q.productId)) selected.set(q.productId, q);
  const commission = projectCommission(effectivePlan(project.commissionPlan), myProducts, selected);
  const myTx = txs.filter((t) => t.projectId === project.id);
  const finance = projectFinance({
    commission, planRate6: project.planRate6 || null, approvedIlsMinor: project.commissionApprovedIlsMinor ?? null,
    txs: myTx, allocationMethod: project.allocationMethod || 'value',
  });
  return { project, products: myProducts, selected, commission, finance, txs: myTx };
}

/** תיאור קצר של שיטת העמלה */
export function describePlan(plan) {
  if (!plan || !plan.method) return `${describePlan(DEFAULT_COMMISSION_PLAN)} (ברירת מחדל)`;
  const cur = plan.currency || 'USD';
  const one = (p) => {
    switch (p.method) {
      case 'fixed': return `סכום קבוע ${formatMinor(p.amountMinor, cur)}`;
      case 'custom': return `מותאם: ${formatMinor(p.amountMinor, cur)} (${p.note})`;
      case 'percent': return `${scaledToString(p.bps, 2).replace(/\.00$/, '')}% מ${p.base === 'custom' ? `בסיס ${formatMinor(p.baseMinor, cur)}` : 'ערך הסחורה'}`;
      case 'per_unit': return `${formatPrice4(p.perUnit4, cur)} ליחידה`;
      default: return '';
    }
  };
  return plan.method === 'combined' ? plan.parts.map(one).join(' + ') : one(plan);
}

/** עורך שיטת עמלה */
export function editCommissionPlan(store, project, onDone) {
  const plan = project.commissionPlan || {};
  const parts = plan.method === 'combined' ? plan.parts : [plan];
  const part = (m) => parts.find((p) => p.method === m) || {};
  const cur = plan.currency || 'USD';
  const methodOpts = Object.entries(COMMISSION_METHODS).map(([key, label]) => ({ key, label }));
  const is = (...m) => (v) => m.includes(v.method);
  modalForm({
    title: 'שיטת עמלה לפרויקט',
    fields: [
      { name: 'method', label: 'שיטה', type: 'select', options: methodOpts },
      { name: 'currency', label: 'מטבע הסכומים', type: 'select', options: CUR, hint: 'צריך להיות זהה למטבע הצעות הספק' },
      { name: 'percent', label: 'אחוז עמלה', inputmode: 'decimal', dir: 'ltr', showIf: is('percent', 'combined'), hint: 'למשל 10 או 2.5' },
      { name: 'base', label: 'בסיס לאחוז', type: 'select', options: Object.entries(PERCENT_BASES).map(([key, label]) => ({ key, label })), showIf: is('percent', 'combined') },
      { name: 'baseAmount', label: 'בסיס מותאם (סכום)', inputmode: 'decimal', dir: 'ltr', showIf: (v) => is('percent', 'combined')(v) && v.base === 'custom' },
      { name: 'fixed', label: 'סכום קבוע', inputmode: 'decimal', dir: 'ltr', showIf: is('fixed', 'combined') },
      { name: 'perUnit', label: 'עמלה ליחידה', inputmode: 'decimal', dir: 'ltr', showIf: is('per_unit', 'combined'), hint: 'עד 4 ספרות אחרי הנקודה' },
      { name: 'customAmount', label: 'סכום מותאם', inputmode: 'decimal', dir: 'ltr', showIf: is('custom') },
      { name: 'note', label: 'נימוק', showIf: is('custom') },
    ],
    values: {
      method: plan.method || 'percent', currency: cur,
      percent: part('percent').bps !== undefined ? scaledToString(part('percent').bps, 2).replace(/\.00$/, '') : (plan.method ? '' : '5'),
      base: part('percent').base || 'goods',
      baseAmount: part('percent').baseMinor ? scaledToString(part('percent').baseMinor, 2) : '',
      fixed: part('fixed').amountMinor !== undefined ? scaledToString(part('fixed').amountMinor, 2) : '',
      perUnit: part('per_unit').perUnit4 !== undefined ? scaledToString(part('per_unit').perUnit4, 4) : '',
      customAmount: part('custom').amountMinor !== undefined ? scaledToString(part('custom').amountMinor, 2) : '',
      note: part('custom').note || '',
    },
    submitLabel: 'שמירה',
    onSave: async (d) => {
      const c = d.currency;
      const build = {
        fixed: () => (d.fixed ? { method: 'fixed', amountMinor: parseMinor(d.fixed, c) } : null),
        percent: () => (d.percent ? { method: 'percent', bps: percentToBps(d.percent), base: d.base, ...(d.base === 'custom' ? { baseMinor: parseMinor(d.baseAmount, c) } : {}) } : null),
        per_unit: () => (d.perUnit ? { method: 'per_unit', perUnit4: parseScaled4(d.perUnit) } : null),
      };
      let next;
      if (d.method === 'combined') {
        const ps = ['fixed', 'percent', 'per_unit'].map((k) => build[k]()).filter(Boolean);
        if (ps.length < 2) throw new Error('בשילוב שיטות יש למלא לפחות שני רכיבים');
        next = { method: 'combined', parts: ps };
      } else if (d.method === 'custom') {
        if (!d.customAmount || !d.note) throw new Error('עמלה מותאמת דורשת סכום ונימוק');
        next = { method: 'custom', amountMinor: parseMinor(d.customAmount, c), note: d.note };
      } else {
        next = build[d.method]();
        if (!next) throw new Error('יש למלא את ערך העמלה');
      }
      if (next.method === 'percent' && next.base === 'custom' && !next.baseMinor) throw new Error('יש להזין בסיס מותאם');
      next.currency = c;
      await store.update('projects', project.id, { commissionPlan: next });
      toast('שיטת העמלה נשמרה');
      onDone();
    },
  });
}

function parseScaled4(v) {
  const m = /^\s*(\d+)(?:\.(\d{1,4}))?\s*$/.exec(String(v));
  if (!m) throw new Error('עמלה ליחידה לא תקינה (עד 4 ספרות אחרי הנקודה)');
  return Number(m[1]) * 10000 + Number((m[2] || '').padEnd(4, '0'));
}

/** "הלקוח אישר את העמלה" — שומר את הסכום המאושר בשקלים (מוקפא) */
export function approveCommission(store, project, expectedIlsMinor, onDone) {
  modalForm({
    title: 'עמלה אושרה ע"י הלקוח',
    fields: [{ name: 'amount', label: 'סכום מאושר (₪, לפני מס)', required: true, inputmode: 'decimal', dir: 'ltr', hint: 'ברירת מחדל: העמלה הצפויה לפי שער התכנון' }],
    values: { amount: expectedIlsMinor !== null && expectedIlsMinor !== undefined ? scaledToString(expectedIlsMinor, 2) : '' },
    submitLabel: 'רישום אישור',
    onSave: async (d) => {
      await store.update('projects', project.id, { commissionApprovedIlsMinor: parseMinor(d.amount, 'ILS'), commissionApprovedAt: new Date().toISOString() });
      toast('העמלה המאושרת נרשמה');
      onDone();
    },
  });
}

/** כרטיסיית מצבי עמלה — ארבעה מצבים נפרדים */
export function commissionStates(f) {
  const cell = (label, v, note) => h('div', { class: 'fin-cell' }, h('div', { class: 'fin-label' }, label),
    h('div', { class: 'fin-value' }, v === null || v === undefined ? '—' : formatMinor(v, 'ILS')), note ? h('div', { class: 'fin-note' }, note) : null);
  return h('div', { class: 'fin-grid' },
    cell('עמלה צפויה', f.expectedIlsMinor, f.expectedIlsMinor === null ? 'חסר שער לתכנון או הצעה' : null),
    cell('עמלה שאושרה', f.approvedIlsMinor),
    cell('עמלה שחויבה', f.invoicedIlsMinor),
    cell('עמלה שהתקבלה', f.receivedIlsMinor, 'רק זו נספרת כהכנסה'),
    cell('יתרה לגבייה', f.outstandingIlsMinor, 'חויבה וטרם התקבלה'),
    cell('הוצאות', f.expensesIlsMinor, f.unpaidExpensesIlsMinor ? `${formatMinor(f.unpaidExpensesIlsMinor, 'ILS')} טרם שולמו` : null),
    cell('רווח צפוי', f.expectedProfitIlsMinor, 'לפני מס'),
    cell('רווח בפועל', f.actualProfitIlsMinor, 'לפני מס · התקבל פחות שולם'));
}
