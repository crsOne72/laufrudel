import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { guideChapters, guideFor } from '../src/guide.js';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const all = guideChapters({ reactions: true, meetups: true, plans: true, races: true, lead: true });
const pages = [...read('index.html').matchAll(/data-nav="(\w+)"/g)].map(m => m[1]);

test('Jede Seite der Navigation hat ein Kapitel in der Anleitung', () => {
  const ids = all.map(c => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const page of pages.filter(p => p !== 'konto')) assert.ok(ids.includes(guideFor(page)), page);
  assert.equal(guideFor('konto'), '');
});

test('Knöpfe führen auf vorhandene Seiten oder Aktionen, Symbole gibt es', () => {
  const app = read('src/app.js'), actions = app.match(/const GUIDE_ACTIONS = \{([\s\S]*?)\n\};/)[1], icons = app.match(/const ICONS = \{([\s\S]*?)\n\};/)[1];
  for (const c of all) {
    assert.match(icons, new RegExp(`\\b${c.icon}: '`), c.icon);
    for (const [, target] of [c.go, c.more].filter(Boolean)) {
      if (target.startsWith('#')) assert.ok(pages.includes(target.slice(1)), target);
      else assert.match(actions, new RegExp(`\\b${target}:`), target);
    }
  }
});

test('Nicht verfügbare Funktionen und die Leitung bleiben außen vor', () => {
  const ids = guideChapters({ reactions: true, plans: true, races: true }).map(c => c.id);
  assert.ok(!ids.includes('verabreden') && !ids.includes('leitung'));
  assert.equal(ids[0], 'uebersicht');
  assert.equal(ids.length, all.length - 2);
});
