import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChat } from '../js/core/whatsapp.js';
import { extractBasics, normalizeIlPhone, chatForAi } from '../js/core/wa-extract.js';

const LRM = '‎';
const CHAT = [
  '[27/11/2026, 09:01:05] דני כהן: היי, אני צריך 2,000 כוסות מודפסות',
  '[27/11/2026, 09:02:00] מוטי: בשמחה. אפשר טלפון ומייל? שלי זה 052-9999999',
  '[27/11/2026, 09:03:00] דני כהן: 054 123 4567, dani@Example.co.il',
  'ח.פ 515123456',
  `[27/11/2026, 09:04:00] דני כהן: ${LRM}<מצורף: 00000005-PHOTO-2026-11-27-09-04-00.jpg>`,
  '[27/11/2026, 09:05:00] דני כהן: הנה דוגמה https://example.com/cup.',
  '[27/11/2026, 09:06:00] דני כהן: אפשר גם בטלפון +972-54-1234567',
].join('\n');

test('normalizeIlPhone', () => {
  assert.equal(normalizeIlPhone('+972 54-123-4567'), '054-1234567');
  assert.equal(normalizeIlPhone('03 1234567'), '03-1234567');
  assert.equal(normalizeIlPhone('12345'), null);
});

test('extractBasics: פרטי הלקוח בלי הפרטים שלי', () => {
  const parsed = parseChat(CHAT);
  const r = extractBasics(parsed, { myName: 'מוטי', title: 'דני כהן' });
  assert.equal(r.customer.name, 'דני כהן');
  assert.equal(r.customer.phone, '054-1234567');
  assert.equal(r.phones.length, 1, 'אותו מספר בשני כתיבים נספר פעם אחת, והמספר שלי לא נכלל');
  assert.equal(r.phones[0].count, 2);
  assert.equal(r.customer.email, 'dani@example.co.il');
  assert.equal(r.customer.companyId, '515123456');
  assert.deepEqual(r.links.map((l) => l.value), ['https://example.com/cup']);
  assert.equal(r.files.length, 1);
  assert.match(r.files[0].file, /PHOTO/);
});

test('extractBasics: שם השיחה הוא מספר טלפון', () => {
  const raw = '[27/11/2026, 09:01:05] +972 50-765-4321: שלום\n[27/11/2026, 09:02:00] מוטי: היי';
  const r = extractBasics(parseChat(raw), { myName: 'מוטי', title: '+972 50-765-4321' });
  assert.equal(r.customer.phone, '050-7654321');
  assert.equal(r.customer.name, '');
});

test('chatForAi: מסמן אותי, מדלג על הודעות מערכת, וחותך מההתחלה', () => {
  const parsed = parseChat(CHAT);
  const t = chatForAi(parsed, { myName: 'מוטי' });
  assert.match(t, /\| אני: בשמחה/);
  assert.match(t, /\[קובץ: 00000005-PHOTO/);
  const short = chatForAi(parsed, { myName: 'מוטי', maxChars: 50 });
  assert.ok(short.startsWith('…') && short.length <= 52);
});

import { buildClaudePrompt, parseClaudeAnswer, mergeCustomer, findExistingCustomer } from '../js/core/wa-extract.js';

test('buildClaudePrompt כולל את השיחה, הקבצים והתאריך', () => {
  const p = buildClaudePrompt('שורה 1', { files: ['a.jpg'], today: '2026-11-27' });
  assert.match(p, /```json/); assert.match(p, /a\.jpg/); assert.match(p, /2026-11-27/); assert.ok(p.endsWith('שורה 1'));
});

test('parseClaudeAnswer: JSON בתוך טקסט וגדר קוד', () => {
  const ans = 'בטח! הנה:\n```json\n{"customer":{"name":"דני כהן","phone":"+972541234567","email":"D@x.com"},"project":{"name":"כוסות","plannedQty":"2,000","dueAt":"2027-01-15","description":"כוס 250 מ\\"ל"},"requests":[{"title":"לוגו בצבע אחד"},{"title":""}],"tasks":[{"title":"לשלוח הצעה","dueAt":"מחר"}],"relevantFiles":["x.jpg"],"summary":"רוצה כוסות"}\n```\nבהצלחה';
  const r = parseClaudeAnswer(ans);
  assert.equal(r.customer.name, 'דני כהן');
  assert.equal(r.customer.phone, '054-1234567');
  assert.equal(r.customer.email, 'd@x.com');
  assert.equal(r.customer.city, '');
  assert.deepEqual(r.project, { name: 'כוסות', productType: '', plannedQty: 2000, dueAt: '2027-01-15', description: 'כוס 250 מ"ל' });
  assert.equal(r.requests.length, 1);
  assert.deepEqual(r.tasks, [{ title: 'לשלוח הצעה', dueAt: '' }]);
  assert.deepEqual(r.relevantFiles, ['x.jpg']);
});

test('parseClaudeAnswer: בלי פרויקט, ושגיאות ברורות', () => {
  assert.equal(parseClaudeAnswer('{"customer":{},"project":null}').project, null);
  assert.throws(() => parseClaudeAnswer('אין פה כלום'), /לא נמצאה/);
  assert.throws(() => parseClaudeAnswer('{"customer": {'), /לא נמצאה|לא שלמה/);
});

test('mergeCustomer ו-findExistingCustomer', () => {
  const m = mergeCustomer({ name: 'דני', phone: '054-1234567', email: '' }, { name: 'דני כהן', phone: '', email: 'd@x.com' });
  assert.deepEqual(m, { name: 'דני כהן', phone: '054-1234567', email: 'd@x.com' });
  const list = [{ id: 1, name: 'אחר', phone: '0541234567' }, { id: 2, name: 'דני כהן', email: 'D@X.com' }];
  assert.equal(findExistingCustomer(list, { phone: '+972 54-123-4567' }).id, 1);
  assert.equal(findExistingCustomer(list, { email: 'd@x.com' }).id, 2);
  assert.equal(findExistingCustomer(list, { name: 'דני כהן' }).id, 2);
  assert.equal(findExistingCustomer(list, { name: 'חדש' }), null);
});

import { guessParty, dealLines, findExistingSupplier } from '../js/core/wa-extract.js';

test('ספק: ניחוש, הוראות, קריאת תשובה ושורות תנאים', () => {
  const raw = ['[17/11/2026, 07:50:00] Lin 琳: The cost for the paper box sample is 128 USD.', '[17/11/2026, 07:51:00] Lin 琳: Unit price 0.1 USD', '[17/11/2026, 07:52:00] Lin 琳: 15 days', '[17/11/2026, 07:56:00] מוטי: Thank you'].join('\n');
  const parsed = parseChat(raw);
  assert.equal(guessParty(parsed, { myName: 'מוטי' }), 'supplier');
  assert.equal(guessParty(parseChat(CHAT), { myName: 'מוטי' }), 'customer');
  assert.match(buildClaudePrompt('x', { party: 'supplier' }), /"deal"/);
  const r = parseClaudeAnswer('{"supplier":{"nameEn":"Lin Packaging","wechat":"lin88"},"deal":{"product":"קופסאות","samplePrice":"128","sampleLeadDays":7,"unitPrice":"0.1","quantity":"20,000","productionLeadDays":15,"currency":"usd","shipping":"לא כולל"},"tasks":[],"summary":"ס"}');
  assert.equal(r.supplier.nameEn, 'Lin Packaging'); assert.equal(r.deal.quantity, 20000); assert.equal(r.deal.currency, 'USD');
  assert.deepEqual(dealLines(r.deal), ['מוצר: קופסאות', 'דוגמה: 128 USD · 7 ימים', 'מחיר ליחידה: 0.1 USD לכמות 20,000 · ייצור 15 ימים', 'משלוח: לא כולל']);
  assert.equal(findExistingSupplier([{ id: 1, nameEn: 'lin packaging' }, { id: 2, wechat: 'LIN88' }], { nameEn: 'Lin Packaging', wechat: 'lin88' }).id, 2);
});
