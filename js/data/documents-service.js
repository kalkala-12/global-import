/**
 * מסמכים עם גרסאות — פעולות על הנתונים בלבד (בלי מסך), כדי שגם ייבוא WhatsApp וגם מסך ההעלאה ישתמשו באותו כלל:
 * כל קובץ הוא גרסה חדשה, וגרסה קודמת לא נדרסת.
 */
import { nextVersionNo } from '../core/rules.js';

export function guessDocType(name = '', mime = '') {
  const n = name.toLowerCase();
  if (/\.(ai|cdr|eps|psd|svg)$/.test(n)) return 'graphic';
  if (mime.startsWith('image/')) return 'photo';
  if (mime.startsWith('video/')) return 'video';
  if (/invoice|חשבונית|\binv\b|pi[-_ ]?\d/i.test(n)) return 'invoice';
  if (/quot|הצעת/i.test(n)) return 'quote';
  if (/\b(bl|b\/l|awb|packing)\b|bill of lading|שטר/i.test(n)) return 'shipping';
  return 'other';
}

/** מוסיף גרסה למסמך קיים. meta = תוצאת store.saveFile */
export async function addDocumentVersion(store, doc, meta, { label = '', notes = '', extra = {} } = {}) {
  const versions = await store.listWhere('document_versions', 'documentId', doc.id, { includeArchived: true });
  const versionNo = nextVersionNo(versions);
  const v = await store.create('document_versions', {
    documentId: doc.id, projectId: doc.projectId, versionNo, label, notes, ...meta, approved: false, sentToSupplier: false, ...extra,
  });
  await store.update('documents', doc.id, { currentVersionNo: versionNo, currentFileName: meta.fileName, lastUploadAt: new Date().toISOString() });
  return v;
}

/** מסמך חדש + גרסה 1 */
export async function createDocumentWithVersion(store, { projectId, title, type, productId = null, supplierId = null, customerId = null, source = null, chatId = null }, meta, opts = {}) {
  if (!projectId) throw new Error('מסמך חייב להיות משויך לפרויקט');
  const doc = await store.create('documents', { projectId, title, type: type || guessDocType(meta.fileName, meta.mime), productId, supplierId, customerId, source, chatId });
  const version = await addDocumentVersion(store, doc, meta, opts);
  return { document: doc, version };
}

/**
 * מסמכים כפולים באותו פרויקט: אותו שם, אותו מקור (למשל אותה תמונה שנקלטה מ-WhatsApp פעמיים).
 * מחזיר את העותקים המיותרים. המסמך הוותיק ביותר נשאר.
 */
export function duplicateDocuments(docs) {
  const groups = new Map();
  for (const d of docs) {
    if (d.archivedAt || !d.title) continue;
    const key = `${d.projectId}\u0000${d.title}\u0000${d.productId || ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(d);
  }
  const extra = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    extra.push(...list.slice(1));
  }
  return extra;
}

/** שמות המסמכים שכבר קיימים בפרויקט (לדילוג על קובץ שכבר נקלט) */
export async function existingDocTitles(store, projectId) {
  if (!projectId) return new Set();
  return new Set((await store.listWhere('documents', 'projectId', projectId)).map((d) => d.title));
}
