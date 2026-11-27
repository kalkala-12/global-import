/**
 * ייבוא שיחת WhatsApp אל המערכת (שכבת נתונים, בלי מסך) — נבדק ב-tests/whatsapp.test.js.
 *
 *  - whatsapp_chats: שיחה אחת (כותרת, קישור ללקוח / ספק / פרויקט, משתתפים, "מי אני", טווח תאריכים, היסטוריית ייבוא)
 *  - whatsapp_messages: מקטעים של עד 400 הודעות ({ chatId, seq, messages }) — כי מסמך Firestore מוגבל ל-1MB
 *  - קבצי מדיה נשמרים באחסון הקבצים. אם בחרת פרויקט — כל קובץ נשמר גם כמסמך (גרסה 1) במסמכי הפרויקט.
 *  - ייבוא חוזר של אותה שיחה מוסיף רק הודעות חדשות. שום הודעה קיימת לא נדרסת.
 */
import { parseChat, pickChatFile, chunkMessages, newMessagesOnly, sortMessages, mimeOf, chatTitleFromFileName } from '../core/whatsapp.js';
import { readZip, isZip } from '../core/zip.js';
import { createDocumentWithVersion } from './documents-service.js';

const MAX_FILE = 25 * 1024 * 1024;
const baseName = (n) => n.split('/').pop();

/** שם מסמך קריא: כיתוב התמונה, או שם הקובץ בלי המספור של WhatsApp (00000007-, IMG-20261127-WA0001) */
export function docTitle(m) {
  if (m.text) return m.text.split('\n')[0].slice(0, 80);
  const name = baseName(m.file).replace(/\.[^.]+$/, '');
  const kind = /PHOTO|^IMG-/i.test(name) ? 'תמונה' : /VIDEO|^VID-/i.test(name) ? 'סרטון' : /AUDIO|^PTT-|^AUD-/i.test(name) ? 'הקלטה' : null;
  if (kind) return `${kind} מ-WhatsApp · ${m.sender || ''} · ${m.at.slice(8, 10)}/${m.at.slice(5, 7)}/${m.at.slice(0, 4)}`;
  return name.replace(/^\d{8}-/, '');
}

/**
 * מקור ייבוא מתוך קבצים: ZIP אחד (אייפון), או קובץ txt + קבצי מדיה בודדים (שיתוף מאנדרואיד / בחירה ידנית).
 * מחזיר { chatFileName, text, media: Map(שם → { size, load() → Blob }) }
 */
export async function sourceFromFiles(files) {
  const media = new Map();
  let chatFileName = null; let text = null; let zipName = null;
  for (const f of files) {
    if (await isZip(f)) {
      const zip = await readZip(f);
      zipName = zipName || f.name;
      const chatEntryName = pickChatFile(zip.entries.map((e) => e.name));
      for (const e of zip.entries) {
        if (e.name === chatEntryName && text === null) { text = await (await zip.read(e)).text(); chatFileName = f.name; continue; }
        if (baseName(e.name).startsWith('.') || e.name.startsWith('__MACOSX')) continue;
        media.set(baseName(e.name), { size: e.size, load: () => zip.read(e, mimeOf(e.name)) });
      }
    }
  }
  const loose = [];
  for (const f of files) if (!(await isZip(f))) loose.push(f);
  const chatLoose = pickChatFile(loose.map((f) => f.name));
  for (const f of loose) {
    if (f.name === chatLoose && text === null) { text = await f.text(); chatFileName = f.name; continue; }
    media.set(baseName(f.name), { size: f.size, load: async () => f });
  }
  if (text === null) throw new Error('לא נמצא קובץ שיחה (txt). בייצוא מ-WhatsApp בוחרים "ייצוא צ\'אט", ושולחים את הקובץ שנוצר.');
  const titleFrom = zipName || chatFileName || '';
  return { chatFileName: chatFileName || zipName, zipName, text, media, suggestedTitle: chatTitleFromFileName(titleFrom) };
}

/** כל ההודעות של שיחה, ממוינות */
export async function loadChatMessages(store, chatId) {
  const chunks = (await store.listWhere('whatsapp_messages', 'chatId', chatId)).sort((a, b) => a.seq - b.seq);
  return sortMessages(chunks.flatMap((c) => c.messages.map((m) => ({ ...m, chunkId: c.id }))));
}

/** חיפוש שיחה קיימת עם אותו שם — כדי להציע עדכון במקום כפילות */
export async function findSameChat(store, title) {
  const t = (title || '').trim().toLowerCase();
  if (!t) return null;
  return (await store.list('whatsapp_chats')).find((c) => (c.title || '').trim().toLowerCase() === t) || null;
}

/**
 * ייבוא / עדכון.
 * link: { partyType: 'customer'|'supplier'|null, customerId, supplierId, projectId }
 * saveDocs: לשמור את קבצי המדיה גם כמסמכים בפרויקט (דורש projectId)
 * onProgress(text) — לעדכון המסך בזמן שמירת קבצים
 */
export async function importChat(store, { source, parsed, title, link = {}, myName = null, chatId = null, saveDocs = false, onProgress = () => {} }) {
  if (!parsed.messages.length) throw new Error('לא נמצאו הודעות בקובץ. בדקו שזה קובץ "ייצוא צ\'אט" של WhatsApp.');
  if (saveDocs && !link.projectId) throw new Error('כדי לשמור קבצים כמסמכים צריך לבחור פרויקט');
  let chat = chatId ? await store.get('whatsapp_chats', chatId) : null;
  const existing = chat ? await loadChatMessages(store, chat.id) : [];
  const fresh = chat ? newMessagesOnly(existing.map((m) => m.k), parsed.messages) : parsed.messages.slice();
  const startIndex = existing.length;
  fresh.forEach((m, i) => { m.i = startIndex + i; });

  if (!chat) {
    chat = await store.create('whatsapp_chats', {
      title: title || source?.suggestedTitle || 'שיחת WhatsApp',
      partyType: link.partyType || null, customerId: link.customerId || null, supplierId: link.supplierId || null, projectId: link.projectId || null,
      myName, format: parsed.format, dateOrder: parsed.dateOrder, messageCount: 0, mediaCount: 0, chunkCount: 0, imports: [],
    });
  }

  // מדיה
  const report = { added: fresh.length, duplicates: parsed.messages.length - fresh.length, mediaSaved: 0, docsCreated: 0, mediaMissing: [], mediaTooBig: [] };
  const withFiles = fresh.filter((m) => m.kind === 'media' && m.file);
  let n = 0;
  for (const m of withFiles) {
    n++;
    const src = source?.media?.get(baseName(m.file));
    if (!src) { m.fileMissing = true; report.mediaMissing.push(m.file); continue; }
    if (src.size > MAX_FILE) { m.fileTooBig = true; m.fileSize = src.size; report.mediaTooBig.push(m.file); continue; }
    onProgress(`שומר קבצים ${n}/${withFiles.length}…`);
    const blob = await src.load();
    const file = blob.name ? blob : new File([blob], baseName(m.file), { type: blob.type || mimeOf(m.file) });
    const meta = await store.saveFile(file);
    m.fileId = meta.fileId; m.fileMime = meta.mime; m.fileSize = meta.size;
    report.mediaSaved++;
    if (saveDocs) {
      const { document } = await createDocumentWithVersion(store, {
        projectId: link.projectId, title: docTitle(m),
        supplierId: link.partyType === 'supplier' ? link.supplierId || null : null,
        customerId: link.partyType === 'customer' ? link.customerId || null : null,
        source: 'whatsapp', chatId: chat.id,
      }, meta, { label: `WhatsApp · ${m.sender || ''} · ${m.at.slice(0, 10)}`, notes: m.text || '' });
      m.documentId = document.id;
      report.docsCreated++;
    }
  }

  // שמירת ההודעות במקטעים
  onProgress('שומר הודעות…');
  const seq0 = chat.chunkCount || 0;
  const chunks = chunkMessages(fresh);
  for (let i = 0; i < chunks.length; i++) {
    await store.create('whatsapp_messages', { chatId: chat.id, seq: seq0 + i, messages: chunks[i] });
  }

  // קובץ המקור נשמר כפי שהוא — תיעוד מלא שאפשר להוריד
  let sourceFile = null;
  if (source?.text && fresh.length) {
    sourceFile = await store.saveFile(new File([source.text], source.chatFileName?.endsWith('.txt') ? baseName(source.chatFileName) : 'chat.txt', { type: 'text/plain' }));
  }

  const all = sortMessages([...existing, ...fresh]);
  const counts = new Map();
  for (const m of all) if (m.sender && m.kind !== 'system') counts.set(m.sender, (counts.get(m.sender) || 0) + 1);
  const participants = [...counts].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
  chat = await store.update('whatsapp_chats', chat.id, {
    messageCount: all.length,
    mediaCount: all.filter((m) => m.kind === 'media').length,
    chunkCount: seq0 + chunks.length,
    firstAt: all[0]?.at || null, lastAt: all[all.length - 1]?.at || null,
    participants, participantNames: participants.map((p) => p.name).join(', '),
    myName: myName ?? chat.myName ?? null,
    imports: [...(chat.imports || []), {
      at: new Date().toISOString(), fileName: source?.zipName || source?.chatFileName || '', added: fresh.length,
      duplicates: report.duplicates, mediaSaved: report.mediaSaved, docsCreated: report.docsCreated, sourceFile,
    }],
  });
  return { chat, ...report };
}

/** עדכון שדה בהודעה אחת (למשל קישור למסמך שנוצר ממנה). מקטע ההודעה מתעדכן, ושאר ההודעות לא משתנות. */
export async function updateMessage(store, chunkId, key, patch) {
  const chunk = await store.get('whatsapp_messages', chunkId);
  if (!chunk) throw new Error('ההודעה לא נמצאה');
  return store.update('whatsapp_messages', chunkId, { messages: chunk.messages.map((m) => (m.k === key ? { ...m, ...patch } : m)) });
}
