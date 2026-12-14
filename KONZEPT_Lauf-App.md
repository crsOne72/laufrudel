# Konzept: Neue Lauf-App (Arbeitstitel offen)

> Zusammenführung der beiden Vorgängerprojekte **Laufplaner** (Flask) und
> **HM_Challenge** (browser-basiert) zu einem neuen Projekt. Dieses Dokument
> ist die Grundlage für einen Neustart und kann Claude Code übergeben werden.
> Stand: Dezember 2026.

---

## 1. Was das hier ist (und was nicht)

Ein privates Lauf- und Trainingstool für **mich und eingeladene Freunde**.
Niemand zahlt dafür. Es geht um Spaß, gemeinsames Training und Verbindung im
Freundeskreis – nicht um ein kommerzielles Produkt. Primäres Ziel ist auch,
beim Bauen Erfahrung zu sammeln.

**Bewusst NICHT:**
- Keine Bezahlung, kein Abo, keine Zahlungsabwicklung.
- Keine offene Registrierung für Fremde (zunächst). Nur per Einladung.
- Keine kommerzielle Nebentätigkeit → keine einnahmenbedingte Anzeigepflicht.

---

## 2. Herkunft: Zwei Projekte, zwei Philosophien

| | **Laufplaner** | **HM_Challenge** |
|---|---|---|
| Architektur | Flask-Server + SQLite | Kein Server, ES-Module im Browser |
| Daten | Serverseitige DB, Accounts | Lokal im Gerät, optional Firebase-Sync |
| Hosting | Render.com (geplant, nie deployed) | GitHub Pages (läuft) |
| Reife | 84+ Tests, PWA, viele Features | schlank, spezialisiert (12 HM/Jahr) |
| Stärke | Trainingsplan-Generator, Analytik | lokal-first, Datenhoheit, FIT-Import |

**Entscheidung:** Die **HM_Challenge-Philosophie wird das Fundament**
(browserbasiert, Datenhoheit, GitHub Pages + Firebase-Gratis-Tier). Der
**Laufplaner wird zum Steinbruch** – seine wertvolle Logik wird portiert,
nicht sein Flask-Server übernommen.

---

## 3. Architektur-Entscheidung

- **Frontend:** Browser-basiert, native ES-Module (wie HM_Challenge). Kein
  serverseitiges Framework.
- **Hosting:** GitHub Pages. Kein laufender Serverprozess, keine Serverkosten.
- **Gemeinsame Daten / "Connecten":** Firebase auf dem **Spark-Gratis-Tier**
  (ohne Abrechnung), wie in HM_Challenge bereits erprobt.
- **Zugang:** Geschlossener Kreis über eine **`allowedUsers`-Freigabeliste**
  in Firestore. Ich schalte jeden Freund einzeln frei (UID-Dokument anlegen =
  Zugang, löschen = Entzug). Keine offene Anmeldung.
- **Begründung:** Sobald Freunde sich gegenseitig sehen und gemeinsame
  Challenges laufen sollen, reicht reines Local-First nicht – die Daten müssen
  an einem Ort zusammenkommen. Firebase-Spark ist dafür das passende,
  kostenlose Muster für einen kleinen Kreis.

### Datenschutz-Hinweis (ehrlich)
Sobald Freundesdaten in Firebase zusammenlaufen, bin ich technisch Betreiber
einer kleinen Datenverarbeitung. Bei einem privaten, geschlossenen Kreis ohne
Einnahmen überschaubar, aber nicht mehr "null DSGVO" wie bei reinem
Local-First. Später bei etwaiger Öffnung neu bewerten.

---

## 4. Der soziale Kern ("Connecten") – das eigentlich Neue

Drei Dinge, die der Freundeskreis gemeinsam erlebt:

1. **Gemeinsamer Lauf-Feed** – wer ist gelaufen (Distanz, Zeit, optional Route).
2. **Geteilte Challenges** – ein flexibler Baustein (s. u.).
3. **Gemeinsame Rennplanung** – gleiches Zielrennen, Pläne nebeneinander.

---

## 5. Challenges als flexibler Baustein (zentral!)

**Wichtige Entscheidung:** Die 12-Halbmarathon-Serie ist **NICHT der Kern** der
App, sondern mein persönliches Ding und zugleich die **erste Challenge unter
vielen**. Das Fundament ist allgemein gehalten.

- Jeder (eingeladene) Nutzer kann **eigene Challenges anlegen**.
- Challenges sind ein generischer Baustein: Ziel, Zeitraum, Teilnehmer,
  Fortschritt.
- Beispiele: "12 Halbmarathons 2027" (meine), aber auch beliebige andere
  (Wochen-km-Ziel, Streak, gemeinsames Zielrennen …).
- Verbindung zur früheren **Challenge-App-Idee** (Challenges/Wetten unter
  Freunden): Das soziale Challenge-Element lebt hier wieder auf.

Wer will, steigt in meine HM-Serie ein – muss aber nicht.

---

## 6. Daten-Eingabe: Vier gleichwertige Wege

Läufe kommen auf vier Wegen ins Tool – alle sollen existieren:

1. **Garmin Personal API (mein Schlüssel)** – START HIER.
   Seit Oktober 2026 gibt es die Garmin **Personal API**: eigene
   Aktivitäts-/Gesundheitsdaten abrufbar, **ohne Antrag**, Schlüssel in ~30 Sek
   selbst in den Garmin-Connect-Einstellungen anlegen. Für die eigenen Läufe
   ideal. **Zu Beginn baue ich nur meinen eigenen Schlüssel ein.**
2. **Garmin Personal API (Schlüssel des Freundes)** – vorbereitet, später.
   Jeder Freund legt seinen eigenen Schlüssel an und holt seine eigenen Daten.
   Besonders für die 1–2 Freunde gedacht, die mit Datei-Upload nicht
   klarkommen. Technik bleibt vorbereitet; ich zeige es ihnen bei Gelegenheit.
3. **Datei-Upload (FIT/TCX/GPX/CSV)** – bleibt erhalten.
   Für alle, die ihre Daten lieber per Browser aus Garmin Connect exportieren
   und hochladen. Logik existiert in beiden Vorgängern bereits.
4. **Handeingabe** – Rückfallebene. Datum, Kilometer, Zeit, fertig.

### Garmin-API: Zwei wichtige Haken (Stand Dez. 2026)
- **Haken 1 – Freunde:** Die Personal API ist laut Garmin nicht für
  kommerzielle Mehr-Nutzer-Apps gedacht. Der offizielle Mehr-Nutzer-Weg
  (Starter-Zugang) ist für Firmen/Organisationen mit Antrag +
  Datenschutzerklärung. Deshalb: jeder Freund mit eigenem Schlüssel, nicht ein
  zentraler Zugang.
- **Haken 2 – kein Server-Token (seit 04.12.2026):** Die Personal API gibt
  keine Tokens mehr an Cloud-Server aus (Grund von Garmin nicht genannt). Daraus
  folgt eine **Architektur-Vorgabe: Der Garmin-Abruf muss direkt aus dem
  Browser (bzw. vom eigenen Rechner) laufen, nicht über einen Server.** Passt
  ohnehin zum browserbasierten Fundament und dazu, dass jeder nur seine eigenen
  Daten holt.
- **Ablauf:** Der Schlüssel läuft nach höchstens einem Jahr ab → die App muss
  rechtzeitig daran erinnern.

---

## 7. Steinbruch Laufplaner: Was portiert wird

Wertvolle Logik, die nicht neu erfunden werden soll (aus Flask → browserbasiert
portieren):

- **Trainingsplan-Generator** mit Periodisierung
  (Basis → Aufbau → Wettkampf → Taper), Erholungswochen, 3 Leistungsstufen.
- **Analytik:** Pace-Trend, HR-Zonen, Wochenvolumen, Training Load (ATL/CTL/TSB).
- **Persönliche Rekorde** (Pace pro Distanz-Bucket, längster Lauf).
- **Rennzeit-Prognosen** (Riegel-Formel: 5K/10K/HM/Marathon).
- **Kalender + ICS-Export** (HM_Challenge hat bereits sauberen ICS-Code inkl.
  Zeitzonen-Handling in model.js).
- **Wettkampf-Datenbank / "Startlinie"** (Rennen entdecken, Zielrennen wählen).

---

## 8. Grundpfeiler auf einen Blick

- Eingeladene Freunde (Firebase `allowedUsers`-Freigabeliste).
- Firebase-Spark als gemeinsamer, kostenloser Treffpunkt.
- Browserbasiert, GitHub Pages, kein Serverprozess.
- Garmin über den eigenen Schlüssel (Browser-seitig, start: nur meiner).
- Datei-Upload (FIT/TCX/GPX/CSV) als gleichwertiger Weg.
- Handeingabe als Rückfallebene.
- Challenges als flexibler Baustein; HM-Serie ist die erste davon.
- Portierte Trainings-/Analyse-Logik aus dem Laufplaner.

---

## 9. Vorgeschlagener schlanker Start (MVP)

Passt zum Zeitbudget (~1–1,5 Std/Tag) und zum Wunsch nach schnellen,
sichtbaren Ergebnissen:

1. **Gerüst** browserbasiert aufsetzen (ES-Module, GitHub Pages), HM_Challenge
   als Ausgangsbasis.
2. **Firebase-Spark + Freigabeliste** anbinden (Muster aus HM_Challenge
   übernehmen).
3. **Meine Garmin Personal API** (nur mein Schlüssel) browser-seitig anbinden +
   Datei-Upload + Handeingabe als weitere Wege.
4. **Lauf-Feed** für den Freundeskreis (erst mal: Läufe sehen).
5. **Challenge-Baustein** generisch bauen; die 12-HM-Serie als erste Challenge
   anlegen.
6. Danach iterativ: Trainingsplan-Generator und Analytik aus dem Laufplaner
   portieren.

**Offen / später:** Freunde-Garmin-Schlüssel zeigen, gemeinsame Rennplanung
vertiefen, evtl. Öffnung über den Freundeskreis hinaus (dann Datenschutz neu
bewerten).

---

## 10. Offene Punkte

- Name/Arbeitstitel des neuen Projekts noch offen.
- Garmin-Schlüssel-Ablauf-Erinnerung konkret umsetzen.
- Firebase-Datenmodell für den sozialen Kern (Feed, Challenges, Teilnehmer)
  entwerfen.
- Entscheidung: neues Repo oder eines der bestehenden als Basis weiterführen.
