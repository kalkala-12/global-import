/**
 * לוח בקרה. מציג רק נתונים שקיימים במערכת — בלי מספרים מומצאים.
 * נתונים כספיים יתווספו בשלב 5, ולוח הבקרה המלא בשלב 7.
 */
import { h, icon, fmtDate, relativeDays } from '../ui/dom.js';
import { pageHeader, setContent, statusBadge } from '../ui/components.js';
import { PROJECT_PHASES, isStuck } from './projects.js';
import { taskBucket, isTaskOpen, localToday, REQUEST_FINAL } from '../core/rules.js';
import { businessTotals } from '../core/finance.js';
import { arrivingSoon } from '../core/shipping.js';
import { formatMinor, sumMinor } from '../core/money.js';
import { loadAllFinance } from './project-finance.js';

const STALE_CUSTOMER_DAYS = 30;
const AWAITING_DAYS = 5;
const DAY = 86400000;

export async function renderHome({ store, view }) {
  const [customers, projects, tasks, requests, cQuotes, sQuotes, shipments, orders, docs, docVersions] = await Promise.all([
    store.list('customers'), store.list('projects'), store.list('tasks'), store.list('customer_requests'),
    store.list('customer_quotes'), store.list('supplier_quotes'), store.list('shipments'), store.list('orders'),
    store.list('documents'), store.list('document_versions'),
  ]);
  const all = await loadAllFinance(store);
  const fin = businessTotals(all.txs, localToday());
  const expectedProfit = sumMinor(projects.filter((p) => !PROJECT_PHASES.inactive.includes(p.status)).map((p) => all.byProject.get(p.id)?.finance.expectedProfitIlsMinor ?? 0));
  const today = localToday();
  const now = Date.now();
  const pById = new Map(projects.map((p) => [p.id, p]));

  const cnt = (rows, fn) => rows.filter(fn).length;
  const stat = (label, value, href, tone) => h('a', { class: `stat ${tone && value ? `stat-${tone}` : ''}`, href },
    h('div', { class: 'stat-value' }, String(value)), h('div', { class: 'stat-label' }, label));

  const money = (label, v, href) => h('a', { class: 'stat', href }, h('div', { class: 'stat-value money' }, formatMinor(v, 'ILS')), h('div', { class: 'stat-label' }, label));
  const openTasks = tasks.filter(isTaskOpen);
  const bucket = (b) => cnt(openTasks, (t) => taskBucket(t, today) === b);

  // ----- דורש טיפול -----
  const items = [];
  for (const t of openTasks.filter((x) => taskBucket(x, today) === 'overdue')) {
    items.push({ tone: 'danger', href: `#/tasks/${t.id}`, text: `משימה באיחור: ${t.title}`, meta: `יעד ${fmtDate(t.dueAt)}`, sort: 0 });
  }
  for (const q of requests.filter((x) => x.supplierClaimedAt && !x.verifiedByMeAt && !REQUEST_FINAL.includes(x.status))) {
    items.push({ tone: 'warn', href: `#/requests/${q.id}`, text: `הספק דיווח שבוצע — ממתין לבדיקה שלך: ${q.title}`, meta: pById.get(q.projectId)?.name, sort: 1 });
  }
  for (const q of requests.filter((x) => ['new', 'untreated'].includes(x.status))) {
    items.push({ tone: 'warn', href: `#/requests/${q.id}`, text: `בקשת לקוח שלא טופלה: ${q.title}`, meta: pById.get(q.projectId)?.name, sort: 2 });
  }
  for (const q of requests.filter((x) => ['sent_to_supplier', 'awaiting_supplier', 'awaiting_customer'].includes(x.status) && now - new Date(x.updatedAt) > AWAITING_DAYS * DAY)) {
    items.push({ tone: 'warn', href: `#/requests/${q.id}`, text: `${q.status === 'awaiting_customer' ? 'ממתין ללקוח' : 'ממתין לספק'} ${relativeDays(q.updatedAt).replace('לפני ', '')}: ${q.title}`, meta: pById.get(q.projectId)?.name, sort: 3 });
  }
  for (const q of cQuotes.filter((x) => ['sent', 'opened'].includes(x.status) && now - new Date(x.sentAt || x.updatedAt) > AWAITING_DAYS * DAY)) {
    items.push({ tone: 'warn', href: `#/quotes/${q.id}`, text: `הצעת מחיר נשלחה ואין תגובה: ${q.number}`, meta: `נשלחה ${relativeDays(q.sentAt || q.updatedAt)}`, sort: 3 });
  }
  for (const x of all.txs.filter((t) => t.kind === 'expense' && t.status === 'unpaid')) {
    items.push({ tone: 'warn', href: `#/transactions/${x.id}`, text: `תשלום שצריך לבצע: ${x.description || 'הוצאה'}`, meta: formatMinor(x.amountMinor, x.currency), sort: 2 });
  }
  for (const x of all.txs.filter((t) => t.kind === 'income' && t.status === 'invoiced' && now - new Date(t.txDate) > 14 * DAY)) {
    items.push({ tone: 'warn', href: `#/transactions/${x.id}`, text: `תשלום מלקוח טרם התקבל: ${x.description || 'עמלה'}`, meta: `חויב ${relativeDays(x.txDate)}`, sort: 2 });
  }
  const awaitingSupplierQuote = projects.filter((p) => p.status === 'awaiting_supplier_quote' && !sQuotes.some((q) => q.projectId === p.id && q.createdAt > p.updatedAt));
  for (const p of awaitingSupplierQuote.filter((x) => now - new Date(x.updatedAt) > AWAITING_DAYS * DAY)) {
    items.push({ tone: 'muted', href: `#/projects/${p.id}`, text: `ממתין להצעת מחיר מספק: ${p.name}`, meta: `מ${relativeDays(p.updatedAt).replace('לפני', '־')}`, sort: 4 });
  }
  for (const s of shipments.filter((x) => arrivingSoon(x, today, 7))) {
    items.push({ tone: 'info', href: `#/shipments/${s.id}`, text: `משלוח צפוי להגיע: ${s.number}`, meta: `${fmtDate(s.etaDate)} · ${pById.get(s.projectId)?.name || ''}`, sort: 2 });
  }
  const soon = (d, n) => d && d <= new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
  for (const o of orders.filter((x) => !['shipped', 'delivered', 'cancelled'].includes(x.status) && soon(x.expectedReadyAt, 7))) {
    items.push({ tone: o.expectedReadyAt < today ? 'danger' : 'info', href: `#/orders/${o.id}`, text: `${o.expectedReadyAt < today ? 'הייצור מתעכב' : 'מועד סיום ייצור קרוב'}: ${o.number}`, meta: `${fmtDate(o.expectedReadyAt)} · ${pById.get(o.projectId)?.name || ''}`, sort: o.expectedReadyAt < today ? 1 : 3 });
  }
  for (const q of requests.filter((x) => x.status === 'awaiting_customer' && x.supplierClaimedAt && !x.customerApprovedAt)) {
    items.push({ tone: 'warn', href: `#/requests/${q.id}`, text: `ממתין לאישור לקוח: ${q.title}`, meta: pById.get(q.projectId)?.name, sort: 3 });
  }
  // חסר מסמך חשוב: פרויקט שעבר לייצור בלי קובץ גרפי / מפרט מאושר
  const approvedDocIds = new Set(docVersions.filter((v) => v.approved).map((v) => v.documentId));
  for (const p of projects.filter((x) => ['pre_production', 'production'].includes(x.status))) {
    const ok = docs.some((d) => d.projectId === p.id && ['graphic', 'spec', 'production'].includes(d.type) && approvedDocIds.has(d.id));
    if (!ok) items.push({ tone: 'danger', href: `#/projects/${p.id}`, text: `חסר קובץ גרפי / מפרט מאושר: ${p.name}`, meta: 'הפרויקט בשלב ייצור', sort: 1 });
  }
  for (const p of projects.filter((x) => isStuck(x, now))) {
    items.push({ tone: 'muted', href: `#/projects/${p.id}`, text: `פרויקט ללא התקדמות: ${p.name}`, meta: `עודכן ${relativeDays(p.updatedAt)}`, sort: 4 });
  }
  for (const c of customers.filter((x) => !['inactive', 'lost'].includes(x.status) && now - new Date(x.updatedAt) > STALE_CUSTOMER_DAYS * DAY)) {
    items.push({ tone: 'muted', href: `#/customers/${c.id}`, text: `אין עדכון מול הלקוח מעל ${STALE_CUSTOMER_DAYS} יום: ${c.name}`, sort: 5 });
  }
  items.sort((a, b) => a.sort - b.sort);

  const todayTasks = openTasks.filter((t) => ['overdue', 'today'].includes(taskBucket(t, today)))
    .sort((a, b) => (a.dueAt > b.dueAt ? 1 : -1)).slice(0, 8);

  setContent(view,
    pageHeader('לוח בקרה', { subtitle: new Intl.DateTimeFormat('he-IL', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()),
      actions: [h('a', { class: 'btn btn-primary', href: '#/start' }, icon('chat', 18), 'מה עושים היום?')] }),

    h('section', { class: 'card attention' },
      h('div', { class: 'card-head' }, h('h2', {}, `דורש טיפול${items.length ? ` (${items.length})` : ''}`)),
      items.length
        ? h('ul', { class: 'attention-list' }, items.slice(0, 12).map((i) => h('li', {},
          h('a', { href: i.href }, h('span', { class: `dot-tone tone-${i.tone}`, 'aria-hidden': 'true' }), h('span', { class: 'att-text' }, i.text), i.meta ? h('small', { class: 'muted' }, i.meta) : null))))
        : h('p', { class: 'muted' }, customers.length ? 'אין כרגע פריטים שדורשים טיפול.' : 'עדיין אין נתונים. התחל בהוספת לקוח, או טען נתוני הדגמה בהגדרות.'),
      items.length > 12 ? h('p', { class: 'muted small' }, `ועוד ${items.length - 12} פריטים.`) : null),

    h('div', { class: 'grid-2' },
      h('section', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', {}, 'משימות להיום'), h('a', { class: 'link small', href: '#/tasks?view=week' }, 'השבוע')),
        todayTasks.length ? h('ul', { class: 'mini-list' }, todayTasks.map((t) => h('li', {}, h('a', { href: `#/tasks/${t.id}` },
          h('span', { class: 'mini-main' }, t.title, t.projectId ? h('small', { class: 'muted' }, ` · ${pById.get(t.projectId)?.name || ''}`) : null),
          taskBucket(t, today) === 'overdue' ? h('span', { class: 'badge badge-danger' }, 'באיחור') : statusBadge('tasks', t.status)))))
          : h('p', { class: 'muted' }, 'אין משימות להיום.')),
      h('section', {},
        h('h2', { class: 'section-title' }, 'משימות'),
        h('div', { class: 'stats stats-3' },
          stat('היום', bucket('today'), '#/tasks?view=today'),
          stat('באיחור', bucket('overdue'), '#/tasks?view=overdue', 'danger'),
          stat('השבוע', cnt(openTasks, (t) => ['today', 'tomorrow', 'week'].includes(taskBucket(t, today))), '#/tasks?view=week'),
          stat('ממתינות לספק', cnt(openTasks, (t) => t.status === 'awaiting_supplier'), '#/tasks?view=supplier'),
          stat('ממתינות ללקוח', cnt(openTasks, (t) => t.status === 'awaiting_customer'), '#/tasks?view=customer'),
          stat('בקשות פתוחות', cnt(requests, (q) => !REQUEST_FINAL.includes(q.status)), '#/requests')))),

    h('section', {},
      h('h2', { class: 'section-title' }, 'כספים (₪, לפני מס)'),
      h('div', { class: 'stats stats-6' },
        money('הכנסות החודש', fin.incomeMonth, '#/finance'),
        money('הכנסות השנה', fin.incomeYear, '#/finance'),
        money('עמלות לגבייה', fin.commissionsToReceive, '#/transactions?view=open'),
        money('הוצאות החודש', fin.expensesMonth, '#/transactions?view=month'),
        money('תשלומים פתוחים', fin.unpaidExpenses, '#/transactions?view=open'),
        money('רווח צפוי', expectedProfit, '#/finance'))),

    h('section', {},
      h('h2', { class: 'section-title' }, 'פרויקטים'),
      h('div', { class: 'stats stats-6' },
        stat('פעילים', cnt(projects, (p) => !PROJECT_PHASES.inactive.includes(p.status)), '#/projects?view=active'),
        stat('הצעות מחיר ואישור', cnt(projects, (p) => PROJECT_PHASES.quoting.includes(p.status)), '#/projects?view=quoting'),
        stat('בייצור', cnt(projects, (p) => PROJECT_PHASES.production.includes(p.status)), '#/projects?view=production'),
        stat('בשילוח', cnt(projects, (p) => PROJECT_PHASES.shipping.includes(p.status)), '#/projects?view=shipping'),
        stat('נתקעו', cnt(projects, (p) => isStuck(p, now)), '#/projects?view=stuck', 'warn'),
        stat('הסתיימו', cnt(projects, (p) => p.status === 'done'), '#/projects?view=closed'))),

    h('section', {},
      h('h2', { class: 'section-title' }, 'לקוחות'),
      h('div', { class: 'stats' },
        stat('סה"כ לקוחות', customers.length, '#/customers'),
        stat('פעילים', cnt(customers, (c) => c.status === 'active'), '#/customers?status=active'),
        stat('פוטנציאליים', cnt(customers, (c) => ['lead', 'contacted', 'needs', 'negotiation'].includes(c.status)), '#/customers'),
        stat('ממתינים להצעה / לתשובה', cnt(customers, (c) => ['awaiting_quote', 'quote_sent'].includes(c.status)), '#/customers?status=quote_sent'))),


    customers.length ? null : h('div', { class: 'quick-actions' },
      h('a', { class: 'btn btn-primary', href: '#/customers/new' }, icon('plus', 18), 'לקוח חדש'),
      h('a', { class: 'btn btn-ghost', href: '#/settings' }, 'טעינת נתוני הדגמה')));
}
