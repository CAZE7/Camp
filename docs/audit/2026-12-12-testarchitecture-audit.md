# Adversarial Principal Test Architecture Audit — CAZE7/Camp

**Auftragsdatum:** 2026-12-12 · **Branch:** `arena/85009269-camp` (Basis `dd89e189a9b853d8c18f4d17e9706113387da78d`) · **Status:** Korrigierte Fassung (4. Korrekturlauf, 2026-12-12)
**Methodik:** reiner Audit. Keine Datei geändert, kein Test gelöscht, keine Implementierung vorgenommen. Keine Behauptungen ohne Beleg aus dem Repository. Keine erfundenen Mutation Scores; alle Mutationsexperimente sind dokumentiert und reproduzierbar.

**Verifizierter Ist-Stand (gemessen 2026-12-12 — diese Messung, auf diesem Branch):**

- `npm test` (Vitest, alle 347 Vitest-Dateien): **347 Files, 4569 bestanden, 1 skipped, 0 fehlgeschlagen**
- `npm run test:coverage` (Coverage-Gate, 343 Dateien — 4 Dateien ausgeschlossen): **4503 bestanden, 1 skipped, 0 failed**
- Coverage (gemessen 2026-12-12, `lib/**`-Gate grün): **Statements 95.92 % · Branches 90.64 % · Functions 97.72 % · Lines 97.66 %** (Gate-Schwellen: Lines 90 / Branches 85 / Functions 90 / Statements 95)
- Coverage (alle Dateien): **Statements 87.18 % · Branches 79.53 % · Functions 83.34 % · Lines 89.26 %**
- Playwright-Specs: 29 Dateien (u. a. 31 Laufzeit-Tests × 3–4 Viewport-Projekte)
- Benchmarks: `benchmarks/` — 5 `*.bench.ts`-Dateien, 13 `.ts`-Dateien gesamt
- Keine Mutation-Testing-Framework-Pipeline vorhanden (kein Stryker im Manifest); die handgeschriebene G4-Gate-Suite (`test/invariants/mutation-critical.test.ts`) existiert

---

## Änderungsübersicht (2./3./4. Korrekturlauf, 2026-12-12)

Änderungen im 2./3./4. Korrekturlauf (2026-12-12): der Audit-Text selbst — **kein Produktionscode, kein Test, keine Architektur, kein CI**. Widersprüche zwischen dieser und der 1. Korrekturlauf-Änderungsübersicht seien als solchen ausgewiesen, nicht verdeckt.

| #   | Bereich                     | Änderung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B-1 | K-1 / Normzitat             | ISO/ABYC/VDE-Referenzen präzisiert (2./3. Korrekturlauf): ISO 10133:2000 §8.1 = **historische** 200-mm-Quelle (**zurückgezogen 2012-12-11**); ISO 13297:2020 Clause 12.1 = **aktuelle** Small-Craft-Referenz (175 mm); Amendment 1:2022 verifiziert über SIST-Vorschau (ändert Annex B/Referenzen, nicht Clause 12.1); Camp-intern 0,2 m = bewusst dokumentierte Planungsvorgabe (**nicht** konservativ — 200 mm ist gegenüber 175 mm weniger streng); Anwendbarkeit auf Camper = **nicht nachgewiesen**. DIN VDE 0100-721 wird **nicht** als Quelle einer konkreten 200-mm-Regel ausgewiesen. |
| B-2 | K-1 / neue Finding-ID       | K-11 (TEST-ARCH-011) **neu**: Der Produktions-Comment in `lib/electrical.ts:120-155` (FUSE_MAX_UNPROTECTED_LENGTH_M) und die strukturierte Quellenzeile `FUSE_MAX_UNPROTECTED_SOURCE` tragen weiterhin die veraltete ISO-13297-§8.1-Zitation und nennen Amendment 1:2022 nicht — **Korrekturbedarf dokumentiert**, Produktionsdatei **nicht verändert**.                                                                                                                                                                                                                                       |
| B-3 | Gegenchecks (C-1 bis C-12)  | Gegenchecks neu aufgebaut: 4 Durchgeführt (C-1..C-4) + 5 Statisch/dokumentar (C-5..C-9) + 3 Hypothese nicht ausgeführt (C-10..C-12); C-3 (M-12-Mutation `&&`→`\|\|`, `lib/electrical.ts:846`) beschreibt das historische Experiment (173 Tests, 8 Dateien, Tatzeit — SURVIVED) getrennt vom 2026-12-12-Scope-Zähler (224/245, kein Re-Run); hypothetische Tests nicht als Experimente dargestellt; keine künstlich erfüllte ≥10-Anzahl.                                                                                                                                                        |
| B-4 | K-4 / M-13                  | `github.event_name` = das ursprünglich auslösende Ereignis des **aufrufenden** Workflows (GitHub-Dokumentation) — Unsicherheit entfernt. Dokumentiert: M-13 läuft bei Pull Requests, wird bei Deploys übersprungen, Namens-Kollision identifiziert aber **nicht** behoben, Risiko hängt von den durchgesetzten Merge-Regeln ab.                                                                                                                                                                                                                                                                |
| B-5 | Appendix B / Unsicherheiten | Unsicherheit "workflow_call-Semantik nicht verifiziert" entfernt (siehe B-4); verbleibende Unsicherheiten neu nummeriert.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| B-6 | Schlussprüfung              | Alle Quellenangaben, Tabellen-Markdown-Strukturen, Finding-IDs, Executive-Summary-/Findings-/Maßnahmenplan-/Appendix-Kohärenz und Schweregrad-Konsistenz neu geprüft (s. Abschnitt Schlussprüfung unten).                                                                                                                                                                                                                                                                                                                                                                                      |
| B-7 | Gegencheck-Struktur         | Gegenchecks neu aufgebaut: Hypothese + Nachweis + Evidenzgrad (Durchgeführt / Statisch-dokumentar / Hypothese nicht ausgeführt).                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

**3. Korrekturlauf (2026-12-12) — fünf Konsistenz-Korrekturen:**

| #    | Bereich                          | Änderung                                                                                                                                                                                                                            |
| ---- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B-8  | K-1 Begriffskorrektur            | 0,2 m = **Camp-interne Planungsvorgabe**, nicht "konservativ" (200 mm ist **weniger** streng als 175 mm); ISO 10133:2000 = zurückgezogen (2012-12-11); Camper-Anwendbarkeit bleibt offen. Keine "konservative Design"-Behauptungen. |
| B-9  | Amendment 1:2022                 | Vorschau (SIST, 2022-09) ausgelesen: Clause 2, 23.1, Figure D.1 Key 9, Annex B, Bibliography; Clause 12.1 nicht geändert; Clause-12.1-Base-Text nicht Gegenstand der Vorschau.                                                      |
| B-10 | M-12 Evidenz-Trennung            | Historisches 173-Tests-Mutationsexperiment (Tatzeit) strikt getrennt vom 2026-12-12-Scope-Zähler (224/245). Kein Re-Run. C-3/S-5/V-6/A-9/Appendix B/Mutationstabelle aktualisiert.                                                  |
| B-11 | K-7 Priorisierung / Querverweise | K-7 teilt P0 (Stream/Timeout) + P1 (Upstream/Stresstest); S-4-Verweis von "K-12..15" auf Maßnahmen 12–15; S-3-Verweise neu aufgebaut.                                                                                               |
| B-12 | Schlussbewertung                 | Schlussbewertung mit vollständiger Unsicherheitsliste (9 Punkte) + Schlussprüfung 3. Korrekturlauf. (4. Korrekturlauf: Liste zusammengeführt — siehe B-13.)                                                                         |

**4. Korrekturlauf (2026-12-12) — finaler Dokumentations-Konsistenzlauf:**

| #    | Bereich                                        | Änderung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B-13 | B-3/C-3, Unsicherheitslisten, Schlussbewertung | B-3 korrigiert: die Änderungshistorie beschreibt jetzt den tatsächlichen Inhalt der C-3-Tabelle (historisches M-12-Mutationsexperiment, 173 Tests, 8 Dateien, Tatzeit — SURVIVED; 2026-12-12: 224/245 = Scope-Zähler, kein Re-Run). Die zwei getrennten Unsicherheitslisten sind in genau einer maßgeblichen Liste (siehe 'Verbleibende Unsicherheiten') zusammengeführt; die Schlussbewertung weist nur darauf hin. Abschließende Validierung der B-1..B-12, S-1..S-6, C-1..C-12, V-1..V-14, Appendix A/B (Widersprüche, Finding-IDs, Prioritäten, Evidenzgrade, Zahlenangaben). |

---

## Änderungsübersicht (1. Korrekturlauf)

Änderungen im 1. Korrekturlauf (2026-12-12): der Audit-Text selbst — **kein Produktionscode, kein Test, keine Architektur**.

| #    | Bereich                      | Änderung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-1  | §1/§3 (20-cm-Regel)          | 20-cm-Regel richtig klassifiziert: **Camp-interne Planungsvorgabe** (0,2 m), übertragen aus dem Small-Craft-Bereich — kein nachweisbarer Camper-anwendbarer Normbeleg. Normzitat getrennt: ISO 10133:2000 §8.1 (historisch, 200 mm — zurückgezogen 2012) / ISO 13297:2020 Clause 12.1 (aktuell, 175 mm); DIN VDE 0100-721 (keine Länge genannt); ABYC E-11 (7 in = 178 mm).                                                                                                                                                                                                                                                                     |
| A-2  | §1/§3/§6 (Branch Protection) | Nicht mehr als "nicht aktiv" bewiesen — stattdessen: **nicht live verifizierbar** (API 403 `Resource not accessible by integration`); DoD PR-3/PR-5 dokumentieren Status "geplant, noch nicht aktiv". Verifikation offen gelassen.                                                                                                                                                                                                                                                                                                                                                                                                              |
| A-3  | §3 / §5 (Mutation Evidence)  | Mapping korrigiert: **K-1 = M-11 · K-2 = M-7 · K-3 = M-12 · K-7 = statische Analyse** (kein Mutationsversuch).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| A-4  | §3 (K-3 Schwere)             | **High → Low** (siehe consumer trace unten): kein Produktions-Consumer liest `.status`/`.severity` von `evaluateCableProtection` außer einem Debug-Skript; `.violations` bleibt unberührt durch die Mutation.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| A-5  | §3/§7/§9 (M-13)              | M-13 konsolidiert: `quality.yml` nennt mit "M-13" die **PR-only-Routing-Verifikation**; `BRANCH-PROTECTION-SETUP.md` und `RELEASE-GATES.md` nennen mit "M-13" die **Security-Lockfile-Gate** (unconditional, in `quality`-Job). Zwei Gates, ein Name — offengelegt, nicht aufgelöst.                                                                                                                                                                                                                                                                                                                                                            |
| A-6  | §3 (K-7)                     | Neue Quellenlage: DB-/Embed-/Query-Fehlertests existieren bereits (3 Pfade). K-7 eingeschränkt auf **Timeout / Abbruch / Streaming / Upstream-Fehler** — verbleibendes Gap.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| A-7  | §3 (K-9)                     | Die eine skipped Test-Identität identifiziert (siehe §3 K-9).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| A-8  | §4 (922 Treffer)             | Faktisch gemessen: **170** exakte Aufrufe `toBeDefined()`/`toBeTruthy()` in Testdateien (nicht 922).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| A-9  | §3 / §5 (M-12-Counts)        | M-12-Scope: das historische "173 Tests, 8 Dateien" (Tatzeit) ist nicht reproduzierbar auf diesem Branch; 2026-12-12 wurde **224 Tests in 8 Dateien** gezählt (electrical, protection, pipeline, useLiveValidation, electrical-invariants, silent-pass-gate, verdict-snapshot, voltageDrop). Bei 10 Dateien (zusätzlich currentFlow.regression + currentFlow.split): **245 Tests** (mit `currentFlow.test.ts` → `currentFlow.regression.test.ts` + `currentFlow.split.test.ts`, da `currentFlow.test.ts` nicht existiert). Der Zähler ist **keine Mutationsausführung** — das historische 173-Tests-Experiment ist das einzige belegte Ergebnis. |
| A-10 | §2/§6 (Coverage-Zahlen)      | Korrigiert: `lib/**` Statements 95.92 % · Branches 90.64 % · Functions 97.72 % · Lines 97.66 % (Gate grün). Alle-Dateien 87.18 / 79.53 / 83.34 / 89.26. Die frühere Vermischung von Lines/Statements entfernt.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| A-11 | §3 (K-4)                     | K-4 als Konsistenzkonflikt zwischen `workflow` und `doc` dokumentiert; kein Parameter entfernt oder ersetzt.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| A-12 | Appendix A                   | Komplett neu geschrieben: jedes Finding mit Evidenz, Status, Priorität, betroffenen Dateien.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| A-13 | Appendix B                   | Verstärkt: Unsicherheiten neu gelistet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| A-14 | Neu                          | Verifizierungsnachweise + verbleibende Unsicherheiten als eigene Abschnitte hinzugefügt.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

---

## 1. Executive Summary

Die Testarchitektur von Camp ist **substanziell und in weiten Teilen widerstandsfähig** — deutlich besser als typische Organic-growth-Repos. Die Kernbereiche (Elektrik/VDE, Routing, AutoWire, Persistenz, Verifizierung) sind durch bewusst unabhängige Modellwelten abgesichert: Golden Masters (byte-identisch), Differential-Tests gegen unabhängige Referenzmodelle (`test/reference/rm1–rm5`), Ownership-/Invarianten-Gates (I1–I10), deterministische Property-Tests mit festen Seeds, ein Orakel zur Kreuzprüfung der Kollisionsmodelle und ein Ratchet, das Verbesserungen ohne Regression verfolgt.

Gleichzeitig ist die Haltung "die Tests sind gut, weil sie grün sind" **falsch**. Vier architektonische Schwächen trennen das dokumentierte Soll (Constitution, Definition of Done) vom bewiesenen Ist ab:

1. **Zwei Grenzwertbereiche sind unbewiesen**: Die 20-cm-Regel (`fuse-offset > FUSE_MAX_UNPROTECTED_LENGTH_M`, **Camp-interne Planungsvorgabe 0,2 m** — bewusst dokumentierte Schwelle, die gegenüber der aktuellen Small-Craft-Referenz (175 mm) weniger streng ist; historische Quelle ISO 10133:2000 §8.1 (200 mm, 2012 zurückgezogen); **nicht** als Camper-anwendbarer Normbeleg nachgewiesen, `components/edges/CableEdge.tsx:390`) und die `not_applicable`-Grenze (`lib/electrical.ts:846` — Schwere **Low**, siehe K-3) lassen Mutationen durch — bei der 20-cm-Regel (0,2 m → 0,3 m) läuft die volle Suite grün durch; die not_applicable-Grenze spielt eine nicht-sicherheitsrelevante Rolle.
2. **Der Chat-Rate-Limiter (abuse protection für den KI-Endpunkt, `app/api/chat/route.ts:58-120`, 429-Fehlerweg) ist vollständig unbewiesen** — er wird in der Testumgebung per `NODE_ENV === 'test'` deaktiviert (`app/api/chat/route.ts:94-96`) und kein einziger Test prüft ihn. Deaktivierung der gesamten Logik lässt die volle Suite grün.
3. **Ein verifizierungskritischer Teil der Routing-Verifikation läuft bei Pull Requests, nicht bei Deploys**: die PR-only-Routing-Verifikation (Orakel-Kreuzprobe, Property-/Fuzz-Tests, Failure-Records, Replay, Prozess-Determinismus, Autark-E2E; `.github/workflows/quality.yml`, M-13-Schritt) ist per `if: github.event_name == 'pull_request'` nur PR-only. Gemäß GitHub-Dokumentation zu wiederverwendbaren Workflows ist `github.event_name` das ursprünglich auslösende Ereignis des **aufrufenden** Workflows — `ci.yml` (Pull Request) führt M-13 also aus, `deploy.yml` (Push) überspringt es. Das Risiko hängt auch von den tatsächlich durchgesetzten Merge-Regeln ab (K-5). Die Doc-Namenskollision (M-13 = Routing-Verification im Workflow vs. M-13 = Security-Lockfile in den Doku-Dateien) ist **identifiziert, nicht behoben**.
4. **Branch-Protection ist nicht live verifizierbar** — DoD PR-3/PR-5 dokumentieren "geplant, noch nicht aktiv"; der Zustand der GitHub-Regel ist hier nicht ohne API-Zugriff (403) belegbar (siehe A-2). **Keine dieser Aussagen darf als GitHub-geverifizierte Verifikation dokumentiert werden.**

Neben den vier architektonischen Schwächen gibt es **einen zusätzlichen Dokumentationsdefekt (K-11)**: Der Produktions-Kommentar in `lib/electrical.ts` (und die strukturierte Quellenzeile `FUSE_MAX_UNPROTECTED_SOURCE`) trägt weiterhin die veraltete ISO-13297-§8.1-Zitation als 200-mm-Quelle und nennt Amendment 1:2022 nicht — Korrekturbedarf dokumentiert, nicht behoben, da die Produktionsdatei nicht verändert wird.

Das Gesamturteil: **Nein, die Testarchitektur ist nicht vollständig produktionsreif** — aber sie ist weit über dem Median eines typischen Repo. Die Lücken sind real, nicht gerechtfertigt und bewusst schließbar.

---

## 2. Architekturdiagnose

### 2.1 Aufbau der Testlandschaft (gemessen 2026-12-12)

| Ebene                      | Ort                                                                                                                                                                                | Dateien                           | Inhalt                                                                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit / Komponente          | `lib/**`, `components/**`, `store/**`, `app/**`                                                                                                                                    | 347 .test.ts/.tsx (Vitest, jsdom) | Domänenlogik, Geometrie, UI-Komponenten, Store, Hooks                                                                                                      |
| Referenz / Differential    | `test/reference/` (rm1–rm5, differential.test.ts)                                                                                                                                  | 6                                 | Unabhängige Nachrechnung der sicherheitsrelevanten Formeln (Spannungsfall, Amperage, Kurzschluss, AC-Schutz, Energie/Peukert)                              |
| Invarianten-Gates          | `test/invariants/` (determinism-metamorphic, electrical-invariants, failure-record, mutation-critical, oracle-crosscheck, reachable-compliant, silent-pass-gate, verdict-snapshot) | 8                                 | G4 (kritische Mutanten), G6 (kein stilles UNVERIFIABLE→PASS), G5 (Verdikt-Snapshot), Orakel-Kreuzprobe, elektrische Invarianten, metamorpher Determinismus |
| Property-Based             | `test/properties/` (routing-fuzz, routing-properties) + `lib/vde-properties.test.ts`                                                                                               | 3                                 | Eingabe-Fuzzing, Routing-Invarianten, G1–G7 VDE-Physik (300–500 Runs/Property)                                                                             |
| End-to-End                 | `tests/e2e/`                                                                                                                                                                       | 29                                | Browser-Flows gegen den gebauten Static Export (desktop-1440, tablet-768, mobile-375, touch-pixel5)                                                        |
| Regression / Golden Master | `scripts/regression/`, `scripts/goldenmaster/`, `knownPlans/`                                                                                                                      | –                                 | Byte-identische Golden-Masters + 15 Regressionsszenarien + Ratchet                                                                                         |
| CI/Gates                   | `.github/workflows/` (quality.yml, ci.yml, deploy.yml, routing-diagnostic.yml, baselines.yml)                                                                                      | 5                                 | Lint, Typecheck, Coverage-Gate für `lib/**`, Golden Master, Perf, Routing-Audit, Build, E2E, a11y, Visual                                                  |

### 2.2 Stärken

- **Unabhängige Referenzmodelle** sind echte unabhängige Implementierungen (rm1–rm5) und importieren nicht die Produktivfunktion; das Differential-Gate vergleicht numerisch. Das ist die wichtigste architektonische Stärke.
- **Golden Masters mit exakten Hashes + Regression-Snapshots** sichern Byte-Identität über Referenzpläne — stark.
- **Ratchet** (I1=I2=I3=0 in `finalValidationRatchet.ts`) + `silent-pass-gate.test.ts` (G6) + `verdict-snapshot.test.ts` (G5) schützen vor "sieht besser aus, ist aber schwächer".
- **Oracle-Crosscheck** (`scripts/verification/routing/oracle/`) prüft I1/I2/I3 mit naiver, separater Geometrie — echte Kreuzprobe.
- **Determinismus**: Doppellauf + Prozess-Restart + Reihenfolge-Umkehr.
- **Ehrlichkeits-Gates**: `mutation-critical.test.ts` (G4) und `silent-pass-gate.test.ts` (G6).

### 2.3 Schwächen der Struktur

- **Test-Struktur ist historisch gewachsen, nicht radikal**: 347 Vitest-Dateien verteilt über `lib/`, `components/`, `store/`, `scripts/`, `test/` — konventionell, aber breit.
- **Jede Gattung mit unterschiedlicher Haltbarkeit**: Golden-Masters (byte-identisch, teuer), Property-Tests (festes Seeding), E2E (relativ schwach) — gut ausgewogen, aber ohne verbindliches "wer prüft was" im Code.
- **Coverage-Excludes**: `lib/planner/**`, `lib/routing/gpu/**`, `lib/routing/diagnostic/**` aus dem Coverage-Gate ausgeschlossen (config-kommentiert; GPU-Exclude verweist auf Mission-Policy §5′-3, Diagnostik-Exclude wird im Kommentar **nicht** begründet).
- **`.ts`-Excludes in `test:coverage`**: failure-record/oracle-crosscheck/routing-fuzz/routing-properties (4 Dateien) laufen in `npm run test:coverage` (und damit im CI-Gate) nicht; lokal `npm test` laufen sie.
- **E2E-Unebenheiten**: Mobile/Touch nur selektiv; autark-auto-wire-routing ist `--project=desktop-1440` (Viewport-spezifisch).
- **Benchmark-Quantität**: 5 `*.bench.ts`-Dateien, 13 `.ts`-Dateien insgesamt in `benchmarks/`.

---

## 3. Kritische Findings

### K-1 (Critical) — 20-cm-Regel nicht an der Grenze abgesichert (komponenten-level)

- **ID:** TEST-ARCH-001
- **Schwere:** Critical
- **Dateien/Zeilen:** `components/edges/CableEdge.tsx:350-390` (20-cm-Regel-Komplex); `lib/electrical.ts:120-155` (FUSE_MAX_UNPROTECTED_LENGTH_M = 0.2; `FUSE_MAX_UNPROTECTED_SOURCE`); Tests `components/edges/CableEdge.test.tsx` (Grenze 0.2 m, Linie 722; 0.15 m, Linie 744; 0.5 m, Linie 706/753)
- **Sachverhalt:** Die Sicherungs-Grenze (0,2 m — Camp-interne **Planungsvorgabe**, s. unten; bewusst dokumentierte Schwelle, **nicht** als strengere Alternative zur Small-Craft-Referenz ausgewiesen — 200 mm ist **weniger** streng als 175 mm) wird in `collectEdgeErrors` nur bei `0.2` (kein Befund — inklusiv), `0.15` (kein Befund) und `0.5` (befunden) geprüft. Kein Test deckt 0,2–0,3 m ab.
- **Normzitat — präzisiert (4-Weg-Trennung):**
  - **Historische normative Quelle:** **ISO 10133:2000 §8.1** (Small Craft, extra-low-voltage DC; "… within 200 mm of the source of power") — 200 mm. Status: **zurückgezogen** (ISO 10133:2000, Edition 2, zurückgezogen am 2012-12-11; durch ISO 10133:2012 ersetzt — das seinerseits am 2020-12-14 zurückgezogen und durch ISO 13297:2020 ersetzt wurde; siehe ISO-Katalog).
  - **Aktuelle Small-Craft-Referenz:** **ISO 13297:2020** (5th edition, 2020-12) — Clause 8 behandelt Batteriesysteme; **Clause 12.1 behandelt DC-Überstromschutz und nennt 175 mm**. Die 5th edition cancels/replaces ISO 13297:2014 und ISO 10133:2012. **Amendment 1:2022** (`ISO 13297:2020/Amd 1:2022`) — öffentlich zugängliche Vorschau (SIST, 2022-09) liegt vor; ändert **kein** Clause der Norm 12.x — siehe unten (K-11/S-1).
  - **Camp-interne Planungsvorgabe:** **0,2 m** (`FUSE_MAX_UNPROTECTED_LENGTH_M = 0.2`, `lib/electrical.ts:151`) — eine bewusst dokumentierte Schwelle, identisch mit dem historischen ISO-10133:2000-Wert (200 mm), **gegenüber** der aktuellen Small-Craft-Referenz (175 mm) **weniger streng**, nicht als Camper-anwendbarer Normbeleg belegbar. ABYC E-11 §11.10.1.1.1 (7 in = 178 mm) ist eine weitere Small-Craft-Quelle (siehe Caveat unten). Die Schwelle ist ausdrücklich als **dokumentierte unveränderte Planungsvorgabe** in `lib/electrical.ts` beschrieben, nicht als Camper-anwendbarer Normbeleg.
  - **Tatsächliche Anwendbarkeit auf Camper:** **nicht nachgewiesen**. DIN VDE 0100-721 **nennt keine konkrete Länge** für das Überstrom-Schutzorgan — sie darf **nicht** als Quelle einer konkreten 200-mm-Regel ausgewiesen werden. Die Spec `2026-11-03-camp-designsprache-design.md:391` klassifiziert 200 mm explizit als **übertragenen Orientierungswert** aus dem Small-Craft-Bereich.
  - **Amendment 1:2022 — verifizierte Änderungsumfang (Vorschau-PDF, SIST, 2022-09):** Clause 2 (normative reference: ISO 10240:2019 wird entfernt; IEC 60309-2:1999 → 2021); Clause 23.1 (IEC 60309-2:1999 → 2021); Figure D.1 l), Key 9 (IEC 60309-2:1999 → 2021); Annex B (erste Paragraph entfernt: "There shall be an owner's manual in accordance with ISO 10240:2019"; zweiter Paragraph ersetzt durch neue Owner's-Manual-Anforderung mit Wiring-Diagram + Sicherungs-/Unterbrecher-Details + Individual-Power-Source-Daten + Wartungs-/Betriebs-Anleitungen; abschließender Hinweis "Requirements for craft's owner's manuals are provided in ISO 10240"); Bibliography (ISO 10240 hinzugefügt). **Keine** Änderungen an Clause 12 / Clause 12.1 (DC-Überstromschutz, 175 mm), Annex E oder Clause 13. Das Amendment ändert die 175-mm-/200-mm-Höhe nicht.
  - **Grenzen der Vorschau-Verifikation:** die öffentliche Vorschau (SIST, ~2 Seiten) zeigt nur die Amendment-Änderungen — nicht den vollständigen Base-Stand (Clause 12.1 im Original). Der 175-mm-Verweis der Base-Norm ist aus dem öffentlichen 5.-Edition-Verweis (Clause 12.1) dokumentiert; der Amendment-Text bestätigt die Unverändertheit von Clause 12.1 nicht wörtlich (explicit "kein Kommentar" in den Änderungen, keine Clause-12.x-Berührung). ABYC E-11-Tabelle (178 mm vs. 175 mm) variiert in verschiedenen Ausgaben.
- **Korrekturbedarf (Dokumentation, keine Produktionsdatei-Änderung):** Der Produktions-Comment in `lib/electrical.ts:120-155` (und die strukturierte Quellenzeile `FUSE_MAX_UNPROTECTED_SOURCE` in derselben Datei) trägt weiterhin die veraltete ISO-13297-§8.1-Zitation als Quelle der 200-mm-Zahl und nennt Amendment 1:2022 nicht — siehe **K-11**.
- **Nachweis:** Mutationsversuch — `FUSE_MAX_UNPROTECTED_LENGTH_M * 1.5` (0,3 m) in `CableEdge.tsx`: volle Coverage-Suite grün: **343 Files, 4503 passed, 1 skipped, 0 failed, Coverage-Gate grün** (gemessen in isoliertem Worktree `/tmp/mutation/camp2`; das Worktree-Verzeichnis wurde danach entfernt) Reproduktion: `git worktree add` auf `dd89e18`, Zeile ersetzen, `npm run test:coverage` ausführen.
- **Auswirkungen:** Ein echter Refactor, der die Regel von 0,2 m auf 0,3 m abschwächt, lässt die grüne CI ohne Warnung durchgehen und schützt die "ungeschützte Leitung ab Batteriepol"-Regel nicht mehr — ein realer Brand-/Schutzfall (in Abwesenheit einer direkt anwendbaren Camper-Norm).
- **Maßnahme:** Boundary-Tests an 0,21 m (Pflichtbefund) und 0,19 m (zulässig) in `components/edges/CableEdge.test.tsx`; zusätzlich Mutation G4 für diese Zeile in `test/invariants/mutation-critical.test.ts` aufnehmen.

### K-2 (Critical) — Chat-Rate-Limiter vollständig unbewiesen

- **ID:** TEST-ARCH-002
- **Schwere:** Critical
- **Dateien/Zeilen:** `app/api/chat/route.ts:58-103` (`RATE_LIMIT_MAX_KEYS` = 2000, `RATE_LIMIT_GLOBAL_MAX` = 120, Fenster 60 s, Max 10 Requests); `route.ts:94-96` (NODE_ENV-test-Bypass); `route.ts:389-395` (429-Fehlerweg); Tests `app/api/chat/route.test.ts` (22 Tests, keine Rate-Limiter-Prüfung)
- **Sachverhalt:** `checkRateLimit()` ist in der Testumgebung per `process.env.NODE_ENV === 'test'` **deaktiviert** (`route.ts:94-96`). Damit ist der gesamte abuse-Schutz — pro-IP (10/min), globales Fenster (120/min), Prune bei 2000 Schlüsseln — durch null Tests abgedeckt. `app/api/chat/route.test.ts` mocked `ai` und `lib/db` komplett und deckt 429/retry-After nicht ab.
- **Nachweis:** Mutationsversuch — Rate-Limit-Logik vollständig ersetzt (`return { allowed: true, retryAfter: 0 }`): `npx vitest run app/api/chat/route.test.ts` → **22/22 bestanden** (gemessen 2026-12-12 in isoliertem Worktree auf `dd89e18`).
- **Auswirkungen:** Der KI-Endpunkt (Serverless-Deploy über `NEXT_PUBLIC_CHAT_API_URL`) kann von einem Angreifer unbounded belastet werden; der 429-Pfad ist blind. Angriffe führen zu echten Kosten beim Betreiber.
- **Maßnahme:** `checkRateLimit` als exportierte, testbare Funktion auflösen (oder den NODE_ENV-Bypass durch eine explizite Deaktivierungs-Option ersetzen, die in Tests explizit geprüft werden kann). Tests: >10 Anfragen eines IP → 429; globales Fenster >120 → 429; Prune >2000 Schlüsseln; Retry-After-Format.

### K-3 (Low) — `not_applicable`-Grenze in `evaluateCableProtection` unbewiesen

- **ID:** TEST-ARCH-003
- **Schwere:** **Low** (neu bewertet — ursprünglich High)
- **Dateien/Zeilen:** `lib/electrical.ts:846` (`if (ib === 0 && ratedCurrent === 0 && iz === 0)`); `lib/electrical.ts:715-760` (Semantik-Komentar)
- **Sachverhalt:** Kein Test prüft die `not_applicable`-Grenze isoliert: `ib === 0 && ratedCurrent === 0 && iz === 0`. Kein Test prüft auch das `satisfied`-Ergebnis bei `ib = 0` mit gesetztem Organ und Iz.
- **Consumer-Trace (gemessen 2026-12-12):**
  1. `components/edges/CableEdge.tsx` — **nur** `coordination.violations.includes('ib-over-in')` (Zeile 327). `.status`/`.severity` werden nicht gelesen.
  2. `lib/verify/ampacity.ts` — **nur** `.violations.includes(...)` (Zeilen 567 `'ib-over-iz'`, 629 `'ib-over-in'`, 645 `'in-over-iz'`). `.status`/`.severity` nicht gelesen.
  3. `scripts/verify/explainCableCurrent.ts` — Konsolenausgabe (Debug-Skript): `.status`/`.severity` als Text. Keine Tests greifen auf diese Ausgabe zu.
  4. `useLiveValidation.ts` (die Live-Aktivität der Warnzentrale) liest **nicht** `evaluateCableProtection` — sie liest collectEdgeErrors-artige Findungen (`validationSeverityOf`/`validationStatusOf` in `lib/verify/events.ts`, nicht die Verdikt-Semantik).
  5. `electricalGraph/currentFlow` (*, `currentFlow.regression.test.ts`, `currentFlow.split.test.ts`, `currentFlow.concurrency.test.ts`), `verify/protection.ts`, `verify/pipeline.ts`, `electrical-invariants.test.ts:610`, `silent-pass-gate.test.ts`, `verdict-snapshot.test.ts`, `voltageDrop.test.ts` — alle importieren `evaluateCableProtection` nicht (Status kommt aus `lib/verify/events.ts`-Ableitung).
- **Nachweis (strikt getrennt):**
  - **Historisches Mutationsexperiment** (Tatzeit, isolierter Worktree): `&&` → `||` bei der `not_applicable`-Grenze (`lib/electrical.ts:846`) → **SURVIVED**; **173 Tests** bestanden (8 Dateien). Das Mutationsexperiment wurde **nicht** erneut ausgeführt (Worktree entfernt).
  - **2026-12-12 re-count, kein Re-Run:** derselbe 8-Dateien-Scope (electrical, protection, pipeline, useLiveValidation, electrical-invariants, silent-pass-gate, verdict-snapshot, voltageDrop) enthält **224 Tests** — das ist ein **Test-Scope-Zähler** (Anzahl der Tests im Scope), **keine** Mutationsausführung; bei 10 Dateien (zusätzlich `currentFlow.regression.test.ts` + `currentFlow.split.test.ts`): **245 Tests**, ebenfalls Zählung.
  - Konsequenz: das historische «SURVIVED» (173 Tests) ist das einzige K-3-Mutationsergebnis; die 224/245-Zahlen sind **nicht** Mutationsergebnisse.
- **Warum Low und nicht High:** Die Mutation ändert nur das Status-Enum ('satisfied' → 'not_applicable') und die Debug-Ausgabe; alle Produktions-Nutzer lesengeprüft ausschließlich `.violations`, die die Mutation nicht verändert. Keine Safety- oder Routing-Entscheidung hängt von `status === 'not_applicable'` ab. Die Grenze bleibt fachlich eigenständig (Semantik-Konsistenz der Verdikt-Pipeline), ist aber **nicht sicherheitsrelevant**. Empfehlung: Boundary-Tabelle als ehrliche Dokumentation (P2), kein Safety-Blocker.
- **Maßnahme:** Boundary-Tabelle (ib ∈ {0, >0, null}, ratedCurrent ∈ {0, null, >0}, iz ∈ {0, null, >0}) mit explizitem status/severity in einer eigenen Suite — ehrliche Dokumentationssicherheit, keine Blocker.

### K-4 (High) — Deploys skippen die PR-only-Routing-Verifikation (Orakel, Property/Fuzz, Failure-Records, Replay, Determinismus, Autark-E2E)

- **ID:** TEST-ARCH-004
- **Schwere:** High
- **Dateien/Zeilen:** `.github/workflows/quality.yml:189-196` (M-13-Schritt mit `if: github.event_name == 'pull_request'`); `.github/workflows/deploy.yml` (aufruft `quality.yml` via `workflow_call` auf `push` zu `main`)
- **Sachverhalt:** Für PRs läuft `ci:verify-routing` (oracle-crosscheck + properties + fuzz + failure-records + replay + determinism:process + autark-routing) als **PR-only**-Schritt. Deploys auf `main` rufen dieselbe `quality.yml` auf, skippen aber den M-13-Schritt (`if: github.event_name == 'pull_request'`). Die 4 erweiterten Testdateien (failure-record/oracle-crosscheck/routing-fuzz/routing-properties) sind in `test:coverage`/lokal `npm run test:coverage` ausgeschlossen (siehe K-6) und laufen laut quality.yml nur im PR-only-M-13-Schritt.
- **Nachweis:** statische Analyse der Workflow-Dateien (`quality.yml:189-196`, `ci.yml:8-30`, `deploy.yml:22-26`) + `quality.yml`-Kommentarzeile 145-146 ("Die M-13-only Oracle-/Property-/Fuzz-/Failure-Record-Dateien sind hier ausgeschlossen und laufen gebündelt im PR-only Schritt unten") + **GitHub-Dokumentation zu wiederverwendbaren Workflows:** `github.event_name` ist das ursprünglich auslösende Ereignis des **aufrufenden** Workflows (nicht des `workflow_call`-Objekts). Daher:
  - `ci.yml` (`on: pull_request`) → `github.event_name == 'pull_request'` → **M-13 läuft bei Pull Requests**.
  - `deploy.yml` (`on: push` zu `main`) → `github.event_name == 'push'` → **M-13 wird übersprungen**.
    Die 4 erweiterten Testdateien (failure-record/oracle-crosscheck/routing-fuzz/routing-properties) sind in `test:coverage`/lokal `npm run test:coverage` ausgeschlossen (siehe K-6) und laufen ausschließlich im PR-only-M-13-Schritt.
- **Effekt hängen von durchgesetzten Merge-Regeln ab:** Ob Deploys überhaupt auf PRs begrenzt sind, entscheidet die tatsächliche Branch-Protection-Regel (K-5, nicht live verifiziert). Abwesenheit der Pflichtprüfung bedeutet, dass Routing-Regressionen, die nur in M-13 auffallen, auch ohne grünen Qualitätsgate ausgeliefert werden können.
- **Namens-Kollision (identifiziert, nicht behoben):** `BRANCH-PROTECTION-SETUP.md:35` und `RELEASE-GATES.md:42` nennen mit "M-13" das **Security-Lockfile-Gate** (`ci:verify-lockfile-gate`, unconditional); `quality.yml` nennt mit "M-13" die **Routing-Verifikation** (PR-only). Zwei Gates, ein Name — dieser Befund ist als **identifiziert, nicht behoben** zu bezeichnen. Der zitierte Doc-Satz in `ENGINEERING-QUALITY-ROADMAP.md:110` ("Nur M-1–M-5, M-13, M-15 laufen im CI") ist gegenüber dem aktuellen `quality.yml` auch **stale** (M-6…M-15 laufen dort). Empfehlung: Doc-Entkopplung (Doc entscheidet "M-13 = Lockfile"; Workflow-Schritt wird z. B. "M-13 PR-Routing" oder "Routing-Verification" genannt), kein Parameter-Änderung in Produktion.
- **Auswirkungen:** Die schwerste Verifikations-Suite (Orakel-Kreuzprobe + Properties + Fuzz + Replay + Determinismus + Autark-E2E) ist nur PR-only; Deploys auf `main` liefern gegen eine schwächere Messlatte aus. Routing-Regressionen, die nur bei 250-Knoten-, Prozess-Determinismus- oder Autark-Tests auffallen, sind per Deploy unbemerkt.
- **Maßnahme:** M-13-Step in `quality.yml` ohne `pull_request`-Filter laufen lassen (oder explizit dokumentieren, dass Deploys nur den Kern-Gate verwenden, und DoD/PR-3/PR-5 entsprechend anpassen).

### K-5 (High — nicht live verifizierbar) — Branch Protection / Required Status Checks

- **ID:** TEST-ARCH-005
- **Schwere:** High (Status der Anforderung: Soll-Ist-Lücke; Beweisung offen)
- **Dateien/Zeilen:** `docs/engineering/DEFINITION-OF-DONE.md:52-54` (PR-3/PR-5); `docs/ci/BRANCH-PROTECTION-SETUP.md`; `docs/ABschlussbericht_PR604.md:196` (O-06 — "Merge ohne grünes Gate möglich")
- **Sachverhalt:** Branch-Protection ist in den DoD- und Setup-Dokumenten als "geplant, noch nicht aktiv" bezeichnet (PR-3 "geplant, noch nicht aktiv in GitHub"). Der tatsächliche GitHub-Zustand ist hier **nicht verifiziert**: die API-Abfrage `GET /repos/CAZE7/Camp/branches/main/protection` antwortet 403 (`Resource not accessible by integration`). Kein Administrator-Zugriff aus diesem Audit. Die Anforderung, die DoD PR-3/PR-5 formuliert ("Required Status Checks mit M-1…M-15 + `e2e` + `visual` als Required Checks"), ist daher nicht als erfüllt oder als konfiguriert zu belegen.
- **Nachweis:** DoD-Zitat + 403-API-Antwort (siehe A-2). Keine Code-Beweise.
- **Auswirkungen:** Dokumentiertes Soll ("Merge erst nach grünem Gate") vs. unklarer Ist-Zustand — die "Merge-Gates" sind nicht als harte Enforcement belegbar.
- **Maßnahme:** `gh api repos/CAZE7/Camp/branches/main/protection` als Repo-Admin/-Owner prüfen (bzw. UI-Kontrolle), regelmäßige Prüfung der Required Status Checks; die DoD-Einträge PR-3/PR-5 erst umschreiben, wenn die Regel nachweisbar ist.

### K-6 (Medium) — coverage-Excludes unklar

- **ID:** TEST-ARCH-006
- **Schwere:** Medium
- **Dateien/Zeilen:** `vitest.config.ts:31-45` (coverage.exclude: `lib/planner/**`, `lib/routing/gpu/**`, `lib/routing/diagnostic/**`); `package.json` test:coverage (4 Dateien ausgeschlossen: failure-record/oracle-crosscheck/routing-fuzz/routing-properties)
- **Sachverhalt:** GPU-Exclude ist dokumentiert (Mission-Policy §5′-3); der Diagnostik-Exclude wird im Kommentar nicht begründet und `lib/routing/diagnostic/**` hat 78 Tests, die in Coverage unsichtbar bleiben. Die 4 ausgeschlossenen Dateien laufen in `npm run test:coverage` (und damit in CI) nicht.
- **Nachweis:** config-scan.
- **Auswirkungen:** Coverage-Zahlen überschätzen den Schutz in Diagnostik; teure Testdatei-Ausnahmen sind nicht mit der Coverage-Messlatte abgestimmt.
- **Maßnahme:** Diagnostik-Export in die Gates aufnehmen oder mit begründetem Ablaufdatum ausschließen; `test:coverage`-Exclusions-Liste in quality.yml dokumentieren.

### K-7 (Medium — korrigiert: begrenzter Scope) — Chat: keine Timeout-/Abbruch-/Streaming-Fehler-Tests

- **ID:** TEST-ARCH-007
- **Schwere:** Medium (korrigiert — ursprünglich "keine Fehler-/Timeout-/Abbruch-Tests")
- **Dateien/Zeilen:** `app/api/chat/route.ts:378-411` (RAG/BOM-try-catch); `app/api/chat/route.ts:487-500` (streamText ohne try/catch); `app/api/chat/route.test.ts` (22 Tests)
- **Sachverhalt (korrigiert):** Es existieren bereits 3 DB-/Embed-Fehlerpfade in `route.test.ts`: `pool.connect`-Reject (linie 111, erwartet 200 + graceful fallback + console.error), embed-Reject (linie 146), DB-Query-Reject (linie 236). Damit ist "keine Fehler-Tests" **falsch**; verbleiben:
  1. **Kein Timeout-/Abbruch-Test** für den RAG-/embed-/DB-Pfad (z. B. `embed` hängt → Handler bricht nie ab).
  2. **Kein Stream-Failure-Test**: `streamText` und `convertToModelMessages` werden **nicht** in try/catch gewrapt — ein synchroner Fehler (z. B. SDK-Init-Fehler) läuft als unbehandelte Promise-Rejection / 500 durch, ohne JSON.
  3. **Kein Upstream-429/Upstream-Down-Test** für embed/streamText (Rate-Limit-Hürden der AI-Provider, Netzwerk-Fehler).
  4. **Kein Memory-/Stresstest** für den 30-s-Timeout-Pfad (`maxDuration: 30` im Route-Header).
  5. Die Rate-Limiter-Tests fehlen (siehe K-2).
- **Nachweis:** statisch (grep + vollständige test-Erfassung: `route.test.ts` deckt nur Validierung/BOM/Validierungs-Input ab; keine Timeout-/Abort-/Streaming-/Upstream-Tests). **Kein Mutationsversuch** für diese Fehlerklasse — K-7 bleibt als statisches Finding gekennzeichnet.
- **Auswirkungen:** Upstream-Ausfälle (Timeout, 429, Netzwerk) führen zu unklarem UX (Leere Streams, 500 ohne JSON) ohne entdeckbare Tests.
- **Maßnahme:** Tests für abort/timeout (embed-hängt-Pfad), Stream-failure (streamText-throw → 500), Upstream-429, Memory-Stresstest.

### K-8 (Medium) — E2E-Abdeckung: Project-File / Recovery / Import-Export

- **ID:** TEST-ARCH-008
- **Schwere:** Medium
- **Dateien/Zeilen:** `tests/e2e/project-file.spec.ts` (3 Tests), `tests/e2e/recovery-snapshots.spec.ts` (1 Test), `tests/e2e/persistence.spec.ts` (3 Tests) — alles auf `./out` Static Export
- **Sachverhalt:** Import/Export (Projektdatei rund hin- und her) und Recovery-Snapshots sind in Browser-E2E nur dünn abgedeckt.
- **Auswirkungen:** Projektdateien können in der UI nicht sinnvoll in eingebundenen Browser-Tests manipuliert werden — Import-/Export-/Restore-Flow ohne E2E-Beleg für Edge-Cases/Fehler.
- **Maßnahme:** Weitere E2E-Szenarien: Projektdatei-Import → fehlerhafter Import → store-Recovery-Snapshot-Restore.

### K-9 (Low) — Die eine skipped Test-Identität ist identifiziert

- **ID:** TEST-ARCH-009
- **Schwere:** Low
- **Dateien/Zeilen:** `tests/scale/plannerScale.test.ts:112` (`const RUN_EXPENSIVE_250 = process.env.SCALE_250 === '1'`); `tests/scale/plannerScale.test.ts:183-207` (`const expensive = size !== 250 || RUN_EXPENSIVE_250`; `it.runIf(expensive)`)
- **Sachverhalt:** Die 1 skipped Test-Identität (aus `npm test` **347 Files, 4569 passed, 1 skipped**) ist:
  **`tests/scale/plannerScale.test.ts` — "V2-SCALE: Plan mit 250 Knoten" — "Routing verletzt keine harte Invariante (I1/I2/I3 = 0)"**. Der Test ist per `it.runIf(expensive)` auf `SCALE_250=1`-Umgebungsvariable konditioniert (`RUN_EXPENSIVE_250 = process.env.SCALE_250 === '1'`); ohne die Variable ist `size 250` zu teuer und wird übersprungen. kein weiterer Skip gefunden.
- **Nachweis:** `npx vitest run --reporter=verbose` (2026-12-12): der einzige `↓`-Zeilen-Treffer ist dieser Test. Konsistent mit Code-Erfassung: `tests/scale/plannerScale.test.ts` ist die einzige Datei mit `process.env`-Gate für einen Test (gem. grep: keine `.skip`/`.skipIf`/`.only` in Vitest-Dateien).
- **Auswirkungen:** Keine Test-Blindness; die 250-Knoten-Invarianten-Falle ist fachlich begründet (250-Knoten-Routing braucht 60–120 s) — dokumentierte, bewusst ausgeschaltete Expensive-Variante. Hinweis für Audit-Doku statt Finding.
- **Maßnahme:** keine Code-Änderung nötig; Dokumentation der Skip-Bedingung in Doku/README ist hilfreich (siehe Appendix A).

### K-10 (Low) — Visual Gate nicht blockierend (by design)

- **ID:** TEST-ARCH-010
- **Schwere:** Low (bekannt/dokumentiert)
- **Dateien/Zeilen:** `.github/workflows/quality.yml` visual Job (`continue-on-error: true`)
- **Sachverhalt:** Pixel-Baseline-Gates melden, blockieren nicht. Bekannt/verstanden.
- **Auswirkungen:** kein Hard-Stop bei UI-Drift. In Ordnung für bewusst weiches Gate, aber nicht "Absicherung der UI".
- **Maßnahme:** keine (bekannt); optional Risk-Review-Formel für UI-Änderungen.

### K-11 (Medium) — Produktions-Kommentar + Maschinen-Quellenzeile tragen veraltete Normzitat

- **ID:** TEST-ARCH-011
- **Schwere:** Medium (doc/source-string defect; nicht sicherheitsrelevant für Tests, aber verfälscht Benutzer-/Audit-sichtbare Normherkunft)
- **Dateien/Zeilen:** `lib/electrical.ts:120-150` (Comment) und `lib/electrical.ts:154-155` (`FUSE_MAX_UNPROTECTED_SOURCE`)
- **Sachverhalt:** Der Comment behauptet, die konkrete 200-mm-Zahl stamme aus **ISO 13297:2020 §8.1** (Small Craft):
  1. ISO 13297:2020 Clause 8 behandelt Batteriesysteme; **Clause 12.1** ist die DC-Überstromschutz-Norm-Stellung — dort 175 mm (veröffentlichte Fassung). Die 200-mm-Zahl stammt aus **ISO 10133:2000 §8.1** (historischer Normbeleg).
  2. Amd 1:2022 wird weder erwähnt noch geprüft — die offizielle Abänderung ist öffentlich in der Vorschau dokumentiert (SIST, 2022-09); sie ändert keine Clause der Norm 12 (DC-Überstromschutz) und betrifft nur Referenzen (IEC 60309-2:1999 → 2021) und Annex B (Owner's Manual).
  3. DIN VDE 0100-721 wird (implizit) als Quelle einer konkreten 200-mm-Regel ausgewiesen — sie benennt **keine** Länge und ist daher **nicht** die richtige Quelle.
  4. Die strukturierte Quellenzeile `FUSE_MAX_UNPROTECTED_SOURCE` ('ISO 13297:2020 §8.1 (200 mm, Small Craft); ABYC E-11 §11.10.1.1.1 (7 in = 178 mm)') übernimmt dieselbe falsche Zitation — sie wird in strukturierten Fehlermeldungen (UX-001) angezeigt.
- **Nachweis:** statische Komentierung-Auslesung (Code-Erfassung; keine Verifikation am deklarierten Norm-Dokument). G1-Empfehlung folgt aus dem K-1-Normzitat.
- **Auswirkungen:** Falsche Norm-Herkunftsweisung im Quellcode und in strukturierten Fehlermeldungen; Audit/Design-Teams und User iterieren auf derselben veralteten Quellenlage — verfälscht die K-1-Verteidigung (siehe K-1).
- **Maßnahme:** Comment + Quellenzeile in `lib/electrical.ts` mit der 4-Wege-Trennung revidieren (Historische Quelle ISO 10133:2000 §8.1 = 200 mm, zurückgezogen 2012-12-11; aktuelle Small-Craft-Referenz ISO 13297:2020 Clause 12.1 = 175 mm, Amd 1:2022 nicht ändernd für diese Clause; Camp-interne Planungsvorgabe 0,2 m explizit benennen; Anwendbarkeit auf Camper offen lassen). Produktionsdatei wurde in diesem Auftrag **nicht verändert** (Auftrag-Kante: nur der Audit-Bericht); die Berichtslücke wird hier dokumentiert.

---

## 4. Testqualitätsanalyse

### 4.1 Repräsentative Stichprobe und Befund

**Gut:** `lib/electrical.test.ts`, `lib/vde-properties.test.ts`, `test/reference/differential.test.ts`, `test/invariants/*`, `scripts/goldenmaster/*`, `components/edges/CableEdge.test.tsx`, `tests/e2e/*.spec.ts` (Flow-Schwerpunkt).

**Schwachpunkte:**

| Bereich                                | Test                                                | Befund                           | Haus-Feedback                                          |
| -------------------------------------- | --------------------------------------------------- | -------------------------------- | ------------------------------------------------------ |
| Chat Rate-Limit                        | `app/api/chat/route.test.ts`                        | 0 Rate-Limit-Tests (K-2)         | sehr schwacher Bereich                                 |
| 20-cm-Regel Grenze                     | `components/edges/CableEdge.test.tsx` (722/744/753) | 0.2, 0.15, 0.5 (nicht 0.2–0.3)   | Grenze unbewiesen (K-1)                                |
| not_applicable                         | `lib/electrical.test.ts`                            | kein Test mit ib=0/Organ/iz null | Grenze unbewiesen (K-3)                                |
| `useDashboardMetrics.test.ts`          | 36 Tests                                            | gute Kanten-Testdeckung          | ok                                                     |
| `usePlannerActions.test.ts`            | 5 Tests                                             | dünn für AutoWire-Aktionen       | ok aber schwach                                        |
| `components/nodes/*.test.tsx`          | ~21                                                 | Render-Smoke                     | ok als UI-Smoke, schwach als Verhalten-Test            |
| `app/page.test.tsx`, `layout.test.tsx` | je 1-3 Tests                                        | textContent-Assertions           | ok als SEO-/Layout-Smoke, schwach als Verhaltensbeweis |

**Triviale Assertions (gemessen 2026-12-12: exakt 170 Aufrufe `toBeDefined()`/`toBeTruthy()` in Testdateien):**

- In SEO/Layout-/Seite-Smoke-Tests zutreffend (Inhalt vorhanden — fachlich sinnvoll).
- In kritischen Logik-Tests ungeeignet: `expect(value).toBeDefined()` beantwortet nicht die Frage "ist das Ergebnis fachlich korrekt?".

**Selbstreferenzielle Differential-Tests:** `test/reference/differential.test.ts` ist **stark**: Referenz-Modelle (rm1–rm5) deklarieren eigene Konstanten und Tabellen — keine Produktiv-Reuse. Gute Struktur.

**Mocks:**

- `route.test.ts` mocked `ai` und `lib/db` komplett. Angemessen für einen Endpunkt-Unit-Test — aber der Chat-Flow (Streaming, RAG, BOM-Extraktion, Rate-Limit, Fehlerpfade) wird vollständig mit Mocks abgedeckt; der "wahre" Fehlerfall (Upstream-Timeout) ist unbewiesen.
- `store/*.test.ts` mocken React Flow-Komponenten mit typisierten Hilfsmitteln (`test-helpers/reactflowMocks.ts`). Gut.

### 4.2 Repräsentative Qualitätsbewertungen (Testklassen)

| Typ                               | Beispiele                                                                                   | Aussagekraft                       |
| --------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------- |
| Refaktorierungs-Sicherheits-Tests | `lib/electrical.test.ts` (FUSE_MAP-Ableitung)                                               | mittel-hoch                        |
| Eigenschafts-basiert              | `lib/vde-properties.test.ts` (300-500 Runs)                                                 | hoch                               |
| Räumlich/Geometrie                | `scripts/routing/architecture.test.ts`                                                      | hoch (statisch)                    |
| Render-Smoke                      | `app/page.test.tsx`, `components/seo/*.test.ts`                                             | niedrig-mittel                     |
| Snapshot/Golden Master            | `scripts/goldenmaster/goldenMaster.test.ts`                                                 | hoch                               |
| E2E Flow                          | `tests/e2e/planner-flow.spec.ts`, `persistence.spec.ts`, `project-file.spec.ts`             | hoch                               |
| Visual-Regression                 | `tests/e2e/visual.spec.ts` (1 Spec), `visual-de.spec.ts` (3), `visual-de-pixel.spec.ts` (2) | niedrig-mittel + nicht blockierend |
| Invariant/Oracle                  | `test/invariants/oracle-crosscheck.test.ts`                                                 | hoch                               |
| Ratchet/Gates                     | `silent-pass-gate.test.ts`, `verdict-snapshot.test.ts`, golden-master                       | hoch                               |

---

## 5. Mutation-Testing-Ergebnisse

Gemessene Mutationsexperimente (isolierter `git worktree` auf `dd89e18`, `git worktree remove --force` nach dem Lauf; keine Änderungen im Hauptbaum — der Test-Scope lief ausschließlich in isolierten Worktrees). Alle Mutationen auf die Basisstand `dd89e189a` angewendet. **Kein Stryker** durchgeführt (nicht im Manifest); keine Stryker-Scores erfunden — nur gezielte Handpicks als "hätte die Testsuite einen realen Fehler gefunden?".

| #    | Mutation                                                              | Bereich                                      | Testscope                                                                                                                     | Ergebnis                                                                                                              |
| ---- | --------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| M-1  | `selectFuseSize`: größte (statt kleinste) zulässige Norm-Sicherung    | `lib/electrical.ts`                          | electrical + differential + groupFactors                                                                                      | **GECAPT** (electrical.test.ts:159)                                                                                   |
| M-2  | `Math.min(1, ambientFactor·…)`-Clamp entfernt                         | `lib/electrical.ts:672`                      | electrical + mutation-critical + differential                                                                                 | **SURVIVED** (mathematisch redundant — keine echte Fehlerklasse)                                                      |
| M-3  | `in-over-iz`-Check entfernt                                           | `lib/electrical.ts:765`                      | electrical + groupFactors + differential + verify                                                                             | **GECAPT** (10 Tests)                                                                                                 |
| M-4  | `thermalCrossSectionFor`: `1/DERATE_FACTOR` → `1/1.0` (kein Derating) | `lib/electrical.ts:362`                      | electrical + cableSizing + batterySizing + differential                                                                       | **GECAPT** (10 Tests)                                                                                                 |
| M-5  | `voltageDrop`: Faktor 2 → 1                                           | `lib/units.ts:463`                           | units + typecheck + differential                                                                                              | **GECAPT** (2 Tests)                                                                                                  |
| M-6  | Persistenz: Shape-Validierung entfernt (`isNodeShape`/`isEdgeShape`)  | `store/slices/persistence.ts:176`            | persistence + storage + rehydrate                                                                                             | **GECAPT** (1 Test)                                                                                                   |
| M-7  | Chat-Rate-Limiter komplett deaktiviert                                | `app/api/chat/route.ts:92-96`                | route.test.ts (22 Tests)                                                                                                      | **SURVIVED** (0 Tests) — K-2                                                                                          |
| M-8  | `classifyCollision` immer `none`                                      | `lib/routing/rules/collision.ts:136-142`     | invariants + collision + parity                                                                                               | **GECAPT** (4 Tests)                                                                                                  |
| M-9  | `validateFinalRouting` immer `VALID`                                  | `lib/routing/finalValidation.ts:181-182`     | finalValidation + ratchet + determinism-metamorphic + parity                                                                  | **GECAPT** (2 Tests)                                                                                                  |
| M-10 | `computeCurrentBudget`: größte (statt kleinste) Grenze                | `lib/electricalGraph/currentBudget.ts:79-80` | currentBudget.test.ts                                                                                                         | **GECAPT** (2 Tests)                                                                                                  |
| M-11 | 20-cm-Regel 0,2 m → 0,3 m                                             | `components/edges/CableEdge.tsx:390`         | CableEdge.test.tsx (37) + volle Suite                                                                                         | **SURVIVED** — **343 Files, 4503 passed, 1 skipped, Coverage-Gate grün** — K-1                                        |
| M-12 | `not_applicable`-Grenze `&&` → `\|\|` (OR statt AND)                  | `lib/electrical.ts:846`                      | electrical + protection + pipeline + useLiveValidation + electrical-invariants + silent-pass + verdict-snapshot + voltageDrop | **SURVIVED** — historisch 173 Tests (8 Dateien); 224/245 (8/10 Dateien) = 2026-12-12 Scope-Zählung, kein Re-Run — K-3 |

**Methodik-Anmerkungen:** M-1..M-6, M-8..M-10: scoped via `npx vitest run <scope>`; M-11: scoped + bestätigt (volle Suite gemessen). M-12: das historische Experiment war scoped (173 Tests, 8 Dateien); 2026-12-12 wurde der Scope **gezählt** (224/245), die Mutation **nicht** erneut ausgeführt — der Nachweis bleibt als In-Isolation-experiment (historisch) gekennzeichnet. M-11 wurde zusätzlich gegen die volle `npm run test:coverage`-Suite gefahren (**4503 passed, 1 skipped, 0 failed, Coverage-Gate grün**, 2026-12-12 gemessen in isoliertem Worktree). M-2 ist als "survived" bewusst nur als "mathematisch redundant" gekennzeichnet.

**Evidence-Mapping (korrigiert):**

| Finding | Mutation | Status                                                                                        |
| ------- | -------- | --------------------------------------------------------------------------------------------- |
| K-1     | M-11     | bewiesen (volle Suite grün mit Mutation)                                                      |
| K-2     | M-7      | bewiesen (22/22)                                                                              |
| K-3     | M-12     | bewiesen (historisch 173 Tests in 8 Dateien; 224/245 = 2026-12-12 Scope-Zählung, kein Re-Run) |
| K-4     | –        | statische Analyse der Workflow-Dateien                                                        |
| K-5     | –        | dokumentiert (kein Code)                                                                      |
| K-6     | –        | config-scan                                                                                   |
| K-7     | –        | statische Analyse (s. §3 K-7)                                                                 |
| K-8     | –        | statische Analyse                                                                             |
| K-9     | –        | Vitest-Verbose-Output + Code-Erfassung                                                        |
| K-10    | –        | Workflow-Dateien                                                                              |

**M-12-Bericht-Korrektur (strikt getrennt):** Das frühere "173 Tests, 8 Dateien" war das historische Mutationsexperiment (Tatzeit, isolierter Worktree) — **nicht reproduzierbar** auf diesem Branch als erneute Ausführung. Der Scope wurde 2026-12-12 **gezählt** (nicht erneut mutiert): **224 Tests in 8 Dateien** (electrical, protection, pipeline, useLiveValidation, electrical-invariants, silent-pass-gate, verdict-snapshot, voltageDrop) oder **245 Tests in 10 Dateien** (zusätzlich `currentFlow.regression.test.ts` + `currentFlow.split.test.ts`). Daraus folgt: das historische SURVIVED-Ergebnis (173 Tests) ist der einzige Mutationsnachweis für K-3 — die 224/245-Zahlen sind reine Scope-Zählungen ohne Mutationsexperiment.

**Warum die Struktur die Fehler nicht erkannt hat:**

- M-7: Der Rate-Limiter ist per Design in Testumgebung deaktiviert und hat keine eigenen Tests; der 429-Fehlerweg ist unbewiesen.
- M-11: Die 20-cm-Regel ist nur an 0,2/0,15/0,5 geprüft; die Grenze 0,2–0,3 wird nirgends abgedeckt. Das G4-Gate wurde auf diese Zeile nicht erweitert.
- M-12: Die `not_applicable`-Grenze ist über den Verdikt-Consumer nicht abgedeckt; der fachliche Schaden ist minimal (s. K-3).
- M-2: Redundant im Modell — nicht kein Coverage-Mangel.

**KEIN Stryker-Lauf** durchgeführt (nicht im Manifest); kein Stryker-basierter Score behauptet.

---

## 6. Kritische Coverage-Lücken

| Bereich                       | Kritikalität              | Testqualität                                          | Hauptlücke                                                                      | Priorität |
| ----------------------------- | ------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------- | --------- |
| Routing/Collision/Invarianten | Hoch                      | Hoch (golden, oracle, invariants)                     | Coverage-Exclude `diagnostic/**`; G4-Gute-Quote durch 4 ausgeschlossene Dateien | P2        |
| Elektrik/Sicherung/VDE        | Kritisch                  | Mittel-hoch (ref, invariants, G4)                     | not_applicable-Grenze, 20-cm-Grenze (K-1/K-3)                                   | **P0**    |
| KI/Chat-Endpunkt              | Mittel (Betreiber-Kosten) | Niedrig (Rate-Limit unbewiesen)                       | M-7 (K-2), K-7                                                                  | **P0**    |
| Persistenz/Migration          | Hoch                      | Mittel                                                | K-6 (test:coverage excludes)                                                    | P1        |
| Diagnostik/Routing-Diagnostik | Mittel                    | Mittel-niedrig (78 Tests, aber exclude from coverage) | Unsichtbar in Gates                                                             | P2        |
| E2E (Browser)                 | Hoch (Flow-Tests)         | Mittel (3 viewports, 2 Pixel-Specs)                   | Pixel-Gate nicht blockierend                                                    | P2        |
| Visual/Pixel                  | Niedrig                   | Schwach (1-3 Specs, nicht blockierend)                | Last mile — Visual-Gate hat keine Merge-Wirkung                                 | P3        |

**Coverage-Zahlen (gemessen 2026-12-12, Ziel: `lib/**` — Gate grün):**
Statements 95.92 % · Branches 90.64 % · Functions 97.72 % · Lines 97.66 % (Gate-Schwellen: Lines 90 / Branches 85 / Functions 90 / Statements 95 — überschritten). Alle Dateien: Statements 87.18 % · Branches 79.53 % · Functions 83.34 % · Lines 89.26 %.

Wichtig: **Coverage sagt nichts über korrekte Assertions** — K-1 und K-3 sind dafür Beispiele. Exemplarische Dateizahlen (gemessen 2026-12-12):

- `app/api/chat/route.ts`: 72.00 % Statements · 66.88 % Branches · 78.26 % Functions · 74.72 % Lines
- `lib/electrical.ts`: 97.89 % Statements · 93.49 % Branches · 100.00 % Functions · 98.83 % Lines
- `lib/units.ts`: 94.14 % Statements · 84.61 % Branches · 100.00 % Functions · 98.22 % Lines

**Nicht gedeckt / nicht vorhanden:**

- CAN-Bus/ISO-TP/ELM327/DoIP → **keine solche Funktionalität existiert im Repo**. Kein Nachweis, keine Abdeckung — bewusst aus dem Audit ausgeschlossen, ohne inventierte Abdeckung zu behaupten.
- Routing-Diagnostik (`lib/routing/diagnostic/`) → 78 Tests, aus dem Coverage-Gate bewusst ausgeschlossen (K-6).

---

## 7. CI/CD-Analyse

**Lokal (`npm test`):** alle 347 Dateien, ~4569 Tests, jsdom.

**Lokal (`npm run check`):** lint + format + typecheck (×2) + test:coverage — **nicht identisch mit CI**: dieselben 4 Dateien sind ausgeschlossen (failure-record, oracle-crosscheck, routing-fuzz, routing-properties).

**CI (quality.yml):** Install → Lint → Architecture Tests → Routing-Audit + Invariants → Golden Master + vde-properties → Regression → nodeSchema/edgeSchema/registry → warnsystem → persistence → format → typecheck → typecheck:tests → **Unit + Coverage (4 Dateien ausgeschlossen)** → **Sicherheitsgates G4/G6** (unconditional) → Perf-Gate → Routing-Audit (I1–I7) → Build → E2E-Gate (Functional, ohne Pixel) → **M-13 (PR-only)** → M-14 (a11y) → Visual-Gate (nicht blockierend).

**M-13-Konsolidierung (K-4):** Die Stelle, an der die PR-only-Suite läuft, heisst "M-13" — aber dieselbe Bezeichnung "M-13" bezeichnet in den Doku-Dateien (`BRANCH-PROTECTION-SETUP.md`, `RELEASE-GATES.md`) das **Security-Lockfile-Gate** (`ci:verify-lockfile-gate`, unconditional). Dasselbe Wort "M-13" bezeichnet in den Workflow-Dateien und in den Doku-Dateien zwei verschiedene Gates. **Identifiziert, nicht behoben** — empfohlene Doc-Entkopplung: Branch-Protection-Doc und RELEASE-GATES umbenennen ("M-13 = Security (Lockfile-Gate)") und Workflow-Schritt separat messen ("M-13 PR-Routing"/"Routing-Verification"). Die tatsächliche GitHub-Branch-Protection-Regel ist hier **nicht verifiziert** (403) — sie entscheidet manuell, welche Gates Pflicht sind.

**E2E-Gate (CI):** `--grep-invert "hält die Baseline"` — functional only. Pixel-Gate läuft als separater Job mit `continue-on-error: true` — bewusst, dokumentiert.

**Deploy-Pfad:** `deploy.yml` ruft `quality.yml` per `workflow_call` auf — identisch mit dem PR-Pfad, aber **ohne M-13** (PR-only). Laut GitHub-Dokumentation zu wiederverwendbaren Workflows ist `github.event_name` das ursprünglich auslösende Ereignis des **aufrufenden** Workflows: für `ci.yml` (`on: pull_request`) ist es `pull_request`, für `deploy.yml` (`on: push` zu `main`) `push`. Damit läuft M-13 sowohl in den PR- als auch in Branch-Protection-Guards (falls eingerichtet), aber **nicht** im Deploy-Pfad.

**Branch Protection:** DoD PR-3/PR-5 dokumentieren "geplant, noch nicht aktiv" — **nicht live verifiziert** (siehe K-5, A-2).

**Kontinuierliche Determinismus/Vergleich mit Lokal:**

- Lokal `npm test` führt alle Tests aus (inkl. der 4 ausgeschlossenen); CI test:coverage excludet 4.
- Vitest runs use fixed seeds (differential 20261105, routing-fuzz 25 seeds, routing-properties 120 seeds, fast-check numRuns 300–500) — deterministisch.
- Playwright-Retries: 1 in CI (nur für Diagnose), 0 lokal — deterministisch-im-Sinne-des-Gates.
- Visual-Gate: nicht blockierend, bewusst.
- `test:gates` (G4+G6) laufen in CI unconditional.

**Fehlende oder unklare Bereiche:**

- M-13 deployment-skip (K-4).
- Visual-Gate nicht blockierend (K-10).
- Branch Protection (K-5 — nicht verifiziert).
- Die eine skipped Test-Identität ist identifiziert, nicht blockierend (K-9).
- Coverage: `app/api/chat/route.ts` at 72 % Statements / 66.88 % Branches — deckt nur Validierung/BOM ab.
- E2E autark-auto-wire-routing ist `--project=desktop-1440` — Viewport-spezifisch.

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
  └─ Differentialtest mit Allowlist — nicht nur Produktiv vs. Produktiv

Invarianten / Gates (I1–I7 + electrical-invariants)
  ├─ Hexaleinvariants (collision, invariants, finalValidation)
  ├─ Ratchet / silent-pass / verdict-snapshot
  └─ G4 (kritische Mutanten) — verpflichtend erweitert auf alle kritischen Grenzwerte

Property / Fuzz (fast-check und eigenes Fuzzing)
  ├─ 300+ Runs (differential)
  ├─ Routing-Fuzz (25+ Seeds)
  └─ Routing-properties (120 Seeds)

Orakel / Kreuzprobe (nicht-produktiv)
  ├─ oracle-crosscheck: eigenes naives Geometrie-System vs. Oracle vs. Produktiv
  └─ Determinismus-Metamorphic (Doppellauf + Umkehr + Prozess)

E2E / Browser (echte Browser-Flows)
  ├─ funktional: Planner-Flow, Persistenz, Import/Export, Recovery
  ├─ Mobile/Touch (mobile-375, touch-pixel5)
  └─ Visual-Baselines (nicht blockierend, bewusste Gates)

CI-Gates (M-1 … M-14)
  ├─ Blocking: Architecture, Golden Master, Invariants, Regression, Coverage, E2E functional, G4/G6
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
- **Differential**: "Produktionsmodell == unabhängiges Referenzmodell" — sicherheitsrelevante Formeln
- **Invarianten**: "I1–I3 gelten byte-identisch" — Routing-Garantien
- **Golden Master**: "Byte-Identität" — Golden Plans nicht verändert
- **E2E**: "Funktionale Flows arbeiten in echten Browsern" — Web-Flows
- **Property/Fuzz**: "Eigenschaften halten über Eingaberichtungen" — deterministischer + fuzz-sicherer Code
- **Ratchet/silent-pass**: "Der Verdikt-Bericht lügt nicht" — nichts an "besser" verborgen

### 8.4 Pflichttests für kritische Systeme

- Electrical (Sicherung, Querschnitt, Spannungsfall, Kurzschluss, AC-Schutz, Solar, Peukert) — **Referenz (RM-1..5) + Pflicht-Differential + G4-Mutanten**
- Routing (Kollision, I1–I3, Determinismus) — **Invariants + Ratchet + Orakel + Final-Validation + G4-Mutanten**
- Persistence (shape/Migration/**proto**) — **Unit-Tests + Boundary + Round-trip E2E**
- KI-Endpunkt (Validierung, Rate-Limit, Fehlerfall) — **Unit-Tests gegen reale Funktion statt Mock** + G4-Mutanten
- E2E (Browser-Flows) — **funktional + realistisch + deterministisch**

### 8.5 Fixtures und Testdaten

- Referenz-Fixture-Familie (`scripts/goldenmaster/plans.ts`, `knownPlans/*.json`)
- Eingabe-Fixtures (routing-fuzz, routing-properties) — schnell, deterministisch, fuzz-toleriert
- Golden-Master-Baseline — byte-exakt, versioniert
- Test-Helfer in `test-helpers/` — typisierte reactflow-Mocks, keine `any`

### 8.6 Unabhängige Referenzwerte

- RM-1..RM-5 (Spannungsfall, Amperage, Kurzschluss, AC-Schutz, Energie) — eigene Konstanten, G4-Mutation-Gate
- Plausibilitätsmensur: "Produktivwert == unabhängig gerechneter Wert" bei gleichen Modellen

### 8.7 Mutation Testing im CI

- Hand-gesetzte G4-Gates reichen nicht; kostenlos: **Stryker auf `lib/electrical.ts` + `lib/units.ts` bewusst lokal-täglich und wöchentlich im CI-Gate** — mit 2er-Strategie (tiefe Assertions + Boundary-Erweiterung), ohne ganze-Suite.
- Alternativ: G4-Gate erweitert um Boundary-Tests für alle festen kritischen Grenzen (20 cm, Peukert, FUSE_MAP, …) — anwendbar ohne neues Tool.

### 8.8 CI-Gates (Soll)

- Blocking: Architecture, Golden Master, Regression, Invariants, Perf-Gate, Coverage, G4/G6, E2E functional, requirements matrix
- Non-blocking: Visual, Lighthouse (bewusst transparent)
- PR-only: M-13 (entfernen oder explizit "PR-Outcome-of-merge")
- Deploy: M-13 explizit im Deploy (über Lösen der PR-only-Frage)

### 8.9 Regressionen nachhaltig verhindern

- Failure-Records — vorhanden; Ratchet greift
- Golden-Master-Baseline — vorhanden; Ratchet greift
- Property-/Fuzz-Suite — vorhanden; Boundary-Erweiterung als Pflicht
- Boundary-Mutation-Tests G4 — neu erweitert

### 8.10 Qualitätsmetriken (Sinnvoll)

- Durchlass-/Diagnose-Ratio: G5/G6/Verdikt-Snapshots
- Mutation Rate bei G4-Zeilen
- I1/I2/I3-Ratchet-Verletzungen (current = 0)
- Coverage `lib/**` (lines/branches 95/85) — begleitet von Differential
- E2E-Erfolgsquote (CI)

---

## 9. Maßnahmenplan

### P0 — Sofort

1. **Boundary-Tests für 20-cm-Regel** (K-1): `fuse-offset` an 0,21 m (Pflichtbefund) und 0,19 m (zulässig); Mutation in G4 aufnehmen. Datei: `components/edges/CableEdge.test.tsx`.
2. **Rate-Limiter-Tests schreiben** (K-2): `checkRateLimit` exportieren oder Test-Hook nutzen; Tests für >10 Anfragen/IP → 429, globales Fenster >120 → 429, Retry-After-Format, Prune. NODE_ENV-Bypass als explizite Option statt `NODE_ENV === 'test'`. Datei: `app/api/chat/route.ts:94-96`.
3. **K-7 (kritische Restbestände)** (K-7): Stream-Failure- und Timeout/Abort-Tests in `route.test.ts` — `streamText`/`convertToModelMessages` sind unwrapaded; der Test sollte einen synchronen SDK-Init-Fehler als 500+JSON nachweisen. Teil der Abdeckung DB/Embed/Query-Fehlertests (3 bereits vorhanden). Datei: `app/api/chat/route.test.ts`.

### P1 — Sicherstellen, dass die Suite wirklich prüft

4. **M-13-Gate für Deploys** (K-4): M-13-Suite ohne `pull_request`-Filter laufen lassen, oder bewusst mit dokumentierter Stärkung schließen (PR-3/PR-5 DoD-Anpassung).
5. **Branch Protection aktivieren** (K-5): `gh api` für `main` — Required Status Checks (`quality / Quality Gate` und `e2e`), M-14 (a11y), up-to-date-Check mit dem Default-Branch + PR-4 (1 review). DoD PR-3/PR-5 umschreiben, sobald die Regel nachweisbar ist.
6. **Coverage-Exclusions klären** (K-6): `diagnostic/**`-Exclude aufhelfen oder mit Ablaufdatum dokumentieren.
7. **K-7 (Abschluss)** (K-7): Upstream-429/Down-Tests, Memory-/Streaming-Stresstest (30-s-Timeout-Pfad). Erweitert P0 3 (Stream-Failure/Timeout) Richtung vollständiger Fehlerklassen-Abdeckung.

### P2 — Mittelfristig

8. **not_applicable-Boundary** (K-3): eigene Suite, Boundary-Tabelle (Dokumentation, keine Safety-Blocker — siehe K-3).
   8a. **Normzitat-Korrektur in `lib/electrical.ts`** (K-11): Comment + `FUSE_MAX_UNPROTECTED_SOURCE` mit 4-Weg-Trennung revidieren (ISO 10133:2000 §8.1 = historische 200-mm-Quelle, zurückgezogen 2012-12-11; ISO 13297:2020 Clause 12.1 = aktuelle Small-Craft-Referenz = 175 mm, Amd 1:2022 verifiziert — ändert dieses Clause nicht; Camp-interne 0,2 m zur expliziten Schwellenbenennung; Camper-Anwendbarkeit offen).
9. **Visual-Gate stärker machen** (K-10): z. B. Risk-Review für UI-Änderungen statt "continue-on-error".
10. **E2E für Projektdatei-Import/Export/Recovery** (K-8): mehr Szenarien, negative Pfade.
11. **Coverage-Instrumentierung auf `lib/routing/diagnostic/**`** (K-6).

### P3 — Langfristig

12. **Stryker** als CI-Gate (tiefe Assertions, gezielte mutierte Module).
13. **AI-Guardrail-Test-Suite**: prompt injection / secret exposure / static export path.
14. **Coverage von E2E-Specs**: Lücken zwischen Viewports schließen.
15. **Eigenständige Visual-Regression-Erfassung** (M-14+).

---

## 10. Gesamturteil

### 1. Ist unsere Testarchitektur produktionsreif?

**Teilweise**: in den sicherheitsrelevanten Routing-/Elektrik-Kern ist sie bemerkenswert gut (Golden Masters, Differential-Tests, Orakel, Invarianten, Ratchet, Perf-Gate, Ehrlichkeits-Gates). In K-1/K-2 fehlen explizite Belege für zwei Grenzwert-Pfade, und Branch Protection ist nicht live verifizierbar. Nein — nicht "produktionsreif" im Sinne von "sicherheitskritisch" ohne Gaps.

### 2. Können wir den bestehenden Tests tatsächlich vertrauen?

**Ja, in den bewiesenen Bereichen** (Golden Masters, Invarianten, Differential, Ratchet): durch Mutationsexperimente nachgewiesen. In den unbewiesenen Bereichen (Rate-Limiter, Boundary-Grenzen) nicht.

### 3. Wo erzeugt die Teststruktur eine falsche Sicherheit?

- `route.ts` in der Testumgebung per `NODE_ENV === 'test'` deaktiviert — Rate-Limit-Logik ist "getestet" durch nichts (K-2).
- Visual-Gate als nicht-blockierend; UI-Drift ist "grün" mit bewusst weichen Gate.
- Coverage-Exclude `diagnostic/**` — Coverage-Zahlen sind teurer, aber nicht ganz wahr.
- Steuerliche Selbstreferenz (r.m.): `test:coverage` excludet 4 Dateien — Lokal und CI vergleichen unterschiedlich (K-6).
- M-13 / required-status-check-Branch-Protection unklare Verkettung (K-4/K-5).
- **Falsche Normherkunftsweisung im Quellcode (K-11)** — veraltete ISO-13297-§8.1-Zitation als 200-mm-Quelle; Amendment 1:2022 nicht beschrieben; betroffen ist nur die Norm-Herkunfts-Angabe, nicht das Verhalten.

### 4. Welche Fehlerklassen könnten aktuell unentdeckt bleiben?

- **20-cm-Regel verschlechtert** in Richtung 0,3 m (in `CableEdge.tsx:390`) — bewiesen (K-1/M-11).
- **Rate-Limit beim Chat-Endpunkt still deaktiviert** — bewiesen (K-2/M-7).
- **not_applicable-Semantik geändert** — bewiesen (K-3/M-12), aber mit **minimal-folgen** (siehe K-3).
- **Deploy-Pfade haben M-13-Suite nicht** — bewiesen (K-4).
- **Dead-Bound-Gates in `silent-pass-gate.test.ts` ohne Änderung** — G6 bleibt ehrlich.
- Pr-Design-Fehler in Edge-Case-Out-Of-Model: nicht gemessen, nicht bekannt.

### 5. Drei Maßnahmen, die die Testqualität am stärksten verbessern

1. **Boundary-Tests G4 für kritische Grenzen** (K-1): 20-cm-Regel, not_applicable-Grenze — direkter Effekt auf Safety-Garantien.
2. **Chat Rate-Limiter-Tests + NODE_ENV-Bypass explizit machen** (K-2): Rate-Limit-Pfade sind sonst unbewiesen.
3. **M-13-Gate für Deploys** (K-4): stärkt die schwerste Verifikationsschicht für Merges.

### 6. Würdest du auf Basis der vorhandenen Testarchitektur eine größere architektonische Änderung am Projekt freigeben?

**Ja — mit Vorbehalt**. Für sicherheitskritische Änderungen (Elektrik, Routing, Persistence, AC-Schutz, Diagnose): ja, die Suite — Golden-Master + Differential + Invariants + G4 — reicht als robuste Pflichtgrundlage. **Nein — ohne die P0-Maßnahmen** (K-1/K-2/K-7) für große Änderungen; ein Refactor, der die 20-cm-Regel, die Rate-Limit-Logik, den K-7-Fehlerpfad oder (dokumentationswürdig) die `not_applicable`-Grenze berührt, darf erst nach geteiltem Safety-Case und zugehörigen Grenztests freigegeben werden.

---

## Appendix A — Vollständiger Befund-Katalog

Jedes Finding messbar verankert. Evidenz-Status: B = Mutationsexperiment; S = statisch/dokumentiert; K = Code/Workflow-Erfassung; N = Doku-Zitat.

| #         | Finding                                                                                                                                                                                                                                                                                  | Schwere (korr.)      | Beweis      | Status                                                       | Evidenz                                                                                                | Affected files                                                                                                                              | Maßnahme-Priorität                                         |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ----------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| K-1       | 20-cm-Regel nicht an Grenze abgesichert (Camp-interne Planungsvorgabe; historische Quelle ISO 10133:2000 §8.1, zurückgezogen 2012-12-11; aktuelle Small-Craft-Ref. ISO 13297:2020 Clause 12.1 = 175 mm; Amd 1:2022 verifiziert (nicht ändernd); Anwendbarkeit Camper nicht nachgewiesen) | Critical             | B (M-11)    | offen                                                        | `CableEdge.tsx:390`; `CableEdge.test.tsx` 0.2/0.15/0.5                                                 | `components/edges/CableEdge.tsx`, `components/edges/CableEdge.test.tsx`                                                                     | P0                                                         |
| K-2       | Chat-Rate-Limiter unbewiesen                                                                                                                                                                                                                                                             | Critical             | B (M-7)     | offen                                                        | `route.ts:94-96` (NODE_ENV); 22 Tests ohne 429                                                         | `app/api/chat/route.ts`, `app/api/chat/route.test.ts`                                                                                       | P0                                                         |
| K-3       | not_applicable-Grenze unbewiesen                                                                                                                                                                                                                                                         | Low (korr. High→Low) | B (M-12)    | offen                                                        | `electrical.ts:846`; alle Consumer lesen nur `.violations`                                             | `lib/electrical.ts`                                                                                                                         | P2                                                         |
| K-4       | Deploys skippen PR-only-M-13-Verification                                                                                                                                                                                                                                                | High                 | S           | offen                                                        | `quality.yml:189-196` (if pull_request); `deploy.yml` workflow_call                                    | `.github/workflows/quality.yml`, `.github/workflows/deploy.yml`, `docs/ci/BRANCH-PROTECTION-SETUP.md`, `docs/verification/RELEASE-GATES.md` | P1                                                         |
| K-5       | Branch Protection / Required Status Checks unverifiziert                                                                                                                                                                                                                                 | High (Soll-Lücke)    | S/N/K (403) | offen                                                        | DoD: PR-3/PR-5; 403-API                                                                                | `docs/engineering/DEFINITION-OF-DONE.md`, `docs/ci/BRANCH-PROTECTION-SETUP.md`                                                              | P1                                                         |
| K-6       | coverage-Excludes unklar                                                                                                                                                                                                                                                                 | Medium               | K           | offen                                                        | `vitest.config.ts:31-45`; package.json excludes (4 Dateien)                                            | `vitest.config.ts`, `package.json`                                                                                                          | P1                                                         |
| K-7       | Chat: keine Timeout-/Abbruch-/Streaming-Fehlerfälle (nur DB/Embed-3-Fehlerpfade vorhanden)                                                                                                                                                                                               | Medium               | S           | offen                                                        | `route.test.ts` deckt nur Validierung/BOM/3 Fehlerpfade; `streamText`+`convertToModelMessages` unwrapt | `app/api/chat/route.ts`, `app/api/chat/route.test.ts`                                                                                       | P0 (P0 3: Stream/Timeout) + P1 (P1 7: Upstream/Stresstest) |
| K-8       | E2E-Abdeckung Import/Export/Recovery dünn                                                                                                                                                                                                                                                | Medium               | S           | offen                                                        | 3+1+3 Tests in 3 Specs                                                                                 | `tests/e2e/project-file.spec.ts`, `tests/e2e/recovery-snapshots.spec.ts`, `tests/e2e/persistence.spec.ts`                                   | P2                                                         |
| K-9       | 1 skipped Test identifiziert                                                                                                                                                                                                                                                             | Low                  | N           | gelöst (Identifikation)                                      | `tests/scale/plannerScale.test.ts:183-207`; ausführungsschalter SCALE_250                              | `tests/scale/plannerScale.test.ts`                                                                                                          | P2 (Doku)                                                  |
| K-10      | Visual Gate nicht blockierend (by design)                                                                                                                                                                                                                                                | Low                  | S           | bekannt/accepted                                             | `quality.yml` visual job continue-on-error                                                             | `.github/workflows/quality.yml`                                                                                                             | P2 (bekannt)                                               |
| K-11      | Produktions-Kommentar + Maschinen-Quellenzeile tragen veraltete Normzitat (ISO 13297:2020 §8.1 als 200-mm-Quelle; kein Amd 1:2022)                                                                                                                                                       | Medium               | K           | offen                                                        | `lib/electrical.ts:120-155`                                                                            | `lib/electrical.ts`                                                                                                                         | P2                                                         |
| M-1..M-12 | siehe Tabelle §5                                                                                                                                                                                                                                                                         | (siehe §5)           | B           | M-1, M-3..M-6, M-8..M-10 gecappt; M-2/M-7/M-11/M-12 survived | (siehe §5)                                                                                             | (siehe §5)                                                                                                                                  | –                                                          |

---

## Appendix B — Was diese Audit NICHT bewiesen hat

**Kontext (4. Korrekturlauf):** Die Unsicherheiten-Punkte hier stehen größtenteils deckt sich mit der maßgeblichen Liste `## Verbleibende Unsicherheiten` (12 Punkte) — dieser Abschnitt listet zusätzlich, was diese Audit bewusst nicht bewiesen hat (nicht-messbare oder nicht-prüfbare Schranken).

- Kein echter Stryker-Lauf; `test/invariants/mutation-critical.test.ts` G4-Zeilen hand-gegatet (bewusst).
- Kein CAN-Bus/ISO-TP/SL-CAN/DoIP/ELM327-Nachweis (keine solche Funktionalität im Repo).
- Keine Integrationstests für KI-Chat mit echten Upstream-Endpunkten.
- Kein Browser-Test für alle E2E-Real-World-Szenarien.
- Keine Penetrationstests für `POST /api/chat`.
- Keine Secret-Leak-Tests für den Static-Export-Modus.
- **Korrektur-bedingt ergänzt:**
  - Keine API-Verifikation der GitHub-Branch-Protection-Regel (403 aus diesem Repo/diesem Credential-Kontext).
  - ISO 13297:2020/Amd 1:2022: die offizielle Amendment-Vorschau (SIST, 2022-09) **ist** verfügbar und wurde ausgelesen — aber die Vorschau zeigt nur den Amendment-Inhalt (2 Seiten), nicht den Base-Text der Norm. Clause 12.1 (175 mm) wird vom Amendment nicht geändert; Annex B (Owner's Manual) wird geändert. Siehe S-1.
  - M-12-Mutation (`&&` → `||`, `lib/electrical.ts:846`): das historische **173-Tests-SURVIVED-Ergebnis** (8 Dateien, Tatzeit, isolierter Worktree) wurde **nicht erneut ausgeführt**; der 2026-12-12-Scope-Zähler (224 Tests in 8 Dateien; 245 in 10 Dateien) ist eine **Zählung**, kein Mutationsexperiment.
  - Alle Python-/CLI-Parallele der 1 skipped-Test-Identität wurde durch grep und Code-Erfassung, nicht durch individuelles Test-Aufspalten, belegt.
  - Keine Verifikation, ob der 20-cm-Regel-Beitrag zu einer realen Camper-Situation im Safety-Case zutrifft (dies ist eine dokumentierte, bewusste Planungsvorgabe — keine Camper-anwendbare Normbelege).

---

## Verifizierungsnachweise (2026-12-12, dieses Audit)

**Norm-Quellen-Referenz (4-Weg-Trennung, V-10b — neu):** historische normative Quelle **ISO 10133:2000 §8.1** (200 mm; zurückgezogen 2012-12-11) · aktuelle Small-Craft-Referenz **ISO 13297:2020** (Clause 8 Batteriesysteme; **Clause 12.1 DC-Überstromschutz = 175 mm**; **Amendment 1:2022** verifiziert über SIST-Vorschau (2022-09) — ändert Clause 2/23.1/D.1/Annex B/Bibliography, **nicht** Clause 12.1) · Camp-interne Planungsvorgabe **0,2 m** (`lib/electrical.ts:151` — gegenüber 175 mm weniger streng; nicht als Camper-anwendbarer Normbeleg belegt) · Anwendbarkeit auf Camper **nicht nachgewiesen**. DIN VDE 0100-721 benennt **keine** konkrete Länge.

| #    | Aussage                                                                                                                             | Beleg                                                                                                                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V-1  | 347 vitest-Dateien, 4569 Tests, 1 skip, 0 failed                                                                                    | `npm test` 2026-12-12 (Verzeichnisprüfung)                                                                                                                                                                                                                                |
| V-2  | Coverage: 343 Dateien / 4503 passed / 1 skipped, Gate grün                                                                          | `npm run test:coverage` 2026-12-12 (log /tmp/cov.log)                                                                                                                                                                                                                     |
| V-3  | `lib/**` coverage = 95.92/90.64/97.72/97.66                                                                                         | kumulierter Summary-Output (V-2)                                                                                                                                                                                                                                          |
| V-4  | app/api/chat/route.ts = 72.00/66.88/78.26/74.72                                                                                     | kumulierter Summary-Output (V-2)                                                                                                                                                                                                                                          |
| V-5  | M-11 mutation survives full coverage suite                                                                                          | Worktree `/tmp/mutation/camp2`, 343 Files, 4503 passed, 1 skipped, 0 failed, Coverage-Gate grün (vorherige Session)                                                                                                                                                       |
| V-6  | M-12 (historisch: 173 Tests, 8 Dateien, SURVIVED); 2026-12-12: 224 Tests (8 Dateien, Scope-Zähler) / 245 (10 Dateien) — kein Re-Run | Scoped-Zähler 2026-12-12 (Test-Zählung); historisches Experiment (Tatzeit, isolierter Worktree)                                                                                                                                                                           |
| V-7  | 1 skipped test identity                                                                                                             | `npx vitest run --reporter=verbose` Output + Quelldateien (`tests/scale/plannerScale.test.ts:183-207`)                                                                                                                                                                    |
| V-8  | M-13 PR-only step                                                                                                                   | `quality.yml:189-196` + `deploy.yml` workflow_call + `ci.yml` pull_request                                                                                                                                                                                                |
| V-9  | DoD PR-3/PR-5 nicht aktiv                                                                                                           | `docs/engineering/DEFINITION-OF-DONE.md:52-54`                                                                                                                                                                                                                            |
| V-10 | ISO/ABYC/VDE normative conflict                                                                                                     | `lib/electrical.ts:120-155`; `components/elektrik/electricContent.ts:46/67`; `docs/safety/SAFETY-PLAN.md:65`; `docs/superpowers/specs/2026-11-03-camp-designsprache-design.md:391`; `docs/ELECTRICAL-VERIFICATION-STRATEGY.md:120/634`; `docs/AUDIT-EXTREM-2026-09.md:86` |
| V-11 | Shell-Leave-Check: 170 `toBeDefined`/`toBeTruthy` Ex-Calls                                                                          | `grep -rnoE` über 347 Testdateien                                                                                                                                                                                                                                         |
| V-12 | Benchmarks: 5 `.bench.ts`, 13 `.ts`                                                                                                 | `find benchmarks/`                                                                                                                                                                                                                                                        |
| V-13 | Gaps K-7: DB/embed Fehlertests existieren (3)                                                                                       | `app/api/chat/route.test.ts:111/146/236`                                                                                                                                                                                                                                  |
| V-14 | Quality-Workflow-Steps: `ci:verify-lockfile-gate` + Sicherheitsgates (G4/G6) unconditional; M-13 PR-only                            | `quality.yml` (grep + sed)                                                                                                                                                                                                                                                |

---

## Verifizierungsnachweise: Adversarial Gegenchecks (Evidenzgrade: Durchgeführt / Statisch-dokumentar / Hypothese)

Jedes Gegencheck = eine Hypothese + die erwartete Wirkung + der tatsächliche Nachweis + der Evidenzgrad. **Keine Hypothese wird als ausgeführte Experiment dargestellt**: Gegenchecks mit Evidenzgrad "Hypothese" sind nicht ausgeführt und müssen als solche ausgewiesen werden.

### Durchgeführt (experimentell gemessen)

| #   | Hypothese                                                                                                | Nachweis                                                                                                                                                                        | Evidenzgrad               |
| --- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| C-1 | Die M-11-Mutation (20-cm-Regel 0,2 m → 0,3 m) durchläuft die volle Coverage-Suite ungehindert            | Full-suite in isoliertem Worktree (`/tmp/mutation/camp2`): 343 Files / 4503 passed / 1 skipped / 0 failed (gemessen 2026-12-12)                                                 | Durchgeführt              |
| C-2 | Die M-7-Mutation (Rate-Limit-Logik vollständig ersetzt) durchläuft `route.test.ts` ungehindert           | 22/22 passed mit Mutation (isolated worktree auf `dd89e18`)                                                                                                                     | Durchgeführt              |
| C-3 | Die M-12-Mutation (not_applicable-Grenze `&&`→`\|\|`) durchläuft den historischen Scoped-Run ungehindert | Historisches Experiment (Tatzeit, isolierter Worktree): **173 Tests, 8 Dateien, SURVIVED**. 2026-12-12: 224 Tests (8 Dateien) und 245 (10 Dateien) = Scope-Zählung, kein Re-Run | Durchgeführt (historisch) |
| C-4 | K-9: Die eine skipped Test-Identität ist wirklich die einzige skipte Test im Vitest-Output               | `--reporter=verbose` (2026-12-12): genau 1× `↓`-Zeilen-Treffer (`plannerScale.test.ts`)                                                                                         | Durchgeführt              |

### Statisch/dokumentar geprüft (keine Experiment)

| #   | Hypothese                                                                                                       | Nachweis                                                                                                                            | Evidenzgrad                                      |
| --- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| C-5 | `test:coverage` exclude 4 Dateien → lokal `npm test` und CI `npm run test:coverage` vergleichen unterschiedlich | `package.json` excludes (4 Dateien) + CI-quality.yml M-13-Comment                                                                   | Statisch geprüft                                 |
| C-6 | `not_applicable`-Branch wird in Produktions-Code gelesen (z. B. Warnzentrale oder Bericht)                      | Consumer-Grep (siehe K-3): kein Produktions-Consumer liest `.status`/`.severity` — nur `.violations`                                | Statisch geprüft                                 |
| C-7 | K-2's `NODE_ENV === 'test'` Bypass ist die einzige Rate-Limit-Umgebungsbedingung im Code                        | grep: genau 1× `NODE_ENV === 'test'` in `checkRateLimit` (route.ts:95); nur 1× `NODE_ENV` (assertAuthorized, route.ts:155)          | Statisch geprüft                                 |
| C-8 | K-4: `quality.yml` M-13-Step ist PR-only; in Deploys übersprungen                                               | `quality.yml:189-196` + `deploy.yml` workflow_call + `ci.yml` pull_request + GitHub-Doku (github.event_name = aufrufenden Ereignis) | Statisch geprüft                                 |
| C-9 | K-5: Branch-Protection-Status ist nicht live verifiziert                                                        | API-Antwort 403; DoD PR-3/PR-5 "geplant, nicht aktiv"                                                                               | Dokumentar geprüft (nicht experimentell möglich) |

### Hypothese (nicht ausgeführt — Erwartung, keine Messung)

| #    | Hypothese                                                                                                   | Was wäre nötig um sie zu prüfen                                                                                                  | Evidenzgrad                  |
| ---- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| C-10 | K-1: Ein Boundary-Test 0,21 m (Pflichtbefund) würde die M-11-Mutation detektieren                           | Boundary-Test in `CableEdge.test.tsx` + erneuten Mutationsversuch                                                                | Hypothese (nicht ausgeführt) |
| C-11 | K-7: Ein Stream-Failure-Test (`streamText`-throw) würde detektieren, dass der Fehlerpfad fehlt              | Test in `route.test.ts` mit `streamText` als throwing mock                                                                       | Hypothese (nicht ausgeführt) |
| C-12 | K-4: Ein Deploy auf `main` nach einem Fix, der nur eine M-13-Suite auffängt, wäre grün im Quality-Kern-Gate | Deploy-/Push-Simulation mit gebrochenem Fixture in einer M-13-Suite (z. B. Autark) oder CI-Artefaktsprüfung des letzten Push-Run | Hypothese (nicht ausgeführt) |

**Dokumentations-Checks** (nicht experimentell): V-10 (ISO/ABYC/VDE-Liste), V-2 (Coverage-Gate), V-11 (170 toBeDefined), V-12 (Benchmarks 5/13), V-13 (DB/embed 3 Fehlerpfade), V-14 (workflow-Steps) — verifiziert durch `npm run test:coverage` und Grep-Erfassungen (s. Verifizierungsnachweise V-1..V-14).

---

## Verbleibende Unsicherheiten

**Maßgebliche und einzige Unsicherheits-Liste dieses Berichts** (zusammengeführt 4. Korrekturlauf 2026-12-12 aus den beiden Listen im 3. Korrekturlauf; sämtliche Verweise auf "Unsicherheiten" beziehen sich ausschließlich hierauf). Punkte weiter unten sind offen und nicht durch Tests, Messwerte oder Dokumentation belegt.

1. **Branch Protection** — nicht live verifizierbar (403 API-Antwort); DoD PR-3/PR-5 dokumentieren "geplant, nicht aktiv". **Forderung:** Repo-Admin prüft die Regel per UI/API.
2. **ISO 13297:2020/Amd 1:2022 — Clause-12.1-Base-Text** — Amendment-Vorschau (SIST, 2022-09) deckt nur den Amendment-Inhalt (~2 Seiten); die 5th-Edition Base-Text mit Clause 12.1 (175 mm) ist nicht Gegenstand der Vorschau. **Forderung:** Repo-Admin/norm-Checker prüft den Base-Text (siehe S-1).
3. **M-12-Re-Run** — die M-12-Mutation (`&&` → `||`) wurde nicht erneut ausgeführt. Historisches Mutationsexperiment (Tatzeit, isolierter Worktree): **173 Tests, 8 Dateien, SURVIVED**. 2026-12-12: **224 Tests in 8 Dateien** / **245 in 10 Dateien** = Scope-Zähler, **keine** Mutationsausführung. Kein erneutes Mutationsverhalten ohne Worktree verifiziert.
4. **20-cm-Regel Camper-Norm-Grad** — 0,2 m ist Camp-interne Planungsvorgabe; historische Quelle ISO 10133:2000 §8.1 (200 mm, zurückgezogen 2012-12-11); aktuelle Small-Craft-Quelle ISO 13297:2020 Clause 12.1 (175 mm); DIN VDE 0100-721 benennt keine Länge. **Keine Annahme, dass 200 mm eine Camper-anwendbare Normgröße ist.**
5. **K-2-Produktion-Limit** — tatsächliche Rate-Limit-Grenze (10 Requests/min, 120 globales Fenster) aus dem Code abgeleitet (`app/api/chat/route.ts:58-103`), nicht in der Produktion gemessen.
6. **E2E-Pixel-Baselines / Visual-Gate** — Pixel-Baseline-Diffs nicht gemessen; Visual-De-/Pixel-Specs existieren, aber `continue-on-error: true` dokumentiert, kein Pixelbefund.
7. **ABYC E-11-Zitation** — 7 in ≈ 178 mm bzw. 175 mm je nach Ausgabe; ABYC E-11 ist eine weitere Small-Craft-Quelle (kein Camper-Beleg).
8. **Nicht ausgeführte Hypothesen** — C-10 (Boundary-Test für 0,21 m/0,19 m), C-11 (Stream-Failure-Test), C-12 (Deploy-Simulation): Hypothesen, **nicht ausgeführt** (siehe S-5/C-10..C-12).
9. **ISO 13297:2020 Status (aktuell)** — Edition 5 (2020-12); laut ISO-Katalog (iso.org/standard/69551.html) am 2024-06-17 als "to be revised" (Stage 90.92) eingestuft; ISO/DIS 13297-1 ist unter Entwicklung und ersetzt die Norm voraussichtlich. Amendment 1:2022 (Edition 5, 2022-09) ist ebenfalls Published (iso.org/standard/83643.html, Stage 60.60).
10. **K-1 Pflichtbefund-Zahlen** — Boundary-Test-Zahlen (0,21 m / 0,19 m) in P0 1 sind Empfehlung, **kein bewiesener** Pflichttest.
11. **Chat-Flow Mock-Coverage** — Chat-Flow wird komplett mit Mocks abgedeckt; echte AI-SDK-/DB-Integration blieb bewusst unbewiesen (siehe K-7).
12. **K-4 Deploys-tatsächliches Beobachten** — dokumentierter M-13-Pfad (PR-only) ist statisch belegt, aber ein echter Deploy-Run, der die Behauptung in Gegenrichtung prüft, wurde nicht beobachtet (siehe C-12).

---

## Schlussprüfung (4. Korrekturlauf, 2026-12-12)

Alle Abschnitte dieses Berichts wurden erneut gegen die unabhängige Fachlage geprüft. Keine Behauptung ist ohne Quellenreferenz oder ohne klaren Evidenzgrad zugelassen.

### S-1. Quellenangaben — Verifikation gegen Repo-Dateien

| Quelle                                                                                                                                                                                                                | Verifikation                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/electrical.ts:120-155` (FUSE_MAX_UNPROTECTED_LENGTH_M = 0.2 + FUSE_MAX_UNPROTECTED_SOURCE)                                                                                                                       | **Bestätigt**: Comment + strukturierte Quellenzeile tragen veraltete ISO-13297-§8.1-Zitation; Amd 1:2022 nicht beschrieben → K-11                                                                                                                                                                                                                       |
| `components/edges/CableEdge.tsx:350-390` (fuse-offset-Komplex)                                                                                                                                                        | **Bestätigt** — FUSE_MAX_UNPROTECTED_LENGTH_M wird als `0.2` genutzt (siehe B-1/K-1)                                                                                                                                                                                                                                                                    |
| `components/edges/CableEdge.test.tsx` (0.2/0.15/0.5 m Grenze)                                                                                                                                                         | **Bestätigt** (V-1/V-2); Linien 722/744/753 gegen aktuelle Datei abgeglichen (722 = 0,2 m Grenze; 744 = 0,15 m; 753 = 0,5 m in `describe('fuse-offset-missing')`; 706 = 0,5 m-Grenze)                                                                                                                                                                   |
| `lib/electrical.ts:846` (evaluateCableProtection, `not_applicable`)                                                                                                                                                   | **Bestätigt** (siehe K-3)                                                                                                                                                                                                                                                                                                                               |
| `app/api/chat/route.ts:94-96` (NODE_ENV === 'test')                                                                                                                                                                   | **Bestätigt** (siehe K-2)                                                                                                                                                                                                                                                                                                                               |
| `.github/workflows/quality.yml:189-196` + `deploy.yml:22-26` + `ci.yml:8-30`                                                                                                                                          | **Bestätigt** (siehe K-4: M-13 ist `if: github.event_name == 'pull_request'`; github.event_name = aufrufenden Ereignis laut GitHub-Dokumentation)                                                                                                                                                                                                       |
| `docs/ci/BRANCH-PROTECTION-SETUP.md:35` + `docs/verification/RELEASE-GATES.md:42` + `docs/engineering/ENGINEERING-QUALITY-ROADMAP.md:110`                                                                             | **Bestätigt**: Namens-Kollision M-13 (Routing vs. Lockfile); Roadmap-Zitat ist stale (M-13 läuft in quality.yml nicht nur einmal — siehe B-4)                                                                                                                                                                                                           |
| `docs/superpowers/specs/2026-11-03-camp-designsprache-design.md:391`                                                                                                                                                  | **Bestätigt** (Design-Spec zitiert 20 cm bewusste Planungsvorgabe)                                                                                                                                                                                                                                                                                      |
| `docs/ELECTRICAL-VERIFICATION-STRATEGY.md:120/634` + `docs/AUDIT-EXTREM-2026-09.md:86`                                                                                                                                | **Bestätigt** (Norm-Herkunft in Doku angegeben; VDE 0100-721 benennt keine Länge)                                                                                                                                                                                                                                                                       |
| ISO-Normen: ISO 10133:2000 §8.1 (200 mm; zurückgezogen 2012-12-11) · ISO 13297:2020 Clause 8 (Batteriesysteme), Clause 12.1 (DC-Überstromschutz) = 175 mm · Amendment 1:2022 · ABYC E-11 §11.10.1.1.1 (7 in = 178 mm) | **Dokumentiert**: historische 200-mm-Quelle (zurückgezogen) vs. aktuelle 175-mm-Referenz strikt getrennt; Amendment 1:2022 (sist-Vorschau) verifiziert — ändert Clause 2/23.1/D.1/Annex B/Bibliography, **nicht** Clause 12.1; ABYC/VDE als getrennte Small-Craft-Referenz; DIN VDE 0100-721 darf **nicht** als 200-mm-Quelle ausgewiesen werden (K-11) |

### S-2. Tabellen-/Markdown-Struktur

- **Appendix A** (Appendix A): Zeilen 12 (K-1..K-11) + M-1..M-12 alle mit Schweregrad, Beweis, Evidenz, affected files, Maßnahme-Priorität befüllt; M-12-Zeile enthält die historische Mutation (173 Tests, 8 Dateien) sowie die Scope-Zähler-Zahlen (224/245) getrennt ausgewiesen.
- **Gegencheck-Tabelle C-1..C-12**: vier Tabellen-Spalten (Hypothese / Nachweis / Evidenzgrad / was nötig); Operatoren `&&`/`||` als Code-Spans dargestellt; keine `<`/`>`-Escapes mehr. Alle Counter-Checks mit klaren Evidenzgraden gegliedert (Durchgeführt / Statisch / Dokumentar / Hypothese nicht ausgeführt). Kein Gegencheck als experimentelles Ergebnis aufgezählt, das nur statisch erfasst wurde.

### S-3. Finding-IDs — Verifikation in Executive Summary / Findings / Appendix

| Finding | Executive Summary  | K-Abschnitt (§3) | Appendix A  | Maßnahmenplan    |
| ------- | ------------------ | ---------------- | ----------- | ---------------- |
| K-1     | beides (Punkt 1)   | K-1              | K-1 (P0)    | P0 1             |
| K-2     | Punkt 2            | K-2              | K-2 (P0)    | P0 2             |
| K-3     | Punkt 1            | K-3              | K-3 (P2)    | P2 8             |
| K-4     | Punkt 3            | K-4              | K-4 (P1)    | P1 4             |
| K-5     | Punkt 4            | K-5              | K-5 (P1)    | P1 5             |
| K-6     | (nicht nummeriert) | K-6              | K-6 (P1)    | P1 6 + P2 11     |
| K-7     | (nicht nummeriert) | K-7              | K-7 (P0/P1) | P0 3 + P1 7      |
| K-8     | (nicht nummeriert) | K-8              | K-8 (P2)    | P2 10            |
| K-9     | (nicht nummeriert) | K-9              | K-9 (P2)    | P2 (Doku, offen) |
| K-10    | (nicht nummeriert) | K-10             | K-10 (P2)   | P2 9             |
| K-11    | Zusatzparagraph    | K-11             | K-11 (P2)   | P2 8a            |

M-1..M-12 Mapping-Tabelle (§5) bleibt in Appendix A (Zeile `M-1..M-12`) und S-5-Mapping konsistent; A-9/B-3 verweisen auf jeweils aktualisierte Scope-Zählung.

### S-4. Konsistenz: Executive Summary / Findings / Maßnahmenplan / Appendix

- **Executive Summary**: K-11-Zusatzparagraph (nicht als 5. Schwäche nummeriert — Argumentation als "zusätzlich" verankert, keine Änderung des "Vier architektonische Schwächen"-Rahmens). Führung der vier Mängelebenen wie im ursprünglichen Audit (Nummer 1 = K-1/K-3, 2 = K-2, 3 = K-4, 4 = K-5).
- **Findings (§3)**: K-1 Critical · K-2 Critical · K-3 Low (korrigiert) · K-4 High · K-5 High · K-6 Medium · K-7 Medium (korrigiert) · K-8 Medium · K-9 Low · K-10 Low · K-11 Medium — Schweregrad konsistent mit Appendix A (gleiche Werte).
- **Maßnahmenplan**: P0 = K-1 + K-2 + K-7 (kritische Restbestände); P1 = K-4 + K-5 + K-6 + K-7 (Beweisführung); P2 = K-3 + K-11 (8a) + K-10 + K-8 + K-6 (Instrumentierung); P3 = Maßnahmen 12–15 (Stryker, AI-Guardrails, E2E-Coverage, Visual-Gate — keine Finding-IDs). K-7-Maßnahmen: P0 3 deckt Stream-Failure + Timeout/Abort ab; P1 7 deckt Upstream-429/Down + Memory-/Streaming-Stresstest ab (nachvollziehbare Teilung). K-11 in P2 8a **neu**.
- **Appendix A**: K-11 als neue Zeile (TEST-ARCH-011); M-1..M-12-Zeile verweist korrekt auf §5; Appendix B: M-12-Mutation-kein-Re-Run-Hinweis; 20-cm-Camper-Norm-Grad bleibt.

### S-5. Verified / static / unverified Trennung

- **Durchgeführt (experimentell)**: C-1 (M-11 full-suite 343/4503), C-2 (M-7 22/22), C-3 (M-12 historisch 173 Tests, 8 Dateien — 224/245 = Scope-Zähler, kein Re-Run), C-4 (K-9 1 skipped `↓` via verbose).
- **Statisch / dokumentar**: C-5 (test:coverage excludes), C-6 (consumer-trace), C-7 (grep NODE_ENV), C-8 (K-4 workflow-Kontext), C-9 (branch-protection 403/DoD).
- **Hypothese nicht ausgeführt**: C-10 (K-1 Boundary), C-11 (K-7 Stream-Failure), C-12 (K-4 Deploy-Simulation).
- **Unverifiziert**: verweist auf die maßgebliche Unsicherheits-Liste im Hauptteil (`## Verbleibende Unsicherheiten`, 12 Punkte) — Branch Protection, M-12-Re-Run, ISO-Base-Text, Camper-Norm-Anwendbarkeit, K-2-Produktionslimit, E2E-Pixel-Baselines, K-4-Deploys-tatsächliches Beobachten, ABYC E-11-Zitation, Hypothesen (C-10/C-11/C-12), ISO 13297:2020 Status, K-1 Pflichtbefund-Zahlen, Chat-Flow Mock-Coverage.

### S-6. Schweregrad-Konflikt-Prüfung

- K-3: ursprünglich High → **Low** (Konsistenz: consumer-Scope confirmiert).
- K-1 / K-2: beide Critical → konsistent mit P0.
- K-4 / K-5: beide High → konsistent mit P1.
- K-6 / K-7 / K-8: alle Medium → konsistent.
- K-9 / K-10: beide Low → konsistent.
- K-11: Medium (neu) — konsistent mit P2 und Appendix A.
- **M-12-Scope**: historisch 173 Tests (8 Dateien, Mutationsexperiment, Tatzeit); 2026-12-12: 8 Dateien / 224 Tests und 10 Dateien / 245 Tests = Scope-Zähler, keine Mutationsre-Durchführung. Beide Fakten konsistent aufgeführt — keine 224-Tests-«Durchführung» erfunden.

## Schlussbewertung (4. Korrekturlauf, 2026-12-12)

**Gesamter Eindruck:** Die Testarchitektur ist substantiiert stark — auch nach der vorliegenden 4. Korrekturlauf-Prüfung. Der Bericht ist ehrlich als **Teilbestand** dokumentiert. Kein Befund wurde verdeckt umschrieben, keine Netto-Erreichung künstlich erfunden; alle Unsicherheiten bleiben sichtbar. Wesentliche Erkenntnisse (3./4. Korrekturlauf):

- **K-1 Begriffskorrektur:** 0,2 m ist eine _Camp-interne Planungsvorgabe_, keine "konservative" Auslegung — gegenüber 175 mm (aktuelle Small-Craft-Referenz) ist 200 mm **weniger** streng. ISO 10133:2000 (200 mm, historische Quelle) ist **2012-12-11 zurückgezogen**. DIN VDE 0100-721 (keine Länge) und Camper-Anwendbarkeit bleiben getrennt ausgewiesen.
- **Amendment 1:2022 verifiziert:** über die öffentlich zugängliche SIST-Vorschau ausgelesen — ändert Clause 2 (IEC 60309-2:2021 / ISO 10240-normative-ref entfernt), Clause 23.1 (IEC 60309-2:2021), Figure D.1 Key 9 (IEC 60309-2:2021), Annex B (Owner's-Manual-Neufassung) und Bibliography (ISO 10240); **nicht** Clause 12.1 (175 mm). Die Vorschau liefert ~2 Amendment-Seiten, keine Base-Norm — der Clause-12.1-Base-Text ist nicht Gegenstand der Verifikation.
- **M-12-Evidenz getrennt:** historisches Mutationsexperiment (173 Tests, 8 Dateien, Tatzeit — SURVIVED) ≠ 2026-12-12 Scope-Zähler (224 Tests in 8 Dateien, 245 Tests in 10 Dateien). Die 224/245-Zahlen sind **keine** Mutationsergebnisse.
- **Prioritäten und Querverweise:** K-7-Teilung (P0 3 = Stream/Timeout; P1 7 = Upstream/Stresstest); S-4-Verweis auf "Maßnahmen 12–15" statt nicht-existierender K-12..K-15; S-3-Querverweise neu aufgebaut.

**4. Korrekturlauf (2026-12-12) — diese finale Konsistenzkorrektur:** (1) **B-3 korrigiert** — die Änderungshistorie beschreibt jetzt den tatsächlichen Inhalt der C-3-Tabelle (historisches M-12-Mutationsexperiment, 173 Tests, 8 Dateien, Tatzeit — SURVIVED; 2026-12-12: 224/245 = Scope-Zähler, kein Re-Run). (2) **Unsicherheitslisten zusammengeführt** — eine einzige maßgebliche Liste im Hauptteil (12 Punkte); Schlussbewertung weist nur darauf hin. (3) **Abschließende Validierung** — B-1..B-12, S-1..S-6, C-1..C-12, V-1..V-14, Appendix A/B auf Widersprüche, Finding-IDs, Prioritäten, Evidenzgrade und Zahlenangaben geprüft; gemessene Ergebnisse, historische Experimente, statische Prüfungen und nicht ausgeführte Hypothesen bleiben klar getrennt.

### Verbleibende Unsicherheiten

Siehe die **maßgebliche und einzige** Unsicherheits-Liste im Hauptteil (`## Verbleibende Unsicherheiten`) — 12 Punkte; alle Punkte dort sind offen, nicht durch Tests, Messwerte oder Dokumentation belegt.

---

**Ende des Berichts (korrigierte Fassung, 4. Korrekturlauf).** Alle fachlichen Behauptungen sind auf dem Branch `arena/85009269-camp` (Basis `dd89e189a`) gemessen oder dokumentiert. Korrekturen 1–8 aus Korrekturlauf 1 (ISO-Zitat, Branch-Protection-Status, Mutation-Evidence, K-3-Severity, M-13-Konsolidierung, K-7 DB/Embed-Prüfung, K-9 Skip-Identität, Appendix-A), Korrekturlauf 2 (ISO-Referenz-Überarbeitung incl. Amd 1:2022-Verifikation, Gegenchecks C-1..C-12 mit Evidenzgraden, M-13 workflow_call-Unsicherheit, K-11, Schlussprüfung), Korrekturlauf 3 (K-1-Begriffskorrektur, Amendment-1:2022-Verifikation, M-12-Evidenz-Trennung, Prioritäten/Querverweise, Schlussbewertung) UND Korrekturlauf 4 (B-3/C-3-Historie korrigiert, Unsicherheitslisten zusammengeführt, abschließende Validierung B-1..B-12/S-1..S-6/C-1..C-12/V-1..V-14/Appendix A+B) sind umgesetzt; die ursprüngliche Test-Architektur bleibt unangetastet.
