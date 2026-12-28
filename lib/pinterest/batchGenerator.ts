/**
 * lib/pinterest/batchGenerator.ts — Deterministic generator that converts
 * `lib/seo/pins.manifest.json` (via `PIN_CARDS`) and `DACH_BOARDS` into a
 * validated `PublishBatchInput` JSON payload for `scripts/pinterest/publish.ts`.
 *
 * Pure domain logic (no React, Zustand, or filesystem imports).
 */

import { PLANNER_TEMPLATES } from '../planner/templateCatalog';
import { PIN_CARDS, type PinCard } from '../seo/pinCards';
import { siteUrl } from '../site';
import {
  DACH_BOARDS,
  getDachBoardBySlug,
  resolveDachBoardForRoute,
  type DachBoardDefinition,
} from './dachCatalog';
import type { BoardDraft, PinDraft, PublishBatchInput } from './types';
import { validatePinDraft } from './validation';

export const DEFAULT_DACH_BATCH_PATH = 'docs/marketing/pinterest-dach-launch-batch.json';
export const DEFAULT_DACH_CSV_PATH = 'docs/marketing/pinterest-dach-launch-batch.csv';

export const PINTEREST_BULK_CSV_HEADERS = [
  'Title',
  'Media URL',
  'Pinterest board',
  'Thumbnail',
  'Description',
  'Link',
  'Publish date',
  'Keywords',
] as const;

const PLANNER_TEMPLATE_BY_ID = new Map(PLANNER_TEMPLATES.map((template) => [template.id, template]));

function buildUtmDestinationUrl(routePath: string, boardSlug: string, templateId?: string): string {
  const params = new URLSearchParams();
  if (templateId) {
    params.set('template', templateId);
  }
  params.set('utm_source', 'pinterest');
  params.set('utm_medium', 'organic');
  params.set('utm_campaign', boardSlug);
  return `${siteUrl(routePath, '')}?${params.toString()}`;
}

function resolvePinTarget(card: PinCard): {
  board: DachBoardDefinition;
  routePath: string;
  templateId?: string;
} {
  if (card.templateId) {
    const template = PLANNER_TEMPLATE_BY_ID.get(card.templateId);
    if (!template) {
      throw new Error(
        `Manifest pin "${card.id}" references unknown planner templateId "${card.templateId}".`
      );
    }

    // Templates without a dedicated `/beispiele/...` detail page — or whose
    // manifest pin card does not target that detail page directly — link into
    // `/planer/?template=<id>` on the `schaltplan-vorlagen` board.
    if (!template.detailPath || card.route !== template.detailPath) {
      const templateBoard = getDachBoardBySlug('schaltplan-vorlagen');
      if (!templateBoard) {
        throw new Error('Missing required DACH board "schaltplan-vorlagen" in DACH_BOARDS.');
      }
      return {
        board: templateBoard,
        routePath: '/planer/',
        templateId: template.id,
      };
    }
  }

  const board = resolveDachBoardForRoute(card.route);
  if (!board) {
    throw new Error(
      `Manifest pin "${card.id}" targets route "${card.route}" which has no DACH board mapping in lib/pinterest/dachCatalog.ts.`
    );
  }

  return {
    board,
    routePath: card.route,
  };
}

/**
 * Builds a deterministic `PublishBatchInput` containing all 6 German DACH
 * boards and all vertical pins from `lib/seo/pins.manifest.json`.
 */
export function buildDachPublishBatch(cards: readonly PinCard[] = PIN_CARDS): PublishBatchInput {
  const boards: BoardDraft[] = DACH_BOARDS.map((board) => ({
    name: board.name,
    description: board.description,
    privacy: board.privacy,
  }));

  const pins: PinDraft[] = cards.map((card) => {
    const target = resolvePinTarget(card);
    return {
      boardName: target.board.name,
      title: card.title,
      description: card.pinDescription,
      destinationUrl: buildUtmDestinationUrl(target.routePath, target.board.slug, target.templateId),
      imageUrl: siteUrl(`/pins/${card.filename}`, ''),
      altText: card.alt,
    };
  });

  return { boards, pins };
}

export function serializePublishBatch(batch: PublishBatchInput): string {
  return `${JSON.stringify(batch, null, 2)}\n`;
}

/**
 * Escapes a single CSV field per RFC 4180: encloses in double quotes when the
 * field contains `,`, `"`, `\r`, or `\n`, doubling embedded double quotes.
 */
export function escapeCsvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

/**
 * Serializes a validated `PublishBatchInput` into a deterministic RFC 4180 CSV
 * matching the Pinterest Business Hub Bulk Create Pins template:
 * `Title,Media URL,Pinterest board,Thumbnail,Description,Link,Publish date,Keywords`.
 */
export function serializePublishBatchCsv(batch: PublishBatchInput): string {
  const headerLine = PINTEREST_BULK_CSV_HEADERS.map(escapeCsvField).join(',');
  const rows: string[] = [headerLine];

  batch.pins.forEach((pin, index) => {
    const validation = validatePinDraft(pin, index);
    if (validation.issues.length > 0) {
      const summary = validation.issues.map((issue) => `${issue.field}: ${issue.message}`).join('; ');
      throw new Error(`Invalid pin at index ${index} ("${pin.title}"): ${summary}`);
    }

    const fields = [
      pin.title,
      validation.imageUrl ?? pin.imageUrl,
      pin.boardName,
      '',
      pin.description,
      validation.canonicalDestinationUrl ?? pin.destinationUrl,
      '',
      '',
    ];
    rows.push(fields.map(escapeCsvField).join(','));
  });

  return `${rows.join('\n')}\n`;
}
