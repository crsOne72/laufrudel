import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runFromText, dateInText, garminLink, otherSport } from '../src/importer.js';
import { typedDuration, typedSeconds, likelyTwin, knownRun, authMessage } from '../src/model.js';

const now = '2026-12-25';
const shots = JSON.parse(readFileSync(new URL('./screenshots.json', import.meta.url)));
const read = name => { const { km, duration, date, checked } = runFromText(shots[name], { now, height: 2280 }); return [km, duration, date, checked]; };

test('Screenshots: Beschriftung unter, über und neben dem Wert', () => {
  assert.deepEqual(read('dark'), [5.02, 1691, '2026-12-25', true]);
  assert.deepEqual(read('light'), [10.48, 3574, '2026-12-24', true]);
  assert.deepEqual(read('col'), [21.12, 6750, '2026-12-20', true]);
  assert.deepEqual(read('list'), [7.31, 2527, '2026-12-23', true]);
  assert.deepEqual(read('photo'), [8.03, 2907, null, true]);
});

test('Geteilter Text', () => {
  const parse = t => { const r = runFromText(t, { now }); return [r.km, r.duration]; };
  assert.deepEqual(parse('Ich bin heute 5,02 km in 28:11 gelaufen!'), [5.02, 1691]);
  assert.deepEqual(parse('Ich bin heute 3 km in 18:00 gelaufen!'), [3, 1080]);
  assert.deepEqual(parse('Gestern: 4 km, Zeit 22:10'), [4, 1330]);
  assert.deepEqual(parse('25. Dezember 2026 · 17:08\n5 km'), [5, null]);
  assert.deepEqual(parse('17:08, Fr. 25. Dez.\n5 km'), [5, null]);
  assert.deepEqual(parse('Distanz: 10,5 km\nZeit: 1:02:03\nPace: 5:55 /km'), [10.5, 3723]);
  assert.deepEqual(parse('Lauf um 18:30 Uhr\n6 km, 45 min'), [6, 2700]);
  assert.deepEqual(parse('Dauer 1 Std. 5 Min.\n12 km'), [12, 3900]);
  assert.deepEqual(parse('3.11 mi in 25:10'), [5.01, 1510]);
  assert.deepEqual(parse('Schau dir meinen Lauf an: https://example.com/a/123'), [null, null]);
  assert.deepEqual(parse(''), [null, null]);
});

test('Lesefehler: fehlendes Komma, Pace als km gelesen, unmögliche Kombination', () => {
  const parse = t => { const r = runFromText(t, { now }); return [r.km, r.duration]; };
  assert.deepEqual(parse('502 km\nZeit 28:11\nPace 5:37 /km'), [5.02, 1691]);
  assert.deepEqual(parse('8,03 km\nTempo 6:02 km\nZeit 48:27'), [8.03, 2907]);
  assert.deepEqual(parse('42 km\nZeit 3:10'), [42, 11400]); // h:mm
  assert.deepEqual(parse('20 km\nZeit 12:00'), [20, null]);
});

test('Gesamtzeit und Zwischenzeiten verdrängen die Laufzeit nicht', () => {
  const r = runFromText('Distanz 10,00 km\nBewegungszeit 55:00\nVerstrichene Zeit 1:01:30\n1 km 5:20\n2 km 5:40', { now });
  assert.deepEqual([r.km, r.duration], [10, 3300]);
});

test('Datum: Schreibweisen, fehlendes Jahr, nie in der Zukunft', () => {
  assert.equal(dateInText('Freitag, 25. Dezember 2026 · 17:08', now), '2026-12-25');
  assert.equal(dateInText('Mi., 23. Dez.', now), '2026-12-23');
  assert.equal(dateInText('28. Dez. um 8:00', now), '2025-12-28');
  assert.equal(dateInText('03.12.26', now), '2026-12-03');
  assert.equal(dateInText('3. März 2026', now), '2026-03-03');
  assert.equal(dateInText('Dec 20, 2026', now), '2026-12-20');
  assert.equal(dateInText('May 3', now), '2026-05-03');
  assert.equal(dateInText('12/24/2026', now), '2026-12-24');
  assert.equal(dateInText('Gestern um 18:00', now), '2026-12-24');
  assert.equal(dateInText('1.1.2030', now), null);
  assert.equal(dateInText('21 Marathon', now), null);
  assert.equal(dateInText('5.02 km', now), null);
  assert.equal(dateInText('31.02.2026', now), null);
});

test('Dauer ohne Doppelpunkt eintippen', () => {
  assert.deepEqual(['5', '52', '523', '5230', '15230', '52:30', '1:52:30', ''].map(typedDuration), ['5', '52', '5:23', '52:30', '1:52:30', '52:30', '1:52:30', '']);
  assert.equal(typedSeconds('45'), 2700);
  assert.equal(typedSeconds('5230'), 3150);
  assert.equal(typedSeconds('1:52:30'), 6750);
  assert.equal(typedSeconds('100:00'), 6000);
  assert.equal(typedSeconds('120:30'), 7230);
  assert.equal(typedSeconds(''), null);
  assert.throws(() => typedSeconds('5290'), /Dauer/);
});

test('Wahrscheinlich doppelter Lauf', () => {
  const mine = [{ id: 'a', date: now, km: 10.02, hash: 'x' }];
  assert.equal(likelyTwin({ date: now, km: 10 }, mine)?.id, 'a');
  assert.equal(likelyTwin({ date: now, km: 5 }, mine), undefined);
  assert.equal(likelyTwin({ date: '2026-12-01', km: 5, hash: 'x' }, mine)?.id, 'a');
  assert.equal(likelyTwin({ date: '2026-12-24', km: 10.02 }, mine), undefined);
});

test('Anmeldefehler auf Deutsch', () => {
  assert.match(authMessage('auth/invalid-credential'), /E-Mail oder Passwort/);
  assert.equal(authMessage('auth/etwas-neues'), undefined);
});

test('Garmin Connect: Uhrzeit hinter @, verlesene Einheit, geteilter Link ohne Werte', () => {
  const at = (text, x0, y0, x1, y1) => ({ text, x0, y0, x1, y1 });
  const lines = [at('07:10', 123, 76, 312, 118), at('3 14. Nov. @ 18:00', 53, 494, 392, 533), at('6,20 «m', 51, 826, 334, 912), at('Distanz', 51, 930, 178, 959),
    at('151 bpm', 51, 1047, 320, 1102), at('Herzfrequenz', 50, 1118, 327, 1153), at('38:26', 50, 1233, 214, 1281), at('Gesamtzeit', 50, 1303, 246, 1332), at('510', 619, 1233, 730, 1281), at('Gesamtkalorien', 618, 1303, 890, 1332)];
  const { km, duration, date } = runFromText(lines, { now, height: 2576 });
  assert.deepEqual([km, duration, date], [6.2, 2306, '2026-11-14']);
  const shared = 'Hier ist meine laufen-Aktivität bei Garmin Connect. #beatyesterday https://connect.garmin.com/modern/activity/12345678901';
  assert.equal(runFromText(shared, { now }).km, null);
  assert.equal(garminLink(shared), 'garmin:12345678901');
  assert.equal(garminLink('https://example.com/activity/12345678901'), null);
});

test('Lauf vom Screenshot wird beim späteren Garmin-Abruf erkannt', () => {
  const mine = [{ id: 'a', date: now, km: 6.2 }, { id: 'b', date: now, km: 3, start: '2026-12-25T08:00:00Z' }];
  assert.equal(knownRun({ date: now, km: 6.204, start: '2026-12-25T17:00:00Z', hash: 'garmin:1' }, mine)?.id, 'a');
  assert.equal(knownRun({ date: now, km: 3, start: '2026-12-25T17:00:00Z' }, mine), undefined);
});

test('Radfahrt fällt auf: am Namen der Sportart oder am Höchsttempo', () => {
  const check = t => { const r = runFromText(t, { now }); return [r.km, r.duration, r.sport, r.speed]; };
  // „RUNNING“ ist hier nur der Name der App
  assert.deepEqual(check('RUNNING\nRADFAHREN\n12,40 KM 00:51:10 14,5 KM/H\nDISTANZ DAUER'), [12.4, 3070, 'Radfahren', null]);
  assert.deepEqual(check('DISTANZ (KM) 12,40\nDAUER 00:51:10\nPACE 04:08 min/km\nMAX. GESCHW. 33,1 km/h'), [12.4, 3070, null, 33.1]);
  assert.deepEqual(check('Lauf am Morgen\n10 km in 55:00\nMax. 16,4 km/h'), [10, 3300, null, null]);
  assert.equal(otherSport('Gehen/Laufen'), null);
  assert.equal(otherSport('Gehzeit'), null);
  assert.equal(otherSport('cycling'), 'Cycling');
  assert.equal(otherSport('running'), null);
});
