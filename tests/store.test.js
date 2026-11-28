import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/data/store.js';
import { createMemoryAdapter } from '../js/data/adapters/memory.js';

let tick = 0;
const clock = () => new Date(Date.UTC(2026, 10, 25, 10, 0, tick++)).toISOString();
const fresh = () => createStore(createMemoryAdapter(), { now: clock });

test('יצירת לקוח: מזהה, מספר עסקי, חותמות זמן', async () => {
  const s = fresh();
  const a = await s.create('customers', { name: '  משה אופק ', status: 'lead' });
  const b = await s.create('customers', { name: 'לקוח ב' });
  assert.ok(a.id);
  assert.equal(a.name, 'משה אופק');
  assert.equal(a.number, 'C-0001');
  assert.equal(b.number, 'C-0002');
  assert.ok(a.createdAt && a.updatedAt);
  assert.equal(a.archivedAt, null);
});

test('מספור פרויקטים לפי שנה', async () => {
  const s = fresh();
  const p = await s.create('projects', { name: 'משאפים' });
  assert.equal(p.number, 'P-2026-001');
});

test('לא ניתן לדרוס שדות מערכת', async () => {
  const s = fresh();
  const a = await s.create('customers', { name: 'א', id: 'hack', number: 'X', createdAt: '1999' });
  assert.notEqual(a.id, 'hack');
  assert.equal(a.number, 'C-0001');
  const u = await s.update('customers', a.id, { id: 'hack2', name: 'ב' });
  assert.equal(u.id, a.id);
});

test('עדכון נרשם ביומן עם ערכים לפני ואחרי', async () => {
  const s = fresh();
  const a = await s.create('customers', { name: 'א', status: 'lead' });
  await s.update('customers', a.id, { status: 'contacted' });
  await s.update('customers', a.id, { status: 'contacted' }); // ללא שינוי — לא נרשם
  const log = await s.activity('customers', a.id);
  assert.equal(log.length, 2);
  assert.equal(log[0].action, 'status');
  assert.deepEqual(log[0].changes.status, { from: 'lead', to: 'contacted' });
});

test('ארכיון במקום מחיקה, ושחזור', async () => {
  const s = fresh();
  const a = await s.create('customers', { name: 'א' });
  await s.archive('customers', a.id, 'בדיקה');
  assert.equal((await s.list('customers')).length, 0);
  assert.equal((await s.list('customers', { includeArchived: true })).length, 1);
  assert.ok(await s.get('customers', a.id));
  await s.restore('customers', a.id);
  assert.equal((await s.list('customers')).length, 1);
});

test('זיהוי כפילות לפי טלפון בפורמטים שונים', async () => {
  const s = fresh();
  await s.create('customers', { name: 'א', phone: '050-123-4567' });
  const d = await s.findDuplicates('customers', { phone: '+972 50 1234567' });
  assert.equal(d.length, 1);
  assert.deepEqual(d[0].fields, ['phone']);
  assert.equal((await s.findDuplicates('customers', { phone: '052-0000000' })).length, 0);
});

test('חיפוש לפי שם, עסק, טלפון', async () => {
  const s = fresh();
  await s.create('customers', { name: 'משה אופק', businessName: 'אופק שיווק', phone: '0501234567' });
  await s.create('customers', { name: 'דוד לוי', businessName: 'לוי בע"מ' });
  assert.equal((await s.search('customers', 'אופק')).length, 1);
  assert.equal((await s.search('customers', '050-123')).length, 1);
  assert.equal((await s.search('customers', 'C-0002')).length, 1);
  assert.equal((await s.search('customers', '')).length, 2);
  // אותיות סופיות: "אופק" ← "אופקים"
  await s.create('projects', { name: 'ייצור משאפים' });
  assert.equal((await s.search('projects', 'משאף')).length, 1);
});

test('כלל עסקי נאכף בשכבת הנתונים: בקשה לא נסגרת בלי "אני בדקתי"', async () => {
  const { STORE_RULES } = await import('../js/data/rules-config.js');
  const s = createStore(createMemoryAdapter(), { now: clock, rules: STORE_RULES });
  const r = await s.create('customer_requests', { title: 'שינוי צבע', status: 'new', requiresApproval: true });
  await s.update('customer_requests', r.id, { supplierClaimedAt: '2026-11-25' });
  await assert.rejects(() => s.update('customer_requests', r.id, { status: 'done' }), /אני בדקתי/);
  await assert.rejects(() => s.create('customer_requests', { title: 'x', status: 'done' }), /אני בדקתי/);
  await s.update('customer_requests', r.id, { verifiedByMeAt: '2026-11-26' });
  const done = await s.update('customer_requests', r.id, { status: 'done' });
  assert.equal(done.status, 'done');
});

test('גיבוי ושחזור — רק למערכת ריקה', async () => {
  const s = fresh();
  await s.create('customers', { name: 'א' });
  const backup = await s.exportAll();
  await assert.rejects(() => s.importAll(backup), /ריקה/);
  const t = fresh();
  await t.importAll(backup);
  assert.equal((await t.list('customers')).length, 1);
  const next = await t.create('customers', { name: 'ב' });
  assert.equal(next.number, 'C-0002'); // המונה שוחזר
});

test('saveFile מעביר את הקובץ דרך prepareFile (כיווץ תמונות) לפני בדיקת הגודל', async () => {
  const { createStore } = await import('../js/data/store.js');
  const { createMemoryAdapter } = await import('../js/data/adapters/memory.js');
  const big = new File(['x'.repeat(100)], 'big.jpg', { type: 'image/jpeg' });
  const store = createStore(createMemoryAdapter(), { prepareFile: async () => new File(['y'], 'big.jpg', { type: 'image/jpeg' }) });
  const meta = await store.saveFile(big, { maxBytes: 10 });
  assert.equal(meta.size, 1);
});
