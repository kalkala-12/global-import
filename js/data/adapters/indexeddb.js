/**
 * Adapter ל-IndexedDB — שמירה מקומית בדפדפן עד לחיבור Firestore.
 * שים לב: הנתונים נשמרים במכשיר ובדפדפן הנוכחיים בלבד. לגיבוי: הגדרות ← ייצוא גיבוי.
 */
import { COLLECTIONS } from '../schema.js';

const DB_NAME = 'import-system';
const DB_VERSION = 4; // 2: product_versions · 3: _files · 4: whatsapp_chats, whatsapp_messages

function promisify(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function createIndexedDbAdapter() {
  if (!('indexedDB' in globalThis)) throw new Error('הדפדפן אינו תומך ב-IndexedDB');
  const open = indexedDB.open(DB_NAME, DB_VERSION);
  open.onupgradeneeded = () => {
    const db = open.result;
    for (const c of COLLECTIONS) if (!db.objectStoreNames.contains(c)) db.createObjectStore(c, { keyPath: 'id' });
    if (!db.objectStoreNames.contains('_counters')) db.createObjectStore('_counters', { keyPath: 'key' });
    if (!db.objectStoreNames.contains('_files')) db.createObjectStore('_files', { keyPath: 'id' });
  };
  const db = await promisify(open);

  const store = (name, mode = 'readonly') => db.transaction(name, mode).objectStore(name);

  // בקשה לשמירה קבועה (מונע מחיקה אוטומטית ע"י הדפדפן כשחסר מקום)
  try { await navigator.storage?.persist?.(); } catch { /* לא קריטי */ }

  return {
    async getAll(c) { return promisify(store(c).getAll()); },
    async get(c, id) { return promisify(store(c).get(id)); },
    async put(c, r) {
      const tx = db.transaction(c, 'readwrite');
      tx.objectStore(c).put(r);
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
    },
    /** מונה אטומי — קריאה וכתיבה באותה טרנזקציה */
    nextSequence(key) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction('_counters', 'readwrite');
        const os = tx.objectStore('_counters');
        let value;
        const g = os.get(key);
        g.onsuccess = () => { value = (g.result?.value || 0) + 1; os.put({ key, value }); };
        tx.oncomplete = () => resolve(value);
        tx.onerror = () => reject(tx.error);
      });
    },
    async exportCounters() { return promisify(store('_counters').getAll()); },
    /** קבצים (Blob) — נשמרים בנפרד מהרשומות */
    async putFile(id, blob) {
      const tx = db.transaction('_files', 'readwrite');
      tx.objectStore('_files').put({ id, blob });
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('אין מספיק מקום בדפדפן')); });
    },
    async getFile(id) { return (await promisify(store('_files').get(id)))?.blob || null; },
    async listFileIds() { return promisify(store('_files').getAllKeys()); },
    async importCounters(list) {
      const tx = db.transaction('_counters', 'readwrite');
      for (const c of list) tx.objectStore('_counters').put(c);
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    },
  };
}
