/**
 * שמירת מה שנקלט משיחת WhatsApp: לקוח (חדש או עדכון), פרויקט, בקשות לקוח, משימות ותמונות כמסמכים.
 * השיחה עצמה לא נשמרת. נבדק ב-tests/wa-intake.test.js.
 */
import { createDocumentWithVersion, existingDocTitles } from './documents-service.js';
import { mimeOf } from '../core/whatsapp.js';
import { localToday } from '../core/rules.js';

const MAX_FILE = 25 * 1024 * 1024;
const CUSTOMER_KEYS = ['name', 'businessName', 'contactName', 'phone', 'whatsapp', 'email', 'city', 'address', 'companyId', 'notes'];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined && o[k] !== '').map((k) => [k, o[k]]));

/**
 * @param data.customerId  לקוח קיים לעדכון (או null ליצירה)
 * @param data.customer    השדות מהטופס. בעדכון — רק שדות ריקים אצל הלקוח מתמלאים, שום ערך קיים לא נדרס.
 * @param data.project     { name, productType, plannedQty, dueAt, description } או null
 * @param data.requests    [{ title, description }] — נשמרות רק עם פרויקט
 * @param data.tasks       [{ title, dueAt }]
 * @param data.files       [{ name, size, load() → Blob }] — נשמרות כמסמכים בפרויקט
 */
export async function saveIntake(store, { customerId = null, customer = {}, project = null, requests = [], tasks = [], files = [], summary = '', onProgress = () => {} }) {
  const report = { customer: null, created: false, filled: [], project: null, requests: 0, tasks: 0, docs: 0, skippedFiles: [], alreadyThere: 0 };
  const fields = pick(customer, CUSTOMER_KEYS);

  if (customerId) {
    const cur = await store.get('customers', customerId);
    const patch = {};
    for (const [k, v] of Object.entries(fields)) if (!cur[k]) { patch[k] = v; report.filled.push(k); }
    report.customer = Object.keys(patch).length ? await store.update('customers', customerId, patch) : cur;
  } else {
    if (!fields.name) throw new Error('חסר שם לקוח');
    report.customer = await store.create('customers', { status: 'lead', type: 'business', joinedAt: localToday(), source: null, ...fields });
    report.created = true;
  }
  const cid = report.customer.id;

  if (project) {
    if (!project.name) throw new Error('חסר שם לפרויקט');
    report.project = await store.create('projects', {
      status: 'new', urgency: 'normal', openedAt: localToday(), budgetCurrency: 'USD',
      name: project.name, customerId: cid, productType: project.productType || '', plannedQty: project.plannedQty || null,
      dueAt: project.dueAt || null, description: [project.description, summary && `סיכום השיחה: ${summary}`].filter(Boolean).join('\n\n'),
    });
  }
  const pid = report.project?.id || null;

  if (pid) {
    for (const r of requests) {
      if (!r.title) continue;
      await store.create('customer_requests', { status: 'new', priority: 'normal', mandatory: 'must', requiresApproval: true, projectId: pid, title: r.title, description: r.description || '' });
      report.requests++;
    }
  }
  for (const t of tasks) {
    if (!t.title) continue;
    await store.create('tasks', { status: 'new', priority: 'normal', title: t.title, dueAt: t.dueAt || localToday(), customerId: cid, projectId: pid });
    report.tasks++;
  }

  if (files.length && !pid) report.skippedFiles = files.map((f) => f.name);
  else {
    let n = 0;
    // קובץ שכבר נקלט לפרויקט הזה (למשל אותה שיחה פעם שנייה) לא נשמר שוב
    const have = await existingDocTitles(store, pid);
    for (const f of files) {
      n++;
      if (have.has(f.title || f.name)) { report.alreadyThere++; continue; }
      if (f.size > MAX_FILE) { report.skippedFiles.push(f.name); continue; }
      onProgress(`שומר קבצים ${n}/${files.length}…`);
      const blob = await f.load();
      const file = blob.name ? blob : new File([blob], f.name, { type: blob.type || mimeOf(f.name) });
      const meta = await store.saveFile(file);
      await createDocumentWithVersion(store, { projectId: pid, title: f.title || f.name, customerId: cid, source: 'whatsapp' }, meta, { label: 'מ-WhatsApp', notes: f.caption || '' });
      report.docs++;
      have.add(f.title || f.name);
    }
  }
  return report;
}

const SUPPLIER_FIELDS = ['nameEn', 'nameZh', 'phone', 'whatsapp', 'wechat', 'email', 'city', 'address', 'website', 'alibabaUrl'];

/**
 * שיחה עם ספק: ספק (חדש או השלמת שדות ריקים), שיוך לפרויקט, סיכום התנאים ביומן התקשורת,
 * משימות, וקבצים כמסמכים בפרויקט. השיחה עצמה לא נשמרת.
 */
export async function saveSupplierIntake(store, { supplierId = null, supplier = {}, contactName = '', projectId = null, summaryText = '', tasks = [], files = [], onProgress = () => {} }) {
  const report = { supplier: null, created: false, filled: [], linked: false, comm: null, tasks: 0, docs: 0, skippedFiles: [], alreadyThere: 0 };
  const fields = pick(supplier, SUPPLIER_FIELDS);
  if (supplierId) {
    const cur = await store.get('suppliers', supplierId);
    const patch = {};
    for (const [k, v] of Object.entries(fields)) if (!cur[k]) { patch[k] = v; report.filled.push(k); }
    report.supplier = Object.keys(patch).length ? await store.update('suppliers', supplierId, patch) : cur;
  } else {
    if (!fields.nameEn) throw new Error('חסר שם לספק');
    report.supplier = await store.create('suppliers', { status: 'prospect', kind: 'manufacturer', currency: 'USD', ...fields });
    report.created = true;
  }
  const sid = report.supplier.id;
  const project = projectId ? await store.get('projects', projectId) : null;

  if (project) {
    const links = await store.listWhere('project_suppliers', 'projectId', project.id);
    if (!links.some((l) => l.supplierId === sid)) { await store.create('project_suppliers', { projectId: project.id, supplierId: sid, role: '' }); report.linked = true; }
  }
  if (summaryText.trim()) {
    const now = new Date(); now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    report.comm = await store.create('communications', {
      at: now.toISOString().slice(0, 16), channel: 'whatsapp', direction: 'in', partyType: 'supplier',
      supplierId: sid, projectId: project?.id || null, customerId: project?.customerId || null,
      contactName, content: summaryText.trim(), notes: 'סיכום מתוך קליטה מ-WhatsApp',
    });
  }
  for (const t of tasks) {
    if (!t.title) continue;
    await store.create('tasks', { status: 'new', priority: 'normal', title: t.title, dueAt: t.dueAt || localToday(), supplierId: sid, projectId: project?.id || null, customerId: project?.customerId || null });
    report.tasks++;
  }
  if (files.length && !project) report.skippedFiles = files.map((f) => f.name);
  else {
    let n = 0;
    // קובץ שכבר נקלט לפרויקט הזה (למשל אותה שיחה פעם שנייה) לא נשמר שוב
    const have = await existingDocTitles(store, project.id);
    for (const f of files) {
      n++;
      if (have.has(f.title || f.name)) { report.alreadyThere++; continue; }
      if (f.size > MAX_FILE) { report.skippedFiles.push(f.name); continue; }
      onProgress(`שומר קבצים ${n}/${files.length}…`);
      const blob = await f.load();
      const file = blob.name ? blob : new File([blob], f.name, { type: blob.type || mimeOf(f.name) });
      const meta = await store.saveFile(file);
      await createDocumentWithVersion(store, { projectId: project.id, title: f.title || f.name, supplierId: sid, source: 'whatsapp' }, meta, { label: 'מ-WhatsApp', notes: f.caption || '' });
      report.docs++;
      have.add(f.title || f.name);
    }
  }
  return report;
}
