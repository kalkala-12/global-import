/** נקודת כניסה: יוצר את שכבת הנתונים, המעטפת והניתוב. */
import { createStore } from './data/store.js';
import { shrinkImage } from './ui/image-shrink.js';
import { createIndexedDbAdapter } from './data/adapters/indexeddb.js';
import { STORE_RULES } from './data/rules-config.js';
import { COLLECTIONS } from './data/schema.js';
import { mountLayout } from './ui/layout.js';
import { createRouter } from './ui/router.js';
import { setContent, emptyState } from './ui/components.js';
import { h } from './ui/dom.js';
import * as customers from './modules/customers.js';
import { suppliers } from './modules/suppliers.js';
import { projects } from './modules/projects.js';
import { products } from './modules/products.js';
import { tasks, quickAddTask } from './modules/tasks.js';
import { requests } from './modules/requests.js';
import { renderHome } from './modules/home.js';
import { renderStart, renderStartFlow } from './modules/start.js';
import { renderSettings } from './modules/settings.js';
import { renderMore } from './modules/more.js';
import { supplierQuotes } from './modules/supplier-quotes.js';
import { quotes, renderPrint } from './modules/quotes.js';
import { orders } from './modules/orders.js';
import { transactions, renderFinance } from './modules/finance.js';
import { shipments, renderCbmCalculator } from './modules/shipments.js';
import { documents } from './modules/documents.js';
import { communications } from './modules/communications.js';
import { renderChats, renderChat, renderShare } from './modules/whatsapp.js';
import { renderIntake } from './modules/wa-intake.js';
import { renderReports, renderFinancePrint, renderProjectPrint } from './modules/reports.js';
import { installAutomations } from './automations.js';
import { FIREBASE_CONFIG, FIREBASE_SDK_VERSION } from './config.js';
import { connectFirebase } from './data/adapters/firestore.js';
import { renderLogin } from './modules/login.js';

async function boot() {
  const root = document.getElementById('app');
  if (FIREBASE_CONFIG) return bootFirebase(root);
  let adapter;
  try {
    adapter = await createIndexedDbAdapter();
  } catch (e) {
    setContent(root, emptyState('לא ניתן לפתוח את מסד הנתונים', `${e.message}. ייתכן שהדפדפן במצב גלישה פרטית.`));
    return;
  }
  start(root, adapter, { storageLabel: 'הנתונים נשמרים מקומית בדפדפן (IndexedDB)', userId: 'owner' });
}

/** מצב ענן: התחברות חובה, נתונים ב-Firestore, קבצים ב-Storage */
async function bootFirebase(root) {
  let fb;
  try { fb = await connectFirebase(FIREBASE_CONFIG, FIREBASE_SDK_VERSION); }
  catch (e) { setContent(root, emptyState('לא ניתן להתחבר ל-Firebase', `${e.message}. בדוק חיבור לאינטרנט ואת ההגדרות ב-js/config.js.`)); return; }
  let started = false;
  fb.authApi.onAuthStateChanged(fb.auth, (user) => {
    if (!user) { if (started) location.reload(); else renderLogin(root, fb); return; }
    if (started) return;
    started = true;
    start(root, fb.adapter, {
      storageLabel: `מחובר ל-Firebase (ענן) · ${user.email}`, userId: user.uid,
      session: { email: user.email, signOut: () => fb.authApi.signOut(fb.auth) },
    });
  });
}

function start(root, adapter, { storageLabel, userId, session = null }) {
  // Firebase: טוענים את כל האוספים במקביל כבר בכניסה (חוץ מיומן הפעילות והודעות שנשמרו, שגדלים)
  adapter.prewarm?.(COLLECTIONS.filter((c) => !['activity_logs', 'whatsapp_messages', 'users'].includes(c)));
  const store = createStore(adapter, { rules: STORE_RULES, userId, prepareFile: shrinkImage });
  const ctx = { store, storageLabel, session };
  const layout = mountLayout(root, { store, storageLabel, onQuickTask: () => quickAddTask(ctx) });
  ctx.view = layout.view;

  const page = (key, fn, { form = false } = {}) => async (params, query) => {
    document.body.classList.toggle('is-form', form); // מסתיר את הכפתור הצף בטפסים
    layout.setActive(key);
    await fn(params, query);
  };
  const onError = (e) => setContent(layout.view, e?.code === 'permission-denied' || e?.code === 'storage/unauthorized'
    ? emptyState('אין הרשאה', 'המשתמש מחובר, אבל לא הוגדרה לו הרשאה במערכת. הבעלים צריך להוסיף אותו לאוסף users ב-Firebase (ראו docs/FIREBASE.md, סעיף 2).')
    : emptyState('אירעה שגיאה', e.message));

  /** מסמן פריט תפריט אחר כפעיל (תנועות → כספים, הצעות ספק → הצעות מחיר) */
  const retag = (render, key) => async (params, query) => { await render(params, query); layout.setActive(key); };

  /** ארבעה נתיבים לכל ישות גנרית */
  const entityRoutes = (key, ent) => [
    { pattern: key, render: page(key, (_, q) => ent.renderList(ctx, q)), onError },
    { pattern: `${key}/new`, render: page(key, (_, q) => ent.renderForm(ctx, null, q), { form: true }), onError },
    { pattern: `${key}/:id`, render: page(key, ({ id }) => ent.renderCard(ctx, id)), onError },
    { pattern: `${key}/:id/edit`, render: page(key, ({ id }, q) => ent.renderForm(ctx, id, q), { form: true }), onError },
  ];

  const router = createRouter([
    { pattern: '', render: page('home', () => renderHome(ctx)), onError },
    { pattern: 'start', render: page('start', () => renderStart(ctx)), onError },
    { pattern: 'start/:flow', render: page('start', ({ flow }) => renderStartFlow(ctx, flow), { form: true }), onError },
    { pattern: 'customers', render: page('customers', (_, q) => customers.renderList(ctx, q)), onError },
    { pattern: 'customers/new', render: page('customers', () => customers.renderForm(ctx), { form: true }), onError },
    { pattern: 'customers/:id', render: page('customers', ({ id }) => customers.renderCard(ctx, id)), onError },
    { pattern: 'customers/:id/edit', render: page('customers', ({ id }) => customers.renderForm(ctx, id), { form: true }), onError },
    ...entityRoutes('suppliers', suppliers),
    ...entityRoutes('projects', projects),
    ...entityRoutes('products', products),
    ...entityRoutes('tasks', tasks),
    ...entityRoutes('requests', requests),
    ...entityRoutes('supplier-quotes', supplierQuotes).map((r) => ({ ...r, render: retag(r.render, 'quotes') })),
    { pattern: 'quotes/:id/print', render: page('quotes', ({ id }) => renderPrint(ctx, id)), onError },
    ...entityRoutes('quotes', quotes),
    ...entityRoutes('orders', orders),
    ...entityRoutes('transactions', transactions).map((r) => ({ ...r, render: retag(r.render, 'finance') })),
    { pattern: 'finance', render: page('finance', () => renderFinance(ctx)), onError },
    ...entityRoutes('shipments', shipments),
    { pattern: 'cbm', render: page('shipments', () => renderCbmCalculator(ctx)), onError },
    ...entityRoutes('documents', documents),
    ...entityRoutes('comms', communications),
    { pattern: 'whatsapp', render: page('whatsapp', (_, q) => renderIntake(ctx, q), { form: true }), onError },
    { pattern: 'whatsapp/import', render: page('whatsapp', (_, q) => renderIntake(ctx, q), { form: true }), onError },
    { pattern: 'whatsapp/chats', render: page('whatsapp', () => renderChats(ctx)), onError },
    { pattern: 'whatsapp/share', render: page('whatsapp', (_, q) => renderShare(ctx, q)), onError },
    { pattern: 'whatsapp/:id', render: page('whatsapp', ({ id }) => renderChat(ctx, id)), onError },
    { pattern: 'reports', render: page('reports', () => renderReports(ctx)), onError },
    { pattern: 'reports/finance', render: page('reports', (_, q) => renderFinancePrint(ctx, q)), onError },
    { pattern: 'reports/project/:id', render: page('reports', ({ id }) => renderProjectPrint(ctx, id)), onError },
    { pattern: 'settings', render: page('settings', () => renderSettings(ctx)), onError },
    { pattern: 'more', render: page('more', () => renderMore(ctx)), onError },
  ], () => setContent(layout.view, emptyState('הדף לא נמצא', null, h('a', { class: 'btn btn-ghost', href: '#/' }, 'למסך הבית'))));
  ctx.router = router;
  ctx.refreshView = () => router.run();
  const quietRefresh = () => { if (!document.querySelector('.modal-backdrop') && !document.body.classList.contains('is-form')) router.run(); };
  installAutomations(store, quietRefresh);
  // שינוי ממכשיר אחר (Firebase): מרעננים את המסך הפתוח, אחד לכל שנייה לכל היותר
  if (adapter.onRemoteChange) {
    let t = null;
    adapter.onRemoteChange(() => { clearTimeout(t); t = setTimeout(quietRefresh, 1000); });
  }
  // שיתוף מהטלפון שהגיע לפני שה-Service Worker הותקן (ראו netlify.toml)
  if (new URLSearchParams(location.search).get('share') === 'nosw') {
    history.replaceState(null, '', `${location.pathname}#/whatsapp/share?nosw=1`);
  }
  router.run();
}

/** Service Worker — רק לקבלת שיתוף מהטלפון (sw.js). לא שומר את האתר במטמון. */
function registerShareTarget() {
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service Worker לא נרשם:', e.message));
}

registerShareTarget();
boot();
