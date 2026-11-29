/**
 * הצעות מחיר מספקים.
 *  - הצעה לא נדרסת: "גרסה חדשה" יוצרת הצעה חדשה ומסמנת את הקודמת "הוחלפה".
 *  - בחירת ספק נעשית רק בלחיצה מפורשת. המערכת מסמנת את ההצעה הזולה ביותר, אבל לא בוחרת.
 */
import { h, icon, fmtDate } from '../ui/dom.js';
import { statusBadge, toast, confirmDialog } from '../ui/components.js';
import { makeEntity, section, side, refLink, REF_LABEL } from '../ui/entity.js';
import { STATUSES, INCOTERMS } from '../data/schema.js';
import { CURRENCIES, formatMinor, formatPrice4, goodsValueMinor } from '../core/money.js';
import { ratingAverage, localToday } from '../core/rules.js';
import { depositMinor } from '../core/deposit.js';

const CUR = Object.values(CURRENCIES).map((c) => ({ key: c.code, label: c.code }));
export const depositText = (totalMinor, pct, cur) => {
  if (!Number(pct)) return '—';
  const d = depositMinor(totalMinor, pct);
  return d === null ? `${pct}%` : `${pct}% · ${formatMinor(d, cur)}`;
};
export const isQuoteLive = (q, today = localToday()) => !['rejected', 'superseded', 'expired'].includes(q.status) && !(q.validUntil && q.validUntil < today);

/** בחירת הצעה: מבטל בחירה קודמת לאותו מוצר (נרשם בציר הזמן) */
export async function selectQuote(store, q) {
  const others = (await store.list('supplier_quotes')).filter((x) => x.productId === q.productId && x.id !== q.id && x.status === 'selected');
  for (const o of others) await store.update('supplier_quotes', o.id, { status: 'received' });
  await store.update('supplier_quotes', q.id, { status: 'selected', selectedAt: new Date().toISOString() });
}

export const supplierQuotes = makeEntity({
  collection: 'supplier_quotes',
  route: 'supplier-quotes',
  title: 'הצעות מחיר מספקים',
  countLabel: 'הצעות',
  singular: 'הצעת ספק',
  newLabel: 'הצעת ספק חדשה',
  createLabel: 'שמירת הצעה',
  searchPlaceholder: 'מספר הצעה אצל הספק…',
  statusCollection: 'supplier_quotes',
  headerLinks: [['#/quotes', 'הצעות ללקוחות']],
  extraRefs: ['projects'],
  mainLabel: (r) => `${formatPrice4(r.unitPrice4, r.currency)} ליחידה`,
  mainSub: (r, refs) => [refs.suppliers?.get(r.supplierId) && REF_LABEL.suppliers(refs.suppliers.get(r.supplierId)), refs.products?.get(r.productId)?.nameHe].filter(Boolean).join(' · '),
  cardSub: (r, refs) => h('span', {}, ' ', refLink(refs, 'suppliers', r.supplierId), ' · ', refLink(refs, 'products', r.productId), ' '),
  defaults: () => ({ status: 'received', currency: 'USD', receivedAt: localToday() }),
  statusesFor: (r) => STATUSES.supplier_quotes.filter((s) => s.key !== 'selected' || r.status === 'selected'),
  views: [
    { key: 'live', label: 'בתוקף', test: (q, today) => isQuoteLive(q, today) },
    { key: 'selected', label: 'נבחרו', test: (q) => q.status === 'selected' },
    { key: 'all', label: 'הכול כולל היסטוריה', test: () => true },
  ],
  defaultView: 'live',
  dateField: 'receivedAt', dateLabel: 'תאריך קבלה',
  columns: [
    { label: 'כמות', value: (r) => (r.qty ? r.qty.toLocaleString('he-IL') : '—'), mobile: false },
    { label: 'ערך', value: (r) => (r.qty ? formatMinor(goodsValueMinor(r.qty, r.unitPrice4, r.currency), r.currency) : '—') },
    { label: 'תוקף', value: (r, refs, today) => (r.validUntil ? (r.validUntil < today ? h('span', { class: 'badge badge-muted' }, 'פג') : fmtDate(r.validUntil)) : '—'), mobile: false },
  ],
  fields: [
    { name: 'supplierId', label: 'ספק', type: 'ref', ref: 'suppliers', required: true },
    { name: 'productId', label: 'מוצר', type: 'ref', ref: 'products', required: true },
    { name: 'unitPrice4', label: 'מחיר יחידה', type: 'price4', currencyField: 'currency', required: true, hint: 'עד 4 ספרות אחרי הנקודה, למשל 0.0355' },
    { name: 'currency', label: 'מטבע', type: 'select', options: CUR },
    { name: 'qty', label: 'כמות בהצעה', type: 'number', dir: 'ltr' },
    { name: 'moq', label: 'MOQ', type: 'number', dir: 'ltr' },
    { name: 'leadTimeDays', label: 'זמן ייצור (ימים)', type: 'number', dir: 'ltr' },
    { name: 'sampleCostMinor', label: 'עלות דוגמית', type: 'money', currencyField: 'currency' },
    { name: 'depositPercent', label: 'מקדמה שהספק דורש (%)', type: 'number', dir: 'ltr', hint: 'למשל 30. הסכום מחושב לבד מערך ההצעה' },
    { name: 'paymentTerms', label: 'תנאי תשלום' },
    { name: 'shippingTerms', label: 'תנאי שילוח', type: 'select', options: INCOTERMS, allowEmpty: true },
    { name: 'shippingCostMinor', label: 'עלות שילוח משוערת', type: 'money', currencyField: 'currency' },
    { name: 'receivedAt', label: 'תאריך קבלה', type: 'date' },
    { name: 'validUntil', label: 'בתוקף עד', type: 'date' },
    { name: 'reference', label: 'מספר הצעה אצל הספק', dir: 'ltr' },
    { name: 'status', label: 'סטטוס', type: 'status', statusCollection: 'supplier_quotes' },
    { name: 'notes', label: 'הערות', type: 'textarea', full: true },
  ],
  extraLabels: { selectedAt: 'תאריך בחירה', projectId: 'פרויקט' },
  validate: (d) => [
    ...(d.unitPrice4 === 0 ? ['מחיר יחידה חייב להיות גדול מאפס'] : []),
    ...(d.depositPercent !== null && d.depositPercent !== undefined && d.depositPercent !== '' && (Number(d.depositPercent) < 0 || Number(d.depositPercent) > 100) ? ['מקדמה צריכה להיות בין 0 ל-100 אחוז'] : []),
  ],
  beforeSave: async (data, ctx, existing) => {
    if (data.status === 'selected' && existing?.status !== 'selected') throw new Error('בחירת הצעה נעשית מכפתור "בחירת ההצעה" בכרטיס, כדי לבטל בחירה קודמת לאותו מוצר.');
    const p = await ctx.store.get('products', data.productId);
    data.projectId = p?.projectId || null; // נגזר מהמוצר
    return data;
  },
  cardActions: (r, ctx, rerender) => [
    r.status !== 'selected' && isQuoteLive(r) ? h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
      if (!(await confirmDialog({ title: 'בחירת ההצעה', text: 'לבחור בהצעה הזו עבור המוצר? בחירה קודמת לאותו מוצר תבוטל. העמלה הצפויה תחושב לפי ההצעה הזו.', confirmLabel: 'בחירה' }))) return;
      await selectQuote(ctx.store, r);
      toast('ההצעה נבחרה');
      rerender();
    } }, icon('check', 18), 'בחירת ההצעה') : null,
    r.status !== 'superseded' ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => {
      if (!(await confirmDialog({ title: 'גרסה חדשה להצעה', text: 'תיווצר הצעה חדשה עם אותם נתונים לעריכה. ההצעה הנוכחית תסומן "הוחלפה" ותישמר בהיסטוריה.', confirmLabel: 'יצירת גרסה' }))) return;
      const { id, number, createdAt, updatedAt, createdBy, updatedBy, archivedAt, status, selectedAt, ...rest } = r;
      const next = await ctx.store.create('supplier_quotes', { ...rest, status: 'received', supersedesId: r.id, receivedAt: localToday() });
      const wasSelected = r.status === 'selected';
      await ctx.store.update('supplier_quotes', r.id, { status: 'superseded', supersededById: next.id });
      if (wasSelected) toast('שים לב: ההצעה הקודמת הייתה נבחרת. יש לבחור מחדש אחרי העדכון.', 'danger');
      location.hash = `#/supplier-quotes/${next.id}/edit`;
    } }, 'גרסה חדשה') : null,
  ].filter(Boolean),
  cardSections: async (r, ctx) => {
    const notes = [];
    if (r.supersedesId) notes.push(h('p', { class: 'notice' }, 'גרסה מעודכנת של ', h('a', { class: 'link', href: `#/supplier-quotes/${r.supersedesId}` }, 'הצעה קודמת')));
    if (r.supersededById) notes.push(h('p', { class: 'notice' }, 'הוחלפה ב', h('a', { class: 'link', href: `#/supplier-quotes/${r.supersededById}` }, 'גרסה חדשה')));
    const total = r.qty ? goodsValueMinor(r.qty, r.unitPrice4, r.currency) : null;
    return [side(section('סיכום', h('div', {}, ...notes,
      h('dl', { class: 'details' },
        h('div', { class: 'detail' }, h('dt', {}, 'מחיר כולל'), h('dd', {}, total !== null ? formatMinor(total, r.currency) : '—')),
        h('div', { class: 'detail' }, h('dt', {}, 'מקדמה לספק'), h('dd', {}, depositText(total, r.depositPercent, r.currency))),
        h('div', { class: 'detail' }, h('dt', {}, 'השוואה'), h('dd', {}, h('a', { class: 'link', href: `#/products/${r.productId}` }, 'כל ההצעות למוצר')))))))];
  },
});

/** טבלת השוואת ספקים למוצר (בכרטיס מוצר) */
export async function quotesComparison(store, product, rerender) {
  const [quotes, suppliers] = await Promise.all([store.list('supplier_quotes'), store.list('suppliers', { includeArchived: true })]);
  const sById = new Map(suppliers.map((s) => [s.id, s]));
  const today = localToday();
  const mine = quotes.filter((q) => q.productId === product.id);
  const live = mine.filter((q) => isQuoteLive(q, today));
  const history = mine.length - live.length;
  // ההצעה המשתלמת ביותר לפי מחיר יחידה — בכל מטבע בנפרד
  const best = new Map();
  for (const q of live) if (!best.has(q.currency) || q.unitPrice4 < best.get(q.currency).unitPrice4) best.set(q.currency, q);
  const currencies = new Set(live.map((q) => q.currency));

  const add = h('a', { class: 'btn btn-soft btn-sm', href: `#/supplier-quotes/new?productId=${product.id}&return=${encodeURIComponent(`#/products/${product.id}`)}` }, icon('plus', 16), 'הצעת ספק');
  if (!mine.length) return section('השוואת הצעות ספקים', h('p', { class: 'muted' }, 'עדיין לא נרשמו הצעות מחיר למוצר.'), { actions: [add], id: 'compare' });

  const th = (t) => h('th', { scope: 'col' }, t);
  const table = h('div', { class: 'scroll' }, h('table', { class: 'table' },
    h('thead', {}, h('tr', {}, ['ספק', 'מחיר יחידה', 'MOQ', 'כמות', 'ערך', 'דוגמית', 'שילוח', 'ייצור', 'מקדמה', 'תנאי תשלום', 'דירוג', 'תוקף', 'סטטוס', ''].map(th))),
    h('tbody', {}, live.sort((a, b) => a.unitPrice4 - b.unitPrice4).map((q) => {
      const s = sById.get(q.supplierId);
      const isBest = best.get(q.currency)?.id === q.id && live.length > 1;
      const avg = s ? ratingAverage(s.ratings) : null;
      return h('tr', { class: `${q.status === 'selected' ? 'row-selected' : ''}` },
        h('td', {}, h('a', { class: 'link', href: `#/supplier-quotes/${q.id}` }, s ? REF_LABEL.suppliers(s) : '—')),
        h('td', { class: 'num' }, formatPrice4(q.unitPrice4, q.currency), isBest ? h('span', { class: 'badge badge-success' }, 'הזולה') : null),
        h('td', { class: 'num' }, q.moq ? q.moq.toLocaleString('he-IL') : '—'),
        h('td', { class: 'num' }, q.qty ? q.qty.toLocaleString('he-IL') : '—'),
        h('td', { class: 'num' }, q.qty ? formatMinor(goodsValueMinor(q.qty, q.unitPrice4, q.currency), q.currency) : '—'),
        h('td', { class: 'num' }, q.sampleCostMinor !== null && q.sampleCostMinor !== undefined ? formatMinor(q.sampleCostMinor, q.currency) : '—'),
        h('td', { class: 'num' }, q.shippingCostMinor ? formatMinor(q.shippingCostMinor, q.currency) : (q.shippingTerms || '—')),
        h('td', { class: 'num' }, q.leadTimeDays ? `${q.leadTimeDays} ימים` : '—'),
        h('td', { class: 'num' }, depositText(q.qty ? goodsValueMinor(q.qty, q.unitPrice4, q.currency) : null, q.depositPercent, q.currency)),
        h('td', {}, q.paymentTerms || '—'),
        h('td', { class: 'num' }, avg ? `★ ${avg}` : '—'),
        h('td', { class: 'num' }, q.validUntil ? fmtDate(q.validUntil) : '—'),
        h('td', {}, statusBadge('supplier_quotes', q.status)),
        h('td', {}, q.status === 'selected' ? '' : h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: async () => {
          if (!(await confirmDialog({ title: 'בחירת הצעה', text: `לבחור את ההצעה של ${s ? REF_LABEL.suppliers(s) : 'הספק'} (${formatPrice4(q.unitPrice4, q.currency)} ליחידה)? בחירה קודמת למוצר תבוטל.`, confirmLabel: 'בחירה' }))) return;
          await selectQuote(store, q);
          toast('ההצעה נבחרה');
          rerender();
        } }, 'בחירה')));
    }))));

  return section('השוואת הצעות ספקים', h('div', {},
    currencies.size > 1 ? h('p', { class: 'notice' }, 'יש הצעות במטבעות שונים — "הזולה" מסומנת בכל מטבע בנפרד.') : null,
    live.length ? table : h('p', { class: 'muted' }, 'אין הצעות בתוקף.'),
    h('p', { class: 'muted small' }, 'המערכת מסמנת את ההצעה הזולה, אבל לא בוחרת ספק בלי אישור שלך.',
      history ? [' ', h('a', { class: 'link', href: `#/supplier-quotes?productId=${product.id}&view=all` }, `היסטוריה: ${history} הצעות קודמות`)] : null)),
  { actions: [add], id: 'compare' });
}
