/**
 * כסף — כל הסכומים נשמרים כמספרים שלמים. אסור להשתמש בנקודה צפה לחישובי כסף.
 *
 *  - סכום (amountMinor): יחידה קטנה של המטבע (אגורות / סנטים / פן). 12.34$ → 1234
 *  - מחיר ליחידה (price4): 4 ספרות אחרי הנקודה. 0.035$ → 350
 *  - שער המרה (rate6): 6 ספרות אחרי הנקודה. 3.712345 → 3712345
 *
 * חישובי ביניים נעשים ב-BigInt כדי למנוע גלישה.
 */

export const CURRENCIES = Object.freeze({
  ILS: { code: 'ILS', minorDigits: 2, label: 'שקל', symbol: '₪' },
  USD: { code: 'USD', minorDigits: 2, label: 'דולר', symbol: '$' },
  CNY: { code: 'CNY', minorDigits: 2, label: 'יואן', symbol: '¥' },
  EUR: { code: 'EUR', minorDigits: 2, label: 'אירו', symbol: '€' },
});

export const BASE_CURRENCY = 'ILS';
export const PRICE_SCALE = 4;
export const RATE_SCALE = 6;

const pow10 = (n) => 10n ** BigInt(n);

export function assertCurrency(code) {
  if (!CURRENCIES[code]) throw new Error(`מטבע לא נתמך: ${code}`);
  return CURRENCIES[code];
}

/** חילוק BigInt עם עיגול חצי-הרחק-מאפס (2.5→3, ‎-2.5→‎-3). */
export function divRound(a, b) {
  a = BigInt(a); b = BigInt(b);
  if (b === 0n) throw new Error('חילוק באפס');
  const neg = (a < 0n) !== (b < 0n);
  const absA = a < 0n ? -a : a;
  const absB = b < 0n ? -b : b;
  const q = (absA * 2n + absB) / (absB * 2n);
  return neg ? -q : q;
}

function toSafeNumber(big) {
  if (big > BigInt(Number.MAX_SAFE_INTEGER) || big < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error('הסכום חורג מהטווח הנתמך');
  }
  return Number(big);
}

/**
 * ממיר טקסט עשרוני ("1,234.567", "‎-0.5") למספר שלם בקנה מידה נתון, עם עיגול.
 * לא עובר דרך parseFloat.
 */
export function parseScaled(input, scale) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) throw new Error('מספר לא תקין');
    input = String(input);
  }
  const s = String(input ?? '').trim().replace(/[,\s‎‏₪$¥€]/g, '');
  if (s === '') return null;
  const m = /^([+-])?(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[2] === '' && (m[3] ?? '') === '')) throw new Error(`ערך מספרי לא תקין: "${input}"`);
  const sign = m[1] === '-' ? -1n : 1n;
  const intPart = m[2] || '0';
  const frac = m[3] ?? '';
  const keep = frac.slice(0, scale).padEnd(scale, '0');
  let value = BigInt(intPart) * pow10(scale) + BigInt(keep || '0');
  const rest = frac.slice(scale);
  if (rest.length && Number(rest[0]) >= 5) value += 1n; // עיגול חצי-הרחק-מאפס
  return toSafeNumber(sign * value);
}

export const parseMinor = (input, currency = BASE_CURRENCY) =>
  parseScaled(input, assertCurrency(currency).minorDigits);
export const parsePrice4 = (input) => parseScaled(input, PRICE_SCALE);
export const parseRate6 = (input) => parseScaled(input, RATE_SCALE);

/** ממיר מספר שלם בקנה מידה לטקסט עשרוני מדויק: (1234, 2) → "12.34" */
export function scaledToString(value, scale) {
  if (value === null || value === undefined) return '';
  let big = BigInt(value);
  const neg = big < 0n;
  if (neg) big = -big;
  const str = big.toString().padStart(scale + 1, '0');
  const int = str.slice(0, str.length - scale);
  const frac = scale ? '.' + str.slice(-scale) : '';
  return (neg ? '-' : '') + int + frac;
}

/** ערך סחורה: כמות × מחיר ליחידה (price4), מעוגל ליחידה קטנה של המטבע. */
export function goodsValueMinor(qty, unitPrice4, currency = 'USD') {
  const digits = assertCurrency(currency).minorDigits;
  assertQty(qty);
  return toSafeNumber(divRound(BigInt(qty) * BigInt(unitPrice4), pow10(PRICE_SCALE - digits)));
}

/** המרת סכום למטבע אחר לפי שער (rate6 = כמה יחידות יעד ליחידת מקור). */
export function convertMinor(amountMinor, rate6, from = 'USD', to = BASE_CURRENCY) {
  const dFrom = assertCurrency(from).minorDigits;
  const dTo = assertCurrency(to).minorDigits;
  if (from === to) return amountMinor;
  const num = BigInt(amountMinor) * BigInt(rate6) * pow10(dTo);
  const den = pow10(RATE_SCALE) * pow10(dFrom);
  return toSafeNumber(divRound(num, den));
}

/**
 * בונה רשומת סכום מלאה לשמירה: מקור + שער + סכום בשקלים.
 * השער "מוקפא" ברשומה, כך שעדכון שער עתידי לא משנה רשומות היסטוריות.
 */
export function moneyRecord(amountMinor, currency, rate6) {
  assertCurrency(currency);
  if (currency === BASE_CURRENCY) {
    return { amountMinor, currency, rate6: 10 ** RATE_SCALE, amountIlsMinor: amountMinor };
  }
  if (!Number.isInteger(rate6) || rate6 <= 0) throw new Error('חסר שער המרה');
  return { amountMinor, currency, rate6, amountIlsMinor: convertMinor(amountMinor, rate6, currency, BASE_CURRENCY) };
}

export function sumMinor(list) {
  return toSafeNumber(list.reduce((acc, v) => acc + BigInt(v || 0), 0n));
}

export function assertQty(qty) {
  if (!Number.isSafeInteger(qty) || qty < 0) throw new Error('כמות חייבת להיות מספר שלם אי-שלילי');
}

/** תצוגה בעברית. משתמש בטקסט מדויק ולא ב-float. */
export function formatMinor(amountMinor, currency = BASE_CURRENCY) {
  if (amountMinor === null || amountMinor === undefined) return '—';
  const { minorDigits } = assertCurrency(currency);
  const fmt = new Intl.NumberFormat('he-IL', {
    style: 'currency', currency, minimumFractionDigits: minorDigits, maximumFractionDigits: minorDigits,
  });
  return fmt.format(scaledToString(amountMinor, minorDigits));
}

export function formatPrice4(price4, currency = 'USD') {
  if (price4 === null || price4 === undefined) return '—';
  const fmt = new Intl.NumberFormat('he-IL', {
    style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: PRICE_SCALE,
  });
  return fmt.format(scaledToString(price4, PRICE_SCALE));
}
