// Abruf über die Garmin Connect Personal API – im Browser bzw. vom eigenen Rechner.
// Garmin blockt Aufrufe direkt von Webseiten (CORS). Deshalb geht der Abruf über den
// kleinen Helfer tools/garmin-helfer.py auf 127.0.0.1, wenn er läuft.
// Der Schlüssel bleibt in localStorage dieses Geräts und wird nie in Firebase gespeichert.
// Doku: https://developer.garmin.com/gc-developer-program/personal/personal-api/
import { runFromGarmin, trackFromZip } from './importer.js';
import { add, today } from './model.js';

const DIRECT = 'https://personal.connectapi.garmin.com';
export const HELPER = 'http://127.0.0.1:8765';
const TRACK_HELPER = 2; // ab dieser Version reicht der Helfer auch Aufzeichnungen weiter

// Läuft der Helfer? Sonst direkt versuchen (falls Garmin CORS einmal erlaubt).
async function connection() {
  try {
    const res = await fetch(HELPER + '/status', { signal: AbortSignal.timeout(1500) });
    const status = res.ok ? await res.json() : {};
    if (status.helfer === 'laufrudel') return { BASE: HELPER, version: +status.version || 1 };
  } catch { /* Helfer läuft nicht */ }
  return { BASE: DIRECT, version: null };
}
// Schlüssel, Token und Abrufstand gehören zum angemeldeten Konto. Meldet sich im selben
// Browser jemand anderes an, sieht er weder Schlüssel noch Token des Vorgängers.
let user = null;
export function setUser(uid) { user = uid || null; }
const KEY = () => 'laufrudel.garmin.' + user;
const TOKEN = () => 'laufrudel.garmin.token.' + user;

// { key, expires (JJJJ-MM-TT, vom Nutzer angegeben), lastSync (JJJJ-MM-TT) }
export const settings = () => user ? JSON.parse(localStorage.getItem(KEY()) || 'null') : null;
export function saveSettings(s) {
  if (!user) throw Error('Bitte zuerst anmelden.');
  if (s) localStorage.setItem(KEY(), JSON.stringify(s)); else localStorage.removeItem(KEY());
  localStorage.removeItem(TOKEN());
}

// Übernimmt den im Probemodus hinterlegten Schlüssel ins angemeldete Konto (nur auf Knopfdruck)
export function adoptTrialKey() {
  const trial = localStorage.getItem('laufrudel.garmin.lokal');
  if (!user || user === 'lokal' || !trial) return;
  if (!settings()) saveSettings(JSON.parse(trial));
  localStorage.removeItem('laufrudel.garmin.lokal');
  localStorage.removeItem('laufrudel.garmin.token.lokal');
}

// Tage bis zum Ablauf des Schlüssels (null, wenn kein Datum hinterlegt)
export function daysLeft(s = settings(), now = today()) {
  if (!s?.expires) return null;
  return Math.round((new Date(s.expires + 'T12:00:00') - new Date(now + 'T12:00:00')) / 864e5);
}

function jwtExpiry(token) {
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000; } catch { return Date.now() + 3600e3; }
}

async function call(url, options) {
  let res;
  try { res = await fetch(url, options); }
  catch {
    throw Error(url.startsWith(HELPER)
      ? 'Der Garmin-Helfer antwortet nicht mehr. Läuft das Fenster mit garmin-helfer.py noch?'
      : 'Garmin lässt Abrufe direkt aus dem Browser nicht zu. Bitte den Garmin-Helfer auf deinem Rechner starten (Anleitung unter Konto) oder den Datei-Import nutzen.');
  }
  if (res.status === 401 || res.status === 403) throw Error('Garmin lehnt den Schlüssel ab. Ist er abgelaufen oder gelöscht? Bitte in Garmin Connect einen neuen anlegen.');
  if (res.status === 429) throw Object.assign(Error('Garmin bremst gerade zu viele Abrufe. Bitte später noch einmal versuchen.'), { status: 429 });
  if (!res.ok) throw Object.assign(Error(`Garmin antwortet mit Fehler ${res.status}.`), { status: res.status });
  return res;
}

async function token(BASE, key) {
  const cached = JSON.parse(localStorage.getItem(TOKEN()) || 'null');
  if (cached?.token && cached.exp - Date.now() > 10 * 60e3) return cached.token;
  const res = await call(BASE + '/personalapitoken-service/personal-api/personal-api-key/token', {
    method: 'POST', headers: { Authorization: 'ApiKey ' + key }
  });
  const t = (await res.text()).trim();
  localStorage.setItem(TOKEN(), JSON.stringify({ token: t, exp: jwtExpiry(t) }));
  return t;
}

// Holt alle Läufe im Zeitraum, seitenweise zu je 100.
export async function fetchRuns(from, to) {
  const s = settings();
  if (!s?.key) throw Error('Bitte zuerst unter Konto deinen Garmin-Schlüssel hinterlegen.');
  const { BASE } = await connection();
  const t = await token(BASE, s.key);
  const runs = [];
  for (let start = 0; start < 5000; start += 100) {
    const q = new URLSearchParams({ start, limit: 100, startDate: from, endDate: to, activityType: 'running' });
    const res = await call(`${BASE}/activitylist-service/activities/search/activities?${q}`, {
      headers: { Authorization: 'Bearer ' + t, Accept: 'application/json' }
    });
    const page = await res.json();
    if (!Array.isArray(page) || !page.length) break;
    runs.push(...page.map(runFromGarmin).filter(Boolean));
    if (page.length < 100) break;
  }
  return runs;
}

// Läuft auf dem Rechner noch ein Helfer, der keine Aufzeichnungen weiterreicht?
export async function helperOutdated() {
  const { version } = await connection();
  return version != null && version < TRACK_HELPER;
}

// Lädt Strecken einzelner Aktivitäten nach. Gibt eine Funktion (Garmin-Kennung → Strecke) zurück
// oder null, wenn auf dem Rechner noch ein alter Helfer läuft.
export async function trackLoader() {
  const { BASE, version } = await connection();
  if (version != null && version < TRACK_HELPER) return null;
  const t = await token(BASE, settings().key);
  return async hash => {
    const res = await call(`${BASE}/download-service/files/activity/${hash.replace('garmin:', '')}`, { headers: { Authorization: 'Bearer ' + t } });
    return trackFromZip(await res.arrayBuffer());
  };
}

// Erst aufrufen, wenn die abgerufenen Läufe gespeichert (oder schon vorhanden) sind.
export function markSynced(day) {
  const s = settings(); if (!s) return;
  if (!s.lastSync || day > s.lastSync) localStorage.setItem(KEY(), JSON.stringify({ ...s, lastSync: day }));
}

// Standardzeitraum: ab dem letzten Abruf (1 Tag Überlappung), sonst die letzten 30 Tage
export function defaultRange(s = settings(), now = today()) {
  return { from: s?.lastSync ? add(s.lastSync, -1) : add(now, -30), to: now };
}
