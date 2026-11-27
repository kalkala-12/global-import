/** פרויקטים: כל דרישה עסקית של לקוח. מרכז את המוצרים, הספקים, הבקשות והמשימות. */
import { h, icon, fmtDate, todayIso } from '../ui/dom.js';
import { statusBadge, toast, confirmDialog } from '../ui/components.js';
import { makeEntity, section, modalForm, miniList, REF_LABEL, refLink } from '../ui/entity.js';
import { URGENCY, PRIORITY } from '../data/schema.js';
import { CURRENCIES } from '../core/money.js';
import { isTaskOpen, taskBucket, localToday, REQUEST_FINAL } from '../core/rules.js';
import { formatMinor } from '../core/money.js';
import { loadProjectFinance, editCommissionPlan, approveCommission, commissionStates, describePlan } from './project-finance.js';
import { createQuoteFromProject } from './quotes.js';
import { createOrderFromProject } from './orders.js';
import { projectDocumentsSection } from './documents.js';
import { commsTimeline } from './communications.js';
import { chatsSection } from './whatsapp.js';
import { shipmentTotals, projectShippingTotals, arrivingSoon, formatKg3 } from '../core/shipping.js';
import { formatCbm4 } from '../core/cbm.js';

async function shippingSection(store, r) {
  const list = (await store.list('shipments')).filter((s) => s.projectId === r.id);
  const t = projectShippingTotals(list);
  const today = localToday();
  return section(`שילוח (${list.length})`, h('div', {},
    list.length ? h('p', { class: 'muted small' }, `נפח כולל לפרויקט: ${formatCbm4(t.cbm4)} · ${t.cartons} קרטונים${t.grossG ? ` · ${formatKg3(t.grossG)}` : ''}`) : null,
    miniList(list, {
      route: 'shipments', label: (s) => s.number,
      sub: (s) => [s.etaDate ? ` · הגעה ${fmtDate(s.etaDate)}` : '', shipmentTotals(s).cbm4 ? ` · ${formatCbm4(shipmentTotals(s).cbm4)}` : ''].join(''),
      badge: (s) => (arrivingSoon(s, today, 3) ? h('span', { class: 'badge badge-warn' }, 'מגיע בקרוב') : statusBadge('shipments', s.status)),
      empty: 'אין משלוחים.',
    })),
  { actions: r.archivedAt ? [] : [h('a', { class: 'btn btn-soft btn-sm', href: `#/shipments/new?projectId=${r.id}&return=${ret(r.id)}` }, icon('plus', 16), 'משלוח')], id: 'p-ship' });
}

const CURRENCY_OPTS = Object.values(CURRENCIES).map((c) => ({ key: c.code, label: c.code }));
const urgencyLabel = (k) => URGENCY.find((x) => x.key === k)?.label || '—';

export const PROJECT_PHASES = {
  quoting: ['requirements', 'sourcing', 'awaiting_supplier_quote', 'quote_sent', 'awaiting_approval'],
  production: ['approved', 'ordering', 'sampling', 'pre_production', 'production', 'qc'],
  shipping: ['ready_to_ship', 'shipping', 'arrived'],
  closed: ['done', 'cancelled'],
  inactive: ['done', 'cancelled', 'frozen'],
};
const STUCK_DAYS = 14;
export const isStuck = (p, now = Date.now()) => !PROJECT_PHASES.inactive.includes(p.status)
  && (now - new Date(p.updatedAt).getTime()) > STUCK_DAYS * 86400000;

const ret = (id) => encodeURIComponent(`#/projects/${id}`);

export const projects = makeEntity({
  collection: 'projects',
  route: 'projects',
  title: 'פרויקטים',
  singular: 'פרויקט',
  newLabel: 'פרויקט חדש',
  createLabel: 'יצירת פרויקט',
  searchPlaceholder: 'שם פרויקט, מספר, סוג מוצר…',
  statusCollection: 'projects',
  mainLabel: (r) => r.name,
  mainSub: (r, refs) => [r.number, refs.customers?.get(r.customerId)?.name].filter(Boolean).join(' · '),
  cardSub: (r, refs) => h('span', {}, ' · ', refLink(refs, 'customers', r.customerId), ' '),
  defaults: () => ({ status: 'new', urgency: 'normal', openedAt: todayIso(), budgetCurrency: 'USD' }),
  views: [
    { key: 'active', label: 'פעילים', test: (p) => !PROJECT_PHASES.inactive.includes(p.status) },
    { key: 'quoting', label: 'הצעות מחיר ואישור', test: (p) => PROJECT_PHASES.quoting.includes(p.status) },
    { key: 'production', label: 'ייצור', test: (p) => PROJECT_PHASES.production.includes(p.status) },
    { key: 'shipping', label: 'שילוח', test: (p) => PROJECT_PHASES.shipping.includes(p.status) },
    { key: 'stuck', label: `נתקעו (${STUCK_DAYS}+ יום)`, test: (p) => isStuck(p) },
    { key: 'closed', label: 'הסתיימו', test: (p) => PROJECT_PHASES.closed.includes(p.status) },
    { key: 'all', label: 'הכול', test: () => true },
  ],
  defaultView: 'active',
  dateField: 'openedAt', dateLabel: 'תאריך פתיחה',
  sortOptions: [['updated', 'עודכן לאחרונה'], ['due', 'תאריך יעד'], ['urgency', 'דחיפות'], ['number', 'מספר']],
  sorters: {
    due: (a, b) => (a.dueAt || '9999') > (b.dueAt || '9999') ? 1 : -1,
    urgency: (a, b) => URGENCY.findIndex((u) => u.key === b.urgency) - URGENCY.findIndex((u) => u.key === a.urgency),
    number: (a, b) => (a.number > b.number ? 1 : -1),
  },
  columns: [
    { label: 'סוג מוצר', value: (r) => r.productType || '—', mobile: false },
    { label: 'יעד', value: (r) => (r.dueAt ? fmtDate(r.dueAt) : '—') },
    { label: 'דחיפות', value: (r) => (['high', 'critical'].includes(r.urgency) ? h('span', { class: 'badge badge-danger' }, urgencyLabel(r.urgency)) : urgencyLabel(r.urgency)), mobile: false },
  ],
  fields: [
    { name: 'name', label: 'שם הפרויקט', required: true },
    { name: 'customerId', label: 'לקוח', type: 'ref', ref: 'customers', required: true },
    { name: 'status', label: 'סטטוס', type: 'status', statusCollection: 'projects' },
    { name: 'urgency', label: 'רמת דחיפות', type: 'select', options: URGENCY },
    { name: 'openedAt', label: 'תאריך פתיחה', type: 'date' },
    { name: 'dueAt', label: 'תאריך יעד', type: 'date' },
    { name: 'productType', label: 'סוג המוצר' },
    { name: 'plannedQty', label: 'כמות מתוכננת', type: 'number', dir: 'ltr' },
    { name: 'budgetMinor', label: 'תקציב משוער', type: 'money', currencyField: 'budgetCurrency' },
    { name: 'budgetCurrency', label: 'מטבע התקציב', type: 'select', options: CURRENCY_OPTS },
    { name: 'planRate6', label: 'שער לתכנון (₪ ליחידת מטבע העסקה)', type: 'rate6', hint: 'משמש רק להערכת העמלה הצפויה בשקלים. תנועות בפועל שומרות שער משלהן.' },
    { name: 'allocationMethod', label: 'חלוקת הוצאות משותפות בין מוצרים', type: 'select', options: [{ key: 'value', label: 'לפי ערך' }, { key: 'quantity', label: 'לפי כמות' }] },
    { name: 'description', label: 'תיאור', type: 'textarea', full: true },
    { name: 'notes', label: 'הערות', type: 'textarea', full: true },
  ],
  detailFields: ['customerId', 'urgency', 'openedAt', 'dueAt', 'productType', 'plannedQty', 'budgetMinor', 'planRate6'],
  extraLabels: { commissionPlan: 'שיטת עמלה', commissionApprovedIlsMinor: 'עמלה מאושרת', commissionApprovedAt: 'תאריך אישור עמלה' },

  cardActions: (r) => [h('a', { class: 'btn btn-ghost', href: `#/reports/project/${r.id}` }, icon('file', 18), 'דוח / PDF')],
  cardTop: (r) => h('nav', { class: 'chips scroll-x tabs', 'aria-label': 'חלקי הפרויקט' },
    [['p-finance', 'כספים ועמלה'], ['p-products', 'מוצרים'], ['p-suppliers', 'ספקים'], ['p-quotes', 'הצעות והזמנות'], ['p-requests', 'בקשות לקוח'], ['p-tasks', 'משימות'], ['p-ship', 'שילוח'], ['p-docs', 'מסמכים'], ['p-comms', 'תקשורת'], ['p-wa', 'WhatsApp'], ['p-history', 'היסטוריה']].map(([id, l]) =>
      h('button', { class: 'chip', type: 'button', onclick: () => (id === 'p-history' ? document.querySelector('.timeline')?.closest('.card') : document.getElementById(id))?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, l))),

  cardSections: async (r, ctx, refs, rerender) => {
    const { store } = ctx;
    const [products, links, suppliers, requests, tasks, cQuotes, orders] = await Promise.all([
      store.list('products'), store.list('project_suppliers'), store.list('suppliers'),
      store.list('customer_requests'), store.list('tasks'), store.list('customer_quotes'), store.list('orders'),
    ]);
    const pf = await loadProjectFinance(store, r.id);
    const today = localToday();
    const myProducts = products.filter((p) => p.projectId === r.id);
    const myLinks = links.filter((l) => l.projectId === r.id);
    const supById = new Map(suppliers.map((s) => [s.id, s]));
    const myReq = requests.filter((q) => q.projectId === r.id);
    const myTasks = tasks.filter((t) => t.projectId === r.id);
    const add = (route, label) => (r.archivedAt ? [] : [h('a', { class: 'btn btn-soft btn-sm', href: `#/${route}/new?projectId=${r.id}&return=${ret(r.id)}` }, icon('plus', 16), label)]);

    const assign = r.archivedAt ? [] : [h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: () => {
      const available = suppliers.filter((s) => !myLinks.some((l) => l.supplierId === s.id));
      if (!available.length) { toast('אין ספקים זמינים לשיוך. צור ספק חדש קודם.', 'danger'); return; }
      modalForm({
        title: 'שיוך ספק לפרויקט',
        fields: [
          { name: 'supplierId', label: 'ספק', type: 'select', required: true, allowEmpty: true, options: available.map((s) => ({ key: s.id, label: REF_LABEL.suppliers(s) })) },
          { name: 'role', label: 'תפקיד בפרויקט', placeholder: 'למשל: משאפים, אריזות' },
        ],
        submitLabel: 'שיוך',
        onSave: async (d) => {
          if (!d.supplierId) throw new Error('יש לבחור ספק');
          await store.create('project_suppliers', { projectId: r.id, supplierId: d.supplierId, role: d.role });
          toast('הספק שויך לפרויקט');
          rerender();
        },
      });
    } }, icon('plus', 16), 'שיוך ספק')];

    const supplierList = myLinks.length ? h('ul', { class: 'mini-list' }, myLinks.filter((l) => supById.get(l.supplierId)).map((l) => {
      const s = supById.get(l.supplierId);
      return h('li', {}, h('div', { class: 'mini-row' },
        h('a', { href: `#/suppliers/${s.id}`, class: 'mini-main' }, REF_LABEL.suppliers(s), l.role ? h('small', { class: 'muted' }, ` · ${l.role}`) : null),
        statusBadge('suppliers', s.status),
        r.archivedAt ? null : h('button', { class: 'link-btn', type: 'button', onclick: async () => {
          if (!(await confirmDialog({ title: 'הסרת שיוך', text: `להסיר את ${REF_LABEL.suppliers(s)} מהפרויקט? השיוך יועבר לארכיון ויישמר בהיסטוריה.`, confirmLabel: 'הסרה' }))) return;
          await store.archive('project_suppliers', l.id, 'הוסר מהפרויקט');
          rerender();
        } }, 'הסרה')));
    })) : h('p', { class: 'muted' }, 'עדיין לא שויכו ספקים.');

    const openTasks = myTasks.filter(isTaskOpen).sort((a, b) => ((a.dueAt || '9') > (b.dueAt || '9') ? 1 : -1));
    const openReq = myReq.filter((q) => !REQUEST_FINAL.includes(q.status));

    const ov = myTasks.filter((t) => taskBucket(t, today) === 'overdue').length;
    const summary = h('div', { class: 'stats stats-sm' },
      stat('מוצרים', myProducts.length), stat('ספקים', myLinks.length),
      stat('בקשות פתוחות', openReq.length), stat('משימות פתוחות', openTasks.length, ov ? `${ov} באיחור` : null));

    const myQuotes = cQuotes.filter((q) => q.projectId === r.id).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const myOrders = orders.filter((o) => o.projectId === r.id);
    const finActions = r.archivedAt ? [] : [
      h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: () => editCommissionPlan(store, r, rerender) }, 'שיטת עמלה'),
      h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: () => approveCommission(store, r, pf.finance.expectedIlsMinor, rerender) }, 'עמלה אושרה'),
      h('a', { class: 'btn btn-soft btn-sm', href: `#/transactions/new?kind=income&projectId=${r.id}&return=${ret(r.id)}` }, icon('plus', 16), 'הכנסה'),
      h('a', { class: 'btn btn-soft btn-sm', href: `#/transactions/new?kind=expense&projectId=${r.id}&return=${ret(r.id)}` }, icon('plus', 16), 'הוצאה'),
    ];
    const c = pf.commission;
    const finance = section('כספים ועמלה', h('div', {},
      h('p', {}, h('strong', {}, 'שיטת עמלה: '), describePlan(r.commissionPlan),
        c.goodsMinor ? h('span', { class: 'muted' }, ` · ערך סחורה (של הלקוח מול היצרן): ${formatMinor(c.goodsMinor, c.currency)}`) : null,
        !c.error && r.commissionPlan ? h('span', { class: 'muted' }, ` · עמלה צפויה: ${formatMinor(c.totalMinor, c.currency)}`) : null),
      c.error ? h('p', { class: 'notice' }, c.error) : null,
      ...(c.warnings || []).filter((w) => w !== 'לא הוגדרה שיטת עמלה').map((w) => h('p', { class: 'notice' }, w)),
      r.commissionPlan && !c.error && c.currency !== 'ILS' && !r.planRate6 ? h('p', { class: 'notice' }, `כדי להציג עמלה צפויה בשקלים, יש להזין "שער לתכנון" (₪ ל-${c.currency}) בעריכת הפרויקט.`) : null,
      commissionStates(pf.finance),
      pf.txs.length ? h('details', { class: 'mt-sm' }, h('summary', { class: 'muted small' }, `${pf.txs.length} תנועות כספיות`),
        miniList(pf.txs.sort((a, b) => (a.txDate < b.txDate ? 1 : -1)), {
          route: 'transactions', label: (x) => `${x.kind === 'income' ? 'הכנסה' : 'הוצאה'} · ${x.description || ''}`,
          sub: (x) => ` · ${fmtDate(x.txDate)} · ${formatMinor(x.amountIlsMinor, 'ILS')}`,
          badge: (x) => statusBadge('financial_transactions', x.status),
        })) : null),
    { actions: finActions, id: 'p-finance' });

    const quotesSection = section(`הצעות מחיר ללקוח והזמנות`, h('div', { class: 'two-lists' },
      h('div', {}, h('h3', { class: 'sub-title' }, `הצעות ללקוח (${myQuotes.length})`),
        miniList(myQuotes, { route: 'quotes', label: (q) => q.number, sub: (q) => ` · ${fmtDate(q.issuedAt)}`, badge: (q) => statusBadge('customer_quotes', q.status), empty: 'אין הצעות.' })),
      h('div', {}, h('h3', { class: 'sub-title' }, `הזמנות מספקים (${myOrders.length})`),
        miniList(myOrders, { route: 'orders', label: (o) => o.number, sub: (o) => ` · ${REF_LABEL.suppliers(supById.get(o.supplierId) || {})}`, badge: (o) => statusBadge('orders', o.status), empty: 'אין הזמנות.' }))),
    { id: 'p-quotes', actions: r.archivedAt ? [] : [
      h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: async () => {
        try { const q = await createQuoteFromProject(store, r.id); toast(`נוצרה טיוטה ${q.number}`); location.hash = `#/quotes/${q.id}`; }
        catch (e) { toast(e.message, 'danger'); }
      } }, icon('plus', 16), 'הצעה ללקוח'),
      h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: () => createOrderFromProject(store, r) }, icon('plus', 16), 'הזמנה מספק'),
    ] });

    return [
      summary,
      finance,
      section(`מוצרים (${myProducts.length})`, miniList(myProducts, {
        route: 'products', label: (p) => p.nameHe || p.nameEn,
        sub: (p) => [p.qty ? ` · ${p.qty.toLocaleString('he-IL')} יח'` : '', p.colors ? ` · ${p.colors}` : ''].join(''),
        empty: 'עדיין לא נוספו מוצרים.',
      }), { actions: add('products', 'מוצר'), id: 'p-products' }),
      section(`ספקים (${myLinks.length})`, supplierList, { actions: assign, id: 'p-suppliers' }),
      quotesSection,
      section(`בקשות לקוח פתוחות (${openReq.length})`, h('div', {},
        miniList(openReq, { route: 'requests', label: (q) => q.title, sub: (q) => (q.mandatory === 'must' ? ' · חובה' : ''), badge: (q) => statusBadge('customer_requests', q.status), empty: 'אין בקשות פתוחות.' }),
        myReq.length > openReq.length ? h('a', { class: 'link small', href: `#/requests?projectId=${r.id}&view=all` }, `לכל ${myReq.length} הבקשות`) : null),
      { actions: add('requests', 'בקשה'), id: 'p-requests' }),
      section(`משימות פתוחות (${openTasks.length})`, h('div', {},
        miniList(openTasks, {
          route: 'tasks', label: (t) => t.title,
          sub: (t) => (t.dueAt ? ` · ${fmtDate(t.dueAt)}` : ''),
          badge: (t) => (taskBucket(t, today) === 'overdue' ? h('span', { class: 'badge badge-danger' }, 'באיחור') : statusBadge('tasks', t.status)),
          empty: 'אין משימות פתוחות.',
        }),
        myTasks.length > openTasks.length ? h('a', { class: 'link small', href: `#/tasks?projectId=${r.id}&view=done` }, 'משימות שהושלמו') : null),
      { actions: add('tasks', 'משימה'), id: 'p-tasks' }),
      await shippingSection(store, r),
      await projectDocumentsSection(store, r, rerender),
      Object.assign(await commsTimeline(store, (c) => c.projectId === r.id, `#/comms/new?projectId=${r.id}&return=${ret(r.id)}`), { id: 'p-comms' }),
      Object.assign(await chatsSection(store, (c) => c.projectId === r.id, `#/whatsapp/import?projectId=${r.id}${r.customerId ? `&customerId=${r.customerId}` : ''}`), { id: 'p-wa' }),
    ];
  },
});

function stat(label, value, note) {
  return h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, String(value)), h('div', { class: 'stat-label' }, label),
    note ? h('div', { class: 'stat-note' }, note) : null);
}

export { PRIORITY };
