/**
 * Repository — נקודת הגישה היחידה לנתונים מהמסכים.
 * כאן נאכפים כללי הנתונים: מזהה, מספור, חותמות זמן, ארכיון במקום מחיקה, יומן פעילות, בדיקת כפילויות.
 *
 * Adapter (IndexedDB היום, Firestore בהמשך) חייב לממש:
 *   getAll(collection) → Promise<object[]>
 *   get(collection, id) → Promise<object|undefined>
 *   put(collection, record) → Promise<void>
 *   nextSequence(key) → Promise<number>   (אטומי)
 */
import { NUMBERING, DUPLICATE_KEYS, SEARCH_FIELDS, COLLECTIONS } from './schema.js';

const SYSTEM_FIELDS = new Set(['id', 'number', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'archivedAt', 'archivedBy']);

export function newId() {
  const rnd = (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36));
  return rnd.replace(/-/g, '').slice(0, 20);
}

/** אותיות סופיות מנורמלות, כך ש"משאף" מוצא גם "משאפים" */
const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
const normalize = (v) => String(v ?? '').trim().toLowerCase().replace(/[\s\-()+.'"׳״]/g, '').replace(/[ךםןףץ]/g, (c) => FINALS[c]);
/** טלפון ישראלי: 0501234567 ≡ ‎+972501234567 */
const normalizePhone = (v) => normalize(v).replace(/^972/, '0');

/**
 * rules: { [collection]: (next, current) => ({ ok, reason }) } — כללים עסקיים שנאכפים בכל שמירה,
 * כך שגם מסך שנכתב בטעות לא יוכל לעקוף אותם.
 */
export function createStore(adapter, { now = () => new Date().toISOString(), userId = 'owner', rules = {}, prepareFile = null } = {}) {
  const check = (collection, next, current) => {
    const r = rules[collection]?.(next, current);
    if (r && !r.ok) throw new Error(r.reason);
  };
  const listeners = new Set();
  const emit = (evt) => listeners.forEach((fn) => { try { fn(evt); } catch (e) { console.error(e); } });

  async function log(entityType, entityId, action, changes = null, summary = '') {
    await adapter.put('activity_logs', {
      id: newId(), entityType, entityId, action, changes, summary, at: now(), by: userId,
    });
  }

  async function assignNumber(collection) {
    const cfg = NUMBERING[collection];
    if (!cfg) return undefined;
    const year = now().slice(0, 4);
    const prefix = cfg.pattern.replace('{Y}', year);
    const seq = await adapter.nextSequence(`${collection}:${prefix}`);
    return prefix + String(seq).padStart(cfg.pad, '0');
  }

  function assertCollection(c) {
    if (!COLLECTIONS.includes(c)) throw new Error(`אוסף לא מוכר: ${c}`);
  }

  function clean(data) {
    const out = {};
    for (const [k, v] of Object.entries(data || {})) {
      if (SYSTEM_FIELDS.has(k)) continue;
      out[k] = typeof v === 'string' ? v.trim() : v;
    }
    return out;
  }

  const api = {
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    async list(collection, { includeArchived = false, archivedOnly = false } = {}) {
      assertCollection(collection);
      const all = await adapter.getAll(collection);
      if (archivedOnly) return all.filter((r) => r.archivedAt);
      return includeArchived ? all : all.filter((r) => !r.archivedAt);
    },

    /** רשומות לפי שדה אחד (למשל כל המקטעים של שיחה). ב-Firestore זו שאילתה, כדי שלא לטעון את כל האוסף. */
    async listWhere(collection, field, value, { includeArchived = false } = {}) {
      assertCollection(collection);
      const all = adapter.where ? await adapter.where(collection, field, value) : (await adapter.getAll(collection)).filter((r) => r[field] === value);
      return includeArchived ? all : all.filter((r) => !r.archivedAt);
    },

    async get(collection, id) {
      assertCollection(collection);
      return adapter.get(collection, id);
    },

    /** מחזיר רשומות קיימות שחולקות טלפון / דוא"ל / ח.פ. */
    async findDuplicates(collection, data, excludeId = null) {
      const keys = DUPLICATE_KEYS[collection] || [];
      if (!keys.length) return [];
      const all = await adapter.getAll(collection);
      const norm = (k, v) => (k === 'phone' || k === 'whatsapp' ? normalizePhone(v) : normalize(v));
      return all.filter((r) => r.id !== excludeId && keys.some((k) => data[k] && r[k] && norm(k, r[k]) === norm(k, data[k])))
        .map((r) => ({ record: r, fields: keys.filter((k) => data[k] && r[k] && norm(k, r[k]) === norm(k, data[k])) }));
    },

    async create(collection, data) {
      assertCollection(collection);
      const t = now();
      const record = {
        ...clean(data),
        id: newId(),
        number: await assignNumber(collection),
        createdAt: t, updatedAt: t, createdBy: userId, updatedBy: userId, archivedAt: null,
      };
      if (record.number === undefined) delete record.number;
      check(collection, record, null);
      await adapter.put(collection, record);
      await log(collection, record.id, 'create', null, record.number || '');
      emit({ type: 'create', collection, id: record.id, record });
      return record;
    },

    async update(collection, id, patch) {
      assertCollection(collection);
      const current = await adapter.get(collection, id);
      if (!current) throw new Error('הרשומה לא נמצאה');
      const p = clean(patch);
      const changes = {};
      for (const [k, v] of Object.entries(p)) {
        if (JSON.stringify(current[k] ?? null) !== JSON.stringify(v ?? null)) changes[k] = { from: current[k] ?? null, to: v ?? null };
      }
      if (!Object.keys(changes).length) return current;
      const next = { ...current, ...p, updatedAt: now(), updatedBy: userId };
      check(collection, next, current);
      await adapter.put(collection, next);
      const action = changes.status ? 'status' : 'update';
      await log(collection, id, action, changes);
      emit({ type: 'update', collection, id, record: next, prev: current, changes });
      return next;
    },

    /** אין מחיקה בלתי הפיכה — רק ארכיון, עם אפשרות שחזור. */
    async archive(collection, id, reason = '') {
      const current = await adapter.get(collection, id);
      if (!current) throw new Error('הרשומה לא נמצאה');
      if (current.archivedAt) return current;
      const next = { ...current, archivedAt: now(), archivedBy: userId, archiveReason: reason, updatedAt: now() };
      await adapter.put(collection, next);
      await log(collection, id, 'archive', null, reason);
      emit({ type: 'archive', collection, id });
      return next;
    },

    async restore(collection, id) {
      const current = await adapter.get(collection, id);
      if (!current) throw new Error('הרשומה לא נמצאה');
      const next = { ...current, archivedAt: null, archivedBy: null, archiveReason: null, updatedAt: now() };
      await adapter.put(collection, next);
      await log(collection, id, 'restore');
      emit({ type: 'restore', collection, id });
      return next;
    },

    async activity(entityType, entityId) {
      const all = await adapter.getAll('activity_logs');
      return all.filter((a) => a.entityType === entityType && a.entityId === entityId)
        .sort((a, b) => (a.at < b.at ? 1 : -1));
    },

    /** חיפוש חופשי בשדות שהוגדרו ב-SEARCH_FIELDS */
    async search(collection, query, opts) {
      const q = normalize(query);
      const rows = await api.list(collection, opts);
      if (!q) return rows;
      const fields = SEARCH_FIELDS[collection] || ['name'];
      const qPhone = normalizePhone(query);
      return rows.filter((r) => fields.some((f) => {
        if (!r[f]) return false;
        const v = f === 'phone' || f === 'whatsapp' ? normalizePhone(r[f]) : normalize(r[f]);
        return v.includes(f === 'phone' || f === 'whatsapp' ? qPhone : q);
      }));
    },

    /** שמירת קובץ (Blob). מחזיר מטא-דאטה לשמירה ברשומה. אין מחיקת קבצים. */
    async saveFile(file, { maxBytes = 25 * 1024 * 1024 } = {}) {
      if (!adapter.putFile) throw new Error('שמירת קבצים אינה נתמכת');
      if (prepareFile) file = await prepareFile(file); // בדפדפן: כיווץ תמונות (ui/image-shrink.js)
      if (file.size > maxBytes) throw new Error(`הקובץ גדול מדי (${Math.round(file.size / 1048576)}MB). הגבול הוא ${Math.round(maxBytes / 1048576)}MB.`);
      const fileId = newId();
      await adapter.putFile(fileId, file);
      return { fileId, fileName: file.name || 'קובץ', size: file.size, mime: file.type || 'application/octet-stream' };
    },
    async getFile(fileId) { return adapter.getFile ? adapter.getFile(fileId) : null; },

    /** גיבוי מלא כ-JSON */
    async exportAll({ files = true } = {}) {
      const data = {};
      for (const c of COLLECTIONS) data[c] = await adapter.getAll(c);
      try { data.__counters = adapter.exportCounters ? await adapter.exportCounters() : []; } catch { data.__counters = []; }
      // קבצים מצורפים — כ-base64 (כדי שהגיבוי יהיה שלם)
      data.__files = [];
      let fileIds = [];
      if (files && adapter.listFileIds) { try { fileIds = await adapter.listFileIds(); } catch { fileIds = []; } }
      {
        for (const id of fileIds) {
          const blob = await adapter.getFile(id);
          if (!blob) continue;
          const buf = new Uint8Array(await blob.arrayBuffer());
          let bin = '';
          for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
          data.__files.push({ id, type: blob.type, b64: btoa(bin) });
        }
      }
      return { format: 'import-system-backup', version: 1, exportedAt: now(), data };
    },

    /** שחזור מגיבוי — רק למסד ריק, כדי שלא לדרוס נתונים קיימים */
    async importAll(backup) {
      if (backup?.format !== 'import-system-backup') throw new Error('קובץ גיבוי לא תקין');
      for (const c of COLLECTIONS) {
        if ((await adapter.getAll(c)).length) throw new Error('השחזור אפשרי רק למערכת ריקה. קיימים נתונים — לא בוצע שינוי.');
      }
      for (const c of COLLECTIONS) for (const r of backup.data[c] || []) await adapter.put(c, r);
      if (adapter.importCounters) await adapter.importCounters(backup.data.__counters || []);
      for (const f of backup.data.__files || []) {
        const bin = atob(f.b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        await adapter.putFile?.(f.id, new Blob([bytes], { type: f.type }));
      }
      emit({ type: 'import' });
    },
  };
  return api;
}
