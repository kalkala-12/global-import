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

  /*
   * מראה חיה של כל אוסף שנפתח: מאזין (onSnapshot) אחד לאוסף, והנתונים נשמרים בזיכרון.
   * הפתיחה הראשונה מחכה לנתונים (מהמטמון במכשיר, או מהשרת אם המטמון ריק), ומשם כל מעבר מסך מיידי.
   * שינויים ממכשיר אחר מגיעים לבד דרך המאזין. בלי onSnapshot (בבדיקות) — קריאה רגילה בכל פעם.
   */
  const live = new Map(); // collection → { map: Map(id → record), ready: Promise }
  const remoteListeners = new Set();
  function watch(c) {
    if (!sdk.onSnapshot) return null;
    let w = live.get(c);
    if (w) return w;
    w = { map: new Map() };
    w.ready = new Promise((resolve) => {
      let first = true;
      let fallback = null;
      const settle = () => { if (fallback) clearTimeout(fallback); resolve(); };
      sdk.onSnapshot(collection(db, c), { includeMetadataChanges: false }, (snap) => {
        const changes = snap.docChanges();
        for (const ch of changes) {
          if (ch.type === 'removed') w.map.delete(ch.doc.id);
          else w.map.set(ch.doc.id, ch.doc.data());
        }
        if (first) {
          first = false;
          // מטמון ריק במכשיר חדש: מחכים לשרת (עד 10 שניות) במקום להציג "אין רשומות" בטעות
          if (snap.metadata?.fromCache && snap.empty) { fallback = setTimeout(resolve, 10000); return; }
          settle(); return;
        }
        settle();
        if (changes.length && !snap.metadata?.hasPendingWrites) remoteListeners.forEach((fn) => { try { fn(c); } catch { /* */ } });
      }, () => { live.delete(c); settle(); });
    });
    live.set(c, w);
    return w;
  }
  const cached = async (c) => {
    const w = watch(c);
    if (!w) return null;
    await w.ready;
    return live.get(c) === w ? w : null; // המאזין נכשל (למשל אין הרשאה) — קריאה רגילה
  };

  return {
    /** נקרא כששינוי הגיע ממכשיר אחר (לא מכתיבה מקומית) */
    onRemoteChange(fn) { remoteListeners.add(fn); return () => remoteListeners.delete(fn); },
    /** פותח מאזינים לכמה אוספים במקביל (בכניסה), כדי שכל מסך ייפתח מיד */
    prewarm(collections) { for (const c of collections) watch(c); },
    async getAll(c) {
      const w = await cached(c);
      if (w) return [...w.map.values()];
      const snap = await getDocs(collection(db, c));
      return snap.docs.map((d) => d.data());
    },
    /** שאילתה לפי שדה (אם ה-SDK תומך — תמיד באתר; בבדיקות עם SDK מדומה נופלים ל-getAll) */
    ...(sdk.query && sdk.where ? { async where(c, field, value) {
      const w = await cached(c);
      if (w) return [...w.map.values()].filter((r) => r[field] === value);
      const snap = await getDocs(sdk.query(collection(db, c), sdk.where(field, '==', value)));
      return snap.docs.map((d) => d.data());
    } } : {}),
    async get(c, id) {
      const w = live.get(c);
      if (w) { await w.ready; if (live.get(c) === w && w.map.has(id)) return w.map.get(id); }
      const snap = await getDoc(doc(db, c, id));
      return snap.exists() ? snap.data() : undefined;
    },
    async put(c, r) {
      const data = clean(r);
      const w = live.get(c);
      if (w) w.map.set(r.id, data);
      await setDoc(doc(db, c, r.id), data);
    },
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
