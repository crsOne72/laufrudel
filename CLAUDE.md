# Laufrudel – Hinweise für Claude

- Kommunikation und UI-Texte auf Deutsch.
- Kein Build-Schritt, kein Framework: native ES-Module unter `src/`, Hosting über GitHub Pages (`.github/workflows/pages.yml`).
- Reine Logik gehört nach `src/model.js` bzw. `src/importer.js` und bekommt Tests in `tests/*.test.js` (`npm test`, Node 22). DOM-Code nur in `src/app.js`.
- Neue Firestore-Felder immer zusammen in `src/model.js` (`cleanRun`/`cleanChallenge`), `firestore.rules` und `docs/DATENMODELL.md` ändern.
- Garmin-Abruf muss browserseitig laufen, nie über einen Server (siehe Konzept, Abschnitt 6).
