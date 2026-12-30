# Firestore-Datenmodell

Alle Collections liegen auf oberster Ebene, damit der Feed mit einer einzigen Abfrage die Läufe aller Mitglieder lesen kann. Lesen darf nur, wer in `allowedUsers` steht. Schreiben darf jeder nur seine eigenen Daten.

| Collection | Dokument-ID | Felder | Schreiben |
|---|---|---|---|
| `allowedUsers` | UID | `enabled: true`, optional `name` (aus der Anfrage), `added`, `admin: true` (Leitwolf bzw. Leitwölfin) | anlegen: Konsole oder Leitung in der App; löschen: ebenso, außer bei Leitwölfen; `admin` gibt die Leitung weiter oder für sich selbst ab; alles andere nur in der Konsole. Lesen: die eigene UID, dazu sehen Mitglieder die Einträge mit `admin: true` |
| `requests` | UID | `name` (≤ 40), `email` (muss zum Konto passen), `created` | nur die eigene UID; lesen und löschen auch die Leitung |
| `profiles` | UID | `name` (≤ 40 Zeichen), optional `form: 'woelfin'` (Titel heißen dann „Leitwölfin“ und „Wölfin der Woche“), `updated` | nur die eigene UID; löschen nur die Leitung, wenn der Zugang fehlt |
| `runs` | zufällige UUID | `owner`, `date` (JJJJ-MM-TT), `km`, optional `start`, `duration` (s), `hr`, `up`, `hash` (SHA-256 der Datei oder `garmin:<Aktivitäts-ID>`), `note`, `source` (manuell/FIT/TCX/GPX/CSV/Garmin), `created`, `edited` (Zeitpunkt der letzten Korrektur), `track` (gekürzte Strecke, ≤ 1500 Zeichen), `title` (eigener Titel, ≤ 80) | nur Besitzer; beim Ändern bleibt `created` gleich |
| `likes` | `<Lauf-ID>_<UID>` | `run` (Lauf-ID), `owner`, `created` | nur im eigenen Namen; löschen auch, wem der Lauf gehört |
| `comments` | zufällige UUID | `run` (Lauf-ID), `owner`, `text` (≤ 500), `created` | anlegen nur im eigenen Namen, kein Ändern; löschen auch, wem der Lauf gehört |
| `challenges` | zufällige UUID | `owner`, `title`, `description`, `kind` (distance/count/months), `target`, `minKm`, `from`, `to`, `participants` (UIDs), `created`, optional `pack: true` (Rudel-Challenge) | Besitzer alles; andere nur sich selbst in `participants` ein- oder austragen; `pack` setzt nur die Leitung, sie darf Rudel-Challenges auch löschen |
| `races` | zufällige UUID | `owner`, `title` (≤ 80), `date` (JJJJ-MM-TT), optional `time` (hh:mm, deutsche Zeit), `place`, `url` (http/https), `note`, `distances` (1 bis 8 Werte in km), `entries` (UID → km, wer welche Distanz läuft), `created`, `updated` | Besitzer alles außer fremden Einträgen; andere nur den eigenen Schlüssel in `entries` |
| `meetups` | zufällige UUID | `owner`, `date` (JJJJ-MM-TT), `time` (hh:mm, deutsche Zeit), `km`, `effort` (locker/mittel/flott), optional `place` (≤ 80), `note` (≤ 500), `going` (UIDs der Zusagen, wer einlädt, steht immer darin), `created`, `updated` | Besitzer alles außer `going`; andere nur sich selbst in `going` ein- oder austragen |
| `plans` | UID | `goal` (k5/k10/hm/m), optional `title`, `level` (start/mid/pro), `from`, `race` (JJJJ-MM-TT), `days` (0 = Montag … 6 = Sonntag), `longest` (km), `sessions` (Liste aus `date`, `type` locker/tempo/intervall/lang/ziel/rennen, `km`), `created`, `updated` | nur die eigene UID; auch lesen darf nur sie |

## Challenge-Arten

- `distance`: Summe aller km im Zeitraum.
- `count`: Anzahl Läufe mit mindestens `minKm`.
- `months`: Anzahl Kalendermonate mit mindestens einem Lauf ≥ `minKm`. Die 12-HM-Serie ist `months` mit Ziel 12 und `minKm` 21,0975 (0,5 % Toleranz für Uhrenmessung).

Der Fortschritt wird im Browser aus den Läufen berechnet und nicht gespeichert. So bleibt er immer konsistent, auch wenn Läufe nachträglich korrigiert oder gelöscht werden.

## Beitritt

Wer den Einladungslink (`#einladung`) öffnet, legt ein Konto an und schickt damit eine Anfrage nach `requests`. Das Konto allein gibt noch keinen Zugang. Der Leitwolf oder die Leitwölfin sieht die Anfrage in der Übersicht und unter Konto. „Freischalten“ legt in einem Schritt das Dokument in `allowedUsers` an und löscht die Anfrage. Die Warteseite beobachtet das eigene Dokument und zeigt die Freischaltung von selbst an. Mit dem Tipp auf „OK“ übernimmt die App den Namen aus `allowedUsers` ins Profil, erst dann steht das neue Mitglied in der Rudel-Liste. Offene Apps der anderen beobachten `profiles` und zeigen es ohne Neuladen.

Die Adresse in der Anfrage ist nicht bestätigt, deshalb sollte man nur Leute freischalten, die sich angekündigt haben.

## Mitglieder entfernen

Unter Konto → Mitglieder entfernt der Leitwolf oder die Leitwölfin jemanden aus dem Rudel. Die App löscht zuerst `allowedUsers` und eine offene Anfrage, dann kommende Verabredungen der Person, auf Wunsch auch Läufe, Likes, Kommentare und Trainingsplan, zuletzt das Profil. Die Regeln erlauben der Leitung das Löschen fremder Daten nur, wenn die Person keinen Zugang mehr hat. Es klappt deshalb auch, wenn der Zugang schon in der Konsole gelöscht wurde. Angelegte Challenges und Rennen bleiben für die anderen bestehen, Zusagen der Person blendet die App aus.

Das Konto unter Authentication bleibt bestehen und sieht nur noch die Warteseite. Ganz löschen lässt es sich in der Konsole. Wer freigeschaltet ist, aber noch nicht auf „OK“ getippt hat, hat kein Profil und lässt sich nur in der Konsole entfernen.

## Leitwolf und Leitwölfin

Die erste Person mit dieser Rolle wird in der Konsole eingetragen (`admin: true` als Boolean). Danach lässt sich die Rolle in der App unter Konto teilen, weitergeben oder abgeben. Anderen kann man sie nur in der Konsole entziehen, und Leitwölfe lassen sich in der App nicht entfernen, damit niemand die übrigen aussperrt. Die App lässt die Rolle nur abgeben, wenn noch jemand anderes sie hat.

Bei Rudel-Challenges (`pack`) gelten alle mit Profil als dabei. Das berechnet die App beim Laden, `participants` enthält nur, wer sie ausgerufen hat.

## Wolf der Woche

Der Titel gehört ab Montag der Person mit den meisten Punkten der Vorwoche und bringt keine Rechte. Er wird aus Läufen und Verabredungen berechnet und nicht gespeichert, deshalb kann ein nachgetragener Lauf ihn noch verschieben. Punkte: 1 je km (höchstens 35), 5 je Lauftag (höchstens 25), 10 je Tag mit einer Verabredung, zu der mindestens zwei zugesagt haben und an dem sie gelaufen sind (höchstens 20), 1 je Prozent Steigerung zur eigenen Vorwoche (höchstens 20, erst ab 5 km in der Vorwoche). Bei Gleichstand zählen Lauftage, dann Kilometer.

Solange die Regeln für die Leitung nicht veröffentlicht sind, bleibt alles wie vorher, und die Leitung sieht einen Hinweis.

## Screenshots und geteilte Läufe

Screenshots werden im Browser gelesen (`src/screenshot.js`) und weder hochgeladen noch gespeichert. Ein so eingetragener Lauf hat `source: manuell`, weil man die Werte selbst bestätigt, und als `hash` den SHA-256 des Bildes, damit derselbe Screenshot nicht versehentlich zweimal eingetragen wird.

## Läufe korrigieren

Besitzer können Titel, Datum, Distanz, Dauer, Puls, Höhenmeter und Notiz ändern. Ein neuer Titel allein setzt `edited` nicht. `source`, `start` und `hash` bleiben erhalten, damit ein erneuter Import oder Garmin-Abruf den Lauf weiter als vorhanden erkennt, auch wenn sein Datum verschoben wurde. Wird ein importierter Lauf gelöscht, kann ihn ein späterer Abruf über denselben Zeitraum wieder anlegen.

## Reaktionen

Likes und Kommentare liegen in eigenen Collections statt am Lauf, damit niemand fremde Läufe ändern darf. Die Dokument-ID eines Likes besteht aus Lauf und Person, deshalb zählt jede Person höchstens einmal. Das gilt auch für den eigenen Lauf. Wem ein Lauf gefällt, steht über den Kommentaren. Beim Löschen eines Laufs löscht die App zuerst seine Reaktionen und dann den Lauf.

Fehlt `title`, leitet die App die Überschrift aus Distanz, Startzeit oder Wochentag ab. Solange die Regeln mit `title`, `likes` und `comments` nicht veröffentlicht sind, blendet die App die Reaktionen aus, speichert Läufe ohne Titel und weist darauf hin.

## Strecke

`track` enthält die Strecke ohne Start und Ziel als „Encoded Polyline“ (fünf Nachkommastellen), Teilstücke sind durch Leerzeichen getrennt. Ein leerer Text heißt „bewusst ohne Strecke“ (entfernt oder zu kurz), damit die App sie nicht erneut anbietet. Fehlt das Feld, kann ein späterer Import oder Garmin-Abruf die Strecke nachtragen.

Gekürzt wird im Browser, bevor irgendetwas gespeichert wird. Die vollständige Aufzeichnung verlässt das Gerät nicht. Alle Punkte im Umkreis von 600 m um Start und Ziel fallen weg, auch wenn man unterwegs noch einmal dort vorbeiläuft. Der Kreis liegt um die Mitte eines festen Rasterfelds von 400 × 400 m, in dem der Start liegt. So bleiben immer über 300 m um die Haustür verborgen, und aus mehreren Läufen lässt sich höchstens das Rasterfeld ablesen, nicht die Adresse. Was bleibt, wird auf rund 12 m Genauigkeit vereinfacht, ohne dabei durch die Sperrzone abzukürzen. Ist nach dem Kürzen weniger als 500 m übrig, gibt es keine Strecke.

Die Anzeige ist vorerst ausgeblendet (`SHOW_TRACKS` in `src/app.js`), die Daten bleiben erhalten. Eingeblendet zeichnet die Laufkarte die Linie ohne Kartenhintergrund, weil jeder Kartendienst sonst erfahren würde, wo gelaufen wurde.

Solange die Regeln mit `track` nicht veröffentlicht sind, lehnt Firestore Läufe mit diesem Feld ab. Die App speichert sie dann ohne Strecke und weist darauf hin.

## Trainingsplan

Jede Person hat höchstens einen Plan, ein neuer ersetzt den alten. Die Einheiten werden einmal erzeugt und gespeichert, damit verschobene und gestrichene Einheiten erhalten bleiben und spätere Änderungen am Generator laufende Pläne nicht verändern. Phase und Erholungswoche ergeben sich aus Wochennummer, Planlänge und Ziel und werden nicht gespeichert.

Ob eine Einheit erledigt ist, berechnet der Browser aus den eigenen Läufen: zuerst am selben Tag (mindestens 60 % der geplanten Distanz), dann in derselben Woche höchstens zwei Tage daneben (mindestens 75 %). Jeder Lauftag zählt nur für eine Einheit. Der Zieltag zählt nur am Tag selbst und über die ganze Distanz (0,5 % Toleranz).

## Challenge und Trainingsplan

Die Verknüpfung wird nicht gespeichert. Der Browser zählt zum heutigen Stand alle noch offenen Einheiten, die in den Zeitraum der Challenge fallen und lang genug sind, und zeigt daraus den voraussichtlichen Stand am Ende. Verpasste Einheiten zählen nicht. Weil Pläne privat sind, sieht diese Vorschau nur die Person selbst.

Ein Plan aus einer Challenge heraus hat keinen Zieltag (`rennen`). Daran erkennt die App ihn, `race` ist hier nur der letzte Tag und `goal` ein Pflichtfeld ohne Bedeutung. Er geht über höchstens 62 Wochen und 400 Einheiten. Je nach Art der Challenge:

- `months` mit Mindestdistanz: in jedem offenen Monat ein Challenge-Lauf (`type: ziel`), im Vier-Wochen-Takt und immer am gewählten Wochentag. Der erste kommt nach vier Wochen Training, spätestens am letzten passenden Tag des Monats. Zwei Läufe im selben Monat vermeidet der Plan, indem er eine Woche wartet.
- `distance`: Die Einheiten werden verlängert, bis die Summe reicht, höchstens auf das Doppelte.
- `count`: Es werden so viele Einheiten auf die Mindestdistanz verlängert (`ziel`), wie noch fehlen. Ab 15 km höchstens eine je Woche.

Reicht das nicht, zeigt die Voraussage den fehlenden Rest. Ein Challenge-Lauf gilt erst über die ganze Distanz als erledigt (0,5 % Toleranz).

## Rennkalender

Rennen sehen alle im Rudel, eintragen darf sie jeder. Ein Rennen kann mehrere Distanzen haben, und jede Person wählt höchstens eine davon. Eine Distanz, für die schon jemand eingetragen ist, lässt sich nicht streichen. Beim Ändern schreibt die App nur die geänderten Angaben, damit gleichzeitige Zusagen erhalten bleiben.

Zeiten nach dem Rennen werden nicht gespeichert, sondern aus den Läufen am Renntag berechnet (gleiche Toleranz wie bei den Bestzeiten). Die Kalenderdatei (ICS) entsteht im Browser. Die Termin-Kennung bleibt je Rennen gleich, `SEQUENCE` wächst mit `updated`, damit Kalender beim erneuten Import den Termin aktualisieren können.

## Laufverabredungen

Verabredungen sehen alle im Rudel, anlegen darf sie jeder. Wer einlädt, ist automatisch dabei und kann nur absagen, indem er die Verabredung löscht. Beim Ändern schreibt die App nur die Angaben, damit gleichzeitige Zusagen erhalten bleiben. Die Übersicht zeigt eine Verabredung bis zwei Stunden nach dem Start, danach bleibt das Dokument ungenutzt liegen.

Der Einladungslink (`#verabredung/<ID>`) enthält keine Angaben zum Lauf und öffnet sie nur für Mitglieder. Treffpunkt und Notiz stehen aber im Einladungstext und sind damit für alle lesbar, die die Nachricht bekommen. Verschickt wird sie von der Person selbst, die App benachrichtigt niemanden.

Solange die Regeln mit `meetups` nicht veröffentlicht sind, blendet die App den Bereich aus und zeigt nur Admins einen Hinweis.

## Spark-Grenzen

Der Feed lädt die neuesten 300 Läufe. Challenge-Fortschritt und Dublettenprüfung beim Import laden dagegen alle Läufe ihres Zeitraums (Abfrage nur über `date`, kein zusammengesetzter Index nötig). Damit korrigierte Läufe auf einem anderen Datum nicht doppelt importiert werden, gleicht die Dublettenprüfung zusätzlich über `hash` (in-Abfrage, je 30 Werte) und die eigenen Läufe im Feed ab. Die Übersicht lädt zusätzlich die Läufe aller Mitglieder aus dieser und den vier Wochen davor (Abfrage nur über `date`). Die Statistik lädt beim Öffnen einmal alle eigenen Läufe (Abfrage nur über `owner`) und behält sie bis zur nächsten Änderung im Speicher. Likes und Kommentare lädt die App nur für die angezeigten Laufkarten (in-Abfrage, je 30 Läufe). Mit Trainingsplan kommen ein Dokument und die Läufe seit Planbeginn dazu (Abfrage nur über `date`). Verabredungen lädt die App ab Beginn der letzten Woche, für den Wolf der Woche (Abfrage nur über `date`). Der Rennkalender lädt alle Rennen, die Läufe eines Renntags erst beim Öffnen eines vergangenen Rennens. Bei einem Freundeskreis bleibt das weit unter den täglichen Gratis-Lesevorgängen (50.000). Strecken liegen direkt am Lauf und sind auf 1.500 Zeichen begrenzt, damit diese Abfragen klein bleiben. Vollständige GPS-Spuren werden bewusst nicht abgelegt.
