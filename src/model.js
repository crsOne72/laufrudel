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

// Eingabe am Handy ohne Doppelpunkt: Ziffern füllen sich von hinten auf ("5230" → "52:30", "15230" → "1:52:30")
export function typedDuration(text) {
  const d = String(text ?? '').replace(/\D/g, '').slice(0, 6);
  return d.replace(/(\d\d)(\d\d)$/, ':$1:$2').replace(/^:/, '').replace(/^(\d)(\d\d)$/, '$1:$2');
}
// Fertige Eingabe in Sekunden. Selbst gesetzte Doppelpunkte gelten ("100:00" sind 100 Minuten),
// ein oder zwei Ziffern sind ganze Minuten ("45" → 45:00).
export const typedSeconds = text => { const t = String(text ?? '').includes(':') ? String(text).trim() : typedDuration(text); return seconds(/^\d{1,2}$/.test(t) ? t + ':00' : t); };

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
const RUN_KEYS = ['id', 'owner', 'date', 'start', 'km', 'duration', 'hr', 'up', 'source', 'hash', 'note', 'created', 'edited', 'track', 'title'];
const oneLine = (text, max) => String(text).trim().replace(/\s+/g, ' ').slice(0, max).trim();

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
  if (r.title != null && !(r.title = oneLine(r.title, 80))) delete r.title;
  if (r.start != null && Number.isNaN(Date.parse(r.start))) delete r.start;
  if (r.edited != null && Number.isNaN(Date.parse(r.edited))) delete r.edited;
  // Leerer Text heißt „bewusst ohne Strecke“ und bleibt erhalten, damit sie nicht wieder angeboten wird
  if (input.track === '') r.track = '';
  else if (r.track != null && !validTrack(r.track)) delete r.track;
  return r;
}

// Felder, die man nachträglich korrigieren darf. Herkunft, Startzeit und Hash
// bleiben erhalten, damit ein erneuter Import den Lauf weiter als Dublette erkennt.
export const EDITABLE = ['date', 'km', 'duration', 'hr', 'up', 'note', 'title'];

// Wendet eine Korrektur auf einen gespeicherten Lauf an. Leere Felder werden entfernt.
// Gibt null zurück, wenn sich nichts geändert hat.
export function editRun(original, input, now = new Date().toISOString()) {
  const merged = { ...original };
  for (const k of EDITABLE) if (k in input) merged[k] = input[k];
  const before = cleanRun(original), after = cleanRun({ ...merged, edited: undefined });
  const changed = EDITABLE.filter(k => before[k] !== after[k]);
  if (!changed.length) return null;
  // Ein neuer Titel ist keine Korrektur, der Lauf gilt dadurch nicht als „bearbeitet“
  if (changed.every(k => k === 'title')) return original.edited ? { ...after, edited: original.edited } : after;
  return { ...after, edited: now };
}

// ---------- Strecke ----------
// Gespeichert wird nur die gekürzte Strecke. Alles rund um Start und Ziel fällt vorher weg, auch
// wenn man unterwegs noch einmal dort vorbeikommt. Die Sperrzone liegt nicht um den Startpunkt
// selbst, sondern um die Mitte seines Rasterfelds: Sonst ließe sich aus den Schnittkanten mehrerer
// Läufe der Kreismittelpunkt und damit die Haustür berechnen.
const CELL = 400, HIDE = 600;             // m; vom Start bleiben so immer über 300 m verborgen
const JOIN = 50;                          // m; Abschnitte mit kleinerem Abstand gehören zusammen (Runde, Pause)
const MIN_PIECE = 150, MIN_TRACK = 500;   // m; kürzere Reste sagen nichts aus
export const TRACK_MAX = 1500;            // Zeichen, muss zu firestore.rules passen
const DEG = 111320;                       // m je Breitengrad

function zoneAround([lat, lon]) {
  const step = CELL / DEG, y = (Math.floor(lat / step) + 0.5) * step;
  const stepLon = step / Math.cos(y * Math.PI / 180);
  return [y, (Math.floor(lon / stepLon) + 0.5) * stepLon];
}
// Ebene Koordinaten in Metern um einen Bezugspunkt, für Laufstrecken genau genug
const flat = ([lat0, lon0]) => ([lat, lon]) => [(lon - lon0) * DEG * Math.cos(lat0 * Math.PI / 180), (lat - lat0) * DEG];
function distToSegment([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

// Lässt Punkte weg, die weniger als `tolerance` Meter von der Linie abweichen (Douglas-Peucker).
// `unsafe` meldet Verbindungen, die durch eine Sperrzone abkürzen würden: Dort bleibt der Umweg erhalten.
function simplify(points, tolerance, toXY, unsafe) {
  const xy = points.map(toXY), keep = new Set([0, points.length - 1]), stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    let far = 0, at = a + 1;
    for (let i = a + 1; i < b; i++) { const d = distToSegment(xy[i], xy[a], xy[b]); if (d > far) { far = d; at = i; } }
    if (far > tolerance || unsafe(xy[a], xy[b])) { keep.add(at); stack.push([a, at], [at, b]); }
  }
  return points.filter((_, i) => keep.has(i));
}

// Googles „Encoded Polyline“ (5 Nachkommastellen), Teilstücke durch Leerzeichen getrennt
function encodePiece(points) {
  let out = '', last = [0, 0];
  for (const p of points) {
    const now = p.map(v => Math.round(v * 1e5));
    now.forEach((v, i) => {
      let d = v - last[i]; d = d < 0 ? ~(d << 1) : d << 1;
      while (d >= 32) { out += String.fromCharCode((32 | (d & 31)) + 63); d >>= 5; }
      out += String.fromCharCode(d + 63);
    });
    last = now;
  }
  return out;
}
export function decodeTrack(track) {
  return String(track || '').split(' ').filter(Boolean).map(text => {
    const points = []; let i = 0; const at = [0, 0];
    while (i < text.length) {
      for (const k of [0, 1]) {
        let value = 0, shift = 0, c;
        do { c = text.charCodeAt(i++) - 63; value |= (c & 31) << shift; shift += 5; } while (c >= 32);
        at[k] += value & 1 ? ~(value >> 1) : value >> 1;
      }
      points.push(at.map(v => v / 1e5));
    }
    return points;
  });
}
function validTrack(track) {
  return typeof track === 'string' && track.length <= TRACK_MAX && /^[?-~]+( [?-~]+)*$/.test(track)
    && decodeTrack(track).every(piece => piece.length > 1 && piece.every(([lat, lon]) => Math.abs(lat) <= 90 && Math.abs(lon) <= 180));
}

// Macht aus den GPS-Abschnitten einer Aufzeichnung ([[lat, lon], …] je Abschnitt) die speicherbare Strecke.
// null: keine GPS-Daten · '': nichts übrig, was man zeigen könnte
export function makeTrack(segments) {
  const all = segments.flat();
  if (all.length < 2) return null;
  const toXY = flat(all[0]);
  const zones = [all[0], all.at(-1)].map(p => toXY(zoneAround(p)));
  const unsafe = (a, b) => zones.some(z => distToSegment(z, a, b) < HIDE);
  const joined = [];
  for (const segment of segments) {
    if (!segment.length) continue;
    const last = joined.at(-1), [a, b] = last ? [toXY(last.at(-1)), toXY(segment[0])] : [];
    if (last && Math.hypot(a[0] - b[0], a[1] - b[1]) <= JOIN) joined[joined.length - 1] = last.concat(segment); else joined.push([...segment]);
  }
  let pieces = [];
  for (const segment of joined) {
    let piece = [], prev = null;
    const close = () => { if (piece.length > 1) pieces.push(piece); piece = []; };
    for (const p of segment) {
      const xy = toXY(p);
      if (unsafe(xy, xy)) { close(); prev = null; continue; }
      // Bei Lücken in der Aufzeichnung darf auch die Verbindungslinie nicht durch die Sperrzone führen
      if (prev && unsafe(prev, xy)) close();
      piece.push(p); prev = xy;
    }
    close();
  }
  const length = piece => piece.map(toXY).reduce((sum, p, i, xy) => i ? sum + Math.hypot(p[0] - xy[i - 1][0], p[1] - xy[i - 1][1]) : 0, 0);
  pieces = pieces.filter(p => length(p) >= MIN_PIECE);
  if (pieces.reduce((sum, p) => sum + length(p), 0) < MIN_TRACK) return '';
  for (let tolerance = 12; tolerance < 1000; tolerance *= 1.5) {
    const text = pieces.map(p => encodePiece(simplify(p, tolerance, toXY, unsafe))).join(' ');
    if (text.length <= TRACK_MAX) return text;
  }
  return '';
}

// SVG-Pfade der Strecke, mittig und formatfüllend in einer Fläche von w × h
export function trackPaths(track, w, h, pad) {
  const pieces = decodeTrack(track);
  if (!pieces.length) return [];
  const toXY = flat(pieces[0][0]), xy = pieces.map(p => p.map(toXY)), all = xy.flat();
  const [xs, ys] = [0, 1].map(k => all.map(p => p[k]));
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const scale = Math.min((w - 2 * pad) / Math.max(x1 - x0, 1), (h - 2 * pad) / Math.max(y1 - y0, 1));
  const place = ([x, y]) => `${(w / 2 + (x - (x0 + x1) / 2) * scale).toFixed(1)} ${(h / 2 - (y - (y0 + y1) / 2) * scale).toFixed(1)}`;
  return xy.map(p => 'M' + p.map(place).join('L'));
}

// Gleiche Aufzeichnung? (Dateihash oder Startzeit ±2 s und Distanz ±120 m)
export function sameActivity(a, b) {
  if (!a || !b) return false;
  if (a.hash && a.hash === b.hash) return true;
  return !!(a.start && b.start && Math.abs(Date.parse(a.start) - Date.parse(b.start)) < 2000 && Math.abs(a.km - b.km) < 0.12);
}

// Schon vorhandener Lauf, der dieselbe Runde sein dürfte: gleicher Screenshot oder gleicher Tag mit fast gleicher Distanz
export const likelyTwin = (run, mine) => mine.find(m => (run.hash && m.hash === run.hash) || (m.date === run.date && Math.abs(m.km - run.km) <= Math.max(0.05, run.km * 0.03)));

// Vorhandener Lauf zu einem importierten. Fehlt einem von beiden die Startzeit (von Hand, Screenshot, CSV), zählen Tag und Distanz
export const knownRun = (run, mine) => mine.find(m => sameActivity(m, run))
  || mine.find(m => (!run.start || !m.start) && m.date === run.date && Math.abs(m.km - run.km) < 0.05);

// Eigene, aus GPS-Quellen stammende Läufe, denen noch die Strecke fehlt ('' heißt: bewusst ohne)
export const withoutTrack = runs => runs.filter(r => r.source === 'Garmin' && r.track == null);

// Was aus dem Probemodus noch fehlt, wenn im Konto schon Daten liegen
export function trialRest(trial, { runs, challenges, races, plan }) {
  const near = (a, b) => a.date === b.date && Math.abs(a.km - b.km) < 0.05;
  const twin = r => runs.find(x => x.id === r.id || sameActivity(x, r) || ((!x.start || !r.start) && near(x, r)));
  return {
    runs: trial.runs.filter(r => !twin(r)),
    // Läufe, die schon im Konto liegen, aber ohne ihre Strecke (z. B. weil die Regeln sie noch ablehnten)
    tracks: trial.runs.filter(r => r.track && twin(r) && twin(r).track == null).map(r => ({ run: twin(r), track: r.track })),
    challenges: trial.challenges.filter(c => !challenges.some(x => x.title === c.title && x.from === c.from)),
    races: trial.races.filter(r => !races.some(x => x.title === r.title && x.date === r.date)),
    plan: plan ? null : trial.plan
  };
}

export const byNewest = (a, b) => (b.date + (b.start || '')).localeCompare(a.date + (a.start || ''));

// Überschrift der Laufkarte: der eigene Titel, sonst aus Distanz, Startzeit oder Wochentag abgeleitet.
// Wurde das Datum korrigiert, sagt die alte Startzeit nichts mehr aus.
export function runTitle(run) {
  if (run.title) return run.title;
  const matches = dist => run.km >= dist * 0.995 && run.km <= dist * 1.05;
  if (matches(42.195)) return 'Marathon';
  if (matches(HM_KM)) return 'Halbmarathon';
  const start = run.start ? new Date(run.start) : null;
  if (!start || Number.isNaN(+start) || iso(start) !== run.date) return fmtDate(run.date, { weekday: 'long' }) + 'slauf';
  const h = start.getHours();
  return h < 5 || h >= 22 ? 'Nachtlauf' : h < 11 ? 'Morgenlauf' : h < 14 ? 'Mittagslauf' : h < 18 ? 'Nachmittagslauf' : 'Abendlauf';
}

// ---------- Reaktionen ----------
export const COMMENT_MAX = 500; // Zeichen, muss zu firestore.rules passen
export function cleanComment(text) {
  const t = String(text ?? '').trim().replace(/\n{3,}/g, '\n\n');
  if (!t) throw Error('Schreib erst einen Kommentar.');
  if (t.length > COMMENT_MAX) throw Error(`Ein Kommentar darf höchstens ${COMMENT_MAX} Zeichen haben.`);
  return t;
}

// Likes und Kommentare nach Lauf sortiert, älteste zuerst. Auch Läufe ohne Reaktion bekommen einen Eintrag.
export function groupReactions(ids, { likes, comments }) {
  const out = new Map(ids.map(id => [id, { likes: [], comments: [] }])), oldest = (a, b) => a.created.localeCompare(b.created);
  for (const l of [...likes].sort(oldest)) out.get(l.run)?.likes.push(l.owner);
  for (const c of [...comments].sort(oldest)) out.get(c.run)?.comments.push(c);
  return out;
}

// "Gefällt dir, Lena und Malik"
export function likedBy(owners, me, nameOf) {
  if (!owners.length) return '';
  const names = owners.filter(uid => uid !== me).map(nameOf);
  return 'Gefällt ' + new Intl.ListFormat('de').format(owners.includes(me) ? ['dir', ...names] : names);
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
const CHALLENGE_KEYS = ['id', 'owner', 'title', 'description', 'kind', 'target', 'minKm', 'from', 'to', 'participants', 'created', 'pack'];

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
  if (c.pack) c.pack = true; else delete c.pack;
  return c;
}

// Bei Rudel-Challenges ist immer das ganze Rudel dabei, auch wer später dazukommt. Sonst zählt, wer mitmacht
// und noch im Rudel ist: Wer entfernt wurde, steht weiter in `participants`
export const withPack = (challenges, uids) => challenges.map(c => ({ ...c, participants: c.pack ? [...uids] : c.participants.filter(uid => uids.includes(uid)) }));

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

// ---------- Rudel-Wochenrückblick ----------
// Sonntags geht es um die laufende Woche, an allen anderen Tagen um die letzte volle.
export const recapWeek = (ref = today()) => dateOf(ref).getDay() === 0 ? monday(ref) : add(monday(ref), -7);

// Summen des ganzen Rudels in der Woche ab `week` (Montag) und ihr längster Lauf (null ohne Läufe).
// Bei gleicher Distanz zählt, wer sie zuerst gelaufen ist.
export function packWeek(runs, week) {
  const own = runs.filter(r => monday(r.date) === week);
  const longest = own.reduce((best, r) => !best || r.km > best.km || (r.km === best.km && byNewest(r, best) > 0) ? r : best, null);
  return { ...volume(own, [week], () => week)[0], runners: new Set(own.map(r => r.owner)).size, longest };
}

// Challenges, die in der Woche liefen, mit dem Stand an ihrem letzten Tag. Die mit den meisten Teilnehmern
// zuerst, dann die, die am ehesten endet.
export function recapChallenges(challenges, runs, week) {
  const end = add(week, 6), until = runs.filter(r => r.date <= end);
  return challenges.filter(c => c.participants.length && c.from <= end && c.to >= week)
    .sort((a, b) => b.participants.length - a.participants.length || a.to.localeCompare(b.to) || a.title.localeCompare(b.title, 'de'))
    .map(c => ({ challenge: c, standing: progress(c, until) }));
}

// ---------- Leitwolf und Wolf der Woche ----------
// Jede Person wählt selbst, wie ihre Titel heißen. Ohne Wahl gilt „Wolf“.
export const WOLF_FORMS = {
  wolf: { label: 'Wolf', lead: 'Leitwolf', week: 'Wolf der Woche' },
  woelfin: { label: 'Wölfin', lead: 'Leitwölfin', week: 'Wölfin der Woche' }
};
export const wolfForm = profile => WOLF_FORMS[Object.hasOwn(WOLF_FORMS, profile?.form ?? '') ? profile.form : 'wolf'];

// Punkte je Bereich sind gedeckelt, damit nicht immer die meisten Kilometer gewinnen und sich niemand übernimmt:
// Kilometer (1 je km), Lauftage (5 je Tag), verabredete Läufe (10 je Tag), Steigerung zur Vorwoche (1 je Prozent)
export const WOLF_MAX = { km: 35, days: 25, together: 20, growth: 20 };
const GROWTH_FROM = 5; // km in der Vorwoche, darunter sagt ein Prozentwert nichts aus

// Stand der Woche ab `week` (Montag), beste Person zuerst. Gemeinsam zählt ein Tag, an dem man eine Verabredung
// zugesagt hat und selbst wie auch jemand anderes mit Zusage gelaufen ist. Bei Gleichstand zählen Lauftage, dann Kilometer.
export function wolfRanking(runs, meetups, week, uids) {
  const before = add(week, -7), end = add(week, 6), ranOn = new Set(runs.map(r => `${r.owner} ${r.date}`));
  const cap = (key, points) => Math.min(WOLF_MAX[key], Math.max(0, points));
  return uids.map(uid => {
    const mine = runs.filter(r => r.owner === uid), sum = key => round2(mine.filter(r => monday(r.date) === key).reduce((s, r) => s + r.km, 0));
    const dist = sum(week), last = sum(before);
    const days = new Set(mine.filter(r => monday(r.date) === week).map(r => r.date)).size;
    const together = new Set(meetups.filter(m => m.date >= week && m.date <= end && m.going.includes(uid)
      && ranOn.has(`${uid} ${m.date}`) && m.going.some(x => x !== uid && ranOn.has(`${x} ${m.date}`))).map(m => m.date)).size;
    const growth = last >= GROWTH_FROM ? Math.floor(round2((dist / last - 1) * 100)) : 0;
    const points = { km: cap('km', Math.floor(dist)), days: cap('days', days * 5), together: cap('together', together * 10), growth: cap('growth', growth) };
    return { uid, km: dist, days, together, points, total: Object.values(points).reduce((a, b) => a + b, 0) };
  }).filter(x => x.days).sort((a, b) => b.total - a.total || b.days - a.days || b.km - a.km || a.uid.localeCompare(b.uid));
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
  ziel: { label: 'Challenge-Lauf', text: 'Dieser Lauf ist lang genug für deine Challenge. Ruhig angehen, Gehpausen sind erlaubt. Passt der Tag nicht, verschieb ihn, aber bleib im selben Monat.' },
  rennen: { label: 'Zieltag', text: 'Dafür hast du trainiert. Ruhig angehen und Spaß haben!' }
};
export const MIN_WEEKS = 4, MAX_WEEKS = 26, MAX_CHALLENGE_WEEKS = 62, MAX_LONG_STEP = 1.5;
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

// Verteilt die Einheiten auf die Lauftage: langer Lauf am letzten Lauftag der Woche oder an `long`,
// schnelle Einheiten möglichst nicht an Nachbartagen (auch nicht am Montag nach dem langen Lauf).
function layout(days, level, long = days.at(-1)) {
  const rest = days.filter(d => d !== long);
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

// Plan zu einer Challenge: hat keinen Zieltag, je nach Art aber Challenge-Läufe ('ziel').
// Der Zieltag lässt sich nicht streichen, deshalb genügt sein Fehlen als Merkmal.
export const isChallengePlan = plan => plan.sessions?.length > 0 && !plan.sessions.some(s => s.type === 'rennen');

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
  const most = isChallengePlan(p) ? MAX_CHALLENGE_WEEKS : MAX_WEEKS;
  if (weeks > most) throw Error(`Ein Plan geht über höchstens ${most} Wochen. Bitte später beginnen.`);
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

// Plan zu einer Challenge, ohne Zieltag und bis zu ihrem Ende. Was hineinkommt, hängt von ihrer Art ab:
//   months mit Mindestdistanz – in jedem offenen Monat ein Challenge-Lauf, im Vier-Wochen-Takt und immer am Tag
//     des langen Laufs. Der erste kommt nach vier Wochen Training, spätestens aber am letzten passenden Tag des Monats.
//   distance – die Einheiten werden so weit verlängert, dass die Summe reicht
//   count    – so viele Einheiten werden auf die Mindestdistanz verlängert, wie noch fehlen
// Verlängert wird nur in Grenzen. Reicht das nicht, zeigt planForecast den Rest, statt den Plan zu überladen.
// `longDay`: Wochentag der langen Läufe (0 = Montag), sonst der letzte Lauftag. `runs`: eigene Läufe.
const GOAL_WEEKS = 4, HARD_KM = 15;
export function createChallengePlan(input, challenge, runs = []) {
  const longDay = input.longDay == null || input.longDay === '' ? null : Number(input.longDay);
  const plan = cleanPlan({ ...input, days: [...(input.days || []), ...(longDay == null ? [] : [longDay])], sessions: [{ date: input.from, type: 'locker', km: 1 }] });
  const { from, race } = plan, level = LEVELS[plan.level], total = weekCount(from, race), lastDay = longDay ?? plan.days.at(-1);
  const first = challenge.from > from ? challenge.from : from, end = challenge.to < race ? challenge.to : race;
  const goalKm = Math.ceil((challenge.minKm || 0) * 10) / 10, monthly = challenge.kind === 'months' && goalKm > 0;
  const goals = monthly ? monthlyGoals({ challenge, runs, plan, first, end, lastDay }) : [];
  if (monthly && !goals.length) throw Error('In dieser Challenge ist kein Monat mehr offen.');
  const weekOf = date => weekCount(from, date) - 1, byWeek = new Map(goals.map(d => [weekOf(d), d]));

  // Lange Läufe wachsen bis zum ersten Challenge-Lauf bzw. bis zur Mindestdistanz, danach bleibt der Umfang gleich
  const start = monthly ? Math.min(plan.longest, goalKm) : plan.longest;
  const hold = Math.max(start, monthly ? goalKm * 0.75 : goalKm || Math.min(level.long * 1.5, start * 1.3));
  const step = Math.min(monthly ? 2.5 : MAX_LONG_STEP, (hold - start) / Math.max(1, monthly ? weekOf(goals[0]) - 1 : 1));
  const week = layout(plan.days, plan.level, lastDay), shares = week.reduce((s, x) => s + (SESSIONS[x.type].share || 0), 0);
  plan.sessions = [];
  for (let nr = 0; nr < total; nr++) {
    const goal = byWeek.get(nr), rest = monthly ? byWeek.has(nr - 1) && !goal : (nr + 1) % 4 === 0;
    let long = Math.min(hold, start + step * nr);
    const room = (Math.max(level.max, long * 1.8) - long) / shares;
    let easy = Math.min(level.base + level.step * Math.min(nr, 12), long * 0.75, room);
    if (rest) { easy *= level.rest; long *= level.rest; } else if (goal) easy *= 0.75;
    week.forEach(({ day, type: planned }, i) => {
      const date = add(monday(from), nr * 7 + day);
      // Pause: am Tag vor und nach dem Challenge-Lauf, dazu die erste Einheit der Woche danach
      if (date < from || date > race || monthly && rest && !i || goals.some(d => Math.abs(daysBetween(d, date)) <= 1)) return;
      if (goal && planned === 'lang') return;
      const type = planned !== 'lang' && (rest || goal || planned === 'intervall' && nr < 3) ? 'locker' : planned;
      plan.sessions.push({ date, type, km: half(type === 'lang' ? long : easy * SESSIONS[type].share) });
    });
    // Am Rand der Challenge können zwei Monate ihren Lauf in derselben Woche haben
    for (const date of goals) if (weekOf(date) === nr) plan.sessions.push({ date, type: 'ziel', km: goalKm });
  }
  // Geht die Challenge über den Plan hinaus, trägt er nur seinen Anteil
  const now = progress({ ...challenge, participants: ['ich'] }, runs.map(r => ({ ...r, owner: 'ich' })))[0].value;
  const need = (challenge.target - now) * (daysBetween(first, end) + 1) / (daysBetween(first, challenge.to) + 1);
  const inside = plan.sessions.filter(s => countsForWindow(challenge, s));
  if (challenge.kind === 'distance') stretchTotal(inside, need, Math.max(20, plan.longest * 1.3));
  if (challenge.kind === 'count' && goalKm) stretchCount(inside, need, goalKm, challenge);
  return cleanPlan(plan);
}
const countsForWindow = (challenge, s) => s.date >= challenge.from && s.date <= challenge.to;

function monthlyGoals({ challenge, runs, plan, first, end, lastDay }) {
  const done = runs.filter(r => countsFor(challenge, r)).map(r => r.date), months = new Map(), weekday = d => daysBetween(monday(d), d);
  for (let d = first; d <= end; d = add(d, 1)) if (!done.some(x => x.slice(0, 7) === d.slice(0, 7))) months.set(d.slice(0, 7), [...(months.get(d.slice(0, 7)) || []), d]);
  // Wer gerade erst einen gelaufen ist, bleibt im Takt
  const last = done.sort().at(-1), goals = [];
  let wish = add(last && add(last, GOAL_WEEKS * 7) > plan.from ? last : plan.from, GOAL_WEEKS * 7);
  for (const dates of months.values()) {
    // In einem angebrochenen Monat ohne passenden Wochentag notfalls ein anderer Lauftag oder der letzte Tag
    const long = dates.filter(d => weekday(d) === lastDay), fits = long.length ? long : [dates.filter(d => plan.days.includes(weekday(d))).at(-1) || dates.at(-1)];
    const date = fits.find(d => d >= wish) || fits.at(-1);
    goals.push(date); wish = add(date, GOAL_WEEKS * 7);
  }
  return goals;
}

// Verlängert Einheiten gleichmäßig, höchstens auf das Doppelte und auf `most` km
function stretchTotal(sessions, need, most) {
  const base = sessions.map(s => s.km), sum = () => sessions.reduce((s, x) => s + x.km, 0);
  for (let factor = 1.05; sum() < need && factor <= 2; factor += 0.05)
    sessions.forEach((s, i) => { s.km = Math.max(base[i], Math.min(most, Math.ceil(base[i] * factor * 2) / 2)); });
}

// Zuerst die langen Läufe und die späten, damit vorn Zeit zum Aufbauen bleibt. Weite Läufe höchstens einmal je Woche.
function stretchCount(sessions, need, goalKm, challenge) {
  const missing = Math.ceil(need - 1e-9) - sessions.filter(s => countsFor(challenge, s)).length;
  sessions.filter(s => !countsFor(challenge, s) && (s.type === 'lang' || goalKm < HARD_KM))
    .sort((a, b) => (b.type === 'lang') - (a.type === 'lang') || b.date.localeCompare(a.date))
    .slice(0, Math.max(0, missing)).forEach(s => Object.assign(s, { type: 'ziel', km: goalKm }));
}

// Erster Challenge-Lauf und der längste Lauf davor. `tight`: Mit der üblichen Steigerung reicht der Aufbau bis dahin nicht.
export function firstGoal(plan) {
  const goal = plan.sessions.find(s => s.type === 'ziel');
  if (!goal) return null;
  const before = Math.max(plan.longest, ...plan.sessions.filter(s => s.date < goal.date).map(s => s.km));
  const usual = plan.longest + MAX_LONG_STEP * Math.max(0, weekCount(plan.from, goal.date) - 2);
  return { date: goal.date, km: goal.km, before, tight: Math.min(before, usual) < goal.km * 0.7 };
}

// Phase einer Woche im Challenge-Plan. Ruhig ist eine volle Woche mit deutlich weniger Kilometern als die davor.
function challengeWeek(plan, nr, total) {
  const key = add(monday(plan.from), nr * 7), inWeek = k => plan.sessions.filter(s => monday(s.date) === k), sum = k => inWeek(k).reduce((s, x) => s + x.km, 0);
  const far = s => s.type === 'ziel' && s.km >= HARD_KM, goal = plan.sessions.find(far); // kurze prägen die Woche nicht
  const phase = inWeek(key).some(far) ? 'Challenge' : goal ? (key < monday(goal.date) ? 'Aufbau' : 'Form halten') : nr < 3 ? 'Basis' : 'Form halten';
  return { phase, recovery: phase !== 'Challenge' && nr > 0 && nr < total - 1 && sum(key) < sum(add(key, -7)) * 0.8 };
}

// Kennzahlen für die Vorschau. `short`: Die Zeit reicht nicht für die üblichen langen Läufe.
export function planSummary(plan) {
  const total = weekCount(plan.from, plan.race), weeks = Array(total).fill(0);
  for (const s of plan.sessions) if (s.type !== 'rennen') weeks[weekCount(plan.from, s.date) - 1] += s.km;
  const long = Math.max(0, ...plan.sessions.filter(s => s.type === 'lang' || s.type === 'ziel').map(s => s.km)), usual = GOALS[plan.goal].long[LEVELS[plan.level].rank];
  return { weeks: total, perWeek: plan.days.length, peak: Math.max(...weeks), long, usual, short: !isChallengePlan(plan) && long < usual * 0.9 };
}

// Ordnet eigene Läufe den Einheiten einer Woche zu: erst der gleiche Tag (mindestens 60 % der Distanz),
// dann höchstens zwei Tage daneben (mindestens 75 %). Ein Challenge-Lauf zählt nur ganz, der Zieltag zusätzlich nur am Tag selbst.
function matchSessions(sessions, runs) {
  const days = new Map(), single = new Map(), done = new Map();
  for (const r of runs) { days.set(r.date, (days.get(r.date) || 0) + r.km); single.set(r.date, Math.max(single.get(r.date) || 0, r.km)); }
  // Ein Challenge-Lauf braucht einen einzelnen Lauf über die Distanz, sonst zählt die Summe des Tages
  const ran = (s, date) => days.has(date) ? (s.type === 'ziel' ? single : days).get(date) : 0;
  const take = (s, date) => { done.set(s, round2(ran(s, date))); days.delete(date); };
  for (const s of sessions) if (ran(s, s.date) >= s.km * (s.type === 'rennen' || s.type === 'ziel' ? 0.995 : 0.6)) take(s, s.date);
  // Ähnlichste Paare zuerst, damit ein langer Lauf nicht für die kurze Einheit am Vortag zählt
  const pairs = sessions.filter(s => !done.has(s) && s.type !== 'rennen').flatMap(s => [...days.keys()].map(date => ({ s, date, sum: ran(s, date) })))
    .filter(({ s, date, sum }) => Math.abs(daysBetween(date, s.date)) <= 2 && sum >= s.km * (s.type === 'ziel' ? 0.995 : 0.75))
    .sort((x, y) => Math.abs(x.sum - x.s.km) - Math.abs(y.sum - y.s.km));
  for (const { s, date } of pairs) if (!done.has(s) && days.has(date)) take(s, date);
  return done;
}

// Der Plan wochenweise mit Stand aus den eigenen Läufen. `index` zeigt auf plan.sessions.
// status: done (gelaufen) · today · open (kommt noch) · missed (vorbei, kein passender Lauf)
export function planWeeks(plan, runs = [], ref = today()) {
  const total = weekCount(plan.from, plan.race), first = monday(plan.from);
  const all = plan.sessions.map((s, index) => ({ ...s, index }));
  const past = runs.filter(r => r.date >= plan.from && r.date <= ref), forChallenge = isChallengePlan(plan);
  return Array.from({ length: total }, (_, nr) => {
    const key = add(first, nr * 7), inWeek = x => monday(x.date) === key;
    const sessions = all.filter(inWeek), mine = past.filter(inWeek), done = matchSessions(sessions, mine);
    const { phase, recovery } = forChallenge ? challengeWeek(plan, nr, total) : planPhase(nr, total, plan.goal);
    return {
      key, nr: nr + 1, phase, recovery,
      planned: round2(sessions.reduce((s, x) => s + x.km, 0)), actual: round2(mine.reduce((s, r) => s + r.km, 0)),
      sessions: sessions.map(s => ({ ...s, ran: done.get(s) ?? null, status: done.has(s) ? 'done' : s.date === ref ? 'today' : s.date > ref ? 'open' : 'missed' }))
    };
  });
}

// ---------- Challenge und Trainingsplan ----------
// Beides hängt nur über Datum und Distanz zusammen, gespeichert wird dafür nichts.
export const countsFor = (challenge, { date, km }) => date >= challenge.from && date <= challenge.to
  && (challenge.kind === 'distance' || km >= (challenge.minKm || 0) * 0.995);

// Wo stehe ich am Ende der Challenge, wenn ich alle noch offenen Einheiten laufe? `weeks` aus planWeeks.
// value/share/done: voraussichtlicher Stand · now: Stand heute · sessions: Einheiten, die noch dafür zählen
// missing: was bis zum Ziel fehlt · perWeek: dasselbe je verbleibender Woche
export function planForecast(challenge, weeks, runs, uid, ref = today()) {
  const only = { ...challenge, participants: [uid] };
  const ahead = weeks.flatMap(w => w.sessions).filter(s => (s.status === 'today' || s.status === 'open') && countsFor(challenge, s));
  const now = progress(only, runs)[0], then = progress(only, [...runs, ...ahead.map(s => ({ owner: uid, date: s.date, km: s.km }))])[0];
  const missing = round2(Math.max(0, challenge.target - then.value)), start = challenge.from > ref ? challenge.from : ref;
  return { now, value: then.value, share: then.share, done: then.done, sessions: ahead.length, missing, perWeek: missing / Math.max(1, (daysBetween(start, challenge.to) + 1) / 7) };
}

// Vorgaben für einen Plan zur Challenge, null wenn bis zu ihrem Ende keine vier Wochen mehr bleiben.
// Beginnt sie erst später, startet der Plan vier Wochen vorher. `goal` ist nur ein Pflichtfeld des Plans.
export function planForChallenge(challenge, ref = today()) {
  if (challenge.to < add(monday(ref), (MIN_WEEKS - 1) * 7)) return null;
  const latest = add(monday(challenge.to), -(MIN_WEEKS - 1) * 7), lead = add(challenge.from, -GOAL_WEEKS * 7), wanted = lead < latest ? lead : latest;
  const from = wanted < ref ? ref : wanted, last = add(monday(from), MAX_CHALLENGE_WEEKS * 7 - 1);
  const goal = Object.keys(GOALS).find(k => GOALS[k].km >= (challenge.minKm || 10) * 0.995) || 'm';
  return { goal, from, race: challenge.to < last ? challenge.to : last };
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

// ---------- Laufverabredungen ----------
// "Sonntag 10 Uhr, 12 km locker, wer kommt mit?" `going` sind die UIDs der Zusagen, wer einlädt, steht immer darin.
const MEETUP_KEYS = ['id', 'owner', 'date', 'time', 'km', 'effort', 'place', 'note', 'going', 'created', 'updated'];
export const EFFORTS = {
  locker: { label: 'Locker', text: 'locker' },
  mittel: { label: 'Mittel', text: 'in mittlerem Tempo' },
  flott: { label: 'Flott', text: 'flott' }
};

export function cleanMeetup(input) {
  const m = {};
  for (const k of MEETUP_KEYS) if (input[k] != null && input[k] !== '') m[k] = input[k];
  if (!isIsoDate(m.date)) throw Error('Bitte ein gültiges Datum angeben.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(m.time ?? '')) throw Error('Bitte eine Uhrzeit angeben.');
  m.km = +Number(String(m.km ?? '').trim().replace(',', '.')).toFixed(2);
  if (!(m.km > 0 && m.km < 500)) throw Error('Distanz bitte in km angeben, z. B. 12.');
  if (!Object.hasOwn(EFFORTS, m.effort)) throw Error('Bitte ein Tempo wählen.');
  if (m.place != null) m.place = oneLine(m.place, 80);
  if (m.note != null) m.note = String(m.note).trim().slice(0, 500);
  for (const k of ['place', 'note']) if (!m[k]) delete m[k];
  m.going = [...new Set(m.going || [])];
  return m;
}

// Die Uhrzeit ist deutsche Zeit, auch wenn das Gerät gerade in einer anderen Zeitzone ist
export function meetupStart(m) {
  const asUtc = Date.parse(`${m.date}T${m.time}:00Z`), near = asUtc - 36e5;
  const berlin = new Date(near).toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).replace(' ', 'T') + 'Z';
  return new Date(asUtc - (Date.parse(berlin) - near));
}
export const meetupTitle = m => `${km(m.km)} km ${EFFORTS[m.effort].text}`;
// "10:00" → "10 Uhr", "09:30" → "9:30 Uhr"
export const meetupTime = m => `${m.time.replace(/^0/, '').replace(/:00$/, '')} Uhr`;

// Was noch ansteht, das Nächste zuerst. Bis zwei Stunden nach dem Start bleibt eine Verabredung stehen, für Nachzügler.
export const comingMeetups = (meetups, now = new Date()) => meetups.filter(m => +meetupStart(m) + 2 * 36e5 > +now)
  .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time) || a.created.localeCompare(b.created));

// Der nächste Wochentag nach `ref` (0 = Sonntag … 6 = Samstag), nie `ref` selbst
export const nextWeekday = (day, ref = today()) => add(ref, (day - dateOf(ref).getDay() + 6) % 7 + 1);

// Einladung für WhatsApp und andere Nachrichten, der Link kommt dahinter
export const meetupInvite = m => [
  `Wer läuft mit? ${fmtDate(m.date, { weekday: 'long', day: 'numeric', month: 'long' })}, ${meetupTime(m)}: ${meetupTitle(m)}.`,
  m.place && `Treffpunkt: ${m.place}`, m.note, 'Hier kannst du zusagen:'].filter(Boolean).join('\n');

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

// ---------- Anmeldung ----------
// Verständliche Texte zu den Fehlercodes von Firebase; undefined, wenn nichts Passendes bekannt ist
export const authMessage = code => ({
  'auth/invalid-credential': 'E-Mail oder Passwort stimmt nicht. Prüf die Adresse auf Tippfehler oder setz dein Passwort zurück.',
  'auth/wrong-password': 'E-Mail oder Passwort stimmt nicht. Prüf die Adresse auf Tippfehler oder setz dein Passwort zurück.',
  'auth/user-not-found': 'E-Mail oder Passwort stimmt nicht. Prüf die Adresse auf Tippfehler oder setz dein Passwort zurück.',
  'auth/invalid-email': 'Diese E-Mail-Adresse ist nicht vollständig.',
  'auth/email-already-in-use': 'Zu dieser E-Mail gibt es schon ein Konto. Melde dich an oder setz dein Passwort zurück.',
  'auth/weak-password': 'Das Passwort ist zu kurz. Bitte mindestens 6 Zeichen.',
  'auth/password-does-not-meet-requirements': 'Das Passwort ist zu einfach. Nimm ein längeres mit Ziffern und Großbuchstaben.',
  'auth/too-many-requests': 'Zu viele Versuche. Warte ein paar Minuten oder setz dein Passwort zurück.',
  'auth/network-request-failed': 'Keine Verbindung. Bist du online?',
  'auth/user-disabled': 'Dieses Konto ist gesperrt.',
  'auth/operation-not-allowed': 'Neue Konten sind in Firebase gerade abgeschaltet.',
  'auth/admin-restricted-operation': 'Neue Konten sind in Firebase gerade abgeschaltet.'
})[code];
