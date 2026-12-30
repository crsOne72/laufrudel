import test from 'node:test';
import assert from 'node:assert/strict';
import { wolfRanking, wolfForm, withPack, cleanChallenge } from '../src/model.js';

const WEEK = '2026-12-21';
const run = (owner, date, km) => ({ owner, date, km });
const meetup = (date, ...going) => ({ date, going });
const points = (runs, meetups = [], uids = ['a', 'b', 'c']) => Object.fromEntries(wolfRanking(runs, meetups, WEEK, uids).map(r => [r.uid, r.points]));

test('Kilometer und Lauftage zählen bis zur Obergrenze', () => {
  const daily = Array.from({ length: 7 }, (_, i) => run('b', `2026-12-${21 + i}`, 10));
  const p = points([run('a', '2026-12-21', 7.9), run('a', '2026-12-21', 3), run('a', '2026-12-27', 5), ...daily]);
  assert.deepEqual(p.a, { km: 15, days: 10, together: 0, growth: 0 }); // zwei Läufe am selben Tag sind ein Lauftag
  assert.deepEqual(p.b, { km: 35, days: 25, together: 0, growth: 0 });
});

test('Steigerung: 1 Punkt je Prozent, erst ab 5 km in der Vorwoche und nie negativ', () => {
  const p = points([run('a', '2026-12-20', 10), run('a', '2026-12-22', 11.2), run('b', '2026-12-14', 4.9), run('b', '2026-12-22', 9), run('c', '2026-12-15', 30), run('c', '2026-12-22', 20)]);
  assert.deepEqual([p.a.growth, p.b.growth, p.c.growth], [12, 0, 0]);
  assert.equal(points([run('a', '2026-12-20', 10), run('a', '2026-12-22', 40)]).a.growth, 20);
});

test('Gemeinsam zählt nur, wenn mindestens zwei zugesagt haben und gelaufen sind', () => {
  const runs = [run('a', '2026-12-22', 8), run('b', '2026-12-22', 8), run('c', '2026-12-22', 8), run('a', '2026-12-24', 8)];
  const p = points(runs, [meetup('2026-12-22', 'a', 'b'), meetup('2026-12-22', 'a', 'b'), meetup('2026-12-24', 'a', 'b'), meetup('2026-12-28', 'a', 'b')]);
  assert.deepEqual([p.a.together, p.b.together, p.c.together], [10, 10, 0]); // c hat nicht zugesagt, am 24. lief b nicht
});

test('Wenige Kilometer können gewinnen, ohne Lauf kein Platz', () => {
  const rows = wolfRanking([run('a', '2026-12-26', 42), run('b', '2026-12-15', 20),
    ...['21', '23', '25'].map(d => run('b', `2026-12-${d}`, 8))], [], WEEK, ['a', 'b', 'c']);
  assert.deepEqual(rows.map(r => [r.uid, r.total]), [['b', 59], ['a', 40]]);
});

test('Gleichstand: Lauftage, dann genaue Kilometer', () => {
  const rows = wolfRanking([run('a', '2026-12-21', 10.2), run('b', '2026-12-21', 10.7), run('c', '2026-12-21', 5), run('c', '2026-12-22', 0.3)], [], WEEK, ['a', 'b', 'c']);
  assert.deepEqual(rows.map(r => [r.uid, r.total]), [['c', 15], ['b', 15], ['a', 15]]);
});

test('Titelform mit Vorgabe', () => {
  assert.equal(wolfForm({ form: 'woelfin' }).lead, 'Leitwölfin');
  assert.equal(wolfForm(undefined).week, 'Wolf der Woche');
  assert.equal(wolfForm({ form: 'toString' }).lead, 'Leitwolf');
});

test('Rudel-Challenge: alle dabei, andere Challenges unverändert', () => {
  const base = { title: 'x', kind: 'distance', target: 10, from: '2027-01-01', to: '2027-01-31', participants: ['a'] };
  const pack = cleanChallenge({ ...base, pack: '1' }), own = cleanChallenge(base);
  assert.equal(pack.pack, true);
  assert.ok(!('pack' in own));
  assert.deepEqual(withPack([pack, own], ['a', 'b']).map(c => c.participants), [['a', 'b'], ['a']]);
  assert.deepEqual(pack.participants, ['a']);
});

test('Wer aus dem Rudel entfernt wurde, zählt bei Challenges nicht mehr mit', () => {
  const open = { id: 'x', participants: ['a', 'weg', 'b'] }, pack = { id: 'y', pack: true, participants: ['weg'] };
  assert.deepEqual(withPack([open, pack], ['a', 'b', 'c']).map(c => c.participants), [['a', 'b'], ['a', 'b', 'c']]);
  assert.deepEqual(open.participants, ['a', 'weg', 'b']);
});
