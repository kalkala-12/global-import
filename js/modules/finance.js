/**
 * כספים: תנועות (הכנסות / הוצאות) ומסך כספים.
 * כל תנועה שומרת מטבע מקורי + שער מוקפא + סכום בשקלים. כל הדוחות בשקלים, לפני מס.
 * רישום תנועה הוא תיעוד בלבד — המערכת לא מבצעת תשלומים.
 */
import { h, icon, fmtDate } from '../ui/dom.js';
import { pageHeader, setContent, statusBadge } from '../ui/components.js';
import { makeEntity, refLink } from '../ui/entity.js';
import { STATUSES, INCOME_CATEGORIES, EXPENSE_CATEGORIES, PAYMENT_METHODS } from '../data/schema.js';
import { CURRENCIES, formatMinor, formatPrice4, moneyRecord, sumMinor } from '../core/money.js';
import { monthlyCashflow, businessTotals } from '../core/finance.js';
import { localToday } from '../core/rules.js';
import { loadAllFinance } from './project-finance.js';

const CUR = Object.values(CURRENCIES).map((c) => ({ key: c.code, label: `${c.code} · ${c.label}` }));
const KINDS = [{ key: 'income', label: 'הכנסה' }, { key: 'expense', label: 'הוצאה' }];
const CATS = { income: INCOME_CATEGORIES, expense: EXPENSE_CATEGORIES };
const catLabel = (r) => CATS[r.kind]?.find((c) => c.key === r.category)?.label || '';
const ils = (v) => (v === null || v === undefined ? '—' : formatMinor(v, 'ILS'));

export const transactions = makeEntity({
  collection: 'financial_transactions',
  route: 'transactions',
  title: 'תנועות כספיות',
  countLabel: 'תנועות',
  singular: 'תנועה',
  newLabel: 'תנועה חדשה',
  createLabel: 'רישום',
  searchPlaceholder: 'תיאור, אסמכתא…',
  statusCollection: 'financial_transactions',
  headerLinks: [['#/finance', 'מסך כספים']],
  statusesFor: (r) => STATUSES[r.kind],
  dateField: 'txDate', dateLabel: 'תאריך עסקה', amountField: 'amountIlsMinor',
  extraRefs: ['customers'],
  mainLabel: (r) => r.description || catLabel(r) || (r.kind === 'income' ? 'הכנסה' : 'הוצאה'),
  mainSub: (r, refs) => [r.kind === 'income' ? 'הכנסה' : 'הוצאה', catLabel(r), refs.projects?.get(r.projectId)?.name].filter(Boolean).join(' · '),
  cardSub: (r, refs) => h('span', {}, ` · ${r.kind === 'income' ? 'הכנסה' : 'הוצאה'} · `, r.projectId ? refLink(refs, 'projects', r.projectId) : 'כללי', ' '),
  defaults: (q) => ({ kind: q.kind === 'expense' ? 'expense' : 'income', status: q.kind === 'expense' ? 'unpaid' : 'invoiced', currency: 'ILS', txDate: localToday(), category: q.kind === 'expense' ? 'general' : 'commission_percent' }),
  views: [
    { key: 'all', label: 'הכול', test: () => true },
    { key: 'income', label: 'הכנסות', test: (t) => t.kind === 'income' },
    { key: 'expense', label: 'הוצאות', test: (t) => t.kind === 'expense' },
    { key: 'open', label: 'פתוחות (לגבייה / לתשלום)', test: (t) => ['invoiced', 'unpaid'].includes(t.status) },
    { key: 'month', label: 'החודש', test: (t, today) => (t.txDate || '').startsWith(today.slice(0, 7)) },
  ],
  defaultView: 'all',
  defaultSort: 'date',
  sortOptions: [['date', 'תאריך'], ['amount', 'סכום'], ['updated', 'עודכן לאחרונה']],
  sorters: {
    date: (a, b) => ((a.txDate || '') < (b.txDate || '') ? 1 : -1),
    amount: (a, b) => (b.amountIlsMinor || 0) - (a.amountIlsMinor || 0),
  },
  columns: [
    { label: 'תאריך', value: (r) => fmtDate(r.txDate), mobile: false },
    { label: 'סכום', value: (r) => h('span', { class: r.kind === 'expense' ? 'neg' : 'pos' }, `${r.kind === 'expense' ? '−' : ''}${formatMinor(r.amountMinor, r.currency)}`) },
    { label: 'בשקלים', value: (r) => (r.currency === 'ILS' ? '' : ils(r.amountIlsMinor)), mobile: false },
  ],
  fields: [
    { name: 'kind', label: 'סוג', type: 'select', options: KINDS },
    { name: 'category', label: 'קטגוריה', type: 'select', optionsFrom: { field: 'kind', map: CATS } },
    { name: 'description', label: 'תיאור', full: true },
    { name: 'amountMinor', label: 'סכום', type: 'money', currencyField: 'currency', required: true },
    { name: 'currency', label: 'מטבע', type: 'select', options: CUR },
    { name: 'rate6', label: 'שער המרה לשקל', type: 'rate6', showIf: (v) => v.currency && v.currency !== 'ILS', hint: 'כמה ₪ ליחידת מטבע ביום העסקה. נשמר ברשומה ולא משתנה בעתיד.' },
    { name: 'status', label: 'סטטוס', type: 'select', optionsFrom: { field: 'kind', map: { income: STATUSES.income, expense: STATUSES.expense } } },
    { name: 'txDate', label: 'תאריך עסקה', type: 'date', required: true },
    { name: 'paidDate', label: 'תאריך תשלום / קבלה', type: 'date', showIf: (v) => ['received', 'paid'].includes(v.status) },
    { name: 'projectId', label: 'פרויקט', type: 'ref', ref: 'projects' },
    { name: 'productId', label: 'מוצר (להוצאה ישירה)', type: 'ref', ref: 'products' },
    { name: 'supplierId', label: 'ספק', type: 'ref', ref: 'suppliers' },
    { name: 'paymentMethod', label: 'אמצעי תשלום', type: 'select', options: PAYMENT_METHODS, allowEmpty: true },
    { name: 'reference', label: 'אסמכתא (מספר חשבונית / קבלה)', dir: 'ltr' },
    { name: 'notes', label: 'הערות', type: 'textarea', full: true },
  ],
  extraLabels: { amountIlsMinor: 'סכום בשקלים', customerId: 'לקוח' },
  validate: (d) => {
    const e = [];
    if (d.amountMinor !== null && d.amountMinor <= 0) e.push('הסכום חייב להיות חיובי');
    if (d.currency !== 'ILS' && !d.rate6) e.push('יש להזין שער המרה לשקל');
    if (['received', 'paid'].includes(d.status) && !d.paidDate) e.push('יש להזין תאריך תשלום / קבלה');
    return e;
  },
  beforeSave: async (data, ctx) => {
    Object.assign(data, moneyRecord(data.amountMinor, data.currency, data.rate6));
    if (!['received', 'paid'].includes(data.status)) data.paidDate = null;
    if (data.productId) {
      const p = await ctx.store.get('products', data.productId);
      if (p && data.projectId && p.projectId !== data.projectId) throw new Error('המוצר שנבחר אינו שייך לפרויקט');
      if (p && !data.projectId) data.projectId = p.projectId;
    }
    if (data.projectId) data.customerId = (await ctx.store.get('projects', data.projectId))?.customerId || null;
    return data;
  },
  onStatusPatch: (status, r) => (['received', 'paid'].includes(status) && !r.paidDate ? { paidDate: localToday() } : !['received', 'paid'].includes(status) ? { paidDate: null } : {}),
  cardTop: (r) => h('div', { class: 'stats stats-sm' },
    h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, formatMinor(r.amountMinor, r.currency)), h('div', { class: 'stat-label' }, 'סכום מקורי')),
    r.currency !== 'ILS' ? h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, ils(r.amountIlsMinor)), h('div', { class: 'stat-label' }, 'בשקלים (שער מוקפא)')) : null),
});

/* ---------- מסך כספים ---------- */
export async function renderFinance({ store, view }) {
  const { projects, products, txs, byProject } = await loadAllFinance(store);
  const today = localToday();
  const t = businessTotals(txs, today);
  const flow = monthlyCashflow(txs, today, 12);
  const pById = new Map(products.map((p) => [p.id, p]));

  const live = projects.filter((p) => !p.archivedAt && p.status !== 'cancelled');
  const rows = live.map((p) => ({ p, f: byProject.get(p.id).finance, c: byProject.get(p.id).commission }));
  const expectedProfit = sumMinor(rows.filter((r) => !['done'].includes(r.p.status)).map((r) => r.f.expectedProfitIlsMinor ?? 0));
  const missingRate = rows.filter((r) => r.f.expectedIlsMinor === null && r.p.commissionPlan).length;

  const stat = (label, v, note, tone) => h('div', { class: `stat ${tone || ''}` }, h('div', { class: 'stat-value' }, ils(v)), h('div', { class: 'stat-label' }, label), note ? h('div', { class: 'stat-sub' }, note) : null);
  const max = Math.max(1, ...flow.map((m) => Math.max(m.incomeIlsMinor, m.expenseIlsMinor)));
  const monthLabel = (m) => new Intl.DateTimeFormat('he-IL', { month: 'short' }).format(new Date(m + '-01T00:00:00'));

  const productRows = rows.flatMap((r) => r.f.products.map((x) => ({ ...x, project: r.p })))
    .filter((x) => x.commissionIlsMinor !== null)
    .sort((a, b) => (b.profitIlsMinor ?? 0) - (a.profitIlsMinor ?? 0)).slice(0, 15);

  setContent(view,
    pageHeader('כספים', {
      subtitle: 'כל הסכומים בשקלים, לפני מס. ערך הסחורה של הלקוח מול היצרן אינו נספר כהכנסה.',
      actions: [
        h('a', { class: 'btn btn-primary', href: '#/transactions/new?kind=income' }, icon('plus', 18), 'הכנסה'),
        h('a', { class: 'btn btn-ghost', href: '#/transactions/new?kind=expense' }, icon('plus', 18), 'הוצאה'),
        h('a', { class: 'btn btn-ghost', href: '#/transactions' }, 'כל התנועות'),
      ],
    }),
    h('div', { class: 'stats stats-4' },
      stat('הכנסות החודש', t.incomeMonth, 'התקבלו בפועל'),
      stat('הכנסות השנה', t.incomeYear, 'התקבלו בפועל'),
      stat('עמלות לגבייה', t.commissionsToReceive, 'חויבו וטרם התקבלו', t.commissionsToReceive ? 'stat-warn' : ''),
      stat('הוצאות החודש', t.expensesMonth),
      stat('תשלומים פתוחים', t.unpaidExpenses, 'הוצאות שטרם שולמו', t.unpaidExpenses ? 'stat-warn' : ''),
      stat('רווח בפועל השנה', t.actualProfitYear, 'התקבל פחות שולם'),
      stat('רווח צפוי (פרויקטים פתוחים)', expectedProfit, missingRate ? `${missingRate} פרויקטים בלי שער לתכנון` : 'עמלה צפויה פחות הוצאות'),
      stat('הוצאות השנה', t.expensesYear)),

    h('section', { class: 'card' },
      h('h2', {}, 'תזרים — 12 חודשים'),
      h('div', { class: 'flow' }, flow.map((m) => h('div', { class: 'flow-col', title: `${m.month}: הכנסות ${ils(m.incomeIlsMinor)} · הוצאות ${ils(m.expenseIlsMinor)}` },
        h('div', { class: 'flow-bars' },
          h('span', { class: 'bar in', style: `height:${Math.round((m.incomeIlsMinor / max) * 100)}%` }),
          h('span', { class: 'bar out', style: `height:${Math.round((m.expenseIlsMinor / max) * 100)}%` })),
        h('div', { class: 'flow-label' }, monthLabel(m.month))))),
      h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'sw in' }), 'הכנסות שהתקבלו'), h('span', {}, h('i', { class: 'sw out' }), 'הוצאות ששולמו')),
      h('details', {}, h('summary', { class: 'muted small' }, 'טבלת התזרים'),
        h('div', { class: 'scroll' }, h('table', { class: 'table' },
          h('thead', {}, h('tr', {}, ['חודש', 'הכנסות', 'הוצאות', 'נטו'].map((x) => h('th', { scope: 'col' }, x)))),
          h('tbody', {}, flow.slice().reverse().map((m) => h('tr', {}, h('td', {}, m.month), h('td', { class: 'num' }, ils(m.incomeIlsMinor)), h('td', { class: 'num' }, ils(m.expenseIlsMinor)), h('td', { class: 'num' }, ils(m.netIlsMinor))))))))),

    h('section', { class: 'card' },
      h('h2', {}, 'רווח לפי פרויקט'),
      rows.length ? h('div', { class: 'scroll' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['פרויקט', 'סטטוס', 'עמלה צפויה', 'אושרה', 'חויבה', 'התקבלה', 'לגבייה', 'הוצאות', 'רווח צפוי', 'רווח בפועל'].map((x) => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, rows.map(({ p, f, c }) => h('tr', {},
          h('td', {}, h('a', { class: 'link', href: `#/projects/${p.id}` }, p.name), c.error ? h('div', { class: 'stat-note' }, 'שגיאת מטבע') : null),
          h('td', {}, statusBadge('projects', p.status)),
          ...[f.expectedIlsMinor, f.approvedIlsMinor, f.invoicedIlsMinor, f.receivedIlsMinor, f.outstandingIlsMinor, f.expensesIlsMinor, f.expectedProfitIlsMinor, f.actualProfitIlsMinor]
            .map((v) => h('td', { class: 'num' }, ils(v)))))))) : h('p', { class: 'muted' }, 'אין פרויקטים.')),

    h('section', { class: 'card' },
      h('h2', {}, 'רווח לפי מוצר'),
      productRows.length ? h('div', { class: 'scroll' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['מוצר', 'פרויקט', 'כמות', 'עמלה', 'הוצאות', 'רווח', 'רווח ליחידה'].map((x) => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, productRows.map((x) => h('tr', {},
          h('td', {}, h('a', { class: 'link', href: `#/products/${x.productId}` }, pById.get(x.productId)?.nameHe || '—')),
          h('td', {}, x.project.name),
          h('td', { class: 'num' }, x.qty ? x.qty.toLocaleString('he-IL') : '—'),
          h('td', { class: 'num' }, ils(x.commissionIlsMinor)),
          h('td', { class: 'num' }, ils(x.expensesIlsMinor)),
          h('td', { class: 'num' }, ils(x.profitIlsMinor)),
          h('td', { class: 'num' }, x.profitPerUnit4 === null ? '—' : formatPrice4(x.profitPerUnit4, 'ILS')))))))
        : h('p', { class: 'muted' }, 'אין עדיין מוצרים עם עמלה מחושבת (צריך שיטת עמלה, הצעת ספק נבחרת ושער לתכנון).')),
    h('p', { class: 'muted small' }, 'הכנסות ותזרים לפי תאריך קבלה בפועל. הוצאות החודש לפי תאריך העסקה. המערכת אינה מחשבת מס — כל הרווחים לפני מס.'));
}
