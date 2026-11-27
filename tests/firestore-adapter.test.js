/** בדיקת ה-Adapter של Firestore מול SDK מדומה (בלי רשת). בודק שהממשק זהה ושהשכבה העליונה עובדת עליו. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFirestoreAdapter } from '../js/data/adapters/firestore.js';
import { createStore } from '../js/data/store.js';
import { STORE_RULES } from '../js/data/rules-config.js';

function fakeSdk() {
  const data = new Map(); const files = new Map();
  const key = (c, id) => `${c}/${id}`;
  const snap = (k) => ({ exists: () => data.has(k), data: () => structuredClone(data.get(k)) });
  return {
    data,
    sdk: {
      collection: (db, c) => ({ c }),
      doc: (db, c, id) => ({ k: key(c, id) }),
      getDocs: async ({ c }) => ({ docs: [...data.entries()].filter(([k]) => k.startsWith(c + '/')).map(([k]) => snap(k)) }),
      getDoc: async ({ k }) => snap(k),
      setDoc: async ({ k }, v) => { if (JSON.stringify(v).includes('undefined')) throw new Error('undefined'); data.set(k, structuredClone(v)); },
      runTransaction: async (db, fn) => fn({ get: async ({ k }) => snap(k), set: ({ k }, v) => data.set(k, v) }),
      ref: (st, path) => ({ path, name: path.split('/').pop() }),
      uploadBytes: async (r, b) => files.set(r.path, b),
      getBlob: async (r) => { if (!files.has(r.path)) throw new Error('404'); return files.get(r.path); },
      listAll: async () => ({ items: [...files.keys()].map((p) => ({ name: p.split('/').pop() })) }),
    },
  };
}

test('Firestore adapter: יצירה, מספור, ארכיון, כללים, קבצים וגיבוי', async () => {
  const { sdk, data } = fakeSdk();
  const store = createStore(createFirestoreAdapter(sdk, { db: {}, storage: {} }), { rules: STORE_RULES });
  const c = await store.create('customers', { name: 'משה', email: undefined });
  const c2 = await store.create('customers', { name: 'דוד' });
  assert.equal(c.number, 'C-0001');
  assert.equal(c2.number, 'C-0002');
  assert.ok(data.has(`customers/${c.id}`));
  await store.update('customers', c.id, { status: 'active' });
  assert.equal((await store.get('customers', c.id)).status, 'active');
  await store.archive('customers', c2.id);
  assert.equal((await store.list('customers')).length, 1);
  const r = await store.create('customer_requests', { title: 'x', status: 'new' });
  await assert.rejects(() => store.update('customer_requests', r.id, { status: 'done' }), /אני בדקתי/);
  const meta = await store.saveFile(new Blob(['abc'], { type: 'text/plain' }));
  assert.equal(await (await store.getFile(meta.fileId)).text(), 'abc');
  assert.equal(await store.getFile('nope'), null);
  const backup = await store.exportAll();
  assert.equal(backup.data.__files.length, 1);
  assert.equal(backup.data.__counters.find((x) => x.key.startsWith('customers')).value, 2);
});

test('Firestore adapter: listWhere משתמש בשאילתה (query/where) כשה-SDK תומך', async () => {
  const { sdk } = fakeSdk();
  let queried = null;
  sdk.query = (coll, w) => ({ ...coll, w });
  sdk.where = (field, op, value) => ({ field, op, value });
  const origGetDocs = sdk.getDocs;
  sdk.getDocs = async (q) => {
    const snap = await origGetDocs(q);
    if (!q.w) return snap;
    queried = q.w;
    return { docs: snap.docs.filter((d) => d.data()[q.w.field] === q.w.value) };
  };
  const store = createStore(createFirestoreAdapter(sdk, { db: {}, storage: {} }));
  await store.create('whatsapp_messages', { chatId: 'a', seq: 0, messages: [] });
  await store.create('whatsapp_messages', { chatId: 'b', seq: 0, messages: [] });
  const rows = await store.listWhere('whatsapp_messages', 'chatId', 'a');
  assert.equal(rows.length, 1);
  assert.deepEqual(queried, { field: 'chatId', op: '==', value: 'a' });
});
