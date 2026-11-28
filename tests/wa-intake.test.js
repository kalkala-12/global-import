import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/data/store.js';
import { createMemoryAdapter } from '../js/data/adapters/memory.js';
import { saveIntake } from '../js/data/wa-intake.js';

const fresh = () => createStore(createMemoryAdapter());
const file = (name) => ({ name, size: 3, load: async () => new Blob(['abc'], { type: 'image/jpeg' }) });

test('לקוח חדש + פרויקט + בקשות + משימות + תמונות', async () => {
  const store = fresh();
  const r = await saveIntake(store, {
    customer: { name: 'דני כהן', phone: '054-1234567', email: '' },
    project: { name: 'כוסות', productType: 'כוסות נייר', plannedQty: 2000, dueAt: '2027-01-15', description: '250 מ"ל' },
    requests: [{ title: 'לוגו בצבע אחד' }, { title: '' }],
    tasks: [{ title: 'לשלוח הצעה', dueAt: '' }],
    files: [file('a.jpg'), file('b.jpg')],
    summary: 'רוצה כוסות',
  });
  assert.equal(r.created, true);
  const c = await store.get('customers', r.customer.id);
  assert.equal(c.name, 'דני כהן'); assert.equal(c.status, 'lead'); assert.equal(c.email, undefined);
  const p = await store.get('projects', r.project.id);
  assert.equal(p.customerId, c.id); assert.equal(p.plannedQty, 2000); assert.match(p.description, /סיכום השיחה: רוצה כוסות/);
  assert.equal(r.requests, 1); assert.equal(r.tasks, 1); assert.equal(r.docs, 2);
  const docs = await store.list('documents');
  assert.equal(docs.length, 2); assert.ok(docs.every((d) => d.projectId === p.id && d.customerId === c.id));
  assert.equal((await store.list('whatsapp_chats')).length, 0, 'השיחה עצמה לא נשמרת');
});

test('לקוח קיים: ממלא רק שדות ריקים, ובלי פרויקט הקבצים לא נשמרים', async () => {
  const store = fresh();
  const old = await store.create('customers', { name: 'דני', phone: '050-0000000' });
  const r = await saveIntake(store, { customerId: old.id, customer: { name: 'דני כהן', phone: '054-1234567', email: 'd@x.com' }, files: [file('a.jpg')] });
  const c = await store.get('customers', old.id);
  assert.equal(c.name, 'דני'); assert.equal(c.phone, '050-0000000'); assert.equal(c.email, 'd@x.com');
  assert.deepEqual(r.filled, ['email']);
  assert.deepEqual(r.skippedFiles, ['a.jpg']);
  assert.equal((await store.list('customers')).length, 1);
});

test('לקוח חדש בלי שם — שגיאה', async () => {
  await assert.rejects(() => saveIntake(fresh(), { customer: { phone: '054-1234567' } }), /חסר שם/);
});

import { saveSupplierIntake } from '../js/data/wa-intake.js';

test('ספק חדש: שיוך לפרויקט, סיכום ביומן, משימה וקבצים', async () => {
  const store = fresh();
  const c = await store.create('customers', { name: 'משה' });
  const p = await store.create('projects', { name: 'משאפים', customerId: c.id });
  const r = await saveSupplierIntake(store, { supplier: { nameEn: 'Lin Factory', wechat: 'lin88' }, contactName: 'Lin', projectId: p.id,
    summaryText: 'דוגמה: 128 USD', tasks: [{ title: 'לבדוק משלוח' }], files: [file('pl.jpg')] });
  assert.equal(r.created, true); assert.equal(r.linked, true); assert.equal(r.docs, 1); assert.equal(r.tasks, 1);
  const comm = await store.get('communications', r.comm.id);
  assert.equal(comm.supplierId, r.supplier.id); assert.equal(comm.projectId, p.id); assert.equal(comm.customerId, c.id); assert.equal(comm.content, 'דוגמה: 128 USD');
  const again = await saveSupplierIntake(store, { supplierId: r.supplier.id, supplier: { nameEn: 'X', email: 'lin@x.cn' }, projectId: p.id });
  assert.equal(again.linked, false, 'לא משייך פעמיים'); assert.deepEqual(again.filled, ['email']); assert.equal(again.comm, null);
  assert.equal((await store.list('project_suppliers')).length, 1);
});

test('קליטה חוזרת של אותה שיחה לא שומרת את הקבצים שוב; ניקוי כפולים משאיר את הראשון', async () => {
  const { saveSupplierIntake } = await import('../js/data/wa-intake.js');
  const { duplicateDocuments } = await import('../js/data/documents-service.js');
  const store = fresh();
  const c = await store.create('customers', { name: 'דני' });
  const p = await store.create('projects', { name: 'משאפים', customerId: c.id });
  const r1 = await saveSupplierIntake(store, { supplier: { nameEn: 'Lin' }, projectId: p.id, files: [file('a.jpg'), file('b.jpg')] });
  const r2 = await saveSupplierIntake(store, { supplierId: r1.supplier.id, projectId: p.id, files: [file('a.jpg'), file('b.jpg'), file('c.jpg')] });
  assert.equal(r1.docs, 2); assert.equal(r2.docs, 1); assert.equal(r2.alreadyThere, 2);
  assert.equal((await store.list('documents')).length, 3);
  // כפולים שנוצרו לפני התיקון
  const old = await store.create('documents', { projectId: p.id, title: 'a.jpg' });
  const dups = duplicateDocuments(await store.list('documents'));
  assert.deepEqual(dups.map((d) => d.id), [old.id]);
});
