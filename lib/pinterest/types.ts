/**
 * lib/pinterest/types.ts — Domain types for the guarded Pinterest API v5
 * publishing and approval workflow.
 *
 * Automated deletion of boards or pins is intentionally omitted from the
 * transport contract (guardrail: no delete actions).
 */

export type BoardPrivacy = 'PUBLIC' | 'PROTECTED' | 'SECRET';

export interface PinterestBoard {
  id: string;
  name: string;
  description?: string;
  privacy?: BoardPrivacy;
}

export interface PinterestPin {
  id: string;
  boardId: string;
  title?: string;
  description?: string;
  link?: string;
}

export interface BoardDraft {
  name: string;
  description?: string;
  privacy?: BoardPrivacy;
  /** When true, updates description/privacy if the board already exists and differs. */
  updateIfExists?: boolean;
}

export interface PinDraft {
  boardName: string;
  title: string;
  description: string;
  destinationUrl: string;
  imageUrl: string;
  altText?: string;
}

export interface PublishBatchInput {
  boards: readonly BoardDraft[];
  pins: readonly PinDraft[];
}

export interface CreateBoardPayload {
  name: string;
  description?: string;
  privacy: BoardPrivacy;
}

export interface UpdateBoardPayload {
  name?: string;
  description?: string;
  privacy?: BoardPrivacy;
}

export interface CreatePinPayload {
  boardId: string;
  title: string;
  description: string;
  link: string;
  imageUrl: string;
  altText?: string;
}

export type PinterestAnalyticsMetricType = 'IMPRESSION' | 'SAVE' | 'PIN_CLICK' | 'OUTBOUND_CLICK';

export type PinterestAnalyticsAppType = 'ALL' | 'MOBILE' | 'TABLET' | 'WEB';

export type PinterestClaimedContentFilter = 'OTHER' | 'OUR' | 'BOTH';

export type PinterestContentTypeFilter = 'ALL' | 'PAID' | 'ORGANIC';

export type PinterestSourceFilter = 'ALL' | 'YOUR_PINS' | 'OTHER_PINS';

export interface PinterestAnalyticsQuery {
  /** Inclusive start date in `YYYY-MM-DD` format. */
  startDate: string;
  /** Inclusive end date in `YYYY-MM-DD` format. */
  endDate: string;
  metricTypes?: readonly PinterestAnalyticsMetricType[];
  appTypes?: PinterestAnalyticsAppType;
}

export interface PinterestAccountAnalyticsQuery extends PinterestAnalyticsQuery {
  fromClaimedContent?: PinterestClaimedContentFilter;
  contentType?: PinterestContentTypeFilter;
  source?: PinterestSourceFilter;
}

export interface PinterestMetricSummary {
  impressions: number;
  saves: number;
  pinClicks: number;
  outboundClicks: number;
  /** Ratio `saves / impressions` (e.g. `0.015` = 1.5%); `0` when `impressions <= 0`. */
  saveRate: number;
  /** Ratio `outboundClicks / impressions` (e.g. `0.01` = 1.0%); `0` when `impressions <= 0`. */
  outboundCtr: number;
}

export interface PinterestDailyMetricPoint {
  date: string;
  dataStatus?: string;
  metrics: PinterestMetricSummary;
}

export interface PinterestAccountAnalytics {
  startDate: string;
  endDate: string;
  summary: PinterestMetricSummary;
  dailyMetrics: readonly PinterestDailyMetricPoint[];
}

export interface PinterestPinAnalytics {
  pinId: string;
  startDate: string;
  endDate: string;
  summary: PinterestMetricSummary;
  dailyMetrics: readonly PinterestDailyMetricPoint[];
}

/**
 * Narrow transport interface covering read/analytics lookup and guarded
 * create/update writes only. Delete operations are intentionally excluded.
 */
export interface PinterestTransport {
  listBoards(): Promise<readonly PinterestBoard[]>;
  listPins(boardId?: string): Promise<readonly PinterestPin[]>;
  createBoard(payload: CreateBoardPayload): Promise<PinterestBoard>;
  updateBoard(boardId: string, payload: UpdateBoardPayload): Promise<PinterestBoard>;
  createPin(payload: CreatePinPayload): Promise<PinterestPin>;
  getAccountAnalytics(query: PinterestAccountAnalyticsQuery): Promise<PinterestAccountAnalytics>;
  getPinAnalytics(pinId: string, query: PinterestAnalyticsQuery): Promise<PinterestPinAnalytics>;
}

export interface ValidationIssue {
  scope: 'board' | 'pin' | 'config';
  index?: number;
  field: string;
  message: string;
}

export type PlannedBoardAction =
  | {
      action: 'reuse';
      boardName: string;
      normalizedName: string;
      existingBoardId: string;
    }
  | {
      action: 'create';
      boardName: string;
      normalizedName: string;
      payload: CreateBoardPayload;
    }
  | {
      action: 'update';
      boardName: string;
      normalizedName: string;
      existingBoardId: string;
      payload: UpdateBoardPayload;
    };

export interface PlannedPinItem {
  boardName: string;
  normalizedBoardName: string;
  resolvedBoardId?: string;
  title: string;
  description: string;
  canonicalDestinationUrl: string;
  routePath: string;
  imageUrl: string;
  altText?: string;
}

export interface SkippedPinItem {
  boardName: string;
  title: string;
  canonicalDestinationUrl: string;
  existingPinId: string;
  reason: 'already_exists';
}

export interface PublishPlan {
  valid: boolean;
  issues: readonly ValidationIssue[];
  boards: readonly PlannedBoardAction[];
  pinsToPublish: readonly PlannedPinItem[];
  skippedPins: readonly SkippedPinItem[];
  deferredPins: readonly PlannedPinItem[];
  maxPinsPerRun: number;
  paceIntervalMs: number;
  /** Deterministic SHA-256 hex digest of all write payloads in this plan. */
  planDigest: string;
}

export interface ApprovalRecord {
  approved: boolean;
  approvedBy: string;
  approvedAt: string;
  planDigest: string;
}

export type PublishLogKind =
  | 'board_created'
  | 'board_reused'
  | 'board_updated'
  | 'pin_created'
  | 'pin_skipped_existing'
  | 'pin_deferred_cap';

export interface PublishLogEntry {
  timestamp: string;
  runId: string;
  kind: PublishLogKind;
  boardName: string;
  boardId?: string;
  pinId?: string;
  destinationUrl?: string;
  approvedBy: string;
  planDigest: string;
}

export interface PublishExecutionResult {
  runId: string;
  planDigest: string;
  boardsCreated: readonly PinterestBoard[];
  boardsUpdated: readonly PinterestBoard[];
  boardsReused: readonly { boardName: string; boardId: string }[];
  pinsCreated: readonly PinterestPin[];
  skippedPins: readonly SkippedPinItem[];
  deferredPins: readonly PlannedPinItem[];
  stoppedByCap: boolean;
  logs: readonly PublishLogEntry[];
}
