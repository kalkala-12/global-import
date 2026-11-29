/**
 * מסמכים וקבצים — כל פרויקט הוא תיקייה דיגיטלית.
 *  - כל העלאה היא גרסה חדשה. גרסאות קודמות לא נמחקות ולא נדרסות.
 *  - לכל גרסה: שם קובץ, תאריך, מי העלה, הערות, מאושרת?, נשלחה לספק?
 *  - עד לחיבור Firebase Storage הקבצים נשמרים בדפדפן (IndexedDB).
 */
import { h, icon, fmtDateTime } from '../ui/dom.js';
import { toast, modal, setContent, confirmDialog } from '../ui/components.js';
import { makeEntity, section, side, refLink, REF_LABEL } from '../ui/entity.js';
import { DOC_TYPES } from '../data/schema.js';
import { guessDocType as guessType, addDocumentVersion, createDocumentWithVersion, duplicateDocuments } from '../data/documents-service.js';

const typeLabel = (k) => DOC_TYPES.find((t) => t.key === k)?.label || '—';
const sizeLabel = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(b / 1024))}KB`);
/**
 * מודאל העלאה: מסמך חדש (כולל גרסה 1) או גרסה חדשה למסמך קיים.
 * presetFile: קובץ שכבר נבחר (משיתוף מהטלפון או מהודעת WhatsApp) — אז אפשר גם לבחור "גרסה חדשה למסמך קיים" בפרויקט.
 * preset: { type, productId, supplierId, customerId, title, label, notes, source, chatId }
 */
export function uploadDialog(store, { projectId = null, document: doc = null, projects = [], preset = {}, presetFile = null, onDone }) {
  const file = presetFile ? null : h('input', { type: 'file', id: 'up-file', required: true, 'aria-label': 'בחירת קובץ' });
  const title = h('input', { type: 'text', id: 'up-title', value: doc?.title || preset.title || (presetFile ? presetFile.name.replace(/\.[^.]+$/, '') : ''), placeholder: 'שם המסמך' });
  const type = h('select', { id: 'up-type' }, DOC_TYPES.map((t) => h('option', { value: t.key, selected: (doc?.type || preset.type || (presetFile ? guessType(presetFile.name, presetFile.type) : null)) === t.key || null }, t.label)));
  const proj = h('select', { id: 'up-project' }, h('option', { value: '' }, '— בחירת פרויקט —'),
    projects.map((p) => h('option', { value: p.id, selected: p.id === projectId || null }, REF_LABEL.projects(p))));
  const target = h('select', { id: 'up-target' }, h('option', { value: '' }, 'מסמך חדש'));
  const label = h('input', { type: 'text', id: 'up-label', value: preset.label || '', placeholder: 'למשל: תיקון צבע, שינוי מידות, אישור לקוח' });
  const notes = h('textarea', { id: 'up-notes', rows: 2 });
  notes.value = preset.notes || '';
  const errorsEl = h('div', { class: 'form-errors', role: 'alert' });
  file?.addEventListener('change', () => {
    const f = file.files?.[0];
    if (f && !title.value) title.value = f.name.replace(/\.[^.]+$/, '');
    if (f && !doc) type.value = guessType(f.name, f.type);
  });
  const field = (lbl, el, full) => h('label', { class: `field ${full ? 'field-full' : ''}` }, h('span', { class: 'field-label' }, lbl), el);
  const newOnly = [];
  const targetField = presetFile && !doc ? field('הוספה כ…', target, true) : null;
  const refreshTargets = async () => {
    if (!targetField) return;
    const pid = projectId || proj.value;
    const docs = pid ? (await store.listWhere('documents', 'projectId', pid)).sort((a, b) => (a.title < b.title ? -1 : 1)) : [];
    setContent(target, h('option', { value: '' }, 'מסמך חדש'), docs.map((d) => h('option', { value: d.id }, `גרסה חדשה של: ${d.title}${d.currentVersionNo ? ` (כרגע גרסה ${d.currentVersionNo})` : ''}`)));
  };
  target.addEventListener('change', () => newOnly.forEach((el) => { el.hidden = !!target.value; }));
  proj.addEventListener('change', refreshTargets);
  const titleField = doc ? null : field('שם המסמך', title, true);
  const typeField = doc ? null : field('סוג', type);
  newOnly.push(...[titleField, typeField].filter(Boolean));
  const body = h('form', { class: 'form' }, h('div', { class: 'form-grid' },
    presetFile ? h('div', { class: 'field field-full' }, h('span', { class: 'field-label' }, 'קובץ'), h('div', { class: 'file-chip', dir: 'auto' }, icon('file', 16), presetFile.name)) : field('קובץ (אפשר גם לצלם מהטלפון)', file, true),
    doc || projectId ? null : field('פרויקט', proj),
    targetField, titleField, typeField,
    field('תיאור הגרסה', label, true),
    field('הערות', notes, true)), errorsEl);
  refreshTargets();
  let busy = false;
  modal({
    title: doc ? `גרסה חדשה · ${doc.title}` : (presetFile ? 'שמירה כמסמך' : 'העלאת מסמך'),
    body,
    actions: [{ label: 'ביטול', onClick: (c) => c() }, { label: presetFile ? 'שמירה' : 'העלאה', primary: true, onClick: async (close) => {
      if (busy) return;
      const f = presetFile || file.files?.[0];
      const pid = doc?.projectId || projectId || proj.value;
      const existingId = target.value;
      const errs = [];
      if (!f) errs.push('יש לבחור קובץ');
      if (!doc && !existingId && !title.value.trim()) errs.push('יש להזין שם מסמך');
      if (!pid) errs.push('יש לבחור פרויקט');
      setContent(errorsEl, errs.map((e) => h('div', {}, e)));
      if (errs.length) return;
      busy = true;
      try {
        const meta = preset.fileMeta || await store.saveFile(f);
        let d = doc || (existingId ? await store.get('documents', existingId) : null);
        let v;
        const opts = { label: label.value.trim(), notes: notes.value.trim() };
        if (d) v = await addDocumentVersion(store, d, meta, opts);
        else ({ document: d, version: v } = await createDocumentWithVersion(store, { projectId: pid, title: title.value.trim(), type: type.value, productId: preset.productId || null, supplierId: preset.supplierId || null, customerId: preset.customerId || null, source: preset.source || null, chatId: preset.chatId || null }, meta, opts));
        toast(`נשמרה גרסה ${v.versionNo}`);
        close();
        onDone?.(d, v);
      } catch (e) {
        setContent(errorsEl, h('div', {}, e.name === 'QuotaExceededError' ? 'אין מספיק מקום בדפדפן. כדאי לחבר את Firebase Storage.' : e.message));
      } finally { busy = false; }
    } }],
  });
}

/** פתיחה / הורדה של קובץ מהאחסון */
export async function openFile(store, v, download = false) {
  const blob = await store.getFile(v.fileId);
  if (!blob) { toast('הקובץ לא נמצא באחסון של המכשיר הזה', 'danger'); return; }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, target: '_blank', rel: 'noopener', download: download ? v.fileName : null });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export const documents = makeEntity({
  collection: 'documents',
  route: 'documents',
  title: 'מסמכים',
  singular: 'מסמך',
  newLabel: 'מסמך חדש',
  createLabel: 'יצירה',
  searchPlaceholder: 'שם מסמך, שם קובץ…',
  mainLabel: (r) => r.title,
  mainSub: (r, refs) => [typeLabel(r.type), refs.projects?.get(r.projectId)?.name].filter(Boolean).join(' · '),
  cardSub: (r, refs) => h('span', {}, ` · ${typeLabel(r.type)} · `, refLink(refs, 'projects', r.projectId), ' '),
  defaults: () => ({ type: 'other' }),
  views: [
    { key: 'all', label: 'הכול', test: () => true },
    ...[['graphic', 'גרפיקה'], ['spec', 'מפרטים'], ['photo', 'תמונות'], ['shipping', 'שילוח'], ['invoice', 'חשבוניות']].map(([k, l]) => ({ key: k, label: l, test: (d) => d.type === k })),
  ],
  defaultView: 'all',
  columns: [
    { label: 'גרסה', value: (r) => (r.currentVersionNo ? `גרסה ${r.currentVersionNo}` : h('span', { class: 'badge badge-warn' }, 'אין קובץ')) },
    { label: 'קובץ', value: (r) => r.currentFileName || '—', mobile: false, dir: 'ltr' },
  ],
  fields: [
    { name: 'title', label: 'שם המסמך', required: true, full: true },
    { name: 'type', label: 'סוג', type: 'select', options: DOC_TYPES },
    { name: 'projectId', label: 'פרויקט', type: 'ref', ref: 'projects', required: true },
    { name: 'productId', label: 'מוצר', type: 'ref', ref: 'products' },
    { name: 'supplierId', label: 'ספק', type: 'ref', ref: 'suppliers' },
    { name: 'notes', label: 'הערות', type: 'textarea', full: true },
  ],
  extraLabels: { currentVersionNo: 'גרסה נוכחית', currentFileName: 'קובץ', lastUploadAt: 'העלאה אחרונה', lastFlagChange: 'סימון גרסה (מאושרת / נשלחה לספק)' },
  cardActions: (r, ctx, rerender) => [h('button', { class: 'btn btn-primary', type: 'button', onclick: () => uploadDialog(ctx.store, { document: r, onDone: rerender }) }, icon('plus', 18), 'גרסה חדשה')],
  cardSections: async (r, ctx, refs, rerender) => {
    const { store } = ctx;
    const versions = (await store.list('document_versions')).filter((v) => v.documentId === r.id).sort((a, b) => b.versionNo - a.versionNo);
    const latest = versions[0];
    let preview = null;
    if (latest && latest.mime?.startsWith('image/')) {
      const blob = await store.getFile(latest.fileId);
      if (blob) {
        const url = URL.createObjectURL(blob);
        preview = h('img', { class: 'doc-preview', src: url, alt: `תצוגה של ${latest.fileName}`, onload: () => setTimeout(() => URL.revokeObjectURL(url), 30000) });
      }
    }
    const flag = (v, key, label, onLabel) => h('button', { class: `chip ${v[key] ? 'on' : ''}`, type: 'button', disabled: r.archivedAt ? true : null, onclick: async () => {
      const turningOn = !v[key];
      if (!turningOn && !(await confirmDialog({ title: 'ביטול סימון', text: `לבטל את הסימון "${onLabel}" בגרסה ${v.versionNo}? הפעולה תירשם בציר הזמן.`, confirmLabel: 'ביטול סימון' }))) return;
      await store.update('document_versions', v.id, { [key]: turningOn, [`${key}At`]: turningOn ? new Date().toISOString() : null });
      await store.update('documents', r.id, { lastFlagChange: `${v.versionNo}:${key}:${turningOn}` });
      toast(turningOn ? `סומן: ${onLabel}` : 'הסימון בוטל');
      rerender();
    } }, v[key] ? `✓ ${onLabel}` : label);

    const list = versions.length ? h('ol', { class: 'versions' }, versions.map((v, i) => h('li', {},
      h('div', { class: 'ver-head' },
        h('strong', {}, `גרסה ${v.versionNo}`), v.label ? ` · ${v.label}` : '', i === 0 ? h('span', { class: 'badge badge-info' }, 'נוכחית') : null,
        v.approved ? h('span', { class: 'badge badge-success' }, 'מאושרת') : null),
      h('div', { class: 'muted small', dir: 'auto' }, `${v.fileName} · ${sizeLabel(v.size)} · ${fmtDateTime(v.createdAt)} · הועלה ע"י ${v.createdBy === 'owner' ? 'אני' : v.createdBy}`),
      v.notes ? h('p', { class: 'small' }, v.notes) : null,
      h('div', { class: 'ver-actions' },
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => openFile(store, v) }, 'פתיחה'),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => openFile(store, v, true) }, 'הורדה'),
        flag(v, 'approved', 'סימון כמאושרת', 'מאושרת'),
        flag(v, 'sentToSupplier', 'נשלחה לספק?', 'נשלחה לספק'))))) : h('p', { class: 'muted' }, 'עדיין לא הועלה קובץ.');

    return [
      preview ? side(section('תצוגה מקדימה', preview)) : null,
      section(`גרסאות (${versions.length})`, h('div', {}, list,
        h('p', { class: 'muted small' }, 'גרסאות קודמות לא נמחקות. "נשלחה לספק" הוא סימון ידני — המערכת לא שולחת קבצים.'))),
    ].filter(Boolean);
  },
});

/** חלק "מסמכים" בכרטיס פרויקט */
export async function projectDocumentsSection(store, project, rerender) {
  const docs = (await store.list('documents')).filter((d) => d.projectId === project.id).sort((a, b) => ((a.lastUploadAt || a.createdAt) < (b.lastUploadAt || b.createdAt) ? 1 : -1));
  const versions = await store.list('document_versions');
  const approvedDocs = new Set(versions.filter((v) => v.approved).map((v) => v.documentId));
  const upload = project.archivedAt ? null : h('button', { class: 'btn btn-soft btn-sm', type: 'button', onclick: () => uploadDialog(store, { projectId: project.id, onDone: rerender }) }, icon('plus', 16), 'העלאת קובץ');
  const dups = duplicateDocuments(docs);
  const clean = dups.length && !project.archivedAt ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async (e) => {
    const btn = e.currentTarget;
    if (!(await confirmDialog({ title: 'ניקוי קבצים כפולים', text: `נמצאו ${dups.length} עותקים כפולים (אותו שם קובץ יותר מפעם אחת). להעביר אותם לארכיון? מכל קובץ נשאר העותק הראשון, ושום דבר לא נמחק.`, confirmLabel: 'העברה לארכיון' }))) return;
    btn.disabled = true;
    let n = 0;
    // התקדמות על הכפתור, כי בענן זה יכול לקחת כמה שניות
    for (const d of dups) { btn.textContent = `מנקה ${++n}/${dups.length}…`; await store.archive('documents', d.id, 'עותק כפול'); }
    toast(`${dups.length} עותקים כפולים הועברו לארכיון`);
    rerender?.();
  } }, `ניקוי כפולים (${dups.length})`) : null;
  return section(`מסמכים (${docs.length})`, docs.length ? h('ul', { class: 'mini-list' }, docs.map((d) => h('li', {}, h('a', { href: `#/documents/${d.id}` },
    h('span', { class: 'mini-main' }, d.title, h('small', { class: 'muted' }, ` · ${typeLabel(d.type)}${d.currentVersionNo ? ` · גרסה ${d.currentVersionNo}` : ''}`)),
    approvedDocs.has(d.id) ? h('span', { class: 'badge badge-success' }, 'יש גרסה מאושרת') : null)))) : h('p', { class: 'muted' }, 'אין מסמכים.'),
  { actions: [clean, upload].filter(Boolean), id: 'p-docs' });
}


/* ---------- תמונות וקבצים של ספק / לקוח (בכרטיס שלו) ---------- */
const galleryUrls = new Set();
window.addEventListener('hashchange', () => { for (const u of galleryUrls) URL.revokeObjectURL(u); galleryUrls.clear(); });

/**
 * כל הקבצים שנשמרו עם הספק או הלקוח (מקליטת WhatsApp, מהעלאה, ממסך "מה עושים היום?"), מכל הפרויקטים.
 * תמונות מוצגות כגלריה. כל תמונה נטענת רק כשהיא נכנסת למסך, כדי לא להוריד 77 תמונות בבת אחת.
 */
export async function partyFilesSection(store, { field, id, title = 'תמונות וקבצים' }) {
  const [docs, versions, projects] = await Promise.all([store.list('documents'), store.list('document_versions'), store.list('projects')]);
  const mine = docs.filter((d) => d[field] === id).sort((a, b) => ((a.lastUploadAt || a.createdAt) < (b.lastUploadAt || b.createdAt) ? 1 : -1));
  if (!mine.length) return section(`${title} (0)`, h('p', { class: 'muted' }, 'עדיין לא נשמרו קבצים. הם נכנסים לכאן מ"קליטה מ-WhatsApp", או כשמעלים קובץ לפרויקט ובוחרים את הספק.'));
  const latest = new Map();
  for (const v of versions) {
    const cur = latest.get(v.documentId);
    if (!cur || v.versionNo > cur.versionNo) latest.set(v.documentId, v);
  }
  const pName = new Map(projects.map((p) => [p.id, p.name]));
  const isImg = (v) => v && (/^image\//.test(v.mime || '') || /\.(jpe?g|png|webp|gif|heic)$/i.test(v.fileName || ''));
  const photos = mine.filter((d) => isImg(latest.get(d.id)));
  const others = mine.filter((d) => !isImg(latest.get(d.id)));

  const io = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      const v = latest.get(e.target.dataset.doc);
      store.getFile(v.fileId).then((blob) => {
        if (!blob) return;
        const u = URL.createObjectURL(blob); galleryUrls.add(u);
        e.target.append(h('img', { src: u, alt: '', loading: 'lazy' }));
      }).catch(() => {});
    }
  }, { rootMargin: '200px' }) : null;

  const grid = h('div', { class: 'gallery' }, photos.map((d) => {
    const tile = h('a', { class: 'gallery-item', href: `#/documents/${d.id}`, title: d.title, dataset: { doc: d.id } },
      h('span', { class: 'gallery-cap' }, pName.get(d.projectId) || ''));
    if (io) io.observe(tile); else tile.dataset.lazy = '1';
    return tile;
  }));
  return section(`${title} (${mine.length})`, h('div', {},
    photos.length ? grid : null,
    others.length ? h('ul', { class: 'mini-list mt' }, others.map((d) => h('li', {}, h('a', { href: `#/documents/${d.id}` },
      h('span', { class: 'mini-main' }, d.title, h('small', { class: 'muted' }, ` · ${typeLabel(d.type)}${pName.get(d.projectId) ? ` · ${pName.get(d.projectId)}` : ''}`)))))) : null));
}
