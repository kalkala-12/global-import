/**
 * פענוח קובצי "ייצוא צ'אט" של WhatsApp — טהור (ללא DOM), נבדק ב-tests/whatsapp.test.js.
 *
 * פורמטים נתמכים:
 *   אייפון:   [27/11/2026, 10:15:32] משה: טקסט           (גם עם סימני כיוון ‎U+200E)
 *   אנדרואיד: 27/11/2026, 10:15 - משה: טקסט   ·   27.11.26, 10:15 - …   ·   11/27/26, 10:15 AM - …
 *   העתקה מהאפליקציה: [10:15, 27/11/2026] משה: טקסט
 * תאריך: יום/חודש או חודש/יום (מזוהה אוטומטית, ברירת מחדל ישראלית יום/חודש), שנה 2 או 4 ספרות, 12/24 שעות.
 * הודעה רב-שורתית: כל שורה שאינה פותחת הודעה מצטרפת להודעה הקודמת.
 *
 * הודעה: { at: 'YYYY-MM-DDTHH:mm:ss' (שעה מקומית של המכשיר), sender, text, kind, file?, edited?, k }
 *   kind: text | media | omitted | deleted | system
 */

const MARKS = /[‎‏‪-‮⁦-⁩﻿]/g;
const stripMarks = (s) => s.replace(MARKS, '');

const DATE = '(\\d{1,4})[./-](\\d{1,2})[./-](\\d{1,4})\\.?';
const TIME = '(\\d{1,2})[:.](\\d{2})(?:[:.](\\d{2}))?(?:\\s*([AaPp]\\.?\\s?[Mm]\\.?|לפנה["״\'׳]?צ|אחה["״\'׳]?צ|בבוקר|בערב|אחר הצהריים))?';
const RE_IOS = new RegExp(`^\\[${DATE},?\\s+${TIME}\\]\\s?(.*)$`);
const RE_ANDROID = new RegExp(`^${DATE},?\\s+${TIME}\\s?[-–]\\s(.*)$`);
const RE_COPY = new RegExp(`^\\[${TIME},\\s+${DATE}\\]\\s?(.*)$`);

const RE_SENDER = /^([^:\n]{1,80}?):\s?([\s\S]*)$/;

/** הודעות מערכת (גם כשמופיעות "בשם" הצ'אט, כמו באייפון) */
const RE_SYSTEM_STRONG = /(end-to-end encrypted|מוצפנות מקצה לקצה|security code|קוד האבטחה|disappearing messages|הודעות זמניות|business account|חשבון עסקי)/i;

const RE_DELETED = /^(This message was deleted|You deleted this message|ההודעה (הזו )?נמחקה|מחקת (את )?ההודעה( הזו| הזאת)?)\.?$/i;
const RE_EDITED = /\s*<(This message was edited|ההודעה נערכה|הודעה זו נערכה)>\s*$/i;
const RE_OMITTED = /^<?\s*(Media omitted|המדיה לא נכללה|המדיה הושמטה|מדיה הושמטה|(image|video|audio|sticker|GIF|document|Contact card|voice message) omitted|(התמונה|הסרטון|השמע|האודיו|ההקלטה|המדבקה|המסמך|ה-?GIF|כרטיס איש הקשר|הודעה קולית) הושמט(ה)?)\s*>?$/i;
/** אייפון: <attached: 00000012-PHOTO-2026-11-27-10-15-32.jpg>  ·  <מצורף: …> */
const RE_ATTACH_IOS = /<\s*(?:attached|מצורף|מצורפת|קובץ מצורף|adjunto|anexo|allegato|angehängt|pièce jointe|joint)\s*:\s*([^<>]+?)\s*>/i;
/** אנדרואיד: IMG-20261127-WA0001.jpg (file attached)  ·  (הקובץ מצורף) */
const RE_ATTACH_ANDROID = /^(.+?\.[A-Za-z0-9]{1,6})\s+\((?:file attached|הקובץ מצורף|קובץ מצורף|מצורף|archivo adjunto|arquivo anexado|fichier joint|Datei angehängt)\)\s*$/i;

const EXT_KIND = {
  image: ['jpg', 'jpeg', 'png', 'gif', 'heic', 'heif', 'bmp'],
  sticker: ['webp'],
  video: ['mp4', 'mov', '3gp', 'm4v', 'avi', 'mkv'],
  audio: ['opus', 'ogg', 'm4a', 'mp3', 'aac', 'amr', 'wav'],
  contact: ['vcf'],
};
const MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', bmp: 'image/bmp',
  mp4: 'video/mp4', mov: 'video/quicktime', '3gp': 'video/3gpp', m4v: 'video/mp4',
  opus: 'audio/ogg', ogg: 'audio/ogg', m4a: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', amr: 'audio/amr', wav: 'audio/wav',
  pdf: 'application/pdf', txt: 'text/plain', vcf: 'text/vcard', zip: 'application/zip',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ai: 'application/postscript', eps: 'application/postscript', psd: 'image/vnd.adobe.photoshop', svg: 'image/svg+xml', cdr: 'application/vnd.corel-draw',
};
const ext = (name = '') => (name.match(/\.([A-Za-z0-9]{1,6})$/)?.[1] || '').toLowerCase();
export const mimeOf = (name) => MIME[ext(name)] || 'application/octet-stream';
export function fileKind(name = '') {
  const e = ext(name);
  if (/^STK-/i.test(name) || /-STICKER-/i.test(name)) return 'sticker';
  for (const [k, list] of Object.entries(EXT_KIND)) if (list.includes(e)) return k;
  return 'document';
}

const pad = (n, l = 2) => String(n).padStart(l, '0');

function matchHeader(line) {
  let m = RE_IOS.exec(line);
  if (m) return { fmt: 'ios', d: [m[1], m[2], m[3]], t: [m[4], m[5], m[6], m[7]], rest: m[8] };
  m = RE_ANDROID.exec(line);
  if (m) return { fmt: 'android', d: [m[1], m[2], m[3]], t: [m[4], m[5], m[6], m[7]], rest: m[8] };
  m = RE_COPY.exec(line);
  if (m) return { fmt: 'copy', d: [m[5], m[6], m[7]], t: [m[1], m[2], m[3], m[4]], rest: m[8] };
  return null;
}

/** זיהוי סדר התאריך: ymd / dmy / mdy. ambiguous = אי אפשר לדעת מהקובץ (כל הימים ≤ 12) */
export function detectDateOrder(triplets) {
  if (triplets.some(([a]) => a.length === 4)) return { order: 'ymd', ambiguous: false };
  if (triplets.some(([a]) => Number(a) > 12)) return { order: 'dmy', ambiguous: false };
  if (triplets.some(([, b]) => Number(b) > 12)) return { order: 'mdy', ambiguous: false };
  return { order: 'dmy', ambiguous: triplets.length > 0 };
}

function toIso(d, t, order) {
  let y; let mo; let da;
  if (order === 'ymd') [y, mo, da] = d; else if (order === 'mdy') [mo, da, y] = d; else [da, mo, y] = d;
  y = Number(y); if (y < 100) y += 2000;
  mo = Number(mo); da = Number(da);
  let hh = Number(t[0]);
  const ap = (t[3] || '').replace(/[.\s]/g, '').toLowerCase();
  const pm = ap === 'pm' || /^אחה/.test(ap) || ap === 'בערב' || ap === 'אחרהצהריים';
  const am = ap === 'am' || /^לפנה/.test(ap) || ap === 'בבוקר';
  if (pm && hh < 12) hh += 12;
  if (am && hh === 12) hh = 0;
  if (!(mo >= 1 && mo <= 12 && da >= 1 && da <= 31 && hh <= 23)) return null;
  return `${y}-${pad(mo)}-${pad(da)}T${pad(hh)}:${pad(Number(t[1]))}:${pad(Number(t[2] || 0))}`;
}

/** מפתח יציב להודעה — לזיהוי הודעות שכבר יובאו כשמייבאים שוב את אותה שיחה */
export function messageKey(m) {
  const s = `${m.at}|${m.sender || ''}|${m.file || ''}|${m.text || ''}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + s.length.toString(36);
}

function classify(msg, fileNames) {
  let text = msg.text;
  if (RE_EDITED.test(text)) { msg.edited = true; text = text.replace(RE_EDITED, ''); }
  text = text.replace(/^\s+/, '');
  const first = stripMarks(text.split('\n')[0]).trim();
  const ios = RE_ATTACH_IOS.exec(stripMarks(text));
  const android = RE_ATTACH_ANDROID.exec(first);
  const known = fileNames && [...fileNames].find((n) => first === n || first.startsWith(`${n} `));
  if (!msg.sender) msg.kind = 'system';
  else if (RE_SYSTEM_STRONG.test(first)) msg.kind = 'system';
  else if (ios || android || known) {
    msg.kind = 'media';
    msg.file = (ios?.[1] || android?.[1] || known).trim();
    // כיתוב לתמונה: מה שנשאר אחרי הסרת שם הקובץ
    // באייפון מסמך נראה כך: "Invoice.pdf • 3 pages <attached: …>" — את שורת התיאור מסירים
    text = ios ? stripMarks(text).replace(RE_ATTACH_IOS, '').replace(/^[^\n]*\.[A-Za-z0-9]{1,6}\s*•[^\n]*$/m, '').trim()
      : text.split('\n').slice(1).join('\n').trim();
  } else if (RE_OMITTED.test(first) && !text.includes('\n')) { msg.kind = 'omitted'; text = ''; }
  else if (RE_DELETED.test(first)) { msg.kind = 'deleted'; text = ''; }
  else msg.kind = 'text';
  msg.text = msg.kind === 'system' ? stripMarks(text).trim() : text.replace(/^[‎‏]+/, '').trimEnd();
  return msg;
}

/**
 * פענוח טקסט ייצוא.
 * opts.dateOrder: 'dmy' | 'mdy' | 'ymd' — לכפות סדר (כשהזיהוי האוטומטי לא חד-משמעי)
 * opts.fileNames: Set של שמות קבצים שבקובץ ה-ZIP — מזהה קבצים מצורפים גם בפורמטים לא מוכרים
 */
export function parseChat(raw, { dateOrder = null, fileNames = null } = {}) {
  const lines = String(raw || '').replace(/\r\n?/g, '\n').replace(/^﻿/, '').split('\n');
  const heads = [];
  let current = null;
  let skipped = 0;
  const rawMsgs = [];
  for (const line of lines) {
    const hd = matchHeader(stripMarks(line).replace(/^\s+/, ''));
    if (hd) {
      current = { hd, body: hd.rest };
      rawMsgs.push(current);
      heads.push(hd);
    } else if (current) current.body += `\n${line}`;
    else if (line.trim()) skipped++;
  }
  const det = detectDateOrder(heads.map((x) => x.d));
  const order = dateOrder || det.order;
  const fmtCount = {};
  for (const x of heads) fmtCount[x.fmt] = (fmtCount[x.fmt] || 0) + 1;
  const format = Object.entries(fmtCount).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  const messages = [];
  const seen = new Map();
  for (const { hd, body } of rawMsgs) {
    const at = toIso(hd.d, hd.t, order);
    if (!at) { skipped++; continue; }
    const clean = body.replace(/^[‎‏\s]+/, '');
    const sm = RE_SENDER.exec(clean);
    let sender = null; let text = clean;
    // שם שולח לא מכיל מרכאות (מגן מהודעות מערכת כמו: X changed the subject to "a: b")
    if (sm && !/["“”״]/.test(sm[1]) && !RE_SYSTEM_STRONG.test(sm[1])) { sender = stripMarks(sm[1]).trim(); text = sm[2]; }
    const msg = classify({ at, sender, text }, fileNames);
    // שתי הודעות זהות באותה שנייה — מקבלות מפתח שונה
    const base = messageKey(msg);
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    msg.k = n ? `${base}.${n}` : base;
    messages.push(msg);
  }

  const counts = new Map();
  for (const m of messages) if (m.sender && m.kind !== 'system') counts.set(m.sender, (counts.get(m.sender) || 0) + 1);
  const participants = [...counts].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
  const dated = messages.map((m) => m.at).sort();
  return {
    format, dateOrder: order, dateOrderAmbiguous: !dateOrder && det.ambiguous,
    messages, participants, skippedLines: skipped,
    firstAt: dated[0] || null, lastAt: dated[dated.length - 1] || null,
    mediaFiles: messages.filter((m) => m.kind === 'media').map((m) => m.file),
    omittedCount: messages.filter((m) => m.kind === 'omitted').length,
  };
}

/** האם הטקסט נראה כמו ייצוא / העתקה של WhatsApp (לפחות שתי שורות פתיחה, או אחת בקובץ קצר) */
export function looksLikeChat(raw) {
  const lines = String(raw || '').split(/\r?\n/).slice(0, 60);
  const n = lines.filter((l) => matchHeader(stripMarks(l).trim())).length;
  return n >= 2 || (n === 1 && lines.filter((l) => l.trim()).length <= 3);
}

/** שם השיחה משם הקובץ: "WhatsApp Chat with Lin.txt" · "WhatsApp Chat - Lin.zip" · "צ'אט WhatsApp עם Lin.txt" */
export function chatTitleFromFileName(name = '') {
  const base = name.split(/[\\/]/).pop().replace(/\.(txt|zip)$/i, '').replace(/\s*\(\d+\)$/, '').trim();
  if (/^_?chat$/i.test(base)) return '';
  return base
    .replace(/^WhatsApp\s+Chat\s*(with|-|–)\s*/i, '')
    .replace(/^(צ['׳]?אט|שיחת|צ׳אט)\s+(WhatsApp|וואטסאפ|ווטסאפ)\s+(עם|-)\s*/i, '')
    .replace(/^(WhatsApp|וואטסאפ)\s*[-–]\s*/i, '')
    .trim();
}

/** ניחוש "מי אני": בשיחה של שניים — מי שאינו שם השיחה */
export function guessMe(participants, title) {
  if (participants.length !== 2 || !title) return null;
  const norm = (s) => s.replace(MARKS, '').replace(/[\s\-+()]/g, '').toLowerCase();
  const t = norm(title);
  const other = participants.find((p) => norm(p.name) === t);
  return other ? participants.find((p) => p !== other).name : null;
}

/** הודעות חדשות בלבד (לפי מפתח) — לייבוא חוזר של שיחה מעודכנת */
export function newMessagesOnly(existingKeys, incoming) {
  const have = existingKeys instanceof Set ? existingKeys : new Set(existingKeys);
  return incoming.filter((m) => !have.has(m.k));
}

/** חלוקה למקטעים לשמירה (מסמך Firestore מוגבל ל-1MB) */
export function chunkMessages(messages, { maxCount = 400, maxChars = 250000 } = {}) {
  const out = [];
  let cur = []; let chars = 0;
  for (const m of messages) {
    const c = (m.text || '').length + (m.sender || '').length + 120;
    if (cur.length && (cur.length >= maxCount || chars + c > maxChars)) { out.push(cur); cur = []; chars = 0; }
    cur.push(m); chars += c;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** סדר תצוגה: לפי זמן, ובאותו זמן — לפי סדר הופעה */
export function sortMessages(list) {
  return list.map((m, i) => [m, i]).sort((a, b) => (a[0].at < b[0].at ? -1 : a[0].at > b[0].at ? 1 : (a[0].i ?? a[1]) - (b[0].i ?? b[1]))).map(([m]) => m);
}

/** בחירת קובץ הצ'אט מתוך רשימת קבצים (ZIP או שיתוף של כמה קבצים) */
export function pickChatFile(names) {
  const txt = names.filter((n) => /\.txt$/i.test(n) && !n.split('/').pop().startsWith('.'));
  return txt.find((n) => /(^|\/)_chat\.txt$/i.test(n)) || txt.find((n) => /whatsapp|וואטסאפ|צ.?אט/i.test(n)) || txt[0] || null;
}
