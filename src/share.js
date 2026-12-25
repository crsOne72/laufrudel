// Übergabe zwischen sw.js (nimmt Geteiltes an) und der App. Nur Android kennt „Teilen“ an installierte Web-Apps.
const CACHE = 'laufrudel-geteilt'; // gleicher Name wie in sw.js
const MAX_AGE = 60 * 60 * 1000;

// Holt das zuletzt Geteilte einmalig ab: { file, text } oder null
export async function takeShared() {
  if (!('caches' in globalThis) || !await caches.has(CACHE)) return null;
  const cache = await caches.open(CACHE), info = await (await cache.match('./geteilt/info'))?.json(), data = await cache.match('./geteilt/datei');
  await caches.delete(CACHE);
  if (!info || Date.now() - info.at > MAX_AGE) return null;
  const file = data ? new File([await data.blob()], info.name, { type: info.type }) : null;
  return file || info.text ? { file, text: info.text } : null;
}
