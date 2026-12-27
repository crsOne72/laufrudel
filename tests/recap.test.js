import test from 'node:test';
import assert from 'node:assert/strict';
import { recapWeek, packWeek, recapChallenges } from '../src/model.js';
import { recapHeight } from '../src/recap.js';

const run = (owner, date, km, duration, extra = {}) => ({ owner, date, km, duration, ...extra });

test('Sonntags die laufende Woche, sonst die letzte', () => {
  assert.equal(recapWeek('2026-12-27'), '2026-12-21'); // Sonntag
  assert.equal(recapWeek('2026-12-28'), '2026-12-21'); // Montag
  assert.equal(recapWeek('2027-01-02'), '2026-12-21'); // Samstag
  assert.equal(recapWeek('2027-01-03'), '2026-12-28'); // Sonntag über den Jahreswechsel
});

test('Woche des Rudels: Summe, Personen und längster Lauf', () => {
  const w = packWeek([
    run('a', '2026-12-21', 10.1, 3000), run('b', '2026-12-27', 21.2, 7200), run('a', '2026-12-23', 5.2), // ohne Dauer
    run('c', '2026-12-20', 42.2, 14000), run('c', '2026-12-28', 30, 9000) // Tage davor und danach
  ], '2026-12-21');
  assert.deepEqual([w.km, w.runs, w.duration, w.runners], [36.5, 3, 10200, 2]);
  assert.equal(w.longest.owner, 'b');
});

test('Gleich lange Läufe: der frühere zählt, auch am selben Tag', () => {
  const early = run('a', '2026-12-22', 12), late = run('b', '2026-12-24', 12);
  assert.equal(packWeek([late, early], '2026-12-21').longest, early);
  assert.equal(packWeek([early, late], '2026-12-21').longest, early);
  const morning = run('a', '2026-12-22', 12, 1, { start: '2026-12-22T07:00:00Z' }), evening = run('b', '2026-12-22', 12, 1, { start: '2026-12-22T18:00:00Z' });
  assert.equal(packWeek([evening, morning], '2026-12-21').longest, morning);
});

test('Woche ohne Läufe', () => {
  const w = packWeek([], '2026-12-21');
  assert.deepEqual([w.km, w.runs, w.runners, w.longest], [0, 0, 0, null]);
});

test('Challenge-Stand am Ende der Woche, nur laufende mit Teilnehmern', () => {
  const c = (title, from, to, participants) => ({ title, kind: 'distance', target: 100, minKm: 0, from, to, participants });
  const list = recapChallenges([
    c('Klein', '2026-12-01', '2026-12-31', ['a']), c('Groß', '2026-12-01', '2027-01-31', ['a', 'b']),
    c('Leer', '2026-12-01', '2026-12-31', []), c('Vorbei', '2026-12-01', '2026-12-20', ['a']), c('Später', '2026-12-28', '2027-01-31', ['a']),
    c('Rand', '2026-12-27', '2027-02-28', ['a'])
  ], [run('a', '2026-12-05', 20), run('b', '2026-12-27', 30), run('a', '2026-12-28', 50)], '2026-12-21');
  assert.deepEqual(list.map(x => x.challenge.title), ['Groß', 'Klein', 'Rand']);
  assert.deepEqual(list[0].standing.map(p => [p.uid, p.value]), [['b', 30], ['a', 20]]); // Lauf vom 28. zählt noch nicht
});

test('Bildhöhe wächst mit den Challenges', () => {
  const rows = n => Array.from({ length: n }, () => ({}));
  assert.ok(recapHeight({ challenges: [] }) < recapHeight({ challenges: [{ rows: rows(3), more: '' }] }));
  assert.ok(recapHeight({ challenges: [{ rows: rows(3), more: 'x' }, { rows: rows(3), more: 'x' }] }) <= 1740);
});
