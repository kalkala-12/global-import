/**
 * איחוד לקוח כפול: אותו אדם נפתח פעמיים (למשל פעם ידנית ופעם מ-WhatsApp),
 * והמוצרים נשארו על הכרטיס השני. מעבירים הכול לכרטיס אחד, והכפול עובר לארכיון.
 * נבדק ב-tests/guided.test.js.
 */
import { COLLECTIONS } from './schema.js';

const normName = (s) => String(s || '').replace(/["'״׳.,\-]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const normPhone = (s) => { const d = String(s || '').replace(/\D/g, ''); return d.length >= 9 ? d.slice(-9) : ''; };

/** לקוחות אחרים שנראים כמו אותו אדם: אותו שם, או אותו טלפון / WhatsApp */
export function findTwins(customers, c) {
  const name = normName(c.name);
  const phones = new Set([normPhone(c.phone), normPhone(c.whatsapp)].filter(Boolean));
  return customers.filter((x) => x.id !== c.id && (
    (name && normName(x.name) === name)
    || [normPhone(x.phone), normPhone(x.whatsapp)].some((p) => p && phones.has(p))));
}

const SKIP = new Set(['customers', 'activity_logs', 'whatsapp_messages', 'users', 'settings', 'exchange_rates']);
const FILL = ['contactName', 'phone', 'whatsapp', 'email', 'city', 'address', 'companyId', 'businessName', 'source', 'notes'];

/** מעביר לכרטיס keepId כל מה ששייך ל-dupId, משלים פרטים חסרים, ומעביר את הכפול לארכיון */
export async function mergeCustomers(store, keepId, dupId, onProgress = () => {}) {
  if (keepId === dupId) throw new Error('זה אותו לקוח');
  const keep = await store.get('customers', keepId);
  const dup = await store.get('customers', dupId);
  if (!keep || !dup) throw new Error('הלקוח לא נמצא');
  let moved = 0;
  for (const coll of COLLECTIONS) {
    if (SKIP.has(coll)) continue;
    const rows = await store.listWhere(coll, 'customerId', dupId, { includeArchived: true });
    for (const r of rows) {
      onProgress(`מעביר… ${++moved}`);
      await store.update(coll, r.id, { customerId: keepId });
    }
  }
  const patch = {};
  for (const k of FILL) if (!keep[k] && dup[k]) patch[k] = dup[k];
  if (Object.keys(patch).length) await store.update('customers', keepId, patch);
  if (!dup.archivedAt) await store.archive('customers', dupId, `אוחד לתוך ${keep.number || keep.name}`);
  return { moved };
}
