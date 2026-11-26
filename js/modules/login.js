/** מסך התחברות (רק כשמחוברים ל-Firebase). */
import { h } from '../ui/dom.js';
import { setContent } from '../ui/components.js';

const MESSAGES = {
  'auth/invalid-credential': 'דוא"ל או סיסמה שגויים',
  'auth/wrong-password': 'דוא"ל או סיסמה שגויים',
  'auth/user-not-found': 'דוא"ל או סיסמה שגויים',
  'auth/too-many-requests': 'יותר מדי ניסיונות. נסה שוב בעוד כמה דקות.',
  'auth/network-request-failed': 'אין חיבור לאינטרנט',
};

export function renderLogin(root, { auth, authApi }) {
  const email = h('input', { type: 'email', id: 'login-email', autocomplete: 'username', dir: 'ltr', required: true });
  const pass = h('input', { type: 'password', id: 'login-pass', autocomplete: 'current-password', dir: 'ltr', required: true });
  const msg = h('div', { class: 'form-errors', role: 'alert' });
  const form = h('form', { class: 'card login-card' },
    h('div', { class: 'brand' }, h('span', { class: 'brand-mark' }, 'י'), h('span', {}, 'ניהול ייבוא')),
    h('label', { class: 'field', for: 'login-email' }, h('span', { class: 'field-label' }, 'דוא"ל'), email),
    h('label', { class: 'field', for: 'login-pass' }, h('span', { class: 'field-label' }, 'סיסמה'), pass),
    msg,
    h('div', { class: 'form-actions' },
      h('button', { class: 'btn btn-primary', type: 'submit' }, 'כניסה'),
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => {
        if (!email.value) { msg.textContent = 'יש להזין דוא"ל לאיפוס'; return; }
        try { await authApi.sendPasswordResetEmail(auth, email.value.trim()); msg.textContent = 'נשלח מייל לאיפוס סיסמה'; }
        catch (e) { msg.textContent = MESSAGES[e.code] || e.message; }
      } }, 'שכחתי סיסמה')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.textContent = '';
    try { await authApi.signInWithEmailAndPassword(auth, email.value.trim(), pass.value); }
    catch (err) { msg.textContent = MESSAGES[err.code] || err.message; }
  });
  setContent(root, h('div', { class: 'login-wrap' }, form));
  email.focus();
}
