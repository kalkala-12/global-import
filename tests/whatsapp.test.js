import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { parseChat, looksLikeChat, chatTitleFromFileName, guessMe, chunkMessages, newMessagesOnly, fileKind, pickChatFile } from '../js/core/whatsapp.js';
import { readZip } from '../js/core/zip.js';
import { createStore } from '../js/data/store.js';
import { createMemoryAdapter } from '../js/data/adapters/memory.js';
import { sourceFromFiles, importChat, loadChatMessages, findSameChat, updateMessage } from '../js/data/whatsapp-import.js';

const LRM = '‎';

const IOS_HE = [
  `[27/11/2026, 09:01:05] Lin Factory: ${LRM}ההודעות והשיחות מוצפנות מקצה לקצה. לאף אחד מחוץ לצ'אט הזה, גם לא ל-WhatsApp, אין אפשרות לקרוא אותן או להאזין להן.`,
  '[27/11/2026, 09:02:10] מוטי: שלום Lin, מה המחיר ל-20,000 יחידות?',
  '[27/11/2026, 09:05:00] Lin Factory: Hello! 0.50$ per unit',
  'MOQ 5000',
  'Lead time 25 days',
  `[27/11/2026, 09:06:12] Lin Factory: ${LRM}<מצורף: 00000012-PHOTO-2026-11-27-09-06-12.jpg>`,
  `[27/11/2026, 09:07:00] Lin Factory: ${LRM}Invoice.pdf • ${LRM}3 עמודים ${LRM}<מצורף: 00000013-Invoice.pdf>`,
  `[28/11/2026, 14:30:00] מוטי: ${LRM}התמונה הושמטה`,
  `[28/11/2026, 14:31:00] מוטי: ${LRM}ההודעה נמחקה.`,
  `[28/11/2026, 14:32:00] מוטי: תודה, נתקדם ${LRM}<ההודעה נערכה>`,
].join('\n');

const ANDROID_EN = [
  '11/27/26, 9:15 AM - Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them. Tap to learn more.',
  '11/27/26, 9:16 AM - Moti: Hi, please send the artwork',
  '11/27/26, 9:20 PM - Lin: IMG-20261127-WA0003.jpg (file attached)',
  'Final artwork v2',
  '11/28/26, 12:05 AM - Lin: <Media omitted>',
  '11/28/26, 12:30 PM - Moti changed the subject from "a" to "b: c"',
].join('\n');

const ANDROID_HE = [
  '27.11.2026, 10:15 - משה כהן: בוקר טוב',
  '27.11.2026, 10:16 - ‏+972 50-123-4567: כן, מגיע מחר',
  '01.12.2026, 23:59 - משה כהן: IMG-20261201-WA0001.jpg (הקובץ מצורף)',
].join('\n');

test('WhatsApp: אייפון בעברית — מערכת, רב-שורתי, קבצים, הושמט, נמחק, נערך', () => {
  const r = parseChat(IOS_HE);
  assert.equal(r.format, 'ios');
  assert.equal(r.dateOrder, 'dmy');
  assert.equal(r.dateOrderAmbiguous, false);
  assert.equal(r.messages.length, 8);
  const [sys, q, a, photo, pdf, omitted, deleted, edited] = r.messages;
  assert.equal(sys.kind, 'system');
  assert.equal(q.sender, 'מוטי');
  assert.equal(q.at, '2026-11-27T09:02:10');
  assert.equal(a.text, 'Hello! 0.50$ per unit\nMOQ 5000\nLead time 25 days');
  assert.equal(photo.kind, 'media');
  assert.equal(photo.file, '00000012-PHOTO-2026-11-27-09-06-12.jpg');
  assert.equal(photo.text, '');
  assert.equal(pdf.file, '00000013-Invoice.pdf');
  assert.equal(pdf.text, '');
  assert.equal(omitted.kind, 'omitted');
  assert.equal(deleted.kind, 'deleted');
  assert.equal(edited.edited, true);
  assert.equal(edited.text, 'תודה, נתקדם');
  assert.deepEqual(r.participants.map((p) => p.name), ['מוטי', 'Lin Factory']);
  assert.equal(r.firstAt, '2026-11-27T09:01:05');
  assert.deepEqual(r.mediaFiles.length, 2);
});

test('WhatsApp: אנדרואיד באנגלית — חודש/יום, AM/PM, כיתוב לתמונה, הודעת מערכת עם נקודתיים', () => {
  const r = parseChat(ANDROID_EN);
  assert.equal(r.format, 'android');
  assert.equal(r.dateOrder, 'mdy');
  const [sys, hi, img, om, subj] = r.messages;
  assert.equal(sys.kind, 'system');
  assert.equal(hi.at, '2026-11-27T09:16:00');
  assert.equal(img.at, '2026-11-27T21:20:00');
  assert.equal(img.file, 'IMG-20261127-WA0003.jpg');
  assert.equal(img.text, 'Final artwork v2');
  assert.equal(om.at, '2026-11-28T00:05:00');
  assert.equal(om.kind, 'omitted');
  assert.equal(subj.kind, 'system');
  assert.deepEqual(r.participants.map((p) => p.name).sort(), ['Lin', 'Moti']);
});

test('WhatsApp: אנדרואיד בעברית — נקודות בתאריך, מספר טלפון כשולח עם סימן כיוון', () => {
  const r = parseChat(ANDROID_HE);
  assert.equal(r.messages.length, 3);
  assert.equal(r.messages[1].sender, '+972 50-123-4567');
  assert.equal(r.messages[2].at, '2026-12-01T23:59:00');
  assert.equal(r.messages[2].file, 'IMG-20261201-WA0001.jpg');
});

test('WhatsApp: סדר תאריך לא חד-משמעי — ברירת מחדל יום/חודש, ואפשר לכפות', () => {
  const t = '03/04/2026, 10:00 - א: שלום\n05/06/2026, 11:00 - ב: היי';
  const r = parseChat(t);
  assert.equal(r.dateOrderAmbiguous, true);
  assert.equal(r.messages[0].at, '2026-04-03T10:00:00');
  const us = parseChat(t, { dateOrder: 'mdy' });
  assert.equal(us.messages[0].at, '2026-03-04T10:00:00');
  assert.equal(us.dateOrderAmbiguous, false);
});

test('WhatsApp: העתקת הודעות מהאפליקציה ([שעה, תאריך]) ושעות בעברית', () => {
  const r = parseChat('[10:15, 27/11/2026] Lin: ok\n[1:05 אחה״צ, 27/11/2026] מוטי: מעולה');
  assert.equal(r.format, 'copy');
  assert.equal(r.messages[1].at, '2026-11-27T13:05:00');
  assert.ok(looksLikeChat('[10:15, 27/11/2026] Lin: ok'));
  assert.ok(!looksLikeChat('סתם טקסט\nבלי תאריכים'));
});

test('WhatsApp: מפתחות יציבים, הודעות כפולות באותה שנייה, ייבוא חוזר מוסיף רק חדשות', () => {
  const a = parseChat('27/11/2026, 10:00 - א: כן\n27/11/2026, 10:00 - א: כן');
  assert.notEqual(a.messages[0].k, a.messages[1].k);
  const old = parseChat(ANDROID_HE);
  const updated = parseChat(`${ANDROID_HE}\n02.12.2026, 08:00 - משה כהן: עוד הודעה`);
  const fresh = newMessagesOnly(old.messages.map((m) => m.k), updated.messages);
  assert.equal(fresh.length, 1);
  assert.equal(fresh[0].text, 'עוד הודעה');
});

test('WhatsApp: שם שיחה מקובץ, "מי אני", חלוקה למקטעים, סוג קובץ', () => {
  assert.equal(chatTitleFromFileName('WhatsApp Chat with Lin Factory.txt'), 'Lin Factory');
  assert.equal(chatTitleFromFileName('WhatsApp Chat - Lin Factory.zip'), 'Lin Factory');
  assert.equal(chatTitleFromFileName("צ'אט WhatsApp עם משה כהן.txt"), 'משה כהן');
  assert.equal(chatTitleFromFileName('_chat.txt'), '');
  assert.equal(guessMe([{ name: 'Lin Factory' }, { name: 'מוטי' }], 'Lin Factory'), 'מוטי');
  assert.equal(guessMe([{ name: 'a' }, { name: 'b' }, { name: 'c' }], 'a'), null);
  const many = Array.from({ length: 1000 }, (_, i) => ({ at: 'x', text: 'y'.repeat(i % 7), k: String(i) }));
  const chunks = chunkMessages(many);
  assert.equal(chunks.length, 3);
  assert.equal(chunks.flat().length, 1000);
  assert.ok(chunkMessages([{ text: 'x'.repeat(300000) }, { text: 'y' }]).length === 2);
  assert.equal(fileKind('00000012-PHOTO-2026.jpg'), 'image');
  assert.equal(fileKind('PTT-20261127-WA0001.opus'), 'audio');
  assert.equal(fileKind('STK-20261127-WA0001.webp'), 'sticker');
  assert.equal(fileKind('Invoice.pdf'), 'document');
  assert.equal(pickChatFile(['a.jpg', 'x/_chat.txt', 'notes.txt']), 'x/_chat.txt');
});

/* ---------- ZIP ---------- */
function crc32(buf) {
  let c; const t = [];
  for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  let crc = 0xffffffff;
  for (const b of buf) crc = t[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
/** יוצר ZIP אמיתי (deflate או stored) — כמו קובץ הייצוא של WhatsApp באייפון */
export function makeZip(files) {
  const parts = []; const central = []; let offset = 0;
  for (const [name, content, store] of files) {
    const data = Buffer.from(content);
    const comp = store ? data : deflateRawSync(data);
    const nameB = Buffer.from(name, 'utf8');
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt16LE(store ? 0 : 8, 8);
    lh.writeUInt32LE(crc32(data), 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nameB.length, 26);
    parts.push(lh, nameB, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8); ch.writeUInt16LE(store ? 0 : 8, 10);
    ch.writeUInt32LE(crc32(data), 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nameB.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(ch, nameB);
    offset += 30 + nameB.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

test('ZIP: קריאת תוכן ופריסה (deflate ו-stored), שמות בעברית', async () => {
  const zip = new Blob([makeZip([['_chat.txt', 'שלום עולם'.repeat(50)], ['תמונה.jpg', Buffer.from([1, 2, 3, 4]), true]])]);
  const z = await readZip(zip);
  assert.deepEqual(z.entries.map((e) => e.name), ['_chat.txt', 'תמונה.jpg']);
  assert.equal(await (await z.read(z.entries[0])).text(), 'שלום עולם'.repeat(50));
  assert.deepEqual([...new Uint8Array(await (await z.read(z.entries[1], 'image/jpeg')).arrayBuffer())], [1, 2, 3, 4]);
  await assert.rejects(() => readZip(new Blob(['not a zip'])), /ZIP/);
});

/* ---------- ייבוא מלא לשכבת הנתונים ---------- */
const fresh = () => createStore(createMemoryAdapter());
const IOS_ZIP_TEXT = IOS_HE;
const iosZip = () => new File([makeZip([
  ['_chat.txt', IOS_ZIP_TEXT],
  ['00000012-PHOTO-2026-11-27-09-06-12.jpg', Buffer.from([0xff, 0xd8, 0xff, 1, 2]), true],
  ['00000013-Invoice.pdf', '%PDF-1.4 fake'],
])], 'WhatsApp Chat - Lin Factory.zip', { type: 'application/zip' });

test('ייבוא ZIP מאייפון: שיחה, הודעות, מדיה כמסמכים בפרויקט עם גרסה 1', async () => {
  const s = fresh();
  const sup = await s.create('suppliers', { nameEn: 'Lin Factory' });
  const proj = await s.create('projects', { name: 'משאפים' });
  const source = await sourceFromFiles([iosZip()]);
  assert.equal(source.suggestedTitle, 'Lin Factory');
  assert.equal(source.media.size, 2);
  const parsed = parseChat(source.text, { fileNames: new Set(source.media.keys()) });
  const res = await importChat(s, { source, parsed, title: source.suggestedTitle, link: { partyType: 'supplier', supplierId: sup.id, projectId: proj.id }, myName: 'מוטי', saveDocs: true });
  assert.equal(res.added, 8);
  assert.equal(res.mediaSaved, 2);
  assert.equal(res.docsCreated, 2);
  assert.equal(res.chat.messageCount, 8);
  assert.equal(res.chat.supplierId, sup.id);
  const msgs = await loadChatMessages(s, res.chat.id);
  const photo = msgs.find((m) => m.file?.includes('PHOTO'));
  assert.ok(photo.fileId && photo.documentId);
  assert.equal((await s.getFile(photo.fileId)).size, 5);
  const docs = await s.list('documents');
  assert.equal(docs.length, 2);
  assert.ok(docs.every((d) => d.projectId === proj.id && d.supplierId === sup.id && d.currentVersionNo === 1 && d.source === 'whatsapp'));
  assert.equal(docs.find((d) => d.id === photo.documentId).type, 'photo');
  const versions = await s.list('document_versions');
  assert.equal(versions.length, 2);
  assert.ok(versions.every((v) => v.versionNo === 1 && v.approved === false));
  assert.equal(res.chat.imports.length, 1);
  assert.ok(res.chat.imports[0].sourceFile.fileId);
});

test('ייבוא חוזר של אותה שיחה: רק הודעות חדשות, בלי כפילויות; קבצים חסרים מסומנים', async () => {
  const s = fresh();
  const parsed1 = parseChat(ANDROID_HE);
  const r1 = await importChat(s, { source: { text: ANDROID_HE, media: new Map(), chatFileName: 'WhatsApp Chat with משה כהן.txt' }, parsed: parsed1, title: 'משה כהן' });
  assert.equal(r1.mediaMissing.length, 1);
  assert.equal((await findSameChat(s, ' משה כהן ')).id, r1.chat.id);
  const t2 = `${ANDROID_HE}\n02.12.2026, 08:00 - משה כהן: עוד הודעה`;
  const r2 = await importChat(s, { source: { text: t2, media: new Map() }, parsed: parseChat(t2), chatId: r1.chat.id });
  assert.equal(r2.added, 1);
  assert.equal(r2.duplicates, 3);
  assert.equal(r2.chat.messageCount, 4);
  assert.equal(r2.chat.imports.length, 2);
  const msgs = await loadChatMessages(s, r1.chat.id);
  assert.equal(msgs.length, 4);
  assert.equal(msgs[3].text, 'עוד הודעה');
  assert.equal(msgs[2].fileMissing, true);
  await updateMessage(s, msgs[0].chunkId, msgs[0].k, { taskId: 'T1' });
  assert.equal((await loadChatMessages(s, r1.chat.id))[0].taskId, 'T1');
});

test('ייבוא: txt + קבצי מדיה נפרדים (שיתוף מאנדרואיד); שמירת מסמכים דורשת פרויקט', async () => {
  const s = fresh();
  const files = [
    new File([ANDROID_HE], 'WhatsApp Chat with משה כהן.txt', { type: 'text/plain' }),
    new File([Buffer.from([1, 2, 3])], 'IMG-20261201-WA0001.jpg', { type: 'image/jpeg' }),
  ];
  const source = await sourceFromFiles(files);
  assert.equal(source.suggestedTitle, 'משה כהן');
  const parsed = parseChat(source.text, { fileNames: new Set(source.media.keys()) });
  await assert.rejects(() => importChat(s, { source, parsed, saveDocs: true }), /פרויקט/);
  const r = await importChat(s, { source, parsed });
  assert.equal(r.mediaSaved, 1);
  assert.equal(r.docsCreated, 0);
  await assert.rejects(() => sourceFromFiles([new File([Buffer.from([1])], 'a.jpg')]), /txt/);
  await assert.rejects(() => importChat(s, { source, parsed: parseChat('שום דבר') }), /לא נמצאו הודעות/);
});
