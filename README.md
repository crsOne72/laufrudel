# Laufrudel

Privates Lauf- und Trainingstool für mich und eingeladene Freunde. Browserbasiert (native ES-Module), gehostet auf GitHub Pages, gemeinsame Daten über Firebase im kostenlosen Spark-Tarif. Grundlage ist das [Konzept](KONZEPT_Lauf-App.md).

## Stand (Schritt 1)

- **Übersicht**: deine Woche im Vergleich zum Schnitt der vier Wochen davor, laufende Challenges, Lauf-Feed des Rudels (neueste zuerst, nach Person filterbar, mit Likes, Kommentaren und eigenen Lauftiteln) und Wochenkilometer aller Mitglieder.
- **Läufe erfassen**: Handeingabe (Dauer ohne Doppelpunkt tippen), Screenshot aus einer beliebigen Lauf-App (die Texterkennung läuft im Browser, das Bild bleibt auf dem Gerät) sowie Datei-Import für FIT, TCX, GPX (je ein Lauf, auch als ZIP) und die Aktivitäten-CSV aus Garmin Connect (viele Läufe auf einmal, nur Laufaktivitäten, Dubletten werden erkannt).
- **Challenges** als generischer Baustein: Kilometer sammeln, Anzahl Läufe (ab x km) oder Monate mit Lauf (ab x km). Jeder kann eigene anlegen, andere steigen per „Bin dabei“ ein. Aus einer Challenge entsteht auf Wunsch ein passender Trainingsplan, und wer einen Plan hat, sieht den voraussichtlichen Stand am Ende der Challenge. Die **12-HM-Serie 2027** ist per Knopfdruck die erste Challenge.
- **Probemodus**: Ohne Firebase-Konfiguration läuft alles lokal im Browser, ideal zum Ausprobieren.
- **App auf dem Handy**: Lässt sich auf den Startbildschirm legen. Auf Android erscheint die installierte App im Teilen-Menü und nimmt Screenshots, Text und Aufzeichnungen an. iOS unterstützt das für Web-Apps nicht, dort wählt man den Screenshot in Laufrudel aus.
- **Rudel-Modus**: Mit Firebase-Konfiguration Anmeldung per E-Mail/Passwort und Freigabeliste `allowedUsers`.

- **Garmin Personal API**: Unter Konto den eigenen Schlüssel aus [Garmin Connect](https://connect.garmin.com/app/settings/personalApiToken) und sein Ablaufdatum eintragen. Danach holt „Garmin abrufen“ in der Übersicht die Läufe seit dem letzten Abruf. Der Schlüssel bleibt nur im Browser des Geräts. Weil Garmin Abrufe direkt von Webseiten blockiert (CORS) und Cloud-Servern keine Token gibt, läuft der Abruf über den kleinen Helfer [`tools/garmin-helfer.py`](tools/garmin-helfer.py) auf dem eigenen Rechner: mit `python` starten (nur Python 3, keine Pakete). Er lauscht nur auf 127.0.0.1, lässt nur die Laufrudel-Seite zu, reicht nur Token-Tausch, Aktivitätsliste und einzelne Aufzeichnungen weiter und speichert nichts. 14 Tage vor Ablauf erinnert die App an einen neuen Schlüssel.
- **Strecken**: Läufe aus FIT, TCX, GPX und dem Garmin-Abruf speichern ihre Strecke. Die Anzeige auf der Laufkarte ist vorerst ausgeblendet (`SHOW_TRACKS` in `src/app.js`). Der Bereich um Start und Ziel wird im Browser abgeschnitten, bevor etwas gespeichert wird (Details im [Datenmodell](docs/DATENMODELL.md#strecke)). Beim Import abwählbar, unter „Lauf bearbeiten“ jederzeit entfernbar. Vorhandenen Läufen trägt ein erneuter Import oder Garmin-Abruf die Strecke nach.
- **Statistik** (eigene Läufe): Kilometer pro Woche und Monat, Pace-Trend mit 28-Tage-Schnitt, Bestzeiten über 5 km, 10 km, Halbmarathon und Marathon, schnellste Pace je Distanzbereich, längster Lauf, stärkste Woche und stärkster Monat. Bestzeiten zählen ganze Läufe mit passender Distanz, weil keine Zwischenzeiten gespeichert werden.
- **Trainingsplan**: Plan über 4 bis 26 Wochen für 5 km, 10 km, Halbmarathon oder Marathon, passend zu Leistungsstufe, Lauftagen und bisher längstem Lauf (Basis, Aufbau, Wettkampf, Taper, jede vierte Woche ruhiger). Eigene Läufe haken die Einheiten automatisch ab, Einheiten lassen sich verschieben, kürzen und streichen. Zu jeder Challenge gibt es auf Wunsch einen eigenen Plan bis zu ihrem Ende, der sich nach dem Ziel richtet, bei der 12-HM-Serie zum Beispiel mit einem Halbmarathon alle vier Wochen. Die Übersicht zeigt die nächste Einheit. Jeder sieht nur den eigenen Plan.
- **Laufverabredungen**: Tag, Uhrzeit, Distanz, Tempo und Treffpunkt vorschlagen, das Rudel sagt in der Übersicht mit einem Tipp zu. Die Einladung lässt sich per WhatsApp oder über das Teilen-Menü verschicken, der Link darin führt direkt zur Zusage.
- **Rudel-Wochenrückblick**: Gemeinsame Kilometer, längster Lauf und Challenge-Stand der Woche als fertiges Bild für die WhatsApp-Gruppe. Am Handy öffnet sich das Teilen-Menü, am Rechner lässt sich das Bild kopieren oder speichern. Es entsteht im Browser und wird nicht hochgeladen. Sonntags und montags steht der Rückblick oben in der Übersicht, sonst unter „Dein Rudel“.
- **Leitwolf und Leitwölfin**: Wer das Rudel leitet, trägt ein Abzeichen, schaltet neue Leute frei und ruft Rudel-Challenges aus, bei denen alle automatisch dabei sind. Die Rolle lässt sich unter Konto teilen oder weitergeben.
- **Wolf der Woche**: Jeden Montag geht der Titel an die Person mit den meisten Punkten der Vorwoche. Neben Kilometern zählen Lauftage, verabredete Läufe und die Steigerung zur eigenen Vorwoche ([Wertung](docs/DATENMODELL.md#wolf-der-woche)).
- **Rennkalender**: Jeder kann Rennen mit einer oder mehreren Distanzen eintragen, alle anderen tragen sich mit ihrer Distanz dazu ein. Einzelne oder alle eigenen Rennen lassen sich als Kalenderdatei (ICS) in den eigenen Kalender übernehmen, und aus einem Rennen entsteht auf Wunsch direkt ein Trainingsplan. Nach dem Rennen stehen die Zeiten aus den eingetragenen Läufen dabei.
- **Anleitung**: Neue Mitglieder bekommen nach dem Freischalten einen Rundgang durch alle Funktionen. Dieselben Kapitel stehen unter „Anleitung“, erreichbar über das Fragezeichen auf jeder Seite, das Konto und die Fußzeile.

Noch nicht enthalten: Herzfrequenzzonen, Trainingsbelastung und Rennzeit-Prognosen aus dem Laufplaner.

## Lokal starten

```
python -m http.server 3000
```

Dann [localhost:3000](http://localhost:3000) öffnen. Tests (Node 22): `npm test`.

## Firebase einrichten (Rudel-Modus)

1. In der [Firebase-Konsole](https://console.firebase.google.com/) ein neues Projekt (z. B. `laufrudel`) **ohne Abrechnung (Spark)** anlegen und eine Web-App registrieren.
2. **Authentication → E-Mail/Passwort** aktivieren. Unter Einstellungen → Autorisierte Domains `crsone72.github.io` eintragen.
3. **Firestore** (EU-Standort, Produktionsmodus) anlegen und den Inhalt von [firestore.rules](firestore.rules) im Rules-Editor veröffentlichen.
4. Eigenes Konto unter Authentication anlegen und in Firestore das Dokument `allowedUsers/<DEINE_UID>` mit den Feldern `enabled = true` und `admin = true` (beide Typ boolean) erstellen. Mit `admin` bist du Leitwolf bzw. Leitwölfin und kannst Freunde direkt in der App freischalten.
5. Die öffentliche Webkonfiguration (apiKey, authDomain, projectId, appId) als JSON im Repository unter **Settings → Secrets and variables → Actions → Variables** als `FIREBASE_WEB_CONFIG` hinterlegen. Lokal kann man sie alternativ direkt in `firebase-config.js` eintragen.

**Freund einladen:** Unter Konto „Einladung teilen“ und den Link verschicken. Wer sich darüber ein Konto anlegt, kann dir mit „Bescheid geben“ eine fertige Nachricht schicken (WhatsApp, SMS …). Die Anfrage steht in der Übersicht, sobald du die App öffnest oder wieder in den Vordergrund holst: „Freischalten“ antippen und bei Bedarf über „Bescheid geben“ eine Nachricht schicken. Das neue Mitglied sieht die Freischaltung in der App und steht nach dem Tipp auf „OK“ in der Rudel-Liste.

**Mitglied entfernen:** Unter Konto → Mitglieder „Entfernen“ antippen. Das sehen nur Leitwölfe, und andere Leitwölfe lassen sich damit nicht entfernen. Nicht in der Konsole löschen: Dort bleiben Profil und Läufe stehen.

## GitHub Pages

Unter **Settings → Pages → Build and deployment → Source** „GitHub Actions“ wählen. Steht dort „Deploy from a branch“, veröffentlicht GitHub zusätzlich den rohen Stand ohne Firebase, und die App läuft nur im Probemodus. Jeder Push auf `main` testet, baut (inklusive Garmin FIT SDK) und veröffentlicht nach [crsone72.github.io/laufrudel](https://crsone72.github.io/laufrudel/).

## Aufbau

| Datei | Inhalt |
|---|---|
| `src/model.js` | Reine Logik: Datum, Läufe prüfen, Analytik, Challenge-Fortschritt, HM-Vorlage, Trainingsplan, Verabredungen, Rennkalender mit ICS |
| `src/importer.js` | FIT/TCX/GPX/CSV-Import (aus HM_Challenge übernommen und um CSV erweitert) |
| `src/screenshot.js` | Texterkennung für Screenshots (Tesseract, wird erst bei Bedarf geladen; `tools/ocr-dateien.mjs` legt sie in den Pages-Build) |
| `sw.js`, `src/share.js`, `manifest.webmanifest` | App auf dem Handy und Teilen aus anderen Apps |
| `src/garmin.js` | Garmin Personal API: Schlüssel lokal, Token, Aktivitäten abrufen |
| `src/recap.js` | Zeichnet das Bild für den Wochenrückblick |
| `src/guide.js` | Texte der Anleitung. Neue oder geänderte Funktionen auch hier eintragen |
| `src/store.js` | Datenhaltung: Probemodus (localStorage) oder Firebase, gleiche Schnittstelle |
| `src/app.js` | Oberfläche: Übersicht (Woche, Verabredungen, Feed, Rudel), Challenges, Trainingsplan, Rennkalender, Statistik, Konto |
| `style.css`, `assets/` | Gestaltung: Farben als Variablen, Wolfslogo, Titelbild, Schriften Inter und Barlow Condensed (SIL Open Font License) |
| `firestore.rules` | Zugriffsregeln, siehe [Datenmodell](docs/DATENMODELL.md) |
