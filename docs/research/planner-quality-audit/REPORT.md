# Qualitätsaudit Planner-Frontend

**Fassung 2** — überarbeitet nach Review (Evidenzkorrektur, Befundidentität, reproduzierbare Messungen, CI-Abschluss).

**Gegenstand:** `/planer/` — Zeichenfläche, Katalog, Eigenschaften-Spalte, Werkzeugleiste, Prüfbericht, Dialoge
**Repository:** `CAZE7/Camp` · **Basis-Commit:** `43ce7dcfb44b6bb97b612652c3cbee17cd54cecc` (`main`)
**Branch:** `arena/2b62d3e0-camp` (parallele Sitzung: `arena/bef59086-camp` — Speicher/Recovery, **nicht berührt**)
**Pull Request:** #620 · **Datum:** 2026-12-01
**Art:** Unabhängiges Lese- und Messaudit. Keine Implementierung, keine kosmetische Änderung, kein Refactoring.

---

## 0. Kurzfassung (Fassung 2)

Der Planner ist handwerklich überdurchschnittlich: Lint und Typprüfung laufen fehlerfrei, 4401 Unit-Tests sind grün, E2E und A11y sind grün, es gibt eine Fehlergrenze um die Zeichenfläche, einen dokumentierten Tastaturpfad, 44-px-Ziele und eine Kommentarkultur, die frühere Fehlgriffe mit Messwerten festhält. Die Architekturregeln (`docs/ai/ARCHITECTURE-RULES.md`) werden in den geprüften Bereichen eingehalten — insbesondere Regel A (`lib/`-Grenze) und Regel D (keine Elektrik-Mathematik in der UI).

**Was sich gegenüber Fassung 1 geändert hat** (Details in §5.2 und §10):

| Änderung                                                                                                                                                 | Grund                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Der Befundverlust ist jetzt mit **echten Engine-Ausgaben** belegt (zwei Kollisionen ausgeführt), nicht mehr aus der Code-Tabelle geschlossen             | Review-Auflage                         |
| **Vier** behauptete Kollisionen sind **zurückgezogen** (u. a. `ELE-007-voc-*`: info vs. warning)                                                         | Prüfung der tatsächlichen `type`-Werte |
| Die Empfehlung ist ein **Identitätsmodell** (Regel-ID + Gegenstand + Stufe), nicht „ruleId in den Schlüssel“                                             | Review-Auflage                         |
| P-02 trennt **gemessene Funktion**, **strukturellen Aufrufpfad** und **nicht gemessene Frame-Zeit**; die Behauptung „Drag friert ein“ ist zurückgenommen | Es gibt keine Browsermessung           |
| Zyklen korrigiert: **1 Laufzeitzyklus**, 9 über eine Typkante geschlossen, 1 Wertkante `store → components`                                              | `cycles.mts` gegen die madge-Ausgabe   |
| P-17 präzisiert: Mehrfachauswahl ist über `Ctrl/Cmd+Klick` erreichbar — Vorbedingung benannt                                                             | Callback-Kette geprüft                 |
| `guidedMode` aus der Befundliste entfernt: **dokumentierte Altlast** für die Persistenz, kein toter Zustand                                              | Kommentar in `uiSlice.ts` 115–124      |
| Drei Probe-Skripte + Profiling-Skript im Repository, eines davon hier nicht ausführbar (Browser fehlt)                                                   | Reproduzierbarkeit                     |
| CI: Formatfehler behoben; Pixel-Baselines scheitern **bereits auf `main`** — nicht durch diesen PR verursacht, keine Baseline angefasst                  | §11                                    |

**Die drei tragenden Befunde (Fassung 2):**

1. **Critical — Prüfbefunde verlieren ihren Gegenstand.** Nicht „29 Regeln → 9 Codes“ ist das Problem, sondern dass der Dedupe-Schlüssel `code|severity|nodeIds|edgeIds` den _fachlichen Gegenstand_ eines Befunds nur über den Anzeige-Fokus kennt. Zwei Kollisionen sind mit der echten Engine reproduziert: zwei unabhängige Kurzschluss-Pfade (`TOPO-001`, Fokus fehlt) und `AMP-001` + `AMP-002` auf derselben Kante (beide `critical`, beide `PLAN_INCOMPLETE`). Beim BMS-Fall zeigt der Quelltext, dass der Fokus die **Batterie** ist, nicht die Leitung — damit teilen sich Lade- und Entladestrom _und_ mehrere überlastete Leitungen derselben Batterie einen Schlüssel.
2. **High — die Prüfung läuft bei jeder Graph-Änderung im Renderpfad.** Gemessen (Node, reproduzierbar): **8,8 ms / 151 ms / 809 ms / 12 461 ms** bei 15 / 55 / 105 / 255 Knoten. Dass der Drag diese Funktion pro Frame auslöst, ist aus Selektoren und Effekten abgeleitet; die **Browser-Frame-Zeit ist nicht gemessen** und wird hier auch nicht behauptet.
3. **High — kein einheitlicher Fokusvertrag.** Zwei Overlays fokussieren korrekt (AccessibleDialog, ShortcutOverlay), vier nicht — darunter Telefon-Menü und Prüfbericht mit `aria-modal="true"` ohne Fokus/Tab-Falle. Dazu: 320-px-Inspector-Overlay bei 768–1279 px ohne Verschiebung des Ausschnitts.

**Reifegrad:** Funktional produktionsnah; sicherheitlich noch nicht abnahmefähig (Befund 1); Performance bei großen Plänen nicht belegt (Befund 2, offene Browsermessung); Barrierefreiheit „teilweise konform“ (Befund 3).

**Umfang dieser Fassung:** 18 Befunde (6 bestätigt, 12 strukturell nachgewiesen), 8 zurückgezogene oder präzisierte Aussagen. Keine künstliche Erhöhung der Zahl — die Zusammenlegung von `guidedMode` und die Rücknahmen haben die Liste **verkürzt**.

---

## 1. Auftrag, Umfang und Methode

### 1.1 Umfang

| Bereich            | Einbezogen                                                                                                                                                                                    |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Einstieg/Rahmen    | `app/planer/page.tsx`, `components/Planner.tsx`, `components/PlannerInner.tsx`, `app/globals.css`                                                                                             |
| Kopfleiste/Menüs   | `components/planner/PlannerDashboard.tsx`, `ui/PlannerMenubar.tsx`, `ui/PlannerToolbar.tsx`, `ui/PlannerStatusBar.tsx`, `ui/CanvasDisplayOptions.tsx`                                         |
| Zeichenfläche      | `components/planner/FlowCanvas.tsx`, `components/planner/ui/*`, `components/edges/*`                                                                                                          |
| Katalog/Suche      | `components/sidebar/*`, `components/Sidebar.tsx`                                                                                                                                              |
| Eigenschaften      | `components/inspector/*`, `components/Inspector.tsx`, `components/planner/PlannerInspector.tsx`                                                                                               |
| Prüfen/Warnen      | `ui/WarningCenter.tsx`, `ui/VerificationSeal.tsx`, `hooks/useLiveValidation.ts`, `utils/verificationWarnings.ts`, `lib/planner/plannerError.ts`, `lib/verify/*` (nur Aufruf/Bewertung)        |
| Dialoge/Overlays   | `ui/AccessibleDialog.tsx`, `ui/ConfirmDialog.tsx`, `ui/CanvasContextMenu.tsx`, `ui/ShortcutOverlay.tsx`, `ExpertPanel.tsx`, `BOMModal.tsx`, `AutoWireReviewModal.tsx`, `OnboardingWizard.tsx` |
| Zustand/Datenfluss | `store/slices/*` (lesend), `store/projectFile.ts`, `store/sharePlan.ts`                                                                                                                       |
| Tests/CI           | `tests/e2e/*` (31 Spezifikationen), Kollokationstests, `vitest.config.ts`, `playwright.config.ts`, `.github/workflows/quality.yml`                                                            |

Nicht Prüfgegenstand: `store/storage.ts`, `store/slices/persistence.ts` (nur gelesen), `store/usePlannerStore.ts` (nur gelesen), Persistenz-/Recovery-Tests. Die elektrische Engine (`lib/verify`, `lib/electrical`) wurde nur daraufhin bewertet, **welche Ereignisse** sie erzeugt und wie die UI sie weiterreicht — nicht fachlich.

### 1.2 Was ausgeführt wurde

```
npm ci                                       → 427 Pakete, exit 0
npx vitest run                               → 330 Dateien, 4401 Tests grün, 1 skipped, 480 s
npm run lint   (eslint .)                    → exit 0, keine Ausgabe
npm run typecheck (tsc --noEmit)             → exit 0, keine Ausgabe
npx vitest run components/planner … store --coverage
                                             → 108 Dateien / 1420 Tests grün
                                               Statements 81,84 %, Branches 73,33 %
npx madge@8 --circular --ts-config …         → 702 Dateien, 10 Zyklen
probes/dedupe-collisions.mts                 → 2 belegte Kollisionen, 4 widerlegte Paare
probes/verify-timing.mts                     → 8,8 / 151 / 809 / 12 461 ms
probes/cycles.mts                            → 1 Laufzeitzyklus, 9 typgeschlossen
probes/drag-profile.mts                      → bricht an chromium.launch() ab (kein Browser)
```

### 1.3 Was **nicht** ausgeführt werden konnte

- **Playwright/axe/React-Profiling: nicht ausgeführt.** `npx playwright install chromium` scheitert in dieser Umgebung (kein Zugriff auf die Browser-CDN). Es gibt daher **keine** Lebendmessung bei 375/390/768/1024/1440 px, keine axe-Auswertung, keine Frame-Messung. `drag-profile.mts` ist deshalb als ausführbarer Plan beigelegt, nicht als Ergebnis.
- Geometrie-Aussagen sind aus CSS und Komponentenklassen abgeleitet. Zahlen stammen entweder aus einer _im Repo dokumentierten Messung_ (mit Datum) oder aus einer hier ausgeführten Rechnung — die Quelle steht jeweils dabei.
- Kontrast wurde rechnerisch über Token-Paare geprüft (Ergebnis ≥ 4,5:1, §9); der vorhandene `rendered-contrast.spec.ts` wurde nicht ausgeführt.
- Die CI-Logs des visuellen Gates waren aus der Umgebung nicht abrufbar (Netzwerkbeschränkung); die Aussage in §11 stützt sich auf die Check-Runs des Basis-Commits.

### 1.4 Bewertungsschema

Priorität (Critical/High/Medium/Low), Typ, Evidenz, Auswirkung, Lösung, Aufwand, Regressionen.

Typen:

- **BELEGT** — durch Ausführung reproduziert oder durch eine lückenlose Code-Kette eindeutig.
- **STRUKTURELL** — aus Code/CSS ableitbar, nicht zur Laufzeit gezeigt.
- **HYPOTHESE** — plausible Vermutung, ausdrücklich ohne Messung.
- **NICHT BESTÄTIGT** — geprüft und verworfen (§5.2).

Aufwand: **S** ≤ 0,5 Tag · **M** 1–2 Tage · **L** 3–5 Tage · **XL** > 5 Tage (eine Entwicklerin, inkl. Tests).

---

## 2. Architektur

### 2.1 Aufbau

`app/planer/page.tsx` → `Planner` → `PlannerInner` (620 Zeilen) ist der Rahmen: Fehlergrenze, `ReactFlowProvider`, Tastatur (Strg+Z/Y/S), Speicher-Watchdog, Fußleiste, Inspector-Layout. `PlannerDashboard` (459) ist die Chrome-Schicht: Menüleiste, Werkzeugleiste, Prüfabzeichen, Zähler, Feedback, Modals. `FlowCanvas` (1304) ist die Zeichenfläche: React-Flow-Verdrahtung, Layout, Drag-and-Drop, Auswahl, Fokus, Routing-Anstoß, Statuszeile. Zustand liegt in einem Store mit 100 Schlüsseln, aufgeteilt in Slices (`graphSlice` 1512, `uiSlice`, `viewSlice`, `persistence`). Die Fachlogik sitzt in `lib/`; die UI ruft sie über Hooks (`useLiveValidation`, `usePlannerActions`, `useDashboardMetrics`) und Store-Actions auf.

Das ist eine erkennbare Schichtung, keine „alles-in-einer-Datei“-Anwendung. Die Probleme sitzen an den Nähten: Chrome ↔ Store ↔ Kante, Hook ↔ Hook, Typ ↔ Komponente.

### 2.2 Größen und Verantwortlichkeiten

| Datei                                           | Zeilen | Rollen                                                                   |
| ----------------------------------------------- | ------ | ------------------------------------------------------------------------ |
| `components/edges/utils/pathfinding.ts`         | 2799   | Suchgraph, Kollision, Lane-Registry, Fallbacks                           |
| `store/slices/graphSlice.ts`                    | 1512   | Graphmutation, Historie, Auto-Wire, Layout, Sperren                      |
| `components/planner/FlowCanvas.tsx`             | 1304   | Rendering **und** Interaktion **und** Routing-Anstoß **und** Statuszeile |
| `components/inspector/NodeInspectors.tsx`       | 1301   | 12+ Bauteiltypen in einer Datei                                          |
| `components/planner/hooks/useLiveValidation.ts` | 1175   | ~30 Regeln als `if`-Ketten                                               |
| `components/edges/CableEdge.tsx`                | 1031   | Darstellung, Maßauflösung, Querschnitt, Strommodell, Kreuzungszählung    |
| `components/planner/hooks/usePlannerActions.ts` | 961    | Menümodell, Datei-I/O, Feedback, Busy-Status                             |
| `components/planner/ui/WarningCenter.tsx`       | 885    | Zählung, Filter, Liste, Sheet, Live-Region                               |
| `app/globals.css`                               | 5201   | Tokens **und** Layout **und** Responsive-Overrides                       |

Frontend ohne Tests: 96 639 Zeilen; `components/planner|inspector|edges|ui|sidebar`: 32 313 Zeilen. Fünf Dateien über 1000 Zeilen. `FlowCanvas` hält 17 `useMemo`, 10 `useEffect`, 10 `useCallback`.

**Einordnung:** Kein God-Component im engeren Sinn (die Elektrik liegt draußen), aber `FlowCanvas` und `CableEdge` tragen Store, React-Flow, Routing-Ergebnis, Strommodell und Darstellung gleichzeitig. Das ist die Stelle, an der jede weitere Funktion teurer wird als die vorige.

### 2.3 Zustand

- **Ein Store, 100 Schlüssel**, 49 Lese-Aufrufe in `components/` + `app/`. Meist Einzel-Selektoren (gut); einige Objekt-Literale mit `useShallow`.
- **Abgeleiteter Zustand wird in den Store geschrieben**: `PlannerDashboard` berechnet `warnings` und schiebt sie per Effekt als `plannerErrors` in den Store, damit Statuszeile und Zeichenfläche sie lesen. Das erzeugt einen zweiten Render-Durchlauf und eine Kopie derselben Liste.
- **Persistiert** werden `viewMode`, `season`, `nodes`, `edges`, `waterNodes`, `waterEdges`, `isSidebarOpen`, `isInspectorOpen`, `backboneGrouping`, `guidedMode`, `detailLevel`. **Nicht** persistiert: Zoom/Pan (P-13).
- **Historie**: `HISTORY_LIMIT = 50`, `HISTORY_COALESCE_MS = 1500`, nicht persistiert; Layout-Läufe bewusst kein eigener Schritt. Schnelle Änderungen werden zusammengefasst — besser als in vielen Editoren.
- **`guidedMode`**: bewusst beibehaltene Altlast. Der Kommentar in `uiSlice.ts` 115–124 sagt: die Schrittleiste ist entfallen, das Feld steuert keine Oberfläche mehr, bleibt aber, weil `persistence.ts` es liest und schreibt (DO-NOT-TOUCH). **Kein Befund** — die Empfehlung aus Fassung 1, das Feld zu entfernen, war falsch.

### 2.4 Hooks

| Hook                                                                     | Abhängigkeiten                                   | Bewertung                                                                            |
| ------------------------------------------------------------------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `useLiveValidation(nodes, edges, report, autoWireReport)`                | Plan, Verifikationsbericht                       | 1175 Zeilen, rein rechnend, keine Effekte — wird aber pro Render aufgerufen (P-02)   |
| `useDashboardMetrics`                                                    | Plan, 300 ms Debounce, `JSON.stringify` je Kante | zweimal instanziiert (P-18)                                                          |
| `usePlannerActions`                                                      | 20+ Store-Felder, 12 Event-Dispatches            | baut das Menümodell bei jedem Dashboard-Render neu                                   |
| `useMediaCapabilities`                                                   | eine `MediaQueryList` je Query, geteilt          | vorbildlich (SSR-sicher, ein Listener-Satz)                                          |
| `useSequentialTapConnect`, `useLongPressNodeDrag`, `useTouchContextMenu` | Touch-Pfade, Events                              | sauber getrennt; der frühere Konflikt Long-Press/Kontextmenü ist dokumentiert gelöst |

Es gibt keine Zyklen zwischen Hooks, aber eine Importumkehr: `utils/verificationWarnings.ts` importiert den Typ aus `hooks/useLiveValidation.ts` (Zyklus 10).

### 2.5 Datenfluss beim Verbinden

`ComponentTile` → `addAtVisibleCenter` (Store) → Canvas misst Knoten → `autoStructurePending` → `structureAutoWiring` (ELK, asynchron) → `planner-fit-view` (CustomEvent) → `FlowCanvas`-Listener → `fitView`. Fünf Stationen, zwei über `window`-Events, eine über einen impliziten Store-Flag. Das funktioniert, ist aber ohne die Kommentare nicht nachvollziehbar (P-08).

### 2.6 Zyklen — korrigiert

`madge --circular --ts-config tsconfig.json` meldet über **702 Dateien 10 Zyklen**. Entscheidend ist, ob ein Zyklus **jede** Kante als Wertimport schließt; eine einzige Typkante beseitigt den Laufzeitzustand, weil `import type` beim Transpilieren verschwindet. `probes/cycles.mts` prüft das je Kante:

| #   | Zyklus                                                 | Kanten                            | Verdikt            |
| --- | ------------------------------------------------------ | --------------------------------- | ------------------ |
| 1   | `cableEdgeData` → `intent` → `autoWire/primitives`     | type, value, **type**             | typgeschlossen     |
| 2   | `verify/types` → `rootCauses` → `events` → `rules`     | type, value, value, type          | typgeschlossen     |
| 3   | `verify/types` → `rootCauses` → `events`               | type, value, type                 | typgeschlossen     |
| 4   | `verify/types` ↔ `rootCauses`                          | type, type                        | typgeschlossen     |
| 5   | `pathfinding` ↔ `pathUtils`                            | value, **type**                   | typgeschlossen     |
| 6   | `routing/diagnostic/hooks` ↔ `index`                   | **value, value**                  | **Laufzeitzyklus** |
| 7   | `CableEdge` ↔ `utils/voltageDrop`                      | value, **type**                   | typgeschlossen     |
| 8   | `store` → `graphInternals` → `types` → `WaterPipeEdge` | value, type, **type**, value      | typgeschlossen     |
| 9   | `CableEdge` → `store` → `graphSlice` → `templates`     | value, value, **value**, **type** | typgeschlossen     |
| 10  | `verificationWarnings` ↔ `useLiveValidation`           | type, value                       | typgeschlossen     |

**Ergebnis:** 1 Laufzeitzyklus (Diagnose-Modul), 9 typgeschlossene Zyklen. Darunter **eine Wertkante `store → components`** (`graphSlice.ts` importiert `planner/templates.ts`) und eine Typkante `store/slices/types.ts → components/edges/WaterPipeEdge.tsx`. Beides ist ein Schichtverstoß, auch ohne Laufzeitfolge: Der Store hängt damit an der UI-Schicht, und Store-Typen sind nicht ohne React-Komponente testbar.

**Korrektur gegenüber Fassung 1:** Dort stand „10 Zyklen, davon 2 zur Laufzeit“. Richtig ist **1**. Zyklus 9 ist typgeschlossen (die Kante `templates → CableEdge` ist `import type`); er bleibt als Richtungsproblem relevant, ist aber kein Laufzeitrisiko.

### 2.7 Fehlerbehandlung

Gut: `ErrorBoundary` um `FlowCanvas` mit Rettungsangebot, `PlannerCrashFallback`, `useSaveFailure` (Quota/Blockade sichtbar, inkl. „erneut versuchen“), `ValidatingInput`, Sanitizing beim Laden mit echten Typprüfungen, `ConfirmDialog` statt nativer `confirm`, Diagnose-Instrumentierung hinter Flag ohne Kosten im Normalbetrieb.

Lücke: `structureAutoWiring` fängt Fehler mit `catch { … return; }` und meldet nichts (P-14) — Widerspruch zur eigenen Regel M.

### 2.8 Wartbarkeit — Urteil

- **Gut:** Schichtregeln existieren, sind per ESLint erzwungen und werden eingehalten; Fachlogik ist testbar getrennt; Kommentare nennen Messwerte und frühere Fehlgriffe.
- **Schwach:** mehrere Quellen derselben Wahrheit (Befundliste: Dashboard + Store; Layout: `onLayout`/`onLayoutV2`; Inspector: Effekt + persistierter Schalter), zu viel Kommunikation über untypisierte `window`-Events, CSS-Wirkung über `!important`.

---

## 3. Interaktion und UX

### 3.1 Ist der nächste Schritt klar?

Überwiegend ja. Die Kette „Bauteil wählen → hinzufügen → verbinden → prüfen → sichern/teilen“ ist im Onboarding, in der leeren Fläche, im Katalog und über den Prüfeinstieg erreichbar. Der Einstieg ist geführt (`usePlannerEntryPlan`: Share-Link → Vorlage → Beispiel, mit Rückfrage, bevor ein eigener Plan überschrieben wird) — besser als in den meisten Planern.

**Aber:** Es gibt vier „Prüfen“-Flächen mit unterschiedlicher Aussage (Abzeichen mit Zahl, Prüfbericht-Siegel mit Regelzahlen, Statuszeile mit derselben Zahl, Dashboard-Zähler). **Korrektur gegenüber Fassung 1:** Abzeichen, Liste und Statuszeile zeigen _dieselben_ Zahlen, weil sie dieselbe dedupete Liste benutzen — der Fehler liegt **stromaufwärts** in der Dedupe, nicht in einer abweichenden Zählung. Nur das Siegel zählt anderes (Regeln statt Befunde) — das ist eine Erklärungs-, keine Zahlenlücke (P-10).

### 3.2 Verständlichkeit der Aktionen

- Knöpfe tragen Wort + Symbol; unter 479 px weicht „Teilen“ ins `⋯`-Menü, „Automatisch verbinden“ wird symbolisch. Beides bleibt über `aria-label` und `title` benannt — vertretbar, aber die Werkzeugleiste wird dort zur Zone versteckter Aktionen (P-11).
- Menüleiste und `⋯` enthalten **dieselben** Aktionen mit identischen `testId`s (bewusst: „sichtbar ist immer nur ein Menü“). Zwei Sortierungen derselben Funktionen können auseinanderlaufen.
- „Aufräumen (Raster)“ vs. „Plan automatisch anordnen“: unterscheidbar, der Unterschied (Raster vs. ELK) erklärt sich aber erst im Tooltip.

### 3.3 Versteckte oder schwer erreichbare Funktionen

| Funktion                                | Erreichbarkeit                                    | Bewertung                                                                                                               |
| --------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Kabel fixieren/lösen                    | `EdgeInspector` **und** Kontextmenü               | zwei Wege; das Kontextmenü selbst hat keinen Tastaturweg (kein `Shift+F10`-Handler) — Minderung, keine Sackgasse (P-05) |
| Bauteil fein verschieben                | Kontextmenü (16-px-Schritte) **und** Pfeiltasten  | gut (WCAG 2.5.7)                                                                                                        |
| Katalog auf 768–1023 px                 | Schublade (`lg:hidden`)                           | sichtbar, ok                                                                                                            |
| Inspector auf 768–1279 px               | 320-px-Overlay                                    | verdeckt das ausgewählte Bauteil (P-06)                                                                                 |
| Werkzeugleisten-Aktionen auf 360–767 px | horizontal scrollender Streifen ohne Scrollbalken | „es gibt mehr“ ist nicht erkennbar (P-11)                                                                               |
| Zoom/Pan                                | Buttons, MiniMap, Mausrad, Pinch                  | vollständig                                                                                                             |

### 3.4 Zustände und Rückmeldung

Gut: Speicherzustand als Aussage („Gespeichert“/„Ungespeichert“ mit Zeit im Tooltip und `role="status"`), Busy-Zustand an den Aktionsknöpfen, Feedback-Zeile mit 5-s-Ablauf, Rückfragen statt sofortigem Löschen, stabile `aria-live`-Region in der Warnzentrale.

Widersprüchlich:

- Inspector öffnet/schließt über einen **Effekt aus der Selektion** (`PlannerInner.tsx` 154–159) **und** über einen persistierten Schalter. Ein manuelles Schließen wird von der nächsten Auswahl überschrieben (P-12).
- Nach dem Löschen bleibt die Eigenschaften-Spalte offen; der Tastaturfokus fällt auf `<body>` (P-05).
- „Löschen“ existiert an vier Orten mit zwei Semantiken: Der Inspector übergibt `node.id`, ruft aber `deleteSelected()` ohne Argument auf — bei Mehrfachauswahl löscht die Rückfrage „„X“ wirklich löschen?“ **alle** ausgewählten Elemente (P-17).

### 3.5 Klicks und Wege

- Bauteil hinzufügen: **1 Klick** (bzw. Tap/Enter) — kein Drag-Zwang; Drag nur bei feinem Zeiger ≥ 1024 px.
- Verbinden: 2 Klicks auf Anschlüsse, alternativ Tastatur (Enter auf Griff, dann Zielgriff); auf Touch zusätzlich sequenzieller Tap-Modus.
- Löschen: 2 Schritte (Aktion + Rückfrage) — angemessen.
- Prüfen: 1 Klick; Beheben: 1 Klick („Im Plan zeigen“).
- Reibungspunkt: **jede** Auswahl öffnet unter 1280 px ein Overlay, unter 768 px den ganzen Bildschirm (P-16).

### 3.6 Dialoge und Overlays

| Overlay                                                 | Rolle                              | Fokus beim Öffnen    | Falle             | Fokus zurück | Bewertung                                                   |
| ------------------------------------------------------- | ---------------------------------- | -------------------- | ----------------- | ------------ | ----------------------------------------------------------- |
| `AccessibleDialog` (Reset, Projekt öffnen, Bestätigung) | `dialog` + `aria-modal`            | ja                   | ja (Dialog-Stack) | ja           | vorbildlich                                                 |
| `ShortcutOverlay` (`?`)                                 | `dialog` + `aria-modal`            | ja                   | ja (Tab-Zyklus)   | ja           | vorbildlich                                                 |
| `WarningCenter`-Blatt                                   | `dialog` (nicht modal)             | ja (`preventScroll`) | nein              | nein         | vertretbar, inkonsistent                                    |
| `VerificationSeal`-Bericht                              | `dialog` + **`aria-modal="true"`** | **nein**             | **nein**          | nein         | **Defekt**: modal behauptet, Fokus bleibt auf dem Auslöser  |
| `PlannerPhoneMenu`-Blatt                                | `dialog` + **`aria-modal="true"`** | **nein**             | **nein**          | nein         | **Defekt**: Tab läuft hinter den Backdrop                   |
| `CanvasContextMenu`                                     | `menu`                             | erster Knopf         | n/a               | **nein**     | Pfeiltasten fehlen, Fokus geht beim Schließen verloren      |
| `ExpertPanel`                                           | Panel ohne Dialogrolle             | nein                 | nein              | n/a          | als nicht-modales Panel vertretbar, Escape/Fokus ungeregelt |

Zwei sehr gute Muster und vier Abweichungen — ohne gemeinsamen Baustein, der sie erzwingt (P-05).

### 3.7 Leere und Fehlerzustände

Vorhanden: Leerzustand der Zeichenfläche, der Prüfliste („Keine Hinweise“ nur, wenn wirklich nichts offen ist — inklusive Trassenbefunden), des Katalogs, „keine Bauteile“ in der BOM, Fehlergrenze mit Rettungsweg, Ladefehler beim Projekt-Import mit Meldung.

Schwach: Wenn `structureAutoWiring` oder das ELK-Layout scheitert, gibt es **keinen** Fehlerzustand (P-14); ebenso bleibt der Prüfbericht stehen, wenn die Verifikation intern wirft, ohne Hinweis auf Veralterung.

---

## 4. Befunde — die drei tragenden

### 4.1 P-01 — Prüfbefunde verlieren ihren Gegenstand (Critical, BELEGT)

**Dateien:** `lib/planner/plannerError.ts` (66–69, 148–160, 169–195), `components/planner/PlannerDashboard.tsx` (45–69, 229–235, 241–246), `store/slices/uiSlice.ts` (76–81), `components/planner/utils/verificationWarnings.ts` (100–112), `components/planner/hooks/useLiveValidation.ts` (735–772), `lib/verify/topology.ts` (452–453, 562–563), `lib/verify/ampacity.ts` (492, 645, 682).

**Mechanik.** Jede Warnung wird für den Store übersetzt; der Dedupe-Schlüssel besteht aus `code|severity|nodeIds|edgeIds`:

```ts
code: plannerErrorCodeFromRuleId(w.ruleId),           // 9 Codes für 30 Regeln
nodeIds: w.focusType === 'node' && w.focusId ? [w.focusId] : [],
edgeIds: w.focusType === 'edge' && w.focusId ? [w.focusId] : [],
```

Drei Dinge folgen daraus — und nur das erste war in Fassung 1 richtig beschrieben:

1. **Der Code ist eine Vergröberung.** „Sicherung zu groß“ und „Kurvenband zu groß“ sind beide `PLAN_INCOMPLETE`.
2. **Der Fokus ist nicht der Gegenstand.** Wer einen Befund an der Batterie verankert (Navigation!), verliert die Leitung als Identitätsmerkmal.
3. **Ohne Fokus gibt es keine Identität.** Befunde mit `entity.kind` `path` oder `system` erzeugen `nodeIds: []`, `edgeIds: []` — sie sind alle gleich.

**Messung 1 — die Gruppen (aus `probes/dedupe-collisions.mts`, Regelmatrix geladen, Anzeige-Stufe wie in `verificationWarnings.ts` 100–112):**

```
Regeln: 30 · Gruppen (Code|Stufe): 11
   9  PLAN_INCOMPLETE | critical
      SYN-001, DOM-002, TOPO-005, AMP-001, AMP-002, AMP-003, AMP-004, NET-001, NET-002
   4  PLAN_INCOMPLETE | warning      (TOPO-004, AMP-005, AMP-006, PWR-001)
   4  AC_RCD_MISSING | critical      (RCD-001, RCD-002, RCD-003, RCD-005)
   2  PLAN_INCOMPLETE | info         (SYN-003, NET-003)
   2  CONNECTION_DOMAIN_CROSSING | critical (SYN-004, DOM-001)
   2  CONNECTION_SHUNT_BYPASS | critical    (TOPO-002, TOPO-003)
   2  VOLTAGE_MISMATCH | warning     (VDR-001, VDR-002)
   2  AC_RCD_MISSING | warning       (RCD-004, RCD-006)
   1  COMPONENT_CURRENT_EXCEEDED | info, 1 CONNECTION_SHORT_CIRCUIT | critical, 1 CABLE_OVERLOAD | warning
```

Gleicher Code **und** gleiche Stufe sind eine _notwendige_, keine hinreichende Bedingung: Der Gegenstand muss zusätzlich übereinstimmen. Genau daran scheiterten vier Behauptungen aus Fassung 1 (§5.2).

**Messung 2 — zwei Kollisionen, ausgeführt mit der echten Engine und dem echten Schlüssel:**

_M-A: zwei unabhängige Kurzschluss-Pfade._ Zwei Batterien, jede mit eigenem Plus-Pfad auf Masse. Die Engine vergibt zwei **verschiedene** Pfad-IDs; die Anzeige übernimmt keinen Fokus, weil `entity.kind` `path` ist:

```
TOPO-001-Warnungen: 2
  id=verify-TOPO-001-short-path-path-bat1→gnd1::target::minus-10 focus=—:—
  id=verify-TOPO-001-short-path-path-bat2→gnd2::target::minus-11 focus=—:—
verschiedene Schlüssel: 1 → ["CONNECTION_SHORT_CIRCUIT|critical||"]
```

_M-C: zu große Sicherung auf zu dünnem Kabel_ (`crossSection: 1.5, fuseSize: 16`). Zwei unabhängige Regeln prüfen dieselbe Kante, beide `critical`, beide fallen auf `PLAN_INCOMPLETE`:

```
AMP-Warnungen: 2
  AMP-001-ib-in-iz · critical · focus=edge:e-fuse-load · 16
  AMP-002-i2-vs-iz · critical · focus=edge:e-fuse-load · 21,6
verschiedene Schlüssel: 1 → ["PLAN_INCOMPLETE|critical||e-fuse-load"]
```

Im UI bleibt **ein** Eintrag; die zweite Abhilfe („Schutzorgan mit kleinerem I₂ wählen“) verschwindet. Das ist der realistischste Fall: Er entsteht bei jedem Kabel, dessen Sicherung zu groß ist — ein Standardfehler, den der Planner finden soll.

_M-B: BMS-Grenzen._ Die Regel liegt im Hook, nicht in der Engine; die Objektform wurde deshalb aus dem Quelltext geprüft (`focusId: battery.id` Zeilen 739/758, `focusType: 'node'` 740/759, `type: 'critical'` 737/756) und exakt nachgebaut:

```
Laden und Entladen auf DERSELBEN Leitung
  ids:  bms-discharge-bat1-e-bat-bus | bms-charge-bat1-e-bat-bus
  keys: BMS_CURRENT_EXCEEDED|critical|bat1|  (beide)
ZWEI verschiedene Batterie-Plusleitungen überlastet
  ids:  bms-discharge-bat1-e-bat-bus | bms-discharge-bat1-e-bat-inv
  keys: BMS_CURRENT_EXCEEDED|critical|bat1|  (beide)
```

**Was das für die Anzeigen bedeutet:** Abzeichen, Prüfliste und Statuszeile zeigen dieselbe (bereits reduzierte) Liste — sie widersprechen sich nicht, sie sind **gemeinsam unvollständig**. Das Siegel zählt Regeln (erfüllt/nicht erfüllt/Angaben fehlen) und nennt damit eine andere Einheit; die Differenz ist erklärbar, aber nirgends erklärt (P-10). Die Formulierung aus Fassung 1 („drei Anzeigen zeigen drei Zahlen“) ist damit **zurückgezogen**.

**Grenze der Evidenz:** M-A und M-C sind vollständig ausgeführt (Engine + echter Schlüssel). Bei M-B ist der **Schlüssel** bewiesen und die Feldbelegung aus dem Quelltext geprüft; einen vollständigen Plan durch den React-Hook zu rendern war in dieser Umgebung nicht möglich. Die Häufigkeit im Feld ist für keinen der drei Fälle gemessen — nur die Möglichkeit.

### 4.1.1 Befundidentität: Empfehlung

Die Frage „welche stabile Identität braucht ein Prüfhinweis?“ lässt sich nicht mit einem zusätzlichen Feld im Schlüssel beantworten. Nötig ist die Trennung von **Gegenstand** und **Anzeige-Fokus**:

```ts
type ValidationWarning = {
  ruleId: string; // Pflicht, kein Fallback
  subject: {
    // WAS ist verletzt (Identität)
    nodes: readonly string[];
    edges: readonly string[];
    path?: string; // Pfad-/Schleifenbefunde
  };
  focus?: { id: string; type: 'node' | 'edge' }; // WOHIN springt die UI
  type: 'critical' | 'warning' | 'info';
  // …
};
```

**Schlüssel:** `ruleId | severity | subject.nodes | subject.edges | subject.path` — ohne Produzentenherkunft, ohne Anzeigetext.

**Sieben Regeln, die daraus folgen:**

1. **Ein Befund pro (Regel, Gegenstand).** Mehrere Teilverletzungen derselben Regel am selben Gegenstand (z. B. `I_b > I_n` **und** `I_n > I_z`) gehören in **einen** Befund mit mehreren Detailzeilen, nicht in zwei Befunde, die einander anschließend verdrängen. Das ist die eigentliche Designentscheidung; sie macht die Liste stabil und die Dedupe verlustfrei.
2. **Der Fokus ist Anzeige, nicht Identität.** BMS: `subject.edges = [edge.id]`, `focus = battery` (Navigation bleibt, wie sie ist). Pfadbefunde: `subject.path = entity.id`, `focus =` erste Kante des Pfads.
3. **`ruleId` ist Pflicht.** Der Dashboard-Zusatz „Wechselrichter überlastet“ hat heute keine und landet damit in `PLAN_INCOMPLETE`; er braucht eine eigene ID (z. B. `DASH-INVERTER-OVERLOAD`), sonst kollidiert er mit jeder anderen kritischen `PLAN_INCOMPLETE`-Meldung am selben Knoten (u. a. `NET-002`).
4. **Der Code bleibt Kategorie.** `plannerErrorCodeFromRuleId` darf nie Identität sein. Regeln ohne Mapping bekommen `UNCLASSIFIED`, und ein Test erzwingt, dass jede Regel-ID einen eigenen Eintrag hat (kein stiller Fallback).
5. **Herkunft getrennt führen.** `details.producer` (`engine` | `live-validation` | `dashboard-supplement`) ist Diagnose, **nicht** Schlüssel — sonst überleben Dubletten desselben fachlichen Befunds aus zwei Produzenten. Genau das ist die gewünschte Dedupe: gleiche `ruleId` + gleicher `subject` + gleiche Stufe = ein Befund, egal wer ihn meldet.
6. **Mehrere gleichartige Verletzungen bleiben mehrere Befunde.** Zwei überlastete Batterie-Plusleitungen sind zwei Befunde (gleiche Regel, verschiedene `subject.edges`) — die Liste nennt beide, die Statuszeile zählt zwei, die Karte markiert beide Kanten.
7. **Anzeige folgt der Identität.** Wo die UI heute „x Befunde an n Bauteilen“ sagt, muss die Gruppierung aus `subject` kommen; das Siegel bleibt bei Regeln und erklärt die Differenz in einem Satz (P-10).

**Testmatrix, die den Fix absichert** (ohne sie ist der Fix nicht prüfbar):

- Plan mit zwei BMS-Verletzungen an verschiedenen Leitungen → 2 Befunde, 2 Kartenmarkierungen, Statuszeile 2.
- Plan mit `AMP-001` + `AMP-002` auf einer Kante (`crossSection 1.5`, `fuseSize 16`) → 2 Befunde mit je eigener Abhilfe.
- Zwei getrennte Kurzschluss-Pfade → 2 Befunde.
- Tabellentest: jede Regel-ID der Matrix + der UI-Regeln → eigener Code-Eintrag, kein `PLAN_INCOMPLETE`-Fallback für Unbekanntes.
- Gegenprobe: derselbe Befund aus Engine und Dashboard-Zusatz → genau ein Eintrag.

**Aufwand:** M (2–4 Tage inkl. Tests und Migration der Warnungsform). **Regressionen:** längere Listen (erwünscht), feste Zahlen in bestehenden Tests, `warningDedupeKey` wird öffentlich exportiert und in Tests benutzt, Store-Form `nodeIds/edgeIds` muss aus `subject` abgeleitet werden (Persistenz nicht betroffen).

### 4.2 P-02 — Prüfung im Renderpfad (High, teils gemessen, teils strukturell)

Die Review-Auflage war, hier sauber zu trennen. Drei Ebenen:

**(a) Gemessen: die Funktion.** `probes/verify-timing.mts`, Node 22, zwei Aufwärmläufe, fünf Wiederholungen, Median:

| Verbraucher | Knoten | Kanten | Median        | Min–Max          |
| ----------- | ------ | ------ | ------------- | ---------------- |
| 10          | 15     | 24     | **8,8 ms**    | 7,0–11,8 ms      |
| 50          | 55     | 104    | **151,1 ms**  | 140,8–163,3 ms   |
| 100         | 105    | 204    | **808,8 ms**  | 798,7–832,5 ms   |
| 250         | 255    | 504    | **12 461 ms** | 12 067–13 065 ms |

Das ist reine Rechenzeit in Node ohne DOM. Das Wachstum ist überlinear (25× Eingabe → 1 410× Zeit). Die Zahlen ersetzen die informellen Werte aus Fassung 1 (12/126/670/10 600 ms); die Topologie des synthetischen Plans ist eine andere, die Größenordnung bestätigt sich.

**(b) Strukturell: der Aufrufpfad.** `PlannerDashboard` selektiert `nodes` und `edges` (Zeilen 101–120) und berechnet `verificationReport` in einem `useMemo`. Jede Positionsänderung beim Ziehen erzeugt über `applyNodeChanges` ein neues `nodes`-Array; damit ist die `useMemo`-Abhängigkeit neu und die volle Prüfung läuft erneut. Danach läuft `useLiveValidation` (1175 Zeilen) erneut, und ein Effekt schreibt `setPlannerErrors` in den Store (241–246) — ein weiterer Render-Durchlauf. Dieser Pfad ist aus dem Code eindeutig; er ist **nicht** im Browser nachgemessen.

**(c) Nicht gemessen: die Frame-Zeit.** Es gibt keine Profiling-Aufnahme. **Die Behauptung aus Fassung 1, der Drag sei „ab 100 Knoten praktisch eingefroren“, ist zurückgenommen.** Belegt ist nur: Wenn die Prüfung pro Frame läuft, übersteigt allein ihr Rechenanteil bei 55 Knoten das 60-fps-Budget um das Neunfache. Ob und wie stark das sichtbar ruckelt (Batching, React-Compiler-Memoization, `startTransition`, weniger Frames als Pointer-Events), ist offen.

**Profiling-Testplan (ausführbar, ohne Produktivänderung):** `probes/drag-profile.mts` startet einen statischen Server auf `out/`, setzt einen 60-Knoten-Plan in `localStorage`, zieht einen Knoten 2 s lang und misst in der Seite die `requestAnimationFrame`-Abstände sowie `longtask`-Einträge. Ausgabe: p50/p95/Max und Zahl der Long Tasks. Erwartung bei bestätigter Hypothese: p95 im Bereich der Prüfdauer, mehrere Long Tasks pro Sekunde. Widerlegt wäre sie bei p95 deutlich unter 50 ms. Das Skript ist hier **nicht gelaufen** (kein Browser-Download); es bricht reproduzierbar an `chromium.launch()` ab, Syntax und Importe sind damit geprüft.

**Lösung (Reihenfolge nach Nutzen/Aufwand):**

1. Prüfung an eine **Signatur** binden (Topologie + elektrische Werte), nicht an die Array-Identität. Positionen sind für die Elektrik irrelevant (Regel C: Routing schreibt nur Geometrie).
2. `useLiveValidation` auf dieselbe Signatur stützen und das Ergebnis memoisieren.
3. `setPlannerErrors` nur schreiben, wenn sich die Befundliste inhaltlich ändert (Hash).
4. Erst danach, falls die Messung es verlangt: Prüfung in einen Worker oder auf „Drag-Ende + Leerlauf“ verschieben (Debounce 200–300 ms mit sichtbarem „prüft …“).

**Aufwand:** 2–3 Tage für 1–3, +2 Tage für 4. **Regressionen:** veraltete Befunde während des Ziehens (müssen als „wird geprüft“ sichtbar sein), Testanpassungen.

### 4.3 P-05 — Fokusvertrag der Overlays (High, STRUKTURELL)

**Dateien:** `PlannerMenubar.tsx` (PhoneMenu 186–300), `VerificationSeal.tsx` (85–97, 145–160), `CanvasContextMenu.tsx` (54–70, 150–180), `PlannerInner.tsx` (154–159), `NodeInspectors.tsx`; Referenzen: `AccessibleDialog.tsx`, `ShortcutOverlay.tsx` (55–104).

1. `PlannerPhoneMenu` öffnet `role="dialog"` **mit `aria-modal="true"`**, setzt keinen Fokus, fängt Tab nicht, gibt keinen Fokus zurück. Auf 375 px ist das das Hauptmenü; Tab wandert in die Zeichenfläche hinter dem Backdrop.
2. `VerificationSeal` setzt ebenfalls `aria-modal="true"` (Zeile 151) mit Backdrop, bewegt den Fokus aber gar nicht — er bleibt auf dem Auslöser in der Werkzeugleiste.
3. `CanvasContextMenu` deklariert `role="menu"` und fokussiert den ersten Knopf, unterstützt aber keine Pfeiltasten; beim Schließen geht der Fokus verloren.
4. Inspector: Auswahl leeren (Klick auf Fläche, Löschen des Bauteils) blendet das Panel aus; steht der Fokus in einem Eingabefeld, fällt er auf `<body>`.
5. `WarningCenter` fokussiert korrekt (`preventScroll`), deklariert keine Modalität und gibt den Fokus nicht zurück.

**Auswirkung:** Tastatur- und Screenreader-Nutzer verlieren auf Tablet/Handy den Ort — dort, wo die Menüs die einzige Navigation sind. WCAG 2.4.3 und 4.1.2.

**Lösung:** gemeinsamer Baustein `useFocusScope({ modal })`: Fokus setzen, Tab-Zyklus, `inert`/`aria-hidden` für den Hintergrund, Fokus-Rückgabe an ein gemerktes Element. In PhoneMenu, Seal, WarningCenter, ContextMenu und ExpertPanel verwenden; `AccessibleDialog` und `ShortcutOverlay` als Vorlage migrieren, damit es _einen_ Vertrag gibt.

**Aufwand:** 2–3 Tage inkl. Tests. **Regressionen:** Fokusfallen können Klicks schlucken, wenn sie über `document` statt über Portal-Wurzeln greifen.

---

## 5. Befundliste

### 5.1 Offene Befunde (18)

Priorität: **C**ritical / **H**igh / **M**edium / **L**ow. Evidenz wie in §1.4.

| ID       | Prio | Typ                                    | Problem                                                                                                                                                                                                                  | Dateien                                                                                                                                                                 | Evidenz                                                                                                                                                         | Auswirkung                                                                                           | Lösung                                                                                                            | Aufwand | Regressionen                                                     |
| -------- | ---- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------- |
| **P-01** | C    | BELEGT                                 | Dedupe-Schlüssel kennt den fachlichen Gegenstand nicht: Fokus fehlt (Pfadbefunde), ist zu grob (BMS → Batterie) oder wird durch Code-Vergröberung ersetzt (AMP-001/AMP-002).                                             | `plannerError.ts` 66–69/148–160/169–195; `PlannerDashboard.tsx` 45–69/229–235; `verificationWarnings.ts` 100–112; `useLiveValidation.ts` 735–772; `topology.ts` 452/562 | §4.1: 2 Kollisionen mit echter Engine ausgeführt, BMS per Quelltext + Nachbau                                                                                   | Kritischer Befund kann unsichtbar werden; der Nutzer behebt die sichtbare Hälfte                     | §4.1.1 Identitätsmodell `subject` + `ruleId`, ein Befund pro (Regel, Gegenstand)                                  | M       | Längere Listen; feste Zahlen in Tests; `warningDedupeKey`-Export |
| **P-02** | H    | BELEGT (Funktion) + STRUKTURELL (Pfad) | Volle Verifikation hängt an der Array-Identität von `nodes`/`edges` und läuft damit bei jeder Positionsänderung; Store-Schreiben im Effekt.                                                                              | `PlannerDashboard.tsx` 101–141/241–246; `verificationWarnings.ts`; `useLiveValidation.ts`                                                                               | §4.2: 8,8/151/809/12 461 ms (Node, 15/55/105/255 Knoten); Aufrufpfad im Code                                                                                    | Ruckeln bei realen Plänen möglich; **Frame-Zeit nicht gemessen**                                     | Signatur statt Referenz, Memo, Hash-Vergleich, ggf. Worker                                                        | L       | Veraltete Befunde während Drag; Tests                            |
| **P-03** | M    | STRUKTURELL                            | Vier Store-Aktionen ohne Konsumenten (`systemMessage`, `setSystemMessage`, `clearPlannerErrors`, `setGuidedMode`) plus `setIsLayoutPending`; `guidedMode` selbst ist **kein** Befund (dokumentierte Persistenz-Altlast). | `store/slices/types.ts`; `uiSlice.ts` 74–124                                                                                                                            | Referenzzählung: nur Definition + Slice, keine UI                                                                                                               | Toter Vertrag, der bei Änderungen mitgepflegt wird                                                   | Aktionen entfernen; Feld `guidedMode` mit Kommentar belassen (Persistenzabsprache)                                | S       | Nur Slice/Typen; Tests, die Aktionen mocken                      |
| **P-04** | M    | STRUKTURELL                            | 10 Modulzyklen; **1** Laufzeitzyklus (Diagnose), **1** Wertkante `store → components` (`graphSlice` → `templates`), **1** Typkante `store/slices/types` → `WaterPipeEdge`.                                               | s. §2.6                                                                                                                                                                 | `madge` + `probes/cycles.mts`                                                                                                                                   | Store hängt an der UI-Schicht; Store-Typen ohne React nicht testbar; Laufzeitzyklus im Diagnosemodul | Kantentypen in `components/edges/types.ts`; Vorlagenkonstanten aus der UI-Schicht; `VerificationWarning` in `lib` | M       | Viele Importe, mechanisch                                        |
| **P-05** | H    | STRUKTURELL                            | Vier Overlays ohne Fokusvertrag, zwei davon mit `aria-modal="true"` ohne Falle/Fokus.                                                                                                                                    | s. §4.3                                                                                                                                                                 | Code; kein Fokus-E2E außer `desktop-1440`                                                                                                                       | Tastatur/SR verlieren den Ort; `aria-modal` lügt                                                     | `useFocusScope` überall                                                                                           | M       | Fokusfallen; Tests                                               |
| **P-06** | M    | STRUKTURELL                            | Inspector ist bei 768–1279 px ein 320-px-Overlay ohne Verschiebung des Ausschnitts; das ausgewählte Bauteil kann darunter liegen.                                                                                        | `PlannerInner.tsx` 288–302; `FlowCanvas.tsx` 340–453                                                                                                                    | Klassen `md:fixed md:w-80`; bei 1024 px = 31 % der Breite; kein `setCenter` bei Auswahl                                                                         | „Ich ändere etwas, sehe es aber nicht“                                                               | Panelbreite in `fitPanelPadding`/`setCenter` berücksichtigen oder ab 1024 docken                                  | M       | Pan/Fit-Tests                                                    |
| **P-07** | H    | HYPOTHESE                              | Jede Kante abonniert den ganzen Graphen und rechnet pro Update (`crossingSegments` über alle Knoten/Kanten, Label-Nudge, `calculatePathVoltageDrop` im Selektor).                                                        | `CableEdge.tsx` 471–520/580–600; `FlowCanvas.tsx` 491–530                                                                                                               | 5 Store-Abos pro Kante; `allNodes`/`siblingEdges` in Memo-Deps                                                                                                  | O(Kanten × lokale Segmente) pro Frame — **nicht gemessen**                                           | Kreuzungs-/Labelarbeit aus dem Render lösen; `React.memo`; Selektor auf Endpunkte begrenzen                       | L–XL    | Sehr hoch (Routing ist DO-NOT-TOUCH) — nur mit Profiling         |
| **P-08** | M    | STRUKTURELL                            | 38 `window.dispatchEvent(new CustomEvent(...))` in 16 Namen, untypisiert, ohne Payload-Prüfung.                                                                                                                          | `FlowCanvas`, `PlannerInner`, `usePlannerActions`, `usePlannerEntryPlan`, `Sidebar`, `cableRouteStore`                                                                  | Zählung (`planner-fit-view` 12×, `show-bom-modal` 4×, …)                                                                                                        | Tippfehler bleiben stumm; Reihenfolge/Doppelverarbeitung nicht prüfbar                               | Typisierte Event-Map + `emit`/`on`                                                                                | M       | Alle Produzenten/Konsumenten gleichzeitig                        |
| **P-09** | M    | BELEGT (Lücke)                         | Testmatrix ohne 390 und 1024; Tastatur-E2E nur `desktop-1440`; Konsistenztest mockt den Store und prüft den Schlüssel gegen sich selbst.                                                                                 | `playwright.config.ts` 53–67; `planner-keyboard.spec.ts` 85; `PlannerDashboard.test.tsx` 805–822                                                                        | Projekte 1440/768/375/Pixel 5; `test.skip` auf Projektname                                                                                                      | Regressionen in genau den auditierten Bereichen bleiben unsichtbar                                   | Projekte `tablet-1024`, `mobile-390`; Konsistenztest mit echtem Store; Fokus-Tests; Probes als Regression         | M       | Längere CI; neue Fehlschläge (Sinn der Sache)                    |
| **P-10** | L    | STRUKTURELL                            | Abzeichen/Liste zählen Befunde, das Siegel zählt Regeln („x von y angewandt, n nicht erfüllt“) — zwei Einheiten nebeneinander ohne Erklärung der Differenz.                                                              | `PlannerDashboard.tsx` 284/306/371/374; `VerificationSeal.tsx` 176–210                                                                                                  | Zwei Quellen: `warnings` vs. `verification.summary`                                                                                                             | Nutzer misstraut beiden Zahlen                                                                       | Ein Satz Erklärung im Siegel; oder gemeinsame Ableitung                                                           | S       | Texte/Tests                                                      |
| **P-11** | M    | HYPOTHESE                              | Werkzeugleiste scrollt auf 360–767 px horizontal in einem unsichtbaren Streifen (Scrollbalken aus).                                                                                                                      | `globals.css` §7a (1896–1960, 3250–3345); `PlannerToolbar.tsx` 330–562                                                                                                  | `overflow-x:auto` + versteckte Scrollbar; dokumentierte Messung 2026-10-14: 123 px Rest bei 375                                                                 | Aktionen liegen außerhalb, ohne Hinweis                                                              | Fade-Kante/„mehr“-Indikator; Test über sichtbare Aktionen                                                         | S       | Optik; Geometrietests                                            |
| **P-12** | M    | STRUKTURELL                            | Inspector öffnet/schließt über einen Effekt aus der Selektion **und** über einen persistierten Schalter.                                                                                                                 | `PlannerInner.tsx` 96/154–159/443/462; `persistence.ts`                                                                                                                 | `setInspectorOpen(selectionSignature !== '')` bei jeder Auswahländerung                                                                                         | Manuelles Schließen wird überschrieben                                                               | Eine Quelle: Nutzerentscheidung gewinnt                                                                           | S       | Auswahl-/Panel-Tests                                             |
| **P-13** | M    | STRUKTURELL                            | Arbeitsausschnitt (Zoom/Pan) wird nicht persistiert; beim Laden `fitView`, beim Ansichtswechsel nur im Speicher.                                                                                                         | `persistence.ts` (`partialize`); `FlowCanvas.tsx` 566–572                                                                                                               | Kein Viewport im persistierten Ausschnitt                                                                                                                       | Nach Reload ist die Stelle weg — bei großen Plänen schmerzhaft                                       | Viewport je Ansicht persistieren (geklemmt, Fit-Fallback)                                                         | S–M     | Persistenzformat (Abstimmung nötig)                              |
| **P-14** | M    | BELEGT                                 | `structureAutoWiring` und `onLayout` verschlucken Fehler (`catch { … return; }`) ohne Meldung.                                                                                                                           | `graphSlice.ts` 1086–1130, 1135+                                                                                                                                        | Kein `reportPlannerError`, kein Feedback                                                                                                                        | „Automatisch verbinden“ tut sichtbar nichts; Widerspruch zu Regel M                                  | Fehler über `planner-action-feedback` melden                                                                      | S       | Feedback-Tests                                                   |
| **P-15** | M    | STRUKTURELL                            | 303 `!important` in `globals.css`, u. a. Media-Queries mit `data-testid`-Selektoren.                                                                                                                                     | `app/globals.css` (303); 4 in Komponenten                                                                                                                               | Zählung; z. B. `.cad-toolbar [data-testid='action-share']` §7a                                                                                                  | Layout hängt an Test-IDs; Umbenennen bricht unsichtbar                                               | Gestylte Klassen statt Test-IDs; `!important` auf Ausnahmen begrenzen                                             | M–L     | Visuelle Baselines                                               |
| **P-16** | M    | STRUKTURELL                            | Unter 768 px ersetzt jede Auswahl die Zeichenfläche durch das Inspector-Blatt (`inset-0`), ohne Zurück-Kontext.                                                                                                          | `PlannerInner.tsx` 295; `PlannerInspector.tsx` 80–100                                                                                                                   | Klassen + Auswahl-Effekt                                                                                                                                        | Versehentliche Auswahl kostet den Bildschirm                                                         | Sheet mit „Zurück zur Fläche“                                                                                     | S–M     | Mobile-Geometrietests                                            |
| **P-17** | L    | BELEGT                                 | Inspector-Löschen ignoriert die übergebene ID und löscht die **gesamte Auswahl**; die Rückfrage nennt nur ein Bauteil.                                                                                                   | `PlannerInspector.tsx` 121; `Inspector.tsx` 296–311, 389–398; `graphSlice.ts` 523–547                                                                                   | `onDelete={deleteSelected}` (ohne Argument); `deleteSelected` löscht `selectedNodes`/`selectedEdges`; Mehrfachauswahl per `Ctrl/Cmd` (`flowInteraction.ts` 135) | Datenverlust über die benannte Grenze hinaus (rückgängig machbar)                                    | ID durchreichen oder Mehrfachauswahl in der Rückfrage benennen                                                    | S       | Lösch-Tests                                                      |
| **P-18** | L    | STRUKTURELL                            | `useDashboardMetrics` (300 ms Debounce, `JSON.stringify` je Kante) läuft zweimal.                                                                                                                                        | `useDashboardMetrics.ts`; `FlowCanvas.tsx` 1234; `PlannerInspector.tsx` 7                                                                                               | Zwei Instanzen                                                                                                                                                  | Doppelte Arbeit pro Änderung (klein)                                                                 | Einen Messwert teilen                                                                                             | S       | Metrik-Tests                                                     |
| **P-19** | M    | STRUKTURELL                            | Der Hintergrund bleibt bei offenen Blättern bedienbar; kein `inert`/`aria-hidden`; der Canvas bleibt im Tab-Baum.                                                                                                        | `PlannerMenubar.tsx`, `VerificationSeal.tsx`, `WarningCenter.tsx`                                                                                                       | Kein `inert` im Repo (`grep`); Backdrop ist ein `<button>`                                                                                                      | SR liest Hintergrund; Fokus wandert hinter das Blatt                                                 | mit P-05 lösen                                                                                                    | –       | –                                                                |

### 5.2 Zurückgezogen oder präzisiert (8)

| #   | Behauptung aus Fassung 1                                               | Prüfung                                                                                                                                                                           | Status                                                   |
| --- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| R1  | `ELE-007-voc-missing-data` und `-uncomputable` kollidieren             | `type` ist `info` (Zeile 613) bzw. `warning` (Zeile 635); verschiedene Stufen ⇒ verschiedene Schlüssel. Zusätzlich schließen sich die Zweige aus (`return` nach `window-unknown`) | **zurückgezogen**                                        |
| R2  | `DOM-001-polarity-cross` kollidiert mit `SYN-004-domain-crossing`      | gleiche Stufe, gleicher Code — aber disjunkte Prädikate: DOM-001 verlangt beide Enden `DC_ELV`, SYN-004 verlangt ungleiche Domänen                                                | **zurückgezogen**                                        |
| R3  | `TOPO-002-shunt-direct-bypass` kollidiert mit `TOPO-003-shunt-cut`     | TOPO-002 hat `entity.kind: edge`, TOPO-003 `path` (ohne Fokus) ⇒ verschiedene Schlüssel                                                                                           | **zurückgezogen**                                        |
| R4  | `ELE-010-component-limit` kollidiert mit `SYN-002-unmodeled-component` | ELE-010 ist `critical`, SYN-002 ist `info` (`defaultKind: UNVERIFIABLE`)                                                                                                          | **zurückgezogen**                                        |
| R5  | „ab 100 Knoten ist der Drag praktisch eingefroren“                     | keine Browsermessung, nur Funktionsmessung                                                                                                                                        | **Behauptung zurückgenommen**, Hypothese bleibt (§4.2 c) |
| R6  | „10 Zyklen, davon 2 zur Laufzeit“                                      | `probes/cycles.mts`: 1 Laufzeitzyklus, 9 typgeschlossen                                                                                                                           | **korrigiert**                                           |
| R7  | „`guidedMode` ist toter Zustand, der persistiert wird“                 | `uiSlice.ts` 115–124 dokumentiert die bewusste Beibehaltung für `persistence.ts`                                                                                                  | **zurückgezogen**                                        |
| R8  | „drei Anzeigen zeigen drei Zahlen“                                     | Abzeichen, Liste und Statuszeile nutzen dieselbe Liste; nur das Siegel zählt Regeln                                                                                               | **präzisiert** (P-10)                                    |

**Konsequenz:** Die Liste ist von 24 auf 18 Befunde geschrumpft, ohne einen echten Befund zu verlieren — zwei Rows waren Doppelzählungen, zwei Fehlklassifikationen, vier falsche Kollisionen.

---

## 6. Responsive und Barrierefreiheit

### 6.1 Breitenmatrix (Soll 375 / 390 / 768 / 1024 / 1440)

| Breite   | Layout laut Code                                                                               | Risiko                                                               | Testabdeckung                                                              |
| -------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **375**  | Katalog = Schublade, Fußleiste, Inspector = Vollbild-Blatt, Telefon-Menü in der Werkzeugleiste | P-11 (Scrollstreifen), P-16 (Vollbild), P-05 (Menü modal ohne Falle) | `mobile-375`, `mobile-geometry`, `controls-overlap` — **nicht ausgeführt** |
| **390**  | identisch zu 375 (kein eigener Breakpoint)                                                     | dito                                                                 | **kein Projekt** (P-09)                                                    |
| **768**  | Inspector wird `md:fixed` 320-px-Overlay mit Backdrop; Katalog weiter Schublade                | P-06 (verdeckt Auswahl)                                              | `tablet-768`                                                               |
| **1024** | Katalog verschwindet (`lg`), Inspector bleibt Overlay (Dock erst `xl` = 1280)                  | 320 px auf 1024 = 31 %; **zwei Layoutwechsel gleichzeitig**          | **kein Projekt** (P-09)                                                    |
| **1440** | Katalog + Inspector gedockt (288 px), Canvas ~890 px                                           | gering                                                               | `desktop-1440`, visuelle Baselines                                         |

**Horizontaler Seitenscroll:** konstruktiv ausgeschlossen (`planner-root-active` sperrt `html/body`, `overflow` auf Shell/Leiste) und in `mobile-geometry`/`scroll-architecture` abgesichert — kein Befund.

**Überlappungen:** Die schwebenden Elemente (Modus-Chips, Undo-Leiste `bottom-20`, Zoom/MiniMap, Anzeigeoptionen `bottom-[9.5rem]`) sind mehrfach nachjustiert und in `controls-overlap`/`mobile-geometry` abgesichert. `CanvasDisplayOptions` liegt als Leiste mit ~850 px Inhalt bei ~337 px verfügbarer Breite → interner Scroll; gewollt, aber ein zweiter versteckter Scrollbereich.

**Touch-Ziele:** `.cad-btn` erzwingt 44 px, Fußleisten-Tabs werden auf 44 px geprüft, Griff-Trefferflächen haben eigene Tests, das Kontextmenü bietet 44-px-Rasterknöpfe. **Kein Befund.**

### 6.2 Tastatur

Positiv: `planner-keyboard.spec.ts` führt einen kompletten Plan nur mit der Tastatur aus (Katalog per Tab, Hinzufügen per Enter, Verbinden per Enter auf Griffen, Verschieben mit Pfeiltasten, `?`-Dialog mit Fokusfalle, Entf mit Rückfrage). Dazu `focus-visible`-Ringe, `aria-label` an Griffen mit Bedienhinweis, `role="button"` + `tabindex="-1"` für interne Nicht-Handles.

Lücken: Der Test läuft **nur** in `desktop-1440`; auf Touch-Geräten gibt es keinen Tastaturpfad-Test, obwohl dort die Menüs anders aufgebaut sind und genau dort die Fokusfalle fehlt. Das Kontextmenü hat keinen Tastaturweg (`Shift+F10` fehlt) — eine fehlende Standardaffordanz, aber keine Sackgasse: Fixieren geht im `EdgeInspector`, Feinverschieben per Pfeiltasten, Löschen per Entf.

### 6.3 Screenreader

Gut: deutsche Accessible Names an Knoten (eine Gruppe pro Bauteil, §3.6-Tests), Statusänderungen im Namen, Live-Regionen für Speicherzustand und Prüfzahl, `aria-expanded`/`aria-haspopup`, Beschriftungen statt reiner Symbole, `prefers-reduced-motion` respektiert (Test vorhanden).

Schlecht: `aria-modal` ohne Falle (P-05/P-19), Fokusverlust beim Inspector-Schließen, keine `inert`-Abschottung, `role="menu"` ohne Pfeilsemantik. Die Prüfzahl im Abzeichen wird bei < 1400 px per CSS-`::after` aus `data-compact` gezogen, damit `textContent` den vollen Satz behält — klug, aber fragil (kein Test prüft die gerenderte Zahl).

### 6.4 Kontrast und Hierarchie

Rechnerische Prüfung der Token-Paare (hell/dunkel): Text auf Fläche 7,70/7,54; gedämpfter Text 5,76/5,49; Oxide 5,64; Fehler auf Fehlerfläche 5,77/5,64; Warnung 5,66 — **alle ≥ 4,5:1**. Kein Kontrastbefund. (`rendered-contrast.spec.ts` wurde nicht ausgeführt; die Aussage gilt für Tokens, nicht für jeden gerenderten Zustand.)

Hierarchie: klare Rangfolge in der Werkzeugleiste (Primäraktion „Automatisch verbinden“, dann Prüfen/BOM/Export, rechts Status). Schwach ist die Gleichrangigkeit von drei Prüf-Einstiegen (Abzeichen, Siegel, Statuszeile) — visuell drei Mal „Prüfung“, semantisch drei verschiedene Dinge (P-10).

---

## 7. Testqualität

### 7.1 Bestand

| Ebene                                         | Umfang                                                                                | Qualität                                                                                                                                |
| --------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Unit/Integration (Vitest, jsdom)              | 330 Dateien, 4401 Tests, 1 skipped; ~108 Dateien/1420 Tests im Planner-/Store-Bereich | sehr breit, kollokiert, deutsche Namen, viele Verhaltensprüfungen                                                                       |
| Abdeckung (nur Planner + Store, eigene Tests) | 81,84 % Statements / 73,33 % Branches                                                 | solide; Gate existiert nur für `lib/**`                                                                                                 |
| E2E (Playwright)                              | 31 Spezifikationen, 4 Projekte (1440/768/375/Pixel 5)                                 | inhaltlich stark (Tastatur, Geometrie, Überlappung, Kontrast, Scrollarchitektur, Persistenz, Projektdatei, Druck); **in CI grün** (§11) |
| CI                                            | lint/type, Unit, A11y separat, E2E ohne Baseline, Baseline separat                    | sauber getrennt                                                                                                                         |

### 7.2 Schwächen

1. **Zwei fehlende Breiten.** 390 und 1024 fehlen; 1024 ist der Punkt, an dem Katalog und Inspector gleichzeitig umschalten (P-09).
2. **Der Konsistenztest testet die falsche Ebene.** `PlannerDashboard.test.tsx` mockt den Store (inkl. `setPlannerErrors`); der „B-04“-Test prüft `warningDedupeKey` gegen sich selbst und hält damit die Verwechslung fest. Ein Integrationstest mit echtem Store und echten Warnungen würde P-01 sofort zeigen — und genau so einer fehlt.
3. **Übermockte Canvas-Tests.** `FlowCanvas.test.tsx` mockt Store, Metriken und Teile von React Flow; legitim für Unit-Tests, aber die reale Verdrahtung (Selektor → Render → Effekt) prüft nur E2E — und dort nicht die Performance.
4. **Keine Performance-Budgets.** `tests/scale/plannerScale.test.ts` prüft Korrektheit, Determinismus, Nutzerabsicht und Konvergenz bis 250 Knoten — Laufzeit nur als Vitest-Timeout (30/60/120/**600 s**), ausdrücklich „Schutz gegen Hänger, nicht als Zusicherung“. Die Prüfung darf 100-fach langsamer werden, ohne dass ein Test rot wird.
5. **Kein Fokus-Test für die Overlays ohne Falle** — die vorhandenen decken genau die beiden vorbildlichen Komponenten ab.
6. **Feste Zahlen in Tests** (z. B. „2 von 3 kritisch“) machen den P-01-Fix teuer; sie sollten auf berechnete Erwartungen umgestellt werden.

### 7.3 Priorisierte Liste fehlender Tests

| #   | Test                                                                                    | Warum                            | Aufwand |
| --- | --------------------------------------------------------------------------------------- | -------------------------------- | ------- |
| 1   | Integration mit echtem Store: Plan mit zwei BMS-Verletzungen → 2 Befunde, Statuszeile 2 | deckt P-01 ab                    | S       |
| 2   | `AMP-001` + `AMP-002` auf einer Kante → 2 Befunde                                       | deckt P-01 ab, sehr realitätsnah | S       |
| 3   | Zwei Kurzschluss-Pfade → 2 Befunde                                                      | deckt P-01 ab                    | S       |
| 4   | Projekte `tablet-1024` + `mobile-390`                                                   | deckt P-06/P-11                  | S       |
| 5   | Performance-Budget `verificationReportFor` (55 Knoten < 200 ms) + Drag-Smoke            | deckt P-02                       | M       |
| 6   | Fokusvertrag PhoneMenu/Seal/ContextMenu/Panel nach Löschen                              | deckt P-05                       | M       |
| 7   | Tastaturpfad im Projekt `mobile-375`                                                    | deckt P-09                       | M       |
| 8   | Viewport-Persistenz nach Fix                                                            | deckt P-13                       | S       |

Die drei Probe-Skripte sind so geschrieben, dass sie als Vorlage für 1–3 und 5 dienen können.

---

## 8. Top-10 und Umsetzungsreihenfolge

N = Nutzerimpact, T = technische Bedeutung, R = Regressionsrisiko (je 1–5).

| #   | Maßnahme                                                                       | Befund     | N   | T   | R   | Aufwand | Abhängigkeiten                   |
| --- | ------------------------------------------------------------------------------ | ---------- | --- | --- | --- | ------- | -------------------------------- |
| 1   | Befundidentität: `subject` + `ruleId`, ein Befund pro (Regel, Gegenstand)      | P-01       | 5   | 5   | 3   | M       | keine; Tests 1–3 zuerst          |
| 2   | Testmatrix 390/1024 + Konsistenztests mit echtem Store                         | P-09       | 3   | 5   | 1   | M       | sichert 1 ab                     |
| 3   | Prüfung aus dem Drag-Pfad lösen (Signatur + Memo + Hash)                       | P-02       | 5   | 5   | 4   | L       | nach 1; Profiling vorher/nachher |
| 4   | Fokusvertrag `useFocusScope` + `inert`                                         | P-05, P-19 | 4   | 4   | 3   | M       | keine                            |
| 5   | Inspector: Viewport-Offset bei Overlay, Sheet-Kontext mobil                    | P-06, P-16 | 4   | 3   | 2   | M       | nach 4                           |
| 6   | Toten Store-API-Rest entfernen, Zyklen/Layering auflösen                       | P-03, P-04 | 2   | 4   | 3   | M       | Persistenzabsprache              |
| 7   | `window`-Events typisieren                                                     | P-08       | 2   | 4   | 3   | M       | breit, aber mechanisch           |
| 8   | Arbeitsausschnitt persistieren                                                 | P-13       | 3   | 2   | 2   | S–M     | Persistenzabsprache              |
| 9   | Werkzeugleisten-Überlauf sichtbar machen; `!important`/Test-ID-CSS zurückbauen | P-11, P-15 | 3   | 3   | 3   | M–L     | visuelle Baselines               |
| 10  | Kanten-Renderpfad profilen und entlasten                                       | P-07       | 4   | 4   | 5   | L–XL    | nach 3, nur mit Messung          |

**Reihenfolge:** 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10.

Begründung: **1** ist der Sicherheitsbefund mit kleinem Aufwand; er muss zuerst fallen. **2** sichert ihn ab und macht jede weitere Änderung billiger. **3** ist der größte Nutzergewinn, aber riskant und setzt eine stabile Liste voraus. **4/5** sind Barrierefreiheit plus der häufigste Tablet-Frust. **6/7/8** sind Aufräumarbeiten, die 10 erst möglich machen. **9** bricht visuelle Baselines und kommt daher spät. **10** ist die teuerste Maßnahme (Routing-Invarianten) und darf nicht auf Verdacht beginnen.

Summe (aus den Einzelaufwänden addiert): ca. 3,5 Wochen für 1–9, mit 10 ca. 5 Wochen — eine Entwicklerin, inkl. Tests und Baseline-Pflege.

---

## 9. Gegenproben — was ausdrücklich nicht defekt ist

- **Build:** `npm run lint` und `npm run typecheck` laufen mit Exit 0 und ohne Ausgabe.
- **Tests:** 4401 grün, 1 skipped; E2E in CI grün (17 min).
- **Kontrast:** Token-Paare ≥ 4,5:1 in hell und dunkel (rechnerisch).
- **Persistenzkosten:** Serialisierung + Schreiben 0,02–0,19 ms, 4,9–28,2 KiB — kein Performance-Thema.
- **Regel D:** `components/planner/utils/voltage.ts` ist ein reiner Re-Export aus `lib/vde-standards`; die UI rechnet nicht selbst.
- **Regel A:** per ESLint erzwungen und eingehalten.
- **Touch-Ziele:** 44 px flächendeckend; Griff-Trefferflächen getestet.
- **Horizontaler Seitenscroll:** konstruktiv ausgeschlossen und getestet.
- **Speicher/Recovery-Vertrag:** nicht bewertet (fremde Zuständigkeit); die Schnittstelle (`useSaveFailure`, `subscribePlannerStorageCleared`) wirkt sauber.
- **Diagnose-Instrumentierung:** hinter Flag, im Normalbetrieb ohne Kosten.
- **Live-Routing-Throttle:** der trailing Lauf wird beim Unmount abgebrochen (`runner.cancel()`), kein Nachlauf auf unmountete Komponenten. (Ein in Fassung 1 vermuteter Fehler war keiner.)
- **Historie:** 50 Schritte mit 1,5-s-Koaleszenz — bewusst und gut.

---

## 10. Nachweisstand (Abschluss)

### 10.1 Bestätigte Defekte

| ID   | Nachweis                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------- |
| P-01 | Zwei Kollisionen mit echter Engine + echtem Schlüssel ausgeführt; BMS-Schlüssel aus Quelltext + Nachbau |
| P-14 | `catch { … return; }` ohne Meldung, Regel-M-Verstoß                                                     |
| P-17 | Callback-Kette + erreichbare Mehrfachauswahl (`Ctrl/Cmd`) belegt; kein Laufzeittest                     |
| P-09 | Fehlende Projekte/`test.skip` direkt in der Konfiguration                                               |

### 10.2 Strukturell nachgewiesene Probleme

P-02 (Aufrufpfad), P-03, P-04, P-05, P-06, P-08, P-12, P-13, P-15, P-16, P-18, P-19.

### 10.3 Plausible Hypothesen (ohne Messung)

| ID   | Hypothese                                                        | Was sie entscheidet                                            |
| ---- | ---------------------------------------------------------------- | -------------------------------------------------------------- |
| P-07 | Kanten-Rendern ist bei 50–100 Kanten der zweite Kostenblock      | `drag-profile.mts` + Variante mit deaktivierten Kanten-Labels  |
| P-11 | Der unsichtbare Scrollstreifen versteckt bei 360–767 px Aktionen | Messung der sichtbaren Knöpfe bei 375/390                      |
| P-10 | Die Zahl im Siegel wird als Widerspruch zum Abzeichen gelesen    | Nutzertest oder Analytics auf „Siegel geöffnet nach Abzeichen“ |

### 10.4 Nicht bestätigte Befunde

R1–R4 (Kollisionen, §5.2), R5 (Drag eingefroren), R7 (`guidedMode`), R8 (drei Zahlen), ferner die in Fassung 1 vermutete Throttle-Lücke.

### 10.5 Noch erforderliche Browsermessungen

1. **Drag-Profil** (`probes/drag-profile.mts`) bei 60 Knoten: p50/p95/max, Long Tasks — entscheidet P-02/P-07.
2. **Breiten 390 und 1024:** Sichtbarkeit der Werkzeugleisten-Aktionen, Overlay-Geometrie des Inspectors, Fokusverlauf.
3. **Fokus-Audit** der vier Overlays mit Tastatur und Screenreader (VoiceOver/NVDA).
4. **axe-Lauf** der neuen Zustände (PhoneMenu offen, Seal offen, Panel nach Löschen).
5. **Kontrast** der gerenderten Chips/Badges (nicht nur der Tokens).

---

## 11. CI-Status des Pull Requests

Stand 2026-12-01, Run `46724913168` (Branch `arena/2b62d3e0-camp`):

| Job                                    | Ergebnis             | Einordnung                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **End-to-End (Playwright)**            | **pass**, 17 min 1 s | Der PR ist funktional unauffällig; die Testmatrix läuft durch.                                                                                                                                                                                                                                                                                             |
| **Visuelles Gate (nicht blockierend)** | fail                 | Schritt „Pixel-Baselines prüfen“. **Bereits auf dem Basis-Commit `43ce7dc` rot** (Check-Run desselben Commits: derselbe Schritt, zusätzlich Lighthouse). Dieser PR ändert ausschließlich eine Markdown-Datei; das gebaute Abbild der getesteten Seiten ist identisch. **Keine Baseline aktualisiert** — eine Aktualisierung würde die Drift nur verdecken. |
| **Typecheck, Tests & Build**           | fail                 | Ursache: **Format-Check** (Prettier) auf der neuen Datei; alle vorherigen Schritte inkl. Lint, Architektur-, Routing- und Elektrik-Gates waren grün. Behoben durch `prettier --write` (§12).                                                                                                                                                               |
| Requirements-Matrix                    | pass                 | –                                                                                                                                                                                                                                                                                                                                                          |
| Lighthouse-Budget                      | pass (im PR-Run)     | Auf dem Basis-Commit rot — dort also ebenfalls flaky/umgebungsabhängig.                                                                                                                                                                                                                                                                                    |

**Folgerung:** Der PR verändert keinen Produktivcode und keine Baseline. Die einzige von ihm verursachte rote Stelle war die Formatierung; die Pixel-Abweichung ist eine Vorerkrankung des Repos und gehört in einen eigenen Task (`baselines.yml` bewusst manuell, nicht blind).

---

## 12. Methodengrenzen

1. **Keine Browser-Messung.** Playwright-Installation scheitert; alle Geometrie- und Fokusaussagen stammen aus Code/CSS. Vor der Umsetzung von P-06/P-11/P-15 ist ein Lauf mit den vorhandenen Suiten plus den neuen Projekten (390/1024) Pflicht.
2. **Performance ist teilweise Hypothese.** P-02 ist als Funktion gemessen und als Pfad belegt; die Frame-Wirkung ist offen. P-07 ist ausschließlich strukturell belegt. `drag-profile.mts` entscheidet beides in ~15 Minuten Rechenzeit.
3. **Die parallele Sitzung besitzt `persistence.ts` und `storage.ts`.** P-13 (Viewport) berührt das Persistenzformat und darf nicht ohne Abstimmung umgesetzt werden; `guidedMode` bleibt unangetastet (§2.3).
4. **Reproduzierbarkeit.** Alle Zahlen stammen aus den drei lauffähigen Probe-Skripten im Repository; sie nennen Aufwärmläufe, Wiederholungen und Umgebung. `drag-profile.mts` ist beigelegt, aber hier nicht ausführbar.
5. **Formatierung.** Bericht und Skripte sind mit der Repository-Prettier-Konfiguration formatiert (`npm run format:check` ist Teil des CI-Gates).

---

## 13. Anhang — Messungen und Befehle

### A. Verifikationsskalierung (`probes/verify-timing.mts`)

```
Verbraucher | Knoten | Kanten | Min (ms) | Median (ms) | Max (ms)
         10 |     15 |     24 |      7.0 |         8.8 |     11.8
         50 |     55 |    104 |    140.8 |       151.1 |    163.3
        100 |    105 |    204 |    798.7 |       808.8 |    832.5
        250 |    255 |    504 |  12067.2 |     12461.2 |  13064.8
```

### B. Kollisionen (`probes/dedupe-collisions.mts`)

```
M-A  zwei Kurzschluss-Pfade        → 2 Befunde, 1 Schlüssel
M-C  AMP-001 + AMP-002 auf 1 Kante → 2 Befunde, 1 Schlüssel
M-B  BMS-Leitungen derselben Batterie → gleicher Schlüssel (Quelltext + Nachbau)
Widerlegt: ELE-007-Paar, ELE-010/SYN-002, DOM-001/SYN-004, TOPO-002/TOPO-003
```

### C. Zyklen (`probes/cycles.mts`)

```
Zyklen gesamt: 10
  echte Laufzeitzyklen: 1                     (lib/routing/diagnostic/hooks ↔ index)
  durch Typkante geschlossen: 9
  Wertimport-Kanten store → components: 1     (graphSlice.ts → planner/templates.ts)
```

### D. Zählungen

| Größe                                   | Wert                                                                                                            | Quelle                 |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `!important`                            | 303 (`globals.css`), 4 (Komponenten)                                                                            | `grep -c`              |
| `window.dispatchEvent(new CustomEvent(` | 38 Aufrufe, 16 Namen                                                                                            | `grep`/`sort`/`uniq`   |
| `usePlannerStore(`-Aufrufe              | 49 (`components/` + `app/`)                                                                                     | `grep -rn`             |
| Store-Schlüssel                         | 100; 4 Aktionen ohne Konsumenten                                                                                | Referenzzählung        |
| Modulzyklen                             | 10 (1 Laufzeit, 9 typgeschlossen)                                                                               | `madge` + `cycles.mts` |
| Größte Dateien                          | pathfinding 2799, graphSlice 1512, FlowCanvas 1304, NodeInspectors 1301, useLiveValidation 1175, CableEdge 1031 | `wc -l`                |
| Frontend ohne Tests                     | 96 639 Zeilen; Planner-Komponenten 32 313                                                                       | `wc -l`                |
| Coverage Planner + Store                | 81,84 % Statements / 73,33 % Branches                                                                           | `vitest --coverage`    |
| E2E-Projekte                            | 1440 / 768 / 375 / Pixel 5 — keine 390, keine 1024                                                              | `playwright.config.ts` |

### E. Befehle

```bash
npm ci
npx tsx docs/research/planner-quality-audit/probes/dedupe-collisions.mts
npx tsx docs/research/planner-quality-audit/probes/verify-timing.mts
npx tsx docs/research/planner-quality-audit/probes/cycles.mts
npx tsx docs/research/planner-quality-audit/probes/drag-profile.mts   # braucht out/ + Browser
npx madge@8 --circular --extensions ts,tsx --ts-config tsconfig.json components store lib app
npm run format:check
```

---

## 14. Schlussurteil

Der Planner ist kein Prototyp, sondern ein Produkt mit ernsthafter Architektur, echten Schichtregeln, einer selten guten Testbasis und einer Kommentarkultur, die Fehlentscheidungen dokumentiert statt sie zu verstecken. Die drei Hauptbefunde liegen an den Nähten: eine Dedupe-Regel, die die Anzeige beruhigen sollte und dabei Befunde frisst; eine Prüfung, die aus Aktualitätsgründen im Renderpfad sitzt; fünf Overlays mit vier Fokusverhalten.

Die Überarbeitung hat den wichtigsten Befund **präziser und kleiner** gemacht: Es sind nicht „29 Regeln, 9 Codes“, sondern drei benennbare Wege, auf denen der Gegenstand eines Befunds verloren geht — und zwei davon sind mit der echten Engine reproduziert. Sie hat außerdem vier Behauptungen gekostet; das ist der Preis dafür, dass die verbleibenden tragen.

Mit P-01 (3 Tage), P-05 (3 Tage), P-06 (2 Tage) und P-02 (5 Tage) wäre der Planner in den vier Punkten, die ein professionelles Produkt ausmachen — Sicherheit, Bedienbarkeit mit Tastatur/Screenreader, Tablet-Tauglichkeit, Performance bei echten Plänen — in gut zwei Wochen auf einem Niveau, das man mit gutem Gewissen „fertig“ nennen kann. Was fehlt, ist keine weitere Funktion, sondern die Browsermessung, die aus einer Hypothese einen Befund macht.
