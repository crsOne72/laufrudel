import test from 'node:test';
import assert from 'node:assert/strict';
import { runFromGarmin } from '../src/importer.js';

// Minimaler localStorage für Node
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const garmin = await import('../src/garmin.js');
garmin.setUser('anna');

const activity = {
  activityId: 987654321, activityName: 'Köln Lauf', activityType: { typeKey: 'running' },
  startTimeLocal: '2027-01-01 00:30:00', startTimeGMT: '2026-12-31 23:30:00',
  distance: 21123.4, duration: 7120.5, averageHR: 151.8, elevationGain: 84
};

test('Garmin-Aktivität wird zum Lauf mit lokalem Datum', () => {
  const r = runFromGarmin(activity);
  assert.deepEqual(r, { date: '2027-01-01', start: '2026-12-31T23:30:00.000Z', km: 21.123, duration: 7120.5, hr: 151.8, up: 84, note: 'Köln Lauf', hash: 'garmin:987654321', source: 'Garmin' });
  assert.equal(runFromGarmin({ ...activity, activityType: { typeKey: 'cycling' } }), null);
  assert.equal(runFromGarmin({ ...activity, distance: 0 }), null);
  assert.equal(runFromGarmin({ ...activity, activityType: { typeKey: 'trail_running' } }).source, 'Garmin');
});

test('Ablauf-Erinnerung und Standardzeitraum', () => {
  assert.equal(garmin.daysLeft({ expires: '2027-01-10' }, '2027-01-01'), 9);
  assert.equal(garmin.daysLeft({ expires: '2026-12-31' }, '2027-01-01'), -1);
  assert.equal(garmin.daysLeft({ key: 'x' }, '2027-01-01'), null);
  assert.deepEqual(garmin.defaultRange(null, '2027-01-31'), { from: '2027-01-01', to: '2027-01-31' });
  assert.deepEqual(garmin.defaultRange({ lastSync: '2027-01-20' }, '2027-01-31'), { from: '2027-01-19', to: '2027-01-31' });
});

test('Abruf: Token holen, seitenweise laden, Fehler verständlich melden', async () => {
  const calls = [];
  const exp = Math.floor(Date.now() / 1000) + 86400;
  const jwt = 'x.' + Buffer.from(JSON.stringify({ exp })).toString('base64url') + '.y';
  const page = n => Array.from({ length: n }, (_, i) => ({ ...activity, activityId: calls.length * 1000 + i }));
  globalThis.fetch = async (url, opt) => {
    if (url.endsWith('/status')) throw new TypeError('Helfer läuft nicht');
    calls.push([url, opt.headers.Authorization]);
    if (url.includes('/token')) return new Response(jwt + '\n');
    const start = +new URL(url).searchParams.get('start');
    return Response.json(start === 0 ? page(100) : page(3));
  };
  garmin.saveSettings({ key: 'geheim', expires: '2027-06-01' });
  const runs = await garmin.fetchRuns('2027-01-01', '2027-01-31');
  assert.equal(runs.length, 103);
  assert.equal(calls[0][1], 'ApiKey geheim');
  assert.equal(calls[1][1], 'Bearer ' + jwt);
  assert.match(calls[1][0], /startDate=2027-01-01&endDate=2027-01-31&activityType=running/);
  // Abrufstand wird erst nach dem Speichern weitergesetzt
  assert.equal(garmin.settings().lastSync, undefined);
  garmin.markSynced('2027-01-31');
  assert.equal(garmin.settings().lastSync, '2027-01-31');
  garmin.markSynced('2027-01-10');
  assert.equal(garmin.settings().lastSync, '2027-01-31');
  // Token wird wiederverwendet
  calls.length = 0;
  await garmin.fetchRuns('2027-02-01', '2027-02-02');
  assert.ok(!calls.some(([u]) => u.includes('/token')));

  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  garmin.saveSettings({ key: 'neu' });
  await assert.rejects(garmin.fetchRuns('2027-01-01', '2027-01-02'), /Garmin-Helfer auf deinem Rechner starten/);
  globalThis.fetch = async url => url.endsWith('/status') ? Response.json({}) : new Response('', { status: 401 });
  await assert.rejects(garmin.fetchRuns('2027-01-01', '2027-01-02'), /abgelaufen/);
});

test('Schlüssel und Token gehören zum angemeldeten Konto', () => {
  garmin.setUser('anna');
  garmin.saveSettings({ key: 'annas-schluessel' });
  garmin.setUser('ben');
  assert.equal(garmin.settings(), null);
  assert.ok(![...mem.keys()].some(k => k.endsWith('.ben')));
  garmin.setUser(null);
  assert.equal(garmin.settings(), null);
  assert.throws(() => garmin.saveSettings({ key: 'x' }));
  garmin.setUser('anna');
  assert.equal(garmin.settings().key, 'annas-schluessel');
});

test('Läuft der Garmin-Helfer, gehen alle Abrufe über 127.0.0.1', async () => {
  garmin.setUser('anna');
  garmin.saveSettings({ key: 'k' });
  const urls = [];
  globalThis.fetch = async url => {
    urls.push(url);
    if (url.endsWith('/status')) return Response.json({ helfer: 'laufrudel', version: '1' });
    if (url.includes('/token')) return new Response('a.' + Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + 9999 })).toString('base64url') + '.b');
    return Response.json([activity]);
  };
  const runs = await garmin.fetchRuns('2027-01-01', '2027-01-02');
  assert.equal(runs.length, 1);
  assert.ok(urls.slice(1).every(u => u.startsWith(garmin.HELPER + '/')));
  globalThis.fetch = async url => { if (url.endsWith('/status')) return Response.json({ helfer: 'laufrudel' }); throw new TypeError('weg'); };
  await assert.rejects(garmin.fetchRuns('2027-01-03', '2027-01-04'), /Helfer antwortet nicht/);
});

test('Strecken: alter Helfer wird erkannt, neuer lädt die Aufzeichnung', async () => {
  garmin.setUser('anna');
  garmin.saveSettings({ key: 'k' });
  let version = '1'; const urls = [];
  globalThis.fetch = async url => {
    urls.push(url);
    if (url.endsWith('/status')) return Response.json({ helfer: 'laufrudel', version });
    if (url.includes('/token')) return new Response('t');
    return new Response('', { status: 429 });
  };
  assert.equal(await garmin.trackLoader(), null);
  version = '2';
  const load = await garmin.trackLoader();
  await assert.rejects(load('garmin:987'), e => e.status === 429);
  assert.equal(urls.at(-1), garmin.HELPER + '/download-service/files/activity/987');
});

test('Laufband ohne GPS wird markiert', () => {
  assert.equal(runFromGarmin({ ...activity, hasPolyline: false }).gps, false);
  assert.ok(!('gps' in runFromGarmin({ ...activity, hasPolyline: true })));
});
