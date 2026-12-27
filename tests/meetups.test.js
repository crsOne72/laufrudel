import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanMeetup, meetupTitle, meetupTime, meetupStart, comingMeetups, nextWeekday, meetupInvite, raceCalendar } from '../src/model.js';

const base = { id: 'm1', owner: 'a', date: '2027-01-03', time: '10:00', km: 12, effort: 'locker', going: ['a'], created: '2026-12-27T10:00:00.000Z', updated: '2026-12-27T10:00:00.000Z' };
const meetup = (change = {}) => cleanMeetup({ ...base, ...change });

test('Verabredung prüfen und bereinigen', () => {
  const m = meetup({ km: ' 12,5 ', place: '  Parkplatz \n am See ', note: ' ', going: ['a', 'b', 'a'], extra: 1 });
  assert.deepEqual([m.km, m.place, m.going], [12.5, 'Parkplatz am See', ['a', 'b']]);
  assert.ok(!('note' in m) && !('extra' in m));
  const bad = (change, text) => assert.throws(() => meetup(change), text);
  bad({ date: '2027-02-30' }, /Datum/);
  for (const time of ['', '24:00', '9:30']) bad({ time }, /Uhrzeit/);
  for (const km of ['', 0, 'viel', 500]) bad({ km }, /Distanz/);
  for (const effort of [undefined, 'toString']) bad({ effort }, /Tempo/);
});

test('Texte zur Verabredung', () => {
  assert.equal(meetupTitle(meetup({ km: 7.5, effort: 'mittel' })), '7,5 km in mittlerem Tempo');
  assert.deepEqual(['10:00', '09:30', '00:00'].map(time => meetupTime({ time })), ['10 Uhr', '9:30 Uhr', '0 Uhr']);
  assert.equal(meetupInvite(meetup()), 'Wer läuft mit? Sonntag, 3. Januar, 10 Uhr: 12 km locker.\nHier kannst du zusagen:');
  assert.match(meetupInvite(meetup({ place: 'Am See', note: 'Danach Kaffee' })), /locker\.\nTreffpunkt: Am See\nDanach Kaffee\nHier/);
});

test('Anstehende Verabredungen: das Nächste zuerst, bis zwei Stunden nach dem Start', () => {
  const list = [meetup({ id: 'spät', time: '18:00' }), meetup({ id: 'früh' }), meetup({ id: 'gestern', date: '2027-01-02' })];
  const ids = time => comingMeetups(list, new Date(`2027-01-03T${time}:00+01:00`)).map(m => m.id);
  assert.deepEqual(ids('11:59'), ['früh', 'spät']);
  assert.deepEqual(ids('12:00'), ['spät']);
});

test('Startzeit gilt in Deutschland, egal wo das Gerät ist', () => {
  const at = (date, time) => meetupStart({ date, time }).toISOString();
  assert.equal(at('2027-01-03', '10:00'), '2027-01-03T09:00:00.000Z');
  assert.equal(at('2027-07-04', '00:30'), '2027-07-03T22:30:00.000Z');
  assert.equal(at('2027-03-28', '10:00'), '2027-03-28T08:00:00.000Z'); // Tag der Umstellung
  const late = meetup({ time: '23:30' });
  assert.equal(comingMeetups([late], new Date('2027-01-04T00:15:00+01:00')).length, 1);
});

test('Nächster Samstag und Sonntag liegen immer nach heute', () => {
  assert.deepEqual([6, 0].map(d => nextWeekday(d, '2026-12-27')), ['2027-01-02', '2027-01-03']); // Sonntag
  assert.deepEqual([6, 0].map(d => nextWeekday(d, '2027-01-02')), ['2027-01-09', '2027-01-03']); // Samstag
});

test('Kalendereintrag einer Verabredung', () => {
  const ics = raceCalendar([{ ...meetup({ place: 'Am See' }), title: 'Laufrudel', distances: [12], entries: {} }], 'b');
  assert.match(ics, /DTSTART;TZID=Europe\/Berlin:20270103T100000\r\nDTEND;TZID=Europe\/Berlin:20270103T113000/);
  assert.match(ics, /SUMMARY:Laufrudel \(12 km\)\r\nLOCATION:Am See/);
});
