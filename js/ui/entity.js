/**
 * מנוע מסכים גנרי לישויות: רשימה (חיפוש, סינון, תצוגות, ארכיון), טופס (יצירה/עריכה) וכרטיס (פרטים, סטטוס, ציר זמן).
 * כל מודול מגדיר רק את השדות, העמודות והחלקים הייחודיים לו.
 */
import { h, icon, fmtDate, fmtDateTime, relativeDays } from './dom.js';
import { statusBadge, emptyState, pageHeader, formFields, readForm, toast, modal, confirmDialog, setContent } from './components.js';
import { STATUSES, statusOf } from '../data/schema.js';
import { parseMinor, parsePrice4, parseRate6, scaledToString, formatMinor, formatPrice4 } from '../core/money.js';
import { localToday } from '../core/rules.js';
import { exportMenu } from './download.js';

export const REF_LABEL = {
  customers: (r) => r.name + (r.businessName ? ` · ${r.businessName}` : ''),
  suppliers: (r) => r.nameEn || r.nameZh || r.number,
  projects: (r) => `${r.number} · ${r.name}`,
  products: (r) => r.nameHe || r.nameEn || '—',
  contacts: (r) => r.name,
  tasks: (r) => r.title,
  customer_requests: (r) => r.title,
  supplier_quotes: (r) => r.reference || `הצעת ספק ${r.receivedAt || ''}`.trim(),
  customer_quotes: (r) => `${r.number}${r.title ? ` · ${r.title}` : ''}`,
  orders: (r) => r.number,
  shipments: (r) => `${r.number}${r.trackingNumber ? ` · ${r.trackingNumber}` : ''}`,
  documents: (r) => r.title,
  communications: (r) => (r.content || '').slice(0, 60),
  whatsapp_chats: (r) => r.title,
  financial_transactions: (r) => r.description || (r.kind === 'income' ? 'הכנסה' : 'הוצאה'),
};
export const ROUTE_OF = {
  customers: 'customers', suppliers: 'suppliers', projects: 'projects', products: 'products',
  tasks: 'tasks', customer_requests: 'requests', supplier_quotes: 'supplier-quotes', customer_quotes: 'quotes',
  orders: 'orders', financial_transactions: 'transactions', shipments: 'shipments', documents: 'documents', communications: 'comms', whatsapp_chats: 'whatsapp',
};

/** טוען רשומות מקושרות (כולל ארכיון, כדי שתוויות לא ייעלמו) */
export async function loadRefs(store, collections) {
  const out = {};
  for (const c of new Set(collections)) {
    out[c] = new Map((await store.list(c, { includeArchived: true })).map((r) => [r.id, r]));
  }
  return out;
}

export function refLink(refs, coll, id) {
  const r = id && refs[coll]?.get(id);
  if (!r) return '—';
  return h('a', { class: 'link', href: `#/${ROUTE_OF[coll]}/${r.id}` }, REF_LABEL[coll](r));
}

const optLabel = (list, key) => list?.find((o) => o.key === key)?.label;

export function displayValue(f, r, refs) {
  const v = r[f.name];
  if (v === null || v === undefined || v === '') return '—';
  switch (f.type) {
    case 'ref': return refLink(refs, f.ref, v);
    case 'select': return optLabel(f.optionsFrom ? f.optionsFrom.map[r[f.optionsFrom.field]] : f.options, v) || v;
    case 'price4': return formatPrice4(v, r[f.currencyField] || 'USD');
    case 'rate6': return scaledToString(v, 6).replace(/0+$/, '').replace(/\.$/, '');
    case 'status': return statusBadge(f.statusCollection, v);
    case 'checkbox': return v ? 'כן' : 'לא';
    case 'date': return fmtDate(v);
    case 'datetime-local': return fmtDateTime(v);
    case 'money': return formatMinor(v, r[f.currencyField] || 'ILS');
    case 'number': return Number(v).toLocaleString('he-IL');
    default: return String(v);
  }
}

/** ממיר ערכי טופס (טקסט) לסוגים הנכונים לפי הגדרת השדות */
function coerce(fields, raw) {
  const data = { ...raw };
  const errors = [];
  for (const f of fields) {
    const v = raw[f.name];
    if (f.type === 'number') {
      if (v === '' || v === undefined) data[f.name] = null;
      else if (!/^\d+$/.test(String(v).replace(/,/g, ''))) errors.push(`${f.label}: יש להזין מספר שלם`);
      else data[f.name] = Number(String(v).replace(/,/g, ''));
    } else if (f.type === 'money') {
      try { data[f.name] = v === '' ? null : parseMinor(v, raw[f.currencyField] || 'ILS'); }
      catch { errors.push(`${f.label}: סכום לא תקין`); }
    } else if (f.type === 'price4' || f.type === 'rate6') {
      try { data[f.name] = v === '' || v === undefined ? null : (f.type === 'price4' ? parsePrice4(v) : parseRate6(v)); }
      catch { errors.push(`${f.label}: מספר לא תקין`); }
    } else if (f.type === 'ref' && v === '') data[f.name] = null;
    if (f.showIf && !f.showIf(raw)) { data[f.name] = null; continue; }
    if (f.required && (data[f.name] === '' || data[f.name] === null || data[f.name] === undefined)) errors.push(`יש למלא: ${f.label}`);
  }
  return { data, errors };
}

function describeActivity(a, cfg) {
  const labels = Object.fromEntries(cfg.fields.map((f) => [f.name, f.label]));
  if (a.action === 'create') return `נוצר${a.summary ? ` (${a.summary})` : ''}`;
  if (a.action === 'archive') return `הועבר לארכיון${a.summary ? ` — ${a.summary}` : ''}`;
  if (a.action === 'restore') return 'שוחזר מהארכיון';
  return Object.entries(a.changes || {}).map(([k, { from, to }]) => {
    if (k === 'status' && cfg.statusCollection) return `סטטוס: ${statusOf(cfg.statusCollection, from).label} ← ${statusOf(cfg.statusCollection, to).label}`;
    return `${labels[k] || cfg.extraLabels?.[k] || k} עודכן`;
  }).join(' · ');
}

export function timelineOf(log, cfg) {
  if (!log.length) return h('p', { class: 'muted' }, 'אין פעילות.');
  return h('ol', { class: 'timeline' }, log.map((a) => h('li', {},
    h('time', { datetime: a.at }, fmtDateTime(a.at)), h('div', {}, describeActivity(a, cfg)))));
}

/** רשימה מקוצרת לשימוש בתוך כרטיסים אחרים */
export function miniList(rows, { route, label, sub, badge, empty = 'אין רשומות.' }) {
  if (!rows.length) return h('p', { class: 'muted' }, empty);
  return h('ul', { class: 'mini-list' }, rows.map((r) => h('li', {},
    h('a', { href: `#/${route}/${r.id}` },
      h('span', { class: 'mini-main' }, label(r), sub ? h('small', { class: 'muted' }, sub(r)) : null),
      badge ? badge(r) : null))));
}

export function makeEntity(cfg) {
  const refColls = [...new Set([...(cfg.fields.filter((f) => f.type === 'ref').map((f) => f.ref)), ...(cfg.extraRefs || [])])];

  /** שורות לייצוא: מספר, שם, וכל השדות כטקסט קריא */
  function exportRows(rows, refs) {
    const fs = cfg.fields.filter((f) => !f.hidden);
    const head = ['מספר', cfg.singular, ...fs.map((f) => f.label), 'נוצר', 'עודכן'];
    const val = (f, r) => {
      const v = r[f.name];
      if (v === null || v === undefined || v === '') return '';
      if (f.type === 'number') return v;
      if (f.type === 'money') return Number((v / 100).toFixed(2));
      if (f.type === 'price4') return Number((v / 10000).toFixed(4));
      const d = displayValue(f, r, refs);
      return d instanceof Node ? d.textContent : d;
    };
    return [head, ...rows.map((r) => [r.number || '', cfg.mainLabel(r), ...fs.map((f) => val(f, r)), (r.createdAt || '').slice(0, 10), (r.updatedAt || '').slice(0, 10)])];
  }

  /* ---------- רשימה ---------- */
  async function renderList(ctx, query = {}) {
    const { store, view } = ctx;
    const refFilterKeys = cfg.fields.filter((f) => f.type === 'ref').map((f) => f.name);
    const state = {
      q: query.q || '', status: query.status || '', archived: query.archived === '1',
      view: query.view || cfg.defaultView || '', sort: query.sort || cfg.defaultSort || 'updated',
      refFilters: Object.fromEntries(refFilterKeys.filter((k) => query[k]).map((k) => [k, query[k]])),
      from: query.from || '', to: query.to || '', currency: query.currency || '', min: query.min || '', max: query.max || '',
    };
    const dateField = cfg.dateField || 'createdAt';
    const dateLabel = cfg.dateLabel || 'תאריך יצירה';
    const hasCurrency = cfg.fields.some((f) => f.name === 'currency');
    let currentRows = [];
    const refs = await loadRefs(store, refColls);
    const listEl = h('div', { class: 'list elist' });
    const countEl = h('span', { class: 'muted' });
    const today = localToday();
    const sorters = {
      updated: (a, b) => (a.updatedAt < b.updatedAt ? 1 : -1),
      created: (a, b) => (a.createdAt < b.createdAt ? 1 : -1),
      ...(cfg.sorters || {}),
    };

    async function refresh() {
      let rows = await store.search(cfg.collection, state.q, state.archived ? { archivedOnly: true } : {});
      if (state.status) rows = rows.filter((r) => r.status === state.status);
      for (const [k, v] of Object.entries(state.refFilters)) rows = rows.filter((r) => r[k] === v);
      if (state.from) rows = rows.filter((r) => (r[dateField] || '').slice(0, 10) >= state.from);
      if (state.to) rows = rows.filter((r) => (r[dateField] || '').slice(0, 10) <= state.to);
      if (state.currency) rows = rows.filter((r) => r.currency === state.currency);
      if (cfg.amountField && (state.min || state.max)) {
        const mn = state.min ? Math.round(Number(state.min) * 100) : -Infinity;
        const mx = state.max ? Math.round(Number(state.max) * 100) : Infinity;
        rows = rows.filter((r) => (r[cfg.amountField] ?? 0) >= mn && (r[cfg.amountField] ?? 0) <= mx);
      }
      const v = cfg.views?.find((x) => x.key === state.view);
      if (v) rows = rows.filter((r) => v.test(r, today));
      rows.sort(sorters[state.sort] || sorters.updated);
      currentRows = rows;
      countEl.textContent = `${rows.length} ${cfg.countLabel || cfg.title}`;
      const qs = new URLSearchParams();
      if (state.q) qs.set('q', state.q);
      if (state.status) qs.set('status', state.status);
      if (state.archived) qs.set('archived', '1');
      if (state.view && state.view !== cfg.defaultView) qs.set('view', state.view);
      if (state.sort !== (cfg.defaultSort || 'updated')) qs.set('sort', state.sort);
      for (const [k, val] of Object.entries(state.refFilters)) qs.set(k, val);
      history.replaceState(null, '', `#/${cfg.route}${qs.toString() ? '?' + qs : ''}`);

      const cols = cfg.columns;
      listEl.style.setProperty('--cols', `${cfg.rowLead ? '40px ' : ''}minmax(0,2.2fr) ${cols.map((c) => c.width || 'minmax(0,1fr)').join(' ')}${cfg.statusCollection ? ' minmax(0,1.1fr)' : ''}`);
      const filtered = state.q || state.status || state.view !== (cfg.defaultView || '') || Object.keys(state.refFilters).length || state.from || state.to || state.currency || state.min || state.max;
      setContent(listEl, rows.length ? [
        h('div', { class: 'erow row-head', 'aria-hidden': 'true' },
          cfg.rowLead ? h('span') : null, h('span', {}, cfg.singular),
          cols.map((c) => h('span', { class: c.mobile === false ? 'hide-sm' : '' }, c.label)),
          cfg.statusCollection ? h('span', {}, 'סטטוס') : null),
        ...rows.map((r) => {
          const href = `#/${cfg.route}/${r.id}`;
          return h('div', { class: `erow ${r.archivedAt ? 'is-archived' : ''}`, dataset: { href } },
            cfg.rowLead ? h('span', { class: 'cell-lead' }, cfg.rowLead(r, ctx, refresh)) : null,
            h('a', { class: 'cell-main', href },
              h('strong', {}, cfg.mainLabel(r)),
              h('small', { class: 'muted' }, cfg.mainSub ? cfg.mainSub(r, refs) : (r.number || '')),
              r.isDemo ? h('span', { class: 'badge badge-muted' }, 'הדגמה') : null),
            cols.map((c) => h('span', { class: `cell ${c.mobile === false ? 'hide-sm' : ''} ${c.cls || ''}`, dir: c.dir || null }, c.value(r, refs, today) ?? '—')),
            cfg.statusCollection ? h('span', { class: 'cell cell-status' }, statusBadge(cfg.statusCollection, r.status)) : null);
        }),
      ] : emptyState(
        filtered ? 'לא נמצאו תוצאות' : state.archived ? 'אין פריטים בארכיון' : cfg.emptyTitle || `עדיין אין ${cfg.title}`,
        filtered ? 'נסה לשנות את החיפוש או הסינון.' : null,
        !filtered && !state.archived ? h('a', { class: 'btn btn-primary', href: newHref() }, icon('plus', 18), cfg.newLabel) : null));
    }

    const newHref = () => {
      const qs = new URLSearchParams(state.refFilters).toString();
      return `#/${cfg.route}/new${qs ? '?' + qs : ''}`;
    };

    // לחיצה על כל השורה (לא רק על הטקסט)
    listEl.addEventListener('click', (e) => {
      if (e.target.closest('a,button,input,label,select')) return;
      const row = e.target.closest('.erow[data-href]');
      if (row) location.hash = row.dataset.href;
    });

    const search = h('input', { type: 'search', placeholder: cfg.searchPlaceholder || 'חיפוש…', value: state.q, 'aria-label': `חיפוש ${cfg.title}` });
    search.addEventListener('input', () => { state.q = search.value; refresh(); });

    const controls = [h('div', { class: 'search-box' }, icon('search', 18), search)];
    if (cfg.statusCollection) {
      const sel = h('select', { 'aria-label': 'סינון לפי סטטוס' }, h('option', { value: '' }, 'כל הסטטוסים'),
        STATUSES[cfg.statusCollection].map((s) => h('option', { value: s.key, selected: state.status === s.key || null }, s.label)));
      sel.addEventListener('change', () => { state.status = sel.value; refresh(); });
      controls.push(sel);
    }
    if (cfg.sortOptions) {
      const sel = h('select', { 'aria-label': 'מיון' }, cfg.sortOptions.map(([k, l]) => h('option', { value: k, selected: state.sort === k || null }, `מיון: ${l}`)));
      sel.addEventListener('change', () => { state.sort = sel.value; refresh(); });
      controls.push(sel);
    }
    const archivedBtn = h('button', { class: `chip ${state.archived ? 'on' : ''}`, type: 'button', 'aria-pressed': String(state.archived) }, icon('archive', 16), 'ארכיון');
    archivedBtn.addEventListener('click', () => {
      state.archived = !state.archived;
      archivedBtn.classList.toggle('on', state.archived);
      archivedBtn.setAttribute('aria-pressed', String(state.archived));
      refresh();
    });
    controls.push(archivedBtn);
    controls.push(h('button', { class: 'chip', type: 'button', onclick: () => exportMenu(`ייצוא ${cfg.title} (${currentRows.length})`, cfg.route, async () => [{ name: cfg.title, rows: exportRows(currentRows, refs) }]) }, 'ייצוא'));

    const adv = [];
    const dIn = (key, label) => { const el = h('input', { type: 'date', value: state[key], 'aria-label': label }); el.addEventListener('change', () => { state[key] = el.value; refresh(); }); return h('label', {}, label, el); };
    adv.push(dIn('from', `${dateLabel} מ־`), dIn('to', 'עד'));
    if (hasCurrency) {
      const sel = h('select', { 'aria-label': 'מטבע' }, h('option', { value: '' }, 'כל המטבעות'), ['ILS', 'USD', 'CNY', 'EUR'].map((c) => h('option', { value: c, selected: state.currency === c || null }, c)));
      sel.addEventListener('change', () => { state.currency = sel.value; refresh(); });
      adv.push(h('label', {}, 'מטבע', sel));
    }
    if (cfg.amountField) {
      for (const [key, label] of [['min', 'סכום מ־'], ['max', 'עד']]) {
        const el = h('input', { type: 'text', inputmode: 'decimal', dir: 'ltr', value: state[key], 'aria-label': label, style: 'width:100px' });
        el.addEventListener('input', () => { state[key] = el.value.replace(/[^\d.]/g, ''); refresh(); });
        adv.push(h('label', {}, label, el));
      }
    }
    const advEl = h('details', { class: 'more-filters', open: state.from || state.to || state.currency || state.min || state.max ? true : null },
      h('summary', {}, 'סינון מתקדם'), h('div', { class: 'filters' }, adv));

    const viewChips = cfg.views ? h('div', { class: 'chips scroll-x', role: 'tablist' }, cfg.views.map((v) => {
      const b = h('button', { class: `chip ${state.view === v.key ? 'on' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(state.view === v.key) }, v.label);
      b.addEventListener('click', () => {
        state.view = v.key;
        viewChips.querySelectorAll('.chip').forEach((c) => { c.classList.toggle('on', c === b); c.setAttribute('aria-selected', String(c === b)); });
        refresh();
      });
      return b;
    })) : null;

    const refChips = Object.entries(state.refFilters).map(([k, v]) => {
      const f = cfg.fields.find((x) => x.name === k);
      const rec = refs[f.ref]?.get(v);
      return h('span', { class: 'chip on filter-chip' }, `${f.label}: ${rec ? REF_LABEL[f.ref](rec) : '—'}`,
        h('button', { class: 'chip-x', type: 'button', 'aria-label': 'הסרת סינון', onclick: () => { delete state.refFilters[k]; renderList(ctx, { ...query, [k]: '' }); } }, icon('x', 14)));
    });

    setContent(view,
      pageHeader(cfg.title, { subtitle: countEl, actions: [...(cfg.headerLinks || []).map(([href, l]) => h('a', { class: 'btn btn-ghost', href }, l)), h('a', { class: 'btn btn-primary hide-mobile', href: newHref() }, icon('plus', 18), cfg.newLabel)] }),
      cfg.intro ? h('p', { class: 'muted small intro' }, cfg.intro) : null,
      h('div', { class: 'toolbar' }, controls),
      viewChips,
      advEl,
      refChips.length ? h('div', { class: 'chips' }, refChips) : null,
      listEl);
    await refresh();
  }

  /* ---------- טופס ---------- */
  async function renderForm(ctx, id = null, query = {}) {
    const { store, view, router } = ctx;
    const existing = id ? await store.get(cfg.collection, id) : null;
    if (id && !existing) return notFound(view);
    const refs = await loadRefs(store, refColls);
    const values = existing ? { ...existing } : { ...(cfg.defaults ? cfg.defaults(query) : {}) };
    if (!existing) for (const f of cfg.fields) if (f.type === 'ref' && query[f.name]) values[f.name] = query[f.name];

    // ערכי כסף מוצגים כטקסט עשרוני
    for (const f of cfg.fields) {
      if (!Number.isInteger(values[f.name])) continue;
      if (f.type === 'money') values[f.name] = scaledToString(values[f.name], 2);
      if (f.type === 'price4') values[f.name] = scaledToString(values[f.name], 4).replace(/0{1,2}$/, '');
      if (f.type === 'rate6') values[f.name] = scaledToString(values[f.name], 6).replace(/0+$/, '').replace(/\.$/, '');
    }

    const formDefs = cfg.fields.filter((f) => !f.hidden).map((f) => {
      if (f.type === 'ref') {
        const opts = [...refs[f.ref].values()]
          .filter((r) => (!r.archivedAt || r.id === values[f.name]) && (!f.refFilter || f.refFilter(r, values)))
          .map((r) => ({ key: r.id, label: REF_LABEL[f.ref](r) }))
          .sort((a, b) => a.label.localeCompare(b.label, 'he'));
        return { ...f, type: 'select', options: opts, allowEmpty: true };
      }
      if (f.type === 'status') return { ...f, type: 'select', options: STATUSES[f.statusCollection] };
      if (['money', 'price4', 'rate6'].includes(f.type)) return { ...f, type: 'text', inputmode: 'decimal', dir: 'ltr' };
      if (f.optionsFrom) return { ...f, options: f.optionsFrom.map[values[f.optionsFrom.field]] || [] };
      return f;
    });

    const errorsEl = h('div', { class: 'form-errors', role: 'alert' });
    const back = existing ? `#/${cfg.route}/${id}` : (query.back ? decodeURIComponent(query.back) : `#/${cfg.route}`);
    const form = h('form', { class: 'card form', novalidate: true },
      formFields(formDefs, values),
      errorsEl,
      h('div', { class: 'form-actions' },
        h('button', { class: 'btn btn-primary', type: 'submit' }, existing ? 'שמירת שינויים' : cfg.createLabel || 'יצירה'),
        h('a', { class: 'btn btn-ghost', href: back }, 'ביטול')));

    wireDynamic(form, cfg.fields);

    let saving = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (saving) return;
      const { data: coerced, errors } = coerce(cfg.fields.filter((f) => !f.hidden), readForm(form));
      let data = coerced;
      errors.push(...(cfg.validate ? cfg.validate(data) : []));
      setContent(errorsEl, errors.map((x) => h('div', {}, x)));
      if (errors.length) return;
      if (cfg.dupCheck) {
        const dups = await store.findDuplicates(cfg.collection, data, id);
        if (dups.length && !(await confirmDuplicate(dups, cfg))) return;
      }
      saving = true;
      try {
        if (cfg.beforeSave) data = await cfg.beforeSave(data, ctx, existing);
        const rec = existing ? await store.update(cfg.collection, id, data) : await store.create(cfg.collection, data);
        if (!existing && cfg.afterCreate) await cfg.afterCreate(rec, ctx);
        toast(existing ? 'השינויים נשמרו' : `${cfg.singular} נוצר/ה${rec.number ? ` (${rec.number})` : ''}`);
        router.go(query.return && !existing ? decodeURIComponent(query.return) : `#/${cfg.route}/${rec.id}`);
      } catch (err) {
        setContent(errorsEl, h('div', {}, `השמירה נכשלה: ${err.message}`));
      } finally { saving = false; }
    });

    setContent(view, pageHeader(existing ? `עריכה · ${cfg.mainLabel(existing)}` : cfg.newLabel, { back }), form);
    form.querySelector('input:not([type=checkbox]),select,textarea')?.focus();
  }

  /* ---------- כרטיס ---------- */
  async function renderCard(ctx, id) {
    const { store, view } = ctx;
    const r = await store.get(cfg.collection, id);
    if (!r) return notFound(view);
    const refs = await loadRefs(store, refColls);
    const rerender = () => renderCard(ctx, id);

    let statusSel = null;
    if (cfg.statusCollection) {
      statusSel = h('select', { class: 'status-select', 'aria-label': 'שינוי סטטוס', disabled: r.archivedAt ? true : null },
        (cfg.statusesFor ? cfg.statusesFor(r) : STATUSES[cfg.statusCollection]).map((s) => h('option', { value: s.key, selected: r.status === s.key || null }, s.label)));
      statusSel.addEventListener('change', async () => {
        try {
          const patch = { status: statusSel.value, ...(cfg.onStatusPatch ? cfg.onStatusPatch(statusSel.value, r) : {}) };
          const updated = await store.update(cfg.collection, id, patch);
          toast(`הסטטוס עודכן ל"${statusOf(cfg.statusCollection, statusSel.value).label}"`);
          if (cfg.afterStatus) await cfg.afterStatus(updated, ctx);
          rerender();
        } catch (err) {
          statusSel.value = r.status;
          toast(err.message, 'danger');
        }
      });
    }

    const archiveBtn = r.archivedAt
      ? h('button', { class: 'btn btn-ghost', onclick: async () => { await store.restore(cfg.collection, id); toast('שוחזר מהארכיון'); rerender(); } }, 'שחזור מהארכיון')
      : h('button', { class: 'btn btn-ghost', onclick: async () => {
        const ok = await confirmDialog({ title: 'העברה לארכיון', text: `להעביר את "${cfg.mainLabel(r)}" לארכיון? המידע לא יימחק ואפשר לשחזר אותו.`, confirmLabel: 'העברה לארכיון' });
        if (!ok) return;
        await store.archive(cfg.collection, id);
        toast('הועבר לארכיון');
        rerender();
      } }, icon('archive', 18), 'ארכיון');

    const shown = cfg.fields.filter((f) => !f.hidden && f.name !== 'status' && f.type !== 'textarea' && (!f.showIf || f.showIf(r)) && (!cfg.detailFields || cfg.detailFields.includes(f.name)));
    const longText = cfg.fields.filter((f) => f.type === 'textarea' && r[f.name]);

    const sections = cfg.cardSections ? await cfg.cardSections(r, ctx, refs, rerender) : [];
    const log = await store.activity(cfg.collection, id);

    setContent(view,
      pageHeader(cfg.mainLabel(r), {
        back: `#/${cfg.route}`,
        subtitle: h('span', { class: 'subtitle-inner' }, r.number || '', cfg.cardSub ? cfg.cardSub(r, refs) : null,
          cfg.statusCollection ? statusBadge(cfg.statusCollection, r.status) : null,
          r.archivedAt ? h('span', { class: 'badge badge-muted' }, 'בארכיון') : null,
          r.isDemo ? h('span', { class: 'badge badge-muted' }, 'נתוני הדגמה') : null),
        actions: [
          ...(cfg.cardActions && !r.archivedAt ? cfg.cardActions(r, ctx, rerender) : []),
          r.archivedAt ? null : h('a', { class: 'btn btn-ghost', href: `#/${cfg.route}/${id}/edit` }, icon('edit', 18), 'עריכה'),
          archiveBtn,
        ].filter(Boolean),
      }),
      cfg.cardTop ? cfg.cardTop(r, refs) : null,
      h('div', { class: 'grid-2' },
        h('section', { class: 'card' },
          h('div', { class: 'card-head' }, h('h2', {}, 'פרטים'), statusSel ? h('label', { class: 'inline' }, 'סטטוס', statusSel) : null),
          h('dl', { class: 'details' }, shown.map((f) => h('div', { class: 'detail' }, h('dt', {}, f.label), h('dd', { dir: f.dir || null }, displayValue(f, r, refs))))),
          longText.map((f) => h('div', { class: 'detail-long' }, h('h3', {}, f.label), h('p', { class: 'pre' }, r[f.name])))),
        h('div', { class: 'stack-col' }, ...sections.filter((s) => s && s.side), h('section', { class: 'card' }, h('h2', {}, 'ציר זמן'), timelineOf(log, cfg)))),
      ...sections.filter((s) => s && !s.side));
  }

  /** ייצוא כל הרשומות הפעילות (לדוחות) */
  async function exportAll(store, filter = () => true) {
    const refs = await loadRefs(store, refColls);
    return exportRows((await store.list(cfg.collection)).filter(filter), refs);
  }

  return { renderList, renderForm, renderCard, exportAll, cfg };
}

/** שדות תלויים: אפשרויות שמשתנות לפי שדה אחר (optionsFrom), ושדות שמוצגים רק בתנאי (showIf) */
export function wireDynamic(form, fields) {
  const update = () => {
    const vals = readForm(form);
    for (const f of fields) {
      const el = form.querySelector(`#f-${f.name}`);
      if (!el) continue;
      if (f.showIf) el.closest('.field').hidden = !f.showIf(vals);
      if (f.optionsFrom) {
        const opts = f.optionsFrom.map[vals[f.optionsFrom.field]] || [];
        if (el.dataset.src !== vals[f.optionsFrom.field]) {
          const cur = el.value;
          el.replaceChildren(...opts.map((o) => h('option', { value: o.key }, o.label)));
          if (opts.some((o) => o.key === cur)) el.value = cur;
          el.dataset.src = vals[f.optionsFrom.field];
        }
      }
    }
  };
  form.addEventListener('change', update);
  update();
}

/** סימון חלק כ"צד" (מוצג בעמודה השמאלית) */
export const side = (node) => { if (node) node.side = true; return node; };

export function section(title, body, { actions = [], id } = {}) {
  return h('section', { class: 'card', id: id || null },
    h('div', { class: 'card-head' }, h('h2', {}, title), actions.length ? h('div', { class: 'card-actions' }, actions) : null),
    body);
}

/** טופס קצר בתוך מודאל (אנשי קשר, שיוך ספק, משימה מהירה) */
export function modalForm({ title, fields, values = {}, submitLabel = 'שמירה', onSave }) {
  const errorsEl = h('div', { class: 'form-errors', role: 'alert' });
  const form = h('form', { class: 'form', novalidate: true }, formFields(fields, values), errorsEl);
  wireDynamic(form, fields);
  let m;
  const submit = async () => {
    const { data, errors } = coerce(fields, readForm(form));
    setContent(errorsEl, errors.map((x) => h('div', {}, x)));
    if (errors.length) return;
    try { await onSave(data); m.close(); }
    catch (err) { setContent(errorsEl, h('div', {}, err.message)); }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  m = modal({ title, body: form, actions: [{ label: 'ביטול', onClick: (c) => c() }, { label: submitLabel, primary: true, onClick: submit }] });
  return m;
}

function confirmDuplicate(dups, cfg) {
  const labels = Object.fromEntries(cfg.fields.map((f) => [f.name, f.label]));
  return new Promise((resolve) => {
    let done = false;
    const finish = (v, c) => { done = true; resolve(v); c(); };
    modal({
      title: 'ייתכן שהרשומה כבר קיימת',
      body: h('div', {}, h('p', {}, 'נמצאו רשומות קיימות עם פרטים זהים:'),
        h('ul', { class: 'dup-list' }, dups.map((d) => h('li', {},
          h('a', { href: `#/${cfg.route}/${d.record.id}` }, `${cfg.mainLabel(d.record)}${d.record.number ? ` (${d.record.number})` : ''}`),
          ` — ${d.fields.map((f) => labels[f] || f).join(', ')} זהה`)))),
      onClose: () => { if (!done) resolve(false); },
      actions: [
        { label: 'חזרה לטופס', onClick: (c) => finish(false, c) },
        { label: 'לשמור בכל זאת', primary: true, onClick: (c) => finish(true, c) },
      ],
    });
  });
}

function notFound(view) {
  setContent(view, emptyState('הרשומה לא נמצאה', 'ייתכן שהקישור שגוי.', h('a', { class: 'btn btn-ghost', href: '#/' }, 'למסך הבית')));
}

export { relativeDays };
