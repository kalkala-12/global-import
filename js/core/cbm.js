/**
 * מחשבון CBM.
 * CBM = (אורך × רוחב × גובה בס"מ) / 1,000,000 × מספר קרטונים
 * החישוב נעשה במילימטרים שלמים (דיוק של 0.1 ס"מ), והתוצאה מעוגלת ל-4 ספרות.
 */
import { parseScaled, divRound, scaledToString } from './money.js';

export function cartonCbm4({ lengthCm, widthCm, heightCm, cartons }) {
  const l = parseScaled(lengthCm, 1), w = parseScaled(widthCm, 1), h = parseScaled(heightCm, 1);
  if ([l, w, h].some((v) => v === null || v <= 0)) throw new Error('יש להזין אורך, רוחב וגובה חיוביים');
  if (!Number.isSafeInteger(cartons) || cartons < 0) throw new Error('מספר קרטונים חייב להיות שלם');
  // mm³ × קרטונים → מ"ק: חלוקה ב-10^9. שמירה ב-4 ספרות: × 10^4
  const mm3 = BigInt(l) * BigInt(w) * BigInt(h) * BigInt(cartons);
  return Number(divRound(mm3 * 10000n, 1000000000n));
}

export function totalCbm4(packages) {
  return packages.reduce((sum, p) => sum + cartonCbm4(p), 0);
}

export const formatCbm4 = (cbm4) => `${scaledToString(cbm4, 4)} CBM`;
