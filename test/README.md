# Chess.nat testen, eingeloggt, ohne die echte Datenbank

Eine Attrappe für Supabase: Sie beantwortet alles, was die App von Supabase will (Anmelden, Tabellen, Funktionen,
Live-Änderungen, Dateien), aus dem Arbeitsspeicher. Die echte Datenbank und echte Spieler werden nie berührt.
Dieser Ordner wird nicht veröffentlicht (`.vercelignore`).

## Von Hand ausprobieren

    node test/fake-supabase/server.js

Dann im Browser `http://localhost:4173/__fake/login?u=tester` öffnen: Die App läuft, angemeldet als Testperson.
Ein zweites Browser-Profil mit `?u=mila` ist die Freundin (für Chat, Einkaufsliste, Tippspiel zu zweit).

| Testperson | Was sie hat |
| --- | --- |
| `tester` (Nat Tester) | Kalorien-Tracker an, Einträge für heute und 8 Tage, Einkaufsliste (Besitzer), Freunde Mila und Jonas, Anfrage von Ole |
| `mila` | trackt und teilt, hat ihr Ziel heute erreicht, ist auf der Einkaufsliste |
| `jonas` | Freund ohne Tracker (lässt sich einladen) |
| `ole` | kein Freund, hat eine Anfrage geschickt |

Passwort für alle: `test1234` (E-Mail `<name>@chessnat.test`). Jeder Neustart beginnt wieder mit diesen Daten.

## Alles automatisch durchklicken

    node test/run.js              # alles (ca. 5 Minuten)
    node test/run.js shop chat    # nur einzelne Teile

Braucht Playwright (`npm i -g playwright`) und Chrome. Jeder Teil öffnet die App auf einem Handy-großen Bildschirm,
tut, was ein Spieler tun würde, und prüft das Ergebnis auf der Seite **und** in der Datenbank. Am Ende steht, was nicht
geklappt hat, samt jedem Fehler, den Seite oder Datenbank unterwegs gemeldet haben. Bilder landen in `test/out/`.

Teile (`quelle` läuft zuletzt, es stellt die Nährwert-Tabelle auf die Open-Food-Facts-Werte der Attrappe um): `einladung` (Einladungslink führt sofort zu „Konto erstellen“, kein Film) · `login` · `kcal` (Suche, Mengen, Sprechen, Barcode) · `nudeln` (feste Nährwerte, trocken/gekocht) ·
`luecke` (unbekanntes Lebensmittel: geschätzt eintragen, vormerken, später von selbst berichtigt) ·
`suche` (Tippfehler, andere Schreibweise, Suche nach Bedeutung, Schon gegessen) · `kcal2` (Reiter, Einstellungen, Wiegen, Kochen, Wochen-Rückblick) · `shop` (Einkaufsliste mit zwei Handys) ·
`chat` (Chat mit zwei Handys, Nat Stars, Freunde) · `freunde` (Reihenfolge der Freunde: ungelesen, zuletzt geschrieben oder gespielt) · `tipp` · `song` (Song raten: der Tab „Spielen“ ist die Lobby, private Lobby, Spielwahl, faire falsche Antworten, Wie bekannt, Jahrgang) · `lobby` (eine Lobby für alle Spiele mit drei Handys: Spiel wechseln, Einstellungen als Karten, Bereit gilt neu, Schach: zwei spielen, einer schaut zu, Spiel für ein Handy) · `songon` (Song raten online mit zwei Handys: Lobby ohne Scrollen, Bereit, Einladen, Spielmodi und Musikwunsch als Karten, Sprachchat, derselbe Song, Stand, alle tippen „Weiter“, Ergebnis in der Lobby, Modi, Jahr, wieder dabei nach dem Hintergrund, kein doppelter Spieler) · `feedback` · `benachrichtigung` (Benachrichtigungen einstellen) · `plan` (Tagesplaner: Tab „Tag“, einsprechen, Routinen, Ziele, Zeitleiste, Flamme, Erinnerung) · `briefbox` (Brief scannen aus dem Kalorien-Tracker, für alle), `brief` (Briefkasten: scannen ohne Warten, mehrere Briefe trennen, Hintergrund-Lesen, Ansicht, Fristen, Suche, weitergeben) · `seiten` (jede Seite, Handy und PC) · `start` (kein Flackern) · `quelle` (Tabellenwerte aus Open Food Facts)

## Tippen mit Tastatur (iPhone nachgestellt)

    node test/keyboard.js

Tippt in jedes Textfeld der App und filmt eine Sekunde lang, wo das Feld Bild für Bild steht, einmal mit einer Tastatur,
die ihre Höhe meldet, und einmal mit einer, die nichts meldet (das gibt es bei der Home-Bildschirm-App wirklich).
Geprüft wird: Das Feld endet über der Tastatur, und es gleitet dorthin (kein Sprung, kein Hin und Her).
Eine echte iPhone-Tastatur ist das nicht: Was iOS selbst mit der Seite macht, sieht dieser Test nicht.

## Warum die Attrappe echte Fehler findet

- `fake-supabase/schema.js` ist ein Abbild der echten Datenbank (Tabellen, Spalten, Typen, Pflichtfelder).
  Fragt der Code eine Tabelle oder Spalte ab, die es dort nicht gibt, antwortet die Attrappe mit demselben Fehler wie Supabase.
- `fake-supabase/rules.js` enthält die echten Regeln: CHECKs, Row Level Security (wer darf was sehen und ändern),
  Trigger (Flamme) und die Funktionen hinter `rpc`.
- Live-Änderungen kommen wie in echt nur für Tabellen, die dafür freigeschaltet sind, und nur bei dem an, der die Zeile lesen darf.
- `/api/kcal` und `/api/food` sind die echten Dateien aus `api/`; nur die KI und Open Food Facts sind durch feste Antworten ersetzt (das Embedding-Modell der Suche durch ein paar feste „Bedeutungen“ wie Milchprodukt, Obst, Getreide).

**Wichtig:** Ändert sich die echte Datenbank (neue Tabelle, neue Spalte, neue Regel), müssen `schema.js` und `rules.js` nachziehen.
Tabellen, die es bisher nur als SQL-Datei gibt, stehen in `schema.js` unter `PENDING`; mit `FAKE_PENDING=1` tut die Attrappe so, als gäbe es sie schon.

Schalter: `PORT`, `FAKE_DELAY=300` (langsames Netz), `FAKE_AI_DOWN=1` (KI fällt aus), `FAKE_AUTOCONFIRM=1` (Registrieren ohne E-Mail-Bestätigung).
Hilfsadressen: `/__fake/problems` (alle Datenbank-Fehler), `/__fake/table/<name>` (Tabelle ansehen oder ändern), `/__fake/reset`.

## Was die Attrappe nicht kann

Echte Push-Nachrichten, echte Songs (Apples Suche antwortet aus einer festen Liste in `lib.js`, die Vorschau ist ein Geräusch der App), die Kamera (Barcodes werden als Nummer eingetippt), echte Spracherkennung (der Test „hört“ einen festen Satz)
und alles, was nur ein echtes iPhone zeigt: Tastatur-Höhe, Safari-Eigenheiten, Vibration.

## Nat Stars: Kämpfer ausbalancieren

`node tools/arena_balance.js` lässt jeden Kämpfer viele Duelle gegen jeden anderen fechten (mit den Werten direkt aus `games/arena.js`,
auf freier Fläche, das Gas zieht sich zu) und zeigt, wer wie oft gewinnt. Ziel: jeder Kämpfer gewinnt im Schnitt etwa die Hälfte.
`node tools/arena_balance.js --tune` schlägt Werte vor, mit denen das klappt. Echte Runden landen zusätzlich in `chess_events`
(`kind = 'arena'`: wer mit welchem Kämpfer auf welchem Platz, Kills, Schaden), damit sich das später mit echten Spielen prüfen lässt.
