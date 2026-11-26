/**
 * בקשות לקוח — כל בקשה היא רשומה עצמאית.
 * מנגנון אישורים: "הספק דיווח שבוצע" / "אני בדקתי" / "הלקוח אישר" נשמרים בנפרד.
 * סגירה של בקשה שדורשת אישור חסומה (גם בשכבת הנתונים) עד "אני בדקתי".
 */
import { h, icon, fmtDateTime, relativeDays } from '../ui/dom.js';
import { toast, confirmDialog } from '../ui/components.js';
import { makeEntity, section, side, modalForm, refLink } from '../ui/entity.js';
import { PRIORITY } from '../data/schema.js';
import { approvalState, REQUEST_FINAL, localToday } from '../core/rules.js';

const MANDATORY = [{ key: 'must', label: 'חובה' }, { key: 'preference', label: 'העדפה' }];
const AWAITING_DAYS = 5;

export const requests = makeEntity({
  collection: 'customer_requests',
  route: 'requests',
  title: 'בקשות לקוח',
  countLabel: 'בקשות',
  singular: 'בקשה',
  newLabel: 'בקשה חדשה',
  createLabel: 'רישום בקשה',
  searchPlaceholder: 'חיפוש בקשה…',
  statusCollection: 'customer_requests',
  mainLabel: (r) => r.title,
  mainSub: (r, refs) => [refs.projects?.get(r.projectId)?.name, refs.products?.get(r.productId)?.nameHe].filter(Boolean).join(' · '),
  cardSub: (r, refs) => h('span', {}, ' ', refLink(refs, 'projects', r.projectId), ' '),
  defaults: () => ({ status: 'new', priority: 'normal', mandatory: 'must', requiresApproval: true }),
  views: [
    { key: 'open', label: 'פתוחות', test: (r) => !REQUEST_FINAL.includes(r.status) },
    { key: 'untreated', label: 'לא טופלו', test: (r) => ['new', 'untreated'].includes(r.status) },
    { key: 'supplier', label: 'ממתינות לספק', test: (r) => ['sent_to_supplier', 'awaiting_supplier'].includes(r.status) },
    { key: 'customer', label: 'ממתינות ללקוח', test: (r) => r.status === 'awaiting_customer' },
    { key: 'verify', label: 'ספק דיווח · טרם בדקתי', test: (r) => r.supplierClaimedAt && !r.verifiedByMeAt && !REQUEST_FINAL.includes(r.status) },
    { key: 'all', label: 'הכול', test: () => true },
  ],
  defaultView: 'open',
  columns: [
    { label: 'חובה/העדפה', value: (r) => (r.mandatory === 'must' ? h('span', { class: 'badge badge-warn' }, 'חובה') : 'העדפה'), mobile: false },
    { label: 'אישורים', value: (r) => approvalDots(r) },
  ],
  extraRefs: ['customers'],
  fields: [
    { name: 'title', label: 'כותרת', required: true, full: true },
    { name: 'projectId', label: 'פרויקט', type: 'ref', ref: 'projects', required: true },
    { name: 'productId', label: 'מוצר', type: 'ref', ref: 'products' },
    { name: 'supplierId', label: 'ספק', type: 'ref', ref: 'suppliers' },
    { name: 'status', label: 'סטטוס', type: 'status', statusCollection: 'customer_requests' },
    { name: 'priority', label: 'רמת חשיבות', type: 'select', options: PRIORITY },
    { name: 'mandatory', label: 'חובה או העדפה', type: 'select', options: MANDATORY },
    { name: 'dueAt', label: 'תאריך יעד', type: 'date' },
    { name: 'owner', label: 'אחראי לטיפול' },
    { name: 'requiresApproval', label: 'דורשת אישור שלי לפני סגירה', type: 'checkbox', full: true },
    { name: 'description', label: 'תיאור מפורט', type: 'textarea', full: true },
    { name: 'supplierReply', label: 'תשובת ספק', type: 'textarea', full: true },
    { name: 'customerReply', label: 'תשובת לקוח', type: 'textarea', full: true },
    { name: 'notes', label: 'הערות', type: 'textarea', full: true },
  ],
  detailFields: ['projectId', 'productId', 'supplierId', 'priority', 'mandatory', 'dueAt', 'owner', 'requiresApproval'],
  extraLabels: { supplierClaimedAt: 'דיווח ספק', verifiedByMeAt: 'בדיקה שלי', customerApprovedAt: 'אישור לקוח', closedAt: 'תאריך סגירה' },
  beforeSave: async (data, ctx, existing) => {
    if (data.productId) {
      const p = await ctx.store.get('products', data.productId);
      if (p && p.projectId !== data.projectId) throw new Error('המוצר שנבחר אינו שייך לפרויקט הזה');
    }
    if (data.status !== existing?.status) data.closedAt = REQUEST_FINAL.includes(data.status) ? new Date().toISOString() : null;
    return data;
  },
  onStatusPatch: (status) => ({ closedAt: REQUEST_FINAL.includes(status) ? new Date().toISOString() : null }),
  cardActions: (r, ctx) => [h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => {
    const t = await ctx.store.create('tasks', {
      title: `טיפול בבקשה: ${r.title}`, projectId: r.projectId, supplierId: r.supplierId || null, productId: r.productId || null,
      customerId: (await ctx.store.get('projects', r.projectId))?.customerId || null,
      requestId: r.id, dueAt: r.dueAt || localToday(), status: 'new', priority: r.priority || 'normal',
    });
    toast('נוצרה משימה מהבקשה');
    location.hash = `#/tasks/${t.id}`;
  } }, icon('check', 18), 'יצירת משימה')],
  cardSections: async (r, ctx, refs, rerender) => {
    const { store } = ctx;
    const steps = approvalState(r);
    const panel = h('ol', { class: 'approvals' }, steps.map((s) => h('li', { class: s.at ? 'done' : '' },
      h('span', { class: 'step-dot', 'aria-hidden': 'true' }, s.at ? '✓' : ''),
      h('div', { class: 'step-body' },
        h('strong', {}, s.label),
        s.at ? h('small', { class: 'muted' }, ` · ${fmtDateTime(s.at)}`) : null,
        r[`${s.key}Note`] ? h('p', { class: 'small' }, r[`${s.key}Note`]) : null),
      r.archivedAt ? null : s.at
        ? h('button', { class: 'link-btn', type: 'button', onclick: async () => {
          if (!(await confirmDialog({ title: 'ביטול סימון', text: `לבטל את "${s.label}"? הפעולה תירשם בציר הזמן.`, confirmLabel: 'ביטול סימון' }))) return;
          try { await store.update('customer_requests', r.id, { [s.key]: null, [`${s.key}Note`]: null }); rerender(); }
          catch (e) { toast(e.message, 'danger'); }
        } }, 'ביטול')
        : h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: () => modalForm({
          title: s.label,
          fields: [{ name: 'note', label: 'הערה (לא חובה)', type: 'textarea', full: true, rows: 2, placeholder: s.key === 'supplierClaimedAt' ? 'למשל: הספק שלח תמונה של הדוגמית' : '' }],
          submitLabel: 'סימון',
          onSave: async (d) => {
            await store.update('customer_requests', r.id, { [s.key]: new Date().toISOString(), [`${s.key}Note`]: d.note || null });
            toast('נרשם');
            rerender();
          },
        }) }, 'סימון'))));

    const warn = r.supplierClaimedAt && !r.verifiedByMeAt
      ? h('p', { class: 'notice' }, `הספק דיווח שבוצע ${relativeDays(r.supplierClaimedAt)}, אבל עדיין לא בדקת. הבקשה לא תיסגר עד שתסמן "אני בדקתי".`)
      : null;
    const stale = ['sent_to_supplier', 'awaiting_supplier', 'awaiting_customer'].includes(r.status)
      && (Date.now() - new Date(r.updatedAt).getTime()) > AWAITING_DAYS * 86400000
      ? h('p', { class: 'notice' }, `אין עדכון כבר ${relativeDays(r.updatedAt).replace('לפני ', '')}. כדאי לעקוב.`) : null;

    return [side(section('אישורים', h('div', {}, warn, stale, panel,
      r.requiresApproval === false ? h('p', { class: 'muted small' }, 'בקשה זו סומנה כלא דורשת אישור.') : h('p', { class: 'muted small' }, 'סגירה ("אושרה" / "בוצעה") אפשרית רק אחרי "אני בדקתי".'))))];
  },
});

function approvalDots(r) {
  return h('span', { class: 'dots', title: approvalState(r).map((s) => `${s.label}: ${s.at ? 'כן' : 'לא'}`).join(' · ') },
    approvalState(r).map((s) => h('span', { class: `dot ${s.at ? 'on' : ''}` })),
    h('span', { class: 'visually-hidden' }, approvalState(r).filter((s) => s.at).map((s) => s.label).join(', ') || 'אין אישורים'));
}
