import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRun, editRun, runTitle, cleanComment, groupReactions, likedBy, COMMENT_MAX } from '../src/model.js';

const run = { id: 'x', owner: 'u1', date: '2027-05-16', km: 10, source: 'manuell', created: '2027-05-16T10:00:00Z' };

test('Eigener Titel geht vor, ohne ihn bleibt der abgeleitete', () => {
  const titled = cleanRun({ ...run, title: '  Morgenrunde \n am See ' });
  assert.equal(titled.title, 'Morgenrunde am See');
  assert.equal(runTitle(titled), 'Morgenrunde am See');
  assert.equal(cleanRun({ ...run, title: 'x'.repeat(100) }).title.length, 80);
  assert.ok(!('title' in cleanRun({ ...run, title: '   ' })));
  assert.equal(runTitle(cleanRun({ ...run, title: '   ' })), 'Sonntagslauf');
});

test('Ein neuer Titel allein gilt nicht als Korrektur', () => {
  const titled = editRun(run, { title: 'Seerunde' });
  assert.deepEqual(titled, { ...run, title: 'Seerunde' });
  assert.equal(editRun(titled, { title: 'Seerunde' }), null);
  assert.deepEqual(editRun(titled, { title: '' }), run);
  const now = '2027-05-17T08:00:00.000Z', earlier = '2027-05-16T12:00:00.000Z';
  assert.equal(editRun(run, { title: 'Seerunde', km: '11' }, now).edited, now);
  assert.equal(editRun({ ...run, edited: earlier }, { title: 'Seerunde' }, now).edited, earlier);
});

test('Kommentare: leer und zu lang abgelehnt', () => {
  assert.equal(cleanComment('  Stark!\n\n\n\nWeiter so '), 'Stark!\n\nWeiter so');
  assert.throws(() => cleanComment(' \n '));
  assert.throws(() => cleanComment('x'.repeat(COMMENT_MAX + 1)));
});

test('Reaktionen je Lauf, älteste zuerst, Unbekanntes fällt weg', () => {
  const at = n => `2027-05-16T1${n}:00:00Z`;
  const g = groupReactions(['a', 'b'], {
    likes: [{ run: 'a', owner: 'u2', created: at(2) }, { run: 'a', owner: 'u1', created: at(1) }, { run: 'weg', owner: 'u1', created: at(1) }],
    comments: [{ id: '2', run: 'a', created: at(3) }, { id: '1', run: 'a', created: at(1) }]
  });
  assert.deepEqual(g.get('a').likes, ['u1', 'u2']);
  assert.deepEqual(g.get('a').comments.map(c => c.id), ['1', '2']);
  assert.deepEqual(g.get('b'), { likes: [], comments: [] });
  assert.equal(g.size, 2);
});

test('Wem ein Lauf gefällt', () => {
  const name = uid => ({ l: 'Lena', m: 'Malik' })[uid];
  assert.equal(likedBy([], 'c', name), '');
  assert.equal(likedBy(['l'], 'c', name), 'Gefällt Lena');
  assert.equal(likedBy(['l', 'c', 'm'], 'c', name), 'Gefällt dir, Lena und Malik');
});
