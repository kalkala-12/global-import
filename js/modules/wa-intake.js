/**
 * קליטה מ-WhatsApp: מעלים ייצוא של שיחה (או מדביקים הודעות), והמערכת מוציאה ממנה את פרטי הלקוח,
 * מה הוא מבקש, משימות ותמונות. אחרי אישור נוצרים לקוח / פרויקט / בקשות / משימות / מסמכים.
 * השיחה עצמה לא נשמרת.
 *
 * ניתוח מלא: כפתור שמעתיק את השיחה עם הוראות לאפליקציית Claude של המשתמש (בלי עלות נוספת),
 * ואת התשובה מדביקים בחזרה. הזיהוי הבסיסי (טלפון, מייל, ח.פ., קבצים) רץ במכשיר בלי AI.
 */
import { h, icon } from '../ui/dom.js';
import { toast, setContent, pageHeader, formFields, readForm } from '../ui/components.js';
import { section } from '../ui/entity.js';
import { parseChat, looksLikeChat, guessMe, fileKind } from '../core/whatsapp.js';
import { extractBasics, chatForAi, buildClaudePrompt, parseClaudeAnswer, mergeCustomer, findExistingCustomer, guessParty, dealLines, findExistingSupplier } from '../core/wa-extract.js';
import { REF_LABEL } from '../ui/entity.js';
import { localToday } from '../core/rules.js';
import { sourceFromFiles } from '../data/whatsapp-import.js';
import { saveIntake, saveSupplierIntake } from '../data/wa-intake.js';
import { getShare, removeShare } from '../data/share-inbox.js';

const ME_KEY = 'wa.myName';
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* מצב פרטי */ } };
const recall = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const baseName = (n) => String(n).split('/').pop();
const prettyName = (n) => baseName(n).replace(/^\d{8}-/, '');

const urls = new Set();
const blobUrl = (b) => { const u = URL.createObjectURL(b); urls.add(u); return u; };
window.addEventListener('hashchange', () => { for (const u of urls) URL.revokeObjectURL(u); urls.clear(); });

const CUSTOMER_FIELDS = [
  { name: 'name', label: 'שם הלקוח', required: true },
  { name: 'businessName', label: 'שם העסק' },
  { name: 'contactName', label: 'איש קשר' },
  { name: 'phone', label: 'טלפון', type: 'tel', dir: 'ltr' },
  { name: 'email', label: 'דוא"ל', type: 'email', dir: 'ltr' },
  { name: 'companyId', label: 'ח.פ. / עוסק מורשה', dir: 'ltr' },
  { name: 'city', label: 'עיר' },
  { name: 'address', label: 'כתובת' },
];
const SUPPLIER_FIELDS = [
  { name: 's_nameEn', label: 'שם החברה (אנגלית)', required: true, dir: 'ltr' },
  { name: 's_nameZh', label: 'שם החברה (סינית)', dir: 'ltr' },
  { name: 's_contactName', label: 'איש קשר' },
  { name: 's_phone', label: 'טלפון', type: 'tel', dir: 'ltr' },
  { name: 's_wechat', label: 'WeChat', dir: 'ltr' },
  { name: 's_email', label: 'דוא"ל', type: 'email', dir: 'ltr' },
  { name: 's_city', label: 'עיר' },
  { name: 's_alibabaUrl', label: 'קישור ל-Alibaba', dir: 'ltr' },
];
const sPrefix = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [`s_${k}`, v]));
const sUnprefix = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/^s_/, ''), v]));

const PROJECT_FIELDS = [
  { name: 'p_name', label: 'שם הפרויקט', required: true },
  { name: 'p_productType', label: 'סוג המוצר' },
  { name: 'p_plannedQty', label: 'כמות', type: 'number', dir: 'ltr' },
  { name: 'p_dueAt', label: 'תאריך יעד', type: 'date' },
  { name: 'p_description', label: 'מפרט ותיאור', type: 'textarea', full: true, rows: 5 },
];

function howTo() {
  return section('איך מעבירים שיחה מ-WhatsApp', h('div', { class: 'howto' },
    h('ol', {},
      h('li', {}, 'ב-WhatsApp פותחים את השיחה עם הלקוח ולוחצים על השם שלו למעלה.'),
      h('li', {}, 'בוחרים "ייצוא צ\'אט" ← "צירוף מדיה" (כדי שגם התמונות יגיעו).'),
      h('li', {}, isIos() ? 'בוחרים "שמירה בקבצים".' : 'משתפים אל "ניהול ייבוא", או שומרים בקבצים.'),
      h('li', {}, 'כאן: "בחירת קבצים" ובוחרים את הקובץ ששמרתם.')),
    h('p', { class: 'muted small' }, 'רק לכמה הודעות: מסמנים אותן ב-WhatsApp (לחיצה ארוכה ← עוד), מעתיקים, ומדביקים בתיבה "הדבקת הודעות".')));
}

/* ===================== שלב 1: בחירת השיחה ===================== */
export async function renderIntake(ctx, query = {}) {
  const { view } = ctx;
  const stage = h('div', {});
  const errorsEl = h('div', { class: 'form-errors', role: 'alert' });
  const fail = (e) => { setContent(stage); setContent(errorsEl, h('div', {}, e.message || String(e))); };

  const start = async (getSource) => {
    setContent(errorsEl);
    setContent(stage, h('p', { class: 'muted' }, 'קורא את השיחה…'));
    try { await renderResult(ctx, stage, await getSource()); stage.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { fail(e); }
  };

  // הגיע משיתוף מהטלפון (אנדרואיד)
  if (query.inbox) {
    const item = await getShare(query.inbox).catch(() => null);
    if (item) {
      const files = [...(item.files || [])];
      if (!files.some((f) => /\.(txt|zip)$/i.test(f.name)) && looksLikeChat(item.text)) files.push(new File([item.text], 'shared-chat.txt', { type: 'text/plain' }));
      setContent(view, pageHeader('קליטה מ-WhatsApp', { back: '#/whatsapp/share' }), errorsEl, stage);
      await start(async () => ({ ...(await sourceFromFiles(files)), inboxId: item.id }));
      return;
    }
  }

  const filesInput = h('input', { type: 'file', multiple: true, class: 'visually-hidden', id: 'wa-files',
    accept: '.txt,.zip,text/plain,application/zip,application/x-zip-compressed,image/*,application/pdf' });
  filesInput.addEventListener('change', () => { if (filesInput.files?.length) start(() => sourceFromFiles([...filesInput.files])); });
  const dropZone = h('label', { class: 'dropzone', for: 'wa-files' },
    icon('file', 28), h('strong', {}, 'בחירת קבצים'),
    h('span', { class: 'muted small' }, 'קובץ ZIP של "ייצוא צ\'אט", או קובץ ‎.txt (אפשר לבחור איתו גם תמונות)'),
    filesInput);
  ['dragover', 'dragenter'].forEach((ev) => dropZone.addEventListener(ev, (e) => { e.preventDefault(); dropZone.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => dropZone.addEventListener(ev, () => dropZone.classList.remove('over')));
  dropZone.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer?.files?.length) start(() => sourceFromFiles([...e.dataTransfer.files])); });

  const pasteBox = h('textarea', { id: 'wa-paste', rows: 5, dir: 'auto', placeholder: '[27/11/2026, 10:15:32] דני: שלום…' });
  const pasteBtn = h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => {
    const text = pasteBox.value;
    if (!looksLikeChat(text)) { setContent(errorsEl, h('div', {}, 'הטקסט לא נראה כמו הודעות WhatsApp. צריך שורות בסגנון: [27/11/2026, 10:15] שם: הודעה')); return; }
    start(async () => ({ text, media: new Map(), chatFileName: 'הודעות שהודבקו', suggestedTitle: '' }));
  } }, 'המשך עם הטקסט');

  setContent(view,
    pageHeader('קליטה מ-WhatsApp', { subtitle: 'מוציאים משיחה את פרטי הלקוח, מה הוא מבקש ואת התמונות. השיחה עצמה לא נשמרת.' }),
    h('section', { class: 'card' }, dropZone,
      h('details', { class: 'more-filters mt' }, h('summary', {}, 'או: הדבקת הודעות שהועתקו מ-WhatsApp'),
        h('label', { class: 'field field-full' }, h('span', { class: 'field-label' }, 'הודעות'), pasteBox), pasteBtn)),
    errorsEl, stage,
    h('div', { class: 'mt' }, howTo()),
    h('p', { class: 'muted small mt' }, h('a', { href: '#/whatsapp/share' }, 'פריטים ששותפו מהטלפון'), ' · ', h('a', { href: '#/whatsapp/chats' }, 'שיחות שנשמרו בעבר')));
}

/* ===================== שלב 2: מה נמצא, עריכה ואישור ===================== */
async function renderResult(ctx, stage, source) {
  const { store } = ctx;
  const parsed = parseChat(source.text, { fileNames: new Set(source.media.keys()) });
  if (!parsed.messages.length) throw new Error('לא נמצאו הודעות. בדקו שזה קובץ "ייצוא צ\'אט" של WhatsApp.');
  const title = source.suggestedTitle || '';
  const names = parsed.participants.map((p) => p.name);
  const stored = recall(ME_KEY);
  let myName = guessMe(parsed.participants, title) || (names.includes(stored) ? stored : null);
  const [customers, suppliers, projects] = await Promise.all([store.list('customers'), store.list('suppliers'), store.list('projects')]);
  let party = guessParty(parsed, { myName, title });

  const state = { ai: null };
  const errorsEl = h('div', { class: 'form-errors', role: 'alert' });

  // מי אני
  const meSel = h('select', { id: 'wa-me' }, h('option', { value: '' }, '— לא ידוע —'),
    names.map((n) => h('option', { value: n, selected: n === myName || null }, n)));

  // לקוח
  const customerForm = h('form', { class: 'form', onsubmit: (e) => e.preventDefault() });
  const matchSel = h('select', { id: 'wa-match' });
  const matchHint = h('span', { class: 'field-hint' });

  // ספק
  const supplierForm = h('form', { class: 'form', onsubmit: (e) => e.preventDefault() });
  const supMatchSel = h('select', { id: 'wa-sup-match' });
  const supHint = h('span', { class: 'field-hint' });
  const projSel = h('select', { id: 'wa-sup-project' }, h('option', { value: '' }, '— ללא פרויקט —'),
    projects.slice().sort((a, b) => ((a.number || '') < (b.number || '') ? 1 : -1)).map((r) => h('option', { value: r.id }, REF_LABEL.projects(r))));
  const dealBox = h('textarea', { id: 'wa-deal', rows: 6, dir: 'auto', placeholder: 'מחירים, זמני ייצור, משלוח, מה פתוח. מתמלא מהתשובה של Claude.' });

  // קבצים
  const filesBox = h('div', {});
  // פרויקט, בקשות, משימות
  const projToggle = h('input', { type: 'checkbox', id: 'wa-proj' });
  const projForm = h('form', { class: 'form', onsubmit: (e) => e.preventDefault() });
  const reqList = h('div', { class: 'wi-list' });
  const taskList = h('div', { class: 'wi-list' });
  const summaryEl = h('div', {});

  const basicsNow = () => extractBasics(parsed, { myName, title });
  let basics = basicsNow();

  const renderCustomer = (values) => {
    const match = findExistingCustomer(customers, values);
    setContent(matchSel, h('option', { value: '' }, 'לקוח חדש'),
      customers.slice().sort((a, b) => ((a.name || '') < (b.name || '') ? -1 : 1))
        .map((c) => h('option', { value: c.id, selected: c.id === match?.id || null }, [c.name, c.phone].filter(Boolean).join(' · '))));
    const syncHint = () => setContent(matchHint, matchSel.value ? 'הלקוח הקיים יעודכן: יתמלאו רק שדות שריקים אצלו, ושום פרט קיים לא יימחק.' : 'ייווצר לקוח חדש בסטטוס "ליד חדש".');
    matchSel.onchange = syncHint; syncHint();
    const extra = [];
    if (basics.phones.length > 1) extra.push(`טלפונים נוספים בשיחה: ${basics.phones.slice(1).map((p) => p.value).join(', ')}`);
    if (basics.emails.length > 1) extra.push(`מיילים נוספים: ${basics.emails.slice(1).map((p) => p.value).join(', ')}`);
    if (basics.links.length) extra.push(`קישורים: ${basics.links.map((l) => l.value).join(' ')}`);
    setContent(customerForm, formFields(CUSTOMER_FIELDS, values),
      extra.length ? h('p', { class: 'muted small', dir: 'auto' }, extra.join(' · ')) : null);
  };

  const renderSupplier = (values) => {
    const match = findExistingSupplier(suppliers, values);
    setContent(supMatchSel, h('option', { value: '' }, 'ספק חדש'),
      suppliers.slice().sort((a, b) => ((REF_LABEL.suppliers(a) || '') < (REF_LABEL.suppliers(b) || '') ? -1 : 1))
        .map((x) => h('option', { value: x.id, selected: x.id === match?.id || null }, REF_LABEL.suppliers(x))));
    const sync = () => setContent(supHint, supMatchSel.value ? 'הספק הקיים יעודכן: יתמלאו רק שדות שריקים אצלו.' : 'ייווצר ספק חדש בסטטוס "ספק פוטנציאלי".');
    supMatchSel.onchange = sync; sync();
    setContent(supplierForm, formFields(SUPPLIER_FIELDS, sPrefix(values)));
  };
  const supplierBasics = () => ({ nameEn: '', contactName: basics.customer.name, phone: basics.customer.phone, email: basics.customer.email });

  const fileChecks = new Map();
  const renderFiles = (relevant = null) => {
    fileChecks.clear();
    const list = basics.files.filter((f) => source.media.has(baseName(f.file)) && fileKind(f.file) !== 'sticker');
    if (!list.length) {
      const missing = basics.files.length;
      setContent(filesBox, h('p', { class: 'muted' }, missing ? 'הלקוח שלח קבצים, אבל הם לא נכללו בייצוא. כדי לקבל אותם, מייצאים עם "צירוף מדיה".' : 'הלקוח לא שלח קבצים בשיחה.'));
      return;
    }
    const want = relevant && new Set(relevant.map(baseName));
    const tiles = list.map((f) => {
      const name = baseName(f.file);
      const src = source.media.get(name);
      const kind = fileKind(name);
      const cb = h('input', { type: 'checkbox', checked: (want ? want.has(name) : kind === 'image' || kind === 'document') ? true : null });
      fileChecks.set(name, { cb, f, src });
      const thumb = kind === 'image' ? h('img', { class: 'wi-thumb', alt: prettyName(name), loading: 'lazy' }) : h('span', { class: 'wi-thumb wi-thumb-file' }, icon('file', 22));
      if (kind === 'image') src.load().then((b) => { thumb.src = blobUrl(b); }).catch(() => {});
      return h('label', { class: 'wi-tile' }, cb, thumb, h('small', { dir: 'auto' }, f.caption || prettyName(name)));
    });
    setContent(filesBox, h('p', { class: 'muted small' }, party === 'supplier' ? 'הקבצים המסומנים יישמרו במסמכי הפרויקט שנבחר למעלה.' : 'הקבצים המסומנים יישמרו במסמכי הפרויקט.'), h('div', { class: 'wi-tiles' }, tiles));
  };

  const row = (list, item, withDate) => {
    const cb = h('input', { type: 'checkbox', checked: true });
    const t = h('input', { type: 'text', dir: 'auto', value: item.title || '' });
    const d = withDate ? h('input', { type: 'date', value: item.dueAt || localToday() }) : null;
    const desc = item.description ? h('small', { class: 'muted', dir: 'auto' }, item.description) : null;
    const el = h('div', { class: 'wi-row' }, cb, h('div', { class: 'wi-row-main' }, t, desc), d);
    el.read = () => (cb.checked && t.value.trim() ? { title: t.value.trim(), dueAt: d?.value || '', description: item.description || '' } : null);
    list.append(el);
  };

  const renderProject = (p) => {
    setContent(projForm, formFields(PROJECT_FIELDS, p ? { p_name: p.name, p_productType: p.productType, p_plannedQty: p.plannedQty ?? '', p_dueAt: p.dueAt, p_description: p.description } : {}));
    projForm.hidden = !projToggle.checked;
  };
  projToggle.addEventListener('change', () => { projForm.hidden = !projToggle.checked; });

  const refreshBasics = () => {
    basics = basicsNow();
    renderCustomer(mergeCustomer(basics.customer, state.ai?.customer));
    renderSupplier(mergeCustomer(supplierBasics(), state.ai?.supplier));
    renderFiles(state.ai?.relevantFiles?.length ? state.ai.relevantFiles : null);
  };
  const meNotice = h('p', { class: 'notice', hidden: myName ? true : null }, 'בחרו למטה מי אתם בשיחה, כדי שהפרטים שלכם לא ייקלטו כפרטי הלקוח. הבחירה נשמרת לפעם הבאה.');
  meSel.addEventListener('change', () => { myName = meSel.value || null; meNotice.hidden = !!myName; if (myName) remember(ME_KEY, myName); refreshBasics(); });
  if (myName) remember(ME_KEY, myName);

  // ניתוח עם Claude
  const prompt = () => buildClaudePrompt(chatForAi(parsed, { myName }), { party, files: basics.files.map((f) => baseName(f.file)), today: localToday() });
  const answerBox = h('textarea', { id: 'wa-answer', rows: 4, dir: 'auto', placeholder: 'הדביקו כאן את כל התשובה של Claude' });
  const copyBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    const text = prompt();
    try { await navigator.clipboard.writeText(text); toast('הועתק. עכשיו מדביקים ב-Claude'); copyBtn.textContent = '✓ הועתק'; }
    catch { // דפדפן שחוסם העתקה — מציגים את הטקסט לסימון ידני
      const ta = h('textarea', { rows: 6, readonly: true }); ta.value = text;
      copyBtn.after(h('div', { class: 'field field-full mt' }, h('span', { class: 'field-hint' }, 'ההעתקה האוטומטית נחסמה. סמנו את כל הטקסט והעתיקו:'), ta));
      ta.focus(); ta.select();
    }
  } }, icon('copy', 18), 'העתקת השיחה + ההוראות');
  const fillBtn = h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => {
    setContent(errorsEl);
    try {
      const ai = parseClaudeAnswer(answerBox.value);
      state.ai = ai;
      if (ai.supplier && party !== 'supplier') setParty('supplier');
      if (party === 'supplier') {
        renderSupplier(mergeCustomer(sUnprefix(readForm(supplierForm)), ai.supplier));
        dealBox.value = [ai.summary, ...dealLines(ai.deal)].filter(Boolean).join('\n');
      } else {
        renderCustomer(mergeCustomer(readForm(customerForm), ai.customer));
        if (ai.project) { projToggle.checked = true; renderProject(ai.project); }
      }
      setContent(reqList); ai.requests.forEach((r) => row(reqList, r, false));
      setContent(taskList); ai.tasks.forEach((t) => row(taskList, t, true));
      renderFiles(ai.relevantFiles.length ? ai.relevantFiles : null);
      setContent(summaryEl, ai.summary ? h('p', { class: 'notice notice-info', dir: 'auto' }, h('strong', {}, 'סיכום: '), ai.summary) : null);
      toast('הפרטים מולאו. בדקו ואשרו למטה');
      fillBtn.textContent = '✓ מולא';
    } catch (e) { setContent(errorsEl, h('div', {}, e.message)); errorsEl.scrollIntoView({ block: 'center' }); }
  } }, 'מילוי מהתשובה');

  const saveBtn = h('button', { class: 'btn btn-primary', type: 'button' }, 'שמירה');
  const progress = h('span', { class: 'muted' });
  saveBtn.addEventListener('click', async () => {
    setContent(errorsEl);
    if (party === 'supplier') return saveSupplier();
    const c = readForm(customerForm);
    const customerId = matchSel.value || null;
    if (!customerId && !c.name) { setContent(errorsEl, h('div', {}, 'חסר שם לקוח')); return; }
    let project = null;
    if (projToggle.checked) {
      const p = readForm(projForm);
      if (!p.p_name) { setContent(errorsEl, h('div', {}, 'חסר שם לפרויקט')); return; }
      const qty = Number(String(p.p_plannedQty).replace(/[^\d.]/g, ''));
      project = { name: p.p_name, productType: p.p_productType, plannedQty: qty > 0 ? Math.round(qty) : null, dueAt: p.p_dueAt, description: p.p_description };
    }
    const files = [...fileChecks.values()].filter((x) => x.cb.checked).map(({ f, src }) => ({ name: baseName(f.file), size: src.size, load: src.load, caption: f.caption, title: f.caption ? f.caption.split('\n')[0].slice(0, 80) : prettyName(f.file) }));
    if (files.length && !project) { setContent(errorsEl, h('div', {}, 'קבצים נשמרים במסמכי פרויקט. סמנו "ליצור פרויקט", או בטלו את סימון הקבצים.')); return; }
    saveBtn.disabled = true;
    try {
      const r = await saveIntake(store, {
        customerId, customer: c, project,
        requests: [...reqList.children].map((el) => el.read()).filter(Boolean),
        tasks: [...taskList.children].map((el) => el.read()).filter(Boolean),
        files, summary: state.ai?.summary || '',
        onProgress: (t) => setContent(progress, t),
      });
      if (source.inboxId) await removeShare(source.inboxId).catch(() => {});
      const parts = [r.created ? 'נוצר לקוח' : (r.filled.length ? 'הלקוח עודכן' : 'הלקוח קיים'),
        r.project && 'פרויקט', r.requests && `${r.requests} בקשות`, r.tasks && `${r.tasks} משימות`, r.docs && `${r.docs} קבצים`, r.alreadyThere && `${r.alreadyThere} קבצים כבר היו בפרויקט ודולגו`].filter(Boolean);
      toast(`נשמר: ${parts.join(', ')}`);
      location.hash = r.project ? `#/projects/${r.project.id}` : `#/customers/${r.customer.id}`;
    } catch (e) { setContent(errorsEl, h('div', {}, e.message)); saveBtn.disabled = false; setContent(progress); }
  });

  const saveSupplier = async () => {
    const sv = sUnprefix(readForm(supplierForm));
    const supplierId = supMatchSel.value || null;
    if (!supplierId && !sv.nameEn) { setContent(errorsEl, h('div', {}, 'חסר שם לספק')); return; }
    const files = [...fileChecks.values()].filter((x) => x.cb.checked).map(({ f, src }) => ({ name: baseName(f.file), size: src.size, load: src.load, caption: f.caption, title: f.caption ? f.caption.split('\n')[0].slice(0, 80) : prettyName(f.file) }));
    if (files.length && !projSel.value) { setContent(errorsEl, h('div', {}, 'קבצים נשמרים במסמכי פרויקט. בחרו פרויקט, או בטלו את סימון הקבצים.')); return; }
    saveBtn.disabled = true;
    try {
      const r = await saveSupplierIntake(store, {
        supplierId, supplier: { ...sv, whatsapp: sv.phone }, contactName: sv.contactName, projectId: projSel.value || null,
        summaryText: dealBox.value, tasks: [...taskList.children].map((el) => el.read()).filter(Boolean), files,
        onProgress: (t) => setContent(progress, t),
      });
      if (source.inboxId) await removeShare(source.inboxId).catch(() => {});
      const parts = [r.created ? 'נוצר ספק' : (r.filled.length ? 'הספק עודכן' : 'הספק קיים'), r.linked && 'שויך לפרויקט', r.comm && 'סיכום ביומן', r.tasks && `${r.tasks} משימות`, r.docs && `${r.docs} קבצים`, r.alreadyThere && `${r.alreadyThere} קבצים כבר היו בפרויקט ודולגו`].filter(Boolean);
      toast(`נשמר: ${parts.join(', ')}`);
      location.hash = projSel.value ? `#/projects/${projSel.value}` : `#/suppliers/${r.supplier.id}`;
    } catch (e) { setContent(errorsEl, h('div', {}, e.message)); saveBtn.disabled = false; setContent(progress); }
  };

  // לקוח או ספק
  const partySel = h('select', { id: 'wa-party' }, h('option', { value: 'customer' }, 'לקוח'), h('option', { value: 'supplier' }, 'ספק'));
  const customerOnly = []; const supplierOnly = [];
  const setParty = (v) => {
    party = v; partySel.value = v;
    for (const el of customerOnly) el.hidden = v !== 'customer';
    for (const el of supplierOnly) el.hidden = v !== 'supplier';
    copyBtn.textContent = ''; copyBtn.append(icon('copy', 18), 'העתקת השיחה + ההוראות');
    renderFiles(state.ai?.relevantFiles?.length ? state.ai.relevantFiles : null);
  };
  partySel.addEventListener('change', () => setParty(partySel.value));

  renderSupplier(supplierBasics());
  renderCustomer(basics.customer);
  renderFiles();
  renderProject(null);

  const only = (list, node) => { const el = h('div', { class: 'mt' }, node); list.push(el); return el; };
  const field = (label, el, hint) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), el, hint || null);
  const span = (a, b) => (a && b ? `${a.slice(8, 10)}/${a.slice(5, 7)}/${a.slice(0, 4)} עד ${b.slice(8, 10)}/${b.slice(5, 7)}/${b.slice(0, 4)}` : '');
  setContent(stage,
    section('השיחה', h('div', {},
      h('p', { class: 'muted' }, [title && `"${title}"`, `${basics.messageCount} הודעות`, span(parsed.firstAt, parsed.lastAt)].filter(Boolean).join(' · ')),
      meNotice,
      h('div', { class: 'form-grid' }, field('השיחה היא עם', partySel), field('מי אני בשיחה', meSel, h('span', { class: 'field-hint' }, 'כדי שהטלפון והמייל שלי לא ייקלטו כפרטי הלקוח'))))),
    h('div', { class: 'mt' }, section('ניתוח מלא עם Claude (בלי עלות)', h('div', {},
      h('ol', { class: 'wi-steps' },
        h('li', {}, copyBtn),
        h('li', {}, h('a', { class: 'btn btn-ghost', href: 'https://claude.ai/new', target: '_blank', rel: 'noopener' }, 'פתיחת Claude'), h('span', { class: 'muted small' }, ' ומדביקים שם כהודעה חדשה')),
        h('li', {}, h('label', { class: 'field field-full' }, h('span', { class: 'field-label' }, 'מעתיקים את התשובה של Claude ומדביקים כאן'), answerBox), fillBtn)),
      summaryEl))),
    only(customerOnly, section('הלקוח', h('div', {},
      h('div', { class: 'form-grid' }, field('לשמור אל', matchSel, matchHint)), customerForm))),
    only(customerOnly, section('פרויקט', h('div', {},
      h('label', { class: 'field field-check' }, projToggle, h('span', {}, 'ליצור פרויקט חדש ללקוח')), projForm))),
    only(customerOnly, section('בקשות הלקוח (מול הספק)', h('div', {}, reqList,
      h('button', { class: 'link-btn', type: 'button', onclick: () => row(reqList, { title: '' }, false) }, '+ הוספת בקשה'),
      h('p', { class: 'muted small' }, 'בקשות נשמרות רק כשנוצר פרויקט.')))),
    only(supplierOnly, section('הספק', h('div', {},
      h('div', { class: 'form-grid' }, field('לשמור אל', supMatchSel, supHint), field('פרויקט', projSel, h('span', { class: 'field-hint' }, 'הספק ישויך לפרויקט, והקבצים יישמרו בו'))), supplierForm))),
    only(supplierOnly, section('תנאים וסיכום', h('div', {},
      h('label', { class: 'field field-full' }, h('span', { class: 'field-label' }, 'יישמר כסיכום ביומן התקשורת של הספק'), dealBox)))),
    h('div', { class: 'mt' }, section('משימות', h('div', {}, taskList,
      h('button', { class: 'link-btn', type: 'button', onclick: () => row(taskList, { title: '' }, true) }, '+ הוספת משימה')))),
    h('div', { class: 'mt' }, section('תמונות וקבצים מהשיחה', filesBox)),
    errorsEl,
    h('div', { class: 'form-actions mt' }, saveBtn, progress));
  setParty(party);
}
