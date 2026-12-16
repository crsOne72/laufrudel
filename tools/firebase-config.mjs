// Erzeugt im Pages-Build public/firebase-config.js aus FIREBASE_WEB_CONFIG.
// Akzeptiert reines JSON oder das Snippet aus der Firebase-Konsole
// (const firebaseConfig = { apiKey: "...", ... };).
import fs from 'node:fs';

export function parseConfig(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}');
  if (start < 0 || end < start) throw Error('FIREBASE_WEB_CONFIG enthält kein {…}-Objekt.');
  const body = raw.slice(start, end + 1)
    .replace(/^\s*\/\/.*$/gm, '')                             // Kommentarzeilen
    .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":')     // Schlüssel ohne Anführungszeichen
    .replace(/'([^'\\]*)'/g, '"$1"')                           // einfache Anführungszeichen
    .replace(/,\s*}/g, '}');                                   // Komma am Ende
  const cfg = JSON.parse(body);
  for (const k of ['apiKey', 'authDomain', 'projectId', 'appId']) if (!cfg[k]) throw Error(`FIREBASE_WEB_CONFIG: Feld "${k}" fehlt.`);
  return cfg;
}

if (process.argv[2]) {
  const cfg = parseConfig(process.env.FIREBASE_WEB_CONFIG);
  if (!cfg) {
    console.log('::warning::FIREBASE_WEB_CONFIG ist leer: Die App läuft im Probemodus. Bitte als Repository-Variable (oder Secret) hinterlegen.');
  } else {
    fs.writeFileSync(process.argv[2], 'export default ' + JSON.stringify(cfg) + ';\n');
    console.log('Firebase-Konfiguration für Projekt ' + cfg.projectId + ' eingetragen.');
  }
}
