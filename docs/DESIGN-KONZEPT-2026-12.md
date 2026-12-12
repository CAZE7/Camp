# Designkonzept 2026-12 — „Modern Classic Engineering“

Geltung: **Planer-App-Shell** (Desktop, Tablet, Handy) und die Bauteilkarten auf
der Zeichenfläche. Website-Seiten (`PageShell` `article`/`tool`) bleiben beim
[`DESIGN-KONZEPT-2026-11.md`](DESIGN-KONZEPT-2026-11.md); die Regelbasis
dieses Dokuments erweitert [`DESIGN-KONZEPT-2026-10.md`](DESIGN-KONZEPT-2026-10.md)
und ersetzt dessen Abschnitte 1 (Farbe), 2 (Schrift) und 5 (Raum) für die
Anwendungsshell.

Wächter: `lib/designTokens.test.ts` (Tokens, Kontraste, Alpha-Zwillinge),
`components/planner/ui/PlannerToolbar.test.tsx`, `components/Sidebar.test.tsx`,
`components/Inspector.test.tsx`, dazu die dokumentierten Regeln aus 2026-10
(Auswahl über Form, Raster, Ebenen, 44-px-Trefferflächen) — sie gelten
unverändert weiter.

> **Status:** umgesetzt. Keine elektrische Logik, keine Geometrie, kein Routing
> wurden verändert; alle Änderungen liegen in Tokens, in der Chrome-Oberfläche
> (Menüleiste, Werkzeugleiste, Palette, Inspector, Statuszeile) und in der
> Darstellung der Bauteilkarten. Die Kartenbox, die Anschlüsse und damit der
> Routing-Input bleiben Pixel für Pixel gleich.

---

## 1. Leitidee

Eine technische Arbeitsumgebung, die aussieht wie ein Werkzeug, das heute
gebaut wurde. Kein Dashboard, keine Kartenkacheln, keine weichen Verläufe.

Drei Ebenen tragen die Erscheinung:

1. **Dunkle Navigationsfläche, helle Arbeitsflächen, helles Zeichenblatt.**
   Der Kontrast zwischen Anwendungsrahmen und Zeichenblatt ist die Hierarchie.
2. **Haarlinien statt Karten.** Ordnung entsteht durch Ausrichtung, Trennlinien
   und Typografie — nicht durch Schachteln von Containern.
3. **Ein Akzent (Oxid), drei Statusfarben, Domänenfarben nur auf dem Blatt.**

## 2. Farbe

### 2.1 Ebenen

| Ebene                     | Token              | Verwendung                                                |
| ------------------------- | ------------------ | --------------------------------------------------------- |
| Anwendungsrahmen (Chrome) | `--chrome-surface` | Menüleiste und Werkzeugleiste — dunkles Graphit           |
| Rahmenlinie               | `--chrome-rule`    | 1-px-Teiler in der Leiste, Kante zum Zeichenblatt         |
| Arbeitsfläche             | `--surface-panel`  | Palette, Inspector, Statuszeile, Dialoge                  |
| Erhabene Fläche           | `--surface-raised` | Eingaben, Menüs, schwebende Knöpfe                        |
| Zeichenblatt              | `--surface-sheet`  | Canvas, Karten­hintergrund (heller als die Arbeitsfläche) |
| Blattlinie (Raster)       | `--sheet-rule`     | Raster und Rahmen auf dem Blatt                           |

Die Zeichenfläche ist bewusst **heller und kühler** als die Arbeitsflächen:
Das Blatt ist das Produkt, die Leisten treten zurück.

### 2.2 Akzent und Status

- **Akzent `--oxide` (#a34a24):** Primäraktion, Fokus, aktive Umschalter,
  Kicker. Höchstens eine gefüllte Akzentfläche pro Ansicht.
- **Status `--ok` / `--warn` / `--error`:** ausschließlich Zustand — Symbol,
  Text, 1-px-Rahmen, helle Tönung. Nie eine gefüllte Pill, nie ein Knopf.
- **Domänenfarben `--wire-*` / `--pipe-*`:** nur auf dem Zeichenblatt und in
  Legenden. Blau ist ausschließlich die 230-V-Leitung.

Auf der dunklen Leiste erscheinen Akzent und Status als eigene, aufgehellte
`--chrome-*`-Werte; sie sind die einzige Farbfläche, die dort zugelassen ist.

### 2.3 Auswahl ≠ Farbe

Unverändert aus 2026-10: Auswahl wird über **Form** gezeigt (2-px-Umriss in
`--text-high` plus ruhiger Oxid-Halo), weil `--oxide` und die Plus-Leitung bei
1,08:1 liegen. Ausgewählte Leitungen tragen eine 1 px dickere Linie.

## 3. Schrift

- **Inter** für die gesamte Oberfläche, **IBM Plex Mono** ausschließlich für
  technische Messwerte (Einheiten, Querschnitte, Längen) und Tastenkürzel.
- Skala unverändert: 12 / 13 / 14 / 16 / 20 / 24 / 32 px. Untergrenze 12 px.
- **Kapitälchen sind die Ausnahme, nicht die Regel:** Gruppenlabels der
  Leisten und Panels (12 px, 600, 0,04 em). Feldlabels im Inspector stehen in
  Satzschreibung 13 px / 500 — sie sind Inhalt, kein Ordnungszeichen.
- Zahlen immer `tabular-nums`.

## 4. Flächen, Linien, Radien

- Radius **≤ 4 px** (Ingenieurs-Optik), keine Pills, keine Karten in Karten.
- 1-px-Haarlinien statt Schatten. Der einzige Schatten ist der der
  schwebenden Ebene (`--cad-shadow-overlay`).
- Ein Container nur dort, wo er Information strukturiert.

## 5. Aufbau der Anwendung

```
┌───────────────────────────────────────────────────────────────┐
│ Menüleiste (dunkel, 48 px)   Marke · Projekt · Menüs · Status  │
├───────────────────────────────────────────────────────────────┤
│ Werkzeugleiste (dunkel, 44 px) Aktionen ………………… Zustand       │
├──────────┬────────────────────────────────────┬───────────────┤
│ Palette  │  Zeichenblatt                      │  Inspector    │
│ 248 px   │  Raster · Karten · Leitungen       │  288–320 px   │
├──────────┴────────────────────────────────────┴───────────────┤
│ Statuszeile (28 px)  Umfang · Domäne · Zoom · Prüfstand       │
└───────────────────────────────────────────────────────────────┘
```

### 5.1 Menüleiste

Dunkle Fläche, Marke links, Projektname als Dateiname daneben, Menüs als
Text. Der offene Menüpunkt trägt eine Akzentlinie an der Unterkante. Rechts
der Planumfang (Bauteile · Leitungen) und der kritische Stand.

### 5.2 Werkzeugleiste

Aktionsgruppen von links (Datei → Verlauf → Automatik → Ausgabe → Ansicht),
rechts festgenagelt der Zustand (Speicherung, Prüfsiegel, Befunde). Ein
Primärknopf pro Ansicht („Automatisch verbinden“). Sekundäres liegt im
`⋯`-Menü; das Menü ist eine erhabene helle Fläche (Lesbarkeit schlägt
Zugehörigkeit).

### 5.3 Palette

Kopfzeile (Titel + Katalogzahl), Suchfeld, Gruppen als Zeilen mit
Zähler, Einträge als kompakte Zeilen (Symbol, Name, Kurzinfo). Die Auswahl
ist Form plus Akzent-Tint; der Griff an der Panelkante bleibt.

### 5.4 Zeichenblatt

Zweistufiges Raster (Punkte auf dem Snap-Maß, Linien alle fünf Einheiten),
Karten mit Haarriss-Kopf (Symbol, Code, Bemessungszeichen) und ruhigem
Textblock, Anschlüsse als Form (Kreis = Plus, Quadrat = Minus, Raute = AC).
Der Arbeitsmodus (Planung/Physisch/Prüfung) steht mittig über dem Blatt,
„Ansicht“ und die Kennzahlen rechts.

### 5.5 Inspector

Kopfzeile „Details“ (der zugängliche Name des Panels bleibt „Eigenschaften“),
darunter Klappgruppen (Allgemein, Elektrisch, …) mit Satzschrift-Labels,
Zahlen in Ziffernbreite und erklärenden Hilfetexten in ruhigem Grau. Löschen
ist ein Umriss in der Fehlerfarbe, nie eine gefüllte Fläche.

Die Feldsprache ist **eine**: `insp-field__label` (13 px / 500, Satzschreibung),
`insp-field__input` (44 px, `--surface-raised`, 1-px `--rule-strong`, Radius 4),
`insp-field__help` (12 px, `--text-low`), `insp-field__mono` (Maßschrift für
abgeleitete Werte). Vorher standen drei Idiome nebeneinander.

### 5.6 Statuszeile

Eine Zeile, 28 px, auf dem Zeichenblatt (`--surface-sheet`, Haarlinie oben):
Koordinaten · Umfang · Domäne · Raster · Zoom · Snap · Prüfstand. Die Zahlen
stehen in `tabular-nums` der UI-Schrift — die Maßschrift wäre auf 28 px Höhe
lauter als der Plan darüber (Abweichung von der ersten Fassung dieses
Dokuments, bewusst). Der Prüfstand ist die einzige Stelle mit Farbe.

## 6. Interaktion

- Hover zeigt Fläche oder Kante, nie beides laut.
- Fokus ist ein 2-px-Ring in Oxid, sichtbar auf jeder Fläche (auch Leiste).
- Übergänge 150 ms, nur Farbe/Rahmen/Deckkraft; `prefers-reduced-motion`
  schaltet sie ab.
- Touch bleibt bei 44 × 44 px; die Werkzeugleiste wächst auf groben Zeigern
  auf 48 px.

## 6a. Umsetzungsstand (was in dieser Runde Gestalt bekommen hat)

| Fläche         | Vorher                                                                             | Jetzt                                                                                                                                              |
| -------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Menüleiste     | helle Fläche, farbige Statuszahlen                                                 | Graphit `--chrome-surface`, 1-px `--chrome-rule`, offener Menüpunkt mit Akzent-Unterkante                                                          |
| Werkzeugleiste | `--surface-panel`, `rounded 8 px` auf Telefon                                      | Graphit, Radius 4, ein gefüllter Primärknopf („Automatisch verbinden“); „Vorlage laden“ ist Umriss                                                 |
| Zustandschips  | drei weiße Kacheln auf Graphit                                                     | Haarlinie + helle Tinte; Statusfarbe nur im Symbol; Befund-Container transparent in der Leiste                                                     |
| Palette        | Mono-Gruppenlabels mit 0,12 em, Zähler ohne Bezug zur Liste, Zeile real 48 px      | Kapitälchen 12/600/0,04 em in UI-Schrift, Zähler zählt die ganze Liste (Bauteile **und** Geräte-Vorlagen), Zeile 44 px, Hover nur Fläche           |
| Inspector      | drei Feld-Idiome, `bg-accent`-Notiz mit `rounded-lg`, 8 px                         | eine Feldsprache, Notiz als Haarlinien-Zitat, Titel in Kapitälchen                                                                                 |
| Bauteilkarte   | getöntes Kopfband (Karte in Karte), Symbol im farbigen Kreis, Karte auf Panel-Grau | Kopf als Haarlinie, Symbol in quadratischer Feldmarke, Karte auf `--surface-raised` über dem helleren Blatt — Kartenbox und Anschlüsse unverändert |
| Überlagerungen | drei Sprachen (Füllung, Umriss, FAB mit Farbkante)                                 | eine Sprache: `--surface-raised`, `--rule-strong`, Radius 4, kein Schatten außer der schwebenden Ebene                                             |
| Statuszeile    | `--surface-panel`, `--rule`                                                        | Blattfläche, Haarlinie, Prüfstand als einzige Farbe                                                                                                |
| Telefon-Hülle  | helle Kopf- und Fußleiste, aktiver Tab als gefüllte Fläche                         | derselbe Graphit-Rahmen wie am Desktop, aktiver Tab über 2-px-Akzentlinie                                                                          |
| Expertenblatt  | FAB mit Farbkante und Benachrichtigungsblase                                       | Werkzeugmarke in Blattsprache, Hinweis als 6-px-Marke                                                                                              |

Der Zähler der Palette ist die einzige Änderung an einer Aussage, nicht nur an
der Gestalt: Er zählte 14 Bauteile, während darunter 24 Zeilen standen.

**Abnahmepunkt statt Aufnahmezeitpunkt (2026-12-11).** Die Hülle ist fertig,
bevor ihr Inhalt steht: Einstieg (geteilter Plan → Vorlage → Beispiel) und
`structureAutoWiring`/ELK laufen asynchron nach der Montage — gemessen am
gebauten Export: Hülle ~200 ms, Vorlage ~900 ms, Struktur ~2,2 s. Für Bilder und
für die E2E-Suite trägt die Hülle deshalb `data-plan-settled`, wahr erst wenn
alle drei Stufen durch sind. Das ist keine Anzeige-Eigenschaft und ändert nichts
am Verhalten; es macht abfragbar, was der Nutzer ohnehin erlebt. Ohne diesen
Anker fotografierte das visuelle Gate einen halb aufgebauten Plan (13 · 13 bei
78 %) und verglich ihn mit dem fertigen (14 · 22 bei 47 %).

## 7. Was ausdrücklich nicht passiert

- Keine Änderung an elektrischer Logik, Berechnungen, Validierung oder Routing.
- Keine Änderung an Kartenbox, Anschlusskoordinaten oder Rastermaß — sie sind
  Routing-Input (`AGENTS.md`, Invarianten I1–I10).
- Keine neuen Features; nur Gestalt bestehender Flächen.
