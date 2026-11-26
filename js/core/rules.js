/**
 * כללים עסקיים טהורים (ללא DOM וללא מסד נתונים) — נבדקים ב-tests/rules.test.js
 */

/* ---------- בקשות לקוח: מנגנון אישורים ---------- */

/** סטטוסים שסוגרים בקשה כ"טופלה" */
export const REQUEST_CLOSING = ['approved', 'done'];
export const REQUEST_FINAL = ['approved', 'done', 'rejected', 'cancelled'];

/**
 * האם מותר להעביר בקשה לסטטוס?
 * שלושה שלבים נפרדים: הספק דיווח שבוצע / אני בדקתי / הלקוח אישר.
 * דיווח ספק לעולם אינו מספיק. בקשה שדורשת אישור נסגרת רק אחרי "אני בדקתי".
 */
export function canSetRequestStatus(request, nextStatus) {
  if (!REQUEST_CLOSING.includes(nextStatus)) return { ok: true };
  if (request.requiresApproval !== false && !request.verifiedByMeAt) {
    return { ok: false, reason: 'הבקשה דורשת אישור — יש לסמן "אני בדקתי" לפני סגירה. דיווח הספק לבדו אינו מספיק.' };
  }
  return { ok: true };
}

/** תיאור מצב האישורים לתצוגה */
export function approvalState(r) {
  return [
    { key: 'supplierClaimedAt', label: 'הספק דיווח שבוצע', at: r.supplierClaimedAt || null },
    { key: 'verifiedByMeAt', label: 'אני בדקתי', at: r.verifiedByMeAt || null },
    { key: 'customerApprovedAt', label: 'הלקוח אישר', at: r.customerApprovedAt || null },
  ];
}

/* ---------- משימות: שיוך לתצוגות ---------- */

const TASK_CLOSED = ['done', 'cancelled'];
export const isTaskOpen = (t) => !TASK_CLOSED.includes(t.status);

const addDays = (isoDate, n) => {
  const d = new Date(isoDate + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * מחזיר את "הדלי" של משימה ביחס להיום (YYYY-MM-DD מקומי).
 * closed | overdue | today | tomorrow | week | later | nodate
 */
export function taskBucket(task, today) {
  if (!isTaskOpen(task)) return 'closed';
  const due = (task.dueAt || '').slice(0, 10);
  if (!due) return 'nodate';
  if (due < today) return 'overdue';
  if (due === today) return 'today';
  if (due === addDays(today, 1)) return 'tomorrow';
  if (due <= addDays(today, 7)) return 'week';
  return 'later';
}

export const TASK_VIEWS = [
  { key: 'open', label: 'פתוחות', test: (t) => isTaskOpen(t) },
  { key: 'today', label: 'היום', test: (t, today) => taskBucket(t, today) === 'today' },
  { key: 'tomorrow', label: 'מחר', test: (t, today) => taskBucket(t, today) === 'tomorrow' },
  { key: 'week', label: 'השבוע', test: (t, today) => ['today', 'tomorrow', 'week'].includes(taskBucket(t, today)) },
  { key: 'overdue', label: 'באיחור', test: (t, today) => taskBucket(t, today) === 'overdue' },
  { key: 'supplier', label: 'ממתינות לספק', test: (t) => t.status === 'awaiting_supplier' },
  { key: 'customer', label: 'ממתינות ללקוח', test: (t) => t.status === 'awaiting_customer' },
  { key: 'done', label: 'הושלמו', test: (t) => t.status === 'done' },
];

/** מקומי (לא UTC) — כדי ש"היום" יהיה היום בישראל */
export function localToday(d = new Date()) {
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

/* ---------- ספקים: דירוג ---------- */
export function ratingAverage(ratings = {}) {
  const vals = Object.values(ratings).filter((v) => Number.isInteger(v) && v >= 1 && v <= 5);
  if (!vals.length) return null;
  return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
}

/* ---------- גרסאות מפרט ---------- */
export const SPEC_FIELDS = ['nameHe', 'nameEn', 'description', 'category', 'specs', 'qty', 'unit', 'colors', 'dimensions',
  'materials', 'packaging', 'customizations', 'standards', 'customerNotes'];

export function specSnapshot(product) {
  return Object.fromEntries(SPEC_FIELDS.map((k) => [k, product[k] ?? null]));
}

/** השוואה בין שתי גרסאות: אילו שדות השתנו */
export function specDiff(a = {}, b = {}) {
  return SPEC_FIELDS.filter((k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null));
}

export function nextVersionNo(versions) {
  return versions.reduce((m, v) => Math.max(m, v.versionNo || 0), 0) + 1;
}
