/**
 * דוחות וייצוא: דוח כספי (Excel / CSV / PDF), ייצוא פרויקט שלם (Excel / PDF), וייצוא מהיר של כל מודול.
 * כל הסכומים בשקלים ולפני מס, אלא אם צוין מטבע מקורי.
 */
import { h, icon, fmtDate } from '../ui/dom.js';
import { pageHeader, setContent, toast } from '../ui/components.js';
import { downloadXlsx, downloadCsv } from '../ui/download.js';
import { minorToNumber, price4ToNumber } from '../core/export.js';
import { formatMinor, formatPrice4, sumMinor } from '../core/money.js';
import { monthlyCashflow, isIncome, isReceived } from '../core/finance.js';
import { statusOf, INCOME_CATEGORIES, EXPENSE_CATEGORIES } from '../data/schema.js';
import { localToday } from '../core/rules.js';
import { shipmentTotals } from '../core/shipping.js';
import { scaledToString } from '../core/money.js';
import { loadAllFinance, loadProjectFinance, describePlan } from './project-finance.js';
import { suppliers } from './suppliers.js';
import { projects } from './projects.js';
import { tasks } from './tasks.js';
import { requests } from './requests.js';
import { supplierQuotes } from './supplier-quotes.js';
import { communications } from './communications.js';
import { shipments } from './shipments.js';
import { products } from './products.js';
import { CUSTOMER_TYPES, CUSTOMER_SOURCES } from '../data/schema.js';

const cat = (t) => [...INCOME_CATEGORIES, ...EXPENSE_CATEGORIES].find((c) => c.key === t.category)?.label || '';
const yearStart = () => `${localToday().slice(0, 4)}-01-01`;
const inRange = (d, from, to) => (!from || (d || '') >= from) && (!to || (d || '').slice(0, 10) <= to);

/* ---------- נתוני הדוח הכספי ---------- */
async function financeData(store, from, to) {
  const all = await loadAllFinance(store);
  const txs = all.txs.filter((t) => !t.archivedAt && inRange(t.txDate, from, to));
  const pById = new Map(all.projects.map((p) => [p.id, p]));
  const prodById = new Map(all.products.map((p) => [p.id, p]));
  const sum = (f) => sumMinor(txs.filter((t) => t.status !== 'cancelled' && f(t)).map((t) => t.amountIlsMinor));
  const summary = {
    incomeInvoiced: sum(isIncome), incomeReceived: sum(isReceived),
    expenses: sum((t) => t.kind === 'expense'), expensesPaid: sum((t) => t.kind === 'expense' && t.status === 'paid'),
  };
  summary.profitActual = summary.incomeReceived - summary.expensesPaid;
  const projRows = all.projects.filter((p) => !p.archivedAt).map((p) => ({ p, f: all.byProject.get(p.id).finance }));
  const prodRows = projRows.flatMap(({ p, f }) => f.products.map((x) => ({ ...x, project: p, product: prodById.get(x.productId) })));
  return { all, txs, pById, summary, projRows, prodRows, flow: monthlyCashflow(all.txs, localToday(), 12) };
}

function financeSheets(d, from, to) {
  return [
    { name: 'סיכום', rows: [['נתון', 'סכום ₪'],
      ['תקופה', `${from || 'התחלה'} — ${to || 'היום'}`],
      ['הכנסות שחויבו', minorToNumber(d.summary.incomeInvoiced)], ['הכנסות שהתקבלו', minorToNumber(d.summary.incomeReceived)],
      ['הוצאות', minorToNumber(d.summary.expenses)], ['הוצאות ששולמו', minorToNumber(d.summary.expensesPaid)],
      ['רווח בפועל (לפני מס)', minorToNumber(d.summary.profitActual)]] },
    { name: 'תנועות', rows: [['תאריך עסקה', 'תאריך תשלום', 'סוג', 'קטגוריה', 'תיאור', 'פרויקט', 'סכום', 'מטבע', 'שער', 'סכום ₪', 'סטטוס', 'אמצעי תשלום', 'אסמכתא'],
      ...d.txs.sort((a, b) => (a.txDate > b.txDate ? 1 : -1)).map((t) => [t.txDate, t.paidDate || '', t.kind === 'income' ? 'הכנסה' : 'הוצאה', cat(t), t.description || '',
        d.pById.get(t.projectId)?.name || '', minorToNumber(t.amountMinor), t.currency, t.rate6 ? Number(scaledToString(t.rate6, 6)) : '', minorToNumber(t.amountIlsMinor),
        statusOf('financial_transactions', t.status).label, t.paymentMethod || '', t.reference || ''])] },
    { name: 'תזרים חודשי', rows: [['חודש', 'הכנסות שהתקבלו ₪', 'הוצאות ששולמו ₪', 'נטו ₪'], ...d.flow.map((m) => [m.month, minorToNumber(m.incomeIlsMinor), minorToNumber(m.expenseIlsMinor), minorToNumber(m.netIlsMinor)])] },
    { name: 'רווח לפי פרויקט', rows: [['פרויקט', 'סטטוס', 'שיטת עמלה', 'עמלה צפויה ₪', 'אושרה ₪', 'חויבה ₪', 'התקבלה ₪', 'לגבייה ₪', 'הוצאות ₪', 'רווח צפוי ₪', 'רווח בפועל ₪'],
      ...d.projRows.map(({ p, f }) => [p.name, statusOf('projects', p.status).label, describePlan(p.commissionPlan), ...[f.expectedIlsMinor, f.approvedIlsMinor, f.invoicedIlsMinor, f.receivedIlsMinor, f.outstandingIlsMinor, f.expensesIlsMinor, f.expectedProfitIlsMinor, f.actualProfitIlsMinor].map(minorToNumber)])] },
    { name: 'רווח לפי מוצר', rows: [['מוצר', 'פרויקט', 'כמות', 'עמלה ₪', 'הוצאות ₪', 'רווח ₪', 'עמלה ליחידה ₪', 'הוצאה ליחידה ₪', 'רווח ליחידה ₪'],
      ...d.prodRows.map((x) => [x.product?.nameHe || '', x.project.name, x.qty, minorToNumber(x.commissionIlsMinor), minorToNumber(x.expensesIlsMinor), minorToNumber(x.profitIlsMinor),
        price4ToNumber(x.commissionPerUnit4), price4ToNumber(x.expensesPerUnit4), price4ToNumber(x.profitPerUnit4)])] },
  ];
}

/* ---------- ייצוא פרויקט שלם ---------- */
async function projectSheets(store, projectId) {
  const pf = await loadProjectFinance(store, projectId);
  const p = pf.project;
  const customer = await store.get('customers', p.customerId);
  const byProject = (x) => x.projectId === projectId;
  const f = pf.finance;
  const sheets = [
    { name: 'סיכום', rows: [['שדה', 'ערך'], ['פרויקט', `${p.number} · ${p.name}`], ['לקוח', customer?.name || ''], ['סטטוס', statusOf('projects', p.status).label],
      ['תאריך פתיחה', p.openedAt || ''], ['תאריך יעד', p.dueAt || ''], ['שיטת עמלה', describePlan(p.commissionPlan)],
      ['ערך סחורה (של הלקוח מול היצרן)', minorToNumber(pf.commission.goodsMinor)], ['מטבע עסקה', pf.commission.currency],
      ['עמלה צפויה ₪', minorToNumber(f.expectedIlsMinor)], ['עמלה שאושרה ₪', minorToNumber(f.approvedIlsMinor)], ['עמלה שחויבה ₪', minorToNumber(f.invoicedIlsMinor)],
      ['עמלה שהתקבלה ₪', minorToNumber(f.receivedIlsMinor)], ['הוצאות ₪', minorToNumber(f.expensesIlsMinor)], ['רווח צפוי ₪', minorToNumber(f.expectedProfitIlsMinor)], ['רווח בפועל ₪', minorToNumber(f.actualProfitIlsMinor)]] },
    { name: 'מוצרים', rows: await products.exportAll(store, byProject) },
    { name: 'הצעות ספקים', rows: await supplierQuotes.exportAll(store, byProject) },
    { name: 'בקשות לקוח', rows: await requests.exportAll(store, byProject) },
    { name: 'משימות', rows: await tasks.exportAll(store, byProject) },
    { name: 'כספים', rows: [['תאריך', 'סוג', 'תיאור', 'סכום', 'מטבע', 'סכום ₪', 'סטטוס'], ...pf.txs.map((t) => [t.txDate, t.kind === 'income' ? 'הכנסה' : 'הוצאה', t.description || cat(t), minorToNumber(t.amountMinor), t.currency, minorToNumber(t.amountIlsMinor), statusOf('financial_transactions', t.status).label])] },
    { name: 'משלוחים', rows: await shipments.exportAll(store, byProject) },
    { name: 'מסמכים', rows: [['מסמך', 'סוג', 'גרסה נוכחית', 'קובץ'], ...(await store.list('documents')).filter(byProject).map((d) => [d.title, d.type, d.currentVersionNo || '', d.currentFileName || ''])] },
    { name: 'תקשורת', rows: await communications.exportAll(store, byProject) },
  ];
  return { sheets, pf, customer };
}

/* ---------- מסך הדוחות ---------- */
export async function renderReports(ctx) {
  const { store, view } = ctx;
  const projectsList = (await store.list('projects')).sort((a, b) => (a.number > b.number ? -1 : 1));
  const from = h('input', { type: 'date', value: yearStart(), 'aria-label': 'מתאריך' });
  const to = h('input', { type: 'date', value: localToday(), 'aria-label': 'עד תאריך' });
  const projSel = h('select', { 'aria-label': 'פרויקט' }, projectsList.map((p) => h('option', { value: p.id }, `${p.number} · ${p.name}`)));

  const quick = [
    ['לקוחות', async () => customersRows(store)],
    ['ספקים', () => suppliers.exportAll(store)], ['פרויקטים', () => projects.exportAll(store)],
    ['משימות', () => tasks.exportAll(store)], ['בקשות לקוח', () => requests.exportAll(store)],
    ['הצעות ספקים', () => supplierQuotes.exportAll(store)], ['משלוחים', () => shipments.exportAll(store)], ['תקשורת', () => communications.exportAll(store)],
  ];

  setContent(view,
    pageHeader('דוחות וייצוא', { subtitle: 'Excel ו-CSV יורדים כקובץ. PDF — דרך תצוגת הדפסה ("שמירה כ-PDF").' }),
    h('section', { class: 'card' },
      h('h2', {}, 'דוח כספי'),
      h('div', { class: 'filters' }, h('label', {}, 'מ־', from), h('label', {}, 'עד', to)),
      h('div', { class: 'quick-actions mt-sm' },
        h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => downloadXlsx(financeSheets(await financeData(store, from.value, to.value), from.value, to.value), 'דוח-כספי') }, 'Excel'),
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => downloadCsv(financeSheets(await financeData(store, from.value, to.value), from.value, to.value)[1].rows, 'תנועות-כספיות') }, 'CSV (תנועות)'),
        h('a', { class: 'btn btn-ghost', href: '#/reports/finance', onclick: (e) => { e.preventDefault(); location.hash = `#/reports/finance?from=${from.value}&to=${to.value}`; } }, 'PDF / הדפסה')),
      h('p', { class: 'muted small' }, 'כולל: סיכום, כל התנועות (מטבע מקורי, שער וסכום בשקלים), תזרים חודשי, רווח לפי פרויקט ולפי מוצר.')),
    h('section', { class: 'card' },
      h('h2', {}, 'ייצוא פרויקט שלם'),
      projectsList.length ? h('div', {}, h('label', { class: 'inline' }, 'פרויקט', projSel),
        h('div', { class: 'quick-actions mt-sm' },
          h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
            const { sheets, pf } = await projectSheets(store, projSel.value);
            downloadXlsx(sheets, `פרויקט-${pf.project.number}`);
          } }, 'Excel'),
          h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { location.hash = `#/reports/project/${projSel.value}`; } }, 'PDF / הדפסה')),
        h('p', { class: 'muted small' }, 'כולל: סיכום וכספים, מוצרים, הצעות ספקים, בקשות, משימות, משלוחים, רשימת מסמכים ותקשורת.'))
        : h('p', { class: 'muted' }, 'אין פרויקטים.')),
    h('section', { class: 'card' },
      h('h2', {}, 'ייצוא מהיר (Excel)'),
      h('div', { class: 'quick-actions' }, quick.map(([label, fn]) => h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => downloadXlsx([{ name: label, rows: await fn() }], label) }, icon('file', 16), label))),
      h('p', { class: 'muted small' }, 'בכל רשימה במערכת יש גם כפתור "ייצוא" שמייצא בדיוק את מה שמסונן כרגע. גיבוי מלא (כולל קבצים) — בהגדרות.')));
}

async function customersRows(store) {
  const lbl = (list, k) => list.find((x) => x.key === k)?.label || '';
  const rows = await store.list('customers');
  return [['מספר', 'שם', 'עסק', 'ח.פ.', 'איש קשר', 'טלפון', 'WhatsApp', 'דוא"ל', 'עיר', 'כתובת', 'סוג', 'מקור', 'סטטוס', 'הצטרפות', 'הערות'],
    ...rows.map((c) => [c.number, c.name, c.businessName || '', c.companyId || '', c.contactName || '', c.phone || '', c.whatsapp || '', c.email || '', c.city || '', c.address || '',
      lbl(CUSTOMER_TYPES, c.type), lbl(CUSTOMER_SOURCES, c.source), statusOf('customers', c.status).label, c.joinedAt || '', c.notes || ''])];
}

/* ---------- תצוגות הדפסה ---------- */
function printShell(view, back, title, ...content) {
  document.body.classList.add('is-print-view');
  const cleanup = () => { document.body.classList.remove('is-print-view'); window.removeEventListener('hashchange', cleanup); };
  window.addEventListener('hashchange', cleanup);
  setContent(view,
    h('div', { class: 'print-bar no-print' },
      h('a', { class: 'btn btn-ghost', href: back }, 'חזרה'),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { try { window.print(); } catch { toast('ההדפסה לא זמינה בתצוגה הזו', 'danger'); } } }, 'הדפסה / שמירה כ-PDF')),
    h('article', { class: 'paper' }, h('header', { class: 'paper-head' }, h('div', { class: 'paper-brand' }, title), h('div', { class: 'paper-meta' }, `הופק: ${fmtDate(new Date().toISOString())}`)), ...content));
}
const tbl = (head, rows) => h('table', { class: 'table paper-table' }, h('thead', {}, h('tr', {}, head.map((x) => h('th', { scope: 'col' }, x)))),
  h('tbody', {}, rows.map((r) => h('tr', {}, r.map((v, i) => h('td', { class: i > 0 && typeof v === 'string' && /[₪$¥€]/.test(v) ? 'num' : '' }, v ?? '—'))))));
const ils = (v) => (v === null || v === undefined ? '—' : formatMinor(v, 'ILS'));

export async function renderFinancePrint({ store, view }, query) {
  const from = query.from || yearStart(), to = query.to || localToday();
  const d = await financeData(store, from, to);
  printShell(view, '#/reports', 'דוח כספי',
    h('p', {}, `תקופה: ${fmtDate(from)} — ${fmtDate(to)} · כל הסכומים בשקלים, לפני מס`),
    tbl(['נתון', 'סכום'], [['הכנסות שחויבו', ils(d.summary.incomeInvoiced)], ['הכנסות שהתקבלו', ils(d.summary.incomeReceived)], ['הוצאות', ils(d.summary.expenses)], ['הוצאות ששולמו', ils(d.summary.expensesPaid)], ['רווח בפועל', ils(d.summary.profitActual)]]),
    h('h2', { class: 'paper-title mt' }, 'רווח לפי פרויקט'),
    tbl(['פרויקט', 'עמלה צפויה', 'התקבלה', 'לגבייה', 'הוצאות', 'רווח בפועל'], d.projRows.map(({ p, f }) => [p.name, ils(f.expectedIlsMinor), ils(f.receivedIlsMinor), ils(f.outstandingIlsMinor), ils(f.expensesIlsMinor), ils(f.actualProfitIlsMinor)])),
    h('h2', { class: 'paper-title mt' }, 'תנועות בתקופה'),
    tbl(['תאריך', 'סוג', 'תיאור', 'סכום', 'בשקלים', 'סטטוס'], d.txs.map((t) => [fmtDate(t.txDate), t.kind === 'income' ? 'הכנסה' : 'הוצאה', t.description || cat(t), formatMinor(t.amountMinor, t.currency), ils(t.amountIlsMinor), statusOf('financial_transactions', t.status).label])));
}

export async function renderProjectPrint({ store, view }, id) {
  const { pf, customer } = await projectSheets(store, id);
  const p = pf.project, f = pf.finance;
  const [reqs, tks, ships, qs] = await Promise.all([store.list('customer_requests'), store.list('tasks'), store.list('shipments'), store.list('supplier_quotes')]);
  const mine = (x) => x.projectId === id;
  printShell(view, `#/projects/${id}`, `${p.number} · ${p.name}`,
    h('p', {}, `לקוח: ${customer?.name || ''} · סטטוס: ${statusOf('projects', p.status).label} · יעד: ${fmtDate(p.dueAt)}`),
    h('h2', { class: 'paper-title' }, 'כספים'),
    tbl(['שיטת עמלה', 'עמלה צפויה', 'אושרה', 'חויבה', 'התקבלה', 'הוצאות', 'רווח צפוי'], [[describePlan(p.commissionPlan), ils(f.expectedIlsMinor), ils(f.approvedIlsMinor), ils(f.invoicedIlsMinor), ils(f.receivedIlsMinor), ils(f.expensesIlsMinor), ils(f.expectedProfitIlsMinor)]]),
    h('h2', { class: 'paper-title mt' }, 'מוצרים והצעות נבחרות'),
    tbl(['מוצר', 'כמות', 'מחיר ספק', 'רווח ליחידה ₪'], pf.products.map((x) => { const q = pf.selected.get(x.id); const fp = f.products.find((y) => y.productId === x.id); return [x.nameHe, x.qty?.toLocaleString('he-IL') || '—', q ? formatPrice4(q.unitPrice4, q.currency) : '—', fp?.profitPerUnit4 !== null && fp?.profitPerUnit4 !== undefined ? formatPrice4(fp.profitPerUnit4, 'ILS') : '—']; })),
    h('h2', { class: 'paper-title mt' }, 'בקשות לקוח'),
    tbl(['בקשה', 'סטטוס', 'ספק דיווח', 'אני בדקתי', 'לקוח אישר'], reqs.filter(mine).map((r) => [r.title, statusOf('customer_requests', r.status).label, r.supplierClaimedAt ? '✓' : '', r.verifiedByMeAt ? '✓' : '', r.customerApprovedAt ? '✓' : ''])),
    h('h2', { class: 'paper-title mt' }, 'משימות פתוחות'),
    tbl(['משימה', 'יעד', 'סטטוס'], tks.filter((t) => mine(t) && !['done', 'cancelled'].includes(t.status)).map((t) => [t.title, fmtDate(t.dueAt), statusOf('tasks', t.status).label])),
    h('h2', { class: 'paper-title mt' }, 'משלוחים'),
    tbl(['משלוח', 'סטטוס', 'הגעה משוערת', 'CBM'], ships.filter(mine).map((s) => [s.number, statusOf('shipments', s.status).label, fmtDate(s.etaDate), (shipmentTotals(s).cbm4 / 10000).toFixed(4)])),
    h('p', { class: 'muted small mt' }, `הצעות ספקים בפרויקט: ${qs.filter(mine).length}. הסכומים בשקלים לפני מס.`));
}

