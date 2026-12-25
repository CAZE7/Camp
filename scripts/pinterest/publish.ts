/**
 * scripts/pinterest/publish.ts — Guarded CLI for the Pinterest API v5
 * board setup and pin publishing workflow for `12v-planer.de`.
 *
 * Usage:
 *   npm run pinterest:publish -- verify-catalog --tools GET_PROFILE,LIST_BOARDS,...
 *   npm run pinterest:publish -- verify-scopes --scopes boards:read,boards:write,pins:read,pins:write,user_accounts:read
 *   npm run pinterest:publish -- dry-run --batch batch.json [--offline] [--max-pins 5] [--pace-ms 5000]
 *   npm run pinterest:publish -- publish --batch batch.json --approve <planDigest> --approved-by <name> [--max-pins 5] [--pace-ms 5000] [--log path/to/log.jsonl]
 *
 * Security guardrails:
 * - Default workflow is dry-run (zero writes).
 * - `publish` requires explicit human approval (`--approve <digest>` + `--approved-by <name>`).
 * - Writes are blocked automatically when CI / background env vars are set.
 * - `PINTEREST_ACCESS_TOKEN` is read from process.env at runtime only and never logged.
 */

import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  buildPublishPlan,
  DEFAULT_MAX_PINS_PER_RUN,
  DEFAULT_PACE_INTERVAL_MS,
  executeApprovedPublish,
  PinterestV5Client,
  validateOAuthScopes,
  verifyComposioCatalog,
  type PinterestBoard,
  type PinterestPin,
  type PinterestTransport,
  type PublishBatchInput,
  type PublishLogEntry,
} from '@/lib/pinterest';

export interface CliIo {
  log: (line: string) => void;
  error: (line: string) => void;
  env?: Readonly<Record<string, string | undefined>>;
  transportFactory?: (accessToken: string) => PinterestTransport;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  runId?: string;
}

interface ParsedArgs {
  command: string | undefined;
  flags: Map<string, string | true>;
}

export function parseCliArgs(argv: readonly string[]): ParsedArgs {
  const command = argv[2];
  const flags = new Map<string, string | true>();

  for (let i = 3; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token || !token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags.set(key, next);
      i += 1;
    } else {
      flags.set(key, true);
    }
  }

  return { command, flags };
}

function getStringFlag(flags: Map<string, string | true>, name: string): string | undefined {
  const value = flags.get(name);
  return typeof value === 'string' ? value : undefined;
}

function parseListFlag(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed) && parsed.every((item): item is string => typeof item === 'string')) {
      return parsed;
    }
    throw new Error('Expected JSON array of strings.');
  }
  return trimmed
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function loadBatchFile(filePath: string): PublishBatchInput {
  const raw: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Batch file must contain a JSON object with "boards" and "pins" arrays.');
  }
  const record = raw as Record<string, unknown>;
  const boards = Array.isArray(record.boards) ? (record.boards as PublishBatchInput['boards']) : [];
  const pins = Array.isArray(record.pins) ? (record.pins as PublishBatchInput['pins']) : [];
  return { boards, pins };
}

function createOfflineReadTransport(
  snapshotPath?: string
): Pick<PinterestTransport, 'listBoards' | 'listPins'> {
  if (!snapshotPath) {
    return {
      listBoards: () => Promise.resolve([]),
      listPins: () => Promise.resolve([]),
    };
  }
  const raw: unknown = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  const record = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const boards = Array.isArray(record.boards) ? (record.boards as PinterestBoard[]) : [];
  const pins = Array.isArray(record.pins) ? (record.pins as PinterestPin[]) : [];
  return {
    listBoards: () => Promise.resolve(boards),
    listPins: () => Promise.resolve(pins),
  };
}

export function appendPublishLog(logPath: string, entries: readonly PublishLogEntry[]): void {
  if (entries.length === 0) return;
  mkdirSync(dirname(logPath), { recursive: true });
  const lines = entries.map((entry) => JSON.stringify(entry)).join('\n');
  appendFileSync(logPath, `${lines}\n`, 'utf8');
}

export async function runPinterestCli(argv: readonly string[], io: CliIo): Promise<number> {
  const env = io.env ?? process.env;
  const { command, flags } = parseCliArgs(argv);

  try {
    if (command === 'verify-catalog') {
      const toolsArg = getStringFlag(flags, 'tools') ?? '';
      const tools = parseListFlag(toolsArg);
      const result = verifyComposioCatalog(tools);
      io.log(JSON.stringify(result, null, 2));
      return result.ready ? 0 : 1;
    }

    if (command === 'verify-scopes') {
      const scopesArg = getStringFlag(flags, 'scopes') ?? '';
      const scopes = parseListFlag(scopesArg);
      const result = validateOAuthScopes(scopes);
      io.log(JSON.stringify(result, null, 2));
      return result.valid ? 0 : 1;
    }

    if (command === 'dry-run' || command === 'publish') {
      const batchPath = getStringFlag(flags, 'batch');
      if (!batchPath) {
        io.error('Missing required --batch <path-to-batch.json> argument.');
        return 1;
      }

      const batch = loadBatchFile(batchPath);
      const maxPinsRaw = getStringFlag(flags, 'max-pins');
      const paceMsRaw = getStringFlag(flags, 'pace-ms');
      const maxPinsPerRun = maxPinsRaw !== undefined ? Number(maxPinsRaw) : DEFAULT_MAX_PINS_PER_RUN;
      const paceIntervalMs = paceMsRaw !== undefined ? Number(paceMsRaw) : DEFAULT_PACE_INTERVAL_MS;

      const offline = flags.get('offline') === true;
      const snapshotPath = getStringFlag(flags, 'snapshot');

      if (command === 'dry-run') {
        let readTransport: Pick<PinterestTransport, 'listBoards' | 'listPins'>;
        if (offline) {
          readTransport = createOfflineReadTransport(snapshotPath);
        } else {
          const token = env.PINTEREST_ACCESS_TOKEN?.trim() ?? '';
          if (!token) {
            io.error(
              'PINTEREST_ACCESS_TOKEN is not set. Provide it via runtime environment or pass --offline for local dry-run.'
            );
            return 1;
          }
          readTransport = io.transportFactory
            ? io.transportFactory(token)
            : new PinterestV5Client({ accessToken: token });
        }

        const plan = await buildPublishPlan(batch, readTransport, { maxPinsPerRun, paceIntervalMs });
        io.log(
          JSON.stringify(
            {
              mode: 'dry-run',
              writesPerformed: 0,
              plan,
            },
            null,
            2
          )
        );
        return plan.valid ? 0 : 1;
      }

      const approveDigest = getStringFlag(flags, 'approve');
      const approvedBy = getStringFlag(flags, 'approved-by');
      if (!approveDigest || !approvedBy) {
        io.error(
          'Explicit human approval is required: pass both --approve <planDigest> and --approved-by <reviewer>.'
        );
        return 1;
      }

      const token = env.PINTEREST_ACCESS_TOKEN?.trim() ?? '';
      if (!token) {
        io.error('PINTEREST_ACCESS_TOKEN is not set in runtime environment.');
        return 1;
      }

      const transport = io.transportFactory
        ? io.transportFactory(token)
        : new PinterestV5Client({ accessToken: token });

      const plan = await buildPublishPlan(batch, transport, { maxPinsPerRun, paceIntervalMs });
      if (!plan.valid) {
        io.error(
          `Publish plan has ${plan.issues.length} validation issue(s): ${JSON.stringify(plan.issues)}`
        );
        return 1;
      }

      const now = io.now ?? (() => new Date());
      const result = await executeApprovedPublish(
        plan,
        {
          approved: true,
          approvedBy,
          approvedAt: now().toISOString(),
          planDigest: approveDigest,
        },
        transport,
        {
          env,
          ...(io.sleep ? { sleep: io.sleep } : {}),
          now,
          ...(io.runId ? { runId: io.runId } : {}),
        }
      );

      const logPath = getStringFlag(flags, 'log');
      if (logPath) {
        appendPublishLog(logPath, result.logs);
      }

      io.log(
        JSON.stringify(
          {
            mode: 'publish',
            result,
          },
          null,
          2
        )
      );
      return 0;
    }

    io.error('Unknown command. Expected one of: verify-catalog, verify-scopes, dry-run, publish.');
    return 1;
  } catch (err) {
    io.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

const isCli = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  void runPinterestCli(process.argv, {
    log: (line) => {
      process.stdout.write(`${line}\n`);
    },
    error: (line) => {
      process.stderr.write(`${line}\n`);
    },
  }).then((code) => {
    process.exitCode = code;
  });
}
