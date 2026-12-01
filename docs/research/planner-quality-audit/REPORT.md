# Qualitätsaudit Planner-Frontend

**Gegenstand:** `/planer/` — Zeichenfläche, Katalog, Eigenschaften-Spalte, Werkzeugleiste, Prüfbericht, Dialoge
**Repository:** `CAZE7/Camp` · **Basis-Commit:** `43ce7dcfb44b6bb97b612652c3cbee17cd54cecc` (`main`)
**Branch des Berichts:** `arena/2b62d3e0-camp` (parallele Sitzung: `arena/bef59086-camp` — Speicher/Recovery, **nicht berührt**)
**Datum:** 2026-12-01
**Art:** Unabhängiges Lese- und Messaudit. Keine Implementierung, keine kosmetische Änderung, kein Refactoring.
**Lieferumfang:** ausschließlich dieser Bericht.

---

## 0. Kurzfassung

Der Planner ist **handwerklich überdurchschnittlich**: Lint und Typprüfung laufen fehlerfrei, 4401 Unit-Tests sind grün, es gibt ein reales A11y-Setup (axe, Fokusfallen in den meisten Dialogen, 44-px-Ziele), eine Fehlergrenze um die Zeichenfläche, einen dokumentierten Tastaturpfad und eine für ein Projekt dieser Größe ungewöhnlich gute Kommentarkultur, in der frühere Defekte mit Messwerten festgehalten sind. Die Architekturregeln (`docs/ai/ARCHITECTURE-RULES.md`) werden in den geprüften Bereichen weitgehend eingehalten — insbesondere Regel A (`lib/`-Grenze) und Regel D (keine Elektrik-Mathematik in der UI; `components/planner/utils/voltage.ts` ist ein reiner Re-Export).

Die **drei ernsthaften Befunde** sind anderer Natur als „fehlende Features“:

1. **Prüfbefunde können still verschwinden.** Der Dedupe-Schlüssel für Warnungen besteht aus `code|severity|nodeIds|edgeIds`. Der Code ist eine *Vergröberung* von 29 realen Regel-IDs auf 9 Codes (11 Regeln landen gemeinsam in `PLAN_INCOMPLETE`). Zwei fachlich verschiedene Befunde am selben Bauteil werden dadurch zu einem zusammengelegt — nachgewiesen am BMS-Fall (Lade- und Entladestromgrenze überschritten, gleiche Kante, gleiches Bauteil, beide `critical`). Genau diese Klasse hat der Auftrag als „nicht übereinstimmende Listen“ benannt; sie ist **nicht behoben**, sondern systematisch.
2. **Die Verifikation läuft bei jeder Graph-Änderung synchron mit.** Gemessen: 12 ms / 126 ms / 670 ms / 10,6 s bei 10 / 50 / 100 / 250 Knoten. Da der Drag eines Knotens `nodes` ändert und das Dashboard genau darauf selektiert, wird während des Ziehens pro Frame verifiziert. Ab ~50 Knoten ist das die dominante Frame-Kostenquelle.
3. **Modale Ebenen haben keinen einheitlichen Fokusvertrag.** Zwei von sechs Overlays fokussieren korrekt (AccessibleDialog, ShortcutOverlay), die übrigen nicht: Telefon-Menü **und** Prüfbericht setzen `aria-modal="true"`, bewegen den Fokus aber nicht und fangen Tab nicht; das Kontextmenü deklariert `role="menu"` ohne Pfeilnavigation; der Inspector schließt bei Auswahländerung ohne Fokusziel. Auf 768–1279 px schiebt sich die Eigenschaften-Spalte außerdem als 320-px-Blatt über die Zeichenfläche, ohne den Ausschnitt zu verschieben.

Der Rest ist **Substanz auf mittlerem Niveau**: toter Store-Zustand (5 Schlüssel ohne Konsumenten, `guidedMode` wird weiterhin persistiert, obwohl die Schrittleiste entfernt wurde), 10 Modulzyklen (davon 2 zur Laufzeit), 38 untypisierte `window`-CustomEvents als impliziter Nachrichtenbus, 303 `!important` in `globals.css` (u. a. mit `data-testid`-Selektoren), nicht persistierter Arbeitsausschnitt und eine Testmatrix ohne die beiden risikoreichsten Breiten 390 und 1024.

**Reifegrad:** Funktional produktionsnah, sicherheitlich noch nicht abnahmefähig (Befund 1), Performance bei großen Plänen nicht produktionsnah (Befund 2), Barrierefreiheit „teilweise konform“ statt „konform“ (Befund 3). Die Top-10 in §8 sind so geordnet, dass der sicherheitsrelevante Befund zuerst fällt.

---

## 1. Auftrag, Umfang und Methode

### 1.1 Umfang

| Bereich | Einbezogen |
| --- | --- |
| Einstieg/Rahmen | `app/planer/page.tsx`, `components/Planner.tsx`, `components/PlannerInner.tsx`, `app/globals.css` |
| Kopfleiste/Menüs | `components/planner/PlannerDashboard.tsx`, `ui/PlannerMenubar.tsx`, `ui/PlannerToolbar.tsx`, `ui/PlannerStatusBar.tsx`, `ui/CanvasDisplayOptions.tsx` |
| Zeichenfläche | `components/planner/FlowCanvas.tsx`, `components/planner/ui/*`, `components/edges/*` |
| Katalog/Suche | `components/sidebar/*`, `components/Sidebar.tsx` |
| Eigenschaften | `components/inspector/*`, `components/Inspector.tsx`, `components/planner/PlannerInspector.tsx` |
| Prüfen/Warnen | `ui/WarningCenter.tsx`, `ui/VerificationSeal.tsx`, `hooks/useLiveValidation.ts`, `utils/verificationWarnings.ts`, `lib/planner/plannerError.ts` |
| Dialoge/Overlays | `ui/AccessibleDialog.tsx`, `ui/ConfirmDialog.tsx`, `ui/CanvasContextMenu.tsx`, `ui/ShortcutOverlay.tsx`, `ExpertPanel.tsx`, `BOMModal.tsx`, `AutoWireReviewModal.tsx`, `OnboardingWizard.tsx` |
| Zustand/Datenfluss | `store/slices/*` (lesend), `store/projectFile.ts`, `store/sharePlan.ts` |
| Tests | `tests/e2e/*` (31 Spezifikationen), Kollokationstests der obigen Komponenten, `vitest.config.ts`, `playwright.config.ts`, CI-Workflows |

Nicht Prüfgegenstand (fremde Sitzung / ausgeschlossen): `store/storage.ts`, `store/slices/persistence.ts` (nur gelesen), `store/usePlannerStore.ts` (nur gelesen), Persistenz-/Recovery-Tests. Ebenso außerhalb: elektrische Engine (`lib/verify`, `lib/electrical`, `lib/routing` Mathematik) — nur deren *Aufruf* aus der UI wurde bewertet.

### 1.2 Was tatsächlich ausgeführt wurde

```
npm ci                                   → 427 Pakete, exit 0
npx vitest run                           → 330 Dateien, 4401 Tests grün, 1 skipped, 480 s
npm run lint   (eslint .)                → exit 0, keine Ausgabe
npm run typecheck (tsc --noEmit)         → exit 0, keine Ausgabe
npx vitest run components/planner … store --coverage
                                         → 108 Dateien / 1420 Tests grün, 164 s
                                           Statements 81,84 %, Branches 73,33 %
npx madge --circular components store lib app
                                         → 10 Zyklen (410 Dateien)
Eigene Messskripte (tsx)                 → Verifikationsskalierung, Dedupe-Kollisionen
```

### 1.3 Was **nicht** ausgeführt werden konnte (und warum das die Aussagen begrenzt)

* **Playwright/E2E und axe: nicht gelaufen.** `npx playwright install chromium` scheitert in dieser Umgebung (kein Zugriff auf die Browser-CDN). Es gibt daher **keine** Lebendmessung bei 375/390/768/1024/1440 px, keine echte axe-Auswertung, kein React-Profiling im Browser und keine Screenshot-Prüfung.
* Konsequenz: Geometrie-Aussagen (Breiten, Überlappungen, Sichtbarkeit) sind **aus CSS und Komponentenklassen abgeleitet**, nicht am gerenderten Pixel gemessen. Wo der Bericht Zahlen nennt, stammen sie entweder aus einer *im Repo dokumentierten Messung* (mit Datum, z. B. `globals.css` §7a) oder aus einer von mir ausgeführten Rechnung/Benchmark — die Quelle steht jeweils dabei.
* Kontrast: Die Token-Paare wurden rechnerisch geprüft (Ergebnis ≥ 4,5:1, siehe §7 „Gegenproben“); der vorhandene `rendered-contrast.spec.ts` wurde nicht ausgeführt.
* Ein Teil der Befunde ist deshalb ausdrücklich als **Performance-Hypothese** oder **mit Browser zu verifizieren** markiert. Ich habe nichts als „gemessen“ ausgegeben, was ich nicht gemessen habe.

### 1.4 Bewertungsschema

Jeder Befund trägt eine ID, eine **Priorität** (Critical/High/Medium/Low), einen **Typ** und die geforderten Felder: betroffene Dateien, konkretes Problem, Evidenz/wiedergebbares Beispiel, Auswirkung, Lösung, Aufwand, mögliche Regressionen.

Typen:

* **BELEGTER DEFEKT** — Fehlverhalten ist aus dem Code ableitbar und/oder durch Ausführung reproduziert.
* **ARCHITEKTURPROBLEM** — Struktur verhindert Änderungen, erzwingt Duplikate oder bricht Schichtregeln.
* **UX-PROBLEM** — Interaktion ist mehrdeutig, versteckt, widersprüchlich oder unbequem.
* **PERFORMANCE-HYPOTHESE** — Kosten sind strukturell belegt, die Wirkung im Browser nicht gemessen.
* **LANGFRISTIG** — Verbesserung ohne aktuellen Defekt.

Aufwand: **S** ≤ 0,5 Tag · **M** 1–2 Tage · **L** 3–5 Tage · **XL** > 5 Tage (eine Entwicklerin, inkl. Tests).

---

## 2. Architektur

### 2.1 Aufbau in einem Absatz

`app/planer/page.tsx` → `Planner` → `PlannerInner` (620 Zeilen) ist der Rahmen: Fehlergrenze, `ReactFlowProvider`, Tastatur (Strg+Z/Y/S), Speicher-Watchdog, Fußleiste, Inspektor-Layout. `PlannerDashboard` (459) ist die Chrome-Schicht: Menüleiste, Werkzeugleiste, Prüfabzeichen, Zähler, Feedback-Zeile, Modals. `FlowCanvas` (1304) ist die Zeichenfläche: React-Flow-Verdrahtung, Layout, Drag-and-Drop, Auswahl, Fokus, Routing-Anstoß, Statuszeile. Zustand liegt in einem einzigen Store mit 100 Schlüsseln, aufgeteilt in Slices (`graphSlice` 1512, `uiSlice`, `viewSlice`, `persistence` …). Die Fachlogik sitzt (richtig) in `lib/`; die UI ruft sie über Hooks (`useLiveValidation`, `usePlannerActions`, `useDashboardMetrics`) und über die Store-Actions auf.

Das ist eine **erkennbare Schichtung** und keine „alles-in-einer-Datei“-Anwendung. Die Probleme sitzen an den Nähten: Chrome ↔ Store ↔ Kante, Hook ↔ Hook, Typ ↔ Komponente.

### 2.2 Verantwortlichkeiten und Größen

| Datei | Zeilen | Rollen, die darin liegen |
| --- | --- | --- |
| `components/edges/utils/pathfinding.ts` | 2799 | Suchgraph, Kollision, Lane-Registry, Fallbacks |
| `store/slices/graphSlice.ts` | 1512 | Graphmutation, Historie, Auto-Wire, Layout, Sperren, Undo |
| `components/planner/FlowCanvas.tsx` | 1304 | Rendering **und** Interaktion **und** Routing-Anstoß **und** Statuszeile |
| `components/inspector/NodeInspectors.tsx` | 1301 | 12+ Bauteiltypen in einer Datei, je Typ eigener Formularblock |
| `components/planner/hooks/useLiveValidation.ts` | 1175 | ~30 Regeln als handgeschriebene `if`-Ketten |
| `components/edges/CableEdge.tsx` | 1031 | Darstellung, Maßauflösung, Querschnittsempfehlung, Strommodell, Kreuzungszählung |
| `components/planner/hooks/usePlannerActions.ts` | 961 | Menümodell (6 Menüs), Datei-I/O, Feedback, Busy-Status |
| `components/planner/ui/WarningCenter.tsx` | 885 | Zählung, Filter, Liste, Sheet, Live-Region |
| `components/planner/ExpertPanel.tsx` | 803 | Fachwissen, Auto-Wire-Bericht, eigene Tastatur |
| `app/globals.css` | 5201 | Design-Tokens **und** Layout **und** Responsive-Overrides |

Der Frontend-Bereich (`components/`, `store/`, `lib/`, `app/` ohne Tests) umfasst 96.639 Zeilen; allein `components/planner|inspector|edges|ui|sidebar` 32.313 Zeilen. Es gibt keine Datei über 3000 Zeilen, aber **fünf Komponenten/Hooks über 1000 Zeilen** — jeweils mit mehreren Verantwortlichkeiten. `FlowCanvas` hält 17 `useMemo`, 10 `useEffect`, 10 `useCallback` in einer Datei; das ist kein Stilproblem, sondern der Grund, warum Performance-Änderungen dort teuer sind (jede Änderung berührt einen 1300-Zeilen-Kontext).

**Einordnung:** Kein „God Component“ im engeren Sinn (die Elektrik liegt draußen), aber `FlowCanvas` und `CableEdge` tragen zu viel: Sie kennen Store, React-Flow, Routing-Ergebnis, Strommodell und Darstellung gleichzeitig. Das ist die Stelle, an der jede weitere Funktion teurer wird als die vorige.

### 2.3 Zustandsverwaltung

* **Ein Store, 100 Schlüssel** (`store/slices/types.ts`). 49 Lese-Aufrufe in `components/` + `app/`. Die meisten sind Einzel-Selektoren (gut); einige sind Objekt-Literale mit `useShallow` (notwendig, aber teuer bei jedem Graph-Update).
* **Abgeleiteter Zustand wird in den Store geschrieben**: `PlannerDashboard` berechnet `warnings` und schiebt sie per Effekt als `plannerErrors` in den Store, damit Statuszeile und Zeichenfläche sie lesen können. Das erzeugt einen zweiten Render-Durchlauf pro Änderung und eine zweite „Wahrheit“ (siehe P-01/P-10).
* **Persistiert wird ein Ausschnitt** (`partialize` in `persistence.ts`): `viewMode`, `season`, `nodes`, `edges`, `waterNodes`, `waterEdges`, `isSidebarOpen`, `isInspectorOpen`, `backboneGrouping`, `guidedMode`, `detailLevel`. **Nicht** persistiert: Zoom/Pan/Viewport, Menüzustand, Filter — siehe P-13.
* **Historie** liegt im Store (`historyPast`, `HISTORY_LIMIT = 50`, `HISTORY_COALESCE_MS = 1500`, nicht persistiert). Undo/Redo ist über Menü, Tastatur und schwebende Leiste erreichbar; schnelle Änderungen werden zu einem Schritt zusammengefasst, Layout-Läufe bewusst *nicht* als eigener Schritt geführt (dokumentiert in `graphSlice`). Das ist besser als in vielen Editoren und wird hier ausdrücklich als Positivum vermerkt.

### 2.4 Hooks und Abhängigkeiten

| Hook | Abhängigkeiten | Bewertung |
| --- | --- | --- |
| `useLiveValidation(nodes, edges, report, autoWireReport)` | Plan, Verifikationsbericht | riesig (1175 Z.), rein rechnend, keine Effekte — aber pro Render aufgerufen, siehe P-02 |
| `useDashboardMetrics` | Plan, 300 ms Debounce, `JSON.stringify` je Kante | zweimal instanziiert (`FlowCanvas`→`FloatingMetricsCard` und `PlannerInspector`) |
| `usePlannerActions` | 20+ Store-Felder, 12 Event-Dispatches | baut das komplette Menümodell bei jedem Rendern des Dashboards neu |
| `useMediaCapabilities` | eine `MediaQueryList` je Query, geteilt | vorbildlich (SSR-sicher, ein Listener-Satz) |
| `useSequentialTapConnect`, `useLongPressNodeDrag`, `useTouchContextMenu` | Touch-Pfade, Events | sauber getrennt, Konflikt Long-Press/Kontextmenü dokumentiert gelöst |

Es gibt **keine Zyklen zwischen Hooks**, aber eine Importumkehr: `utils/verificationWarnings.ts` importiert aus `hooks/useLiveValidation.ts` (Zyklus 10) — die Utility hängt damit an einer React-Datei.

### 2.5 Datenfluss beim Verbinden (Beispiel für die Nahtstellen)

`ComponentTile` → `addAtVisibleCenter` (Store) → Canvas misst Knoten → `autoStructurePending` → `structureAutoWiring` (ELK, asynchron) → `planner-fit-view` (CustomEvent) → `FlowCanvas`-Listener → `fitView`. Fünf Stationen, davon zwei über `window`-Events, eine über einen impliziten Store-Flag. Das funktioniert (deshalb gibt es die Kommentare), ist aber **nicht nachvollziehbar ohne die Kommentare** — und genau darunter leidet die Erweiterbarkeit (P-08).

### 2.6 Zyklen

`madge --circular` über 410 Dateien meldet **10 Zyklen**. Wichtig für die Bewertung: neun davon sind reine **Typ**-Importe (`import type`), die zur Laufzeit verschwinden.

| # | Zyklus | Art | Bewertung |
| --- | --- | --- | --- |
| 9 | `components/edges/CableEdge.tsx` → `store/usePlannerStore.ts` → `slices/graphSlice.ts` → `planner/templates.ts` → `CableEdge.tsx` | **Laufzeit** | echte Schichtverletzung: Store importiert Vorlagen, Vorlagen importieren eine Kante, Kante importiert den Store |
| 10 | `planner/utils/verificationWarnings.ts` → `hooks/useLiveValidation.ts` | **Laufzeit** | Utility hängt an React-Hook |
| 8 | `store/usePlannerStore.ts` → `slices/graphInternals.ts` → `slices/types.ts` → `components/edges/WaterPipeEdge.tsx` | Typ | Store-Typen importieren eine UI-Komponente |
| 1 | `lib/domain/cableEdgeData.ts` → `lib/electricalGraph/intent.ts` → `lib/autoWire/primitives.ts` | Laufzeit (lib-intern) | für sich harmlos, aber Zeichen dafür, dass `lib/` keine obere Schicht kennt |
| 2–4 | `lib/verify/types.ts` ↔ `rootCauses.ts` ↔ `events.ts` ↔ `rules.ts` | Typ | Konstruktionsrauschen, nicht dringend |
| 5 | `components/edges/utils/pathfinding.ts` ↔ `pathUtils.ts` | Typ | dito |
| 6 | `lib/routing/diagnostic/hooks.ts` → `index.ts` | Laufzeit | Diagnose-Modul, hinter Flag |
| 7 | `components/edges/CableEdge.tsx` → `utils/voltageDrop.ts` | Typ | dito |

**Auswirkung:** Zyklus 9 bedeutet, dass die Vorlagen (Inhalt) die Darstellung (Kante) kennen und der Store beide — ein Modul, das eine Vorlage beschreibt, lädt damit React-Flow. Zyklus 8 macht die Store-Typen ohne UI-Komponente nicht testbar. Für sich kein Absturz, aber es blockiert genau die Refactorings, die P-02 und P-07 nötig machen.

### 2.7 Fehlerbehandlung

Vorhanden und gut: `ErrorBoundary` um `FlowCanvas` (mit Rettungsangebot statt weißem Bildschirm), `PlannerCrashFallback`, `useSaveFailure` (Quota/Blockade wird sichtbar, inklusive „erneut versuchen“), Eingabeprüfung mit `ValidatingInput`, Sanitizing beim Laden (`migratePlannerPersisted` mit echten Typprüfungen), `ConfirmDialog` statt nativer `confirm`.

Lücken (siehe P-14): `structureAutoWiring` fängt Fehler mit `catch { …set(flag:false); return; }` und meldet **nichts** — der Nutzer drückt „Automatisch verbinden“ und es passiert sichtbar nichts; `applyAdvancedLayout`-Fehler im Raster-Pfad ebenso. Das widerspricht der eigenen Regel M („kein stiller Fallback“), die an anderer Stelle vorbildlich umgesetzt ist.

### 2.8 Wartbarkeit/Erweiterbarkeit — Urteil

* **Gut:** Schichtregeln existieren, sind per ESLint erzwungen (`lib/**`-Importverbot), und werden eingehalten. Fachlogik ist testbar getrennt. Namen und Kommentare sind präzise, Messwerte und frühere Fehlgriffe sind dokumentiert.
* **Schwach:** Zu viele Quellen derselben Wahrheit (Befunde: Store-Liste + `warnings` + `verification`-Summary; Layout: `onLayout` und `onLayoutV2`; Auswahl-Sichtbarkeit: `isInspectorOpen` und abgeleiteter Effekt). Zu viel Kommunikation über untypisierte `window`-Events. Zu viel CSS-Wirkung über `!important`.

---

## 3. Interaktion und UX

### 3.1 Ist der nächste Schritt klar?

**Überwiegend ja.** Die Kette „Bauteil wählen → hinzufügen → verbinden → prüfen → sichern/teilen“ ist im Onboarding, in der leeren Fläche, im Katalog und über den Prüfeinstieg erreichbar. Der Einstieg ist geführt (Beispielplan beim Erstbesuch, `usePlannerEntryPlan` mit Rangfolge Share-Link → Vorlage → Beispiel und Rückfrage, bevor ein eigener Plan überschrieben wird — das ist besser als in den meisten Planern).

**Aber:** Es gibt vier gleichrangige „Prüfen“-Orte mit unterschiedlicher Aussage (Abzeichen mit Zahl, Prüfbericht-Siegel mit anderen Zahlen, Statuszeile mit dritten Zahlen, Dashboard-Zähler), und sie zeigen nicht dieselbe Größe (P-10). Der Nutzer sieht zwei Zahlen nebeneinander und muss entscheiden, welcher er glaubt. Das ist die UX-Seite desselben Fehlers, der in §4 als Befundverlust belegt ist.

### 3.2 Verständlichkeit der Aktionen

* Knöpfe tragen Wort + Symbol, nicht nur Symbol — bis 479 px, wo „Teilen“ verschwindet und „Automatisch verbinden“ auf das Symbol reduziert wird (`globals.css` §7a). Beides bleibt über `aria-label` und `title` benannt; „Teilen“ liegt dann im `⋯`-Menü. Akzeptabel, aber es ist die Stelle, an der die Werkzeugleiste anfängt zu lügen: Ein Knopf, den man nicht sieht, ist keine Option (P-11).
* Menüleiste und `⋯`-Überlauf enthalten **dieselben** Aktionen (`usePlannerActions.menus` und `.overflowMenus`, gleiche `testId`s). Das ist bewusst („sichtbar ist immer nur ein Menü“), erzeugt aber zwei Sortierungen derselben Funktionen, die auseinanderlaufen können.
* Die Bezeichnungen „Aufräumen (Raster)“ und „Plan automatisch anordnen“ sind unterscheidbar — aber der Unterschied (Raster vs. ELK) ist nur über den Tooltip verständlich und für Laien ohne Erklärung, warum zwei ähnliche Dinge existieren.

### 3.3 Versteckte/schwer erreichbare Funktionen

| Funktion | Erreichbarkeit | Befund |
| --- | --- | --- |
| Kabel fixieren / lösen | Eigenschaften der Leitung (`EdgeInspector`) **und** Kontextmenü | zwei Wege; das Kontextmenü selbst ist nur per Zeiger erreichbar (kein `Shift+F10`/`ContextMenu`-Handler, P-05) |
| Bauteil fein verschieben | Kontextmenü (16-px-Schritte) | gut gelöst (WCAG 2.5.7), aber nur per Zeiger erreichbar |
| Katalog auf 768–1023 px | Schublade (Sidebar `lg:hidden`) | sichtbar, ok |
| Inspector auf 768–1279 px | 320-px-Overlay | **überdeckt das ausgewählte Bauteil** (P-06) |
| Werkzeugleisten-Aktionen auf 360–767 px | horizontal scrollender Streifen ohne Scrollbalken | „es gibt mehr“ ist nicht erkennbar (P-11) |
| Zoom/Pan | Buttons, MiniMap, Mausrad, Pinch | vollständig |

### 3.4 Zustände und Rückmeldung

Gut: Speicherzustand als Aussage („Gespeichert“/„Ungespeichert“ mit Zeit im Tooltip und `role="status"`), Busy-Zustand an den Aktionsknöpfen, Feedback-Zeile mit 5-s-Ablauf, Erfolgs-/Fehlermeldungen nach Teilen/Export/Laden, Rückfragen statt sofortigem Löschen, `aria-live` in der Warnzentrale mit stabilem Knoten (der Kommentar dazu beschreibt einen echten früheren Fehler).

Widersprüchlich:
* Inspector öffnet/schließt über einen **Effekt aus der Selektion** (`PlannerInner.tsx` 154–159) *und* über einen Schalter (`isInspectorOpen`, persistiert). Ein manuelles Schließen wird von der nächsten Auswahl überschrieben; ein gespeichertes „geschlossen“ wird beim nächsten Klick auf ein Bauteil ignoriert. Zwei Wahrheiten (P-12).
* Nach dem Löschen eines Bauteils bleibt die Eigenschaften-Spalte offen und zeigt den Leerzustand — der Tastaturfokus fällt dabei auf `<body>` (P-05).
* „Löschen“ existiert an vier Orten (Kontextmenü, Inspector, Entf-Taste, Auswahl-Leiste) mit zwei unterschiedlichen Semantiken: Inspector übergibt `node.id` an `onDelete`, das aber `deleteSelected()` ohne Argument aufruft — bei Mehrfachauswahl löscht die Rückfrage „„X“ wirklich löschen?“ **alle** ausgewählten Elemente (P-17).

### 3.5 Klicks und Wege

Gemessen an der tatsächlichen Implementierung:

* Bauteil hinzufügen: **1 Klick** (bzw. Tap/Enter) — sehr gut, kein Drag-Zwang; Drag nur bei feinem Zeiger ≥ 1024 px.
* Verbinden: 2 Klicks auf Anschlüsse (alternativ Tastatur: Enter auf Griff, dann Zielgriff) — gut; auf Touch gibt es zusätzlich den sequenziellen Tap-Modus.
* Löschen: 2 Schritte (Aktion + Rückfrage) — angemessen für destruktive Aktion.
* Prüfen: 1 Klick (Abzeichen) → Liste; Beheben: 1 Klick („Im Plan zeigen“).
* Umbenennen: über Inspector, Feld ohne Speichern-Knopf (Auto-Apply) — konsistent mit dem Rest.
* Häufigster Reibungspunkt: **jede** Auswahl öffnet auf < 1280 px ein Overlay, das auf < 768 px den ganzen Bildschirm einnimmt. Wer nur kurz prüfen will, wo ein Kabel hingeht, verliert die Fläche (P-16).

### 3.6 Dialoge und Overlays

| Overlay | Rolle | Fokus beim Öffnen | Falle | Fokus zurück | Bewertung |
| --- | --- | --- | --- | --- | --- |
| `AccessibleDialog` (Reset, Projekt öffnen, Bestätigung) | `dialog` + `aria-modal` | ja | ja (Dialog-Stack) | ja | vorbildlich |
| `ShortcutOverlay` (`?`) | `dialog` + `aria-modal` | ja | ja (Tab-Zyklus) | ja | vorbildlich |
| `WarningCenter`-Blatt | `dialog` (nicht modal) | ja (`preventScroll`) | nein | nein | vertretbar, aber inkonsistent |
| `VerificationSeal`-Bericht | `dialog` + **`aria-modal="true"`** | **nein** | **nein** | nein | **Defekt**: modal behauptet, Fokus bleibt auf dem Auslöser, Tab läuft hinter dem Backdrop weiter |
| `PlannerPhoneMenu`-Blatt | `dialog` + **`aria-modal="true"`** | **nein** | **nein** | nein | **Defekt**: behauptet Modalität, erzwingt sie nicht |
| `CanvasContextMenu` | `menu` | erster Knopf | n/a | **nein** | Pfeiltasten fehlen, Fokus geht beim Schließen verloren |
| `ExpertPanel` | Panel ohne Dialogrolle | nein | nein | n/a | als nicht-modales Panel in Ordnung, aber Escape/Fokus sind nicht geregelt |

Das ist der klarste Beleg für „widersprüchliche Interaktionsmuster“: zwei sehr gute Muster und drei Abweichungen davon, ohne dass ein gemeinsamer Baustein sie erzwingt (P-05).

### 3.7 Leere und Fehlerzustände

Vorhanden: Leerzustand der Zeichenfläche, Leerzustand der Prüfliste („Keine Hinweise“, nur wenn wirklich nichts offen ist — inklusive Trassenbefunden), Leerzustand des Katalogs, „keine Bauteile“ in der BOM, Fehlergrenze mit Rettungsweg, Ladefehler beim Projekt-Import mit Meldung.

Schwach: Wenn `structureAutoWiring` oder das ELK-Layout scheitert, gibt es **keinen** Fehlerzustand (P-14). Ebenso wenn die Verifikation intern wirft — der Bericht bleibt stehen, ohne Hinweis auf Veralterung.

---

## 4. Befunde — Kern

Die vollständige Liste mit allen Feldern steht in §5. Hier die drei tragenden Befunde ausführlich, weil sie die Priorisierung bestimmen.

### 4.1 P-01 — Befunde verschwinden im Dedupe (Critical)

**Dateien:** `lib/planner/plannerError.ts` (66–69, 148–160, 169–195), `components/planner/PlannerDashboard.tsx` (45–69, 175–246), `store/slices/uiSlice.ts` (76–81), `components/planner/ui/PlannerStatusBar.tsx` (42–49), `components/planner/hooks/useLiveValidation.ts` (707–775).

**Mechanik.** Jede Warnung wird für den Store in einen `PlannerError` übersetzt:

```ts
code: plannerErrorCodeFromRuleId(w.ruleId),
severity: w.type === 'critical' ? 'critical' : …,
nodeIds: w.focusType === 'node' && w.focusId ? [w.focusId] : [],
edgeIds: w.focusType === 'edge' && w.focusId ? [w.focusId] : [],
```

`plannerErrorCodeFromRuleId` ist eine Kette von Regex-Tests mit dem Fallback `return 'PLAN_INCOMPLETE'`. Der Dedupe-Schlüssel ist `code|severity|nodeIds|edgeIds` — **die Regel-ID ist nicht Teil des Schlüssels**, obwohl sie in `details.ruleId` mitgeführt wird.

**Messung 1 — Vergröberung.** Über alle real erzeugten Regel-IDs (29, aus `lib/verify/*.ts` und den beiden UI-Produzenten) ergibt die Abbildung **9 Codes**:

| Anzahl Regeln | Code | Regeln |
| --- | --- | --- |
| 11 | `PLAN_INCOMPLETE` | `AMP-001-ib-in-iz`, `AUTO-003-parallel-chemistry`, `AUTO-OPEN-QUESTION`, `BANK-SERIES-UNSUPPORTED`, `DATA-001-invalid-load-value`, `DOM-002-positive-to-reference`, `SYN-001-dangling-endpoint`, `SYN-003-unknown-port`, `TOPO-002-dcdc-house-path`, `TOPO-004-ground-loop`, `TOPO-005-fluid-electrical-bridge` |
| 6 | `VOLTAGE_MISMATCH` | `ELE-007-voc-missing-data`, `-uncomputable`, `-window`, `-window-unknown`, `ELE-008-mixed-voltage`, `-voltage-unknown` |
| 2 | `BMS_CURRENT_EXCEEDED` | `ELE-005-bms-charge`, `ELE-005-bms-discharge` |
| 2 | `CONNECTION_DOMAIN_CROSSING` | `DOM-001-polarity-cross`, `SYN-004-domain-crossing` |
| 2 | `CONNECTION_SHORT_CIRCUIT` | `ELE-009-solar-direct`, `TOPO-001-short-path` |
| 2 | `COMPONENT_CURRENT_EXCEEDED` | `ELE-010-component-limit`, `SYN-002-unmodeled-component` |
| 2 | `CONNECTION_SHUNT_BYPASS` | `TOPO-002-shunt-direct-bypass`, `TOPO-003-shunt-cut` |
| 1 | `BANK_AMBIGUOUS_TOPOLOGY` | `BANK-AMBIGUOUS-TOPOLOGY` |
| 1 | `AC_RCD_MISSING` | `RCD-MISSING*` |

**Messung 2 — Kollision ist nicht theoretisch.** Für den BMS-Fall entstehen beide Befunde in **derselben Schleife, auf derselben Kante, mit demselben `focusId`** und beide `critical`:

```ts
// useLiveValidation.ts 741 / 760
warnings.push({ id: `bms-discharge-${battery.id}-${edge.id}`, type: 'critical',
                focusId: battery.id, focusType: 'node',
                ruleId: 'ELE-005-bms-discharge', … });
warnings.push({ id: `bms-charge-${battery.id}-${edge.id}`, type: 'critical',
                focusId: battery.id, focusType: 'node',
                ruleId: 'ELE-005-bms-charge', … });
```

Beide laufen, wenn eine Batterie-Hauptleitung gleichzeitig Last- und Quellenbeiträge trägt (Solar lädt, Wechselrichter zieht) und beide Grenzen überschritten sind. Der Schlüssel ist dann identisch (`BMS_CURRENT_EXCEEDED|critical|bat-1|`). Das ist mit den echten Funktionen reproduziert:

```
ELE-005-bms-discharge + ELE-005-bms-charge -> BMS_CURRENT_EXCEEDED/BMS_CURRENT_EXCEEDED | kept 1/2  <-- BEFUND GEHT VERLOREN
ELE-007-voc-missing-data + ELE-007-voc-uncomputable -> VOLTAGE_MISMATCH/VOLTAGE_MISMATCH | kept 1/2  <-- BEFUND GEHT VERLOREN
DOM-001-polarity-cross + SYN-004-domain-crossing -> CONNECTION_DOMAIN_CROSSING/… | kept 1/2  <-- BEFUND GEHT VERLOREN
TOPO-002-shunt-direct-bypass + TOPO-003-shunt-cut -> CONNECTION_SHUNT_BYPASS/… | kept 1/2  <-- BEFUND GEHT VERLOREN
ELE-010-component-limit + SYN-002-unmodeled-component -> COMPONENT_CURRENT_EXCEEDED/… | kept 1/2  <-- BEFUND GEHT VERLOREN
DOM-002-positive-to-reference + TOPO-004-ground-loop -> PLAN_INCOMPLETE/PLAN_INCOMPLETE | kept 1/2  <-- BEFUND GEHT VERLOREN
```

Der Verlust passiert **zweimal**: zuerst im Dashboard (`warningDedupeKey`, `PlannerDashboard.tsx` 229–235), dann noch einmal im Store (`dedupePlannerErrors`, `plannerError.ts` 148–160). Die Prüfliste zeigt danach **einen** Befund, obwohl zwei Grenzen verletzt sind; die weggefallene Meldung ist die einzige, die „Ladestrom“ statt „Entladestrom“ sagt.

Ein zweiter, wahrscheinlicherer Weg in denselben Verlust: Die BMS-Schleife läuft über **jede** Plus-Kante der Batterie, setzt aber immer `focusId = battery.id` (nicht die Kante). Zwei überlastete Batterie-Plusleitungen (z. B. Batterie → Schiene und Batterie → Wechselrichter) erzeugen damit zwei Warnungen mit identischem Schlüssel — die zweite verschwindet samt ihrem Messwert.

**Grenze der Evidenz:** Ich habe die Schlüsselgleichheit mit den echten Funktionen ausgeführt und die Produzenten im Quelltext gelesen; ich habe **keinen** vollständigen Plan durch den Hook gerendert, um den Verlust Ende-zu-Ende zu zeigen (dafür fehlt die Browser-/Renderumgebung, siehe §10). Die Kollision ist damit bewiesen, die Häufigkeit im Feld nicht gemessen.

**Warum das sicherheitsrelevant ist:** Beide Befunde sind `critical` und betreffen eine Gerätegrenze (BMS). Der Nutzer behebt die sichtbare Ursache (Entladestrom) und glaubt, die Batterie sei sicher — die Ladegrenze bleibt verletzt und unsichtbar. Zusätzlich hängt die Kennzahl „nicht erfüllt“ im Prüfbericht-Siegel an einer anderen Quelle (`verification`-Summary), sodass drei Anzeigen drei Zahlen zeigen können.

**Regression im Test selbst.** Der einzige Test zu diesem Mechanismus (`PlannerDashboard.test.tsx` 805–822, „B-04“) prüft, dass der **Schlüssel** für zwei gleiche Warnungen gleich ist und für unterschiedliche Fokusse ungleich — er schreibt damit die Verwechslung fest, statt sie auszuschließen. Es gibt keinen Test mit zwei *verschiedenen* Regeln am selben Ziel.

**Lösung.** (a) `PlannerError` um `ruleId` erweitern und den Schlüssel auf `ruleId|severity|nodeIds|edgeIds` umstellen; der Code bleibt Kategorie für die Anzeige. (b) Zusätzlich `details.measuredValue/expectedValue` in den Schlüssel nehmen, damit gleichnamige Regeln mit unterschiedlichem Messwert nicht kollidieren. (c) Die zwei Produzenten (Dashboard-`supplemental`, `useLiveValidation`) auf eine Liste ziehen. (d) Test: Plan mit zwei BMS-Verletzungen → Liste enthält 2, Statuszeile zählt 2, Siegel nennt dieselbe Zahl.

**Aufwand:** S–M (0,5–1 Tag inkl. Tests). **Regressionen:** mehr sichtbare Befunde (erwünscht, aber Listen werden länger und Tests mit festen Zahlen brechen); Dedupe-Tests müssen neu geschrieben werden; `warningDedupeKey` wird öffentlich exportiert und in Tests benutzt.

---

### 4.2 P-02 — Verifikation im Drag-Pfad (High, gemessen)

**Dateien:** `components/planner/utils/verificationWarnings.ts`, `lib/verify` (Aufruf), `components/planner/PlannerDashboard.tsx` (141, 241–246), `components/planner/hooks/useLiveValidation.ts`, `components/planner/hooks/useDashboardMetrics.ts`.

**Messung (eigenes Skript, `verificationReportFor` mit synthetischen Plänen):**

| Plan | Knoten/Kanten | Dauer |
| --- | --- | --- |
| klein | 10 / 10 | 12 ms |
| mittel | 50 / 50 | **126 ms** |
| groß | 100 / 100 | **670 ms** |
| sehr groß | 250 / 250 | **10,6 s** |
| Busbäume | 12 / 8 … 12 / 102 | 2,8 ms … **55,5 ms** |
| alle 10 Vorlagen | – | 1,0–3,9 ms |

**Aufrufpfad.** `PlannerDashboard` selektiert `nodes` und `edges` (Zeilen 101–120) und berechnet daraus `verificationReport` per `useMemo`. Ein Drag eines Knotens erzeugt bei jedem Pointer-Frame ein neues `nodes`-Array (React-Flow `onNodesChange` → `applyNodeChanges`). Damit gilt pro Frame: neues Array → neue Referenz → `useMemo` neu → `verificationReportFor` vollständig. Anschließend läuft `useLiveValidation(nodes, edges, report, …)` erneut (1175 Zeilen Regelwerk) und ein Effekt schreibt `setPlannerErrors(...)` in den Store, was einen weiteren Render-Durchlauf auslöst.

Bei 50 Knoten sind das ~126 ms pro Frame allein für die Verifikation — die Zeichenfläche kann dann nicht mit 60 fps folgen (16,7 ms Budget). Bei 100 Knoten ist der Drag praktisch eingefroren. Bemerkenswert: Die Skalentests im Repo kennen diese Kosten und sichern sie bewusst **nicht** ab — Laufzeit ist dort nur ein Timeout (bis 600 s), keine Zusicherung (`tests/scale/plannerScale.test.ts`, Kommentar an `TIME_BUDGET_MS`).

**Wichtig zur Ehrlichkeit:** Ich habe die *Funktion* gemessen, nicht den Browser-Frame. Dass der Drag sie auslöst, ist aus Selektoren und Effekten abgeleitet, nicht profiliert. Die Größenordnung macht die Hypothese aber belastbar; ein 10-Minuten-Profiling im Browser würde sie bestätigen (Anleitung in §9).

**Lösung (Reihenfolge nach Nutzen/Aufwand):**
1. Verifikation **nicht** an die Positionsänderung hängen: `useMemo` auf eine Signatur aus Topologie + relevanten Daten (Knoten-IDs, Typen, Verbindungen, elektrische Werte) statt auf Array-Identität. Positionen sind für die Elektrik irrelevant — sie ändern nur die Darstellung (Regel C: Routing schreibt nur Geometrie).
2. `useLiveValidation` ebenfalls auf diese Signatur stützen und ihr Ergebnis memoisieren.
3. Den Store-Schreibvorgang (`setPlannerErrors`) entkoppeln: nur schreiben, wenn sich die Befundliste inhaltlich geändert hat (Hash), nicht bei jedem Render.
4. Danach, falls nötig: volle Prüfung in einen Worker oder auf „Drag-Ende + Leerlauf“ verschieben (Debounce 200–300 ms mit sichtbarem „prüft …“-Zustand).

**Aufwand:** 2–3 Tage für 1–3, +2 Tage für 4. **Regressionen:** veraltete Befunde während des Ziehens (müssen sichtbar als „wird geprüft“ markiert werden), Testanpassungen bei allen Suiten, die `plannerErrors` nach einem Render erwarten.

---

### 4.3 P-05 — Fokusvertrag der Overlays (High)

**Dateien:** `components/planner/ui/PlannerMenubar.tsx` (186–300), `components/planner/ui/CanvasContextMenu.tsx` (54–70, 150–180), `components/PlannerInner.tsx` (154–159, 295–302), `components/inspector/NodeInspectors.tsx` (Inspector-Löschen), `components/ui/AccessibleDialog.tsx` (Referenz), `components/planner/ui/ShortcutOverlay.tsx` (Referenz).

**Befunde:**

1. `PlannerPhoneMenu` öffnet ein Blatt mit `role="dialog"` **und `aria-modal="true"`**, setzt aber keinen Fokus, fängt Tab nicht und gibt keinen Fokus zurück. Auf 375 px ist das das Hauptmenü: Nach dem Öffnen liegt der Fokus weiter auf dem Auslöser, Tab wandert in die Zeichenfläche **hinter** dem Backdrop. Ein Screenreader liest weiter den Hintergrund, obwohl `aria-modal` das Gegenteil behauptet.
2. `CanvasContextMenu` deklariert `role="menu"` und fokussiert den ersten Knopf, unterstützt aber keine Pfeiltasten. `role="menu"` verlangt nach WAI-ARIA Pfeilnavigation; Tab ist dort nicht die erwartete Bedienung. Beim Schließen (Escape, Außenklick, Aktion) wird der Fokus nicht auf den Auslöser/zurvor fokussierten Fläche zurückgegeben.
3. Inspector: Auswahl leeren (Klick auf Fläche, Löschen des Bauteils) blendet das Panel aus (`xl:invisible` bzw. Unmount des Inhalts). Steht der Fokus in einem Eingabefeld, fällt er auf `<body>`; die nächste Tab-Taste beginnt am Dokumentanfang. Kein Test deckt das ab (kein Fokus-Test außerhalb `planner-keyboard.spec.ts`, das nur `desktop-1440` läuft).
4. `VerificationSeal` setzt `aria-modal="true"` (Zeile 151) und rendert einen Backdrop, bewegt den Fokus beim Öffnen aber **nicht** — er bleibt auf dem Auslöser in der Werkzeugleiste, Tab läuft hinter dem Blatt weiter. `WarningCenter` fokussiert das Panel (`preventScroll`, korrekt), deklariert aber keine Modalität und gibt den Fokus beim Schließen nicht zurück.

**Auswirkung:** Tastatur- und Screenreader-Nutzer verlieren auf Tablet/Handy den Ort, an dem sie waren — genau dort, wo die Menüs die einzige Navigation sind. Für WCAG 2.4.3 (Fokusreihenfolge) und 4.1.2 ist das ein Mangel, nicht nur eine Unbequemlichkeit.

**Lösung:** Einen gemeinsamen Baustein `useFocusScope({ modal })` extrahieren (Fokus setzen, Tab-Zyklus, `inert`/`aria-hidden` für den Hintergrund, Fokus-Rückgabe an ein gemerktes Element) und ihn in PhoneMenu, WarningCenter, Seal, ContextMenu und ExpertPanel verwenden. `AccessibleDialog` und `ShortcutOverlay` sind die Vorlage; sie sollten ihn ebenfalls nutzen, damit es *einen* Vertrag gibt. Fokus-Rückgabe zusätzlich an die Auswahl-Logik hängen (nach dem Löschen: Fokus auf Katalog-Suche oder Zeichenfläche).

**Aufwand:** 2–3 Tage inkl. Tests. **Regressionen:** Fokusfallen können Klicks „schlucken“, wenn sie über `document` statt über Portal-Wurzeln greifen; Tests, die `document.activeElement` prüfen, müssen angepasst werden.

---

## 5. Befundliste

Prioritäten: **C**ritical / **H**igh / **M**edium / **L**ow. Typen wie in §1.4.

### 5.1 Critical

| ID | Typ | Problem | Dateien | Evidenz | Auswirkung | Lösung | Aufwand | Regressionen |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **P-01** | BELEGTER DEFEKT | Dedupe-Schlüssel ignoriert die Regel-ID; 29 Regeln → 9 Codes, 11 → `PLAN_INCOMPLETE`. Zwei verschiedene Befunde am selben Ziel werden einer. | `lib/planner/plannerError.ts` 66–69, 148–160, 169–195; `PlannerDashboard.tsx` 45–69, 175–246; `uiSlice.ts` 76–81; `useLiveValidation.ts` 707–775 | Skriptausgabe §4.1; BMS-Paar gleicher Schlüssel; Test „B-04“ prüft nur den Schlüssel gegen sich selbst | Kritischer Sicherheitsbefund kann unsichtbar werden; drei Anzeigen zeigen verschiedene Zahlen | `ruleId` in Schlüssel und Typ; Messwerte einbeziehen; eine Befundliste | S–M | Mehr sichtbare Befunde; feste Zahlen in Tests; `warningDedupeKey`-Export |

### 5.2 High

| ID | Typ | Problem | Dateien | Evidenz | Auswirkung | Lösung | Aufwand | Regressionen |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **P-02** | BELEGTER DEFEKT (Performance) | Volle Verifikation läuft bei jeder Graph-Änderung synchron, auch während des Draggens. | `PlannerDashboard.tsx` 101–141, 241–246; `verificationWarnings.ts`; `useLiveValidation.ts` | 12/126/670/10 600 ms bei 10/50/100/250 Knoten (eigene Messung); Selektor auf `nodes`/`edges` | Ruckeln ab ~50 Knoten, Stillstand ab ~100; Batterie/CPU-Verbrauch auf Tablets | Signatur statt Referenz; Memo; Store-Schreiben entkoppeln; ggf. Worker | L | Veraltete Befunde während Drag; Tests |
| **P-03** | BELEGTER DEFEKT (toter Zustand) | 5 Store-Schlüssel ohne Konsumenten; `guidedMode` wird weiter persistiert und migriert, obwohl die Schrittleiste entfernt wurde. | `store/slices/types.ts`; `uiSlice.ts` 116–124; `persistence.ts` 172, 215, `partialize` ~205 | Konsumentenzählung über alle 100 Schlüssel: `systemMessage`, `setSystemMessage`, `clearPlannerErrors`, `setGuidedMode`, `setIsLayoutPending` = 0 | Irreführender Vertrag; jedes Persist-Schreiben trägt ein Feld, das nichts steuert; Änderungen an „guidedMode“ wirken nirgends | Schlüssel entfernen (mit Migration, die das Feld ignoriert), Kommentar im Typ | S | Persistenzformat (parallele Sitzung!), Tests, die den Schlüssel setzen |
| **P-04** | ARCHITEKTURPROBLEM | 10 Modulzyklen, davon 2 zur Laufzeit; Store ↔ UI und Vorlagen ↔ Kante. | `CableEdge.tsx`, `store/slices/graphSlice.ts`, `planner/templates.ts`, `store/slices/types.ts`, `WaterPipeEdge.tsx`, `verificationWarnings.ts` ↔ `useLiveValidation.ts` | `madge --circular` (410 Dateien) | Verhindert Lazy-Loading, Store-Tests ohne UI, saubere Typentkopplung | Kanten-Typen in eigenes `types.ts`; Vorlagenkonstanten aus der UI-Schicht; `VerificationWarning` in `lib` | M | Importzyklen brechen heißt Dateien verschieben → breite, aber mechanische Änderung |
| **P-05** | UX-/A11Y-PROBLEM | Kein einheitlicher Fokusvertrag: PhoneMenu und Prüfbericht `aria-modal` ohne Falle/Fokus, Kontextmenü ohne Pfeiltasten/Fokus-Rückgabe, Inspector verliert Fokus beim Schließen/Löschen. | `PlannerMenubar.tsx` 186–300; `VerificationSeal.tsx` 85–97, 145–160; `CanvasContextMenu.tsx` 54–70, 150–180; `PlannerInner.tsx` 154–159; `NodeInspectors.tsx` | Code (keine `inert`/Trap); kein E2E-Fokustest außer `desktop-1440` | Tastatur/SR verlieren den Ort; `aria-modal` lügt | Gemeinsamer `useFocusScope`, in allen Overlays | M | Fokusfallen können Klicks schlucken; Tests |
| **P-06** | UX-PROBLEM | Eigenschaften-Spalte ist bei 768–1279 px ein 320-px-Overlay ohne Verschiebung des Ausschnitts; das ausgewählte Bauteil kann darunter liegen. | `PlannerInner.tsx` 288–302; `FlowCanvas.tsx` 340–453 (`fitView`/`setCenter` ohne Inspector-Offset) | Klassen `md:fixed md:w-80` + Backdrop; bei 1024 px = 31 % der Breite; kein `setCenter` bei Auswahl | „Ich ändere etwas, sehe es aber nicht“; auf Tablets der häufigste Frustrationsmoment | Panelbreite in `fitPanelPadding`/`setCenter` berücksichtigen oder ab 1024 px docken | M | Pan/Scroll-Verhalten, Fit-View-Tests |
| **P-07** | PERF.-HYPOTHESE | Jede Kante abonniert den ganzen Graphen und rechnet pro Update: `calculatePathVoltageDrop` im Selektor, `crossingSegments` über alle Knoten/Kanten, Label-Nudge. | `components/edges/CableEdge.tsx` 471–520, 580–600; `FlowCanvas.tsx` 491–530 (Mega-Selektor) | 5 Store-Abos pro Kante, `siblingEdges`/`allNodes` in Memo-Deps (neue Arrays pro Frame) | O(Kanten × lokale Segmente) pro Frame; bei 100 Kanten zusätzlich zu P-02 | Kreuzungs-/Label-Arbeit aus dem Render lösen (Routing-Pass besitzt sie bereits); `React.memo` mit stabilen Props; Kanten-Selektor auf eigene Endpunkte begrenzen | L | Sehr hoch (Routing ist DO-NOT-TOUCH-Bereich) — nur mit Profiling und Tests anfassen |
| **P-08** | ARCHITEKTURPROBLEM | 38 `window.dispatchEvent(new CustomEvent(...))` in 16 Namen, untypisiert, ohne Payload-Prüfung, teils fire-and-forget. | `FlowCanvas`, `PlannerInner`, `usePlannerActions`, `usePlannerEntryPlan`, `Sidebar`, `cableRouteStore` | Zählung: 38 Dispatches, 16 Namen (`planner-fit-view` 12×, `show-bom-modal` 4×, …) | Tippfehler bleiben stumm; Reihenfolge/Doppelverarbeitung nicht prüfbar; schwer testbar | Typisierte Event-Map + `emit`/`on`-Helfer (oder Store-Actions) | M | Alle Produzenten/Konsumenten gleichzeitig; Tests, die Events feuern |
| **P-09** | TESTQUALITÄT | Matrix deckt die risikoreichsten Breiten nicht ab; Fokus- und Konsistenzverhalten ist nicht getestet. | `playwright.config.ts` 53–67; `planner-keyboard.spec.ts` 85–86; `PlannerDashboard.test.tsx` 805–822 | Projekte nur 1440/768/375/Pixel5; Keyboard-Test nur `desktop-1440`; Dedupe-Test prüft Implementierung | Regressionen genau in den auditierten Bereichen bleiben unsichtbar | Projekte `tablet-1024`, `mobile-390`; Konsistenztest mit echtem Store; Fokus-Tests; Performance-Budget | M | Längere CI; ggf. neue Fehlschläge (das ist der Zweck) |

### 5.3 Medium

| ID | Typ | Problem | Dateien | Evidenz | Auswirkung | Lösung | Aufwand | Regressionen |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **P-10** | UX-PROBLEM | Prüfabzeichen (Zahl der Prüfhinweise) und Prüfbericht-Siegel („x von y Regeln, n nicht erfüllt“) stehen nebeneinander und zählen Verschiedenes. | `PlannerDashboard.tsx` 284, 306, 371, 374; `VerificationSeal.tsx` 176–210 | Zwei Quellen: `warnings` vs. `verification.summary`; unterschiedliche Einheiten, keine Erklärung der Differenz | Nutzer misstraut beiden Zahlen; „nicht übereinstimmende Listen“ in der dritten Ausprägung | Siegel auf „Regeln“ beschriften und die Differenz in einem Satz erklären; oder beide aus einer Quelle | S | Texte/Tests |
| **P-11** | UX-PROBLEM | Werkzeugleiste scrollt auf 360–767 px horizontal in einem unsichtbaren Streifen; bei 375 px bleiben laut Repo-Messung 123 px für Aktionen. | `app/globals.css` §7a (1896–1960, 3250–3345); `PlannerToolbar.tsx` 330–562 | `overflow-x: auto`, `scrollbar-width: none`, `::-webkit-scrollbar{display:none}`; dokumentierte Messung 2026-10-14 | Aktionen liegen außerhalb des Bildes, ohne Hinweis; jede neue Aktion verdrängt still eine andere | Fade-Kante + „mehr“-Indikator; Zählung der sichtbaren Aktionen im Test | S | Optik, Geometrie-Tests |
| **P-12** | UX-PROBLEM | Inspector öffnet/schließt sowohl über einen Effekt aus der Selektion als auch über einen persistierten Schalter. | `PlannerInner.tsx` 96, 154–159, 443, 462; `persistence.ts` | `setInspectorOpen(selectionSignature !== '')` bei jeder Auswahländerung | Manuelles Schließen wird überschrieben; gespeicherter Zustand wirkt nicht | Eine Quelle: Nutzerentscheidung gewinnt, Öffnen nur bei neuem Ziel | S | Auswahl-/Panel-Tests |
| **P-13** | UX-PROBLEM | Arbeitsausschnitt (Zoom/Pan) wird nicht persistiert; beim Laden immer `fitView`, beim Ansichtswechsel nur im Speicher. | `persistence.ts` (`partialize` ohne Viewport); `FlowCanvas.tsx` 340–453, 566–572 | Kein Viewport im persistierten Ausschnitt; `viewportsRef` nur im Modul | Nach Reload ist die mühsam gefundene Stelle weg — bei großen Plänen schmerzhaft | Viewport je Ansicht persistieren (geklemmt, mit Fit-Fallback) | S–M | Persistenzformat (Abstimmung mit paralleler Sitzung), Tests |
| **P-14** | UX-PROBLEM | Auto-Wire-/Layout-Fehler werden still verschluckt. | `store/slices/graphSlice.ts` 1086–1130 (`catch { … return; }`), `onLayout` 1135+ | Kein `reportPlannerError`, kein Feedback bei Exception | „Automatisch verbinden“ tut sichtbar nichts; Widerspruch zu Regel M | Fehler über `planner-action-feedback` melden, Busy-State sauber zurücksetzen | S | Feedback-Tests |
| **P-15** | ARCHITEKTURPROBLEM | 303 `!important` in `globals.css`, u. a. in Media-Queries mit `:has()` und `data-testid`-Selektoren. | `app/globals.css` (303 Vorkommen; 4 in Komponenten) | Zählung; z. B. `.cad-toolbar [data-testid='action-share'] { display:none }` §7a | Layout hängt an Test-IDs; Umbenennen bricht unsichtbar; Kaskade nicht mehr lesbar | Gestylte Klassen statt Test-IDs; `!important` auf dokumentierte Ausnahmen begrenzen | M–L | Hohes visuelles Risiko (Baseline-Snapshots) |
| **P-16** | UX-PROBLEM | Auf < 768 px ersetzt jede Auswahl die Zeichenfläche durch das Inspector-Blatt (`inset-0`), ohne Breadcrumb/Zurück-Kontext. | `PlannerInner.tsx` 295; `PlannerInspector.tsx` 80–100 | Klassen + Auswahl-Effekt | Versehentliche Auswahl kostet den Bildschirm; Orientierung verloren | Blatt als Sheet mit sichtbarem „Zurück zur Fläche“, Auswahl-Highlight beibehalten | S–M | Mobile-Geometrie-Tests |
| **P-17** | BELEGTER DEFEKT (klein) | Inspector-Löschen ignoriert die übergebene ID und löscht die aktuelle Auswahl; bei Mehrfachauswahl entfernt die Rückfrage mehr als benannt. | `PlannerInspector.tsx` 121; `components/Inspector.tsx` 296–311 | `onDelete(deleteSelected)` ohne Argument; `deleteSelected()` löscht alle ausgewählten | Datenverlust über die benannte Grenze hinaus (rückgängig machbar) | ID durchreichen oder Mehrfachauswahl in der Rückfrage benennen | S | Lösch-Tests |
| **P-18** | PERFORMANCE | `useDashboardMetrics` (300 ms Debounce, `JSON.stringify` je Kante) läuft zweimal (FloatingMetricsCard + Inspector). | `hooks/useDashboardMetrics.ts`; `FlowCanvas.tsx` 1234; `PlannerInspector.tsx` 7 | Zwei Instanzen desselben Hooks | Doppelte Arbeit pro Änderung (klein, aber unnötig) | Einen Messwert im Store/Context teilen | S | Metrik-Tests |
| **P-19** | A11Y | Hintergrund bleibt bei offenen Blättern bedienbar (kein `inert`/`aria-hidden`), Canvas bleibt im Tab-Baum. | `PlannerMenubar.tsx` (Backdrop), `WarningCenter.tsx` (Backdrop) | Kein `inert` im Repo (`grep`), Backdrop ist ein `<button>` | SR liest Hintergrund; Fokus kann hinter das Blatt wandern | Mit P-05 gemeinsam lösen | – | – |

### 5.4 Low

| ID | Typ | Problem | Dateien | Auswirkung | Lösung |
| --- | --- | --- | --- | --- | --- |
| **P-20** | ARCHITEKTUR | `onLayout` (Raster) und `onLayoutV2` (ELK) sind zwei Layoutpfade mit unterschiedlicher Sperr-/Fehlerlogik. | `graphSlice.ts` 1135, 1325; `usePlannerActions.ts` 162–282, 698 | Zwei Semantiken für „Plan ordnen“; Fehlerbehandlung nur in V2 | Einen Pfad führen, den anderen als dokumentierten Fallback im selben Aufruf |
| **P-21** | ARCHITEKTUR | `PlannerStatusBar` filtert `plannerErrors` dreimal; mehrere Komponenten rechnen dieselbe Ableitung erneut. | `ui/PlannerStatusBar.tsx` 42–49 | Kleine, wiederholte Arbeit bei jedem Render | Selektoren mit einem Durchlauf |
| **P-22** | UX | Zwei ähnlich benannte Layout-Aktionen ohne sichtbare Erklärung des Unterschieds. | `usePlannerActions.ts` 698 (Menü) | Nutzer wählt zufällig | Kurztext in den Menüeintrag („Raster“ vs. „automatisch“) |
| **P-23** | A11Y | Kein Fokus-Test außerhalb `desktop-1440`; Touch-Tests prüfen Geometrie, nicht Fokus. | `tests/e2e/*` | Fokusregressionen auf Mobil unentdeckt | Teil von P-09 |
| **P-24** | LANGFRISTIG | `FlowCanvas` (1304 Z.) und `CableEdge` (1031 Z.) bündeln zu viele Verantwortlichkeiten. | s. §2.2 | Jede Änderung bleibt teuer | Nach P-02/P-07 in Hook + Darstellung + Interaktion teilen |

---

## 6. Responsive- und A11y-Audit

### 6.1 Breitenmatrix (Soll 375 / 390 / 768 / 1024 / 1440)

| Breite | Layout laut Code | Risiko | Status |
| --- | --- | --- | --- |
| **375** | Katalog = Schublade, Fußleiste mit Tabs, Inspector = Vollbild-Blatt, Werkzeugleiste mit Telefon-Menü | Werkzeugleisten-Aktionen im 123-px-Scrollstreifen ohne Indikator (P-11); jede Auswahl nimmt den Bildschirm (P-16); Menü modal ohne Falle (P-05) | **Testabdeckung vorhanden** (`mobile-375`, `mobile-geometry`, `controls-overlap`), aber nicht ausgeführt |
| **390** | identisch zu 375 (kein eigener Breakpoint) | dito; zusätzlich: keine Testprojekt-Breite | **kein Test** (P-09) |
| **768** | Inspector wird `md:fixed` 320-px-Overlay mit Backdrop; Katalog weiter Schublade | Overlay verdeckt Auswahl (P-06); Fokus/Leseordnung | `tablet-768` vorhanden |
| **1024** | Katalog verschwindet (`lg`), Inspector bleibt Overlay (Dock erst `xl` = 1280) | 320 px Overlay auf 1024 = 31 %; **genau die Breite, an der zwei Layoutwechsel gleichzeitig greifen**, ohne Test | **kein Test** (P-09) |
| **1440** | Katalog + Inspector gedockt (288 px), Canvas ~890 px | gering; Toolbar-Budget 761 px laut Repo-Messung | `desktop-1440`, visuelle Baselines |

**Horizontaler Seiten-Scroll:** nicht vorhanden und mehrfach abgesichert (`planner-root-active` sperrt `html/body`, `overflow` auf Shell/Leiste, Tests in `mobile-geometry`/`scroll-architecture`). Kein Befund.

**Überlappungen:** Die schwebenden Elemente (Modus-Chips oben, Undo-Leiste `bottom-20`, Zoom/MiniMap unten rechts, Anzeigeoptionen `bottom-[9.5rem]`) sind mehrfach nachjustiert und in `controls-overlap.spec.ts`/`mobile-geometry.spec.ts` abgesichert. Aus dem Code: `CanvasDisplayOptions` liegt als Leiste `inset-x-2 bottom-[9.5rem]` mit ~850 px Inhalt bei ~337 px verfügbarer Breite → interner Scroll; das ist gewollt, aber ein zweiter versteckter Scrollbereich (P-11-Muster).

**Touch-Ziele:** `.cad-btn` erzwingt 44 px (`globals.css` 1971–2001), die Fußleisten-Tabs werden in `responsive.spec.ts` auf 44 px geprüft, Griff-Trefferflächen haben eigene Tests (`handleHitTargets.test.ts`), das Kontextmenü bietet 44-px-Rasterknöpfe. **Kein Befund** — das ist over average.

### 6.2 Tastatur

Positiv und belegt: `planner-keyboard.spec.ts` führt einen kompletten Plan nur mit der Tastatur aus (Katalog per Tab, Hinzufügen per Enter, Verbinden per Enter auf Griffen, Verschieben mit Pfeiltasten, `?`-Dialog mit Fokusfalle, Entf mit Rückfrage). Zusätzlich: `focus-visible`-Ringe, `aria-label` an Griffen mit Bedienhinweis, `role="button"` + `tabindex="-1"` für interne Nicht-Handles.

Lücken: Der Test läuft **nur** in `desktop-1440`. Auf Touch-Geräten gibt es keinen Tastaturpfad-Test, obwohl dort die Menüs anders aufgebaut sind (Telefon-Menü-Blatt) und genau dort die Fokusfalle fehlt. Das Kontextmenü hat keinen Tastaturweg (kein `Shift+F10`/`ContextMenu`-Handler, kein Eintrag in der Kürzelliste) — das ist eine fehlende Standardaffordanz, aber keine Sackgasse: Fixieren geht im `EdgeInspector`, Feinverschieben per Pfeiltasten, „Im Plan zeigen“ über den Prüfbericht, Löschen per Entf. Genau deshalb ist es Medium und nicht High.

### 6.3 Screenreader

Gut: deutsche Accessible Names an Knoten (eine Gruppe pro Bauteil, §3.6-Tests), Statusänderungen im Namen, Live-Regionen für Speicherzustand und Prüfzahl, `aria-expanded`/`aria-haspopup` an Auslösern, Beschriftungen statt reiner Symbole (bis auf die 44-px-Verknappung), `prefers-reduced-motion` respektiert (Test vorhanden).

Schlecht: `aria-modal` ohne Falle (P-05/P-19), Fokusverlust beim Inspector-Schließen, keine `inert`-Abschottung, `role="menu"` ohne Pfeilsemantik. Die Prüfzahl im Abzeichen wird bei < 1400 px per CSS-`::after` aus `data-compact` gezogen, damit `textContent` den vollen Satz behält — ein kluger Trick, aber er hängt an CSS-Inhalt und ist damit fragil (kein Test prüft die gerenderte Zahl, nur `textContent`).

### 6.4 Kontrast und visuelle Hierarchie

Rechnerische Prüfung der Token-Paare (hell/dunkel): Text auf Fläche 7,70/7,54; gedämpfter Text 5,76/5,49; Oxide 5,64; Fehler auf Fehlerfläche 5,77/5,64; Warnung 5,66 — **alle ≥ 4,5:1**. Kein Kontrastbefund. (Der vorhandene `rendered-contrast.spec.ts` wurde nicht ausgeführt; die Aussage gilt für Tokens, nicht für jeden gerenderten Zustand, z. B. farbige Chips auf farbiger Fläche.)

Hierarchie: Die Werkzeugleiste hat eine klare Rangfolge (Primäraktion „Automatisch verbinden“, dann Prüfen/BOM/Export, rechts Status). Schwach ist die **Gleichrangigkeit von drei Prüf-Einstiegen** (Abzeichen, Siegel, Statuszeile) — visuell drei Mal „Prüfung“, semantisch drei verschiedene Dinge.

---

## 7. Testqualität

### 7.1 Bestand

| Ebene | Umfang | Qualität |
| --- | --- | --- |
| Unit/Integration (Vitest, jsdom) | 330 Dateien, 4401 Tests, 1 skipped; ~108 Dateien/1420 Tests im Planner-/Store-Bereich | sehr breit; kollokiert; deutsche Testnamen; viele Verhaltensprüfungen (Tastatur, Fokus, Geometrie über `getBoundingClientRect`-Doubles) |
| Abdeckung (nur Planner + Store, eigene Tests) | Statements 81,84 %, Branches 73,33 %, Functions 76,78 % | solide; **aber**: Coverage-Gate existiert nur für `lib/**` (`vitest.config.ts`) |
| E2E (Playwright) | 31 Spezifikationen, 4 Projekte (1440/768/375/Pixel 5) | inhaltlich stark (Tastatur, Geometrie, Überlappung, Kontrast, Scrollarchitektur, Persistenz, Projektdatei, Druck) |
| CI | `quality.yml`: lint/type, Unit, A11y separat, E2E ohne Baseline, Baseline separat | sauber getrennt, sinnvolle Gates |

### 7.2 Schwächen (mit Belegen)

1. **Zwei fehlende Breiten.** 390 und 1024 fehlen; 1024 ist der Punkt, an dem Katalog dockt/undockt und der Inspector noch Overlay ist — die riskanteste Kombination. (P-09)
2. **Konsistenztests testen die falsche Ebene.** `PlannerDashboard.test.tsx` mockt den kompletten Store (`usePlannerStore` als `vi.fn`), inklusive `setPlannerErrors`. Der „B-04“-Test prüft `warningDedupeKey` gegen sich selbst. Ein Integrationstest mit echtem Store (Plan → `warnings` → `plannerErrors` → Statuszeile) würde P-01 sofort zeigen und fehlt.
3. **Übermockte Canvas-Tests.** `FlowCanvas.test.tsx` mockt `useDashboardMetrics`, den Store und React-Flow-Teile. Das ist für Unit-Tests legitim, bedeutet aber, dass die reale Verdrahtung (Selektor → Render → Effekt) nur in E2E geprüft wird — und dort nicht die Performance.
4. **Keine Performance-Budgets.** `tests/scale/plannerScale.test.ts` prüft Korrektheit, Determinismus, Nutzerabsicht und Konvergenz bis 250 Knoten — Laufzeit dagegen nur als Vitest-Timeout (30 s / 60 s / 120 s / **600 s** für 250), ausdrücklich „Schutz gegen Hänger, nicht als Zusicherung“. Damit kann die Verifikation 100-fach langsamer werden, ohne dass ein Test rot wird. Ein Test „`verificationReportFor` < 150 ms bei 50 Knoten“ hätte die Regression von P-02 dauerhaft verhindert. (Achtung: Zeitmessungen in CI sind flaky — als weiche Grenze mit Retry oder als Trenddatei lösen.)
5. **Kein Fokus-Test für die Overlays**, die keine Falle haben (Telefon-Menü, Kontextmenü) — die vorhandenen Fokus-Tests decken genau die beiden vorbildlichen Komponenten ab.
6. **Keine Touch-Tastatur-Kombination**: `planner-keyboard.spec.ts` ist auf `desktop-1440` beschränkt; die mobilen Menüs sind ungetestet tastaturseitig.
7. **Feste Zahlen in Tests** (z. B. „2 von 3 kritisch“) machen P-01-Fixes teuer, obwohl sie fachlich richtig sind — sie müssen auf berechnete Erwartungen umgestellt werden.

### 7.3 Priorisierte Liste fehlender Tests

| # | Test | Warum | Aufwand |
| --- | --- | --- | --- |
| 1 | Integration: Plan mit zwei BMS-Grenzverletzungen → Liste 2, Statuszeile 2, Siegel konsistent | deckt P-01 ab, verhindert Rückfall | S |
| 2 | Projekt `tablet-1024` + `mobile-390` in `playwright.config.ts` | deckt P-06/P-11 und die Breakpoint-Kante ab | S |
| 3 | Performance-Budget `verificationReportFor` (50 Knoten) + Drag-Smoke mit 60 Knoten | deckt P-02 ab | M |
| 4 | Fokusvertrag: Telefon-Menü (Tab bleibt im Blatt, Escape → Fokus zurück), Kontextmenü (Pfeiltasten), Panel nach Löschen | deckt P-05 | M |
| 5 | Viewport-Persistenz nach Fix (Reload → gleicher Ausschnitt) | deckt P-13 | S |
| 6 | Tastaturpfad im Projekt `mobile-375` (Menü statt Menüleiste) | deckt P-09/P-23 | M |
| 7 | Werkzeugleiste: bei 375 px ist jede Aktion entweder sichtbar oder über einen benannten Weg erreichbar | deckt P-11 | S |

---

## 8. Top-10 und Umsetzungsreihenfolge

Bewertung: Nutzerimpact (N) und technische Bedeutung (T) je 1–5; Risiko (R) 1–5 (5 = hohes Regressionsrisiko); Aufwand S/M/L/XL.

| # | Maßnahme | Befund | N | T | R | Aufwand | Abhängigkeiten |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Dedupe-Schlüssel auf `ruleId` umstellen; eine Befundliste; Konsistenztest mit echtem Store | P-01 | 5 | 5 | 2 | S–M | keine (Test 1 zuerst schreiben) |
| 2 | Verifikation aus dem Drag-Pfad lösen (Signatur + Memo + entkoppeltes Store-Schreiben) | P-02 | 5 | 5 | 4 | L | nach 1 (Liste muss stabil sein), Test 3 |
| 3 | Fokusvertrag vereinheitlichen (`useFocusScope`), Telefon-Menü/Kontextmenü/Panels migrieren, `inert` für Hintergrund | P-05, P-19 | 4 | 4 | 3 | M | keine |
| 4 | Inspector: Viewport-Offset bei Overlay (768–1279), sonst docken; Sheet-Kontext auf Mobil | P-06, P-16 | 4 | 3 | 2 | M | nach 3 (Fokus) |
| 5 | Testmatrix 390/1024 + Fokus-/Konsistenztests in CI | P-09, P-23 | 3 | 5 | 1 | M | nach 1, vor 2 sinnvoll |
| 6 | Toten Zustand entfernen, Zyklen 8/9/10 auflösen | P-03, P-04 | 2 | 4 | 3 | M | Persistenzabsprache (parallele Sitzung) |
| 7 | Kanten-Renderpfad profilen und entlasten (nur mit Messung, DO-NOT-TOUCH beachten) | P-07 | 4 | 4 | 5 | L–XL | nach 2, braucht Browser-Profiling |
| 8 | `window`-Events typisieren und auf einen Helfer ziehen | P-08 | 2 | 4 | 3 | M | keine, aber breit |
| 9 | Arbeitsausschnitt persistieren | P-13 | 3 | 2 | 2 | S–M | Persistenzabsprache |
| 10 | Werkzeugleisten-Überlauf sichtbar machen; `!important`/`data-testid`-Styles zurückbauen | P-11, P-15 | 3 | 3 | 3 | M–L | visuelle Baselines |

**Hergeleitete Reihenfolge:** 1 → 5 (Tests, die 1 absichern) → 2 → 3 → 4 → 6 → 8 → 9 → 10 → 7.

Begründung der Reihenfolge: **1** ist ein Sicherheitsbefund mit kleinem Aufwand und ohne Abhängigkeit — er muss zuerst fallen. **5** kommt direkt danach, weil die Tests 1 und 2 absichern und danach jede weitere Änderung billiger machen. **2** ist der größte Nutzergewinn (flüssiges Arbeiten bei realen Plänen), aber riskant und setzt eine stabile Befundliste voraus. **3/4** sind Barrierefreiheit plus der häufigste Tablet-Frust; sie hängen zusammen. **6/8/9** sind Aufräumarbeiten mit mittlerem Risiko, die 7 erst möglich machen. **7** ist die teuerste und riskanteste Maßnahme (Routing-Invarianten) und braucht echtes Profiling — sie darf nicht auf Verdacht beginnen. **10** ist zuletzt, weil visuelle Änderungen die Baseline-Snapshots und die Geometrietests brechen.

Summe des Aufwands (aus den Einzelaufwänden addiert): ca. 3,5 Wochen für 1–10 ohne P-07, mit P-07 ca. 5 Wochen — eine Entwicklerin, inklusive Tests und Baseline-Pflege.

---

## 9. Gegenproben — was ausdrücklich **nicht** defekt ist

Ein Audit ist nur brauchbar, wenn es auch sagt, wo nichts zu holen ist. Geprüft und **ohne Befund**:

* **Build-Gesundheit:** `npm run lint` und `npm run typecheck` laufen mit Exit 0 und ohne Ausgabe.
* **Tests:** 4401 grün, 1 skipped, keine Flakes im Lauf.
* **Kontrast:** Token-Paare ≥ 4,5:1 in hell und dunkel (rechnerisch).
* **Persistenzkosten:** Serialisierung + Schreiben sind mit 0,02–0,19 ms und 4,9–28,2 KiB vernachlässigbar — kein Performance-Thema.
* **Regel D (keine Elektrik-Mathematik in der UI):** `components/planner/utils/voltage.ts` ist ein reiner Re-Export aus `lib/vde-standards`; die UI rechnet nicht selbst. Kein Verstoß in den geprüften Pfaden.
* **Regel A (`lib/`-Grenze):** per ESLint erzwungen und eingehalten.
* **Touch-Ziele:** 44 px flächendeckend; Griff-Trefferflächen getestet.
* **Horizontaler Seitenscroll:** konstruktiv ausgeschlossen und getestet.
* **Speicher-/Recovery-Vertrag:** nicht bewertet (fremde Zuständigkeit), aber die Schnittstelle (`useSaveFailure`, `subscribePlannerStorageCleared`) wirkt sauber.
* **Diagnose-Instrumentierung im Routing:** hinter Flag, im Normalbetrieb ohne Kosten (`isRoutingDiagnosticsEnabled`).
* **Throttle beim Live-Routing:** trailing Lauf wird beim Unmount sauber abgebrochen (`runner.cancel()`), kein Nachlauf auf unmountete Komponenten.

---

## 10. Methodengrenzen und offene Punkte

1. **Keine Browser-Messung.** Playwright-Installation scheitert in dieser Umgebung. Alle Geometrie- und Fokusaussagen sind aus Code/CSS abgeleitet. Vor der Umsetzung von P-06/P-11/P-15 ist ein Lauf mit den vorhandenen Suiten plus den neuen Projekten (390/1024) Pflicht.
2. **Performance ist teilweise Hypothese.** P-02 ist gemessen (Funktion) und strukturell belegt (Aufrufpfad); P-07 ist ausschließlich strukturell belegt. Ein React-Profiler-Lauf mit 60-Knoten-Plan, 10 s Drag und „Ranked“-Ansicht würde P-07 in 15 Minuten entscheiden.
3. **Die parallele Sitzung besitzt `store/slices/persistence.ts` und `storage.ts`.** P-03 (toter `guidedMode`) und P-13 (Viewport) berühren das Persistenzformat und dürfen **nicht** ohne Abstimmung umgesetzt werden.
4. **Wiederholbarkeit.** Die Messungen sind mit `npx tsx` gegen den echten Code entstanden; die Skripte stehen in §11. Sie sind absichtlich klein, damit sie als Regressionstest übernommen werden können.

---

## 11. Anhang — Messprotokolle

### A. Verifikationsskalierung

```ts
// npx tsx probe-verify.mts
import { verificationReportFor } from './components/planner/utils/verificationWarnings';
// synthetischer Plan: n Knoten, n Kanten, eine Batterie, ein Wechselrichter, n Verbraucher
```

Ergebnis: 10/10 → 12 ms · 50/50 → 126 ms · 100/100 → 670 ms · 250/250 → 10,6 s · Busbäume 12/102 → 55,5 ms · alle 10 Vorlagen 1,0–3,9 ms.

### B. Dedupe-Kollision

```ts
// npx tsx probe-dedupe.mts
import { createPlannerError, dedupePlannerErrors, plannerErrorCodeFromRuleId }
  from './lib/planner/plannerError';

const toError = (ruleId: string, type: 'critical' | 'warning' | 'info', focusId: string) =>
  createPlannerError({
    code: plannerErrorCodeFromRuleId(ruleId),
    severity: type,
    category: 'safety',
    nodeIds: [focusId],
    edgeIds: [],
    message: ruleId,
  });

dedupePlannerErrors([
  toError('ELE-005-bms-discharge', 'critical', 'bat-1'),
  toError('ELE-005-bms-charge', 'critical', 'bat-1'),
]).length; // 1 — erwartet: 2
```

### C. Regel-zu-Code-Abbildung

```ts
// npx tsx: ruleIds aus lib/verify/*.ts + useLiveValidation + Dashboard sammeln,
// plannerErrorCodeFromRuleId anwenden, nach Code gruppieren
// → 29 Regel-IDs, 9 Codes, 11 in PLAN_INCOMPLETE (Tabelle in §4.1)
```

### D. Zählungen

| Größe | Wert | Quelle |
| --- | --- | --- |
| `!important` | 303 (`globals.css`), 4 (Komponenten) | `grep -c` |
| `window.dispatchEvent(new CustomEvent(` | 38 Aufrufe, 16 Namen | `grep`/`sort`/`uniq` |
| `usePlannerStore(`-Aufrufe | 49 (`components/` + `app/`) | `grep -rn` |
| Store-Schlüssel | 100, davon 5 ohne Konsumenten | Zählskript über `PlannerState` |
| Modulzyklen | 10 (9 typ-only, 2 laufzeitrelevant, Überschneidung bei 6) | `madge --circular`, 410 Dateien |
| Größte Dateien | pathfinding 2799, graphSlice 1512, FlowCanvas 1304, NodeInspectors 1301, useLiveValidation 1175, CableEdge 1031, usePlannerActions 961, WarningCenter 885, ExpertPanel 803 | `wc -l` |
| Frontend ohne Tests | 96 639 Zeilen; Planner-Komponenten 32 313 | `wc -l` |
| Coverage Planner + Store | 81,84 % Statements / 73,33 % Branches (nur eigene Tests) | `vitest --coverage` |
| E2E-Projekte | 1440 / 768 / 375 / Pixel 5 — **keine 390, keine 1024** | `playwright.config.ts` |

---

## 12. Schlussurteil

Der Planner ist **kein Prototyp mehr**, sondern ein Produkt mit ernsthafter Architektur, echten Schichtregeln, einer selten guten Testbasis und einer Kommentarkultur, die Fehlentscheidungen dokumentiert statt sie zu verstecken. Genau deshalb sind die drei Hauptbefunde so auffällig: Sie liegen nicht dort, wo wenig Sorgfalt war, sondern an den Nähten, die durch Sorgfalt *an einzelnen Stellen* entstanden sind — eine Dedupe-Regel, die die Anzeige beruhigen sollte und dabei Befunde frisst; eine Verifikation, die aus Gründen der Aktualität im Renderpfad sitzt und dabei das Ziehen blockiert; fünf Overlays mit vier Fokusverhalten.

Mit P-01 (1 Tag), P-05 (3 Tage), P-06 (2 Tage) und P-02 (5 Tage) wäre der Planner in den vier Punkten, die ein professionelles Produkt ausmachen — Sicherheit, Bedienbarkeit mit Tastatur/Screenreader, Tablet-Tauglichkeit, Performance bei echten Plänen — **in gut zwei Wochen** auf einem Niveau, das man mit gutem Gewissen „fertig“ nennen kann. Der Rest ist Handwerk, das Zeit hat.
