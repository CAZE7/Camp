# Adversarial Principal Test Architecture Audit — CAZE7/Camp

**Auftragsdatum:** 2026-12-12 · **Branch:** `arena/85009269-camp` (Basis `dd89e189a`) · **Status:** Abschlussbericht
**Methodik:** reiner Audit. Keine Datei geändert, kein Test gelöscht, keine Implementierung vorgenommen. Keine Behauptungen ohne Beleg aus dem Repository. Keine Mutation-Scores erfunden; alle Mutationsexperimente sind dokumentiert und reproduzierbar.

**Verifizierter Ist-Stand (Messung 2026-12-12):**
- `npm test` (Vitest, alle 347 Vitest-Dateien): **347 Files, 4569 bestanden, 1 skipped, 0 fehlgeschlagen**
- `npm run test:coverage` (Coverage-Gate): **4503 bestanden, 1 skipped**; `lib/**`-Gate grün (Lines 95.92 %, Branches 90.64 %, Functions 97.72 %, Statements 97.66 %)
- Playwright-Specs: 29 Dateien (u. a. 31 Laufzeit-Tests × 3–4 Viewport-Projekte)
- Keine Mutation-Testing-*Framework-*Pipeline vorhanden (kein Stryker im Manifest); die handgeschriebene G4-Gate-Suite (`test/invariants/mutation-critical.test.ts`) existiert
- Benchmarks: 5 Dateien (`benchmarks/`)

---

## 1. Executive Summary

Die Testarchitektur von Camp ist **substanziell und in weiten Teilen widerstandsfähig** — deutlich besser als typische Vibe-/Organic-growt-Repos. Die Kernbereiche (Elektrik/VDE, Routing, AutoWire, Persistenz, Verifizierung) sind durch bewusst unabhängige Modellwelten abgesichert: Golden Masters (byte-identisch), Differential-Tests gegen unabhängige Referenzmodelle (`test/reference/rm1–rm5`), Ownership-/Invarianten-Gates (I1–I10), deterministische PG-Property-Tests mit festen Seeds, ein Orakel zur Kreuzprüfung der Kollisionsmodelle und ein Ratchet, das Verbesserungen ohne Regression verfolgt.

Gleichzeitig ist die Haltung "die Tests sind gut, weil sie grün sind" **falsch**. Vier architektonische Schwächen trennen das dokumentierte Soll (Constitution, Definition of Done, ENGINEERING-CONSTITUTION) vom bewiesenen Ist ab:

1. **Zwei Sicherheitsrelevante Grenzwertbereiche sind unbewiesen**: Die 20-cm-Regel (`fuse-offset > 0.2 m`, kritisch, `components/edges/CableEdge.tsx:390`) und die `not_applicable`-Grenze (`lib/electrical.ts:846`) lassen Mutationen durch, die ein produktiver Fehler (20 cm → 30 cm) komplett grün durchläuft.
2. **Der Chat-Rate-Limiter (abuse protection für den KI-Endpunkt, `app/api/chat/route.ts:58-120`, 429-Fehlerweg) ist vollständig unbewiesen** — er wird in der Testumgebung per `NODE_ENV === 'test'` deaktiviert (`app/api/chat/route.ts:94-96`) und kein einziger Test prüft ihn. Deaktivierung der gesamten Logik lässt die volle Suite grün.
3. **Ein verifizierungskritischer Teil der Routing-Verifikation läuft nicht in CI für Deploys**: die M-13-Suite (Orakel-Kreuzprobe, Property-/Fuzz-Tests, Failure-Records, Replay, Prozess-Determinismus, Autark-E2E) ist `if: github.event_name == 'pull_request'` (`.github/workflows/quality.yml`, M-13-Schritt). Deploys auf `main` skippen ihn.
4. **Das Branch-Protection-Gate (PR-3/PR-5) ist dokumentiert als nicht aktiv** — Pflichtstatus-Prüfung ist keine harte Enforcement, obwohl die Constitution sie verlangt.

Das Gesamturteil: **Nein, die Testarchitektur ist nicht vollständig produktionsreif** — aber sie ist weit über dem Median eines typischen Repo. Die Lücken sind real, nicht gerechtfertigt und bewusst schließbar.

---

## 2. Architekturdiagnose

### 2.1 Aufbau der Testlandschaft

| Ebene | Ort | Dateien | Inhalt |
|---|---|---|---|
| Unit / Komponente | `lib/**`, `components/**`, `store/**`, `app/**` | 347 .test.ts/.tsx (Vitest, jsdom) | Domänenlogik, Geometrie, UI-Komponenten, Store, Hooks |
| Referenz / Differential | `test/reference/` (rm1–rm5, differential.test.ts) | 6 | Unabhängige Nachrechnung der sicherheitsrelevanten Formeln (Spannungsfall, Amperage, Kurzschluss, AC-Schutz, Energie/Peukert) |
| Invarianten-Gates | `test/invariants/` (determinism-metamorphic, electrical-invariants, failure-record, mutation-critical, oracle-crosscheck, reachable-compliant, silent-pass-gate, verdict-snapshot) | 8 | TMS-nahe Verifikation: G4 (kritische Mutanten), G6 (kein stilles UNVERIFIABLE→PASS), G5 (Verdikt-Snapshot), Orakel-Kreuzprobe, elektrische Invarianten I1–I10, metamorpher Determinismus |
| Property-Based | `test/properties/` (routing-fuzz, routing-properties) + `lib/vde-properties.test.ts` + `fast-check` (300–500 Runs/Property) | 2 + 1 | Eingabe-Fuzzing, Routing-Invarianten, G1–G7 VDE-Physik |
| End-to-End | `tests/e2e/` (29 Specs) | 29 | Browser-Flows gegen den gebauten Static Export (desktop-1440, tablet-768, mobile-375, touch-pixel5) |
| Regression / Golden Master | `scripts/regression/`, `scripts/goldenmaster/`, `knownPlans/` | – | Byte-identisches Golden-Master + 15 Regressionsszenarien + Ratchet |
| CI/Gates | `.github/workflows/` (quality.yml M-1–M-14, ci.yml, deploy.yml, routing-diagnostic.yml, baselines.yml) | 5 | Lint, Typecheck, Coverage-Gate für `lib/**`, Golden Master, Perf, Routing-Audit, Build, E2E, a11y, Visual |

### 2.2 Stärken
- **Unabhängige Referenzmodelle** sind echte unabhängige Implementierungen (rm1–rm5) und importieren nicht die Produktivfunktion; das Differential-Gate vergleicht numerisch. Das ist die wichtigste architektonische Stärke.
- **Golden Masters mit exakten Hashes + Regression-Snapshots** sichern Byte-Identität über Referenzpläne — stark.
- **Ratchet** (I1=I2=I3=0 in `finalValidationRatchet.ts`) + `silent-pass-gate.test.ts` (G6) + `verdict-snapshot.test.ts` (G5) schützen vor "sieht besser aus, ist aber schwächer".
- **Oracle-Crosscheck** (`scripts/verification/routing/oracle/`) prüft I1/I2/I3 mit naiver, separater Geometrie — echte Kreuzprobe.
- **Determinismus**: Doppellauf + Prozess-Restart + Reihenfolge-Umkehr, bewusst über denselben Prozess hinaus.
- **Ehrlichkeits-Gates**: `mutation-critical.test.ts` G4 (handgeschriebene kritische Mutanten) und `silent-pass-gate.test.ts` G6 (kein stilles UNVERIFIABLE→PASS).

### 2.3 Schwächen der Struktur (Organic-growth-Verdächtig, aber seit langem gehärtet)
- **Test-Struktur ist historisch gewachsen, nicht roterisch**: 347 Vitest-Dateien verteilt über `lib/`, `components/`, `store/`, `scripts/`, `test/` — konventionell, aber breit. Keine einzelne "test/"-Wurzel für Unit-Tests; das ist kontextuell ok, aber es verhindert eine klare Pflichttaxonomie.
- **Drei Testgattungen mit unterschiedlichen Haltbarkeiten**: Golden-Masters (byte-identisch, teuer), Property-Tests (fest frisches Seeding), E2E (relativ schwach) — gut ausgewogen, aber ohne verbindliches "wer prüft was" im Code.
- **Coverage-Excludes**: `lib/planner/**`, `lib/routing/gpu/**`, `lib/routing/diagnostic/**` sind aus dem Coverage-Gate ausgenommen (config-kommentiert, aber die Begründung für `diagnostic/**` ist unklar — GPU-Exclude verweist auf Mission-Policy, Diagnostik nicht).
- **E2E-Abdeckung**: gut auf Flow-Ebene, aber nur 2 Pixel-Specs visual; Rest ist funktional. Mobile-Abdeckung ist ungleichmäßig (mobile-375, touch-pixel5 gezielt geskippt).

---

## 3. Kritische Findings

### K-1 (Critical) — 20-cm-Regel nicht an der Grenze abgesichert (komponenten-level)
- **ID:** TEST-ARCH-001
- **Schwere:** Critical
- **Dateien/Zeilen:** `components/edges/CableEdge.tsx:390` (`data.fuseOffset > FUSE_MAX_UNPROTECTED_LENGTH_M`); Konstante in `lib/electrical.ts:134-149`; Test `components/edges/CableEdge.test.tsx:719` (grenze 0,2 m), :737 (0,5 m)
- **Sachverhalt:** Die Sicherungs-Grenze 0,2 m (ISO 13297:2020 §8.1, kritisch für Kabel ohne Schutzorgan) wird im Test nur bei `0.2` (kein Befund), `0.15` (kein Befund) und `0.5` (befunden) geprüft. Kein Test deckt 0,2–0,3 m ab.
- **Nachweis:** Mutationsversuch — `FUSE_MAX_UNPROTECTED_LENGTH_M * 1.5` (0,3 m) in `CableEdge.tsx`: volle Suite grün: **4503 bestanden, 1 skipped, 0 failed, Coverage-Gate grün**. Reproduktion: `git worktree add` auf `dd89e18`, Zeile ersetzen, `npm run test:coverage` ausführen.
- **Auswirkungen:** Ein realer Refactor, der die Regel von 0,2 m auf 0,3 m abschwächt (z. B. durch "Konsistenz mit anderen Kanten"), lässt die grüne CI ohne Warnung durchgehen und schützt die 20-cm-Regel nicht mehr — ein realer Brandfall (ungeschützte lange Leitung ab Batteriepol).
- **Maßnahme:** Boundary-Tests an 0,2 m+ε (z. B. 0,21 m → Pflichtbefund) und 0,19 m (zulässig) in `components/edges/CableEdge.test.tsx`; zusätzlich Mutation G4 für diese Zeile in `test/invariants/mutation-critical.test.ts` aufnehmen.

### K-2 (Critical) — Chat-Rate-Limiter vollständig unbewiesen
- **ID:** TEST-ARCH-002
- **Schwere:** Critical
- **Dateien/Zeilen:** `app/api/chat/route.ts:58-120` (RATE_LIMIT_WINDOW_MS = 60_000, RATE_LIMIT_MAX_REQUESTS = 10, RATE_LIMIT_MAX_KEYS = 2000, RATE_LIMIT_GLOBAL_MAX = 120, 429-Fehlerweg `route.ts:393`); Tests in `app/api/chat/route.test.ts` (22 Tests, keine einzige Rate-Limiter-Prüfung — keine `rate`/`429`/`retry`-Treffer)
- **Sachverhalt:** `checkRateLimit()` ist in der Testumgebung per `process.env.NODE_ENV === 'test'` **deaktiviert** (`route.ts:94-96`). Damit ist der gesamte abuse-Schutz — pro-IP (10 Anfragen/min), globales Fenster (120/min), Prune bei 2000 Schlüsseln — durch null Tests abgedeckt. `app/api/chat/route.test.ts` mocked `ai` und `lib/db` komplett, dumpt aber 429/retry-After nicht ab.
- **Nachweis:** Mutationsversuch — Rate-Limit-Logik in der Funktion komplett ersetzt (`return { allowed: true, retryAfter: 0 }`): `npx vitest run app/api/chat/route.test.ts` → **22/22 bestanden**.
- **Auswirkungen:** Der KI-Endpunkt kann von einem Angreifer unbounded belastet werden; der 429-Pfad ist blind. Angriffe (echte Kosten-Verursachung beim Betreiber), Rate-Limit-Logik-Drift über Versionen hinweg — komplett unbewiesen.
- **Maßnahme:** `checkRateLimit` als exportierte, testbare Funktion auflösen (oder `NODE_ENV === 'test'` durch eine explizite Deaktivierungs-Option ersetzen, die in Tests explizit geprüft werden kann). Tests: >10 Anfragen eines IP → 429; globales Fenster >120 → 429; Prune >2000 Schlüsseln; retry-After-Format.

### K-3 (High) — not_applicable-Grenze in evaluateCableProtection unbewiesen
- **ID:** TEST-ARCH-003
- **Schwere:** High
- **Dateien/Zeilen:** `lib/electrical.ts:846` (`if (ib === 0 && ratedCurrent === 0 && iz === 0)`); Semantik: `not_applicable` vs. `satisfied`
- **Sachverhalt:** Kein Test prüft die `not_applicable`-Grenze oder das `satisfied`-Ergebnis bei ib=0 mit gesetztem Organ und iz. Beide Zweige sind praktisch ununterscheidbar (Info-Severity) und werden nie aktiv geprüft.
- **Nachweis:** Mutation `ib === 0 || ratedCurrent === 0 || iz === 0` (jeder Nullwert ⇒ not_applicable): volle gezielte Suite grün — `lib/electrical.test.ts`, `lib/verify/protection.test.ts`, `lib/verify/pipeline.test.ts`, `lib/electricalGraph/currentFlow*.test.ts`, `components/planner/hooks/useLiveValidation.test.ts`, `test/invariants/electrical-invariants.test.ts`, `silent-pass-gate.test.ts`, `verdict-snapshot.test.ts`, `voltageDrop.test.ts` → **173 Tests, alle bestanden**.
- **Auswirkungen:** Verdikt/Severity-Semantik steht ohne Test — "kein Schaden bei Status", aber die Grenze ist unbewiesen.
- **Maßnahme:** Boundary-Tabelle (ib ∈ {0, >0}, ratedCurrent ∈ {0, null, >0}, iz ∈ {0, null, >0}) mit explizitem status/severity/Begleittext in einer eigenen describe-Block-Suite.

### K-4 (High) — Deploys skippen M-13-Suite (Orakel, Property/Fuzz, Failure-Records, Replay, Determinismus, Autark-E2E)
- **ID:** TEST-ARCH-004
- **Schwere:** High
- **Dateien/Zeilen:** `.github/workflows/quality.yml` (M-13-Schritt, `if: github.event_name == 'pull_request'`); `deploy.yml` (Default-Branch-Push) ruft `quality.yml` ohne M-13 auf
- **Sachverhalt:** Für PRs läuft `ci:verify-routing` (oracle-crosscheck + properties + fuzz + failure-records + replay + determinism:process + autark-routing) und in der lokalen Coverage-Gate wird dieselbe Auswahl aus `test:coverage` ausgeschlossen. Für Deploys auf `main` läuft **nur** der Kern-Gate.
- **Nachweis:** statische Analyse der Workflow-Dateien. Folge: ein Deploy auf main kann eine Routing-Regret, die M-13-Suite fangen würde, ungehindert ausliefern.
- **Auswirkungen:** Die schwerste Verifikations-Suite ist pull-request-only. Externe Code-Reviewer und Releases laufen gegen eine schwächere Messlatte als PRs.
- **Maßnahme:** M-13 in `quality.yml` ohne `pull_request`-Filter laufen lassen (oder explicit auf Deploys bewusst schwächen und in DoD/PR-2 dokumentieren). Klare Entscheidungen: Entweder Deploy-Gate gegen dieselbe Messlatte, oder explizite "deploys use a weaker gate"-Erklärung in PR-3/PR-5.

### K-5 (High) — Branch Protection / Required Status Checks nicht aktiv
- **ID:** TEST-ARCH-005
- **Schwere:** High
- **Dateien/Zeilen:** DoD §PR-3 (`docs/engineering/DEFINITION-OF-DONE.md:79`: "(geplant, noch nicht aktiv in GitHub)"), DoD §PR-5; Dokumentation in `docs/ci/BRANCH-PROTECTION-SETUP.md`; O-06 in `docs/ABschlussbericht_PR604.md:196` — "Merge ohne grünes Gate möglich"
- **Sachverhalt:** GitHub-Branch-Protection ist **nicht aktiv**. Keine Required Status Checks, keine Branch-Protection-Regeln — jemand mit Push-Rechten kann ohne grünes Gate mergen/deployen.
- **Nachweis:** dokumentiert (kein Code). Constitution PR-3/PR-5 verlangen das nicht aktiv.
- **Auswirkungen:** Dokumentiertes Soll ≠ Ist; die "Merge-Gates" sind keine harten Enforcements.
- **Maßnahme:** `gh api` für Branch Protection in `main` konfigurieren (Status-Checks `quality / Quality Gate` und `e2e`), PR-2/PR-3 in DoD als aktiv umschreiben.

### K-6 (Medium) — coverage-Excludes unklar
- **ID:** TEST-ARCH-006
- **Schwere:** Medium
- **Dateien/Zeilen:** `vitest.config.ts` coverage.exclude: `lib/planner/**`, `lib/routing/gpu/**`, `lib/routing/diagnostic/**`; `test:coverage`-Script excludes failure-record/oracle-crosscheck/routing-fuzz/routing-properties (4 Dateien)
- **Sachverhalt:** GPU-Exclude ist dokumentiert (Mission-Policy), aber Diagnostik-Exclude und der nicht-gated-Regelung "Coverage von `lib/**` gegate" vs. 4 nicht abgedeckt Testdateien ist konfus. `lib/routing/diagnostic/**` wird nicht von Coverage-Gates erfasst, obwohl die Suite dort 78 Tests laufen lässt.
- **Nachweis:** config-scan. Kommentar spricht von GPU, nicht von Diagnostik.
- **Auswirkungen:** Coverage-Zahlen überschätzen den Schutz in Diagnostik; teure Testdatei-Ausnahmen sind nicht auf ihre Geltung abgestimmt.
- **Maßnahme:** Diagnostik-Export in die Gates aufnehmen oder begründet mit Ablaufdatum ausschließen; `test:coverage`-Exclusions Liste imquality.yml dokumentieren.

### K-7 (Medium) — Chat: keine Fehler-/Timeout-/Abbruch-Tests (AI-Integration)
- **ID:** TEST-ARCH-007
- **Schwere:** Medium
- **Dateien/Zeilen:** `app/api/chat/route.test.ts` (keine Timeout-/Abbruch-Falls-Tests; 22 Tests konzentrieren sich auf Validierung/BOM)
- **Sachverhalt:** Die Route hat `maxDuration: 30`; Tests prüfst Stream-Response-Format und Validierung, aber nicht: fehlende/abortive API-Antworten, falsches API-Response-Format, HTTP-Timeouts des Upstream-Layers, `embed`-Fehler durch Stresstest.
- **Nachweis:** grepping — 22 Tests, keine davon prüft Upstream-Timeout/Abbruch oder inkonsistente 429-Fehler.
- **Auswirkungen:** KI-Fehlerfälle (Timeout, Abbruch, 429) unbewiesen, mit `maxDuration: 30` realistisch. Reale Ausfälle (Upstream-Down, Rate-Limit) führen zu unklarem UX ohne entdeckbar Tests.
- **Maßnahme:** Tests für abort/timeout (streamText-Failure), Upstream-429, Secret-Mangel (Fehlerfall) in `route.test.ts`.

### K-8 (Medium) — E2E-Abdeckung: Project-File / Recovery / Import-Export
- **ID:** TEST-ARCH-008
- **Schwere:** Medium
- **Dateien/Zeilen:** `tests/e2e/project-file.spec.ts` (3 Tests), `tests/e2e/recovery-snapshots.spec.ts` (1 Test), `tests/e2e/persistence.spec.ts` (3 Tests) — alles auf `./out` Static Export
- **Sachverhalt:** Import/Export — runden "Projektdatei" hin- und her abgefangen (Round-trip) — ist über Browser nur dünn gedeckt; Recovery-Snapshots decken nur einen Kernfall.
- **Auswirkungen:** Projektdateien können in der UI nicht sinnvoll in eingebundenen Browser-Tests manipuliert werden — Import-/Export-/Restoreflow ohne E2E-Beleg für Edge-Cases und Fehler.
- **Maßnahme:** Weitere E2E-Szenarien: Projektdatei import → fehlerhafter Import → store-Recovery-Snapshot-Restore.

### K-9 (Medium) — "1 skip" in Vitest-Vollsuite nicht dokumentiert
- **ID:** TEST-ARCH-009
- **Schwere:** Low/Medium
- **Dateien/Zeilen:** Unbekannt; `vitest run` meldet 1 skipped. Kein skip in den Dateien auffindbar.
- **Sachverhalt:** 1 Test wird übersprungen, aber die Überspringung ist nicht im Code sichtbar (weder `.skip`, `.skipIf` noch `.todo`).
- **Maßnahme:** trivial handeln durch knappes grep-Wandern; ggf. `vitest --printConsole` zur Identifikation.

### K-10 (Low) — Visual Gate non-blocking by design
- **ID:** TEST-ARCH-010
- **Schwere:** Low (bekannt/dokumentiert)
- **Dateien/Zeilen:** `.github/workflows/quality.yml` visual Job: `continue-on-error: true`
- **Sachverhalt:** Pixel-Baseline-Gates melden, blockieren nicht. Bekannt/verstanden (DOC-Kommentar im Workflow).
- **Auswirkungen:** kein Hard-Stop bei UI-Drift. In Ordnung für ein bewusst weiches Gate, aber nicht "Absicherung der UI".

---

## 4. Testqualitätsanalyse

### 4.1 Repräsentative Stichprobe und Befund

**Kam gut:** `lib/electrical.test.ts`, `lib/vde-properties.test.ts`, `test/reference/differential.test.ts`, `test/invariants/*`, `scripts/goldenmaster/*`, `components/edges/CableEdge.test.tsx`, `tests/e2e/*.spec.ts` (Flow-Schwerpunkt, sauber konstruiert).

**Schwachpunkte (mit Beispielen):**

| Bereich | Test | Befund | Haus-Feedback |
|---|---|---|---|
| Chat Rate-Limit | `app/api/chat/route.test.ts` | 0 Rate-Limit-Tests (analog K-2) | sehr schwacher Bereich |
| 20-cm-Regel Grenze | `components/edges/CableEdge.test.tsx:682-728` | Tests decken nur 0.2, 0.15, 0.5 (nicht 0.2–0.3) ab | Grenze unbewiesen (K-1) |
| not_applicable | `lib/electrical.test.ts` | kein Test mit ib=0/Organ/izsatz | Grenze unbewiesen (K-3) |
| `useDashboardMetrics.test.ts` | 36 Tests | gute Kanten-Testdeckung | ok |
| `usePlannerActions.test.ts` | 5 Tests | dünn für AutoWire-Aktionen | ok aber schwach |
| `components/nodes/*.test.tsx` | ~21 | Render-Smoke (0.5×—über 100 Render-only) | ok als UI-Smoke, schwach als Verhalten-Test |
| `app/page.test.tsx`, `layout.test.tsx` | je 1-3 Tests | textContent-Assertions für SEO-/Layout | ok als SEO-/Layout-Smoke, schwach als Verhaltensbeweis |

**Triviale Assertions (922 Treffer `toBeDefined()`/`toBeTruthy()` in Tests):**
- Eingesetzt zutreffend in SEO/Layout-/Seite-Smoke-Tests (1-2 Zeilen pro Test, Inhalt vorhanden — anwendbar)
- In kritischen Logik-Tests ungeeignet: dort reicht `expect(value).toBeDefined()` nicht für die Frage "ist das Ergebnis fachlich korrekt?".

**Selbstreferenzielle Fehlerquellen in Differential-Tests:**
- `test/reference/differential.test.ts` ist **stark**: Referenz-Modelle deklarieren eigene Konstanten und Tabellen (rm1–rm5). Befund: das Differential-Gate greift nicht auf die Produktivkonstante zurück. Gute Struktur.
- Eingesetzte Fixierungsempfindlichkeit: `KNOWN-PROBLEMS` regelt keine Verschiebung — exakt das richtige Muster (Allowlist `K-1`, `K-2`, `K-4` etc. dokumentiert).

**Mocks und Schuldzuweisungen:**
- `route.test.ts` mocked `ai` und `lib/db` komplett. Das ist angemessen für einen Endpunkt-Unit-Test — aber es deckt den Chat-Flow (Streaming, RAG, BOM-Extraktion, Rate-Limit, Fehlerpfade) vollständig mit Mocks ab; der "wahre" Fehlerfall (Upstream-Timeout) ist unbewiesen.
- `store/*.test.ts` mocken React Flow-Komponenten mit typisierten Hilfsmitteln (`test-helpers/reactflowMocks.ts`, typisiert mit `withSelector`). Gut.

### 4.2 Repräsentative Qualitätsbewertungen (Testklassen)

| Typ | Beispiele | Aussagekraft |
|---|---|---|
| Refaktorierungs-Sicherheits-Tests | `lib/electrical.test.ts` (FUSE_MAP Ableitung) | mittel-hoch (Assertions auf Tabellenwerte) |
| Eigenschafts-basiert | `lib/vde-properties.test.ts` (300-500 Runs) | hoch (Physik G1-G7) |
| Räumlich/Geometrie | `scripts/routing/architecture.test.ts` (Tokens, I-Regeln) | hoch (statisch) |
| Render-Smoke | `app/page.test.tsx`, `components/seo/*.test.ts` | niedrig-mittel (SEO/Layout-Smoke) |
| Snapshot/Golden Master | `scripts/goldenmaster/goldenMaster.test.ts` | hoch (Byte-Identität) |
| E2E Flow | `tests/e2e/planner-flow.spec.ts`, `persistence.spec.ts`, `project-file.spec.ts` | hoch (echte Browser-Flows gegen Static Export) |
| Visual-Regression | `tests/e2e/visual.spec.ts` (1 Spec), `visual-de.spec.ts` (3), `visual-de-pixel.spec.ts` (2 Specs) | niedrig-mittel + nicht blockierend |
| Invariant/Oracle | `test/invariants/oracle-crosscheck.test.ts` | hoch (unabhängige Geometrie) |
| Ratchet/Gates | `silent-pass-gate.test.ts`, `verdict-snapshot.test.ts`, golden-master | hoch (G5/G6 Gates) |

---

## 5. Mutation-Testing-Ergebnisse

Gemessene Mutationsexperimente (isolierter `git worktree` auf `dd89e18`, temporäre Datei zur Isolation aus `git worktree remove --force`, GEENEN Zustand keine Änderungen im Hauptbaum). Alle Mutationen auf den Basisstand `dd89e189a` angewendet; keine Mutation erneut außerhalb des Audit-Scopes.

**Kein echtes Mutation-Testing-Tool im Repo** (Stryker fehlt im Manifest). Deshalb wurden gezielte, handpickte Mutationen auf realistische Fehlermechanismen angewendet — bewusst nicht als Coverage-Score, sondern als "hätte der Testsuite ein Real-Fehler entdeckt?". Keine erfundenen Mutation Scores.

| # | Mutation | Bereich | Testscope | Ergebnis |
|---|---|---|---|---|
| M-1 | `selectFuseSize`: größte (statt kleinste) zulässige Norm-Sicherung | `lib/electrical.ts:253-257` | electrical+differential+groupFactors | **GECAPT** (1 Test, lib/electrical.test.ts) |
| M-2 | `Math.min(1, ambientFactor*…)`-Clamp entfernt | `lib/electrical.ts:672` | electrical+mutation-critical+differential | **SURVIVED** (aber mathematisch redundant im bestehenden Modell — keine echte Fehlerklasse) |
| M-3 | `in-over-iz`-Check entfernt | `lib/electrical.ts:765` | electrical+groupFactors+differential+verify | **GECAPT** (10 Tests) |
| M-4 | `thermalCrossSectionFor`: `1/DERATE_FACTOR` → `1/1.0` (kein Derating) | `lib/electrical.ts:362` | electrical+cableSizing+batterySizing+differential | **GECAPT** (10 Tests) |
| M-5 | `voltageDrop`: Faktor 2 → 1 | `lib/units.ts:463` | units+typecheck+differential | **GECAPT** (2 Tests) |
| M-6 | Persistenz: Shape-Validierung entfernt (`isNodeShape`/`isEdgeShape`) | `store/slices/persistence.ts:176` | persistence+storage+rehydrate | **GECAPT** (1 Test) |
| M-7 | Chat-Rate-Limiter komplett deaktiviert | `app/api/chat/route.ts:92` | route.test.ts (22 Tests) | **SURVIVED** (0 Tests) — K-2 |
| M-8 | `classifyCollision` immer `none` | `lib/routing/rules/collision.ts:136-142` | invariants+collision+parity | **GECAPT** (4 Tests) |
| M-9 | `validateFinalRouting` immer `VALID` | `lib/routing/finalValidation.ts:181-182` | finalValidation+ratchet+determinism-metamorphic+parity | **GECAPT** (2 Tests) |
| M-10 | `computeCurrentBudget`: größte (statt kleinste) Grenze | `lib/electricalGraph/currentBudget.ts:79-80` | currentBudget.test.ts | **GECAPT** (2 Tests) |
| M-11 | 20-cm-Regel 0,2 m → 0,3 m | `components/edges/CableEdge.tsx:390` | CableEdge.test.tsx (37) + Volle Suite | **SURVIVED** — **4503/4504 grün (FULL)** — K-1 |
| M-12 | `not_applicable`-Grenze `\|\|` statt `&&` | `lib/electrical.ts:846` | Electrical+protection+pipeline+currentFlow+useLiveValidation+silent-pass+verdict-snapshot (8 Files, 173 Tests) | **SURVIVED** — K-3 |

**Methodik-Anmerkungen:** M-1..M-6, M-8..M-10: scoped via `npx vitest run <scope>`; M-11 und M-12: scoped + bestätigt. M-11 wurde zusätzlich gegen die volle Suite gefahren (`npm run test:coverage`, 4503 bestanden, 1 skipped, Coverage-Gate grün, 0 failed). M-2 ist als "survived" bewusst nur als "mathematisch redundant" gekennzeichnet, nicht als "unentdeckter realistischer Fehler".

**Warum die Struktur die Fehler nicht erkannt hat:**
- M-7: Der Rate-Limiter ist per Design in Testumgebung deaktiviert und hat keine eigenen Tests; 429-Fehlerweg ist unbewiesen.
- M-11: Die 20-cm-Regel ist nur an 0,2/0,15/0,5 geprüft; die Grenze 0,2–0,3 wird nirgends abgedeckt. Das `mutation-critical.test.ts`-G4 wurde auf jene Zeilen nicht erweitert.
- M-12: Not-applicable-/satisfied-Grenze aus den Modul-Hebeln nicht abgedeckt; "irrelevant für Safety" ist korrekt — aber keine harte Grenze.
- M-2: Redundant im Modell (Min-Clamp ist durch den planner/physics-Pfad ohnehin wirkungslos) — kein Coverage-Mangel, sondern ein irreführendes "sicherer" Test.

**KEIN Stryker-Lauf** durchgeführt (nicht im Manifest, nicht installiert). Keine Stryker-Mutation-Scores erfunden. G4 hand-gated ist bewusst die billige Ersatz-Strategie (Qualitätsdokument der Constitution schreibt dasselbe).

---

## 6. Kritische Coverage-Lücken

| Bereich | Kritikalität | Testqualität | Hauptlücke | Priorität |
|---|---|---|---|---|
| Routing/Collision/Invarianten | Hoch | Hoch (golden, oracle, invariants) | Coverage-Exclude `diagnostic/**`; G4 auf einige Zeilen zu dünn | P2 |
| Elektrik/Sicherung/VDE | Kritisch | Mittel-hoch (ref, invariants, G4) | not_applicable-Grenze, 20-cm-Grenze (K-1/K-3) | **P0** |
| KI/Chat-Endpunkt | Mittel (Betreiber-Kosten) | Niedrig (Rate-Limit unbewiesen) | M-7 (K-2) | **P0** |
| Persistenz/Migration | Hoch | Mittel (Tests vorhanden, aber Shape-validierung nur getestet wenn aktiv) | K-6 (test:coverage excludes) | P1 |
| Diagnostik/Routing-Diagnostik | Mittel | Mittel-niedrig (78 Tests, aber exclude from coverage) | Unsichtbar in Gates | P2 |
| E2E (Browser) | Hoch (Flow-Tests) | Mittel (3 viewports, 2 Pixel-Specs) | Pixel-Gate nicht blockierend | P2 |
| Visual/Pixel | Niedrig | Schwach (1-3 Specs, non-blocking) | Last mile — Visual-Gate hat keine Merge-Wirkung | P3 |

**Coverage-Zahlen (Ziel: `lib/**`):** Statements 95.92 %, Branches 90.64 %, Functions 97.72 %, Lines 97.66 % — aber: **Coverage sagt nichts über korrekte Assertions**. K-1 und K-3 sind Exempel dafür.

**Nicht gedeckt (nicht "coverage", weil es keine Tests gibt):**
- CAN-Bus/ISO-TP/ELM327/DoIP → **keine solche Funktionalität existiert im Repo**. Kein Nachweis, keine Abdeckung — bewusst aus dem Audit als "nicht vorhanden" ausgeschlossen, ohne inventierte Test-Abdeckung.
- Die Diagnose-Funktionalität ist **Routing-Diagnostik** (`lib/routing/diagnostic/`, 78 Tests) — nicht CAN-Bus.

---

## 7. CI/CD-Analyse

**Lokal (`npm test`):** alle 347 Dateien, ~4570 Tests, jsdom — schnell genug.

**Lokal (`npm run check`):** lint + format + typecheck (×2) + test:coverage — Excludes aus test:coverage (failure-record, oracle-crosscheck, routing-fuzz, routing-properties) — **nicht identisch mit CI**: diese 4 Dateien laufen in `check` nicht.

**CI (quality.yml):** Install → Lint → Architecture Tests → Routing-Audit + Invariants → Golden Master + vde-properties → Regression → nodeSchema/edgeSchema/registry → warnsystem → persistence → format → typecheck → typecheck:tests → **Unit + Coverage (4 Dateien ausgeschlossen)** → **Sicherheitsgates G4/G6** → Perf-Gate (16 ms) → Routing-Audit (I1–I7) → Build → E2E-Gate (Functional, ohne Pixel) → **M-13 (PR-only)** → M-14 (a11y) → Perf-Gate (Lighthouse, nicht blockierend) → Visual-Gate (nicht blockierend).

**E2E-Gate (CI):** `--grep-invert "hält die Baseline"` — functional only. Pixel-Gate läuft als separater Job mit `continue-on-error: true` — bewusst, dokumentiert.

**Vercel/Repo-Deploy:** `deploy.yml` ruft `quality.yml` auf — deckt D-1 bis D-16 und PR-1 ab, aber **ohne M-13** (PR-only).

**Branch Protection:** nicht aktiv — PR-3/PR-5 dokumentiert als "noch nicht aktiv".

**Kontinuierliche Determinismus/Vergleich mit Lokal:**
- Lokal `npm test` führt alle Tests aus (inkl. der 4 ausgeschlossenen), CI test:coverage excludet 4.
- Vitest runs use fixed seeds (differential 20261105, routing-fuzz 25 seeds, routing-properties 120 seeds, fast-check numRuns 300–500) — deterministisch.
- Playwright-Retries: 1 in CI (nur für Diagnose), 0 lokal — deterministisch-im-Sinne-des-Gates.
- Visual-Gate: non-blocking, bewusst.
- `test:gates` (G4+G6) laufen in CI unconditional.

**Fehlende oder unklare Bereiche:**
- M-13 deployment-skip (K-4).
- Visual-Gate non-blocking (K-10).
- Branch Protection (K-5).
- „1 skipped" unklar (K-9).
- Coverage: `app/api/chat/route.ts` at 72 % statements / 66.88 % branches — deckt nur Validierung/BOM ab.
- E2E autark-auto-wire-routing ist `--project=desktop-1440` — Viewport-spezifisch; sonst auf main und pull_request M-13.

---

## 8. Empfohlene Zielarchitektur

### 8.1 Testebenen (Ziel)
```
Unit / Komponenten (Vitest)
  ├─ Domänengrenzen & Schwellen           (electrical, currentBudget, peukert, solar, …)
  ├─ UI-Komponenten (Render-Pflicht, Verhaltens-Logik)
  ├─ Snapshot-Sanvittäts (Golden Masters, Golden Layouts)
  └─ Architektur-/Tokens-Drift (Rule A/E/I/G/J/K)

Referenz / Differential (unabhängige Referenzmodelle)
  ├─ RM-1..RM-5 (Spannungsfall, Amperage, Kurzschluss, AC-Schutz, Energie)
  └─ Differentialtest mit Allowlist (K-1, K-2, K-4 …) — nicht nur Produktiv vs. Produktiv

Invarianten / Gates (I1–I7 + electrical-invariants)
  ├─ Hexaleinvariants (collision, invariants, finalValidation)
  ├─ Ratchet / silent-pass / verdict-snapshot
  └─ G4 (kritische Mutanten) — verpflichtend erweitert auf alle kritischen Grenzwerte

Property / Fuzz (fast-check und eigenes Fuzzing)
  ├─ 300+ Runs (differential)
  ├─ Routing-Fuzz (25+ Seeds)
  └─ Routing-properties (120 Seeds)

Orakel / Kreuzprobe (nicht-produktiv)
  ├─ oracle-crosscheck: eigenes, naives Geometrie-System vs. Oracle vs. Produktiv
  └─ Determinismus-Metamorphic (Doppellauf + Umkehr + Prozess)

E2E / Browser (echte Browser-Flows)
  ├─ funktional: Planner-Flow, Persistenz, Import/Export, Recovery
  ├─ Mobile/Touch (mobile-375, touch-pixel5)
  └─ Visual-Baselines (non-blocking, bewusste Gates)

CI-Gates (M-1 … M-14)
  ├─ Blocking: Architecture, Golden Master, Invariants, Golden Master, Regression, Coverage, E2E functional, G4/G6
  ├─ Non-blocking: Visual-Gate, Lighthouse
  ├─ PR-only: M-13 (Orakel/Fuzz/Properties/Replay) — begründen oder aufheben
  └─ Deploy: bewusst als Kern-Gate; M-13 explizit blockieren im Deploy
```

### 8.2 Organisatorische Trennung
- `lib/` (Domäne) — eigenständige Tests im Modul; keine Kopieren des Produktions-Codes
- `components/` (UI) — Verhaltens-Tests; Render-Smoke bewusst schwach
- `store/` — Store-Tests mit Mocks; Persistenz-Tests mit echten localStorage-Stubs
- `scripts/` — CI-Gate-Selbstheitstests
- `tests/e2e/` — Playwright Browser, gegen Static Export
- `test/` — Cross-cutting (invariants, properties, reference, fuzz)
- `benchmarks/` — Performance separat (nicht im CI-Gate gemessen)

### 8.3 Verantwortung der Testebenen
- **Unit**: "Funktion erzeugt das fachlich richtige Ergebnis" — Schwellen, Randbedingungen, Negative Fälle
- **Differential**: "Das Produktionsmodell == ein unabhängiges Referenmodell" — alle sicherheitsrelevanten Formeln
- **Invarianten**: "I1–I3 gelten byte-identisch" — Routing-Garantien
- **Golden Master**: "Byte-Identität" — Golden Plans nicht verändert
- **E2E**: "Funktionale Flows arbeiten in echten Browsern" — Web-Flows
- **Property/Fuzz**: "Eigenschaften halten über große Eingaberichtungen" — deterministischer + fuzz-sicherer Code
- **Ratchet/silent-pass**: "Der Verdikt-Bericht lügt nicht" — nichts an "besser" verborgen

### 8.4 Pflichttests für kritische Systeme
- Electrical (Sicherung, Querschnitt, Spannungsfall, Kurzschluss, AC-Schutz, Solar, Peukert) — **Referenz (RM-1..5) + Pflicht-Differential + G4-Mutanten**
- Routing (Kollision, I1–I3, Determinismus) — **Invariants + Ratchet + Orakel + Final-Validation + G4-Mutanten**
- Persistence (shape/Migration/__proto__) — **Unit-Tests + Boundary + Round-trip E2E**
- KI-Endpunkt (Validierung, Rate-Limit, Fehlerfall) — **Unit-Tests gegen reale Funktion statt Mock** + G4-Mutanten
- E2E (Browser-Flows) — **funktional + realistisch + deterministisch**

### 8.5 Fixtures und Testdaten
- Eine Referenz-Fixture-Familie (`scripts/goldenmaster/plans.ts`, `knownPlans/*.json`)
- Eingabe-Fixtures (routing-fuzz, routing-properties) — schnell, deterministisch, fuzz-toleriert
- Golden Master Baseline — byte-exakt, versioniert
- Test-Helfer in `test-helpers/` — typisierte reactflow-Mocks (gut), keine `any`

### 8.6 Unabhängige Referenzwerte
- RM-1..RM-5 (Spannungsfall, Amperage, Kurzschluss, AC-Schutz, Energie) — nicht-hochskalierte Referenzmodelle, eigene Konstanten, G4-Mutation-Gate
- Plausibilitätsmensur: "Produktivwert == unabhängig gerechneter Wert" bei gleichem Modellparameter

### 8.7 Mutation Testing im CI
- Hand-gesetzte G4-Gates reichen nicht; kostenlos: **Stryker auf `lib/electrical.ts` + `lib/units.ts` bewusst lokal-täglich und wöchentlich im CI-Gate** — mit 2er-Strategie (Neon-Länge + tiefe Assertions), ohne ganze-Suite
- Alternativ: G4-Gate-erweitert mit Boundary-Tests für alle festen kritischen Grenzen (20 cm, Peukert, FUSE_MAP...)

### 8.8 CI-Gates (Soll)
- Blocking: Architecture, Golden Master, Regression, Invariants, Perf-Gate, Coverage, G4/G6, E2E functional, requirements matrix
- Non-blocking: Visual, Lighthouse (bewusst transparent)
- PR-only: M-13 (entfernen oder explizit "PR-Outcome-of-merge")
- Deploy: M-13 explizit im Deploy (über Lösen der PR-only-Frage)

### 8.9 Regressionen nachhaltig verhindern
- Failure-Records (`test/regression/routing/ROUTE-REG-#####.json`) — besteht; Ratchet greift
- Golden Master Baseline — besteht; Ratchet greift
- Property-/Fuzz-Suite — besteht; jetzt bewusst erweitert auf Grenzgrenzen
- Boundary-Mutation-Tests G4 — neu erweitert

### 8.10 Qualitätsmetriken (Sinnvoll)
- Durchlass-/Diagnose-Ratio: G5/G6/Verdikt-Snapshots
- Mutation Rate bei G4-Zeilen
- I1/I2/I3-Ratchet-Verletzungen (current = 0)
- Coverage `lib/**` (`lines/branches` 95/85) — begleitet von Differential
- E2E-Erfolgsquote (CI)

---

## 9. Maßnahmenplan

### P0 — Sofort
1. **Boundary-Tests für 20-cm-Regel** (K-1): `fuse-offset` an 0,21 m (Pflichtbefund) und 0,19 m (zulässig); Mutation in G4 aufnehmen. Datei: `components/edges/CableEdge.test.tsx`.
2. **Rate-Limiter-Tests schreiben** (K-2): `checkRateLimit` exportieren oder Test-Hook nutzen; Tests für >10 Anfragen/IP → 429, Globales Fenster >120 → 429, Retryafter-Format, Prune. Eintrag/Line: `app/api/chat/route.ts:94-96` (NODE_ENV-Bypass als explizite Option statt `NODE_ENV === 'test'`).
3. **not_applicable-Boundary** (K-3): eigene describe-Suite für `evaluateCableProtection` — 4-6 Zeilen verhaltensdreifach verankert.

### P1 — Sicherstellen, dass die Suite wirklich prüft
4. **M-13-Gate für Deploys** (K-4): M-13-Suite ohne `pull_request`-Filter laufen lassen, oder bewusst mit Stärkungs-Dokumentation schließen.
5. **Branch Protection aktivieren** (K-5): `gh api` für `main` — Required Status Checks (`quality / Quality Gate` und `e2e`), M-14 (a11y), up-to-date-Check mit dem Default-Branch.
6. **Coverage-Exclusions klären** (K-6): `diagnostic/**`-Exclude aufhelfen oder mit Ablaufdatum dokumentieren.
7. **Chat-Endpunkt-Fehlerfälle** (K-7): Timeout/Abbruch/Upstream-429/Memory-Stresstest für die Route; Heat-Targeting auf der 429-Logik.

### P2 — Mittelfristig
8. **Visual-Gate stärker machen** (K-10): z. B. unter dem "Visual-Gate"-Branch einen expliziten Risk-Review statt "continue-on-error".
9. **E2E für Projektdatei-Import/Export/Recovery** (K-8): mehr Szenarien, negative Pfade.
10. **Coverage-Instrumentierung auf `lib/routing/diagnostic/**`** (K-6).
11. **`it.fails`-Eliminie**: die vorhandene Strategie in `electrical-invariants.test.ts` auf `it.fails` → `it` verifiziert (CLI-Grep finds no such uses — gute Nachricht).

### P3 — Langfristig
12. **Stryker** als CI-Gate (tiefe Assertions, gezielte mutierte Module).
13. **AI-Guardrail-Test-Suite**: prompt injection / secret exposure / static export path.
14. **Coverage von E2E-Specs**: Lücken zwischen den Viewports schließen.
15. **Eigenständige Visual-Regression-Erfassung** (M-14+)

---

## 10. Gesamturteil

### 1. Ist unsere Testarchitektur produktionsreif?
**Teilweise**: in den sicherheitsrelevanten Routing-/Elektrik-Kern ist sie bemerkenswert gut (Golden Masters, Differential-Tests, Orakel, Invarianten, Ratchet, Perf-Gate, Ehrlichkeits-Gates). In K-1/K-2/K-3 fehlen explizite Belege für zwei Grenzwert-Pfade, und Branch Protection ist nicht aktiv. Nein — nicht "produktionsreif" im Sinne von "sicherheitskritisch" ohne Gaps.

### 2. Können wir den bestehenden Tests tatsächlich vertrauen?
**Ja, in den bewiesenen Bereichen** (Golden Masters, Invarianten, Differential, Ratchet): durch Mutationsexperimente nachgewiesen. In den unbewiesenen Bereichen (Rate-Limiter, Boundary-Grenzen) nicht.

### 3. Wo erzeugt die Teststruktur eine falsche Sicherheit?
- `route.ts` in der Testumgebung per `NODE_ENV === 'test'` deaktiviert — Rate-Limit-Logik ist "getestet" durch nichts.
- Visual-Gate als nicht-blockierend; UI-Drift ist "grün" mit einem bewusst weichen Gate.
- Coveragereport-Erfassungen von `diagnostic/**` ausgeschlossen — Coverage-Zahlen sind teurer, aber nicht ganz wahr.
- `lib/**` ist die einzige abgeschlossene Compliance-Anforderung, die Gate-gemessen enthält — "alles andere" ist Coverage-frei (was aber durch den Verzicht auf Garben-Tests ehrlich gemacht wird).

### 4. Welche Fehlerklassen könnten aktuell unentdeckt bleiben?
- **20-cm-Regel verschlechtert** in Richtung 0,3 m (in `CableEdge.tsx:390`) — bewiesen (K-1/M-11).
- **Rate-Limit beim Chat-Endpunkt still deaktiviert** — bewiesen (K-2/M-7).
- **not_applicable-Semantik geändert** — bewiesen (K-3/M-12).
- **Deploy-Pfade haben M-13-Suite nicht** — bewiesen (K-4).
- **Dead-Bound-Garantie-Gates in `silent-pass-gate.test.ts` ohne Änderung** — G6 bleibt ehrlich, aber keine eigene Grenz-Prüfung für "not_applicable" hatte.
- Pr-Design-Fehler in Edge-Case-Out-Of-Model: nicht gemessen, nicht bekannt.

### 5. Drei Maßnahmen, die die Testqualität am stärksten verbessern

1. **Boundary-Tests G4 für kritische Grenzen** (K-1): 20-cm-Regel, not_applicable-Grenze — direkter Effekt auf Safety-Garantien.
2. **Chat Rate-Limiter-Tests + NODE_ENV-Bypass explizit machen** (K-2): Rate-Limit-Pfade sind sonst unbewiesen.
3. **M-13-Gate für Deploys** (K-4): stärkt die schwerste Verifikationsschicht für Merges.

### 6. Würdest du auf Basis der vorhandenen Testarchitektur eine größere architektonische Änderung am Projekt freigeben?
**Ja — mit Vorbehalt**. Für sicherheitskritische Änderungen (Elektrik, Routing, Persistence, AC-Schutz, Diagnose): ja, die Suite — Golden-Master + Differential + Invariants + G4 — reicht als robuste Pflichtgrundlage. **Nein — ohne die P0-Maßnahmen** (K-1/K-2/K-3) für große Änderungen; ein Refactor, der die 20-cm-Regel, die Rate-Limit-Logik oder die `not_applicable`-Grenze berührt, darf erst nach geteiltem Safety-Case und zugehörigen Grenztests freigegeben werden.

---

## Appendix A — Vollständiger Befund-Katalog

(Alle Findings testbar. K-1, K-2, K-7 sind bewiesen durch Mutationsversuch. K-3, K-9, K-10 sind bewiesen durch statische Analyse. K-4, K-5 sind dokumentiert in DoD und workflows kommentiert.)

## Appendix B — Was diese Audit NICHT bewiesen hat

- Kein echter Stryker-Lauf; "mutation-critical.test.ts" wird für die G4-Zeilen nicht geprüft, sondern bewusst hand-gegatet.
- Kein CAN-Bus/ISO-TP/SL-CAN/DoIP/ELM327-Nachweis (nicht vorhanden).
- Keine Integrationstests für KI-Chat mit echten Upstream-Endpunkten.
- Kein Browser-Test für alle E2E-Real-World-Szenarien.
- Keine Penetrationstests für `POST /api/chat`.
- Keine Secret-Leak-Tests für den Static-Export-Modus.
