import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRun, cleanChallenge, progress, hmSeries, sameActivity, seconds, pace, weeklyKm, monday } from '../src/model.js';
import { normalizeFit, runsFromCSV } from '../src/importer.js';

test('Handeingabe wird geprüft und bereinigt', () => {
  const r = cleanRun({ date: '2027-01-03', km: '10.4567', duration: seconds('52:30'), source: 'quatsch', extra: 1 });
  assert.deepEqual(r, { date: '2027-01-03', km: 10.457, duration: 3150, source: 'manuell' });
  assert.throws(() => cleanRun({ date: '2027-02-30', km: 5 }));
  assert.throws(() => cleanRun({ date: '2027-01-03', km: 0 }));
  assert.throws(() => seconds('5 min'));
  assert.equal(pace({ km: 10, duration: 3000 }), '5:00 /km');
});

test('Wochenvolumen beginnt montags', () => {
  assert.equal(monday('2027-01-03'), '2026-12-28');
  assert.deepEqual(weeklyKm([{ date: '2027-01-04', km: 5 }, { date: '2027-01-10', km: 7.5 }, { date: '2027-01-11', km: 3 }]), { '2027-01-04': 12.5, '2027-01-11': 3 });
});

test('FIT-Session in Lauf umrechnen', () => {
  const a = normalizeFit({ sessionMesgs: [{ sport: 'running', startTime: new Date('2027-01-26T09:00Z'), totalDistance: 5023, totalTimerTime: 1900 }] });
  assert.equal(a.km, 5.023);
  assert.throws(() => normalizeFit({ sessionMesgs: [{ sport: 'cycling' }] }));
});

test('Dubletten über Formate hinweg erkennen', () => {
  assert.ok(sameActivity({ start: '2027-01-01T10:00:00Z', km: 5 }, { start: '2027-01-01T11:00:00+01:00', km: 5.03 }));
  assert.ok(!sameActivity({ start: '2027-01-01T10:00:00Z', km: 5 }, { start: '2027-01-02T10:00:00Z', km: 5 }));
});

test('Garmin-Connect-CSV (deutsch) liest nur Läufe', () => {
  const csv = '﻿Aktivitätstyp,Datum,Favorit,Titel,Distanz,Kalorien,Zeit,Ø Herzfrequenz,Anstieg gesamt\n'
    + 'Laufen,2027-01-31 09:05:12,false,"Januar-HM, Köln","21,12",1500,01:58:40,152,120\n'
    + 'Radfahren,2027-01-30 10:00:00,false,Rad,"40,00",900,01:30:00,130,300\n'
    + 'Laufbandtraining,2027-01-29 18:00:00,false,Band,"5,00",300,00:27:30.4,140,--\n';
  const { runs, skipped } = runsFromCSV(csv);
  assert.equal(runs.length, 2);
  assert.equal(skipped.length, 1);
  assert.deepEqual([runs[0].date, runs[0].km, runs[0].duration, runs[0].hr, runs[0].note], ['2027-01-31', 21.12, 7120, 152, 'Januar-HM, Köln']);
  assert.equal(runs[1].duration, 1650);
  assert.equal(runs[1].up, null);
});

test('Eigene CSV mit Semikolon und deutschem Datum', () => {
  const { runs } = runsFromCSV('Datum;km;Dauer\n03.01.2027;10,5;55:00\n');
  assert.deepEqual([runs[0].date, runs[0].km, runs[0].duration], ['2027-01-03', 10.5, 3300]);
  assert.throws(() => runsFromCSV('foo;bar\n1;2'));
});

test('12-HM-Serie zählt Monate mit einem Halbmarathon', () => {
  const c = { ...hmSeries('anna'), participants: ['anna', 'ben'] };
  const runs = [
    { owner: 'anna', date: '2027-01-31', km: 21.05 },  // knapp gemessen zählt
    { owner: 'anna', date: '2027-01-15', km: 21.2 },   // zweiter im selben Monat zählt nicht extra
    { owner: 'anna', date: '2027-02-28', km: 22 },
    { owner: 'anna', date: '2026-12-31', km: 21.1 },   // vor dem Zeitraum
    { owner: 'ben', date: '2027-03-01', km: 15 }       // zu kurz
  ];
  const [anna, ben] = progress(c, runs);
  assert.equal(anna.uid, 'anna'); assert.equal(anna.value, 2); assert.equal(anna.done, false);
  assert.equal(ben.value, 0);
});

test('Kilometer- und Anzahl-Challenges', () => {
  const base = { title: 'T', from: '2027-01-01', to: '2027-01-31', participants: ['a'] };
  const runs = [{ owner: 'a', date: '2027-01-02', km: 10 }, { owner: 'a', date: '2027-01-03', km: 4 }];
  assert.equal(progress(cleanChallenge({ ...base, kind: 'distance', target: 14 }), runs)[0].done, true);
  assert.equal(progress(cleanChallenge({ ...base, kind: 'count', target: 5, minKm: 5 }), runs)[0].value, 1);
  assert.throws(() => cleanChallenge({ ...base, kind: 'distance', target: 0 }));
  assert.throws(() => cleanChallenge({ ...base, kind: 'distance', target: 1, to: '2026-12-01' }));
});

test('Gesamtzeitraum aller Challenges', async () => {
  const { challengeSpan } = await import('../src/model.js');
  assert.equal(challengeSpan([]), null);
  assert.deepEqual(challengeSpan([{ from: '2027-01-01', to: '2027-12-31' }, { from: '2026-12-01', to: '2027-01-31' }]), { from: '2026-12-01', to: '2027-12-31' });
});
