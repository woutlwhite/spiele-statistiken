# Spiele-Statistik

Brett- und Kartenspiele eintragen, Punkte und Siege verfolgen.

**App:** https://woutlwhite.github.io/spiele-statistiken/

- Spiele mit Art, Wertung, Spielerzahl und Ergänzungen anlegen
- Partien mit Spielern, Punkten und Sieger eintragen, später ändern oder löschen
- Rangliste gesamt oder pro Spiel
- Funktioniert offline und lässt sich am Handy zum Startbildschirm hinzufügen

## Technik

Reines HTML, CSS und JavaScript. Kein npm, kein Build, keine Abhängigkeiten. GitHub Pages liefert den Branch `main` direkt aus, jeder Push ist ein Deploy.

Lokal starten: `python3 -m http.server` und http://localhost:8000 öffnen.

## Daten

Alles liegt in `localStorage` im Browser des jeweiligen Geräts. Nichts wird hochgeladen, auch nicht in dieses Repo. Unter „Verwalten“ lässt sich eine Sicherung als JSON-Datei speichern und laden.

Schrift: [Rubik](https://github.com/googlefonts/rubik), SIL Open Font License (`rubik-OFL.txt`).
