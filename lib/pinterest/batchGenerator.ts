/**
 * lib/pinterest/batchGenerator.ts — Deterministic generator that converts
 * `lib/seo/pins.manifest.json` (via `PIN_CARDS`) and `DACH_BOARDS` into a
 * validated `PublishBatchInput` JSON payload for `scripts/pinterest/publish.ts`.
 *
 * Pure domain logic (no React, Zustand, or filesystem imports).
 */

import { PIN_CARDS, type PinCard } from '../seo/pinCards';
import { siteUrl } from '../site';
import { DACH_BOARDS, getDachBoardBySlug, type DachBoardDefinition } from './dachCatalog';
import { buildUtmDestinationUrl, resolvePinTarget } from './pinTarget';
import type { BoardDraft, PinDraft, PublishBatchInput } from './types';
import {
  MAX_BULK_CSV_SCHEDULE_DAYS,
  validateBulkCsvPinDraft,
  validateBulkCsvScheduleOffset,
} from './validation';

export const DEFAULT_DACH_BATCH_PATH = 'docs/marketing/pinterest-dach-launch-batch.json';
export const DEFAULT_DACH_CSV_PATH = 'docs/marketing/pinterest-dach-launch-batch.csv';
export const DEFAULT_CSV_PUBLISH_TIME_UTC = '09:00:00';

export const CSV_PUBLISH_CADENCES = ['playbook', 'daily', 'every-2-days'] as const;
export type CsvPublishCadence = (typeof CSV_PUBLISH_CADENCES)[number];

export interface SerializePublishBatchCsvOptions {
  /**
   * Optional ISO calendar start date (`YYYY-MM-DD`) for paced `Publish date`
   * scheduling. When omitted, `Publish date` stays empty for immediate upload.
   */
  readonly startDate?: string;
  /**
   * Scheduling rhythm applied when `startDate` is set (default: `'playbook'`,
   * matching `docs/marketing/pinterest-dach-playbook.md`: 1 pin/day in weeks
   * 1–2, then 4 pins/week).
   */
  readonly cadence?: CsvPublishCadence;
  /**
   * Maximum scheduling horizon in days from `startDate` allowed in a single CSV
   * file (default: `MAX_BULK_CSV_SCHEDULE_DAYS = 30`).
   */
  readonly maxWindowDays?: number;
}

export interface SerializePublishBatchCsvWavesOptions {
  /**
   * Required ISO calendar start date (`YYYY-MM-DD`) for paced `Publish date`
   * wave scheduling.
   */
  readonly startDate: string;
  /**
   * Scheduling rhythm applied across all waves (default: `'playbook'`).
   */
  readonly cadence?: CsvPublishCadence;
  /**
   * Maximum scheduling horizon in days per wave relative to each wave's own
   * `startDate` (default: `MAX_BULK_CSV_SCHEDULE_DAYS = 30`).
   */
  readonly maxWindowDays?: number;
}

export interface PublishBatchCsvWave {
  readonly waveNumber: number;
  readonly totalWaves: number;
  readonly startDate: string;
  readonly endDate: string;
  readonly pinCount: number;
  readonly csv: string;
}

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

const DACH_BOARD_BY_NAME: ReadonlyMap<string, DachBoardDefinition> = new Map(
  DACH_BOARDS.map((board) => [board.name, board])
);

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
const PLAYBOOK_WEEKLY_STEP_DAYS = [2, 2, 1, 2] as const;
const PLAYBOOK_DAILY_PHASE_PINS = 14;

/**
 * Curated German (`de-DE`) domain keyword rules matched deterministically
 * against pin title, route, and description to enrich board-level keywords.
 */
const GERMAN_PIN_KEYWORD_RULES: readonly { readonly pattern: RegExp; readonly keyword: string }[] = [
  { pattern: /\b12\s*-?\s*v\b/i, keyword: '12V Camper' },
  { pattern: /\b24\s*-?\s*v\b/i, keyword: '24V Camper Elektrik' },
  { pattern: /\b48\s*-?\s*v\b/i, keyword: '48V Wohnmobil Elektrik' },
  { pattern: /\b230\s*-?\s*v\b|landstrom/i, keyword: '230V Landstrom Camper' },
  { pattern: /kabelquerschnitt|querschnitt/i, keyword: 'Kabelquerschnitt Tabelle' },
  { pattern: /spannungs(ab)?fall/i, keyword: 'Spannungsabfall 12V' },
  { pattern: /sicherung/i, keyword: 'Sicherungen 12V' },
  { pattern: /lifepo4/i, keyword: 'LiFePO4 Batterie' },
  { pattern: /\bagm\b/i, keyword: 'AGM Batterie Camper' },
  { pattern: /solar|photovoltaik|solartasche/i, keyword: 'Camper Solaranlage' },
  { pattern: /\bmppt\b/i, keyword: 'MPPT Laderegler' },
  { pattern: /ladebooster|booster/i, keyword: 'Ladebooster 12V' },
  { pattern: /wechselrichter|inverter/i, keyword: 'Wechselrichter Camper' },
  { pattern: /netzvorrangschaltung|\bnvs\b/i, keyword: 'Netzvorrangschaltung' },
  { pattern: /\bebl\b|schaudt|ds300/i, keyword: 'EBL Integration' },
  { pattern: /powerstation|ecoflow/i, keyword: 'Powerstation Camper' },
  { pattern: /k[uü]hlschrank|k[uü]hlbox/i, keyword: '12V Kühlschrank Camper' },
  { pattern: /standby-?charger|starterbatterie/i, keyword: 'Standby Charger Camper' },
  { pattern: /sprinter/i, keyword: 'Mercedes Sprinter Ausbau' },
  { pattern: /ducato|boxer|jumper/i, keyword: 'Fiat Ducato Ausbau' },
  { pattern: /transit|crafter|man tge/i, keyword: 'VW Crafter Elektrik' },
  { pattern: /\bt6\b|bulli/i, keyword: 'VW T6 Zweitbatterie' },
  { pattern: /standheizung|heizleistung|diesel/i, keyword: 'Diesel Standheizung' },
  { pattern: /dachplanung|dachluke|dach-?planer/i, keyword: 'Camper Dachplanung' },
  { pattern: /wohnmobilzulassung|t[uü]v/i, keyword: 'Wohnmobilzulassung' },
  { pattern: /holzbau|m[oö]belbau/i, keyword: 'Camper Holzbau' },
  { pattern: /fahrplan|ausbauguide|selbstausbau/i, keyword: 'Camper Selbstausbau' },
  { pattern: /stromverbrauch|energiebilanz/i, keyword: 'Stromverbrauch Camper' },
];

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2 && isLeapYear(year)) return 29;
  return DAYS_IN_MONTH[month - 1] ?? 30;
}

/**
 * Parses and validates a strict `YYYY-MM-DD` calendar date without `new Date()`.
 */
export function parseIsoCalendarDate(isoDate: string): { year: number; month: number; day: number } {
  const trimmed = isoDate.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid ISO calendar date "${isoDate}". Expected format YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) {
    throw new Error(`Invalid month in ISO calendar date "${isoDate}".`);
  }
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new Error(`Invalid day in ISO calendar date "${isoDate}" (month ${month} has ${maxDay} days).`);
  }
  return { year, month, day };
}

/**
 * Pure Gregorian calendar addition (`isoDate + days`) without `new Date()`.
 */
export function addDaysToIsoDate(isoDate: string, days: number): string {
  if (!Number.isInteger(days) || days < 0) {
    throw new Error(`Expected non-negative integer day offset, received ${days}.`);
  }
  let { year, month, day } = parseIsoCalendarDate(isoDate);
  let remaining = days;

  while (remaining > 0) {
    const monthDays = daysInMonth(year, month);
    const spaceInMonth = monthDays - day;
    if (remaining <= spaceInMonth) {
      day += remaining;
      remaining = 0;
    } else {
      remaining -= spaceInMonth + 1;
      day = 1;
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
  }

  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function dayOffsetForScheduleSlot(slotIndex: number, cadence: CsvPublishCadence): number {
  if (cadence === 'daily') {
    return slotIndex;
  }
  if (cadence === 'every-2-days') {
    return slotIndex * 2;
  }
  // 'playbook': Weeks 1-2 (~14 pins) at 1 pin/day, then 4 pins/week (+2, +2, +1, +2)
  if (slotIndex < PLAYBOOK_DAILY_PHASE_PINS) {
    return slotIndex;
  }
  let offset = PLAYBOOK_DAILY_PHASE_PINS - 1;
  const postLaunchSlots = slotIndex - (PLAYBOOK_DAILY_PHASE_PINS - 1);
  for (let step = 0; step < postLaunchSlots; step += 1) {
    offset += PLAYBOOK_WEEKLY_STEP_DAYS[step % PLAYBOOK_WEEKLY_STEP_DAYS.length]!;
  }
  return offset;
}

function resolveBoardForPin(pin: PinDraft, canonicalDestinationUrl: string): DachBoardDefinition | undefined {
  const byName = DACH_BOARD_BY_NAME.get(pin.boardName);
  if (byName) return byName;
  try {
    const parsed = new URL(canonicalDestinationUrl);
    const campaign = parsed.searchParams.get('utm_campaign');
    if (campaign) {
      return getDachBoardBySlug(campaign);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Derives deterministic German (`de-DE`) keywords for Pinterest Business Hub's
 * Bulk Create CSV `Keywords` column from the board definition and pin metadata.
 */
export function derivePinKeywords(
  pin: PinDraft,
  canonicalDestinationUrl: string = pin.destinationUrl
): string {
  const board = resolveBoardForPin(pin, canonicalDestinationUrl);
  const candidates: string[] = [];

  if (board) {
    candidates.push(...board.keywords);
  } else {
    candidates.push('Camper Elektrik', '12V Schaltplan', 'Kastenwagen Ausbau');
  }

  const haystack = `${pin.title} ${pin.description} ${canonicalDestinationUrl}`;
  for (const rule of GERMAN_PIN_KEYWORD_RULES) {
    if (rule.pattern.test(haystack)) {
      candidates.push(rule.keyword);
    }
  }

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const keyword of candidates) {
    const normalized = keyword.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    unique.push(keyword.trim());
    if (unique.length >= 8) break;
  }

  return unique.join(', ');
}

/**
 * Orders pins round-robin across boards (DACH_BOARDS order first, then any
 * custom boards) so scheduled launches distribute evenly across all 6 boards.
 */
function orderPinsRoundRobin<T extends { readonly pin: PinDraft }>(entries: readonly T[]): readonly T[] {
  const buckets = new Map<string, T[]>();
  for (const board of DACH_BOARDS) {
    buckets.set(board.name, []);
  }
  for (const entry of entries) {
    let bucket = buckets.get(entry.pin.boardName);
    if (!bucket) {
      bucket = [];
      buckets.set(entry.pin.boardName, bucket);
    }
    bucket.push(entry);
  }

  const nonEmptyBuckets = [...buckets.values()].filter((bucket) => bucket.length > 0);
  const ordered: T[] = [];
  let round = 0;
  let remaining = entries.length;

  while (remaining > 0) {
    for (const bucket of nonEmptyBuckets) {
      const item = bucket[round];
      if (item !== undefined) {
        ordered.push(item);
        remaining -= 1;
      }
    }
    round += 1;
  }

  return ordered;
}

interface ValidatedCsvEntry {
  readonly pin: PinDraft;
  readonly imageUrl: string;
  readonly destinationUrl: string;
}

function resolveMaxWindowDays(maxWindowDays: number = MAX_BULK_CSV_SCHEDULE_DAYS): number {
  if (!Number.isInteger(maxWindowDays) || maxWindowDays <= 0) {
    throw new Error(`Option "maxWindowDays" must be a positive integer (received ${maxWindowDays}).`);
  }
  return maxWindowDays;
}

function validateBulkCsvEntries(pins: readonly PinDraft[]): readonly ValidatedCsvEntry[] {
  return pins.map((pin, index) => {
    const validation = validateBulkCsvPinDraft(pin, index);
    if (validation.issues.length > 0) {
      const summary = validation.issues.map((issue) => `${issue.field}: ${issue.message}`).join('; ');
      throw new Error(`Invalid pin at index ${index} ("${pin.title}"): ${summary}`);
    }
    return {
      pin,
      imageUrl: validation.imageUrl ?? pin.imageUrl,
      destinationUrl: validation.canonicalDestinationUrl ?? pin.destinationUrl,
    };
  });
}

function formatBulkCsvRow(entry: ValidatedCsvEntry, publishDate: string): string {
  const keywords = derivePinKeywords(entry.pin, entry.destinationUrl);
  const fields = [
    entry.pin.title,
    entry.imageUrl,
    entry.pin.boardName,
    '',
    entry.pin.description,
    entry.destinationUrl,
    publishDate,
    keywords,
  ];
  return fields.map(escapeCsvField).join(',');
}

/**
 * Serializes a validated `PublishBatchInput` into a deterministic RFC 4180 CSV
 * matching the Pinterest Business Hub Bulk Create Pins template:
 * `Title,Media URL,Pinterest board,Thumbnail,Description,Link,Publish date,Keywords`.
 *
 * - Enforces Pinterest's 500-character Bulk Create CSV description limit.
 * - Enforces Pinterest's 30-day Bulk Create CSV scheduling window (`maxWindowDays`)
 *   when `options.startDate` is provided; use `serializePublishBatchCsvWaves()`
 *   to split longer schedules into sequential 30-day waves.
 * - Populates German (`de-DE`) `Keywords` deterministically on every row.
 * - When `options.startDate` is provided, distributes pins round-robin across
 *   all boards with paced `Publish date` timestamps (`YYYY-MM-DDTHH:MM:SS`).
 */
export function serializePublishBatchCsv(
  batch: PublishBatchInput,
  options: SerializePublishBatchCsvOptions = {}
): string {
  if (options.cadence && !options.startDate) {
    throw new Error('Option "cadence" requires an explicit "startDate" (YYYY-MM-DD).');
  }
  const maxWindowDays = resolveMaxWindowDays(options.maxWindowDays);
  const normalizedStartDate = options.startDate ? addDaysToIsoDate(options.startDate, 0) : undefined;
  const cadence: CsvPublishCadence = options.cadence ?? 'playbook';

  const validatedEntries = validateBulkCsvEntries(batch.pins);
  const orderedEntries = normalizedStartDate ? orderPinsRoundRobin(validatedEntries) : validatedEntries;
  const headerLine = PINTEREST_BULK_CSV_HEADERS.map(escapeCsvField).join(',');
  const rows: string[] = [headerLine];

  orderedEntries.forEach((entry, slotIndex) => {
    let publishDate = '';
    if (normalizedStartDate) {
      const dayOffset = dayOffsetForScheduleSlot(slotIndex, cadence);
      const scheduleIssue = validateBulkCsvScheduleOffset(dayOffset, slotIndex, maxWindowDays);
      if (scheduleIssue) {
        throw new Error(
          `Invalid pin at index ${slotIndex} ("${entry.pin.title}"): ${scheduleIssue.field}: ${scheduleIssue.message} Use serializePublishBatchCsvWaves() to split scheduled exports into ${maxWindowDays}-day waves.`
        );
      }
      publishDate = `${addDaysToIsoDate(normalizedStartDate, dayOffset)}T${DEFAULT_CSV_PUBLISH_TIME_UTC}`;
    }
    rows.push(formatBulkCsvRow(entry, publishDate));
  });

  return `${rows.join('\n')}\n`;
}

/**
 * Partitions a scheduled `PublishBatchInput` into sequential Pinterest Business
 * Hub Bulk Create CSV waves so every wave stays within `maxWindowDays` (default
 * 30 days) of its own `startDate` while preserving exact global cadence and
 * round-robin board ordering across wave boundaries.
 */
export function serializePublishBatchCsvWaves(
  batch: PublishBatchInput,
  options: SerializePublishBatchCsvWavesOptions
): readonly PublishBatchCsvWave[] {
  const maxWindowDays = resolveMaxWindowDays(options.maxWindowDays);
  const normalizedStartDate = addDaysToIsoDate(options.startDate, 0);
  const cadence: CsvPublishCadence = options.cadence ?? 'playbook';

  const validatedEntries = validateBulkCsvEntries(batch.pins);
  if (validatedEntries.length === 0) {
    return [];
  }

  const orderedEntries = orderPinsRoundRobin(validatedEntries);
  const headerLine = PINTEREST_BULK_CSV_HEADERS.map(escapeCsvField).join(',');

  interface WaveAccumulator {
    readonly startOffset: number;
    endOffset: number;
    readonly rows: string[];
  }

  const waveAccumulators: WaveAccumulator[] = [];

  orderedEntries.forEach((entry, slotIndex) => {
    const dayOffset = dayOffsetForScheduleSlot(slotIndex, cadence);
    let currentWave = waveAccumulators[waveAccumulators.length - 1];

    if (!currentWave || dayOffset - currentWave.startOffset > maxWindowDays) {
      currentWave = {
        startOffset: dayOffset,
        endOffset: dayOffset,
        rows: [headerLine],
      };
      waveAccumulators.push(currentWave);
    }

    const relativeOffset = dayOffset - currentWave.startOffset;
    const scheduleIssue = validateBulkCsvScheduleOffset(relativeOffset, slotIndex, maxWindowDays);
    if (scheduleIssue) {
      throw new Error(
        `Invalid pin at index ${slotIndex} ("${entry.pin.title}"): ${scheduleIssue.field}: ${scheduleIssue.message}`
      );
    }

    const publishDate = `${addDaysToIsoDate(normalizedStartDate, dayOffset)}T${DEFAULT_CSV_PUBLISH_TIME_UTC}`;
    currentWave.rows.push(formatBulkCsvRow(entry, publishDate));
    currentWave.endOffset = dayOffset;
  });

  const totalWaves = waveAccumulators.length;
  return waveAccumulators.map((wave, waveIndex) => ({
    waveNumber: waveIndex + 1,
    totalWaves,
    startDate: addDaysToIsoDate(normalizedStartDate, wave.startOffset),
    endDate: addDaysToIsoDate(normalizedStartDate, wave.endOffset),
    pinCount: wave.rows.length - 1,
    csv: `${wave.rows.join('\n')}\n`,
  }));
}
