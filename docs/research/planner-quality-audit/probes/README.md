# Probe-Skripte zum Audit

Reproduzierbare Messungen für `../REPORT.md`. Alle Skripte laufen **gegen den
Produktivcode des Repositories**, erzeugen ihre Eingabedaten selbst und ändern
keine Datei. Sie sind kein Produktivcode und werden von `npm run check`,
`vitest` oder `next build` nicht erfasst (`.mts` liegt außerhalb von
`tsconfig.json`; ESLint ignoriert `docs/**`).

## Voraussetzungen

```bash
npm ci
```

Für `drag-profile.mts` zusätzlich ein Browser und ein gebauter Export:

```bash
npx playwright install chromium
npm run build
```

## Die Skripte

| Skript                  | Beantwortet                                                                                                 | Laufzeit | In der Auditumgebung gelaufen                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------- |
| `dedupe-collisions.mts` | Welche Prüfbefunde verlieren im Dedupe ihren Gegenstand — und welche behaupteten Kollisionen gibt es nicht? | ~1 s     | ja                                                                                                               |
| `verify-timing.mts`     | Wie lange rechnet `verificationReportFor` bei 15 / 55 / 105 / 255 Knoten?                                   | ~95 s    | ja                                                                                                               |
| `cycles.mts`            | Welche der 10 madge-Zyklen sind Laufzeitzyklen, welche schließen über eine Typkante?                        | ~1 s     | ja                                                                                                               |
| `drag-profile.mts`      | Wie lang sind die Frames während eines Zugs (p50/p95/max, Long Tasks)?                                      | ~15 s    | **nein** — Browser-Download in der Umgebung gesperrt; das Skript bricht reproduzierbar an `chromium.launch()` ab |

```bash
npx tsx docs/research/planner-quality-audit/probes/dedupe-collisions.mts
npx tsx docs/research/planner-quality-audit/probes/verify-timing.mts
npx tsx docs/research/planner-quality-audit/probes/cycles.mts
npx tsx docs/research/planner-quality-audit/probes/drag-profile.mts   # braucht out/ + Browser
```

## Ergebnisse (2026-12-01, Node 22.22.3, Commit `43ce7dc` + Doku-Änderung)

### `dedupe-collisions.mts`

```
Regeln der Matrix: 30 · Gruppen (Code|Stufe): 11
   9  PLAN_INCOMPLETE | critical
      SYN-001, DOM-002, TOPO-005, AMP-001, AMP-002, AMP-003, AMP-004, NET-001, NET-002
   4  PLAN_INCOMPLETE | warning      (TOPO-004, AMP-005, AMP-006, PWR-001)
   4  AC_RCD_MISSING | critical      (RCD-001, RCD-002, RCD-003, RCD-005)
   2  CONNECTION_DOMAIN_CROSSING | critical (SYN-004, DOM-001)
   2  CONNECTION_SHUNT_BYPASS | critical    (TOPO-002, TOPO-003)
   … (VOLTAGE_MISMATCH, RCD-Warnungen, je 1 Einzelregel)

M-A  zwei Kurzschluss-Pfade (zwei Batterien)  → 2 Warnungen, 1 Schlüssel
M-C  AMP-001 + AMP-002 auf derselben Kante    → 2 Warnungen, 1 Schlüssel
M-B  BMS-Ladestrom + -Entladestrom / zwei Plusleitungen → je 2 IDs, 1 Schlüssel
Widerlegt: ELE-007-Paar (info vs. warning), ELE-010/SYN-002 (critical vs. info),
           DOM-001/SYN-004 (disjunkte Prädikate), TOPO-002/TOPO-003 (edge vs. path)
```

### `verify-timing.mts`

| Verbraucher | Knoten | Kanten | Median    | Min–Max          |
| ----------- | ------ | ------ | --------- | ---------------- |
| 10          | 15     | 24     | 8,8 ms    | 7,0–11,8 ms      |
| 50          | 55     | 104    | 151,1 ms  | 140,8–163,3 ms   |
| 100         | 105    | 204    | 808,8 ms  | 798,7–832,5 ms   |
| 250         | 255    | 504    | 12 461 ms | 12 067–13 065 ms |

Aufwärmläufe 2, Wiederholungen 5. **Reine Node-Rechenzeit** der Funktion, keine
Browser-Frame-Zeit.

### `cycles.mts`

```
Zyklen gesamt: 10
  echte Laufzeitzyklen: 1                     (lib/routing/diagnostic/hooks ↔ index)
  durch Typkante geschlossen: 9
  Wertimport-Kanten store → components: 1     (graphSlice.ts → planner/templates.ts)
```

## Grenzen

- `verify-timing` misst eine Funktion, nicht das Ziehen im Browser.
- `dedupe-collisions` vergleicht Daten; ob ein Plan die BMS-Situation im Feld
  erzeugt, ist damit nicht gemessen.
- `cycles.mts` prüft die **Bewertung** der Zyklen; die Zyklusfindung selbst
  stammt von `madge` (nicht im Repository installiert, Aufruf im Dateikopf).
