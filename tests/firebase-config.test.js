import test from 'node:test';
import assert from 'node:assert/strict';
import { parseConfig } from '../tools/firebase-config.mjs';

const want = { apiKey: 'AIza', authDomain: 'x.firebaseapp.com', projectId: 'x', appId: '1:2:web:3' };

test('Firebase-Konfiguration als JSON oder als Konsolen-Snippet', () => {
  assert.equal(parseConfig(''), null);
  assert.deepEqual(parseConfig(JSON.stringify(want)), want);
  const snippet = `// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIza",
  authDomain: 'x.firebaseapp.com',
  projectId: "x",
  appId: "1:2:web:3",
  databaseURL: "https://x.firebaseio.com",
};`;
  assert.deepEqual(parseConfig(snippet), { ...want, databaseURL: 'https://x.firebaseio.com' });
  assert.throws(() => parseConfig('{"apiKey":"a"}'), /authDomain/);
});
