import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanChallenge, cleanPlan, createPlan, planWeeks, planForecast, planForChallenge, countsFor, hmSeries } from '../src/model.js';

const REF = '2027-01-13'; // Mittwoch
const challenge = x => cleanChallenge({ title: 'x', kind: 'distance', target: 60, from: '2027-01-01', to: '2027-01-31', participants: ['a', 'b'], ...x });
const run = (date, km, owner = 'a') => ({ owner, date, km });
const plan = cleanPlan({ goal: 'hm', level: 'mid', from: '2027-01-04', race: '2027-02-14', days: [1, 3, 6], longest: 12, sessions: [
  { date: '2027-01-05', type: 'locker', km: 8 }, { date: '2027-01-10', type: 'lang', km: 12 }, { date: '2027-01-13', type: 'locker', km: 6 },
  { date: '2027-01-17', type: 'lang', km: 14 }, { date: '2027-01-31', type: 'lang', km: 16 }, { date: '2027-02-07', type: 'lang', km: 17 }, { date: '2027-02-14', type: 'rennen', km: 21.098 }] });
const forecast = (c, runs, ref = REF) => planForecast(c, planWeeks(plan, runs.filter(r => r.owner === 'a'), ref), runs, 'a', ref);

test('Voraussage: eigener Stand plus offene Einheiten im Zeitraum', () => {
  // Der 5. ist verpasst und zählt nicht, der 10. ist gelaufen und zählt nur einmal, Februar liegt außerhalb
  const f = forecast(challenge(), [run('2027-01-10', 12.5), run('2027-01-10', 30, 'b')]);
  assert.deepEqual([f.now.value, f.value, f.sessions, f.missing, f.done], [12.5, 48.5, 3, 11.5, false]);
  assert.ok(Math.abs(f.perWeek - 11.5 / (19 / 7)) < 1e-9);
  assert.equal(forecast(challenge({ target: 48 }), [run('2027-01-10', 12.5)]).done, true);
});

test('Voraussage: heute schon gelaufene Einheit zählt nicht doppelt', () => {
  const f = forecast(challenge(), [run('2027-01-13', 6.2)]);
  assert.deepEqual([f.now.value, f.value, f.sessions], [6.2, 36.2, 2]);
});

test('Voraussage mit Mindestdistanz: Läufe und Monate', () => {
  const count = forecast(challenge({ kind: 'count', target: 3, minKm: 14 }), []);
  assert.deepEqual([count.value, count.sessions, count.missing], [2, 2, 1]);
  const months = forecast(challenge({ kind: 'months', target: 2, minKm: 14, to: '2027-02-28' }), []);
  assert.deepEqual([months.value, months.done], [2, true]); // zwei lange Läufe im Januar sind ein Monat
  assert.equal(forecast(hmSeries('a'), []).value, 1); // Zieltag 21,098 km
});

test('countsFor: Grenzen gehören dazu, Mindestdistanz mit Uhrentoleranz', () => {
  const c = challenge({ kind: 'count', target: 2, minKm: 10 });
  assert.deepEqual([['2027-01-01', 9.96], ['2027-01-31', 10], ['2027-02-01', 10], ['2027-01-15', 9.9]].map(([date, km]) => countsFor(c, { date, km })), [true, true, false, false]);
});

test('Vorschlag für einen Plan passt immer in die Grenzen', () => {
  assert.deepEqual(planForChallenge(challenge(), '2026-12-30'), { goal: null, from: '2027-01-01', race: '2027-01-31' });
  assert.equal(planForChallenge(challenge(), REF), null); // keine vier Kalenderwochen mehr
  assert.deepEqual(planForChallenge(hmSeries('a'), '2026-12-30'), { goal: 'hm', from: '2027-01-01', race: '' });
  assert.equal(planForChallenge(challenge({ kind: 'count', target: 5, minKm: 8 }), '2026-12-30').goal, 'k10');
  // Kurze Challenge in der Zukunft: Der Plan beginnt vorher
  assert.equal(planForChallenge(challenge({ from: '2027-03-01', to: '2027-03-07' }), REF).from, '2027-02-08');
  for (const to of ['2027-01-18', '2027-01-20', '2027-01-24', '2027-02-28', '2027-06-20']) for (const from of ['2026-12-01', '2027-01-15']) {
    const p = planForChallenge(challenge({ from, to }), '2026-12-30');
    assert.ok(createPlan({ goal: 'k10', level: 'mid', days: [1, 3, 6], longest: 9, from: p.from, race: p.race }).sessions.length, to);
  }
});
