import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { proposeActions, nextDue, settingsWithDefaults } from '../js/core/automation-rules.js';
import { checkIntegrity } from '../js/core/integrity.js';
import { moneyRecord, parseRate6 } from '../js/core/money.js';

const T = '2026-11-26';

test('אוטומציות: לקוח חדש, פרויקט חדש, הצעה נשלחה', () => {
  const a = proposeActions({ type: 'create', collection: 'customers', record: { id: 'c1', name: 'משה' } }, {}, T);
  assert.equal(a[0].tasks[0].title, 'יצירת קשר עם משה');
  const p = proposeActions({ type: 'create', collection: 'projects', record: { id: 'p1', name: 'X', customerId: 'c1' } }, {}, T);
  assert.equal(p[0].tasks.length, 5);
  assert.equal(p[0].tasks[0].dueAt, '2026-11-27');
  const q = proposeActions({ type: 'update', collection: 'customer_quotes', record: { id: 'q', number: 'Q-1', status: 'sent' }, prev: { status: 'draft' } }, {}, T);
  assert.equal(q[0].tasks[0].dueAt, '2026-11-29');
  // ללא שינוי סטטוס — אין פעולה
  assert.equal(proposeActions({ type: 'update', collection: 'customer_quotes', record: { status: 'sent' }, prev: { status: 'sent' } }, {}, T).length, 0);
});

test('אוטומציה כבויה לא מציעה כלום, וימים ניתנים להגדרה', () => {
  assert.equal(proposeActions({ type: 'create', collection: 'customers', record: { id: 'c', name: 'x' } }, { newCustomerTask: { mode: 'off' } }, T).length, 0);
  const q = proposeActions({ type: 'update', collection: 'customer_quotes', record: { id: 'q', status: 'sent' }, prev: {} }, { quoteSentFollowup: { mode: 'auto', days: 7 } }, T);
  assert.equal(q[0].tasks[0].dueAt, '2026-12-03');
  assert.equal(settingsWithDefaults({}).newCustomerTask.mode, 'ask');
});

test('משלוח יצא, אישור דוגמית, משימה חוזרת', () => {
  const s = proposeActions({ type: 'update', collection: 'shipments', record: { id: 's', number: 'SH-1', status: 'departed', etaDate: '2026-12-20' }, prev: { status: 'booked' } }, {}, T);
  assert.equal(s[0].tasks[0].dueAt, '2026-12-20');
  const r = proposeActions({ type: 'update', collection: 'customer_requests', record: { id: 'r', title: 'דוגמית', projectId: 'p', customerApprovedAt: 'x' }, prev: {}, project: { status: 'sampling', name: 'P' } }, {}, T);
  assert.deepEqual(r[0].update, { collection: 'projects', id: 'p', patch: { status: 'pre_production' } });
  const t = proposeActions({ type: 'update', collection: 'tasks', record: { id: 't', title: 'מעקב', status: 'done', dueAt: '2026-11-20', recurrence: 'weekly', completedAt: 'x', number: undefined }, prev: { status: 'new' } }, {}, T);
  assert.equal(t[0].tasks[0].dueAt, '2026-12-03');     // מהיום (היעד כבר עבר)
  assert.equal(t[0].tasks[0].status, 'new');
  assert.equal(t[0].tasks[0].completedAt, undefined);
  assert.equal(nextDue('2026-01-31', 'monthly', '2026-01-01'), '2026-02-28'); // סוף חודש
  assert.equal(nextDue('2026-12-15', 'monthly', T), '2027-01-15');
  assert.equal(nextDue('2026-12-10', 'biweekly', T), '2026-12-24');
});

test('בדיקת תקינות מזהה בעיות', () => {
  const ok = moneyRecord(10000, 'USD', parseRate6('3.7'));
  const issues = checkIntegrity({
    customers: [{ id: 'c1', name: 'א', phone: '050-1111111' }, { id: 'c2', name: 'ב', phone: '+972501111111' }],
    projects: [{ id: 'p1', customerId: 'c1' }, { id: 'p2', customerId: 'missing' }],
    products: [{ id: 'pr1', projectId: 'p1' }],
    supplier_quotes: [{ id: 'q1', productId: 'pr1', status: 'selected' }, { id: 'q2', productId: 'pr1', status: 'selected' }],
    financial_transactions: [{ id: 't1', ...ok }, { id: 't2', ...ok, amountIlsMinor: 1 }, { id: 't3', amountMinor: 5, currency: 'USD' }],
    customer_requests: [{ id: 'r1', status: 'done', requiresApproval: true }],
  });
  const texts = issues.map((i) => i.text).join(' | ');
  assert.match(texts, /פרויקט בלי לקוח/);
  assert.match(texts, /2 הצעות "נבחרות"/);
  assert.match(texts, /אינו תואם/);
  assert.match(texts, /בלי שער/);
  assert.match(texts, /אני בדקתי/);
  assert.match(texts, /טלפון זהה/);
  assert.equal(issues.filter((i) => i.id === 't1').length, 0);
});

test('אבטחה: אין innerHTML / eval / document.write ואין מפתחות סודיים בקוד', () => {
  const files = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.js') || p.endsWith('.html')) files.push(p); } };
  walk('js'); files.push('index.html');
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    assert.ok(!/\.innerHTML\s*=/.test(src), `innerHTML ב-${f}`);
    assert.ok(!/\beval\(|new Function\(|document\.write/.test(src), `קוד דינמי ב-${f}`);
    assert.ok(!/(sk_live_|AKIA[0-9A-Z]{16}|-----BEGIN (RSA )?PRIVATE KEY|"private_key")/.test(src), `סוד אפשרי ב-${f}`);
  }
});
