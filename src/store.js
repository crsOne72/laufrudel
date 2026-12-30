// Datenhaltung mit zwei austauschbaren Backends und gleicher Schnittstelle:
//   local – Probemodus, alles in localStorage dieses Browsers (ein Nutzer)
//   cloud – Firebase Spark: Auth per E-Mail/Passwort, Firestore, Freigabeliste allowedUsers
// Firestore-Struktur: siehe docs/DATENMODELL.md

const SDK = 'https://www.gstatic.com/firebasejs/11.10.0/';
const LOCAL_KEY = 'laufrudel.local';
const newId = () => crypto.randomUUID();
const stamp = () => new Date().toISOString();

export async function createStore(config) {
  return config ? cloudStore(config) : localStore();
}

// ---------- Probemodus ----------
// Was in diesem Browser aus dem Probemodus liegt und noch in kein Konto übernommen wurde
const MOVED_KEY = 'laufrudel.local.uebernommen';
export function trialData() {
  if (localStorage.getItem(MOVED_KEY)) return null;
  const d = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null');
  if (!d) return null;
  const out = { runs: Object.values(d.runs || {}), challenges: Object.values(d.challenges || {}), races: Object.values(d.races || {}), plan: d.plan || null };
  return out.runs.length || out.challenges.length || out.races.length || out.plan ? out : null;
}
export const markTrialMoved = () => localStorage.setItem(MOVED_KEY, stamp());

function localStore() {
  const load = () => JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null') || { profile: { name: 'Ich' }, runs: {}, challenges: {} };
  let data = load();
  const save = () => localStorage.setItem(LOCAL_KEY, JSON.stringify(data));
  const uid = 'lokal';
  return {
    mode: 'local',
    onUser(cb) { cb({ uid, email: null }); },
    async access() { return { allowed: true, admin: false }; },
    async hasProfile() { return true; },
    async login() { throw Error('Im Probemodus gibt es keine Anmeldung.'); },
    async logout() {},
    async resetPassword() {},
    async leads() { return []; },
    async profiles() { return { [uid]: data.profile }; },
    async setProfile({ name, form }) { data.profile = { name, form, updated: stamp() }; save(); },
    async runs() { return Object.values(data.runs); },
    async runsBetween(from, to) { return Object.values(data.runs).filter(r => r.date >= from && r.date <= to); },
    async runsOf(owner) { return Object.values(data.runs).filter(r => r.owner === owner); },
    async runsByHash(hashes) { return Object.values(data.runs).filter(r => r.hash && hashes.includes(r.hash)); },
    async saveRun(run) { const id = run.id || newId(); data.runs[id] = { ...run, id, owner: uid, created: run.created || stamp() }; save(); return data.runs[id]; },
    async deleteRun(id) {
      delete data.runs[id];
      for (const k of ['likes', 'comments']) data[k] = (data[k] || []).filter(x => x.run !== id);
      save();
    },
    async reactions(ids) { const of = k => (data[k] || []).filter(x => ids.includes(x.run)); return { likes: of('likes'), comments: of('comments') }; },
    async setLike(run, on) {
      data.likes = (data.likes || []).filter(l => l.run !== run);
      if (on) data.likes.push({ run, owner: uid, created: stamp() });
      save();
    },
    async addComment(run, text) { data.comments = [...(data.comments || []), { id: newId(), run, owner: uid, text, created: stamp() }]; save(); },
    async deleteComment(id) { data.comments = data.comments.filter(c => c.id !== id); save(); },
    async challenges() { return Object.values(data.challenges); },
    async saveChallenge(c) { const id = c.id || newId(); data.challenges[id] = { ...c, id, owner: c.owner || uid, created: c.created || stamp() }; save(); return data.challenges[id]; },
    async deleteChallenge(id) { delete data.challenges[id]; save(); },
    async setParticipation(id, join) {
      const c = data.challenges[id]; const set = new Set(c.participants);
      join ? set.add(uid) : set.delete(uid); c.participants = [...set]; save();
    },
    async races() { return Object.values(data.races || {}); },
    async saveRace(r) {
      const id = r.id || newId(), old = data.races?.[id];
      data.races = { ...data.races, [id]: { ...r, id, owner: old?.owner || uid, entries: old?.entries || {}, created: old?.created || stamp(), updated: stamp() } }; save(); return id;
    },
    async deleteRace(id) { delete data.races[id]; save(); },
    async setRaceEntry(id, dist) { const { entries } = data.races[id]; if (dist == null) delete entries[uid]; else entries[uid] = dist; save(); },
    async meetups(from) { return Object.values(data.meetups || {}).filter(m => m.date >= from); },
    async saveMeetup(m) {
      const id = m.id || newId(), old = data.meetups?.[id];
      data.meetups = { ...data.meetups, [id]: { ...m, id, owner: uid, going: old?.going || [uid], created: old?.created || stamp(), updated: stamp() } }; save(); return id;
    },
    async deleteMeetup(id) { delete data.meetups[id]; save(); },
    async setGoing(id, on) { const m = data.meetups[id]; m.going = m.going.filter(x => x !== uid); if (on) m.going.push(uid); save(); },
    async plan() { return data.plan || null; },
    async savePlan(plan) { data.plan = { ...plan, created: plan.created || stamp(), updated: stamp() }; save(); return data.plan; },
    async deletePlan() { delete data.plan; save(); },
    exportAll() { return structuredClone(data); }
  };
}

// ---------- Firebase ----------
async function cloudStore(config) {
  const [appSdk, au, fs] = await Promise.all([
    import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js')
  ]);
  const app = appSdk.initializeApp(config);
  const auth = au.getAuth(app);
  auth.languageCode = 'de'; // Sprache der E-Mails von Firebase
  const db = fs.getFirestore(app);
  const me = () => auth.currentUser?.uid;
  const strip = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));
  const list = async q => (await fs.getDocs(q)).docs.map(d => ({ ...d.data(), id: d.id }));

  return {
    mode: 'cloud',
    onUser(cb) { au.onAuthStateChanged(auth, u => cb(u && { uid: u.uid, email: u.email })); },
    // Freigabe der eigenen UID. `name` hat der Admin beim Freischalten aus der Anfrage übernommen.
    async access(uid) {
      try {
        const d = await fs.getDoc(fs.doc(db, 'allowedUsers', uid));
        return { allowed: d.exists(), admin: d.data()?.admin === true, name: d.data()?.name };
      } catch { return { allowed: false, admin: false }; }
    },
    // Meldet, sobald die eigene Freischaltung da ist. Gibt eine Funktion zum Beenden zurück
    watchAccess: (uid, cb) => fs.onSnapshot(fs.doc(db, 'allowedUsers', uid), d => { if (d.exists()) cb(); }, e => console.warn('Freischaltung beobachten', e)),
    login: (email, password) => au.signInWithEmailAndPassword(auth, email, password),
    logout: () => au.signOut(auth),
    // Mit Rückweg zur App auf der Firebase-Seite; ist die Domain dort nicht freigegeben, geht es ohne
    async resetPassword(email) {
      try { await au.sendPasswordResetEmail(auth, email, { url: location.origin + location.pathname }); } catch (e) {
        if (!/continue-uri/.test(e.code)) throw e;
        await au.sendPasswordResetEmail(auth, email);
      }
    },

    // Beitritt: Konto anlegen und anfragen, ein Admin schaltet frei
    signUp: (email, password) => au.createUserWithEmailAndPassword(auth, email, password),
    requestAccess: name => fs.setDoc(fs.doc(db, 'requests', me()), { name, email: auth.currentUser.email, created: stamp() }),
    async myRequest() { const d = await fs.getDoc(fs.doc(db, 'requests', me())); return d.exists() ? d.data() : null; },
    requests: () => list(fs.collection(db, 'requests')),
    async admit({ id, name }) {
      const batch = fs.writeBatch(db);
      batch.set(fs.doc(db, 'allowedUsers', id), { enabled: true, name, added: stamp() });
      batch.delete(fs.doc(db, 'requests', id));
      await batch.commit();
    },
    // Leitwölfe: Die Rolle gibt weiter, wer sie hat. Abgeben kann sie jeder nur für sich selbst.
    leads: async () => (await list(fs.query(fs.collection(db, 'allowedUsers'), fs.where('admin', '==', true)))).map(x => x.id),
    async passLead(uid, keep) {
      const batch = fs.writeBatch(db);
      batch.update(fs.doc(db, 'allowedUsers', uid), { admin: true });
      if (!keep) batch.update(fs.doc(db, 'allowedUsers', me()), { admin: false });
      await batch.commit();
    },
    // Als Transaktion: Geben zwei gleichzeitig ab, klappt es nur bei einer Person. false, wenn sonst niemand leitet
    async leaveLead() {
      const others = (await this.leads()).filter(uid => uid !== me());
      if (!others.length) return false;
      try {
        await fs.runTransaction(db, async tx => {
          // Wer die Rolle nicht mehr hat, ist nicht mehr lesbar, dann schlägt die Transaktion fehl
          await tx.get(fs.doc(db, 'allowedUsers', others[0]));
          tx.update(fs.doc(db, 'allowedUsers', me()), { admin: false });
        });
      } catch (e) { if (e.code === 'permission-denied') return false; throw e; }
      return true;
    },
    // Mitglied entfernen. Zuerst der Zugang, denn die Regeln geben den Rest erst danach frei. Das Profil zuletzt:
    // Bricht es unterwegs ab, steht die Person noch in der Liste, und ein zweiter Versuch räumt fertig auf.
    // Klappt auch, wenn der Zugang schon in der Konsole gelöscht wurde. everything: auch Läufe, Likes, Kommentare, Plan
    async removeMember(uid, { from, everything }) {
      const batch = fs.writeBatch(db);
      batch.delete(fs.doc(db, 'allowedUsers', uid));
      batch.delete(fs.doc(db, 'requests', uid));
      await batch.commit();
      const owned = async (name, keep = () => true) => (await list(fs.query(fs.collection(db, name), fs.where('owner', '==', uid)))).filter(keep).map(x => x.id);
      const each = async (ids, fn) => { for (let i = 0; i < ids.length; i += 20) await Promise.all(ids.slice(i, i + 20).map(fn)); };
      const drop = async (name, keep) => each(await owned(name, keep), id => fs.deleteDoc(fs.doc(db, name, id)));
      await drop('meetups', m => m.date >= from);
      if (everything) {
        await drop('likes'); await drop('comments');
        await each(await owned('runs'), id => this.deleteRun(id));
        await fs.deleteDoc(fs.doc(db, 'plans', uid));
      }
      await fs.deleteDoc(fs.doc(db, 'profiles', uid));
    },
    dropRequest: uid => fs.deleteDoc(fs.doc(db, 'requests', uid)),

    async profiles() {
      const out = {};
      (await fs.getDocs(fs.collection(db, 'profiles'))).forEach(d => { out[d.id] = d.data(); });
      return out;
    },
    async hasProfile(uid) {
      try { return (await fs.getDoc(fs.doc(db, 'profiles', uid))).exists(); } catch (e) { if (e.code === 'permission-denied') return false; throw e; }
    },
    // Meldet neue Mitglieder und geänderte Namen, solange die App offen ist
    watchProfiles: cb => fs.onSnapshot(fs.collection(db, 'profiles'), s => cb(Object.fromEntries(s.docs.map(d => [d.id, d.data()]))), e => console.warn('Rudel beobachten', e)),
    setProfile: ({ name, form }) => fs.setDoc(fs.doc(db, 'profiles', me()), strip({ name, form, updated: stamp() })),

    // Feed: die neuesten 300 Läufe aller freigegebenen Nutzer
    runs: () => list(fs.query(fs.collection(db, 'runs'), fs.orderBy('date', 'desc'), fs.limit(300))),
    // Vollständige Läufe eines Zeitraums – für Challenges und Dublettenprüfung, ohne Feed-Grenze
    runsBetween: (from, to) => list(fs.query(fs.collection(db, 'runs'), fs.where('date', '>=', from), fs.where('date', '<=', to))),
    // Alle Läufe einer Person – für die Analytik (Bestzeiten brauchen die ganze Historie)
    runsOf: owner => list(fs.query(fs.collection(db, 'runs'), fs.where('owner', '==', owner))),
    // Läufe mit bekannter Datei-/Garmin-Kennung – unabhängig vom (korrigierbaren) Datum.
    // Firestore erlaubt höchstens 30 Werte pro in-Abfrage.
    async runsByHash(hashes) {
      const unique = [...new Set(hashes.filter(Boolean))], out = [];
      for (let i = 0; i < unique.length; i += 30) {
        out.push(...await list(fs.query(fs.collection(db, 'runs'), fs.where('hash', 'in', unique.slice(i, i + 30)))));
      }
      return out;
    },
    async saveRun(run) {
      const id = run.id || newId();
      const doc = strip({ ...run, id: undefined, owner: me(), created: run.created || stamp() });
      await fs.setDoc(fs.doc(db, 'runs', id), doc);
      return { ...doc, id };
    },
    // Reaktionen zuerst: Fremde darf der Besitzer nur löschen, solange der Lauf noch da ist
    async deleteRun(id) {
      try {
        const found = await Promise.all(['likes', 'comments'].map(k => fs.getDocs(fs.query(fs.collection(db, k), fs.where('run', '==', id)))));
        await Promise.all(found.flatMap(s => s.docs).map(d => fs.deleteDoc(d.ref)));
      } catch (e) { if (e.code !== 'permission-denied') throw e; } // Regeln noch ohne Reaktionen
      await fs.deleteDoc(fs.doc(db, 'runs', id));
    },

    // Likes und Kommentare zu bestimmten Läufen (höchstens 30 Werte pro in-Abfrage)
    async reactions(ids) {
      const load = async name => {
        const parts = [];
        for (let i = 0; i < ids.length; i += 30) parts.push(list(fs.query(fs.collection(db, name), fs.where('run', 'in', ids.slice(i, i + 30)))));
        return (await Promise.all(parts)).flat();
      };
      const [likes, comments] = await Promise.all([load('likes'), load('comments')]);
      return { likes, comments };
    },
    // Dokument-ID aus Lauf und Person, damit niemand doppelt zählt
    setLike(run, on) {
      const ref = fs.doc(db, 'likes', `${run}_${me()}`);
      return on ? fs.setDoc(ref, { run, owner: me(), created: stamp() }) : fs.deleteDoc(ref);
    },
    addComment: (run, text) => fs.setDoc(fs.doc(db, 'comments', newId()), { run, owner: me(), text, created: stamp() }),
    deleteComment: id => fs.deleteDoc(fs.doc(db, 'comments', id)),

    challenges: () => list(fs.collection(db, 'challenges')),
    async saveChallenge(c) {
      const id = c.id || newId();
      const doc = strip({ ...c, id: undefined, owner: c.owner || me(), created: c.created || stamp() });
      await fs.setDoc(fs.doc(db, 'challenges', id), doc);
      return { ...doc, id };
    },
    deleteChallenge: id => fs.deleteDoc(fs.doc(db, 'challenges', id)),
    setParticipation: (id, join) => fs.updateDoc(fs.doc(db, 'challenges', id), {
      participants: join ? fs.arrayUnion(me()) : fs.arrayRemove(me())
    }),

    races: () => list(fs.collection(db, 'races')),
    // Beim Ändern bleiben die Einträge der anderen unberührt, auch wenn inzwischen jemand dazukam.
    async saveRace({ id, title, date, time, place, distances, url, note }) {
      const fields = { title, date, time, place, distances, url, note };
      if (id) {
        const change = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v ?? fs.deleteField()]));
        await fs.updateDoc(fs.doc(db, 'races', id), { ...change, updated: stamp() });
        return id;
      }
      const fresh = newId(), now = stamp();
      await fs.setDoc(fs.doc(db, 'races', fresh), strip({ ...fields, owner: me(), entries: {}, created: now, updated: now }));
      return fresh;
    },
    deleteRace: id => fs.deleteDoc(fs.doc(db, 'races', id)),
    setRaceEntry: (id, dist) => fs.updateDoc(fs.doc(db, 'races', id), new fs.FieldPath('entries', me()), dist ?? fs.deleteField()),

    // Laufverabredungen ab einem Tag, vergangene braucht niemand mehr
    meetups: from => list(fs.query(fs.collection(db, 'meetups'), fs.where('date', '>=', from))),
    // Beim Ändern bleibt `going` außen vor, damit gleichzeitige Zusagen erhalten bleiben
    async saveMeetup({ id, date, time, km, effort, place, note }) {
      const fields = { date, time, km, effort, place, note };
      if (id) {
        const change = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v ?? fs.deleteField()]));
        await fs.updateDoc(fs.doc(db, 'meetups', id), { ...change, updated: stamp() });
        return id;
      }
      const fresh = newId(), now = stamp();
      await fs.setDoc(fs.doc(db, 'meetups', fresh), strip({ ...fields, owner: me(), going: [me()], created: now, updated: now }));
      return fresh;
    },
    deleteMeetup: id => fs.deleteDoc(fs.doc(db, 'meetups', id)),
    setGoing: (id, on) => fs.updateDoc(fs.doc(db, 'meetups', id), { going: on ? fs.arrayUnion(me()) : fs.arrayRemove(me()) }),

    // Ein Trainingsplan pro Person, Dokument-ID ist die eigene UID
    async plan() { const d = await fs.getDoc(fs.doc(db, 'plans', me())); return d.exists() ? d.data() : null; },
    async savePlan(plan) {
      const doc = strip({ ...plan, created: plan.created || stamp(), updated: stamp() });
      await fs.setDoc(fs.doc(db, 'plans', me()), doc);
      return doc;
    },
    deletePlan: () => fs.deleteDoc(fs.doc(db, 'plans', me()))
  };
}
