/**
 * תיבת שיתוף: מה ששותף לאפליקציה מהטלפון (Web Share Target) נשמר כאן זמנית על ידי sw.js,
 * עד שבוחרים מה לעשות איתו. זה אחסון זמני של המכשיר, לא נתוני העסק — לכן מותר לפנות ממנו פריט שטופל.
 * אותו מבנה בדיוק נכתב ב-sw.js (קובץ Service Worker רגיל, שאינו יכול לייבא מודול זה).
 */
const DB = 'import-share-inbox';
const STORE = 'shares';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function run(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const out = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(out?.result ?? out); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export const listShares = async () => ((await run('readonly', (s) => s.getAll())) || []).sort((a, b) => (a.at < b.at ? 1 : -1));
export const getShare = (id) => run('readonly', (s) => s.get(id));
export const removeShare = (id) => run('readwrite', (s) => s.delete(id));
/** לבדיקות ולמצב שבו אין Service Worker: הוספה ידנית */
export const addShare = (item) => run('readwrite', (s) => s.put(item));
