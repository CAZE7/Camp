/**
 * lib/pinterest/client.ts — Minimal Pinterest API v5 transport implementing
 * read lookup and guarded create/update operations only.
 *
 * Security guardrails:
 * - Access tokens are passed at runtime only and never stored in files or logs.
 * - Delete endpoints are intentionally not implemented.
 */

import type {
  BoardPrivacy,
  CreateBoardPayload,
  CreatePinPayload,
  PinterestAccountAnalytics,
  PinterestAccountAnalyticsQuery,
  PinterestAnalyticsMetricType,
  PinterestAnalyticsQuery,
  PinterestBoard,
  PinterestDailyMetricPoint,
  PinterestMetricSummary,
  PinterestPin,
  PinterestPinAnalytics,
  PinterestTransport,
  UpdateBoardPayload,
} from './types';

export const PINTEREST_API_V5_BASE_URL = 'https://api.pinterest.com/v5';
const DEFAULT_TIMEOUT_MS = 20_000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const DEFAULT_ANALYTICS_METRIC_TYPES: readonly PinterestAnalyticsMetricType[] = [
  'IMPRESSION',
  'SAVE',
  'PIN_CLICK',
  'OUTBOUND_CLICK',
];

export interface PinterestV5ClientOptions {
  accessToken: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface RawBoard {
  id: string;
  name: string;
  description?: string | null;
  privacy?: BoardPrivacy;
}

interface RawPin {
  id: string;
  board_id: string;
  title?: string | null;
  description?: string | null;
  link?: string | null;
}

interface PaginatedResponse<T> {
  items: T[];
  bookmark?: string | null;
}

type RawMetricMap = Partial<Record<string, number | null>>;

interface RawDailyMetricEntry {
  date?: string;
  data_status?: string;
  metrics?: RawMetricMap | null;
}

interface RawAnalyticsBucket {
  daily_metrics?: readonly RawDailyMetricEntry[] | null;
  summary_metrics?: RawMetricMap | null;
  lifetime_metrics?: RawMetricMap | null;
}

interface RawAnalyticsResponse {
  all?: RawAnalyticsBucket | null;
  daily_metrics?: readonly RawDailyMetricEntry[] | null;
  summary_metrics?: RawMetricMap | null;
  lifetime_metrics?: RawMetricMap | null;
}

function safeNonNegativeNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

function buildMetricSummaryFromRaw(raw: RawMetricMap | null | undefined): PinterestMetricSummary {
  const impressions = safeNonNegativeNumber(raw?.IMPRESSION);
  const saves = safeNonNegativeNumber(raw?.SAVE);
  const pinClicks = safeNonNegativeNumber(raw?.PIN_CLICK);
  const outboundClicks = safeNonNegativeNumber(raw?.OUTBOUND_CLICK);
  return {
    impressions,
    saves,
    pinClicks,
    outboundClicks,
    saveRate: impressions > 0 ? saves / impressions : 0,
    outboundCtr: impressions > 0 ? outboundClicks / impressions : 0,
  };
}

function assertValidAnalyticsDateRange(startDate: string, endDate: string): void {
  if (!ISO_DATE_RE.test(startDate)) {
    throw new Error(`Invalid analytics startDate "${startDate}". Expected YYYY-MM-DD.`);
  }
  if (!ISO_DATE_RE.test(endDate)) {
    throw new Error(`Invalid analytics endDate "${endDate}". Expected YYYY-MM-DD.`);
  }
  if (startDate > endDate) {
    throw new Error(`Invalid analytics date range: startDate "${startDate}" is after endDate "${endDate}".`);
  }
}

function parseAnalyticsBucket(raw: RawAnalyticsResponse): {
  summary: PinterestMetricSummary;
  dailyMetrics: readonly PinterestDailyMetricPoint[];
} {
  const bucket: RawAnalyticsBucket = raw.all ?? raw;
  const rawDaily: readonly RawDailyMetricEntry[] = Array.isArray(bucket.daily_metrics)
    ? (bucket.daily_metrics as readonly RawDailyMetricEntry[])
    : [];
  const dailyMetrics: PinterestDailyMetricPoint[] = rawDaily
    .filter((entry): entry is RawDailyMetricEntry & { date: string } => typeof entry.date === 'string')
    .map((entry) => ({
      date: entry.date,
      ...(typeof entry.data_status === 'string' ? { dataStatus: entry.data_status } : {}),
      metrics: buildMetricSummaryFromRaw(entry.metrics),
    }));

  if (bucket.summary_metrics && typeof bucket.summary_metrics === 'object') {
    return {
      summary: buildMetricSummaryFromRaw(bucket.summary_metrics),
      dailyMetrics,
    };
  }

  if (dailyMetrics.length > 0) {
    let impressions = 0;
    let saves = 0;
    let pinClicks = 0;
    let outboundClicks = 0;
    for (const point of dailyMetrics) {
      impressions += point.metrics.impressions;
      saves += point.metrics.saves;
      pinClicks += point.metrics.pinClicks;
      outboundClicks += point.metrics.outboundClicks;
    }
    return {
      summary: {
        impressions,
        saves,
        pinClicks,
        outboundClicks,
        saveRate: impressions > 0 ? saves / impressions : 0,
        outboundCtr: impressions > 0 ? outboundClicks / impressions : 0,
      },
      dailyMetrics,
    };
  }

  if (bucket.lifetime_metrics && typeof bucket.lifetime_metrics === 'object') {
    return {
      summary: buildMetricSummaryFromRaw(bucket.lifetime_metrics),
      dailyMetrics,
    };
  }

  return {
    summary: buildMetricSummaryFromRaw(undefined),
    dailyMetrics,
  };
}

function mapBoard(raw: RawBoard): PinterestBoard {
  return {
    id: raw.id,
    name: raw.name,
    ...(raw.description ? { description: raw.description } : {}),
    ...(raw.privacy ? { privacy: raw.privacy } : {}),
  };
}

function mapPin(raw: RawPin): PinterestPin {
  return {
    id: raw.id,
    boardId: raw.board_id,
    ...(raw.title ? { title: raw.title } : {}),
    ...(raw.description ? { description: raw.description } : {}),
    ...(raw.link ? { link: raw.link } : {}),
  };
}

export class PinterestV5Client implements PinterestTransport {
  private readonly accessToken: string;
  private readonly apiBaseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: PinterestV5ClientOptions) {
    const token = options.accessToken.trim();
    if (!token) {
      throw new Error('PinterestV5Client requires a non-empty runtime accessToken.');
    }
    this.accessToken = token;
    this.apiBaseUrl = (options.apiBaseUrl ?? PINTEREST_API_V5_BASE_URL).replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  private async requestJson<T>(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<T> {
    const response = await this.fetchImpl(`${this.apiBaseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.accessToken}`,
        accept: 'application/json',
        ...(body !== undefined ? { 'content-type': 'application/json; charset=utf-8' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(
        `Pinterest API ${method} ${path} failed with HTTP ${response.status}: ${errorBody.slice(0, 500)}`
      );
    }

    return (await response.json()) as T;
  }

  async listBoards(): Promise<readonly PinterestBoard[]> {
    const boards: PinterestBoard[] = [];
    let bookmark: string | undefined;

    do {
      const query = new URLSearchParams({ page_size: '100', privacy: 'ALL' });
      if (bookmark) query.set('bookmark', bookmark);
      const page = await this.requestJson<PaginatedResponse<RawBoard>>('GET', `/boards?${query.toString()}`);
      boards.push(...page.items.map(mapBoard));
      bookmark = page.bookmark ?? undefined;
    } while (bookmark);

    return boards;
  }

  async listPins(boardId?: string): Promise<readonly PinterestPin[]> {
    const pins: PinterestPin[] = [];
    let bookmark: string | undefined;
    const basePath = boardId ? `/boards/${encodeURIComponent(boardId)}/pins` : '/pins';

    do {
      const query = new URLSearchParams({ page_size: '100' });
      if (bookmark) query.set('bookmark', bookmark);
      const page = await this.requestJson<PaginatedResponse<RawPin>>(
        'GET',
        `${basePath}?${query.toString()}`
      );
      pins.push(...page.items.map(mapPin));
      bookmark = page.bookmark ?? undefined;
    } while (bookmark);

    return pins;
  }

  async createBoard(payload: CreateBoardPayload): Promise<PinterestBoard> {
    const created = await this.requestJson<RawBoard>('POST', '/boards', {
      name: payload.name,
      ...(payload.description ? { description: payload.description } : {}),
      privacy: payload.privacy,
    });
    return mapBoard(created);
  }

  async updateBoard(boardId: string, payload: UpdateBoardPayload): Promise<PinterestBoard> {
    const updated = await this.requestJson<RawBoard>('PATCH', `/boards/${encodeURIComponent(boardId)}`, {
      ...(payload.name !== undefined ? { name: payload.name } : {}),
      ...(payload.description !== undefined ? { description: payload.description } : {}),
      ...(payload.privacy !== undefined ? { privacy: payload.privacy } : {}),
    });
    return mapBoard(updated);
  }

  async createPin(payload: CreatePinPayload): Promise<PinterestPin> {
    const created = await this.requestJson<RawPin>('POST', '/pins', {
      board_id: payload.boardId,
      title: payload.title,
      description: payload.description,
      link: payload.link,
      ...(payload.altText ? { alt_text: payload.altText } : {}),
      media_source: {
        source_type: 'image_url',
        url: payload.imageUrl,
      },
    });
    return mapPin(created);
  }

  async getAccountAnalytics(query: PinterestAccountAnalyticsQuery): Promise<PinterestAccountAnalytics> {
    assertValidAnalyticsDateRange(query.startDate, query.endDate);
    const params = new URLSearchParams({
      start_date: query.startDate,
      end_date: query.endDate,
      metric_types: (query.metricTypes && query.metricTypes.length > 0
        ? query.metricTypes
        : DEFAULT_ANALYTICS_METRIC_TYPES
      ).join(','),
    });
    if (query.appTypes) params.set('app_types', query.appTypes);
    if (query.fromClaimedContent) params.set('from_claimed_content', query.fromClaimedContent);
    if (query.contentType) params.set('content_type', query.contentType);
    if (query.source) params.set('source', query.source);

    const raw = await this.requestJson<RawAnalyticsResponse>(
      'GET',
      `/user_account/analytics?${params.toString()}`
    );
    const parsed = parseAnalyticsBucket(raw);
    return {
      startDate: query.startDate,
      endDate: query.endDate,
      summary: parsed.summary,
      dailyMetrics: parsed.dailyMetrics,
    };
  }

  async getPinAnalytics(pinId: string, query: PinterestAnalyticsQuery): Promise<PinterestPinAnalytics> {
    const normalizedPinId = pinId.trim();
    if (!normalizedPinId) {
      throw new Error('PinterestV5Client.getPinAnalytics requires a non-empty pinId.');
    }
    assertValidAnalyticsDateRange(query.startDate, query.endDate);
    const params = new URLSearchParams({
      start_date: query.startDate,
      end_date: query.endDate,
      metric_types: (query.metricTypes && query.metricTypes.length > 0
        ? query.metricTypes
        : DEFAULT_ANALYTICS_METRIC_TYPES
      ).join(','),
    });
    if (query.appTypes) params.set('app_types', query.appTypes);

    const raw = await this.requestJson<RawAnalyticsResponse>(
      'GET',
      `/pins/${encodeURIComponent(normalizedPinId)}/analytics?${params.toString()}`
    );
    const parsed = parseAnalyticsBucket(raw);
    return {
      pinId: normalizedPinId,
      startDate: query.startDate,
      endDate: query.endDate,
      summary: parsed.summary,
      dailyMetrics: parsed.dailyMetrics,
    };
  }
}
