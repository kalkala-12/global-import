/**
 * "תיק" = פנייה של לקוח (באוסף projects). המשתמש לא מנהל תיקים בעצמו:
 * מוצר חדש בכרטיס לקוח נכנס לתיק הפתוח האחרון שלו, ואם אין — נפתח תיק אוטומטית.
 * נבדק ב-tests/guided.test.js.
 */
import { localToday } from '../core/rules.js';

const INACTIVE = ['done', 'cancelled', 'frozen'];
const isOpen = (p) => !p.archivedAt && !INACTIVE.includes(p.status);

export async function customerFolders(store, customerId) {
  return (await store.listWhere('projects', 'customerId', customerId))
    .filter((p) => !p.archivedAt)
    .sort((a, b) => ((a.createdAt || '') < (b.createdAt || '') ? 1 : -1));
}

/** יוצר תיק חדש ללקוח. השם: שם הלקוח, ומהתיק השני "· פנייה N" */
export async function newFolder(store, customer, extra = {}) {
  const all = await store.listWhere('projects', 'customerId', customer.id);
  const name = extra.name || (all.length ? `${customer.name} · פנייה ${all.length + 1}` : customer.name);
  return store.create('projects', {
    status: 'requirements', urgency: 'normal', openedAt: localToday(), budgetCurrency: 'USD', allocationMethod: 'value',
    customerId: customer.id, ...extra, name,
  });
}

/** התיק הפתוח האחרון של הלקוח, או תיק חדש */
export async function ensureOpenFolder(store, customer) {
  const open = (await customerFolders(store, customer.id)).find(isOpen);
  return open || newFolder(store, customer);
}
