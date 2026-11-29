/** ספקים ויצרנים בסין: מאגר, אנשי קשר, דירוג פנימי, תיקים משויכים. */
import { h, icon } from '../ui/dom.js';
import { statusBadge, toast } from '../ui/components.js';
import { makeEntity, section, side, modalForm, miniList, REF_LABEL } from '../ui/entity.js';
import { SUPPLIER_KINDS, SUPPLIER_RATING_CRITERIA } from '../data/schema.js';
import { CURRENCIES } from '../core/money.js';
import { ratingAverage } from '../core/rules.js';
import { commsTimeline } from './communications.js';
import { chatsSection } from './whatsapp.js';
import { partyFilesSection } from './documents.js';

const CURRENCY_OPTS = Object.values(CURRENCIES).map((c) => ({ key: c.code, label: `${c.code} · ${c.label}` }));
const kindLabel = (k) => SUPPLIER_KINDS.find((x) => x.key === k)?.label || '—';

export const CONTACT_FIELDS = [
  { name: 'name', label: 'שם', required: true },
  { name: 'role', label: 'תפקיד' },
  { name: 'phone', label: 'טלפון', type: 'tel', dir: 'ltr' },
  { name: 'whatsapp', label: 'WhatsApp', type: 'tel', dir: 'ltr' },
  { name: 'wechat', label: 'WeChat', dir: 'ltr' },
  { name: 'email', label: 'דוא"ל', type: 'email', dir: 'ltr' },
  { name: 'notes', label: 'הערות', type: 'textarea', full: true, rows: 2 },
];

export const suppliers = makeEntity({
  collection: 'suppliers',
  route: 'suppliers',
  title: 'ספקים',
  singular: 'ספק',
  newLabel: 'ספק חדש',
  createLabel: 'יצירת ספק',
  searchPlaceholder: 'שם, עיר, קטגוריה, WeChat…',
  statusCollection: 'suppliers',
  dupCheck: true,
  mainLabel: (r) => r.nameEn || r.nameZh || '—',
  mainSub: (r) => [r.number, r.nameZh].filter(Boolean).join(' · '),
  cardSub: (r) => (r.nameZh ? ` · ${r.nameZh} ` : ' '),
  defaults: () => ({ status: 'prospect', kind: 'manufacturer', currency: 'USD' }),
  validate: (d) => {
    const e = [];
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) e.push('כתובת הדוא"ל אינה תקינה');
    for (const k of ['website', 'alibabaUrl']) if (d[k] && !/^https?:\/\//i.test(d[k])) e.push('קישור צריך להתחיל ב-https://');
    return e;
  },
  sortOptions: [['updated', 'עודכן לאחרונה'], ['name', 'שם'], ['rating', 'דירוג']],
  sorters: {
    name: (a, b) => (a.nameEn || '').localeCompare(b.nameEn || ''),
    rating: (a, b) => (ratingAverage(b.ratings) ?? -1) - (ratingAverage(a.ratings) ?? -1),
  },
  columns: [
    { label: 'סוג', value: (r) => kindLabel(r.kind) },
    { label: 'מיקום', value: (r) => [r.city, r.province].filter(Boolean).join(', ') || '—', mobile: false },
    { label: 'קטגוריות', value: (r) => r.categories || '—', mobile: false },
    { label: 'דירוג', value: (r) => { const a = ratingAverage(r.ratings); return a ? `★ ${a}` : '—'; }, width: '70px' },
  ],
  fields: [
    { name: 'nameEn', label: 'שם החברה (אנגלית)', required: true, dir: 'ltr' },
    { name: 'nameZh', label: 'שם החברה (סינית)', dir: 'ltr' },
    { name: 'kind', label: 'סוג', type: 'select', options: SUPPLIER_KINDS },
    { name: 'status', label: 'סטטוס', type: 'status', statusCollection: 'suppliers' },
    { name: 'phone', label: 'טלפון', type: 'tel', dir: 'ltr' },
    { name: 'whatsapp', label: 'WhatsApp', type: 'tel', dir: 'ltr' },
    { name: 'wechat', label: 'WeChat', dir: 'ltr' },
    { name: 'email', label: 'דוא"ל', type: 'email', dir: 'ltr' },
    { name: 'city', label: 'עיר' },
    { name: 'province', label: 'מחוז' },
    { name: 'address', label: 'כתובת', full: true, dir: 'ltr' },
    { name: 'website', label: 'אתר אינטרנט', type: 'url', dir: 'ltr' },
    { name: 'alibabaUrl', label: 'קישור ל-Alibaba', type: 'url', dir: 'ltr' },
    { name: 'categories', label: 'קטגוריות מוצרים', hint: 'מופרדות בפסיק' },
    { name: 'specialties', label: 'תחומי התמחות' },
    { name: 'products', label: 'מוצרים שהספק מייצר', full: true },
    { name: 'moq', label: 'MOQ טיפוסי', type: 'number', dir: 'ltr' },
    { name: 'leadTimeDays', label: 'זמן ייצור (ימים)', type: 'number', dir: 'ltr' },
    { name: 'paymentTerms', label: 'תנאי תשלום', placeholder: 'למשל 30% מקדמה, 70% לפני משלוח' },
    { name: 'currency', label: 'מטבע', type: 'select', options: CURRENCY_OPTS },
    { name: 'certifications', label: 'תקנים ואישורים', full: true },
    { name: 'notes', label: 'הערות', type: 'textarea', full: true },
  ],
  extraLabels: { ratings: 'דירוג' },
  cardSections: async (r, ctx, refs, rerender) => {
    const { store } = ctx;
    const contacts = (await store.list('contacts')).filter((c) => c.partyType === 'suppliers' && c.partyId === r.id);
    const links = (await store.list('project_suppliers')).filter((l) => l.supplierId === r.id);
    const projects = await store.list('projects', { includeArchived: true });
    const pById = new Map(projects.map((p) => [p.id, p]));

    const addContact = h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: () => modalForm({
      title: 'איש קשר חדש', fields: CONTACT_FIELDS,
      onSave: async (d) => { await store.create('contacts', { ...d, partyType: 'suppliers', partyId: r.id }); toast('איש הקשר נוסף'); rerender(); },
    }) }, icon('plus', 16), 'איש קשר');

    const contactList = contacts.length ? h('ul', { class: 'contact-list' }, contacts.map((c) => h('li', {},
      h('div', { class: 'contact-main' }, h('strong', {}, c.name), c.role ? h('small', { class: 'muted' }, ` · ${c.role}`) : null),
      h('div', { class: 'contact-meta', dir: 'ltr' }, [c.wechat && `WeChat: ${c.wechat}`, c.whatsapp && `WA: ${c.whatsapp}`, c.phone, c.email].filter(Boolean).join('  ·  ')),
      h('div', { class: 'contact-actions' },
        h('button', { class: 'link-btn', type: 'button', onclick: () => modalForm({
          title: `עריכת ${c.name}`, fields: CONTACT_FIELDS, values: c,
          onSave: async (d) => { await store.update('contacts', c.id, d); toast('נשמר'); rerender(); },
        }) }, 'עריכה'),
        h('button', { class: 'link-btn', type: 'button', onclick: async () => { await store.archive('contacts', c.id); toast('איש הקשר הועבר לארכיון'); rerender(); } }, 'ארכיון'))))) : h('p', { class: 'muted' }, 'אין אנשי קשר.');

    // דירוג פנימי — נשמר מיד בבחירה
    const ratings = { ...(r.ratings || {}) };
    const avg = ratingAverage(ratings);
    const ratingGrid = h('div', { class: 'rating-grid' }, SUPPLIER_RATING_CRITERIA.map((c) => {
      const sel = h('select', { 'aria-label': c.label, disabled: r.archivedAt ? true : null },
        h('option', { value: '' }, '—'),
        [1, 2, 3, 4, 5].map((n) => h('option', { value: n, selected: ratings[c.key] === n || null }, '★'.repeat(n))));
      sel.addEventListener('change', async () => {
        const next = { ...ratings, [c.key]: sel.value ? Number(sel.value) : null };
        await store.update('suppliers', r.id, { ratings: next });
        toast('הדירוג נשמר');
        rerender();
      });
      return h('label', { class: 'rating-row' }, h('span', {}, c.label), sel);
    }));

    return [
      side(section('אנשי קשר', contactList, { actions: r.archivedAt ? [] : [addContact] })),
      side(section(`דירוג פנימי${avg ? ` · ★ ${avg}` : ''}`, h('div', {}, ratingGrid, h('p', { class: 'muted small' }, 'הדירוג גלוי לך בלבד.')))),
      await supplierProductsSection(store, r),
      section(`תיקים (${links.length})`, projectsOfSupplier(links, pById)),
      await commsTimeline(store, (x) => x.supplierId === r.id, `#/comms/new?partyType=supplier&supplierId=${r.id}`),
      await partyFilesSection(store, { field: 'supplierId', id: r.id, title: 'תמונות וקבצים מהספק' }),
      // שיחות שנשמרו בגרסאות ישנות (לפני שהפסקנו לשמור שיחות) — מוצג רק אם יש
      ...((await store.list('whatsapp_chats')).some((x) => x.supplierId === r.id) ? [await chatsSection(store, (x) => x.supplierId === r.id, '#/whatsapp')] : []),
    ];
  },
});

function projectsOfSupplier(links, pById) {
  const rows = links.filter((l) => pById.get(l.projectId)).map((l) => ({ ...pById.get(l.projectId), _role: l.role }));
  return miniList(rows, {
    route: 'projects',
    label: (p) => REF_LABEL.projects(p),
    sub: (p) => (p._role ? ` · ${p._role}` : ''),
    badge: (p) => statusBadge('projects', p.status),
    empty: 'הספק עדיין לא משויך לתיק. שיוך נעשה מתוך כרטיס התיק.',
  });
}

/** מוצרים של לקוחות ששויכו לספק הזה (או שיש לו עליהם הצעת מחיר) */
async function supplierProductsSection(store, supplier) {
  const [links, quotes, products, projects, customers] = await Promise.all([
    store.listWhere('supplier_products', 'supplierId', supplier.id), store.listWhere('supplier_quotes', 'supplierId', supplier.id),
    store.list('products'), store.list('projects', { includeArchived: true }), store.list('customers', { includeArchived: true })]);
  const ids = new Set([...links.filter((l) => !l.archivedAt).map((l) => l.productId), ...quotes.map((q) => q.productId)]);
  const pById = new Map(projects.map((p) => [p.id, p]));
  const cById = new Map(customers.map((c) => [c.id, c]));
  const mine = products.filter((x) => ids.has(x.id));
  return section(`מוצרים ששויכו (${mine.length})`, miniList(mine, {
    route: 'products', label: (x) => x.nameHe || x.nameEn || 'מוצר',
    sub: (x) => { const c = cById.get(pById.get(x.projectId)?.customerId); return c ? ` · ${c.name}` : ''; },
    empty: 'עוד לא שויכו מוצרים. משייכים מכרטיס המוצר, "שיוך ספק".',
  }));
}
