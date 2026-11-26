/**
 * הצעות מחיר ללקוחות: נבנות מהפרויקט (מוצרים + הצעות ספק נבחרות + עמלה), נערכות, ומודפסות / נשמרות כ-PDF בעברית.
 * "נשלחה" ו"נפתחה" מסומנים ידנית — המערכת לא שולחת הודעות.
 */
import { h, icon, fmtDate, todayIso } from '../ui/dom.js';
import { toast, confirmDialog, setContent, emptyState } from '../ui/components.js';
import { makeEntity, section, refLink } from '../ui/entity.js';
import { editLines } from '../ui/lines.js';
import { CURRENCIES, formatMinor, formatPrice4, goodsValueMinor } from '../core/money.js';
import { quoteTotals } from '../core/finance.js';
import { loadProjectFinance, approveCommission } from './project-finance.js';

const CUR = Object.values(CURRENCIES).map((c) => ({ key: c.code, label: c.code }));
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

/** סה"כ להצעה: העמלה נכללת רק אם היא מוצגת בהצעה */
export function grandTotal(r) {
  const t = quoteTotals(r.lines, r.extras, r.commissionMinor || 0, r.currency);
  return r.showCommission ? t.totalMinor : t.goodsMinor + t.extrasMinor;
}

/** יצירת טיוטת הצעה מתוך פרויקט */
export async function createQuoteFromProject(store, projectId) {
  const pf = await loadProjectFinance(store, projectId);
  if (pf.commission.error) throw new Error(pf.commission.error);
  const currency = pf.commission.currency;
  const lines = pf.products.map((p) => {
    const q = pf.selected.get(p.id);
    return { productId: p.id, description: p.nameHe, qty: q?.qty ?? p.qty ?? null, unitPrice4: q?.unitPrice4 ?? null };
  });
  return store.create('customer_quotes', {
    projectId, customerId: pf.project.customerId, title: pf.project.name, status: 'draft', issuedAt: todayIso(), validUntil: addDays(14),
    currency, lines, extras: [], commissionMinor: pf.commission.totalMinor, showCommission: true,
    paymentTerms: '', deliveryEstimate: '', notes: '',
  });
}

export const quotes = makeEntity({
  collection: 'customer_quotes',
  route: 'quotes',
  title: 'הצעות מחיר ללקוחות',
  countLabel: 'הצעות',
  singular: 'הצעת מחיר',
  newLabel: 'הצעת מחיר חדשה',
  createLabel: 'יצירת טיוטה',
  searchPlaceholder: 'מספר הצעה, כותרת…',
  statusCollection: 'customer_quotes',
  headerLinks: [['#/supplier-quotes', 'הצעות מספקים']],
  extraRefs: ['customers'],
  mainLabel: (r) => `${r.number}${r.title ? ` · ${r.title}` : ''}`,
  mainSub: (r, refs) => refs.customers?.get(r.customerId)?.name || '',
  cardSub: (r, refs) => h('span', {}, ' · ', refLink(refs, 'customers', r.customerId), ' · ', refLink(refs, 'projects', r.projectId), ' '),
  defaults: () => ({ status: 'draft', currency: 'USD', issuedAt: todayIso(), validUntil: addDays(14), showCommission: true }),
  views: [
    { key: 'open', label: 'פתוחות', test: (q) => ['draft', 'sent', 'opened'].includes(q.status) },
    { key: 'sent', label: 'ממתינות לתשובה', test: (q) => ['sent', 'opened'].includes(q.status) },
    { key: 'all', label: 'הכול', test: () => true },
  ],
  defaultView: 'open',
  dateField: 'issuedAt', dateLabel: 'תאריך הצעה',
  columns: [
    { label: 'סה"כ', value: (r) => formatMinor(grandTotal(r), r.currency) },
    { label: 'תוקף', value: (r) => fmtDate(r.validUntil), mobile: false },
  ],
  fields: [
    { name: 'title', label: 'כותרת', full: true },
    { name: 'projectId', label: 'פרויקט', type: 'ref', ref: 'projects', required: true },
    { name: 'status', label: 'סטטוס', type: 'status', statusCollection: 'customer_quotes' },
    { name: 'currency', label: 'מטבע', type: 'select', options: CUR },
    { name: 'issuedAt', label: 'תאריך', type: 'date' },
    { name: 'validUntil', label: 'בתוקף עד', type: 'date' },
    { name: 'commissionMinor', label: 'עמלה', type: 'money', currencyField: 'currency' },
    { name: 'showCommission', label: 'להציג את העמלה כשורה נפרדת בהצעה', type: 'checkbox', full: true },
    { name: 'paymentTerms', label: 'תנאי תשלום', full: true },
    { name: 'deliveryEstimate', label: 'זמן אספקה משוער' },
    { name: 'notes', label: 'הערות להצעה', type: 'textarea', full: true },
  ],
  detailFields: ['issuedAt', 'validUntil', 'currency', 'paymentTerms', 'deliveryEstimate'],
  extraLabels: { lines: 'פריטים', extras: 'עלויות נלוות', sentAt: 'תאריך שליחה', customerId: 'לקוח' },
  beforeSave: async (data, ctx) => {
    const p = await ctx.store.get('projects', data.projectId);
    data.customerId = p?.customerId || null;
    return data;
  },
  onStatusPatch: (status, r) => (status === 'sent' && !r.sentAt ? { sentAt: new Date().toISOString() } : {}),
  afterStatus: async (q, ctx) => {
    if (q.status !== 'accepted') return;
    const pf = await loadProjectFinance(ctx.store, q.projectId);
    if (!pf) return;
    const ok = await confirmDialog({ title: 'הלקוח אישר את ההצעה', text: 'לעדכן את הפרויקט לסטטוס "אושר" ולרשום את העמלה כמאושרת? (אפשר לשנות את הסכום בשלב הבא)', confirmLabel: 'כן, לעדכן' });
    if (!ok) return;
    if (!['approved', 'ordering', 'sampling', 'pre_production', 'production', 'qc', 'ready_to_ship', 'shipping', 'arrived', 'delivered', 'financial_close', 'done'].includes(pf.project.status)) {
      await ctx.store.update('projects', pf.project.id, { status: 'approved' });
    }
    approveCommission(ctx.store, pf.project, pf.finance.expectedIlsMinor, () => ctx.refreshView());
  },
  cardActions: (r, ctx, rerender) => [
    h('a', { class: 'btn btn-primary', href: `#/quotes/${r.id}/print` }, icon('file', 18), 'תצוגה / PDF'),
    h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => {
      const pf = await loadProjectFinance(ctx.store, r.projectId);
      editLines({
        title: 'עריכת שורות ההצעה', lines: r.lines || [], extras: r.extras || [], currency: r.currency,
        products: (pf?.products || []).map((p) => ({ id: p.id, label: p.nameHe })),
        onSave: async (lines, extras) => { await ctx.store.update('customer_quotes', r.id, { lines, extras }); toast('השורות נשמרו'); rerender(); },
      });
    } }, icon('edit', 18), 'שורות'),
  ],
  cardSections: async (r) => [section('תוכן ההצעה', quoteTable(r))],
});

function quoteTable(r) {
  const t = quoteTotals(r.lines, r.extras, r.commissionMinor || 0, r.currency);
  const rows = (r.lines || []).map((l) => h('tr', {},
    h('td', {}, l.description),
    h('td', { class: 'num' }, l.qty ? l.qty.toLocaleString('he-IL') : '—'),
    h('td', { class: 'num' }, l.unitPrice4 !== null && l.unitPrice4 !== undefined ? formatPrice4(l.unitPrice4, r.currency) : '—'),
    h('td', { class: 'num' }, l.qty && l.unitPrice4 !== null && l.unitPrice4 !== undefined ? formatMinor(goodsValueMinor(l.qty, l.unitPrice4, r.currency), r.currency) : '—')));
  const sum = (label, v, strong) => h('tr', { class: strong ? 'total' : '' }, h('td', { colspan: 3 }, label), h('td', { class: 'num' }, formatMinor(v, r.currency)));
  return h('div', { class: 'scroll' }, h('table', { class: 'table quote-table' },
    h('thead', {}, h('tr', {}, ['פריט', 'כמות', 'מחיר ליחידה', 'סה"כ'].map((x) => h('th', { scope: 'col' }, x)))),
    h('tbody', {}, rows.length ? rows : h('tr', {}, h('td', { colspan: 4, class: 'muted' }, 'אין שורות. לחץ "שורות" כדי להוסיף.'))),
    h('tfoot', {},
      sum('ערך הסחורה', t.goodsMinor),
      ...(r.extras || []).map((e) => sum(e.description, e.amountMinor)),
      r.showCommission ? sum('עמלת תיווך', t.commissionMinor) : null,
      sum('סה"כ משוער', r.showCommission ? t.totalMinor : t.goodsMinor + t.extrasMinor, true))));
}

/** תצוגת הדפסה — A4, עברית, נקייה. שמירה כ-PDF דרך חלון ההדפסה של הדפדפן. */
export async function renderPrint(ctx, id) {
  const { store, view } = ctx;
  const q = await store.get('customer_quotes', id);
  if (!q) return setContent(view, emptyState('ההצעה לא נמצאה'));
  const [customer, project] = await Promise.all([store.get('customers', q.customerId), store.get('projects', q.projectId)]);
  const settings = (await store.list('settings')).find((s) => s.key === 'business') || {};
  const t = quoteTotals(q.lines, q.extras, q.commissionMinor || 0, q.currency);
  const sumRow = (label, v, cls = '') => h('tr', { class: cls }, h('td', { colspan: 3 }, label), h('td', { class: 'num' }, formatMinor(v, q.currency)));

  document.body.classList.add('is-print-view');
  const cleanup = () => { document.body.classList.remove('is-print-view'); window.removeEventListener('hashchange', cleanup); };
  window.addEventListener('hashchange', cleanup);

  setContent(view,
    h('div', { class: 'print-bar no-print' },
      h('a', { class: 'btn btn-ghost', href: `#/quotes/${id}` }, 'חזרה'),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { try { window.print(); } catch { toast('ההדפסה לא זמינה בתצוגה הזו', 'danger'); } } }, 'הדפסה / שמירה כ-PDF'),
      h('span', { class: 'muted small' }, 'באייפון: הדפסה ← צביטה בתצוגה המקדימה ← שיתוף ← שמירה בקבצים.')),
    h('article', { class: 'paper' },
      h('header', { class: 'paper-head' },
        h('div', {}, h('div', { class: 'paper-brand' }, settings.businessName || 'הצעת מחיר'),
          settings.businessDetails ? h('div', { class: 'muted pre' }, settings.businessDetails) : null),
        h('div', { class: 'paper-meta' },
          h('div', {}, h('strong', {}, 'הצעת מחיר '), q.number),
          h('div', {}, 'תאריך: ', fmtDate(q.issuedAt)),
          h('div', {}, 'בתוקף עד: ', fmtDate(q.validUntil)))),
      h('section', { class: 'paper-to' },
        h('div', { class: 'muted' }, 'לכבוד'),
        h('div', { class: 'paper-strong' }, customer?.name || ''),
        customer?.businessName ? h('div', {}, customer.businessName) : null,
        h('div', { class: 'muted' }, [customer?.phone, customer?.email].filter(Boolean).join(' · '))),
      h('h1', { class: 'paper-title' }, q.title || project?.name || ''),
      h('table', { class: 'table paper-table' },
        h('thead', {}, h('tr', {}, ['פריט', 'כמות', 'מחיר ליחידה', 'סה"כ'].map((x) => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, (q.lines || []).map((l) => h('tr', {},
          h('td', {}, l.description),
          h('td', { class: 'num' }, l.qty ? l.qty.toLocaleString('he-IL') : '—'),
          h('td', { class: 'num' }, l.unitPrice4 !== null && l.unitPrice4 !== undefined ? formatPrice4(l.unitPrice4, q.currency) : '—'),
          h('td', { class: 'num' }, l.qty && l.unitPrice4 !== null && l.unitPrice4 !== undefined ? formatMinor(goodsValueMinor(l.qty, l.unitPrice4, q.currency), q.currency) : '—')))),
        h('tfoot', {},
          sumRow('ערך הסחורה (לתשלום ישירות ליצרן)', t.goodsMinor),
          ...(q.extras || []).map((e) => sumRow(e.description, e.amountMinor)),
          q.showCommission ? sumRow('עמלת תיווך', t.commissionMinor) : null,
          sumRow('סה"כ משוער', q.showCommission ? t.totalMinor : t.goodsMinor + t.extrasMinor, 'total'))),
      h('section', { class: 'paper-terms' },
        q.paymentTerms ? h('p', {}, h('strong', {}, 'תנאי תשלום: '), q.paymentTerms) : null,
        q.deliveryEstimate ? h('p', {}, h('strong', {}, 'זמן אספקה משוער: '), q.deliveryEstimate) : null,
        q.notes ? h('p', { class: 'pre' }, q.notes) : null,
        h('p', { class: 'muted small' }, `הסכומים ב-${q.currency}. ההצעה בתוקף עד ${fmtDate(q.validUntil)}.`))));
}

