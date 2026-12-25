// Legt die Texterkennung für Screenshots in den Pages-Build, damit sie von der eigenen Seite kommt und kein
// fremder Dienst beteiligt ist. Aufruf: node tools/ocr-dateien.mjs <Arbeitsordner> <Zielordner>
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [work, out] = process.argv.slice(2);
if (!work || !out) throw Error('Aufruf: node tools/ocr-dateien.mjs <Arbeitsordner> <Zielordner>');
const PACKAGES = [
  { name: 'tesseract.js@7.0.0', to: 'lib', from: 'dist', files: ['tesseract.esm.min.js', 'worker.min.js'], license: 'LICENSE.md' },
  { name: 'tesseract.js-core@7.0.0', to: 'core', from: '.', files: ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'], license: 'LICENSE' },
  { name: '@tesseract.js-data/deu@1.0.0', to: 'deu', from: '4.0.0_best_int', files: ['deu.traineddata.gz'] }
];
for (const { name, to, from, files, license } of PACKAGES) {
  const tgz = execFileSync('npm', ['pack', name, '--silent', '--pack-destination', work], { encoding: 'utf8' }).trim().split('\n').at(-1);
  const dir = join(work, 'ocr-' + to), target = join(out, 'ocr', to);
  mkdirSync(dir, { recursive: true }); mkdirSync(target, { recursive: true });
  execFileSync('tar', ['-xzf', join(work, tgz), '--strip-components=1', '-C', dir]);
  for (const f of files) cpSync(join(dir, from, f), join(target, f));
  if (license) cpSync(join(dir, license), join(target, 'LICENSE.txt'));
}
const path = join(out, 'src/screenshot.js');
let code = readFileSync(path, 'utf8');
for (const [cdn, own] of [['tesseract.js@7.0.0/dist', 'lib'], ['tesseract.js-core@7.0.0', 'core'], ['@tesseract.js-data/deu@1.0.0/4.0.0_best_int', 'deu']]) {
  const before = code;
  code = code.replace(`'https://cdn.jsdelivr.net/npm/${cdn}'`, `'../ocr/${own}'`);
  if (code === before) throw Error(`Adresse für ${cdn} in src/screenshot.js nicht gefunden.`);
}
writeFileSync(path, code);
