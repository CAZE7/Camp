# CI-Gate — Aufbau, Belege, Branch Protection & Governance

Stand: 2026-09-02 · Betrifft AGENTS.md **K6**

## 0. Aktivierung — aktiv

Die aktiven Workflow-Dateien liegen unter `.github/workflows/`. Die Kopien
unter `docs/ci/workflows/` bleiben als reviewbare Referenz synchron. Der
Workflow-Test (`scripts/ci/workflows.test.ts`) prüft die 1:1-Übereinstimmung beider Verzeichnisse.

## 1. Aufbau

Sechs Kern-Workflows, eine einzige Quelle für die Qualitätsprüfung:

| Datei                                     | Auslöser                                                                              | Zweck                                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/quality.yml`           | `workflow_call`                                                                       | **Einzige** Definition von Install, Lint, Workflow-/Shell-Lint, Tests, Build, E2E                              |
| `.github/workflows/ci.yml`                | Pull Request (alle Branches), `merge_group`, `workflow_dispatch`                      | Pflicht-Check für PRs und GitHub Merge Queue (ohne redundante Doppelläufe bei Pushes)                          |
| `.github/workflows/deploy.yml`            | Push auf `main`, `workflow_run` (`CI` auf `main`), `schedule` (alle 15 Min.), manuell | Aktualitätsprüfung (`check-freshness`) + Quality Gate + Pages-Build + Deploy + Smoke-Check                     |
| `.github/workflows/codeql.yml`            | Pull Request, `merge_group`, Push auf `main`, wöchentlicher `schedule`, manuell       | Statische Sicherheitsanalyse (CodeQL SAST) für `javascript-typescript` & `actions`                             |
| `.github/workflows/baselines.yml`         | `workflow_dispatch` (manuell)                                                         | Nimmt Linux-Pixel-Baselines fail-fast neu auf, prüft generierte PNGs und lädt `pixel-baselines` strikt hoch    |
| `.github/workflows/auto-merge-stitch.yml` | Pull Request (`opened`, `reopened`, `ready_for_review`, `synchronize`)                | Aktiviert GitHub Auto-Merge (squash) für PRs des `google-labs-stitch[bot]` aus demselben Repo (nicht im Draft) |

Der Auto-Merge-Workflow ist ein reiner Steuerungs-Workflow (kein `actions/checkout`, Top-Level- und Job-Permissions strikt `contents: read`): Er erzeugt per 40-Zeichen-SHA-gepinnter Action `actions/create-github-app-token` ein kurzlebiges GitHub-App-Installationstoken (`vars.AUTO_MERGE_APP_ID` + `secrets.AUTO_MERGE_APP_PRIVATE_KEY`) statt `secrets.GITHUB_TOKEN` und übergibt es an `gh pr view` sowie `gh pr merge --auto --squash --delete-branch`. Dadurch löst GitHub nach abgeschlossenem Auto-Merge reguläre `push`-Events auf `main` aus (`deploy.yml`, `codeql.yml`, `routing-diagnostic.yml`). Fehlen Variable oder Secret, meldet der Workflow einen klaren Fehler (`::error::`) und überspringt Auto-Merge ohne Fallback auf `secrets.GITHUB_TOKEN`. Er ist 1:1 mit `docs/ci/workflows/auto-merge-stitch.yml` identisch (vom Workflow-Test geprüft).

```
pull_request / merge_group ─► ci.yml ─────► quality.yml
                                              ├─► quality (npm ci → lint → format → typecheck → test:coverage → perf:edge-routing → seo:llms:check → build)
                                              ├─► workflow-lint (actionlint mit shellcheck + shellcheck auf Repo-Skripten)
                                              ├─► requirements-matrix-check
                                              ├─► e2e-build (./out einmalig bauen) ─► e2e-shard (4× parallel, --shard=1..4/4) ─► e2e (Aggregator)
                                              └─► visual (Pixel-Baselines & Lighthouse)
pull_request / merge_group ─► codeql.yml ─► analyze (Matrix: javascript-typescript, actions)

push / workflow_run (CI) / schedule (15m) / workflow_dispatch ─► deploy.yml ─► check-freshness (read-only)
                                                                                 └─► quality.yml (run-visual: false)
                                                                                       └─► build (Pages, basePath) ─► deploy ─► smoke-check (HTTP 200)
push (default) ─► codeql.yml ─► analyze (Matrix: javascript-typescript, actions)
```

Weil `deploy.yml` denselben wiederverwendbaren Workflow aufruft wie `ci.yml`,
kann ein Deploy nicht mit einer schwächeren funktionalen Prüfung laufen als ein PR.
Das visuelle Gate (`visual`: Pixel-Baselines & Lighthouse) wird über den
`workflow_call`-Parameter `run-visual` (Standard: `true`) gesteuert: Es läuft auf
Pull Requests, Merge-Queue-Prüfungen (`merge_group`) sowie manuellen `ci.yml`-Läufen (`workflow_dispatch`), während
`deploy.yml` es mit `run-visual: false` überspringt, damit Lighthouse-Schwankungen
auf geteilten Runnern keine Produktiv-Deploys blockieren.

### 1.1 Geshardete Playwright-E2E-Architektur & lokaler Shard-Lauf

Die funktionalen Playwright-Tests (`--grep-invert "hält die Baseline"`) laufen in `quality.yml` über drei gekoppelte Jobs statt auf einem einzelnen Runner:

1. **`e2e-build`** stellt den Next.js-Build-Cache wieder her, baut `./out` einmalig (`npm run build`) und lädt das Artefakt `e2e-static-export` kurzlebig hoch (`retention-days: 1`).
2. **`e2e-shard`** läuft als 4-fach-Matrix (`shard: [1, 2, 3, 4]`, `fail-fast: false`), lädt `e2e-static-export` nach `./out` herunter, cached `~/.cache/ms-playwright` über `actions/cache` (Key: `runner.os` + `@playwright/test`-Version aus `package-lock.json`), installiert Systembibliotheken via `npx playwright install-deps chromium` und führt `npx playwright test --grep-invert "hält die Baseline" --shard=${{ matrix.shard }}/4` aus. Bei Fehlern lädt jeder Shard seinen Report unter dem eindeutigen Namen `playwright-report-shard-<N>` hoch.
3. **`e2e`** (`End-to-End (Playwright)`) hängt mit `if: always()` an `e2e-shard` und bricht ab, solange `needs.e2e-shard.result != 'success'`. Dadurch bleibt der bestehende Pflicht-Status-Check `Quality Gate / End-to-End (Playwright)` im Repository-Ruleset stabil.

Einzelnen CI-Shard lokal ausführen (nach einmaligem `npm run e2e:install`):

```bash
npm run build
npx playwright test --grep-invert "hält die Baseline" --shard=1/4
```

### 1.2 CodeQL SAST & Workflow-/Shell-Lint (`actionlint` + `shellcheck`)

- **CodeQL (`.github/workflows/codeql.yml`)**: Analysiert Anwendungscode (`javascript-typescript`) und Workflow-Dateien (`actions`) auf `pull_request`, `merge_group`, `push` nach `main`, wöchentlichem `schedule` sowie `workflow_dispatch` (`build-mode: none`, `timeout-minutes: 30`, alle Actions per 40-Zeichen Commit-SHA gepinnt). Berechtigungsmodell: Top-Level `contents: read`; `security-events: write` und `actions: read` ausschließlich auf dem `analyze`-Job (kein anderer Workflow erhält `security-events: write`).
- **Workflow- & Shell-Lint (`workflow-lint` in `.github/workflows/quality.yml`)**: Läuft parallel und blockierend sowohl auf PRs (`ci.yml`) als auch vor jedem Deploy (`deploy.yml`). Führt `actionlint` (SHA-gepinnt, mit aktivierter `shellcheck`-Integration für eingebettete `run:`-Blöcke) über `.github/workflows/*.yml` sowie `shellcheck` über die Repository-Shell-Skripte aus.

Lokale Prüfung (identisch zu CI):

```bash
actionlint .github/workflows/*.yml
shellcheck \
  scripts/git-hooks/pre-commit \
  scripts/git-hooks/pre-push \
  scripts/maintenance/cleanup-merged-branches.sh
```

### 1.3 Auto-Merge über GitHub-App-Token & Catch-up-Deploy

GitHub unterdrückt nachgelagerte `on: push`-Workflows (`deploy.yml`, `codeql.yml`, `routing-diagnostic.yml`), wenn Auto-Merge mit dem Standard-`secrets.GITHUB_TOKEN` aktiviert wurde. Deshalb authentifiziert sich `.github/workflows/auto-merge-stitch.yml` ausschließlich über eine dedizierte, minimal berechtigte GitHub App:

1. **GitHub App registrieren** (_Settings → Developer settings → GitHub Apps → New GitHub App_):
   - Name z. B. `camp-auto-merge`, Webhook deaktivieren (`Active` aus).
   - **Repository permissions** (ausschließlich diese beiden Scopes vergeben):
     - `Contents`: `Read and write`
     - `Pull requests`: `Read and write`
   - **Ausdrücklich nicht vergeben**: `Workflows`, `Pages`, `Actions`, `Security events`.
2. **Private Key erzeugen & App installieren**:
   - In den App-Einstellungen unter _Private keys_ einen neuen PEM-Schlüssel generieren (niemals ins Repository oder in Workflow-Logs schreiben).
   - App unter _Install App_ ausschließlich für das Repository `CAZE7/Camp` installieren.
3. **Repository-Variable & Secret hinterlegen** (_Settings → Secrets and variables → Actions_):
   - **Variable** `AUTO_MERGE_APP_ID` (`vars.AUTO_MERGE_APP_ID`): App-ID aus den App-Einstellungen.
   - **Secret** `AUTO_MERGE_APP_PRIVATE_KEY` (`secrets.AUTO_MERGE_APP_PRIVATE_KEY`): vollständiger PEM-Inhalt des Private Keys.
   - Fehlen `AUTO_MERGE_APP_ID` oder `AUTO_MERGE_APP_PRIVATE_KEY`, bricht der Prüfschritt vor der Token-Erzeugung mit `::error::` ab und überspringt Auto-Merge ohne Fallback auf `secrets.GITHUB_TOKEN`.
4. **Einmaliger Catch-up-Deploy nach Aktivierung (`workflow_dispatch`)**:
   - Um GitHub Pages nach zuvor übersprungenen Auto-Merge-Commits einmalig auf den aktuellen Stand von `main` inklusive SLSA-Provenance zu bringen, `deploy.yml` manuell auf `main` auslösen:
     ```bash
     gh workflow run deploy.yml --ref main
     ```
     (Alternativ in GitHub: _Actions → Deploy to GitHub Pages → Run workflow → Branch `main`_.)

## 2. Härtungen gegenüber dem Vorgängerstand

| Vorher (`deploy.yml` / `ci.yml` alt)                                                  | Jetzt                                                              | Warum                                                                                                         |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `npm ci` mit 3 Retries, danach `rm -f package-lock.json && npm install`               | Nur `npm ci`                                                       | Der Fallback baute im Fehlerfall ein **anderes** Abhängigkeits-Set — der Build war nicht mehr reproduzierbar  |
| `NODE_VERSION: "20"` hartkodiert, `.nvmrc` sagte `22`                                 | `node-version-file: .nvmrc`                                        | CI und lokale Entwicklung liefen auf verschiedenen Major-Versionen                                            |
| `workflow_dispatch` mit `skip_tests`                                                  | Kein Notausgang                                                    | „Deploy nur bei erfolgreicher Qualitätsprüfung“                                                               |
| `if: always() && needs.test.result == 'skipped'` erlaubt                              | Kein `always()`                                                    | Übersprungene Tests galten als bestanden                                                                      |
| Fehlender Lint/Format/Coverage im CI-Gate                                             | Vollständiges Gate (`npm run check`)                               | Lücken führten zu stillen Regressionen und Drift zwischen lokal und CI                                        |
| Doppelläufe durch parallele `push` + `pull_request`-Trigger                           | `ci.yml` auf `pull_request`, `merge_group` und `workflow_dispatch` | Halbiert CI-Laufzeit und prüft Merge-Queue-Kombinationen vor dem Merge                                        |
| Kein Smoke-Check nach Veröffentlichung                                                | Post-Deploy HTTP 200 Smoke-Check                                   | Sofortige Erkennung von Deployment- oder BasePath-Problemen                                                   |
| Top-Level `pages: write`, `id-token: write`, `pull-requests: write` für **alle** Jobs | Top-Level `contents: read`, Schreibrechte nur in `build`/`deploy`  | Minimaler Berechtigungsumfang (Least Privilege)                                                               |
| `actions/checkout` mit Standard-Credentials                                           | `persist-credentials: false`                                       | Kein GITHUB_TOKEN im Runner-Git-Config                                                                        |
| Actions per Tag gepinnt (`@v4`, `@v5`)                                                | Strikt per 40-Zeichen Commit-SHA gepinnt                           | Schutz vor Supply-Chain-Manipulationen                                                                        |
| Kein Zeitlimit                                                                        | `timeout-minutes: 30`                                              | Hängende Läufe blockieren das Gate nicht dauerhaft                                                            |
| `branches-ignore: ["gh-pages"]` startete Runs auf jedem Agent-Branch                  | `on.push.branches` enthält nur den aktiven Default-Branch          | Vermeidet Skipped-Rauschen und unnötige Warteschlangen-Einträge                                               |
| `pages-true` + `cancel-in-progress: true`                                             | gemeinsame Gruppe `pages`, `cancel-in-progress: false`             | Ein laufender Produktiv-Deploy wird bei einem neuen Merge nicht abgebrochen                                   |
| `baselines.yml` mit `continue-on-error: true` und `if: always()` auf Upload           | Fail-Fast-Aufnahme, PNG-Prüfung, `if-no-files-found: error`        | Verhindert maskierte Playwright-/Hash-Fehler und das Hochladen leerer oder unvollständiger Baseline-Artefakte |

## 2.1 Pages-Deploy-Fix — Übergabe erforderlich

Der Fix ist lokal in diesem Branch vorbereitet und durch Regressionstests
abgesichert. GitHub hat den Push der echten Workflow-Datei mit der Meldung
`refusing to allow a GitHub App to create or update workflow ... without
workflows permission` abgelehnt; deshalb ist PR [#377](https://github.com/CAZE7/Camp/pull/377)
als transportierbarer Patch vorhanden. Ein Agent oder Repo-Admin mit
`workflows:write` muss die drei echten Dateien übernehmen. Die vollständige
Übergabe mit den nötigen Settings-Schritten steht in `agent.md` und
`docs/ci/pages-deploy-handoff-prompt.md`.

Wichtig: Der aktive Default-Branch ist `main`. `deploy.yml` begrenzt
`on.push.branches` explizit auf `["main"]`, weil GitHub-Action-Trigger keine
Ausdrücke für `github.event.repository.default_branch` auswerten. Der Wächter
`npm run ci:verify-deploy-trigger` im Quality Gate prüft diesen Abgleich auf
jedem Lauf. Bei einem späteren Wechsel des Default-Branches müssen
Default-Branch, Pages-Quelle, `github-pages`-Environment-Regel, Repository-Ruleset
und Workflow-Liste gemeinsam angepasst werden.

## 3. Belege

### 3.1 Workflow-Invarianten sind getestet

`scripts/ci/workflows.test.ts` parst die YAML-Dateien und prüft:

- Gültiges YAML und Jobs vorhanden
- 1:1-Synchronität zwischen `.github/workflows/` und `docs/ci/workflows/`
- Keine verbotenen Lockfile-Manipulationen
- `npm ci` ohne Fallback
- `node-version-file: .nvmrc`
- Quality Gate führt Lint, Format, Typechecks, Coverage-Tests, Perf-Gate, den blockierenden LLMs-Sync-Check (`npm run seo:llms:check` für alle `public/llms*.txt`-Artefakte vor `npm run build`) und den Build aus
- `run-visual`-Input steht in `quality.yml` auf `default: true`, wird in `ci.yml` nicht deaktiviert und in `deploy.yml` auf `false` gesetzt
- Trigger-Entkoppelung (`ci.yml` triggert auf `pull_request`, `merge_group` und `workflow_dispatch`; kein redundanter `push`-Trigger)
- `deploy.yml` triggert auf `push` (`main`), `workflow_run` (`CI` abgeschlossen auf `main`), `schedule` (`*/15 * * * *`) und `workflow_dispatch`; ein read-only `check-freshness`-Job (`contents: read`, `actions: read`, `timeout-minutes: 5`) vergleicht bei `workflow_run`/`schedule` den aktuellen `main`-HEAD gegen den letzten erfolgreichen `deploy.yml`-Lauf (`head_sha`) und überspringt `quality`, `build` und `deploy` sauber, wenn der Stand bereits live ist (während `push` und `workflow_dispatch` immer sofort deployen)
- Smoke-Check im Deploy-Job vorhanden
- `quality.yml` enthält den blockierenden `workflow-lint`-Job (`actionlint` mit `shellcheck` + `shellcheck` für alle Repository-Shell-Skripte)
- `codeql.yml` triggert auf `pull_request`, `merge_group`, `push` (`main`) und `schedule`, scannt `javascript-typescript` und `actions`, setzt `timeout-minutes > 0` und beschränkt `security-events: write` strikt auf den `analyze`-Job
- Statische Parität zwischen blockierenden Jobs in `quality.yml`/`codeql.yml` und `REQUIRED_STATUS_CHECK_CONTEXTS` in `scripts/maintenance/syncMainRuleset.ts`
- `baselines.yml` verbietet `continue-on-error: true`, prüft generierte PNG-Snapshots vor dem Upload und erzwingt auf `actions/upload-artifact` `if-no-files-found: error` ohne `if: always()` (nur `Befund zusammenfassen` behält `if: always()`)
- `auto-merge-stitch.yml` verbietet `secrets.GITHUB_TOKEN`, prüft `vars.AUTO_MERGE_APP_ID` und `secrets.AUTO_MERGE_APP_PRIVATE_KEY` vor dem Token-Minting, nutzt ein SHA-gepinntes `actions/create-github-app-token` mit `contents: read`-Job-Permissions und setzt `timeout-minutes > 0`
- Minimale Berechtigungen und SHA-Pins auf allen Actions

### 3.2 Kaputtes Lockfile scheitert reproduzierbar

`npm run ci:verify-lockfile-gate` prüft, dass Abweichungen zwischen `package.json` und `package-lock.json` reproduzierbar scheitern.

## 4. Branch Protection & Governance

Der Workflow allein blockiert noch nichts — er muss als Pflicht-Check eingetragen werden. Einmalig auf GitHub (Repo-Admin nötig):

### 4.1 Repository Ruleset & GitHub Merge Queue einrichten

**Ziel-Branch:** `main` (`~DEFAULT_BRANCH`) — **ohne** Bypass-Akteure (`bypass_actors: []`), sodass auch Repository-Admins denselben Prüfungen und der Merge Queue unterliegen.

Regeln im aktiven Repository Ruleset (`enforcement: "active"`):

1. **Restrict deletions** (`deletion`) und **Block force pushes** (`non_fast_forward`): Aktiviert.
2. **Require status checks to pass before merging** (`required_status_checks`, `strict_required_status_checks_policy: true`):
   - Status Check: **`Quality Gate / Typecheck, Tests & Build`**
   - Status Check: **`Quality Gate / End-to-End (Playwright)`**
   - Status Check: **`Quality Gate / Workflow & Shell Lint`**
   - Status Check: **`Quality Gate / Requirements-Matrix Konsistenzcheck`**
   - Status Check: **`CodeQL (javascript-typescript)`**
   - Status Check: **`CodeQL (actions)`**
   - Wichtig: Exakte Live-Check-Namen ohne `CI / `-Präfix verwenden, damit die Merge Queue nicht endlos auf einen fehlbenannten Check wartet.
   - **Bewusst nicht verpflichtend (Advisory):** **`Quality Gate / Visuelles Gate (Pixel & Lighthouse)`** bleibt als sichtbarer, nicht-blockierender Hinweis-Check außerhalb von `required_status_checks`. Gründe: `deploy.yml` (Z. 57–58) überspringt den Job explizit mit `run-visual: false`; `quality.yml` (Z. 432–438) trennt Pixelgenauigkeit bewusst von der funktionalen Deploy-Freigabe, nachdem ein einzelner Baseline-Diff den Produktiv-Deploy für 16 Tage blockierte; zudem unterliegt Lighthouse auf geteilten GitHub-Runnern Messstreuungen (`TEST-005` in `docs/ai/KNOWN-PROBLEMS.md`), die sonst die Merge Queue unnötig blockieren würden.
3. **Require merge queue** (`merge_queue`):
   - `grouping_strategy: "ALLGREEN"`
   - `min_entries_to_merge: 1`, `max_entries_to_merge: 5`
   - GitHub erstellt vor dem Fortschreiben von `main` einen temporären Merge-Group-Commit, löst `.github/workflows/ci.yml` und `.github/workflows/codeql.yml` per `merge_group` aus und verhindert sowohl veraltete semantische Konflikte als auch abgebrochene `deploy.yml`-Läufe bei schnellen Merge-Serien.
4. **CODEOWNERS**: `.github/CODEOWNERS` ist hinterlegt (`* @CAZE7`).

### 4.2 GitHub CLI Befehle für Repository Ruleset & Merge Queue

Aktives Repository Ruleset auf `main` (`~DEFAULT_BRANCH`) anlegen (Repo-Admin erforderlich):

```bash
gh api -X POST repos/CAZE7/Camp/rulesets \
  -H "Accept: application/vnd.github+json" \
  --input - <<'EOF'
{
  "name": "main Merge Queue & Quality Gate",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": {
    "ref_name": {
      "include": ["~DEFAULT_BRANCH"],
      "exclude": []
    }
  },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": true,
        "required_status_checks": [
          { "context": "Quality Gate / Typecheck, Tests & Build" },
          { "context": "Quality Gate / End-to-End (Playwright)" },
          { "context": "Quality Gate / Workflow & Shell Lint" },
          { "context": "Quality Gate / Requirements-Matrix Konsistenzcheck" },
          { "context": "CodeQL (javascript-typescript)" },
          { "context": "CodeQL (actions)" }
        ]
      }
    },
    {
      "type": "merge_queue",
      "parameters": {
        "check_response_timeout_minutes": 60,
        "grouping_strategy": "ALLGREEN",
        "max_entries_to_build": 5,
        "max_entries_to_merge": 5,
        "merge_method": "SQUASH",
        "min_entries_to_merge": 1,
        "min_entries_to_merge_wait_minutes": 5
      }
    }
  ]
}
EOF
```

Empfohlenes Betreiber-Skript zum lokalen Drift-Check (`--dry-run`, beendet mit Exit-Code 1 bei Abweichungen) sowie zum Anlegen/Aktualisieren und Verifizieren (`--execute`, Repo-Admin erforderlich; **erst ausführen, nachdem der `merge_group:`-Trigger in `.github/workflows/codeql.yml` auf `main` gemergt wurde**, damit die Merge Queue nicht auf unausgelöste CodeQL-Checks wartet):

```bash
# 1. Live-Ruleset auf Drift prüfen (schreibfrei, Exit-Code != 0 bei Abweichung)
npm run maintenance:sync-main-ruleset -- --dry-run

# 2. Ruleset aktivieren/aktualisieren und unmittelbar verifizieren (Repo-Admin)
npm run maintenance:sync-main-ruleset -- --execute

# 3. Erst nachdem ein Test-PR sauber über die Merge Queue gemergt wurde, die überlappende Classic-Regel entfernen
gh api -X DELETE repos/CAZE7/Camp/branches/main/protection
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
