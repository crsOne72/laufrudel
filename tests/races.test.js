import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRace, parseDistances, raceLabel, nextRace, raceCountdown, goalFor, raceResults, raceCalendar, HM_KM } from '../src/model.js';

const base = { id: 'r1', owner: 'a', title: 'Stadtlauf', date: '2027-05-09', distances: [10, HM_KM], created: '2026-12-25T10:00:00.000Z', updated: '2026-12-25T10:01:00.000Z' };
const race = (change = {}) => cleanRace({ ...base, ...change });

test('Rennen prüfen und bereinigen', () => {
  const r = race({ title: '  Stadtlauf ', distances: ['21.0975', 5, 5], url: 'www.stadtlauf.de/start', time: '', place: ' ' });
  assert.deepEqual([r.title, r.distances, r.url, r.entries], ['Stadtlauf', [5, HM_KM], 'https://www.stadtlauf.de/start', {}]);
  assert.ok(!('time' in r) && !('place' in r));
  const bad = (change, text) => assert.throws(() => race(change), text);
  bad({ title: ' ' }, /Namen/);
  bad({ date: '2027-02-30' }, /Datum/);
  bad({ time: '24:00' }, /Startzeit/);
  bad({ distances: [] }, /mindestens eine/);
  bad({ distances: [NaN] }, /zwischen 0 und 500/);
  bad({ distances: [1, 2, 3, 4, 5, 6, 7, 8, 9] }, /höchstens 8/);
  for (const url of ['javascript:alert(1)', 'javascript://x.de/%0aalert(1)', 'ftp://x.de', 'kein link']) bad({ url }, /Link/);
});

test('Eine Distanz, für die schon jemand eingetragen ist, lässt sich nicht streichen', () => {
  assert.throws(() => race({ entries: { b: HM_KM }, distances: [10] }), /Halbmarathon/);
  assert.deepEqual(race({ entries: { b: 10 }, distances: [10] }).entries, { b: 10 });
});

test('Freie Distanzen lesen und benennen', () => {
  assert.deepEqual(parseDistances('7,5'), [7.5]);
  assert.deepEqual(parseDistances('7,5, 15 km; 6.4 und 30km'), [7.5, 15, 6.4, 30]);
  assert.deepEqual(parseDistances(''), []);
  assert.ok(Number.isNaN(parseDistances('viel')[0]));
  assert.deepEqual([5, HM_KM, 42.195, 7.5].map(raceLabel), ['5 km', 'Halbmarathon', 'Marathon', '7,5 km']);
});

test('Nächstes Rennen: eigenes vor fremdem, vergangene nie', () => {
  const list = [race({ id: 'alt', date: '2027-01-01', entries: { a: 10 } }), race({ id: 'fremd', date: '2027-02-01' }), race({ id: 'mein', date: '2027-03-01', entries: { a: 10 } })];
  assert.equal(nextRace(list, 'a', '2027-01-02').id, 'mein');
  assert.equal(nextRace(list, 'b', '2027-01-02').id, 'fremd');
  assert.equal(nextRace(list, 'a', '2027-04-01'), null);
});

test('Countdown und Planziel', () => {
  assert.deepEqual(['2027-05-08', '2027-05-09', '2027-05-10', '2027-05-12'].map(d => raceCountdown(d, '2027-05-09')), ['Vorbei', 'Heute', 'Morgen', 'Noch 3 Tage']);
  assert.deepEqual([5, 10, 21.1, 42.195, 15].map(goalFor), ['k5', 'k10', 'hm', 'm', null]);
});

test('Ergebnisse kommen aus passenden Läufen am Renntag', () => {
  const r = race({ entries: { a: 10, b: 10, c: HM_KM, d: 10 } });
  const run = (owner, km, duration, date = r.date) => ({ owner, km, duration, date });
  const res = raceResults(r, [run('a', 10.1, 3100), run('a', 2, 700), run('b', 10, 2900), run('c', 10, 2800), run('d', 10, 2000, '2027-05-08')]);
  assert.deepEqual(res.map(x => [x.uid, x.run?.duration ?? null]), [['c', null], ['b', 2900], ['a', 3100], ['d', null]]);
});

const unfold = ics => ics.replace(/\r\n /g, '').split('\r\n');

test('Kalenderdatei: ganztägig ohne Startzeit, sonst Berliner Zeit', () => {
  const now = new Date('2026-12-25T11:00:00Z');
  const lines = unfold(raceCalendar([race({ date: '2027-12-31' })], 'x', now));
  assert.ok(lines.includes('DTSTART;VALUE=DATE:20271231') && lines.includes('DTEND;VALUE=DATE:20280101'));
  assert.ok(lines.includes('SUMMARY:Stadtlauf (10 km\\, Halbmarathon)') && lines.includes('SEQUENCE:60') && lines.includes('DTSTAMP:20261225T110000Z'));
  assert.ok(!lines.includes('BEGIN:VTIMEZONE'));
  const timed = unfold(raceCalendar([race({ time: '23:15', entries: { a: 10 } })], 'a', now));
  assert.ok(timed.includes('BEGIN:VTIMEZONE') && timed.includes('SUMMARY:Stadtlauf (10 km)'));
  // 70 Minuten, aufgerundet auf 90, über Mitternacht
  assert.ok(timed.includes('DTSTART;TZID=Europe/Berlin:20270509T231500') && timed.includes('DTEND;TZID=Europe/Berlin:20270510T004500'));
});

test('Kalenderdatei: Sonderzeichen maskiert, Zeilen höchstens 75 Bytes', () => {
  const note = 'Startnummern; ab 8 Uhr, Halle\\Süd\nEND:VEVENT ' + 'Größe 🏃 '.repeat(30);
  const ics = raceCalendar([race({ note, place: 'Bochum, Rathaus' })], 'a');
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.ok(!ics.includes('\uFFFD') && !/[^\r]\n/.test(ics));
  const lines = unfold(ics);
  assert.ok(lines.includes('LOCATION:Bochum\\, Rathaus'));
  assert.ok(lines.find(l => l.startsWith('DESCRIPTION:')).startsWith('DESCRIPTION:Startnummern\\; ab 8 Uhr\\, Halle\\\\Süd\\nEND:VEVENT'));
  assert.equal(lines.filter(l => l === 'END:VEVENT').length, 1);
});
