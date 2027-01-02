/**
 * lib/pinterest/analytics.ts — Pure Pinterest analytics aggregation,
 * publish-log JSONL parsing, DACH traction gate evaluation (Day 30/60/90),
 * and Markdown/JSON report formatting.
 *
 * Pure domain logic: zero imports from components/, store/, app/, benchmarks/,
 * React, or Node filesystem APIs.
 */

import { PIN_CARDS } from '../seo/pinCards';
import { SITE_HOST, SITE_ORIGIN } from '../site';
import { DACH_BOARDS, resolveDachBoardForRoute, type DachBoardDefinition } from './dachCatalog';
import { buildUtmDestinationUrl, resolvePinTarget } from './pinTarget';
import type {
  PinterestAccountAnalytics,
  PinterestBoard,
  PinterestMetricSummary,
  PinterestPin,
  PinterestPinAnalytics,
  PublishLogEntry,
  PublishLogKind,
} from './types';
import { CANONICAL_DESTINATION_PATHS, normalizeBoardName } from './validation';
import { normalizePinDestinationForDedup } from './workflow';

export type TractionCheckpointDay = 30 | 60 | 90;

export type TractionVerdict = 'GO' | 'ITERATE' | 'NO-GO';

export type LandingPageQualityStatus = 'pending GA4 approval';

export const LANDING_PAGE_QUALITY_PENDING: LandingPageQualityStatus = 'pending GA4 approval';

/**
 * Mandatory monthly DACH traction thresholds from
 * `docs/marketing/pinterest-dach-playbook.md` (Section 6).
 */
export const DACH_TRACTION_THRESHOLDS = {
  minSaves: 150,
  minSaveRate: 0.015,
  minOutboundClicks: 300,
  minOutboundCtr: 0.01,
  iterateMinSaves: 75,
  iterateMinOutboundClicks: 150,
  noGoMinPublishedPins: 60,
} as const;

export interface RawMetricCounts {
  impressions: number;
  saves: number;
  pinClicks: number;
  outboundClicks: number;
}

export interface MalformedLogLine {
  lineNumber: number;
  raw: string;
  reason: string;
}

export interface ParsePublishLogResult {
  entries: readonly PublishLogEntry[];
  malformedLines: readonly MalformedLogLine[];
}

export interface LoggedPinRecord {
  pinId: string;
  boardName: string;
  boardId?: string;
  destinationUrl?: string;
  routePath?: string;
  boardSlug?: string;
  timestamp: string;
  runId: string;
}

export interface PinPerformanceRow {
  pinId: string;
  boardName: string;
  boardSlug?: string;
  destinationUrl?: string;
  routePath?: string;
  hasAnalytics: boolean;
  metrics: PinterestMetricSummary;
}

export interface BoardPerformanceRollup {
  boardName: string;
  boardSlug?: string;
  pinCount: number;
  pinsWithAnalytics: number;
  metrics: PinterestMetricSummary;
}

export interface RoutePerformanceRollup {
  routePath: string;
  pinCount: number;
  metrics: PinterestMetricSummary;
}

export interface GateThresholdCheck {
  metric: 'saves' | 'saveRate' | 'outboundClicks' | 'outboundCtr';
  label: string;
  actual: number;
  threshold: number;
  passed: boolean;
}

export interface DachTractionGateEvaluation {
  checkpointDay: TractionCheckpointDay;
  verdict: TractionVerdict;
  allPinterestThresholdsMet: boolean;
  landingPageQuality: LandingPageQualityStatus;
  englishExpansionUnlocked: boolean;
  publishedPinCount: number;
  checks: readonly GateThresholdCheck[];
  summary: string;
  recommendedAction: string;
}

export interface BuildTractionReportInput {
  startDate: string;
  endDate: string;
  checkpointDay: TractionCheckpointDay;
  loggedPins: readonly LoggedPinRecord[];
  pinAnalytics: readonly PinterestPinAnalytics[];
  accountAnalytics?: PinterestAccountAnalytics;
  malformedLogLines?: readonly MalformedLogLine[];
}

export interface PinterestTractionReport {
  startDate: string;
  endDate: string;
  checkpointDay: TractionCheckpointDay;
  totalsSource: 'account_analytics' | 'pin_rollup';
  totals: PinterestMetricSummary;
  pinRollupTotals: PinterestMetricSummary;
  gate: DachTractionGateEvaluation;
  boards: readonly BoardPerformanceRollup[];
  topRoutes: readonly RoutePerformanceRollup[];
  pins: readonly PinPerformanceRow[];
  missingAnalyticsPinIds: readonly string[];
  malformedLogLines: readonly MalformedLogLine[];
}

const VALID_PUBLISH_LOG_KINDS: ReadonlySet<string> = new Set<PublishLogKind>([
  'board_created',
  'board_reused',
  'board_updated',
  'pin_created',
  'pin_skipped_existing',
  'pin_deferred_cap',
]);

const DACH_BOARD_BY_NORMALIZED_NAME: ReadonlyMap<string, (typeof DACH_BOARDS)[number]> = new Map(
  DACH_BOARDS.map((board) => [normalizeBoardName(board.name), board])
);

const MANIFEST_TARGET_BY_NORMALIZED_URL: ReadonlyMap<
  string,
  { routePath: string; board: DachBoardDefinition }
> = new Map(
  PIN_CARDS.map((card) => {
    const target = resolvePinTarget(card);
    const normalizedUrl = normalizePinDestinationForDedup(
      buildUtmDestinationUrl(target.routePath, target.board.slug, target.templateId)
    );
    return [normalizedUrl, { routePath: target.routePath, board: target.board }] as const;
  })
);

const MANIFEST_ROUTES: ReadonlySet<string> = new Set(
  PIN_CARDS.flatMap((card) => {
    const target = resolvePinTarget(card);
    return [card.route, target.routePath];
  })
);

export interface DiscoverPublishedPinsOptions {
  /** Optional ISO timestamp stamped onto discovered records (defaults to `''` for determinism). */
  discoveredAt?: string;
  /** Optional synthetic `runId` stamped onto discovered records (defaults to `'live-discovery'`). */
  runId?: string;
}

const DEFAULT_DISCOVERY_RUN_ID = 'live-discovery';

function isSiteHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === SITE_HOST || lower === `www.${SITE_HOST}`;
}

function canonicalizeSiteRoutePath(pathname: string): string {
  if (!pathname) return '/';
  if (
    MANIFEST_ROUTES.has(pathname) ||
    CANONICAL_DESTINATION_PATHS.has(pathname) ||
    resolveDachBoardForRoute(pathname)
  ) {
    return pathname;
  }
  if (!pathname.endsWith('/')) {
    const withSlash = `${pathname}/`;
    if (
      MANIFEST_ROUTES.has(withSlash) ||
      CANONICAL_DESTINATION_PATHS.has(withSlash) ||
      resolveDachBoardForRoute(withSlash)
    ) {
      return withSlash;
    }
  }
  return pathname;
}

function sanitizeCount(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Computes a complete `PinterestMetricSummary` from raw counts, guarding
 * zero-impression divisions so `saveRate` and `outboundCtr` are always `0`
 * instead of `NaN` or `Infinity`.
 */
export function computeMetricSummary(raw: RawMetricCounts): PinterestMetricSummary {
  const impressions = sanitizeCount(raw.impressions);
  const saves = sanitizeCount(raw.saves);
  const pinClicks = sanitizeCount(raw.pinClicks);
  const outboundClicks = sanitizeCount(raw.outboundClicks);

  return {
    impressions,
    saves,
    pinClicks,
    outboundClicks,
    saveRate: impressions > 0 ? saves / impressions : 0,
    outboundCtr: impressions > 0 ? outboundClicks / impressions : 0,
  };
}

export function sumMetricSummaries(items: readonly PinterestMetricSummary[]): PinterestMetricSummary {
  let impressions = 0;
  let saves = 0;
  let pinClicks = 0;
  let outboundClicks = 0;

  for (const item of items) {
    impressions += sanitizeCount(item.impressions);
    saves += sanitizeCount(item.saves);
    pinClicks += sanitizeCount(item.pinClicks);
    outboundClicks += sanitizeCount(item.outboundClicks);
  }

  return computeMetricSummary({ impressions, saves, pinClicks, outboundClicks });
}

function extractRoutePath(destinationUrl?: string): string | undefined {
  if (!destinationUrl) return undefined;
  try {
    const parsed = new URL(destinationUrl);
    return parsed.pathname || undefined;
  } catch {
    return undefined;
  }
}

function resolveBoardSlug(boardName: string, routePath?: string): string | undefined {
  const byName = DACH_BOARD_BY_NORMALIZED_NAME.get(normalizeBoardName(boardName));
  if (byName) return byName.slug;
  if (routePath) {
    return resolveDachBoardForRoute(routePath)?.slug;
  }
  return undefined;
}

function parsePublishLogEntry(
  value: unknown
): { ok: true; entry: PublishLogEntry } | { ok: false; reason: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, reason: 'JSON line must be an object.' };
  }

  const record = value as Record<string, unknown>;
  const timestamp = typeof record.timestamp === 'string' ? record.timestamp.trim() : '';
  const runId = typeof record.runId === 'string' ? record.runId.trim() : '';
  const kind = typeof record.kind === 'string' ? record.kind : '';
  const boardName = typeof record.boardName === 'string' ? record.boardName.trim() : '';
  const approvedBy = typeof record.approvedBy === 'string' ? record.approvedBy.trim() : '';
  const planDigest = typeof record.planDigest === 'string' ? record.planDigest.trim() : '';

  if (!timestamp) return { ok: false, reason: 'Missing required string field "timestamp".' };
  if (!runId) return { ok: false, reason: 'Missing required string field "runId".' };
  if (!VALID_PUBLISH_LOG_KINDS.has(kind)) {
    return { ok: false, reason: `Unsupported PublishLogEntry kind "${kind}".` };
  }
  if (!boardName) return { ok: false, reason: 'Missing required string field "boardName".' };

  const boardId =
    typeof record.boardId === 'string' && record.boardId.trim() ? record.boardId.trim() : undefined;
  const pinId = typeof record.pinId === 'string' && record.pinId.trim() ? record.pinId.trim() : undefined;
  const destinationUrl =
    typeof record.destinationUrl === 'string' && record.destinationUrl.trim()
      ? record.destinationUrl.trim()
      : undefined;

  return {
    ok: true,
    entry: {
      timestamp,
      runId,
      kind: kind as PublishLogKind,
      boardName,
      ...(boardId ? { boardId } : {}),
      ...(pinId ? { pinId } : {}),
      ...(destinationUrl ? { destinationUrl } : {}),
      approvedBy,
      planDigest,
    },
  };
}

/**
 * Parses newline-delimited `PublishLogEntry` JSONL content.
 * Blank lines are ignored; malformed lines are collected rather than throwing.
 */
export function parsePublishLogJsonl(content: string): ParsePublishLogResult {
  const entries: PublishLogEntry[] = [];
  const malformedLines: MalformedLogLine[] = [];

  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? '';
    if (!raw.trim()) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      malformedLines.push({
        lineNumber: i + 1,
        raw,
        reason: err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON.',
      });
      continue;
    }

    const validated = parsePublishLogEntry(parsed);
    if (!validated.ok) {
      malformedLines.push({
        lineNumber: i + 1,
        raw,
        reason: validated.reason,
      });
      continue;
    }

    entries.push(validated.entry);
  }

  return { entries, malformedLines };
}

/**
 * Extracts unique published pin records (`pin_created` or `pin_skipped_existing`
 * with a non-empty `pinId`) from parsed publish log entries.
 */
export function extractPublishedPins(entries: readonly PublishLogEntry[]): readonly LoggedPinRecord[] {
  const byPinId = new Map<string, LoggedPinRecord>();

  for (const entry of entries) {
    if (entry.kind !== 'pin_created' && entry.kind !== 'pin_skipped_existing') continue;
    const pinId = entry.pinId?.trim();
    if (!pinId) continue;

    const existing = byPinId.get(pinId);
    // Prefer `pin_created` metadata over `pin_skipped_existing` if both exist for the same pinId.
    if (existing && entry.kind === 'pin_skipped_existing') continue;

    const routePath = extractRoutePath(entry.destinationUrl);
    const boardSlug = resolveBoardSlug(entry.boardName, routePath);

    byPinId.set(pinId, {
      pinId,
      boardName: entry.boardName,
      ...(entry.boardId ? { boardId: entry.boardId } : {}),
      ...(entry.destinationUrl ? { destinationUrl: entry.destinationUrl } : {}),
      ...(routePath ? { routePath } : {}),
      ...(boardSlug ? { boardSlug } : {}),
      timestamp: entry.timestamp,
      runId: entry.runId,
    });
  }

  return Array.from(byPinId.values());
}

/**
 * Converts live Pinterest boards and pins (from `listBoards()` / `listPins()` or an
 * offline snapshot) into `LoggedPinRecord` items attributed to `12v-planer.de`
 * routes and DACH boards.
 *
 * - Strips `utm_*` query parameters via `normalizePinDestinationForDedup()` while
 *   preserving non-UTM query parameters such as `?template=` on `/planer/`.
 * - Filters out pins without a `12v-planer.de` destination link so unrelated pins
 *   on unrelated boards do not distort board rollups or Day 90 `NO-GO` pin counts.
 */
export function discoverPublishedPins(
  boards: readonly PinterestBoard[],
  pins: readonly PinterestPin[],
  options: DiscoverPublishedPinsOptions = {}
): readonly LoggedPinRecord[] {
  const boardById = new Map<string, PinterestBoard>();
  for (const board of boards) {
    const id = board.id.trim();
    if (!id) continue;
    boardById.set(id, board);
  }

  const timestamp = options.discoveredAt ?? '';
  const runId = options.runId ?? DEFAULT_DISCOVERY_RUN_ID;
  const byPinId = new Map<string, LoggedPinRecord>();

  for (const pin of pins) {
    const pinId = pin.id.trim();
    if (!pinId || byPinId.has(pinId)) continue;

    const rawLink = pin.link?.trim();
    if (!rawLink) continue;

    const normalizedDestination = normalizePinDestinationForDedup(rawLink);
    let parsed: URL;
    try {
      parsed = new URL(normalizedDestination);
    } catch {
      continue;
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
    if (!isSiteHost(parsed.hostname)) continue;

    const routePath = canonicalizeSiteRoutePath(parsed.pathname);
    const canonicalLookupUrl = `${SITE_ORIGIN}${routePath}${parsed.search}`;
    const manifestMatch = MANIFEST_TARGET_BY_NORMALIZED_URL.get(canonicalLookupUrl);
    const resolvedRoutePath = manifestMatch?.routePath ?? routePath;

    const boardId = pin.boardId.trim();
    const liveBoard = boardId ? boardById.get(boardId) : undefined;
    const dachBoardByRoute = manifestMatch?.board ?? resolveDachBoardForRoute(resolvedRoutePath);
    const boardName = liveBoard?.name.trim() || dachBoardByRoute?.name || boardId || 'Unknown Board';
    const boardSlug = resolveBoardSlug(boardName, resolvedRoutePath) ?? manifestMatch?.board.slug;

    byPinId.set(pinId, {
      pinId,
      boardName,
      ...(boardId ? { boardId } : {}),
      destinationUrl: normalizedDestination,
      routePath: resolvedRoutePath,
      ...(boardSlug ? { boardSlug } : {}),
      timestamp,
      runId,
    });
  }

  return Array.from(byPinId.values());
}

/**
 * Merges publish-log pin records with live-discovered pin records, deduplicating
 * by `pinId` and preserving `--log` metadata whenever both sources contain the
 * same pin.
 */
export function mergePublishedPins(
  loggedPins: readonly LoggedPinRecord[],
  discoveredPins: readonly LoggedPinRecord[]
): readonly LoggedPinRecord[] {
  const byPinId = new Map<string, LoggedPinRecord>();

  for (const pin of loggedPins) {
    const pinId = pin.pinId.trim();
    if (!pinId || byPinId.has(pinId)) continue;
    byPinId.set(pinId, pin);
  }

  for (const pin of discoveredPins) {
    const pinId = pin.pinId.trim();
    if (!pinId || byPinId.has(pinId)) continue;
    byPinId.set(pinId, pin);
  }

  return Array.from(byPinId.values());
}

/**
 * Evaluates the DACH traction gate rules from `docs/marketing/pinterest-dach-playbook.md`
 * for Day 30, 60, and 90 checkpoints.
 */
export function evaluateDachTractionGate(
  summary: PinterestMetricSummary,
  checkpointDay: TractionCheckpointDay,
  publishedPinCount: number
): DachTractionGateEvaluation {
  const checks: readonly GateThresholdCheck[] = [
    {
      metric: 'saves',
      label: 'Saves / Monat',
      actual: summary.saves,
      threshold: DACH_TRACTION_THRESHOLDS.minSaves,
      passed: summary.saves >= DACH_TRACTION_THRESHOLDS.minSaves,
    },
    {
      metric: 'saveRate',
      label: 'Save-Rate',
      actual: summary.saveRate,
      threshold: DACH_TRACTION_THRESHOLDS.minSaveRate,
      passed: summary.saveRate >= DACH_TRACTION_THRESHOLDS.minSaveRate,
    },
    {
      metric: 'outboundClicks',
      label: 'Outbound-Clicks / Monat',
      actual: summary.outboundClicks,
      threshold: DACH_TRACTION_THRESHOLDS.minOutboundClicks,
      passed: summary.outboundClicks >= DACH_TRACTION_THRESHOLDS.minOutboundClicks,
    },
    {
      metric: 'outboundCtr',
      label: 'Outbound-CTR',
      actual: summary.outboundCtr,
      threshold: DACH_TRACTION_THRESHOLDS.minOutboundCtr,
      passed: summary.outboundCtr >= DACH_TRACTION_THRESHOLDS.minOutboundCtr,
    },
  ];

  const allPinterestThresholdsMet = checks.every((check) => check.passed);
  const meetsIterateFloor =
    summary.saves >= DACH_TRACTION_THRESHOLDS.iterateMinSaves ||
    summary.outboundClicks >= DACH_TRACTION_THRESHOLDS.iterateMinOutboundClicks;

  let verdict: TractionVerdict;
  let summaryText: string;
  let recommendedAction: string;

  if (allPinterestThresholdsMet) {
    verdict = 'GO';
    summaryText =
      checkpointDay === 90
        ? 'Alle 4 Pinterest-Go-Gate-Schwellen am Tag-90-Checkpoint erfüllt; Landing-Page-Qualität bleibt pending GA4 approval.'
        : `Alle 4 Pinterest-Go-Gate-Schwellen bereits am Tag-${checkpointDay}-Zwischen-Check erfüllt; Landing-Page-Qualität bleibt pending GA4 approval.`;
    recommendedAction =
      'DACH weiter skalieren und GA4-Freigabe in lib/sitePrivacy.ts abwarten, bevor ein ADR für /en/-Routen vorbereitet wird.';
  } else if (
    checkpointDay === 90 &&
    publishedPinCount >= DACH_TRACTION_THRESHOLDS.noGoMinPublishedPins &&
    !meetsIterateFloor
  ) {
    verdict = 'NO-GO';
    summaryText = `Tag-90-Checkpoint verfehlt Go- und Iterate-Schwellen bei ${publishedPinCount} veröffentlichten Pins (Saves < ${DACH_TRACTION_THRESHOLDS.iterateMinSaves} und Outbound-Clicks < ${DACH_TRACTION_THRESHOLDS.iterateMinOutboundClicks}).`;
    recommendedAction =
      'Pinterest-Aufwand einfrieren, keine Englisch-Investition starten und Ressourcen auf organische SEO- und Rechner-Verbesserungen fokussieren.';
  } else {
    verdict = 'ITERATE';
    if (checkpointDay === 30) {
      summaryText =
        'Tag-30-Zwischen-Check: Indexierung, erste Impressionen und Save-Rate je Board prüfen; Go-Gate noch nicht vollständig erreicht.';
      recommendedAction =
        'Schwache deutsche Bild-Overlays nachschärfen und fehlende Boards/Wellen gleichmäßig weiter ausspielen.';
    } else if (checkpointDay === 60) {
      summaryText =
        'Tag-60-Zwischen-Check: Top-3-Boards und Top-5-Zielrouten nach Outbound-Clicks auswerten; Go-Gate noch nicht vollständig erreicht.';
      recommendedAction =
        'Neue deutsche Pin-Varianten auf die stärksten Gewinner-Cluster und Zielrouten konzentrieren.';
    } else if (!meetsIterateFloor && publishedPinCount < DACH_TRACTION_THRESHOLDS.noGoMinPublishedPins) {
      summaryText = `Tag-90-Checkpoint unter Iterate-Schwelle, aber erst ${publishedPinCount} von mindestens ${DACH_TRACTION_THRESHOLDS.noGoMinPublishedPins} Pins für NO-GO veröffentlicht.`;
      recommendedAction =
        'Verbleibende DACH-Pins bis mindestens 60 veröffentlichte Pins ausspielen und in 30–60 Tagen erneut prüfen (Englisch bleibt gesperrt).';
    } else {
      summaryText =
        'Tag-90-Checkpoint erreicht die Iterate-Schwelle (Saves >= 75 oder Outbound-Clicks >= 150), verfehlt aber das vollständige Go-Gate.';
      recommendedAction =
        '60 weitere Tage Fokus auf die 2 stärksten deutschen Boards mit A/B-Tests bei deutschen Overlays und Rechner-Grafiken; Englisch bleibt gesperrt.';
    }
  }

  return {
    checkpointDay,
    verdict,
    allPinterestThresholdsMet,
    landingPageQuality: LANDING_PAGE_QUALITY_PENDING,
    // English expansion remains locked until GA4 landing-page quality is also confirmed.
    englishExpansionUnlocked: false,
    publishedPinCount,
    checks,
    summary: summaryText,
    recommendedAction,
  };
}

/**
 * Joins logged pins with fetched pin analytics and account analytics,
 * aggregates board and route rollups, and evaluates the DACH traction gate.
 */
export function buildTractionReport(input: BuildTractionReportInput): PinterestTractionReport {
  const analyticsByPinId = new Map<string, PinterestPinAnalytics>();
  for (const item of input.pinAnalytics) {
    analyticsByPinId.set(item.pinId, item);
  }

  const pins: PinPerformanceRow[] = [];
  const missingAnalyticsPinIds: string[] = [];

  for (const logged of input.loggedPins) {
    const fetched = analyticsByPinId.get(logged.pinId);
    if (!fetched) {
      missingAnalyticsPinIds.push(logged.pinId);
    }
    pins.push({
      pinId: logged.pinId,
      boardName: logged.boardName,
      ...(logged.boardSlug ? { boardSlug: logged.boardSlug } : {}),
      ...(logged.destinationUrl ? { destinationUrl: logged.destinationUrl } : {}),
      ...(logged.routePath ? { routePath: logged.routePath } : {}),
      hasAnalytics: Boolean(fetched),
      metrics: fetched
        ? computeMetricSummary(fetched.summary)
        : computeMetricSummary({ impressions: 0, saves: 0, pinClicks: 0, outboundClicks: 0 }),
    });
  }

  pins.sort((a, b) => {
    if (b.metrics.outboundClicks !== a.metrics.outboundClicks) {
      return b.metrics.outboundClicks - a.metrics.outboundClicks;
    }
    if (b.metrics.saves !== a.metrics.saves) {
      return b.metrics.saves - a.metrics.saves;
    }
    if (b.metrics.impressions !== a.metrics.impressions) {
      return b.metrics.impressions - a.metrics.impressions;
    }
    return a.pinId.localeCompare(b.pinId);
  });

  const boardGroups = new Map<
    string,
    {
      boardName: string;
      boardSlug?: string;
      pinCount: number;
      pinsWithAnalytics: number;
      summaries: PinterestMetricSummary[];
    }
  >();

  for (const pin of pins) {
    const key = normalizeBoardName(pin.boardName);
    const existing = boardGroups.get(key);
    if (existing) {
      existing.pinCount += 1;
      if (pin.hasAnalytics) existing.pinsWithAnalytics += 1;
      existing.summaries.push(pin.metrics);
    } else {
      boardGroups.set(key, {
        boardName: pin.boardName,
        ...(pin.boardSlug ? { boardSlug: pin.boardSlug } : {}),
        pinCount: 1,
        pinsWithAnalytics: pin.hasAnalytics ? 1 : 0,
        summaries: [pin.metrics],
      });
    }
  }

  const boards: BoardPerformanceRollup[] = Array.from(boardGroups.values())
    .map((group) => ({
      boardName: group.boardName,
      ...(group.boardSlug ? { boardSlug: group.boardSlug } : {}),
      pinCount: group.pinCount,
      pinsWithAnalytics: group.pinsWithAnalytics,
      metrics: sumMetricSummaries(group.summaries),
    }))
    .sort((a, b) => {
      if (b.metrics.outboundClicks !== a.metrics.outboundClicks) {
        return b.metrics.outboundClicks - a.metrics.outboundClicks;
      }
      if (b.metrics.saves !== a.metrics.saves) {
        return b.metrics.saves - a.metrics.saves;
      }
      return a.boardName.localeCompare(b.boardName);
    });

  const routeGroups = new Map<string, { pinCount: number; summaries: PinterestMetricSummary[] }>();
  for (const pin of pins) {
    if (!pin.routePath) continue;
    const existing = routeGroups.get(pin.routePath);
    if (existing) {
      existing.pinCount += 1;
      existing.summaries.push(pin.metrics);
    } else {
      routeGroups.set(pin.routePath, { pinCount: 1, summaries: [pin.metrics] });
    }
  }

  const topRoutes: RoutePerformanceRollup[] = Array.from(routeGroups.entries())
    .map(([routePath, group]) => ({
      routePath,
      pinCount: group.pinCount,
      metrics: sumMetricSummaries(group.summaries),
    }))
    .sort((a, b) => {
      if (b.metrics.outboundClicks !== a.metrics.outboundClicks) {
        return b.metrics.outboundClicks - a.metrics.outboundClicks;
      }
      if (b.metrics.saves !== a.metrics.saves) {
        return b.metrics.saves - a.metrics.saves;
      }
      return a.routePath.localeCompare(b.routePath);
    });

  const pinRollupTotals = sumMetricSummaries(pins.map((pin) => pin.metrics));
  const totalsSource: 'account_analytics' | 'pin_rollup' = input.accountAnalytics
    ? 'account_analytics'
    : 'pin_rollup';
  const totals = input.accountAnalytics
    ? computeMetricSummary(input.accountAnalytics.summary)
    : pinRollupTotals;

  const gate = evaluateDachTractionGate(totals, input.checkpointDay, pins.length);

  return {
    startDate: input.startDate,
    endDate: input.endDate,
    checkpointDay: input.checkpointDay,
    totalsSource,
    totals,
    pinRollupTotals,
    gate,
    boards,
    topRoutes,
    pins,
    missingAnalyticsPinIds,
    malformedLogLines: input.malformedLogLines ?? [],
  };
}

function formatPercent(ratio: number): string {
  return `${(ratio * 100).toFixed(2)}%`;
}

function formatThresholdValue(check: GateThresholdCheck): { actual: string; threshold: string } {
  if (check.metric === 'saveRate' || check.metric === 'outboundCtr') {
    return {
      actual: formatPercent(check.actual),
      threshold: `>= ${formatPercent(check.threshold)}`,
    };
  }
  return {
    actual: String(check.actual),
    threshold: `>= ${check.threshold}`,
  };
}

export function formatTractionReportMarkdown(report: PinterestTractionReport): string {
  const lines: string[] = [
    '# Pinterest DACH Traction Report',
    '',
    `- **Window:** ${report.startDate} to ${report.endDate}`,
    `- **Checkpoint:** Day ${report.checkpointDay}`,
    `- **Verdict:** **${report.gate.verdict}**`,
    `- **Landing-Page Quality:** \`${report.gate.landingPageQuality}\``,
    `- **English Expansion Unlocked:** ${report.gate.englishExpansionUnlocked ? 'Yes' : 'No'}`,
    `- **Totals Source:** \`${report.totalsSource}\``,
    `- **Published Pins Tracked:** ${report.gate.publishedPinCount}`,
    '',
    '## Traction Gate Evaluation',
    '',
    '| Metric | Actual | Go-Gate Threshold | Status |',
    '| --- | ---: | ---: | --- |',
  ];

  for (const check of report.gate.checks) {
    const formatted = formatThresholdValue(check);
    lines.push(
      `| ${check.label} | ${formatted.actual} | ${formatted.threshold} | ${check.passed ? 'PASS' : 'FAIL'} |`
    );
  }
  lines.push(
    `| Landing-Page-Qualität (GA4) | n/a | Bounce <= 65% & Engagement >= 60s / >= 15% Tool | ${report.gate.landingPageQuality} |`
  );

  lines.push(
    '',
    `**Summary:** ${report.gate.summary}`,
    '',
    `**Recommended Action:** ${report.gate.recommendedAction}`,
    '',
    '## Per-Board Rollup',
    ''
  );

  if (report.boards.length === 0) {
    lines.push('_No published pins found in publish log or live pin discovery._');
  } else {
    lines.push(
      '| Board | Pins | Impressions | Saves | Save-Rate | Pin Clicks | Outbound Clicks | Outbound CTR |',
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'
    );
    for (const board of report.boards) {
      lines.push(
        `| ${board.boardName} | ${board.pinCount} | ${board.metrics.impressions} | ${board.metrics.saves} | ${formatPercent(board.metrics.saveRate)} | ${board.metrics.pinClicks} | ${board.metrics.outboundClicks} | ${formatPercent(board.metrics.outboundCtr)} |`
      );
    }
  }

  if (report.topRoutes.length > 0) {
    lines.push(
      '',
      '## Top Destination Routes',
      '',
      '| Route | Pins | Impressions | Saves | Outbound Clicks | Outbound CTR |',
      '| --- | ---: | ---: | ---: | ---: | ---: |'
    );
    for (const route of report.topRoutes.slice(0, 5)) {
      lines.push(
        `| \`${route.routePath}\` | ${route.pinCount} | ${route.metrics.impressions} | ${route.metrics.saves} | ${route.metrics.outboundClicks} | ${formatPercent(route.metrics.outboundCtr)} |`
      );
    }
  }

  lines.push('', '## Per-Pin Performance', '');

  if (report.pins.length === 0) {
    lines.push('_No pins to report._');
  } else {
    lines.push(
      '| Pin ID | Board | Destination URL | Analytics | Impressions | Saves | Save-Rate | Outbound Clicks | Outbound CTR |',
      '| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |'
    );
    for (const pin of report.pins) {
      lines.push(
        `| \`${pin.pinId}\` | ${pin.boardName} | ${pin.destinationUrl ?? '-'} | ${pin.hasAnalytics ? 'ok' : 'missing'} | ${pin.metrics.impressions} | ${pin.metrics.saves} | ${formatPercent(pin.metrics.saveRate)} | ${pin.metrics.outboundClicks} | ${formatPercent(pin.metrics.outboundCtr)} |`
      );
    }
  }

  if (report.missingAnalyticsPinIds.length > 0 || report.malformedLogLines.length > 0) {
    lines.push('', '## Diagnostics', '');
    if (report.missingAnalyticsPinIds.length > 0) {
      lines.push(
        `- **Missing analytics for ${report.missingAnalyticsPinIds.length} pin(s):** ${report.missingAnalyticsPinIds.map((id) => `\`${id}\``).join(', ')}`
      );
    }
    if (report.malformedLogLines.length > 0) {
      lines.push(`- **Skipped ${report.malformedLogLines.length} malformed JSONL log line(s):**`);
      for (const issue of report.malformedLogLines) {
        lines.push(`  - Line ${issue.lineNumber}: ${issue.reason}`);
      }
    }
  }

  return `${lines.join('\n')}\n`;
}

export function formatTractionReportJson(report: PinterestTractionReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}
