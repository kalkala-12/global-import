/** בדיקות מול אמולטור Firebase הרשמי, עם ה-SDK האמיתי: ה-Adapter, מספור מקבילי, קבצים, גיבוי וכללי האבטחה. הרצה: ראו emulator/README.md */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeApp, deleteApp } from 'firebase/app';
import * as fs from 'firebase/firestore';
import * as st from 'firebase/storage';
import * as au from 'firebase/auth';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
const P = new URL('..', import.meta.url).href.replace(/\/$/, '');
const { createFirestoreAdapter } = await import(`${P}/js/data/adapters/firestore.js`);
const { createStore } = await import(`${P}/js/data/store.js`);
const { STORE_RULES } = await import(`${P}/js/data/rules-config.js`);
const projectId = 'demo-import';
const cfg = { apiKey: 'demo', authDomain: 'demo-import.firebaseapp.com', projectId, storageBucket: 'demo-import.appspot.com', appId: '1:1:web:1' };
let env; const apps = [];

async function client(name, email) {
  const app = initializeApp(cfg, name); apps.push(app);
  const auth = au.getAuth(app); au.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = fs.getFirestore(app); fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const storage = st.getStorage(app); st.connectStorageEmulator(storage, '127.0.0.1', 9199);
  let cred; try { cred = await au.createUserWithEmailAndPassword(auth, email, 'Passw0rd!x'); } catch { cred = await au.signInWithEmailAndPassword(auth, email, 'Passw0rd!x'); }
  // getBlob קיים רק בדפדפן; ב-Node משתמשים ב-getBytes. בדפדפן ה-Adapter משתמש ב-getBlob המקורי.
  const sdk = { ...fs, ...st, getBlob: async (r) => new Blob([await st.getBytes(r)]) };
  return { uid: cred.user.uid, db, storage, adapter: createFirestoreAdapter(sdk, { db, storage }) };
}
async function seedUser(uid, role, email) {
  await env.withSecurityRulesDisabled(async (c) => { await fs.setDoc(fs.doc(c.firestore(), 'users', uid), { role, email }); });
}
let owner, owner2, viewer, outsider;
before(async () => {
  env = await initializeTestEnvironment({ projectId,
    firestore: { host: '127.0.0.1', port: 8080, rules: readFileSync(new URL('../firebase/firestore.rules', import.meta.url), 'utf8') },
    storage: { host: '127.0.0.1', port: 9199, rules: readFileSync(new URL('../firebase/storage.rules', import.meta.url), 'utf8') } });
  owner = await client('owner', 'owner@test.local');
  owner2 = await client('owner2', 'owner@test.local'); // אותו משתמש, "מכשיר שני"
  viewer = await client('viewer', 'viewer@test.local');
  outsider = await client('outsider', 'out@test.local');
  await seedUser(owner.uid, 'owner', 'owner@test.local');
  await seedUser(viewer.uid, 'viewer', 'viewer@test.local');
});
after(async () => { for (const a of apps) await deleteApp(a); await env.cleanup(); });

test('בעלים: יצירה, עדכון, ארכיון, שליפה דרך ה-Store', async () => {
  const s = createStore(owner.adapter, { rules: STORE_RULES });
  const c = await s.create('customers', { name: 'משה', email: undefined });
  assert.match(c.number, /^C-\d{4}$/);
  await s.update('customers', c.id, { status: 'active' });
  assert.equal((await s.get('customers', c.id)).status, 'active');
  await s.archive('customers', c.id);
  assert.ok(!(await s.list('customers')).some((x) => x.id === c.id));
});

test('מספור רץ בלי כפילויות ביצירה מקבילה משני מכשירים', async () => {
  const a = createStore(owner.adapter, { rules: STORE_RULES });
  const b = createStore(owner2.adapter, { rules: STORE_RULES });
  const made = await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? a : b).create('suppliers', { name: 'ספק ' + i })));
  const nums = made.map((r) => r.number);
  assert.equal(new Set(nums).size, 10, nums.join(','));
});

test('קבצים: העלאה, הורדה, רשימה; דריסה נחסמת', async () => {
  const s = createStore(owner.adapter, { rules: STORE_RULES });
  const f = await s.saveFile(new Blob(['hello'], { type: 'text/plain' }));
  const id = f.fileId || f.id || f;
  const back = await s.getFile(id);
  assert.equal(await back.text(), 'hello');
  assert.ok((await owner.adapter.listFileIds()).includes(id));
  await assert.rejects(st.uploadBytes(st.ref(owner.storage, `files/${id}`), new Blob(['x'])));
});

test('גיבוי מלא כולל קבצים ומונים', async () => {
  const s = createStore(owner.adapter, { rules: STORE_RULES });
  const b = await s.exportAll();
  assert.ok(b.data.customers.length >= 1 && b.data.__counters.length >= 1 && b.data.__files.length >= 1);
});

test('צופה (viewer): קורא אבל לא כותב', async () => {
  assert.ok((await viewer.adapter.getAll('customers')).length >= 1);
  await assert.rejects(viewer.adapter.put('customers', { id: 'v1', name: 'x' }));
  await assert.rejects(viewer.adapter.nextSequence('customers:C'));
});

test('צופה לא יכול להעלות קבצים', async () => {
  await assert.rejects(viewer.adapter.putFile('viewer-file', new Blob(['x'])));
});

test('משתמש מחובר שלא באוסף users: אין גישה בכלל', async () => {
  await assert.rejects(outsider.adapter.getAll('customers'));
  await assert.rejects(outsider.adapter.put('customers', { id: 'o1', name: 'x' }));
  await assert.rejects(outsider.adapter.getFile('x').then((r) => { if (r === null) throw new Error('blocked'); }));
  await assert.rejects(fs.setDoc(fs.doc(outsider.db, 'users', outsider.uid), { role: 'owner' }));
});

test('אין מחיקה לאף אחד', async () => {
  const s = createStore(owner.adapter, { rules: STORE_RULES });
  const c = await s.create('customers', { name: 'למחיקה' });
  await assert.rejects(fs.deleteDoc(fs.doc(owner.db, 'customers', c.id)));
});

test('WhatsApp: ייבוא עם קבצים ומסמכים, שליפה בשאילתה (where), ומכשיר שני רואה את השיחה', async () => {
  const { parseChat } = await import(`${P}/js/core/whatsapp.js`);
  const { importChat, loadChatMessages } = await import(`${P}/js/data/whatsapp-import.js`);
  const s = createStore(owner.adapter, { rules: STORE_RULES });
  const proj = await s.create('projects', { name: 'פרויקט WhatsApp' });
  const text = '27/11/2026, 10:15 - Lin: Hello\n27/11/2026, 10:16 - Lin: IMG-20261127-WA0001.jpg (file attached)\nnew artwork\n27/11/2026, 10:17 - מוטי: תודה';
  const media = new Map([['IMG-20261127-WA0001.jpg', { size: 3, load: async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }) }]]);
  const parsed = parseChat(text, { fileNames: new Set(media.keys()) });
  const res = await importChat(s, { source: { text, media, chatFileName: 'WhatsApp Chat with Lin.txt' }, parsed, title: 'Lin', link: { projectId: proj.id }, myName: 'מוטי', saveDocs: true });
  assert.equal(res.added, 3);
  assert.equal(res.docsCreated, 1);
  const s2 = createStore(owner2.adapter, { rules: STORE_RULES });
  const msgs = await loadChatMessages(s2, res.chat.id);
  assert.equal(msgs.length, 3);
  assert.equal(msgs[1].text, 'new artwork');
  assert.equal((await s2.getFile(msgs[1].fileId)).size, 3);
  await assert.rejects(createStore(viewer.adapter).create('whatsapp_chats', { title: 'x' }));
  await assert.rejects(outsider.adapter.where('whatsapp_messages', 'chatId', res.chat.id));
});
