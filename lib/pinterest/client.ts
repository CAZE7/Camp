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
  PinterestBoard,
  PinterestPin,
  PinterestTransport,
  UpdateBoardPayload,
} from './types';

export const PINTEREST_API_V5_BASE_URL = 'https://api.pinterest.com/v5';
const DEFAULT_TIMEOUT_MS = 20_000;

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
}
