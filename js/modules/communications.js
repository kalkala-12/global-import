/**
 * היסטוריית תקשורת — תיעוד ידני בלבד.
 * המערכת לא שולחת ולא מקבלת הודעות, ואינה מציגה הודעה כ"נשלחה" — רק "תועדה".
 */
import { h, icon, fmtDateTime } from '../ui/dom.js';
import { toast } from '../ui/components.js';
import { makeEntity, section, side, refLink, REF_LABEL } from '../ui/entity.js';
import { COMM_CHANNELS } from '../data/schema.js';
import { localToday } from '../core/rules.js';

const PARTY = [{ key: 'customer', label: 'לקוח' }, { key: 'supplier', label: 'ספק' }];
const DIRECTION = [{ key: 'in', label: 'נכנסת (התקבלה ממנו)' }, { key: 'out', label: 'יוצאת (שלחתי / אמרתי)' }];
const chLabel = (k) => COMM_CHANNELS.find((c) => c.key === k)?.label || '';
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const partyName = (r, refs) => (r.partyType === 'supplier'
  ? (refs.suppliers?.get(r.supplierId) && REF_LABEL.suppliers(refs.suppliers.get(r.supplierId)))
  : refs.customers?.get(r.customerId)?.name) || r.contactName || '';

export const communications = makeEntity({
  collection: 'communications',
  route: 'comms',
  title: 'תקשורת',
  countLabel: 'רשומות',
  singular: 'תיעוד',
  newLabel: 'תיעוד הודעה / שיחה',
  createLabel: 'שמירת תיעוד',
  searchPlaceholder: 'חיפוש בתוכן, בתרגום, באיש קשר…',
  extraRefs: ['customers', 'suppliers'],
  mainLabel: (r) => (r.content || '').slice(0, 80) + ((r.content || '').length > 80 ? '…' : ''),
  mainSub: (r, refs) => [chLabel(r.channel), r.direction === 'in' ? 'נכנסת' : 'יוצאת', partyName(r, refs), refs.projects?.get(r.projectId)?.name].filter(Boolean).join(' · '),
  cardSub: (r, refs) => h('span', {}, ` · ${chLabel(r.channel)} · ${fmtDateTime(r.at)} · `, r.partyType === 'supplier' ? refLink(refs, 'suppliers', r.supplierId) : refLink(refs, 'customers', r.customerId), ' '),
  defaults: (q) => ({ at: nowLocal(), partyType: q.partyType || (q.supplierId ? 'supplier' : 'customer'), channel: q.channel || 'whatsapp', direction: 'in' }),
  views: [
    { key: 'all', label: 'הכול', test: () => true },
    { key: 'customer', label: 'לקוחות', test: (r) => r.partyType === 'customer' },
    { key: 'supplier', label: 'ספקים', test: (r) => r.partyType === 'supplier' },
    { key: 'notask', label: 'ללא משימת המשך', test: (r) => !r.createdTaskId && r.direction === 'in' },
  ],
  defaultView: 'all',
  dateField: 'at', dateLabel: 'תאריך',
  defaultSort: 'at',
  sorters: { at: (a, b) => ((a.at || '') < (b.at || '') ? 1 : -1) },
  columns: [
    { label: 'מתי', value: (r) => fmtDateTime(r.at) },
    { label: 'ערוץ', value: (r) => chLabel(r.channel), mobile: false },
  ],
  fields: [
    { name: 'at', label: 'תאריך ושעה', type: 'datetime-local', required: true },
    { name: 'channel', label: 'סוג תקשורת', type: 'select', options: COMM_CHANNELS },
    { name: 'direction', label: 'כיוון', type: 'select', options: DIRECTION },
    { name: 'partyType', label: 'צד שיחה', type: 'select', options: PARTY },
    { name: 'customerId', label: 'לקוח', type: 'ref', ref: 'customers', showIf: (v) => v.partyType === 'customer' },
    { name: 'supplierId', label: 'ספק', type: 'ref', ref: 'suppliers', showIf: (v) => v.partyType === 'supplier' },
    { name: 'contactName', label: 'שם איש קשר', placeholder: 'למשל: Lin' },
    { name: 'projectId', label: 'פרויקט', type: 'ref', ref: 'projects' },
    { name: 'content', label: 'תוכן ההודעה / סיכום', type: 'textarea', full: true, required: true, rows: 5, dir: 'auto', hint: 'אפשר להדביק כאן הודעה באנגלית או בסינית' },
    { name: 'translationHe', label: 'תרגום / סיכום בעברית', type: 'textarea', full: true, rows: 3 },
    { name: 'notes', label: 'הערות', type: 'textarea', full: true },
  ],
  extraLabels: { createdTaskId: 'משימה שנוצרה', attachments: 'קבצים מצורפים' },
  validate: (d) => {
    if (d.partyType === 'customer' && !d.customerId && !d.projectId && !d.contactName) return ['יש לבחור לקוח, פרויקט או לרשום שם איש קשר'];
    if (d.partyType === 'supplier' && !d.supplierId && !d.contactName) return ['יש לבחור ספק או לרשום שם איש קשר'];
    return [];
  },
  beforeSave: async (data, ctx) => {
    if (data.partyType === 'customer' && !data.customerId && data.projectId) data.customerId = (await ctx.store.get('projects', data.projectId))?.customerId || null;
    return data;
  },
  cardTop: () => h('p', { class: 'notice notice-info' }, 'תיעוד ידני — ההודעה לא נשלחה ולא התקבלה דרך המערכת.'),
  cardActions: (r, ctx) => [r.createdTaskId
    ? h('a', { class: 'btn btn-ghost', href: `#/tasks/${r.createdTaskId}` }, icon('check', 18), 'למשימה שנוצרה')
    : h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => {
      const project = r.projectId ? await ctx.store.get('projects', r.projectId) : null;
      const t = await ctx.store.create('tasks', {
        title: `מעקב: ${chLabel(r.channel)}${r.contactName ? ` עם ${r.contactName}` : ''}`, description: r.translationHe || r.content,
        projectId: r.projectId || null, customerId: project?.customerId || r.customerId || null, supplierId: r.supplierId || null,
        communicationId: r.id, dueAt: localToday(), status: r.partyType === 'supplier' ? 'awaiting_supplier' : 'new', priority: 'normal',
      });
      await ctx.store.update('communications', r.id, { createdTaskId: t.id });
      toast('נוצרה משימה מההודעה');
      location.hash = `#/tasks/${t.id}`;
    } }, icon('check', 18), 'יצירת משימה')],
  cardSections: async (r, ctx, refs, rerender) => {
    const files = r.attachments || [];
    const add = h('label', { class: 'btn btn-soft btn-sm' }, icon('plus', 16), 'צירוף קובץ',
      h('input', { type: 'file', class: 'visually-hidden', onchange: async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
          const meta = await ctx.store.saveFile(f);
          await ctx.store.update('communications', r.id, { attachments: [...files, { ...meta, at: new Date().toISOString() }] });
          toast('הקובץ צורף'); rerender();
        } catch (err) { toast(err.message, 'danger'); }
      } }));
    const { openFile } = await import('./documents.js');
    return [side(section(`קבצים מצורפים (${files.length})`, files.length ? h('ul', { class: 'mini-list' }, files.map((f) => h('li', {}, h('div', { class: 'mini-row' },
      h('span', { class: 'mini-main', dir: 'auto' }, f.fileName),
      h('button', { class: 'link-btn', type: 'button', onclick: () => openFile(ctx.store, f) }, 'פתיחה'))))) : h('p', { class: 'muted' }, 'אין קבצים.'),
    { actions: r.archivedAt ? [] : [add] }))];
  },
});

/** ציר זמן תקשורת — לכרטיס לקוח / ספק / פרויקט */
export async function commsTimeline(store, filter, newHref) {
  const rows = (await store.list('communications')).filter(filter).sort((a, b) => ((a.at || '') < (b.at || '') ? 1 : -1));
  return section(`תקשורת (${rows.length})`, rows.length ? h('ol', { class: 'timeline' }, rows.slice(0, 20).map((c) => h('li', {},
    h('time', { datetime: c.at }, `${fmtDateTime(c.at)} · ${chLabel(c.channel)} · ${c.direction === 'in' ? 'נכנסת' : 'יוצאת'}${c.contactName ? ` · ${c.contactName}` : ''}`),
    h('a', { class: 'comm-text', href: `#/comms/${c.id}`, dir: 'auto' }, (c.translationHe || c.content || '').slice(0, 160))))) : h('p', { class: 'muted' }, 'אין תיעוד.'),
  { actions: [h('a', { class: 'btn btn-soft btn-sm', href: newHref }, icon('plus', 16), 'תיעוד')] });
}
