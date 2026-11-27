/**
 * Adapter ל-Firebase: Firestore (רשומות), Storage (קבצים). אותו ממשק כמו IndexedDbAdapter.
 * ה-SDK מוזרק (sdk) — כך אפשר לבדוק את ה-Adapter גם בלי רשת (tests/firestore-adapter.test.js).
 *
 * מבנה: אוסף לכל ישות ברמה העליונה (/customers/{id} ...), מונים ב-/_counters/{key}, קבצים ב-Storage תחת files/{id}.
 */

/** Firestore לא מקבל undefined — מסירים */
const clean = (o) => JSON.parse(JSON.stringify(o, (k, v) => (v === undefined ? null : v)));

export function createFirestoreAdapter(sdk, { db, storage }) {
  const { collection, doc, getDocs, getDoc, setDoc, runTransaction, ref, uploadBytes, getBlob, listAll } = sdk;
  return {
    async getAll(c) {
      const snap = await getDocs(collection(db, c));
      return snap.docs.map((d) => d.data());
    },
    /** שאילתה לפי שדה (אם ה-SDK תומך — תמיד באתר; בבדיקות עם SDK מדומה נופלים ל-getAll) */
    ...(sdk.query && sdk.where ? { async where(c, field, value) {
      const snap = await getDocs(sdk.query(collection(db, c), sdk.where(field, '==', value)));
      return snap.docs.map((d) => d.data());
    } } : {}),
    async get(c, id) {
      const snap = await getDoc(doc(db, c, id));
      return snap.exists() ? snap.data() : undefined;
    },
    async put(c, r) { await setDoc(doc(db, c, r.id), clean(r)); },
    /** מונה אטומי בטרנזקציה — בטוח גם כשעובדים מכמה מכשירים במקביל */
    async nextSequence(key) {
      const r = doc(db, '_counters', key.replace(/\//g, '_'));
      return runTransaction(db, async (tx) => {
        const snap = await tx.get(r);
        const value = (snap.exists() ? snap.data().value : 0) + 1;
        tx.set(r, { key, value });
        return value;
      });
    },
    async exportCounters() { return (await getDocs(collection(db, '_counters'))).docs.map((d) => d.data()); },
    async importCounters(list) { for (const c of list) await setDoc(doc(db, '_counters', c.key.replace(/\//g, '_')), c); },
    async putFile(id, blob) { await uploadBytes(ref(storage, `files/${id}`), blob, { contentType: blob.type || 'application/octet-stream' }); },
    async getFile(id) { try { return await getBlob(ref(storage, `files/${id}`)); } catch { return null; } },
    async listFileIds() { return (await listAll(ref(storage, 'files'))).items.map((i) => i.name); },
  };
}

/** טוען את Firebase מה-CDN, מפעיל מטמון מקומי (עבודה גם בלי רשת), ומחזיר { adapter, auth, authApi } */
export async function connectFirebase(config, version) {
  const base = `https://www.gstatic.com/firebasejs/${version}`;
  const [appMod, fsMod, stMod, authMod] = await Promise.all([
    import(`${base}/firebase-app.js`), import(`${base}/firebase-firestore.js`),
    import(`${base}/firebase-storage.js`), import(`${base}/firebase-auth.js`),
  ]);
  const app = appMod.initializeApp(config);
  let db;
  try {
    db = fsMod.initializeFirestore(app, { localCache: fsMod.persistentLocalCache({ tabManager: fsMod.persistentMultipleTabManager() }) });
  } catch { db = fsMod.getFirestore(app); }
  const storage = stMod.getStorage(app);
  const auth = authMod.getAuth(app);
  // לבדיקות בלבד: חיבור לאמולטור המקומי (emulator/). באתר האמיתי השדה הזה לא קיים.
  if (config.emulatorHost) {
    const host = config.emulatorHost;
    authMod.connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
    fsMod.connectFirestoreEmulator(db, host, 8080);
    stMod.connectStorageEmulator(storage, host, 9199);
  }
  const sdk = { ...fsMod, ...stMod };
  return { adapter: createFirestoreAdapter(sdk, { db, storage }), auth, authApi: authMod };
}
