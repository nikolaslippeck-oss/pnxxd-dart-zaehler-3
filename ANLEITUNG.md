# Dart Zähler: App bauen und installieren

Die fertige App braucht kein Claude-Konto, keinen Browser und kein Internet.

## 1. App bauen lassen (einmalig, auf dem PC)

1. Kostenloses Konto auf github.com anlegen und anmelden.
2. Oben rechts auf **+**, dann **New repository**. Name: `dart-zaehler`, dann **Create repository**.
3. Auf **uploading an existing file** klicken.
4. Die ZIP-Datei auf dem PC entpacken. Den **Inhalt** des Ordners `DartZaehler` (nicht den Ordner selbst) in das Browserfenster ziehen. Der Ordner `.github` muss dabei sein.
5. Auf **Commit changes** klicken.
6. Oben auf **Actions** gehen und warten, bis „App bauen“ einen grünen Haken hat.
7. Zurück auf der Startseite des Projekts rechts unter **Releases** die Datei `DartZaehler.ipa` herunterladen.

Erscheint ein rotes Kreuz: darauf klicken und den Fehlertext an Claude schicken.

## 2. App installieren (auf iPhone und iPad)

1. Sideloadly von sideloadly.io laden und installieren. Verlangt es iTunes oder iCloud, die dort verlinkten Versionen nehmen.
2. Gerät per Kabel anschließen und „Diesem Computer vertrauen“ bestätigen.
3. `DartZaehler.ipa` in Sideloadly ziehen, Apple-ID eintragen, **Start**.
4. Am Gerät: Einstellungen > Datenschutz & Sicherheit > **Entwicklermodus** einschalten und neu starten.
5. Am Gerät: Einstellungen > Allgemein > VPN & Geräteverwaltung > eigene Apple-ID > **Vertrauen**.
6. Für das zweite Gerät wiederholen, mit derselben Apple-ID.

Mit einer kostenlosen Apple-ID läuft die App 7 Tage. Danach Schritt 2 und 3 wiederholen, ohne die App vorher zu löschen.

## 3. Spielen

1. Bluetooth auf beiden Geräten einschalten, App öffnen, Bluetooth und Kamera erlauben.
2. iPad: „Spielstand anzeigen“ und Spiel starten. iPhone: „Scheibe filmen“.
3. iPhone fest und seitlich aufstellen, ganze leere Scheibe ins Bild. Die App findet sie von selbst und startet. Steht die gelbe 20 nicht über der echten 20: „20 sitzt falsch“ tippen, bis es passt.
