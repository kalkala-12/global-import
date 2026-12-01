/** הגדרות: מצב אחסון, גיבוי ושחזור, נתוני הדגמה. */
import { h, icon } from '../ui/dom.js';
import { pageHeader, setContent, toast, confirmDialog } from '../ui/components.js';
import { specSnapshot, localToday } from '../core/rules.js';
import { parsePrice4, parseRate6, moneyRecord } from '../core/money.js';
import { modalForm, ROUTE_OF } from '../ui/entity.js';
import { withoutAutomations, loadAutomationSettings } from '../automations.js';
import { AUTOMATIONS } from '../core/automation-rules.js';
import { checkIntegrity } from '../core/integrity.js';
import { COLLECTIONS } from '../data/schema.js';
import { APP_VERSION } from '../version.js';

const DEMO_COLLECTIONS = ['customers', 'suppliers', 'contacts', 'projects', 'project_suppliers', 'products', 'product_versions', 'tasks', 'customer_requests', 'supplier_quotes', 'customer_quotes', 'orders', 'financial_transactions', 'shipments', 'documents', 'document_versions', 'communications'];

const day = (n) => {
  const d = new Date(localToday() + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * תרחיש הדגמה מהאפיון. כל השמות והטלפונים פיקטיביים, וכל הרשומות מסומנות isDemo.
 * אין בנתונים התחייבויות כספיות ואין תשלומים.
 */
async function loadDemo(store) {
  const D = { isDemo: true };
  const c1 = await store.create('customers', { ...D, name: 'משה אופק', businessName: 'אופק ארומה', contactName: 'משה אופק', phone: '050-0000001', city: 'תל אביב', source: 'referral', type: 'business', status: 'active', joinedAt: day(-40) });
  await store.create('customers', { ...D, name: 'רונית כהן', businessName: 'כהן קוסמטיקה', phone: '050-0000002', city: 'חיפה', source: 'social', type: 'business', status: 'quote_sent', joinedAt: day(-12) });
  await store.create('customers', { ...D, name: 'יוסי לוי', businessName: 'לוי שיווק', phone: '050-0000003', city: 'ירושלים', source: 'website', type: 'reseller', status: 'lead', joinedAt: day(-2) });

  const s1 = await store.create('suppliers', { ...D, nameEn: 'Demo Aroma Inhaler Factory', kind: 'manufacturer', status: 'active', city: 'Yiwu', province: 'Zhejiang', categories: 'משאפים, בקבוקונים', moq: 5000, leadTimeDays: 25, paymentTerms: '30% מקדמה, 70% לפני משלוח', currency: 'USD', ratings: { price: 4, quality: 4, responsiveness: 5, reliability: 4 } });
  await store.create('contacts', { ...D, partyType: 'suppliers', partyId: s1.id, name: 'Lin', role: 'מנהלת מכירות', wechat: 'demo_lin' });
  const s2 = await store.create('suppliers', { ...D, nameEn: 'Demo Paper Packaging Co.', kind: 'manufacturer', status: 'prospect', city: 'Shenzhen', province: 'Guangdong', categories: 'קופסאות, אריזות קרטון', moq: 10000, leadTimeDays: 18, currency: 'USD' });

  // עמלה 10% מערך הסחורה, שער תכנון 3.70 — נתוני הדגמה בלבד
  const plan = { method: 'percent', bps: 1000, base: 'goods', currency: 'USD' };
  const p1 = await store.create('projects', { ...D, name: 'ייצור משאפים', customerId: c1.id, status: 'sampling', urgency: 'high', openedAt: day(-30), dueAt: day(35), productType: 'משאפי ארומה', plannedQty: 20000, commissionPlan: plan, planRate6: parseRate6('3.70'), allocationMethod: 'value' });
  const p2 = await store.create('projects', { ...D, name: 'קופסאות אריזה', customerId: c1.id, status: 'awaiting_supplier_quote', urgency: 'normal', openedAt: day(-6), dueAt: day(60), productType: 'אריזות', plannedQty: 20000, commissionPlan: plan, planRate6: parseRate6('3.70'), allocationMethod: 'value' });
  await store.create('project_suppliers', { ...D, projectId: p1.id, supplierId: s1.id, role: 'משאפים' });
  await store.create('project_suppliers', { ...D, projectId: p2.id, supplierId: s2.id, role: 'אריזות' });

  for (const color of ['מנטה', 'לבנדר', 'ירוק בהיר', 'אקליפטוס']) {
    const pr = await store.create('products', { ...D, projectId: p1.id, nameHe: `משאף בצבע ${color}`, nameEn: 'Aroma inhaler', category: 'משאפים', qty: 5000, unit: 'pcs', colors: color });
    await store.create('product_versions', { ...D, productId: pr.id, versionNo: 1, stage: 'initial', note: 'נוצר עם המוצר', snapshot: specSnapshot(pr) });
    // הצעת ספק לכל צבע — מסומנת כ"נבחרה" (בחירה שמדמה את החלטת המשתמש בתרחיש)
    await store.create('supplier_quotes', { ...D, supplierId: s1.id, productId: pr.id, projectId: p1.id, qty: 5000, unitPrice4: parsePrice4('0.50'), currency: 'USD', moq: 5000, leadTimeDays: 25,
      sampleCostMinor: 3000, paymentTerms: '30% מקדמה, 70% לפני משלוח', shippingTerms: 'FOB', receivedAt: day(-20), validUntil: day(20), status: 'selected', selectedAt: new Date().toISOString() });
  }
  const box = await store.create('products', { ...D, projectId: p2.id, nameHe: 'קופסת אריזה', nameEn: 'Folding box', category: 'אריזות', qty: 20000, unit: 'pcs',
    materials: 'קרטון לבן 300 גרם', colors: 'הדפסה צבעונית',
    customizations: 'למינציה מט, הטבעת זהב, ציפוי UV, חלון שקוף עם יריעת פלסטיק' });
  await store.create('product_versions', { ...D, productId: box.id, versionNo: 1, stage: 'initial', note: 'נוצר עם המוצר', snapshot: specSnapshot(box) });
  // שתי הצעות לקופסה — טרם נבחר ספק (המערכת לא בוחרת לבד)
  await store.create('supplier_quotes', { ...D, supplierId: s2.id, productId: box.id, projectId: p2.id, qty: 20000, unitPrice4: parsePrice4('0.185'), currency: 'USD', moq: 10000, leadTimeDays: 18, receivedAt: day(-3), validUntil: day(27), status: 'received', reference: 'PB-2211' });
  await store.create('supplier_quotes', { ...D, supplierId: s1.id, productId: box.id, projectId: p2.id, qty: 20000, unitPrice4: parsePrice4('0.21'), currency: 'USD', moq: 5000, leadTimeDays: 15, receivedAt: day(-2), validUntil: day(28), status: 'received' });
  // הוצאה שטרם שולמה — אין רישום של תשלום שבוצע
  await store.create('financial_transactions', { ...D, kind: 'expense', category: 'samples', description: 'דוגמיות משאפים (הדגמה)', projectId: p1.id, customerId: c1.id, supplierId: s1.id,
    txDate: day(-5), status: 'unpaid', ...moneyRecord(12000, 'USD', parseRate6('3.70')) });

  const tasks = [
    ['אישור צבעים', -2, 'awaiting_customer'], ['אישור קובץ גרפי', 0, 'in_progress'], ['המרת טקסטים ל-Outlines', 1, 'new'],
    ['אישור הדפסה', 3, 'new'], ['קבלת תמונות של הדוגמה הראשונה', 2, 'awaiting_supplier'],
    ['אישור לפני המשך ייצור', 10, 'new'], ['קבלת נתוני שילוח', 25, 'new'],
  ];
  for (const [title, d, status] of tasks) {
    await store.create('tasks', { ...D, title, dueAt: day(d), status, priority: d <= 0 ? 'high' : 'normal', projectId: p1.id, customerId: c1.id, supplierId: s1.id });
  }
  await store.create('tasks', { ...D, title: 'לבקש הצעת מחיר לקופסאות', dueAt: day(1), status: 'new', priority: 'normal', projectId: p2.id, customerId: c1.id, supplierId: s2.id });

  await store.create('customer_requests', { ...D, title: 'לבנדר — גוון בהיר יותר', projectId: p1.id, supplierId: s1.id, status: 'awaiting_customer', priority: 'high', mandatory: 'must', requiresApproval: true,
    description: 'הלקוח ביקש שהלבנדר יהיה בהיר יותר מהדוגמה הראשונה.', supplierClaimedAt: new Date(Date.now() - 2 * 86400000).toISOString(), supplierClaimedAtNote: 'Lin שלחה תמונה של דוגמה מתוקנת' });
  await store.create('customer_requests', { ...D, title: 'לקבל תמונות לפני ייצור', projectId: p1.id, supplierId: s1.id, status: 'sent_to_supplier', priority: 'normal', mandatory: 'must', requiresApproval: true });
  await store.create('customer_requests', { ...D, title: 'להגדיל את חלון הפלסטיק', projectId: p2.id, productId: box.id, status: 'new', priority: 'normal', mandatory: 'preference', requiresApproval: true });

  // שילוח: חברת שילוח + משלוח מתוכנן עם קרטונים
  const fw = await store.create('suppliers', { ...D, nameEn: 'Demo Sea Freight Ltd.', kind: 'forwarder', status: 'active', city: 'Ningbo', province: 'Zhejiang', categories: 'שילוח ימי ואווירי' });
  await store.create('shipments', { ...D, projectId: p1.id, supplierId: s1.id, forwarderId: fw.id, mode: 'sea', status: 'quoting', originCountry: 'סין', destCountry: 'ישראל', originPort: 'Ningbo', destPort: 'אשדוד',
    etaDate: day(50), currency: 'USD',
    packages: [{ id: 'demo-pk1', description: 'משאפים — 4 צבעים', lengthCm: '50', widthCm: '40', heightCm: '30', cartons: 40, grossKgPerCarton3: 12500, netKgPerCarton3: 11000 }],
    forwarderQuotes: [
      { id: 'demo-fq1', forwarderName: 'Demo Sea Freight', priceMinor: 85000, currency: 'USD', mode: 'sea', transitDays: 32, terms: 'FOB נינגבו עד נמל אשדוד', receivedAt: day(-1), selected: false },
      { id: 'demo-fq2', forwarderName: 'Demo Express Air', priceMinor: 310000, currency: 'USD', mode: 'air', transitDays: 6, terms: 'דלת לדלת, כולל עמילות', receivedAt: day(-1), selected: false },
    ] });

  // תקשורת: הודעה מלין (באנגלית) עם תרגום
  await store.create('communications', { ...D, at: `${day(-2)}T10:30`, channel: 'wechat', direction: 'in', partyType: 'supplier', supplierId: s1.id, contactName: 'Lin', projectId: p1.id,
    content: 'Hi, the new lavender sample is ready. I sent you photos. Please confirm the color so we can start mass production.',
    translationHe: 'הדוגמה החדשה בלבנדר מוכנה, נשלחו תמונות. מבקשת אישור צבע כדי להתחיל ייצור המוני.' });
  await store.create('communications', { ...D, at: `${day(-1)}T09:00`, channel: 'whatsapp', direction: 'out', partyType: 'customer', customerId: c1.id, projectId: p1.id,
    content: 'שלחתי למשה את התמונות של הדוגמה המתוקנת, ממתין לאישור צבע.' });

  // מסמך: קובץ גרפי פיקטיבי (SVG) בגרסה 1
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240"><rect width="400" height="240" fill="#e6f0f0"/><text x="200" y="120" font-size="28" text-anchor="middle" fill="#2f6f73" font-family="Arial">DEMO LABEL</text></svg>';
  const meta = await store.saveFile(new File([svg], 'inhaler-label-v1.svg', { type: 'image/svg+xml' }));
  const doc = await store.create('documents', { ...D, projectId: p1.id, title: 'תווית משאף — קובץ גרפי', type: 'graphic', currentVersionNo: 1, currentFileName: meta.fileName, lastUploadAt: new Date().toISOString() });
  await store.create('document_versions', { ...D, documentId: doc.id, projectId: p1.id, versionNo: 1, label: 'עיצוב ראשוני', ...meta, approved: false, sentToSupplier: false });
}

export async function renderSettings({ store, view, storageLabel, session }) {
  const demoActive = [];
  const lists = await Promise.all(DEMO_COLLECTIONS.map((c) => store.list(c)));
  DEMO_COLLECTIONS.forEach((c, i) => demoActive.push(...lists[i].filter((r) => r.isDemo).map((r) => ({ c, r }))));

  const runExport = async (btn, files) => {
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = files ? 'מכין גיבוי מלא… (עם תמונות, זה לוקח זמן)' : 'מכין קובץ…';
    try {
      const backup = await store.exportAll({ files });
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const name = `import-system-${files ? 'backup' : 'data'}-${backup.exportedAt.slice(0, 10)}.json`;
      const a = h('a', { href: URL.createObjectURL(blob), download: name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      toast('הקובץ ירד: ' + name);
    } catch (e) {
      toast('הייצוא נכשל: ' + (e?.message || e), 'danger');
    } finally { btn.disabled = false; btn.textContent = label; }
  };
  const exportBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: (e) => runExport(e.currentTarget, true) }, 'ייצוא גיבוי (JSON)');
  const exportDataBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: (e) => runExport(e.currentTarget, false) }, 'ייצוא נתונים בלבד (בלי תמונות)');

  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'visually-hidden', id: 'restore-file' });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    try {
      await withoutAutomations(async () => store.importAll(JSON.parse(await f.text())));
      toast('הגיבוי שוחזר');
      renderSettings({ store, view, storageLabel, session });
    } catch (e) { toast(e.message, 'danger'); }
    fileInput.value = '';
  });

  const loadBtn = h('button', { class: 'btn btn-ghost', type: 'button', disabled: demoActive.length ? true : null, onclick: async () => {
    loadBtn.disabled = true;
    await withoutAutomations(() => loadDemo(store));
    toast('נתוני ההדגמה נטענו');
    location.hash = '#/';
  } }, demoActive.length ? 'נתוני הדגמה כבר טעונים' : 'טעינת נתוני הדגמה');

  const archiveDemo = demoActive.length ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => {
    if (!(await confirmDialog({ title: 'הסרת נתוני הדגמה', text: `${demoActive.length} רשומות הדגמה יועברו לארכיון. נתונים אמיתיים לא יושפעו.`, confirmLabel: 'העברה לארכיון' }))) return;
    for (const { c, r } of demoActive) await store.archive(c, r.id, 'נתוני הדגמה');
    toast('נתוני ההדגמה הועברו לארכיון');
    renderSettings({ store, view, storageLabel, session });
  } }, icon('archive', 18), 'הסרת נתוני ההדגמה') : null;

  const biz = (await store.list('settings')).find((x) => x.key === 'business');
  const bizBtn = h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => modalForm({
    title: 'פרטי העסק להצעות מחיר',
    fields: [
      { name: 'businessName', label: 'שם העסק', required: true },
      { name: 'businessDetails', label: 'פרטים (ח.פ., טלפון, דוא"ל, כתובת)', type: 'textarea', full: true, rows: 3 },
    ],
    values: biz || {},
    onSave: async (d) => {
      if (biz) await store.update('settings', biz.id, d); else await store.create('settings', { key: 'business', ...d });
      toast('פרטי העסק נשמרו');
      renderSettings({ store, view, storageLabel, session });
    },
  }) }, 'עריכה');

  const { rec: autoRec, settings: auto } = await loadAutomationSettings(store);
  const MODES = [['off', 'כבוי'], ['ask', 'לשאול אותי'], ['auto', 'אוטומטי']];
  const autoRows = AUTOMATIONS.map((a) => {
    const sel = h('select', { 'aria-label': a.label, dataset: { key: a.key } }, MODES.map(([k, l]) => h('option', { value: k, selected: auto[a.key].mode === k || null }, l)));
    const days = a.days !== undefined ? h('input', { type: 'text', inputmode: 'numeric', dir: 'ltr', value: auto[a.key].days, 'aria-label': 'ימים', class: 'days-input', dataset: { days: a.key } }) : null;
    return h('div', { class: 'auto-row' }, h('span', {}, a.label), h('div', { class: 'auto-ctl' }, days ? h('label', { class: 'inline' }, 'אחרי', days, 'ימים') : null, sel));
  });
  const tpl = h('textarea', { rows: 5, 'aria-label': 'משימות תבנית' });
  tpl.value = auto.template.join('\n');
  const saveAuto = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    const config = { template: tpl.value.split('\n').map((x) => x.trim()).filter(Boolean) };
    for (const a of AUTOMATIONS) {
      const mode = view.querySelector(`select[data-key="${a.key}"]`).value;
      const dEl = view.querySelector(`input[data-days="${a.key}"]`);
      config[a.key] = { mode, ...(dEl ? { days: Math.max(1, Math.min(60, Number(dEl.value) || a.days)) } : {}) };
    }
    if (autoRec) await store.update('settings', autoRec.id, { config }); else await store.create('settings', { key: 'automations', config });
    toast('הגדרות האוטומציה נשמרו');
  } }, 'שמירת הגדרות אוטומציה');

  const integrityOut = h('div');
  const runIntegrity = h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => {
    const data = {};
    for (const c of COLLECTIONS) data[c] = await store.list(c, { includeArchived: true });
    const issues = checkIntegrity(data);
    setContent(integrityOut, issues.length
      ? h('ul', { class: 'mini-list' }, issues.map((i) => h('li', {}, h('a', { href: ROUTE_OF[i.collection] ? `#/${ROUTE_OF[i.collection]}/${i.id}` : '#/settings' },
        h('span', { class: `dot-tone tone-${i.severity === 'error' ? 'danger' : 'warn'}` }), h('span', { class: 'mini-main' }, i.text)))))
      : h('p', { class: 'notice notice-ok' }, `לא נמצאו בעיות. נבדקו ${Object.values(data).reduce((a, r) => a + r.length, 0)} רשומות.`));
  } }, 'הרצת בדיקת תקינות');

  setContent(view,
    pageHeader('הגדרות'),
    h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', {}, 'פרטי העסק'), bizBtn),
      biz ? h('div', {}, h('strong', {}, biz.businessName), biz.businessDetails ? h('p', { class: 'pre muted' }, biz.businessDetails) : null)
        : h('p', { class: 'muted' }, 'לא הוגדרו. הפרטים יופיעו בראש הצעות המחיר ללקוחות.')),
    h('section', { class: 'card' },
      h('h2', {}, 'אחסון נתונים'),
      h('p', {}, storageLabel),
      session
        ? h('div', { class: 'quick-actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => session.signOut() }, 'התנתקות'))
        : h('p', { class: 'muted' }, 'עד לחיבור Firebase, הנתונים נשמרים במכשיר ובדפדפן הזה בלבד ואינם מסונכרנים בין מחשב לטלפון. מומלץ לייצא גיבוי באופן קבוע. הוראות חיבור: docs/FIREBASE.md.'),
      h('div', { class: 'quick-actions' }, exportDataBtn, exportBtn,
        h('label', { class: 'btn btn-ghost', for: 'restore-file' }, 'שחזור מגיבוי'), fileInput),
      h('p', { class: 'muted small' }, 'שחזור אפשרי רק למערכת ריקה, כדי שלא לדרוס נתונים קיימים.')),
    h('section', { class: 'card' },
      h('h2', {}, 'אוטומציות'),
      h('p', { class: 'muted' }, 'כל האוטומציות פנימיות בלבד: יצירת משימות ותזכורות. המערכת לעולם לא שולחת הודעות ולא מבצעת פעולות כספיות בעצמה.'),
      h('div', { class: 'auto-list' }, autoRows),
      h('label', { class: 'field mt-sm' }, h('span', { class: 'field-label' }, 'משימות בסיס לתיק חדש (שורה לכל משימה)'), tpl),
      h('p', { class: 'muted small' }, 'קבועים: "הלקוח אישר הצעה" תמיד שואל לפני עדכון התיק. התראות על איחורים, משלוחים קרובים ומועדי ייצור מוצגות בפעמון ובלוח הבקרה.'),
      h('div', { class: 'quick-actions' }, saveAuto)),
    h('section', { class: 'card' },
      h('h2', {}, 'בדיקת תקינות נתונים'),
      h('p', { class: 'muted' }, 'בודקת קישורים שבורים, כפילויות, עקביות של סכומים ושערים, ובקשות שנסגרו בלי אישור. לא משנה דבר.'),
      h('div', { class: 'quick-actions' }, runIntegrity), integrityOut),
    h('section', { class: 'card' },
      h('h2', {}, 'נתוני הדגמה'),
      h('p', { class: 'muted' }, 'התרחיש מהאפיון: הלקוח משה אופק, תיק משאפים (4 צבעים) עם הספקית לין, ותיק קופסאות אריזה — כולל הצעות ספקים, משלוח, מסמך ותקשורת. כל השמות והטלפונים פיקטיביים, אין התחייבויות כספיות ואין תשלומים.'),
      h('div', { class: 'quick-actions' }, loadBtn, archiveDemo)),
    h('section', { class: 'card' },
      h('h2', {}, 'גרסה'),
      h('p', { class: 'muted' }, `גרסה ${APP_VERSION} · כולל קליטת פרטי לקוח מ-WhatsApp.`)));
}
