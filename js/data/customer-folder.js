/**
 * "תיק" = פנייה של לקוח (באוסף projects). המשתמש לא מנהל תיקים בעצמו:
 * מוצר חדש בכרטיס לקוח נכנס לתיק הפתוח האחרון שלו, ואם אין — נפתח תיק אוטומטית.
 * נבדק ב-tests/guided.test.js.
 */
import { localToday, specSnapshot } from '../core/rules.js';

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

/**
 * תיק שנרשם "במקום מוצר" (לפני 1.5.0 היה אפשר לפתוח פרויקט בלי מוצרים):
 * יש בו שם / סוג מוצר / כמות, אבל אין רשומת מוצר. מציגים אותו כמוצר ממתין.
 */
export function folderNeedsProduct(folder, productCount, customer) {
  if (productCount || folder.archivedAt) return false;
  const custom = folder.name && customer && folder.name.split(' · ')[0].trim() !== String(customer.name || '').trim();
  return Boolean(folder.productType || folder.plannedQty || folder.description || custom);
}

/** הופך תיק כזה למוצר: שם מסוג המוצר (או שם התיק), כמות, תיאור; התמונות של התיק משויכות למוצר */
export async function folderToProduct(store, folderId) {
  const f = await store.get('projects', folderId);
  if (!f) throw new Error('התיק לא נמצא');
  const nameHe = String(f.productType || f.name || 'מוצר').trim();
  const rec = await store.create('products', {
    nameHe, unit: 'pcs', projectId: f.id,
    ...(f.plannedQty ? { qty: Number(f.plannedQty) } : {}),
    ...(f.description ? { description: f.description } : {}),
  });
  await store.create('product_versions', { productId: rec.id, versionNo: 1, stage: 'initial', note: 'נוצר מהתיק', snapshot: specSnapshot(rec) });
  const docs = await store.listWhere('documents', 'projectId', f.id);
  for (const d of docs) if (!d.productId) await store.update('documents', d.id, { productId: rec.id });
  return rec;
}
