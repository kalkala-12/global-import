/*
 * Service Worker — מטרה אחת: לקבל שיתוף מהטלפון (Web Share Target).
 * כשמשתפים מ-WhatsApp (או מכל אפליקציה) אל "ניהול ייבוא", אנדרואיד שולח POST אל ./share-target.
 * כאן שומרים את הטקסט והקבצים בתיבת השיתוף (IndexedDB) ומעבירים למסך ‎#/whatsapp/share.
 * אין כאן מטמון של קבצי האתר — כך כל פריסה חדשה נטענת מיד.
 */
const DB = 'import-share-inbox';
const STORE = 'shares';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

function saveShare(item) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(item);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || !url.pathname.endsWith('/share-target')) return;
  event.respondWith((async () => {
    const back = (q) => Response.redirect(new URL(`./#/whatsapp/share${q}`, self.registration.scope).href, 303);
    try {
      const form = await event.request.formData();
      const files = form.getAll('files').filter((f) => f && typeof f === 'object' && f.size > 0)
        .map((f) => new File([f], f.name || 'shared', { type: f.type || '' }));
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      await saveShare({
        id, at: new Date().toISOString(),
        title: String(form.get('title') || ''), text: String(form.get('text') || ''), url: String(form.get('url') || ''),
        files,
      });
      return back(`?id=${id}`);
    } catch (e) {
      return back('?error=1');
    }
  })());
});
