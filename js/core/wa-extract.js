/**
 * חילוץ פרטי לקוח משיחת WhatsApp — בלי AI ובלי לשמור את השיחה.
 * מקבל את הפלט של parseChat ומחזיר הצעה: שם, טלפונים, מיילים, ח.פ., קישורים וקבצים שהלקוח שלח.
 * הכול כאן פונקציות טהורות (נבדק ב-tests/wa-extract.test.js).
 */

const MARKS = /[‎‏‪-‮⁦-⁩]/g;
const clean = (s) => String(s || '').replace(MARKS, '').trim();

/** טלפון ישראלי בכל כתיב (050-1234567, 0501234567, +972 50 123 4567, 03-1234567) → 050-1234567 */
const RE_IL_PHONE = /(?:\+?972[\s-]?|\b0)(5\d|7\d|[2-489])[\s-]?(\d{3})[\s-]?(\d{4})\b/g;
/** טלפון בינלאומי אחר (+86 138 1234 5678) */
const RE_INTL_PHONE = /\+(?!972)\d[\d\s-]{7,16}\d/g;
const RE_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const RE_COMPANY = /(?:ח\.?\s?פ\.?|ע\.?\s?מ\.?|עוסק\s*(?:מורשה|פטור)?|מס['׳]?\s*עוסק|ח״פ)\s*[:\-]?\s*(\d{8,9})/g;
const RE_URL = /https?:\/\/[^\s<>"]+/g;

export function normalizeIlPhone(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  let local = d.startsWith('972') ? `0${d.slice(3)}` : d;
  if (!/^0\d{8,9}$/.test(local)) return null;
  return local.length === 10 ? `${local.slice(0, 3)}-${local.slice(3)}` : `${local.slice(0, 2)}-${local.slice(2)}`;
}

const looksLikePhone = (s) => /^[+\d\s\-()]{9,}$/.test(clean(s));

/** הצד של הלקוח: כל המשתתפים חוץ ממני. אם לא ידוע מי אני — המשתתף שתואם לשם השיחה, אחרת הראשון שאינו אני. */
export function pickCustomerSide(participants, { myName = null, title = '' } = {}) {
  const names = participants.map((p) => p.name).filter((n) => n !== myName);
  const t = clean(title).toLowerCase();
  const main = names.find((n) => clean(n).toLowerCase() === t) || names[0] || null;
  return { main, all: names };
}

function addUnique(list, value, extra = {}) {
  if (!value) return;
  const hit = list.find((x) => x.value === value);
  if (hit) { hit.count++; return; }
  list.push({ value, count: 1, ...extra });
}

/**
 * @param parsed  הפלט של parseChat
 * @param opts.myName  השם שלי בשיחה (כדי לא לחלץ את הטלפון/המייל שלי כפרטי לקוח)
 * @param opts.title   שם השיחה (בדרך כלל שם הלקוח, או מספר הטלפון שלו)
 */
export function extractBasics(parsed, { myName = null, title = '' } = {}) {
  const side = pickCustomerSide(parsed.participants || [], { myName, title });
  const fromCustomer = (m) => m.sender && m.sender !== myName && m.kind !== 'system';
  const phones = []; const emails = []; const companyIds = []; const links = []; const files = [];

  // שם השיחה / שם השולח הוא לפעמים מספר טלפון (איש קשר שלא שמור)
  for (const cand of [title, side.main]) {
    if (cand && looksLikePhone(cand)) addUnique(phones, normalizeIlPhone(cand) || clean(cand), { from: 'שם השיחה' });
  }

  for (const m of parsed.messages || []) {
    if (m.kind === 'system' || !m.sender) continue;
    const mine = !fromCustomer(m);
    if (m.kind === 'media' && m.file && !mine) files.push({ file: m.file, at: m.at, sender: m.sender, caption: m.text || '' });
    const text = clean(m.text);
    if (!text) continue;
    // הטלפון והמייל שלי (בחתימה שלי) לא שייכים ללקוח
    if (mine) continue;
    for (const x of text.matchAll(RE_IL_PHONE)) addUnique(phones, normalizeIlPhone(x[0]), { from: m.sender });
    for (const x of text.matchAll(RE_INTL_PHONE)) addUnique(phones, x[0].replace(/\s+/g, ' '), { from: m.sender });
    for (const x of text.matchAll(RE_EMAIL)) addUnique(emails, x[0].toLowerCase(), { from: m.sender });
    for (const x of text.matchAll(RE_COMPANY)) addUnique(companyIds, x[1], { from: m.sender });
    for (const x of text.matchAll(RE_URL)) addUnique(links, x[0].replace(/[).,]+$/, ''), { from: m.sender });
  }

  const byCount = (a, b) => b.count - a.count;
  phones.sort(byCount); emails.sort(byCount);
  const name = side.main && !looksLikePhone(side.main) ? clean(side.main) : (title && !looksLikePhone(title) ? clean(title) : '');
  return {
    customer: {
      name,
      phone: phones[0]?.value || '',
      email: emails[0]?.value || '',
      companyId: companyIds[0]?.value || '',
    },
    phones, emails, companyIds, links, files,
    customerSenders: side.all,
    firstAt: parsed.firstAt || null, lastAt: parsed.lastAt || null,
    messageCount: (parsed.messages || []).filter((m) => m.kind !== 'system').length,
  };
}

/**
 * טקסט מקוצר של השיחה לשליחה ל-AI: שורה לכל הודעה, בלי הודעות מערכת, עם סימון "אני"/"לקוח".
 * חותך מההתחלה (שומר את ההודעות האחרונות) אם השיחה ארוכה מדי.
 */
export function chatForAi(parsed, { myName = null, maxChars = 60000 } = {}) {
  const lines = [];
  for (const m of parsed.messages || []) {
    if (m.kind === 'system' || m.kind === 'deleted' || !m.sender) continue;
    const who = m.sender === myName ? 'אני' : m.sender;
    const body = m.kind === 'media' ? `[קובץ: ${m.file}]${m.text ? ` ${m.text}` : ''}` : m.kind === 'omitted' ? '[מדיה שלא יוצאה]' : m.text;
    lines.push(`${m.at.slice(0, 16).replace('T', ' ')} | ${who}: ${clean(body)}`);
  }
  let out = lines.join('\n');
  if (out.length > maxChars) out = `…\n${out.slice(out.length - maxChars)}`;
  return out;
}

/* ───── ניתוח עם Claude (העתק-הדבק, בלי עלות) ───── */

const EMPTY_AI = () => ({
  customer: { name: '', businessName: '', contactName: '', phone: '', email: '', city: '', address: '', companyId: '' },
  project: null, requests: [], tasks: [], relevantFiles: [], summary: '', supplier: null, deal: null,
});

/** הוראות + השיחה, להדבקה באפליקציית Claude. התשובה המבוקשת: JSON אחד. */
export function buildClaudePrompt(chatText, { files = [], today = '', party = 'customer' } = {}) {
  if (party === 'supplier') return supplierPrompt(chatText, { files, today });
  return `אני מנהל עסק של ייבוא ותיווך מול ספקים בסין. למטה שיחת WhatsApp עם לקוח (השורות שמסומנות "אני" הן שלי).
חלץ ממנה את המידע לעבודה, והחזר JSON אחד בלבד בתוך בלוק \`\`\`json, בלי שום טקסט נוסף, במבנה הזה:

{
  "customer": { "name": "", "businessName": "", "contactName": "", "phone": "", "email": "", "city": "", "address": "", "companyId": "" },
  "project": { "name": "", "productType": "", "plannedQty": null, "dueAt": "", "description": "" },
  "requests": [ { "title": "", "description": "" } ],
  "tasks": [ { "title": "", "dueAt": "" } ],
  "relevantFiles": [ "" ],
  "summary": ""
}

כללים:
- customer: רק פרטים של הלקוח, לא שלי. שדה שלא מופיע בשיחה נשאר "".
- project: מה הלקוח רוצה לייצר או להזמין. name הוא שם קצר לפרויקט, plannedQty הוא מספר (בלי פסיקים) או null, ו-description מרכז את כל המפרט: מידות, חומרים, צבעים, הדפסה, אריזה, מחיר יעד, תקציב ומטבע. אם אין בקשה למוצר: null.
- requests: דרישות ספציפיות של הלקוח שצריך לוודא מול הספק (למשל צבע, לוגו או תקן). title קצר.
- tasks: מה אני צריך לעשות בעקבות השיחה (למשל לשלוח הצעת מחיר או לבקש דוגמה). dueAt בפורמט YYYY-MM-DD אם נאמר תאריך, אחרת "". היום ${today || 'לא ידוע'}.
- relevantFiles: שמות הקבצים מהשיחה שקשורים למוצר (תמונות, שרטוטים, לוגו). לא כולל מדבקות או תמונות לא קשורות.
- summary: 2-3 משפטים בעברית על מה הלקוח רוצה ומה מצב השיחה.
${files.length ? `\nקבצים שהלקוח שלח: ${files.join(', ')}\n` : ''}
השיחה:
${chatText}`;
}

function supplierPrompt(chatText, { files, today }) {
  return `אני מנהל עסק של ייבוא ותיווך מול ספקים בסין. למטה שיחת WhatsApp עם ספק (השורות שמסומנות "אני" הן שלי).
חלץ ממנה את המידע לעבודה, והחזר JSON אחד בלבד בתוך בלוק \`\`\`json, בלי שום טקסט נוסף, במבנה הזה:

{
  "supplier": { "nameEn": "", "nameZh": "", "contactName": "", "phone": "", "wechat": "", "email": "", "city": "", "address": "", "website": "", "alibabaUrl": "" },
  "deal": { "product": "", "samplePrice": "", "sampleLeadDays": null, "unitPrice": "", "quantity": null, "productionLeadDays": null, "currency": "", "moq": null, "shipping": "", "openIssues": "" },
  "tasks": [ { "title": "", "dueAt": "" } ],
  "relevantFiles": [ "" ],
  "summary": ""
}

כללים:
- supplier: פרטי הספק בלבד, לא שלי. nameEn הוא שם החברה באנגלית, ואם הוא לא ידוע, שם איש הקשר. שדה שלא מופיע נשאר "".
- deal: התנאים האחרונים שסוכמו או הוצעו. מחירים כטקסט עם המספר כפי שנכתב (למשל "0.1"), currency כמו USD או CNY, וימים ומספרים כמספר או null. shipping: מה נאמר על משלוח ועלויות. openIssues: מה עדיין פתוח או מחכה לתשובה.
- tasks: מה אני צריך לעשות בעקבות השיחה. dueAt בפורמט YYYY-MM-DD אם נאמר תאריך, אחרת "". היום ${today || 'לא ידוע'}.
- relevantFiles: שמות הקבצים מהשיחה שחשוב לשמור (הצעות מחיר, packing list, תמונות דוגמה, קבצי עיצוב). לא כולל מדבקות.
- summary: 2-4 משפטים בעברית על מצב העבודה מול הספק.
${files.length ? `\nקבצים בשיחה: ${files.join(', ')}\n` : ''}
השיחה:
${chatText}`;
}

const str = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : '');

/** קורא את התשובה שהודבקה מ-Claude (גם אם יש מסביב טקסט או ```json). זורק שגיאה בעברית אם אין JSON תקין. */
export function parseClaudeAnswer(text) {
  const raw = String(text || '');
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  let body = fenced ? fenced[1] : raw;
  const a = body.indexOf('{'); const b = body.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('לא נמצאה תשובה מתאימה. העתיקו את כל התשובה של Claude, כולל הסוגריים המסולסלים { }.');
  body = body.slice(a, b + 1).replace(/[“”]/g, '"');
  let j;
  try { j = JSON.parse(body); } catch { throw new Error('התשובה לא שלמה או לא תקינה. בקשו מ-Claude: "החזר רק את ה-JSON", והעתיקו שוב.'); }
  const out = EMPTY_AI();
  const c = j.customer || {};
  for (const k of Object.keys(out.customer)) out.customer[k] = str(c[k]);
  if (out.customer.phone) out.customer.phone = normalizeIlPhone(out.customer.phone) || out.customer.phone;
  if (out.customer.email) out.customer.email = out.customer.email.toLowerCase();
  const p = j.project;
  if (p && (str(p.name) || str(p.description) || str(p.productType))) {
    const qty = Number(String(p.plannedQty ?? '').replace(/[^\d.]/g, ''));
    out.project = { name: str(p.name) || str(p.productType) || 'פרויקט חדש', productType: str(p.productType), plannedQty: qty > 0 ? Math.round(qty) : null, dueAt: isoDate(p.dueAt), description: str(p.description) };
  }
  out.requests = (Array.isArray(j.requests) ? j.requests : []).map((r) => ({ title: str(r?.title), description: str(r?.description) })).filter((r) => r.title);
  out.tasks = (Array.isArray(j.tasks) ? j.tasks : []).map((t) => ({ title: str(t?.title), dueAt: isoDate(t?.dueAt) })).filter((t) => t.title);
  out.relevantFiles = (Array.isArray(j.relevantFiles) ? j.relevantFiles : []).map(str).filter(Boolean);
  out.summary = str(j.summary);
  if (j.supplier) {
    out.supplier = {};
    for (const k of SUPPLIER_KEYS) out.supplier[k] = str(j.supplier[k]);
    if (out.supplier.phone) out.supplier.phone = normalizeIlPhone(out.supplier.phone) || out.supplier.phone;
    if (out.supplier.email) out.supplier.email = out.supplier.email.toLowerCase();
  }
  if (j.deal && typeof j.deal === 'object') {
    const d = j.deal; const num = (v) => { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return n > 0 ? n : null; };
    out.deal = { product: str(d.product), samplePrice: str(d.samplePrice), sampleLeadDays: num(d.sampleLeadDays), unitPrice: str(d.unitPrice),
      quantity: num(d.quantity), productionLeadDays: num(d.productionLeadDays), currency: str(d.currency).toUpperCase(), moq: num(d.moq), shipping: str(d.shipping), openIssues: str(d.openIssues) };
  }
  return out;
}

export const SUPPLIER_KEYS = ['nameEn', 'nameZh', 'contactName', 'phone', 'wechat', 'email', 'city', 'address', 'website', 'alibabaUrl'];

/** התנאים מהספק כשורות טקסט בעברית (לסיכום שנשמר ביומן התקשורת) */
export function dealLines(d) {
  if (!d) return [];
  const cur = d.currency ? ` ${d.currency}` : '';
  return [
    d.product && `מוצר: ${d.product}`,
    d.samplePrice && `דוגמה: ${d.samplePrice}${cur}${d.sampleLeadDays ? ` · ${d.sampleLeadDays} ימים` : ''}`,
    d.unitPrice && `מחיר ליחידה: ${d.unitPrice}${cur}${d.quantity ? ` לכמות ${d.quantity.toLocaleString('en-US')}` : ''}${d.productionLeadDays ? ` · ייצור ${d.productionLeadDays} ימים` : ''}`,
    d.moq && `MOQ: ${d.moq.toLocaleString('en-US')}`,
    d.shipping && `משלוח: ${d.shipping}`,
    d.openIssues && `פתוח: ${d.openIssues}`,
  ].filter(Boolean);
}

const HEBREW = /[\u0590-\u05FF]/; const CJK = /[\u3400-\u9FFF]/;
/** ניחוש: ספק (שם בסינית, או שהצד השני כותב כמעט רק באנגלית) או לקוח */
export function guessParty(parsed, { myName = null, title = '' } = {}) {
  const side = pickCustomerSide(parsed.participants || [], { myName, title });
  if (side.all.some((n) => CJK.test(n)) || CJK.test(title)) return 'supplier';
  const texts = (parsed.messages || []).filter((m) => m.kind === 'text' && m.sender && m.sender !== myName && side.all.includes(m.sender)).map((m) => m.text);
  if (texts.length < 3) return 'customer';
  const latinOnly = texts.filter((t) => /[A-Za-z]/.test(t) && !HEBREW.test(t)).length;
  return latinOnly / texts.length >= 0.6 ? 'supplier' : 'customer';
}

/** ספק קיים שמתאים: טלפון / WhatsApp, מייל, WeChat, ואז שם באנגלית */
export function findExistingSupplier(suppliers, s) {
  const ph = digits(s.phone);
  if (ph.length >= 8) { const hit = suppliers.find((x) => [x.phone, x.whatsapp].some((v) => digits(v) === ph)); if (hit) return hit; }
  if (s.email) { const hit = suppliers.find((x) => (x.email || '').toLowerCase() === s.email.toLowerCase()); if (hit) return hit; }
  if (s.wechat) { const hit = suppliers.find((x) => (x.wechat || '').toLowerCase() === s.wechat.toLowerCase()); if (hit) return hit; }
  const n = clean(s.nameEn).toLowerCase();
  return (n && suppliers.find((x) => clean(x.nameEn).toLowerCase() === n)) || null;
}

/** מיזוג: מה ש-Claude מצא גובר, ומה שחסר נלקח מהזיהוי הבסיסי */
export function mergeCustomer(basic, ai) {
  const out = { ...basic };
  for (const [k, v] of Object.entries(ai || {})) if (v) out[k] = v;
  return out;
}

const digits = (s) => String(s || '').replace(/\D/g, '').replace(/^972/, '0');

/** לקוח קיים שמתאים: לפי טלפון, אחר כך מייל, אחר כך שם זהה */
export function findExistingCustomer(customers, c) {
  const ph = digits(c.phone);
  if (ph.length >= 9) {
    const hit = customers.find((x) => [x.phone, x.whatsapp].some((v) => digits(v) === ph));
    if (hit) return hit;
  }
  if (c.email) {
    const hit = customers.find((x) => (x.email || '').toLowerCase() === c.email.toLowerCase());
    if (hit) return hit;
  }
  const n = clean(c.name).toLowerCase();
  return (n && customers.find((x) => clean(x.name).toLowerCase() === n)) || null;
}
