/**
 * "מה תרצה לעשות היום?" — מתאים טקסט חופשי לאחת מהפעולות במסך הפתיחה, לפי מילות מפתח.
 * רץ במכשיר, בלי AI ובלי עלות. נבדק ב-tests/guided.test.js.
 */
export const INTENTS = [
  { key: 'order', words: ['להזמין', 'הזמנה', 'מזמין', 'רוצה', 'מוצר', 'צריך', 'מחפש', 'מבקש', 'כמות', 'יחידות', 'התקשר', 'פנה', 'פנייה', 'עסקה', 'ייצור', 'לייצר', 'order'] },
  { key: 'customer', words: ['לקוח חדש', 'לקוח', 'ליד', 'פרטים', 'טלפון', 'איש קשר', 'להוסיף לקוח', 'customer'] },
  { key: 'supplierQuote', words: ['הצעה מספק', 'הצעת מחיר מספק', 'ספק שלח', 'ספק החזיר', 'מחיר ליחידה', 'מחיר', 'הצעה', 'ציטוט', 'quote', 'price', 'moq'] },
  { key: 'supplier', words: ['ספק חדש', 'ספק', 'מפעל', 'יצרן', 'סין', 'alibaba', 'עליבאבא', 'supplier', 'factory'] },
  { key: 'update', words: ['עדכון', 'לעדכן', 'סטטוס', 'אישר', 'אישור', 'ייצור', 'נשלח', 'הגיע', 'משלוח', 'דוגמית', 'דוגמיות', 'קיים', 'פרויקט'] },
  { key: 'task', words: ['משימה', 'תזכורת', 'להזכיר', 'לזכור', 'מחר', 'לחזור', 'todo'] },
  { key: 'money', words: ['תשלום', 'שילם', 'כסף', 'עמלה', 'חשבונית', 'קבלה', 'הוצאה', 'הכנסה', 'העברה', 'payment'] },
  { key: 'whatsapp', words: ['וואטסאפ', 'ווטסאפ', 'whatsapp', 'שיחה', 'צ\'אט', 'הודעות'] },
];

const norm = (s) => String(s || '').toLowerCase().replace(/[״"׳'.,!?]/g, ' ').replace(/\s+/g, ' ').trim();

/** מחזיר את מפתחות הפעולות לפי התאמה, הכי מתאימה ראשונה. טקסט ריק → [] */
export function matchIntents(text) {
  const t = ` ${norm(text)} `;
  if (!t.trim()) return [];
  const scored = INTENTS.map((it, i) => {
    let score = 0;
    for (const w of it.words) {
      const nw = norm(w);
      // מילה מלאה (גם עם ו/ה/ל/ש/ב בהתחלה) שווה יותר מחלק ממילה; ביטוי של כמה מילים שווה יותר
      const weight = nw.includes(' ') ? 3 : 1;
      if (new RegExp(`[ ][ובהלשמכ]?${nw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[ ]`).test(t)) score += 2 * weight;
      else if (t.includes(nw)) score += weight;
    }
    return { key: it.key, score, i };
  }).filter((x) => x.score > 0);
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.key);
}
