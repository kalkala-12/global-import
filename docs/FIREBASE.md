# חיבור ל-Firebase ופריסה ל-Netlify

הקוד לחיבור כבר כתוב. כרגע המערכת עובדת במצב מקומי, כי `js/config.js` מכיל `FIREBASE_CONFIG = null`. ההפעלה לוקחת כ-20 דקות.

> **מה נבדק ומה לא:** ה-Adapter וכללי האבטחה נבדקו עם ה-SDK האמיתי של Firebase מול האמולטור הרשמי של Google (`emulator/`, 9 בדיקות): יצירה, מספור מקבילי משני מכשירים, קבצים, גיבוי, הרשאות owner/viewer, חסימת משתמש זר, ואין מחיקה. מה שלא נבדק: פרויקט Firebase אמיתי בענן, וטעינת ה-SDK מה-CDN בדפדפן. **אחרי החיבור צריך להריץ את רשימת הבדיקות בסעיף 6.**

## 1. יצירת פרויקט Firebase

1. נכנסים ל-https://console.firebase.google.com ולוחצים **Add project**.
2. **Build → Firestore Database → Create database.**
   - מצב: Production.
   - מיקום מומלץ: `europe-west1`. **אי אפשר לשנות אותו אחר כך.**
3. **Build → Storage → Get started.** בוחרים את אותו מיקום.
   - שימו לב: בפרויקטים חדשים Storage **דורש** מעבר לתוכנית Blaze (תשלום לפי שימוש, עם כרטיס אשראי). בשימוש של עסק קטן העלות בפועל היא לרוב אפס או קרובה לאפס, כי יש מכסה חינמית. כדאי להגדיר התראת תקציב (למשל 5$) ב-Google Cloud Billing → Budgets.
4. **Build → Authentication → Get started → Email/Password → Enable.**

## 2. יצירת המשתמש הראשון

1. **Authentication → Users → Add user.** מזינים דוא"ל וסיסמה חזקה.
2. מעתיקים את ה-**User UID** של המשתמש החדש.
3. **Firestore → Start collection.**
   - שם האוסף: `users`.
   - Document ID: ה-UID שהעתקתם.
   - שדות: `role` = `owner` (string), `email` = הדוא"ל.

בלי המסמך הזה גם משתמש מחובר לא יקבל גישה לנתונים. זו ההגנה.

## 3. כללי אבטחה

מעתיקים את התוכן של `firebase/firestore.rules` אל **Firestore → Rules → Publish**.
מעתיקים את התוכן של `firebase/storage.rules` אל **Storage → Rules → Publish**.
- כללי ה-Storage בודקים את רשימת `users` שב-Firestore. בפרסום הראשון Firebase יציג חלון שמבקש הרשאה לכך. **לוחצים Grant / אישור.** בלי זה אף אחד לא יוכל להעלות או לפתוח קבצים.

לחלופין, אם Firebase CLI מותקן אצלכם:

```bash
firebase deploy --only firestore:rules,storage
```

מה הכללים אוכפים:
- רק משתמש מחובר שמופיע באוסף `users` יכול לקרוא נתונים.
- כתיבה מותרת רק לתפקידים `owner` ו-`staff`.
- תפקיד `viewer` יכול לקרוא בלבד.
- אין מחיקה לאף אחד, כי המערכת עובדת עם ארכיון.
- העלאת קבצים רק ל-`owner` ו-`staff`. אי אפשר לדרוס קובץ קיים. כל קובץ חייב להיות קטן מ-25MB.

### 3א. הרשאת הורדת קבצים בדפדפן (CORS) — פעם אחת

הדפדפן לא יורשה להוריד קבצים מ-Storage (תצוגה מקדימה, גיבוי) עד שמגדירים זאת. לא צריך להתקין כלום:

1. נכנסים ל-https://console.cloud.google.com, בוחרים את הפרויקט, ולוחצים על סמל ה-Cloud Shell (`>_`) למעלה מימין.
2. מדביקים ומריצים (מחליפים את `BUCKET` בשם ה-bucket מ-Storage, למשל `my-import-app.firebasestorage.app`):

```bash
echo '[{"origin":["*"],"method":["GET"],"maxAgeSeconds":3600}]' > cors.json
gcloud storage buckets update gs://BUCKET --cors-file=cors.json
```

ההגדרה הזו מתירה רק קריאה, ורק עם התחברות תקפה (הכללים עדיין חלים). אותו תוכן נמצא גם ב-`firebase/cors.json`.

## 4. הגדרת ה-config

1. **Project settings (⚙️) → General → Your apps → Web (`</>`) → Register app.**
2. מעתיקים את האובייקט `firebaseConfig` אל `js/config.js`:

```js
export const FIREBASE_CONFIG = {
  apiKey: '...',
  authDomain: '....firebaseapp.com',
  projectId: '...',
  storageBucket: '....firebasestorage.app',
  messagingSenderId: '...',
  appId: '...',
};
```

ה-`apiKey` של Firebase Web **אינו סוד**, ומותר שיהיה בקוד. ההגנה על הנתונים היא ב-Rules ובהתחברות.

## 5. GitHub ו-Netlify

1. יוצרים מאגר **פרטי** ב-GitHub ומעלים אליו את כל התיקייה.
2. ב-Netlify: **Add new site → Import from Git → בוחרים את המאגר.**
   - Build command: ריק.
   - Publish directory: `.`
3. אחרי הפריסה: **Firebase → Authentication → Settings → Authorized domains → מוסיפים את הדומיין של Netlify.**

הקובץ `netlify.toml` כבר כולל כותרות אבטחה (CSP) שמתאימות ל-Firebase, ומונע גישה מהאתר לתיקיות `tests`, `firebase`, `emulator` ו-`docs`.

## 6. העברת נתונים ובדיקה אחרי החיבור

1. **לפני** שמחליפים את ה-config, במצב המקומי: **הגדרות ← ייצוא גיבוי (JSON).** הגיבוי כולל גם את הקבצים.
2. אחרי החיבור וההתחברות: **הגדרות ← שחזור מגיבוי.** השחזור אפשרי רק למערכת ריקה.
3. רשימת בדיקות:
   - [ ] התחברות, התנתקות ושחזור סיסמה.
   - [ ] משתמש שלא מופיע באוסף `users` לא רואה נתונים.
   - [ ] יצירת לקוח מהמחשב, ובדיקה שהוא מופיע גם בטלפון.
   - [ ] מספור רץ ברצף (C-0001, C-0002…) גם כשיוצרים רשומות משני מכשירים.
   - [ ] העלאת תמונה מהאייפון לפרויקט, ופתיחה שלה מהמחשב.
   - [ ] הכנסה במטבע זר נשמרת עם השער שהוזן.
   - [ ] בקשת לקוח לא נסגרת בלי סימון "אני בדקתי".
   - [ ] **הגדרות ← בדיקת תקינות** עוברת בלי שגיאות.

## 7. גיבויים

- **ייצוא ידני:** הגדרות ← ייצוא גיבוי, שבועי. הגיבוי כולל רשומות, מונים וקבצים.
- **גיבוי אוטומטי בענן:** **Firestore → Disaster recovery → Backups** מאפשר גיבוי יומי מתוזמן. נדרשת תוכנית Blaze.
