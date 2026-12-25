import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { makeTrack, decodeTrack, trackPaths, cleanRun, editRun, withoutTrack, trialRest, TRACK_MAX } from '../src/model.js';
import { normalizeFit, unzipActivity } from '../src/importer.js';

const HOME = [51.4818, 7.2162], LON = 111320 * Math.cos(HOME[0] * Math.PI / 180);
// Punkt x m östlich und y m nördlich der Haustür
const at = (x, y) => [HOME[0] + y / 111320, HOME[1] + x / LON];
const fromHome = ([lat, lon], home = HOME) => Math.hypot((lon - home[1]) * LON, (lat - home[0]) * 111320);
const line = (a, b, step = 10) => {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
  return Array.from({ length: n + 1 }, (_, i) => at(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n));
};
const path = (...corners) => corners.slice(1).flatMap((c, i) => line(corners[i], c).slice(i ? 1 : 0));
// Kürzester Abstand der gezeichneten Linie (nicht nur ihrer Eckpunkte) zur Haustür
const nearest = (track, home) => Math.min(...decodeTrack(track).flatMap(p => p.slice(1).flatMap((b, i) => {
  const a = p[i]; return Array.from({ length: 101 }, (_, k) => fromHome([a[0] + (b[0] - a[0]) * k / 100, a[1] + (b[1] - a[1]) * k / 100], home));
})));

test('Start und Ziel bleiben verborgen, egal wo das Haus im Raster liegt', () => {
  for (let dx = 0; dx < 400; dx += 57) for (let dy = 0; dy < 400; dy += 57) {
    const track = makeTrack([path([dx, dy], [2500 + dx, dy], [2500 + dx, 2000 + dy], [dx, 2000 + dy], [dx, dy])]);
    assert.ok(track.length > 0 && track.length <= TRACK_MAX);
    assert.ok(nearest(track, at(dx, dy)) > 300, `nur ${nearest(track, at(dx, dy))} m bei ${dx}/${dy}`);
  }
});

test('Auch ein Zwischenstopp zu Hause und Lücken in der Aufzeichnung verraten nichts', () => {
  const twice = makeTrack([path([0, 0], [3000, 0], [3000, 1500], [0, 0], [-3000, 0], [-3000, 1500], [0, 0])]);
  assert.ok(decodeTrack(twice).length >= 2);
  assert.ok(nearest(twice) > 300);
  // GPS-Aussetzer: gerade Verbindung von West nach Ost führte genau über die Haustür
  const gap = makeTrack([[...path([0, 0], [-2000, 0]), at(2000, 0), ...path([2000, 0], [2000, 3000], [0, 0])]]);
  assert.ok(nearest(gap) > 300);
});

test('Auch grobes Vereinfachen kürzt nicht durch die Sperrzone ab', () => {
  // Start genau in der Mitte seines Rasterfelds, dann ein Kreis knapp außerhalb der Zone und danach
  // so viele Zacken, dass die Toleranz bis über den Kreisradius hinaus steigen muss
  const step = 400 / 111320, lat = (Math.floor(HOME[0] / step) + 0.5) * step, stepLon = step / Math.cos(lat * Math.PI / 180);
  const mid = [lat, (Math.floor(HOME[1] / stepLon) + 0.5) * stepLon];
  const from = (x, y) => [mid[0] + y / 111320, mid[1] + x / (111320 * Math.cos(lat * Math.PI / 180))];
  const ring = Array.from({ length: 361 }, (_, i) => from(610 * Math.cos(i * Math.PI / 180), 610 * Math.sin(i * Math.PI / 180)));
  const zigzag = Array.from({ length: 351 }, (_, i) => from(650 + i * 40, i % 2 ? 650 : 0));
  const track = makeTrack([[mid, ...ring, ...zigzag]]);
  assert.ok(track.length > 0 && track.length <= TRACK_MAX);
  assert.ok(nearest(track, mid) > 590, `nur ${nearest(track, mid)} m`);
});

test('Getrennte Abschnitte werden nicht verbunden, Runden und Pausen schon', () => {
  const pieces = gap => decodeTrack(makeTrack([path([0, 0], [3000, 0]), path([3000 + gap, 0], [6000, 0], [6000, 3000])])).length;
  assert.equal(pieces(10), 1);
  assert.equal(pieces(500), 2);
});

test('Aus vielen Läufen ergibt sich nicht die Haustür als Kreismitte', () => {
  // Schnittkanten verschiedener Richtungen liegen um dieselbe, vom Haus unabhängige Mitte
  const east = d => { const t = makeTrack([path([d, 0], [4000, 0])]); return Math.min(...decodeTrack(t).flat().map(p => p[1])); };
  assert.ok(Math.abs(east(0) - east(20)) * LON < 12);
});

test('Ohne GPS keine Strecke, zu kurze Läufe bewusst leer', () => {
  assert.equal(makeTrack([[]]), null);
  assert.equal(makeTrack([]), null);
  assert.equal(makeTrack([path([0, 0], [400, 0], [0, 0])]), '');
});

test('Lange, kurvige Läufe passen in das Feld', () => {
  const wild = Array.from({ length: 12000 }, (_, i) => at(i * 3.5, 900 * Math.sin(i / 40) + 60 * Math.sin(i / 5)));
  const track = makeTrack([wild]);
  assert.ok(track.length > 100 && track.length <= TRACK_MAX);
});

test('cleanRun prüft die Strecke, Korrekturen behalten sie', () => {
  const track = makeTrack([path([0, 0], [3000, 0], [3000, 2000])]), base = { date: '2027-05-01', km: 5, source: 'GPX' };
  assert.equal(cleanRun({ ...base, track }).track, track);
  assert.equal(cleanRun({ ...base, track: '' }).track, '');
  for (const bad of ['<svg>', 'x'.repeat(TRACK_MAX + 1), 42, '?', null]) assert.ok(!('track' in cleanRun({ ...base, track: bad })), String(bad).slice(0, 9));
  assert.equal(editRun({ ...base, track }, { km: 6 }).track, track);
  assert.equal(editRun({ ...base, track: '' }, { km: 6 }).track, '');
});

test('Zeichnung füllt die Fläche, Norden ist oben', () => {
  const [d] = trackPaths(makeTrack([path([0, 0], [0, 4000], [2000, 4000])]), 250, 150, 16);
  const points = d.slice(1).split('L').map(p => p.split(' ').map(Number));
  assert.ok(points.every(([x, y]) => x >= 15.9 && x <= 234.1 && y >= 15.9 && y <= 134.1));
  assert.ok(points[0][1] > points.at(-1)[1]);
  assert.deepEqual(trackPaths('', 250, 150, 16), []);
  assert.deepEqual(trackPaths(undefined, 250, 150, 16), []);
});

test('FIT-Koordinaten (Halbkreise) werden umgerechnet, Lücken übersprungen', () => {
  const semi = v => Math.round(v * 2 ** 31 / 180);
  const recordMesgs = path([0, 0], [3000, 0], [3000, 2000]).map(([lat, lon]) => ({ positionLat: semi(lat), positionLong: semi(lon) }));
  recordMesgs.splice(5, 0, { heartRate: 120 });
  const run = normalizeFit({ sessionMesgs: [{ sport: 'running', totalDistance: 5000 }], recordMesgs });
  assert.ok(Math.abs(decodeTrack(run.track).at(-1).at(-1)[0] - HOME[0]) < 0.02);
  assert.equal(normalizeFit({ sessionMesgs: [{ sport: 'running', totalDistance: 5000 }] }).track, null);
});

// Kleines ZIP mit einer Datei, wie Garmin es liefert
function zip(name, data, method = 8) {
  const body = method ? deflateRawSync(data) : Buffer.from(data), n = Buffer.from(name);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(method, 8); local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(method, 10); central.writeUInt32LE(body.length, 20); central.writeUInt16LE(n.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + n.length + body.length, 16);
  const all = Buffer.concat([local, n, body, central, n, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}

test('ZIP von Garmin auspacken', async () => {
  for (const method of [0, 8]) {
    const file = await unzipActivity(zip('123_ACTIVITY.fit', 'Hallo Rudel', method));
    assert.equal(file.name, '123_activity.fit');
    assert.equal(new TextDecoder().decode(file.buf), 'Hallo Rudel');
  }
  await assert.rejects(unzipActivity(zip('bild.png', 'x')), /keine lesbare/);
  await assert.rejects(unzipActivity(new ArrayBuffer(5)), /keine lesbare/);
});

test('Fehlende Strecken: nur Garmin-Läufe ohne Feld, nicht die bewusst leeren', () => {
  const runs = [{ source: 'Garmin' }, { source: 'Garmin', track: '' }, { source: 'Garmin', track: 'abc' }, { source: 'manuell' }];
  assert.deepEqual(withoutTrack(runs), [runs[0]]);
});

test('Umzug aus dem Probemodus überspringt, was schon im Konto liegt', () => {
  const run = (id, date, km, extra) => ({ id, date, km, ...extra });
  const trial = {
    runs: [run('a', '2027-01-01', 10, { hash: 'garmin:1' }), run('b', '2027-01-02', 5), run('c', '2027-01-03', 7), run('d', '2027-01-04', 8, { start: '2027-01-04T07:00:00Z' })],
    challenges: [{ title: 'X', from: '2027-01-01' }, { title: 'Y', from: '2027-01-01' }],
    races: [{ title: 'Lauf', date: '2027-05-01' }], plan: { goal: 'hm' }
  };
  const account = { runs: [run('z', '2027-01-01', 10.1, { hash: 'garmin:1' }), run('b', '2027-01-09', 5), run('y', '2027-01-04', 8, { start: '2027-01-04T18:00:00Z' })], challenges: [{ title: 'X', from: '2027-01-01' }], races: [], plan: null };
  const rest = trialRest(trial, account);
  assert.deepEqual(rest.runs.map(r => r.id), ['c', 'd']);
  assert.deepEqual([rest.challenges.length, rest.races.length, rest.plan.goal], [1, 1, 'hm']);
  // Beim ersten Versuch ohne Strecke gespeichert: Sie bleibt nachzuholen, eine bewusst entfernte nicht
  const own = { ...trial, runs: [run('b', '2027-01-02', 5, { track: 'abc' })] };
  const left = track => trialRest(own, { ...account, runs: [run('b', '2027-01-02', 5, { track })] });
  assert.deepEqual([left(undefined).runs.length, left(undefined).tracks[0].track, left('').tracks.length, left('xyz').tracks.length], [0, 'abc', 0, 0]);
  assert.equal(trialRest(trial, { ...account, plan: { goal: 'm' } }).plan, null);
});
