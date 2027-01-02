# 12V-Planer — Schaltplan und Elektrik für den Camper-Ausbau

12V-Planer ist ein statischer Web-Planer für die Elektrik im Camper
(12 V, 24 V und 48 V DC sowie 230 V AC): Bauteile per Klick oder Ziehen auf die
Zeichenfläche, Leitungen automatisch verlegen lassen — und Querschnitte,
Sicherungen und Spannungsfall rechnen sich nach konservativen VDE-Modellen
selbst nach. Der Planer braucht kein Konto und speichert Pläne lokal im Browser
(`localStorage`); die Anwendung wird als statischer Export ausgeliefert. Der
optionale KI-Assistent ist in der aktuellen Auslieferung nicht konfiguriert und
würde bei Aktivierung einen separaten Server-Endpunkt benötigen. **Für wen:**
Menschen, die ihren Camper selbst ausbauen und wissen wollen, ob ihr Plan trägt
— nicht für Elektrofachkräfte, die eine normgerechte Fachplanung erstellen. Die
Vorschläge sind bewusst konservativ und ersetzen keine Abnahme durch eine
Fachkraft.

**Technischer Kern:** Next.js 16 (App Router, `output: 'export'`), React 19,
TypeScript `strict` (inkl. `noUncheckedIndexedAccess`), React Flow 12
(`@xyflow/react`) als Canvas und Zustand 5 als Store — die Elektro-Domäne
(VDE-Berechnung, AutoWire, orthogonales Kabel-Routing) liegt framework-frei
in `lib/` und wird von Unit-, Property-, Golden-Master- und
Routing-Invarianten-Gates festgehalten. **Stand dieses README:** Commit-Stand
dieses PR; die Zahlen im Abschnitt „Qualitätsstand“ sind mit Datum belegt.

**Demo:** [12v-planer.de](https://12v-planer.de/) ·
Planer direkt: [12v-planer.de/planer](https://12v-planer.de/planer/) ·
KI-Index (`llms.txt`): [12v-planer.de/llms.txt](https://12v-planer.de/llms.txt) ·
Volltext (`llms-full.txt`): [12v-planer.de/llms-full.txt](https://12v-planer.de/llms-full.txt) ·
Referenzdatensätze (`/data/*.json`): [capabilities.json](https://12v-planer.de/data/capabilities.json)
(Quellen: 7 `public/llms*.txt`-Pakete — `llms.txt`, `llms-full.txt` und 5
Themenpakete — sowie 10 Build-Zeit-Datensätze unter `public/data/*.json` aus
`scripts/data/datasets.ts`)

---

## Screenshots

Frisch aufgenommen aus dem gebauten Static Export (`npm run build` → `./out`),
Chromium headless, 2026-11-02, 1440×900 bzw. 375×812. Planzustand: die
Vorlage „Autarker Kastenwagen“ (13 Bauteile · 13 Leitungen) — kein Mockup,
keine nachbearbeiteten Bilder.

![12V-Planer im Vollbild: links der Bauteilkatalog, auf der Zeichenfläche ein automatisch verdrahteter Schaltplan mit Kabellabels für Querschnitt und Länge](docs/screenshots/planer-vollbild.png)

_Die Anwendung als eigene Route (`/planer/`) im ganzen Browserfenster: Katalog
links, Zeichenfläche mit automatischer Verdrahtung, an jedem Kabel Querschnitt
und Länge, oben Prüfbericht und Warnzentrum — der gezeigte Stand trägt offene
Prüfhinweise, weil Entscheidungen wie RCD-Auswahl bewusst beim Nutzer bleiben._

![Derselbe Plan im Dark-Engineering-Theme](docs/screenshots/planer-vollbild-dunkel.png)

_Dasselbe Szenario im Dark-Engineering-Theme — die Tokens sind die einzige
Farbquelle, Kontraste sind per Test-Gate geprüft (ADR 0005)._

![Planer auf 375 px: Bottom-Tabs für Bauteile, Elektrik, Wasser, Details und Fokus](docs/screenshots/planer-mobil.png)

_Auf dem Handy wird aus der Sidebar der Bottom-Tab „Bauteile“, die
Zeichengesten und die Prüfung bleiben dieselben._

![Wissens- und Rechnerseite /elektrik-planung/ mit Rechner für Kabelquerschnitt und Absicherung](docs/screenshots/elektrik-planung.png)

_`/elektrik-planung/` ist die Wissens- und Rechnerseite neben der Anwendung:
Normzusammenhänge, Rechner und der Weg in den Vollbild-Planer._

![Startseite des 12V-Planers mit Werkzeugkarten und Guides](docs/screenshots/startseite.png)

_Die Startseite bündelt Werkzeuge und Guides; jeder Kartenlink führt in eine
indexierbare Wissens- oder Werkzeugseite — der Linkgraph ist Teil des
Export-Audits._

---

## In 30 Sekunden

```bash
npm ci          # exakte Abhängigkeiten aus dem Lockfile
npm run dev     # http://localhost:3000/planer/
npm run check   # Lint + Format + Typecheck (2 Profile) + 3309 Tests
npm run build   # Static Export nach ./out
```

Der Planer liegt auf einer eigenen Route unter `/planer/` und füllt dort das
ganze Browserfenster; `/elektrik-planung/` ist die Wissens- und Rechnerseite
daneben. Alles wird lokal im Browser gespeichert (`localStorage`, versioniert
mit Migration).

---

## Funktionen (verifiziert)

| Funktion                                                                                              | Wo im Code                                                                        | Beleg                                                                              |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Bauteil-Katalog mit Suche und Kategorien                                                              | `components/Sidebar.tsx`, `components/registry/`                                  | `Sidebar.test.tsx`, `componentRegistry.test.tsx`                                   |
| Schaltplan mit Zoom, Pan, Auswahl, Minimap (12 V / 24 V / 48 V DC & 230 V AC)                         | `components/planner/FlowCanvas.tsx`                                               | `FlowCanvas.test.tsx`                                                              |
| Automatische Verdrahtung (Backbone, Sicherungen, Querschnitte)                                        | `lib/autoWire.ts`                                                                 | `autoWire.test.ts`, `vde-properties.test.ts`                                       |
| Explizite Batteriebänke (`single`, `series`, `parallel`, `series-parallel`)                           | `lib/electricalGraph/batteryBank.ts`                                              | `batteryBank.test.ts`                                                              |
| Querschnitt nach Strombelastbarkeit **und** Spannungsfall (12 V / 24 V / 48 V)                        | `lib/electrical.ts`, `lib/vde-standards.ts`, `lib/cableSizing.ts`                 | `electrical.test.ts`, `vde-standards.test.ts`, `cableSizing.test.ts`               |
| Sicherungsauswahl, die nie über die Kabelgrenze geht                                                  | `lib/electrical.ts` (`selectFuseSize`)                                            | Gesetz G1 in `vde-properties.test.ts`                                              |
| Live-Prüfung mit Warn-Center (RCD, Überlast, Leerrohr-Füllgrad)                                       | `components/planner/hooks/useLiveValidation.ts`                                   | `useLiveValidation.test.ts`                                                        |
| 230-V-Rückspeisungsschutz (AC-Backfeed-Wächter)                                                       | `lib/connectionRules.ts`, `lib/electricalGraph/acSystem.ts`                       | `connectionRules.test.ts`, `acSystem.test.ts`                                      |
| Gemeinsame Karosseriemasse-Leitung für Rückleiterpfade                                                | `lib/verify/graph.ts`, `lib/verify/topology.ts`                                   | `topology.test.ts`                                                                 |
| Orthogonales Kabel-Routing mit Hindernisvermeidung                                                    | `components/edges/utils/routeAll.ts` (globaler Pass)                              | `routeAll.test.ts`, `pathfinding.test.ts`, 15 Szenarien in `scripts/regression/`   |
| Stückliste, **Kabelplan & Anschlüsse** sowie Kabelschuh-Bedarf                                        | `components/planner/BOMModal.tsx`, `components/planner/utils/bom.ts`              | `BOMModal.test.tsx`, `bom.test.ts`, E2E `planner-flow.spec.ts`                     |
| Synchronisierter Kabelplan-Drawer (Filter, Sortierung, Längen)                                        | `components/planner/ui/KabelplanDrawer.tsx`                                       | `KabelplanDrawer.test.tsx`                                                         |
| Endbezogene Kabelschuh-Liste (Rohrkabelschuhe/Aderendhülsen)                                          | `components/planner/utils/bom.ts` (`buildCableSchedule`, `BomCableLugEntry`)      | `bom.test.ts`                                                                      |
| Werkstatt-Druckpaket mit Kabelplan-Tabelle und Kabelmarkern                                           | `components/planner/utils/printReport.ts`                                         | `printReport.test.ts`, E2E `print-report.spec.ts`                                  |
| Strukturierter BOM-Export (JSON, CSV, Foren-Markdown)                                                 | `components/planner/utils/bom.ts` (`bomToJson`, `bomToCsv`, `bomToForumMarkdown`) | `bom.test.ts`, `BOMModal.test.tsx`                                                 |
| Bild-Export des Plans (PNG)                                                                           | `components/planner/PlannerDashboard.tsx`                                         | `PlannerDashboard.test.tsx`                                                        |
| Undo/Redo, Auto-Layout und **8 Starter-Vorlagen**                                                     | `store/usePlannerStore.ts`, `components/planner/templates.ts`                     | `usePlannerStore.test.ts`, `templates.test.ts`                                     |
| Wassermodus (Frisch-/Grauwassertank, Pumpe, Ausgleichsbehälter, Vorfilter)                            | `components/nodes/WaterNode.tsx`                                                  | `WaterNode.test.tsx`, `WaterPipeEdge.test.tsx`                                     |
| Dachplaner, Heizlast- und 6 eigenständige Elektro-Rechner (12 V / 24 V / 48 V)                        | `app/tools/dach/`, `app/tools/heizung/`, `app/rechner/`                           | `page.test.tsx`, `validation.test.ts`                                              |
| Bedienung auf Handy, Tablet und Desktop                                                               | `components/PlannerInner.tsx`                                                     | `PlannerInner.test.tsx`, E2E `responsive.spec.ts`                                  |
| Vollbild-Anwendungsroute ohne Site-Chrome                                                             | `app/planer/page.tsx`                                                             | `app/planer/page.test.tsx`, E2E `planner-flow.spec.ts`                             |
| Maschinenlesbare Endpunkte: 7 `llms*.txt`-Pakete (inkl. 5 Themenpakete), 10 `/data/*.json`-Datensätze | `scripts/seo/generateLlms.ts`, `scripts/data/datasets.ts`                         | `scripts/seo/*.test.ts`, `scripts/data/*.test.ts`, Export-Audit in `npm run build` |
| Barrierefreiheit: axe-Gate über 9 Seiten × 4 Viewports                                                | `tests/e2e/a11y.spec.ts`                                                          | 36 axe-Läufe gegen den gebauten Export, critical/serious = Fail                    |
| Pixel-Baselines je Route, Viewport und Theme                                                          | `tests/e2e/visual*.spec.ts`                                                       | 76 Baseline-Vergleiche, Pflege per `--update-snapshots`                            |

### Starter-Vorlagen (8)

`components/planner/templates.ts` stellt acht sofort nutzbare Schaltplan-Vorlagen
bereit (jeweils auch per Deep-Link `/planer/?template=...` aufrufbar):

1. **Wochenend-Camper** (`minimalist`) — 12 V Minicamper/Bulli ohne 230 V
2. **Autarker Kastenwagen** (`kastenwagen`) — 100 Ah LiFePO4, 200 W Solar, 30 A Ladebooster, 500 W Wechselrichter
3. **Großes Autark-Setup** (`autark`) — 200 Ah LiFePO4, 400 W Solar, Landstrom, Standheizung, 600 W Wechselrichter
4. **Autark 24 V** (`autark-24v`) — 24-V-Bordnetz mit 200 Ah LiFePO4 (25,6 V) und 1200 W Wechselrichter
5. **Expedition 48 V** (`autark-48v`) — 48-V-Bordnetz mit 100 Ah LiFePO4 (51,2 V), 800 W Solar und 2000 W Wechselrichter
6. **230 V mit Netzvorrangschaltung** (`nvs-230v`) — Landstrom (TN-S, 30-mA-FI), vorgelagertes Ladegerät und verriegelte 16-A-NVS
7. **EBL-Nachrüstung** (`ebl-retrofit`) — Serien-Wohnmobil mit Elektroblock (Schaudt EBL / CBE DS300), LiFePO4, Ladebooster und Solar
8. **Powerstation Hybrid** (`powerstation-hybrid`) — Tragbare 2048-Wh-LiFePO4-Powerstation (EcoFlow DELTA 2 Max) mit 200 W Solar, 800 W Alternator Charger ab Starterbatterie, CEE-Landstrom, 12-V-Sicherungskasten und 230-V-Abgang

### Maschinenlesbare Referenzdatensätze (`/data/*.json`)

`npm run build` generiert neben allen 7 `public/llms*.txt`-Paketen
(`public/llms.txt`, `public/llms-full.txt` sowie den 5 Themenpaketen
`llms-tools.txt`, `llms-elektrik.txt`, `llms-elektrik-praxis.txt`,
`llms-beispiele.txt` und `llms-ausbau.txt`) 10 statische JSON-Datensätze direkt
aus `lib/` und `components/` (`scripts/data/datasets.ts`):

- `/data/capabilities.json` — Rechner-Spezifikationen, Parameter, Grenzen, Formeln und Deep-Links
- `/data/cable-sizing-tables.json` — DIN-VDE-0298-4-Normquerschnitte, Strombelastbarkeiten, Sicherungen und 12-/24-/48-V-Referenztabellen
- `/data/battery-solar-constants.json` — DoD, Peukert-Exponenten, Ladezeit-Derating, regionale 12-Monats-Solar-Flachdachkurven (5 Regionen), MPP-Spannung und Wechselrichter-Kennwerte
- `/data/heater-catalog.json` — Standheizungs-Katalog, Fahrzeugvorlagen und Heizlast-Konstanten
- `/data/ladebooster-catalog.json` — Ladebooster-Katalog (30–120 A) mit Vergleichsattributen und Hersteller-Links
- `/data/templates.json` — Kanonische Starter-Schaltpläne mit Metadaten und Deep-Links
- `/data/verification-rules.json` — Alle 40 deterministischen Prüfregeln des Planers über 5 Passes mit Normbezügen, Provenance, Schweregraden, formalen Tests und Modellgrenzen
- `/data/hardware-presets.json` — Kuratierte Hardware-Presets mit Datenblattwerten für Batterien, Powerstations, MPPT-Laderegler, Ladebooster, Ladegeräte, Solarmodule, Wechselrichter, Elektroblöcke (EBL), Sicherungsverteiler, Sammelschienen, Shunts, Hauptschalter, Sicherungen, Netzvorrangschaltungen (ATS), Landstromeinspeisungen und Wasserpumpen
- `/data/water-rules.json` — Alle 12 deterministischen Hydraulik- und Winterfestigkeitsregeln des Wasserplaners mit Rohr-Innendurchmessern (10–25 mm), Tankverhältnis-Grenzwert (70 %), Druckleitungs-Staffelung und Energiebilanz-Kopplungsformel
- `/data/ebl-retrofit-catalog.json` — OEM-Elektroblock-Katalog mit 6 Modellen (Schaudt EBL 99/119/211/227, CBE DS300, Nordelettronica NE355), Nachrüstoptionen für LiFePO4, Ladebooster, Solar und Wechselrichter sowie Herstellerhandbuch-Hinweisen

---

## Architektur

```
                    ┌──────────────────────────────────────────┐
                    │  components/registry/                    │
                    │  ComponentSpec: Label, Domäne, Handles,  │
                    │  Icon, Node-Komponente, Standardwerte    │
                    └───────────────┬──────────────────────────┘
                       liest         │        liest
              ┌──────────────────────┼───────────────────────────┐
              ▼                      ▼                           ▼
   ┌─────────────────┐   ┌────────────────────┐    ┌──────────────────────┐
   │  Sidebar        │   │  NODE_TYPES        │    │  Stückliste / Filter │
   │  Katalog+Suche  │   │  (React Flow)      │    │  Label, Domänenfarbe │
   └────────┬────────┘   └─────────┬──────────┘    └──────────────────────┘
            │ addNode                        ▲
            ▼                                │ nodes / edges
   ┌───────────────────────────────────────────────────────────────────┐
   │  store/usePlannerStore.ts        (Zustand + persist + Historie)   │
   │  nodes · edges · Auswahl · Undo/Redo · isValidConnection          │
   └───────┬──────────────────────────────────────────┬────────────────┘
           │ Zustand                                  │ autoWireSystem()
           ▼                                          ▼
   ┌────────────────────────────┐          ┌─────────────────────────────┐
   │  FlowCanvas (React Flow)   │          │  lib/autoWire.ts            │
   │  Nodes, CableEdge, Minimap │          │  Topologie: Batterie →      │
   │  routeAll.ts (Routing)    │          │  Shunt → Schienen →         │
   └────────────┬───────────────┘          │  Sicherungskasten → Lasten  │
                │                          └──────────────┬──────────────┘
                │ zeigt Warnungen                         │ Ströme, Längen
                ▼                                         ▼
   ┌───────────────────────────────────────────────────────────────────┐
   │  lib/vde-standards.ts  +  lib/electrical.ts   (VDE-Prüfung)       │
   │  Querschnitt · Sicherung · Spannungsfall · Leerrohr · RCD         │
   │  alle Größen typsicher aus lib/units.ts (Watts, Amps, Volts, mm²) │
   └───────────────────────────────────────────────────────────────────┘
```

Der Weg einer Änderung: **Sidebar → Store → Canvas → AutoWire → VDE-Prüfung →
zurück in den Store** (Querschnitte, Sicherungen, Warnungen).

---

## Tech-Stack

| Bereich   | Wahl                                                     | Version |
| --------- | -------------------------------------------------------- | ------- |
| Framework | Next.js (App Router, `output: 'export'`)                 | 16      |
| UI        | React 19, Tailwind CSS 4, Radix Primitives, lucide-react | —       |
| Canvas    | React Flow (`@xyflow/react`)                             | 12.11   |
| State     | Zustand mit `persist`                                    | 5       |
| Tests     | Vitest + Testing Library, fast-check (Property-Tests)    | 4 / 4.9 |
| E2E       | Playwright (Chromium, 4 Viewport-Projekte)               | 1.66.1  |
| Sprache   | TypeScript `strict`                                      | 5.9     |
| Node      | siehe `.nvmrc` (22)                                      | —       |

## Verzeichnisse

```
app/                    Seiten (App Router) — Planer, Guides, Tools, Recht
components/
  registry/             Bauteil-Registry: eine Quelle je Bauteil
  nodes/                Darstellung der Bauteile im Canvas
  edges/                Kabel- und Rohrleitungen inkl. Routing
  planner/              Canvas, Sidebar, Dashboard, Inspector, Hooks
  ui/                   generische Bausteine (Dialog, Button)
lib/
  units.ts              typsichere physikalische Einheiten
  electrical.ts         thermische VDE-Basis (Normreihe, Ampacity, Sicherungen)
  vde-standards.ts      Spannungsfall, Leerrohr, Wirkungsgrade, Validierung
  autoWire.ts           automatische Verdrahtung
store/                  Zustand-Store mit Historie und Persistenz
tests/e2e/              Playwright-Specs gegen den gebauten Export
scripts/                CI-Belege, Routing-Galerie, E2E-Server, Benchmarks
docs/                   Architektur-Entscheidungen und Nachweise
```

---

## Qualitätsstand

**Neu gemessen am 2026-10-12 auf diesem Branch** (Sandbox-Lauf: Node 22.22.3;
Chromium 153.0.8010.0 gegen den gebauten Static Export, Software-Rendering):
alle `npm run check`-Anteile, die Unit-/Komponententests, der Build, das
axe-Gate und die funktionale E2E-Suite. **Zeilen mit †** sind die zuletzt
dokumentierte Messung aus dem README-Stand vor diesem PR (ebenfalls
2026-10-12); sie wurden in diesem Sandbox-Lauf nicht erneut ausgeführt und
sind an ihr Datum gebunden.

| Prüfung                        | Befehl                                                  | Ergebnis                                                                                                              |
| ------------------------------ | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Typecheck (Produktionscode)    | `npm run typecheck`                                     | **0 Fehler**, `noUncheckedIndexedAccess` in der Basis-tsconfig                                                        |
| Typecheck (inkl. Tests)        | `npm run typecheck:tests`                               | **0 Fehler** — Einheiten und Indexschärfe gelten auch in Tests                                                        |
| Lint (ESLint 10, flat)         | `npm run lint`                                          | **0 Fehler** — u. a. consistent-type-imports, Tailwind-Sortierung                                                     |
| Format (Prettier)              | `npm run format:check`                                  | sauber, inkl. Tailwind-Klassensortierung                                                                              |
| Unit-/Komponententests         | `npm test`                                              | **3309 Tests bestanden, 1 bedingt übersprungen, 241 Dateien**                                                         |
| Coverage-Gate (lib/**)         | `npm run test:coverage`                                 | Schwellen: Zeilen 90, Branches 85, Funktionen 90, Statements 95                                                       |
| Property-Tests (VDE) †         | `npx vitest run lib/vde-properties.test.ts`             | 35 Tests, ~17.000 generierte Fälle                                                                                    |
| Routing-Invarianten †          | `npx vitest run components/edges/utils`                 | 25 Szenarien × 7 Invarianten                                                                                          |
| Routing-Versatz (P0) †         | `npm run routing:audit -- --shifts`                     | 7×7-Plan-Translation: 0 Notfallpfade, 0× I1; I2 je Plan über Ratchet (Gate in `npm test`)                             |
| Design-Token-Gate †            | `npx vitest run lib/designTokens.test.ts`               | 174 Tests, CSS per postcss geparst, WCAG-Kontrastpaare geprüft                                                        |
| Build                          | `npm run build`                                         | erfolgreich, `./out` Static Export (Stand 2026-10-12: 31 Seiten geprüft; aktuell 62 Routen in `lib/seo/inventory.ts`) |
| Lockfile-Gate †                | `npm run ci:verify-lockfile-gate`                       | greift (npm ci scheitert bei Drift); `npm ci` lief in diesem Lauf drift-frei                                          |
| Dead-Code-Audit †              | `npm run audit:dead-code`                               | knip: letzter Lauf ohne Befund; braucht viel RAM (kein CI-Gate, ADR 0006)                                             |
| Accessibility (axe, E2E)       | `npm run e2e -- a11y`                                   | 36 Läufe (9 Seiten × 4 Viewports): 0 kritische/schwere Verstöße                                                       |
| End-to-End (funktionale Suite) | `npx playwright test --grep-invert "hält die Baseline"` | 133 bestanden, 31 bedingt übersprungen, 0 Fehler (3,3 min)                                                            |
| Visuelle Baselines †           | `npx playwright test --grep "hält die Baseline"`        | 76 Vergleiche grün (Routen × Viewports × Themes, plus DE-/Pixel-Baselines)                                            |

**Ehrlicher Stand zur Browser-Stufe:** `npm run check`, Build, axe-Gate und die
funktionale E2E-Suite wurden für diesen PR am 2026-10-12 in einer
Sandbox (Node 22.22.3, Chromium 153.0.8010.0, Software-Rendering) gegen den
gebauten Export ausgeführt — Ergebnisse wie in der Tabelle. Die
Pixel-Baseline-Vergleiche sind bewusst **nicht** Teil dieses Laufs: Ein
Pixelvergleich unter Software-Rendering wäre kein Beleg, und der
Visuelles-Gate-Job in CI läuft dort mit identischer Hardware-Umgebung.
In CI installiert der Job den Browser selbst (`npx playwright install
--with-deps chromium`). Für lokale Läufe ohne erreichbaren Playwright-CDN
steht die Startanleitung in `docs/UI-BASELINE.md` §4; Historie und Grenzen der
Geräteemulation: `docs/E2E-TESTS.md`. Die visuellen Baselines sind an genau
einen Rendering-Stand gebunden — nach UI-Änderungen werden sie bewusst und
begründet neu geschrieben (`--update-snapshots`), niemals stillschweigend.

---

## Entwicklung

```bash
npm ci                      # niemals npm install im CI-Kontext
npm run dev                 # Dev-Server nur auf 127.0.0.1:3000 (Loopback)
npm run dev:preview         # exponiert auf 0.0.0.0 für Sandbox/Preview; setzt
                            # DEV_SERVER_EXPOSED=1 — die Chat-Route verlangt
                            # dann ohne CHAT_SHARED_SECRET dasselbe Fail-Closed
                            # wie in Production
npm run typecheck           # tsc --noEmit (Produktionscode)
npm run typecheck:tests     # tsc --noEmit inklusive aller Testdateien
npm test                    # Vitest einmalig
npm run test:watch          # Vitest im Watch-Modus
npm run lint                # ESLint (flat config, eslint 10)
npm run format:check        # Prettier inkl. Tailwind-Sortierung
npm run check               # Lint + Format + Typecheck (2 Profile) + Tests
npm run audit:dead-code     # knip: tote Dateien/Exports/Deps (nicht build-blockend)
npm run build               # Static Export nach ./out
npm run e2e                 # Playwright (benötigt ./out und Chromium)
npm run routing:gallery     # Routing-Galerie neu erzeugen
npm run ci:verify-lockfile-gate
npx playwright test tests/e2e/visual.spec.ts --update-snapshots
                            # visuelle Baselines nach einer UI-Änderung neu schreiben
```

Für Tests und E2E wird Node.js 22 oder höher benötigt (`engines` und `.nvmrc`);
`pretest` und `pree2e` weisen ältere Major-Versionen mit einer verständlichen
Meldung zurück.

**CI:** Jeder Pull Request durchläuft `.github/workflows/ci.yml` →
`quality.yml` (npm ci · Typecheck · Tests · Build · E2E). Der Deploy nach
GitHub Pages läuft ausschließlich nach grünem Gate. Einrichtung der
Branch Protection: `docs/CI.md`.

---

## Architektur-Entscheidungen (ADRs)

| ADR                                                                         | Thema                                            | Kurzfassung                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [0001](docs/adr/0001-static-export-ohne-backend.md)                         | Static Export ohne Backend                       | Keine Server, Daten bleiben im Browser — Preis: kein Geräteabgleich                                                                                                                                                                          |
| [0002](docs/adr/0002-react-flow-als-canvas.md)                              | React Flow als Canvas                            | Knoten sind React — Preis: Kanten kennen fremde Handles nicht                                                                                                                                                                                |
| [0003](docs/adr/0003-orthogonales-routing-statt-wegfindung.md)              | Routing ohne Wegfindung                          | Deterministisch und schnell — Preis: nicht optimal                                                                                                                                                                                           |
| [0004](docs/adr/0004-vde-modell-konservativ-und-zentral.md)                 | VDE-Modell                                       | Eine Quelle, konservative Werte, typsichere Einheiten                                                                                                                                                                                        |
| [0005](docs/adr/0005-dark-engineering-theme-als-geprueftes-token-system.md) | Dark Engineering Theme                           | Tokens als einzige Farbquelle, Radius ≤ 4 px, Kontraste per Test-Gate                                                                                                                                                                        |
| [0006](docs/adr/0006-planer-korrektheitskonventionen.md)                    | Korrektheitskonventionen                         | PX_PER_METER-Maßstab, Selbstschleifen-Verbot, Persistenz-Rettung, NUUIA-Muster                                                                                                                                                               |
| [0007](docs/adr/0007-react-flow-bleibt-ui-adapter.md)                       | React Flow bleibt UI-Adapter                     | Mess- und Interaktionsschicht; Fachlogik gehört nach `lib/`                                                                                                                                                                                  |
| [0008](docs/adr/0008-domain-model-unabhaengig-von-react-flow.md)            | Domain Model ohne RF                             | Eigene Typen in `lib/domain/`; `lib/` darf keine App-Schicht importieren                                                                                                                                                                     |
| [0009](docs/adr/0009-crossings-erlaubt-overlaps-verboten.md)                | Kreuzung ja, Überdeckung nein                    | Kreuzung kostet, kollineare Überdeckung und Bauteilberührung sind verboten                                                                                                                                                                   |
| [0010](docs/adr/0010-routing-ist-deterministisch.md)                        | Deterministisches Routing                        | Gleiche Eingabe ⇒ byte-identisches Ergebnis; Tie-Breaker ist die Kanten-ID                                                                                                                                                                   |
| [0011](docs/adr/0011-elk-layered-als-globaler-layout-pass.md)               | ELK Layered                                      | Globaler **Knoten**-Layout-Pass, asynchron außerhalb des Frame-Budgets                                                                                                                                                                       |
| [0012](docs/adr/0012-perf-budget-16ms-pro-frame.md)                         | Perf-Budget 16 ms                                | CI-Gate am Referenzplan N=36/E=134, Median aus 30 Läufen                                                                                                                                                                                     |
| [0013](docs/adr/0013-react-flow-12-xyflow.md)                               | React Flow 12                                    | Paketlinienwechsel von `reactflow@11` auf `@xyflow/react@12`                                                                                                                                                                                 |
| [0014](docs/adr/0014-eine-quelle-fuer-kabelgeometrie.md)                    | Eine Kabelgeometrie-Quelle                       | Globaler Pass; `edge.data.geometry` und `routing-v2`-Imports sind verboten                                                                                                                                                                   |
| [0015](docs/adr/0015-harte-final-invariante.md)                             | Harte Final-Invariante                           | Binäres Urteil VALID/INVALID statt Gewichtung; eine Quelle je Zuständigkeit                                                                                                                                                                  |
| [0016](docs/adr/0016-eine-elkjs-anbindung.md)                               | Eine elkjs-Anbindung                             | Nur `lib/routing/elk/runner.ts`, gebündelt (`elk.bundled.js`)                                                                                                                                                                                |
| [0017](docs/adr/0017-platzierung-ohne-ueberlappung.md)                      | Platzierung ohne Überlappung                     | Die AutoWire-Platzierung war die Ursache der Routing-Verletzungen                                                                                                                                                                            |
| [0018](docs/adr/0018-elk-produktiver-layout-pass.md)                        | ELK produktiv verdrahtet                         | „Strukturieren“ ruft ELK, Dagre als Fallback; erzeugt keine Kabelgeometrie                                                                                                                                                                   |
| [0019](docs/adr/0019-final-gate-konsumiert-kollisionsmodell.md)             | Gate nutzt Kollisionsmodell                      | I1/I2/I3 leiten aus `lib/routing/rules/collision.ts` ab, ohne eigene Schwelle                                                                                                                                                                |
| [0020](docs/adr/0020-routing-fehlerkorrektur-stub-und-fanout.md)            | Routing-Fehlerkorrektur                          | Stub-Modell, Port-Fan-Out, Freigabe-Rangfolge: 179 → 0 Invarianten-Verstöße                                                                                                                                                                  |
| [0021](docs/adr/0021-ki-assistent-und-api-route-im-statischen-export.md)    | KI-Assistent im Export                           | **vorgeschlagen, offen:** `/api/chat` wird nicht exportiert (`out/api` fehlt)                                                                                                                                                                |
| [0022](docs/adr/0022-darstellungs-knoten-sind-kein-routing-input.md)        | Darstellung ≠ Routing-Input                      | Rahmen/Hilfsknoten sind kein Hindernis, kein Prüfgegenstand, keine Signatur                                                                                                                                                                  |
| [0023](docs/adr/0023-elk-kartenabstand-port-freigabe.md)                    | ELK-Kartenabstand                                | ELK hält die Port-Freigabe ein — `spacing.nodeNode` aus dem Token (ADR 0027: 68 px)                                                                                                                                                          |
| [0024](docs/adr/0024-rollen-schichten-als-elk-nebenbedingung.md)            | Rollen-Schichten in ELK                          | Quelle→…→Verbraucher als INTERACTIVE-Layering; Kreuzungen Σ 42 → 34                                                                                                                                                                          |
| [0025](docs/adr/0025-port-buendel-ausnahme-eine-wahrheit.md)                | Port-Bündel: eine Regel                          | I2, Kostenmodell und Audit lesen `rules/portBundle.ts`; 47 Bündel, 0 Phantomfehler                                                                                                                                                           |
| [0027](docs/adr/0027-elk-port-freigabe-zwei-lane-schritte.md)               | Port-Freigabe: zwei Lanes                        | 68 px statt 52: ELK-Pfad I2 5 → **0**, −15 Kreuzungspaare, Kabel +11,3 %                                                                                                                                                                     |
| [0028](docs/adr/0028-elk-spaltenabstand-drei-trassen.md)                    | ELK-Spaltenkorridor                              | 100 px statt 68: ELK-Pfad mit echten Kartenboxen I2 1 → **0**, Kabel +13,6 %                                                                                                                                                                 |
| [0029](docs/adr/0029-kartenbox-ist-routing-input.md)                        | Kartenbox ist Routing-Input                      | Übersicht blendet nur aus statt zu schrumpfen — Badge kippt nicht mehr mit Stufe                                                                                                                                                             |
| [0030](docs/adr/0030-perf-streuungs-ratchet.md)                             | Streuungs-Ratchet (p90)                          | Live-Pfad: p90 ≤ 2 × Median aus denselben Proben — absolute ms sind nicht portabel                                                                                                                                                           |
| [0031](docs/adr/0031-port-buendel-ausnahme-symmetrisch-i2-i3.md)            | Bündel-Ausnahme (Locus-Regel)                    | I3 stellt Port-Bündel frei, wenn die nächste Annäherung beider Pfade innerhalb 68 px Bogenlänge vom gemeinsamen Port liegt — ehrlicher Rest 49 statt Fenster-41                                                                              |
| [0032](docs/adr/0032-scoped-tube-reparatur.md)                              | Scoped Tube-Reparatur                            | Leiter-Wurzelfixes (adjazente Faltung, mangelfreier Frühstopp) + Reparatur für Tube-Drop-Gewinner mit hartem Verstoß (Budget-Guards)                                                                                                         |
| [0033](docs/adr/0033-trenngang-korridor-kapazitaet.md)                      | Trenngang + Korridor-Kapazität                   | Eigener Kabel-Freigabe-Gang nach dem Routing (I3 49 → 0, 8 px-Freigaben werden aufgelöst) + Port-Korridor-Kapazität als Modell und Plan-Parameter (`busbar-plus` 496 / `busbar-minus` 688)                                                   |
| [0034](docs/adr/0034-port-korridor-nach-buendelgroesse.md)                  | Korridor nach Bündelgröße                        | Die Port-Bündel-Freigabe ist `max(portFacingClearance, requiredPortCorridor(K))` — löst den Widerspruch zwischen 68 px Token und Fächerregel ab K = 4 (p02: 6 → 0 I3)                                                                        |
| [0035](docs/adr/0035-auslaufkorridor-fremder-ansa.md)                       | Auslaufkorridor fremder Ports                    | **verworfen, mit Messung belegt:** harte Sperre der Auslaufkorridore löst p11 (3 → 0), bricht aber die Versatz-Invarianz — Versuchsprotokoll, damit niemand denselben Weg zweimal geht                                                       |
| [0036](docs/adr/0036-verifikations-reparatur-belegung.md)                   | Verifikations-Reparatur                          | Der Gewinner wird gegen die verlegte Belegung geprüft (`priorVerdict`); eine port-gebundene Überdeckung (`hardEnds > 0`) löst `bestOccupancyRepair` mit Mittelachsen-Z-Lagen und Lane-Schritten — ROUTE-010/p11 **0/0/0**, Versatz-Gate PASS |
| [0037](docs/adr/0037-eine-akzeptanzregel-fuer-die-nachbearbeitung.md)       | Akzeptanzregel Nachbearbeitung                   | Ein Vertrag für den C→D-Block: keine neue harte Verletzung, Freigabe nicht schlechter, wertgleich ΔLänge ≤ 0,5 %; Schritt-Gatter je Schritt gemessen verworfen (Versatz-Gate 2/49 auf 33 × I3), Verdrahtung als Kettenregel                  |
| [0038](docs/adr/0038-static-hosting-security-headers-csp.md)                | Security-Headers Static Export                   | Zweischichtige Absicherung: Dokument-CSP + Referrer-Meta in `app/layout.tsx` (wirksam auf GitHub Pages) plus `public/_headers` (`nosniff`, `DENY`, `frame-ancestors 'none'`) für Header-fähige Static-CDNs                                   |
| [0039](docs/adr/0039-mutation-testing-fuer-sicherheitskritische-module.md)  | Mutation Testing für sicherheitskritische Module | Snapshot-basierte Mutation-Tests für CableEdge, AutoWire und EdgeErrorRule; eigener PR nach #605 geplant (G4)                                                                                                                                |

## Weitere Nachweise

- `docs/CI.md` — CI-Gate, Lockfile-Beleg, Branch Protection
- `docs/PROPERTY-TESTS.md` — die sechs VDE-Gesetze und ein echter Fund
- `docs/ROUTING-INVARIANTS.md` — R1–R7, zwei behobene Routing-Fehler
- `docs/COMPONENT-REGISTRY.md` — Analyse der Bauteildefinitionen
- `docs/E2E-TESTS.md` — Playwright-Setup und Grenzen der Geräteemulation
- `docs/INVENTORY.md`, `docs/RESTMISSION-REPORT.md` — Bestandsaufnahme aus Mission 1
- `docs/AUDIT-*.md` — historische Fach-Audits (Routing, Auto-Wire, 12V-Planer, Extrem-System)
- `docs/screenshots/` — die README-Bilder, aufgenommen aus dem gebauten Export (Chromium, keine Mockups; 2026-11-02)
- `docs/showcase-readiness-checkliste.md` — **Checkliste dieses Vorbereitungs-PR (#524)**: erledigt, offen, Entscheidungen
- `docs/branch-inventory-2026-10-12.md` — alle 412 Remote-Branches mit PR-Status und Lösch-Vorschlag
- `AGENTS.md` — Arbeitsauftrag und Definition of Done

## Daten im Browser

Planstand und Einstellungen liegen im `localStorage` (`elektroplaner-planner-v1`; frühere Stände unter `werft-planner-v1` werden beim ersten Aufruf automatisch übernommen).
Beide Stores sind versioniert und haben defensive Migrationsfunktionen, damit
ältere Stände nach Schema-Änderungen keine Laufzeitfehler erzeugen. **Diese
Planerdaten** werden nicht an einen Server gesendet. Der optionale Chat ist in
der aktuellen Pages-Auslieferung nicht aktiviert; bei späterer Aktivierung
werden Chat-Nachrichten an den konfigurierten externen Dienst übertragen und
müssen in der Datenschutzerklärung beschrieben werden.

## Optionaler KI-Assistent

Der statische Export enthält keine `/api/chat`-Route. Die Chat-Seite bleibt ohne
`NEXT_PUBLIC_CHAT_API_URL` deaktiviert. Für eine spätere Aktivierung muss der
Endpunkt same-origin unter `/api/chat` über einen Reverse Proxy bereitgestellt
werden; ein direkter Cross-Origin-Aufruf wird von der Serverroute nicht
unterstützt. In Production ist `CHAT_SHARED_SECRET` obligatorisch: Der Proxy
muss es serverseitig als `x-chat-token` ergänzen; Origin/Host allein autorisieren
keine Anfrage. Proxy-Header, serverseitige Secrets, OpenAI-/Datenbank-Konfiguration
und Datenfluss sind in [`.env.example`](.env.example) und
[ADR 0021](docs/adr/0021-ki-assistent-und-api-route-im-statischen-export.md)
beschrieben. Der Pages-Workflow richtet diesen Proxy nicht ein.

## Zwei Agenten-Dateien — und warum es zwei sind

`AGENTS.md` (Root) ist die **Arbeitsanweisung für Coding-Agents**: Pflichtlektüre,
Aufgaben-Routing in `docs/ai/`, harte Verbote, Befehle und die
[Definition of Done](docs/ai/CHANGE-WORKFLOW.md) (§ 24, je Bereich).
`agent.md` (kleingeschrieben) ist dagegen die **Übergabe-Liste für Aufgaben, die
Repo-Admin-Rechte brauchen** (GitHub-Settings) plus die noch offenen Stack-/
Performance-Restposten. Erledigte Erlass-Tracks (Design-Relaunch,
Routing-Qualität) stehen dort nur noch als ID-Liste — die Details sind im
Git-Log. `agent.md` wird von Code-Kommentaren und ADRs namentlich zitiert
(„agent.md Erlass R-1“) und bleibt deshalb als eigenständige Datei bestehen.
Der Einstieg für Agents ist immer `AGENTS.md`.

## Sicherheit

Schwachstellen werden privat gemeldet — Ablauf, Umfang und die bestehenden
Härtungen stehen in [SECURITY.md](SECURITY.md). Die ausgelieferte Anwendung ist
statisch (ADR 0001): Schaltpläne bleiben im `localStorage` des Browsers, es gibt
kein Konto und keinen Server-datenbestand.

## Lizenz

ISC — der Volltext steht in [LICENSE](LICENSE). `package.json` (`"license":
"ISC"`) und dieser Abschnitt sind damit deckungsgleich (geprüft 2026-10-12).
