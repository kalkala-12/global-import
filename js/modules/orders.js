/**
 * הזמנות מספקים. הזמנה נוצרת מתוך פרויקט, עם הפריטים מהצעות הספק שנבחרו.
 * שים לב: בעסקת תיווך הלקוח משלם ליצרן — ערך ההזמנה אינו הכנסה ואינו הוצאה שלי.
 */
import { h, icon, fmtDate, todayIso } from '../ui/dom.js';
import { toast } from '../ui/components.js';
import { makeEntity, section, refLink, REF_LABEL, modalForm } from '../ui/entity.js';
import { editLines } from '../ui/lines.js';
import { CURRENCIES, formatMinor, formatPrice4, goodsValueMinor, sumMinor } from '../core/money.js';
import { depositMinor } from '../core/deposit.js';

const CUR = Object.values(CURRENCIES).map((c) => ({ key: c.code, label: c.code }));
export const orderTotal = (o) => sumMinor((o.items || []).map((l) => (l.qty && l.unitPrice4 !== null && l.unitPrice4 !== undefined ? goodsValueMinor(l.qty, l.unitPrice4, o.currency) : 0)));

/** פתיחת הזמנה מפרויקט: בחירת ספק, פריטים מהצעותיו הנבחרות */
export async function createOrderFromProject(store, project) {
  const [links, suppliers, products, quotes] = await Promise.all([
    store.list('project_suppliers'), store.list('suppliers'), store.list('products'), store.list('supplier_quotes'),
  ]);
  const myProducts = products.filter((p) => p.projectId === project.id);
  const selected = quotes.filter((q) => q.status === 'selected' && myProducts.some((p) => p.id === q.productId));
  const supIds = [...new Set([...links.filter((l) => l.projectId === project.id && !l.archivedAt).map((l) => l.supplierId), ...selected.map((q) => q.supplierId)])];
  const opts = supIds.map((id) => suppliers.find((s) => s.id === id)).filter(Boolean)
    .map((s) => ({ key: s.id, label: `${REF_LABEL.suppliers(s)} (${selected.filter((q) => q.supplierId === s.id).length} הצעות נבחרות)` }));
  if (!opts.length) { toast('אין ספקים משויכים לפרויקט', 'danger'); return; }
  modalForm({
    title: 'הזמנה חדשה מספק',
    fields: [{ name: 'supplierId', label: 'ספק', type: 'select', options: opts, required: true }],
    submitLabel: 'יצירת טיוטה',
    onSave: async (d) => {
      const qs = selected.filter((q) => q.supplierId === d.supplierId);
      const currency = qs[0]?.currency || 'USD';
      if (qs.some((q) => q.currency !== currency)) throw new Error('להצעות הנבחרות של הספק יש מטבעות שונים');
      const items = qs.map((q) => ({ productId: q.productId, description: myProducts.find((p) => p.id === q.productId)?.nameHe || '', qty: q.qty ?? myProducts.find((p) => p.id === q.productId)?.qty ?? null, unitPrice4: q.unitPrice4, supplierQuoteId: q.id }));
      const o = await store.create('orders', { projectId: project.id, supplierId: d.supplierId, status: 'draft', orderDate: todayIso(), currency, items, paymentTerms: qs[0]?.paymentTerms || '', depositPercent: qs.find((q) => q.depositPercent)?.depositPercent ?? null });
      toast(`ההזמנה ${o.number} נוצרה כטיוטה`);
      location.hash = `#/orders/${o.id}`;
    },
  });
}

export const orders = makeEntity({
  collection: 'orders',
  route: 'orders',
  title: 'הזמנות',
  singular: 'הזמנה',
  newLabel: 'הזמנה חדשה',
  createLabel: 'יצירת הזמנה',
  searchPlaceholder: 'מספר הזמנה…',
  statusCollection: 'orders',
  mainLabel: (r) => r.number,
  mainSub: (r, refs) => [refs.suppliers?.get(r.supplierId) && REF_LABEL.suppliers(refs.suppliers.get(r.supplierId)), refs.projects?.get(r.projectId)?.name].filter(Boolean).join(' · '),
  cardSub: (r, refs) => h('span', {}, ' · ', refLink(refs, 'suppliers', r.supplierId), ' · ', refLink(refs, 'projects', r.projectId), ' '),
  defaults: () => ({ status: 'draft', orderDate: todayIso(), currency: 'USD' }),
  views: [
    { key: 'open', label: 'פתוחות', test: (o) => !['delivered', 'cancelled'].includes(o.status) },
    { key: 'all', label: 'הכול', test: () => true },
  ],
  defaultView: 'open',
  dateField: 'orderDate', dateLabel: 'תאריך הזמנה',
  columns: [
    { label: 'ערך', value: (r) => formatMinor(orderTotal(r), r.currency) },
    { label: 'מוכן עד', value: (r) => fmtDate(r.expectedReadyAt), mobile: false },
  ],
  fields: [
    { name: 'projectId', label: 'פרויקט', type: 'ref', ref: 'projects', required: true },
    { name: 'supplierId', label: 'ספק', type: 'ref', ref: 'suppliers', required: true },
    { name: 'status', label: 'סטטוס', type: 'status', statusCollection: 'orders' },
    { name: 'currency', label: 'מטבע', type: 'select', options: CUR },
    { name: 'orderDate', label: 'תאריך הזמנה', type: 'date' },
    { name: 'expectedReadyAt', label: 'מוכן לשילוח עד', type: 'date' },
    { name: 'supplierRef', label: 'מספר הזמנה אצל הספק (PI)', dir: 'ltr' },
    { name: 'depositPercent', label: 'מקדמה לספק (%)', type: 'number', dir: 'ltr' },
    { name: 'depositPaidAt', label: 'המקדמה שולמה בתאריך', type: 'date', showIf: (v) => Number(v.depositPercent) > 0 },
    { name: 'paymentTerms', label: 'תנאי תשלום' },
    { name: 'notes', label: 'הערות', type: 'textarea', full: true },
  ],
  extraLabels: { items: 'פריטים' },
  cardActions: (r, ctx, rerender) => [h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => {
    const products = (await ctx.store.list('products')).filter((p) => p.projectId === r.projectId);
    editLines({
      title: 'פריטי ההזמנה', lines: r.items || [], currency: r.currency,
      products: products.map((p) => ({ id: p.id, label: p.nameHe })),
      onSave: async (items) => { await ctx.store.update('orders', r.id, { items }); toast('הפריטים נשמרו'); rerender(); },
    });
  } }, icon('edit', 18), 'פריטים')],
  cardSections: async (r) => [section('פריטים', h('div', {},
    h('div', { class: 'scroll' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['פריט', 'כמות', 'מחיר ליחידה', 'סה"כ'].map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, (r.items || []).map((l) => h('tr', {},
        h('td', {}, l.productId ? h('a', { class: 'link', href: `#/products/${l.productId}` }, l.description) : l.description),
        h('td', { class: 'num' }, l.qty ? l.qty.toLocaleString('he-IL') : '—'),
        h('td', { class: 'num' }, l.unitPrice4 !== null && l.unitPrice4 !== undefined ? formatPrice4(l.unitPrice4, r.currency) : '—'),
        h('td', { class: 'num' }, l.qty && l.unitPrice4 !== null && l.unitPrice4 !== undefined ? formatMinor(goodsValueMinor(l.qty, l.unitPrice4, r.currency), r.currency) : '—')))),
      h('tfoot', {}, h('tr', { class: 'total' }, h('td', { colspan: 3 }, 'ערך ההזמנה'), h('td', { class: 'num' }, formatMinor(orderTotal(r), r.currency))),
        Number(r.depositPercent) > 0 ? h('tr', {}, h('td', { colspan: 3 }, `מקדמה לספק (${r.depositPercent}%)${r.depositPaidAt ? ' · שולמה' : ' · טרם שולמה'}`), h('td', { class: 'num' }, formatMinor(depositMinor(orderTotal(r), r.depositPercent), r.currency))) : null,
        Number(r.depositPercent) > 0 ? h('tr', {}, h('td', { colspan: 3 }, 'יתרה לתשלום לספק'), h('td', { class: 'num' }, formatMinor(orderTotal(r) - depositMinor(orderTotal(r), r.depositPercent), r.currency))) : null))),
    h('p', { class: 'muted small' }, 'ערך ההזמנה משולם ע"י הלקוח ליצרן ואינו נרשם כהכנסה או כהוצאה שלך.')))],
});
