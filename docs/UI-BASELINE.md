# UI-BASELINE — Relaunch-Freeze

Stand: 2026-09-06 · Baseline-Quelle: `3148348` (`stack/s-1 + routing-v2/wp-7`) ·
Nachtrag 2026-09-28 (Freeze-Zustand präzisiert, zwei Tablet-Bilder neu aufgenommen — §4).

Dieses Dokument ist der feste UI-Freeze-Punkt für den wiederhergestellten Marken-Stand.
Es schützt das Erscheinungsbild vor künftigen Architektur-Refactors: V2 darf auf die UI
aufsetzen, aber die UI nicht wieder auf einen alten/monatsalten Zustand zurückwerfen.

## 1. Reihenfolge für Refactors

Für diese Wiederherstellung gilt ausdrücklich **UI zuerst, Architektur danach**:

```text
                 UI
                  │
          ┌───────┴────────┐
          ↓                ↓
     Planner UI       Design System
          │
          ↓
      Domain Model
          ↓
      AutoWire
          ↓
      Routing V2
```

Konsequenzen:

1. `app/globals.css`, Fonts, Theme-Klasse, Header/Footer und Planner-Chrome sind die
   sichtbare Referenz.
2. Domain Model, AutoWire und Routing V2 dürfen darunter verbessert werden, müssen aber
   die Screenshots und Token-Guards dieser Baseline grün halten.
3. React Flow bleibt UI-Adapter. Fachlogik darf nicht in Node-/Edge-Rendering zurückwandern.
4. Neue Architekturarbeit braucht entweder unveränderte Golden Screenshots oder bewusst
   freigegebene neue Screenshots mit Vorher/Nachher-Vergleich.

## 2. Eingefrorene UI-Flächen

| Fläche      | Referenzpfade                                                                                   |
| ----------- | ----------------------------------------------------------------------------------------------- |
| Homepage    | `app/page.tsx`, `components/brand/SiteHeader.tsx`, `components/brand/SiteFooter.tsx`            |
| App-Shell   | `app/layout.tsx`, `components/theme/SystemThemeSync.tsx`                                        |
| CSS/Tokens  | `app/globals.css`, `tailwind.config.ts`, `lib/designTokens.test.ts`                             |
| Fonts       | Inter, Outfit, IBM Plex Mono via `app/layout.tsx`                                               |
| Sidebar     | `components/Sidebar.tsx`, `components/sidebar/*`                                                |
| Planner UI  | `components/Planner.tsx`, `components/PlannerInner.tsx`, `components/planner/*`                 |
| Canvas      | `components/planner/FlowCanvas.tsx`, `components/nodes/*`, `components/edges/*`                 |
| Inspector   | `components/planner/PlannerInspector.tsx`, `components/Inspector.tsx`, `components/inspector/*` |
| Warnings    | `components/planner/ui/WarningCenter.tsx`, `components/planner/hooks/useLiveValidation.ts`      |
| Mobile/Dark | `PlannerInner` Breakpoints, `SystemThemeSync`, `.dark`-Tokenblock in `globals.css`              |

## 3. Golden Screenshot Gate

Die verbindlichen Pixel-Baselines liegen hier:

- Test: `tests/e2e/visual.spec.ts`
- Snapshots: `tests/e2e/visual.spec.ts-snapshots/*.png`

**Eingefrorener Zustand (2026-09-28 präzisiert):** Der Planner wird **hydratisiert**
fotografiert — Erstbesuch mit Onboarding-Dialog, aber mit montierter App-Shell
(Hinweis-Abzeichen, Kopfzeilen-Aktionen). Der Test wartet dafür auf
`data-testid="planner-shell"` (`ready` in `tests/e2e/visual.spec.ts`) — dieselbe Kennung,
die die E2E-Helfer (`openPlanner`) und der Vertragstest
`components/e2eSelectors.test.tsx` verwenden. Vorher wartete der visuelle Test nur auf
`load`; die beiden Tablet-Bilder aus der eingefrorenen Aufnahme zeigten dadurch einen halb
montierten Frame (Hinweis-Abzeichen fehlten) und wichen in beiden
Schemata ab — 2,18 % hell / 2,40 % dunkel gegen die 2-%-Schwelle (TEST-002, behoben).

Abgedeckte Matrix:

| Bereich                        | Baselines                                              |
| ------------------------------ | ------------------------------------------------------ |
| Homepage                       | `route-start-{light,dark}-*.png`                       |
| Planner inklusive Shell/Canvas | `route-planung-{light,dark}-*.png`                     |
| Mobile                         | `*-mobile-375-linux.png`, `*-touch-pixel5-linux.png`   |
| Tablet                         | `*-tablet-768-linux.png`                               |
| Desktop                        | `*-desktop-1440-linux.png`                             |
| Dark Mode                      | alle `*-dark-*.png`                                    |
| Weitere öffentliche Seiten     | `route-dach-*`, `route-heizung-*`, `route-impressum-*` |

Die Planner-Route ist die Baseline für Sidebar, Canvas, Inspector-Chrome und die
Warnzentrale im normalen Erstbesuchszustand. Wenn diese Teilflächen gezielt umgebaut
werden, müssen zusätzlich dedizierte Locator-Screenshots für die betroffene Teilfläche
angelegt oder aktualisiert werden.

## 4. Baseline aktualisieren

Nur nach ausdrücklicher UI-Freigabe:

```bash
npm ci
npm run build
npx playwright test tests/e2e/visual.spec.ts --update-snapshots
npm run check
```

Regeln für Snapshot-Updates:

- Keine Snapshot-Aktualisierung als Nebenprodukt eines Domain-/Routing-Refactors.
- Jede Änderung an `app/globals.css`, `tailwind.config.ts`, Header/Footer, Sidebar,
  Canvas, Inspector oder WarningCenter braucht eine kurze Begründung im PR.
- Vorher/Nachher-Bilder gehören in den PR-Kommentar, wenn Pixel-Baselines geändert werden.
- Ohne Browser in der lokalen Umgebung ist der Playwright-Lauf im CI nachzuholen; die
  vorhandenen PNGs bleiben trotzdem die Review-Referenz.

**Durchgeführter Refresh (2026-09-28, TEST-002)** — kein UI-Umbau, sondern die Behebung
eines Rennens im Test: nur `route-planung-{light,dark}-tablet-768-linux.png` wurden neu
aufgenommen (Halb-Frame → hydratisierter Zustand), sechs Planner-Bilder blieben
byte-identisch. Zusätzlich wartet der Test jetzt auf die montierte Shell, damit kein
künftiger Lauf wieder einen Zufallsframe einfriert.

**Durchgeführter Refresh (2026-10-06, PR „Perf-Gate reparieren")** — Freigabe durch den
Repo-Eigentümer („Visuell egal. Gehe sicher, dass das Gate grün durchläuft"), Ziel war das
Grün des meldenden Jobs `visual`. Zwei getrennte Ursachen:

1. **Erstaufnahme der DE-Pixel-Baselines** (`tests/e2e/visual-de-pixel.spec.ts-snapshots/`,
   40 PNG): Der Ordner existierte im Repo **nie** — die Szenarien wurden beim Auslösen aus
   dem blockierenden Lauf in den meldenden Job verschoben, aber nie aufgenommen
   (`baselines.yml` wurde bisher nie ausgeführt, der Workflow ist bewusst schreibfrei).
   Damit waren alle 28 DE-Pixel-Vergleiche von Anfang an rot gemeldet.
2. **Sechzehn Routen-Bilder** (`visual.spec.ts-snapshots`) mit echter UI-Drift: Auf
   `/elektrik-planung` und `/` liegt der Erstbesuchsdialog „Dein Camper-Energieplan" über
   dem Inhalt (Seitenhöhe u. a. 1173 → 1225 px bei 768 px Breite, 1769 → 1821 px bei
   393 px) — dieselbe Fläche, die auch `/impressum` mobil verschiebt. Der Dialog ist
   beabsichtigte UI, kein Routing-/Domänen-Refactor: Die Routen-Geometrie ist unverändert
   (Golden Master und `routing:audit` byte-/zahlengleich, s. Ledger 2026-10-06).

Aufnahmeumgebung und Nachweis: Der Lauf entstand **nicht** auf dem CI-Runner (dessen
Browser-Download ist in der Sandbox gesperrt), sondern mit einem Ubuntu-kompatiblen
Chromium 153 aus der npm-Registry. Dass die Umgebung die CI-Darstellung trifft, ist
gemessen: Ein Lauf gegen die ALTEN Baselines erzeugte exakt dieselben 44 Fehlschläge wie
der CI-Lauf `37509969279` inklusive derselben Größenänderungen; die Bilddifferenzen liegen
mit 0,03–0,06 deutlich über der 2-%-Schwelle, während die 24 zuvor grünen Vergleiche auch
lokal grün sind (AA-Unterschiede der Browser-Version also < 2 %). Endstand:
`npx playwright test --grep "hält die Baseline"` → **68 passed** (vorher 44 failed).

```bash
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/tmp/chromium \
LD_LIBRARY_PATH=/tmp/al2023lib/lib FONTCONFIG_PATH=/tmp/fonts \
npx playwright test --grep "hält die Baseline" --update-snapshots
```

**Fälliger Refresh (2026-10-11, Planer auf eigener Route)** — der Elektroplaner ist
aus dem Artikel `/elektrik-planung/` auf die Anwendungsroute `/planer/` umgezogen und
füllt dort das ganze Browserfenster (ohne `SiteHeader`/`SiteFooter`). Betroffen sind
zwei Flächen des Routen-Gates:

1. `route-planung-*` (8 PNG): dieselbe Kennung, neue Adresse. Eingefroren wird jetzt
   `/planer/` — die Zeichenfläche beginnt bei y = 0, die 48-px-Kopfleiste der Website
   und der Erstbesuchsdialog über einer Textspalte entfallen.
2. `route-elektrik-wissen-*` (8 PNG): Erstaufnahme. Die Wissensseite zeigt an der
   Stelle des ehemaligen `h-dvh`-Blocks den Einstieg in die Anwendung.

Beide Gruppen sind in dieser Umgebung **nicht** aufgenommen: Der Browser-Download für
Playwright ist gesperrt (§6 in `docs/E2E-TESTS.md`). Der meldende Job `visual`
(`continue-on-error`) meldet die Abweichung, bis `baselines.yml` oder
`npx playwright test tests/e2e/visual.spec.ts --update-snapshots` läuft. Der
blockierende Lauf ist nicht betroffen — die funktionalen Szenarien folgen
`PLANNER_URL` in `tests/e2e/helpers.ts`.

**Durchgeführter Refresh (2026-11-02, nach PR #595)** — aufgenommen mit `baselines.yml`
(Lauf 41474593898, `workflow_dispatch` auf `af7f646`, Ubuntu-Runner, Artefakt
`pixel-baselines`). Das Gate auf `af7f646` meldete **9 fehlgeschlagene Tests**
(67 bestanden). Alle 88 Bilder sind einzeln gegen den Stand von `HEAD` vermessen:
65 unverändert, 23 verändert, davon **14 übernommen** — jedes einer zugeordneten
Änderung. Die 9 Tests decken genau 12 Bilder ab; die übrigen 2 Bilder waren kein
Gate-Fehler:

| Gruppe                                                  | Bilder | Diff pro Bild | Befund                                                                                                                                                                                                                                    |
| ------------------------------------------------------- | ------ | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `de-design-system-{light,dark}-mobile-375-*`            | 8      | 30,15–30,52 % | Die fullPage-Aufnahme war **400 px** breit (im Pixel-5-Projekt 401 px) — genau der Überlauf, den `EdgeBlueprint` bei 375 px hatte (`50da85b`). Jetzt 375 × 5536 px statt 400 × 5609 px. 8 Tests = die 8 Projekte/Themes dieser Gruppe.    |
| `de-node-{default,focus,hover,selected}-touch-pixel5-*` | 4      | 29,00–41,52 % | Ein Test, vier Aufnahmen. Der Rahmen begann bei Zeile 29 und endete mitten in der Karte: `ΔU` nur angeschnitten, der untere Kartenabschluss fehlte. Jetzt sitzt der Rahmen bei 0 und 147/148 — dieselben Textzeilen, 29 px höher erfasst. |
| `route-planung-{light,dark}-desktop-1440-*`             | 2      | 1,18–1,19 %   | Umbau der Miniaturübersicht (`8a09104`): Diff-BBox liegt im Feld unten links. Unter der 2-%-Schwelle, also kein Gate-Fehler — übernommen, weil die Änderung gewollt ist.                                                                  |

An den Node-Karten selbst hat PR #595 nichts geändert (kein Node-CSS in der
Diff-Liste); betroffen ist nur das 393-px-Projekt, auf `desktop-1440` und
`tablet-768` bleiben die Bilder bei 27 px.

**Nicht übernommen:** 9 Bilder mit 10–1150 abweichenden Pixeln (0,00–0,15 %), alle unter
der Schwelle und keiner Änderung zugeordnet — `route-planung-*-tablet-768` (vereinzelte
Pixel in der Zeichenfläche, BBox x 394–675 / y 45–617, nicht im Feld der
Miniaturübersicht), `route-planung-light-touch-pixel5` (5 × 5 px) und
`de-node-{focus,hover,selected}` auf `desktop-1440`/`tablet-768` (je 27 px in den Zeilen
39–109). Die bestehenden PNGs bleiben dort die Review-Referenz. Vorher/Nachher-Bilder
stehen im PR-Kommentar.

**Zeichenflächen-Änderung ohne Bildwirkung (2026-11-04, Spezifikation §3.4)** —
auf der Zeichenfläche ist etwas sichtbar Neues passiert: eine Leitung bei
verletztem Spannungsfall behält ihre Domänenfarbe (der Zustand sitzt nur noch im
Strichmuster `8 6`), und der Engstellen-Halo ist neutral in `--text-high` statt
in `--oxide`. **Kein Baseline-Refresh wurde durchgeführt**, und zwar nicht aus
Nachlässigkeit: die bestehenden Bilder können die Änderung nicht zeigen.
`tests/e2e/visual.spec.ts` vergleicht den **Erstbesuch**, und über der
Zeichenfläche liegt der `planner-dialog-backdrop` (Befund B26, Spezifikation
§3.5). Hinzu kommt: keine der sechs erfassten Routen hat eine Leitung im
fehlerhaften Zustand, und die Routing-Ausnahmen (`routeInvalid`, `routeTight`)
erscheinen nur an ungünstig gerouteten Plänen.

Nachzuholen ist das mit einem zweiten Baselinesatz im **bedienten Zustand**
(Onboarding zu, Plan geladen, beide Themen, mindestens ein Plan mit tatsächlich
gerendertem kritischen Warnzustand) — vorgesehen für AP-6.

**Durchgeführter Refresh (2026-12-11, PR #633, Designkonzept 2026-12)** — der
erste Refresh, bei dem die Ursache **nicht** in der Gestalt lag, sondern im
Aufnahmezeitpunkt. Die drei roten Pixel-Tests aus CI #700 waren kein
Baseline-Drift: `tests/e2e/visual.spec.ts` wartete auf `planner-shell`, und die
Hülle ist fertig, lange bevor ihr Inhalt steht. Gemessen am gebauten Export
(Desktop, 1440 × 900): Hülle nach **~200 ms**, Vorlage geladen nach **~900 ms**,
ELK-Struktur fertig nach **~2,2 s**. Das alte Bild zeigte deshalb `13 Bauteile ·
13 Leitungen`, `Zoom 78 %` (unverbundener Starter), das neue `14 · 22`,
`47 %` (fertiger Plan) — derselbe Plan zu zwei Zeitpunkten.

Behoben wurde der Anker, nicht die Erwartung: die Hülle trägt jetzt
`data-plan-settled="true"`, sobald Einstieg, Vorlagestruktur **und** Layout
durch sind (`components/PlannerInner.tsx`, `usePlannerEntryPlan`), und
`visual.spec.ts` wartet darauf. Neu aufgenommen wurden **7** der 8
`route-planung-*`-Bilder (die mobile-375-dark-Aufnahme war bereits korrekt,
weil dort die Hülle den Ausschlag gibt):

| Gruppe                                | Bilder | Diff        | Befund                                                                                                                                             |
| ------------------------------------- | ------ | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `route-planung-light-desktop-1440`    | 1      | > 2 %       | Graphit-Leiste, Zeichenblatt `#f8fafb`, Statuszeile `14 · 22` / `47 %`.                                                                            |
| `route-planung-light-tablet-768`      | 1      | 14,3 %      | Wie oben; zusätzlich fehlt der Hinweisstreifen — `PlannerMessageSlot` bleibt leer, solange ein modaler Dialog offen ist (bewusst, kein Verlust).   |
| `route-planung-light-touch-pixel5`    | 1      | 2,5 %       | Nur die Blattkante: `.de-canvas` malte `--de-surface-0` (`#eceef0`), der Canvas darüber `#f8fafb`. Rolle korrigiert (`--surface-drawing` → Blatt). |
| `route-planung-dark-{desktop,tablet}` | 2      | 8,4 / 5,7 % | Dieselbe Graphit- und Blattsprache in dunkel; Bild jetzt der **fertige** Plan.                                                                     |
| `route-planung-dark-{mobile,touch}`   | 2      | < 1 %       | Unter der Schwelle, aber ebenfalls auf den fertigen Plan gezogen — sonst bliebe die alte 13 · 13-Aufnahme als Referenz stehen.                     |

**Wichtig für die Zukunft:** Die vier dunklen Bilder hatten die 13 · 13-Aufnahme
**innerhalb** der 2-%-Schwelle gehalten. Die Schwelle ist gegen Anti-Aliasing
gedacht, nicht gegen einen strukturell anderen Plan — ein Bild, das nur
„innerhalb der Toleranz" gleich ist, ist kein Nachweis. Wer `planung` künftig
vergleicht, prüft die Statuszeile (Bauteile · Leitungen · Zoom) und nicht nur
die Diff-Ratio.

Auflage aus §3.4 Punkt 3, die bei **jedem** visuellen Vergleich der
Zeichenfläche mitzubetrachten ist: die Backbone-Gruppen zeichnen ihre
gestrichelte Umrandung in Oxid — dieselbe Farbe, die der Engstellen-Halo bis
2026-11-04 hatte. Ein Diff, der Oxid-Pixel in der Zeichenfläche bewegt, trifft
heute drei Stellen: Backbone-Umrandung, Routing-Halo (`--error`) und Selektions-
Glow. Welche gemeint ist, ergibt sich aus dem Bild allein nicht.

**Durchgeführter Refresh (2026-12-27, nach PR #909)** — PR #909 (`21479da9`)
hat `/tools/heizung/` auf ein zweispaltiges Desktop-Layout mit sticky
Ergebnis-Leiste (und kompakter Ergebnis-Leiste auf Tablet/Mobil) umgestellt,
ohne die Pixel-Baselines nachzuziehen (5–9 % Diff gegen die 2-%-Schwelle).
Aktualisiert wurden ausschließlich die acht Linux-Aufnahmen
`route-heizung-{light,dark}-{desktop-1440,tablet-768,mobile-375,touch-pixel5}-linux.png`
in `tests/e2e/visual.spec.ts-snapshots/`; alle übrigen 40 Routen-Bilder und
die DE-Pixel-Baselines blieben unverändert.

**Durchgeführter Refresh (2026-12-27, nach PR #928)** — PR #928 (`b26e9c16`)
hat `@base-ui/react/select` auf `/tools/dach/` und `/tools/heizung/` durch
`NativeSelect` (`min-h-11`) ersetzt, was sechs Linux-Aufnahmen über die
2-%-Schwelle verschob (4–5 % Diff, visuell ohne Clipping/Überlappung geprüft).
Aktualisiert wurden ausschließlich die sechs betroffenen Linux-Aufnahmen
`route-heizung-{light,dark}-tablet-768-linux.png` sowie
`route-dach-{light,dark}-{mobile-375,touch-pixel5}-linux.png` in
`tests/e2e/visual.spec.ts-snapshots/`; alle übrigen Routen-Bilder und die
DE-Pixel-Baselines blieben unverändert.

**Durchgeführter Refresh (2026-12-27, nach PR #946 & PR #952)** — Zwei
beabsichtigte Mobile-Layout-Änderungen verschoben jeweils vier mobile
Linux-Aufnahmen über die 2-%-Schwelle:

- PR #946 (`9a277573`) hat auf `/` (`app/page.tsx`) das doppelte mobile
  Bottom-Padding von `pb-24` auf `pb-8` reduziert (`-64 px` exakt:
  `5600 → 5536 px` auf `mobile-375`, `5560 → 5496 px` auf `touch-pixel5`) und
  die 5-Tab-`MobileBottomNav` eingeführt.
- PR #952 hat den Sticky-Header im `OnboardingWizard` auf `/planer/` unterhalb
  von `sm` gestapelt (`flex-col ... sm:flex-row`, `min-h-11` Touch-Ziele),
  sodass alle drei Schritte (`Fahrzeug`, `Quellen`, `Vorschau`) ohne
  Abschneiden sichtbar sind und `EBL-Umrüstung planen` darunter liegt
  (7 % Diff; Primär-CTA bleibt oberhalb der Falz, kein Clipping).

Aktualisiert wurden ausschließlich die acht betroffenen Linux-Aufnahmen
`route-start-{light,dark}-{mobile-375,touch-pixel5}-linux.png` sowie
`route-planung-{light,dark}-{mobile-375,touch-pixel5}-linux.png` in
`tests/e2e/visual.spec.ts-snapshots/`; alle übrigen 40 Routen-Bilder (inkl.
Desktop und Tablet) sowie die DE-Pixel-Baselines blieben unverändert.

## 5. Lokale Nicht-Pixel-Gates

Auch ohne Playwright-Browser schützen diese schnellen Checks die Baseline:

```bash
npm run lint
npm run format:check
npm run typecheck
npm run typecheck:tests
npm test
```

Wichtige Guards:

- `lib/designTokens.test.ts` prüft helle/dunkle Tokens, Kontraste, Fonts und Touch-Größen.
- `components/e2eSelectors.test.tsx` hält die Playwright-Selektoren stabil.
- `tests/e2e/responsive.spec.ts` dokumentiert die Breakpoints 375 / 768 / 1440 px.
- `tests/e2e/planner-flow.spec.ts` schützt den Planer-Grundablauf inklusive AutoWire,
  Prüfung und Stückliste.
