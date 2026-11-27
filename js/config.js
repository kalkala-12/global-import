/**
 * הגדרות חיבור ל-Firebase.
 * כל עוד FIREBASE_CONFIG = null — המערכת עובדת במצב מקומי (IndexedDB בדפדפן).
 * כדי להתחבר: מדביקים כאן את ה-config מ-Firebase Console (ראו docs/FIREBASE.md).
 * מפתח ה-Web של Firebase אינו סוד — ההגנה על הנתונים היא ב-Security Rules ובהתחברות.
 */
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBvjXmcstRpJXFHHLt30W7VVizuIgqDteg',
  authDomain: 'global-import-m.firebaseapp.com',
  projectId: 'global-import-m',
  storageBucket: 'global-import-m.firebasestorage.app',
  messagingSenderId: '966073631107',
  appId: '1:966073631107:web:b50e3bd6da6be12bcb36b6',
};
/* דוגמה:
export const FIREBASE_CONFIG = {
  apiKey: 'AIza...',
  authDomain: 'my-import-app.firebaseapp.com',
  projectId: 'my-import-app',
  storageBucket: 'my-import-app.firebasestorage.app',
  messagingSenderId: '000000000000',
  appId: '1:000000000000:web:xxxxxxxx',
};
*/
export const FIREBASE_SDK_VERSION = '10.12.4';
