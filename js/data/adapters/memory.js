/** Adapter בזיכרון — לבדיקות אוטומטיות בלבד. */
export function createMemoryAdapter() {
  const db = new Map();
  const counters = new Map();
  const files = new Map();
  const coll = (c) => { if (!db.has(c)) db.set(c, new Map()); return db.get(c); };
  const clone = (o) => (o === undefined ? undefined : structuredClone(o));
  return {
    async getAll(c) { return [...coll(c).values()].map(clone); },
    async get(c, id) { return clone(coll(c).get(id)); },
    async put(c, r) { coll(c).set(r.id, clone(r)); },
    async nextSequence(key) { const n = (counters.get(key) || 0) + 1; counters.set(key, n); return n; },
    async exportCounters() { return [...counters].map(([key, value]) => ({ key, value })); },
    async importCounters(list) { for (const { key, value } of list) counters.set(key, value); },
    async putFile(id, blob) { files.set(id, blob); },
    async getFile(id) { return files.get(id) || null; },
    async listFileIds() { return [...files.keys()]; },
  };
}
