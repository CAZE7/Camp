/**
 * scripts/maintenance/syncMainRuleset.ts
 *
 * Lokales Betreiber-Skript zum Prüfen (`--dry-run`) sowie Anlegen/Aktualisieren
 * und Verifizieren (`--execute`) des GitHub-Repository-Rulesets auf `main`
 * (`~DEFAULT_BRANCH`) inklusive Merge Queue über die GitHub CLI (`gh api`).
 *
 * Standardmäßig läuft das Skript im `--dry-run`-Modus, verändert nichts auf
 * GitHub und beendet sich bei erkannter Drift mit Exit-Code 1.
 * Erst mit `--execute` wird das Ruleset angelegt bzw. aktualisiert und
 * anschließend live verifiziert.
 *
 * Aufruf:
 *   npm run maintenance:sync-main-ruleset -- --dry-run
 *   npm run maintenance:sync-main-ruleset -- --execute
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_REPO = 'CAZE7/Camp';
export const MAIN_RULESET_NAME = 'main Merge Queue & Quality Gate';
export const REQUIRED_STATUS_CHECK_CONTEXTS = [
  'Quality Gate / Typecheck, Tests & Build',
  'Quality Gate / End-to-End (Playwright)',
  'Quality Gate / Workflow & Shell Lint',
  'Quality Gate / Requirements-Matrix Konsistenzcheck',
  'CodeQL (javascript-typescript)',
  'CodeQL (actions)',
] as const;

export type RulesetRule =
  | { type: 'deletion' }
  | { type: 'non_fast_forward' }
  | {
      type: 'required_status_checks';
      parameters: {
        strict_required_status_checks_policy: boolean;
        required_status_checks: Array<{ context: string }>;
      };
    }
  | {
      type: 'merge_queue';
      parameters: {
        check_response_timeout_minutes: number;
        grouping_strategy: 'ALLGREEN' | 'HEADGREEN';
        max_entries_to_build: number;
        max_entries_to_merge: number;
        merge_method: 'MERGE' | 'SQUASH' | 'REBASE';
        min_entries_to_merge: number;
        min_entries_to_merge_wait_minutes: number;
      };
    };

export type MainRulesetPayload = {
  name: string;
  target: 'branch';
  enforcement: 'active';
  bypass_actors: unknown[];
  conditions: {
    ref_name: {
      include: string[];
      exclude: string[];
    };
  };
  rules: RulesetRule[];
};

export type RulesetSummary = {
  id: number;
  name?: string;
  target?: string;
  enforcement?: string;
};

export type LiveRuleset = {
  id?: number;
  name?: string;
  target?: string;
  enforcement?: string;
  bypass_actors?: unknown[];
  conditions?: {
    ref_name?: {
      include?: string[];
      exclude?: string[];
    };
  };
  rules?: Array<{
    type?: string;
    parameters?: Record<string, unknown>;
  }>;
};

export type CliOptions = {
  execute: boolean;
  repo: string;
};

export type GhApiRunner = (args: string[], input?: string) => string;

export type SyncResult = {
  compliant: boolean;
  action: 'none' | 'create' | 'update';
  rulesetId: number | null;
  drift: string[];
  report: string;
};

/** Erzeugt die verbindliche Ziel-Konfiguration für das `main`-Ruleset (identisch zu `docs/CI.md`). */
export function buildMainRulesetPayload(): MainRulesetPayload {
  return {
    name: MAIN_RULESET_NAME,
    target: 'branch',
    enforcement: 'active',
    bypass_actors: [],
    conditions: {
      ref_name: {
        include: ['~DEFAULT_BRANCH'],
        exclude: [],
      },
    },
    rules: [
      { type: 'deletion' },
      { type: 'non_fast_forward' },
      {
        type: 'required_status_checks',
        parameters: {
          strict_required_status_checks_policy: true,
          required_status_checks: REQUIRED_STATUS_CHECK_CONTEXTS.map((context) => ({ context })),
        },
      },
      {
        type: 'merge_queue',
        parameters: {
          check_response_timeout_minutes: 60,
          grouping_strategy: 'ALLGREEN',
          max_entries_to_build: 5,
          max_entries_to_merge: 5,
          merge_method: 'SQUASH',
          min_entries_to_merge: 1,
          min_entries_to_merge_wait_minutes: 5,
        },
      },
    ],
  };
}

/** Parst CLI-Flags; Standard ist immer `--dry-run`. */
export function parseCliArgs(argv: readonly string[]): CliOptions {
  let dryRun = false;
  let execute = false;
  let repo = DEFAULT_REPO;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--execute') {
      execute = true;
    } else if (arg === '--repo') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Option --repo erfordert einen Wert im Format owner/repo.');
      }
      repo = next.trim();
      i += 1;
    } else {
      throw new Error(`Unbekannte Option: ${arg} (erlaubt: --dry-run, --execute, --repo <owner/repo>)`);
    }
  }

  if (dryRun && execute) {
    throw new Error('--dry-run und --execute schließen sich gegenseitig aus.');
  }

  return { execute, repo };
}

/** Findet das passende Branch-Ruleset anhand des kanonischen Namens. */
export function findMatchingRulesetSummary(
  rulesets: readonly RulesetSummary[],
  expectedName: string = MAIN_RULESET_NAME
): RulesetSummary | null {
  return rulesets.find((item) => item.name === expectedName && item.target === 'branch') ?? null;
}

/** Erzeugt die `gh api`-Argumentliste zum Anlegen (`POST`) oder Aktualisieren (`PUT`). */
export function buildGhRulesetApiArgs(repo: string, existingRulesetId?: number | null): string[] {
  const endpoint =
    typeof existingRulesetId === 'number'
      ? `repos/${repo}/rulesets/${existingRulesetId}`
      : `repos/${repo}/rulesets`;
  const method = typeof existingRulesetId === 'number' ? 'PUT' : 'POST';

  return ['api', '-X', method, endpoint, '-H', 'Accept: application/vnd.github+json', '--input', '-'];
}

/** Vergleicht ein Live-Ruleset gegen die Ziel-Konfiguration und liefert alle Drift-Punkte. */
export function evaluateRulesetDrift(
  live: LiveRuleset | null,
  expected: MainRulesetPayload = buildMainRulesetPayload()
): string[] {
  if (!live) {
    return [`Kein aktives Ruleset "${expected.name}" auf ~DEFAULT_BRANCH gefunden.`];
  }

  const drift: string[] = [];

  if (live.name !== expected.name) {
    drift.push(`name weicht ab: erwartet "${expected.name}", gefunden "${live.name ?? ''}"`);
  }
  if (live.target !== expected.target) {
    drift.push(`target weicht ab: erwartet "${expected.target}", gefunden "${live.target ?? ''}"`);
  }
  if (live.enforcement !== expected.enforcement) {
    drift.push(
      `enforcement weicht ab: erwartet "${expected.enforcement}", gefunden "${live.enforcement ?? ''}"`
    );
  }

  const bypassActors = Array.isArray(live.bypass_actors) ? live.bypass_actors : null;
  if (!bypassActors || bypassActors.length > 0) {
    drift.push(
      `bypass_actors muss leer sein ([]), gefunden: ${bypassActors ? JSON.stringify(bypassActors) : 'fehlt'}`
    );
  }

  const include = live.conditions?.ref_name?.include ?? [];
  const exclude = live.conditions?.ref_name?.exclude ?? [];
  if (JSON.stringify(include) !== JSON.stringify(expected.conditions.ref_name.include)) {
    drift.push(
      `conditions.ref_name.include weicht ab: erwartet ${JSON.stringify(expected.conditions.ref_name.include)}, gefunden ${JSON.stringify(include)}`
    );
  }
  if (JSON.stringify(exclude) !== JSON.stringify(expected.conditions.ref_name.exclude)) {
    drift.push(
      `conditions.ref_name.exclude weicht ab: erwartet ${JSON.stringify(expected.conditions.ref_name.exclude)}, gefunden ${JSON.stringify(exclude)}`
    );
  }

  const rules = Array.isArray(live.rules) ? live.rules : [];

  if (!rules.some((rule) => rule.type === 'deletion')) {
    drift.push('Regel "deletion" fehlt.');
  }
  if (!rules.some((rule) => rule.type === 'non_fast_forward')) {
    drift.push('Regel "non_fast_forward" fehlt.');
  }

  const expectedStatusRule = expected.rules.find((rule) => rule.type === 'required_status_checks');
  const liveStatusRule = rules.find((rule) => rule.type === 'required_status_checks');
  if (!liveStatusRule || !liveStatusRule.parameters) {
    drift.push('Regel "required_status_checks" fehlt.');
  } else if (expectedStatusRule?.type === 'required_status_checks') {
    const liveStrict = liveStatusRule.parameters['strict_required_status_checks_policy'];
    if (liveStrict !== expectedStatusRule.parameters.strict_required_status_checks_policy) {
      drift.push(
        `required_status_checks.strict_required_status_checks_policy weicht ab: erwartet true, gefunden ${JSON.stringify(liveStrict)}`
      );
    }

    const rawChecks = liveStatusRule.parameters['required_status_checks'];
    const liveContexts = Array.isArray(rawChecks)
      ? rawChecks
          .map((entry) =>
            entry && typeof entry === 'object' && typeof (entry as { context?: unknown }).context === 'string'
              ? (entry as { context: string }).context
              : ''
          )
          .filter(Boolean)
          .sort()
      : [];
    const expectedContexts = expectedStatusRule.parameters.required_status_checks
      .map((entry) => entry.context)
      .sort();

    if (JSON.stringify(liveContexts) !== JSON.stringify(expectedContexts)) {
      drift.push(
        `required_status_checks.required_status_checks weicht ab: erwartet ${JSON.stringify(expectedContexts)}, gefunden ${JSON.stringify(liveContexts)}`
      );
    }
  }

  const expectedQueueRule = expected.rules.find((rule) => rule.type === 'merge_queue');
  const liveQueueRule = rules.find((rule) => rule.type === 'merge_queue');
  if (!liveQueueRule || !liveQueueRule.parameters) {
    drift.push('Regel "merge_queue" fehlt.');
  } else if (expectedQueueRule?.type === 'merge_queue') {
    for (const [key, expectedValue] of Object.entries(expectedQueueRule.parameters)) {
      const liveValue = liveQueueRule.parameters[key];
      if (liveValue !== expectedValue) {
        drift.push(
          `merge_queue.${key} weicht ab: erwartet ${JSON.stringify(expectedValue)}, gefunden ${JSON.stringify(liveValue)}`
        );
      }
    }
  }

  return drift;
}

function shellQuote(value: string): string {
  return /^[a-zA-Z0-9._/:=-]+$/.test(value) ? value : JSON.stringify(value);
}

/** Formatiert den lesbaren Dry-Run-Bericht inkl. exaktem `gh api`-Befehl. */
export function formatDryRunReport(
  repo: string,
  existingRulesetId: number | null,
  drift: readonly string[]
): string {
  const args = buildGhRulesetApiArgs(repo, existingRulesetId);
  const command = ['gh', ...args.map(shellQuote)].join(' ');
  const statusLine =
    drift.length === 0
      ? 'Status:     OK (Live-Ruleset entspricht der Soll-Konfiguration)'
      : `Status:     DRIFT (${drift.length} Abweichung(en) gefunden)`;

  const lines = [
    '[sync-main-ruleset] Modus: DRY-RUN (keine Änderungen auf GitHub; zum Anwenden --execute übergeben)',
    `Repository: ${repo}`,
    `Ruleset:    ${MAIN_RULESET_NAME}${existingRulesetId !== null ? ` (ID ${existingRulesetId})` : ' (nicht vorhanden)'}`,
    statusLine,
  ];

  if (drift.length > 0) {
    lines.push('Abweichungen:');
    for (const item of drift) {
      lines.push(`  - ${item}`);
    }
    lines.push(`Geplanter Befehl (--execute): ${command}`);
  }

  return lines.join('\n');
}

function defaultExecGh(args: string[], input?: string): string {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    ...(input !== undefined ? { input } : {}),
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function parseJsonResponse<T>(raw: string, context: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch (error) {
    throw new Error(
      `Ungültige JSON-Antwort von gh api (${context}): ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
}

/** Führt Prüfung (`--dry-run`) oder Anlage/Aktualisierung + Verifikation (`--execute`) aus. */
export function syncMainRuleset(options: CliOptions, execGh: GhApiRunner = defaultExecGh): SyncResult {
  const expected = buildMainRulesetPayload();

  const listRaw = execGh([
    'api',
    `repos/${options.repo}/rulesets`,
    '-H',
    'Accept: application/vnd.github+json',
  ]);
  const summaries = parseJsonResponse<RulesetSummary[]>(listRaw, `GET repos/${options.repo}/rulesets`);
  const existingSummary = findMatchingRulesetSummary(summaries, expected.name);

  let liveRuleset: LiveRuleset | null = null;
  if (existingSummary) {
    const detailRaw = execGh([
      'api',
      `repos/${options.repo}/rulesets/${existingSummary.id}`,
      '-H',
      'Accept: application/vnd.github+json',
    ]);
    liveRuleset = parseJsonResponse<LiveRuleset>(
      detailRaw,
      `GET repos/${options.repo}/rulesets/${existingSummary.id}`
    );
  }

  const initialDrift = evaluateRulesetDrift(liveRuleset, expected);

  if (!options.execute) {
    const report = formatDryRunReport(options.repo, existingSummary?.id ?? null, initialDrift);
    return {
      compliant: initialDrift.length === 0,
      action: initialDrift.length === 0 ? 'none' : existingSummary ? 'update' : 'create',
      rulesetId: existingSummary?.id ?? null,
      drift: initialDrift,
      report,
    };
  }

  const writeArgs = buildGhRulesetApiArgs(options.repo, existingSummary?.id ?? null);
  const action: 'create' | 'update' = existingSummary ? 'update' : 'create';
  const writeRaw = execGh(writeArgs, JSON.stringify(expected, null, 2));
  const written = parseJsonResponse<LiveRuleset>(writeRaw, `${action.toUpperCase()} ruleset`);
  const targetId = written.id ?? existingSummary?.id ?? null;

  if (targetId === null) {
    throw new Error('GitHub API lieferte keine Ruleset-ID nach dem Speichern zurück.');
  }

  const verifiedRaw = execGh([
    'api',
    `repos/${options.repo}/rulesets/${targetId}`,
    '-H',
    'Accept: application/vnd.github+json',
  ]);
  const verified = parseJsonResponse<LiveRuleset>(
    verifiedRaw,
    `GET repos/${options.repo}/rulesets/${targetId}`
  );
  const remainingDrift = evaluateRulesetDrift(verified, expected);

  if (remainingDrift.length > 0) {
    throw new Error(
      `Ruleset (ID ${targetId}) weist nach --execute weiterhin Drift auf:\n- ${remainingDrift.join('\n- ')}`
    );
  }

  const report = [
    `[sync-main-ruleset] Modus: EXECUTE (${action === 'create' ? 'angelegt' : 'aktualisiert'} & verifiziert)`,
    `Repository: ${options.repo}`,
    `Ruleset:    ${expected.name} (ID ${targetId})`,
    'Status:     OK (enforcement: active, bypass_actors: [], merge_queue: ALLGREEN/SQUASH)',
  ].join('\n');

  return {
    compliant: true,
    action,
    rulesetId: targetId,
    drift: [],
    report,
  };
}

function main(): void {
  const options = parseCliArgs(process.argv.slice(2));
  const result = syncMainRuleset(options);
  console.log(result.report);
  if (!result.compliant) {
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1];
if (invokedPath && resolve(invokedPath) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`[sync-main-ruleset] Fehler: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
