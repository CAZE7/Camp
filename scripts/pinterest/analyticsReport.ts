/**
 * scripts/pinterest/analyticsReport.ts — Read-only CLI that generates a
 * Pinterest DACH traction report (Day 30, 60, or 90 gate) by discovering live
 * `12v-planer.de` pins (`listBoards` / `listPins`) and/or reading optional
 * `PublishLogEntry` JSONL logs, then joining them with Pinterest API v5
 * analytics or an offline JSON snapshot.
 *
 * Usage:
 *   # Zero-log live report (discovers CSV, RSS, and API pins automatically)
 *   PINTEREST_ACCESS_TOKEN="<token>" npm run pinterest:report -- \
 *     --start-date 2026-11-01 --end-date 2026-11-30 \
 *     --checkpoint 90 --format markdown
 *
 *   # Live report merged with an optional publish log (or --skip-discovery for log-only)
 *   PINTEREST_ACCESS_TOKEN="<token>" npm run pinterest:report -- \
 *     --log /tmp/pinterest-publish-log.jsonl \
 *     --start-date 2026-11-01 --end-date 2026-11-30 \
 *     --checkpoint 90 --format markdown
 *
 *   npm run pinterest:report -- \
 *     --offline --snapshot snapshot.json --log publish-log.jsonl \
 *     --checkpoint 90 --format json --out /tmp/report.json
 *
 * Guardrails:
 * - Strictly read-only (uses only `user_accounts:read`, `boards:read`, and `pins:read` endpoints).
 * - Reads `PINTEREST_ACCESS_TOKEN` from runtime env only and never logs or writes it.
 * - Offline mode performs zero network calls.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  buildTractionReport,
  computeMetricSummary,
  discoverPublishedPins,
  extractPublishedPins,
  formatTractionReportJson,
  formatTractionReportMarkdown,
  mergePublishedPins,
  parsePublishLogJsonl,
  PinterestV5Client,
  type LoggedPinRecord,
  type PinterestAccountAnalytics,
  type PinterestBoard,
  type PinterestPin,
  type PinterestPinAnalytics,
  type PinterestTransport,
  type TractionCheckpointDay,
} from '@/lib/pinterest';

export type AnalyticsReportFormat = 'markdown' | 'json';

export type AnalyticsReadTransport = Pick<
  PinterestTransport,
  'listBoards' | 'listPins' | 'getAccountAnalytics' | 'getPinAnalytics'
>;

export interface AnalyticsReportCliIo {
  log: (line: string) => void;
  error: (line: string) => void;
  env?: Readonly<Record<string, string | undefined>>;
  cwd?: string;
  now?: () => Date;
  transportFactory?: (accessToken: string) => AnalyticsReadTransport;
}

export interface ParsedAnalyticsReportArgs {
  logPath?: string;
  startDate: string;
  endDate: string;
  checkpoint: TractionCheckpointDay;
  format: AnalyticsReportFormat;
  outPath?: string;
  offline: boolean;
  skipDiscovery: boolean;
  snapshotPath?: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function defaultDateWindow(now: Date): { startDate: string; endDate: string } {
  const endDate = formatUtcDate(now);
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 29));
  return { startDate: formatUtcDate(start), endDate };
}

function parseCheckpoint(raw: string): TractionCheckpointDay {
  if (raw === '30') return 30;
  if (raw === '60') return 60;
  if (raw === '90') return 90;
  throw new Error(`Invalid --checkpoint "${raw}". Expected one of: 30, 60, 90.`);
}

function parseFormat(raw: string): AnalyticsReportFormat {
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'markdown' || normalized === 'md') return 'markdown';
  if (normalized === 'json') return 'json';
  throw new Error(`Invalid --format "${raw}". Expected "markdown" or "json".`);
}

function assertIsoDate(flagName: string, value: string): void {
  if (!ISO_DATE_RE.test(value)) {
    throw new Error(`Invalid ${flagName} "${value}". Expected YYYY-MM-DD.`);
  }
}

export function parseAnalyticsReportArgs(
  argv: readonly string[],
  now: Date = new Date()
): ParsedAnalyticsReportArgs {
  const defaults = defaultDateWindow(now);
  let logPath: string | undefined;
  let startDate = defaults.startDate;
  let endDate = defaults.endDate;
  let checkpoint: TractionCheckpointDay = 90;
  let format: AnalyticsReportFormat = 'markdown';
  let outPath: string | undefined;
  let offline = false;
  let skipDiscovery = false;
  let snapshotPath: string | undefined;

  const readValue = (index: number, flag: string): string => {
    const next = argv[index + 1];
    if (!next || next.startsWith('--')) {
      throw new Error(`Missing value for ${flag}.`);
    }
    return next;
  };

  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token) continue;

    if (token === '--offline') {
      offline = true;
    } else if (token === '--skip-discovery') {
      skipDiscovery = true;
    } else if (token === '--log') {
      logPath = readValue(i, '--log');
      i += 1;
    } else if (token === '--start-date') {
      startDate = readValue(i, '--start-date');
      i += 1;
    } else if (token === '--end-date') {
      endDate = readValue(i, '--end-date');
      i += 1;
    } else if (token === '--checkpoint') {
      checkpoint = parseCheckpoint(readValue(i, '--checkpoint'));
      i += 1;
    } else if (token === '--format') {
      format = parseFormat(readValue(i, '--format'));
      i += 1;
    } else if (token === '--out') {
      outPath = readValue(i, '--out');
      i += 1;
    } else if (token === '--snapshot') {
      snapshotPath = readValue(i, '--snapshot');
      i += 1;
    } else if (token.startsWith('--')) {
      throw new Error(
        `Unknown option "${token}". Supported options: --log, --start-date, --end-date, --checkpoint, --format, --out, --offline, --skip-discovery, --snapshot.`
      );
    }
  }

  assertIsoDate('--start-date', startDate);
  assertIsoDate('--end-date', endDate);
  if (startDate > endDate) {
    throw new Error(`Invalid date range: --start-date "${startDate}" is after --end-date "${endDate}".`);
  }

  return {
    ...(logPath ? { logPath } : {}),
    startDate,
    endDate,
    checkpoint,
    format,
    ...(outPath ? { outPath } : {}),
    offline,
    skipDiscovery,
    ...(snapshotPath ? { snapshotPath } : {}),
  };
}

interface RawSnapshotCounts {
  impressions?: unknown;
  saves?: unknown;
  pinClicks?: unknown;
  outboundClicks?: unknown;
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function parseSnapshotSummary(raw: unknown) {
  const record = (typeof raw === 'object' && raw !== null ? raw : {}) as RawSnapshotCounts;
  return computeMetricSummary({
    impressions: asNumber(record.impressions),
    saves: asNumber(record.saves),
    pinClicks: asNumber(record.pinClicks),
    outboundClicks: asNumber(record.outboundClicks),
  });
}

interface LoadedOfflineSnapshot {
  accountAnalytics?: PinterestAccountAnalytics;
  pinAnalytics: readonly PinterestPinAnalytics[];
  boards: readonly PinterestBoard[];
  discoveredPins: readonly PinterestPin[];
}

function parseSnapshotBoards(raw: unknown): readonly PinterestBoard[] {
  if (!Array.isArray(raw)) return [];
  const boards: PinterestBoard[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!id || !name) continue;
    const description =
      typeof obj.description === 'string' && obj.description.trim() ? obj.description : undefined;
    const privacy =
      obj.privacy === 'PUBLIC' || obj.privacy === 'PROTECTED' || obj.privacy === 'SECRET'
        ? obj.privacy
        : undefined;
    boards.push({
      id,
      name,
      ...(description ? { description } : {}),
      ...(privacy ? { privacy } : {}),
    });
  }
  return boards;
}

function parseSnapshotDiscoveredPins(raw: unknown): readonly PinterestPin[] {
  if (!Array.isArray(raw)) return [];
  const pins: PinterestPin[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    const rawBoardId = obj.boardId ?? obj.board_id;
    const boardId = typeof rawBoardId === 'string' ? rawBoardId.trim() : '';
    if (!id) continue;
    const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title : undefined;
    const description =
      typeof obj.description === 'string' && obj.description.trim() ? obj.description : undefined;
    const link = typeof obj.link === 'string' && obj.link.trim() ? obj.link.trim() : undefined;
    pins.push({
      id,
      boardId,
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      ...(link ? { link } : {}),
    });
  }
  return pins;
}

function loadOfflineSnapshot(
  snapshotPath: string,
  fallbackStartDate: string,
  fallbackEndDate: string
): LoadedOfflineSnapshot {
  if (!existsSync(snapshotPath)) {
    throw new Error(`Snapshot file "${snapshotPath}" does not exist.`);
  }

  const parsed: unknown = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Offline snapshot must be a JSON object.');
  }

  const record = parsed as Record<string, unknown>;
  let accountAnalytics: PinterestAccountAnalytics | undefined;

  const rawAccount = record.accountAnalytics ?? record.account;
  if (typeof rawAccount === 'object' && rawAccount !== null && !Array.isArray(rawAccount)) {
    const accObj = rawAccount as Record<string, unknown>;
    const summarySource = accObj.summary ?? accObj;
    accountAnalytics = {
      startDate: typeof accObj.startDate === 'string' ? accObj.startDate : fallbackStartDate,
      endDate: typeof accObj.endDate === 'string' ? accObj.endDate : fallbackEndDate,
      summary: parseSnapshotSummary(summarySource),
      dailyMetrics: [],
    };
  }

  const pinAnalytics: PinterestPinAnalytics[] = [];
  const rawPins = record.pinAnalytics ?? record.pins;

  if (Array.isArray(rawPins)) {
    for (const item of rawPins) {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
      const pinObj = item as Record<string, unknown>;
      const pinId = typeof pinObj.pinId === 'string' ? pinObj.pinId.trim() : '';
      if (!pinId) continue;
      const summarySource = pinObj.summary ?? pinObj;
      pinAnalytics.push({
        pinId,
        startDate: typeof pinObj.startDate === 'string' ? pinObj.startDate : fallbackStartDate,
        endDate: typeof pinObj.endDate === 'string' ? pinObj.endDate : fallbackEndDate,
        summary: parseSnapshotSummary(summarySource),
        dailyMetrics: [],
      });
    }
  } else if (typeof rawPins === 'object' && rawPins !== null) {
    for (const [pinId, value] of Object.entries(rawPins as Record<string, unknown>)) {
      const normalizedPinId = pinId.trim();
      if (!normalizedPinId || typeof value !== 'object' || value === null || Array.isArray(value)) continue;
      const pinObj = value as Record<string, unknown>;
      const summarySource = pinObj.summary ?? pinObj;
      pinAnalytics.push({
        pinId: normalizedPinId,
        startDate: typeof pinObj.startDate === 'string' ? pinObj.startDate : fallbackStartDate,
        endDate: typeof pinObj.endDate === 'string' ? pinObj.endDate : fallbackEndDate,
        summary: parseSnapshotSummary(summarySource),
        dailyMetrics: [],
      });
    }
  }

  const boards = parseSnapshotBoards(record.boards);
  const discoveredPins = parseSnapshotDiscoveredPins(record.discoveredPins);

  return {
    ...(accountAnalytics ? { accountAnalytics } : {}),
    pinAnalytics,
    boards,
    discoveredPins,
  };
}

export async function runAnalyticsReportCli(
  argv: readonly string[],
  io: AnalyticsReportCliIo
): Promise<number> {
  const env = io.env ?? process.env;
  const cwd = io.cwd ?? process.cwd();
  const now = io.now ?? (() => new Date());

  try {
    const args = parseAnalyticsReportArgs(argv, now());

    let logContent = '';
    if (args.logPath) {
      const resolvedLogPath = resolve(cwd, args.logPath);
      if (!existsSync(resolvedLogPath)) {
        io.error(`Publish log file "${args.logPath}" does not exist.`);
        return 1;
      }
      logContent = readFileSync(resolvedLogPath, 'utf8');
    }

    const parsedLog = parsePublishLogJsonl(logContent);
    const loggedPins = extractPublishedPins(parsedLog.entries);

    let accountAnalytics: PinterestAccountAnalytics | undefined;
    let pinAnalytics: readonly PinterestPinAnalytics[] = [];
    let discoveredPins: readonly LoggedPinRecord[] = [];
    let trackedPins: readonly LoggedPinRecord[] = loggedPins;

    if (args.offline) {
      if (!args.snapshotPath) {
        io.error('Offline mode requires --snapshot <path-to-snapshot.json>.');
        return 1;
      }
      const resolvedSnapshotPath = resolve(cwd, args.snapshotPath);
      const snapshot = loadOfflineSnapshot(resolvedSnapshotPath, args.startDate, args.endDate);
      accountAnalytics = snapshot.accountAnalytics;
      pinAnalytics = snapshot.pinAnalytics;
      if (!args.skipDiscovery) {
        discoveredPins = discoverPublishedPins(snapshot.boards, snapshot.discoveredPins);
      }
      trackedPins = mergePublishedPins(loggedPins, discoveredPins);
    } else {
      const token = env.PINTEREST_ACCESS_TOKEN?.trim() ?? '';
      if (!token) {
        io.error(
          'PINTEREST_ACCESS_TOKEN is not set. Provide it via runtime environment or pass --offline --snapshot <file>.'
        );
        return 1;
      }
      const transport = io.transportFactory
        ? io.transportFactory(token)
        : new PinterestV5Client({ accessToken: token });

      const query = { startDate: args.startDate, endDate: args.endDate };
      accountAnalytics = await transport.getAccountAnalytics(query);

      if (!args.skipDiscovery) {
        const boards = await transport.listBoards();
        const livePins = await transport.listPins();
        discoveredPins = discoverPublishedPins(boards, livePins);
      }
      trackedPins = mergePublishedPins(loggedPins, discoveredPins);

      const fetchedPins: PinterestPinAnalytics[] = [];
      for (const pin of trackedPins) {
        try {
          const metrics = await transport.getPinAnalytics(pin.pinId, query);
          fetchedPins.push(metrics);
        } catch {
          // Record missing per-pin analytics via `missingAnalyticsPinIds` instead of aborting.
        }
      }
      pinAnalytics = fetchedPins;
    }

    const report = buildTractionReport({
      startDate: args.startDate,
      endDate: args.endDate,
      checkpointDay: args.checkpoint,
      loggedPins: trackedPins,
      pinAnalytics,
      ...(accountAnalytics ? { accountAnalytics } : {}),
      malformedLogLines: parsedLog.malformedLines,
    });

    const formatted =
      args.format === 'json' ? formatTractionReportJson(report) : formatTractionReportMarkdown(report);

    if (args.outPath) {
      const resolvedOutPath = resolve(cwd, args.outPath);
      mkdirSync(dirname(resolvedOutPath), { recursive: true });
      writeFileSync(resolvedOutPath, formatted, 'utf8');
      io.log(
        `Wrote Pinterest traction report (${args.format}, Day ${report.checkpointDay}, verdict=${report.gate.verdict}) to ${args.outPath}.`
      );
      return 0;
    }

    io.log(formatted.trimEnd());
    return 0;
  } catch (err) {
    io.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

const isCli = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  void runAnalyticsReportCli(process.argv, {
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
