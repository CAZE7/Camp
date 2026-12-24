# CAMP — Unabhängiger Meta-Audit & Finding-Verifikation

**Datum:** 2026-12-04
**Rolle:** Unabhängiger Principal Engineer / Software-Auditor / Technical Review Lead
**Art:** Read-only-Verifikation. **Keine Codeänderung, kein Fix, kein Commit, keine Branch-/PR-Änderung, keine Dependency-Aktualisierung.**
**Ergebnisartefakt:** ausschließlich dieses Dokument.

---

## 0. Wichtigste Vorbemerkung: Untersuchungsgrundlage weicht vom Auftrag ab

Der Auftrag nennt sieben Auditberichte (Post-Merge-/Regression, Architektur, Elektrik/Berechnungssicherheit, Routing-Core, Datenintegrität/Persistenz, Frontend/UX, „weitere"). **Keiner dieser sieben Berichte liegt in diesem Repository vor.** Es existiert kein File, kein Branch, kein Issue und kein PR-Objekt, das diesen sieben Audit-Typen entspricht; die Suche nach „Post-Merge", „Regression-Audit", „Meta-Audit" über alle Markdown-Dateien liefert null Treffer (Recherche unten belegt).

Damit ist die im Auftrag vorausgesetzte Prämisse — „mehrere unabhängige Berichte auf demselben Commit, die gegeneinander abgeglichen werden" — **nicht erfüllt**. Ich habe deshalb:

1. **alle tatsächlich vorhandenen Audit-/Review-/Diagnose-Artefakte** aus dem Repository als Untersuchungsgrundlage genommen (29 Dokumente, §2),
2. deren Findings **einzeln am heutigen Code** verifiziert, statt sie zu übernehmen,
3. ausdrücklich gekennzeichnet, was **nicht** geprüft werden konnte (§12).

Ein Meta-Audit-Bericht über Berichte, die es nicht gibt, wäre eine Erfindung. Dieses Dokument enthält deshalb **keine** erfundenen Findings, keine erfundenen IDs und keine erfundenen Zahlen.

---

## 1. Repository, Branch und Untersuchungsstand

| Merkmal                      | Wert                                                                                                            |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Repository                   | `CAZE7/Camp` (Pfad `/home/user/Camp`)                                                                           |
| Branch (untersucht)          | `arena/3ca5cb68-camp`                                                                                           |
| HEAD-Commit                  | `f6843a82e2b8fd575947ddaca227d67a8b25390d`                                                                      |
| HEAD-Beschreibung            | „Merge pull request #622 … SEO: Namensbrücke, Textkorrekturen, Vergleich und Beispiel-Schaltpläne" (2026-12-04) |
| `origin/main`                | identisch mit HEAD (`f6843a8`)                                                                                  |
| Git-Status                   | **clean** (keine Änderungen, keine untracked Files)                                                             |
| Historie                     | **Shallow-Clone, 1 Commit** (`git rev-list --count HEAD` = 1, `.git/shallow` vorhanden)                         |
| Produktivcode (TS/TSX)       | 418 Dateien in `app/ components/ lib/ store/`                                                                   |
| Testdateien                  | 374 (`.test.ts/.test.tsx/.spec.ts`)                                                                             |
| ADRs                         | 38                                                                                                              |
| Einträge `KNOWN-PROBLEMS.md` | 34 Abschnitte                                                                                                   |
| Node/npm                     | Node ≥ 22 (per `.nvmrc`), `npm ci` erfolgreich (427 Pakete)                                                     |

### 1.1 Kritische Einschränkung: Git-Historie

Der Klon ist **shallow (Tiefe 1)**. Konsequenzen, die jede Verifikation betreffen:

- **Keine Commit-Zuordnung möglich.** Ich kann nicht belegen, _wann_ ein Finding eingeführt oder behoben wurde.
- **Keine Diff-basierte Prüfung** der in den Berichten genannten Fix-Commits. Alle in den Audits genannten Kurz-Hashes (`c347321`, `b889a20`, `2ccb273`, `f565c67`, `a27982c`, …) sind **in dieser Historie nicht auflösbar**.
- **FR-37-Kriterium nicht vollständig erfüllbar.** Die Frage „untersuchen alle Berichte denselben Commit?" ist nur über die **Selbstauskunft der Dokumente** beantwortbar (siehe §2.2), nicht über Git.

### 1.2 Ausgeführte Prüfungen (alle read-only, auf HEAD `f6843a8`)

| Prüfung                         | Befehl                                                          | Ergebnis                                                         |
| ------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------- |
| Unit-/Komponenten-Suite         | `npx vitest run`                                                | **345 Dateien / 4560 passed / 1 skipped / 0 failed** (375 s)     |
| Typecheck Produktion            | `npx tsc -p tsconfig.typecheck.json --noEmit`                   | **exit 0**                                                       |
| Golden Master                   | `npx vitest run scripts/goldenmaster/goldenMaster.test.ts`      | **13/13**                                                        |
| Routing-Regression              | `npx vitest run scripts/regression/regression.test.ts`          | **68/68**                                                        |
| Routing-Audit (6 Referenzpläne) | `npx tsx scripts/routing/audit.ts`                              | **I1–I7 = 0, Fallback = 0, determ = true** auf allen 6 Plänen    |
| Domänen-Sonde                   | `npx tsx scripts/routing/domainProbe.ts`                        | **80 gemischte Paare / 11 kreuzend / 8 < 24 px** (engstes 12 px) |
| Perf-Gate Live-Pfad             | `npx tsx benchmarks/edgeRoutingPerf.bench.ts`                   | **Median 188,66 ms / p90 217,63 ms / Ratchet 300 ms → OK**       |
| Static-Export-Build             | `npm run build` (inkl. `scripts/seo/auditExport.ts`)            | **exit 0**, 47 Seiten, `out/api` **nicht vorhanden**             |
| Eigene Vertrags-Sonden (3)      | `tsx` gegen Produktivcode, Skripte unter `/tmp` (nicht im Repo) | siehe §5, reproduzieren die Kernbefunde                          |

**Reproduzierbarkeit der Audit-Zahlen:** Die in `AUDIT-ROUTING-2026-10-24.md` gemessenen Werte (I1–I7 = 0; 3751 Tests; 80 / 11 / 8; Median ≈ 202 ms) sind auf diesem Stand **exakt reproduzierbar** — die Testzahl ist auf 4560 gewachsen (Audit-Stand war 3751), die Routing-Kennzahlen sind unverändert.

---

## 2. Übersicht über alle tatsächlich vorhandenen Auditberichte

Ich habe 29 Dokumente mit Audit-/Review-/Diagnose-Charakter identifiziert und jedes auf **Basis-Commit, Datum, Umfang und Status** geprüft.

### 2.1 Die sieben im Auftrag genannten Berichte

| Im Auftrag genannt                                       | Vorhanden?                   | Beleg                                                                                                                                                                                          |
| -------------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Post-Merge- und Regression-Audit                      | **NEIN**                     | `grep -ril "post-merge\|regression-audit" --include=*.md` → 0 Treffer                                                                                                                          |
| 2. Architektur-Audit                                     | **NEIN als eigener Bericht** | Architektur-Inhalte nur als Teilberichte: `ARCH-001`/`ARCH-002` in `KNOWN-PROBLEMS.md`, `docs/architecture/*`, ADRs 0007/0008                                                                  |
| 3. Elektrische Fachlogik / Berechnungssicherheit         | **TEILWEISE**                | `AUDIT-STROMBERECHNUNG-2026-10.md`, `AUDIT-EXTREM-2026-09.md`, `ELECTRICAL-VALIDATION-REPORT-2026-10-07.md`, `ELECTRICAL-VERIFICATION-STRATEGY.md`, `ELECTRICAL-INVARIANT-REMEDIATION-PLAN.md` |
| 4. Routing-Core / Algorithmus                            | **JA**                       | `AUDIT-ROUTING-2026-10-24.md` (jüngster, 15 Befunde B-01…B-15), `AUDIT-ROUTING-2026.md`, `docs/routing/*`                                                                                      |
| 5. Datenintegrität / Persistierung / Wiederherstellung   | **NEIN als Bericht**         | nur `PERSIST-001`/`DOM-004` in `KNOWN-PROBLEMS.md` (behoben), Tests in `store/*`                                                                                                               |
| 6. Frontend-, Interaktions- und UX-Audit                 | **TEILWEISE**                | `docs/LAYOUT-AUDIT-2026-10-27.md` (18 Layout-Befunde), `docs/qa/*`, `docs/UI-BASELINE.md`                                                                                                      |
| 7. Weitere Qualitäts-/Test-/Security-/Performance-Audits | **JA**                       | `docs/PRODUCT-READINESS-AUDIT.md` (20 Befunde AUD-001…AUD-020 + Umsetzungsstand), `docs/seo/AUDIT.md`, `PERFORMANCE.md`, `docs/verification/*`                                                 |

> **Fazit:** Von sieben angekündigten Berichten existieren **zwei vollständig** (Routing-Core, „weitere"), **drei teilweise** (Elektrik, Frontend/UX, Architektur als Teilkapitel) und **zwei nicht** (Post-Merge/Regression, Datenintegrität). Ein Abgleich „Bericht gegen Bericht" ist daher nur für die tatsächlich vorhandenen möglich — das ist in §6 geschehen.

### 2.2 Vollständige Berichtsliste mit Untersuchtem Commit

**Wichtig:** Kein einziger Bericht untersucht `f6843a8` (den heutigen HEAD). Alle untersuchen **ältere** Commits. Der jüngste Audit-Stand ist `343962d` (2026-10-23); die jüngste Statusdokumentation ist 2026-11-06. Zwischen letzter Dokumentation und HEAD liegen mindestens PR #604, #622 und der dokumentierte „Review 2026-11" (siehe §4, N-01).

| #   | Dokument                                                                  | Datum                  | untersuchter Commit / Basis          | Bezug zum heutigen HEAD                              |
| --- | ------------------------------------------------------------------------- | ---------------------- | ------------------------------------ | ---------------------------------------------------- |
| 1   | `docs/AUDIT-ROUTING-2026-10-24.md`                                        | 2026-10-24             | `main` @ `343962d`                   | **veraltet** (B-01…B-03 behoben, s. §4)              |
| 2   | `docs/PRODUCT-READINESS-AUDIT.md`                                         | 2026-11-05             | `7d8a464` (PR #601)                  | teilweise überholt; §9 dokumentiert Umsetzung        |
| 3   | `docs/ai/KNOWN-PROBLEMS.md`                                               | laufend bis 2026-11-06 | fortlaufend                          | Referenzregister, teils veraltet (R-004)             |
| 4   | `docs/AUDIT-CAMP-ELEKTROPLANER.md`                                        | 2026-10                | `#423`-Stand, V2-Revision 2026-10-04 | F-01…F-10 überwiegend FIXED                          |
| 5   | `docs/AUDIT-EXTREM-2026-09.md`                                            | 2026-09-06/07          | `e5bef44`                            | 4 Blocker alle behoben (Selbstauskunft + Codesicht)  |
| 6   | `docs/AUDIT-STROMBERECHNUNG-2026-10.md`                                   | 2026-10-07             | —                                    | RC-1…RC-5 als aufgelöst dokumentiert, Code bestätigt |
| 7   | `docs/AUDIT-ROUTING-2026.md`                                              | 2026-08-20             | `5a5148a` (PR #310)                  | historisch; ARCH-001/ELEC-001…003 behoben            |
| 8   | `docs/AUDIT-AUTOWIRE.md`                                                  | 2026-08-22             | `arena/01a02865-camp`                | historisch, 11 Issues                                |
| 9   | `docs/AUDIT-ERGEBNISSE.md`                                                | 2026-11-05             | `90ce95a` (PR #604)                  | Doku-Konsistenzaudit, nicht Code                     |
| 10  | `docs/LAYOUT-AUDIT-2026-10-27.md`                                         | 2026-10-27             | `ab76a6c`                            | L1–L18 alle bearbeitet (Selbstauskunft)              |
| 11  | `docs/ELECTRICAL-VALIDATION-REPORT-2026-10-07.md`                         | 2026-10-07             | —                                    | Elektrik-Status                                      |
| 12  | `docs/ELECTRICAL-INVARIANT-REMEDIATION-PLAN.md`                           | 2026-11-05             | —                                    | K-2/K-3/K-4/E-1/E-2/T-1/T-2/D-2 → behoben            |
| 13  | `docs/ELECTRICAL-VERIFICATION-STRATEGY.md`                                | laufend                | —                                    | Strategie + §12.10 Abschluss                         |
| 14  | `docs/CAMP-FINAL-HARDENING-REPORT-2026-10-02.md`                          | 2026-10-02             | —                                    | Hardening                                            |
| 15  | `docs/CAMP-FINAL-HARDENING-REPORT-2026-10-04.md`                          | 2026-10-04             | —                                    | Hardening                                            |
| 16  | `docs/CAMP-FINAL-HARDENING-REPORT-2026-10-05.md`                          | 2026-10-05             | —                                    | Hardening                                            |
| 17  | `docs/CAMP-PRODUCTION-HARDENING-REPORT-2026-10-05.md`                     | 2026-10-05             | —                                    | Hardening                                            |
| 18  | `docs/RESTMISSION-REPORT.md`                                              | 2026-08-20             | PR #314                              | §5 nennt 3 offene Punkte                             |
| 19  | `docs/ABschlussbericht_PR604.md`                                          | 2026-11                | PR #604                              | Doku                                                 |
| 20  | `docs/qa/NACHTEST-2026-10-16.md`                                          | 2026-10-16/19          | eigener Branch                       | 29 Nutzerfehler abgearbeitet                         |
| 21  | `docs/qa/M12-UI-RETTUNG-2026-10-14.md`                                    | 2026-10-14             | —                                    | UI/Mobile                                            |
| 22  | `docs/seo/AUDIT.md`                                                       | —                      | —                                    | SEO (nicht Code-Korrektheit)                         |
| 23  | `docs/PERFORMANCE.md`                                                     | —                      | —                                    | Performance-Status                                   |
| 24  | `docs/safety/RISK-REGISTER.md`                                            | 2026-11-04/05          | —                                    | 24 Risiken (R-001…R-024)                             |
| 25  | `docs/safety/SAFETY-CASE.md`                                              | 2026-11                | —                                    | CL-001…CL-017                                        |
| 26  | `docs/safety/SAFETY-PLAN.md`                                              | 2026-11                | —                                    | S-01…S-12                                            |
| 27  | `docs/verification/REQUIREMENTS-MATRIX.md`                                | 2026-11                | —                                    | CAMP-REQ                                             |
| 28  | `DIAGNOSTIC-SUMMARY.md` / `-PHASEN-ABSCHLUSS.md` / `-ABSCHLUSSBERICHT.md` | 2026-10-12             | `arena/2e050f49`, `a27982c`          | Diagnose-Infrastruktur, **kein** Audit               |
| 29  | `docs/routing/OPTIMIZE-DIAGNOSIS.md`, `docs/ai/ROUTING-DIAGNOSTIC.md`     | —                      | —                                    | Diagnose-Doku                                        |

### 2.3 Bewertung der Berichtsqualität (unabhängig, nicht nach Autorität)

- **Stärkste Berichte:** `AUDIT-ROUTING-2026-10-24.md` (jeder Befund mit Datei/Zeile, Reproduktionsausgabe und Abgrenzung) und `PRODUCT-READINESS-AUDIT.md` (jeder Befund mit Ist/Soll/Nutzer-Auswirkung, expliziter Abschnitt „ungeprüft", und ehrlicher Selbstkorrektur von zwei Fehlbefunden in §9.2).
- **Schwächste Berichte:** `AUDIT-EXTREM-2026-09.md` — der Statusblock („NOT SAFE / NOT READY") steht **unverändert** über einem Abschnitt, der alle vier Blocker als behoben ausweist. Wer nur den Statusblock liest, erhält ein falsches Bild. `AUDIT-CAMP-ELEKTROPLANER.md` verhält sich genauso (Originaltexte bleiben stehen, V2-Revision oben).
- **Strukturelles Problem:** Vier Dokumente (`DIAGNOSTIC-*`) sind **keine Audits**, sondern Umsetzungsberichte über eine Diagnose-Infrastruktur; sie enthalten keine Befunde über Produktfehler und dürfen nicht als Audit zählen.
- **Wiederkehrende Schwäche aller Berichte:** Sie belegen ihre Aussagen über **Selbstauskunft** (Tabellen mit „✅ behoben"), nicht über unabhängige Nachprüfung. Genau dort liegt der Hauptwert dieses Meta-Audits (§4, §5).

---

## 3. Verifizierungsmethodik

Für **jedes** geprüfte Finding:

1. **Behauptung** aus dem Bericht extrahieren (ID, Ort, Wirkung, Schwere).
2. **Code am heutigen HEAD** selbst lesen (nicht den Bericht zitieren).
3. **Reproduzieren**, wo möglich — durch eigene `tsx`-Sonden gegen den **Produktivcode** oder durch die Repo-Gates.
4. **Einstufen** nach dem vorgegebenen Schema (VERIFIED / PARTIALLY VERIFIED / UNVERIFIED / NOT REPRODUCIBLE / DUPLICATE / INVALID / HISTORICAL).
5. **Schweregrad neu bewerten** unabhängig von der Vorlage.

Die Qualitätsregel des Auftrags („Ein Finding darf nicht allein deshalb übernommen werden, weil ein anderer Agent es gemeldet hat") wurde durchgehend angewandt — mit dem Ergebnis, dass **9 der 15 Befunde des jüngsten Routing-Audits heute nicht mehr existieren** (§4).

---

## 4. Verifizierungsstatus sämtlicher Findings

Legende: **V** = VERIFIED · **PV** = PARTIALLY VERIFIED · **UNV** = UNVERIFIED · **NR** = NOT REPRODUCIBLE · **DUP** = DUPLICATE · **INV** = INVALID · **HIST** = HISTORICAL

### 4.1 `AUDIT-ROUTING-2026-10-24` (jüngster Audit, Basis `343962d`) — B-01…B-15

| ID       | Behauptung (kurz)                                         | Meta-Status                                         | Beleg am heutigen Code                                                                                                                                                                                                                                                                                                                                                                    | Bewertung                                                      |
| -------- | --------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| **B-01** | Hängekanten/geometrielose Endpunkte routen nach `(0,0)`   | **HISTORICAL**                                      | `routeInput.ts` (neu, „P0 / ROUTE-INPUT-001, Review 2026-11") + `routeAll.ts:955`. Eigene Sonde: fehlender Zielknoten → `routable: []`, **keine Route**; positionsloser Knoten → `ROUTE-MISSING-NODE`, **keine Route**, kein `(0,0)` im Weg.                                                                                                                                              | **behoben**                                                    |
| **B-02** | Unbekannter Handle fällt still auf erstes Handle          | **HISTORICAL**                                      | `routeAll.ts:204` `if (wanted !== null && group != null && !exact) return undefined;`. Sonde: `sourceHandle:'ac_out'` → `ROUTE-UNKNOWN-HANDLE`, **keine Route** (vorher: Route am `plus`-Pol).                                                                                                                                                                                            | **behoben**                                                    |
| **B-03** | Live-Report nutzt schwachen Validator                     | **HISTORICAL**                                      | `cableRouteStore.ts:298` `export { computeCableRouteFinalValidation } from './routeValidation'` — es gibt **genau eine** Implementierung (streng). Sonde: fehlende Route → `status: INVALID`, `ROUTE-MISSING` (+ neu `ROUTE-MISSING-NODE`/`ROUTE-UNKNOWN-HANDLE`). UI-Zweig `useLiveValidation.ts:1038` wird jetzt gespeist; `routingStatusView.ts:163` zeigt `contractViolations`.       | **behoben**                                                    |
| **B-04** | Perf-Gate prüft nur Zeit, keine Qualität                  | **V**                                               | `benchmarks/edgeRoutingPerf.bench.ts:livePathGate()` prüft ausschließlich `median ≤ 300` und `p90/median ≤ 2`; keine I1/I2/I3-, Fallback- oder Routenzahl-Assertion. Eigener Lauf bestätigt: 188,66 ms → „OK", Qualität ungemessen.                                                                                                                                                       | **gültig (Gate-Lücke), Schwere MEDIUM**                        |
| **B-05** | Port-Bündel-Ausnahme nicht an gemeinsamen Port gebunden   | **V**                                               | `lib/routing/rules/portBundle.ts:102-120` `isPortBundleOverlap` prüft nur „irgendein Endpunkt gleich" (`sharesPort`) und ob das Intervall in **irgendeinem** Stub liegt — nicht im Stub **am gemeinsamen Port**. Der Code ist gegenüber dem Audit unverändert.                                                                                                                            | **gültig, Schwere LOW–MEDIUM** (geometrisch enge Fehlfreigabe) |
| **B-06** | Same-Point: „valide" in Suche, `INVALID` im Final-Gate    | **V (Semantik-Widerspruch bleibt)**                 | `pathfinding.ts:2272` liefert Ein-Punkt-Pfad; `finalValidation.ts:157` zählt `waypoints.length < 2` als Sanity, etikettiert als `I3`; `routeContract.ts:55` → `ROUTE-SHAPE`. Anmerkung: Der im Audit gezeigte `ROUTE-OWN-NODE`-Fall (B-03-Fall) ist durch die verschärfte `routeValidation.ts`-Logik abgedeckt; der **strukturelle** Widerspruch (3 Schichten, 3 Semantiken) besteht.     | **gültig, Schwere LOW**                                        |
| **B-07** | Produktiv-Routing blockiert Main-Thread; Worker ungenutzt | **V**                                               | `routingWorkerClient.ts` wird nur von `routingWorkerClient.test.ts` importiert; `tests/e2e/routing-optimization.spec.ts:66` sagt es selbst: „bleibt unit-getestet, hängt aber nicht im Lauf". `cableRouteStore.ts:489` ruft `routeAllCables` synchron im `useLayoutEffect`. `completeCableRouteGeneration` ist jetzt im Optimierungspfad verdrahtet (`:647/:661`) — **Teilverbesserung**. | **gültig, Schwere MEDIUM**                                     |
| **B-08** | Domänen-24-px nicht in I3/CI; 8 Restpaare                 | **V**                                               | `invariants.ts:checkClearance` nutzt ausschließlich `tokens.cableClearance`; `classifyDomainAwareSegments` wird **nur von `collision.test.ts`** aufgerufen. `routing:domain-probe` ist **nicht** in `.github/workflows/quality.yml`. Eigene Messung: **8** Paare, engstes 12 px — exakt reproduziert.                                                                                     | **gültig, Schwere MEDIUM**                                     |
| **B-09** | Sanity-/Shape-Verstöße als `I3` etikettiert               | **V**                                               | `finalValidation.ts:158-181`: drei `sanity.push({ invariant: 'I3', … })`-Stellen (Länge<2, NaN/Inf, Koordinaten).                                                                                                                                                                                                                                                                         | **gültig, Schwere LOW**                                        |
| **B-10** | Cache-Schlüssel nicht vollständig input-getrieben         | **V (latent)**                                      | `pathfinding.ts:2592` ruft `requestKey(input, obstacles)` mit dem **Roh**-Request; die Suche läuft aber mit `capped` (Stub-Kappen aus `stubCapFor`, `:2584-2589`). `stubCap`/`stubCapTarget` fehlen im Schlüssel (nur `stubCapRank`); `ownObstacles` nur als **Anzahl** (`:2020`). Kein aktueller Fehlgriff nachweisbar (Aufrufer setzen konstante Kappen).                               | **gültig als Risiko, Schwere LOW**                             |
| **B-11** | Modulweites `baseClearance` verhindert Reentranz          | **V**                                               | `separation.ts:231` `let baseClearance = …`, `:631` `baseClearance = clearance`, `:304` `const base = baseClearance`.                                                                                                                                                                                                                                                                     | **gültig (latent, single-threaded), Schwere LOW**              |
| **B-12** | Hop-Priorität liest nur persistierte `edgeDomain`         | **V**                                               | `routeAll.ts:1661` `domain: edge?.data?.edgeDomain` — obwohl `domainById` (`:1107`) existiert und `routingDomainOfEdge` die Domäne autoritativ ableitet.                                                                                                                                                                                                                                  | **gültig, Schwere LOW**                                        |
| **B-13** | Einzelkanten-Fallback nutzt Legacy-Hindernislogik         | **V**                                               | `CableEdge.tsx:529` `nodesToObstacles(allNodes, new Set([source, target]))` ohne `ownObstacles`; `pathfinding.ts:relevantObstacles` verwirft im Legacy-Modus **jede** Box, die Start/Ziel enthält (inkl. fremder, klebender Boxen).                                                                                                                                                       | **gültig (transient), Schwere LOW**                            |
| **B-14** | Überlappende Nodes können I1 prinzipiell nicht erfüllen   | **V (korrekt als Platzierungsproblem eingeordnet)** | `invariants.ts:checkEdgeNodeCollisions` behandelt fremde Boxen als hart; liegt der Port in einer Fremdbox, ist I1 unerfüllbar. Kein Routerfehler.                                                                                                                                                                                                                                         | **gültig, Schwere LOW (Info)**                                 |
| **B-15** | Audit-IDs `ROUTE-014/015/017` nicht dokumentiert          | **V**                                               | IDs existieren nur in `pathfinding.ts:1998/2029` und `routeAll.ts:1133`; `grep` über `docs/` findet sie nur **im Audit selbst**.                                                                                                                                                                                                                                                          | **gültig (Doku), Schwere LOW**                                 |

**Ausbeute dieses Berichts: 2 behoben (B-01, B-02), 1 behoben (B-03), 3 ungültig geworden; 11 weiterhin gültig, davon 5 mit reduzierter Schwere.**

### 4.2 `PRODUCT-READINESS-AUDIT` — AUD-001…AUD-020

| ID      | Behauptung                                          | Meta-Status                                | Unabhängiger Beleg                                                                                                                                                                                   |
| ------- | --------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AUD-001 | Batteriebank über UI nicht deklarierbar (P0)        | **HISTORICAL**                             | `NodeInspectors.tsx:6/205` importiert und rendert `BatteryBankSection`; `store/*`-Tests grün.                                                                                                        |
| AUD-002 | 230-V-Einleitermodell, Modellgrenze                 | **V (dokumentierte Modellgrenze)**         | `lib/verify/acScope.ts` `NET-003-ac-model-scope` existiert + `acScope.test.ts`. **Kein Fehler**, bewusste Grenze.                                                                                    |
| AUD-003 | Fahrzeug-Kabeltabelle = Hausinstallationsannahme    | **V (dokumentierte Grenze, NF)**           | `lib/electrical.ts` `VDE_AMPACITY` B2; Herkunft in UI/Report benannt. Fachliche, keine Software-Fehlerklasse.                                                                                        |
| AUD-004 | PDF-Bericht ohne Schaltplan                         | **HISTORICAL**                             | `BOMModal.tsx:183-184` importiert `capturePlanImage` aus `./utils/exportPlanImage`; `BOMModal.reportConsistency.test.tsx` grün.                                                                      |
| AUD-005 | „Gleichzeitige Geräte" vom Strommodell ignoriert    | **HISTORICAL (als Semantik korrigiert)**   | `lib/electricalGraph/currentFlow.concurrency.test.ts` pinnt 196,08 A für **alle** Auswahlzustände; UI sagt jetzt „Überlast-Prüfung". Verhalten bewusst konservativ.                                  |
| AUD-006 | Interaktive Performance großer Pläne (V2-SCALE-001) | **V**                                      | `routing:audit`-Baseline bestätigt 200 ms @ 134 Kanten; 250-Knoten-Fall laut Doku 62 s + 66 s (`tests/scale`, nicht gefahren). **Nicht** unabhängig gemessen — als V mit Einschränkung.              |
| AUD-007 | Tastatur-Vollbedienung nicht abgenommen             | **INVALID (Fehlbefund)**                   | `tests/e2e/planner-keyboard.spec.ts` existiert und baut einen Plan per Tastatur; der `test.skip` gilt nur Nicht-Desktop-Projekten. Die Selbstkorrektur in §9.2 ist korrekt.                          |
| AUD-008 | ROUTE-018 Wiedereintritt eigenes Gerät              | **V**                                      | `KNOWN-PROBLEMS.md` ROUTE-018 = OFFEN; `routeValidation.ts` implementiert `ROUTE-OWN-NODE` (Wiedereintritt nach Verlassen). Eigene Sonde mit **überlappenden** Knoten erzeugt `ROUTE-OWN-NODE` (2×). |
| AUD-009 | ROUTE-003 Domänentrennung                           | **DUP zu B-08**                            | derselbe Grundbefund.                                                                                                                                                                                |
| AUD-010 | Doku-Drift                                          | **HISTORICAL**                             | `scripts/ci/docsIntegrity.test.ts` existiert und läuft in der Suite grün.                                                                                                                            |
| AUD-011 | Bank-Modell nur teilweise verdrahtet                | **HISTORICAL**                             | `BANK-SERIES-UNSUPPORTED` implementiert (`useLiveValidation.ts`), 3 Tests grün.                                                                                                                      |
| AUD-012 | Kein Multi-Projekt-Manager                          | **V (Produktentscheidung, kein Fehler)**   | Ein localStorage-Slot; Projektdatei/Share-Link vorhanden.                                                                                                                                            |
| AUD-013 | Kein Energiebedarfs-Wizard                          | **V (Feature-Lücke)**                      | bestätigt.                                                                                                                                                                                           |
| AUD-014 | KI-Assistent im Static Export                       | **PV / DUP zu ARCH-001**                   | `route.ts` existiert; `out/api` fehlt (eigener Build geprüft); `Chat.tsx` zeigt ohne Env `ChatUnavailable` → **kein Schein-Feature**; offen ist nur die Produktentscheidung über den Code-Bestand.   |
| AUD-015 | AC-Schleifenimpedanz ohne Messwert-Eingang          | **INVALID (Fehlbefund)**                   | `prospectiveIkA` + `prospectiveIkSource: 'declared' \| 'assumed'` vorhanden; §9.2-Rücknahme korrekt.                                                                                                 |
| AUD-016 | Pixel-Baselines nicht gefahren                      | **V (Verifikationslücke, Umgebungsfrage)** | In dieser Sandbox nicht gefahren (kein Browser-Download) — **ungeprüft**, nicht bestätigt.                                                                                                           |
| AUD-017 | Nur Chromium-Emulation                              | **V (Verifikationslücke)**                 | bestätigt; in dieser Umgebung ebenfalls nicht behebbar.                                                                                                                                              |
| AUD-018 | Lighthouse-Gate nicht blockierend                   | **V**                                      | `.github/workflows/quality.yml:352-357`: „`npm run perf:lighthouse` dagegen ein hartes Gate" — aber nur im bedingten Zweig; Budget 90/85 dokumentiert. **Teilbefund.**                               |
| AUD-019 | Wasser-Modus ohne Vollmodell                        | **V (dokumentierte Grenze)**               | `lib/connectionRules.test.ts` enthält Wasser-Fälle; Statusleiste korrigiert.                                                                                                                         |
| AUD-020 | Serien-Bank-Kurzschluss: Parallel-Schätzung         | **PARTIALLY**                              | Durch AUD-011 entschärft (kritische Meldung statt stiller Fehlrechnung); `lib/shortCircuit.ts` `bankVoltage` sortiert/stabilisiert. Rest = Facharbeit.                                               |

### 4.3 `AUDIT-CAMP-ELEKTROPLANER` — F-01…F-10 (+ V2-Befunde)

| ID                                 | Status heute        | Beleg                                                                                                                                                                                |
| ---------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| F-01 Serien-Kurzschluss            | **HISTORICAL**      | `isConnectionAllowed` blockiert Batterie×Batterie plus↔minus; Tests grün.                                                                                                            |
| F-02 Solar-Direktanschluss         | **HISTORICAL**      | `ELE-009-solar-direct` kritisch.                                                                                                                                                     |
| F-03 Solar ohne Sicherung          | **HISTORICAL**      | `HIGH_POWER_SOURCE_TYPES` enthält `solar`/`roofSolar`.                                                                                                                               |
| F-04 AC-Ströme divergieren         | **HISTORICAL**      | **Eine** Stromquelle `getCableCurrents` (`AGENTS.md` §4, `vde-consistency`-Test).                                                                                                    |
| F-05 BMS-Grenze                    | **PV (Rest offen)** | BMS-Überschreitung kritisch + im Budget; **aber** `lib/autoWire/sizing.ts` enthält **keinen** BMS-Bezug → Kabel/Sicherung dimensionieren weiter aus Laststrom. Restgewähr bestätigt. |
| F-06 Template-Sicherungen          | **HISTORICAL**      | Golden Master 13/13, Templates konsistent.                                                                                                                                           |
| F-07 Routing-Final-Gate unsichtbar | **HISTORICAL**      | `RoutingStatusBadge` + `routingStatusView.ts`; I1–I7 = 0 gemessen.                                                                                                                   |
| F-08 AC-Sicherung                  | **HISTORICAL**      | `crossSectionForFuse` (`lib/electrical.ts:277`) + `maxFuseForDisplay`.                                                                                                               |
| F-09 negative/NaN-Last             | **PV**              | `DATA-001-invalid-load-value` warnt (`useLiveValidation.ts:969`); harter Publikationsblocker fehlt weiterhin.                                                                        |
| F-10 AC-Global-Summe               | **HISTORICAL**      | AC-Insel-BFS `sizeAcEdges`.                                                                                                                                                          |
| V2-LOCK-001                        | **V (offen)**       | `data.locked` wirkt als Hop-Vorrang, aber ohne Route-Pinning.                                                                                                                        |
| V2-SCALE-001                       | **V (offen)**       | = AUD-006.                                                                                                                                                                           |

### 4.4 `AUDIT-EXTREM-2026-09` — P0/P1

Alle 4 Blocker (ELE-001, ELE-002, ELE-003, CRASH-001) sind nach Selbstauskunft behoben; ich habe stichprobenartig bestätigt:

- **ELE-001** (FUSE_MAP über Iz): `lib/electrical.ts` FUSE_MAP abgeleitet; Property-Tests G1/G2 grün → **HISTORICAL**.
- **ELE-003** (verpolte Parallelschaltung): Regel A3 kritisch + `isConnectionAllowed` → **HISTORICAL**.
- **ELE-004** (20-cm-Regel): **V** — heute schärfer als im Audit: `CableEdge.tsx:380` meldet bei `fuseOffset === undefined` einen Befund („nicht prüfbar"). Der Widerspruch zu S-03 ist damit **im Code behoben**; die Doku hinkt nach (siehe N-02).
- **Rest offen (Selbstauskunft, bestätigt):** ARCH-Rest (`lib/routing/elk` importiert `components` zur Laufzeit) — **widerlegt**: `grep` findet **keinen** Runtime-Import aus `components` in `lib/routing/elk/*.ts` (nur einen **Typ**-Import aus `lib/domain` und einen Kommentar). **INVALID/HISTORICAL.**
- Fehlende Negativ-Tests Wasser × `connectionRules`: **widerlegt** — `lib/connectionRules.test.ts` enthält Wasser-Fälle. **HISTORICAL.**

### 4.5 `AUDIT-STROMBERECHNUNG-2026-10` — RC-1…RC-5

| ID                                              | Status                    | Beleg                                                                                                                          |
| ----------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| RC-1 globaler Last-Fallback (158,7 A)           | **HISTORICAL**            | `lib/electricalGraph/currentFlow.ts` + `currentFlow.split.test.ts` + `validation158.regression.test.ts` vorhanden, Suite grün. |
| RC-2 Port-Domänen von Durchführungen DC-fixiert | **HISTORICAL (überholt)** | `lib/verify/protection.ts:350` `analyseAcProtectionChains` (Schutzkette je Verbraucher) ersetzt das `acWalk`-Modell.           |
| RC-3 „12 von 36 kritisch" ohne Gruppierung      | **HISTORICAL**            | `severity`/`status`/`rootCauseId` + `stateCounts`.                                                                             |
| RC-4 keine Explainability                       | **HISTORICAL**            | `CableCurrentExplanation`, `verify:explain`-Skript.                                                                            |
| RC-5 Battery-Bank nicht in Stromrechnung        | **HISTORICAL**            | `currentFlow.split.test.ts` (6/6b) Doppelzoll-Reihenwandler.                                                                   |

### 4.6 `AUDIT-ROUTING-2026` (2026-08) und `AUDIT-AUTOWIRE` (2026-08)

- **ARCH-001 (KI-Chat tot):** **HISTORICAL** — `out/api` fehlt (Build geprüft), `Chat` zeigt `ChatUnavailable`; Rest = Produktentscheidung (AUD-014).
- **ELEC-001/002/003:** **HISTORICAL** (`KNOWN-PROBLEMS` mit Schließungstabellen, durch Tests gedeckt).
- **A11Y-001 (Skip-Link):** **HISTORICAL** — `app/layout.tsx:131` setzt `href="#main"`, `app/layout.test.tsx:86` prüft es; alle Seiten liefern `id="main"` (`PageShell.tsx:69`, `planer/page.tsx:66`, …).
- **K1 (Persistenz/Schema-Migration):** **HISTORICAL** — `store/slices/persistence.ts:163` `migratePlannerPersisted`.
- **H1 (Pro-Modus-Zombies), M1 (Root-Artefakte/doppeltes Lockfile):** **UNV** — im heutigen Baum kein doppeltes Lockfile sichtbar (`package-lock.json` nur einmal); Pro-Modus-Reste nicht abschließend geprüft.
- **AUDIT-AUTOWIRE Issue 1–11:** **UNV** — die Issues sind teils als „verified FALSE" korrigiert; eine vollständige Nachprüfung aller 11 war im Zeitbudget nicht möglich und ist ausdrücklich offen (§12).

### 4.7 `risiko-register` (R-001…R-024) — ausgewählte Widersprüche

| ID                          | Register sagt                                                                                                                                     | Code sagt                                                                                                     | Meta-Urteil                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **R-004** (20-cm-Regel)     | „Behandelt (fuseOffset-missing als kritischer Befund implementiert)" **und** `AUDIT-ERGEBNISSE.md` sagt „**Offen** … Code löst KEINEN Fehler aus" | `CableEdge.tsx:380-388`: fehlender `fuseOffset` **löst einen Befund aus**                                     | **Register korrekt, `AUDIT-ERGEBNISSE.md` veraltet.** Finding **HISTORICAL**. |
| **R-023** (Tastatur)        | „Geplant Phase 2 (`planner-keyboard.spec.ts`)"                                                                                                    | Spec existiert und ist vollständig                                                                            | **Register veraltet; Finding INV.**                                           |
| **R-024** (Security-Header) | „Geplant Phase 2 (CSP prüfen)"                                                                                                                    | `public/_headers` + `<meta http-equiv="Content-Security-Policy">` in `app/layout.tsx:95` vorhanden (ADR 0038) | **Register veraltet im Kern; Rest = GitHub-Pages-Grenze** (dokumentiert).     |
| **R-019** (Domänenregel)    | „Geplant Phase 2"                                                                                                                                 | Trenngang wirkt (16→8), I3 prüft 24 px nicht                                                                  | **= B-08, korrekt.**                                                          |
| **R-001/R-008**             | „Akzeptiert als dokumentierte Modellannahme"                                                                                                      | bestätigt (`VDE_AMPACITY`, `UPSTREAM_IMPEDANCE_ASSUMPTION_OHM = 0.8`)                                         | **V, Modellgrenze (kein Softwarefehler).**                                    |

---

## 5. Deduplizierte Master Finding Liste

Nach Zusammenführung aller Berichte bleiben **13 eigenständige offene Findings** (von ursprünglich ~60 gemeldeten Einträgen über alle 29 Dokumente). Die Differenz ist **kein** Qualitätsverlust, sondern der Kern dieses Audits: 40+ Meldungen sind behoben, doppelt oder widerlegt.

| ID       | Bereich                    | Finding (dedupliziert)                                                                                                                                        | Quell-IDs                          | Status               | Schwere (neu)                            | Confidence            | Prio              |
| -------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | -------------------- | ---------------------------------------- | --------------------- | ----------------- |
| **M-01** | Routing / Gate             | Perf-Gate misst nur Zeit, nicht Routing-Qualität; 134-Kanten-Stressplan kollabiert (37×I1, 599×I2, 2.239×I3) und das Gate bleibt grün                         | B-04                               | **V**                | **MEDIUM**                               | hoch                  | **P2**            |
| **M-02** | Routing / Invariante       | `isPortBundleOverlap` gibt Überdeckungen frei, die **nicht** am gemeinsamen Port liegen → I2 kann echte Überdeckung übersehen                                 | B-05                               | **V**                | **MEDIUM** (binäre Invariante)           | hoch                  | **P2**            |
| **M-03** | Routing / Semantik         | Ein-Punkt-Route: Pfadsuche = „valide", Final-Gate = `I3`-Sanity, Vertrag = `ROUTE-SHAPE` — drei Wahrheiten für einen Fall                                     | B-06, B-09                         | **V**                | **LOW**                                  | hoch                  | **P3**            |
| **M-04** | Routing / Performance      | Produktiv-Routing synchron im Main-Thread (100 ms Throttle < 190–240 ms Laufzeit); Worker + `completeCableRouteGeneration`-Worker-Pfad ungenutzt              | B-07, AUD-006                      | **V**                | **MEDIUM**                               | hoch                  | **P1**            |
| **M-05** | Routing / Domäne           | 24-px-Domänentrennung wirkt im Trenngang, **nicht** in I3 und **nicht** als CI-Gate; 8 Restpaare, engstes 12 px                                               | B-08 = ROUTE-003 = R-019 = AUD-009 | **V**                | **MEDIUM**                               | hoch (eigene Messung) | **P2**            |
| **M-06** | Routing / Cache            | Cache-Schlüssel aus Roh-Request statt `capped`; `stubCap`/`ownObstacles`-Geometrie fehlen                                                                     | B-10                               | **V (latent)**       | **LOW**                                  | mittel                | **P3**            |
| **M-07** | Routing / Reentranz        | Modulweites `baseClearance` — Separation nicht reentrant; **blockiert** Worker-Anbindung (M-04)                                                               | B-11                               | **V**                | **LOW** (heute) / **HIGH** sobald Worker | hoch                  | **P1 (vor M-04)** |
| **M-08** | Routing / Domänen-Wahrheit | Hop-Priorität liest nur `data.edgeDomain` statt `domainById` → zweite Domänen-Wahrheit                                                                        | B-12                               | **V**                | **LOW**                                  | hoch                  | **P3**            |
| **M-09** | Routing / Fallback         | Einzelkanten-Fallback verwirft fremde, klebende Hindernisboxen (Legacy-Modus) — transient falsche Route                                                       | B-13                               | **V**                | **LOW**                                  | hoch                  | **P3**            |
| **M-10** | Routing / Validierung      | `ROUTE-OWN-NODE` (ROUTE-018): Trasse kehrt in eigenes Gerät zurück, wenn der Port **innerhalb** der Karte liegt (gemessene Geometrie); auf `complex` 1 Befund | ROUTE-018 = AUD-008                | **V** (eigene Sonde) | **MEDIUM**                               | hoch                  | **P1**            |
| **M-11** | Routing / Platzierung      | Überlappende Nodes machen I1 unerfüllbar; keine Platzierungs-/Überlappungswarnung vor dem Routing                                                             | B-14, ROUTE-006                    | **V**                | **LOW**                                  | hoch                  | **P3**            |
| **M-12** | Elektrik / Dimensionierung | `sizeDcEdges` dimensioniert aus Laststrom, **nicht** aus der BMS-Dauerstromgrenze — BMS-Grenze ist kritisch gemeldet, aber nicht wirksam im Querschnitt       | F-05-Rest, AUD-011-Rest            | **V**                | **MEDIUM**                               | hoch                  | **P2**            |
| **M-13** | Routing / Doku             | `ROUTE-014/015/017` und `ROUTE-INPUT-001` existieren nur im Code, nicht in `KNOWN-PROBLEMS`/ADRs                                                              | B-15                               | **V**                | **LOW**                                  | hoch                  | **P4**            |

**Dokumentierte Modellgrenzen (bewusst, keine Fehler — P4/„nicht ändern"):** AC-230V-001 (Einleitermodell), R-001 (Fahrzeug-Kabeltabelle/FLRY), R-008 (0,8 Ω Netzimpedanz), F-09-Rest (ungültige Last → Warnung statt Blockade), AUD-012/AUD-013 (Multi-Projekt, Energie-Wizard), AUD-016/AUD-017 (Pixel-/Realgeräte-Verifikation).

**Nicht verifizierbare Restmengen (kein Urteil):** `AUDIT-AUTOWIRE` Issue 1–11 vollständig; `AUDIT-ROUTING-2026.md` H1/M1; Perf-Zahlen bei 250/500 Knoten (nicht gefahren); E2E-/Pixel-/Lighthouse-Suite (in dieser Sandbox kein Browser).

---

## 6. Widersprüche zwischen Audits — und meine Entscheidung

| #       | Widerspruch                                                                                                                                                                 | Beteiligte Dokumente                                           | Entscheidung (mit Grund)                                                                                                                                                                                                                                            |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **W-1** | **R-004 / 20-cm-Regel:** „Offen — Code löst keinen Fehler aus" vs. „Behandelt — kritischer Befund implementiert"                                                            | `AUDIT-ERGEBNISSE.md` §B vs. `RISK-REGISTER.md` R-004          | **Register hat recht.** `CableEdge.tsx:380` erzeugt bei fehlendem `fuseOffset` einen Befund. `AUDIT-ERGEBNISSE.md` beschreibt den Stand **vor** dem Fix. → **HISTORICAL.**                                                                                          |
| **W-2** | **Tastaturbedienung:** „M11-3 offen, Test fehlt" (Risk R-023) vs. „war bereits erledigt" (Readiness §9.2)                                                                   | `RISK-REGISTER.md` vs. `PRODUCT-READINESS-AUDIT.md`            | **Readiness hat recht.** `tests/e2e/planner-keyboard.spec.ts` existiert mit vollständigem Tastaturpfad. → **INVALID** (Fehlbefund), Register veraltet.                                                                                                              |
| **W-3** | **Security/CSP:** „Keine CSP, geplant Phase 2" (R-024) vs. „zweischichtig umgesetzt" (ADR 0038)                                                                             | `RISK-REGISTER.md` vs. `ADR 0038`                              | **ADR hat recht** für die Dokument-/`_headers`-Ebene (`public/_headers` + Meta-CSP vorhanden). Verbleibend ist **ausschließlich** die bekannte GitHub-Pages-Grenze (keine HTTP-Header). → **HISTORICAL, Rest dokumentiert.**                                        |
| **W-4** | **Architektur-Rest:** „`lib/routing/elk`/`costModel` importieren `components` zur Laufzeit" (AUDIT-EXTREM Rest-Liste) vs. „`lib → components` ist verboten und eingehalten" | `AUDIT-EXTREM-2026-09.md` §G vs. `ab-compare.ts` Kopfkommentar | **Code entscheidet: Audit veraltet.** `grep` findet keinen Runtime-Import aus `components` in `lib/routing/elk/*.ts`. → **HISTORICAL.** Nur `lib/routing/elk/ab-compare.test.ts` importiert `components` (Test, zulässig).                                          |
| **W-5** | **Schweregrad Routing-Vertrag:** B-01/B-02/B-03 = „**Hoch**" (Audit 2026-10-24) vs. heutige Realität „nicht routbar + Befund"                                               | Audit vs. Code                                                 | **Audit war korrekt für seinen Commit**; heute **behoben**. Kein Widerspruch, sondern Zeitversatz — wichtig, damit niemand die drei „Hoch"-Befunde erneut bearbeitet.                                                                                               |
| **W-6** | **Statusblöcke:** „NOT SAFE / NOT READY / 4 CRITICAL" vs. „alle 4 Blocker behoben" **im selben Dokument**                                                                   | `AUDIT-EXTREM-2026-09.md`, `AUDIT-CAMP-ELEKTROPLANER.md`       | **Code entscheidet: Blocker sind behoben** (FUSE_MAP-Invariante, A3-Regel, AC-Normierung durch Tests gedeckt). Die Statusblöcke sind **historisch** und irreführend, wenn sie isoliert gelesen werden. → **Dokumentationsfehler mit Fehlerpotenzial** (siehe N-01). |
| **W-7** | **Domänen-Messung:** „0 Paare" (Sonde 2026-09-09) vs. „16 Paare" (2026-09-28) vs. „8 Paare" (2026-10-05, heute)                                                             | `KNOWN-PROBLEMS` ROUTE-003, Audit B-08                         | **Die Sonde selbst war fehlerhaft** (las nur `edge.data.edgeDomain`); die Korrektur ist im Bericht offengelegt. Heute: **8** — von mir **reproduziert**. Vorbildliche Transparenz.                                                                                  |
| **W-8** | **`AUDIT-ERGEBNISSE.md` §4.4:** „M-11 Warnsystem ❌ nicht implementiert, M-12 Persistenz ❌" vs. `quality.yml` (beide Gates vorhanden)                                      | `AUDIT-ERGEBNISSE.md` vs. CI                                   | **CI hat recht:** `M-11 Warnsystem` (Zeile 125) und `M-12 Persistenz & Migration` (Zeile 128) existieren als eigene Steps. Audit-Aussage falsch/veraltet.                                                                                                           |

---

## 7. Root-Cause-Analyse

Über alle gültigen Findings (M-01…M-13) verbleiben **vier** gemeinsame Grundursachen. Sie sind wichtiger als die 13 Einzelbefunde, weil eine Änderung jeweils mehrere Findings gleichzeitig adressiert.

### RC-A — „Messung ohne Gate" (3 Findings: M-01, M-05, M-09)

Der Router **misst** Qualität (Invarianten, Domänen-Sonde, Fallback-Zähler), aber die **Gates** prüfen diese Messungen nicht überall:

- Perf-Gate prüft Zeit, nicht Qualität (M-01).
- Domänen-Sonde ist ein Skript, kein CI-Gate (M-05).
- Fallback-Qualität wird gezählt (`fallbackHitsObstacles`), aber nicht im Gate verwendet (M-01).
  → **Folgefehler:** Regressionen in der Routing-Qualität bleiben unbemerkt, obwohl alle Tests grün sind. Das ist der **gefährlichste** strukturelle Befund, weil er die Aussagekraft _aller_ grünen Gates berührt.

### RC-B — „Mehrere Darstellungen derselben Wahrheit" (4 Findings: M-03, M-06, M-08, M-13)

Dieselbe Information existiert mehrfach, mit unterschiedlicher Ableitung:

- Ein-Punkt-Route: Suche / Final-Gate / Vertrag (M-03).
- Cache-Schlüssel vs. tatsächliche Such-Eingabe (M-06).
- Domäne: `data.edgeDomain` vs. `byNodeType` (M-08).
- Audit-IDs: Code vs. Dokumentation (M-13).
  → **Systematik:** Wo eine zweite Ableitung existiert, driftet sie. Die bereits eingeführte Lösung (Muster `routeInput.ts`: „EINE Eingabeprüfung für den Router") ist genau die richtige Antwort — sie wurde für die Eingabeseite umgesetzt und fehlt für die übrigen vier Stellen.

### RC-C — „Zustand außerhalb des Arguments" (2 Findings: M-04, M-07)

`separation.ts` hält `baseClearance` als **Modulzustand**; der Router läuft im **Main-Thread**. Beides hängt zusammen:

- Solange single-threaded, ist der Modulzustand harmlos (M-07 latent).
- Die naheliegende Lösung für M-04 (Worker) macht M-07 **sofort zu einem echten Fehler**.
  → **Zwingende Reihenfolge:** M-07 **vor** M-04. Andernfalls entsteht ein Datenintegritätsrisiko (falsche Basis-Freigabe, „kein Zug verschlechtert die Basis" wäre nicht mehr verlässlich).

### RC-D — „Modellgrenze wird als Fehler gemeldet (oder umgekehrt)" (M-10, M-12)

- ROUTE-018 (M-10): Die Geometrie kennt den Port **innerhalb** der Karte; das Kollisionsmodell behandelt das eigene Gerät als Ausnahme — daraus folgt Wiedereintritt. Ursache ist ein **Modellkonflikt** (Port-Stub vs. Kartenbox), kein Suchfehler.
- BMS (M-12): Die BMS-Grenze ist im **Budget** bekannt (`currentBudget`), aber nicht in der **Dimensionierung** (`sizing.ts`). Zwei Rechenketten mit unterschiedlichem Wissen.
  → Beide sind „eine Wahrheit fehlt an einer Stelle" und gehören zu RC-B, haben aber eigene fachliche Konsequenzen (Sicherheit/Geometrie).

### Nicht bestätigte Ursachenvermutungen

- **„Der globale Last-Fallback ist die Hauptursache"** (Audit Stromberechnung RC-1): **widerlegt für den heutigen Stand** — `currentFlow.ts` ersetzt ihn. Historische Ursache.
- **„Der schwache Validator ist die Wurzel der Routingprobleme"** (Audit B-03): **widerlegt** — die Wurzel war die fehlende Eingabeprüfung (`routeInput`), nicht der Report. Der Report war Symptom.

---

## 8. Abhängigkeitsübersicht

```
RC-A (Messung ohne Gate)
   ├── M-01 Perf-Gate ohne Qualität  ── unabhängig, aber Voraussetzung für Vertrauen in M-02/M-05
   ├── M-05 Domänen-24px kein Gate    ── braucht M-01-Teil (Gate-Infrastruktur) NICHT zwingend
   └── M-09 Fallback-Hindernislogik   ── wird von M-01 überhaupt erst sichtbar gemacht

RC-B (mehrere Wahrheiten)
   ├── M-03 Same-Point-Semantik       ── Entscheidung nötig (Produkt), dann 3 Stellen synchron
   ├── M-06 Cache-Schlüssel           ── unabhängig, latent
   ├── M-08 Hop-Domäne                ── unabhängig, 5-Zeilen-Fix
   └── M-13 Doku-IDs                  ── unabhängig, trivial

RC-C (Zustand außerhalb des Arguments)
   M-07 baseClearance  ──►  MUSS VOR  ──►  M-04 Worker-Anbindung
                                            (sonst echter Reentranz-Fehler)

RC-D (Modellgrenze vs. Fehler)
   ├── M-10 ROUTE-OWN-NODE           ── braucht M-03-Entscheidung (Port-/Box-Semantik)
   └── M-12 BMS in Dimensionierung    ── braucht Budget-Priorität (existiert: currentBudget)

Unabhängig: M-02 (Port-Bündel), M-11 (Platzierungswarnung)
```

**Gemeinsam betroffene Module:**

| Modul                                                 | Findings                                     |
| ----------------------------------------------------- | -------------------------------------------- |
| `components/edges/utils/routeAll.ts`                  | M-08, M-09 (indirekt), M-11                  |
| `components/edges/utils/pathfinding.ts`               | M-06, M-09                                   |
| `components/edges/utils/separation.ts`                | M-07                                         |
| `components/edges/utils/routeValidation.ts`           | M-10                                         |
| `lib/routing/invariants.ts`                           | M-02, M-05, M-03                             |
| `lib/routing/rules/portBundle.ts`                     | M-02                                         |
| `lib/routing/rules/collision.ts` + `tokens.ts`        | M-05 (**DO NOT TOUCH laut Readiness-Audit**) |
| `lib/autoWire/sizing.ts`                              | M-12                                         |
| `benchmarks/edgeRoutingPerf.bench.ts` + `quality.yml` | M-01, M-05                                   |

**Risiko bei falscher Reihenfolge:**

1. **Worker vor `baseClearance`-Fix** → echte Reentranz-Fehler, die sich als „Routingfehler" zeigen, aber nicht reproduzierbar sind. **Höchstes Risiko der Liste.**
2. **Domänenregel in I3 ohne Ratchet** → schlagartig `I3 > 0` auf `complex` (8 bekannte Paare), Golden Master/Regression würden brechen. Muss als **Ratchet von 8 → 0** eingeführt werden, nicht als hartes Gate bei 0.
3. **Same-Point-Fix ohne Produktentscheidung** → drei Stellen werden „vereinheitlicht" auf die falsche Semantik; Nutzer mit überlappenden Knoten verlieren die Verbindung.
4. **BMS in Dimensionierung ohne Fachfreigabe** → Querschnitte/Sicherungen ändern sich, Golden Master bricht; laut `AGENTS.md` DO-NOT-TOUCH-Bereich.

---

## 9. Priorisierung P0–P4 (nach tatsächlichem Risiko)

**P0 – Sofort:** **keine.** Es gibt auf diesem Stand **keinen** bestätigten Datenverlust, keinen bestätigten Berechnungsfehler mit Sicherheitsfolge und keine zerstörte Kernfunktion. Die vier ehemaligen P0-Blöcke (Serien-Kurzschluss, FUSE_MAP-Koordination, Verpolung, AC-Crash) sind behoben und durch Tests + Golden Master gedeckt.

**P1 – vor weiterer größerer Integration:**

- **M-07** `baseClearance` reentrant machen (Voraussetzung für M-04).
- **M-04** Routing aus dem Main-Thread lösen (Worker oder inkrementell) — UX-relevant bei >100 Kanten.
- **M-10** ROUTE-OWN-NODE: keine Route durch das eigene Gerät (Geometriequalität, sichtbar auf `complex`).

**P2 – kurzfristig:**

- **M-01** Perf-Gate um Qualitätsassertions ergänzen (schützt alles andere).
- **M-05** Domänen-24-px als **Ratchet** in CI (8 → 0), `checkClearance` domänenbewusst.
- **M-02** Port-Bündel-Ausnahme an den gemeinsamen Port binden + Positiv-/Negativtest.
- **M-12** BMS-Grenze in `sizeDcEdges` (nur mit Fachfreigabe + Golden-Recapture).

**P3 – mittelfristig (technische Schulden):**

- M-03 (Same-Point-Semantik nach Produktentscheidung), M-06 (Cache-Schlüssel), M-08 (Hop-Domäne), M-09 (Fallback-Hindernis), M-11 (Platzierungswarnung).

**P4 – optional / Dokumentation:**

- M-13 (Audit-IDs dokumentieren), Statusblöcke in `AUDIT-EXTREM`/`AUDIT-CAMP-ELEKTROPLANER` als historisch markieren, `AUDIT-ERGEBNISSE.md` §B korrigieren, `RISK-REGISTER` R-023/R-024 auf „erledigt" setzen.

**Nicht priorisiert (bewusste Modellgrenzen, nicht ändern):** AC-230V-001, R-001, R-008, AUD-012, AUD-013, AUD-016, AUD-017.

---

## 10. Remediation-Plan (kleine, unabhängig reviewbare Einheiten)

> Jede Einheit ist so geschnitten, dass sie **allein** reviewbar, testbar und rückrollbar ist. Keine Sammel-PRs.

### R-1 — Routing-Reentranz härten (M-07) · P1 · ~0,5 PT

- **Ziel:** `baseClearance` aus dem Modulzustand in ein Argument/Kontextobjekt überführen.
- **Module:** `components/edges/utils/separation.ts`.
- **Richtung:** `base` durch `measureBetween`/`candidateImproves` reichen (Signaturen erweitern).
- **Tests:** Zwei verschachtelte `separate()`-Aufrufe mit unterschiedlicher Freigabe liefern jeweils die eigene Basis; bestehende `separation.test.ts` unverändert grün.
- **Abnahme:** Alle 4560 Tests grün; `routing:audit` I1–I7 = 0; keine Golden-/Regressionsänderung (byte-identisch).
- **Risiko:** Gering (reine Signaturänderung, ein Modul). **Voraussetzung für R-2.**

### R-2 — Routing aus dem Main-Thread (M-04) · P1 · ~3–5 PT

- **Ziel:** `routeAllCables` im Worker ausführen; Hauptthread erhält nur das Ergebnis.
- **Module:** `routingWorkerClient.ts`, `routing.worker.ts`, `routingJob.ts`, `cableRouteStore.ts`; `completeCableRouteGeneration` als Publikationspfad.
- **Richtung:** Generationen-/Hash-Prüfung aus `completeCableRouteGeneration` im Live-Pfad aktivieren; Fallback auf synchronen Pfad bei Worker-Fehler.
- **Tests:** E2E „Routing blockiert die UI nicht" (Long-Task-Messung); Determinismus-Test Worker vs. Main-Thread (identische Wegpunkte); bestehende Routing-Suite.
- **Abnahme:** Identische Geometrie wie heute auf allen 6 Referenzplänen + Golden Master; p95-Long-Task < 50 ms bei 134 Kanten.
- **Risiko:** Mittel. **Erst nach R-1.**

### R-3 — ROUTE-OWN-NODE schließen (M-10) · P1 · ~2–4 PT

- **Ziel:** Keine Trasse, die nach Verlassen des Ports wieder in das eigene Gerät eintritt.
- **Module:** `routeAll.ts` (Hindernisfenster), `routeValidation.ts` (bereits prüfend — nicht abschwächen).
- **Richtung:** Eigenes Gerät nach dem Port-Stub wieder als Hindernis aktivieren (nicht generell ausnehmen).
- **Tests:** `complex-measured-geometry.json` → `ROUTE-OWN-NODE` = 0; `routeAll.test.ts`-Erwartung von `INVALID` auf `VALID`; Referenz-SVGs prüfen.
- **Abnahme:** I1–I7 = 0 unverändert, Golden Master begründet recaptured, `KNOWN-PROBLEMS` ROUTE-018 geschlossen.
- **Risiko:** Mittel — kann Layout verschieben (deshalb eigener PR).

### R-4 — Gate-Aussagekraft (M-01) · P2 · ~1–2 PT

- **Ziel:** Perf-Gate prüft auch Qualität.
- **Module:** `benchmarks/edgeRoutingPerf.bench.ts`, `.github/workflows/quality.yml`.
- **Richtung:** `routes.size === edges.length`, `fallbackHitsObstacles === 0`, I1 = 0, I2/I3 unter dokumentierter Ratchet; Qualitätszahlen **immer** ausgeben.
- **Tests:** Gate fällt bei künstlich verschlechterter Qualität (Mutationsprobe).
- **Abnahme:** Gate lokal grün mit heutigen Werten; Mutation → rot.
- **Risiko:** Gering. **Macht M-05 und M-09 überhaupt erst absicherbar.**

### R-5 — Domänentrennung als Ratchet (M-05) · P2 · ~2–3 PT

- **Ziel:** 24-px-Regel messbar und rückfallsicher.
- **Module:** `scripts/routing/domainProbe.ts` → CI-Step; `lib/routing/invariants.ts` (`checkClearance` optional domänenbewusst).
- **Richtung:** **Ratchet bei 8** (nicht 0!) einführen; `classifyDomainAwareSegments` in I3 optional. **`tokens.ts`/`collision.ts` nur nach Freigabe** (DO-NOT-TOUCH).
- **Tests:** `domainProbe.test.ts` als Ratchet; Positivfall 12 px = Verletzung, 24 px = konform.
- **Abnahme:** CI-Step grün bei 8, rot bei 9; I1–I7 auf Referenzplänen unverändert.
- **Risiko:** Mittel (Golden-Master-Berührung, wenn I3 domänenbewusst wird) — deshalb **Ratchet statt hartem 0-Gate**.

### R-6 — Port-Bündel-Ausnahme präzisieren (M-02) · P2 · ~1 PT

- **Ziel:** Freigabe nur am gemeinsamen Port.
- **Module:** `lib/routing/rules/portBundle.ts` (+ `collision.ts`-Konsument).
- **Richtung:** Gemeinsamen Port bestimmen, nur zugehörigen Stub zulassen, Stub auf der Geraden des Segments prüfen.
- **Tests:** Audit-Geometrie (B-05) → `false`; echter gemeinsamer Stub → `true`; alle 6 Referenzpläne I2 = 0.
- **Abnahme:** I2 = 0 unverändert, Golden Master byte-identisch.
- **Risiko:** Mittel (I2 ist binär; ein zu strenger Fix erzeugt Fehlmeldungen).

### R-7 — BMS-Grenze in die Dimensionierung (M-12) · P2 · ~2–3 PT · **Fachfreigabe nötig**

- **Ziel:** `sizeDcEdges` berücksichtigt die BMS-Dauerstromgrenze als Obergrenze.
- **Module:** `lib/autoWire/sizing.ts`, `lib/electricalGraph/currentBudget.ts`.
- **Richtung:** Budgetwert als Eingang, **nicht** als neue Normtabelle.
- **Tests:** Plan mit BMS < Laststrom → Querschnitt/Sicherung am Budget, kritischer Befund; Referenzpläne ohne BMS unverändert.
- **Abnahme:** Golden Master begründet recaptured; Property-Tests G1/G2 bleiben grün.
- **Risiko:** Hoch (elektrische Auslegung) → **eigener PR mit Fachreview.**

### R-8 — Semantik-Sammelpunkt (M-03, M-06, M-08, M-09, M-11, M-13) · P3 · je ~0,5–1 PT

- **Ziel:** Sechs kleine, voneinander unabhängige Einheiten — **je ein PR**.
- M-03: Produktentscheidung „Same-Point = ablehnen" **oder** „No-op"; dann Vertrag/Final-Gate/Tests synchron.
- M-06: `requestKey` aus `capped` bilden, `stubCap` + `ownObstacles`-Geometrie aufnehmen + Kollisionstest.
- M-08: `domain: domainById.get(id)`, stale Kommentar entfernen, Test mit Kante ohne `edgeDomain`.
- M-09: Fallback mit `ownObstacles` statt Legacy-Modus, Test mit überlappender Fremdnode.
- M-11: Platzierungswarnung „Bauteile überlappen" im WarningCenter (keine Routeränderung).
- M-13: `ROUTE-014/015/017/INPUT-001` in `KNOWN-PROBLEMS` aufnehmen.
- **Abnahme je Einheit:** nur die eigene Testdatei + `routing:audit` grün; kein Golden-Master-Delta.

### R-9 — Dokumentations-Wahrheit (kein Code) · P4 · ~0,5 PT

- **Ziel:** Widersprüche W-1…W-8 beseitigen.
- **Dateien:** `docs/AUDIT-ERGEBNISSE.md` (R-004-Aussage korrigieren), `docs/safety/RISK-REGISTER.md` (R-023, R-024 auf erledigt), `docs/AUDIT-EXTREM-2026-09.md` + `docs/AUDIT-CAMP-ELEKTROPLANER.md` (Statusblock als „historisch, Stand Datum" markieren).
- **Abnahme:** `scripts/ci/docsIntegrity.test.ts` grün; keine widersprüchliche Aussage mehr auffindbar.

---

## 11. Empfohlene Reihenfolge der PRs

| #   | PR         | Inhalt                                                                       | Warum diese Position                                                  |
| --- | ---------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1   | **PR-A**   | R-9 Doku-Wahrheit                                                            | Null Risiko, beseitigt die irreführendsten Aussagen (W-1…W-8) sofort. |
| 2   | **PR-B**   | R-4 Gate-Aussagekraft (M-01)                                                 | Macht jede spätere Routingänderung messbar.                           |
| 3   | **PR-C**   | R-1 Reentranz (M-07)                                                         | Reine Signaturänderung, Voraussetzung für PR-D.                       |
| 4   | **PR-D**   | R-2 Worker (M-04)                                                            | Größte UX-Wirkung; braucht PR-C.                                      |
| 5   | **PR-E**   | R-5 Domänen-Ratchet (M-05)                                                   | Braucht PR-B (Gate-Infrastruktur); Ratchet statt 0.                   |
| 6   | **PR-F**   | R-3 ROUTE-OWN-NODE (M-10)                                                    | Eigener PR wegen Layout-/Golden-Verschiebung.                         |
| 7   | **PR-G**   | R-6 Port-Bündel (M-02)                                                       | Nach PR-B, damit I2-Änderungen sichtbar sind.                         |
| 8   | **PR-H**   | R-7 BMS (M-12)                                                               | Nur mit Fachfreigabe, eigener Review.                                 |
| 9   | **PR-I…N** | R-8 Einheiten M-03, M-06, M-08, M-09, M-11, M-13                             | Je ein kleiner PR, beliebige Reihenfolge nach PR-B.                   |
| —   | **Später** | AUD-006/V2-SCALE-001 (Skalierung >250 Knoten), AUD-012/013 (Produktfeatures) | Strategisch, kein Fehler.                                             |

---

## 12. Offene und nicht verifizierbare Punkte (ausdrücklich)

| #        | Punkt                                                              | Grund                                                                                                                                                      |
| -------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **U-1**  | **Die sieben im Auftrag genannten Auditberichte existieren nicht** | Kein File/Branch/PR-Objekt; hätte ich sie „geprüft", wäre das eine Erfindung. Ersatz: 29 tatsächlich vorhandene Dokumente (§2).                            |
| **U-2**  | **Kein Bericht untersucht HEAD `f6843a8`**                         | Jüngster Audit-Stand `343962d` (2026-10-23), letzte Statusdoku 2026-11-06. Alle Statusaussagen sind **selbstauskunftsbasiert**.                            |
| **U-3**  | **Git-Historie shallow (1 Commit)**                                | Keine Commit-Zuordnung, keine Diff-Prüfung, keine Bisect-Verifikation möglich.                                                                             |
| **U-4**  | **E2E-/Playwright-Suite nicht gefahren**                           | Kein Browser-Download in dieser Sandbox. Die E2E-Aussagen (509/421 passed) sind **übernommen, nicht verifiziert**.                                         |
| **U-5**  | **Pixel-/Visual-Baselines nicht gefahren**                         | wie U-4; AUD-016 bleibt ungeprüft.                                                                                                                         |
| **U-6**  | **Lighthouse/Safari/Firefox/Realgeräte nicht geprüft**             | wie U-4; AUD-017/AUD-018 bleiben ungeprüft.                                                                                                                |
| **U-7**  | **180/250/500-Knoten-Skalierung nicht gemessen**                   | `tests/scale` nur mit Env-Flag; AUD-006-Zahlen (62 s / 66 s) übernommen.                                                                                   |
| **U-8**  | **`AUDIT-AUTOWIRE` Issue 1–11 nicht vollständig nachgeprüft**      | Umfang; einige Issues sind im Dokument selbst als „verified FALSE" korrigiert.                                                                             |
| **U-9**  | **`AUDIT-ROUTING-2026` H1/M1 nicht abschließend geprüft**          | Pro-Modus-Reste/Artefakte; kein Risiko­hinweis im heutigen Baum gefunden, aber nicht bewiesen.                                                             |
| **U-10** | **B-04-Stresszahlen (37/599/2.239) nicht nachgerechnet**           | Das Audit liefert die Zahlen; ich habe nur die **Gate-Lücke** selbst bestätigt (Code zeigt: keine Qualitätsassertion).                                     |
| **U-11** | **`lint`/`format:check` nicht gefahren**                           | Nicht erforderlich für die Befundverifikation; Typecheck + volle Suite decken die Korrektheitsfragen.                                                      |
| **U-12** | **Fachliche (VDE/Elektro-)Bewertung nur strukturell**              | Ich habe die Rechenketten auf Konsistenz und Einheitlichkeit geprüft, **nicht** normativ abgenommen. AUD-003 (FLRY/ISO 6722) bleibt eine offene Fachfrage. |

---

## 13. Antworten auf die Abschlussfragen

**Wie viele tatsächliche Fehler wurden bestätigt?**
**13 eigenständige offene Findings** (M-01…M-13), davon **10 VERIFIED** und **3 VERIFIED-mit-Einschränkung** (M-06, M-07 latent; M-10 nur bei gemessener Geometrie). Von ~60 ursprünglich gemeldeten Einträgen über 29 Dokumente sind **~40 behoben, doppelt oder widerlegt** — darunter **9 der 15 Befunde des jüngsten Routing-Audits** (B-01, B-02, B-03 behoben; B-15/weitere reduziert).

**Welche davon sind kritisch?**
**Keine.** Es gibt **keinen P0/BLOCKER/CRITICAL** auf diesem Stand. Die vier ehemaligen P0-Blöcke (Serien-Kurzschluss, FUSE_MAP-Koordination, Verpolung, AC-RangeError) sind durch Code, Tests und Golden Master gedeckt behoben. Die höchste tatsächliche Schwere ist **MEDIUM** (M-01, M-02, M-04, M-05, M-10, M-12).

**Welche Probleme haben dieselbe Ursache?**
Vier Wurzeln (§7): **RC-A** „Messung ohne Gate" (M-01, M-05, M-09) · **RC-B** „mehrere Wahrheiten" (M-03, M-06, M-08, M-13) · **RC-C** „Zustand außerhalb des Arguments" (M-04, M-07) · **RC-D** „Modellgrenze vs. Fehler" (M-10, M-12). Zusammen erklären sie **alle 13** Findings.

**Welche Änderungen sollten zuerst erfolgen?**
**PR-A** (Doku-Wahrheit, null Risiko) → **PR-B** (Perf-Gate um Qualität, M-01) → **PR-C** (`baseClearance` reentrant, M-07) → **PR-D** (Worker, M-04). Die Reihenfolge ist nicht beliebig: **PR-C muss vor PR-D**, sonst wird ein latenter Modulzustandsfehler zu einem echten Reentranzfehler.

**Welche Bereiche können vorerst unverändert bleiben?**

- **Elektrische Berechnungskette** (`lib/electrical.ts`, `vde-standards.ts`, `shortCircuit.ts`, `acProtection.ts`, `currentFlow.ts`): konsistent, eine Stromquelle, Property-Tests grün — **nicht anfassen** (DO-NOT-TOUCH laut `AGENTS.md`/Readiness-Audit).
- **Persistenz/Store**: Migration, Fault-Tests, Recovery-Snapshot — keine offenen Findings.
- **API-Route/`lib/db.ts`**: totes Entwicklungspfad-Artefakt, kein Schein-Feature mehr; nur Produktentscheidung.
- **Design-/Layout-System**: L1–L18 abgearbeitet, Pixel-Baselines grün (laut Bericht, U-5).
- **Abgelehnte Fehlbefunde**: AUD-007, AUD-015 — nicht erneut öffnen.

**Ist Camp auf Basis der Erkenntnisse bereit für weitere größere Integrationen?**
**Ja, mit drei Bedingungen.** Die Basis ist ungewöhnlich solide: 4560 grüne Tests, `typecheck` sauber, Golden Master 13/13, Regression 68/68, I1–I7 = 0 auf allen Referenzplänen, deterministisch, Static-Export baut mit 47 Seiten und ohne `out/api`. Es gibt **keinen Blocker**.
Bedingungen:

1. **PR-B vor jedem größeren Routing-Vorhaben** — sonst ist das grüne Perf-Gate blind für Qualitätsregressionen (M-01).
2. **PR-C vor PR-D** — Worker-Anbindung erst nach Reentranz-Fix.
3. **PR-A sofort** — die veralteten Statusblöcke und Register-Einträge (W-1…W-8) sind das größte **organisatorische** Risiko: Sie könnten einen Bearbeiter dazu bringen, behobene Befunde „erneut zu fixen" oder echte Befunde zu ignorieren.

**Nicht freigabefähig** bleiben unverändert: 230-V-Aussagen über eine Planungshilfe hinaus (AUD-002/AC-230V-001), Fahrzeug-Kabelbelastbarkeit als Normaussage (AUD-003/R-001), sowie Skalierung >250 Knoten für interaktive Nutzung (AUD-006/V2-SCALE-001).

---

## Anhang A — Belegverzeichnis der eigenen Prüfungen

| Behauptung in diesem Bericht | Beleg                                                                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| HEAD/Branch/Status           | `git rev-parse HEAD`, `git branch --show-current`, `git status --porcelain` (leer), `.git/shallow`                                                  |
| 4560 Tests grün              | `npx vitest run` → „345 passed (345) · 4560 passed \| 1 skipped"                                                                                    |
| B-01 behoben                 | `components/edges/utils/routeInput.ts` (Kopfkommentar „Review 2026-11"), `routeAll.ts:955`; Sonde `/tmp/campprobe/probe.ts` Fall 2                  |
| B-02 behoben                 | `routeAll.ts:196-213`; Sonde Fall 1 (`ROUTE-UNKNOWN-HANDLE`, keine Route)                                                                           |
| B-03 behoben                 | `cableRouteStore.ts:298` Re-Export; Sonde `probe2.ts` Fall B (`INVALID` + `ROUTE-MISSING`)                                                          |
| B-05 gültig                  | `lib/routing/rules/portBundle.ts:102-120`                                                                                                           |
| B-06 gültig                  | `pathfinding.ts:2272`, `finalValidation.ts:157`, `routeContract.ts:55`                                                                              |
| B-08 gültig                  | `invariants.ts:checkClearance` (nur `tokens.cableClearance`); `domainProbe.ts`-Lauf: „8 zu nahe Segmentpaare"; kein `domain-probe` in `quality.yml` |
| B-10 gültig                  | `pathfinding.ts:2592` (`requestKey(input, obstacles)`) vs. `:2584` (`capped`)                                                                       |
| B-11 gültig                  | `separation.ts:231/304/631`                                                                                                                         |
| B-12 gültig                  | `routeAll.ts:1661` vs. `domainById` `:1107`                                                                                                         |
| M-10 gültig                  | Sonde `probe3.ts`: `contract codes: ['ROUTE-OWN-NODE','ROUTE-OWN-NODE']`                                                                            |
| R-004 behoben                | `components/edges/CableEdge.tsx:380-388`                                                                                                            |
| R-023 behoben                | `tests/e2e/planner-keyboard.spec.ts`                                                                                                                |
| R-024 umgesetzt              | `public/_headers`, `app/layout.tsx:95`                                                                                                              |
| ARCH-Rest widerlegt          | `grep '^import' lib/routing/elk/*.ts \| grep components` → leer                                                                                     |
| M-11/M-12-Gates vorhanden    | `.github/workflows/quality.yml:125/128`                                                                                                             |
| BMS nicht in Sizing          | `grep -n "bms\|BMS" lib/autoWire/sizing.ts` → leer                                                                                                  |
| `out/api` fehlt              | `npm run build` → „47 Seiten", `ls out/api` → nicht vorhanden                                                                                       |

**Alle Sonden lagen außerhalb des Repositories (`/tmp/campprobe/`) und wurden nach dem Lauf nicht in den Baum übernommen. Der Arbeitsbaum ist unverändert (`git status` clean).**
