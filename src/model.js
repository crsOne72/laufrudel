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

// ---------- Trainingsplan ----------
// Portiert aus dem Laufplaner (trainingsplan/plan_generator.py): Basis → Aufbau → Wettkampf → Taper,
// jede vierte Woche ruhiger, drei Leistungsstufen. Neu sind frei wählbare Lauftage und lange Läufe,
// die sich nach Zieldistanz und bisher längstem Lauf richten.
export const GOALS = {
  k5: { label: '5 km', km: 5, weeks: 8, taper: 1, long: [8, 10, 13] },
  k10: { label: '10 km', km: 10, weeks: 10, taper: 1, long: [11, 13, 16] },
  hm: { label: 'Halbmarathon', km: HM_KM, weeks: 12, taper: 2, long: [16, 18, 21] },
  m: { label: 'Marathon', km: 42.195, weeks: 16, taper: 3, long: [28, 30, 32] }
};
export const LEVELS = {
  start: { label: 'Anfänger', hint: 'läuft seit Kurzem oder unregelmäßig', rank: 0, base: 4, step: 0.3, long: 5, max: 25, rest: 0.6, days: [1, 3, 6] },
  mid: { label: 'Fortgeschritten', hint: 'läuft regelmäßig jede Woche', rank: 1, base: 6, step: 0.5, long: 9, max: 50, rest: 0.7, days: [1, 3, 4, 6] },
  pro: { label: 'Profi', hint: 'viele Kilometer, auch schnelle', rank: 2, base: 8, step: 0.6, long: 13, max: 80, rest: 0.75, days: [0, 1, 3, 4, 6] }
};
export const SESSIONS = {
  locker: { label: 'Lockerer Lauf', share: 1, text: 'Entspanntes Tempo, du kannst dich dabei unterhalten.' },
  tempo: { label: 'Tempolauf', share: 0.9, text: 'Locker einlaufen, dann der Mittelteil anstrengend, aber gleichmäßig durchzuhalten. Zum Schluss auslaufen.' },
  intervall: { label: 'Intervalle', share: 0.7, text: 'Einlaufen, dann schnelle Abschnitte mit Trabpausen, zum Beispiel 6 × 400 m. Danach auslaufen. Die Kilometer gelten für alles zusammen.' },
  lang: { label: 'Langer Lauf', text: 'Die längste Einheit der Woche, ruhig und gleichmäßig. Es geht um die Strecke, nicht ums Tempo.' },
  rennen: { label: 'Zieltag', text: 'Dafür hast du trainiert. Ruhig angehen und Spaß haben!' }
};
export const MIN_WEEKS = 4, MAX_WEEKS = 26, MAX_LONG_STEP = 1.5;
const MIN_DAYS = 3, MAX_DAYS = 6;
const PATTERN = { 3: ['locker', 'tempo'], 4: ['locker', 'intervall', 'tempo'], 5: ['locker', 'locker', 'intervall', 'tempo'], 6: ['locker', 'locker', 'locker', 'intervall', 'tempo'] };
const HARD = ['tempo', 'intervall', 'lang'];
const daysBetween = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 864e5);
const half = n => Math.max(2, Math.round(n * 2) / 2);
export const weekCount = (from, race) => daysBetween(monday(from), monday(race)) / 7 + 1;

// Vorschlag für den Planbeginn: übliche Länge für die Distanz, frühestens heute
export function suggestStart(goal, race, ref = today()) {
  const start = add(monday(race), -(GOALS[goal].weeks - 1) * 7);
  return start < ref ? ref : start;
}

// Phase einer Woche (nr ab 0). Der Taper richtet sich nach der Zieldistanz, kurze Pläne kürzen ihn.
export function planPhase(nr, total, goal) {
  const taper = Math.min(GOALS[goal].taper, Math.floor(total / 4)), last = total - 1 - nr;
  if (last < taper) return { phase: 'Taper', recovery: false, last };
  const base = total <= 4 ? 0 : Math.min(3, Math.floor(total / 4));
  const peak = total <= 4 ? 0 : Math.min(2, Math.floor((total - base - taper) / 3));
  // Die letzte volle Woche vor dem Taper bleibt hart, sonst fehlt der längste Lauf.
  return { phase: nr < base ? 'Basis' : last < taper + peak ? 'Wettkampf' : 'Aufbau', recovery: (nr + 1) % 4 === 0 && last > taper, last };
}

// Verteilt die Einheiten auf die Lauftage: langer Lauf am letzten Lauftag der Woche,
// schnelle Einheiten möglichst nicht an Nachbartagen (auch nicht am Montag nach dem langen Lauf).
function layout(days, level) {
  const long = days.at(-1), rest = days.slice(0, -1);
  const types = PATTERN[days.length].map(t => level === 'start' && t === 'intervall' ? 'locker' : t);
  const orders = list => list.length < 2 ? [list] : list.flatMap((x, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map(o => [x, ...o]));
  const clashes = order => {
    const hard = [...rest.filter((_, i) => HARD.includes(order[i])), long];
    return hard.reduce((n, d) => n + hard.includes((d + 1) % 7), 0);
  };
  const best = orders(types).reduce((m, o) => !m || clashes(o) < clashes(m) ? o : m, null);
  return [...rest.map((day, i) => ({ day, type: best[i] })), { day: long, type: 'lang' }];
}

const PLAN_KEYS = ['goal', 'title', 'level', 'from', 'race', 'days', 'longest', 'sessions', 'created', 'updated'];

// Prüft einen Plan, bevor er gespeichert oder erzeugt wird. `days`: 0 = Montag … 6 = Sonntag
export function cleanPlan(input) {
  const p = {};
  for (const k of PLAN_KEYS) if (input[k] != null && input[k] !== '') p[k] = input[k];
  if (!Object.hasOwn(GOALS, p.goal)) throw Error('Bitte eine Zieldistanz wählen.');
  if (!Object.hasOwn(LEVELS, p.level)) throw Error('Bitte eine Leistungsstufe wählen.');
  if (p.title != null) { p.title = String(p.title).trim().slice(0, 80); if (!p.title) delete p.title; }
  if (!isIsoDate(p.race)) throw Error('Bitte einen gültigen Zieltag angeben.');
  if (!isIsoDate(p.from)) throw Error('Bitte einen gültigen Planbeginn angeben.');
  const weeks = p.from < p.race ? weekCount(p.from, p.race) : 0;
  if (weeks < MIN_WEEKS) throw Error(`Bis zum Zieltag müssen es mindestens ${MIN_WEEKS} Kalenderwochen sein.`);
  if (weeks > MAX_WEEKS) throw Error(`Ein Plan geht über höchstens ${MAX_WEEKS} Wochen. Bitte später beginnen.`);
  p.days = [...new Set((p.days || []).map(Number))].filter(d => Number.isInteger(d) && d >= 0 && d <= 6).sort((a, b) => a - b);
  if (p.days.length < MIN_DAYS || p.days.length > MAX_DAYS) throw Error(`Bitte ${MIN_DAYS} bis ${MAX_DAYS} Lauftage wählen.`);
  p.longest = +Number(p.longest).toFixed(1);
  if (!(p.longest >= 1 && p.longest <= 100)) throw Error('Längster Lauf bitte in km zwischen 1 und 100 angeben.');
  p.sessions = (p.sessions || []).map(({ date, type, km }) => {
    if (!isIsoDate(date) || date < p.from || date > p.race) throw Error('Das Datum muss zwischen Planbeginn und Zieltag liegen.');
    if (!Object.hasOwn(SESSIONS, type)) throw Error('Unbekannte Trainingsart.');
    if (!(Number(km) > 0 && Number(km) <= 100)) throw Error('Distanz bitte in km zwischen 0 und 100 angeben.');
    return { date, type, km: +Number(km).toFixed(3) };
  }).sort((a, b) => a.date.localeCompare(b.date));
  return p;
}

// Erzeugt aus den Angaben den fertigen Plan mit allen Einheiten
export function createPlan(input) {
  const plan = cleanPlan({ ...input, sessions: [] });
  const { goal, from, race } = plan, level = LEVELS[plan.level], total = weekCount(from, race);
  const week = layout(plan.days, plan.level), shares = week.reduce((s, x) => s + (SESSIONS[x.type].share || 0), 0);
  const phases = Array.from({ length: total }, (_, nr) => planPhase(nr, total, goal));
  const goalLong = GOALS[goal].long[level.rank], top = phases.findLastIndex(p => p.phase !== 'Taper');
  // Wer schon weiter läuft als nötig, behält das bei, aber in Grenzen.
  const start = Math.min(plan.longest, goalLong * 1.2), peak = Math.max(start, goalLong);
  const step = Math.min(MAX_LONG_STEP, (peak - start) / Math.max(1, top));

  phases.forEach(({ phase, recovery, last }, nr) => {
    const fullLong = start + step * Math.min(nr, top);
    // Übrige Einheiten: Grundumfang der Stufe, begrenzt durch den langen Lauf und den Wochenumfang
    const room = (Math.max(level.max, fullLong * 1.8) - fullLong) / shares;
    let easy = Math.min((level.base + level.step * nr) * ({ Basis: 0.9, Wettkampf: 1.1 }[phase] || 1), fullLong * 0.75, room), long = fullLong;
    if (recovery) { easy *= level.rest; long *= level.rest; }
    if (phase === 'Taper') { easy *= [0.6, 0.75, 0.85][last]; long *= [0.4, 0.55, 0.75][last]; }
    for (const { day, type: planned } of week) {
      const date = add(monday(from), nr * 7 + day), left = daysBetween(date, race);
      if (date < from || left < 2) continue; // Ruhetag vor dem Zieltag
      let type = planned;
      // Ruhige Wochen und die Basisphase ohne Intervalle; in der letzten Woche nichts Langes mehr
      if (recovery && type !== 'lang' || type === 'intervall' && phase === 'Basis') type = 'locker';
      if (left < 7 && (type === 'lang' || type === 'intervall') || left < 4) type = 'locker';
      plan.sessions.push({ date, type, km: half(type === 'lang' ? long : easy * SESSIONS[type].share) });
    }
  });
  plan.sessions.push({ date: race, type: 'rennen', km: GOALS[goal].km });
  return cleanPlan(plan);
}

// Kennzahlen für die Vorschau. `short`: Die Zeit reicht nicht für die üblichen langen Läufe.
export function planSummary(plan) {
  const total = weekCount(plan.from, plan.race), weeks = Array(total).fill(0);
  for (const s of plan.sessions) if (s.type !== 'rennen') weeks[weekCount(plan.from, s.date) - 1] += s.km;
  const long = Math.max(0, ...plan.sessions.filter(s => s.type === 'lang').map(s => s.km)), usual = GOALS[plan.goal].long[LEVELS[plan.level].rank];
  return { weeks: total, perWeek: plan.days.length, peak: Math.max(...weeks), long, usual, short: long < usual * 0.9 };
}

// Ordnet eigene Läufe den Einheiten einer Woche zu: erst der gleiche Tag (mindestens 60 % der Distanz),
// dann höchstens zwei Tage daneben (mindestens 75 %). Der Zieltag zählt nur am Tag selbst und ganz.
function matchSessions(sessions, runs) {
  const days = new Map(), done = new Map();
  for (const r of runs) days.set(r.date, (days.get(r.date) || 0) + r.km);
  const take = (s, date) => { done.set(s, round2(days.get(date))); days.delete(date); };
  for (const s of sessions) if (days.get(s.date) >= s.km * (s.type === 'rennen' ? 0.995 : 0.6)) take(s, s.date);
  // Ähnlichste Paare zuerst, damit ein langer Lauf nicht für die kurze Einheit am Vortag zählt
  const pairs = sessions.filter(s => !done.has(s) && s.type !== 'rennen').flatMap(s => [...days]
    .filter(([date, sum]) => Math.abs(daysBetween(date, s.date)) <= 2 && sum >= s.km * 0.75)
    .map(([date, sum]) => ({ s, date, gap: Math.abs(sum - s.km) }))).sort((x, y) => x.gap - y.gap);
  for (const { s, date } of pairs) if (!done.has(s) && days.has(date)) take(s, date);
  return done;
}

// Der Plan wochenweise mit Stand aus den eigenen Läufen. `index` zeigt auf plan.sessions.
// status: done (gelaufen) · today · open (kommt noch) · missed (vorbei, kein passender Lauf)
export function planWeeks(plan, runs = [], ref = today()) {
  const total = weekCount(plan.from, plan.race), first = monday(plan.from);
  const all = plan.sessions.map((s, index) => ({ ...s, index }));
  const past = runs.filter(r => r.date >= plan.from && r.date <= ref);
  return Array.from({ length: total }, (_, nr) => {
    const key = add(first, nr * 7), inWeek = x => monday(x.date) === key;
    const sessions = all.filter(inWeek), mine = past.filter(inWeek), done = matchSessions(sessions, mine);
    const { phase, recovery } = planPhase(nr, total, plan.goal);
    return {
      key, nr: nr + 1, phase, recovery,
      planned: round2(sessions.reduce((s, x) => s + x.km, 0)), actual: round2(mine.reduce((s, r) => s + r.km, 0)),
      sessions: sessions.map(s => ({ ...s, ran: done.get(s) ?? null, status: done.has(s) ? 'done' : s.date === ref ? 'today' : s.date > ref ? 'open' : 'missed' }))
    };
  });
}

export const nextSession = (weeks, ref = today()) => weeks.flatMap(w => w.sessions).find(s => s.status !== 'done' && s.date >= ref) || null;

// Einheit verschieben oder kürzen (change = null streicht sie). Der Zieltag steht fest.
export function editSession(plan, index, change) {
  const old = plan.sessions[index];
  if (!old) throw Error('Diese Einheit gibt es nicht mehr.');
  if (old.type === 'rennen') throw Error('Der Zieltag lässt sich nur mit einem neuen Plan ändern.');
  return cleanPlan({ ...plan, sessions: plan.sessions.flatMap((s, i) => i !== index ? [s] : change ? [{ ...s, ...change }] : []) });
}

// ---------- Rennkalender ----------
// Ein Rennen gehört dem ganzen Rudel: Es hat eine oder mehrere Distanzen, und `entries` hält fest,
// wer welche davon läuft (UID → km).
const RACE_KEYS = ['id', 'owner', 'title', 'date', 'time', 'place', 'distances', 'url', 'note', 'entries', 'created', 'updated'];
export const MAX_DISTANCES = 8;
export const raceLabel = dist => RACES.find(r => Math.abs(r.km - dist) < 0.01)?.label || `${km(dist)} km`;

// "7,5 und 15 km" → [7.5, 15]. Das Komma trennt nur, wenn ein Leerzeichen folgt.
export function parseDistances(text) {
  return String(text || '').replace(/km|und/gi, ' ').split(/;|,\s|\s+/).filter(Boolean).map(s => Number(s.replace(/,$/, '').replace(',', '.')));
}

export function cleanRace(input) {
  const r = {};
  for (const k of RACE_KEYS) if (input[k] != null && input[k] !== '') r[k] = input[k];
  for (const [k, max] of [['title', 80], ['place', 80], ['note', 500]]) if (r[k] != null) { r[k] = String(r[k]).trim().slice(0, max); if (!r[k]) delete r[k]; }
  if (!r.title) throw Error('Das Rennen braucht einen Namen.');
  if (!isIsoDate(r.date)) throw Error('Bitte ein gültiges Datum angeben.');
  if (r.time != null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) throw Error('Startzeit bitte als hh:mm angeben.');
  if (r.url != null) {
    const text = String(r.url).trim();
    let url;
    try { url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : 'https://' + text); } catch { /* unten gemeldet */ }
    if (!url || !/^https?:$/.test(url.protocol) || !url.hostname.includes('.') || url.href.length > 300) throw Error('Der Link sieht nicht nach einer Webadresse aus.');
    r.url = url.href;
  }
  r.distances = [...new Set((r.distances || []).map(d => +Number(d).toFixed(4)))].sort((a, b) => a - b);
  if (!r.distances.length) throw Error('Bitte mindestens eine Distanz angeben.');
  if (r.distances.some(d => !(d > 0 && d < 500))) throw Error('Distanzen bitte in km zwischen 0 und 500 angeben.');
  if (r.distances.length > MAX_DISTANCES) throw Error(`Ein Rennen kann höchstens ${MAX_DISTANCES} Distanzen haben.`);
  r.entries = { ...r.entries };
  const taken = Object.values(r.entries).find(d => !r.distances.includes(d));
  if (taken != null) throw Error(`Für ${raceLabel(taken)} ist schon jemand eingetragen. Diese Distanz muss bleiben.`);
  return r;
}

export const byRaceDay = (a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')) || a.title.localeCompare(b.title, 'de');

// Das nächste Rennen: zuerst das nächste eigene, sonst das nächste im Rudel
export function nextRace(races, uid, ref = today()) {
  const coming = races.filter(r => r.date >= ref).sort(byRaceDay);
  return coming.find(r => r.entries[uid] != null) || coming[0] || null;
}

export function raceCountdown(date, ref = today()) {
  const n = daysBetween(ref, date);
  return n < 0 ? 'Vorbei' : n === 0 ? 'Heute' : n === 1 ? 'Morgen' : `Noch ${n} Tage`;
}

// Passendes Trainingsplan-Ziel zu einer Renndistanz (±5 %), sonst null
export const goalFor = dist => Object.keys(GOALS).find(k => Math.abs(GOALS[k].km - dist) <= GOALS[k].km * 0.05) || null;

// Ergebnis je Teilnehmer aus den Läufen am Renntag, mit derselben Toleranz wie bei den Bestzeiten.
// Längste Distanz zuerst, darin die Schnellsten vorn und Einträge ohne passenden Lauf am Ende.
export function raceResults(race, runs) {
  return Object.entries(race.entries).map(([uid, dist]) => ({
    uid, km: dist, run: fastest(runs.filter(r => r.owner === uid && r.date === race.date && r.duration > 0 && r.km >= dist * 0.995 && r.km <= dist * 1.05))
  })).sort((a, b) => b.km - a.km || (a.run?.duration ?? Infinity) - (b.run?.duration ?? Infinity) || 0);
}

// ---------- Kalenderdatei (ICS, RFC 5545) ----------
const icsText = s => String(s).replace(/\\/g, '\\\\').replace(/([;,])/g, '\\$1').replace(/\r\n?|\n/g, '\\n');
// Zeilen dürfen höchstens 75 Bytes lang sein; Umlaute und Emojis werden dabei nicht zerteilt.
function icsFold(line) {
  const size = c => new TextEncoder().encode(c).length;
  let out = '', width = 0;
  for (const c of line) {
    if (width + size(c) > 75) { out += '\r\n '; width = 1; }
    out += c; width += size(c);
  }
  return out;
}
const BERLIN = ['BEGIN:VTIMEZONE', 'TZID:Europe/Berlin',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE'];

// Kalenderdatei für ein oder mehrere Rennen aus Sicht einer Person. Die UID bleibt je Rennen gleich,
// damit ein erneuter Import den Termin aktualisiert, statt ihn zu verdoppeln. Ohne Startzeit wird es
// ein ganztägiger Termin, sonst reicht er grob über die Laufzeit (7 min/km, mindestens eine Stunde).
export function raceCalendar(races, uid, now = new Date()) {
  const day = s => s.replaceAll('-', ''), utc = d => d.toISOString().replace(/[-:]|\.\d+/g, '');
  const events = [...races].sort(byRaceDay).flatMap(r => {
    const mine = r.entries[uid], dists = (mine != null ? [mine] : r.distances).map(raceLabel).join(', ');
    let when = [`DTSTART;VALUE=DATE:${day(r.date)}`, `DTEND;VALUE=DATE:${day(add(r.date, 1))}`];
    if (r.time) {
      const [h, m] = r.time.split(':').map(Number);
      const end = h * 60 + m + Math.max(60, Math.ceil((mine ?? Math.max(...r.distances)) * 7 / 30) * 30);
      const at = (date, min) => `${day(date)}T${String(Math.floor(min / 60)).padStart(2, '0')}${String(min % 60).padStart(2, '0')}00`;
      when = [`DTSTART;TZID=Europe/Berlin:${at(r.date, h * 60 + m)}`, `DTEND;TZID=Europe/Berlin:${at(add(r.date, Math.floor(end / 1440)), end % 1440)}`];
    }
    const age = Math.floor((Date.parse(r.updated) - Date.parse(r.created)) / 1000);
    return ['BEGIN:VEVENT', `UID:${r.id}@laufrudel`, `DTSTAMP:${utc(now)}`, `SEQUENCE:${age > 0 ? age : 0}`, ...when,
      `SUMMARY:${icsText(`${r.title} (${dists})`)}`,
      ...(r.place ? [`LOCATION:${icsText(r.place)}`] : []),
      ...(r.note ? [`DESCRIPTION:${icsText(r.note)}`] : []),
      ...(r.url ? [`URL:${r.url}`] : []), 'END:VEVENT'];
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Laufrudel//Rennkalender//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...(races.some(r => r.time) ? BERLIN : []), ...events, 'END:VCALENDAR', ''].map(icsFold).join('\r\n');
}
