/**
 * כללי אוטומציה — טהורים. מקבלים אירוע שינוי ומחזירים "הצעות פעולה" פנימיות בלבד
 * (יצירת משימה / עדכון סטטוס פנימי). אין כאן שליחת הודעות ואין פעולות כספיות.
 * המנוע (js/automations.js) מחליט לפי ההגדרות: כבוי / לשאול / אוטומטי.
 */

export const AUTOMATIONS = [
  { key: 'newCustomerTask', label: 'נוצר לקוח חדש → משימת יצירת קשר', default: 'ask' },
  { key: 'quoteSentFollowup', label: 'נשלחה הצעת מחיר ללקוח → תזכורת מעקב', default: 'auto', days: 3 },
  { key: 'projectTemplate', label: 'נוצר פרויקט → רשימת משימות בסיסית', default: 'ask' },
  { key: 'supplierFollowup', label: 'בקשה נשלחה לספק / ממתין להצעת ספק → תזכורת', default: 'auto', days: 3 },
  { key: 'sampleApprovedAdvance', label: 'הלקוח אישר בקשה בשלב דוגמיות → הצעה להתקדם להכנה לייצור', default: 'ask' },
  { key: 'shipmentDepartedTask', label: 'משלוח יצא → משימת מעקב שילוח', default: 'auto' },
  { key: 'recurringTasks', label: 'משימה חוזרת הושלמה → יצירת המופע הבא', default: 'auto' },
];

export const DEFAULT_TEMPLATE = ['בירור דרישות ומפרט מול הלקוח', 'חיפוש ספקים מתאימים', 'בקשת הצעות מחיר מספקים', 'השוואת הצעות ובחירה', 'שליחת הצעת מחיר ללקוח'];

export const RECURRENCE = [
  { key: '', label: 'ללא' }, { key: 'daily', label: 'כל יום' }, { key: 'every3', label: 'כל 3 ימים' },
  { key: 'weekly', label: 'כל שבוע' }, { key: 'biweekly', label: 'כל שבועיים' }, { key: 'monthly', label: 'כל חודש' },
];

export function addDays(isoDate, n) {
  const d = new Date((isoDate || '').slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function nextDue(dueAt, recurrence, today) {
  const base = dueAt && dueAt > today ? dueAt : today;
  switch (recurrence) {
    case 'daily': return addDays(base, 1);
    case 'every3': return addDays(base, 3);
    case 'weekly': return addDays(base, 7);
    case 'biweekly': return addDays(base, 14);
    case 'monthly': {
      // אותו יום בחודש הבא; אם אין כזה (31 בפברואר) — היום האחרון בחודש
      const [y, m, d] = base.split('-').map(Number);
      const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
    }
    default: return null;
  }
}

export function settingsWithDefaults(saved = {}) {
  const out = {};
  for (const a of AUTOMATIONS) out[a.key] = { mode: saved[a.key]?.mode || a.default, days: saved[a.key]?.days ?? a.days };
  out.template = Array.isArray(saved.template) && saved.template.length ? saved.template : DEFAULT_TEMPLATE;
  return out;
}

/**
 * מחזיר רשימת פעולות מוצעות לאירוע.
 * evt: { type: 'create'|'update', collection, record, prev }
 * פעולה: { automation, prompt, tasks: [taskData], update?: { collection, id, patch } }
 * לכל משימה autoKey — כדי לא ליצור כפילויות.
 */
export function proposeActions(evt, settings, today) {
  const s = settingsWithDefaults(settings);
  const r = evt.record;
  const prev = evt.prev || {};
  const changed = (k) => evt.type === 'update' && prev[k] !== r[k];
  const out = [];
  const on = (k) => s[k].mode !== 'off';

  if (evt.collection === 'customers' && evt.type === 'create' && on('newCustomerTask')) {
    out.push({ automation: 'newCustomerTask', prompt: `ליצור משימת "יצירת קשר" עם ${r.name}?`,
      tasks: [{ title: `יצירת קשר עם ${r.name}`, customerId: r.id, dueAt: today, priority: 'normal', status: 'new', autoKey: `contact:${r.id}` }] });
  }
  if (evt.collection === 'customer_quotes' && changed('status') && r.status === 'sent' && on('quoteSentFollowup')) {
    out.push({ automation: 'quoteSentFollowup', prompt: `ליצור תזכורת מעקב להצעה ${r.number}?`,
      tasks: [{ title: `מעקב אחרי הצעת מחיר ${r.number}`, projectId: r.projectId, customerId: r.customerId, dueAt: addDays(today, s.quoteSentFollowup.days || 3), status: 'awaiting_customer', priority: 'normal', autoKey: `quote-followup:${r.id}` }] });
  }
  if (evt.collection === 'projects' && evt.type === 'create' && on('projectTemplate')) {
    out.push({ automation: 'projectTemplate', prompt: `ליצור רשימת משימות בסיסית (${s.template.length}) לפרויקט "${r.name}"?`,
      tasks: s.template.map((title, i) => ({ title, projectId: r.id, customerId: r.customerId, dueAt: addDays(today, i + 1), status: 'new', priority: 'normal', autoKey: `template:${r.id}:${i}` })) });
  }
  if (evt.collection === 'customer_requests' && changed('status') && ['sent_to_supplier', 'awaiting_supplier'].includes(r.status) && on('supplierFollowup')) {
    out.push({ automation: 'supplierFollowup', prompt: `ליצור תזכורת מעקב מול הספק על "${r.title}"?`,
      tasks: [{ title: `תזכורת לספק: ${r.title}`, projectId: r.projectId, supplierId: r.supplierId || null, requestId: r.id, dueAt: addDays(today, s.supplierFollowup.days || 3), status: 'awaiting_supplier', priority: 'normal', autoKey: `req-supplier:${r.id}` }] });
  }
  if (evt.collection === 'projects' && changed('status') && r.status === 'awaiting_supplier_quote' && on('supplierFollowup')) {
    out.push({ automation: 'supplierFollowup', prompt: 'ליצור תזכורת לקבלת הצעות מחיר מספקים?',
      tasks: [{ title: `תזכורת: לקבל הצעות מחיר מספקים — ${r.name}`, projectId: r.id, customerId: r.customerId, dueAt: addDays(today, s.supplierFollowup.days || 3), status: 'awaiting_supplier', priority: 'normal', autoKey: `project-quote:${r.id}` }] });
  }
  if (evt.collection === 'customer_requests' && changed('customerApprovedAt') && r.customerApprovedAt && on('sampleApprovedAdvance') && evt.project?.status === 'sampling') {
    out.push({ automation: 'sampleApprovedAdvance', askAlways: true, prompt: `הלקוח אישר את "${r.title}". להעביר את הפרויקט "${evt.project.name}" לשלב "הכנה לייצור"?`,
      tasks: [], update: { collection: 'projects', id: r.projectId, patch: { status: 'pre_production' } } });
  }
  if (evt.collection === 'shipments' && changed('status') && ['departed', 'in_transit'].includes(r.status) && !['departed', 'in_transit'].includes(prev.status) && on('shipmentDepartedTask')) {
    out.push({ automation: 'shipmentDepartedTask', prompt: `המשלוח ${r.number} יצא. ליצור משימת מעקב?`,
      tasks: [{ title: `מעקב משלוח ${r.number}${r.trackingNumber ? ` (${r.trackingNumber})` : ''}`, projectId: r.projectId, shipmentId: r.id, dueAt: r.etaDate || addDays(today, 7), status: 'new', priority: 'normal', autoKey: `ship:${r.id}` }] });
  }
  if (evt.collection === 'tasks' && changed('status') && r.status === 'done' && r.recurrence && on('recurringTasks')) {
    const due = nextDue(r.dueAt, r.recurrence, today);
    if (due) {
      const { id, number, createdAt, updatedAt, createdBy, updatedBy, archivedAt, completedAt, status, autoKey, ...rest } = r;
      out.push({ automation: 'recurringTasks', prompt: `ליצור את המופע הבא של "${r.title}" (${due})?`,
        tasks: [{ ...rest, dueAt: due, status: 'new', previousTaskId: r.id, autoKey: `recur:${r.id}` }] });
    }
  }
  return out;
}
