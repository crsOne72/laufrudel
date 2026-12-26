// Datei-Import: FIT, TCX, GPX (je ein Lauf) und CSV (viele Läufe).
// FIT/TCX/GPX-Logik übernommen aus HM_Challenge.
import { iso, makeTrack, isIsoDate, add, today } from './model.js';

const FIT_SDK = 'https://cdn.jsdelivr.net/npm/@garmin/fitsdk@21.217.0/src/index.js';
const validDate = t => t && !Number.isNaN(Date.parse(t));
const num = v => v == null || v === '' ? null : Number.isFinite(+v) ? +v : null;
const nodes = (el, key) => Array.from(el.getElementsByTagNameNS('*', key));
const val = (el, key) => nodes(el, key)[0]?.textContent?.trim();
const direct = (el, key) => Array.from(el.children).find(c => c.localName === key)?.textContent?.trim();
const SEMI = 180 / 2 ** 31;
const rad = n => n * Math.PI / 180;

function distance(a, b) {
  const lat = rad(b[0] - a[0]), lon = rad(b[1] - a[1]);
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(Math.sin(lat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(lon / 2) ** 2)));
}
const point = (lat, lon) => num(lat) != null && num(lon) != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [+lat, +lon] : null;

export function normalizeFit(messages) {
  const sessions = messages.sessionMesgs || [];
  if (sessions.length !== 1 || !['running', 1].includes(sessions[0].sport)) throw Error('Bitte eine einzelne Laufaktivität auswählen.');
  const s = sessions[0];
  // Garmin speichert Koordinaten als Bruchteil eines Halbkreises
  const points = (messages.recordMesgs || []).map(r => r.positionLat == null || r.positionLong == null ? null : point(r.positionLat * SEMI, r.positionLong * SEMI));
  return {
    start: s.startTime?.toISOString(),
    km: num(s.totalDistance) == null ? null : s.totalDistance / 1000,
    duration: num(s.totalTimerTime), hr: num(s.avgHeartRate), up: num(s.totalAscent), track: makeTrack([points.filter(Boolean)]), source: 'FIT'
  };
}

export function fromXML(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (nodes(doc, 'parsererror').length) throw Error('Die XML-Datei ist beschädigt.');
  const root = doc.documentElement;
  if (root.localName === 'TrainingCenterDatabase') {
    const acts = nodes(root, 'Activity');
    if (acts.length !== 1 || acts[0].getAttribute('Sport')?.toLowerCase() !== 'running') throw Error('Bitte eine einzelne TCX-Laufaktivität auswählen.');
    const a = acts[0], laps = nodes(a, 'Lap');
    const sum = k => { const v = laps.map(l => num(direct(l, k))); return v.length && v.every(x => x != null) ? v.reduce((x, y) => x + y) : null; };
    const m = sum('DistanceMeters');
    const segments = nodes(a, 'Track').map(t => nodes(t, 'Trackpoint').map(p => point(val(p, 'LatitudeDegrees'), val(p, 'LongitudeDegrees'))).filter(Boolean));
    return { start: val(a, 'Id') || laps[0]?.getAttribute('StartTime'), km: m == null ? null : m / 1000, duration: sum('TotalTimeSeconds'), track: makeTrack(segments), source: 'TCX' };
  }
  if (root.localName !== 'gpx') throw Error('Dateiformat nicht erkannt.');
  const tracks = nodes(root, 'trk');
  if (tracks.length !== 1) throw Error('Bitte einen einzelnen aufgezeichneten GPX-Track auswählen.');
  const sport = otherSport(direct(tracks[0], 'type') || '');
  if (sport) throw Error(`Das ist kein Lauf: In der Datei steht „${sport}“.`);
  let km = 0, secs = 0, start = null, allTimed = true;
  const segments = [];
  for (const seg of nodes(tracks[0], 'trkseg')) {
    let prev = null, t0 = null, end = null;
    const points = []; segments.push(points);
    for (const p of nodes(seg, 'trkpt')) {
      const xy = point(p.getAttribute('lat'), p.getAttribute('lon'));
      if (!xy) continue;
      const t = val(p, 'time');
      if (validDate(t)) { start ??= t; t0 ??= Date.parse(t); end = Date.parse(t); } else allTimed = false;
      if (prev) km += distance(prev, xy);
      prev = xy; points.push(xy);
    }
    if (t0 != null) secs += (end - t0) / 1000;
  }
  return { start, km, duration: allTimed && secs > 0 ? secs : null, track: makeTrack(segments), source: 'GPX', estimated: true };
}

// ---------- CSV ----------
// Versteht den Aktivitäten-Export aus Garmin Connect (deutsch oder englisch)
// und einfache eigene Tabellen mit den Spalten Datum, Distanz/km, Zeit/Dauer.
export function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}

const decimal = s => {
  s = String(s ?? '').trim().replace(/\s/g, '');
  if (!s || s === '--') return null;
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  return num(s);
};

function duration(s) {
  s = String(s ?? '').trim().replace(',', '.');
  if (!s || s === '--') return null;
  const p = s.split(':').map(Number);
  if (p.some(x => !Number.isFinite(x)) || p.length > 3) return null;
  return Math.round(p.reduce((a, b) => a * 60 + b, 0));
}

function csvDate(s) {
  s = String(s ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return { date: `${m[1]}-${m[2]}-${m[3]}`, start: m[4] ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || '00'}`).toISOString() : null };
  m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    const date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return { date, start: m[4] ? new Date(`${date}T${m[4].padStart(2, '0')}:${m[5]}:${m[6] || '00'}`).toISOString() : null };
  }
  return null;
}

const COLUMNS = {
  date: ['datum', 'date', 'tag'],
  km: ['distanz', 'distance', 'km', 'strecke'],
  duration: ['zeit', 'time', 'dauer', 'duration', 'trainingszeit'],
  type: ['aktivitätstyp', 'activity type', 'typ', 'type'],
  hr: ['ø herzfrequenz', 'avg hr', 'durchschn. hf', 'puls', 'hf'],
  up: ['anstieg gesamt', 'total ascent', 'anstieg', 'höhenmeter'],
  note: ['titel', 'title', 'notiz', 'note']
};

export function runsFromCSV(text) {
  const [head, ...rows] = parseCSV(text);
  if (!head) throw Error('Die CSV-Datei ist leer.');
  const names = head.map(h => h.trim().toLowerCase());
  const col = {};
  for (const [key, aliases] of Object.entries(COLUMNS)) {
    const i = names.findIndex(n => aliases.includes(n));
    if (i >= 0) col[key] = i;
  }
  if (col.date == null || col.km == null) throw Error('Die CSV braucht mindestens die Spalten „Datum“ und „Distanz“ (oder „km“).');
  const runs = [], skipped = [];
  rows.forEach((r, i) => {
    if (col.type != null && !/lauf|run/i.test(r[col.type] || '')) { skipped.push(i + 2); return; }
    const d = csvDate(r[col.date]), distanceKm = decimal(r[col.km]);
    if (!d || !(distanceKm > 0)) { skipped.push(i + 2); return; }
    runs.push({
      date: d.date, start: d.start, km: +distanceKm.toFixed(3),
      duration: col.duration != null ? duration(r[col.duration]) : null,
      hr: col.hr != null ? decimal(r[col.hr]) : null,
      up: col.up != null ? decimal(r[col.up]) : null,
      note: col.note != null ? (r[col.note] || '').trim() || null : null,
      source: 'CSV'
    });
  });
  return { runs, skipped };
}

export async function sha256(buf) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)), x => x.toString(16).padStart(2, '0')).join('');
}

// Liest eine Datei und liefert immer { runs: [...], skipped: [...] }.
export async function readFile(file) {
  if (!file || file.size > 32 * 1024 * 1024) throw Error('Bitte eine Datei bis 32 MB wählen.');
  let buf = await file.arrayBuffer(), name = file.name.toLowerCase();
  // Garmin Connect und Polar Flow geben die Aufzeichnung als ZIP heraus
  if (name.endsWith('.zip')) ({ name, buf } = await unzipActivity(buf, 'In der ZIP-Datei steckt keine FIT-, TCX- oder GPX-Aufzeichnung.'));
  if (name.endsWith('.csv')) return runsFromCSV(new TextDecoder().decode(buf));
  const a = await readActivity(name, buf);
  if (!validDate(a.start) || !(a.km > 0)) throw Error('Für den Import werden eine aufgezeichnete Startzeit und Distanz benötigt.');
  a.start = new Date(a.start).toISOString();
  a.date = iso(new Date(a.start));
  a.km = +a.km.toFixed(3);
  a.hash = await sha256(buf);
  return { runs: [a], skipped: [] };
}

// Eine einzelne Aufzeichnung (FIT, TCX oder GPX)
async function readActivity(name, buf) {
  if (name.endsWith('.fit')) {
    const { Decoder, Stream } = await import(FIT_SDK);
    const decoder = new Decoder(Stream.fromArrayBuffer(buf));
    if (!decoder.isFIT() || !decoder.checkIntegrity()) throw Error('Die FIT-Datei ist unvollständig oder beschädigt.');
    const { messages, errors } = decoder.read();
    if (errors.length) throw Error('Die FIT-Aufzeichnung konnte nicht gelesen werden.');
    return normalizeFit(messages);
  }
  if (/\.(tcx|gpx)$/.test(name)) return fromXML(new TextDecoder().decode(buf));
  throw Error('Bitte FIT, TCX, GPX, CSV oder eine ZIP-Datei damit auswählen.');
}

// Garmin liefert die Originalaufzeichnung als ZIP. Gibt die erste Aktivitätsdatei daraus zurück.
export async function unzipActivity(buf, message = 'Garmin hat keine lesbare Aufzeichnung geliefert.') {
  const view = new DataView(buf), broken = () => Error(message);
  let end = buf.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw broken();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    if (at + 46 > buf.byteLength || view.getUint32(at, true) !== 0x02014b50) throw broken();
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true), nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, at + 46, nameLength)).toLowerCase(), local = view.getUint32(at + 42, true);
    if (/\.(fit|tcx|gpx)$/.test(name) && (method === 0 || method === 8)) {
      const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = buf.slice(from, from + size);
      return { name, buf: method === 0 ? data : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer() };
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  throw broken();
}

// Gekürzte Strecke aus dem ZIP von Garmin; '' heißt: Aufzeichnung ohne (zeigbare) Strecke
export async function trackFromZip(buf) {
  const file = await unzipActivity(buf);
  return (await readActivity(file.name, file.buf)).track ?? '';
}

// ---------- Garmin Personal API ----------
// Wandelt einen Eintrag aus /activitylist-service/activities/search/activities in einen Lauf um.
// Gibt null zurück, wenn es kein Lauf ist oder Angaben fehlen.
export function runFromGarmin(a) {
  const type = a?.activityType?.typeKey || '';
  if (!/run/i.test(type)) return null;
  const local = String(a.startTimeLocal || '');
  const date = local.slice(0, 10);
  const km = num(a.distance) == null ? null : a.distance / 1000;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(km > 0) || a.activityId == null) return null;
  const gmt = String(a.startTimeGMT || '');
  const start = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(gmt) ? new Date(gmt.replace(' ', 'T') + (/[zZ]|[+-]\d{2}:?\d{2}$/.test(gmt) ? '' : 'Z')).toISOString() : null;
  return {
    date, start, km: +km.toFixed(3),
    duration: num(a.duration), hr: num(a.averageHR), up: num(a.elevationGain),
    note: a.activityName ? String(a.activityName).slice(0, 500) : null,
    // Die Garmin-Aktivitäts-ID dient als Fingerabdruck für die Dublettenprüfung.
    hash: 'garmin:' + a.activityId,
    source: 'Garmin',
    // Laufband und Co.: hier lohnt sich der Abruf der Aufzeichnung nicht
    ...(a.hasPolyline === false ? { gps: false } : {})
  };
}

// ---------- Screenshot und geteilter Text ----------
// Sucht in erkanntem Text nach Distanz, Laufzeit und Datum. Lauf-Apps ordnen die Werte ganz verschieden
// an, deshalb zählt neben Einheit und Schriftgröße die nächstgelegene Beschriftung. Steht auch eine Pace
// da, entscheidet die Rechnung Zeit = Distanz × Pace, welche Werte zusammengehören.
const LABELS = [
  ['pace', /pace|tempo|geschwindigkeit|speed|min\s*\/\s*km/gi],
  ['gross', /gesamtzeit|gesamtdauer|verstrichene\s+zeit|elapsed(?:\s+time)?|total time/gi],
  ['time', /[a-zäöü]*zeit\b|[a-zäöü]*dauer\b|\b(?:moving |workout )?time\b|\bduration\b/gi],
  ['km', /distan[zc]e?|strecke|\bkilomet(?:er|re)s?\b|\bkm\b(?!\s*\/)/gi]
];
const MONTHS = ['jan(?:uary?|uar)?', 'feb(?:ruary?|ruar)?', 'm(?:ä|a|ae)r(?:z|ch)?', 'apr(?:il)?', 'ma[iy]', 'jun[ie]?', 'jul[iy]?', 'aug(?:ust)?', 'sept?(?:ember)?', 'o[kc]t(?:ober)?', 'nov(?:ember)?', 'de[zc](?:ember)?'];
const MONTH = `(${MONTHS.join('|')})(?![a-zäöü])\\.?`;
const MILE = 1.609344;

// Datum aus einer Textzeile, nie in der Zukunft. Ohne Jahr gilt das letzte Vorkommen.
export function dateInText(text, now) {
  const build = (y, m, d) => {
    const make = year => `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (y) { const s = make(+y < 100 ? 2000 + +y : +y); return isIsoDate(s) && s <= now ? s : null; }
    const year = +now.slice(0, 4);
    return [make(year), make(year - 1)].find(s => isIsoDate(s) && s <= now) || null;
  };
  const month = name => MONTHS.findIndex(m => new RegExp(`^${m}$`, 'i').test(name)) + 1;
  let m;
  if ((m = text.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/))) return build(m[1], m[2], m[3]);
  if ((m = text.match(/(?<!\d)(\d{1,2})\.\s?(\d{1,2})\.\s?(20\d\d|\d\d(?![\d:.]))?/)) && +m[2] <= 12) return build(m[3], m[2], m[1]);
  if ((m = text.match(/(?<!\d)(\d{1,2})\/(\d{1,2})\/(20\d\d|\d\d)(?!\d)/))) return +m[2] > 12 ? build(m[3], m[1], m[2]) : build(m[3], m[2], m[1]);
  if ((m = text.match(new RegExp(`(?<!\\d)(\\d{1,2})\\.?\\s*${MONTH},?\\s*(20\\d\\d)?`, 'i')))) return build(m[3], month(m[2]), m[1]);
  if ((m = text.match(new RegExp(`(?<![a-zäöü])${MONTH}\\s*(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?,?\\s*(20\\d\\d)?`, 'i')))) return build(m[3], month(m[1]), m[2]);
  if (/(?<![a-zäöü])(heute|today)(?![a-zäöü])/i.test(text)) return now;
  if (/(?<![a-zäöü])(gestern|yesterday)(?![a-zäöü])/i.test(text)) return add(now, -1);
  return null;
}

// Text ohne Positionen (geteilt statt fotografiert): Zeilen und Zeichen dienen als Ersatz
const linesOf = text => text.split(/\r?\n/).map((t, i) => ({ text: t, x0: 0, x1: t.length * 10, y0: i * 30, y1: i * 30 + 20 })).filter(l => l.text.trim());

// Eine Uhrzeit steht direkt hinter oder vor dem Datum: „25. Dezember 2026 · 17:08“, aber nicht „heute 3 km in 18:00“
const AFTER_DATE = new RegExp(`(?:20\\d\\d|\\d{1,2}\\.\\d{1,2}\\.(?:\\d\\d)?|(?<![a-zäöü])(?:heute|gestern|today|yesterday|${MONTHS.join('|')})\\.?)[\\s,·•+|@–-]*$`, 'i');
const BEFORE_DATE = /^\s*[,·•+|–-]\s*(?:[a-z]+\.?,?\s*)?\d{1,2}\./i;

// Alle Zeitangaben einer Zeile als { at, end, secs, kind }; kind 'pace' oder 'clock', wenn eindeutig
function timesIn(text) {
  const out = [], free = m => !out.some(o => m.index < o.end && m.index + m[0].length > o.at);
  const push = (m, secs, more = {}) => { if (free(m)) out.push({ at: m.index, end: m.index + m[0].length, secs, ...more }); };
  const perKm = m => /^\s*["”″]?\s*(?:min\.?)?\s*(?:\/|pro|per)\s*(?:km|kilomet)/i.test(text.slice(m.index + m[0].length));
  for (const m of text.matchAll(/(?<!\d)(\d{1,2})\s*(?:h|std\.?|stunden?|hours?)\s*(?:und\s*)?(\d{1,2})\s*(?:minuten|min\.?|m)?(?![a-z\d])(?:\s*(\d{1,2})\s*(?:sekunden|sek\.?|s)(?![a-z]))?/gi)) push(m, m[1] * 3600 + m[2] * 60 + +(m[3] || 0));
  for (const m of text.matchAll(/(?<!\d)(\d{1,3})\s*(?:minuten|min\.?|m)\s*(?:und\s*)?(\d{1,2})\s*(?:sekunden|sek\.?|s)(?![a-z])/gi)) push(m, m[1] * 60 + +m[2], perKm(m) ? { kind: 'pace' } : {});
  for (const m of text.matchAll(/(?<!\d)(\d{1,2})\s?['’′´]\s?([0-5]\d)(?!\d)/g)) push(m, m[1] * 60 + +m[2], { kind: 'pace' });
  for (const m of text.matchAll(/(?<![\d:])(\d{1,3}):([0-5]\d)(?::([0-5]\d))?(?![\d:])/g)) {
    const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length), full = m[3] != null;
    const clock = !full && (/(?:\bum|\bat|\bab|uhr)\s*$/i.test(before) || /^\s*(?:uhr|[ap]\.?m\b)/i.test(after) || /^\s*[-–]\s*\d{1,2}:\d\d/.test(after) || /\d{1,2}:\d\d\s*[-–]\s*$/.test(before) || (+m[1] < 24 && (AFTER_DATE.test(before) || BEFORE_DATE.test(after))));
    push(m, full ? m[1] * 3600 + m[2] * 60 + +m[3] : m[1] * 60 + +m[2], { short: !full && +m[1] < 10, ...(perKm(m) ? { kind: 'pace' } : clock ? { kind: 'clock' } : {}) });
  }
  for (const m of text.matchAll(/(?<![\d:.,])(\d{1,3})\s*(?:minuten|minutes|min\.?)(?!\s*\/|[a-z])/gi)) push(m, m[1] * 60);
  return out;
}

// Andere Sportart im Text, z. B. „Radfahren“ auf dem Teilen-Bild einer Lauf-App; null, wenn keine dasteht
const OTHER_SPORT = /(?<![a-zäöüß])(?:radfahr[a-z]*|fahrrad[a-z]*|radtour|rennrad[a-z]*|mountain ?bik[a-z]*|e-?bik[a-z]*|cycling|biking|ride|wandern|wanderung|hiking|hike|spazier[a-zä]*|gehen|walking|walk|schwimm[a-z]*|swimming|swim|rudern|rowing|inlineskat[a-z]*)(?![a-zäöüß])/i;
export function otherSport(text) {
  const word = /lauf|jogg|\brun\b/i.test(text) ? null : text.match(OTHER_SPORT)?.[0].toLowerCase();
  return word ? word[0].toUpperCase() + word.slice(1) : null;
}
// Schneller sprinten Hobbyläufer kaum. Ein GPS-Ausreißer ist möglich, deshalb nur ein Hinweis.
const FAST = 27; // km/h
const topSpeed = lines => Math.max(0, ...lines.flatMap(l => [...l.text.matchAll(/(\d{1,3}(?:[.,]\d{1,2})?)\s*km\s*\/\s*h/gi)].map(m => +m[1].replace(',', '.'))));

// Garmin teilt nur einen Link ohne Werte. Seine Nummer ist aber dieselbe Kennung wie beim Garmin-Abruf.
export const garminLink = text => { const id = String(text || '').match(/connect\.garmin\.com\/\S*?activity\/(\d{5,})/i)?.[1]; return id ? 'garmin:' + id : null; };

// input: Text oder Liste aus { text, x0, y0, x1, y1 } · height: Bildhöhe, um die Uhrzeit am oberen Rand zu übergehen
// Ergebnis: { km, duration, date, checked, sport, speed } mit null für alles, was nicht gefunden wurde.
// sport: andere Sportart, die dasteht · speed: Tempo in km/h, das für einen Lauf zu hoch ist
export function runFromText(input, { now = today(), height = 0 } = {}) {
  const lines = typeof input === 'string' ? linesOf(input) : input;
  const labels = [], times = [], paces = [], dists = [];
  const box = (l, at, end) => { const w = (l.x1 - l.x0) / Math.max(1, l.text.length); return { x0: l.x0 + at * w, x1: l.x0 + end * w, y0: l.y0, y1: l.y1, line: l }; };
  const found = [];
  for (const l of lines) {
    const values = timesIn(l.text), hits = [];
    // Eine Zahl mit Einheit; „5:41 km“ ist eine falsch gelesene Pace und keine Distanz
    for (const m of l.text.matchAll(/(?<![\d:.,'’′])(\d{1,4})(?:\s?[.,]\s?(\d{1,3}))?(\s*(?:km|kilomet(?:er|re)s?|mi|miles?|meilen)(?![a-z/]|\s*\/))?/gi)) {
      const at = m.index, end = at + m[0].length;
      if (values.some(v => at < v.end && end > v.at) || /^\d*\s*km\s*\/\s*h/i.test(l.text.slice(end))) continue; // Geschwindigkeit ist keine Distanz
      const mile = /mi|mei/i.test(m[3] || '');
      found.push({ ...box(l, at, end), value: +(m[1] + '.' + (m[2] || 0)) * (mile ? MILE : 1), decimals: m[2]?.length || 0, digits: m[1], unit: !!m[3], bare: l.text.trim().length === m[0].trim().length });
      hits.push([at, end]);
    }
    for (const v of values) times.push({ ...box(l, v.at, v.end), ...v, kind: v.kind || (height && l.y1 < height * 0.06 ? 'clock' : undefined) });
    let typed = false;
    for (const [type, re] of LABELS) for (const m of l.text.matchAll(re)) {
      const at = m.index, end = at + m[0].length;
      if (hits.some(([a, b]) => at < b && end > a) || labels.some(x => x.line === l && at < x.end && end > x.at)) continue;
      labels.push({ ...box(l, at, end), type, at, end }); typed = true;
    }
    if (!typed && !values.length && !hits.length && /[a-zäöü]{3}/i.test(l.text)) labels.push({ ...box(l, 0, l.text.length), type: 'other' });
  }
  // Nächstgelegene Beschriftung: in derselben Zeile, sonst direkt darüber oder darunter
  const labelOf = v => {
    let best = null, near = Infinity;
    for (const x of labels) {
      const across = Math.min(v.x1, x.x1) - Math.max(v.x0, x.x0), row = Math.min(v.y1, x.y1) - Math.max(v.y0, x.y0);
      let gap;
      if (row > 0) gap = (x.line === v.line ? 0 : 1) + (x.x0 < v.x0 ? 0.05 : 0.08) * Math.max(0, -across);
      else if (across > 0) gap = -row + 2;
      else continue;
      if (gap < near && gap < 4 * Math.max(v.y1 - v.y0, x.y1 - x.y0)) { near = gap; best = x.type; }
    }
    return best;
  };
  const tallest = Math.max(1, ...[...times, ...found].map(v => v.y1 - v.y0)), size = v => 2 * (v.y1 - v.y0) / tallest;
  const durations = [];
  for (const t of times) {
    if (t.kind === 'clock') continue;
    const label = t.kind || labelOf(t);
    if (label === 'pace') { paces.push(t.secs); continue; }
    const score = size(t) + ({ time: 5, gross: 3, km: 0 }[label] ?? (label ? -2 : 1));
    durations.push({ secs: t.secs, score });
    if (t.short) durations.push({ secs: t.secs * 60, score: score - 2 }); // „1:02“ kann auch h:mm sein
  }
  for (const d of found) {
    const label = d.unit ? 'km' : d.bare || d.decimals ? labelOf(d) : null;
    if (label !== 'km' || !(d.value > 0)) continue;
    const score = size(d) + (d.unit ? 4 : 3) + (d.decimals ? 2 : 0);
    if (d.value < 500) dists.push({ km: d.value, score });
    if (!d.decimals && d.digits.length >= 3) dists.push({ km: d.value / 100, score: score - 1 }); // übersehenes Komma
  }
  let best = null;
  for (const d of dists.length ? dists : [null]) for (const t of durations.length ? durations : [null]) {
    let score = (d?.score || 0) + (t?.score || 0), checked = false;
    if (d && t) {
      const pace = t.secs / d.km;
      if (pace < 130 || pace > 1200) score -= 12;
      checked = paces.some(p => Math.abs(p - pace) <= Math.max(2, p * 0.02));
      if (checked) score += 10;
    }
    if (!best || score > best.score) best = { score, checked, km: d && +d.km.toFixed(2), duration: t && t.secs };
  }
  // Passen Distanz und Zeit gar nicht zusammen, ist eine von beiden falsch gelesen: lieber nur die Distanz vorschlagen
  if (best.km && best.duration && (best.duration / best.km < 130 || best.duration / best.km > 1200)) best.duration = null;
  let date = null;
  for (const l of lines) if ((date = dateInText(l.text, now))) break;
  return { km: best.km || null, duration: best.duration || null, date, checked: best.checked,
    sport: lines.map(l => otherSport(l.text)).find(Boolean) || null, speed: topSpeed(lines) > FAST ? topSpeed(lines) : null };
}
