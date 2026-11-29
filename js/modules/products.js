/** מוצרים בתוך תיק, כולל גרסאות מפרט שאינן נדרסות. */
import { h, icon, fmtDateTime } from '../ui/dom.js';
import { toast } from '../ui/components.js';
import { productSuppliers, linkSupplier, unlinkSupplier } from '../data/product-suppliers.js';
import { makeEntity, section, side, modalForm, refLink, REF_LABEL } from '../ui/entity.js';
import { UNITS, SPEC_STAGES } from '../data/schema.js';
import { specSnapshot, specDiff, nextVersionNo, SPEC_FIELDS } from '../core/rules.js';
import { quotesComparison } from './supplier-quotes.js';
import { loadProjectFinance, describePlan } from './project-finance.js';
import { formatMinor, formatPrice4 } from '../core/money.js';

const unitLabel = (k) => UNITS.find((u) => u.key === k)?.label || '';

const FIELDS = [
  { name: 'nameHe', label: 'שם מוצר (עברית)', required: true },
  { name: 'nameEn', label: 'שם מוצר (אנגלית)', dir: 'ltr' },
  { name: 'projectId', label: 'לקוח (תיק)', type: 'ref', ref: 'projects', required: true, hint: 'הכי פשוט: להוסיף מוצר מכרטיס הלקוח, ואז זה נבחר לבד' },
  { name: 'category', label: 'קטגוריה' },
  { name: 'qty', label: 'כמות נדרשת', type: 'number', dir: 'ltr' },
  { name: 'unit', label: 'יחידת מידה', type: 'select', options: UNITS },
  { name: 'colors', label: 'צבעים' },
  { name: 'dimensions', label: 'מידות' },
  { name: 'materials', label: 'חומרי גלם' },
  { name: 'packaging', label: 'אריזה' },
  { name: 'customizations', label: 'התאמות מיוחדות', full: true },
  { name: 'standards', label: 'תקנים נדרשים' },
  { name: 'description', label: 'תיאור', type: 'textarea', full: true },
  { name: 'specs', label: 'מפרט טכני', type: 'textarea', full: true, rows: 4 },
  { name: 'customerNotes', label: 'הערות לקוח', type: 'textarea', full: true },
];
const LABELS = Object.fromEntries(FIELDS.map((f) => [f.name, f.label]));

export const products = makeEntity({
  collection: 'products',
  route: 'products',
  title: 'מוצרים',
  intro: 'מוצר = פריט אחד שהלקוח רוצה (למשל משאף, קופסה), עם כמות, תמונות והצעות מחיר מספקים. מוסיפים מוצר מכרטיס הלקוח בכפתור "+ מוצר".',
  singular: 'מוצר',
  newLabel: 'מוצר חדש',
  createLabel: 'יצירת מוצר',
  searchPlaceholder: 'שם מוצר, קטגוריה, צבע, חומר…',
  mainLabel: (r) => r.nameHe || r.nameEn,
  mainSub: (r, refs) => [r.nameEn, refs.projects?.get(r.projectId)?.name].filter(Boolean).join(' · '),
  cardSub: (r, refs) => h('span', {}, r.nameEn ? `${r.nameEn} · ` : '', refLink(refs, 'projects', r.projectId), ' '),
  defaults: () => ({ unit: 'pcs' }),
  columns: [
    { label: 'כמות', value: (r) => (r.qty ? `${r.qty.toLocaleString('he-IL')} ${unitLabel(r.unit)}` : '—') },
    { label: 'צבעים', value: (r) => r.colors || '—', mobile: false },
    { label: 'קטגוריה', value: (r) => r.category || '—', mobile: false },
  ],
  fields: FIELDS,
  afterCreate: async (rec, ctx) => {
    // גרסה 1 נשמרת אוטומטית כ"מפרט ראשוני", כך שתמיד יש נקודת התחלה להשוואה
    await ctx.store.create('product_versions', { productId: rec.id, versionNo: 1, stage: 'initial', note: 'נוצר עם המוצר', snapshot: specSnapshot(rec) });
  },
  cardSections: async (r, ctx, refs, rerender) => {
    const { store } = ctx;
    const versions = (await store.list('product_versions')).filter((v) => v.productId === r.id).sort((a, b) => b.versionNo - a.versionNo);
    const latest = versions[0];
    const changedSinceLatest = latest ? specDiff(latest.snapshot, specSnapshot(r)) : SPEC_FIELDS;

    const saveBtn = r.archivedAt ? null : h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: () => modalForm({
      title: 'שמירת גרסת מפרט',
      fields: [
        { name: 'stage', label: 'שלב', type: 'select', options: SPEC_STAGES },
        { name: 'note', label: 'מה השתנה / הערה', type: 'textarea', full: true, rows: 2 },
      ],
      values: { stage: latest?.stage === 'initial' ? 'revised' : latest?.stage || 'initial' },
      submitLabel: 'שמירת גרסה',
      onSave: async (d) => {
        await store.create('product_versions', { productId: r.id, versionNo: nextVersionNo(versions), stage: d.stage, note: d.note, snapshot: specSnapshot(r) });
        toast('הגרסה נשמרה');
        rerender();
      },
    }) }, icon('plus', 16), 'שמירת גרסה');

    const stageLabel = (k) => SPEC_STAGES.find((s) => s.key === k)?.label || k;
    const list = versions.length ? h('ol', { class: 'versions' }, versions.map((v, i) => {
      const prev = versions[i + 1];
      const diff = prev ? specDiff(prev.snapshot, v.snapshot) : [];
      return h('li', {}, h('details', {},
        h('summary', {}, h('strong', {}, `גרסה ${v.versionNo}`), ` · ${stageLabel(v.stage)} · `, h('span', { class: 'muted' }, fmtDateTime(v.createdAt)),
          v.stage === 'production' ? h('span', { class: 'badge badge-success' }, 'לייצור') : null),
        v.note ? h('p', {}, v.note) : null,
        prev ? h('p', { class: 'muted small' }, diff.length ? `שונה לעומת גרסה ${prev.versionNo}: ${diff.map((k) => LABELS[k]).join(', ')}` : `זהה לגרסה ${prev.versionNo}`) : null,
        h('dl', { class: 'details compact' }, SPEC_FIELDS.filter((k) => v.snapshot[k]).map((k) =>
          h('div', { class: `detail ${diff.includes(k) ? 'changed' : ''}` }, h('dt', {}, LABELS[k]),
            h('dd', { class: 'pre' }, k === 'unit' ? unitLabel(v.snapshot[k]) : k === 'qty' ? Number(v.snapshot[k]).toLocaleString('he-IL') : String(v.snapshot[k])))))));
    })) : h('p', { class: 'muted' }, 'אין גרסאות שמורות.');

    return [
      side(section('גרסאות מפרט', h('div', {},
        latest && changedSinceLatest.length
          ? h('p', { class: 'notice' }, `המפרט הנוכחי שונה מגרסה ${latest.versionNo} (${changedSinceLatest.map((k) => LABELS[k]).join(', ')}). כדאי לשמור גרסה.`)
          : null,
        list,
        h('p', { class: 'muted small' }, 'כל גרסה היא צילום מלא של המפרט, וגרסאות קודמות לא נדרסות. גם כל עריכה נרשמת בציר הזמן.')),
      { actions: saveBtn ? [saveBtn] : [] })),
      await suppliersSection(store, r, rerender),
      await commercialInfo(store, r),
      await quotesComparison(store, r, rerender),
    ];
  },
});

/** מידע מסחרי למוצר: הצעה נבחרת, עמלה, הוצאות ורווח ליחידה (בשקלים, לפני מס) */
async function commercialInfo(store, product) {
  const pf = await loadProjectFinance(store, product.projectId);
  if (!pf) return null;
  const q = pf.selected.get(product.id);
  const row = pf.commission.rows?.find((x) => x.productId === product.id);
  const fin = pf.finance.products.find((x) => x.productId === product.id);
  const cur = pf.commission.currency;
  const d = (label, value) => h('div', { class: 'detail' }, h('dt', {}, label), h('dd', {}, value ?? '—'));
  const ils = (v) => (v === null || v === undefined ? '—' : formatMinor(v, 'ILS'));
  const ils4 = (v) => (v === null || v === undefined ? '—' : formatPrice4(v, 'ILS'));
  return section('מידע מסחרי', h('div', {},
    pf.commission.error ? h('p', { class: 'notice' }, pf.commission.error) : null,
    !q ? h('p', { class: 'notice' }, 'לא נבחרה הצעת ספק למוצר — אין מחיר ספק לחישוב.') : null,
    h('dl', { class: 'details' },
      d('מחיר ספק ליחידה', q ? formatPrice4(q.unitPrice4, q.currency) : null),
      d('MOQ', q?.moq ? q.moq.toLocaleString('he-IL') : null),
      d('ערך הסחורה (של הלקוח מול היצרן)', row?.goodsMinor !== null && row?.goodsMinor !== undefined ? formatMinor(row.goodsMinor, cur) : null),
      d('שיטת עמלה (תיק)', describePlan(pf.project.commissionPlan)),
      d('עמלה צפויה למוצר', row ? `${formatMinor(row.commissionMinor, cur)}${fin?.commissionIlsMinor !== null && fin?.commissionIlsMinor !== undefined && cur !== 'ILS' ? ` · ${ils(fin.commissionIlsMinor)}` : ''}` : null),
      d('עמלה ליחידה', ils4(fin?.commissionPerUnit4)),
      d('הוצאות מיוחסות ליחידה', ils4(fin?.expensesPerUnit4)),
      d('רווח ליחידה (לפני מס)', ils4(fin?.profitPerUnit4)),
      d('רווח כולל למוצר', ils(fin?.profitIlsMinor))),
    h('p', { class: 'muted small' }, 'רווח ליחידה = עמלה ליחידה − הוצאות מיוחסות ליחידה. הוצאות משותפות לתיק מחולקות בין המוצרים לפי ',
      pf.project.allocationMethod === 'quantity' ? 'כמות' : 'ערך', '.')));
}

/** ספקים מתאימים למוצר: משייכים ספק גם בלי מחיר, ומשם מוסיפים לו הצעת מחיר */
async function suppliersSection(store, product, rerender) {
  const [links, quotes, suppliers] = await Promise.all([
    productSuppliers(store, product.id), store.listWhere('supplier_quotes', 'productId', product.id), store.list('suppliers', { includeArchived: true })]);
  const sById = new Map(suppliers.map((x) => [x.id, x]));
  const ids = [...new Set([...links.map((l) => l.supplierId), ...quotes.map((q) => q.supplierId)])].filter((x) => sById.has(x));
  const back = encodeURIComponent(`#/products/${product.id}`);
  const rows = ids.map((sid) => {
    const s = sById.get(sid);
    const link = links.find((l) => l.supplierId === sid);
    const qs = quotes.filter((q) => q.supplierId === sid && !q.archivedAt).sort((a, b) => a.unitPrice4 - b.unitPrice4);
    return h('li', { style: 'display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:6px 0' },
      h('span', {}, h('a', { class: 'link', href: `#/suppliers/${sid}` }, REF_LABEL.suppliers(s)),
        h('span', { class: 'muted' }, qs.length ? ` · ${formatPrice4(qs[0].unitPrice4, qs[0].currency)} ליח'` : ' · עוד אין מחיר')),
      h('span', { style: 'display:flex;gap:6px' },
        h('a', { class: 'btn btn-soft btn-sm', href: `#/supplier-quotes/new?productId=${product.id}&supplierId=${sid}&return=${back}` }, icon('plus', 14), 'מחיר'),
        link && !product.archivedAt ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async () => { await unlinkSupplier(store, link.id); toast('הספק הוסר מהמוצר'); rerender(); } }, 'הסרה') : null));
  });
  const options = suppliers.filter((x) => !x.archivedAt && !ids.includes(x.id))
    .map((x) => ({ key: x.id, label: REF_LABEL.suppliers(x) })).sort((a, b) => a.label.localeCompare(b.label, 'he'));
  const add = product.archivedAt ? null : h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => {
    if (!options.length) { location.hash = `#/suppliers/new`; return; }
    modalForm({
      title: `שיוך ספק ל${product.nameHe || 'מוצר'}`,
      fields: [
        { name: 'supplierId', label: 'ספק', type: 'select', options, allowEmpty: true, required: true },
        { name: 'note', label: 'הערה (לא חובה)', hint: 'למשל: מצאתי באליבאבא, מחכה למחיר' },
      ],
      submitLabel: 'שיוך',
      onSave: async (d) => { await linkSupplier(store, product.id, d.supplierId, d.note); toast('הספק שויך למוצר'); rerender(); },
    });
  } }, icon('plus', 16), 'שיוך ספק');
  return section(`ספקים מתאימים (${ids.length})`, h('div', {},
    ids.length ? h('ul', { style: 'list-style:none;padding:0;margin:0' }, rows) : h('p', { class: 'muted' }, 'עוד לא שויך ספק. לוחצים "שיוך ספק" ובוחרים מהרשימה, גם בלי מחיר. אחר כך "מחיר" כשהספק עונה.'),
    h('p', { class: 'muted small' }, h('a', { href: '#/suppliers/new' }, 'ספק שעוד לא במערכת? הוספת ספק חדש'))),
  { actions: add ? [add] : [], id: 'suppliers' });
}
