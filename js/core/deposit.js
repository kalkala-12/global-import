/** מקדמה שהספק דורש: אחוז מערך ההצעה / ההזמנה. נבדק ב-tests/finance-project.test.js */
export function depositMinor(totalMinor, pct) {
  const n = Number(pct);
  if (totalMinor === null || totalMinor === undefined || !n || n <= 0) return null;
  return Math.round((totalMinor * n) / 100);
}
