/**
 * "מה עושים היום?" — מסך פתיחה מודרך. כותבים מה קרה (או בוחרים), והמערכת מובילה בשאלות,
 * כמה שאלות בכל מסך, עד שכל הרשומות המקושרות נוצרות: לקוח, תיק, מוצרים, בקשות, משימות ותיעוד.
 * השמירה עצמה ב-js/data/guided.js.
 */
import { h, icon, clear } from '../ui/dom.js';
import { setContent, pageHeader, formFields, readForm, statusBadge, toast } from '../ui/components.js';
import { REF_LABEL } from '../ui/entity.js';
import { CUSTOMER_SOURCES, UNITS, URGENCY, COMM_CHANNELS, STATUSES, SUPPLIER_KINDS } from '../data/schema.js';
import { CURRENCIES, parsePrice4, parseMinor, formatPrice4 } from '../core/money.js';
import { localToday } from '../core/rules.js';
import { matchIntents } from '../core/intent.js';
import { PROJECT_PHASES } from './projects.js';
import { saveCustomerFlow, saveSupplierQuoteFlow, saveSupplierOnly, saveProjectUpdate } from '../data/guided.js';
import { quickAddTask } from './tasks.js';
import { withoutAutomations } from '../automations.js';
import { shouldShrink } from '../ui/image-shrink.js';

const ACTIONS = [
  { key: 'order', title: 'לקוח רוצה להזמין משהו', text: 'לקוח חדש או קיים, מה הוא רוצה, ומה עושים הלאה', icon: 'box', flow: orderFlow },
  { key: 'customer', title: 'לקוח חדש (רק פרטים)', text: 'לשמור לקוח שעוד לא ביקש מוצר מסוים', icon: 'users', flow: customerOnlyFlow },
  { key: 'supplierQuote', title: 'קיבלתי הצעת מחיר מספק', text: 'לאיזה מוצר, מאיזה ספק, ובכמה', icon: 'quote', flow: supplierQuoteFlow },
  { key: 'supplier', title: 'ספק חדש', text: 'מפעל או חברה חדשה, ולאיזה תיק', icon: 'factory', flow: supplierFlow },
  { key: 'update', title: 'עדכון על תיק קיים', text: 'הלקוח אישר, הספק התחיל ייצור, משלוח יצא…', icon: 'folder', flow: updateFlow },
  { key: 'task', title: 'משימה או תזכורת', text: 'משהו שצריך לזכור לעשות', icon: 'check', go: (ctx) => quickAddTask(ctx) },
  { key: 'money', title: 'תשלום או הוצאה', text: 'עמלה שהתקבלה, דוגמית ששילמתי…', icon: 'coin', href: '#/transactions/new?kind=income' },
  { key: 'whatsapp', title: 'הדבקת שיחת WhatsApp', text: 'המערכת שולפת ממנה את הפרטים', icon: 'wa', href: '#/whatsapp' },
];

const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localToday(d); };
const digits = (s) => String(s || '').replace(/\D/g, '').replace(/^972/, '0');
const curOpts = Object.values(CURRENCIES).map((c) => ({ key: c.code, label: c.code }));

/* ===================== מסך הפתיחה ===================== */
export function renderStart(ctx) {
  const { view } = ctx;
  const grid = h('div', { class: 'start-grid' });
  const hintEl = h('p', { class: 'muted small start-hint' });

  const drawOptions = (ranked = []) => {
    const order = ranked.length ? [...ranked.map((k) => ACTIONS.find((a) => a.key === k)), ...ACTIONS.filter((a) => !ranked.includes(a.key))] : ACTIONS;
    clear(grid).append(...order.map((a, i) => {
      const best = ranked.length && i === 0;
      const attrs = { class: `start-option${best ? ' best' : ''}${ranked.length && !ranked.includes(a.key) ? ' dim' : ''}` };
      const body = [h('span', { class: 'start-icon' }, icon(a.icon, 22)), h('span', { class: 'start-text' }, h('strong', {}, a.title), h('span', { class: 'muted small' }, a.text)),
        best ? h('span', { class: 'badge badge-success' }, 'מתאים') : null];
      if (a.go) return h('button', { ...attrs, type: 'button', onclick: () => a.go(ctx) }, body);
      return h('a', { ...attrs, href: a.href || `#/start/${a.key}` }, body);
    }));
  };

  const input = h('input', { type: 'text', class: 'start-input', placeholder: 'למשל: דני התקשר, רוצה 2,000 כוסות עם לוגו', 'aria-label': 'מה תרצה לעשות היום?', autocomplete: 'off' });
  input.addEventListener('input', () => {
    const ranked = matchIntents(input.value);
    hintEl.textContent = input.value.trim() ? (ranked.length ? 'הכי מתאים מסומן למעלה. לחץ עליו כדי להתחיל.' : 'לא זיהיתי. בחר מהרשימה.') : '';
    drawOptions(ranked);
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); grid.querySelector('.start-option')?.click(); } });

  drawOptions();
  setContent(view,
    h('section', { class: 'card start-ask' },
      h('h1', {}, 'מה תרצה לעשות היום?'),
      h('p', { class: 'muted' }, 'כתוב במילים שלך מה קרה, או בחר ישר מהרשימה. משם אני שואל אותך שאלה אחרי שאלה, כדי ששום דבר לא יתפספס.'),
      input, hintEl),
    grid,
    h('p', { class: 'muted small mt' }, h('a', { href: '#/' }, 'ללוח הבקרה'), ' · ', h('a', { href: '#/tasks?view=today' }, 'המשימות של היום')));
  if (matchMedia('(min-width: 761px)').matches) setTimeout(() => input.focus({ preventScroll: true }), 0);
}

/** ‎#/start/:flow — פותח מסלול לפי שם */
export async function renderStartFlow(ctx, flow) {
  const a = ACTIONS.find((x) => x.key === flow && x.flow);
  if (!a) { location.hash = '#/start'; return; }
  await a.flow(ctx);
}

/* ===================== מנוע השאלות ===================== */
/**
 * step: { title, hint?, skip?(state), render(state) → { node, collect: async () => void } }
 * collect זורק Error עם הודעה ברורה אם חסר משהו.
 */
function runWizard(ctx, { title, steps, state = {}, onSave }) {
  const { view } = ctx;
  let current = steps.find((s) => !s.skip?.(state));
  let ui = null;
  const visible = () => steps.filter((s) => !s.skip?.(state));

  const draw = () => {
    const list = visible();
    const idx = list.indexOf(current);
    const isLast = idx === list.length - 1;
    const errorsEl = h('div', { class: 'form-errors', role: 'alert' });
    ui = current.render(state);
    const next = h('button', { class: 'btn btn-primary', type: 'submit' }, isLast ? 'שמירה' : 'המשך');
    const back = h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { if (idx === 0) { location.hash = '#/start'; return; } current = list[idx - 1]; draw(); } }, idx === 0 ? 'ביטול' : 'חזרה');
    const form = h('form', { class: 'card wiz-card', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      clear(errorsEl);
      next.disabled = true;
      try {
        await ui.collect?.();
        // המסלול כבר שאל "מה הלאה?", אז האוטומציות לא קופצות עם אותן שאלות שוב
        if (isLast) {
          next.textContent = 'שומר…';
          state._progress = (t) => { next.textContent = t; };
          const done = await withoutAutomations(() => onSave(state)); showDone(ctx, title, done); return;
        }
        const after = visible();
        current = after[after.indexOf(current) + 1];
        draw();
      } catch (err) {
        errorsEl.textContent = err.message || String(err);
        next.disabled = false;
        next.textContent = isLast ? 'שמירה' : 'המשך';
      }
    } },
      h('div', { class: 'wiz-q' }, h('span', { class: 'wiz-num' }, String(idx + 1)), h('div', {}, h('h2', {}, current.title), current.hint ? h('p', { class: 'muted small' }, current.hint) : null)),
      ui.node, errorsEl,
      h('div', { class: 'wiz-actions' }, back, next));
    setContent(view,
      pageHeader(title, { back: '#/start', subtitle: `שאלה ${idx + 1} מתוך ${list.length}` }),
      h('div', { class: 'wiz-progress', 'aria-hidden': 'true' }, list.map((s, i) => h('span', { class: i < idx ? 'done' : i === idx ? 'now' : '' }))),
      form);
    window.scrollTo(0, 0);
    // במחשב בלבד: בטלפון פוקוס אוטומטי פותח מקלדת או לוח תאריכים בלי שביקשו
    if (matchMedia('(min-width: 761px)').matches) form.querySelector('input[type=text],input[type=search],input:not([type]),textarea')?.focus({ preventScroll: true });
  };
  draw();
}

function showDone(ctx, title, { lines, links, next = [] }) {
  next = next.filter(Boolean);
  toast('נשמר');
  setContent(ctx.view,
    pageHeader(title, { back: '#/start' }),
    h('section', { class: 'card' },
      h('h2', {}, 'נשמר. זה מה שנוצר:'),
      h('ul', { class: 'done-list' }, lines.map((l) => h('li', {}, icon('check', 16), l))),
      links.length ? h('div', { class: 'card-actions mt' }, links.map(([href, label], i) => h('a', { class: `btn ${i === 0 ? 'btn-primary' : 'btn-ghost'}`, href }, label))) : null),
    next.length ? h('section', { class: 'card' }, h('h2', {}, 'מה הלאה?'), h('ul', { class: 'next-list' }, next.map((n) => h('li', {}, n)))) : null,
    h('div', { class: 'card-actions' }, h('a', { class: 'btn btn-soft', href: '#/start' }, icon('plus', 16), 'עוד משהו')));
}

/* ===================== שאלות משותפות ===================== */
function pickList(items, { selected, onPick, label, sub, badge }) {
  return h('div', { class: 'pick-list', role: 'listbox' }, items.map((it) => h('button', {
    type: 'button', class: `pick${selected === it.id ? ' on' : ''}`, role: 'option', 'aria-selected': selected === it.id ? 'true' : 'false',
    onclick: () => onPick(it),
  }, h('span', { class: 'pick-main' }, h('strong', {}, label(it)), sub ? h('span', { class: 'muted small' }, sub(it)) : null), badge ? badge(it) : null)));
}

const CUSTOMER_NEW_FIELDS = [
  { name: 'name', label: 'שם הלקוח', required: true },
  { name: 'phone', label: 'טלפון', type: 'tel', dir: 'ltr' },
  { name: 'businessName', label: 'שם העסק' },
  { name: 'city', label: 'עיר' },
  { name: 'email', label: 'דוא"ל', type: 'email', dir: 'ltr' },
  { name: 'source', label: 'איך הגיע אליי?', type: 'select', options: CUSTOMER_SOURCES, allowEmpty: true },
];

function matchCustomers(customers, q) {
  const t = q.trim().toLowerCase();
  if (t.length < 2) return [];
  const d = digits(t);
  return customers.filter((c) => (d.length >= 3 && [c.phone, c.whatsapp].some((p) => digits(p).includes(d)))
    || [c.name, c.businessName, c.contactName, c.number].some((v) => v && String(v).toLowerCase().includes(t))).slice(0, 8);
}

/** מי הלקוח? חיפוש לקוח קיים, או פרטים של לקוח חדש. state.customerId / state.customer */
function customerStep(customers, store) {
  return {
    title: 'מי הלקוח?',
    hint: 'קודם בודקים אם הוא כבר קיים: כתוב שם או טלפון. אם הוא לא מופיע, לחץ "לקוח חדש".',
    render(state) {
      const box = h('div', {});
      let mode = state.customerId ? 'existing' : state.customer ? 'new' : 'search';
      let dupConfirmed = false;
      let fieldsEl = null;
      const search = h('input', { type: 'search', class: 'start-input', placeholder: 'שם, טלפון או שם עסק', autocomplete: 'off', value: state._customerQuery || '' });
      const results = h('div', {});

      const drawResults = () => {
        const found = matchCustomers(customers, search.value);
        clear(results).append(
          found.length ? pickList(found, { selected: state.customerId, onPick: (c) => { state.customerId = c.id; state.customer = null; mode = 'existing'; draw(); },
            label: (c) => REF_LABEL.customers(c), sub: (c) => [c.number, c.phone, c.city].filter(Boolean).join(' · '), badge: (c) => statusBadge('customers', c.status) })
            : search.value.trim().length >= 2 ? h('p', { class: 'muted small' }, 'לא נמצא לקוח כזה. כנראה שזה לקוח חדש.') : null,
          h('button', { class: 'btn btn-soft mt', type: 'button', onclick: () => {
            const q = search.value.trim();
            state.customer = digits(q).length >= 7 ? { phone: q } : { name: q };
            state.customerId = null; mode = 'new'; draw();
          } }, icon('plus', 16), 'לקוח חדש'));
      };
      search.addEventListener('input', () => { state._customerQuery = search.value; drawResults(); });

      const draw = () => {
        clear(box);
        if (mode === 'existing') {
          const c = customers.find((x) => x.id === state.customerId);
          box.append(h('div', { class: 'picked' }, icon('check', 18), h('div', {}, h('strong', {}, `לקוח קיים: ${REF_LABEL.customers(c)}`), h('div', { class: 'muted small' }, [c.number, c.phone, c.city].filter(Boolean).join(' · '))),
            h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { state.customerId = null; mode = 'search'; draw(); } }, 'החלפה')));
        } else if (mode === 'new') {
          fieldsEl = formFields(CUSTOMER_NEW_FIELDS, state.customer || {});
          box.append(h('p', { class: 'muted small' }, 'לקוח חדש. מלא מה שאתה יודע עכשיו, את השאר אפשר להשלים אחר כך.'), fieldsEl,
            h('button', { class: 'btn btn-ghost btn-sm mt', type: 'button', onclick: () => { state.customer = null; mode = 'search'; draw(); } }, 'חזרה לחיפוש'));
        } else {
          box.append(search, results);
          drawResults();
        }
      };
      draw();

      return {
        node: box,
        async collect() {
          if (mode === 'existing') return;
          if (mode === 'search') throw new Error('בחר לקוח מהרשימה, או לחץ "לקוח חדש".');
          const data = readForm(fieldsEl);
          state.customer = data;
          if (!data.name) throw new Error('חסר שם לקוח');
          if (!dupConfirmed) {
            const dups = await store.findDuplicates('customers', data);
            if (dups.length) {
              const d = dups[0].record;
              dupConfirmed = true;
              box.prepend(h('div', { class: 'notice' }, `שים לב: כבר יש לקוח עם אותו ${dups[0].fields.map((f) => ({ phone: 'טלפון', email: 'דוא"ל', companyId: 'ח.פ.' })[f]).join(' / ')}: ${REF_LABEL.customers(d)}. `,
                h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: () => { state.customerId = d.id; state.customer = null; mode = 'existing'; draw(); } }, 'זה הוא, להשתמש בקיים')));
              throw new Error('בדוק את ההתראה למעלה. אם זה לקוח אחר, לחץ "המשך" שוב.');
            }
          }
        },
      };
    },
  };
}

function customerLabel(state, customers) {
  return state.customerId ? `לקוח קיים: ${REF_LABEL.customers(customers.find((c) => c.id === state.customerId))}` : `לקוח חדש: ${state.customer?.name}`;
}

const PRODUCT_FIELDS = [
  { name: 'nameHe', label: 'מה המוצר?', required: true, placeholder: 'למשל: כוס נייר 250 מ"ל' },
  { name: 'qty', label: 'כמות', type: 'number', dir: 'ltr' },
  { name: 'unit', label: 'יחידה', type: 'select', options: UNITS },
  { name: 'colors', label: 'צבעים' },
  { name: 'dimensions', label: 'מידות / גודל' },
  { name: 'materials', label: 'חומר' },
  { name: 'packaging', label: 'אריזה' },
  { name: 'customizations', label: 'לוגו / הדפסה / התאמות', full: true },
];

const MAX_PHOTO = 25 * 1024 * 1024;
const photoUrls = new Set();
const photoUrl = (f) => { const u = URL.createObjectURL(f); photoUrls.add(u); return u; };
window.addEventListener('hashchange', () => { for (const u of photoUrls) URL.revokeObjectURL(u); photoUrls.clear(); });
const isImage = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|gif)$/i.test(f.name);

const PRODUCT_MAIN = PRODUCT_FIELDS.slice(0, 3);
const PRODUCT_EXTRA = PRODUCT_FIELDS.slice(3);

function productsStep() {
  return {
    title: 'מה הוא רוצה?',
    hint: 'שלח לך תמונות? "העלאת תמונות" מעלה כמה בבת אחת, ואז אתה בוחר לאיזה מוצר כל תמונה שייכת (גם 2 תמונות לאותו מוצר).',
    render(state) {
      if (!state.products?.length) state.products = [{ unit: 'pcs', files: [] }];
      const box = h('div', {});
      let blocks = [];
      let pending = null; // תמונות שהועלו וממתינות לשיוך
      const readAll = () => blocks.forEach((b, i) => { state.products[i] = { ...readForm(b), files: state.products[i].files || [] }; });
      const isEmpty = (p) => !p.nameHe && !(p.files || []).length;
      const thumb = (f) => (isImage(f) ? h('img', { src: photoUrl(f), alt: f.name }) : h('span', { class: 'photo-file' }, icon('file', 22), h('small', {}, f.name)));

      const filePicker = (label, { onFiles, cls = 'btn btn-ghost btn-sm', ic = 'file' }) => {
        const input = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, class: 'visually-hidden' });
        input.addEventListener('change', () => { const fs = [...(input.files || [])]; input.value = ''; if (fs.length) onFiles(fs); });
        return h('label', { class: cls }, icon(ic, 16), label, input);
      };

      const photosOf = (p, i) => h('div', { class: 'photo-row' },
        (p.files || []).map((f, j) => h('div', { class: 'photo' }, thumb(f),
          h('button', { class: 'photo-x', type: 'button', 'aria-label': 'הסרת הקובץ', onclick: () => { readAll(); state.products[i].files.splice(j, 1); draw(); } }, icon('x', 14)))),
        filePicker((p.files || []).length ? 'עוד תמונה' : 'תמונה', { onFiles: (fs) => { readAll(); state.products[i].files = [...(state.products[i].files || []), ...fs]; draw(); } }));

      /** שיוך תמונות: לכל תמונה בוחרים מוצר. מספרים מעבר למוצרים הקיימים = מוצרים חדשים */
      const sorter = () => {
        const existing = state.products.filter((p) => !isEmpty(p));
        const nExisting = existing.length;
        const maxN = nExisting + pending.files.length;
        const optionLabel = (n) => (n < nExisting ? `${n + 1}. ${existing[n].nameHe || 'מוצר ' + (n + 1)}` : `מוצר חדש ${n - nExisting + 1}`);
        const preset = (fn) => { pending.target = pending.files.map((_, k) => fn(k)); draw(); };
        return h('section', { class: 'sorter' },
          h('div', { class: 'card-head' }, h('strong', {}, `${pending.files.length} תמונות: לאיזה מוצר כל אחת שייכת?`)),
          h('div', { class: 'chips scroll-x' },
            h('button', { class: 'chip', type: 'button', onclick: () => preset((k) => nExisting + k) }, 'כל תמונה מוצר נפרד'),
            h('button', { class: 'chip', type: 'button', onclick: () => preset((k) => nExisting + Math.floor(k / 2)) }, 'כל 2 תמונות ברצף = מוצר'),
            h('button', { class: 'chip', type: 'button', onclick: () => preset((k) => nExisting + Math.floor(k / 3)) }, 'כל 3 ברצף = מוצר'),
            h('button', { class: 'chip', type: 'button', onclick: () => preset(() => nExisting) }, 'הכול מוצר אחד')),
          h('div', { class: 'sorter-grid' }, pending.files.map((f, k) => {
            const sel = h('select', { 'aria-label': `תמונה ${k + 1} שייכת ל` },
              Array.from({ length: maxN }, (_, n) => h('option', { value: String(n), selected: pending.target[k] === n || null }, optionLabel(n))));
            sel.addEventListener('change', () => { pending.target[k] = Number(sel.value); });
            return h('div', { class: 'sorter-item' }, h('div', { class: 'photo big' }, thumb(f), h('span', { class: 'photo-num' }, String(k + 1))), sel);
          })),
          h('div', { class: 'card-actions mt' },
            h('button', { class: 'btn btn-primary', type: 'button', onclick: () => {
              // מוצרים חדשים מקבלים מספרים רצופים לפי הסדר שבו הופיעו
              const kept = existing;
              const newMap = new Map();
              const first = kept[0] || state.products[0] || {};
              pending.files.forEach((f, k) => {
                const t = pending.target[k];
                if (t < nExisting) { kept[t].files = [...(kept[t].files || []), f]; return; }
                if (!newMap.has(t)) {
                  const prod = { nameHe: `מוצר ${kept.length + newMap.size + 1}`, qty: first.qty || '', unit: first.unit || 'pcs', files: [] };
                  newMap.set(t, prod);
                }
                newMap.get(t).files.push(f);
              });
              state.products = [...kept, ...newMap.values()];
              if (!state.products.length) state.products = [{ unit: 'pcs', files: [] }];
              const added = newMap.size;
              pending = null;
              draw();
              toast(added ? `נוספו ${added} מוצרים חדשים. כתוב להם שם קצר.` : 'התמונות שויכו');
            } }, 'אישור השיוך'),
            h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { pending = null; draw(); } }, 'ביטול')));
      };

      const draw = () => {
        clear(box);
        if (pending) { box.append(sorter()); box.scrollIntoView({ block: 'start' }); return; }
        blocks = state.products.map((p, i) => {
          const hasExtra = PRODUCT_EXTRA.some((f) => p[f.name]);
          return h('div', { class: 'product-block' },
            h('div', { class: 'card-head' }, h('strong', {}, state.products.length > 1 ? `מוצר ${i + 1}` : 'המוצר'),
              state.products.length > 1 ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { readAll(); state.products.splice(i, 1); draw(); } }, 'הסרה') : null),
            photosOf(p, i),
            formFields(PRODUCT_MAIN, p),
            h('details', { class: 'more-filters mt', open: hasExtra || null }, h('summary', {}, 'עוד פרטים: צבע, מידות, חומר, אריזה, לוגו'), formFields(PRODUCT_EXTRA, p)));
        });
        box.append(...blocks, h('div', { class: 'card-actions' },
          h('button', { class: 'btn btn-soft', type: 'button', onclick: () => { readAll(); state.products.push({ unit: state.products[0]?.unit || 'pcs', qty: state.products[0]?.qty || '', files: [] }); draw(); } }, icon('plus', 16), 'מוצר נוסף'),
          filePicker('העלאת תמונות (כמה בבת אחת)', { cls: 'btn btn-soft', onFiles: (fs) => {
            readAll();
            const nExisting = state.products.filter((p) => !isEmpty(p)).length;
            pending = { files: fs, target: fs.map((_, k) => nExisting + k) };
            draw();
          } })));
      };
      draw();
      return {
        node: box,
        collect() {
          if (pending) throw new Error('קודם אשר את שיוך התמונות (או בטל).');
          readAll();
          state.products = state.products.map((p) => ({ ...p, qty: p.qty ? Number(String(p.qty).replace(/[,\s]/g, '')) : null }));
          if (state.products.some((p) => p.qty !== null && !(Number.isInteger(p.qty) && p.qty > 0))) throw new Error('כמות צריכה להיות מספר שלם, למשל 1000');
          const big = state.products.flatMap((p) => p.files || []).filter((f) => f.size > MAX_PHOTO && !shouldShrink(f));
          if (big.length) throw new Error(`הקובץ ${big[0].name} גדול מ-25MB. הסר אותו או הקטן אותו.`);
          if (state.products.some((p) => !p.nameHe && (p.files || []).length)) throw new Error('למוצר עם תמונה חסר שם. כתוב שם קצר, למשל "בקבוק כחול".');
          state.products = state.products.filter((p) => p.nameHe);
          if (!state.products.length) { state.products = [{ unit: 'pcs', files: [] }]; throw new Error('כתוב לפחות מוצר אחד'); }
        },
      };
    },
  };
}

function projectStep(store, customers = []) {
  return {
    title: 'עד מתי ובאיזו דחיפות?',
    hint: 'המוצרים נשמרים אצל הלקוח. אפשר להשאיר ריק ולהמשיך.',
    render(state) {
      const box = h('div', {});
      let fieldsEl = null;
      const custName = state.customer?.name || customers.find((c) => c.id === state.customerId)?.name || '';
      const draw = async () => {
        const open = state.customerId
          ? (await store.listWhere('projects', 'customerId', state.customerId)).filter((p) => !p.archivedAt && !PROJECT_PHASES.inactive.includes(p.status))
            .sort((a, b) => ((a.createdAt || '') < (b.createdAt || '') ? 1 : -1)) : [];
        // ברירת מחדל: להוסיף לבקשה הפתוחה האחרונה של הלקוח. "פנייה חדשה" רק אם בחרו
        if (!state.projectChoice || (state.projectChoice !== 'new' && !open.some((p) => p.id === state.projectChoice))) state.projectChoice = open[0]?.id || 'new';
        clear(box);
        if (open.length) {
          box.append(h('p', { class: 'muted small' }, 'זה חלק מבקשה שכבר פתוחה אצל הלקוח, או שהוא חזר עם בקשה חדשה (עמלה והזמנה נפרדות)?'),
            pickList([...open, { id: 'new' }], {
              selected: state.projectChoice,
              onPick: (p) => { if (fieldsEl) state.project = readForm(fieldsEl); state.projectChoice = p.id; draw(); },
              label: (p) => (p.id === 'new' ? 'פנייה חדשה' : REF_LABEL.projects(p)),
              sub: (p) => (p.id === 'new' ? 'הלקוח חזר עם בקשה חדשה' : p.productType || ''),
              badge: (p) => (p.id === 'new' ? icon('plus', 18) : statusBadge('projects', p.status)),
            }));
        }
        fieldsEl = null;
        if (state.projectChoice === 'new') {
          fieldsEl = formFields([
            { name: 'dueAt', label: 'עד מתי הוא צריך?', type: 'date' },
            { name: 'urgency', label: 'דחיפות', type: 'select', options: URGENCY },
            { name: 'description', label: 'עוד פרטים', type: 'textarea', full: true, rows: 2 },
          ], { urgency: 'normal', ...(state.project || {}) });
          box.append(fieldsEl);
        }
      };
      draw();
      return {
        node: box,
        collect() {
          if (state.projectChoice === 'new') {
            if (!fieldsEl) throw new Error('רגע, טוען…');
            state.project = { ...readForm(fieldsEl), name: state.project?.name || custName || 'לקוח' };
          }
        },
      };
    },
  };
}

function requestsStep() {
  return {
    title: 'דרישות מיוחדות ומה נאמר בשיחה',
    hint: 'כל שורה בתיבה הראשונה תהפוך ל"בקשת לקוח" שצריך לוודא מול הספק. אפשר להשאיר ריק.',
    render(state) {
      const f = formFields([
        { name: 'requests', label: 'דרישות שאסור לפספס (שורה לכל דרישה)', type: 'textarea', full: true, rows: 4, placeholder: 'לוגו בצבע אחד\nאריזה בלי פלסטיק\nחייב להגיע לפני פסח' },
        { name: 'summary', label: 'סיכום השיחה (יישמר ביומן התקשורת)', type: 'textarea', full: true, rows: 3 },
        { name: 'channel', label: 'איך הוא פנה?', type: 'select', options: COMM_CHANNELS },
      ], { channel: 'phone', ...(state.talk || {}) });
      return { node: f, collect() { state.talk = readForm(f); } };
    },
  };
}

const NEXT_TASKS = [
  { key: 'quotes', title: 'לבקש הצעות מחיר מספקים', days: 1, on: true },
  { key: 'graphic', title: 'לבקש מהלקוח לוגו / קובץ גרפי', days: 1, on: false },
  { key: 'sample', title: 'לבדוק אם הלקוח צריך דוגמית', days: 2, on: false },
  { key: 'reply', title: 'לחזור ללקוח עם הצעת מחיר', days: 3, on: true },
];

function nextStep(withProject) {
  return {
    title: 'מה הלאה?',
    hint: 'סמן מה צריך לעשות, והמערכת תפתח משימות עם תאריך. הן יופיעו בלוח הבקרה.',
    render(state) {
      const list = withProject ? NEXT_TASKS : [{ key: 'call', title: 'לחזור ללקוח', days: 1, on: true }];
      if (!state.nextTasks) state.nextTasks = Object.fromEntries(list.map((t) => [t.key, { on: t.on, dueAt: addDays(t.days) }]));
      const rows = list.map((t) => {
        const cb = h('input', { type: 'checkbox', checked: state.nextTasks[t.key]?.on ? true : null });
        const due = h('input', { type: 'date', value: state.nextTasks[t.key]?.dueAt || addDays(t.days) });
        return { t, cb, due, el: h('div', { class: 'task-row' }, h('label', { class: 'field-check' }, cb, h('span', {}, t.title)), due) };
      });
      const extra = h('input', { type: 'text', placeholder: 'משימה אחרת (לא חובה)', value: state.extraTask || '' });
      const extraDue = h('input', { type: 'date', value: state.extraTaskDue || addDays(1) });
      return {
        node: h('div', {}, rows.map((r) => r.el), h('div', { class: 'task-row' }, extra, extraDue)),
        collect() {
          for (const r of rows) state.nextTasks[r.t.key] = { on: r.cb.checked, dueAt: r.due.value, title: r.t.title };
          state.extraTask = extra.value.trim(); state.extraTaskDue = extraDue.value;
        },
      };
    },
  };
}

const chosenTasks = (state) => [
  ...Object.values(state.nextTasks || {}).filter((t) => t.on).map((t) => ({ title: t.title, dueAt: t.dueAt })),
  ...(state.extraTask ? [{ title: state.extraTask, dueAt: state.extraTaskDue }] : []),
];

function summaryStep(customers, withProject) {
  return {
    title: 'בדיקה אחרונה לפני שמירה',
    hint: 'זה מה שיישמר. אם משהו לא נכון, לחץ "חזרה".',
    render(state) {
      const reqs = (state.talk?.requests || '').split('\n').map((s) => s.trim()).filter(Boolean);
      const tasks = chosenTasks(state);
      const rows = [
        ['לקוח', customerLabel(state, customers)],
        withProject ? ['שיוך', state.projectChoice === 'new' ? 'בקשה חדשה של הלקוח' : 'נוסף לבקשה הפתוחה'] : null,
        withProject ? ['מוצרים', state.products.map((p) => `${p.nameHe}${p.qty ? ` × ${p.qty.toLocaleString('he-IL')}` : ''}`).join(', ')] : null,
        withProject && state.products.some((p) => p.files?.length) ? ['תמונות', `${state.products.reduce((n, p) => n + (p.files?.length || 0), 0)} קבצים, כל אחד על המוצר שלו`] : null,
        reqs.length ? ['דרישות', reqs.join(' · ')] : null,
        state.talk?.summary ? ['תיעוד שיחה', state.talk.summary] : null,
        ['משימות', tasks.length ? tasks.map((t) => t.title).join(' · ') : 'אין'],
      ].filter(Boolean);
      return { node: h('dl', { class: 'summary-list' }, rows.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])) };
    },
  };
}

/* ===================== המסלולים ===================== */
async function orderFlow(ctx) {
  const { store } = ctx;
  const customers = await store.list('customers');
  runWizard(ctx, {
    title: 'לקוח רוצה להזמין',
    steps: [customerStep(customers, store), productsStep(), projectStep(store, customers), requestsStep(), nextStep(true), summaryStep(customers, true)],
    onSave: async (state) => {
      const r = await saveCustomerFlow(store, {
        customerId: state.customerId, customer: state.customer || {},
        projectId: state.projectChoice === 'new' ? null : state.projectChoice,
        project: state.projectChoice === 'new' ? state.project : null,
        products: state.products,
        requests: (state.talk?.requests || '').split('\n').map((s) => s.trim()).filter(Boolean).map((title) => ({ title })),
        tasks: chosenTasks(state), summary: state.talk?.summary || '', channel: state.talk?.channel || 'phone',
        onProgress: state._progress,
      });
      return {
        lines: [
          `${r.customerCreated ? 'לקוח חדש' : 'לקוח'}: ${REF_LABEL.customers(r.customer)}`,
          `${r.projectCreated ? 'תיק חדש' : 'תיק'}: ${REF_LABEL.projects(r.project)}`,
          `${r.products.length} מוצרים`, r.docs ? `${r.docs} תמונות נשמרו במסמכים, כל אחת על המוצר שלה` : null, r.requests ? `${r.requests} בקשות לקוח` : null, r.tasks ? `${r.tasks} משימות` : null, r.comm ? 'תיעוד השיחה ביומן' : null,
        ].filter(Boolean),
        links: [[`#/customers/${r.customer.id}`, 'לכרטיס הלקוח'], [`#/projects/${r.project.id}`, 'לתיק (כסף והזמנות)']],
        next: [r.docs ? 'לשלוח לספקים: בדף התיק, לשונית "מסמכים", נמצאות כל התמונות.' : null, 'כשמגיעה הצעה מספק: "מה עושים היום?" ← "קיבלתי הצעת מחיר מספק".', 'בדף התיק, לשונית "כספים ועמלה": להגדיר שיטת עמלה.'],
      };
    },
  });
}

async function customerOnlyFlow(ctx) {
  const { store } = ctx;
  const customers = await store.list('customers');
  runWizard(ctx, {
    title: 'לקוח חדש',
    steps: [customerStep(customers, store), {
      title: 'מה נאמר?',
      hint: 'לא חובה. אם יש משהו שכדאי לזכור עליו, כתוב כאן.',
      render(state) {
        const f = formFields([
          { name: 'summary', label: 'סיכום השיחה', type: 'textarea', full: true, rows: 3 },
          { name: 'channel', label: 'איך הוא פנה?', type: 'select', options: COMM_CHANNELS },
        ], { channel: 'phone', ...(state.talk || {}) });
        return { node: f, collect() { state.talk = readForm(f); } };
      },
    }, nextStep(false), summaryStep(customers, false)],
    onSave: async (state) => {
      const r = await saveCustomerFlow(store, { customerId: state.customerId, customer: state.customer || {}, tasks: chosenTasks(state), summary: state.talk?.summary || '', channel: state.talk?.channel || 'phone' });
      return {
        lines: [`${r.customerCreated ? 'לקוח חדש' : 'לקוח קיים עודכן'}: ${REF_LABEL.customers(r.customer)}`, r.tasks ? `${r.tasks} משימות` : null, r.comm ? 'תיעוד השיחה ביומן' : null].filter(Boolean),
        links: [[`#/customers/${r.customer.id}`, 'לכרטיס הלקוח']],
        next: ['כשהוא מבקש מוצר: "מה עושים היום?" ← "לקוח רוצה להזמין משהו", ובחר אותו כלקוח קיים.'],
      };
    },
  });
}

/** בחירת תיק ואז מוצר מתוכו */
function projectProductStep(projects, products) {
  return {
    title: 'לאיזה מוצר ההצעה?',
    hint: 'בחר תיק ואז את המוצר. אם המוצר עוד לא קיים, קודם צריך "לקוח רוצה להזמין".',
    render(state) {
      const box = h('div', {});
      const open = projects.filter((p) => !PROJECT_PHASES.inactive.includes(p.status));
      const draw = () => {
        clear(box);
        if (!open.length) { box.append(h('p', { class: 'notice' }, 'אין תיקים פתוחים. התחל מ"לקוח רוצה להזמין משהו".')); return; }
        box.append(pickList(open, { selected: state.projectId, onPick: (p) => { state.projectId = p.id; state.productId = null; draw(); },
          label: (p) => REF_LABEL.projects(p), sub: (p) => p.productType || '', badge: (p) => statusBadge('projects', p.status) }));
        if (state.projectId) {
          const mine = products.filter((x) => x.projectId === state.projectId);
          box.append(h('h3', { class: 'mt' }, 'המוצר'), mine.length
            ? pickList(mine, { selected: state.productId, onPick: (x) => { state.productId = x.id; draw(); }, label: (x) => x.nameHe || x.nameEn, sub: (x) => [x.qty && `${x.qty.toLocaleString('he-IL')}`, x.colors].filter(Boolean).join(' · ') })
            : h('p', { class: 'notice' }, 'לתיק הזה אין מוצרים. הוסף מוצר בדף התיק.'));
        }
      };
      draw();
      return { node: box, collect() { if (!state.productId) throw new Error('בחר תיק ומוצר'); } };
    },
  };
}

function supplierPickStep(suppliers, title = 'מאיזה ספק?') {
  const NEW_FIELDS = [
    { name: 'nameEn', label: 'שם החברה (אנגלית)', required: true, dir: 'ltr' },
    { name: 'kind', label: 'סוג', type: 'select', options: SUPPLIER_KINDS },
    { name: 'wechat', label: 'WeChat', dir: 'ltr' },
    { name: 'phone', label: 'טלפון', type: 'tel', dir: 'ltr' },
    { name: 'city', label: 'עיר' },
    { name: 'alibabaUrl', label: 'קישור ל-Alibaba', dir: 'ltr' },
  ];
  return {
    title,
    hint: 'חפש ספק קיים, או לחץ "ספק חדש".',
    render(state) {
      const box = h('div', {});
      let fieldsEl = null;
      const search = h('input', { type: 'search', class: 'start-input', placeholder: 'שם הספק, WeChat…', autocomplete: 'off' });
      const results = h('div', {});
      const drawResults = () => {
        const t = search.value.trim().toLowerCase();
        const found = (t ? suppliers.filter((s) => [s.nameEn, s.nameZh, s.wechat, s.number, s.categories].some((v) => v && String(v).toLowerCase().includes(t))) : suppliers).slice(0, 8);
        clear(results).append(found.length ? pickList(found, { selected: state.supplierId, onPick: (s) => { state.supplierId = s.id; state.supplier = null; draw(); }, label: (s) => REF_LABEL.suppliers(s), sub: (s) => [s.number, s.city, s.categories].filter(Boolean).join(' · '), badge: (s) => statusBadge('suppliers', s.status) }) : null,
          h('button', { class: 'btn btn-soft mt', type: 'button', onclick: () => { state.supplier = { nameEn: search.value.trim(), kind: 'manufacturer' }; state.supplierId = null; draw(); } }, icon('plus', 16), 'ספק חדש'));
      };
      search.addEventListener('input', drawResults);
      const draw = () => {
        clear(box); fieldsEl = null;
        if (state.supplierId) {
          const s = suppliers.find((x) => x.id === state.supplierId);
          box.append(h('div', { class: 'picked' }, icon('check', 18), h('strong', {}, `ספק קיים: ${REF_LABEL.suppliers(s)}`),
            h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { state.supplierId = null; draw(); } }, 'החלפה')));
        } else if (state.supplier) {
          fieldsEl = formFields(NEW_FIELDS, state.supplier);
          box.append(fieldsEl, h('button', { class: 'btn btn-ghost btn-sm mt', type: 'button', onclick: () => { state.supplier = null; draw(); } }, 'חזרה לחיפוש'));
        } else { box.append(search, results); drawResults(); }
      };
      draw();
      return {
        node: box,
        collect() {
          if (state.supplierId) return;
          if (!fieldsEl) throw new Error('בחר ספק מהרשימה, או לחץ "ספק חדש".');
          state.supplier = readForm(fieldsEl);
          if (!state.supplier.nameEn) throw new Error('חסר שם לספק');
        },
      };
    },
  };
}

async function supplierQuoteFlow(ctx) {
  const { store } = ctx;
  const [projects, products, suppliers] = await Promise.all([store.list('projects'), store.list('products'), store.list('suppliers')]);
  runWizard(ctx, {
    title: 'הצעת מחיר מספק',
    steps: [projectProductStep(projects, products), supplierPickStep(suppliers), {
      title: 'מה הספק הציע?',
      hint: 'המחיר ליחידה חובה. את השאר מה שיש.',
      render(state) {
        const f = formFields([
          { name: 'unitPrice', label: 'מחיר ליחידה', required: true, dir: 'ltr', inputmode: 'decimal', placeholder: '0.35' },
          { name: 'currency', label: 'מטבע', type: 'select', options: curOpts },
          { name: 'qty', label: 'לכמות של', type: 'number', dir: 'ltr' },
          { name: 'moq', label: 'מינימום הזמנה (MOQ)', type: 'number', dir: 'ltr' },
          { name: 'leadTimeDays', label: 'זמן ייצור (ימים)', type: 'number', dir: 'ltr' },
          { name: 'sampleCost', label: 'עלות דוגמית', dir: 'ltr', inputmode: 'decimal' },
          { name: 'validUntil', label: 'בתוקף עד', type: 'date' },
          { name: 'depositPercent', label: 'מקדמה שהספק דורש (%)', type: 'number', dir: 'ltr', placeholder: '30' },
          { name: 'paymentTerms', label: 'תנאי תשלום', placeholder: '30% מקדמה, 70% לפני משלוח' },
          { name: 'notes', label: 'הערות', type: 'textarea', full: true, rows: 2 },
        ], { currency: 'USD', qty: products.find((p) => p.id === state.productId)?.qty || '', ...(state.q || {}) });
        return {
          node: f,
          collect() {
            state.q = readForm(f);
            const num = (v) => (v ? Number(String(v).replace(/[,\s]/g, '')) : null);
            let unitPrice4; let sampleCostMinor = null;
            try { unitPrice4 = parsePrice4(state.q.unitPrice); } catch { throw new Error('מחיר ליחידה לא תקין. כתוב למשל 0.35'); }
            if (unitPrice4 === null || unitPrice4 === undefined) throw new Error('חסר מחיר ליחידה');
            if (state.q.sampleCost) { try { sampleCostMinor = parseMinor(state.q.sampleCost, state.q.currency); } catch { throw new Error('עלות דוגמית לא תקינה'); } }
            const dep = state.q.depositPercent === '' || state.q.depositPercent === undefined ? null : Number(state.q.depositPercent);
            if (dep !== null && !(dep >= 0 && dep <= 100)) throw new Error('מקדמה צריכה להיות בין 0 ל-100 אחוז');
            for (const k of ['qty', 'moq', 'leadTimeDays']) if (state.q[k] && !Number.isInteger(num(state.q[k]))) throw new Error('כמות, MOQ וזמן ייצור צריכים להיות מספרים שלמים');
            state.quote = { unitPrice4, currency: state.q.currency, qty: num(state.q.qty), moq: num(state.q.moq), leadTimeDays: num(state.q.leadTimeDays), sampleCostMinor, depositPercent: dep, validUntil: state.q.validUntil || null, paymentTerms: state.q.paymentTerms, notes: state.q.notes };
          },
        };
      },
    }, {
      title: 'מה הלאה?',
      render(state) {
        const cb = h('input', { type: 'checkbox', checked: state.askMore ?? true });
        const cb2 = h('input', { type: 'checkbox', checked: state.sendCustomer ?? false });
        return {
          node: h('div', {},
            h('div', { class: 'task-row' }, h('label', { class: 'field-check' }, cb, h('span', {}, 'לבקש הצעות מעוד ספקים להשוואה (מחר)'))),
            h('div', { class: 'task-row' }, h('label', { class: 'field-check' }, cb2, h('span', {}, 'להכין הצעת מחיר ללקוח (מחרתיים)'))),
            h('p', { class: 'muted small' }, 'אחרי השמירה תראה את ההשוואה בין כל ההצעות למוצר, ושם תבחר את ההצעה הזוכה.')),
          collect() { state.askMore = cb.checked; state.sendCustomer = cb2.checked; },
        };
      },
    }, {
      title: 'בדיקה אחרונה לפני שמירה',
      render(state) {
        const p = products.find((x) => x.id === state.productId);
        const s = state.supplierId ? REF_LABEL.suppliers(suppliers.find((x) => x.id === state.supplierId)) : `ספק חדש: ${state.supplier?.nameEn}`;
        return { node: h('dl', { class: 'summary-list' },
          h('dt', {}, 'מוצר'), h('dd', {}, p?.nameHe || '—'), h('dt', {}, 'ספק'), h('dd', {}, s),
          h('dt', {}, 'מחיר'), h('dd', { dir: 'ltr' }, formatPrice4(state.quote.unitPrice4, state.quote.currency)),
          state.quote.moq ? [h('dt', {}, 'MOQ'), h('dd', {}, String(state.quote.moq))] : null) };
      },
    }],
    onSave: async (state) => {
      const r = await saveSupplierQuoteFlow(store, {
        supplierId: state.supplierId, supplier: state.supplier || {}, productId: state.productId, quote: state.quote,
        tasks: [state.askMore && { title: 'לבקש הצעות מעוד ספקים להשוואה', dueAt: addDays(1) }, state.sendCustomer && { title: 'להכין הצעת מחיר ללקוח', dueAt: addDays(2) }].filter(Boolean),
      });
      return {
        lines: [`הצעה מ-${REF_LABEL.suppliers(r.supplier)} על ${r.product.nameHe}: ${formatPrice4(r.quote.unitPrice4, r.quote.currency)} ליחידה`,
          r.supplierCreated ? 'ספק חדש נשמר' : null, r.linked ? 'הספק שויך לתיק' : null, r.tasks ? `${r.tasks} משימות` : null].filter(Boolean),
        links: [[`#/products/${r.product.id}`, 'להשוואת ההצעות'], r.product.projectId ? [`#/projects/${r.product.projectId}`, 'לתיק'] : null].filter(Boolean),
        next: ['בדף המוצר, "השוואת הצעות ספקים": לבחור את ההצעה הזוכה.', 'אחר כך בתיק: "+ הצעה ללקוח".'],
      };
    },
  });
}

async function supplierFlow(ctx) {
  const { store } = ctx;
  const projects = await store.list('projects');
  const open = projects.filter((p) => !PROJECT_PHASES.inactive.includes(p.status));
  runWizard(ctx, {
    title: 'ספק חדש',
    state: { supplier: { kind: 'manufacturer' } },
    steps: [supplierPickStep([], 'פרטי הספק'), {
      title: 'לאיזה תיק הוא שייך?',
      hint: 'לא חובה. אם הוא עובד על תיק מסוים, בחר אותו.',
      skip: () => !open.length,
      render(state) {
        const box = h('div', {});
        const draw = () => clear(box).append(pickList([{ id: '' }, ...open], { selected: state.projectId ?? '', onPick: (p) => { state.projectId = p.id; draw(); },
          label: (p) => (p.id ? REF_LABEL.projects(p) : 'בלי תיק כרגע'), badge: (p) => (p.id ? statusBadge('projects', p.status) : null) }));
        draw();
        return { node: box };
      },
    }],
    onSave: async (state) => {
      const s = await saveSupplierOnly(store, { supplier: state.supplier, projectId: state.projectId || null });
      return {
        lines: [`ספק חדש: ${REF_LABEL.suppliers(s)} (${s.number})`, state.projectId ? 'שויך לתיק' : null].filter(Boolean),
        links: [[`#/suppliers/${s.id}`, 'לכרטיס הספק']],
        next: ['כשהוא שולח מחיר: "מה עושים היום?" ← "קיבלתי הצעת מחיר מספק".'],
      };
    },
  });
}

async function updateFlow(ctx) {
  const { store } = ctx;
  const [projects, customers] = await Promise.all([store.list('projects'), store.list('customers')]);
  const cById = new Map(customers.map((c) => [c.id, c]));
  const open = projects.filter((p) => !PROJECT_PHASES.inactive.includes(p.status)).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  runWizard(ctx, {
    title: 'עדכון על תיק',
    steps: [{
      title: 'על איזה תיק?',
      render(state) {
        const box = h('div', {});
        const search = h('input', { type: 'search', class: 'start-input', placeholder: 'שם תיק או לקוח', autocomplete: 'off' });
        const list = h('div', {});
        const draw = () => {
          const t = search.value.trim().toLowerCase();
          const found = open.filter((p) => !t || [p.name, p.number, cById.get(p.customerId)?.name].some((v) => v && v.toLowerCase().includes(t))).slice(0, 10);
          clear(list).append(found.length ? pickList(found, { selected: state.projectId, onPick: (p) => { state.projectId = p.id; draw(); }, label: (p) => REF_LABEL.projects(p), sub: (p) => cById.get(p.customerId)?.name || '', badge: (p) => statusBadge('projects', p.status) }) : h('p', { class: 'muted' }, 'אין תיקים פתוחים מתאימים.'));
        };
        search.addEventListener('input', draw);
        draw();
        box.append(search, list);
        return { node: box, collect() { if (!state.projectId) throw new Error('בחר תיק'); } };
      },
    }, {
      title: 'מה קרה?',
      hint: 'בחר את השלב החדש של התיק, וכתוב בקצרה מה קרה.',
      render(state) {
        const p = projects.find((x) => x.id === state.projectId);
        const f = formFields([
          { name: 'status', label: 'התיק עכשיו בשלב', type: 'select', options: STATUSES.projects },
          { name: 'partyType', label: 'מי עדכן?', type: 'select', options: [{ key: 'customer', label: 'הלקוח' }, { key: 'supplier', label: 'הספק' }] },
          { name: 'note', label: 'מה קרה', type: 'textarea', full: true, rows: 3 },
          { name: 'channel', label: 'דרך', type: 'select', options: COMM_CHANNELS },
          { name: 'taskTitle', label: 'מה עושים עכשיו? (משימה, לא חובה)' },
          { name: 'taskDue', label: 'עד מתי', type: 'date' },
        ], { status: p?.status, partyType: 'customer', channel: 'phone', taskDue: addDays(1), ...(state.u || {}) });
        return { node: f, collect() { state.u = readForm(f); if (state.u.status === p.status && !state.u.note && !state.u.taskTitle) throw new Error('לא השתנה כלום. שנה שלב, כתוב מה קרה או הוסף משימה.'); } };
      },
    }],
    onSave: async (state) => {
      const r = await saveProjectUpdate(store, { projectId: state.projectId, status: state.u.status, note: state.u.note, channel: state.u.channel, partyType: state.u.partyType, task: state.u.taskTitle ? { title: state.u.taskTitle, dueAt: state.u.taskDue } : null });
      return {
        lines: [r.statusChanged ? `התיק עבר לשלב: ${STATUSES.projects.find((s) => s.key === r.project.status)?.label}` : null, r.comm ? 'העדכון נרשם ביומן התקשורת' : null, r.task ? `משימה: ${r.task.title}` : null].filter(Boolean),
        links: [[`#/projects/${r.project.id}`, 'לתיק']],
      };
    },
  });
}
