// Datei-Import: FIT, TCX, GPX (je ein Lauf) und CSV (viele Läufe).
// FIT/TCX/GPX-Logik übernommen aus HM_Challenge.
import { iso, makeTrack } from './model.js';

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
    // Über alle Runden hinweg, sonst entstünde an jeder Rundengrenze eine Lücke
    const points = nodes(a, 'Trackpoint').map(p => point(val(p, 'LatitudeDegrees'), val(p, 'LongitudeDegrees'))).filter(Boolean);
    return { start: val(a, 'Id') || laps[0]?.getAttribute('StartTime'), km: m == null ? null : m / 1000, duration: sum('TotalTimeSeconds'), track: makeTrack([points]), source: 'TCX' };
  }
  if (root.localName !== 'gpx') throw Error('Dateiformat nicht erkannt.');
  const tracks = nodes(root, 'trk');
  if (tracks.length !== 1) throw Error('Bitte einen einzelnen aufgezeichneten GPX-Track auswählen.');
  let km = 0, secs = 0, start = null, allTimed = true;
  const points = [];
  for (const seg of nodes(tracks[0], 'trkseg')) {
    let prev = null, t0 = null, end = null;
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
  return { start, km, duration: allTimed && secs > 0 ? secs : null, track: makeTrack([points]), source: 'GPX', estimated: true };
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

async function sha256(buf) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)), x => x.toString(16).padStart(2, '0')).join('');
}

// Liest eine Datei und liefert immer { runs: [...], skipped: [...] }.
export async function readFile(file) {
  if (!file || file.size > 32 * 1024 * 1024) throw Error('Bitte eine Datei bis 32 MB wählen.');
  const buf = await file.arrayBuffer();
  const name = file.name.toLowerCase();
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
  throw Error('Bitte FIT, TCX, GPX oder CSV auswählen. Einen ZIP-Export vorher entpacken.');
}

// Garmin liefert die Originalaufzeichnung als ZIP. Gibt die erste Aktivitätsdatei daraus zurück.
export async function unzipActivity(buf) {
  const view = new DataView(buf), broken = () => Error('Garmin hat keine lesbare Aufzeichnung geliefert.');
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
