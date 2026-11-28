/** מעטפת המערכת: תפריט צד (מחשב), תפריט נפתח ☰ (נייד), חיפוש מרכזי, הוספה מהירה. */
import { h, icon, clear } from './dom.js';
import { statusBadge, modal } from './components.js';
import { REF_LABEL, ROUTE_OF } from './entity.js';
import { mountBell } from '../modules/notifications.js';

/** ready: false → מוצג כ"בקרוב" ואינו לחיץ (אין כפתורים שלא עובדים) */
export const NAV = [
  { key: 'start', label: 'מה עושים היום?', short: 'מה עושים', icon: 'chat', href: '#/start', ready: true },
  { key: 'home', label: 'לוח בקרה', icon: 'home', href: '#/', ready: true },
  { key: 'customers', label: 'לקוחות', icon: 'users', href: '#/customers', ready: true },
  { key: 'projects', label: 'פרויקטים', icon: 'folder', href: '#/projects', ready: true },
  { key: 'products', label: 'מוצרים', icon: 'box', href: '#/products', ready: true },
  { key: 'suppliers', label: 'ספקים', icon: 'factory', href: '#/suppliers', ready: true },
  { key: 'tasks', label: 'משימות', icon: 'check', href: '#/tasks', ready: true },
  { key: 'requests', label: 'בקשות לקוח', icon: 'chat', href: '#/requests', ready: true },
  { key: 'quotes', label: 'הצעות מחיר', icon: 'quote', href: '#/quotes', ready: true },
  { key: 'orders', label: 'הזמנות', icon: 'box', href: '#/orders', ready: true },
  { key: 'comms', label: 'תקשורת', icon: 'chat', href: '#/comms', ready: true },
  { key: 'whatsapp', label: 'קליטה מ-WhatsApp', icon: 'wa', href: '#/whatsapp', ready: true },
  { key: 'finance', label: 'כספים', icon: 'coin', href: '#/finance', ready: true },
  { key: 'shipments', label: 'שילוח', icon: 'ship', href: '#/shipments', ready: true },
  { key: 'documents', label: 'מסמכים', icon: 'file', href: '#/documents', ready: true },
  { key: 'reports', label: 'דוחות', icon: 'chart', href: '#/reports', ready: true },
  { key: 'settings', label: 'הגדרות', icon: 'gear', href: '#/settings', ready: true },
];


/** אוספים שנכללים בחיפוש המרכזי */
const SEARCHABLE = [
  { coll: 'customers', label: 'לקוח', status: 'customers' },
  { coll: 'projects', label: 'פרויקט', status: 'projects' },
  { coll: 'suppliers', label: 'ספק', status: 'suppliers' },
  { coll: 'products', label: 'מוצר' },
  { coll: 'tasks', label: 'משימה', status: 'tasks' },
  { coll: 'customer_requests', label: 'בקשה', status: 'customer_requests' },
  { coll: 'customer_quotes', label: 'הצעת מחיר', status: 'customer_quotes' },
  { coll: 'orders', label: 'הזמנה', status: 'orders' },
  { coll: 'shipments', label: 'משלוח', status: 'shipments' },
  { coll: 'documents', label: 'מסמך' },
  { coll: 'communications', label: 'תקשורת' },
  { coll: 'whatsapp_chats', label: 'שיחת WhatsApp' },
];

export function navItem(n, cls = 'nav-item') {
  return n.ready
    ? h('a', { class: cls, href: n.href, dataset: { key: n.key } }, icon(n.icon), h('span', {}, n.label))
    : h('span', { class: `${cls} disabled`, 'aria-disabled': 'true', title: 'ייבנה בשלבים הבאים' },
      icon(n.icon), h('span', {}, n.label), h('em', { class: 'soon' }, 'בקרוב'));
}

export function mountLayout(root, { store, storageLabel, onQuickTask }) {
  const view = h('main', { id: 'view', class: 'view', tabindex: '-1' });

  // בטלפון התפריט נפתח מכפתור ☰ בשורת החיפוש, וכל לחיצה על מסך סוגרת אותו
  const closeNav = () => { document.body.classList.remove('nav-open'); menuBtn.setAttribute('aria-expanded', 'false'); };
  const openNav = () => { document.body.classList.add('nav-open'); menuBtn.setAttribute('aria-expanded', 'true'); sidebar.querySelector('a.nav-item.active, a.nav-item')?.focus({ preventScroll: true }); };
  const menuBtn = h('button', { class: 'menu-btn', type: 'button', 'aria-label': 'תפריט', 'aria-expanded': 'false',
    onclick: () => (document.body.classList.contains('nav-open') ? closeNav() : openNav()) }, icon('menu', 24));
  const navBackdrop = h('div', { class: 'nav-backdrop', onclick: closeNav });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNav(); });

  const sidebar = h('aside', { class: 'sidebar', 'aria-label': 'תפריט ראשי' },
    h('div', { class: 'brand' }, h('span', { class: 'brand-mark' }, 'י'), h('span', {}, 'ניהול ייבוא'),
      h('button', { class: 'icon-btn nav-close', type: 'button', 'aria-label': 'סגירת התפריט', onclick: closeNav }, icon('x'))),
    h('nav', { onclick: (e) => { if (e.target.closest('a')) closeNav(); } }, NAV.map((n) => navItem(n))),
    h('div', { class: 'storage-note' }, storageLabel));

  const results = h('div', { class: 'search-results', role: 'listbox', hidden: true });
  const searchInput = h('input', { type: 'search', placeholder: 'חיפוש לקוח, ספק, פרויקט, מוצר…', 'aria-label': 'חיפוש מרכזי', autocomplete: 'off' });
  let searchSeq = 0;
  searchInput.addEventListener('input', async () => {
    const q = searchInput.value.trim();
    const seq = ++searchSeq;
    if (q.length < 2) { results.hidden = true; return; }
    const found = [];
    for (const s of SEARCHABLE) {
      for (const r of (await store.search(s.coll, q)).slice(0, 5)) found.push({ s, r });
    }
    if (seq !== searchSeq) return;
    clear(results);
    results.append(...(found.length
      ? found.slice(0, 14).map(({ s, r }) => h('a', { class: 'search-hit', href: `#/${ROUTE_OF[s.coll]}/${r.id}`, onclick: () => { results.hidden = true; searchInput.value = ''; } },
        h('span', { class: 'hit-type' }, s.label),
        h('span', { class: 'hit-main' }, REF_LABEL[s.coll](r)),
        s.status ? statusBadge(s.status, r.status) : null))
      : [h('div', { class: 'search-none' }, 'לא נמצאו תוצאות')]));
    results.hidden = false;
  });
  searchInput.addEventListener('keydown', (e) => { if (e.key === 'Escape') { results.hidden = true; searchInput.blur(); } });
  document.addEventListener('click', (e) => { if (!e.target.closest('.search')) results.hidden = true; });

  const topbar = h('div', { class: 'topbar' },
    menuBtn,
    h('div', { class: 'search' }, icon('search', 18), searchInput, results),
    h('span', { class: 'mode-chip', title: storageLabel }, storageLabel.includes('Firebase') ? 'מחובר לענן' : 'מצב מקומי'));
  mountBell(topbar, store);


  const fab = h('button', { class: 'fab', type: 'button', 'aria-label': 'הוספה מהירה', onclick: () => {
    let m;
    m = modal({
      title: 'הוספה מהירה',
      body: h('div', { class: 'quick-grid' },
        h('a', { class: 'btn btn-primary', href: '#/start', onclick: () => m.close() }, icon('chat', 18), 'מה עושים היום? (מודרך)'),
        h('button', { class: 'btn btn-soft', type: 'button', onclick: () => { m.close(); onQuickTask(); } }, icon('check', 18), 'משימה מהירה'),
        ...[['#/comms/new', 'תיעוד הודעה'], ['#/whatsapp', 'קליטה מ-WhatsApp'], ['#/customers/new', 'לקוח'], ['#/projects/new', 'פרויקט'], ['#/requests/new', 'בקשת לקוח'], ['#/suppliers/new', 'ספק'], ['#/transactions/new?kind=income', 'הכנסה'], ['#/transactions/new?kind=expense', 'הוצאה']]
          .map(([href, l]) => h('a', { class: 'btn btn-ghost', href, onclick: () => m.close() }, icon('plus', 16), l))),
    });
  } }, icon('plus', 26));

  clear(root).append(sidebar, navBackdrop, h('div', { class: 'main' }, topbar, view), fab);

  return {
    view,
    setActive(key) {
      closeNav();
      root.querySelectorAll('[data-key]').forEach((a) => a.classList.toggle('active', a.dataset.key === key));
      view.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    },
  };
}
