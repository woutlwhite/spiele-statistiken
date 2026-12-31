# Spiele-Statistik

Brett- und Kartenspiele eintragen, Punkte und Siege verfolgen.

- Spiele mit Art, Wertung, Spielerzahl und Ergänzungen anlegen
- Partien mit Spielern, Punkten und Sieger eintragen, später ändern oder löschen
- Spiele in Sätzen, bis zu einem Vorsprung oder einer Punktzahl (z. B. Backgammon)
- Bisherigen Stand nachtragen, z. B. 21:18 Siege
- Rangliste gesamt oder pro Spiel
- Funktioniert offline und lässt sich am Handy zum Startbildschirm hinzufügen

## Technik

Reines HTML, CSS und JavaScript, dazu ein PHP-Skript für den Abgleich. Kein npm, kein Build, keine Abhängigkeiten.

**App:** https://woutlwhite.github.io/spiele-statistiken/

Jeder Push auf `main` veröffentlicht die App über `.github/workflows/deploy.yml` auf GitHub Pages (Einstellung „Source: GitHub Actions“).

## Speicher auf dem Webspace

Auf den Webspace gehören nur die zwei Dateien aus dem Ordner `server`. Nötig sind PHP ab 7.4 mit `pdo_sqlite` und HTTPS.

- `api.php` speichert die Daten. Sie antwortet nur der App unter der Adresse in `ERLAUBT`, im Browser erscheint „Not Found“.
- `index.php` verhindert, dass der Ordnerinhalt aufgelistet wird.

Die Adresse des Speichers steht oben in `sync.js`. Bei einem neuen Speicher **sofort** in der App unter „Verwalten“ ein Passwort festlegen: Wer das zuerst tut, dem gehört er. Weitere Geräte verbinden sich mit demselben Passwort.

Ohne PHP läuft die App auch. Dann bleiben die Daten auf dem jeweiligen Gerät.

Lokal starten: `php -S localhost:8000` und http://localhost:8000 öffnen.

## Daten

Die App speichert immer zuerst im Browser (`localStorage`) und funktioniert daher offline. Verbundene Geräte gleichen Änderungen über `server/api.php` ab. Ändern zwei Geräte dieselbe Partie, gilt die zuletzt übertragene Fassung.

Die SQLite-Datei liegt in `spiele-statistiken-daten` oberhalb von `public_html`, also außerhalb des Webs. Darf PHP dort nicht schreiben, wird der gesperrte Unterordner `daten` verwendet. Beides gehört nicht in dieses Repo.

**Passwort vergessen?** Die SQLite-Datei auf dem Webspace umbenennen (andere Endung), die App öffnen und ein neues Passwort festlegen. Die Geräte bringen ihre Daten beim Verbinden wieder mit.

Schrift: [Rubik](https://github.com/googlefonts/rubik), SIL Open Font License (`rubik-OFL.txt`).
