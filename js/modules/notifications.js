/**
 * התראות בתוך המערכת (פעמון). מחושבות מהנתונים בכל פעם — אין התראות "תקועות".
 * אין התראות דחיפה לטלפון בשלב זה (דורש שרת).
 */
import { h, icon, fmtDate, clear } from '../ui/dom.js';
import { taskBucket, isTaskOpen, localToday } from '../core/rules.js';
import { arrivingSoon } from '../core/shipping.js';

export async function collectNotifications(store) {
  const today = localToday();
  const [tasks, shipments, orders, txs] = await Promise.all([store.list('tasks'), store.list('shipments'), store.list('orders'), store.list('financial_transactions')]);
  const items = [];
  for (const t of tasks.filter(isTaskOpen)) {
    const b = taskBucket(t, today);
    if (b === 'overdue') items.push({ tone: 'danger', href: `#/tasks/${t.id}`, text: `באיחור: ${t.title}`, meta: fmtDate(t.dueAt) });
    else if (b === 'today') items.push({ tone: 'warn', href: `#/tasks/${t.id}`, text: `היום: ${t.title}` });
    else if (b === 'tomorrow') items.push({ tone: 'info', href: `#/tasks/${t.id}`, text: `תזכורת למחר: ${t.title}` });
  }
  for (const s of shipments.filter((x) => arrivingSoon(x, today, 3))) items.push({ tone: 'info', href: `#/shipments/${s.id}`, text: `משלוח מגיע: ${s.number}`, meta: fmtDate(s.etaDate) });
  const in7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  for (const o of orders.filter((x) => !['shipped', 'delivered', 'cancelled'].includes(x.status) && x.expectedReadyAt && x.expectedReadyAt <= in7)) {
    items.push({ tone: o.expectedReadyAt < today ? 'danger' : 'info', href: `#/orders/${o.id}`, text: `${o.expectedReadyAt < today ? 'ייצור מתעכב' : 'ייצור מסתיים'}: ${o.number}`, meta: fmtDate(o.expectedReadyAt) });
  }
  for (const x of txs.filter((t) => t.kind === 'expense' && t.status === 'unpaid' && !t.archivedAt)) items.push({ tone: 'warn', href: `#/transactions/${x.id}`, text: `תשלום לביצוע: ${x.description || 'הוצאה'}` });
  const order = { danger: 0, warn: 1, info: 2 };
  return items.sort((a, b) => order[a.tone] - order[b.tone]);
}

export function mountBell(container, store) {
  const count = h('span', { class: 'bell-count', hidden: true });
  const panel = h('div', { class: 'bell-panel', hidden: true, role: 'dialog', 'aria-label': 'התראות' });
  const btn = h('button', { class: 'icon-btn bell', type: 'button', 'aria-label': 'התראות', 'aria-expanded': 'false' }, icon('bell'), count);
  let items = [];
  const render = () => {
    clear(panel).append(h('div', { class: 'bell-head' }, `התראות (${items.length})`),
      ...(items.length ? items.slice(0, 30).map((i) => h('a', { class: 'bell-item', href: i.href, onclick: () => toggle(false) },
        h('span', { class: `dot-tone tone-${i.tone}` }), h('span', { class: 'att-text' }, i.text), i.meta ? h('small', { class: 'muted' }, i.meta) : null))
        : [h('p', { class: 'muted bell-empty' }, 'אין התראות.')]));
  };
  const refresh = async () => {
    items = await collectNotifications(store);
    const urgent = items.filter((i) => i.tone !== 'info').length;
    count.textContent = String(urgent);
    count.hidden = !urgent;
    if (!panel.hidden) render();
  };
  const toggle = (open = panel.hidden) => { panel.hidden = !open; btn.setAttribute('aria-expanded', String(open)); if (open) render(); };
  btn.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
  document.addEventListener('click', (e) => { if (!e.target.closest('.bell-wrap')) toggle(false); });
  let timer;
  store.onChange(() => { clearTimeout(timer); timer = setTimeout(refresh, 300); });
  window.addEventListener('hashchange', refresh);
  container.append(h('div', { class: 'bell-wrap' }, btn, panel));
  refresh();
}
