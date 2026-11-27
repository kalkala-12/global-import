/**
 * שמירת מה שנקלט משיחת WhatsApp: לקוח (חדש או עדכון), פרויקט, בקשות לקוח, משימות ותמונות כמסמכים.
 * השיחה עצמה לא נשמרת. נבדק ב-tests/wa-intake.test.js.
 */
import { createDocumentWithVersion } from './documents-service.js';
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
  const report = { customer: null, created: false, filled: [], project: null, requests: 0, tasks: 0, docs: 0, skippedFiles: [] };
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
    for (const f of files) {
      n++;
      if (f.size > MAX_FILE) { report.skippedFiles.push(f.name); continue; }
      onProgress(`שומר קבצים ${n}/${files.length}…`);
      const blob = await f.load();
      const file = blob.name ? blob : new File([blob], f.name, { type: blob.type || mimeOf(f.name) });
      const meta = await store.saveFile(file);
      await createDocumentWithVersion(store, { projectId: pid, title: f.title || f.name, customerId: cid, source: 'whatsapp' }, meta, { label: 'מ-WhatsApp', notes: f.caption || '' });
      report.docs++;
    }
  }
  return report;
}
