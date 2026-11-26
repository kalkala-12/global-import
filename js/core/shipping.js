/**
 * חישובי משלוח — טהורים, נבדקים ב-tests/shipping.test.js
 * CBM = (אורך × רוחב × גובה בס"מ) / 1,000,000 × מספר קרטונים
 */
import { cartonCbm4 } from './cbm.js';
import { parseScaled, sumMinor, scaledToString } from './money.js';

export const COST_FIELDS = [
  ['freightMinor', 'מחיר שילוח'], ['insuranceMinor', 'ביטוח'], ['customsMinor', 'מכס'],
  ['taxesMinor', 'מסים'], ['brokerageMinor', 'עמילות מכס'], ['extraMinor', 'הוצאות נוספות'],
];

/** משקל בק"ג בדיוק של גרם: "12.5" → 12500 */
export const parseKg3 = (v) => parseScaled(v, 3);
export const formatKg3 = (g) => (g === null || g === undefined ? '—' : `${scaledToString(g, 3).replace(/\.?0+$/, '')} ק"ג`);

export function packageTotals(pkg) {
  const cartons = pkg.cartons || 0;
  return {
    cbm4: cartonCbm4(pkg),
    cartons,
    grossG: (pkg.grossKgPerCarton3 || 0) * cartons,
    netG: (pkg.netKgPerCarton3 || 0) * cartons,
  };
}

export function shipmentTotals(shipment) {
  const pk = (shipment.packages || []).map(packageTotals);
  return {
    cbm4: pk.reduce((a, p) => a + p.cbm4, 0),
    cartons: pk.reduce((a, p) => a + p.cartons, 0),
    grossG: pk.reduce((a, p) => a + p.grossG, 0),
    netG: pk.reduce((a, p) => a + p.netG, 0),
    costMinor: sumMinor(COST_FIELDS.map(([k]) => shipment[k] || 0)),
  };
}

/** סיכום לפרויקט (כל המשלוחים שלא בוטלו) */
export function projectShippingTotals(shipments) {
  const live = shipments.filter((s) => s.status !== 'cancelled' && !s.archivedAt);
  const t = live.map(shipmentTotals);
  return {
    count: live.length,
    cbm4: t.reduce((a, x) => a + x.cbm4, 0),
    cartons: t.reduce((a, x) => a + x.cartons, 0),
    grossG: t.reduce((a, x) => a + x.grossG, 0),
  };
}

/** משקל לחיוב באווירי/אקספרס: הגבוה מבין ברוטו לנפחי (1 CBM = 167 ק"ג באווירי, 200 באקספרס) */
export function chargeableKg3(totals, mode) {
  const factor = mode === 'express' ? 200 : mode === 'air' ? 167 : null;
  if (!factor) return null;
  const volumetricG = Math.round((totals.cbm4 * factor * 1000) / 10000);
  return Math.max(totals.grossG, volumetricG);
}

/** משלוח "צפוי להגיע" בתוך N ימים */
export function arrivingSoon(s, today, days = 7) {
  if (!s.etaDate || ['delivered', 'cancelled'].includes(s.status) || s.arrivedAt) return false;
  const lim = new Date(today + 'T00:00:00Z'); lim.setUTCDate(lim.getUTCDate() + days);
  return s.etaDate <= lim.toISOString().slice(0, 10);
}
