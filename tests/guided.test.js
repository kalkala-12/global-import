import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/data/store.js';
import { createMemoryAdapter } from '../js/data/adapters/memory.js';
import { STORE_RULES } from '../js/data/rules-config.js';
import { saveCustomerFlow, saveSupplierQuoteFlow, saveSupplierOnly, saveProjectUpdate } from '../js/data/guided.js';
import { matchIntents } from '../js/core/intent.js';

const fresh = () => createStore(createMemoryAdapter(), { rules: STORE_RULES });

test('לקוח חדש מזמין: לקוח + פרויקט + 2 מוצרים עם גרסת מפרט + בקשות + משימות + תיעוד', async () => {
  const store = fresh();
  const r = await saveCustomerFlow(store, {
    customer: { name: 'דני כהן', phone: '054-1234567' },
    project: { name: 'כוסות לאירוע', dueAt: '2027-02-01', urgency: 'high' },
    products: [{ nameHe: 'כוס נייר', qty: 2000, unit: 'pcs' }, { nameHe: 'מכסה', qty: 500 }, { nameHe: '' }],
    requests: [{ title: 'לוגו בצבע אחד' }, { title: '' }],
    tasks: [{ title: 'לבקש הצעות מספקים', dueAt: '2026-11-29' }],
    summary: 'התקשר, רוצה כוסות', channel: 'phone',
  });
  assert.equal(r.customerCreated, true); assert.equal(r.projectCreated, true);
  const p = await store.get('projects', r.project.id);
  assert.equal(p.customerId, r.customer.id); assert.equal(p.plannedQty, 2500); assert.equal(p.productType, 'כוס נייר, מכסה'); assert.equal(p.urgency, 'high');
  const prods = await store.list('products');
  assert.equal(prods.length, 2); assert.ok(prods.every((x) => x.projectId === p.id));
  assert.equal((await store.list('product_versions')).length, 2);
  const reqs = await store.list('customer_requests');
  assert.equal(reqs.length, 1); assert.equal(reqs[0].projectId, p.id); assert.equal(reqs[0].productId, null);
  const tasks = await store.list('tasks');
  assert.equal(tasks.length, 1); assert.equal(tasks[0].projectId, p.id); assert.equal(tasks[0].customerId, r.customer.id);
  const comms = await store.list('communications');
  assert.equal(comms.length, 1); assert.equal(comms[0].customerId, r.customer.id); assert.equal(comms[0].projectId, p.id);
});

test('לקוח קיים, מוצר נוסף לפרויקט קיים: לא נוצר לקוח או פרויקט חדש, ושום ערך לא נדרס', async () => {
  const store = fresh();
  const c = await store.create('customers', { name: 'דני', phone: '050-0000000' });
  const p = await store.create('projects', { name: 'כוסות', customerId: c.id, status: 'sourcing' });
  const r = await saveCustomerFlow(store, { customerId: c.id, customer: { name: 'שם אחר', email: 'd@x.com' }, projectId: p.id, products: [{ nameHe: 'צלחת', qty: 100 }] });
  assert.equal(r.customerCreated, false); assert.equal(r.projectCreated, false);
  assert.equal((await store.list('customers')).length, 1); assert.equal((await store.list('projects')).length, 1);
  const cc = await store.get('customers', c.id);
  assert.equal(cc.name, 'דני'); assert.equal(cc.email, 'd@x.com');
  assert.equal((await store.list('products'))[0].projectId, p.id);
});

test('פרויקט של לקוח אחר נדחה; לקוח בלי שם נדחה', async () => {
  const store = fresh();
  const a = await store.create('customers', { name: 'א' });
  const b = await store.create('customers', { name: 'ב' });
  const p = await store.create('projects', { name: 'x', customerId: b.id });
  await assert.rejects(saveCustomerFlow(store, { customerId: a.id, projectId: p.id, products: [{ nameHe: 'y' }] }), /לקוח אחר/);
  await assert.rejects(saveCustomerFlow(store, { customer: { phone: '1' } }), /חסר שם/);
});

test('רק לקוח: בלי פרויקט, משימה מקושרת ללקוח', async () => {
  const store = fresh();
  const r = await saveCustomerFlow(store, { customer: { name: 'רותי', source: 'referral' }, tasks: [{ title: 'לחזור ללקוח' }] });
  assert.equal(r.project, null);
  assert.equal((await store.list('projects')).length, 0);
  const [t] = await store.list('tasks');
  assert.equal(t.customerId, r.customer.id); assert.equal(t.projectId, null);
  assert.equal((await store.get('customers', r.customer.id)).source, 'referral');
});

test('הצעה מספק חדש: ספק נוצר, משויך לפרויקט פעם אחת, ההצעה על המוצר, הפרויקט עובר ל"ממתין להצעת מחיר"', async () => {
  const store = fresh();
  const c = await store.create('customers', { name: 'דני' });
  const p = await store.create('projects', { name: 'כוסות', customerId: c.id, status: 'requirements' });
  const prod = await store.create('products', { nameHe: 'כוס', projectId: p.id, qty: 2000 });
  const r = await saveSupplierQuoteFlow(store, { supplier: { nameEn: 'Ningbo Cups' }, productId: prod.id, quote: { unitPrice4: 3500, currency: 'USD', qty: 2000, moq: 1000 }, tasks: [{ title: 'עוד הצעות' }] });
  assert.equal(r.supplierCreated, true); assert.equal(r.linked, true);
  assert.equal(r.quote.projectId, p.id); assert.equal(r.quote.productId, prod.id); assert.equal(r.quote.status, 'received');
  assert.equal((await store.get('projects', p.id)).status, 'awaiting_supplier_quote');
  const again = await saveSupplierQuoteFlow(store, { supplierId: r.supplier.id, productId: prod.id, quote: { unitPrice4: 3400 } });
  assert.equal(again.linked, false);
  assert.equal((await store.list('project_suppliers')).length, 1);
  assert.equal((await store.list('supplier_quotes')).length, 2);
  await assert.rejects(saveSupplierQuoteFlow(store, { supplierId: r.supplier.id, productId: prod.id, quote: {} }), /מחיר/);
});

test('ספק בלבד ועדכון פרויקט', async () => {
  const store = fresh();
  const c = await store.create('customers', { name: 'דני' });
  const p = await store.create('projects', { name: 'כוסות', customerId: c.id, status: 'quote_sent' });
  const s = await saveSupplierOnly(store, { supplier: { nameEn: 'ABC' }, projectId: p.id });
  assert.equal((await store.list('project_suppliers'))[0].supplierId, s.id);
  const u = await saveProjectUpdate(store, { projectId: p.id, status: 'approved', note: 'הלקוח אישר בטלפון', task: { title: 'להזמין מהספק', dueAt: '2026-12-01' } });
  assert.equal(u.statusChanged, true); assert.equal(u.project.status, 'approved');
  assert.equal(u.comm.projectId, p.id); assert.equal(u.task.customerId, c.id);
});

test('זיהוי כוונה מטקסט חופשי', () => {
  assert.equal(matchIntents('דני התקשר, רוצה להזמין 2000 כוסות')[0], 'order');
  assert.equal(matchIntents('הספק שלח הצעת מחיר מספק על הכוסות')[0], 'supplierQuote');
  assert.equal(matchIntents('ספק חדש מסין')[0], 'supplier');
  assert.equal(matchIntents('להזכיר לי מחר')[0], 'task');
  assert.equal(matchIntents('הלקוח שילם את העמלה')[0], 'money');
  assert.equal(matchIntents('לקוח חדש')[0], 'customer');
  assert.deepEqual(matchIntents(''), []);
});

test('תמונות שהלקוח שלח נשמרות כמסמך "תמונות מוצר" על המוצר הנכון; קובץ גדול מדי מדולג', async () => {
  const store = fresh();
  const img = (name, size = 3) => { const f = new File(['abc'], name, { type: 'image/jpeg' }); if (size !== 3) Object.defineProperty(f, 'size', { value: size }); return f; };
  const steps = [];
  const r = await saveCustomerFlow(store, {
    customer: { name: 'דני' }, project: { name: '10 מוצרים' },
    products: [{ nameHe: 'מוצר 1', qty: 1000, files: [img('a.jpg')] }, { nameHe: 'מוצר 2', qty: 1000, files: [img('b.jpg'), img('huge.jpg', 30 * 1024 * 1024)] }],
    onProgress: (t) => steps.push(t),
  });
  assert.equal(r.docs, 2); assert.deepEqual(r.skippedFiles, ['huge.jpg']);
  const [p1, p2] = r.products;
  const docs = await store.list('documents');
  assert.equal(docs.length, 2);
  assert.ok(docs.every((d) => d.type === 'photo' && d.projectId === r.project.id && d.customerId === r.customer.id));
  assert.equal(docs.find((d) => d.title.includes('a.jpg')).productId, p1.id);
  assert.equal(docs.find((d) => d.title.includes('b.jpg')).productId, p2.id);
  assert.equal((await store.list('document_versions')).length, 2);
  assert.ok(steps.length >= 2);
  assert.equal(p1.files, undefined, 'הקבצים לא נשמרים בתוך רשומת המוצר');
});

test('תיק אוטומטי: מוצר מכרטיס לקוח נכנס לתיק הפתוח, ופנייה חדשה מקבלת שם נפרד', async () => {
  const { ensureOpenFolder, newFolder } = await import('../js/data/customer-folder.js');
  const store = fresh();
  const c = await store.create('customers', { name: 'דני', status: 'lead', type: 'business' });
  const f1 = await ensureOpenFolder(store, c);
  assert.equal(f1.name, 'דני');
  assert.equal(f1.customerId, c.id);
  assert.equal((await ensureOpenFolder(store, c)).id, f1.id); // לא נפתח תיק נוסף
  const f2 = await newFolder(store, c);
  assert.equal(f2.name, 'דני · פנייה 2');
  await store.update('projects', f1.id, { status: 'done' });
  await store.update('projects', f2.id, { status: 'done' });
  const f3 = await ensureOpenFolder(store, c);
  assert.notEqual(f3.id, f1.id); assert.notEqual(f3.id, f2.id);
  const r = await saveCustomerFlow(store, { customerId: c.id, project: { name: 'דני' }, products: [{ nameHe: 'כוס', qty: 5 }] });
  assert.equal(r.project.name, 'דני · פנייה 4');
});

test('איחוד לקוח כפול: התיקים והמוצרים עוברים, הכפול לארכיון', async () => {
  const store = fresh();
  const { findTwins, mergeCustomers } = await import('../js/data/customer-merge.js');
  const a = await store.create('customers', { name: 'משה אופק', status: 'active', type: 'business', phone: '' });
  const b = await store.create('customers', { name: 'משה  אופק', status: 'lead', type: 'business', phone: '052-7649570', city: 'ירושלים' });
  const c = await store.create('customers', { name: 'מישהו אחר', status: 'lead', type: 'business', whatsapp: '+972527649570' });
  const d = await store.create('customers', { name: 'זר', status: 'lead', type: 'business' });
  const twins = findTwins(await store.list('customers'), b);
  assert.deepEqual(twins.map((x) => x.id).sort(), [a.id, c.id].sort());
  assert.equal(findTwins([a, b, c, d], d).length, 0);
  const p = await store.create('projects', { name: 'משה', customerId: b.id, status: 'requirements', urgency: 'normal' });
  await store.create('products', { nameHe: 'כוס', projectId: p.id, unit: 'pcs' });
  await store.create('tasks', { title: 'להתקשר', status: 'new', priority: 'normal', customerId: b.id });
  const r = await mergeCustomers(store, a.id, b.id);
  assert.equal(r.moved, 2);
  assert.equal((await store.get('projects', p.id)).customerId, a.id);
  assert.equal((await store.list('tasks'))[0].customerId, a.id);
  const keep = await store.get('customers', a.id);
  assert.equal(keep.phone, '052-7649570'); assert.equal(keep.city, 'ירושלים');
  assert.ok((await store.get('customers', b.id)).archivedAt);
  await assert.rejects(() => mergeCustomers(store, a.id, a.id));
});

test('תיק שנרשם בלי מוצר: מזוהה והופך למוצר עם התמונות שלו', async () => {
  const store = fresh();
  const { folderNeedsProduct, folderToProduct } = await import('../js/data/customer-folder.js');
  const c = await store.create('customers', { name: 'משה אופק', status: 'active', type: 'business' });
  const f = await store.create('projects', { name: 'מגנטים למקרר', customerId: c.id, status: 'requirements', urgency: 'normal', plannedQty: 500, description: 'עגולים' });
  const auto = await store.create('projects', { name: 'משה אופק', customerId: c.id, status: 'requirements', urgency: 'normal' });
  assert.equal(folderNeedsProduct(f, 0, c), true);
  assert.equal(folderNeedsProduct(auto, 0, c), false);
  assert.equal(folderNeedsProduct(f, 1, c), false);
  const d = await store.create('documents', { title: 'תמונה', type: 'photo', projectId: f.id, status: 'active' }).catch(() => null);
  const p = await folderToProduct(store, f.id);
  assert.equal(p.nameHe, 'מגנטים למקרר'); assert.equal(p.qty, 500); assert.equal(p.projectId, f.id); assert.equal(p.description, 'עגולים');
  assert.ok(d); assert.equal((await store.get('documents', d.id)).productId, p.id);
});

test('שיוך מוצר לספק: בלי מחיר, בלי כפילות, והספק נכנס גם לתיק', async () => {
  const store = fresh();
  const { productSuppliers, linkSupplier, unlinkSupplier } = await import('../js/data/product-suppliers.js');
  const c = await store.create('customers', { name: 'א', status: 'active', type: 'business' });
  const f = await store.create('projects', { name: 'א', customerId: c.id, status: 'requirements', urgency: 'normal' });
  const p = await store.create('products', { nameHe: 'מגנט', projectId: f.id, unit: 'pcs' });
  const s = await store.create('suppliers', { nameEn: 'Ningbo Magnets', status: 'prospect', kind: 'manufacturer', currency: 'USD' });
  await linkSupplier(store, p.id, s.id);
  await linkSupplier(store, p.id, s.id);
  const links = await productSuppliers(store, p.id);
  assert.equal(links.length, 1);
  assert.equal((await store.listWhere('project_suppliers', 'projectId', f.id)).length, 1);
  await unlinkSupplier(store, links[0].id);
  assert.equal((await productSuppliers(store, p.id)).length, 0);
  await assert.rejects(() => linkSupplier(store, p.id, ''));
});
