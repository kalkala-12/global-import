/**
 * כיווץ תמונות לפני העלאה: תמונה גדולה מהטלפון (3–5MB) יורדת לכ-300–500KB,
 * עד 2000 פיקסלים בצד הארוך, JPEG באיכות 82%. חדה מספיק לספק ולמסך, ותופסת פי 10 פחות מקום.
 * רק תמונות רגילות (JPEG / PNG / WebP / HEIC). PDF, קבצי עיצוב, SVG ו-GIF לא נוגעים.
 * אם משהו נכשל, או שהתוצאה לא קטנה יותר, נשמר המקור.
 */
const MAX_SIDE = 2000;
const QUALITY = 0.82;
const MIN_BYTES = 600 * 1024; // מתחת לזה לא שווה לגעת

const SHRINKABLE = /^image\/(jpeg|jpg|png|webp|heic|heif)$/i;
const SHRINKABLE_EXT = /\.(jpe?g|png|webp|heic|heif)$/i;

export function shouldShrink(file) {
  if (!file || file.size < MIN_BYTES) return false;
  return SHRINKABLE.test(file.type || '') || (!file.type && SHRINKABLE_EXT.test(file.name || ''));
}

export async function shrinkImage(file) {
  if (!shouldShrink(file) || typeof createImageBitmap !== 'function') return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale); const h = Math.round(bmp.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // PNG שקוף → רקע לבן
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', QUALITY));
    if (!blob || blob.size >= file.size) return file;
    const name = String(file.name || 'image').replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg', lastModified: file.lastModified || Date.now() });
  } catch (e) {
    console.warn('כיווץ תמונה נכשל, נשמר המקור:', e.message);
    return file;
  }
}
