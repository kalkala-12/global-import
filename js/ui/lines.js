/** עורך שורות (הצעת מחיר ללקוח / הזמנה מספק) — במודאל, עם הוספה והסרה של שורות. */
import { h, icon } from './dom.js';
import { modal, setContent } from './components.js';
import { parsePrice4, parseMinor, scaledToString } from '../core/money.js';

const p4 = (v) => (v === null || v === undefined ? '' : scaledToString(v, 4).replace(/0{1,2}$/, ''));
const m2 = (v) => (v === null || v === undefined ? '' : scaledToString(v, 2));

/**
 * lines: [{ productId, description, qty, unitPrice4 }]
 * extras: [{ description, amountMinor }] (אופציונלי)
 * products: [{ id, label }]
 */
export function editLines({ title, lines = [], extras = null, products = [], currency = 'USD', onSave }) {
  const body = h('div', { class: 'lines-editor' });
  const rowsEl = h('div', { class: 'lines' });
  const extrasEl = h('div', { class: 'lines' });
  const errorsEl = h('div', { class: 'form-errors', role: 'alert' });

  const lineRow = (l = {}) => {
    const sel = h('select', { 'aria-label': 'מוצר' }, h('option', { value: '' }, '— ללא מוצר —'),
      products.map((p) => h('option', { value: p.id, selected: p.id === l.productId || null }, p.label)));
    const desc = h('input', { type: 'text', placeholder: 'תיאור', value: l.description || '', 'aria-label': 'תיאור' });
    sel.addEventListener('change', () => { if (!desc.value) desc.value = products.find((p) => p.id === sel.value)?.label || ''; });
    const qty = h('input', { type: 'text', inputmode: 'numeric', dir: 'ltr', placeholder: 'כמות', value: l.qty ?? '', 'aria-label': 'כמות' });
    const price = h('input', { type: 'text', inputmode: 'decimal', dir: 'ltr', placeholder: `מחיר (${currency})`, value: p4(l.unitPrice4), 'aria-label': 'מחיר יחידה' });
    const row = h('div', { class: 'line-row' }, sel, desc, qty, price,
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'הסרת שורה', onclick: () => row.remove() }, icon('x', 18)));
    row.read = () => ({ productId: sel.value || null, description: desc.value.trim(), qtyRaw: qty.value.trim(), priceRaw: price.value.trim() });
    return row;
  };
  const extraRow = (e = {}) => {
    const desc = h('input', { type: 'text', placeholder: 'למשל: שילוח, דוגמיות, בדיקת איכות', value: e.description || '', 'aria-label': 'תיאור עלות' });
    const amt = h('input', { type: 'text', inputmode: 'decimal', dir: 'ltr', placeholder: `סכום (${currency})`, value: m2(e.amountMinor), 'aria-label': 'סכום' });
    const row = h('div', { class: 'line-row extra' }, desc, amt,
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'הסרת שורה', onclick: () => row.remove() }, icon('x', 18)));
    row.read = () => ({ description: desc.value.trim(), amountRaw: amt.value.trim() });
    return row;
  };

  rowsEl.append(...(lines.length ? lines : [{}]).map(lineRow));
  body.append(
    h('h3', { class: 'lines-title' }, 'פריטים'), rowsEl,
    h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => rowsEl.append(lineRow()) }, icon('plus', 16), 'שורה'));
  if (extras) {
    extrasEl.append(...extras.map(extraRow));
    body.append(h('h3', { class: 'lines-title' }, 'עלויות נלוות'), extrasEl,
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => extrasEl.append(extraRow()) }, icon('plus', 16), 'עלות'));
  }
  body.append(errorsEl);

  const save = async (close) => {
    const errs = [];
    const outLines = [];
    [...rowsEl.children].forEach((r, i) => {
      const v = r.read();
      if (!v.description && !v.productId && !v.qtyRaw && !v.priceRaw) return;
      let qty = null, unitPrice4 = null;
      if (v.qtyRaw) { if (/^\d[\d,]*$/.test(v.qtyRaw)) qty = Number(v.qtyRaw.replace(/,/g, '')); else errs.push(`שורה ${i + 1}: כמות לא תקינה`); }
      if (v.priceRaw) { try { unitPrice4 = parsePrice4(v.priceRaw); } catch { errs.push(`שורה ${i + 1}: מחיר לא תקין`); } }
      if (!v.description) errs.push(`שורה ${i + 1}: חסר תיאור`);
      outLines.push({ productId: v.productId, description: v.description, qty, unitPrice4 });
    });
    const outExtras = [];
    if (extras) [...extrasEl.children].forEach((r, i) => {
      const v = r.read();
      if (!v.description && !v.amountRaw) return;
      try { outExtras.push({ description: v.description, amountMinor: parseMinor(v.amountRaw || '0', currency) }); }
      catch { errs.push(`עלות ${i + 1}: סכום לא תקין`); }
    });
    setContent(errorsEl, errs.map((e) => h('div', {}, e)));
    if (errs.length) return;
    try { await onSave(outLines, outExtras); close(); }
    catch (e) { setContent(errorsEl, h('div', {}, e.message)); }
  };

  modal({ title, body, actions: [{ label: 'ביטול', onClick: (c) => c() }, { label: 'שמירה', primary: true, onClick: save }] });
}
