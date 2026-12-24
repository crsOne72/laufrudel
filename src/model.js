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
  return paceClock(run.duration / run.km) + ' /km';
}

// Sekunden pro km → "m:ss"
export function paceClock(sec) {
  const s = Math.round(sec);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

// Kurzform für Laufkarten: unter einer Stunde ohne führende Null ("54:34" statt "0:54:34")
export const shortClock = n => clock(n).replace(/^0:(?=\d\d:)/, '');

// Woche als "21. – 27. Dez. 2026", über Monats- und Jahresgrenzen mit vollem Anfangsdatum
export function weekRange(start) {
  const end = add(start, 6), full = { day: 'numeric', month: 'short', year: 'numeric' };
  const from = start.slice(0, 7) === end.slice(0, 7) ? { day: 'numeric' } : start.slice(0, 4) === end.slice(0, 4) ? { day: 'numeric', month: 'short' } : full;
  return `${fmtDate(start, from).replace(/^(\d+)$/, '$1.')} – ${fmtDate(end, full)}`;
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

// Überschrift der Laufkarte. Titel werden nicht gespeichert, sondern aus Distanz, Startzeit
// oder Wochentag abgeleitet. Wurde das Datum korrigiert, sagt die alte Startzeit nichts mehr aus.
export function runTitle(run) {
  const matches = dist => run.km >= dist * 0.995 && run.km <= dist * 1.05;
  if (matches(42.195)) return 'Marathon';
  if (matches(HM_KM)) return 'Halbmarathon';
  const start = run.start ? new Date(run.start) : null;
  if (!start || Number.isNaN(+start) || iso(start) !== run.date) return fmtDate(run.date, { weekday: 'long' }) + 'slauf';
  const h = start.getHours();
  return h < 5 || h >= 22 ? 'Nachtlauf' : h < 11 ? 'Morgenlauf' : h < 14 ? 'Mittagslauf' : h < 18 ? 'Nachmittagslauf' : 'Abendlauf';
}

// Kürzel für das runde Namensschild: "Lena" → "L", "Max Muster" → "MM"
export const initials = name => {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  return ((words.length > 1 ? [words[0], words.at(-1)] : words).map(w => [...w][0]).join('') || '?').toUpperCase();
};

// Summen einer Woche und zum Vergleich der Schnitt der vier vollen Wochen davor
export function weekSummary(runs, ref = today()) {
  const weeks = weeklyVolume(runs, 5, ref), week = weeks.at(-1);
  const timed = runs.filter(r => r.duration > 0 && monday(r.date) === week.key);
  const timedKm = timed.reduce((s, r) => s + r.km, 0);
  return { ...week, pace: timedKm ? week.duration / timedKm : null, avg: round2(weeks.slice(0, 4).reduce((s, w) => s + w.km, 0) / 4) };
}

// Summe der km pro Kalenderwoche (Montag als Schlüssel)
export function weeklyKm(runs) {
  const weeks = {};
  for (const r of runs) { const w = monday(r.date); weeks[w] = +((weeks[w] || 0) + r.km).toFixed(3); }
  return weeks;
}

// ---------- Analytik ----------
// Portiert aus dem Laufplaner (garmin/analytics.py). Alle Funktionen erwarten die Läufe
// einer Person; `ref` ist der Stichtag (heute) und in den Tests fest.
const round2 = n => +n.toFixed(2);
const shiftMonth = (month, n) => {
  const i = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`;
};

// Summiert Läufe auf eine feste, lückenlose Liste von Zeitabschnitten (auch solche ohne Lauf).
function volume(runs, keys, keyOf) {
  const slots = new Map(keys.map(key => [key, { key, km: 0, runs: 0, duration: 0 }]));
  for (const r of runs) {
    const slot = slots.get(keyOf(r));
    if (slot) { slot.km += r.km; slot.runs++; slot.duration += r.duration || 0; }
  }
  return [...slots.values()].map(s => ({ ...s, km: round2(s.km) }));
}

// Die letzten n Kalenderwochen (Montag als Schlüssel) bzw. Monate (JJJJ-MM), älteste zuerst.
// Der letzte Eintrag ist der laufende, noch unvollständige Abschnitt.
export function weeklyVolume(runs, n = 12, ref = today()) {
  const current = monday(ref);
  return volume(runs, Array.from({ length: n }, (_, i) => add(current, (i - n + 1) * 7)), r => monday(r.date));
}
export function monthlyVolume(runs, n = 12, ref = today()) {
  const current = ref.slice(0, 7);
  return volume(runs, Array.from({ length: n }, (_, i) => shiftMonth(current, i - n + 1)), r => r.date.slice(0, 7));
}

// Pace je Lauf (s/km) im Zeitraum, dazu der gleitende Schnitt der letzten `days` Tage.
// Der Schnitt ist Gesamtzeit durch Gesamtstrecke: Lange Läufe zählen mehr als kurze.
export function paceTrend(runs, from, to, days = 28) {
  const timed = runs.filter(r => r.duration > 0 && r.km > 0 && r.date <= to).sort((a, b) => byNewest(b, a));
  return timed.filter(r => r.date >= from).map(r => {
    const start = add(r.date, 1 - days);
    const recent = timed.filter(x => x.date >= start && x.date <= r.date);
    const sum = k => recent.reduce((s, x) => s + x[k], 0);
    return { date: r.date, km: r.km, duration: r.duration, pace: r.duration / r.km, avg: sum('duration') / sum('km') };
  });
}

export const RACES = [
  { label: '5 km', km: 5 }, { label: '10 km', km: 10 },
  { label: 'Halbmarathon', km: HM_KM }, { label: 'Marathon', km: 42.195 }
];
const fastest = runs => runs.reduce((best, r) => !best || r.duration / r.km < best.duration / best.km ? r : best, null);

// Bestzeit je Renndistanz. Gespeichert ist nur der ganze Lauf, keine Zwischenzeiten. Deshalb zählen
// nur Läufe, deren Gesamtdistanz passt: 0,5 % kürzer (Uhrenmessung) bis 5 % länger. Verglichen wird
// die Pace, damit 10,3 km nicht gegen 10,0 km verlieren, nur weil sie länger sind.
export function bestTimes(runs) {
  return RACES.map(race => ({
    ...race, run: fastest(runs.filter(r => r.duration > 0 && r.km >= race.km * 0.995 && r.km <= race.km * 1.05))
  }));
}

const PACE_RANGES = [
  { label: 'unter 5 km', from: 0, to: 5 }, { label: '5 bis 10 km', from: 5, to: 10 },
  { label: '10 km bis Halbmarathon', from: 10, to: HM_KM }, { label: 'Halbmarathon bis Marathon', from: HM_KM, to: 42.195 },
  { label: 'ab Marathon', from: 42.195, to: Infinity }
];
// Schnellste Durchschnittspace je Distanzbereich, mit derselben Toleranz nach unten.
export function bestPaces(runs) {
  return PACE_RANGES.map(({ label, from, to }) => ({
    label, run: fastest(runs.filter(r => r.duration > 0 && r.km >= from * 0.995 && r.km < to * 0.995))
  })).filter(x => x.run);
}

// Längster Lauf, stärkste Woche und stärkster Monat über alle Läufe
export function peaks(runs) {
  const top = keyOf => volume(runs, [...new Set(runs.map(keyOf))], keyOf).reduce((m, s) => !m || s.km > m.km ? s : m, null);
  return {
    longest: runs.reduce((m, r) => !m || r.km > m.km ? r : m, null),
    week: top(r => monday(r.date)), month: top(r => r.date.slice(0, 7))
  };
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

// Wo steht der Zeitraum einer Challenge am Stichtag? `days` zählt bis zum Start bzw. bis zum Ende.
export function challengePhase(challenge, ref = today()) {
  const until = s => Math.round((dateOf(s) - dateOf(ref)) / 864e5);
  if (ref < challenge.from) return { phase: 'soon', days: until(challenge.from) };
  if (ref > challenge.to) return { phase: 'over', days: 0 };
  return { phase: 'running', days: until(challenge.to) };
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
