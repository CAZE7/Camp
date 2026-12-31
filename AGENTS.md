# Elektrikplaner — Agentenleitfaden

Statischer Next.js-Planer (TypeScript, Tailwind, @xyflow/react, Zustand) für
Camper-Elektrik (12 V / 230 V / Solar). Diese Datei enthält nur: Task-Routing,
Verbote, Gates. Alle Details stehen in [`docs/ai/`](docs/ai/).

## 1. Vor Code-Änderungen lesen

1. [`docs/ai/ARCHITECTURE-RULES.md`](docs/ai/ARCHITECTURE-RULES.md) (Regeln A–N,
   jede mit erzwingendem Test)
2. Das Kontextdokument des Themas (§2) +
   [`docs/ai/CHANGE-WORKFLOW.md`](docs/ai/CHANGE-WORKFLOW.md)
3. Bei Symptomen in [`docs/ai/KNOWN-PROBLEMS.md`](docs/ai/KNOWN-PROBLEMS.md)
   **nach ID suchen** (v. a. ROUTE-001, ELE-003) — nicht komplett lesen.
   Routing-Altbestand: [`docs/ai/LEGACY.md`](docs/ai/LEGACY.md)

Orientierung: [`docs/ai/CODE-MAP.md`](docs/ai/CODE-MAP.md),
[`docs/ai/SYMBOL-INDEX.md`](docs/ai/SYMBOL-INDEX.md), Modul-READMEs in `lib/`,
`lib/routing/`, `lib/autoWire/`, `components/edges/utils/`.

## 2. Thema → Dokument

- Routing (Pfad, Stub, Lane, Kollision, Crossing, ELK, A\*, SVG-Geometrie) → [`ROUTING-CONTEXT.md`](docs/ai/ROUTING-CONTEXT.md)
- Elektro (Strom, Querschnitt, Sicherung, Spannungsfall, Batterie, Solar, AC, RCD) → [`ELECTRICAL-CONTEXT.md`](docs/ai/ELECTRICAL-CONTEXT.md)
- AutoWire (`performAutoWiring`, Rails, Heilung, Sizing) → [`AUTOWIRE-CONTEXT.md`](docs/ai/AUTOWIRE-CONTEXT.md)
- Datenmodell (`PlannerNode/Edge`, Ports, `ComponentKind`, Persistenz) → [`DOMAIN-CONTEXT.md`](docs/ai/DOMAIN-CONTEXT.md)
- Validierung (`isConnectionAllowed`, `collectEdgeErrors`, Rule-IDs) → [`VALIDATION-CONTEXT.md`](docs/ai/VALIDATION-CONTEXT.md)
- Tests (Vitest, fast-check, Playwright, Coverage-/Perf-Gates) → [`TESTING-CONTEXT.md`](docs/ai/TESTING-CONTEXT.md)
- Golden Plans / Golden Master → [`GOLDEN-PLANS.md`](docs/ai/GOLDEN-PLANS.md) · Beispiele → [`docs/ai/examples/`](docs/ai/examples/)
- Design → [`DESIGN-SYSTEM-1.0.md`](docs/DESIGN-SYSTEM-1.0.md) (Entscheidungsgrundlage; Herkunft: [`DESIGN-KONZEPT-2026-10.md`](docs/DESIGN-KONZEPT-2026-10.md); Wächter: `lib/designTokens.test.ts`)

Nichts davon → UI/Store/Tooling: nachfragen statt raten.

## 3. Routing ändern

- Betroffen: `routeAll.ts` (produktiv) — `orthogonalRouting.ts` ist Legacy.
- Betroffene Invariante I1–I10 benennen. Neue Größen nur in
  `lib/routing/tokens.ts` (nie inline). Kollisionen nur über
  `lib/routing/rules/collision.ts`. Deterministisch: kein `Math.random`,
  keine ungeordnete Iteration.
- Gates (alle grün): `npm run routing:audit` (I1–I7 = 0, Fallback = 0) ·
  `npm run perf:edge-routing` (Render-Pfad Median ≤ 16 ms; Live-Pfad
  Ratchet ≤ 300 ms — `LIVE_PATH_RATCHET_MS` nur begründet per ADR ändern;
  sub-quadratisches Skalierungs-Gate 3×/1× < 4,5 für `validateFinalRouting`,
  `measureRoutingQuality` und `nudgeOrthogonalPaths`) ·
  `npm run test:regression` (byte-exakte SVGs; Abweichung ⇒ begründen +
  Recapture im PR).
- Routing schreibt nie `crossSection`, `fuseSize`, `edgeDomain`, `length`.

## 4. Elektro ändern

- **Eine** Stromquelle: `getCableCurrents` (`lib/electricalGraph/currentFlow.ts`,
  DC **und** AC) — nie einen zweiten Strompfad bauen. Die alten Heuristiken
  `calculateEdgeCurrent`/`acCurrentA` sind ersetzt (`vde-consistency` verbietet
  sie in `CableEdge`). `I_B ≤ I_n ≤ I_z` per Konstruktion (ein `DERATE_FACTOR`
  für Sizing + Sicherung).
- Längen nur über `PX_PER_METER`. Domänen nur über `getEdgeDomain` /
  `getHandleDomain`. Anzeige folgt der Rechnung, nie umgekehrt.
- Gates: `npx vitest run lib/` (inkl. `vde-properties` G1–G7,
  `vde-consistency`) · Golden Plans neu rechnen
  (`npm run goldenmaster:capture` → `npm run test:goldenmaster`), jede
  Abweichung begründen.
- Warnung nie „wegoptimieren“ — Datenlage klären. Keine VDE-/Normaussage
  erfinden; unbewiesen ⇒ `UNVERIFIED` (Kommentar) / `UNKNOWN` (Doku).

## 5. Niemals tun

- VDE-Regeln, Grenzwerte oder Normabschnitte erfinden.
- Elektrische Semantik ändern, um ein visuelles Problem zu lösen.
- Abstands-Zahlen im Routing hardcoden (→ `lib/routing/tokens.ts`).
- Unbekannte elektrische Daten als „gültig“ behandeln; Sicherheitsurteile raten.
- Validierung umgehen oder „nur für den Test“ deaktivieren.
- Still auf einen Default zurückfallen (Regel M).
- Fehlgeschlagene Tests löschen/`skip`en, um CI grün zu bekommen.
- `edge.data.geometry` lesen/schreiben (Architekturtest verbietet es).
- Golden-Fixtures „reparieren“ ohne dokumentierten Grund (→ ELE-003).
- Den Legacy-Router (`orthogonalRouting.ts`) tunen, als würde er gerendert.

## 6. DO NOT TOUCH (nur mit Tests + expliziter Review)

- **Sicherheitskritisch:** `lib/electrical.ts` (Sicherungsgrenzen), `lib/vde-standards.ts`, `lib/shortCircuit.ts`, `lib/acProtection.ts`
- **Routing-Garantien:** `lib/routing/invariants.ts` (I1–I7), `lib/routing/rules/collision.ts`
- **`lib/routing/tokens.ts`** — ändert alle Referenz-SVGs.
- **Eingefrorene Wahrheit:** `scripts/goldenmaster/snapshots/*`, `knownPlans/*`, `scripts/regression/__snapshots__/*`
- **Echte Nutzerdaten:** `store/slices/persistence.ts`, `lib/nodeSchema.ts`

## 7. Befehle

- **Node.js 22+ erforderlich** (Version aus `.nvmrc`, geprüft durch
  `node scripts/check-node-version.mjs`).
- `npm run dev` · `npm run build` · `npm test` · `npm run typecheck` ·
  `npm run typecheck:tests` · `npm run lint` · `npm run format:check`
- Datenschutz-Gate (CI-Parität): `PRIVACY_NOTICE_GATE=block npm run ci:verify-privacy-notice`
- LLMs-Sync-Gate (CI-Parität): `npm run seo:llms:check` (schreibfreier Abgleich aller 7 `public/llms*.txt`-Pakete: `llms.txt`, `llms-full.txt` und 5 Themenpakete; Teil von `npm run check` und `quality.yml`) · bei Drift neu erzeugen mit `npm run seo:llms`
- Pin-Sync-Gate (CI-Parität): Python-Venv exakt wie in CI anlegen (`python3 -m venv .venv-pins && .venv-pins/bin/pip install --require-hashes --no-deps -r scripts/design/requirements-pins.txt`), dann `PATH="$PWD/.venv-pins/bin:$PATH" npm run design:pins:check` (bei Drift: `npm run design:pins`); bei Änderungen an Pin-Pipeline oder Pin-Design zusätzlich `python3 -m unittest scripts/design/test_buildPinImages.py`
- Workflow-/Shell-Lint (CI-Parität): `actionlint .github/workflows/*.yml` · `shellcheck scripts/git-hooks/pre-commit scripts/git-hooks/pre-push scripts/maintenance/cleanup-merged-branches.sh`
- Workflow-/Merge-Queue- & Doku-Gate (CI-Parität): `npx vitest run scripts/ci/workflows.test.ts scripts/ci/docsIntegrity.test.ts scripts/maintenance/syncMainRuleset.test.ts`
- Ruleset-/Merge-Queue-Drift-Check (lokal, Repo-Admin/`gh`): `npm run maintenance:sync-main-ruleset -- --dry-run` (Anwenden: `--execute`)
- E2E: einmalig `npm run e2e:install`, dann `npm run e2e` (einzelner CI-Shard lokal: `npx playwright test --grep-invert "hält die Baseline" --shard=1/4`)
- Pixel-Gate (CI-Parität): `npx playwright test --grep "hält die Baseline"` (nach Layout-Änderungen an Routen in `tests/e2e/visual.spec.ts` Linux-Snapshots über `.github/workflows/baselines.yml` aktualisieren)
- **Git-Hooks** (`core.hooksPath = scripts/git-hooks`, eingerichtet durch
  `postinstall` bzw. manuell via `node scripts/git-hooks/install-hooks.mjs`):
  - `pre-commit`: prüft Node.js 22+, Prettier + ESLint auf gestagten Dateien
    und `npm run typecheck` bei gestagten TS-Dateien.
  - `pre-push`: erzwingt Node.js 22+ (Fail-Fast) und startet `npm run check`,
    `npm run routing:audit` sowie `npm run perf:edge-routing` (inkl.
    sub-quadratischem Skalierungs-Gate 3×/1× < 4,5).
- **Pflicht-Checks vor jedem Commit/PR:** `npm run check` grün (`lint`, `format:check`, `npm run typecheck`, `npm run typecheck:tests`, Unit-Tests via `npm run test:coverage` bzw. `npm test`, `npm run seo:llms:check` für alle 7 `public/llms*.txt`-Pakete) sowie `npm run design:pins:check` (plus `python3 -m unittest scripts/design/test_buildPinImages.py` bei Änderungen an Pin-Pipeline oder Pin-Design). CI-Reihenfolge: [`docs/CI.md`](docs/CI.md).

## 8. Harte Regeln

- **Deutscher Klartext-Vertrag im UI:** Niemals interne Fehlercodes, Rule-IDs, Formelvariablen oder rohe Enum-Strings (z. B. `TOPO-007`, `DERATE_FACTOR`, `I1=0`, `Q_total`, rohe Enum-Bezeichner) in sichtbaren Nutzertexten ausgeben. Alle sichtbaren UI-Texte müssen klares, verständliches Deutsch sein.
- **1:1 CI-Workflow-Spiegelung:** Jede Änderung in `.github/workflows/*.yml` muss 1:1 nach `docs/ci/workflows/*.yml` gespiegelt werden (erzwungen durch `scripts/ci/workflows.test.ts`).
- **Barrierefreiheit auf Canvas-Nodes:** Keine manuellen `role=`- oder `aria-label=`-Attribute in `components/nodes/*.tsx` setzen (erzwungen durch `components/nodes/bauteilGruppe.dom.test.tsx`); stattdessen native `<label>`-Elemente und semantische HTML-Steuerelemente verwenden.
- **Marken- & Domain-Konsistenz:** Immer `12v-planer.de` verwenden — niemals `elektroplaner-camper.de`.
- Responsive 375 / 768 / 1440 px. Touch = Maus (Drag-Handle, Long-Press,
  Tap-to-Connect). Inspector: Slide-over < 1280 px, Docking ≥ 1280 px
  (288 px, ab 1536 px 320 px).
- Keine neuen Features ohne Freigabe. Offen und weiterhin freigabepflichtig:
  PWA, Multi-Plan. (Projektdatei-Export/Import und die Energiebilanz PWR-001
  sind bereits ausgeliefert — die alte Verbotsliste war hier veraltet.)
- Ein PR/Commit pro Aufgabe; jeder Bugfix mit Regressionstest. Nach Merge
  Aufgabe hier abhaken bzw. streichen — Erledigtes gehört ins Git-Log, nicht
  in diese Datei. Diese Datei ≤ ~2.000 Tokens halten.

## 9. Offene Arbeit

- [ ] **R-1** Dependabot-Triage (laufend): Majors einzeln prüfen, nie blind mergen.
- [ ] **R-3 (Rest)** Gemergte Branches löschen — das Skript verifiziert den
      Merge-Zustand bei jedem Lauf neu gegen `origin/<Default-Branch>`
      (`./scripts/maintenance/cleanup-merged-branches.sh --execute`);
      `main` ist bereits Default-Branch.
- [ ] **M11-5 (Rest)** Bundle-Budget (ADR); React Compiler evaluieren (ADR).
      Lighthouse ≥ 90 ist erfüllt: Budgets auf allen drei Routen ≥ 90,
      gemessen Perf 98/99/99 (`npm run perf:lighthouse`).
- [ ] **M11-6** Fonts (Inter, IBM Plex Mono) subsetten (latin), kritische
      Schnitte preloaden; LCP vorher/nachher im PR.
- [ ] **M11-9** Stress-Budget: 100 Bauteile / 300 Kanten — Pan/Drag/Auto-Wire
      ≤ 16 ms/Frame (Benchmark-ADR).
- [ ] **M11-10** Fehler-Monitoring-ADR: ErrorBoundary → Reporting
      privacy-konform evaluieren oder begründet ablehnen.

Aufgaben, die GitHub-Admin-/`workflows:write`-Rechte brauchen (A-3, S- und
P-Track): [`agent.md`](agent.md).

## 10. Kontext

- ADRs: Index im [`README.md`](README.md#architektur-entscheidungen-adrs),
  Volltexte in `docs/adr/`. **ADR 0026 wurde nie vergeben** (keine Datei,
  kein Verweis); ADR 0021 ist vorgeschlagen/offen.
- Historie: Git-Log. Altdaten/Audits in `docs/` sind Archiv, keine Vorgabe.
