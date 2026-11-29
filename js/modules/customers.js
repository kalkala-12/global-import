/** מודול לקוחות: רשימה, חיפוש, סינון, יצירה, עריכה, כרטיס לקוח וציר זמן. */
import { h, icon, fmtDate, fmtDateTime, relativeDays, todayIso } from '../ui/dom.js';
import { statusBadge, emptyState, pageHeader, formFields, readForm, toast, modal, confirmDialog, setContent } from '../ui/components.js';
import { STATUSES, CUSTOMER_TYPES, CUSTOMER_SOURCES, statusOf } from '../data/schema.js';
import { section, miniList } from '../ui/entity.js';
import { isTaskOpen, taskBucket, localToday, REQUEST_FINAL } from '../core/rules.js';
import { loadAllFinance } from './project-finance.js';
import { commsTimeline } from './communications.js';
import { partyFilesSection } from './documents.js';
import { formatMinor, sumMinor } from '../core/money.js';
import { ensureOpenFolder, newFolder, folderNeedsProduct, folderToProduct } from '../data/customer-folder.js';
import { findTwins, mergeCustomers } from '../data/customer-merge.js';
import { withoutAutomations } from '../automations.js';

const FIELDS = [
  { name: 'name', label: 'שם הלקוח', required: true, autocomplete: 'name' },
  { name: 'businessName', label: 'שם העסק', autocomplete: 'organization' },
  { name: 'companyId', label: 'ח.פ. / עוסק מורשה', inputmode: 'numeric', dir: 'ltr' },
  { name: 'contactName', label: 'איש קשר' },
  { name: 'phone', label: 'טלפון', type: 'tel', dir: 'ltr', autocomplete: 'tel' },
  { name: 'whatsapp', label: 'WhatsApp', type: 'tel', dir: 'ltr', hint: 'אם ריק — ייעשה שימוש בטלפון' },
  { name: 'email', label: 'דוא"ל', type: 'email', dir: 'ltr', autocomplete: 'email' },
  { name: 'city', label: 'עיר' },
  { name: 'address', label: 'כתובת', full: true },
  { name: 'joinedAt', label: 'תאריך הצטרפות', type: 'date', default: todayIso() },
  { name: 'source', label: 'מקור הגעה', type: 'select', options: CUSTOMER_SOURCES, allowEmpty: true },
  { name: 'type', label: 'סוג לקוח', type: 'select', options: CUSTOMER_TYPES },
  { name: 'status', label: 'סטטוס', type: 'select', options: STATUSES.customers },
  { name: 'notes', label: 'הערות כלליות', type: 'textarea', full: true },
];

const FIELD_LABELS = Object.fromEntries(FIELDS.map((f) => [f.name, f.label]));
const labelOf = (list, key) => list.find((x) => x.key === key)?.label || '—';

/** 050-1234567 → 972501234567 */
export function waNumber(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('972')) return d;
  if (d.startsWith('0')) return '972' + d.slice(1);
  return d;
}

function validate(data) {
  const errors = [];
  if (!data.name) errors.push('יש להזין שם לקוח');
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) errors.push('כתובת הדוא"ל אינה תקינה');
  if (data.phone && data.phone.replace(/\D/g, '').length < 9) errors.push('מספר הטלפון קצר מדי');
  return errors;
}

/* ---------- רשימה ---------- */
export async function renderList(ctx, query = {}) {
  const { store, view } = ctx;
  const state = {
    q: query.q || '', status: query.status || '', archived: query.archived === '1',
    sort: query.sort || 'updated', from: query.from || '', to: query.to || '',
  };

  const listEl = h('div', { class: 'list' });
  const countEl = h('span', { class: 'muted' });

  async function refresh() {
    let rows = await store.search('customers', state.q, state.archived ? { archivedOnly: true } : {});
    if (state.status) rows = rows.filter((r) => r.status === state.status);
    if (state.from) rows = rows.filter((r) => (r.joinedAt || '') >= state.from);
    if (state.to) rows = rows.filter((r) => (r.joinedAt || '') <= state.to);
    const sorters = {
      updated: (a, b) => (a.updatedAt < b.updatedAt ? 1 : -1),
      name: (a, b) => a.name.localeCompare(b.name, 'he'),
      joined: (a, b) => ((a.joinedAt || '') < (b.joinedAt || '') ? 1 : -1),
      number: (a, b) => (a.number > b.number ? 1 : -1),
    };
    rows.sort(sorters[state.sort]);
    countEl.textContent = `${rows.length} לקוחות`;
    const q = new URLSearchParams(Object.entries(state).filter(([, v]) => v && v !== 'updated').map(([k, v]) => [k, v === true ? '1' : v]));
    history.replaceState(null, '', `#/customers${q.toString() ? '?' + q : ''}`);

    setContent(listEl, rows.length ? [
      h('div', { class: 'row row-head', 'aria-hidden': 'true' },
        h('span', {}, 'לקוח'), h('span', {}, 'טלפון'), h('span', {}, 'עיר'), h('span', {}, 'סטטוס'), h('span', {}, 'עודכן')),
      ...rows.map((c) => h('a', { class: 'row', href: `#/customers/${c.id}` },
        h('span', { class: 'cell-main' },
          h('strong', {}, c.name), h('small', { class: 'muted' }, [c.number, c.businessName].filter(Boolean).join(' · ')),
          c.isDemo ? h('span', { class: 'badge badge-muted' }, 'הדגמה') : null),
        h('span', { class: 'cell', dir: 'ltr' }, c.phone || '—'),
        h('span', { class: 'cell' }, c.city || '—'),
        h('span', { class: 'cell' }, statusBadge('customers', c.status)),
        h('span', { class: 'cell muted' }, relativeDays(c.updatedAt)))),
    ] : emptyState(
      state.q || state.status || state.from || state.to ? 'לא נמצאו לקוחות מתאימים' : state.archived ? 'אין לקוחות בארכיון' : 'עדיין אין לקוחות',
      state.q || state.status ? 'נסה לשנות את החיפוש או את הסינון.' : null,
      !state.archived && !state.q && !state.status ? h('a', { class: 'btn btn-primary', href: '#/customers/new' }, icon('plus', 18), 'לקוח חדש') : null));
  }

  const search = h('input', { type: 'search', placeholder: 'שם, טלפון, עסק, מספר לקוח…', value: state.q, 'aria-label': 'חיפוש לקוחות' });
  search.addEventListener('input', () => { state.q = search.value; refresh(); });

  const statusSel = h('select', { 'aria-label': 'סינון לפי סטטוס' },
    h('option', { value: '' }, 'כל הסטטוסים'),
    STATUSES.customers.map((s) => h('option', { value: s.key, selected: state.status === s.key || null }, s.label)));
  statusSel.addEventListener('change', () => { state.status = statusSel.value; refresh(); });

  const sortSel = h('select', { 'aria-label': 'מיון' },
    [['updated', 'עודכן לאחרונה'], ['name', 'שם'], ['joined', 'תאריך הצטרפות'], ['number', 'מספר לקוח']]
      .map(([k, l]) => h('option', { value: k, selected: state.sort === k || null }, `מיון: ${l}`)));
  sortSel.addEventListener('change', () => { state.sort = sortSel.value; refresh(); });

  const from = h('input', { type: 'date', value: state.from, 'aria-label': 'הצטרף מתאריך' });
  const to = h('input', { type: 'date', value: state.to, 'aria-label': 'הצטרף עד תאריך' });
  from.addEventListener('change', () => { state.from = from.value; refresh(); });
  to.addEventListener('change', () => { state.to = to.value; refresh(); });

  const archivedBtn = h('button', { class: `chip ${state.archived ? 'on' : ''}`, type: 'button', 'aria-pressed': String(state.archived) }, icon('archive', 16), 'ארכיון');
  archivedBtn.addEventListener('click', () => {
    state.archived = !state.archived;
    archivedBtn.classList.toggle('on', state.archived);
    archivedBtn.setAttribute('aria-pressed', String(state.archived));
    refresh();
  });

  const moreFilters = h('details', { class: 'more-filters', open: state.from || state.to ? true : null },
    h('summary', {}, 'סינון לפי תאריך הצטרפות'),
    h('div', { class: 'filters' }, h('label', {}, 'מ־', from), h('label', {}, 'עד', to)));

  setContent(view,
    pageHeader('לקוחות', { subtitle: countEl, actions: [h('a', { class: 'btn btn-primary hide-mobile', href: '#/customers/new' }, icon('plus', 18), 'לקוח חדש')] }),
    h('div', { class: 'toolbar' }, h('div', { class: 'search-box' }, icon('search', 18), search), statusSel, sortSel, archivedBtn),
    moreFilters,
    listEl);
  await refresh();
}

/* ---------- טופס יצירה / עריכה ---------- */
export async function renderForm(ctx, id = null) {
  const { store, view, router } = ctx;
  const existing = id ? await store.get('customers', id) : null;
  if (id && !existing) return notFound(view);
  const values = existing || { status: 'lead', type: 'business', joinedAt: todayIso() };

  const errorsEl = h('div', { class: 'form-errors', role: 'alert' });
  const form = h('form', { class: 'card form', novalidate: true },
    formFields(FIELDS, values),
    errorsEl,
    h('div', { class: 'form-actions' },
      h('button', { class: 'btn btn-primary', type: 'submit' }, existing ? 'שמירת שינויים' : 'יצירת לקוח'),
      h('a', { class: 'btn btn-ghost', href: existing ? `#/customers/${id}` : '#/customers' }, 'ביטול')));

  let saving = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (saving) return;
    const data = readForm(form);
    const errors = validate(data);
    setContent(errorsEl, errors.map((x) => h('div', {}, x)));
    if (errors.length) return;

    const dups = await store.findDuplicates('customers', data, id);
    if (dups.length && !(await confirmDuplicate(dups))) return;

    saving = true;
    try {
      const rec = existing ? await store.update('customers', id, data) : await store.create('customers', data);
      toast(existing ? 'השינויים נשמרו' : `הלקוח נוצר (${rec.number})`);
      router.go(`#/customers/${rec.id}`);
    } catch (err) {
      setContent(errorsEl, h('div', {}, `השמירה נכשלה: ${err.message}`));
    } finally { saving = false; }
  });

  setContent(view,
    pageHeader(existing ? `עריכת לקוח · ${existing.name}` : 'לקוח חדש', { back: existing ? `#/customers/${id}` : '#/customers' }),
    form);
  form.querySelector('input')?.focus();
}

function confirmDuplicate(dups) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v, c) => { done = true; resolve(v); c(); };
    modal({
      title: 'ייתכן שהלקוח כבר קיים',
      body: h('div', {},
        h('p', {}, 'נמצאו לקוחות קיימים עם פרטים זהים:'),
        h('ul', { class: 'dup-list' }, dups.map((d) => h('li', {},
          h('a', { href: `#/customers/${d.record.id}`, target: '_self' }, `${d.record.name} (${d.record.number})`),
          ` — ${d.fields.map((f) => FIELD_LABELS[f]).join(', ')} זהה`)))),
      onClose: () => { if (!done) resolve(false); },
      actions: [
        { label: 'חזרה לטופס', onClick: (c) => finish(false, c) },
        { label: 'לשמור בכל זאת', primary: true, onClick: (c) => finish(true, c) },
      ],
    });
  });
}

/* ---------- כרטיס לקוח ---------- */
export async function renderCard(ctx, id) {
  const { store, view } = ctx;
  const c = await store.get('customers', id);
  if (!c) return notFound(view);

  const wa = waNumber(c.whatsapp || c.phone);
  const quick = h('div', { class: 'quick-actions' },
    c.phone ? h('a', { class: 'btn btn-soft', href: `tel:${c.phone.replace(/[^\d+]/g, '')}` }, icon('phone', 18), 'חיוג') : null,
    wa ? h('a', { class: 'btn btn-soft', href: `https://wa.me/${wa}`, target: '_blank', rel: 'noopener' }, icon('wa', 18), 'פתיחת WhatsApp') : null,
    c.email ? h('a', { class: 'btn btn-soft', href: `mailto:${c.email}` }, icon('mail', 18), 'דוא"ל') : null);

  const statusSel = h('select', { class: 'status-select', 'aria-label': 'שינוי סטטוס', disabled: c.archivedAt ? true : null },
    STATUSES.customers.map((s) => h('option', { value: s.key, selected: c.status === s.key || null }, s.label)));
  statusSel.addEventListener('change', async () => {
    await store.update('customers', id, { status: statusSel.value });
    toast(`הסטטוס עודכן ל"${statusOf('customers', statusSel.value).label}"`);
    renderCard(ctx, id);
  });

  const detail = (label, value, attrs = {}) => h('div', { class: 'detail' }, h('dt', {}, label), h('dd', attrs, value || '—'));

  const archiveBtn = c.archivedAt
    ? h('button', { class: 'btn btn-ghost', onclick: async () => { await store.restore('customers', id); toast('הלקוח שוחזר'); renderCard(ctx, id); } }, 'שחזור מהארכיון')
    : h('button', { class: 'btn btn-ghost', onclick: async () => {
      const ok = await confirmDialog({ title: 'העברה לארכיון', text: `להעביר את "${c.name}" לארכיון? המידע לא יימחק ואפשר לשחזר אותו בכל עת.`, confirmLabel: 'העברה לארכיון' });
      if (!ok) return;
      await store.archive('customers', id);
      toast('הלקוח הועבר לארכיון');
      renderCard(ctx, id);
    } }, icon('archive', 18), 'ארכיון');

  const [projects, tasks, requests, allProducts] = await Promise.all([store.list('projects'), store.list('tasks'), store.list('customer_requests'), store.list('products')]);
  const myProjects = projects.filter((p) => p.customerId === id);
  const pIds = new Set(myProjects.map((p) => p.id));
  const myTasks = tasks.filter((t) => isTaskOpen(t) && (t.customerId === id || pIds.has(t.projectId)))
    .sort((a, b) => ((a.dueAt || '9') > (b.dueAt || '9') ? 1 : -1));
  const myReq = requests.filter((q) => pIds.has(q.projectId) && !REQUEST_FINAL.includes(q.status));
  const today = localToday();
  // מוצרים ישירות על הלקוח. התיק (פנייה) נבחר / נפתח לבד
  const pById = new Map(myProjects.map((p) => [p.id, p]));
  const myProducts = allProducts.filter((x) => pById.has(x.projectId))
    .sort((a, b) => ((a.createdAt || '') < (b.createdAt || '') ? 1 : -1));
  const back = encodeURIComponent(`#/customers/${id}`);
  const goNewProduct = (folder) => { location.hash = `#/products/new?projectId=${folder.id}&return=${back}`; };
  // תיקים שנרשמו במקום מוצר (לפני שבוטלו הפרויקטים): מציגים אותם כאן עם כפתור "להפוך למוצר"
  const pending = myProjects.filter((p) => folderNeedsProduct(p, allProducts.filter((x) => x.projectId === p.id).length, c));
  const pendingBox = pending.length ? h('div', { style: 'margin-bottom:12px' },
    h('p', { class: 'muted' }, 'רשומים כתיק ועוד לא כמוצר. לוחצים "להפוך למוצר" והם יופיעו כאן עם התמונות שלהם:'),
    ...pending.map((p) => h('div', { style: 'display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-top:6px' },
      h('a', { href: `#/projects/${p.id}` }, [p.productType || p.name, p.plannedQty ? ` · ${Number(p.plannedQty).toLocaleString('he-IL')} יח'` : ''].join('')),
      h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: async (e) => {
        const btn = e.currentTarget; btn.disabled = true;
        try { await withoutAutomations(() => folderToProduct(store, p.id)); toast('נוסף כמוצר'); } catch (err) { toast(err.message || 'לא הצלחתי', 'danger'); }
        renderCard(ctx, id);
      } }, 'להפוך למוצר')))) : null;
  const productsSection = section(`מוצרים (${myProducts.length})`, h('div', {}, pendingBox, pending.length && !myProducts.length ? null : miniList(myProducts, {
    route: 'products', label: (x) => x.nameHe || x.nameEn || 'מוצר',
    sub: (x) => [x.qty ? ` · ${x.qty.toLocaleString('he-IL')} יח'` : '', myProjects.length > 1 ? ` · ${pById.get(x.projectId)?.name || ''}` : ''].join(''),
    empty: 'עדיין אין מוצרים. לוחצים "+ מוצר" ומוסיפים. מוצר שהוספתם ולא מופיע כאן? מחפשים את שמו בחיפוש למעלה, ובכרטיס שלו רואים לאיזה לקוח הוא שויך.',
  })), { actions: c.archivedAt ? [] : [
    h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: async () => goNewProduct(await withoutAutomations(() => ensureOpenFolder(store, c))) }, icon('plus', 16), 'מוצר'),
    myProducts.length ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', title: 'הלקוח חזר עם בקשה חדשה: מוצרים, עמלה והזמנה נפרדים', onclick: async () => {
      if (!(await confirmDialog({ title: 'פנייה חדשה', text: 'הלקוח חזר עם בקשה חדשה? המוצרים הבאים יקבלו עמלה, הזמנה ומשלוח נפרדים מהקודמים.', confirmLabel: 'פנייה חדשה' }))) return;
      goNewProduct(await withoutAutomations(() => newFolder(store, c)));
    } }, 'פנייה חדשה') : null,
  ].filter(Boolean) });
  // אותו אדם פעמיים (שם / טלפון זהים): מציעים לאחד, כדי שהמוצרים לא "ייעלמו" בכרטיס השני
  const allCustomers = await store.list('customers', { includeArchived: true });
  const twins = c.archivedAt ? [] : findTwins(allCustomers, c).map((t) => {
    const tp = new Set(projects.filter((p) => p.customerId === t.id).map((p) => p.id));
    return { t, products: allProducts.filter((x) => tp.has(x.projectId)).length, folders: tp.size };
  }).filter((x) => !x.t.archivedAt || x.folders);
  const twinsSection = twins.length ? h('section', { class: 'card', style: 'margin-bottom:16px;border-color:var(--warn, #d97706)' },
    h('h2', {}, 'נראה שהלקוח הזה פתוח פעמיים'),
    h('p', { class: 'muted' }, 'יש כרטיס נוסף עם אותו שם או טלפון. איחוד מעביר לכאן את המוצרים, התיקים, המשימות והקבצים, והכרטיס השני עובר לארכיון.'),
    ...twins.map(({ t, products: n, folders }) => h('div', { style: 'display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-top:8px' },
      h('a', { href: `#/customers/${t.id}` }, `${t.name} · ${t.number || ''}${t.phone ? ` · ${t.phone}` : ''} · ${n} מוצרים${folders ? `, ${folders} תיקים` : ''}`),
      h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: async (e) => {
        const btn = e.currentTarget;
        if (!(await confirmDialog({ title: 'איחוד לקוחות', text: `להעביר הכול מ"${t.name}" (${t.number || ''}) לכרטיס הזה? הכרטיס השני יעבור לארכיון ואפשר לשחזר אותו.`, confirmLabel: 'איחוד' }))) return;
        btn.disabled = true;
        try {
          const r = await withoutAutomations(() => mergeCustomers(store, id, t.id, (m) => { btn.textContent = m; }));
          toast(`אוחד. הועברו ${r.moved} רשומות`);
        } catch (err) { toast(err.message || 'האיחוד נכשל', 'danger'); }
        renderCard(ctx, id);
      } }, 'איחוד לכאן')))) : null;
  const linkSections = h('div', { class: 'grid-3' },
    section(`תיקים · כסף, הזמנות ומשלוח (${myProjects.length})`, miniList(myProjects, {
      route: 'projects', label: (p) => p.name, sub: (p) => ` · ${allProducts.filter((x) => x.projectId === p.id).length} מוצרים`, badge: (p) => statusBadge('projects', p.status), empty: 'נפתח לבד כשמוסיפים מוצר.',
    })),
    section(`משימות פתוחות (${myTasks.length})`, miniList(myTasks, {
      route: 'tasks', label: (t) => t.title, sub: (t) => (t.dueAt ? ` · ${fmtDate(t.dueAt)}` : ''),
      badge: (t) => (taskBucket(t, today) === 'overdue' ? h('span', { class: 'badge badge-danger' }, 'באיחור') : statusBadge('tasks', t.status)), empty: 'אין משימות פתוחות.',
    })),
    section(`בקשות פתוחות (${myReq.length})`, miniList(myReq, {
      route: 'requests', label: (q) => q.title, badge: (q) => statusBadge('customer_requests', q.status), empty: 'אין בקשות פתוחות.',
    })));

  const timeline = h('ol', { class: 'timeline' });
  const log = await store.activity('customers', id);
  timeline.append(...log.map((a) => h('li', {},
    h('time', { datetime: a.at }, fmtDateTime(a.at)),
    h('div', {}, describeActivity(a)))));

  setContent(view,
    pageHeader(c.name, {
      back: '#/customers',
      subtitle: h('span', {}, c.number, c.businessName ? ` · ${c.businessName}` : '', ' ', statusBadge('customers', c.status),
        c.archivedAt ? h('span', { class: 'badge badge-muted' }, 'בארכיון') : null,
        c.isDemo ? h('span', { class: 'badge badge-muted' }, 'נתוני הדגמה') : null),
      actions: [
        c.archivedAt ? null : h('a', { class: 'btn btn-ghost', href: `#/customers/${id}/edit` }, icon('edit', 18), 'עריכה'),
        archiveBtn,
      ].filter(Boolean),
    }),
    quick,
    twinsSection,
    h('div', { style: 'margin-bottom:16px' }, productsSection),
    h('div', { class: 'grid-2' },
      h('section', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', {}, 'פרטים'), h('label', { class: 'inline' }, 'סטטוס', statusSel)),
        h('dl', { class: 'details' },
          detail('איש קשר', c.contactName),
          detail('טלפון', c.phone, { dir: 'ltr' }),
          detail('WhatsApp', c.whatsapp, { dir: 'ltr' }),
          detail('דוא"ל', c.email, { dir: 'ltr' }),
          detail('עיר', c.city),
          detail('כתובת', c.address),
          detail('ח.פ.', c.companyId, { dir: 'ltr' }),
          detail('סוג לקוח', labelOf(CUSTOMER_TYPES, c.type)),
          detail('מקור הגעה', labelOf(CUSTOMER_SOURCES, c.source)),
          detail('תאריך הצטרפות', fmtDate(c.joinedAt)))),
      h('section', { class: 'card' },
        h('h2', {}, 'הערות'),
        c.notes ? h('p', { class: 'pre' }, c.notes) : h('p', { class: 'muted' }, 'אין הערות.'),
        h('h2', { class: 'mt' }, 'ציר זמן'),
        timeline)),
    linkSections,
    await customerFinance(store, id, myProjects),
    h('div', { class: 'mt' }, await commsTimeline(store, (x) => x.customerId === id || (x.partyType === 'customer' && pIds.has(x.projectId)), `#/comms/new?partyType=customer&customerId=${id}`)),
    h('div', { class: 'mt' }, await partyFilesSection(store, { field: 'customerId', id, title: 'תמונות וקבצים מהלקוח' })));
}

function describeActivity(a) {
  if (a.action === 'create') return `הלקוח נוצר${a.summary ? ` (${a.summary})` : ''}`;
  if (a.action === 'archive') return 'הועבר לארכיון';
  if (a.action === 'restore') return 'שוחזר מהארכיון';
  const parts = Object.entries(a.changes || {}).map(([k, { from, to }]) => {
    if (k === 'status') return `סטטוס: ${statusOf('customers', from).label} ← ${statusOf('customers', to).label}`;
    return `${FIELD_LABELS[k] || k} עודכן`;
  });
  return parts.join(' · ');
}

function notFound(view) {
  setContent(view, emptyState('הלקוח לא נמצא', 'ייתכן שהקישור שגוי.', h('a', { class: 'btn btn-ghost', href: '#/customers' }, 'לרשימת הלקוחות')));
}

/** הכנסות, עמלות ויתרות של הלקוח (₪, לפני מס) + הצעות מחיר */
async function customerFinance(store, customerId, myProjects) {
  const all = await loadAllFinance(store);
  const fins = myProjects.map((p) => all.byProject.get(p.id)?.finance).filter(Boolean);
  const total = (k) => sumMinor(fins.map((f) => f[k] ?? 0));
  const quotes = (await store.list('customer_quotes')).filter((q) => q.customerId === customerId).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const cell = (label, v) => h('div', { class: 'fin-cell' }, h('div', { class: 'fin-label' }, label), h('div', { class: 'fin-value' }, formatMinor(v, 'ILS')));
  return h('div', { class: 'grid-2 mt' },
    section('עמלות ויתרות', h('div', { class: 'fin-grid' },
      cell('עמלה צפויה', total('expectedIlsMinor')), cell('אושרה', total('approvedIlsMinor')),
      cell('חויבה', total('invoicedIlsMinor')), cell('התקבלה', total('receivedIlsMinor')),
      cell('יתרה לגבייה', total('outstandingIlsMinor')), cell('רווח בפועל', total('actualProfitIlsMinor')))),
    section(`הצעות מחיר (${quotes.length})`, miniList(quotes, {
      route: 'quotes', label: (q) => q.number, sub: (q) => (q.title ? ` · ${q.title}` : ''), badge: (q) => statusBadge('customer_quotes', q.status), empty: 'אין הצעות מחיר.',
    })));
}
