# Firestore-Datenmodell

Alle Collections liegen auf oberster Ebene, damit der Feed mit einer einzigen Abfrage die Läufe aller Mitglieder lesen kann. Lesen darf nur, wer in `allowedUsers` steht. Schreiben darf jeder nur seine eigenen Daten.

| Collection | Dokument-ID | Felder | Schreiben |
|---|---|---|---|
| `allowedUsers` | UID | beliebig (z. B. `enabled: true`) | nur in der Konsole |
| `profiles` | UID | `name` (≤ 40 Zeichen), `updated` | nur die eigene UID |
| `runs` | zufällige UUID | `owner`, `date` (JJJJ-MM-TT), `km`, optional `start`, `duration` (s), `hr`, `up`, `hash` (SHA-256 der Datei oder `garmin:<Aktivitäts-ID>`), `note`, `source` (manuell/FIT/TCX/GPX/CSV/Garmin), `created`, `edited` (Zeitpunkt der letzten Korrektur) | nur Besitzer; beim Ändern bleibt `created` gleich |
| `challenges` | zufällige UUID | `owner`, `title`, `description`, `kind` (distance/count/months), `target`, `minKm`, `from`, `to`, `participants` (UIDs), `created` | Besitzer alles; andere nur sich selbst in `participants` ein- oder austragen |
| `plans` | UID | `goal` (k5/k10/hm/m), optional `title`, `level` (start/mid/pro), `from`, `race` (JJJJ-MM-TT), `days` (0 = Montag … 6 = Sonntag), `longest` (km), `sessions` (Liste aus `date`, `type` locker/tempo/intervall/lang/rennen, `km`), `created`, `updated` | nur die eigene UID; auch lesen darf nur sie |

## Challenge-Arten

- `distance`: Summe aller km im Zeitraum.
- `count`: Anzahl Läufe mit mindestens `minKm`.
- `months`: Anzahl Kalendermonate mit mindestens einem Lauf ≥ `minKm`. Die 12-HM-Serie ist `months` mit Ziel 12 und `minKm` 21,0975 (0,5 % Toleranz für Uhrenmessung).

Der Fortschritt wird im Browser aus den Läufen berechnet und nicht gespeichert. So bleibt er immer konsistent, auch wenn Läufe nachträglich korrigiert oder gelöscht werden.

## Läufe korrigieren

Besitzer können Datum, Distanz, Dauer, Puls, Höhenmeter und Notiz ändern. `source`, `start` und `hash` bleiben erhalten, damit ein erneuter Import oder Garmin-Abruf den Lauf weiter als vorhanden erkennt, auch wenn sein Datum verschoben wurde. Wird ein importierter Lauf gelöscht, kann ihn ein späterer Abruf über denselben Zeitraum wieder anlegen.

## Trainingsplan

Jede Person hat höchstens einen Plan, ein neuer ersetzt den alten. Die Einheiten werden einmal erzeugt und gespeichert, damit verschobene und gestrichene Einheiten erhalten bleiben und spätere Änderungen am Generator laufende Pläne nicht verändern. Phase und Erholungswoche ergeben sich aus Wochennummer, Planlänge und Ziel und werden nicht gespeichert.

Ob eine Einheit erledigt ist, berechnet der Browser aus den eigenen Läufen: zuerst am selben Tag (mindestens 60 % der geplanten Distanz), dann in derselben Woche höchstens zwei Tage daneben (mindestens 75 %). Jeder Lauftag zählt nur für eine Einheit. Der Zieltag zählt nur am Tag selbst und über die ganze Distanz (0,5 % Toleranz).

## Spark-Grenzen

Der Feed lädt die neuesten 300 Läufe. Challenge-Fortschritt und Dublettenprüfung beim Import laden dagegen alle Läufe ihres Zeitraums (Abfrage nur über `date`, kein zusammengesetzter Index nötig). Damit korrigierte Läufe auf einem anderen Datum nicht doppelt importiert werden, gleicht die Dublettenprüfung zusätzlich über `hash` (in-Abfrage, je 30 Werte) und die eigenen Läufe im Feed ab. Die Übersicht lädt zusätzlich die Läufe aller Mitglieder aus dieser und den vier Wochen davor (Abfrage nur über `date`). Die Statistik lädt beim Öffnen einmal alle eigenen Läufe (Abfrage nur über `owner`) und behält sie bis zur nächsten Änderung im Speicher. Mit Trainingsplan kommen ein Dokument und die Läufe seit Planbeginn dazu (Abfrage nur über `date`). Bei einem Freundeskreis bleibt das weit unter den täglichen Gratis-Lesevorgängen (50.000). GPS-Spuren werden bewusst noch nicht in Firestore abgelegt.
