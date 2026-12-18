// Reine Logik ohne DOM und ohne Firebase: Datumshilfen, Läufe, Challenges.
// Wird im Browser und in den Node-Tests gleichermaßen genutzt.

export const HM_KM = 21.0975;

// ---------- Datum & Formatierung ----------
export const dateOf = s => new Date(s + 'T12:00:00');
export const iso = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
export function add(s, n) { const d = dateOf(s); d.setDate(d.getDate() + n); return iso(d); }
export const monday = s => add(s, -((dateOf(s).getDay() + 6) % 7));
export const today = () => iso(new Date());
export const isIsoDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(dateOf(s)) === s;
export const fmtDate = (s, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => dateOf(s).toLocaleDateString('de-DE', opts);
export const km = n => Number(n).toLocaleString('de-DE', { maximumFractionDigits: 2 });

export function clock(n) {
  if (n == null) return '—';
  const s = Math.round(n);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((v, i) => i ? String(v).padStart(2, '0') : v).join(':');
}

// "mm:ss" oder "h:mm:ss" → Sekunden
export function seconds(t) {
  if (!t) return null;
  if (!/^\d{1,3}:[0-5]\d(:[0-5]\d)?$/.test(t)) throw Error('Dauer bitte als mm:ss oder h:mm:ss eingeben.');
  return t.split(':').map(Number).reduce((a, b) => a * 60 + b, 0);
}

// Pace in min/km als "m:ss"
export function pace(run) {
  if (!run?.duration || !(run.km > 0)) return '—';
  const s = Math.round(run.duration / run.km);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' /km';
}

// ---------- Läufe ----------
export const SOURCES = ['manuell', 'FIT', 'TCX', 'GPX', 'CSV', 'Garmin'];
const RUN_KEYS = ['id', 'owner', 'date', 'start', 'km', 'duration', 'hr', 'up', 'source', 'hash', 'note', 'created', 'edited'];

// Prüft und bereinigt einen Lauf, bevor er gespeichert wird.
export function cleanRun(input) {
  const r = {};
  for (const k of RUN_KEYS) if (input[k] != null && input[k] !== '') r[k] = input[k];
  if (!isIsoDate(r.date)) throw Error('Bitte ein gültiges Datum angeben.');
  r.km = Number(r.km);
  if (!(r.km > 0 && r.km < 500)) throw Error('Distanz bitte in km zwischen 0 und 500 angeben.');
  r.km = +r.km.toFixed(3);
  if (r.duration != null) {
    r.duration = Math.round(Number(r.duration));
    if (!(r.duration > 0 && r.duration < 7 * 24 * 3600)) throw Error('Die Dauer ist unplausibel.');
  }
  for (const k of ['hr', 'up']) if (r[k] != null) { r[k] = Math.round(Number(r[k])); if (!Number.isFinite(r[k])) delete r[k]; }
  if (!SOURCES.includes(r.source)) r.source = 'manuell';
  if (r.note != null) r.note = String(r.note).slice(0, 500);
  if (r.start != null && Number.isNaN(Date.parse(r.start))) delete r.start;
  if (r.edited != null && Number.isNaN(Date.parse(r.edited))) delete r.edited;
  return r;
}

// Felder, die man nachträglich korrigieren darf. Herkunft, Startzeit und Hash
// bleiben erhalten, damit ein erneuter Import den Lauf weiter als Dublette erkennt.
export const EDITABLE = ['date', 'km', 'duration', 'hr', 'up', 'note'];

// Wendet eine Korrektur auf einen gespeicherten Lauf an. Leere Felder werden entfernt.
// Gibt null zurück, wenn sich nichts geändert hat.
export function editRun(original, input, now = new Date().toISOString()) {
  const merged = { ...original };
  for (const k of EDITABLE) if (k in input) merged[k] = input[k];
  const before = cleanRun(original), after = cleanRun({ ...merged, edited: undefined });
  if (EDITABLE.every(k => before[k] === after[k])) return null;
  return { ...after, edited: now };
}

// Gleiche Aufzeichnung? (Dateihash oder Startzeit ±2 s und Distanz ±120 m)
export function sameActivity(a, b) {
  if (!a || !b) return false;
  if (a.hash && a.hash === b.hash) return true;
  return !!(a.start && b.start && Math.abs(Date.parse(a.start) - Date.parse(b.start)) < 2000 && Math.abs(a.km - b.km) < 0.12);
}

export const byNewest = (a, b) => (b.date + (b.start || '')).localeCompare(a.date + (a.start || ''));

// Summe der km pro Kalenderwoche (Montag als Schlüssel)
export function weeklyKm(runs) {
  const weeks = {};
  for (const r of runs) { const w = monday(r.date); weeks[w] = +((weeks[w] || 0) + r.km).toFixed(3); }
  return weeks;
}

// ---------- Challenges ----------
// Ein generischer Baustein: Ziel, Zeitraum, Teilnehmer, Fortschritt.
//   kind 'distance' – Summe aller km im Zeitraum
//   kind 'count'    – Anzahl Läufe mit mindestens minKm
//   kind 'months'   – Anzahl Kalendermonate mit mindestens einem Lauf ≥ minKm
export const KINDS = {
  distance: { label: 'Kilometer sammeln', unit: 'km' },
  count: { label: 'Anzahl Läufe', unit: 'Läufe' },
  months: { label: 'Monate mit Lauf', unit: 'Monate' }
};
const CHALLENGE_KEYS = ['id', 'owner', 'title', 'description', 'kind', 'target', 'minKm', 'from', 'to', 'participants', 'created'];

export function cleanChallenge(input) {
  const c = {};
  for (const k of CHALLENGE_KEYS) if (input[k] != null && input[k] !== '') c[k] = input[k];
  c.title = String(c.title || '').trim().slice(0, 80);
  if (!c.title) throw Error('Die Challenge braucht einen Namen.');
  if (c.description != null) c.description = String(c.description).slice(0, 500);
  if (!KINDS[c.kind]) throw Error('Unbekannte Challenge-Art.');
  c.target = Number(c.target);
  if (!(c.target > 0 && c.target <= 100000)) throw Error('Bitte ein Ziel größer 0 angeben.');
  c.minKm = Number(c.minKm || 0);
  if (!(c.minKm >= 0 && c.minKm < 500)) throw Error('Mindestdistanz unplausibel.');
  if (!isIsoDate(c.from) || !isIsoDate(c.to) || c.to < c.from) throw Error('Bitte einen gültigen Zeitraum angeben.');
  c.participants = [...new Set(c.participants || [])];
  return c;
}

// Fortschritt je Teilnehmer, sortiert nach Wert
export function progress(challenge, runs) {
  // Toleranz: Uhren messen gern ein paar Meter zu kurz (z. B. 21,05 statt 21,0975 km).
  const min = challenge.minKm ? challenge.minKm * 0.995 : 0;
  return challenge.participants.map(uid => {
    const mine = runs.filter(r => r.owner === uid && r.date >= challenge.from && r.date <= challenge.to);
    const qualifying = mine.filter(r => r.km >= min);
    let value;
    if (challenge.kind === 'distance') value = +mine.reduce((s, r) => s + r.km, 0).toFixed(2);
    else if (challenge.kind === 'count') value = qualifying.length;
    else value = new Set(qualifying.map(r => r.date.slice(0, 7))).size;
    return { uid, value, share: Math.min(1, value / challenge.target), done: value >= challenge.target, runs: qualifying.length };
  }).sort((a, b) => b.value - a.value);
}

// Gesamtzeitraum aller Challenges, damit ihre Läufe vollständig geladen werden
// (unabhängig von der Begrenzung des Feeds).
export function challengeSpan(challenges) {
  if (!challenges.length) return null;
  return {
    from: challenges.reduce((m, c) => c.from < m ? c.from : m, challenges[0].from),
    to: challenges.reduce((m, c) => c.to > m ? c.to : m, challenges[0].to)
  };
}

// Vorlage: die erste Challenge – zwölf Halbmarathons, einer pro Monat.
export function hmSeries(owner, year = 2027) {
  return cleanChallenge({
    title: `12 Halbmarathons ${year}`,
    description: 'Jeden Monat ein Halbmarathon – ob Wettkampf oder allein. Gezählt wird jeder Monat mit mindestens einem Lauf über 21,1 km.',
    kind: 'months', target: 12, minKm: HM_KM,
    from: `${year}-01-01`, to: `${year}-12-31`, owner, participants: [owner]
  });
}
