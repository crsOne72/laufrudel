import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanChallenge, cleanPlan, createPlan, planWeeks, planForecast, planForChallenge, countsFor, hmSeries, createMonthlyPlan, firstGoal, planSummary, editSession, LEVELS, add, monday } from '../src/model.js';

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
  assert.deepEqual(planForChallenge(hmSeries('a'), '2026-12-30'), { goal: 'hm', from: '2026-12-30', race: '2027-12-31', monthly: true });
  assert.equal(planForChallenge(challenge({ to: '2027-12-31' }), '2026-12-30').race, ''); // andere Arten wählen den Zieltag selbst
  assert.equal(planForChallenge(challenge({ kind: 'count', target: 5, minKm: 8 }), '2026-12-30').goal, 'k10');
  // Kurze Challenge in der Zukunft: Der Plan beginnt vorher
  assert.equal(planForChallenge(challenge({ from: '2027-03-01', to: '2027-03-07' }), REF).from, '2027-02-08');
  for (const to of ['2027-01-18', '2027-01-20', '2027-01-24', '2027-02-28', '2027-06-20']) for (const from of ['2026-12-01', '2027-01-15']) {
    const p = planForChallenge(challenge({ from, to }), '2026-12-30');
    assert.ok(createPlan({ goal: 'k10', level: 'mid', days: [1, 3, 6], longest: 9, from: p.from, race: p.race }).sessions.length, to);
  }
});

const yearly = (x = {}, runs = [], c = hmSeries('a')) => createMonthlyPlan({ ...planForChallenge(c, x.ref || '2026-12-30'), level: 'mid', days: [1, 3, 4, 6], longest: 8, ...x }, c, runs);

test('Monats-Challenge: jeder Monat bekommt seinen Lauf, für alle Stufen und Lauftage', () => {
  for (const level of Object.keys(LEVELS)) for (const days of [[1, 3, 6], [0, 1, 2], [1, 3, 4, 6], [0, 1, 3, 4, 5], [0, 1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6]]) for (const longest of [3, 8, 16, 30]) {
    const p = yearly({ level, days, longest }), label = [level, days, longest].join(' ');
    const goals = p.sessions.filter(s => s.type === 'ziel'), dates = p.sessions.map(s => s.date);
    assert.deepEqual(goals.map(s => +s.date.slice(5, 7)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], label);
    assert.equal(planForecast(hmSeries('a'), planWeeks(p, [], '2026-12-30'), [], 'a', '2026-12-30').done, true, label);
    assert.equal(new Set(dates).size, dates.length, label);
    assert.ok(p.sessions.length <= 400 && (days.length > 4 || p.sessions.length <= 200), label + ' ' + p.sessions.length);
    assert.ok(goals.every(g => !dates.includes(add(g.date, -1)) && !dates.includes(add(g.date, 1))), label + ': Pause');
    assert.ok(p.sessions.every(s => s.type === 'ziel' || s.km <= 21.1), label);
  }
});

test('Kurzer Aufbau: erster Lauf am letzten langen Tag im Januar und mit Warnung', () => {
  const p = yearly(), g = firstGoal(p);
  assert.deepEqual([g.date, g.km, g.tight], ['2027-01-31', 21.1, true]);
  assert.equal(firstGoal(yearly({ longest: 12 })).tight, false);
  assert.equal(firstGoal(yearly({ longest: 16 })).date, '2027-01-24'); // schon fit: eine Woche Puffer
  const longs = p.sessions.filter(s => s.date < g.date && s.type === 'lang').map(s => s.km);
  assert.ok(longs.every((x, i) => !i || x - longs[i - 1] <= 3), longs.join(' '));
  assert.equal(planSummary(p).short, false);
});

test('Monatsplan: geschaffte Monate, Phasen und Verschieben', () => {
  const p = yearly({ ref: '2027-01-20', longest: 15 }, [run('2027-01-17', 21.2)]);
  assert.equal(firstGoal(p).date.slice(0, 7), '2027-02');
  const w = planWeeks(p, [], '2027-01-20'), i = w.findIndex(x => x.phase === 'Challenge');
  assert.deepEqual([w[0].phase, w[i + 1].phase, w[i + 1].recovery], ['Aufbau', 'Form halten', true]);
  const index = p.sessions.findIndex(s => s.type === 'ziel');
  assert.equal(editSession(p, index, { date: add(p.sessions[index].date, -1) }).sessions.length, p.sessions.length);
  assert.throws(() => createMonthlyPlan({ ...p, race: '2027-01-31', from: '2027-01-04' }, challenge({ kind: 'months', target: 1, minKm: 21 }), [run('2027-01-17', 21.2)]), /kein Monat/);
});

test('Challenge-Lauf ist erst über die ganze Distanz erledigt', () => {
  const p = yearly(), at = km => planWeeks(p, [run('2027-01-31', km)], '2027-01-31').flatMap(w => w.sessions).find(s => s.type === 'ziel').status;
  assert.deepEqual([at(16), at(21.05)], ['today', 'done']);
});
