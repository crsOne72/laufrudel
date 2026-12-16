# Firestore-Datenmodell

Alle Collections liegen auf oberster Ebene, damit der Feed mit einer einzigen Abfrage die Läufe aller Mitglieder lesen kann. Lesen darf nur, wer in `allowedUsers` steht. Schreiben darf jeder nur seine eigenen Daten.

| Collection | Dokument-ID | Felder | Schreiben |
|---|---|---|---|
| `allowedUsers` | UID | beliebig (z. B. `enabled: true`) | nur in der Konsole |
| `profiles` | UID | `name` (≤ 40 Zeichen), `updated` | nur die eigene UID |
| `runs` | zufällige UUID | `owner`, `date` (JJJJ-MM-TT), `km`, optional `start`, `duration` (s), `hr`, `up`, `hash` (SHA-256 der Datei oder `garmin:<Aktivitäts-ID>`), `note`, `source` (manuell/FIT/TCX/GPX/CSV/Garmin), `created` | nur Besitzer |
| `challenges` | zufällige UUID | `owner`, `title`, `description`, `kind` (distance/count/months), `target`, `minKm`, `from`, `to`, `participants` (UIDs), `created` | Besitzer alles; andere nur sich selbst in `participants` ein- oder austragen |

## Challenge-Arten

- `distance`: Summe aller km im Zeitraum.
- `count`: Anzahl Läufe mit mindestens `minKm`.
- `months`: Anzahl Kalendermonate mit mindestens einem Lauf ≥ `minKm`. Die 12-HM-Serie ist `months` mit Ziel 12 und `minKm` 21,0975 (0,5 % Toleranz für Uhrenmessung).

Der Fortschritt wird im Browser aus den Läufen berechnet und nicht gespeichert. So bleibt er immer konsistent, auch wenn Läufe nachträglich gelöscht werden.

## Spark-Grenzen

Der Feed lädt die neuesten 300 Läufe. Challenge-Fortschritt und Dublettenprüfung beim Import laden dagegen alle Läufe ihres Zeitraums (Abfrage nur über `date`, kein zusammengesetzter Index nötig). Bei einem Freundeskreis bleibt das weit unter den täglichen Gratis-Lesevorgängen (50.000). GPS-Spuren werden bewusst noch nicht in Firestore abgelegt.
