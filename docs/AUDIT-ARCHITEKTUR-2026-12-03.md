# Unabhängiger Software-Architektur-Audit — Camp

**Stand:** 2026-12-03
**Status:** Prüfbericht (Momentaufnahme, keine Änderung am Produktivcode)
**Prüfobjekt:** gemergter Stand von PR #619
**Commit:** `7c5408890c0bdcf11a5321835204d12a08cdd7e8`
**Rolle:** unabhängiger Principal Software Architect / Senior Systems Engineer
**Art:** Ist-Prüfung der tatsächlichen Implementierung, nicht der Architektur auf dem Papier

---

## 0. Prüfgrundlage

### 0.1 Repository-Stand

| Punkt                       | Befund                                                                                                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Branch                      | `arena/e7700196-camp`                                                                                                                                                                |
| Commit-SHA                  | `7c5408890c0bdcf11a5321835204d12a08cdd7e8`                                                                                                                                           |
| Commit                      | „Merge #619: stabilize mobile 4-view shell, starter-plan race & routing stability (inkl. #621)"                                                                                      |
| Remote-Stand                | `git ls-remote origin refs/heads/main` = identischer SHA; `main` und `origin/main` zeigen auf denselben Commit wie HEAD                                                              |
| Abweichung zum Hauptbranch  | inhaltlich keine — der Arbeitsbranch steht exakt auf dem Merge-Commit von PR #619 (`gh pr view 619`: `state: MERGED`, `mergeCommit.oid = 7c54088…`, `mergedAt 2026-12-03T11:34:29Z`) |
| Git-Status vor der Prüfung  | clean                                                                                                                                                                                |
| Git-Status nach der Prüfung | clean, `git diff --stat` leer                                                                                                                                                        |
| Projektdateien verändert    | keine (der Audit selbst war vollständig read-only)                                                                                                                                   |

**Einschränkung:** Das Repository lag als **Shallow-Clone mit Tiefe 1** vor (`git rev-list --count HEAD` = 1, keine Parent-Commits). Ein Diff „PR #619 gegen seinen Vorgänger" ist daher **nicht** rekonstruierbar. Bewertet wird der **gemergte Zustand**; PR-#619-spezifische Aussagen sind im Text als „nicht per Diff verifizierbar" gekennzeichnet. Alle übrigen Befunde sind am Code belegbar.

### 0.2 Gelesene verbindliche Unterlagen

- `docs/architecture/SYSTEM-ARCHITECTURE.md` (Stand 2026-11-04)
- `docs/architecture/ARCHITECTURE-RULES.md` (Stand 2026-11-04, Regeln A–N, S-1–S-10, O-1–O-5)
- `docs/engineering/ENGINEERING-CONSTITUTION.md` (C-1–C-8, Q-1–Q-10, SC-1–SC-7, M-1–M-5)
- `docs/engineering/DEFINITION-OF-DONE.md` (D-1–D-16, PR-1–PR-7, S-1–S-6)
- ergänzend, weil von diesen Dokumenten als normativ referenziert: `docs/ai/ARCHITECTURE-RULES.md` (dort zusätzlich Regeln **P, Q, R**), `docs/ai/ELECTRICAL-CONTEXT.md`, `docs/ai/KNOWN-PROBLEMS.md`, `docs/adr/0021`, ADRs 0001–0039

### 0.3 Prüfmethodik

Jede Regel, deren Durchsetzung behauptet wird, wurde **unabhängig vom zugehörigen Test** geprüft:

- eigener Import-Graph über 715 Quelldateien (`app/`, `components/`, `lib/`, `store/`) mit 1.789 relativen Kanten
- eigener Tarjan-Lauf (starke Zusammenhangskomponenten) zur Zykluserkennung
- eigene Grep-Scans auf Schichtverletzungen, `any`, `@ts-ignore`, `as unknown as`, `Math.random`, `data.geometry`, `overlap`, Fremdimporte
- Zählung von Modul-Globalen, Caches, Floating Promises, `CustomEvent`s, `window`-Listenern
- Abgleich der SSOT-Tabelle aus `SYSTEM-ARCHITECTURE.md` §4 gegen die **tatsächlichen Aufrufer** im Code

---

## 1. Architekturüberblick (tatsächlich implementiert)

**Stack:** Next.js App Router mit `output: 'export'` (statisch), React 19, React Flow 12 (`@xyflow/react`), Zustand 5 mit `persist`, TypeScript strict + `noUncheckedIndexedAccess`, Vitest, Playwright.

### 1.1 Codevolumen (Produktivcode ohne Tests)

| Verzeichnis   | Dateien | LOC      |
| ------------- | ------- | -------- |
| `components/` | 200     | 46.278   |
| `lib/`        | 158     | 43.610   |
| `scripts/`    | 50      | 11.963   |
| `app/`        | 42      | 6.352    |
| `store/`      | 11      | 4.465    |
| **Summe**     | **411** | ~100.700 |

Zusätzlich **371 Testdateien** (304 davon in `app/components/lib/store`).

### 1.2 De-Facto-Schichten (empirisch aus Importkanten)

```text
app/ (Routen, Seiten)
   ↓
components/  ── enthält die Routing-Engine (edges/utils: 10.542 LOC) ──┐
   ↓                                                                  │
store/  ── importiert aus components/ (5 Dateien, 10 Kanten) ─────────┘  ← Rückkante
   ↓
lib/  (Domain, Elektrik, Routing-Regeln, Verify)  — 43.610 LOC
   ↑
scripts/ (Verifikation)
```

Die dokumentierte **10-Schichten-Architektur existiert real als 4-Schichten-Stapel**. Die als „Schicht 6 — Graph & Routing Engine" deklarierte Ebene liegt physisch in Schicht 1 (`components/`), und die Anwendungsschicht greift auf die UI-Schicht zurück.

### 1.3 Zentrale Zustandscontainer (real, parallel)

1. `store/usePlannerStore.ts` (Zustand, persistiert) — 37 Aktionen in `graphSlice`, 2 Slices + 1 Internals-Modul
2. `components/edges/utils/cableRouteStore.ts` — handgebauter Store mit Modul-Globalen (`let current = new Map(…)`, `Set`-Listener)
3. `store/slices/graphInternals.ts` — `pathDropCache` (WeakMap) mit handgepflegter Signatur
4. `lib/electricalGraph/currentFlow.ts` — `modelCache` (WeakMap)
5. `components/edges/utils/pathfinding.ts` — globaler `Map`-Cache (Limit 256)
6. DOM-CustomEvent-Bus (17 `CustomEvent`, 30 `window.addEventListener`) als sechster, untypisierter Kanal

---

## 2. Executive Summary

Camp ist besser dokumentiert und testseitig disziplinierter als die meisten Projekte dieser Größe — und genau das erzeugt das Kernproblem: Die Dokumentation beschreibt eine Strenge, die der Code an mehreren zentralen Stellen **nicht** einlöst.

Die Regeln **A** (lib↔App), **C** (Routing schreibt keine Elektrik), **G** (eine Geometriequelle), **I** (Kollision = `Infinity`), **J** (eine elkjs-Anbindung), **L** und **N** werden eingehalten und sind durch Tests erzwungen — das wurde unabhängig nachgeprüft, nicht nur den Tests geglaubt: **kein einziger Schichtverstoß in `lib/` (0 Treffer), keine Zyklen im Domain-Kern, keine `data.geometry`-Lesung.**

Die strukturellen Risiken liegen woanders und sind **dieselbe Ursache in vier Erscheinungsformen**: eine fachliche Aussage hat mehr als eine ausführbare Quelle.

1. **Zwei Validierungsautoritäten** (`lib/verify` und `CableEdge.collectEdgeErrors`) urteilen unabhängig über dieselben Schutzfragen — mit eigenen `ruleId`s, eigenen Schweregraden und **ohne gemeinsame Anzeige**.
2. **Eine tote Funktion ist als Single Source of Truth dokumentiert** (`calculateEdgeCurrent`, 0 Produktivaufrufer, 17 Testassertions). Wer sie „korrigiert", ändert nichts am Produkt — und alle Gates bleiben grün.
3. **Vier parallele Defaults für dieselbe fehlende Größe** (Kantenlänge: 1 m, 2 m, 3 m, Geometrie). Derselbe Zustand wird von verschiedenen Modulen unterschiedlich interpretiert.
4. **~1.150 LOC Routing-/GPU-Infrastruktur ohne Produktionsaufrufer**, jede Einheit mit eigener grüner Testdatei — das im eigenen Regelwerk (Constitution §4.3 Nr. 6) verbotene Muster „Tests gegen eine Zwischenrepräsentation, die der Renderer nicht benutzt", in neuer Form.

Dazu kommen drei echte Architekturverstöße (nicht nur Risiken):

- **`store/` importiert aus `components/`** — die Abhängigkeitsmatrix in SYSTEM-ARCHITECTURE §5 verbietet Application → UI explizit (`—`), C-1 verlangt Einseitigkeit.
- **Die Routing-Engine liegt in der UI-Schicht** und importiert zur Laufzeit ein React-Flow-Enum; Schicht 6 existiert damit nicht als Grenze und ist für `lib/` unerreichbar.
- **`lib/routing/diagnostic/` enthält `any` und dateiweite ESLint-Disables** (6 `any`, 10 Dateien) — O-1/Q-1 sind formal verletzt; dieser Bereich ist zusätzlich aus dem Coverage-Gate ausgenommen.

**Gesamturteil: STRUCTURAL RISKS** (Begründung in §10).

---

## 3. Architekturkonformität — Vorgabe → Implementierung → Abweichung → Nachweis

| Regel          | Vorgabe                                                          | Tatsächliche Implementierung                                                                                                                                         | Abweichung       | Nachweis                                                             | Schwere |
| -------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------- | ------- |
| **A**          | `lib/**` importiert nichts aus `components/store/app/benchmarks` | eingehalten                                                                                                                                                          | keine            | eigener Scan: 0 Treffer; `libBoundary.test.ts`, Allowlist leer       | —       |
| **B**          | Domänenlogik kennt kein React / keine React-Flow-Typen in `lib/` | 1 Typimport in `lib/planner/routingV2Adapter.ts:17`; Routing-Engine nutzt `@xyflow/react` **als Wert** (`pathfinding.ts:1`, `:257`)                                  | teilweise        | ARCH-001                                                             | MEDIUM  |
| **C**          | Routing schreibt keine elektrische Semantik                      | eingehalten (nur Lesen für Hop-Priorität, wie in der Regel als Ausnahme benannt)                                                                                     | keine            | Grep auf Schreibzugriffe in `lib/routing` + `components/edges/utils` | —       |
| **D**          | UI implementiert keine elektrischen Berechnungen                 | `components/edges/utils/voltageDrop.ts:172` rechnet Spannungsfall inline; `CableEdge.tsx` führt 13 eigene Regeln und Schweregrade                                    | **verletzt**     | ARCH-006, ARCH-007                                                   | HIGH    |
| **E**          | Keine Geometriezahl außerhalb `lib/routing/tokens.ts`            | durch `scripts/routing/architecture.test.ts` erzwungen, Drift-Guards vorhanden                                                                                       | keine            | CI-Schritt M-6                                                       | —       |
| **F**          | Sicherheit vor Schönheit (I3 schlägt I2)                         | Rangfolge in `pathfinding.ts` (`searchOnce`), per Audit gemessen                                                                                                     | Konvention       | `npm run routing:audit`                                              | LOW     |
| **G**          | Eine Quelle für Kabelgeometrie                                   | eingehalten — 0 Produktivlesungen von `data.geometry`                                                                                                                | keine            | eigener Grep + Test im CI                                            | —       |
| **H**          | Eine Quelle für Kollision/Abstand                                | `collision.ts` als Modell; A\* nutzt dokumentiertes `segmentHitsRect` (Performance-Äquivalent)                                                                       | akzeptiert       | KNOWN-PROBLEMS ROUTE-001/002                                         | LOW     |
| **I**          | `overlap` = `Infinity`                                           | `lib/routing/rules/costModel.ts:125 overlap: Infinity`                                                                                                               | keine            | Code                                                                 | —       |
| **J**          | Eine elkjs-Anbindung, gebündelt                                  | genau ein dynamischer Import: `lib/routing/elk/runner.ts:44`                                                                                                         | keine            | Grep über `elkjs`                                                    | —       |
| **K**          | Deterministisch                                                  | Golden Master + Regression grün; `Math.random` nur in `lib/id.ts` für Nutzer-IDs                                                                                     | keine im Routing | Code + Testnamen                                                     | —       |
| **L**          | Crossings erlaubt, Overlaps verboten                             | `classifyCollision` als einzige Quelle                                                                                                                               | keine            | Code                                                                 | —       |
| **M**          | Kein stiller Fallback bei sicherheitskritischen Werten           | `units.ts` wirft korrekt — aber ELK-Fehler wird still verschluckt (`graphSlice.ts:1167`), Layout-Start wartet still (`FlowCanvas.tsx:629`), Inspector zeigt `?? 3` m | **verletzt**     | ARCH-008, ARCH-011                                                   | HIGH    |
| **N**          | Ungültige Daten kein gültiger Zustand                            | `nodeSchema`/`edgeSchema` + `migratePlannerPersisted` (entfernt statt 0)                                                                                             | keine            | `persistence.ts:150-205`                                             | —       |
| **S-1**        | Genau eine Stromquelle                                           | **Code erfüllt** (`getCableCurrents`); **Doku falsch**: `SYSTEM-ARCHITECTURE.md:115` und `ARCHITECTURE-RULES.md:129` nennen `calculateEdgeCurrent` (0 Aufrufer)      | Doku-Verstoß     | ARCH-012, ARCH-016                                                   | HIGH    |
| **S-2**        | Quellenangabe je Grenzwert                                       | `components/registry` + `source`-Felder in Befunden                                                                                                                  | keine            | Stichprobe                                                           | —       |
| **S-3**        | Datenlücke ≠ Defekt                                              | `validationSeverity.ts`, `UNVERIFIABLE`-Pfade                                                                                                                        | keine            | Stichprobe                                                           | —       |
| **S-4**        | Eine Verbindlichkeit je Verbindung                               | `lib/electricalGraph/intent.ts:145 mayOverride` strikt                                                                                                               | keine            | Code                                                                 | —       |
| **S-5**        | Fehler-/Statusmodelle eindeutig                                  | **drei** Schwere-Ordnungen: `lib/verify/types.ts:102`, `useLiveValidation.ts:139`, `lib/validationSeverity.ts`                                                       | **verletzt**     | ARCH-016                                                             | MEDIUM  |
| **S-6**        | Keine Planung im Renderer                                        | `CableEdge` rechnet `calculateCableIz`, `maxFuse`, 20-cm-Regel selbst                                                                                                | **verletzt**     | ARCH-006, ARCH-007                                                   | HIGH    |
| **S-7**        | Persistenz rettet statt verwirft                                 | `migratePlannerPersisted`, Recovery-Snapshot, `stripDangerousKeys`                                                                                                   | keine            | `persistence.ts`, `usePlannerStore.ts` — überdurchschnittlich        | —       |
| **S-8**        | Determinismus bei AutoWire                                       | Auto-Edge-IDs fortlaufend kanonisch (`lib/autoWire.ts:845-851`)                                                                                                      | keine            | Code                                                                 | —       |
| **S-9 / S-10** | Prozessregeln                                                    | nicht maschinell prüfbar                                                                                                                                             | n/a              | —                                                                    | —       |
| **C-1**        | Einseitig UI → Application → Domain                              | `store/` → `components/` in 5 Dateien                                                                                                                                | **verletzt**     | ARCH-002                                                             | HIGH    |
| **C-5**        | Eine Quelle je Zuständigkeit                                     | 4 konkurrierende Defaults, Preset-Liste dreifach, Stromquelle doppelt dokumentiert                                                                                   | **verletzt**     | ARCH-008, ARCH-012, ARCH-017                                         | HIGH    |
| **O-1 / Q-1**  | Kein `any`, kein Disable als Dauerzustand                        | 6 `any` + 10 dateiweite ESLint-Disables in `lib/routing/diagnostic/`                                                                                                 | **verletzt**     | ARCH-013                                                             | MEDIUM  |
| **O-4**        | Keine Tests löschen/abschwächen                                  | keine Hinweise                                                                                                                                                       | keine            | —                                                                    | —       |

---

## 4. Findings

Format: ID · Titel · Schwere · Confidence · Datei/Zeilen · Regel · Beleg · Auswirkung · Ursache · Korrekturrichtung · Tests.

Legende Schwere: BLOCKER / CRITICAL / HIGH / MEDIUM / LOW.
Art: **Verstoß** (belegte Regelverletzung), **Risiko** (technische Gefahr ohne aktuellen Regelbruch), **Vorschlag**.

---

### ARCH-001 — Die Routing-Engine liegt in der UI-Schicht und ist als Schicht 6 nicht existent

**Schwere:** HIGH · **Confidence:** hoch · **Art:** Verstoß (Schichtmodell) · **Regel:** C-1, Rule B, SYSTEM-ARCHITECTURE §2/§3

**Datei/Zeilen**

```text
components/edges/utils/pathfinding.ts:1     import { Position } from '@xyflow/react';
components/edges/utils/pathfinding.ts:257   case Position.Left:
components/edges/utils/nodeGeometry.ts:3    import { Position, type Node } from '@xyflow/react';
components/edges/utils/  → 10.542 LOC Produktivcode (Engine, Cache, Store, Worker)
lib/routing/            → 11.686 LOC (Regeln, Tokens, Geometrie, Invarianten)
```

Die Engine ist zweigeteilt: Regeln/Tokens in `lib/routing`, Suchschleifen und Assemblierung in `components/edges/utils` (`routeAllCables` allein 832 Zeilen in einer Funktion, `pathfinding.ts` 2.799 LOC mit `hananAStar` 462 Zeilen).

**Technische Problembeschreibung**

`nodeGeometry.ts` behauptet im eigenen Kopfkommentar: „die Routing Engine bekommt weiterhin nur Zahlen (Architektur-Prinzip 3: ‚Routing kennt keine UI')". Das ist auf Modulebene falsch: `pathfinding.ts` switcht auf das **Laufzeit-Enum** `Position` aus `@xyflow/react`. Folge: Der Router ist ohne React-Flow-Paket nicht lauffähig, kann von `lib/` nicht importiert werden (Rule A ist insofern nicht „sauber", sondern strukturell umgangen), ein Web-Worker kann die Engine nicht aus `lib/` laden, und `scripts/`/`benchmarks/` ziehen React in Node-Prozesse.

**Auswirkung**

Jede Änderung an der Suchschleife berührt Dateien der Darstellungsschicht; ein UI-Refactoring (React-Flow-Update, Umbau des Kanten-Renderers) kann die Routing-Korrektheit brechen, ohne dass ein Architekturtest das sieht — `scripts/routing/architecture.test.ts` prüft Inhalte (Tokens, `geometry`, `overlap`), keine Schichtgrenze.

**Ursache**

Historisches Wachstum entlang des Renderers; die Doku hat die Lage beschrieben statt korrigiert (§2 nennt `components/edges/utils/routeAll.ts` ausdrücklich als Schicht 6).

**Korrekturrichtung**

Engine nach `lib/routing/engine/` verschieben; `Position` durch eigene `PortSide`-Union ersetzen (Adapter bleibt in `components/`); Architekturtest „`lib/routing/**` importiert nicht `@xyflow/react`" ergänzen. Kein Verhaltenswechsel nötig — reiner Modulzug.

**Notwendige Tests**

Golden Master byte-identisch nach Verschiebung; neuer Boundary-Test; `routing:audit` unverändert.

---

### ARCH-002 — Umgekehrte Abhängigkeit: Application-Schicht (`store/`) importiert aus der UI-Schicht

**Schwere:** HIGH · **Confidence:** hoch · **Art:** Verstoß · **Regel:** C-1, SYSTEM-ARCHITECTURE §5 (Matrix: Application × UI = `—`)

**Beleg** — 10 Importkanten in 5 Dateien:

```text
store/freshVisit.ts:1-2             → components/nodes/designatorModel, components/planner/templates
store/slices/graphSlice.ts:3-4,6-12 → components/planner/utils/layout, …/collision, …/templates,
                                      components/nodes/designatorModel
store/slices/persistence.ts:1       → components/nodes/designatorModel
store/slices/types.ts:4,5,8,9       → components/nodes/types, components/edges/WaterPipeEdge,
                                      components/planner/ui/overlayRoute, …/PlannerMessageSlot
store/slices/uiSlice.ts:3           → components/planner/ui/overlayRoute
```

**Technische Problembeschreibung**

Die Persistenzschicht (Schicht 8) und der Graph-Slice (Schicht 2) hängen an UI-Modulen. Besonders belastend: `store/slices/types.ts` — der **zentrale Typ des Anwendungszustands** — importiert `WaterPipeEdgeData` aus einer `.tsx`-Komponente und Overlay-Typen aus `components/planner/ui/`. Der Zustandsvertrag der Anwendung ist damit nur mit dem UI-Baum typisierbar.

**Auswirkung**

- Ein Store-Test zieht React-Komponenten (und damit jsdom) nach; die Anwendungsschicht ist nicht headless prüfbar.
- `store/` kann nicht in einem Server-/Skriptkontext verwendet werden — obwohl `scripts/goldenmaster/pipeline.ts` genau das bräuchte (sie nutzt deshalb nur `lib/`).
- Jede UI-Umbenennung ist eine Store-Änderung: Kopplung ohne Vertrag.

**Ursache**

Fachliche Kernmodule (`designatorModel`, `templates`, `layout`, `collision`) wurden in `components/` angelegt, weil sie zuerst von der UI gebraucht wurden; die Domäne hat sie nie übernommen.

**Korrekturrichtung**

`designatorModel`, `templates` (Daten), Wasser-Kanten-Datenform, Overlay-/Message-Typen nach `lib/domain/` verschieben; Re-Exports in `components/` belassen (wie bereits bei `CableEdgeData` in ARCH-001 des Repos praktiziert). Neuer Architekturtest: `store/**` darf `components/**` nicht importieren.

**Notwendige Tests**

`libBoundary`-Analogon für `store/` mit leerer Allowlist (Verfallstest wie beim Vorbild).

---

### ARCH-003 — Zyklische Abhängigkeiten: 6 starke Komponenten, 1 echter Laufzeitzyklus, 1 Zyklus über die Schichtgrenze

**Schwere:** MEDIUM · **Confidence:** hoch (eigener Tarjan-Lauf) · **Art:** Risiko/Verstoß · **Regel:** C-1, „keine zirkulären Importe"

**Beleg** (715 Dateien, 1.789 relative Kanten, SCC > 1):

```text
[LAUFZEIT]         lib/routing/diagnostic/index.ts → hooks.ts (VALUE)
                   lib/routing/diagnostic/hooks.ts → index.ts (VALUE)      ← echter ESM-Zyklus

[SCHICHTGRENZE]    store/slices/types.ts → components/edges/WaterPipeEdge.tsx
                   components/edges/WaterPipeEdge.tsx → store/usePlannerStore.ts
                   components/edges/CableEdge.tsx → store/usePlannerStore.ts (VALUE)
                   store/usePlannerStore.ts → graphSlice.ts → components/planner/templates.ts

[DOMAIN]           lib/electricalGraph/intent.ts:41 → lib/autoWire/primitives.ts (AUTO_EDGE_PREFIX, VALUE)
                   lib/autoWire/primitives.ts → lib/domain/cableEdgeData.ts (type)
                   lib/domain/cableEdgeData.ts → lib/electricalGraph/intent.ts (type)

[SONSTIGE]         pathfinding ↔ pathUtils · lib/verify (rules/events/types/rootCauses)
                   useLiveValidation ↔ verificationWarnings
```

**Technische Problembeschreibung**

Nur der Diagnostic-Zyklus ist zur Laufzeit wirksam (`index` re-exportiert `hooks`, `hooks` importiert den Session-Zugriff aus `index`). Er funktioniert derzeit nur, weil beide Zugriffe innerhalb von Funktionen erfolgen; eine Nutzung auf Modulebene (z. B. eine Konstante) würde `undefined` liefern — ein Fehler, der von keinem Test gefunden würde, weil er von der Importreihenfolge abhängt.

**Auswirkung**

- `lib/electricalGraph/intent.ts` (Domänenwahrheit über Verbindlichkeit) hängt an `lib/autoWire/primitives.ts` (Planungsalgorithmus) — eine Inversion innerhalb der Domäne: die Semantik „ist das eine Auto-Kante?" wird über einen ID-Präfix eines Algorithmus-Moduls beantwortet.
- Typzyklen über `store` ↔ `components` sind erased, binden aber die Verträge aneinander (ARCH-002).

**Ursache**

Fehlende Boundary-Tests für `store/` und für Modul-Beziehungen innerhalb von `lib/`; die Zyklen entstanden durch nachträgliche Importe einzelner Konstanten.

**Korrekturrichtung**

`AUTO_EDGE_PREFIX` nach `lib/domain/edgeIdentity.ts`; `hooks.ts` importiert den Session-Zugriff aus `./session` statt aus `./index`; `WaterPipeEdgeData` nach `lib/domain/` (ARCH-002). Importgraph-Test mit SCC-Prüfung in CI.

**Notwendige Tests**

SCC-Test über `lib/**` und `store/**`; Bestätigung, dass der Diagnostic-Zyklus aufgelöst ist.

---

### ARCH-004 — God Slice: `graphSlice.ts` vereint 37 Aktionen aus neun Zuständigkeitsbereichen

**Schwere:** HIGH · **Confidence:** hoch · **Art:** Risiko · **Regel:** SYSTEM-ARCHITECTURE §3 (Schicht 2: „Darf NICHT: reine Domänenlogik duplizieren"), C-5

**Beleg** `store/slices/graphSlice.ts` — 1.677 Zeilen, 37 Top-Level-Aktionen:

```text
setNodes/Edges/WaterNodes/WaterEdges, on*Change, onSelectionChange, focusElement, deleteSelected,
updateNodeData, handleChangeLength/FuseSize/FuseOffset/FuseType/CableConditions/FuseI2,
setEdgeIntent, captureLockedWaypoints, handleChangeAcProtection, isValidConnection, onConnect,
autoWireSystem, previewAutoWire, applyAutoWirePreview, dismissAutoWirePreview, onLayout,
applyTemplate, onDrop, onCustomDrop, addNode, undo, redo, clearPlan, importProject,
calculatePathVoltageDrop, onLayoutV2, structureAutoWiring
```

Enthalten sind: Graph-CRUD, Undo/History, AutoWire-Orchestrierung, ELK-Layout-Orchestrierung mit Sequenzzähler, Vorlagenanwendung, Drag&Drop-Platzierung, Kollisionsvermeidung, Import und eine abgeleitete elektrische Größe (`calculatePathVoltageDrop`, `:1656`).

**Technische Problembeschreibung**

Die Datei ist nicht „zu groß", sondern mehrfach zuständig: fünf Änderungen aus fünf Fachbereichen landen in derselben Datei und derselben History-Mechanik. Zwei konkrete Kopplungswirkungen:

1. `handleChangeCableConditions` (`:696-710`) validiert Preset-IDs inline gegen eine hart kodierte Liste — eine **dritte** Kopie der Preset-Wahrheit aus `lib/cableConditions.ts` (ARCH-017).
2. `calculatePathVoltageDrop` (`:1656`) ist ein Lesezugriff der Anzeige, der über `lib/autoWire/sizing.ts` (`relevantCumulativeDrop`) rechnet und das Ergebnis in einem globalen WeakMap-Cache mit handgepflegter Signatur hält (ARCH-009). Die Anzeige hängt damit an der Planungsdimensionierung.

**Auswirkung**

- Änderungen an AutoWire, Layout, Templates, Persistenz und Elektrik konvergieren auf eine Datei: Merge-Konflikte zwischen Beiträgen sind strukturell angelegt (Kontext C-7).
- Unit-Testbarkeit: „Layout-Orchestrierung" ist nicht ohne „Graph-CRUD" testbar; 1.619 Zeilen `usePlannerStoreExtended.test.ts` sind der Preis.

**Ursache**

Slice-Zuschnitt nach Datenbesitz („alles, was die vier Graph-Arrays atomar ändert"), nicht nach Verantwortung.

**Korrekturrichtung**

Aufteilung in `graphSlice` (CRUD/History), `edgePropertiesSlice` (Inspektorfelder), `layoutSlice` (ELK/Dagre), `templateSlice`, `autoWireSlice`; die elektrische Ableitung aus dem Store nach `lib/electricalGraph` verschieben und nur das Ergebnis halten. Ein Schritt pro PR, Golden-Master-gesichert.

**Notwendige Tests**

Nach jedem Schnitt: `usePlannerStore*`, `goldenMaster`, `routing:audit`, E2E-Planerpfad.

---

### ARCH-005 — God Components: `FlowCanvas` (1.387) und `CableEdge` (1.031, ein 600-Zeilen-Rumpf)

**Schwere:** MEDIUM · **Confidence:** hoch · **Art:** Risiko · **Regel:** „Komponenten mit zu vielen unabhängigen Aufgaben"

**Beleg**

```text
components/planner/FlowCanvas.tsx  1.387 LOC · 44 Imports · 18 useMemo · 11 useCallback · 10 useEffect
                                   zusätzlich 11 eigene Hooks (useCableRoutes, usePlannerDragDrop,
                                   useLongPressNodeDrag, useSequentialTapConnect, useSaveFailure,
                                   useAccessibleHandles, useTouchContextMenu, …)
components/edges/CableEdge.tsx     1.031 LOC · eine Komponente ab :407 · collectEdgeErrors ab :135
```

**Technische Problembeschreibung**

`FlowCanvas` ist gleichzeitig Renderer, Layout-Koordinator (startet ELK bei Messbereitschaft, `:622-637`), Viewport-Verwalter (`:639-668`), Drag&Drop-Ziel, Tastatur-/Touch-Eingabeschicht und DOM-Abfrager (`document.querySelector('.planner-canvas .react-flow__pane')`, `:665`). `CableEdge` ist Renderer **und** Regelwerk (13 Regeln, ARCH-006).

**Auswirkung**

- Ein Fehler in der Layout-Anzeige und ein Fehler in der Kabelbeschriftung haben dieselbe Datei als Fehlerort; jede Änderung riskiert Screenshot-Regressionen an sechs Breakpoints.
- `CableEdge` ist pro Kante gemountet (bis ca. 40 Kanten) und rechnet pro Render 13 Regeln — die elektrische Wahrheit wird N-mal pro Frame hergestellt.

**Korrekturrichtung**

`CableEdge` in `CableEdgeView` (reine Darstellung) + `edgeFindings(edge)` (aus `lib/verify`) trennen; `FlowCanvas` in `CanvasShell` (RF-Setup) + `useLayoutRequest` + `useViewportPolicy`.

**Notwendige Tests**

Komponententests RTL je getrennter Einheit; visuelle Baseline 375/768/1440 nach Umbau; Prüfsiegel- und Warn-Zentrale-Tests.

---

### ARCH-006 — Zwei konkurrierende Validierungsautoritäten ohne gemeinsame Anzeige

**Schwere:** HIGH · **Confidence:** hoch · **Art:** Verstoß · **Regel:** C-5, Rule D, S-5, S-6

**Beleg**

```text
components/edges/CableEdge.tsx:135  export const collectEdgeErrors = (input) => { … }   // 13 Regel-IDs
  'thermal-overload', 'fuse-too-large', 'fuse-below-minimum', 'fuse-missing',
  'ampacity-outside-model', 'drop-exceeded', 'main-fuse-distance', 'fuse-offset', …

lib/verify/ampacity.ts:486          AMP-001-ib-in-iz   (I_b ≤ I_n ≤ I_z)
lib/verify/ampacity.ts:670          AMP-002-i2-vs-iz   (I₂ ≤ 1,45·I_z)
lib/verify/protection.ts            RCD-/Netzform-Regeln
components/planner/hooks/useLiveValidation.ts:224  „zwei Quellen, klar getrennt" (Kommentar)
components/planner/ui/WarningCenter.tsx:15         speist sich aus useLiveValidation — NICHT aus CableEdge
```

`collectEdgeErrors`-Ergebnisse werden ausschließlich in der Kante selbst gerendert (Label/Chips); sie erreichen die Warn-Zentrale nicht.

**Technische Problembeschreibung**

Für dieselbe Schutzfrage existieren zwei Implementierungen mit unterschiedlichen Formeln, Schweregraden und Vokabularen: `thermal-overload` (I > I_z, `severity: 'critical'`, eigene Meldung) gegen AMP-001 (`I_b ≤ I_n ≤ I_z`, `CRITICAL_SAFETY`, Engine-Normsprache). Der Code zeigt die Trennung nirgends technisch durch — nur als Kommentar in `useLiveValidation.ts:200-220`. Der Kommentar behauptet „was in der Matrix der Engine steht, wird hier NICHT ein zweites Mal geprüft" — das gilt für `useLiveValidation`, aber **nicht** für `CableEdge`.

**Auswirkung**

- Ein Plan kann auf der Leinwand ein rotes Kabel und eine grüne Warn-Zentrale zeigen (oder umgekehrt), weil die beiden Urteile nicht zusammengeführt werden. Ein aktueller Fall einer falsch-grünen Sicherheitsaussage wurde **nicht** nachgewiesen (AMP-001 ist mit `I_n ≤ I_z` derzeit strikter als `fuse-too-large` mit `I_n ≤ 0,7·Ampacity`) — die Abweichung ist aber unbegrenzt driftfähig, weil keine Regel sie zusammenhält.
- Doppelte Rechenlast: 13 Regeln × N Kanten pro Render zusätzlich zur Engine.
- Der Nutzer sieht zwei verschiedene Begründungstexte für dieselbe Sachlage („Modell: I_n ≤ FUSE_MAP…" gegen „IEC 60364-4-43 §433.1").

**Ursache**

Die Engine (`lib/verify`) wurde neben die historische Kanten-Prüfung gebaut, nicht an ihrer Stelle; die Migration wurde als „zwei Quellen, klar getrennt" deklariert statt abgeschlossen.

**Korrekturrichtung**

`CableEdge` liest ausschließlich `report.findings` (gefiltert auf `edgeId`); die 13 Kanten-Regeln werden als Engine-Regeln registriert oder gelöscht. Bis dahin ein Wächter: für jeden Referenzplan muss jede `collectEdgeErrors`-Aussage ein Engine-Pendant mit gleichem Verdikt haben.

**Notwendige Tests**

Divergenz-Test über `knownPlans/*`; Anzeigetest „Kante rot ⇒ Warn-Zentrale enthält denselben Befund"; Negativtest für die `severity`-Abbildung.

---

### ARCH-007 — Spannungsfall-Formel im UI dupliziert

**Schwere:** MEDIUM · **Confidence:** hoch · **Art:** Verstoß · **Regel:** Rule D, S-1, SSOT-Tabelle §4

**Beleg**

```ts
// lib/units.ts:457 — die eine Quelle
export const voltageDrop = (current, length, crossSection, conductivity) => {
  if (!Number.isFinite(conductivity) || conductivity <= 0) throw new RangeError(...);
  return construct('Volts', (current * (length * 2)) / (conductivity * crossSection));
};

// components/edges/utils/voltageDrop.ts:172 — Nachbau im UI
const ownDrop = (I * (length * 2)) / (COPPER_CONDUCTIVITY_MS_PER_MM2 * crossSection);
```

**Technische Problembeschreibung**

Der Nachbau hat keine Guard-Klausel (κ ≤ 0, `NaN`, Querschnitt 0 ⇒ `Infinity`/`NaN` statt `RangeError`). Genau diese Divergenz wurde an anderer Stelle bereits repariert: `lib/acProtection.ts:45-46` dokumentiert, dass „zwei verschiedene κ" ein realer Bug waren. Die Formel ist heute identisch — die Fehlerbehandlung nicht.

**Auswirkung**

Bei fehlerhaften Eingaben (Import, Altdaten) liefert die Anzeige `NaN`/`Infinity` statt einer definierten Ausnahme; die Anzeige kann einen unbrauchbaren Wert als Zahl darstellen.

**Ursache**

Der UI-Helfer entstand vor der Zentralisierung in `lib/units.ts` und wurde beim Konsolidieren nicht mitgezogen.

**Korrekturrichtung**

`voltageDrop()` aus `lib/units` importieren; das UI-Modul darf nur Einheiten- und Längenauflösung machen.

**Notwendige Tests**

Property-Test, der UI-Helfer und `lib/units.voltageDrop` über Zufallseingaben vergleicht — inklusive 0, `NaN`, negativer Querschnitt.

---

### ARCH-008 — Der zentrale Kantenvertrag ist eine Tüte aus Optionalen; vier Module erfinden vier Defaults

**Schwere:** HIGH · **Confidence:** hoch · **Art:** Verstoß (Vertrag) · **Regel:** §6 „Sind optionale und verpflichtende Felder klar getrennt?", C-5

**Beleg**

```ts
// lib/domain/cableEdgeData.ts:18ff — ALLE fachlichen Felder optional
length?: number; lengthIsAssumption?: boolean; crossSection?: number; fuseSize?: number;
edgeDomain?: 'DC_12V' | 'AC_230V' | 'Solar'; fuseType?: …; intent?: …; locked?: boolean; …
```

Konkurrierende Defaults für **dieselbe fehlende Länge**:

```text
components/inspector/EdgeInspector.tsx:239    value={edge.data?.length ?? lengthEstimateM ?? 3}
components/inspector/WaterPipeInspector.tsx:58   value={edge.data?.length ?? 2}
components/edges/utils/voltageDrop.ts:31      fallbackMeters = 1
lib/autoWire/primitives.ts:39,50              DEFAULT_EDGE_LENGTH = 1 m, MIN_PLANNING_LENGTH = 1 m
lib/autoWire/sizing.ts:104                    planningLength(...) ?? DEFAULT_EDGE_LENGTH
```

Konkurrierende Defaults für den **Querschnitt**: `graphSlice.ts:990` schreibt beim Verbinden 1,5 mm² (AC) / 2,5 mm² (DC); `lib/autoWire/primitives.ts:101 DEFAULT_EDGE_CROSS_SECTION = 2.5`; `CableEdge` fällt auf die Empfehlung aus `assessCableSelection` zurück.

**Technische Problembeschreibung**

Der Typ unterscheidet nicht zwischen „nicht geplant", „Planungsannahme" und „gemessen" — obwohl `lengthIsAssumption` genau dafür existiert und von nur einem Schreibpfad gesetzt wird. Jeder Leser entscheidet selbst, was ein fehlendes Feld bedeutet. Der Inspektor zeigt `3` m als Wert im Eingabefeld: ein erfundener Messwert, den der Nutzer als „eingetragen" lesen kann — genau die stille Behauptung, die AUDIT ELE-001 an anderer Stelle beseitigt hat.

**Auswirkung**

Mehrere Komponenten interpretieren denselben Zustand unterschiedlich: 1 m im AutoWire-Budget, 2 m im Wasser-Inspektor, 3 m in der Anzeige, Geometrie in `resolveCableLength`. Ein Nutzer, der die im Inspector angezeigten „3 m" akzeptiert, bekommt eine andere Dimensionierung als der Planer, der 1 m ansetzt — ohne dass irgendwo steht, welcher Wert gilt.

**Ursache**

Der Typ wuchs additiv aus UI-Bedürfnissen; eine Diskriminator- bzw. Phasenmodellierung (`planned | assumed | measured`) wurde nie eingeführt.

**Korrekturrichtung**

Diskriminierte Datenform (`lengthState: {kind: 'measured' | 'assumed' | 'unknown', value?}`) oder Pflichtfelder plus expliziter `unknown`-Zustand; **ein** Default-Auflöser in `lib/autoWire/primitives.ts`, den UI und Engine gemeinsam nutzen. Migration über `migratePlannerPersisted` (v1 bleibt lesbar, M-3).

**Notwendige Tests**

`nodeSchema`/`edgeSchema`-Fälle; Migrationstest mit Altbestand ohne `length`; Anzeigetest „kein erfundener Wert im Eingabefeld".

---

### ARCH-009 — Abgeleitete Werte werden über handgepflegte Signatur-Strings invalidiert

**Schwere:** HIGH · **Confidence:** hoch · **Art:** Risiko (historisch eingetreten) · **Regel:** Bereich D „Wie werden veraltete Daten verhindert?", C-5

**Beleg**

```ts
// store/slices/graphInternals.ts:158-220
export const pathDropCache = new WeakMap<Edge[], DropMapEntry>();
export function plannerGraphSignature(nodes, edges) {
  const nodeSig = nodes.map(n => [n.id, n.type, n.data?.watts, n.data?.amps, n.data?.totalAmps,
    n.data?.nominalVoltage, n.data?.chemistry, n.data?.continuousPower, n.data?.capacity,
    n.data?.hours, n.data?.rating, n.data?.hasRcd, n.data?.bmsContinuousDischarge, …
  ])…
}
```

Die Signatur ist eine manuell gepflegte Liste von 16 Node-Feldern und 8 Edge-Feldern. Die Historie im Code dokumentiert vier Stale-Bugs, die durch nachträglich ergänzte Felder entstanden:

- `AUDIT CACHE-001` (`:172-177`): `continuousPower`/`rating` fehlten → „falsch-grüne Spannungsfall-Anzeige"
- `AUDIT ELE-005` (`:183-188`): BMS-Grenzwerte fehlten
- `R-9` in `cableRouteStore.ts:35-47`: alte `nodeVersion` war eine Summe — Verschieben um (+10, −10) blieb unsichtbar → „stiller Stale-Pfad"
- `components/edges/utils/pathfinding.ts:1908` globaler `Map`-Cache (Limit 256)

**Technische Problembeschreibung**

Vier Caches (WeakMap ×3, Map ×1) hängen an selbstgebauten String-Signaturen über einer untypisierten `data`-Tüte (ARCH-008). Jedes neue Feld, das eine Berechnung beeinflusst, ist standardmäßig unsichtbar für die Invalidierung — der Fehler tritt still auf (veralteter Wert) und wird erst durch einen Nutzerbericht entdeckt. Die Signatur ist damit eine zweite, unvollständige Kopie des Datenmodells.

**Auswirkung**

Das Kriterium aus Bereich D („Können abgeleitete Zustände inkonsistent werden?") ist erfüllt: Die Anzeige kann einen Wert zeigen, der nicht zum aktuellen Plan gehört — historisch belegt, nicht hypothetisch. Ein Sicherheitsbezug besteht, wenn der Spannungsfall eines Kabelstücks zu niedrig dargestellt wird.

**Ursache**

Die Performance-Anforderung (16 ms/Frame, 60 ms Live-Routing, ADR 0012) wurde mit manueller Memoisierung über einer strukturell unveränderlichen Referenz-Semantik gelöst, statt mit struktureller Ableitung.

**Korrekturrichtung**

Monotone `graphRevision` im Store, die jede Mutation über `withHistory` erhöht (ein Zähler statt 24 Felder); Caches keyen auf `(revision, edgeId)`. Alternativ `data` schema-typisieren (ARCH-008) und die Signatur generieren. Sofortmaßnahme: Test, der für jedes Feld in `nodeSchema`/`edgeSchema` prüft, ob es in der Signatur berücksichtigt oder explizit als nicht relevant ausgenommen ist.

**Notwendige Tests**

Signatur-Vollständigkeitstest (schema-getrieben); Stale-Regression: Feld ändern → abgeleiteter Wert ändert sich im selben Render.

---

### ARCH-010 — Zustandsübergänge laufen als Handshake zwischen Store-Flags und Canvas-Effekt

**Schwere:** HIGH · **Confidence:** hoch · **Art:** Risiko · **Regel:** Bereich D „Sind Zustandsübergänge nachvollziehbar?", C-5

**Beleg**

```ts
// store/slices/types.ts:286,293,323 — drei Pending-Flags
autoStructurePending: boolean;
templateStructurePending: boolean;
isLayoutPending: boolean;
// store/slices/graphSlice.ts:1138 — modulglobaler Sequenzzähler
let mySeq = ++layoutV2Seq;
// store/slices/graphSlice.ts:1254-1264 — Pending wird per Timer gelöscht
window.requestAnimationFrame(() => {
  window.setTimeout(clearOwnPending, 300);
});
// components/planner/FlowCanvas.tsx:622-637 — die UI startet den Store-Vorgang
if (isLayoutPending) return;
if ((!autoStructurePending && !templateStructurePending) || !allNodesMeasured) return;
void structureAutoWiring();
```

**Technische Problembeschreibung**

Ein fachlicher Vorgang („Plan strukturieren") wird von zwei Stellen gesteuert: `graphSlice` setzt Flags, `FlowCanvas` startet den Lauf, wenn ein Effekt sie sieht. Die Fertigstellung wird teils durch ein echtes Promise (`await applyAdvancedLayout`), teils durch **300 ms Wanduhr** (`setTimeout`) signalisiert. Dazu kommt ein modulglobaler Sequenzzähler, der „letzte Anfrage gewinnt" simulieren soll, und eine Funktion `isStarterPlan(nodes, edges, {layoutPending: true})` (`:1156`), die ein Flag als Eingabe in eine fachliche Prädikatsfunktion nimmt — der Orchestrierungszustand fließt in die Fachlogik.

**Auswirkung**

- Ein Layout-„Abschluss" ist zeit-, nicht ereignisbasiert: Auf langsamen Geräten endet die Animation vor dem Ergebnis, auf schnellen bleibt sie stehen.
- Da die UI den Lauf startet, ist der Vorgang nicht headless reproduzierbar; kein Store-Test kann „Automatisch verbinden" vollständig prüfen. E2E ist der einzige Wächter.
- PR #619 hat laut Commit-Nachricht genau hier einen „starter-plan race" stabilisiert. Der Zustand ist damit **symptomstabilisiert**, die Struktur unverändert. Ein Diff-Nachweis ist wegen des Shallow-Clones nicht möglich; die drei Flags, der Sequenzzähler und der 300-ms-Timer sind im gemergten Stand vorhanden.

**Ursache**

Fehlender Koordinator: Die Messbereitschaft (DOM) ist nur in der UI bekannt, also wanderte die Ablaufsteuerung dorthin — der Store blieb Datenhalter und wurde zum Flag-Speicher.

**Korrekturrichtung**

Explizite Zustandsmaschine (`idle → awaitingMeasure → layouting → committed | aborted`) innerhalb des Stores, mit definierten Transitionen und einer Ereignis-API (`notifyNodesMeasured()`), die die UI nur aufruft. Timer entfernen; Abschluss ausschließlich über Promise/Transition. `isLayoutPending` aus fachlichen Prädikaten entfernen.

**Notwendige Tests**

Übergangstests je Kante der Maschine; `graphLayoutStaleResult.test.ts` erweitern; Test „Abschluss ohne Timer".

---

### ARCH-011 — Stille Nichtereignisse: ELK-Fehler und Mess-Wartezustand haben keinen Fehlerzustand

**Schwere:** HIGH · **Confidence:** hoch · **Art:** Verstoß · **Regel:** Rule M, Bereich E „Fehlende Fehlerzustände in APIs und Komponenten"

**Beleg**

```ts
// store/slices/graphSlice.ts:1163-1169
try { result = await applyAdvancedLayout(nodes, edges, 'LR'); }
catch { releaseOwnRequest(); return; }        // ← kein Befund, keine Meldung, kein Log

// components/planner/FlowCanvas.tsx:609-613 (Kommentar)
„Ohne diesen Riegel bliebe die Struktur aus, wenn ein Knoten nie gemessen wird
 (Canvas nicht gemountet) — dann passiert bewusst nichts statt eines falsch gerechneten Layouts."

// Kennzahl: 23 floating promises („void …") gegen 3 .catch( in Produktion
```

**Technische Problembeschreibung**

Der Nutzer drückt „Automatisch verbinden". Drei Ausgänge sind möglich: Erfolg, **nichts** (Knoten ungemessen, kein Timeout, kein Hinweis), **nichts** (ELK wirft, Exception wird geschluckt). In zwei von drei Fällen ist die Bedienhandlung für den Nutzer tot, ohne dass ein Zustand das ausdrückt. `plannerError` und `PlannerMessageSlot` existieren und werden hier nicht genutzt.

**Auswirkung**

Das ist die kritische Frage aus Bereich E („Kann ein Fehler dazu führen, dass das System einen Zustand anzeigt, der nicht dem tatsächlichen Zustand des Datenmodells entspricht?") in der milden, aber häufigen Form: Die UI behauptet Untätigkeit statt Fehler. `autoStructurePending` kann dauerhaft `true` bleiben (kein Timeout) und blockiert jeden späteren Lauf (`graphSlice.ts:1130`).

**Ursache**

„Bewusst nichts tun" wurde als Sicherheitsentscheidung (kein falsches Layout) formuliert und nicht als Fehlerzustand modelliert.

**Korrekturrichtung**

`LayoutOutcome` als Rückgabetyp (`ok | aborted:unmeasured | aborted:engine-error`) bis in die UI propagieren; Timeout für `awaitingMeasure` (z. B. 2 s) mit sichtbarem Hinweis und Option „Layout ohne Messung fortsetzen"; mindestens `console.error` für den Engine-Fehler.

**Notwendige Tests**

Test „ELK wirft ⇒ Store meldet Befund, Pending fällt zurück"; Test „Knoten ohne Maße ⇒ nach Timeout Hinweis, kein Dauer-Pending".

---

### ARCH-012 — Tote Funktionen sind als „Single Source of Truth" dokumentiert (Scheinautorität)

**Schwere:** HIGH · **Confidence:** hoch · **Art:** Verstoß · **Regel:** S-1, C-5, Constitution §4.3 Nr. 6

**Beleg**

```text
Doku (verbindlich):  docs/architecture/SYSTEM-ARCHITECTURE.md:115
                     „Stromberechnung (DC) | calculateEdgeCurrent in lib/vde-standards.ts"
                     docs/architecture/ARCHITECTURE-RULES.md:129
                     „genau eine Stromquelle … calculateEdgeCurrent"
Code:                calculateEdgeCurrent → 0 Produktivaufrufer
                     (Grep über app/components/lib/store/scripts; nur Definition :352 + 17 Testassertions)
                     tatsächlich: lib/electricalGraph/currentFlow.ts getCableCurrents → computeCableCurrents
Gegen-Doku:          docs/ai/ELECTRICAL-CONTEXT.md:74-75
                     „Veraltet: calculateEdgeCurrent … hat keine Produktiv-Aufrufer mehr (nur Tests)"
```

Dasselbe Muster bei weiterer Infrastruktur (jeweils mit eigener, grüner Testdatei):

| Modul                                                       | LOC | Produktivimporteure                          | Tests                         |
| ----------------------------------------------------------- | --- | -------------------------------------------- | ----------------------------- |
| `lib/routing/globalLaneRepair.ts`                           | 229 | **0**                                        | `globalLaneRepair.test.ts`    |
| `lib/routing/rules/thermalBundle.ts`                        | 216 | **0**                                        | `thermalBundle.test.ts`       |
| `lib/routing/rules/thermalFixpoint.ts`                      | 141 | **0**                                        | `thermalFixpoint.test.ts`     |
| `lib/routing/elk/ab-compare.ts`                             | 107 | **0**                                        | `ab-compare.test.ts`          |
| `lib/routing/gpu/gpuEdt.ts`                                 | 364 | nur `scripts/routing/gpuEdtParity.ts`        | aus Coverage ausgenommen      |
| `components/edges/utils/routingWorkerClient.ts` + `.worker` | 92  | **0** (E2E-Kommentar: „hängt nicht im Lauf") | `routingWorkerClient.test.ts` |

**Technische Problembeschreibung**

Hier liegt der gefährlichste Typ Architekturfehler: **Die Autorität ist nicht dort, wo die Doku sie verortet.** Wer die dokumentierte „einzige Stromquelle" anpasst, ändert Code ohne Wirkung — und jedes Gate bleibt grün (`vde-standards.test.ts` prüft die Funktion, der Golden Master prüft sie nicht, weil sie nicht im Pfad liegt). Umgekehrt existiert die echte Quelle in einem 2.273-Zeilen-Modul, das in der SSOT-Tabelle nicht als Stromquelle genannt wird.

**Auswirkung**

- Falsche Änderungen an sicherheitsrelevanter Berechnung sind nicht durch Tests abfangbar: Die Constitution nennt `lib/vde-standards.ts` (SC-1) als eingefrorene sicherheitskritische Datei — die Einfrierung schützt toten Code.
- ~1.150 LOC und fünf Testdateien erzeugen Wartungslast und den Eindruck von Fähigkeiten, die nicht ausgeliefert werden (Worker-Routing, GPU-EDT, Thermal-Bündelung, Lane-Reparatur).
- Widerspruch zu D-7/PR-7 („keine erfundenen Nachweise"): Ein grüner Test auf totem Pfad ist ein Nachweis ohne Gegenstand.

**Ursache**

Konsolidierungen (AUDIT ELE-009, ADR 0014/0036) haben Aufrufer entfernt, aber Module, Tests und Doku nicht nachgezogen; `knip` ist bewusst kein CI-Gate (`knip.ts`: „Script, kein hartes CI-Gate").

**Korrekturrichtung**

1. SSOT-Tabelle auf `getCableCurrents`/`computeCableCurrents` korrigieren.
2. `calculateEdgeCurrent` und zugehörige Tests entfernen oder als Legacy mit `@deprecated` und Löschdatum markieren.
3. Tote Module entfernen (`globalLaneRepair`, `thermalBundle`, `thermalFixpoint`, `ab-compare`, Worker-Client, `gpuEdt` → löschen oder nach `benchmarks/`).
4. `knip` als meldendes Gate in CI (nicht blockierend), mit Pflicht-Review bei neuen Funden.

**Notwendige Tests**

Vollständiger Lauf nach Entfernung; Golden Master byte-identisch (beweist die Wirkungslosigkeit der entfernten Pfade).

---

### ARCH-013 — `any` und dateiweite ESLint-Disables in Produktivcode, zusätzlich aus Coverage ausgenommen

**Schwere:** MEDIUM · **Confidence:** hoch · **Art:** Verstoß · **Regel:** O-1, Q-1, Q-5

**Beleg** — 10 Dateien, alle in `lib/routing/diagnostic/`:

```text
lib/routing/diagnostic/extended-metrics.ts:1    /* eslint-disable … no-explicit-any, no-unsafe-assignment,
                                                   no-unsafe-member-access, no-unsafe-return, no-unsafe-argument */
lib/routing/diagnostic/export-formats.ts:1      /* eslint-disable … no-explicit-any, no-unsafe-* */
lib/routing/diagnostic/realtime-diagnostic.ts:1 /* eslint-disable … no-explicit-any, no-unsafe-* */
lib/routing/diagnostic/{compare,hooks,metrics,root-cause-analysis,session,snapshot,types}.ts:1
                                                /* eslint-disable … no-unused-vars */
lib/routing/diagnostic/extended-metrics.ts:172  function calculateMeanAcDcDistance(acEdges: any[], …)
lib/routing/diagnostic/realtime-diagnostic.ts:29  data?: any;
vitest.config.ts  exclude: [ … 'lib/routing/diagnostic/**' ]   // aus dem Coverage-Gate entfernt
```

`eslint.config.mjs:119` setzt `@typescript-eslint/no-explicit-any: 'error'` — die Regel ist im übrigen Code wirksam; die 6 verbleibenden `any` im gesamten Produktivcode liegen alle in diesem Modul.

**Auswirkung**

Der einzige untypisierte Bereich ist gleichzeitig der einzige ungemessene. Das Diagnosemodul wird produktiv geladen (`graphSlice.ts:19` und `routeAll.ts:91` importieren `diagnostic/hooks`), liegt also im Bundle.

**Ursache**

Das Modul entstand als Werkzeug und wurde beim Produktivimport nicht mitgehärtet; die Coverage-Ausnahme aus „Mission-Policy" wurde auf ein ganzes Verzeichnis ausgedehnt.

**Korrekturrichtung**

`no-explicit-any` für `lib/**` ohne Ausnahme; Diagnose-Typen aus dem Strom-/Routingmodell ableiten; `unknown` + Narrowing statt `any`; Coverage-Ausnahme nur für echte Adapter, nicht für Rechenmodule.

**Notwendige Tests**

`npm run lint` ohne Disables; Coverage-Schwelle für `lib/routing/diagnostic/**` aktivieren.

---

### ARCH-014 — DOM-CustomEvents als untypisierter zweiter Kommunikationskanal

**Schwere:** MEDIUM · **Confidence:** hoch · **Art:** Risiko · **Regel:** „verdeckte Abhängigkeiten", Bereich D

**Beleg**

```text
17 × new CustomEvent, 30 × window.addEventListener (Produktivcode)
components/planner/hooks/usePlannerActions.ts:147
  export function dispatchPlannerEvent(name: string, detail?: unknown) { … }
Namen (Auszug): 'planner-save', 'planner-fit-view', 'planner-node-armed', 'planner-input-error',
 'planner-auto-wired', 'planner-add-at-canvas-center', 'planner-open-expert-panel',
 'planner-open-catalog', 'open-warning-center', 'open-shortcut-overlay', 'planner-backbone-group-node'
```

**Technische Problembeschreibung**

Ein Ereignis-Bus auf `window` mit String-Namen und `unknown`-Payload. Er ist unsichtbar für TypeScript, Lint, Tests und den Bundler-Graph: Ein Tippfehler im Namen kompiliert, typisiert und testet fehlerfrei — die Funktion ist nur zur Laufzeit tot. Es gibt keinen Ort, an dem sichtbar ist, wer `planner-auto-wired` konsumiert.

**Auswirkung**

Regressionen dieser Art sind nur per E2E auffindbar; Refactorings können Produzenten ohne Konsumenten zurücklassen (`planner-fit-view` wird 4× konsumiert, andere 1×). Zusätzlich kollidiert der Kanal mit dem Store als eigentlichem Zustandsmedium — es gibt zwei Wege, „die Ansicht zu ändern".

**Ursache**

Schnelle Verdrahtung zwischen entfernten Baumteilen (Menü → Canvas → Overlay), bevor ein Zustandsmedium dafür existierte.

**Korrekturrichtung**

Ereignisse typisieren (`type PlannerEvent = {type: 'save'} | {type: 'fitView', since: number} | …` mit `dispatch(e: PlannerEvent)`), Konsumenten-Registry; mittelfristig in Store-Aktionen bzw. `viewportIntent` überführen.

**Notwendige Tests**

Typgebundene Dispatch-Tests je Ereignis; Test „kein Ereignis ohne Konsument" (analog Regel Q: kein Zustand ohne Wirkung).

---

### ARCH-015 — UI-Werkzeug mutiert den globalen Store außerhalb der Aktionsschicht

**Schwere:** MEDIUM · **Confidence:** hoch · **Art:** Verstoß · **Regel:** Bereich A Fragen 6/10, Bereich D

**Beleg**

```text
components/planner/utils/exportPlanImage.ts:86,98,168,184   usePlannerStore.setState((s) => ({ … }))
```

Zweck: Auswahlrahmen für das Bild entfernen und wiederherstellen. Es gibt `try/finally` — aber der Schreibvorgang läuft neben der History und den Aktionen, während `await new Promise(requestAnimationFrame ×2)` ein Zeitfenster öffnet, in dem Nutzeraktionen eintreffen können.

**Auswirkung**

- Während des Exports ist `selectedNodes` global leer; jede Komponente, die darauf reagiert (Inspector, Befehlspalette), sieht einen Zustand, den der Nutzer nicht hergestellt hat.
- Die Wiederherstellung setzt `selected: true` anhand von IDs; in der Zwischenzeit geänderte Pläne führen zu einer Rekonstruktion der Auswahl, die nicht der Nutzerabsicht folgt.
- Illegale Abkürzung zwischen Darstellungsschicht und Zustandshalter, die kein Test als Architekturverstoß erkennt.

**Korrekturrichtung**

Store-Aktion `withTransientViewState(fn)` oder ein `captureMode`-Feld im UI-Slice mit definierten Übergängen; der Export liest dann `captureMode`, statt den Plan zu mutieren.

**Notwendige Tests**

Export-Test mit gleichzeitiger Nutzeraktion; Test „Store nach Export identisch zu vorher" (`sameElements`-Vergleich).

---

### ARCH-016 — Dokumentation und Implementierung laufen auseinander

**Schwere:** MEDIUM · **Confidence:** hoch · **Art:** Verstoß · **Regel:** Constitution §8, DOC-1/DOC-2, S-5

**Beleg** — drei belegbare Fälle:

1. **Stromquelle:** `SYSTEM-ARCHITECTURE.md:115` und `ARCHITECTURE-RULES.md:129` nennen `calculateEdgeCurrent`; `ELECTRICAL-CONTEXT.md:74` nennt es „veraltet, keine Produktivaufrufer". Die neueren Dokumente (2026-11-05) widersprechen den älteren verbindlichen (2026-11-04) — und die älteren tragen den Status „verbindlich". Zusätzlich stale: `lib/electricalGraph/index.ts:28` („Ströme bleiben `calculateEdgeCurrent`") und `lib/verify/ampacity.ts:10`.
2. **Regeln P/Q/R:** `SYSTEM-ARCHITECTURE.md` §11 und `ARCHITECTURE-RULES.md` §E prüfen Regeln P, Q und R ab — definiert sind sie nur in `docs/ai/ARCHITECTURE-RULES.md:157/176/212`. Zwei Regelquellen mit unterschiedlichem Inhalt (A–N + P/Q/R gegen A–N + S-1…S-10).
3. **Pfade/Verzeichnisse:** `SYSTEM-ARCHITECTURE.md` §12 verweist auf `docs/CODE-MAP.md` — die Datei existiert nur als `docs/ai/CODE-MAP.md`. `scripts/routing/architecture.test.ts:57` scannt `['app','components','contexts','hooks','lib','providers','store','types','scripts']`; `contexts/`, `hooks/`, `providers/` existieren nicht (tote Scanpfade).

**Auswirkung**

Ein Agent oder Entwickler, der S-1 befolgt, ändert die falsche Datei (ARCH-012). Die Regel „eine Quelle je Zuständigkeit" ist damit auf Dokumentebene selbst verletzt.

**Ursache**

Die neuen Architecture-Dokumente wurden als Zusammenfassung geschrieben, ohne die SSOT-Zeilen gegen den Code zu prüfen; die Fusion zweier Regelsätze (A–N + P/Q/R und A–N + S-1…S-10) wurde nicht abgeschlossen.

**Korrekturrichtung**

SSOT-Tabelle auf den Code ziehen; P/Q/R in die verbindliche Datei aufnehmen oder `docs/ai` explizit als normativ markieren; tote Pfade korrigieren; Doku-Konsistenztest, der prüft, dass jede in §4 genannte Funktion existiert **und** mindestens einen Produktivaufrufer hat (hätte ARCH-012 automatisch gefunden).

**Notwendige Tests**

`docs`-Konsistenztest (Funktion existiert + hat Aufrufer); Link-/Pfadtest für die in den Architecture-Dokumenten genannten Dateien.

---

### ARCH-017 — Preset-Wahrheit dreifach kodiert; die dritte Kopie verwirft still

**Schwere:** MEDIUM · **Confidence:** hoch · **Art:** Verstoß · **Regel:** C-5, Rule M/N, O-2

**Beleg**

```text
lib/cableConditions.ts:57-63        type CableInstallationConditionId = 'reference' | 'interior-single' | … | 'datasheet'
lib/cableConditions.ts:103-120      Preset-Tabelle (SSOT)
lib/edgeSchema.ts:44-54             enumValues: ['reference','interior-single','interior-bundle','cavity', …]
store/slices/graphSlice.ts:698-710  const validCondition = … [ 'interior-single', 'interior-bundle', … ].includes(…)
                                    → sonst: state unverändert (Wert wird VERWORFEN, ohne Meldung)
```

**Auswirkung**

Ein neuer Preset-Wert in der SSOT wird vom Schema entfernt (Regel N: bekanntes Feld mit unerwartetem Wert ⇒ entfernen) und vom Store ignoriert — der Nutzer wählt eine Verlegebedingung, die nach dem Speichern und Laden verschwunden ist. Der Fehler ist still und nur durch einen Test auffindbar, den es nicht gibt.

**Korrekturrichtung**

Werte-Array aus der Typdefinition ableiten (`const CABLE_CONDITION_IDS = [...] as const; type = (typeof CABLE_CONDITION_IDS)[number]`) und in Schema und Store importieren.

**Notwendige Tests**

Test „jede ID aus `CABLE_CONDITION_IDS` überlebt Schema und Store-Roundtrip".

---

### ARCH-018 — Servercode im statischen Export (bekannt, offen)

**Schwere:** LOW (dokumentiert) · **Confidence:** hoch · **Art:** technische Schuld · **Regel:** ADR 0001/0021, ARCH-001

`next.config.mjs` setzt `output: 'export'`; `app/api/chat/route.ts` (499 Zeilen) und `lib/db.ts` (Postgres-Pool) liegen im Baum, werden aber nicht ausgeliefert. ADR 0021 dokumentiert Punkt 1 ausdrücklich als offene Produktentscheidung; der Client zeigt ohne `NEXT_PUBLIC_CHAT_API_URL` korrekt einen Hinweis. Bewertung: kein neuer Befund — aber ein Dauerzustand, der zwei Betriebsarten und 578 Zeilen Mock-Tests ohne Produktbezug hält.

---

## 5. Problematische Abhängigkeiten (Zusammenfassung)

| Muster                                            | Ausmaß                                  | Bewertung                         |
| ------------------------------------------------- | --------------------------------------- | --------------------------------- |
| Abwärtsverletzung `store → components`            | 5 Dateien / 10 Kanten                   | Verstoß gegen C-1 und §5-Matrix   |
| UI-Schicht enthält Engine                         | 10.542 LOC                              | struktureller Bruch der Schicht 6 |
| Zyklen gesamt                                     | 6 SCC, 1 Laufzeitzyklus                 | MEDIUM                            |
| Laufzeit-Import einer UI-Bibliothek in der Engine | `pathfinding.ts:1`, `nodeGeometry.ts:3` | MEDIUM                            |
| DOM-Event-Bus als Seitenkanal                     | 17 Events, 30 Listener                  | MEDIUM                            |
| Modulglobale Caches                               | 4 Caches + 47 modulglobale `let`        | HIGH (ARCH-009)                   |

Positiv und ausdrücklich hervorzuheben: `lib/` importiert nichts aus App-Schichten (0 Treffer, Allowlist leer, Verfallstest vorhanden); keine `data.geometry`-Lesung; `overlap: Infinity`; genau eine elkjs-Anbindung; `lib/**` enthält kein React.

---

## 6. Verantwortlichkeitsprobleme

- **`graphSlice` (37 Aktionen)** — Datenbesitz statt Verantwortung als Zuschnittkriterium (ARCH-004).
- **`CableEdge`** — Renderer und Regelwerk in einem 600-Zeilen-Rumpf (ARCH-005, ARCH-006).
- **`FlowCanvas`** — Renderer, Layout-Koordinator, Viewport-Politik, Eingabeschicht, DOM-Leser (ARCH-005, ARCH-010).
- **`useLiveValidation` (1.175 LOC)** — deklariert den zentralen Typ `ValidationWarning` und `SEVERITY_ORDER`; ein Domänenvertrag liegt damit in einem React-Hook (S-5-Verstoß, ARCH-016).
- **`store/slices/types.ts`** — der Zustandsvertrag hängt an UI-Modulen (ARCH-002).
- **`exportPlanImage`** — Darstellungswerkzeug mit Schreibrecht auf den Weltzustand (ARCH-015).

---

## 7. Daten- und Schnittstellenprobleme

| Vertrag                       | Zustand                                                                                           | Befund                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `CableEdgeData`               | alles optional, kein Diskriminator für „unbekannt / Annahme / Messung"                            | ARCH-008                                                             |
| `PlannerState`                | typisiert, importiert aber UI-Typen                                                               | ARCH-002                                                             |
| `ValidationWarning`           | im UI-Hook definiert; drei parallele Schwere-Ordnungen                                            | ARCH-016 / S-5                                                       |
| `PathRequest`/`RouteEdgeRef`  | strikt, dokumentiert („fehlender Bauteil ⇒ nicht routbar, eigener Befund")                        | vorbildlich                                                          |
| Persistenzformat v1           | Schema-Anwendung, Rettung pro Element, Prototype-Pollution-Schutz, Recovery mit Konflikterkennung | überdurchschnittlich                                                 |
| Migrationen                   | `PLANNER_STORAGE_VERSION = 1`, `0 → 1` ohne Feldumbenennung; Altstände werden gerettet            | sauber, aber ohne Diskriminator (ARCH-008 blockiert eine saubere v2) |
| Interne Strukturen nach außen | `getDerivedSystemState` gibt `Map`s heraus (11 Aufrufstellen)                                     | LOW                                                                  |

**Sicherheitskritische Feststellung:** Eine Datenlücke wird korrekt als `UNVERIFIABLE`/`incomplete` behandelt (S-3 eingehalten). Der schwache Punkt ist nicht die Bewertung fehlender Daten, sondern die doppelte Bewertung vorhandener Daten (ARCH-006).

---

## 8. State-Management-Risiken (priorisiert)

1. **Keine Revision, nur Signaturen** → veraltete abgeleitete Werte (historisch viermal eingetreten). ARCH-009.
2. **Ablaufsteuerung in der UI, Abschluss per Timer** → nicht deterministische, nicht headless testbare Übergänge. ARCH-010.
3. **Drei Pending-Flags plus globaler Sequenzzähler** ohne Zustandsmaschine → illegale Zwischenzustände sind darstellbar (`isLayoutPending && autoStructurePending && templateStructurePending`). ARCH-010.
4. **Zwei Zustandsmedien** (Zustand + `cableRouteStore`-Globals) plus vier Caches plus DOM-Bus → fünf Wege, „den aktuellen Zustand" zu erfahren. ARCH-009, ARCH-014.
5. **Direkte Store-Mutation aus UI-Werkzeugen** → Zustand außerhalb der Übergangsdefinition. ARCH-015.
6. **Positiv:** `sameElements`/`affectsStructure`/`withHistoryIfChanged` verhindern Zustand ohne Wirkung (Regel Q eingehalten); die Persistenz ist atomar (ein Dokument), Teilpersistenz ist konstruktiv ausgeschlossen.

**Antwort auf die Transaktionsfrage (Bereich E):** Ein fehlgeschlagener Speichervorgang kann nicht teilweise persistiert werden (ein JSON-Dokument, Debounce-Flush, Recovery-Snapshot, Konflikterkennung). Ein fehlgeschlagenes Layout hinterlässt jedoch einen blockierenden Pending-Zustand ohne Meldung (ARCH-011) — das System arbeitet weiter, seine Anzeige stimmt aber nicht mit dem Vorgang überein.

---

## 9. Dokumentationsabweichungen

| Dokument                                    | Abweichung                                                                                                                                                                      | Status                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `SYSTEM-ARCHITECTURE.md` §4 (SSOT-Tabelle)  | nennt `calculateEdgeCurrent` als DC-Stromquelle — 0 Aufrufer                                                                                                                    | veraltet (ARCH-012/016)                |
| `ARCHITECTURE-RULES.md` S-1                 | dito                                                                                                                                                                            | veraltet                               |
| `SYSTEM-ARCHITECTURE.md` §2/§3              | führt `components/edges/utils/*` als Schicht 6 → beschreibt den Bruch als Sollzustand                                                                                           | unzutreffend als Schichtmodell         |
| `lib/electricalGraph/index.ts:28`           | „Ströme bleiben `calculateEdgeCurrent`"                                                                                                                                         | veraltet                               |
| `lib/verify/ampacity.ts:10`                 | „I_b aus `calculateEdgeCurrent`"                                                                                                                                                | veraltet                               |
| `components/edges/utils/nodeGeometry.ts:26` | „Routing kennt keine UI"                                                                                                                                                        | falsch (Import von `@xyflow/react`)    |
| `SYSTEM-ARCHITECTURE.md` §11/§12            | `docs/CODE-MAP.md` existiert nicht; Regeln P/Q/R nur in `docs/ai` definiert                                                                                                     | Pfad-/Definitionsfehler                |
| `docs/ai/KNOWN-PROBLEMS.md`                 | dokumentiert ROUTE-001/002/003, ARCH-001, PERF-001 ehrlich; enthält keinen Eintrag zu `globalLaneRepair`, `thermal*`, Worker-Client, dualer Validierung, `any` im Diagnosemodul | Lücke (TD-1: „keine stillen Schulden") |

**Bewertung der Doku insgesamt:** ungewöhnlich präzise, ehrlich und mit Begründungen — aber sie beschreibt den gewünschten Zustand häufig im Präsens. Das erzeugt eine spezifische Gefahr: Wer die Dokumente liest, hält Regeln für erzwungen, die nur Konvention sind (D, M, S-1, S-5, S-6), und hält Funktionen für Autoritäten, die niemand aufruft.

---

## 10. Priorisierte Handlungsempfehlungen

**P0 — vor dem nächsten Feature (Sicherheitsbezug, kleiner Aufwand)**

1. SSOT-Tabelle korrigieren (`getCableCurrents`/`computeCableCurrents`) und `calculateEdgeCurrent` als `@deprecated` markieren oder löschen. Aufwand: Stunden. Wirkung: verhindert Änderungen an wirkungslosem Code.
2. Divergenz-Wächter zwischen `collectEdgeErrors` und `lib/verify` für alle `knownPlans` (Test, der je Aussage gleiches Verdikt verlangt). Aufwand: 1–2 Tage.
3. `voltageDrop`-Nachbau ersetzen (ARCH-007) plus Property-Test gegen `lib/units`. Aufwand: Stunden.

**P1 — Struktur (hoher Nutzen, mittlerer Aufwand)**

4. `store → components` auflösen: Datenformen, Templates und Designatoren nach `lib/domain/`; Boundary-Test für `store/` mit leerer Allowlist.
5. Signatur-Caches durch `graphRevision` ersetzen (ARCH-009) — größter Einzelhebel gegen stale Anzeige.
6. Layout-Orchestrierung in eine Store-Zustandsmaschine überführen, Timer entfernen, Fehlerzustände sichtbar machen (ARCH-010, ARCH-011).
7. `CableEdgeData` diskriminatorfähig machen (unknown/assumed/measured) mit v2-Migration (ARCH-008).

**P2 — Aufräumen (senkt Risiko und Wartungslast)**

8. Tote Module und Tests entfernen (~1.150 LOC), `knip` als meldendes Gate.
9. `any`/Disables im Diagnosemodul beseitigen; Coverage-Ausnahme nur für echte Adapter.
10. Typisierten Event-Bus einführen, dann in Store-Aktionen überführen.
11. `graphSlice` in vier bis fünf Slices schneiden (schrittweise, Golden-Master-gesichert).
12. `FlowCanvas`/`CableEdge` in Renderer und Politik trennen.
13. `CABLE_CONDITION_IDS` als eine ableitbare Konstante; Roundtrip-Test.

**P3 — Doku-Konsistenz**

14. P/Q/R in die verbindliche Regeldatei; Doku-Test „jede SSOT-Funktion existiert und hat mindestens einen Produktivaufrufer".
15. `KNOWN-PROBLEMS.md` um die hier gefundenen, nicht dokumentierten Schulden ergänzen (TD-1).

---

## 11. Abschlussbewertung

### **STRUCTURAL RISKS**

**Warum nicht „ARCHITECTURE SOUND":** Die dokumentierte 10-Schichten-Architektur existiert nicht als Grenze. Die Routing-Engine (10.542 LOC) liegt in der Darstellungsschicht und importiert `@xyflow/react` zur Laufzeit (`pathfinding.ts:1,257`); die Anwendungsschicht greift auf die UI-Schicht zurück (`store/slices/types.ts:4-9`, `graphSlice.ts:3-12`); der zentrale Zustandsvertrag ist nur mit UI-Modulen typisierbar. Die im eigenen Regelwerk als verbindlich bezeichnete Abhängigkeitsmatrix (§5: Application × UI = `—`) ist an 10 Stellen verletzt.

**Warum nicht „ARCHITECTURE NOT COMPLIANT":** Die harten, testgestützten Regeln halten einer unabhängigen Prüfung stand — A (0 Verstöße, Allowlist leer), C (keine elektrische Semantik im Router), G (keine `data.geometry`-Lesung), I (`overlap: Infinity`), J (eine elkjs-Anbindung), L, N sowie S-7 (Persistenz inklusive Prototype-Pollution-Schutz, Recovery und Konflikterkennung ist besser als der Branchendurchschnitt). Es gibt keine Zyklen im Domänenkern und keine `any`-Flut außerhalb eines Moduls.

**Warum „STRUCTURAL RISKS":** Vier unabhängige, reproduzierbare Befunde können einen Nutzer einen falschen Planzustand sehen lassen, ohne dass ein Gate anschlägt:

1. zwei Validierungsautoritäten ohne Zusammenführung (ARCH-006),
2. abgeleitete Werte mit handgepflegter Invalidierung — viermal historisch stale (ARCH-009),
3. ein zentraler Vertrag, der vier konkurrierende Defaults für dieselbe Größe zulässt (ARCH-008),
4. eine als Autorität dokumentierte Funktion ohne Aufrufer, deren Änderung spurlos bleibt (ARCH-012).

Diese vier teilen eine Ursache: fachliche Wahrheit ist mehrfach kodiert. Solange sie mehrfach kodiert ist, wächst die Wahrscheinlichkeit eines stillen Auseinanderlaufens mit jeder Änderung — und die außergewöhnlich gute Testsuite kann es strukturell nicht fangen, weil sie die falschen Pfade prüft (das im eigenen Regelwerk benannte Anti-Pattern §4.3 Nr. 6, hier in vier Formen).

**Was zuerst zu tun ist:** P0.1–P0.3 kosten wenige Tage und entfernen drei der vier Risiken aus der Kategorie „unsichtbar". Alles Weitere ist Reihenfolge, nicht Notwendigkeit — die Architektur ist tragfähig, aber ihre Dokumentation ist derzeit ehrlicher im Ton als im Status.

---

## Anhang A — Prüfbefehle (reproduzierbar)

```bash
git rev-parse HEAD && git status --short --branch
git ls-remote origin refs/heads/main
gh pr view 619 --json number,title,state,mergeCommit

# Rule A unabhängig
grep -rnE "from ['\"][^'\"]*(components|store|app|benchmarks)/" lib --include='*.ts' | grep -v '\.test\.'

# Vertragsverletzungen
grep -rnE "(: any\b|<any>|as any\b)" lib components store app --include='*.ts' | grep -v '\.test\.'
grep -rn "@ts-ignore|@ts-expect-error|as unknown as" lib --include='*.ts' | grep -v '\.test\.'
grep -rn "data\.geometry" lib components store --include='*.ts' | grep -v '\.test\.'

# Tote Autoritäten
grep -rn "calculateEdgeCurrent(" --include='*.ts' . | grep -v node_modules | grep -v '\.test\.'
```

Der Importgraph- und Tarjan-Lauf (SCC-Erkennung) sowie die Schichtmatrix wurden mit einem lokalen Node-Skript über alle `.ts`/`.tsx`-Dateien in `app/`, `components/`, `lib/` und `store/` erzeugt — die Ergebnisse sind in §1.2, §3 und ARCH-003 dokumentiert.
