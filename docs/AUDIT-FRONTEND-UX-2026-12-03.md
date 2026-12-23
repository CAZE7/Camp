# CAMP — Frontend-, Interaktions- & UX-Audit (Stand nach PR #619)

**Datum:** 2026-12-03
**Untersuchter Stand:** `main` @ `7c5408890c0bdcf11a5321835204d12a08cdd7e8`
(Merge von #619 „stabilize mobile 4-view shell, starter-plan race & routing stability", inkl. #621)
**Prüfcharakter:** unabhängig, ohne Redesign, ohne Produktänderung

---

## 0. Prüfprotokoll und Grenzen

| Punkt                            | Ergebnis                                                                                      |
| -------------------------------- | --------------------------------------------------------------------------------------------- |
| Branch                           | `arena/b5b9af88-camp`                                                                         |
| HEAD                             | `7c5408890c0bdcf11a5321835204d12a08cdd7e8`                                                    |
| `origin/main`                    | identischer SHA (`git ls-remote origin refs/heads/main`) — geprüft ist exakt „main nach #619" |
| Git-Status vor der Untersuchung  | sauber (keine Änderungen, keine untracked Dateien)                                            |
| Git-Status nach der Untersuchung | sauber; kein Branchwechsel, kein Commit, keine PR-Aktion im Audit                             |
| Änderungen am Produktcode        | keine                                                                                         |

**Ausführungsgrenze (ausdrücklich):** In der Audit-Umgebung war **keine Browser- oder Testausführung** möglich:

- `node_modules` fehlte (0 Einträge), Installation war im Audit nicht zulässig;
- kein Chromium/Firefox im System, `~/.cache/ms-playwright` nicht vorhanden;
- Playwright-Browser-CDN (`cdn.playwright.dev`) und `storage.googleapis.com` nicht erreichbar;
- `registry.npmjs.org` erreichbar, aber ohne Browserbinary für E2E nutzlos.

Damit sind **nicht** geprüft: Konsole, fehlgeschlagene Requests, echte Überlappungen, Scrollverhalten, Dialoggeometrie, Formularzustände, Bildschirmfotos. Alle Befunde sind **statische Code-Evidenz** (Datei/Zeile) plus die im Repo kodifizierten Testverträge. Befunde, die eine Laufzeitmessung bräuchten, tragen „Confidence: mittel" und einen Messauftrag.

---

## 1. Executive Summary

CAMP ist frontend-seitig überdurchschnittlich diszipliniert gebaut: eine zentrale Token-Ebene mit Kontrast- und Radius-Wächter, eine dokumentierte CAD-Ästhetik, echte Tastaturpfade für den Canvas, 44-px-Trefferflächen in Bildschirm-Pixeln über alle Zoomstufen, ein einziger Meldungsplatz, Fokusfallen in Dialogen und über 30 Playwright-Specs inklusive axe-Gate und Pixel-Baselines. Das trifft die geforderte Planungs-Werkzeug-Anmutung und ist weit von einer generischen Dashboard-Optik entfernt.

Die Interaktionsschicht ist jedoch nicht fehlerfrei. Schwerster Befund ist eine **irreführende Mehrfachlöschung** (UX-001): Bei Mehrfachauswahl zeigt der Inspector ein Bauteil, die Rückfrage nennt ein Bauteil, gelöscht wird die gesamte Auswahl. Dazu kommen ein **falscher Fehlerdialog beim Abbruch** eines Verbindungsversuchs (UX-002), **automatisches Verschieben** von Bauteilen nach dem Loslassen (UX-003), eine **Tabulator-Kaskade** über jeden Anschlusspunkt (UX-004), ein Kontextmenü ohne Pfeiltasten und ohne Fokus-Rückgabe (UX-005) sowie ein Speicheralarm, der auf dem Handy im `inert`-Teilbaum verschwindet (UX-008).

**Bewertung:** `SIGNIFICANT UX / FRONTEND ISSUES` (Begründung in §14), vorläufig, weil das Browser-Protokoll nicht laufen konnte.

---

## 2. Frontend-Architektur

| Aspekt                    | Befund                                                                                                                                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stack                     | Next.js 16.4 (App Router, statischer Export), React 19.2, TypeScript 5.9, Tailwind 4.3, `@xyflow/react` 12.11, Zustand 5, `@base-ui/react`, Radix Dropdown                                                                                  |
| Einstieg                  | `app/planer/page.tsx` → `components/Planner.tsx` → `PlannerInner.tsx` (744 Z.) mit `ReactFlowProvider` + ErrorBoundary; `PlannerShell` ist die Hülle                                                                                        |
| Geräteklassen             | **ein** DOM-Baum, drei Layouts: <768 Handy-Hülle (Kopf 48 px, 4 Ansichten, Fuß 56 px); 768–1279 Palette + Canvas + Inspector als Slide-over; ≥1280 dreispaltig (248 / 288–320 px)                                                           |
| State                     | `store/usePlannerStore` (Zustand, persistiert) mit `graphSlice` (1677 Z.), `uiSlice`, `persistence`; Undo/Redo als Graph-Snapshots, Limit 50 (`graphInternals.ts:146`)                                                                      |
| Canvas                    | `FlowCanvas.tsx` (1387 Z.): React Flow, Domänenfilter, Fokus-/Strompfad-Hervorhebung, Backbone-Gruppierung, MiniMap, Controls, Kontextmenü, Leerzustände, lazy BOM/Review                                                                   |
| Interaktionskonfiguration | zentral und **zeiger**abhängig, nicht breitenabhängig (`utils/flowInteraction.ts`): Touch = Pan auf Fläche, kein Scroll-Zoom, kein Doppeltipp-Zoom, `deleteKeyCode: null`; Maus = Wheel-Zoom, Shift-Auswahlrahmen, Strg/Cmd-Mehrfachauswahl |
| Chrome                    | Menüleiste (6 Menüs) + Werkzeugleiste + Statuszeile; **eine** Aktionsbeschreibung (`usePlannerActions`, 995 Z.) speist Menü, Leiste und `⋯`-Überlauf                                                                                        |
| Persistenz                | Autosave (debounced) nach localStorage, `SaveIndicator`, Wiederherstellungs-Snapshots bei Schreib-/Konfliktfehlern; Projektdatei `.json`, PNG-Export, Share-Link im URL-Hash                                                                |
| Design-Doku               | `docs/DESIGN-KONZEPT-2026-10/11`, `DARK-ENGINEERING-DESIGN-SYSTEM.md`, `UI-BASELINE.md`, `DESIGN-SYSTEM-OUTPUT.md`, `COMPONENT-REGISTRY.md`; Wächter `lib/designTokens.test.ts`                                                             |
| Tests                     | 30 Spec-Dateien in `tests/e2e/` (`planner-keyboard`, `planner-canvas-a11y`, `layout-geometry` 320–1920 px, `scroll-architecture`, `visual`, `persistence`, `project-file`, …), 4 Projekte (1440/768/375/Pixel 5), axe-Gate `critical        | serious` |

---

## 3. Schaltplan-Interaktionen (Audit B)

**Belegt funktionsfähig:** Hinzufügen per Klick/Tap/Tastatur/Geister-Drag; Pan und Zoom getrennt nach Zeigertyp; Pinch; Tap-to-Connect als zweistufiger Modus mit Rückmeldung und Abbruch beim zweiten Tap auf denselben Anschluss; Verbindungsregeln deny-by-default (`lib/connectionRules.ts`) inklusive Domänen-, Polaritäts- und Duplikatprüfung, zusätzlich im Schreibpfad (`graphSlice.ts:930`); Löschen nur mit Rückfrage und Undo; Kollisionsmarkierung; Feinverschiebung in 16-px-Schritten im Kontextmenü; Undo/Redo mit Koaleszenz von Tipp-Eingaben; Auswahl-Wiederherstellung nach Layout-Läufen; 44-px-Trefferflächen bei jedem Zoom (`app/globals.css:1130-1192`, `calc(44px / var(--planner-viewport-zoom))`).

**Nicht funktionsfähig oder riskant:** UX-001, UX-002, UX-003, UX-005, UX-006, UX-009, UX-010, UX-011. Zusätzlich fehlen Copy/Duplicate von Bauteilen (UX-020) und das Umhängen bestehender Verbindungen (UX-009) vollständig.

---

## 4. Informationsdarstellung (Audit C)

**Stark:** Befunde tragen `severity`, `status`, `ruleId`, `measuredValue`/`expectedValue`/`unit`, `source`, `remedy` und Details (Ströme, Pfad, Iz-Zerlegung). Die Warnzentrale unterscheidet ausdrücklich **Verletzung** von **Datenlücke** (`unverified`, `WarningCenter.tsx:88-110`) und formuliert die Folgezeile entsprechend. Der Wasserplan sagt sichtbar „keine Prüfung" statt „keine Fehler" (`PlannerStatusBar.tsx:130`). Legende und Kantenfarben stammen aus derselben Quelle wie die gemalten Leitungen (`Inspector.tsx:115-140`). Die frühere Einheiten-Dopplung („306 A A") ist behoben.

**Schwächen:** Statuszeile vollständig `aria-hidden` (UX-012); „Hinweis" trägt in Statuszeile und Warnzentrale unterschiedliche Bedeutung, „kritisch" bündelt `error` **und** `critical` (UX-016).

---

## 5. Responsive-Audit (Audit D)

Ohne Browser keine Messung; bewertet wurde die Layoutlogik gegen die geforderten Größen:

- **360×800 / 390×844:** Handy-Hülle (`PHONE_CHROME_QUERY = '(max-width: 767px), (max-height: 500px)'`). Genau eine Ansicht sichtbar, Canvas bleibt montiert und wird `inert` (`PlannerInner.tsx:645-650`); Fußziele 44 px; Werkzeugzone im Fluss, kein Overlay; Menüs als Blatt von unten; Safe-Area-Variablen. Toolbar bricht um statt zu scrollen (`PhoneCanvasTools.tsx:70-74`).
- **768×1024:** Palette 260 px + Canvas 508 px, Inspector als Slide-over; Ausgabegruppe der Werkzeugleiste wandert in `⋯`.
- **1024×768:** Desktop-Chrome, Canvas ≈ 764 px, Inspector nur als 320-px-Slide-over **über** dem Plan (UX-017).
- **1280×800 / 1440×900:** dreispaltig ab 1280; ab 1440 Ausgabegruppe als Symbole, Textlabels erst ab 1640, Speichertext ab 1980 — bei 1280–1439 liegen Prüfen/Stückliste/Export im `⋯`-Menü.
- **1920×1080:** volle Leiste; Chip-Reihe der Anzeigefilter erst ab 2048 px vollständig (bewusst, gemessen begründet).

Scroll-Architektur ist vorbildlich: `.planner-shell` = `100dvh`, Dokument scrollt nicht, Canvas `overscroll-behavior: contain`, Panels scrollen nur ihren Körper, Popover als Blatt (`globals.css:2990-3080`). Rest: Statuszeile behält `overflow-x: auto` bei versteckter Scrollbar (`globals.css:2414-2424`), obwohl der Inhalt per Rangfolge gestaffelt wird.

---

## 6. Design-System-Audit (Audit E)

- **Tokens:** Farben ausschließlich in `app/globals.css` (`:root`/`.dark`, Hex + `-rgb`-Zwillinge); Tailwind bindet über `rgb(var(--x) / <alpha-value>)`. Nur **3** Hex-Treffer in `components/**/*.tsx`, keiner im Planner.
- **Typografie:** Skala 12/13/14/16/20/24/32 zentral in `tailwind.config.ts`; Radius ≤ 4 px per Test erzwungen; Kontraste ≥ 4,5:1 (Text) bzw. 3:1 (grafische Objekte) per Test erzwungen (`lib/designTokens.test.ts`).
- **Abstände:** 4-px-Raster dokumentiert; im Planner nur 6 arbitrary-px-Werte (Spaltenbreiten 260/248 px, 10/11 px in Seal/WarningCenter).
- **Komponenten:** `cad-btn`, `cad-menu*`, `cad-panel*`, `cad-section`, `cad-statusbar` als gemeinsame Schicht; `ToolButton`, `OverflowMenu`, `MenuGroupList` einmal implementiert und von Menü **und** Werkzeugleiste genutzt — keine zweite Aktionsquelle.
- **Zustände:** `:hover`, `:active`, `:focus-visible` (2-px-Outline, Offset 1) durchgängig; `prefers-reduced-motion` global; Fokusfalle + Fokus-Rückgabe in `AccessibleDialog`.
- **Inkonsistenzen:** Kontextmenü ohne Pfeiltasten (UX-005), Sidebar-Listbox mit N Tab-Stops (UX-013), Inspector-Scrollcontainer als Tab-Stop (UX-014-Nebenbefund), Escape-Doppelwirkung (UX-014), Begriffsvermischung (UX-016).
- **CAD-Ästhetik:** konsequent — monochromatische Werkzeugpalette, Mono für Maße, 1-px-Regeln, Punktraster + 5er-Linien, Statuszeile mit Koordinaten, ein Akzent (`--oxide`), keine dekorativen Karten.

---

## 7. UX-Probleme in realen Abläufen (Audit F)

1. **Projekt anlegen:** kein Projektmanagement; „Neues Projekt" = Plan leeren (Rückfrage + Undo). Erstbesuch lädt ein Beispiel-Setup, der Assistent bietet drei Vorlagen.
2. **Erstes Bauteil:** Leerzustand mit CTA, Katalog mit Suche/Pfeiltasten — gut.
3. **Verbinden:** Ziehen oder zwei Taps, Rückmeldung im Meldungsplatz; Abbruch erzeugt aber einen Fehlertext (UX-002).
4. **Eigenschaften:** Inspector öffnet bei Auswahl, Felder validieren (`ValidatingInput`), Fehler als `role="alert"`; bei Mehrfachauswahl bricht das Modell (UX-001).
5. **Prüfung:** ein Einstieg mit einer Zahl, Verdikt + nächster Schritt, „Beheben" fokussiert das Element.
6. **Fehler verstehen:** zweistufig (Kurz + „Warum?"), Datenlücken als „ungeprüft".
7. **Speichern:** automatisch, Zustand sichtbar, `Strg+S` bestätigt; Schreibfehler als `role="alert"` + Wiederherstellungsliste — aber im Canvas-Stack (UX-008).
8. **Wiederöffnen:** derselbe Browser, derselbe Plan; ohne Export browsergebunden (UX-018).
9. **Weiterarbeiten:** Undo/Redo, Vorlagen, Layout, Auto-Wire-Review mit ausdrücklicher Bestätigung.
10. **Export:** PNG, `.json`-Projektdatei, Share-Link im Hash — vorhanden, Fehler werden gemeldet.

**Sackgassen:** keine gefunden. **Unnötige Klicks:** Verbindungsänderung (löschen + neu ziehen). **Ungefragte Aktionen:** Kollisions-Drop (UX-003). **Fehlendes Feedback:** Abbruch (UX-002).

---

## 8. Accessibility (Audit G)

**Vorhanden:** Canvas als fokussierbare Region mit deutschem `ariaLabelConfig`; Bauteil-Wrapper mit `role="group"`, `aria-roledescription="Bauteil"`, deutschem Namen und Auswahlzustand im Namen (`tests/e2e/planner-canvas-a11y.spec.ts:70-120`); Anschlüsse als `role="button"` mit Enter/Space und deutschem Label; nicht verbindbare Innen-Handles `aria-hidden` + `tabindex=-1`; Dialoge mit Fokusfalle, Escape-Stapel und Fokus-Rückgabe; Live-Region für Befunde; `prefers-reduced-motion`; axe-Gate auf 11 Routen, Canvas separat.

**Lücken:** Tabulator-Kaskade (UX-004), Kontextmenü (UX-005), Statuszeile ohne AT-Zugang (UX-012), Listbox-Semantik (UX-013), Alarm im `inert`-Teilbaum (UX-008), Escape-Doppelwirkung (UX-014). Ein **nicht-visueller Alternativweg** zur Topologie fehlt: Bauteile sind als Liste und Formular zugänglich, Verbindungen aber nur über den Canvas (und indirekt über die Stückliste). Das ist die größte konzeptionelle A11y-Lücke.

---

## 9. Performance (Audit H)

**Positiv:** `onlyRenderVisibleElements` ab 50 Knoten, `useShallow`-Selektoren, Identitätsverträge (`withNodeInteractionState`, `withBackboneGroup`, `keepIfSame`), Koordinaten ohne React-State (`textContent`), rAF-gebündelter MutationObserver, gecachte Pfad-Spannungsabfälle, Undo ohne Pixel-Schritte, Lazy-Chunks für BOM/Review.

**Risiko (UX-007):** Jede Drag-Position geht in den Store (`graphSlice.ts:391`), damit ändert sich `nodes` pro Frame → Verifikationsbericht + Live-Warnungen + Domänenwarnungen rechnen pro Frame, `PlannerInner.tsx:126-128` schreibt pro Frame `setPlannerErrors`, und `translateExtent`, Designatoren, Fokus-Hervorhebung, Filter und Gruppierung laufen mit. Bei 100 Bauteilen/300 Kanten der wahrscheinlichste Ruckelpfad — **nicht gemessen**.

---

## 10. Browser-Testprotokoll

**Vorgesehen (in der Audit-Umgebung nicht ausführbar):**

```bash
npm ci
npm run e2e:install            # Chromium
npm run build                  # statischer Export nach ./out
npx playwright test            # alle vier Projekte
npx playwright test tests/e2e/planner-keyboard.spec.ts --project=desktop-1440
npx playwright test tests/e2e/layout-geometry.spec.ts  --project=desktop-1440
npx playwright test tests/e2e/mobile-views.spec.ts     --project=touch-pixel5
```

`playwright.config.ts` prüft den gebauten Export über `scripts/e2e/static-server.mjs`; Projekte `desktop-1440`, `tablet-768`, `mobile-375`, `touch-pixel5`; `layout-geometry` fährt zusätzlich 320×640 … 1920×1080, `mobile-views` 360×780/390×844/430×932/844×390/852×393.

**Nicht geprüft:** Konsole, Netzwerk, Überlappungen, Scroll-Verhalten, Dialoge, Formularzustände. Die Testdateien belegen, welche Eigenschaften das Team als Vertrag ansieht — nicht, dass sie aktuell grün sind.

**Offene Messaufträge:** UX-006 (Long-Press vs. Drag am Gerät), UX-007 (Drag-Frame-Zeit bei 100/300), UX-008 (Alarm in allen vier Handy-Ansichten), UX-017 (Canvas-Breite bei 1024 mit Inspector).

---

## 11. Findings

Format: Titel · Schweregrad · Confidence · Komponente · Datei/Zeilen · Viewport/Ablauf · Problem · Erwartet · Tatsächlich · Reproduktion · Auswirkung · Ursache · Korrektur · Erforderlicher Test.
**Funktionsfehler:** UX-001 … UX-008. **Design-/Konsistenz-/Codequalität:** UX-009 … UX-020.

### UX-001 — Mehrfachauswahl: Rückfrage nennt ein Bauteil, gelöscht wird die ganze Auswahl

- **Schweregrad:** Hoch (Funktionsfehler, datenverlustfähig) · **Confidence:** hoch (Code)
- **Komponente:** `Inspector` / `PlannerInspector` / `deleteSelected`
- **Datei/Zeilen:** `components/Inspector.tsx:288-310` (Knoten), `:384-400` (Leitung), `components/planner/PlannerInspector.tsx:121` (`onDelete={deleteSelected}`), `store/slices/graphSlice.ts:554-600`, Mehrfachauswahl: `components/planner/utils/flowInteraction.ts:135`
- **Viewport/Ablauf:** ≥768 px, Strg/Cmd+Klick auf zwei Bauteile → Inspector → „Löschen"
- **Problem:** Der Inspector liest nur `selectedNodes.at(0)` (`PlannerInspector.tsx:55-60`); die Rückfrage lautet „„Batterie" wirklich löschen?", der Handler ist `deleteSelected()` und entfernt alle markierten Knoten und Kanten.
- **Erwartet:** Entweder Mehrfachansicht mit Anzahl („3 Elemente ausgewählt") und Rückfrage mit Anzahl, oder Löschung ausschließlich des genannten Elements.
- **Tatsächlich:** Bestätigung für ein Element, Löschung der gesamten Auswahl inklusive angeschlossener Leitungen.
- **Reproduktion:** Zwei Bauteile mit Strg anklicken, Inspector öffnen, „Löschen" → „Fortfahren".
- **Auswirkung:** Unerwarteter Verlust mehrerer Bauteile samt Kabeldaten (per Undo heilbar) und Beschädigung des Vertrauens in jede Rückfrage.
- **Ursache:** Signatur `onDelete?: (nodeId?: string) => void` (`Inspector.tsx:51`) ist mit einer parameterlosen Sammelaktion belegt; die übergebene ID wird ignoriert.
- **Korrektur:** `onDeleteSelected()` und `onDeleteNode(id)` trennen; bei `selectedNodes.length > 1` Mehrfachansicht mit Anzahl; Bestätigungstext aus der Auswahl generieren.
- **Erforderlicher Test:** E2E `desktop-1440`: Strg-Klick auf 2 Knoten → Inspector-Text enthält „2"; Löschen entfernt genau die bestätigte Menge. Unit-Test, der eine Einzel-Löschung über den Inspector bei Mehrfachauswahl ausschließt.

### UX-002 — Abbruch eines Verbindungsversuchs erzeugt eine Fehlermeldung

- **Schweregrad:** Mittel (Funktionsfehler) · **Confidence:** hoch
- **Komponente:** `FlowCanvas` (`onConnectStart`/`onConnectEnd`)
- **Datei/Zeilen:** `components/planner/FlowCanvas.tsx:1149-1161`, `:1070-1076`
- **Viewport/Ablauf:** alle; Anschluss ziehen und auf leerer Fläche loslassen
- **Problem:** `onConnectEnd` prüft nur `connectionAttempt.current`; jeder nicht zustande gekommene Zug — auch ein bewusster Abbruch — meldet „Diese Verbindung ist nicht möglich. Prüfe Spannung, Polung und Richtung; möglicherweise besteht die Verbindung bereits."
- **Erwartet:** Abbruch = neutrale Meldung („Verbindung abgebrochen") oder keine; nur fachlich abgelehnte Verbindungen erhalten den Fehlertext.
- **Tatsächlich:** Abbruch und Regelverstoß sind ununterscheidbar und erscheinen als Fehler.
- **Reproduktion:** Am Battery-Plus ziehen, über leerem Raster loslassen.
- **Auswirkung:** Falsche Fehler beim Explorieren; die Warnsemantik des Produkts wird entwertet.
- **Ursache:** Ein einzelnes Boolean für „Versuch läuft", kein Ergebnisstatus.
- **Korrektur:** Zustand `{ startedAt, connected, rejected }`; `handleConnect` setzt `connected`; `onConnectEnd` unterscheidet drei Fälle.
- **Erforderlicher Test:** E2E: Drag auf leere Fläche → Meldungsplatz enthält **nicht** „nicht möglich"; Drag auf inkompatiblen Anschluss → enthält den Fehlertext.

### UX-003 — Bauteil springt nach dem Loslassen an eine andere Stelle

- **Schweregrad:** Mittel (Funktionsfehler/Interaktion) · **Confidence:** hoch
- **Komponente:** `FlowCanvas.handleNodeDragStop`
- **Datei/Zeilen:** `components/planner/FlowCanvas.tsx:1014-1050`, `store/slices/graphSlice.ts:1381-1393`
- **Viewport/Ablauf:** alle; Bauteil bewusst dicht an ein anderes ziehen
- **Problem:** Überlappt der Zielzustand, wird die Position automatisch auf `findNearestFreePosition` gesetzt und als Positions-Change nachgeschoben.
- **Erwartet:** Der Nutzer entscheidet über die Position; Überlappung ist ein Hinweis (Kollisionsfarbe existiert), kein Eingriff.
- **Tatsächlich:** Das Bauteil springt weg, teils weit, mit Toast „wurde auf eine freie Stelle verschoben".
- **Reproduktion:** Zwei Bauteile übereinanderziehen und loslassen.
- **Auswirkung:** Kontrollverlust auf der zentralen Fläche; in engen Bereichen praktisch unbrauchbar; der Nutzer merkt nicht, dass Undo nötig wäre.
- **Ursache:** Kollisionsauflösung hängt an `onNodeDragStop` statt an einer expliziten Aktion.
- **Korrektur:** Überlappung zulassen und markieren; „Überlappungen auflösen" als Menüaktion mit Undo.
- **Erforderlicher Test:** E2E: Knoten auf Knoten ziehen → Position bleibt exakt, `colliding`-Klasse gesetzt, keine automatische Positionsänderung.

### UX-004 — Tabulator-Kaskade: jeder Anschlusspunkt ist ein Tab-Stop

- **Schweregrad:** Mittel (Barrierefreiheit) · **Confidence:** hoch
- **Komponente:** `useAccessibleHandles`
- **Datei/Zeilen:** `components/planner/FlowCanvas.tsx:222-245` (`handle.tabIndex = 0`, `role=button` je Handle); Tiefenbeleg: `tests/e2e/planner-keyboard.spec.ts:36-40` (bis 120 Tabs zur Suche), `:73-79` (bis 240 Tabs)
- **Viewport/Ablauf:** Tastaturbetrieb, Plan mit ≥5 Bauteilen
- **Problem:** Jeder verbindbare Anschluss ist ein eigener Tab-Stopp; 5 Bauteile à 4 Anschlüsse ergeben 20+ Stopps zwischen den Karten.
- **Erwartet:** Ein Tab-Stopp pro Bauteil; Anschlüsse über Pfeiltasten/„Verbindungsmodus" (roving tabindex) oder als Liste im Inspector.
- **Tatsächlich:** Lineare Kaskade; die eigenen Tests kodifizieren die Tiefe.
- **Reproduktion:** Nur Tastatur: von der Suche Richtung Canvas tabben und zählen.
- **Auswirkung:** Tastatur- und Screenreader-Nutzer brauchen Dutzende Schritte pro Aktion.
- **Ursache:** DOM-Attribute pro Handle ohne Fokusmodell.
- **Korrektur:** `tabIndex=-1` im Normalmodus; Tab auf dem Knoten öffnet Anschlüsse (Pfeiltasten), Escape verlässt den Modus; zusätzlich Anschlussliste im Inspector.
- **Erforderlicher Test:** E2E: „Tab-Stopps im Canvas ≤ Knoten + Leitungen + 1"; Tastaturtest erreicht einen Anschluss in ≤6 Schritten.

### UX-005 — Kontextmenü: keine Pfeiltasten, kein Fokus-Rückweg, ungültige ARIA-Struktur

- **Schweregrad:** Mittel (Barrierefreiheit/Konsistenz) · **Confidence:** hoch
- **Komponente:** `CanvasContextMenu`
- **Datei/Zeilen:** `components/planner/ui/CanvasContextMenu.tsx:60-66` (Fokus auf ersten Button, kein Return-Fokus), `:150-160` (`role="menu"` ohne `onKeyDown`), `:170-230` (`role="group"` + `<p>` innerhalb `role="menu"`); Vergleich: `ui/menuKeyboard.ts` (von Menüleiste und `⋯` genutzt)
- **Viewport/Ablauf:** Rechtsklick auf Bauteil, Tastatur
- **Problem:** Innerhalb des Menüs navigiert nur Tab; Pfeiltasten wirken nicht; Escape schließt, der Fokus fällt auf `body`; Kind-Elemente mit `role="group"`/Text sind in `menu` unzulässig.
- **Erwartet:** Pfeil-/Home-/End-Navigation wie in den anderen Menüs, Fokus zurück auf das auslösende Element, `role="menu"` nur mit `menuitem`/`separator`.
- **Tatsächlich:** Drei verschiedene Tastaturkonventionen in derselben Anwendung.
- **Reproduktion:** Kontextmenü per Rechtsklick öffnen, Pfeil-unten drücken.
- **Auswirkung:** Orientierungsverlust für Tastaturnutzer, inkonsistente Menüstruktur für Screenreader.
- **Ursache:** Eigenimplementierung ohne `handleMenuKeyDown`; keine Fokus-Speicherung.
- **Korrektur:** `handleMenuKeyDown` wiederverwenden, `returnFocus`-Ref beim Öffnen merken, Feinverschiebe-Block strukturell aus dem Menü lösen.
- **Erforderlicher Test:** E2E: Rechtsklick → ArrowDown fokussiert nächsten Eintrag; Escape → Fokus wieder auf dem Knoten; axe ohne `aria-required-children`-Verstoß.

### UX-006 — Long-Press und Node-Drag überlappen (Touch)

- **Schweregrad:** Mittel · **Confidence:** mittel (Schwellen im Code belegt, Wirkung nicht am Gerät geprüft)
- **Komponente:** `useTouchContextMenu`, `flowInteraction`
- **Datei/Zeilen:** `components/planner/hooks/useTouchContextMenu.ts:46-57,62-66` (500 ms, Abbruch erst > 10 px); `components/planner/utils/flowInteraction.ts:90` (`nodeDragThreshold: 4`)
- **Viewport/Ablauf:** Tablet/Handy; Finger ruht auf einer Karte und zittert 5–9 px
- **Problem:** 4 px starten den Node-Drag, 10 px brechen den Long-Press ab — dazwischen startet ein Drag **und** das Kontextmenü öffnet sich mitten in der Bewegung.
- **Erwartet:** Long-Press nur ohne Drag-Start, oder Menü erst nach dem Loslassen.
- **Tatsächlich:** Beide Gesten können parallel greifen.
- **Reproduktion:** Auf Touch-Gerät Karte halten und minimal verziehen.
- **Auswirkung:** Menü über dem Plan während des Verschiebens; „Löschen" liegt darin.
- **Ursache:** Zwei unabhängige Listener mit überlappenden Toleranzen.
- **Korrektur:** Long-Press-Timer beim `onNodeDragStart` abbrechen (Event statt Distanz), Toleranz an `nodeDragThreshold` koppeln.
- **Erforderlicher Test:** Touch-E2E: `pointerdown` + 6 px `pointermove` über 600 ms → **kein** Menü, Drag gestartet.

### UX-007 — Validierung und Befund-Sync rechnen bei jedem Drag-Frame

- **Schweregrad:** Mittel (Performance) · **Confidence:** mittel (Kette im Code belegt, Wirkung nicht gemessen)
- **Komponente:** Store → Validierung → Shell
- **Datei/Zeilen:** `store/slices/graphSlice.ts:351-430`; `components/planner/hooks/usePlannerValidation.tsx:47-77`; `components/planner/hooks/useLiveValidation.ts:233`; `components/PlannerInner.tsx:126-128`; abgeleitete Canvas-Ketten `components/planner/FlowCanvas.tsx:840-1010`
- **Viewport/Ablauf:** großer Plan (≥50 Knoten) beim Ziehen
- **Problem:** Jede Positionsänderung erzeugt neue `nodes`; daraus folgen Verifikationsbericht, Live-Warnungen, `domainWarnings`, ein Store-Schreibvorgang pro Frame sowie Neuberechnung von `translateExtent`, Designatoren, Fokus-Hervorhebung, Filter und Gruppierung.
- **Erwartet:** Während des Drags nur Geometrie aktualisieren, fachliche Auswertung entkoppeln.
- **Tatsächlich:** Vollständige Regel-Engine pro Frame.
- **Reproduktion:** 100-Bauteile-Plan (z. B. `knownPlans/complex.json`), Knoten ziehen, Profil aufnehmen.
- **Auswirkung:** Ruckeln und Eingabeverzögerung in der Kerninteraktion; Skalierungsziel M11-9 (100/300 ≤ 16 ms) gefährdet.
- **Ursache:** Position ist Teil der Graph-Identität; `useMemo`-Grenzen liegen auf `nodes`/`edges`.
- **Korrektur:** Drag-Position transient im Canvas halten und erst bei `onNodeDragStop` in den Store schreiben (oder Positionsänderungen identitätsstabil machen); Validierung debouncen.
- **Erforderlicher Test:** Perf/E2E: 100 Knoten, Drag über 2 s, p95 Frame ≤ 16 ms; Zählregression „`verificationReportFor` ≤ 1 pro Drag".

### UX-008 — Speicher-/Konfliktalarm liegt im `inert`-Teilbaum des Handys

- **Schweregrad:** Mittel (Feedback/Barrierefreiheit) · **Confidence:** mittel-hoch
- **Komponente:** `FlowCanvas` (Save-Failure-Alert, `RecoverySnapshotsPanel`)
- **Datei/Zeilen:** `components/planner/FlowCanvas.tsx:1084-1097`, `:1140`; `components/PlannerInner.tsx:645-650` (`inert` + `aria-hidden` auf der Fläche)
- **Viewport/Ablauf:** <768 px; Ansicht „Bauteile"/„Mehr" aktiv; Speichern schlägt fehl (Quota, Konflikt, privater Modus)
- **Problem:** `role="alert"` und Wiederherstellungsliste hängen im Canvas-Stack; solange eine andere Ansicht oder ein Blatt offen ist, sind sie `inert` und `aria-hidden` — der Alarm wird weder angezeigt noch vorgelesen.
- **Erwartet:** Speicherzustand ist Teil der Hülle (wie der Meldungsplatz), in jeder Ansicht sichtbar und angekündigt.
- **Tatsächlich:** Warnung existiert nur im Schaltplan-Tab.
- **Reproduktion:** Handy-Viewport, Schreiben mit `QuotaExceededError` blockieren, in „Bauteile" bleiben.
- **Auswirkung:** Der Nutzer arbeitet weiter, obwohl nichts gespeichert wird.
- **Ursache:** Alert wurde am Canvas verortet, die Hülle ist geräteklassenabhängig.
- **Korrektur:** Save-Failure-/Recovery-UI als Geschwister von `PlannerMessageSlot` in `PlannerShell` verschieben; `role="alert"` beibehalten.
- **Erforderlicher Test:** E2E mobile-375: Schreibfehler simulieren → Alert in allen vier Ansichten sichtbar (`elementFromPoint` trifft sich selbst).

### UX-009 — Verbindungen lassen sich nicht bearbeiten, nur löschen und neu ziehen

- **Schweregrad:** Mittel (Designlücke) · **Confidence:** hoch
- **Komponente:** `EdgeInspector`, `CanvasContextMenu`
- **Datei/Zeilen:** `components/inspector/EdgeInspector.tsx` (761 Z., keine Endpunkt-/Umhäng-Funktion); `components/planner/ui/CanvasContextMenu.tsx:96-140` (nur Ansehen/Löschen)
- **Ablauf:** Verbraucher soll von Sammelschiene A nach B
- **Problem:** Es gibt keinen Befehl „Verbindung umhängen"; der Weg ist Löschen + Neuziehen.
- **Erwartet:** Endpunkt am Handle umstecken (CAD-Standard), Kabeldaten bleiben erhalten.
- **Tatsächlich:** Querschnitt, Länge, Sicherung, Verlegebedingungen und `intent` gehen verloren.
- **Auswirkung:** Mehrklicks und Datenverlust bei jedem Umplanen — dem häufigsten Vorgang im Planungsalltag.
- **Ursache:** Kein `reconnect`-Pfad (React Flow bietet `onReconnect`), Store ohne `reconnectEdge`.
- **Korrektur:** `onReconnect*` + `reconnectEdge(id, connection)` mit History-Schritt; zusätzlich „Anderen Anschluss wählen" im Inspector.
- **Erforderlicher Test:** E2E: Verbindung am Zielhandle auf ein anderes Bauteil ziehen → gleiche Kanten-ID und gleiche `data`; Undo stellt den alten Endpunkt her.

### UX-010 — Toter HTML5-Drag-&-Drop-Pfad neben dem echten Pointer-Drag

- **Schweregrad:** Niedrig (Codequalität/Konsistenz) · **Confidence:** hoch
- **Komponente:** `usePlannerDragDrop`, `graphSlice.onDrop`, `sidebar/drag.ts`
- **Datei/Zeilen:** `store/slices/graphSlice.ts:1335-1357` (liest `application/reactflow`), `components/planner/hooks/usePlannerDragDrop.ts:10-28`, `components/sidebar/drag.ts:48-100` (Pointer-Ghost, `custom-node-drop`); kein `dataTransfer.setData`/`draggable` im Projekt (grep)
- **Problem:** `onDragOver`/`onDrop` am `ReactFlow` können nie feuern; die Kachel verspricht mit `lg:cursor-grab` natives DnD, liefert aber einen eigenen Ghost.
- **Erwartet:** Eine Drag-Implementierung; der tote Pfad ist entfernt.
- **Tatsächlich:** Zwei Mechanismen, einer unerreichbar.
- **Auswirkung:** Kein direkter Nutzerschaden, aber Reparaturen landen leicht am falschen Pfad.
- **Ursache:** Migration unvollständig abgeschlossen.
- **Korrektur:** `onDrop`/`onDragOver` entfernen oder Kachel auf echtes HTML5-DnD umstellen; Test auf „genau ein Pfad".
- **Erforderlicher Test:** Unit: Katalog-Drag erzeugt genau einen Knoten; kein `dragover`-Listener mehr am Pane (bzw. E2E für den neuen Pfad).

### UX-011 — Verwaister Tap-Connect-Anschluss nach Löschen/Vorlagenwechsel

- **Schweregrad:** Niedrig · **Confidence:** hoch
- **Komponente:** `graphSlice` (`deleteSelected`, `applyTemplate`)
- **Datei/Zeilen:** `store/slices/graphSlice.ts:554-600` (kein `firstTappedHandle: null`), im Gegensatz zu `undo`/`redo` `:1548-1604` und `importProject` `:1640-1660`
- **Problem:** Wird der gewählte erste Anschluss gelöscht, zeigt `firstTappedHandle` auf eine nicht existierende ID; die DOM-Markierung verschwindet, der Zustand nicht.
- **Erwartet:** Jede Graph-Ersetzung/-Löschung räumt den Verbindungsmodus.
- **Tatsächlich:** Der nächste Anschluss-Klick versucht eine Verbindung gegen einen Geist und meldet einen Fehler.
- **Auswirkung:** Seltener, aber verwirrender Fehler nach Löschen im Verbindungsmodus.
- **Ursache:** Reset nur an drei von fünf Mutationsstellen.
- **Korrektur:** Reset in eine gemeinsame `withHistory`-Hilfe oder in `onSelectionChange` ziehen.
- **Erforderlicher Test:** Unit: `deleteSelected` mit gesetztem `firstTappedHandle` → `null`.

### UX-012 — Statuszeile ist für Hilfstechnik vollständig unsichtbar

- **Schweregrad:** Niedrig · **Confidence:** hoch
- **Komponente:** `PlannerStatusBar`
- **Datei/Zeilen:** `components/planner/ui/PlannerStatusBar.tsx:66-72` (`aria-hidden="true" role="presentation"`), `app/globals.css:2414-2424` (`overflow-x: auto`, Scrollbar versteckt)
- **Problem:** Umfang, Zoom, Raster, Snap und Prüfzusammenfassung existieren nur visuell; die Begründung „redundant" trifft für Zoom/Raster/Snap nicht zu.
- **Erwartet:** Zoom und Prüfstatus zugänglich (z. B. `aria-live="polite"`), keine unsichtbare horizontale Scrollfläche.
- **Tatsächlich:** `aria-hidden` über allem.
- **Auswirkung:** Screenreader-Nutzer kennen weder Zoomstufe noch Planumfang.
- **Ursache:** Pauschale Stummschaltung statt gezielter Auswahl.
- **Korrektur:** Nur die Koordinaten (`pointermove`) stummschalten, Rest semantisch auszeichnen; `overflow: hidden`.
- **Erforderlicher Test:** RTL: Statuszeile nicht `aria-hidden`; Zoomänderung löst genau eine Ansage aus.

### UX-013 — Katalog nutzt `listbox` mit N Tab-Stopps und `role="option"` auf `<button>`

- **Schweregrad:** Niedrig (A11y) · **Confidence:** hoch
- **Komponente:** `Sidebar`, `CategorySection`, `ComponentTile`
- **Datei/Zeilen:** `components/sidebar/CategorySection.tsx:56-58`, `components/sidebar/ComponentTile.tsx:44-49`
- **Problem:** Die APG-Listbox verlangt einen Tab-Stopp mit `aria-activedescendant`; hier ist jede Zeile fokussierbar und zugleich `option` (Rollenkonflikt mit Button-Semantik).
- **Erwartet:** Echte Listbox (ein Tab-Stopp, Pfeiltasten) oder normale Buttons in einer Liste.
- **Auswirkung:** Screenreader sagen „Option" und erwarten andere Tastaturbefehle; lange Tab-Reihenfolge.
- **Ursache:** Semantik für einen Test eingeführt, Tastaturmodell blieb Button-basiert.
- **Korrektur:** Auf `role="list"`/`button` zurückbauen (funktioniert bereits) oder Listbox konsequent implementieren.
- **Erforderlicher Test:** axe ohne `aria-required-children`/`nested-interactive`; Tab-Stopp-Zählung im Katalog.

### UX-014 — Escape schließt Menü **und** hebt die Canvas-Auswahl auf

- **Schweregrad:** Niedrig · **Confidence:** mittel-hoch
- **Komponente:** `PlannerInner` (globaler Key-Handler), `CanvasContextMenu`
- **Datei/Zeilen:** `components/PlannerInner.tsx:361-380` (nur `[role="dialog"]` wird ausgenommen), `components/planner/ui/CanvasContextMenu.tsx:45-53`
- **Problem:** Beide Listener hören auf `document`; Escape im offenen Kontextmenü löscht zusätzlich die Auswahl und schließt den Inspector.
- **Erwartet:** Escape wirkt auf die oberste Ebene (Menü), Auswahl bleibt.
- **Auswirkung:** Nach jedem Menü-Abbruch ist die Auswahl weg.
- **Ursache:** Kein Overlay-Vorrang für Menüs.
- **Korrektur:** Menü im vorhandenen `overlay`-Store registrieren und im Escape-Handler priorisieren.
- **Erforderlicher Test:** E2E: Knoten wählen, Rechtsklick, Escape → Auswahl bleibt, Menü zu.

### UX-015 — Dokumentweiter Entf-Handler ignoriert den Fokuskontext

- **Schweregrad:** Niedrig · **Confidence:** hoch
- **Komponente:** `PlannerInner`
- **Datei/Zeilen:** `components/PlannerInner.tsx:341-360` (Ausnahme nur `input/textarea/select/contenteditable`)
- **Problem:** Liegt der Fokus auf einem Werkzeugleisten- oder Fußleistenknopf, öffnet Entf trotzdem die Löschbestätigung für die Canvas-Auswahl.
- **Erwartet:** Löschen nur bei Fokus im Canvas/Kontextmenü.
- **Auswirkung:** Unerwartete Rückfrage mitten in einer anderen Tätigkeit.
- **Ursache:** Handler am `document` ohne Fokus-Scope.
- **Korrektur:** Auf `.react-flow`/`planner-canvas-column` prüfen; Kürzel im Overlay präzisieren.
- **Erforderlicher Test:** E2E: Fokus auf „Rückgängig", Entf → kein Dialog; Fokus im Canvas, Entf → Dialog.

### UX-016 — „Hinweis", „ungeprüft" und „kritisch" tragen unterschiedliche Bedeutungen

- **Schweregrad:** Niedrig (Informationsdarstellung) · **Confidence:** hoch
- **Komponente:** `PlannerStatusBar`, `WarningCenter`
- **Datei/Zeilen:** `components/planner/ui/PlannerStatusBar.tsx:33-48` (`criticalCount` = `error` + `critical`, `hintCount` = `info`), `components/planner/ui/WarningCenter.tsx:88-110` (Datenlücke ≠ Verletzung)
- **Problem:** „Hinweis" ist in der Statuszeile Restkategorie, in der Warnzentrale eine von drei Stufen; „kritisch" bündelt zwei Schweregrade.
- **Erwartet:** Eine Begriffsfamilie (z. B. „Fehler / Warnung / Datenlücke") an allen drei Orten.
- **Auswirkung:** Sicherheitsrelevante Einstufungen wirken unschärfer als die Engine rechnet.
- **Ursache:** Anzeige-Vokabular wuchs getrennt von der Engine-Stufenlogik.
- **Korrektur:** Labels aus einer Mapping-Tabelle (`TYPE_STYLES`) ableiten, Statuszeile darauf beziehen.
- **Erforderlicher Test:** RTL: `error`-Befund → Statuszeile nennt „Fehler", nicht „kritisch".

### UX-017 — Tablet 1024: Eigenschaften verdecken den Plan (Designverbesserung)

- **Schweregrad:** Niedrig–Mittel · **Confidence:** hoch (CSS-Logik)
- **Komponente:** Inspector-Slide-over
- **Datei/Zeilen:** `components/PlannerInner.tsx:465-480` (`md:fixed md:w-80` + Backdrop), Begründung im Kommentar `:82-90`
- **Ablauf:** 1024×768, Bauteil auswählen, Werte ändern
- **Problem:** Zwischen 1024 und 1279 px ist der Inspector ein 320-px-Overlay mit Backdrop; der Plan ist beim Editieren unsichtbar.
- **Erwartet:** Produktive Tablet-Planung: andockbarer schmaler Inspector, mindestens ohne Blockade des Canvas.
- **Auswirkung:** Iterieren zwischen Wert und Bild kostet jedes Mal zwei Klicks.
- **Ursache:** Bewusste Entscheidung (600-px-Canvas-Garantie) ohne Tablett-Alternative.
- **Korrektur:** Ab 1024 px Inspector ohne Backdrop (Canvas ~440 px) oder Overlay ohne Klickblockade plus „anheften".
- **Erforderlicher Test:** E2E 1024×768: Inspector offen → Canvas per Klick erreichbar; Canvas-Breite ≥ 400 px.

### UX-018 — Ein Plan pro Browser, kein Projektbegriff (Designverbesserung)

- **Schweregrad:** Niedrig · **Confidence:** hoch
- **Datei/Zeilen:** `store/slices/persistence.ts` (ein Storage-Key), `components/planner/hooks/usePlannerActions.ts:548-580` (Projekt nur als `.json`)
- **Problem:** „Neues Projekt" bedeutet „aktuellen Plan leeren"; keine Liste, keine Namen, kein Duplizieren; der Plan ist an den Browser gebunden.
- **Erwartet:** Sichtbarer, editierbarer Projektname + „Als Kopie speichern"; mittelfristig Multi-Plan.
- **Auswirkung:** Vergleichsvarianten (Winter/Sommer, 200/400 Ah) erfordern Export/Import von Hand.
- **Ursache:** Produktentscheidung (Multi-Plan freigabepflichtig, `AGENTS.md §8`).
- **Korrektur:** `projectName` editierbar machen, mehrere Slots im localStorage mit Auswahl.
- **Erforderlicher Test:** E2E: zwei Pläne anlegen/wechseln, keiner überschreibt den anderen.

### UX-019 — Handy startet in „Bauteile", Canvas ist `inert`, Ansicht wird nicht gemerkt (Designverbesserung)

- **Schweregrad:** Niedrig · **Confidence:** hoch
- **Datei/Zeilen:** `components/PlannerInner.tsx:105-113` (`useState<PhoneView>('bauteile')`, bewusst nicht persistiert), `:645` (`inert`)
- **Problem:** Wer mit einem fertigen Plan zurückkehrt, landet auf einer Textliste; der Schaltplan ist einen Tab entfernt und bis dahin nicht bedienbar.
- **Erwartet:** Bei vorhandenem Plan „Schaltplan" als Startansicht; leere Pläne weiterhin „Bauteile".
- **Auswirkung:** Zusatzschritt bei jedem Öffnen; das Kernprodukt bleibt beim Einstieg unsichtbar.
- **Ursache:** Spezifikationsentscheidung ohne Fallunterscheidung „Plan vorhanden".
- **Korrektur:** Initialview abhängig von `nodes.length > 0`.
- **Erforderlicher Test:** E2E mobile: Plan mit 2 Bauteilen → Startansicht „schaltplan"; leerer Plan → „bauteile".

### UX-020 — Kein Duplizieren/Kopieren von Bauteilen (Designverbesserung)

- **Schweregrad:** Niedrig · **Confidence:** hoch (grep ohne Treffer)
- **Problem:** Wiederkehrende Verbraucher (5× LED, 3× USB) müssen je einzeln aus dem Katalog geholt und benannt werden.
- **Erwartet:** Strg+D/„Duplizieren" im Kontextmenü, Einfügen am Zeiger mit Versatz.
- **Auswirkung:** Bei realen Plänen (10–20 Verbraucher) erhebliche Mehrarbeit.
- **Ursache:** Kein Copy-Paste-Modell im Graph-Slice.
- **Korrektur:** `duplicateSelected()` mit neuer ID, Designator-Neuvergabe, History-Schritt.
- **Erforderlicher Test:** E2E: Bauteil duplizieren → 2 Knoten, neue ID, kein Designator-Konflikt; Undo entfernt die Kopie.

---

## 12. Findings nach Schweregrad

| Schweregrad            | IDs                                                            |
| ---------------------- | -------------------------------------------------------------- |
| **Hoch**               | UX-001                                                         |
| **Mittel**             | UX-002, UX-003, UX-004, UX-005, UX-006, UX-007, UX-008, UX-009 |
| **Niedrig**            | UX-010, UX-011, UX-012, UX-013, UX-014, UX-015, UX-016, UX-017 |
| **Designverbesserung** | UX-017, UX-018, UX-019, UX-020                                 |

Funktionale Defekte: UX-001 … UX-008. Ab UX-009: Design-, Konsistenz- und Codequalitätsbefunde.

---

## 13. Priorisierte Handlungsempfehlungen

1. **UX-001 beheben** — einziger datenverlustfähiger Defekt, kleiner Eingriff, hohe Wirkung. Zuerst Regressionstest, dann Trennung von Einzel- und Sammellöschung.
2. **UX-002 + UX-011** — Rückmeldungswahrheit: Abbruch von Fehler trennen, Verbindungsmodus bei Graph-Ersetzung rücksetzen.
3. **UX-003** — Positionshoheit zurückgeben; Kollision nur markieren.
4. **UX-007 messen, dann entkoppeln** — Profil mit 100/300, Drag-Position transient halten; keine Optimierung auf Verdacht.
5. **A11y-Paket UX-004 + UX-005 + UX-008** — Tastaturmodell für Anschlüsse, Kontextmenü auf `handleMenuKeyDown` + Fokus-Rückgabe, Alarm in die Hülle; danach axe- und Tastatur-Suite erweitern.
6. **Browser-Protokoll ausführen** (§10) und die Befunde mit „Confidence: mittel" (UX-006, UX-007, UX-008) bestätigen oder verwerfen.
7. **UX-009 (Reconnect)** als nächstes Feature — größter Alltagsgewinn nach den Defekten.
8. **UX-018/UX-019** als kleine UX-Gewinne, **UX-020** als Komfort.

---

## 14. Abschließende Bewertung

**SIGNIFICANT UX / FRONTEND ISSUES**

Begründung, ausschließlich auf reproduzierbaren Befunden:

- **UX-001** ist ein aus dem Code zweifelsfrei ableitbarer Destruktionsfehler: Die Bestätigung beschreibt ein Element, die Ausführung löscht die gesamte Auswahl (`Inspector.tsx:300` gegen `PlannerInspector.tsx:121` + `graphSlice.ts:554`). In einem Planungswerkzeug ist eine irreführende Löschbestätigung kein Schönheitsfehler.
- Dazu drei weitere Funktionsfehler im Kernablauf (falscher Fehler beim Verbindungsabbruch, erzwungenes Umpositionieren, verwaister Verbindungsmodus), eine Tabulator-Kaskade, die den Canvas für Tastaturnutzer praktisch unbedienbar macht, und ein Speicheralarm, der auf dem Handy im `inert`-Teilbaum verschwindet.
- Gleichzeitig ist die Substanz gut: zentrale Tokens mit Kontrastwächter, konsistente CAD-Ästhetik, echte Undo/Redo-Semantik, 44-px-Trefferflächen über alle Zoomstufen, eine einzige Aktionsquelle für Menü/Werkzeugleiste/Überlauf, ein einziger Meldungsplatz und ein umfangreiches E2E-/axe-Instrumentarium. Deshalb **nicht** „CRITICAL INTERACTION DEFECTS" und **nicht** „PRODUCTION-READY UX".
- **„USABLE WITH LIMITATIONS" wurde bewusst nicht gewählt**, weil UX-001 die Rückfrage-Semantik des gesamten Produkts beschädigt und die Tastaturbedienung des Alleinstellungsmerkmals ausbremst — beides gehört vor eine Freigabe behoben.
- **Vorläufigkeitsvorbehalt:** Die Note stützt sich auf statische Evidenz. Nach einem Lauf von `planner-keyboard`, `planner-canvas-a11y`, `layout-geometry` und `scroll-architecture` auf `desktop-1440`, `tablet-768`, `mobile-375` und `touch-pixel5` ist sie zu bestätigen — oder auf „USABLE WITH LIMITATIONS" anzuheben, falls UX-001 im gebauten Export nicht reproduzierbar ist.
