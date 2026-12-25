import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlan, cleanPlan, planPhase, planSummary, planWeeks, nextSession, editSession, suggestStart, weekCount, monday, add, GOALS, LEVELS } from '../src/model.js';

const input = { goal: 'hm', level: 'mid', from: '2026-12-28', race: '2027-03-21', days: [1, 3, 4, 6], longest: 14 };
const run = (date, km) => ({ owner: 'a', date, km });
const mini = sessions => cleanPlan({ ...input, sessions });

test('Phasen: Basis, Aufbau, Wettkampf, Taper mit ruhiger vierter Woche', () => {
  const p = Array.from({ length: 12 }, (_, i) => planPhase(i, 12, 'hm'));
  assert.deepEqual(p.map(x => x.phase[0]).join(''), 'BBBAAAAAWWTT');
  assert.deepEqual(p.flatMap((x, i) => x.recovery ? [i + 1] : []), [4, 8]);
  // kurze Pläne kürzen den Taper
  assert.equal(Array.from({ length: 4 }, (_, i) => planPhase(i, 4, 'm').phase[0]).join(''), 'AAAT');
});

test('Halbmarathon-Plan: steigert den langen Lauf und endet am Zieltag', () => {
  const p = createPlan(input), s = planSummary(p), w = planWeeks(p, [], '2026-12-01');
  assert.deepEqual([s.weeks, s.perWeek, s.long, s.short], [12, 4, 18, false]);
  assert.deepEqual(p.sessions.at(-1), { date: '2027-03-21', type: 'rennen', km: 21.098 });
  assert.ok(w[3].planned < w[2].planned && w[4].planned > w[3].planned);
  assert.ok(w[10].planned < w[9].planned);
});

test('Für alle Ziele, Stufen, Zieltage und Lauftage gelten die Grundregeln', () => {
  const daySets = [[0, 1, 2], [1, 3, 6], [5, 6, 0], [0, 1, 3, 4, 6], [0, 1, 2, 3, 4, 5]];
  for (const goal of Object.keys(GOALS)) for (const level of Object.keys(LEVELS)) for (const days of daySets)
    for (const weeks of [4, 5, 9, 16, 26]) for (let d = 0; d < 7; d++) {
      const from = '2026-12-30', race = add(monday(from), (weeks - 1) * 7 + d);
      const p = createPlan({ goal, level, days, from, race, longest: 6 }), label = [goal, level, days, race].join(' ');
      const dates = p.sessions.map(s => s.date), training = p.sessions.slice(0, -1);
      assert.equal(new Set(dates).size, dates.length, label);
      assert.ok(dates.every(x => x >= from && x <= race), label);
      assert.ok(!dates.includes(add(race, -1)), label + ': Ruhetag');
      assert.ok(training.every(s => s.km >= 2 && s.km <= 32), label);
      assert.ok(!training.some(s => s.type === 'lang' && s.date > add(race, -7)), label);
      assert.ok(p.sessions.length <= 200, label);
    }
});

test('Schnelle Einheiten liegen möglichst nicht an Nachbartagen', () => {
  const p = createPlan({ ...input, days: [0, 1, 3, 4, 6], level: 'pro' });
  const hard = p.sessions.filter(s => ['tempo', 'intervall', 'lang'].includes(s.type)).map(s => s.date);
  assert.ok(!hard.some(d => hard.includes(add(d, 1))));
});

test('Zu wenig Zeit wird gemeldet, statt den langen Lauf zu schnell zu steigern', () => {
  const p = createPlan({ goal: 'm', level: 'start', from: '2026-12-28', race: '2027-04-18', days: [1, 3, 6], longest: 6 });
  assert.equal(planSummary(p).short, true);
  assert.equal(planSummary(p).long, 24);
});

test('Ungültige Angaben werden abgelehnt', () => {
  const bad = (change, text) => assert.throws(() => createPlan({ ...input, ...change }), text);
  bad({ race: '2027-01-10' }, /mindestens 4/);
  bad({ race: '2027-08-01' }, /höchstens 26/);
  bad({ race: '2026-12-01' }, /mindestens 4/);
  bad({ days: [1, 1, 3] }, /Lauftage/);
  bad({ longest: 'abc' }, /Längster Lauf/);
  bad({ goal: 'toString' }, /Zieldistanz/);
});

test('Vorgeschlagener Beginn liegt nie in der Vergangenheit', () => {
  assert.equal(suggestStart('hm', '2027-05-16', '2026-12-25'), '2027-02-22');
  assert.equal(weekCount('2027-02-22', '2027-05-16'), 12);
  assert.equal(suggestStart('m', '2027-02-14', '2026-12-25'), '2026-12-25');
});

test('Läufe werden Einheiten zugeordnet, jeder Lauf höchstens einmal', () => {
  const p = mini([{ date: '2027-01-05', type: 'locker', km: 6 }, { date: '2027-01-07', type: 'tempo', km: 6 }, { date: '2027-01-08', type: 'locker', km: 5 }, { date: '2027-01-10', type: 'lang', km: 14 }]);
  // Dienstag passt, der Lauf vom Mittwoch zählt für Donnerstag, der lange Lauf kam am Samstag
  const [, week] = planWeeks(p, [run('2027-01-05', 4), run('2027-01-06', 6.2), run('2027-01-09', 14.3)], '2027-01-09');
  assert.deepEqual(week.sessions.map(s => [s.status, s.ran]), [['done', 4], ['done', 6.2], ['missed', null], ['done', 14.3]]);
  assert.deepEqual([week.planned, week.actual], [31, 24.5]);
});

test('Zu kurze Läufe und Läufe nach dem Stichtag zählen nicht, nächste Einheit stimmt', () => {
  const p = mini([{ date: '2027-01-05', type: 'locker', km: 10 }, { date: '2027-01-07', type: 'tempo', km: 6 }, { date: '2027-03-21', type: 'rennen', km: 21.098 }]);
  const weeks = planWeeks(p, [run('2027-01-05', 4), run('2027-01-08', 6)], '2027-01-07');
  assert.deepEqual(weeks[1].sessions.map(s => s.status), ['missed', 'today']);
  assert.equal(nextSession(weeks, '2027-01-07').date, '2027-01-07');
  // Zieltag: nur am Tag selbst und ganz, Uhrentoleranz inklusive
  const race = r => planWeeks(p, [r], '2027-03-21').at(-1).sessions[0].status;
  assert.deepEqual([race(run('2027-03-21', 21.05)), race(run('2027-03-21', 20)), race(run('2027-03-20', 21.1))], ['done', 'today', 'today']);
});

test('Einheiten verschieben und streichen, Zieltag bleibt fest', () => {
  const p = createPlan(input), n = p.sessions.length;
  const moved = editSession(p, 0, { date: '2027-01-02', km: 7 });
  assert.deepEqual(moved.sessions.map(s => s.date).slice(0, 3), ['2026-12-31', '2027-01-01', '2027-01-02']);
  assert.equal(editSession(p, 0, null).sessions.length, n - 1);
  assert.throws(() => editSession(p, 0, { date: '2027-04-01' }), /zwischen Planbeginn und Zieltag/);
  assert.throws(() => editSession(p, n - 1, null), /Zieltag/);
});
