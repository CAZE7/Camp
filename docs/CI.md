# CI-Gate — Aufbau, Belege, Branch Protection & Governance

Stand: 2026-09-02 · Betrifft AGENTS.md **K6**

## 0. Aktivierung — aktiv

Die aktiven Workflow-Dateien liegen unter `.github/workflows/`. Die Kopien
unter `docs/ci/workflows/` bleiben als reviewbare Referenz synchron. Der
Workflow-Test (`scripts/ci/workflows.test.ts`) prüft die 1:1-Übereinstimmung beider Verzeichnisse.

## 1. Aufbau

Fünf Kern-Workflows, eine einzige Quelle für die Qualitätsprüfung:

| Datei                                     | Auslöser                                                               | Zweck                                                                                                          |
| ----------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/quality.yml`           | `workflow_call`                                                        | **Einzige** Definition von Install, Lint, Workflow-/Shell-Lint, Tests, Build, E2E                              |
| `.github/workflows/ci.yml`                | Pull Request (alle Branches), `workflow_dispatch`                      | Pflicht-Check für PRs (ohne redundante Doppelläufe bei Pushes)                                                 |
| `.github/workflows/deploy.yml`            | Push auf den GitHub-Default-Branch, manuell                            | Pages-Build + Deploy + Smoke-Check, **nach** dem Quality Gate                                                  |
| `.github/workflows/codeql.yml`            | Pull Request, Push auf `main`, wöchentlicher `schedule`, manuell       | Statische Sicherheitsanalyse (CodeQL SAST) für `javascript-typescript` & `actions`                             |
| `.github/workflows/auto-merge-stitch.yml` | Pull Request (`opened`, `reopened`, `ready_for_review`, `synchronize`) | Aktiviert GitHub Auto-Merge (squash) für PRs des `google-labs-stitch[bot]` aus demselben Repo (nicht im Draft) |

Der Auto-Merge-Workflow ist ein reines Steuerungs-Workflow (nur `gh`-Aufrufe, kein `actions/checkout`): Er setzt ausschließlich Job-Ebene `pull-requests: write` (für `gh pr merge --auto`) und `contents: write` (für `--delete-branch`), während das Top-Level strikt `contents: read` bleibt. Damit greift er nicht in die Write-Permission-Allowlist der Pages-Jobs (deploy.yml) ein. Er ist 1:1 mit `docs/ci/workflows/auto-merge-stitch.yml` identisch (vom Workflow-Test geprüft).

```
pull_request ─► ci.yml ─────► quality.yml
                                ├─► quality (npm ci → lint → format → typecheck → test:coverage → perf:edge-routing → build)
                                ├─► workflow-lint (actionlint mit shellcheck + shellcheck auf Repo-Skripten)
                                ├─► requirements-matrix-check
                                ├─► e2e-build (./out einmalig bauen) ─► e2e-shard (4× parallel, --shard=1..4/4) ─► e2e (Aggregator)
                                └─► visual (Pixel-Baselines & Lighthouse)
             └─► codeql.yml ─► analyze (Matrix: javascript-typescript, actions)

push (default) ─► deploy.yml ─► quality.yml (run-visual: false)
                               └─► build (Pages, basePath) ─► deploy ─► smoke-check (HTTP 200)
               └─► codeql.yml ─► analyze (Matrix: javascript-typescript, actions)
```

Weil `deploy.yml` denselben wiederverwendbaren Workflow aufruft wie `ci.yml`,
kann ein Deploy nicht mit einer schwächeren funktionalen Prüfung laufen als ein PR.
Das visuelle Gate (`visual`: Pixel-Baselines & Lighthouse) wird über den
`workflow_call`-Parameter `run-visual` (Standard: `true`) gesteuert: Es läuft auf
Pull Requests sowie manuellen `ci.yml`-Läufen (`workflow_dispatch`), während
`deploy.yml` es mit `run-visual: false` überspringt, damit Lighthouse-Schwankungen
auf geteilten Runnern keine Produktiv-Deploys blockieren.

### 1.1 Geshardete Playwright-E2E-Architektur & lokaler Shard-Lauf

Die funktionalen Playwright-Tests (`--grep-invert "hält die Baseline"`) laufen in `quality.yml` über drei gekoppelte Jobs statt auf einem einzelnen Runner:

1. **`e2e-build`** stellt den Next.js-Build-Cache wieder her, baut `./out` einmalig (`npm run build`) und lädt das Artefakt `e2e-static-export` kurzlebig hoch (`retention-days: 1`).
2. **`e2e-shard`** läuft als 4-fach-Matrix (`shard: [1, 2, 3, 4]`, `fail-fast: false`), lädt `e2e-static-export` nach `./out` herunter, cached `~/.cache/ms-playwright` über `actions/cache` (Key: `runner.os` + `@playwright/test`-Version aus `package-lock.json`), installiert Systembibliotheken via `npx playwright install-deps chromium` und führt `npx playwright test --grep-invert "hält die Baseline" --shard=${{ matrix.shard }}/4` aus. Bei Fehlern lädt jeder Shard seinen Report unter dem eindeutigen Namen `playwright-report-shard-<N>` hoch.
3. **`e2e`** (`End-to-End (Playwright)`) hängt mit `if: always()` an `e2e-shard` und bricht ab, solange `needs.e2e-shard.result != 'success'`. Dadurch bleibt der bestehende Pflicht-Status-Check `CI / Quality Gate / End-to-End (Playwright)` ohne Änderungen an der Branch-Protection bestehen.

Einzelnen CI-Shard lokal ausführen (nach einmaligem `npm run e2e:install`):

```bash
npm run build
npx playwright test --grep-invert "hält die Baseline" --shard=1/4
```

### 1.2 CodeQL SAST & Workflow-/Shell-Lint (`actionlint` + `shellcheck`)

- **CodeQL (`.github/workflows/codeql.yml`)**: Analysiert Anwendungscode (`javascript-typescript`) und Workflow-Dateien (`actions`) auf `pull_request`, `push` nach `main`, wöchentlichem `schedule` sowie `workflow_dispatch` (`build-mode: none`, `timeout-minutes: 30`, alle Actions per 40-Zeichen Commit-SHA gepinnt). Berechtigungsmodell: Top-Level `contents: read`; `security-events: write` und `actions: read` ausschließlich auf dem `analyze`-Job (kein anderer Workflow erhält `security-events: write`).
- **Workflow- & Shell-Lint (`workflow-lint` in `.github/workflows/quality.yml`)**: Läuft parallel und blockierend sowohl auf PRs (`ci.yml`) als auch vor jedem Deploy (`deploy.yml`). Führt `actionlint` (SHA-gepinnt, mit aktivierter `shellcheck`-Integration für eingebettete `run:`-Blöcke) über `.github/workflows/*.yml` sowie `shellcheck` über die Repository-Shell-Skripte aus.

Lokale Prüfung (identisch zu CI):

```bash
actionlint .github/workflows/*.yml
shellcheck \
  scripts/git-hooks/pre-commit \
  scripts/git-hooks/pre-push \
  scripts/maintenance/cleanup-merged-branches.sh
```

## 2. Härtungen gegenüber dem Vorgängerstand

| Vorher (`deploy.yml` / `ci.yml` alt)                                                  | Jetzt                                                             | Warum                                                                                                        |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `npm ci` mit 3 Retries, danach `rm -f package-lock.json && npm install`               | Nur `npm ci`                                                      | Der Fallback baute im Fehlerfall ein **anderes** Abhängigkeits-Set — der Build war nicht mehr reproduzierbar |
| `NODE_VERSION: "20"` hartkodiert, `.nvmrc` sagte `22`                                 | `node-version-file: .nvmrc`                                       | CI und lokale Entwicklung liefen auf verschiedenen Major-Versionen                                           |
| `workflow_dispatch` mit `skip_tests`                                                  | Kein Notausgang                                                   | „Deploy nur bei erfolgreicher Qualitätsprüfung“                                                              |
| `if: always() && needs.test.result == 'skipped'` erlaubt                              | Kein `always()`                                                   | Übersprungene Tests galten als bestanden                                                                     |
| Fehlender Lint/Format/Coverage im CI-Gate                                             | Vollständiges Gate (`npm run check`)                              | Lücken führten zu stillen Regressionen und Drift zwischen lokal und CI                                       |
| Doppelläufe durch parallele `push` + `pull_request`-Trigger                           | `ci.yml` nur auf `pull_request`                                   | Halbiert CI-Laufzeit und Runner-Kosten                                                                       |
| Kein Smoke-Check nach Veröffentlichung                                                | Post-Deploy HTTP 200 Smoke-Check                                  | Sofortige Erkennung von Deployment- oder BasePath-Problemen                                                  |
| Top-Level `pages: write`, `id-token: write`, `pull-requests: write` für **alle** Jobs | Top-Level `contents: read`, Schreibrechte nur in `build`/`deploy` | Minimaler Berechtigungsumfang (Least Privilege)                                                              |
| `actions/checkout` mit Standard-Credentials                                           | `persist-credentials: false`                                      | Kein GITHUB_TOKEN im Runner-Git-Config                                                                       |
| Actions per Tag gepinnt (`@v4`, `@v5`)                                                | Strikt per 40-Zeichen Commit-SHA gepinnt                          | Schutz vor Supply-Chain-Manipulationen                                                                       |
| Kein Zeitlimit                                                                        | `timeout-minutes: 30`                                             | Hängende Läufe blockieren das Gate nicht dauerhaft                                                           |
| `branches-ignore: ["gh-pages"]` startete Runs auf jedem Agent-Branch                  | `on.push.branches` enthält nur den aktiven Default-Branch         | Vermeidet Skipped-Rauschen und unnötige Warteschlangen-Einträge                                              |
| `pages-true` + `cancel-in-progress: true`                                             | gemeinsame Gruppe `pages`, `cancel-in-progress: false`            | Ein laufender Produktiv-Deploy wird bei einem neuen Merge nicht abgebrochen                                  |

## 2.1 Pages-Deploy-Fix — Übergabe erforderlich

Der Fix ist lokal in diesem Branch vorbereitet und durch Regressionstests
abgesichert. GitHub hat den Push der echten Workflow-Datei mit der Meldung
`refusing to allow a GitHub App to create or update workflow ... without
workflows permission` abgelehnt; deshalb ist PR [#377](https://github.com/CAZE7/Camp/pull/377)
als transportierbarer Patch vorhanden. Ein Agent oder Repo-Admin mit
`workflows:write` muss die drei echten Dateien übernehmen. Die vollständige
Übergabe mit den nötigen Settings-Schritten steht in `agent.md` und
`docs/ci/pages-deploy-handoff-prompt.md`.

Wichtig: Der aktuelle Default-Branch ist
`feature/react-flow-cable-editor-7322653268250495059`. Der Workflow-Trigger ist
absichtlich explizit auf diesen Namen begrenzt, weil GitHub-Action-Trigger keine
Ausdrücke für `github.event.repository.default_branch` auswerten. Bei einem
bewussten Wechsel auf `main` müssen Default-Branch, Pages-Quelle,
`github-pages`-Environment-Regel und Workflow-Liste gemeinsam geändert werden.

## 3. Belege

### 3.1 Workflow-Invarianten sind getestet

`scripts/ci/workflows.test.ts` parst die YAML-Dateien und prüft:

- Gültiges YAML und Jobs vorhanden
- 1:1-Synchronität zwischen `.github/workflows/` und `docs/ci/workflows/`
- Keine verbotenen Lockfile-Manipulationen
- `npm ci` ohne Fallback
- `node-version-file: .nvmrc`
- Quality Gate führt Lint, Format, Typechecks, Coverage-Tests, Perf-Gate und Build aus
- `run-visual`-Input steht in `quality.yml` auf `default: true`, wird in `ci.yml` nicht deaktiviert und in `deploy.yml` auf `false` gesetzt
- Trigger-Entkoppelung (kein redundanter Push-Trigger in `ci.yml`)
- Smoke-Check im Deploy-Job vorhanden
- `quality.yml` enthält den blockierenden `workflow-lint`-Job (`actionlint` mit `shellcheck` + `shellcheck` für alle Repository-Shell-Skripte)
- `codeql.yml` scannt `javascript-typescript` und `actions`, setzt `timeout-minutes > 0` und beschränkt `security-events: write` strikt auf den `analyze`-Job
- Minimale Berechtigungen und SHA-Pins auf allen Actions

### 3.2 Kaputtes Lockfile scheitert reproduzierbar

`npm run ci:verify-lockfile-gate` prüft, dass Abweichungen zwischen `package.json` und `package-lock.json` reproduzierbar scheitern.

## 4. Branch Protection & Governance

Der Workflow allein blockiert noch nichts — er muss als Pflicht-Check eingetragen werden. Einmalig auf GitHub (Repo-Admin nötig):

### 4.1 Branch Ruleset / Branch Protection einrichten

**Ziel-Branch:** `main` (nach Umstellung des Repositories) bzw. der aktive Default-Branch.

Aktivieren:

1. **Require a pull request before merging**: Mindestens 1 genehmigtes Review erforderlich.
2. **Require status checks to pass before merging**:
   - Status Check: **`CI / Quality Gate / Typecheck, Tests & Build`**
   - Status Check: **`CI / Quality Gate / End-to-End (Playwright)`**
3. **Require branches to be up to date before merging**: Aktiviert.
4. **Block force pushes** und **Restrict deletions**: Aktiviert.
5. **CODEOWNERS**: `.github/CODEOWNERS` ist hinterlegt (`* @CAZE7`).

### 4.2 GitHub CLI Befehl für Branch Protection

```bash
gh api -X PUT repos/:owner/:repo/branches/feature%2Freact-flow-cable-editor-7322653268250495059/protection \
  -H "Accept: application/vnd.github+json" \
  -f 'required_status_checks[strict]=true' \
  -f 'required_status_checks[contexts][]=Quality Gate / Typecheck, Tests & Build' \
  -f 'required_status_checks[contexts][]=Quality Gate / End-to-End (Playwright)' \
  -F 'enforce_admins=true' \
  -F 'required_pull_request_reviews[required_approving_review_count]=1' \
  -F 'restrictions=null' \
  -F 'allow_force_pushes=false' \
  -F 'allow_deletions=false'
```

### 4.3 Runbook für Default-Branch Migration auf `main` (D03)

**Aktuell und maßgeblich: [`docs/default-branch-auf-main-umstellen.md`](default-branch-auf-main-umstellen.md)** (Stand 2026-10-12).
Der frühere Befund „2 Unique Commits auf `main`“ ist überholt: `origin/main`
stand zuletzt auf `ac94476` (2026-09-07, 904 Commits) und hat **keine
gemeinsame Historie** mehr mit dem Feature-Branch (kein Merge-Base, der
Feature-Branch ist ein einzelner Root-Commit). Ein `--ff-only`/normaler
Merge ist deshalb unmöglich; das aktuelle Runbook löst das ohne Force-Push
über `--allow-unrelated-histories` mit anschließender Baum-Verifikation und
legt die Reihenfolge fest (Environment-Policy → Default-Wechsel → Deploy auf
`main`), damit der Pages-Deploy nicht ausfällt.

## 5. Berechtigungen & Agenten-Integration (D12)

GitHub Apps / Agenten-Bots benötigen zur Bearbeitung von Workflows unter `.github/workflows/` die explizite Berechtigung:

- **Workflows**: `Read and write`

Ohne diese Berechtigung schlägt das Erstellen oder Bearbeiten von Workflow-Dateien mit einem HTTP 403-Fehler (`refusing to allow a GitHub App to create or update workflow`) fehl.

## 6. Rollback bei fehlerhaftem Deploy (D08)

Ein fehlgeschlagener Deploy (`actions/deploy-pages@v4` oder der nachgelagerte Smoke-Check) lässt die zuletzt erfolgreich deployete Version live — es gibt keinen unvollständigen Zustand.

Bei einem **erfolgreich** deployten Build mit inhaltlichem Fehler:

**Option A — Rerun des letzten guten Runs** (schnellste Sofortmaßnahme):

1. GitHub → Actions → `Deploy to GitHub Pages`
2. Letzten grünen Run öffnen → _Re-run all jobs_

**Option B — Revert + Push**:

```bash
git revert <sha-des-fehlerhaften-commits>
git push origin main
```

**Option C — Hotfix-Branch**:
Hotfix-Branch erstellen, PR öffnen, Quality Gate durchlaufen lassen, mergen.

## 7. Repository-Hygiene & Branch-Bereinigung (D11)

1. **Automatische Branch-Löschung aktivieren**:
   _Settings → General → Pull Requests → Automatically delete head branches_ aktivieren.
2. **Stapellöschung verifiziert gemergter Branches**:
   Das Skript verifiziert bei **jedem Lauf neu**, welche Remote-Branches in den
   Default-Branch gemergt sind (Default-Branch via `git ls-remote --symref`,
   Kandidaten via `--merged` nach `git fetch --prune`). Es gibt bewusst keine
   statische Kandidatenliste mehr — eine Liste veraltet zwischen zwei Läufen.
   Fehlgeschlagene Stapel werden gemeldet und ergeben Exit-Code 1:
   ```bash
   ./scripts/maintenance/cleanup-merged-branches.sh --dry-run
   ./scripts/maintenance/cleanup-merged-branches.sh --execute
   ```
