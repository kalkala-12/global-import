/**
 * שמירה של המסלולים המודרכים במסך "מה עושים היום?" (js/modules/start.js).
 * כל פונקציה מקבלת את מה שנאסף בשאלות ויוצרת את הרשומות המקושרות בבת אחת.
 * נבדק ב-tests/guided.test.js.
 */
import { localToday, specSnapshot } from '../core/rules.js';
import { createDocumentWithVersion } from './documents-service.js';

const MAX_FILE = 25 * 1024 * 1024;

const CUSTOMER_KEYS = ['name', 'businessName', 'contactName', 'phone', 'whatsapp', 'email', 'city', 'address', 'companyId', 'source', 'type', 'notes'];
const SUPPLIER_KEYS = ['nameEn', 'nameZh', 'kind', 'phone', 'wechat', 'email', 'city', 'province', 'alibabaUrl', 'categories', 'notes'];
const PRODUCT_KEYS = ['nameHe', 'nameEn', 'category', 'qty', 'unit', 'colors', 'dimensions', 'materials', 'packaging', 'customizations', 'standards', 'description', 'customerNotes'];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined && o[k] !== '' && o[k] !== null).map((k) => [k, o[k]]));

function nowLocal() {
  const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

/** לקוח קיים (משלים רק שדות ריקים) או לקוח חדש */
async function upsertCustomer(store, customerId, customer, report) {
  const fields = pick(customer, CUSTOMER_KEYS);
  if (customerId) {
    const cur = await store.get('customers', customerId);
    if (!cur) throw new Error('הלקוח לא נמצא');
    const patch = {};
    for (const [k, v] of Object.entries(fields)) if (!cur[k]) patch[k] = v;
    return Object.keys(patch).length ? store.update('customers', customerId, patch) : cur;
  }
  if (!fields.name) throw new Error('חסר שם לקוח');
  report.customerCreated = true;
  return store.create('customers', { status: 'lead', type: 'business', joinedAt: localToday(), ...fields });
}

async function createProduct(store, projectId, p) {
  const rec = await store.create('products', { unit: 'pcs', ...pick(p, PRODUCT_KEYS), projectId });
  await store.create('product_versions', { productId: rec.id, versionNo: 1, stage: 'initial', note: 'נוצר עם המוצר', snapshot: specSnapshot(rec) });
  return rec;
}

/**
 * לקוח (חדש/קיים) → תיק (חדש/קיים, או בלי) → מוצרים → בקשות → משימות → תיעוד שיחה.
 * @param data.projectId   תיק קיים להוסיף אליו, או null
 * @param data.project     { name, dueAt, urgency, description } לתיק חדש, או null (רק לקוח)
 * @param data.products    [{ nameHe, qty, unit, colors, ... }]
 * @param data.requests    [{ title, mandatory }]
 * @param data.tasks       [{ title, dueAt }]
 * @param data.summary     סיכום השיחה → יומן תקשורת
 * @param data.channel     phone / whatsapp / meeting ...
 */
export async function saveCustomerFlow(store, { customerId = null, customer = {}, projectId = null, project = null, products = [], requests = [], tasks = [], summary = '', channel = 'phone', onProgress = () => {} }) {
  const report = { customer: null, customerCreated: false, project: null, projectCreated: false, products: [], requests: 0, tasks: 0, comm: null, docs: 0, skippedFiles: [] };
  report.customer = await upsertCustomer(store, customerId, customer, report);
  const cid = report.customer.id;

  if (projectId) {
    report.project = await store.get('projects', projectId);
    if (!report.project) throw new Error('התיק לא נמצא');
    if (report.project.customerId !== cid) throw new Error('התיק שייך ללקוח אחר');
  } else if (project) {
    if (!project.name) throw new Error('חסר שם לתיק');
    const qty = products.reduce((s, p) => s + (Number(p.qty) || 0), 0);
    // תיק שני ואילך של אותו לקוח: "שם · פנייה N", כדי שיהיה אפשר להבדיל
    const prev = (await store.listWhere('projects', 'customerId', cid)).length;
    const name = prev && project.name === report.customer.name ? `${project.name} · פנייה ${prev + 1}` : project.name;
    report.project = await store.create('projects', {
      status: 'requirements', urgency: project.urgency || 'normal', openedAt: localToday(), budgetCurrency: 'USD', allocationMethod: 'value',
      name, customerId: cid, dueAt: project.dueAt || null, plannedQty: qty || null,
      productType: products.map((p) => p.nameHe).filter(Boolean).join(', '), description: project.description || '',
    });
    report.projectCreated = true;
  }
  const pid = report.project?.id || null;

  if (pid) {
    const total = products.reduce((n, p) => n + (p.nameHe ? (p.files || []).length : 0), 0);
    let n = 0;
    for (const p of products) {
      if (!p.nameHe) continue;
      const rec = await createProduct(store, pid, p);
      report.products.push(rec);
      // תמונות שהלקוח שלח: כל קובץ נשמר כמסמך "תמונות מוצר" על המוצר שלו
      for (const f of p.files || []) {
        n++;
        onProgress(`מעלה תמונות ${n}/${total}…`);
        // תמונה גדולה מכווצת בדרך (saveFile). מה שעדיין גדול מ-25MB מדולג
        let meta;
        try { meta = await store.saveFile(f, { maxBytes: MAX_FILE }); } catch { report.skippedFiles.push(f.name); continue; }
        await createDocumentWithVersion(store, { projectId: pid, title: `${p.nameHe} · ${f.name}`, type: 'photo', productId: rec.id, customerId: cid, source: 'customer' }, meta, { label: 'מהלקוח' });
        report.docs++;
      }
    }
    for (const r of requests) {
      if (!r.title) continue;
      await store.create('customer_requests', {
        status: 'new', priority: 'normal', mandatory: r.mandatory || 'must', requiresApproval: true,
        projectId: pid, productId: report.products.length === 1 ? report.products[0].id : null, title: r.title, description: '',
      });
      report.requests++;
    }
  }
  for (const t of tasks) {
    if (!t.title) continue;
    await store.create('tasks', { status: 'new', priority: t.priority || 'normal', title: t.title, dueAt: t.dueAt || localToday(), customerId: cid, projectId: pid });
    report.tasks++;
  }
  if (summary.trim()) {
    report.comm = await store.create('communications', {
      at: nowLocal(), channel, direction: 'in', partyType: 'customer', customerId: cid, projectId: pid,
      contactName: report.customer.contactName || '', content: summary.trim(), notes: 'נרשם במסך "מה עושים היום?"',
    });
  }
  return report;
}

/**
 * הצעת מחיר מספק: ספק (חדש/קיים, משויך לתיק אם עוד לא) → הצעה על מוצר → משימות.
 * @param data.quote { unitPrice4, currency, qty, moq, leadTimeDays, sampleCostMinor, validUntil, paymentTerms, notes }
 */
export async function saveSupplierQuoteFlow(store, { supplierId = null, supplier = {}, productId, quote = {}, tasks = [] }) {
  const report = { supplier: null, supplierCreated: false, linked: false, quote: null, product: null, tasks: 0 };
  const fields = pick(supplier, SUPPLIER_KEYS);
  if (supplierId) {
    report.supplier = await store.get('suppliers', supplierId);
    if (!report.supplier) throw new Error('הספק לא נמצא');
  } else {
    if (!fields.nameEn) throw new Error('חסר שם לספק');
    report.supplier = await store.create('suppliers', { status: 'prospect', kind: 'manufacturer', currency: 'USD', ...fields });
    report.supplierCreated = true;
  }
  const sid = report.supplier.id;
  report.product = await store.get('products', productId);
  if (!report.product) throw new Error('יש לבחור מוצר');
  const projectId = report.product.projectId || null;

  if (projectId) {
    const links = await store.listWhere('project_suppliers', 'projectId', projectId);
    if (!links.some((l) => l.supplierId === sid)) { await store.create('project_suppliers', { projectId, supplierId: sid, role: '' }); report.linked = true; }
  }
  if (quote.unitPrice4 === null || quote.unitPrice4 === undefined) throw new Error('חסר מחיר ליחידה');
  report.quote = await store.create('supplier_quotes', {
    status: 'received', currency: 'USD', receivedAt: localToday(),
    ...Object.fromEntries(Object.entries(quote).filter(([, v]) => v !== '' && v !== undefined)),
    supplierId: sid, productId, projectId,
  });
  const project = projectId ? await store.get('projects', projectId) : null;
  if (project && ['new', 'requirements', 'sourcing'].includes(project.status)) {
    await store.update('projects', projectId, { status: 'awaiting_supplier_quote' });
  }
  for (const t of tasks) {
    if (!t.title) continue;
    await store.create('tasks', { status: 'new', priority: 'normal', title: t.title, dueAt: t.dueAt || localToday(), supplierId: sid, projectId, customerId: project?.customerId || null });
    report.tasks++;
  }
  return report;
}

/** ספק חדש בלבד (בלי הצעה) */
export async function saveSupplierOnly(store, { supplier = {}, projectId = null }) {
  const fields = pick(supplier, SUPPLIER_KEYS);
  if (!fields.nameEn) throw new Error('חסר שם לספק');
  const rec = await store.create('suppliers', { status: 'prospect', kind: 'manufacturer', currency: 'USD', ...fields });
  if (projectId) await store.create('project_suppliers', { projectId, supplierId: rec.id, role: '' });
  return rec;
}

/** עדכון על תיק קיים: סטטוס חדש, תיעוד מה קרה, ומשימה להמשך */
export async function saveProjectUpdate(store, { projectId, status = null, note = '', channel = 'phone', partyType = 'customer', task = null }) {
  const project = await store.get('projects', projectId);
  if (!project) throw new Error('יש לבחור תיק');
  const report = { project, statusChanged: false, comm: null, task: null };
  if (status && status !== project.status) { report.project = await store.update('projects', projectId, { status }); report.statusChanged = true; }
  if (note.trim()) {
    report.comm = await store.create('communications', {
      at: nowLocal(), channel, direction: 'in', partyType, customerId: project.customerId, projectId,
      content: note.trim(), notes: 'נרשם במסך "מה עושים היום?"',
    });
  }
  if (task?.title) report.task = await store.create('tasks', { status: 'new', priority: 'normal', title: task.title, dueAt: task.dueAt || localToday(), customerId: project.customerId, projectId });
  return report;
}
