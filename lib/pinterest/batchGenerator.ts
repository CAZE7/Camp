/**
 * lib/pinterest/batchGenerator.ts — Deterministic generator that converts
 * `lib/seo/pins.manifest.json` (via `PIN_CARDS`) and `DACH_BOARDS` into a
 * validated `PublishBatchInput` JSON payload for `scripts/pinterest/publish.ts`.
 *
 * Pure domain logic (no React, Zustand, or filesystem imports).
 */

import { PIN_CARDS, type PinCard } from '../seo/pinCards';
import { siteUrl } from '../site';
import { DACH_BOARDS } from './dachCatalog';
import { buildUtmDestinationUrl, resolvePinTarget } from './pinTarget';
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
      destinationUrl: buildUtmDestinationUrl(target.routePath, target.board.slug, target.templateId, ''),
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
