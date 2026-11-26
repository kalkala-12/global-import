/** רכיבים משותפים: תגית סטטוס, מודאל, אישור, הודעה קופצת, שדות טופס, מצב ריק. */
import { h, icon, clear } from './dom.js';
import { statusOf } from '../data/schema.js';

export function statusBadge(collection, key) {
  const st = statusOf(collection, key);
  return h('span', { class: `badge badge-${st.tone}` }, st.label);
}

export function emptyState(title, text, action) {
  return h('div', { class: 'empty' }, h('div', { class: 'empty-title' }, title), text && h('p', {}, text), action);
}

let toastTimer;
export function toast(message, tone = 'success') {
  let el = document.getElementById('toast');
  if (!el) { el = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(el); }
  el.className = `toast toast-${tone} show`;
  el.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

/** מודאל כללי. מחזיר { close }. */
export function modal({ title, body, actions = [], onClose }) {
  const backdrop = h('div', { class: 'modal-backdrop' });
  const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey); onClose?.(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'modal-head' },
      h('h2', {}, title),
      h('button', { class: 'icon-btn', 'aria-label': 'סגירה', onclick: close }, icon('x'))),
    h('div', { class: 'modal-body' }, body),
    actions.length ? h('div', { class: 'modal-actions' }, actions.map((a) =>
      h('button', { class: `btn ${a.primary ? 'btn-primary' : a.danger ? 'btn-danger' : 'btn-ghost'}`, onclick: () => a.onClick(close) }, a.label))) : null);
  backdrop.append(box);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', onKey);
  document.body.append(backdrop);
  box.querySelector('input,select,textarea,button.btn')?.focus();
  return { close };
}

/** אישור במקום confirm() של הדפדפן */
export function confirmDialog({ title, text, confirmLabel = 'אישור', danger = false }) {
  return new Promise((resolve) => {
    let done = false;
    modal({
      title,
      body: h('p', {}, text),
      onClose: () => { if (!done) resolve(false); },
      actions: [
        { label: 'ביטול', onClick: (c) => { done = true; resolve(false); c(); } },
        { label: confirmLabel, primary: !danger, danger, onClick: (c) => { done = true; resolve(true); c(); } },
      ],
    });
  });
}

/**
 * טופס מתוך הגדרת שדות.
 * field: { name, label, type: text|tel|email|date|select|textarea, options, required, placeholder, dir, full, hint }
 */
export function formFields(fields, values = {}) {
  return h('div', { class: 'form-grid' }, fields.map((f) => {
    const id = `f-${f.name}`;
    let input;
    const common = { id, name: f.name, required: f.required || null, placeholder: f.placeholder || null, dir: f.dir || null, autocomplete: f.autocomplete || 'off' };
    if (f.type === 'select') {
      input = h('select', common,
        f.allowEmpty ? h('option', { value: '' }, '—') : null,
        f.options.map((o) => h('option', { value: o.key, selected: values[f.name] === o.key || null }, o.label)));
    } else if (f.type === 'checkbox') {
      return h('label', { class: `field field-check ${f.full ? 'field-full' : ''}`, for: id },
        h('input', { id, name: f.name, type: 'checkbox', checked: (values[f.name] ?? f.default) ? true : null }),
        h('span', {}, f.label),
        f.hint ? h('span', { class: 'field-hint' }, f.hint) : null);
    } else if (f.type === 'textarea') {
      input = h('textarea', { ...common, rows: f.rows || 3 });
      input.value = values[f.name] ?? '';
    } else {
      input = h('input', { ...common, type: f.type === 'number' ? 'text' : (f.type || 'text'), inputmode: f.type === 'number' ? 'numeric' : (f.inputmode || null) });
      input.value = values[f.name] ?? f.default ?? '';
    }
    return h('label', { class: `field ${f.full ? 'field-full' : ''}`, for: id },
      h('span', { class: 'field-label' }, f.label, f.required ? h('span', { class: 'req', 'aria-hidden': 'true' }, ' *') : null),
      input,
      f.hint ? h('span', { class: 'field-hint' }, f.hint) : null);
  }));
}

export function readForm(form) {
  const data = {};
  for (const el of form.querySelectorAll('input,select,textarea')) {
    if (!el.name) continue;
    data[el.name] = el.type === 'checkbox' ? el.checked : el.value.trim();
  }
  return data;
}

export function pageHeader(title, { subtitle, actions = [], back } = {}) {
  return h('header', { class: 'page-head' },
    h('div', { class: 'page-title' },
      back ? h('a', { class: 'icon-btn back', href: back, 'aria-label': 'חזרה' }, icon('back')) : null,
      h('div', {}, h('h1', {}, title), subtitle ? h('div', { class: 'subtitle' }, subtitle) : null)),
    actions.length ? h('div', { class: 'page-actions' }, actions) : null);
}

export function setContent(root, ...nodes) { clear(root).append(...nodes.flat().filter(Boolean)); }
