import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanChallenge, cleanPlan, planWeeks, planForecast, planForChallenge, countsFor, hmSeries, createChallengePlan, firstGoal, planSummary, editSession, LEVELS, add } from '../src/model.js';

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

const setup = (c, x = {}) => ({ level: 'mid', days: [1, 3, 4, 6], longest: 8, longDay: 6, ...planForChallenge(c, x.ref || '2026-12-30'), ...x });
const make = (c, x, runs = []) => createChallengePlan(setup(c, x), c, runs);
const outlook = (c, p, runs = [], ref = '2026-12-30') => planForecast(c, planWeeks(p, runs, ref), runs, 'a', ref);
const goalsOf = p => p.sessions.filter(s => s.type === 'ziel').map(s => s.date);

test('Vorgaben: bis zum Ende der Challenge, höchstens vier Wochen Vorlauf', () => {
  assert.deepEqual(planForChallenge(challenge(), '2026-12-30'), { goal: 'k10', from: '2026-12-30', race: '2027-01-31' });
  assert.equal(planForChallenge(challenge(), REF), null); // keine vier Kalenderwochen mehr
  assert.deepEqual(planForChallenge(hmSeries('a'), '2026-12-30'), { goal: 'hm', from: '2026-12-30', race: '2027-12-31' });
  assert.equal(planForChallenge(challenge({ from: '2027-03-01', to: '2027-04-30' }), REF).from, '2027-02-01');
});

test('HM-Serie ab 3. Januar: jeden Monat ein Sonntag im Vier-Wochen-Takt', () => {
  const p = make(hmSeries('a'), { from: '2027-01-03' });
  assert.deepEqual(goalsOf(p), ['2027-01-31', '2027-02-28', '2027-03-28', '2027-04-25', '2027-05-23', '2027-06-20', '2027-07-18', '2027-08-15', '2027-09-12', '2027-10-10', '2027-11-07', '2027-12-05']);
  assert.equal(p.sessions[0].date, '2027-01-03');
  const g = firstGoal(p), longs = p.sessions.filter(s => s.date < g.date && s.type === 'lang').map(s => s.km);
  assert.deepEqual([g.km, g.tight], [21.1, true]);
  assert.ok(longs.every((x, i) => !i || x - longs[i - 1] <= 3), longs.join(' '));
  assert.equal(planSummary(p).short, false);
  assert.equal(firstGoal(make(hmSeries('a'), { from: '2027-01-03', longest: 14 })).tight, false);
});

test('Monats-Challenge geht für alle Stufen, Lauftage und Wochentage auf', () => {
  for (const level of Object.keys(LEVELS)) for (const days of [[1, 3], [0, 1, 2], [1, 3, 4, 6], [0, 1, 2, 3, 4, 5]]) for (const longDay of [0, 3, 5, 6]) for (const longest of [3, 16, 30]) {
    if (![3, 4, 5, 6].includes(new Set([...days, longDay]).size)) continue;
    const c = hmSeries('a'), p = make(c, { level, days, longDay, longest }), label = [level, days, longDay, longest].join(' '), goals = goalsOf(p), dates = p.sessions.map(s => s.date);
    assert.deepEqual(goals.map(d => +d.slice(5, 7)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], label);
    assert.ok(goals.every(d => new Date(d + 'T12:00').getDay() === (longDay + 1) % 7), label);
    assert.ok(goals.every((d, i) => !i || add(goals[i - 1], 21) <= d), label);
    assert.equal(outlook(c, p).done, true, label);
    assert.equal(new Set(dates).size, dates.length, label);
    assert.ok(p.sessions.length <= 400, label);
    assert.ok(goals.every(g => !dates.includes(add(g, -1)) && !dates.includes(add(g, 1))), label + ': Pause');
  }
});

test('Geschaffte Monate bekommen keinen Lauf mehr, der Takt läuft weiter', () => {
  const c = hmSeries('a'), done = [run('2027-01-17', 21.2)], p = make(c, { ref: '2027-01-20', longest: 21.2 }, done);
  assert.equal(goalsOf(p)[0], '2027-02-14');
  const w = planWeeks(p, [], '2027-01-20'), i = w.findIndex(x => x.phase === 'Challenge');
  assert.deepEqual([w[0].phase, w[i + 1].phase, w[i + 1].recovery], ['Aufbau', 'Form halten', true]);
  const index = p.sessions.findIndex(s => s.type === 'ziel');
  assert.equal(editSession(p, index, { date: add(p.sessions[index].date, -1) }).sessions.length, p.sessions.length);
  const short = challenge({ kind: 'months', target: 1, minKm: 21 });
  assert.throws(() => createChallengePlan(setup(short, { ref: '2026-12-30' }), short, [run('2027-01-17', 21.2)]), /kein Monat/);
});

test('Kilometer-Challenge: Der Plan wird so weit verlängert, dass die Summe reicht', () => {
  for (const [target, to] of [[100, '2027-01-31'], [150, '2027-01-31'], [400, '2027-03-31'], [1500, '2027-12-31']]) {
    const c = challenge({ target, to });
    assert.equal(outlook(c, make(c)).done, true, `${target} km`);
  }
  // Schon gelaufene Kilometer zählen mit, Unvernünftiges bleibt unerreicht
  const c = challenge({ target: 400, to: '2027-03-31' }), runs = [run('2027-01-04', 200)];
  assert.ok(planSummary(make(c, { ref: '2027-01-06' }, runs)).peak < planSummary(make(c, { ref: '2027-01-06' })).peak);
  const wild = challenge({ target: 900 }), p = make(wild);
  assert.equal(outlook(wild, p).done, false);
  assert.ok(p.sessions.every(s => s.km <= 20));
});

test('Lauf-Challenge: genug Läufe ab der Mindestdistanz', () => {
  const c = challenge({ kind: 'count', target: 10, minKm: 10, to: '2027-02-28' }), p = make(c);
  assert.equal(outlook(c, p).done, true);
  assert.equal(outlook(c, p).value, 10);
  // Weite Läufe höchstens einmal pro Woche, der Rest fehlt dann sichtbar
  const far = challenge({ kind: 'count', target: 20, minKm: 20, to: '2027-02-28' }), f = make(far, { longest: 18 });
  assert.equal(outlook(far, f).done, false);
  assert.ok(planWeeks(f, [], '2026-12-30').every(w => w.sessions.filter(s => s.km >= 20).length <= 1));
});

test('Challenge-Lauf ist erst über die ganze Distanz erledigt', () => {
  const p = make(hmSeries('a')), at = km => planWeeks(p, [run('2027-01-31', km)], '2027-01-31').flatMap(w => w.sessions).find(s => s.type === 'ziel').status;
  assert.deepEqual([at(16), at(21.05)], ['today', 'done']);
  // Zwei kürzere Läufe am selben Tag ergeben keinen Halbmarathon
  const twice = planWeeks(p, [run('2027-01-31', 11), run('2027-01-31', 11)], '2027-02-01').flatMap(w => w.sessions).find(s => s.type === 'ziel');
  assert.equal(twice.status, 'missed');
});

test('Zwei Monate in derselben Woche behalten beide ihren Lauf', () => {
  const c = cleanChallenge({ title: 'x', kind: 'months', target: 2, minKm: 42.195, from: '2029-01-01', to: '2029-02-01', participants: ['a'] });
  const p = createChallengePlan({ ...planForChallenge(c, '2029-01-01'), level: 'start', days: [0, 1, 2], longest: 1 }, c);
  assert.deepEqual(goalsOf(p).map(d => d.slice(0, 7)), ['2029-01', '2029-02']);
});
