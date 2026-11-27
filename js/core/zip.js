/**
 * קורא ZIP מינימלי לדפדפן ול-Node, בלי ספריות: קורא את התוכן (Central Directory) ופורס רק את הקבצים שמבקשים.
 * פריסה בעזרת DecompressionStream('deflate-raw') — קיים בכרום, בספארי 16.4+ ובפיירפוקס 113+.
 * כך גם קובץ ייצוא גדול (עם סרטונים) לא נטען כולו לזיכרון.
 */

const u16 = (v, o) => v.getUint16(o, true);
const u32 = (v, o) => v.getUint32(o, true);

async function view(blob, start, end) {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}

function decodeName(bytes, utf8) {
  try { return new TextDecoder(utf8 ? 'utf-8' : 'utf-8', { fatal: false }).decode(bytes); } catch { return ''; }
}

/** מחזיר { entries: [{ name, size, compressedSize, method, offset }], read(entry, type?) → Blob } */
export async function readZip(blob) {
  const tailLen = Math.min(blob.size, 65557);
  const tail = await view(blob, blob.size - tailLen, blob.size);
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('הקובץ אינו ZIP תקין');
  let count = u16(tail, eocd + 10);
  let cdSize = u32(tail, eocd + 12);
  let cdOffset = u32(tail, eocd + 16);
  if (cdOffset === 0xffffffff || count === 0xffff) {
    // ZIP64: מאתרים את רשומת ה-EOCD של ZIP64
    const loc = eocd - 20;
    if (loc < 0 || u32(tail, loc) !== 0x07064b50) throw new Error('קובץ ZIP גדול מדי (ZIP64) שאינו נתמך');
    const z64off = Number(tail.getBigUint64(loc + 8, true));
    const z = await view(blob, z64off, z64off + 56);
    count = Number(z.getBigUint64(32, true));
    cdSize = Number(z.getBigUint64(40, true));
    cdOffset = Number(z.getBigUint64(48, true));
  }
  const cd = await view(blob, cdOffset, cdOffset + cdSize);
  const bytes = new Uint8Array(cd.buffer, cd.byteOffset, cd.byteLength);
  const entries = [];
  let p = 0;
  for (let i = 0; i < count && p + 46 <= cd.byteLength; i++) {
    if (u32(cd, p) !== 0x02014b50) throw new Error('תוכן ה-ZIP פגום');
    const flags = u16(cd, p + 8);
    const method = u16(cd, p + 10);
    let compressedSize = u32(cd, p + 20);
    let size = u32(cd, p + 24);
    const nameLen = u16(cd, p + 28);
    const extraLen = u16(cd, p + 30);
    const commentLen = u16(cd, p + 32);
    let offset = u32(cd, p + 42);
    const name = decodeName(bytes.subarray(p + 46, p + 46 + nameLen), flags & 0x800);
    // ZIP64 extra field
    let e = p + 46 + nameLen;
    const eEnd = e + extraLen;
    while (e + 4 <= eEnd) {
      const id = u16(cd, e); const len = u16(cd, e + 2);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === 0xffffffff) { size = Number(cd.getBigUint64(q, true)); q += 8; }
        if (compressedSize === 0xffffffff) { compressedSize = Number(cd.getBigUint64(q, true)); q += 8; }
        if (offset === 0xffffffff) { offset = Number(cd.getBigUint64(q, true)); }
      }
      e += 4 + len;
    }
    if (!name.endsWith('/')) entries.push({ name, size, compressedSize, method, offset, encrypted: !!(flags & 1) });
    p += 46 + nameLen + extraLen + commentLen;
  }

  async function read(entry, type = '') {
    if (entry.encrypted) throw new Error(`הקובץ ${entry.name} מוצפן`);
    const lh = await view(blob, entry.offset, entry.offset + 30);
    if (u32(lh, 0) !== 0x04034b50) throw new Error('תוכן ה-ZIP פגום');
    const start = entry.offset + 30 + u16(lh, 26) + u16(lh, 28);
    const raw = blob.slice(start, start + entry.compressedSize);
    if (entry.method === 0) return new Blob([raw], { type });
    if (entry.method !== 8) throw new Error(`שיטת דחיסה לא נתמכת בקובץ ${entry.name}`);
    if (typeof DecompressionStream === 'undefined') throw new Error('הדפדפן ישן מדי לפתיחת ZIP. אפשר לחלץ את הקבצים ולבחור אותם ישירות.');
    const out = await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    return type ? new Blob([out], { type }) : out;
  }

  return { entries, read };
}

export async function isZip(blob) {
  if (!blob || blob.size < 4) return false;
  const v = await view(blob, 0, 4);
  return u32(v, 0) === 0x04034b50;
}
