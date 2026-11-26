/** משימות ותזכורות: תצוגות לפי תאריך, סימון מהיר כהושלמה, הוספה מהירה. */
import { h, fmtDate } from '../ui/dom.js';
import { statusBadge, toast } from '../ui/components.js';
import { makeEntity, modalForm, REF_LABEL, refLink } from '../ui/entity.js';
import { PRIORITY } from '../data/schema.js';
import { TASK_VIEWS, taskBucket, localToday, isTaskOpen } from '../core/rules.js';
import { RECURRENCE } from '../core/automation-rules.js';

const prLabel = (k) => PRIORITY.find((p) => p.key === k)?.label || '—';

/** הלקוח של משימה שמקושרת לפרויקט נגזר מהפרויקט — מקור אמת אחד */
export async function linkTaskToProject(data, store) {
  if (data.projectId) {
    const p = await store.get('projects', data.projectId);
    if (p) data.customerId = p.customerId;
  }
  return data;
}

const statusPatch = (status) => ({ completedAt: status === 'done' ? new Date().toISOString() : null });

export const tasks = makeEntity({
  collection: 'tasks',
  route: 'tasks',
  title: 'משימות',
  singular: 'משימה',
  newLabel: 'משימה חדשה',
  createLabel: 'יצירת משימה',
  searchPlaceholder: 'חיפוש משימה…',
  statusCollection: 'tasks',
  mainLabel: (r) => r.title,
  mainSub: (r, refs) => {
    const p = refs.projects?.get(r.projectId);
    const c = refs.customers?.get(r.customerId);
    const s = refs.suppliers?.get(r.supplierId);
    return [p ? p.name : c?.name, s ? REF_LABEL.suppliers(s) : null].filter(Boolean).join(' · ');
  },
  cardSub: (r, refs) => h('span', {}, ' ', r.projectId ? refLink(refs, 'projects', r.projectId) : refLink(refs, 'customers', r.customerId), ' '),
  defaults: () => ({ status: 'new', priority: 'normal', dueAt: localToday() }),
  views: TASK_VIEWS,
  dateField: 'dueAt', dateLabel: 'תאריך יעד',
  defaultView: 'open',
  defaultSort: 'due',
  sortOptions: [['due', 'תאריך יעד'], ['priority', 'עדיפות'], ['updated', 'עודכן לאחרונה']],
  sorters: {
    due: (a, b) => ((a.dueAt || '9999') > (b.dueAt || '9999') ? 1 : (a.dueAt || '9999') < (b.dueAt || '9999') ? -1 : 0),
    priority: (a, b) => PRIORITY.findIndex((p) => p.key === b.priority) - PRIORITY.findIndex((p) => p.key === a.priority),
  },
  rowLead: (r, ctx, refresh) => {
    const done = r.status === 'done';
    const cb = h('input', { type: 'checkbox', class: 'task-check', checked: done || null, disabled: r.archivedAt || r.status === 'cancelled' ? true : null, 'aria-label': done ? 'סמן כלא הושלמה' : 'סמן כהושלמה' });
    cb.addEventListener('change', async () => {
      const status = cb.checked ? 'done' : 'in_progress';
      await ctx.store.update('tasks', r.id, { status, ...statusPatch(status) });
      toast(cb.checked ? 'המשימה הושלמה' : 'המשימה נפתחה מחדש');
      refresh();
    });
    return cb;
  },
  columns: [
    { label: 'יעד', value: (r, refs, today) => {
      if (!r.dueAt) return '—';
      const b = taskBucket(r, today);
      if (b === 'overdue') return h('span', { class: 'badge badge-danger' }, `באיחור · ${fmtDate(r.dueAt)}`);
      if (b === 'today') return h('span', { class: 'badge badge-warn' }, 'היום');
      return fmtDate(r.dueAt);
    } },
    { label: 'עדיפות', value: (r) => (['high', 'critical'].includes(r.priority) ? h('span', { class: 'badge badge-danger' }, prLabel(r.priority)) : prLabel(r.priority)), mobile: false },
  ],
  extraRefs: ['customers'],
  fields: [
    { name: 'title', label: 'שם המשימה', required: true, full: true },
    { name: 'dueAt', label: 'תאריך יעד', type: 'date' },
    { name: 'priority', label: 'עדיפות', type: 'select', options: PRIORITY },
    { name: 'status', label: 'סטטוס', type: 'status', statusCollection: 'tasks' },
    { name: 'projectId', label: 'פרויקט', type: 'ref', ref: 'projects' },
    { name: 'customerId', label: 'לקוח', type: 'ref', ref: 'customers', hint: 'אם נבחר פרויקט — הלקוח נקבע לפי הפרויקט' },
    { name: 'supplierId', label: 'ספק', type: 'ref', ref: 'suppliers' },
    { name: 'productId', label: 'מוצר', type: 'ref', ref: 'products' },
    { name: 'recurrence', label: 'משימה חוזרת', type: 'select', options: RECURRENCE, hint: 'כשהמשימה תסומן כהושלמה — תיווצר הבאה בתור' },
    { name: 'description', label: 'תיאור', type: 'textarea', full: true },
    { name: 'notes', label: 'הערות', type: 'textarea', full: true },
  ],
  detailFields: ['dueAt', 'priority', 'projectId', 'customerId', 'supplierId', 'productId', 'recurrence'],
  extraLabels: { completedAt: 'תאריך השלמה' },
  beforeSave: async (data, ctx, existing) => {
    await linkTaskToProject(data, ctx.store);
    if (data.status !== existing?.status) Object.assign(data, statusPatch(data.status));
    return data;
  },
  onStatusPatch: (status) => statusPatch(status),
  cardTop: (r) => (r.completedAt ? h('p', { class: 'notice notice-ok' }, `הושלמה ב-${fmtDate(r.completedAt)}`) : null),
  cardSections: async (r, ctx) => {
    if (!r.requestId) return [];
    const q = await ctx.store.get('customer_requests', r.requestId);
    return q ? [h('p', { class: 'notice' }, 'נוצרה מתוך בקשת לקוח: ', h('a', { class: 'link', href: `#/requests/${q.id}` }, q.title), ' ', statusBadge('customer_requests', q.status))] : [];
  },
});

/** הוספה מהירה מכל מסך (כפתור + בנייד) */
export async function quickAddTask(ctx, preset = {}) {
  const projects = (await ctx.store.list('projects')).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  modalForm({
    title: 'משימה מהירה',
    fields: [
      { name: 'title', label: 'מה צריך לעשות?', required: true, full: true },
      { name: 'dueAt', label: 'עד מתי', type: 'date' },
      { name: 'projectId', label: 'פרויקט', type: 'select', allowEmpty: true, options: projects.map((p) => ({ key: p.id, label: REF_LABEL.projects(p) })) },
    ],
    values: { dueAt: localToday(), ...preset },
    submitLabel: 'הוספה',
    onSave: async (d) => {
      const data = await linkTaskToProject({ title: d.title, dueAt: d.dueAt, projectId: d.projectId || null, status: 'new', priority: 'normal' }, ctx.store);
      await ctx.store.create('tasks', data);
      toast('המשימה נוספה');
      ctx.refreshView?.();
    },
  });
}

export { isTaskOpen };
