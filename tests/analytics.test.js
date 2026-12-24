import test from 'node:test';
import assert from 'node:assert/strict';
import { weeklyVolume, monthlyVolume, paceTrend, paceClock, bestTimes, bestPaces, peaks } from '../src/model.js';

const run = (date, km, duration, extra = {}) => ({ date, km, duration, ...extra });

test('Wochenumfang ist lückenlos und geht über den Jahreswechsel', () => {
  const w = weeklyVolume([run('2026-12-28', 5, 1500), run('2027-01-03', 7.1), run('2027-01-04', 3, 900), run('2026-12-13', 99)], 4, '2027-01-06');
  assert.deepEqual(w.map(x => x.key), ['2026-12-14', '2026-12-21', '2026-12-28', '2027-01-04']);
  assert.deepEqual(w.map(x => x.km), [0, 0, 12.1, 3]);
  assert.deepEqual([w[2].runs, w[2].duration], [2, 1500]);
});

test('Wochen bleiben über die Zeitumstellung Montage', () => {
  assert.deepEqual(weeklyVolume([], 3, '2027-04-01').map(x => x.key), ['2027-03-15', '2027-03-22', '2027-03-29']);
});

test('Monatsumfang ist lückenlos und trennt Jahre', () => {
  const m = monthlyVolume([run('2026-11-30', 10), run('2027-01-01', 5), run('2027-01-31', 6), run('2026-01-15', 50)], 3, '2027-01-31');
  assert.deepEqual(m.map(x => [x.key, x.km, x.runs]), [['2026-11', 10, 1], ['2026-12', 0, 0], ['2027-01', 11, 2]]);
});

test('Pace-Trend gewichtet nach Strecke und nutzt Läufe vor dem Zeitraum', () => {
  const t = paceTrend([
    run('2027-02-10', 5, 1500),               // 5:00
    run('2027-01-20', 15, 5400),              // 6:00, vor dem Zeitraum, aber im 28-Tage-Fenster
    run('2027-01-13', 10, 9000),              // 28 Tage vorher: nicht mehr im Fenster
    run('2027-02-11', 5),                     // ohne Zeit
    run('2027-03-01', 5, 1500)                // nach dem Zeitraum
  ], '2027-02-01', '2027-02-28');
  assert.equal(t.length, 1);
  assert.equal(t[0].pace, 300);
  assert.equal(t[0].avg, 6900 / 20);
  assert.equal(paceClock(359.6), '6:00');
});

test('Bestzeiten nur bei passender Distanz, verglichen nach Pace', () => {
  const runs = [run('2027-01-01', 10, 3000), run('2027-01-02', 10.3, 3050), run('2027-01-03', 9.9, 2000), run('2027-01-04', 10.6, 2000), run('2027-01-05', 21.05, 6600), run('2027-01-06', 5)];
  const best = Object.fromEntries(bestTimes(runs).map(b => [b.label, b.run?.date ?? null]));
  assert.deepEqual(best, { '5 km': null, '10 km': '2027-01-02', Halbmarathon: '2027-01-05', Marathon: null });
});

test('Schnellste Pace je Bereich: knapp gemessener HM zählt als HM', () => {
  const p = bestPaces([run('2027-01-01', 21.05, 6600), run('2027-01-02', 12, 3600), run('2027-01-03', 4, 1400), run('2027-01-04', 3, 900)]);
  assert.deepEqual(p.map(x => [x.label, x.run.date]), [['unter 5 km', '2027-01-04'], ['10 km bis Halbmarathon', '2027-01-02'], ['Halbmarathon bis Marathon', '2027-01-01']]);
});

test('Rekorde: längster Lauf, stärkste Woche, stärkster Monat', () => {
  const p = peaks([run('2027-01-30', 12), run('2027-02-02', 9), run('2027-02-04', 8), run('2027-01-05', 6)]);
  assert.equal(p.longest.km, 12);
  assert.deepEqual([p.week.key, p.week.km], ['2027-02-01', 17]);
  assert.deepEqual([p.month.key, p.month.km], ['2027-01', 18]);
  assert.deepEqual(peaks([]), { longest: null, week: null, month: null });
});
