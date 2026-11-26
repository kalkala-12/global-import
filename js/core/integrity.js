/**
 * בדיקת תקינות נתונים — טהורה. מקבלת { [collection]: rows[] } ומחזירה רשימת בעיות.
 * לא מתקנת דבר בעצמה.
 */
import { moneyRecord } from './money.js';
import { canSetRequestStatus } from './rules.js';

const REFS = [
  ['projects', 'customerId', 'customers', 'פרויקט בלי לקוח קיים'],
  ['products', 'projectId', 'projects', 'מוצר בלי פרויקט קיים'],
  ['supplier_quotes', 'productId', 'products', 'הצעת ספק למוצר שלא קיים'],
  ['supplier_quotes', 'supplierId', 'suppliers', 'הצעת ספק מספק שלא קיים'],
  ['customer_requests', 'projectId', 'projects', 'בקשה בלי פרויקט קיים'],
  ['tasks', 'projectId', 'projects', 'משימה שמקושרת לפרויקט שלא קיים'],
  ['financial_transactions', 'projectId', 'projects', 'תנועה כספית לפרויקט שלא קיים'],
  ['shipments', 'projectId', 'projects', 'משלוח בלי פרויקט קיים'],
  ['documents', 'projectId', 'projects', 'מסמך בלי פרויקט קיים'],
  ['document_versions', 'documentId', 'documents', 'גרסת מסמך בלי מסמך'],
  ['orders', 'projectId', 'projects', 'הזמנה בלי פרויקט קיים'],
];

const norm = (v) => String(v || '').replace(/\D/g, '').replace(/^972/, '0');

export function checkIntegrity(data) {
  const issues = [];
  const ids = Object.fromEntries(Object.entries(data).map(([k, rows]) => [k, new Set((rows || []).map((r) => r.id))]));
  const add = (severity, collection, id, text) => issues.push({ severity, collection, id, text });

  for (const [coll, field, target, text] of REFS) {
    for (const r of data[coll] || []) if (r[field] && !ids[target]?.has(r[field])) add('error', coll, r.id, text);
  }
  // יותר מהצעה נבחרת אחת לאותו מוצר
  const selectedPerProduct = new Map();
  for (const q of data.supplier_quotes || []) if (q.status === 'selected' && !q.archivedAt) selectedPerProduct.set(q.productId, (selectedPerProduct.get(q.productId) || 0) + 1);
  for (const [pid, n] of selectedPerProduct) if (n > 1) add('error', 'products', pid, `יש ${n} הצעות "נבחרות" לאותו מוצר`);
  // תנועות כספיות: שער וסכום בשקלים עקביים
  for (const t of data.financial_transactions || []) {
    if (!Number.isSafeInteger(t.amountMinor)) { add('error', 'financial_transactions', t.id, 'סכום לא תקין'); continue; }
    if (t.currency !== 'ILS' && !t.rate6) { add('error', 'financial_transactions', t.id, 'תנועה במטבע זר בלי שער המרה'); continue; }
    try {
      const rec = moneyRecord(t.amountMinor, t.currency, t.rate6);
      if (rec.amountIlsMinor !== t.amountIlsMinor) add('error', 'financial_transactions', t.id, 'הסכום בשקלים אינו תואם לשער השמור');
    } catch { add('error', 'financial_transactions', t.id, 'מטבע או שער לא תקינים'); }
    if (['received', 'paid'].includes(t.status) && !t.paidDate) add('warn', 'financial_transactions', t.id, 'תנועה ששולמה בלי תאריך תשלום');
  }
  // בקשות שנסגרו בלי "אני בדקתי"
  for (const r of data.customer_requests || []) if (!canSetRequestStatus(r, r.status).ok) add('error', 'customer_requests', r.id, 'בקשה סגורה בלי אישור "אני בדקתי"');
  // לקוחות כפולים לפי טלפון
  const phones = new Map();
  for (const c of (data.customers || []).filter((x) => !x.archivedAt && x.phone)) {
    const k = norm(c.phone);
    if (phones.has(k)) add('warn', 'customers', c.id, `טלפון זהה ללקוח ${phones.get(k).name}`); else phones.set(k, c);
  }
  // הצעות ספק נבחרות שפג תוקפן
  return issues;
}
