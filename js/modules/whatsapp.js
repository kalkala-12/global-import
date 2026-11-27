/**
 * שיחות WhatsApp:
 *  - ייבוא קובץ "ייצוא צ'אט" (txt, או ZIP עם מדיה) מאייפון ומאנדרואיד, או הדבקה של הודעות שהועתקו.
 *  - קישור השיחה ללקוח / ספק / פרויקט, ותצוגה כציר זמן של שיחה.
 *  - קבצי המדיה נשמרים, ואם נבחר פרויקט — גם כמסמכים עם גרסאות.
 *  - שיתוף ישיר מהטלפון (Web Share Target, אנדרואיד) אל ‎#/whatsapp/share.
 * המערכת לא מתחברת ל-WhatsApp ולא שולחת הודעות. זה תיעוד של מה שייצאת.
 */
import { h, icon, fmtDate, fmtDateTime } from '../ui/dom.js';
import { toast, modal, setContent, emptyState, pageHeader, confirmDialog } from '../ui/components.js';
import { section, REF_LABEL } from '../ui/entity.js';
import { parseChat, looksLikeChat, guessMe, fileKind, pickChatFile } from '../core/whatsapp.js';
import { localToday } from '../core/rules.js';
import { isZip } from '../core/zip.js';
import { sourceFromFiles, importChat, loadChatMessages, findSameChat, updateMessage } from '../data/whatsapp-import.js';
import { listShares, getShare, removeShare } from '../data/share-inbox.js';
import { uploadDialog, openFile } from './documents.js';

const PAGE = 200;
const sizeLabel = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round((b || 0) / 1024))}KB`);
const dayLabel = (at) => fmtDate(at);
const timeOf = (at) => (at || '').slice(11, 16);
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** כתובות Blob שנוצרו במסך — משוחררות כשעוברים מסך */
const urls = new Set();
const blobUrl = (blob) => { const u = URL.createObjectURL(blob); urls.add(u); return u; };
window.addEventListener('hashchange', () => { for (const u of urls) URL.revokeObjectURL(u); urls.clear(); });

async function linkOptions(store) {
  const [customers, suppliers, projects] = await Promise.all([store.list('customers'), store.list('suppliers'), store.list('projects')]);
  const by = (f) => (a, b) => (f(a) < f(b) ? -1 : 1);
  return {
    customers: customers.sort(by((r) => r.name || '')),
    suppliers: suppliers.sort(by((r) => REF_LABEL.suppliers(r) || '')),
    projects: projects.sort(by((r) => r.number || '')).reverse(),
  };
}

/** בחירת קישור: צד (לקוח / ספק / ללא), הרשומה, ופרויקט */
function linkPicker(opts, values = {}) {
  const sel = (id, items, label, current, empty) => h('select', { id }, h('option', { value: '' }, empty),
    items.map((r) => h('option', { value: r.id, selected: r.id === current || null }, label(r))));
  const party = h('select', { id: 'wa-party' },
    [['customer', 'לקוח'], ['supplier', 'ספק'], ['', 'ללא (רק פרויקט / לא מקושר)']].map(([k, l]) => h('option', { value: k, selected: (values.partyType ?? 'customer') === k || null }, l)));
  const customer = sel('wa-customer', opts.customers, REF_LABEL.customers, values.customerId, '— בחירת לקוח —');
  const supplier = sel('wa-supplier', opts.suppliers, REF_LABEL.suppliers, values.supplierId, '— בחירת ספק —');
  const project = sel('wa-project', opts.projects, REF_LABEL.projects, values.projectId, '— ללא פרויקט —');
  const field = (lbl, el) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, lbl), el);
  const fc = field('לקוח', customer); const fs = field('ספק', supplier);
  const sync = () => { fc.hidden = party.value !== 'customer'; fs.hidden = party.value !== 'supplier'; };
  party.addEventListener('change', sync);
  project.addEventListener('change', () => {
    const p = opts.projects.find((x) => x.id === project.value);
    if (p?.customerId && party.value === 'customer' && !customer.value) customer.value = p.customerId;
  });
  sync();
  const el = h('div', { class: 'form-grid' }, field('השיחה היא עם', party), fc, fs, field('פרויקט', project));
  return {
    el, project,
    value: () => ({
      partyType: party.value || null,
      customerId: party.value === 'customer' ? customer.value || null : null,
      supplierId: party.value === 'supplier' ? supplier.value || null : null,
      projectId: project.value || null,
    }),
  };
}

function linkChips(chat, refs) {
  const chips = [];
  const add = (coll, id, route, prefix) => {
    const r = id && refs[coll]?.get(id);
    if (r) chips.push(h('a', { class: 'chip', href: `#/${route}/${id}` }, `${prefix}: ${REF_LABEL[coll](r)}`));
  };
  add('customers', chat.customerId, 'customers', 'לקוח');
  add('suppliers', chat.supplierId, 'suppliers', 'ספק');
  add('projects', chat.projectId, 'projects', 'פרויקט');
  return chips.length ? h('div', { class: 'chips' }, chips) : h('span', { class: 'badge badge-warn' }, 'לא מקושרת');
}

async function refsFor(store) {
  const out = {};
  for (const c of ['customers', 'suppliers', 'projects']) out[c] = new Map((await store.list(c, { includeArchived: true })).map((r) => [r.id, r]));
  return out;
}

/* ===================== הסבר ייצוא ושיתוף ===================== */
function howToCard() {
  const ios = isIos();
  return section('איך מעבירים שיחה מ-WhatsApp', h('div', { class: 'howto' },
    h('div', {}, h('strong', {}, 'אייפון'),
      h('ol', {},
        h('li', {}, 'ב-WhatsApp פותחים את השיחה ולוחצים על השם למעלה.'),
        h('li', {}, 'גוללים למטה ובוחרים "ייצוא צ\'אט" ← "צירוף מדיה" (או "ללא מדיה" לקובץ קטן).'),
        h('li', {}, 'בוחרים "שמירה בקבצים". נוצר קובץ ZIP.'),
        h('li', {}, 'כאן: "בחירת קבצים" ← בוחרים את ה-ZIP מתוך "קבצים".')),
      h('p', { class: 'muted small' }, 'באייפון אי אפשר לשתף ישירות מ-WhatsApp לאתר: אפל לא מאפשרת לאפליקציות רשת להופיע ברשימת השיתוף, גם אחרי "הוספה למסך הבית". לכמה הודעות בודדות: מסמנים אותן ב-WhatsApp (לחיצה ארוכה ← עוד), מעתיקים ומדביקים בתיבה למטה.')),
    h('div', {}, h('strong', {}, 'אנדרואיד'),
      h('ol', {},
        h('li', {}, 'פעם אחת: פותחים את המערכת בכרום ← תפריט ⋮ ← "התקנת אפליקציה" (או "הוספה למסך הבית").'),
        h('li', {}, 'ב-WhatsApp: בשיחה ← ⋮ ← עוד ← "ייצוא צ\'אט".'),
        h('li', {}, 'ברשימת השיתוף בוחרים "ניהול ייבוא". השיחה והקבצים נפתחים כאן ישירות.')),
      h('p', { class: 'muted small' }, 'אותו דבר עובד גם לתמונה, קובץ או הודעה בודדת: לחיצה ארוכה ← שיתוף ← "ניהול ייבוא".'))),
  { id: ios ? 'howto-ios' : 'howto' });
}

/* ===================== רשימת שיחות ===================== */
export async function renderChats(ctx) {
  const { store, view } = ctx;
  const [chats, refs, shares] = await Promise.all([store.list('whatsapp_chats'), refsFor(store), listShares().catch(() => [])]);
  chats.sort((a, b) => ((a.lastAt || '') < (b.lastAt || '') ? 1 : -1));
  const q = h('input', { type: 'search', placeholder: 'חיפוש שיחה או משתתף…', 'aria-label': 'חיפוש' });
  const listEl = h('div', { class: 'list' });
  const draw = () => {
    const t = q.value.trim().toLowerCase();
    const rows = chats.filter((c) => !t || `${c.title} ${c.participantNames || ''}`.toLowerCase().includes(t));
    setContent(listEl, rows.length ? rows.map((c) => h('a', { class: 'wa-row', href: `#/whatsapp/${c.id}` },
      h('span', { class: 'wa-avatar', 'aria-hidden': 'true' }, icon('wa', 20)),
      h('span', { class: 'cell-main' }, h('strong', { dir: 'auto' }, c.title),
        h('small', { class: 'muted' }, `${c.messageCount} הודעות${c.mediaCount ? ` · ${c.mediaCount} קבצים` : ''} · ${fmtDate(c.firstAt)}–${fmtDate(c.lastAt)}`)),
      linkChips(c, refs))) : [emptyState(chats.length ? 'לא נמצאו שיחות' : 'עדיין לא יובאו שיחות', chats.length ? null : 'מייבאים קובץ "ייצוא צ\'אט" מ-WhatsApp, ומקשרים אותו ללקוח, לספק או לפרויקט.')]);
  };
  q.addEventListener('input', draw);
  draw();
  setContent(view,
    pageHeader('שיחות WhatsApp', {
      subtitle: `${chats.length} שיחות`,
      actions: [h('a', { class: 'btn btn-primary', href: '#/whatsapp/import' }, icon('plus', 18), 'ייבוא שיחה')],
    }),
    shares.length ? h('a', { class: 'notice notice-info block-link', href: '#/whatsapp/share' }, `יש ${shares.length} פריטים ששותפו מהטלפון וממתינים לטיפול ←`) : null,
    h('div', { class: 'toolbar' }, h('label', { class: 'search-box' }, icon('search', 18), q)),
    listEl,
    h('div', { class: 'mt' }, howToCard()));
}

/* ===================== ייבוא ===================== */
export async function renderImport(ctx, query = {}) {
  const { store, view } = ctx;
  const target = query.chatId ? await store.get('whatsapp_chats', query.chatId) : null;
  const stage = h('div', {});
  const errorsEl = h('div', { class: 'form-errors', role: 'alert' });

  const filesInput = h('input', { type: 'file', multiple: true, class: 'visually-hidden', id: 'wa-files',
    accept: '.txt,.zip,text/plain,application/zip,application/x-zip-compressed,image/*,video/*,audio/*,application/pdf,.opus,.vcf' });
  const pasteBox = h('textarea', { id: 'wa-paste', rows: 5, dir: 'auto', placeholder: '[27/11/2026, 10:15:32] Lin: Hello…' });

  const start = async (files) => {
    setContent(errorsEl);
    setContent(stage, h('p', { class: 'muted' }, 'קורא את הקובץ…'));
    try {
      const source = await sourceFromFiles(files);
      await renderPreview(ctx, stage, source, { target, query });
    } catch (e) { setContent(stage); setContent(errorsEl, h('div', {}, e.message)); }
  };
  filesInput.addEventListener('change', () => { if (filesInput.files?.length) start([...filesInput.files]); });

  // הגיע משיתוף מהטלפון
  if (query.inbox) {
    const item = await getShare(query.inbox).catch(() => null);
    if (item) {
      const files = [...(item.files || [])];
      if (!files.some((f) => /\.(txt|zip)$/i.test(f.name)) && looksLikeChat(item.text)) files.push(new File([item.text], 'shared-chat.txt', { type: 'text/plain' }));
      setContent(view, pageHeader('ייבוא שיחה ששותפה', { back: '#/whatsapp/share' }), errorsEl, stage);
      await start(files);
      return;
    }
  }

  const dropZone = h('label', { class: 'dropzone', for: 'wa-files' },
    icon('file', 28), h('strong', {}, 'בחירת קבצים'),
    h('span', { class: 'muted small' }, 'קובץ ZIP מאייפון, או קובץ ‎.txt (אפשר לבחור יחד איתו גם את התמונות והקבצים)'),
    filesInput);
  ['dragover', 'dragenter'].forEach((ev) => dropZone.addEventListener(ev, (e) => { e.preventDefault(); dropZone.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => dropZone.addEventListener(ev, () => dropZone.classList.remove('over')));
  dropZone.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer?.files?.length) start([...e.dataTransfer.files]); });

  const pasteBtn = h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => {
    const text = pasteBox.value;
    if (!looksLikeChat(text)) { setContent(errorsEl, h('div', {}, 'הטקסט לא נראה כמו הודעות WhatsApp. צריך שורות בסגנון: [27/11/2026, 10:15] שם: הודעה')); return; }
    setContent(errorsEl);
    await renderPreview(ctx, stage, { text, media: new Map(), chatFileName: 'הודעות שהודבקו.txt', suggestedTitle: '' }, { target, query, pasted: true });
  } }, 'המשך עם הטקסט');

  setContent(view,
    pageHeader(target ? `עדכון שיחה · ${target.title}` : 'ייבוא שיחת WhatsApp', {
      back: target ? `#/whatsapp/${target.id}` : '#/whatsapp',
      subtitle: target ? 'מייבאים ייצוא חדש של אותה שיחה. רק הודעות שעוד לא קיימות יתווספו.' : 'הקובץ נקרא במכשיר שלך. שום דבר לא נשלח ל-WhatsApp.',
    }),
    h('section', { class: 'card' }, dropZone,
      h('details', { class: 'more-filters mt' }, h('summary', {}, 'או: הדבקת הודעות שהועתקו מ-WhatsApp'),
        h('label', { class: 'field field-full' }, h('span', { class: 'field-label' }, 'הודעות'), pasteBox), pasteBtn)),
    errorsEl, stage,
    h('div', { class: 'mt' }, howToCard()));
}

function bubble(m, chat, { onMenu, compact = false } = {}) {
  const mine = chat.myName && m.sender === chat.myName;
  if (m.kind === 'system') return h('div', { class: 'wa-system', dir: 'auto' }, m.text);
  const body = [];
  if (!mine && m.sender) body.push(h('div', { class: 'wa-sender', dir: 'auto' }, m.sender));
  if (m.kind === 'media') body.push(mediaBlock(m, compact));
  if (m.kind === 'omitted') body.push(h('div', { class: 'wa-note' }, 'קובץ שלא נכלל בייצוא'));
  if (m.kind === 'deleted') body.push(h('div', { class: 'wa-note' }, 'ההודעה נמחקה'));
  if (m.text) body.push(h('div', { class: 'wa-text', dir: 'auto' }, m.text));
  const tags = [
    m.edited ? 'נערכה' : null,
    m.taskId ? h('a', { href: `#/tasks/${m.taskId}` }, 'משימה') : null,
    m.commId ? h('a', { href: `#/comms/${m.commId}` }, 'ביומן') : null,
    m.documentId ? h('a', { href: `#/documents/${m.documentId}` }, 'מסמך') : null,
  ].filter(Boolean);
  return h('div', { class: `wa-msg ${mine ? 'mine' : ''}` },
    h('div', { class: 'wa-bubble' }, body,
      h('div', { class: 'wa-meta' },
        tags.map((t) => h('span', { class: 'wa-tag' }, t)),
        h('time', { datetime: m.at }, timeOf(m.at)),
        onMenu ? h('button', { class: 'wa-more', type: 'button', 'aria-label': 'פעולות להודעה', onclick: () => onMenu(m) }, icon('more', 16)) : null)));
}

let storeRef = null;
function mediaBlock(m, compact) {
  const kind = fileKind(m.file);
  const name = m.file.replace(/^\d{8}-/, '');
  if (!m.fileId && compact) {
    return h('div', { class: `wa-file ${m.inSource ? '' : 'missing'}`, dir: 'auto' }, icon('file', 16), h('span', {}, name), h('small', { class: 'muted' }, m.inSource ? 'יישמר בייבוא' : 'לא בקבצים שנבחרו'));
  }
  if (!m.fileId) {
    const why = m.fileTooBig ? `גדול מ-25MB (${sizeLabel(m.fileSize)}) — לא נשמר` : 'הקובץ לא היה בייצוא';
    return h('div', { class: 'wa-file missing', dir: 'auto' }, icon('file', 16), h('span', {}, name), h('small', { class: 'muted' }, why));
  }
  const open = () => storeRef && openFile(storeRef, { fileId: m.fileId, fileName: name });
  if ((kind === 'image' || kind === 'sticker') && !compact) {
    const img = h('img', { class: `wa-img ${kind}`, alt: name, loading: 'lazy', onclick: open });
    lazy(img, async () => { const b = await storeRef.getFile(m.fileId); if (b) img.src = blobUrl(b); });
    return img;
  }
  if ((kind === 'audio' || kind === 'video') && !compact) {
    const holder = h('div', { class: 'wa-file' });
    const play = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async () => {
      const b = await storeRef.getFile(m.fileId);
      if (!b) return toast('הקובץ לא נמצא', 'danger');
      setContent(holder, h(kind, { controls: true, src: blobUrl(b), class: `wa-${kind}`, autoplay: true }));
    } }, kind === 'audio' ? '▶ השמעה' : '▶ הצגת סרטון');
    setContent(holder, icon('file', 16), h('span', { dir: 'auto' }, name), h('small', { class: 'muted' }, sizeLabel(m.fileSize)), play);
    return holder;
  }
  return h('button', { class: 'wa-file', type: 'button', onclick: open }, icon('file', 16), h('span', { dir: 'auto' }, name), h('small', { class: 'muted' }, sizeLabel(m.fileSize)));
}

let observer = null;
function lazy(el, load) {
  if (!('IntersectionObserver' in window)) { load(); return; }
  observer = observer || new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { observer.unobserve(e.target); e.target.__load?.(); }
  }, { rootMargin: '400px' });
  el.__load = load;
  observer.observe(el);
}

async function renderPreview(ctx, stage, source, { target, query, pasted = false }) {
  const { store } = ctx;
  storeRef = store;
  const fileNames = new Set(source.media.keys());
  let parsed = parseChat(source.text, { fileNames });
  const opts = await linkOptions(store);
  const same = target || (await findSameChat(store, source.suggestedTitle));

  const errorsEl = h('div', { class: 'form-errors', role: 'alert' });
  const title = h('input', { type: 'text', id: 'wa-title', value: target?.title || source.suggestedTitle || '', placeholder: 'למשל: Lin Factory' });
  const order = h('select', { id: 'wa-order' }, h('option', { value: 'dmy' }, 'יום/חודש/שנה (ישראל)'), h('option', { value: 'mdy' }, 'חודש/יום/שנה (ארה"ב)'));
  const me = h('select', { id: 'wa-me' });
  const mode = h('select', { id: 'wa-mode' });
  const link = linkPicker(opts, target || same || {
    partyType: query.supplierId ? 'supplier' : (query.customerId || !query.projectId ? 'customer' : ''),
    customerId: query.customerId, supplierId: query.supplierId, projectId: query.projectId,
  });
  const saveDocs = h('input', { type: 'checkbox', id: 'wa-docs' });
  const docsField = h('label', { class: 'field field-check field-full', for: 'wa-docs' }, saveDocs,
    h('span', {}, 'לשמור כל תמונה וקובץ גם כמסמך בפרויקט (גרסה 1, עם קישור לספק / ללקוח)'),
    h('span', { class: 'field-hint' }, 'בלי פרויקט הקבצים נשמרים בתוך השיחה בלבד. אפשר תמיד לשמור קובץ בודד כמסמך מתוך השיחה.'));
  const syncDocs = () => { saveDocs.disabled = !link.project.value; if (!link.project.value) saveDocs.checked = false; };
  link.project.addEventListener('change', syncDocs);
  syncDocs();
  saveDocs.checked = !!link.project.value && source.media.size > 0;

  const summary = h('div', {});
  const sample = h('div', { class: 'wa-chat wa-sample' });

  const draw = () => {
    const parts = parsed.participants;
    const prevMe = me.value;
    setContent(me, h('option', { value: '' }, '— לא מסומן —'), parts.map((p) => h('option', { value: p.name }, `${p.name} (${p.count})`)));
    me.value = prevMe || target?.myName || same?.myName || guessMe(parts, title.value || source.suggestedTitle) || '';
    const media = parsed.messages.filter((m) => m.kind === 'media');
    const found = media.filter((m) => source.media.has(m.file.split('/').pop())).length;
    const big = media.filter((m) => (source.media.get(m.file.split('/').pop())?.size || 0) > 25 * 1024 * 1024).length;
    setContent(summary,
      h('div', { class: 'stats stats-sm' },
        stat(parsed.messages.length.toLocaleString('he-IL'), 'הודעות'),
        stat(parts.length, 'משתתפים'),
        stat(`${fmtDate(parsed.firstAt)} – ${fmtDate(parsed.lastAt)}`, 'טווח תאריכים'),
        stat(`${found}/${media.length}`, 'קבצים בייצוא')),
      parsed.messages.length ? null : h('p', { class: 'notice' }, 'לא נמצאו הודעות. ודאו שזה קובץ "ייצוא צ\'אט" של WhatsApp.'),
      media.length && found < media.length ? h('p', { class: 'notice' }, source.media.size ? `${media.length - found} קבצים מוזכרים בשיחה אבל לא נמצאו בקבצים שנבחרו.` : 'הייצוא לא כולל את הקבצים עצמם. ההודעות יובאו, וליד כל קובץ יופיע "לא היה בייצוא". לייבוא עם תמונות: "ייצוא צ\'אט" ← "צירוף מדיה".') : null,
      parsed.omittedCount ? h('p', { class: 'muted small' }, `${parsed.omittedCount} קבצים סומנו בייצוא כ"הושמטו" (WhatsApp לא כלל אותם).`) : null,
      big ? h('p', { class: 'notice' }, `${big} קבצים גדולים מ-25MB לא יישמרו (מגבלת אחסון).`) : null,
      parsed.skippedLines ? h('p', { class: 'muted small' }, `${parsed.skippedLines} שורות לא זוהו ודולגו.`) : null);
    const show = parsed.messages.length > 8 ? [...parsed.messages.slice(0, 5), null, ...parsed.messages.slice(-3)] : parsed.messages;
    const chatLike = { myName: me.value };
    setContent(sample, show.map((m) => (m ? bubble({ ...m, inSource: m.file && source.media.has(m.file.split('/').pop()) }, chatLike, { compact: true }) : h('div', { class: 'wa-day' }, '…'))));
  };
  me.addEventListener('change', draw);
  order.value = parsed.dateOrder === 'mdy' ? 'mdy' : 'dmy';
  order.addEventListener('change', () => { parsed = parseChat(source.text, { fileNames, dateOrder: order.value }); draw(); refreshMode(); });

  const refreshMode = async () => {
    if (!same) return;
    const have = new Set((await loadChatMessages(store, same.id)).map((m) => m.k));
    const n = parsed.messages.filter((m) => !have.has(m.k)).length;
    setContent(mode,
      h('option', { value: same.id }, `עדכון השיחה הקיימת "${same.title}" (${n} הודעות חדשות)`),
      target ? null : h('option', { value: '' }, 'שיחה חדשה נפרדת'));
  };
  await refreshMode();
  draw();

  const field = (lbl, el, full, hint) => h('label', { class: `field ${full ? 'field-full' : ''}` }, h('span', { class: 'field-label' }, lbl), el, hint ? h('span', { class: 'field-hint' }, hint) : null);
  const progress = h('p', { class: 'muted', 'aria-live': 'polite' });
  let busy = false;
  const go = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    if (busy) return;
    const lv = link.value();
    const errs = [];
    if (!parsed.messages.length) errs.push('אין הודעות לייבוא');
    if (!mode.value && !title.value.trim()) errs.push('יש לתת שם לשיחה');
    setContent(errorsEl, errs.map((e) => h('div', {}, e)));
    if (errs.length) return;
    busy = true; go.disabled = true;
    try {
      const chatId = mode.value || null;
      const res = await importChat(store, {
        source, parsed, title: title.value.trim(), link: lv, myName: me.value || null, chatId,
        saveDocs: saveDocs.checked, onProgress: (t) => { progress.textContent = t; },
      });
      if (chatId) await store.update('whatsapp_chats', chatId, { ...lv, title: title.value.trim() || res.chat.title });
      if (query.inbox) await removeShare(query.inbox).catch(() => {});
      toast(res.added ? `יובאו ${res.added} הודעות${res.mediaSaved ? `, ${res.mediaSaved} קבצים` : ''}${res.docsCreated ? `, ${res.docsCreated} מסמכים` : ''}` : 'אין הודעות חדשות — הכול כבר קיים');
      location.hash = `#/whatsapp/${res.chat.id}`;
    } catch (e) {
      setContent(errorsEl, h('div', {}, e.name === 'QuotaExceededError' ? 'אין מספיק מקום בדפדפן. כדאי לחבר את Firebase Storage, או לייבא ללא מדיה.' : e.message));
    } finally { busy = false; go.disabled = false; progress.textContent = ''; }
  } }, icon('check', 18), target ? 'עדכון השיחה' : 'ייבוא');

  setContent(stage,
    h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, pasted ? 'הודעות שהודבקו' : (source.zipName || source.chatFileName || 'קובץ'))), summary),
    h('div', { class: 'grid-2 mt' },
      h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'פרטי השיחה')),
        h('div', { class: 'form' }, h('div', { class: 'form-grid' },
          same ? field('לאן לייבא', mode, true) : null,
          field('שם השיחה', title, true),
          field('מי אני בשיחה', me, false, 'ההודעות שלי יוצגו בצד השני, ויתועדו כ"יוצאות".'),
          parsed.dateOrderAmbiguous || parsed.dateOrder === 'mdy' ? field('סדר התאריך בקובץ', order, false, parsed.dateOrderAmbiguous ? 'אי אפשר לזהות מהקובץ (כל הימים עד 12). בדקו שהתאריכים בדוגמה נכונים.' : 'זוהה אוטומטית.') : null),
        h('h3', { class: 'sub-title' }, 'קישור'), link.el,
        h('div', { class: 'form-grid' }, source.media.size ? docsField : null), errorsEl,
        h('div', { class: 'form-actions' }, go, progress))),
      h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'דוגמה')), sample)));
}

const stat = (v, l) => h('div', { class: 'stat' }, h('div', { class: 'stat-value', dir: 'auto' }, String(v)), h('div', { class: 'stat-label' }, l));

/* ===================== תצוגת שיחה ===================== */
export async function renderChat(ctx, id) {
  const { store, view } = ctx;
  storeRef = store;
  const chat = await store.get('whatsapp_chats', id);
  if (!chat) { setContent(view, emptyState('השיחה לא נמצאה', null, h('a', { class: 'btn btn-ghost', href: '#/whatsapp/chats' }, 'לרשימת השיחות'))); return; }
  const [messages, refs] = await Promise.all([loadChatMessages(store, id), refsFor(store)]);
  const rerender = () => renderChat(ctx, id);

  const q = h('input', { type: 'search', placeholder: 'חיפוש בשיחה…', 'aria-label': 'חיפוש בשיחה' });
  const who = h('select', { 'aria-label': 'שולח' }, h('option', { value: '' }, 'כל המשתתפים'), (chat.participants || []).map((p) => h('option', { value: p.name }, p.name)));
  const kind = h('select', { 'aria-label': 'סוג' }, [['', 'הכול'], ['media', 'קבצים ותמונות'], ['linked', 'הודעות שטופלו']].map(([k, l]) => h('option', { value: k }, l)));
  const box = h('div', { class: 'wa-chat' });
  let limit = PAGE;

  const onMenu = (m) => messageMenu(ctx, chat, m, rerender);
  const draw = () => {
    const t = q.value.trim().toLowerCase();
    const rows = messages.filter((m) => (!t || (m.text || '').toLowerCase().includes(t) || (m.file || '').toLowerCase().includes(t))
      && (!who.value || m.sender === who.value)
      && (!kind.value || (kind.value === 'media' ? m.kind === 'media' : (m.taskId || m.commId || m.documentId))));
    const shown = rows.slice(-limit);
    const nodes = [];
    if (rows.length > shown.length) nodes.push(h('button', { class: 'btn btn-ghost btn-sm wa-earlier', type: 'button', onclick: () => { limit += PAGE; draw(); } }, `הצגת ${Math.min(PAGE, rows.length - shown.length)} הודעות קודמות (מתוך ${rows.length - shown.length})`));
    let day = '';
    for (const m of shown) {
      const d = m.at.slice(0, 10);
      if (d !== day) { day = d; nodes.push(h('div', { class: 'wa-day' }, h('span', {}, dayLabel(m.at)))); }
      nodes.push(bubble(m, chat, { onMenu }));
    }
    setContent(box, nodes.length ? nodes : [h('p', { class: 'muted' }, 'אין הודעות מתאימות.')]);
  };
  let tmr;
  q.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(draw, 200); });
  who.addEventListener('change', draw);
  kind.addEventListener('change', draw);
  draw();

  const history = (chat.imports || []).slice().reverse();
  setContent(view,
    pageHeader(chat.title, {
      back: '#/whatsapp/chats',
      subtitle: h('span', { class: 'subtitle-inner' }, `${chat.messageCount} הודעות · ${fmtDate(chat.firstAt)}–${fmtDate(chat.lastAt)} · `, linkChips(chat, refs)),
      actions: chat.archivedAt ? [h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => { await store.restore('whatsapp_chats', id); rerender(); } }, 'שחזור מארכיון')] : [
        h('a', { class: 'btn btn-primary', href: `#/whatsapp/import?chatId=${id}` }, icon('plus', 18), 'עדכון מייצוא חדש'),
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => editLink(ctx, chat, rerender) }, icon('edit', 18), 'קישור ופרטים'),
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => {
          if (!(await confirmDialog({ title: 'העברה לארכיון', text: 'השיחה תוסתר מהרשימות. אפשר לשחזר אותה בכל עת.', confirmLabel: 'העברה לארכיון' }))) return;
          await store.archive('whatsapp_chats', id); toast('השיחה הועברה לארכיון'); location.hash = '#/whatsapp/chats';
        } }, icon('archive', 18), 'ארכיון')],
    }),
    chat.archivedAt ? h('p', { class: 'notice' }, 'השיחה בארכיון.') : null,
    h('div', { class: 'toolbar' }, h('label', { class: 'search-box' }, icon('search', 18), q), who, kind),
    box,
    h('details', { class: 'more-filters mt' }, h('summary', {}, `היסטוריית ייבוא (${history.length})`),
      h('ul', { class: 'mini-list' }, history.map((i) => h('li', {}, h('div', { class: 'mini-row' },
        h('span', { class: 'mini-main', dir: 'auto' }, `${fmtDateTime(i.at)} · ${i.fileName || 'קובץ'} · ${i.added} חדשות${i.duplicates ? `, ${i.duplicates} כבר היו` : ''}${i.mediaSaved ? ` · ${i.mediaSaved} קבצים` : ''}${i.docsCreated ? ` · ${i.docsCreated} מסמכים` : ''}`),
        i.sourceFile ? h('button', { class: 'link-btn', type: 'button', onclick: () => openFile(store, i.sourceFile, true) }, 'הורדת הקובץ המקורי') : null))))),
    h('p', { class: 'muted small' }, 'תיעוד של ייצוא מ-WhatsApp. המערכת לא מחוברת ל-WhatsApp ולא שולחת הודעות.'));
  // גלילה לסוף השיחה
  requestAnimationFrame(() => box.lastElementChild?.scrollIntoView({ block: 'end' }));
}

function editLink(ctx, chat, done) {
  linkOptions(ctx.store).then((opts) => {
    const link = linkPicker(opts, chat);
    const title = h('input', { type: 'text', id: 'wa-edit-title', value: chat.title });
    const me = h('select', { id: 'wa-edit-me' }, h('option', { value: '' }, '— לא מסומן —'), (chat.participants || []).map((p) => h('option', { value: p.name, selected: p.name === chat.myName || null }, p.name)));
    const notes = h('textarea', { id: 'wa-edit-notes', rows: 2 }); notes.value = chat.notes || '';
    const field = (l, el) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, l), el);
    modal({
      title: 'קישור ופרטי שיחה',
      body: h('div', { class: 'form' }, h('div', { class: 'form-grid' }, field('שם השיחה', title), field('מי אני', me)), link.el, h('div', { class: 'form-grid' }, h('label', { class: 'field field-full' }, h('span', { class: 'field-label' }, 'הערות'), notes))),
      actions: [{ label: 'ביטול', onClick: (c) => c() }, { label: 'שמירה', primary: true, onClick: async (close) => {
        await ctx.store.update('whatsapp_chats', chat.id, { ...link.value(), title: title.value.trim() || chat.title, myName: me.value || null, notes: notes.value.trim() });
        toast('נשמר'); close(); done();
      } }],
    });
  });
}

/** פעולות על הודעה: משימה, תיעוד ביומן התקשורת, שמירה כמסמך */
function messageMenu(ctx, chat, m, done) {
  const { store } = ctx;
  const mine = chat.myName && m.sender === chat.myName;
  const text = m.text || (m.file ? `קובץ: ${m.file}` : '');
  let dlg;
  const act = (label, ic, fn, disabled) => h('button', { class: 'btn btn-ghost', type: 'button', disabled: disabled || null, onclick: async () => {
    try { await fn(); } catch (e) { toast(e.message, 'danger'); }
  } }, icon(ic, 18), label);
  const actions = [
    m.taskId ? h('a', { class: 'btn btn-ghost', href: `#/tasks/${m.taskId}`, onclick: () => dlg.close() }, icon('check', 18), 'למשימה שנוצרה')
      : act('יצירת משימה מההודעה', 'check', async () => {
        const proj = chat.projectId ? await store.get('projects', chat.projectId) : null;
        const t = await store.create('tasks', {
          title: `WhatsApp: ${(m.text || m.file || '').split('\n')[0].slice(0, 70)}`, description: `${m.sender || ''} · ${fmtDateTime(m.at)}\n${text}`,
          projectId: chat.projectId || null, customerId: chat.customerId || proj?.customerId || null, supplierId: chat.supplierId || null,
          dueAt: localToday(), status: chat.partyType === 'supplier' ? 'awaiting_supplier' : 'new', priority: 'normal', whatsappChatId: chat.id,
        });
        await updateMessage(store, m.chunkId, m.k, { taskId: t.id });
        toast('נוצרה משימה'); dlg.close(); done();
      }),
    m.commId ? h('a', { class: 'btn btn-ghost', href: `#/comms/${m.commId}`, onclick: () => dlg.close() }, icon('chat', 18), 'לתיעוד ביומן')
      : act('תיעוד ביומן התקשורת', 'chat', async () => {
        const proj = chat.projectId ? await store.get('projects', chat.projectId) : null;
        const c = await store.create('communications', {
          at: m.at.slice(0, 16), channel: 'whatsapp', direction: mine ? 'out' : 'in',
          partyType: chat.partyType === 'supplier' ? 'supplier' : 'customer',
          customerId: chat.customerId || proj?.customerId || null, supplierId: chat.supplierId || null, projectId: chat.projectId || null,
          contactName: mine ? '' : (m.sender || ''), content: text,
          attachments: m.fileId ? [{ fileId: m.fileId, fileName: m.file, size: m.fileSize, mime: m.fileMime, at: new Date().toISOString() }] : [],
          whatsappChatId: chat.id,
        });
        await updateMessage(store, m.chunkId, m.k, { commId: c.id });
        toast('נוסף ליומן התקשורת'); dlg.close(); done();
      }),
    m.fileId ? (m.documentId ? h('a', { class: 'btn btn-ghost', href: `#/documents/${m.documentId}`, onclick: () => dlg.close() }, icon('file', 18), 'למסמך')
      : act('שמירה כמסמך / גרסה חדשה', 'file', async () => {
        const blob = await store.getFile(m.fileId);
        if (!blob) throw new Error('הקובץ לא נמצא באחסון');
        const name = m.file.replace(/^\d{8}-/, '');
        const presetFile = new File([blob], name, { type: blob.type || m.fileMime || '' });
        dlg.close();
        uploadDialog(store, {
          projectId: chat.projectId || null, projects: chat.projectId ? [] : (await store.list('projects')),
          presetFile,
          preset: { fileMeta: { fileId: m.fileId, fileName: name, size: m.fileSize, mime: m.fileMime }, label: `WhatsApp · ${m.sender || ''} · ${m.at.slice(0, 10)}`, notes: m.text || '', supplierId: chat.supplierId || null, customerId: chat.customerId || null, source: 'whatsapp', chatId: chat.id },
          onDone: async (d) => { await updateMessage(store, m.chunkId, m.k, { documentId: d.id }); done(); },
        });
      })) : null,
    m.fileId ? act('הורדת הקובץ', 'file', () => openFile(store, { fileId: m.fileId, fileName: m.file }, true)) : null,
    act('העתקת הטקסט', 'edit', async () => { await navigator.clipboard.writeText(text); toast('הועתק'); dlg.close(); }, !text),
  ].filter(Boolean);
  dlg = modal({ title: `${m.sender || 'הודעה'} · ${fmtDateTime(m.at)}`, body: h('div', {}, m.text ? h('p', { class: 'pre', dir: 'auto' }, m.text.slice(0, 600)) : null, h('div', { class: 'quick-grid' }, actions)) });
}

/* ===================== שיתוף מהטלפון ===================== */
export async function renderShare(ctx, query = {}) {
  const { store, view } = ctx;
  storeRef = store;
  const rerender = () => renderShare(ctx, {});
  let items = [];
  let failed = null;
  try { items = await listShares(); } catch (e) { failed = e.message; }
  const notices = [
    query.nosw || new URLSearchParams(location.search).get('share') === 'nosw' ? h('p', { class: 'notice' }, 'השיתוף לא נקלט, כי האפליקציה עוד לא הייתה מוכנה במכשיר. פתחו אותה פעם אחת מהמסך הראשי, ואז שתפו שוב.') : null,
    query.error ? h('p', { class: 'notice' }, 'השיתוף נכשל בקריאת הקבצים. נסו שוב, או ייבאו את הקובץ מתוך המערכת.') : null,
    failed ? h('p', { class: 'notice' }, `לא ניתן לקרוא את תיבת השיתוף: ${failed}`) : null,
  ];

  const cards = [];
  for (const it of items) {
    const files = it.files || [];
    let chatLike = looksLikeChat(it.text);
    for (const f of files) if (/\.txt$/i.test(f.name) || (await isZip(f))) chatLike = true;
    if (pickChatFile(files.map((f) => f.name))) chatLike = true;
    const fileRows = files.map((f) => h('li', {}, h('div', { class: 'mini-row' },
      h('span', { class: 'mini-main', dir: 'auto' }, icon('file', 14), ` ${f.name}`, h('small', { class: 'muted' }, ` · ${sizeLabel(f.size)}`)),
      h('button', { class: 'link-btn', type: 'button', onclick: async () => {
        uploadDialog(store, { projects: await store.list('projects'), presetFile: f, preset: { source: 'share' }, onDone: () => toast('נשמר כמסמך') });
      } }, 'שמירה כמסמך'))));
    const preview = files.find((f) => (f.type || '').startsWith('image/'));
    cards.push(h('section', { class: `card ${it.id === query.id ? 'highlight' : ''}` },
      h('div', { class: 'card-head' }, h('h2', {}, `שותף ${fmtDateTime(it.at)}`),
        h('div', { class: 'card-actions' }, h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async () => { await removeShare(it.id); toast('הוסר מהתיבה'); rerender(); } }, icon('x', 16), 'הסרה מהתיבה'))),
      preview ? h('img', { class: 'wa-img', alt: preview.name, src: blobUrl(preview) }) : null,
      it.title ? h('p', { dir: 'auto' }, h('strong', {}, it.title)) : null,
      it.text ? h('p', { class: 'pre', dir: 'auto' }, it.text.slice(0, 1500)) : null,
      it.url ? h('p', { dir: 'ltr' }, it.url) : null,
      files.length ? h('ul', { class: 'mini-list' }, fileRows) : null,
      h('div', { class: 'quick-actions mt' },
        chatLike ? h('a', { class: 'btn btn-primary', href: `#/whatsapp/import?inbox=${it.id}` }, icon('wa', 18), 'קליטת פרטים מהשיחה') : null,
        h('button', { class: `btn ${chatLike ? 'btn-ghost' : 'btn-primary'}`, type: 'button', onclick: () => shareToComm(ctx, it) }, icon('chat', 18), 'תיעוד כהודעה ביומן התקשורת'))));
  }

  setContent(view,
    pageHeader('שותף מהטלפון', { back: '#/whatsapp', subtitle: 'פריטים ששיתפת אל "ניהול ייבוא". בחרו מה לעשות עם כל אחד.' }),
    notices,
    cards.length ? cards : emptyState('אין פריטים ממתינים', isIos()
      ? 'באייפון אין שיתוף ישיר לאתר (מגבלה של אפל). שומרים את ייצוא הצ\'אט ב"קבצים" ומייבאים אותו כאן.'
      : 'ב-WhatsApp: לחיצה ארוכה על הודעה, תמונה או קובץ ← שיתוף ← "ניהול ייבוא". לשיחה שלמה: ⋮ ← עוד ← ייצוא צ\'אט.',
    h('a', { class: 'btn btn-ghost', href: '#/whatsapp/import' }, 'ייבוא מקובץ')),
    h('div', { class: 'mt' }, howToCard()));
}

async function shareToComm(ctx, it) {
  const { store } = ctx;
  const opts = await linkOptions(store);
  const link = linkPicker(opts, {});
  const dir = h('select', { id: 'sh-dir' }, h('option', { value: 'in' }, 'נכנסת (התקבלה ממנו)'), h('option', { value: 'out' }, 'יוצאת (שלחתי)'));
  const content = h('textarea', { id: 'sh-content', rows: 4, dir: 'auto' }); content.value = [it.title, it.text, it.url].filter(Boolean).join('\n');
  const contact = h('input', { type: 'text', id: 'sh-contact', placeholder: 'שם איש קשר (לא חובה)' });
  const errorsEl = h('div', { class: 'form-errors', role: 'alert' });
  const field = (l, el, full) => h('label', { class: `field ${full ? 'field-full' : ''}` }, h('span', { class: 'field-label' }, l), el);
  modal({
    title: 'תיעוד כהודעת WhatsApp',
    body: h('div', { class: 'form' }, link.el, h('div', { class: 'form-grid' }, field('כיוון', dir), field('איש קשר', contact), field('תוכן', content, true),
      (it.files || []).length ? h('p', { class: 'muted small field-full' }, `${it.files.length} קבצים יצורפו לתיעוד.`) : null), errorsEl),
    actions: [{ label: 'ביטול', onClick: (c) => c() }, { label: 'שמירה', primary: true, onClick: async (close) => {
      const lv = link.value();
      if (!content.value.trim() && !(it.files || []).length) { setContent(errorsEl, h('div', {}, 'אין תוכן לשמירה')); return; }
      if (!lv.customerId && !lv.supplierId && !lv.projectId && !contact.value.trim()) { setContent(errorsEl, h('div', {}, 'יש לבחור לקוח, ספק או פרויקט, או לרשום שם איש קשר')); return; }
      try {
        const attachments = [];
        for (const f of it.files || []) attachments.push({ ...(await store.saveFile(f)), at: new Date().toISOString() });
        const proj = lv.projectId ? opts.projects.find((p) => p.id === lv.projectId) : null;
        const now = new Date(); now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
        const c = await store.create('communications', {
          at: now.toISOString().slice(0, 16), channel: 'whatsapp', direction: dir.value,
          partyType: lv.partyType === 'supplier' ? 'supplier' : 'customer',
          customerId: lv.customerId || proj?.customerId || null, supplierId: lv.supplierId, projectId: lv.projectId,
          contactName: contact.value.trim(), content: content.value.trim() || `${attachments.length} קבצים`, attachments,
        });
        await removeShare(it.id).catch(() => {});
        close(); toast('נשמר ביומן התקשורת');
        location.hash = `#/comms/${c.id}`;
      } catch (e) { setContent(errorsEl, h('div', {}, e.message)); }
    } }],
  });
}

/* ===================== חלק בכרטיס לקוח / ספק / פרויקט ===================== */
export async function chatsSection(store, filter, importHref) {
  const chats = (await store.list('whatsapp_chats')).filter(filter).sort((a, b) => ((a.lastAt || '') < (b.lastAt || '') ? 1 : -1));
  return section(`שיחות WhatsApp (${chats.length})`, chats.length ? h('ul', { class: 'mini-list' }, chats.map((c) => h('li', {}, h('a', { href: `#/whatsapp/${c.id}` },
    h('span', { class: 'mini-main', dir: 'auto' }, c.title, h('small', { class: 'muted' }, ` · ${c.messageCount} הודעות · עד ${fmtDate(c.lastAt)}`)))))) : h('p', { class: 'muted' }, 'לא יובאו שיחות.'),
  { actions: [h('a', { class: 'btn btn-soft btn-sm', href: importHref }, icon('plus', 16), 'ייבוא שיחה')] });
}

