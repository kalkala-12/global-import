/**
 * משלוחים: פרטי שילוח, קרטונים ו-CBM, עלויות, השוואת הצעות של חברות שילוח, ומחשבון CBM.
 * עלויות משלוח נרשמות כהוצאה שלי רק בלחיצה מפורשת (לרוב הלקוח משלם את השילוח).
 */
import { h, icon, fmtDate, todayIso } from '../ui/dom.js';
import { toast, modal, setContent, pageHeader, confirmDialog } from '../ui/components.js';
import { makeEntity, section, side, refLink, modalForm } from '../ui/entity.js';
import { SHIP_MODES } from '../data/schema.js';
import { CURRENCIES, formatMinor, parseMinor, parseRate6, moneyRecord, scaledToString } from '../core/money.js';
import { cartonCbm4, formatCbm4 } from '../core/cbm.js';
import { shipmentTotals, COST_FIELDS, parseKg3, formatKg3, chargeableKg3, arrivingSoon } from '../core/shipping.js';
import { localToday } from '../core/rules.js';
import { newId } from '../data/store.js';

const CUR = Object.values(CURRENCIES).map((c) => ({ key: c.code, label: c.code }));
const modeLabel = (k) => SHIP_MODES.find((m) => m.key === k)?.label || '—';
const kg = (g) => (g === null || g === undefined ? '' : scaledToString(g, 3).replace(/\.?0+$/, ''));

export const shipments = makeEntity({
  collection: 'shipments',
  route: 'shipments',
  title: 'משלוחים',
  singular: 'משלוח',
  newLabel: 'משלוח חדש',
  createLabel: 'יצירת משלוח',
  searchPlaceholder: 'מספר משלוח, מספר מעקב, נמל…',
  statusCollection: 'shipments',
  headerLinks: [['#/cbm', 'מחשבון CBM']],
  mainLabel: (r) => `${r.number}${r.trackingNumber ? ` · ${r.trackingNumber}` : ''}`,
  mainSub: (r, refs) => [modeLabel(r.mode), refs.projects?.get(r.projectId)?.name].filter(Boolean).join(' · '),
  cardSub: (r, refs) => h('span', {}, ` · ${modeLabel(r.mode)} · `, refLink(refs, 'projects', r.projectId), ' '),
  defaults: () => ({ status: 'planned', mode: 'sea', originCountry: 'סין', destCountry: 'ישראל', destPort: 'אשדוד', currency: 'USD' }),
  views: [
    { key: 'active', label: 'פעילים', test: (s) => !['delivered', 'cancelled'].includes(s.status) },
    { key: 'soon', label: 'מגיעים השבוע', test: (s, today) => arrivingSoon(s, today, 7) },
    { key: 'all', label: 'הכול', test: () => true },
  ],
  defaultView: 'active',
  dateField: 'etaDate', dateLabel: 'הגעה משוערת',
  columns: [
    { label: 'יציאה', value: (r) => fmtDate(r.departureDate), mobile: false },
    { label: 'הגעה משוערת', value: (r, refs, today) => (r.etaDate ? (arrivingSoon(r, today, 3) ? h('span', { class: 'badge badge-warn' }, fmtDate(r.etaDate)) : fmtDate(r.etaDate)) : '—') },
    { label: 'נפח', value: (r) => { const t = shipmentTotals(r); return t.cbm4 ? formatCbm4(t.cbm4) : '—'; }, mobile: false },
  ],
  fields: [
    { name: 'projectId', label: 'פרויקט', type: 'ref', ref: 'projects', required: true },
    { name: 'supplierId', label: 'ספק (מוצא)', type: 'ref', ref: 'suppliers' },
    { name: 'forwarderId', label: 'חברת שילוח', type: 'ref', ref: 'suppliers', refFilter: (s) => s.kind === 'forwarder', hint: 'ספקים מסוג "חברת שילוח"' },
    { name: 'contactName', label: 'איש קשר' },
    { name: 'mode', label: 'סוג שילוח', type: 'select', options: SHIP_MODES },
    { name: 'status', label: 'סטטוס', type: 'status', statusCollection: 'shipments' },
    { name: 'originCountry', label: 'ארץ מוצא' },
    { name: 'destCountry', label: 'יעד' },
    { name: 'originPort', label: 'נמל / שדה מוצא', dir: 'ltr' },
    { name: 'destPort', label: 'נמל / שדה יעד' },
    { name: 'departureDate', label: 'תאריך יציאה', type: 'date' },
    { name: 'etaDate', label: 'תאריך הגעה משוער', type: 'date' },
    { name: 'arrivedAt', label: 'תאריך הגעה בפועל', type: 'date' },
    { name: 'trackingNumber', label: 'מספר מעקב / B/L / AWB', dir: 'ltr' },
    { name: 'currency', label: 'מטבע העלויות', type: 'select', options: CUR },
    ...COST_FIELDS.map(([name, label]) => ({ name, label, type: 'money', currencyField: 'currency' })),
    { name: 'notes', label: 'הערות', type: 'textarea', full: true },
  ],
  detailFields: ['supplierId', 'forwarderId', 'contactName', 'originCountry', 'originPort', 'destCountry', 'destPort', 'departureDate', 'etaDate', 'arrivedAt', 'trackingNumber'],
  extraLabels: { packages: 'קרטונים', forwarderQuotes: 'הצעות שילוח' },
  onStatusPatch: (status, r) => {
    const p = {};
    if (['departed', 'in_transit'].includes(status) && !r.departureDate) p.departureDate = localToday();
    if (['arrived', 'customs', 'delivered'].includes(status) && !r.arrivedAt) p.arrivedAt = localToday();
    return p;
  },
  cardActions: (r, ctx, rerender) => [
    h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => editPackages(ctx.store, r, rerender) }, icon('box', 18), 'קרטונים'),
  ],
  cardSections: async (r, ctx, refs, rerender) => {
    const t = shipmentTotals(r);
    const chg = chargeableKg3(t, r.mode);
    const stat = (label, v) => h('div', { class: 'fin-cell' }, h('div', { class: 'fin-label' }, label), h('div', { class: 'fin-value' }, v));
    const totals = h('div', { class: 'fin-grid' },
      stat('נפח כולל', t.cbm4 ? formatCbm4(t.cbm4) : '—'), stat('קרטונים', t.cartons || '—'),
      stat('משקל ברוטו', t.grossG ? formatKg3(t.grossG) : '—'), stat('משקל נטו', t.netG ? formatKg3(t.netG) : '—'),
      chg !== null ? stat('משקל לחיוב', formatKg3(chg)) : null);

    const pkgTable = (r.packages || []).length ? h('div', { class: 'scroll' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['תיאור', 'מידות (ס"מ)', 'קרטונים', 'ברוטו לקרטון', 'CBM'].map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, r.packages.map((p) => h('tr', {},
        h('td', {}, p.description || '—'),
        h('td', { class: 'num' }, `${p.lengthCm}×${p.widthCm}×${p.heightCm}`),
        h('td', { class: 'num' }, p.cartons),
        h('td', { class: 'num' }, p.grossKgPerCarton3 ? formatKg3(p.grossKgPerCarton3) : '—'),
        h('td', { class: 'num' }, formatCbm4(cartonCbm4(p)))))))) : h('p', { class: 'muted' }, 'עדיין לא הוזנו קרטונים. לחץ "קרטונים" כדי להוסיף.');

    const costs = h('dl', { class: 'details' }, COST_FIELDS.filter(([k]) => r[k]).map(([k, l]) =>
      h('div', { class: 'detail' }, h('dt', {}, l), h('dd', {}, formatMinor(r[k], r.currency)))),
    h('div', { class: 'detail' }, h('dt', {}, 'סה"כ עלויות'), h('dd', {}, h('strong', {}, formatMinor(t.costMinor, r.currency)))));

    const expenseBtn = t.costMinor && !r.archivedAt ? h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: () => modalForm({
      title: 'רישום עלויות המשלוח כהוצאה שלי',
      fields: [
        { name: 'amount', label: `סכום (${r.currency})`, required: true, dir: 'ltr', inputmode: 'decimal' },
        { name: 'rate', label: 'שער המרה לשקל', dir: 'ltr', inputmode: 'decimal', showIf: () => r.currency !== 'ILS' },
        { name: 'note', label: 'הערה', hint: 'רשום רק עלויות שאתה משלם בעצמך. נרשם כ"טרם שולמה".' },
      ],
      values: { amount: scaledToString(t.costMinor, 2) },
      submitLabel: 'רישום הוצאה',
      onSave: async (d) => {
        const amountMinor = parseMinor(d.amount, r.currency);
        const rate6 = r.currency === 'ILS' ? null : parseRate6(d.rate || '');
        if (r.currency !== 'ILS' && !rate6) throw new Error('יש להזין שער המרה');
        const project = await ctx.store.get('projects', r.projectId);
        await ctx.store.create('financial_transactions', {
          kind: 'expense', category: 'shipping', description: `שילוח ${r.number}${d.note ? ` — ${d.note}` : ''}`,
          projectId: r.projectId, customerId: project?.customerId || null, supplierId: r.forwarderId || null, shipmentId: r.id,
          txDate: localToday(), status: 'unpaid', ...moneyRecord(amountMinor, r.currency, rate6),
        });
        toast('ההוצאה נרשמה (טרם שולמה)');
        rerender();
      },
    }) }, 'רישום כהוצאה') : null;

    return [
      side(section('סיכום משלוח', totals)),
      section('קרטונים ונפח', pkgTable, { actions: r.archivedAt ? [] : [h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: () => editPackages(ctx.store, r, rerender) }, icon('edit', 16), 'עריכה')] }),
      section('עלויות', h('div', {}, costs, h('p', { class: 'muted small' }, 'העלויות כאן הן לתיעוד. הן נכנסות לרווחיות רק אם רושמים אותן כהוצאה.')), { actions: expenseBtn ? [expenseBtn] : [] }),
      forwarderQuotesSection(ctx.store, r, rerender),
    ];
  },
});

/* ---------- עורך קרטונים ---------- */
function editPackages(store, r, rerender) {
  const rows = h('div', { class: 'lines' });
  const errorsEl = h('div', { class: 'form-errors', role: 'alert' });
  const totalEl = h('div', { class: 'cbm-live' });
  const inp = (ph, v, mode = 'decimal', w) => h('input', { type: 'text', inputmode: mode, dir: 'ltr', placeholder: ph, value: v ?? '', 'aria-label': ph, style: w ? `max-width:${w}` : null });
  const recalc = () => {
    let sum = 0, ok = true;
    for (const row of rows.children) {
      const v = row.read();
      if (!v.l && !v.w && !v.hh && !v.c) continue;
      try { sum += cartonCbm4({ lengthCm: v.l, widthCm: v.w, heightCm: v.hh, cartons: Number(v.c || 0) }); } catch { ok = false; }
    }
    totalEl.textContent = `סה"כ: ${formatCbm4(sum)}${ok ? '' : ' (יש שורות לא שלמות)'}`;
  };
  const pkgRow = (p = {}) => {
    const desc = h('input', { type: 'text', placeholder: 'תיאור (למשל: משאפים מנטה)', value: p.description || '', 'aria-label': 'תיאור' });
    const l = inp('אורך', p.lengthCm), w = inp('רוחב', p.widthCm), hh = inp('גובה', p.heightCm), c = inp('קרטונים', p.cartons, 'numeric');
    const g = inp('ברוטו ק"ג', kg(p.grossKgPerCarton3)), n = inp('נטו ק"ג', kg(p.netKgPerCarton3));
    const row = h('div', { class: 'pkg-row' }, desc, l, w, hh, c, g, n,
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'הסרה', onclick: () => { row.remove(); recalc(); } }, icon('x', 18)));
    row.read = () => ({ desc: desc.value.trim(), l: l.value.trim(), w: w.value.trim(), hh: hh.value.trim(), c: c.value.trim(), g: g.value.trim(), n: n.value.trim() });
    row.addEventListener('input', recalc);
    return row;
  };
  rows.append(...((r.packages || []).length ? r.packages : [{}]).map(pkgRow));
  const body = h('div', { class: 'lines-editor' },
    h('div', { class: 'pkg-row pkg-head', 'aria-hidden': 'true' }, ['תיאור', 'אורך', 'רוחב', 'גובה', 'קרטונים', 'ברוטו/קרטון', 'נטו/קרטון', ''].map((x) => h('span', {}, x))),
    rows,
    h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => rows.append(pkgRow()) }, icon('plus', 16), 'סוג קרטון'),
    totalEl, errorsEl);
  recalc();
  modal({
    title: 'קרטונים (מידות בס"מ, משקל לקרטון בק"ג)', body,
    actions: [{ label: 'ביטול', onClick: (c) => c() }, { label: 'שמירה', primary: true, onClick: async (close) => {
      const out = []; const errs = [];
      [...rows.children].forEach((row, i) => {
        const v = row.read();
        if (!v.l && !v.w && !v.hh && !v.c && !v.desc) return;
        try {
          if (!/^\d+$/.test(v.c)) throw new Error('מספר קרטונים');
          const pkg = { id: newId(), description: v.desc, lengthCm: v.l, widthCm: v.w, heightCm: v.hh, cartons: Number(v.c),
            grossKgPerCarton3: v.g ? parseKg3(v.g) : null, netKgPerCarton3: v.n ? parseKg3(v.n) : null };
          cartonCbm4(pkg);
          out.push(pkg);
        } catch (e) { errs.push(`שורה ${i + 1}: ${e.message === 'מספר קרטונים' ? 'מספר קרטונים חייב להיות שלם' : 'מידות לא תקינות'}`); }
      });
      setContent(errorsEl, errs.map((x) => h('div', {}, x)));
      if (errs.length) return;
      await store.update('shipments', r.id, { packages: out });
      toast('הקרטונים נשמרו');
      close(); rerender();
    } }],
  });
}

/* ---------- השוואת חברות שילוח ---------- */
function forwarderQuotesSection(store, r, rerender) {
  const qs = r.forwarderQuotes || [];
  const add = r.archivedAt ? null : h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: () => modalForm({
    title: 'הצעת מחיר מחברת שילוח',
    fields: [
      { name: 'forwarderName', label: 'חברת שילוח', required: true },
      { name: 'price', label: 'מחיר', required: true, dir: 'ltr', inputmode: 'decimal' },
      { name: 'currency', label: 'מטבע', type: 'select', options: CUR },
      { name: 'mode', label: 'סוג שילוח', type: 'select', options: SHIP_MODES },
      { name: 'transitDays', label: 'זמן הגעה (ימים)', dir: 'ltr', inputmode: 'numeric' },
      { name: 'volume', label: 'נפח (CBM) לפי ההצעה', dir: 'ltr' },
      { name: 'weight', label: 'משקל (ק"ג) לפי ההצעה', dir: 'ltr' },
      { name: 'terms', label: 'תנאי שירות', full: true, placeholder: 'למשל: כולל עמילות, דלת לדלת, לא כולל מסים' },
      { name: 'notes', label: 'הערות', type: 'textarea', full: true, rows: 2 },
    ],
    values: { currency: r.currency || 'USD', mode: r.mode },
    submitLabel: 'הוספה',
    onSave: async (d) => {
      if (d.transitDays && !/^\d+$/.test(d.transitDays)) throw new Error('זמן הגעה — מספר ימים שלם');
      const q = { id: newId(), forwarderName: d.forwarderName, priceMinor: parseMinor(d.price, d.currency), currency: d.currency, mode: d.mode,
        transitDays: d.transitDays ? Number(d.transitDays) : null, volume: d.volume, weight: d.weight, terms: d.terms, notes: d.notes, receivedAt: todayIso(), selected: false };
      await store.update('shipments', r.id, { forwarderQuotes: [...qs, q] });
      toast('ההצעה נוספה');
      rerender();
    },
  }) }, icon('plus', 16), 'הצעת שילוח');

  if (!qs.length) return section('השוואת חברות שילוח', h('p', { class: 'muted' }, 'אין הצעות שילוח.'), { actions: add ? [add] : [] });
  const cheapest = new Map();
  for (const q of qs) if (!cheapest.has(q.currency) || q.priceMinor < cheapest.get(q.currency).priceMinor) cheapest.set(q.currency, q);
  const fastest = qs.filter((q) => q.transitDays).sort((a, b) => a.transitDays - b.transitDays)[0];
  return section('השוואת חברות שילוח', h('div', { class: 'scroll' }, h('table', { class: 'table' },
    h('thead', {}, h('tr', {}, ['חברה', 'מחיר', 'סוג', 'זמן הגעה', 'נפח', 'משקל', 'תנאים', ''].map((x) => h('th', { scope: 'col' }, x)))),
    h('tbody', {}, qs.map((q) => h('tr', { class: q.selected ? 'row-selected' : '' },
      h('td', {}, q.forwarderName, q.notes ? h('div', { class: 'muted small' }, q.notes) : null),
      h('td', { class: 'num' }, formatMinor(q.priceMinor, q.currency), qs.length > 1 && cheapest.get(q.currency)?.id === q.id ? h('span', { class: 'badge badge-success' }, 'הזולה') : null),
      h('td', {}, modeLabel(q.mode)),
      h('td', { class: 'num' }, q.transitDays ? `${q.transitDays} ימים` : '—', qs.length > 1 && fastest?.id === q.id ? h('span', { class: 'badge badge-info' }, 'המהירה') : null),
      h('td', { class: 'num' }, q.volume || '—'),
      h('td', { class: 'num' }, q.weight || '—'),
      h('td', {}, q.terms || '—'),
      h('td', {}, q.selected ? h('span', { class: 'badge badge-success' }, 'נבחרה') : r.archivedAt ? '' : h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: async () => {
        const copy = q.currency === r.currency;
        const ok = await confirmDialog({ title: 'בחירת חברת שילוח', text: `לבחור ב-${q.forwarderName}?${copy ? ' המחיר יועתק לשדה "מחיר שילוח" במשלוח.' : ` (המטבע שונה ממטבע המשלוח — המחיר לא יועתק.)`}`, confirmLabel: 'בחירה' });
        if (!ok) return;
        const next = qs.map((x) => ({ ...x, selected: x.id === q.id }));
        await store.update('shipments', r.id, { forwarderQuotes: next, ...(copy ? { freightMinor: q.priceMinor } : {}), status: r.status === 'planned' || r.status === 'quoting' ? 'booked' : r.status });
        toast('חברת השילוח נבחרה');
        rerender();
      } }, 'בחירה')))))),
  h('p', { class: 'muted small' }, 'הבחירה נעשית רק בלחיצה שלך.')), { actions: add ? [add] : [] });
}

/* ---------- מחשבון CBM עצמאי ---------- */
export function renderCbmCalculator({ view }) {
  const rows = h('div', { class: 'lines' });
  const out = h('div', { class: 'cbm-result' });
  const recalc = () => {
    let cbm = 0, gross = 0, cartons = 0;
    for (const row of rows.children) {
      const [l, w, hh, c, g] = [...row.querySelectorAll('input')].map((i) => i.value.trim());
      if (!l || !w || !hh || !c || !/^\d+$/.test(c)) continue;
      try { cbm += cartonCbm4({ lengthCm: l, widthCm: w, heightCm: hh, cartons: Number(c) }); cartons += Number(c); if (g) gross += parseKg3(g) * Number(c); } catch { /* שורה לא תקינה */ }
    }
    const air = chargeableKg3({ cbm4: cbm, grossG: gross }, 'air');
    setContent(out,
      h('div', { class: 'cbm-big' }, formatCbm4(cbm)),
      h('div', { class: 'muted' }, `${cartons} קרטונים${gross ? ` · ברוטו ${formatKg3(gross)} · משקל לחיוב באוויר ${formatKg3(air)}` : ''}`),
      h('div', { class: 'muted small' }, 'מכולה 20\' ≈ 28 CBM נטו לשימוש · מכולה 40\' ≈ 58 CBM · 40HQ ≈ 68 CBM (הערכה כללית).'));
  };
  const row = () => {
    const r = h('div', { class: 'cbm-row' },
      ...['אורך ס"מ', 'רוחב ס"מ', 'גובה ס"מ', 'קרטונים', 'ברוטו ק"ג לקרטון'].map((ph) => h('input', { type: 'text', inputmode: 'decimal', dir: 'ltr', placeholder: ph, 'aria-label': ph })),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'הסרה', onclick: () => { r.remove(); recalc(); } }, icon('x', 18)));
    r.addEventListener('input', recalc);
    return r;
  };
  rows.append(row());
  setContent(view,
    pageHeader('מחשבון CBM', { back: '#/shipments', subtitle: 'CBM = אורך × רוחב × גובה (ס"מ) ÷ 1,000,000 × מספר קרטונים' }),
    h('div', { class: 'grid-2' },
      h('section', { class: 'card' }, h('h2', {}, 'קרטונים'), rows,
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => rows.append(row()) }, icon('plus', 16), 'סוג קרטון נוסף')),
      h('section', { class: 'card' }, h('h2', {}, 'תוצאה'), out)));
  recalc();
}

