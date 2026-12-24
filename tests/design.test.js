import test from 'node:test';
import assert from 'node:assert/strict';
import { shortClock, weekRange, runTitle, initials, weekSummary, challengePhase } from '../src/model.js';

const run = (date, km, duration, extra = {}) => ({ owner: 'a', date, km, duration, ...extra });

test('Kurze Dauer ohne führende Null, lange unverändert', () => {
  assert.equal(shortClock(3274), '54:34');
  assert.equal(shortClock(5482), '1:31:22');
  assert.equal(shortClock(36000), '10:00:00');
  assert.equal(shortClock(null), '—');
});

test('Wochenzeitraum innerhalb und über Monats- und Jahresgrenzen', () => {
  assert.match(weekRange('2027-05-17'), /^17\. – 23\. Mai 2027$/);
  assert.match(weekRange('2027-03-29'), /^29\. März – 4\. Apr\.? 2027$/);
  assert.match(weekRange('2026-12-28'), /^28\. Dez\.? 2026 – 3\. Jan\.? 2027$/);
});

test('Lauftitel aus Distanz, Startzeit oder Wochentag', () => {
  assert.equal(runTitle(run('2027-05-16', 21.1)), 'Halbmarathon');
  assert.equal(runTitle(run('2027-05-16', 42.3)), 'Marathon');
  assert.equal(runTitle(run('2027-05-16', 25)), 'Sonntagslauf');
  // Startzeit ohne Zeitzone, damit der Test überall dieselbe Ortszeit sieht
  assert.equal(runTitle(run('2027-05-18', 6, 1860, { start: '2027-05-18T07:04:00' })), 'Morgenlauf');
  assert.equal(runTitle(run('2027-05-18', 6, 1860, { start: '2027-05-18T18:30:00' })), 'Abendlauf');
  assert.equal(runTitle(run('2027-05-18', 6, 1860, { start: '2027-05-18T23:10:00' })), 'Nachtlauf');
  // korrigiertes Datum: alte Startzeit zählt nicht mehr
  assert.equal(runTitle(run('2027-05-19', 6, 1860, { start: '2027-05-18T07:04:00' })), 'Mittwochslauf');
});

test('Kürzel für das Namensschild', () => {
  assert.equal(initials('Lena'), 'L');
  assert.equal(initials(' max von muster '), 'MM');
  assert.equal(initials('Ömer'), 'Ö');
  assert.equal(initials(undefined), '?');
});

test('Wochensumme: Pace nur aus Läufen mit Zeit, Schnitt aus den vier Wochen davor', () => {
  const w = weekSummary([
    run('2027-05-17', 10, 3000), run('2027-05-20', 5), // ohne Dauer
    run('2027-05-16', 20, 6600), run('2027-04-19', 20, 6600), run('2027-04-18', 99, 9999)
  ], '2027-05-20');
  assert.deepEqual([w.key, w.km, w.runs, w.duration, w.pace, w.avg], ['2027-05-17', 15, 2, 3000, 300, 10]);
  assert.equal(weekSummary([], '2027-05-20').pace, null);
});

test('Phase einer Challenge an den Rändern', () => {
  const c = { from: '2027-01-01', to: '2027-12-31' };
  assert.deepEqual(challengePhase(c, '2026-12-24'), { phase: 'soon', days: 8 });
  assert.deepEqual(challengePhase(c, '2027-01-01'), { phase: 'running', days: 364 });
  assert.deepEqual(challengePhase(c, '2027-12-31'), { phase: 'running', days: 0 });
  assert.deepEqual(challengePhase(c, '2028-01-01'), { phase: 'over', days: 0 });
});
