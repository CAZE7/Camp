/**
 * lib/pinterest/validation.ts — Canonical `12v-planer.de` route validation and
 * draft payload validation for Pinterest boards and pins.
 *
 * Destination URLs are validated strictly against `SITE_HOST` / `SITE_ORIGIN`
 * (`lib/site.ts`) and `SITEMAP_ROUTES` (`lib/seo/inventory.ts`) so pins never
 * point to non-canonical hosts, redirects, internal routes, or noindex pages.
 */

import { PLANNER_TEMPLATES } from '../planner/templateCatalog';
import { SITEMAP_ROUTES } from '../seo/inventory';
import { PIN_CARDS } from '../seo/pinCards';
import { SITE_HOST, SITE_ORIGIN, siteUrl } from '../site';
import { DACH_BOARD_SLUGS } from './dachCatalog';
import type { BoardDraft, PinDraft, ValidationIssue } from './types';

export const MAX_BOARD_NAME_LENGTH = 50;
export const MAX_BOARD_DESCRIPTION_LENGTH = 500;
export const MAX_PIN_TITLE_LENGTH = 100;
export const MAX_PIN_DESCRIPTION_LENGTH = 800;
export const MAX_BULK_CSV_DESCRIPTION_LENGTH = 500;
export const MAX_BULK_CSV_SCHEDULE_DAYS = 30;
export const MAX_PIN_ALT_TEXT_LENGTH = 500;

export const CANONICAL_DESTINATION_PATHS: ReadonlySet<string> = new Set(
  SITEMAP_ROUTES.map((route) => route.path)
);

export const VALID_PLANNER_TEMPLATE_KEYS: ReadonlySet<string> = new Set(
  PLANNER_TEMPLATES.flatMap((template) => [template.id, ...template.aliases])
);

export const MANIFEST_PIN_FILENAMES: ReadonlySet<string> = new Set(PIN_CARDS.map((card) => card.filename));

/**
 * Normalizes a board name for idempotent lookup across `LIST_BOARDS` and local
 * drafts (NFKC Unicode normalization, whitespace collapsing, lowercasing).
 */
export function normalizeBoardName(name: string): string {
  return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export type DestinationUrlValidation =
  | {
      valid: true;
      canonicalUrl: string;
      routePath: string;
    }
  | {
      valid: false;
      reason: string;
    };

/**
 * Validates that a pin destination URL targets a canonical, indexable
 * `https://12v-planer.de` route from `SITEMAP_ROUTES`, carries the mandatory
 * DACH UTM parameters (`utm_source=pinterest`, `utm_medium=organic`, and a
 * known DACH board slug in `utm_campaign`), and only uses valid `?template=`
 * keys on `/planer/`.
 */
export function validatePinDestinationUrl(rawUrl: string): DestinationUrlValidation {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Destination URL must not be empty.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: `Destination URL is not a valid absolute URL: "${rawUrl}".` };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: `Destination URL must use https:// (received ${parsed.protocol}).` };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Destination URL must not contain embedded credentials.' };
  }

  if (parsed.port) {
    return { valid: false, reason: `Destination URL must not specify a custom port (${parsed.port}).` };
  }

  if (parsed.hostname !== SITE_HOST) {
    return {
      valid: false,
      reason: `Destination URL host must be "${SITE_HOST}" (expected origin ${SITE_ORIGIN}, received "${parsed.hostname}").`,
    };
  }

  if (parsed.hash) {
    return { valid: false, reason: 'Destination URL must not contain a URL fragment (#...).' };
  }

  if (!CANONICAL_DESTINATION_PATHS.has(parsed.pathname)) {
    return {
      valid: false,
      reason: `Route "${parsed.pathname}" is not a canonical sitemap route in lib/seo/inventory.ts.`,
    };
  }

  const utmSources = parsed.searchParams.getAll('utm_source');
  if (utmSources.length !== 1 || utmSources[0] !== 'pinterest') {
    return {
      valid: false,
      reason: `Destination URL must include utm_source=pinterest (received "${utmSources.join(', ')}").`,
    };
  }

  const utmMedia = parsed.searchParams.getAll('utm_medium');
  if (utmMedia.length !== 1 || utmMedia[0] !== 'organic') {
    return {
      valid: false,
      reason: `Destination URL must include utm_medium=organic (received "${utmMedia.join(', ')}").`,
    };
  }

  const utmCampaigns = parsed.searchParams.getAll('utm_campaign');
  const utmCampaign = utmCampaigns[0] ?? '';
  if (utmCampaigns.length !== 1 || !utmCampaign || !DACH_BOARD_SLUGS.has(utmCampaign)) {
    return {
      valid: false,
      reason: `Destination URL must include utm_campaign matching a known DACH board slug (received "${utmCampaigns.join(', ')}").`,
    };
  }

  if (parsed.searchParams.has('template')) {
    if (parsed.pathname !== '/planer/') {
      return {
        valid: false,
        reason: `Query parameter "template" is only allowed on "/planer/" (received route "${parsed.pathname}").`,
      };
    }

    const templateValues = parsed.searchParams.getAll('template');
    const templateKey = templateValues[0]?.trim() ?? '';
    if (templateValues.length !== 1 || !templateKey || !VALID_PLANNER_TEMPLATE_KEYS.has(templateKey)) {
      return {
        valid: false,
        reason: `Unknown planner template "${templateValues.join(', ')}" in ?template= query parameter.`,
      };
    }
  }

  const base = siteUrl(parsed.pathname, '');
  const canonicalUrl = parsed.search ? `${base}${parsed.search}` : base;

  return {
    valid: true,
    canonicalUrl,
    routePath: parsed.pathname,
  };
}

export function validateImageUrl(
  rawUrl: string
): { valid: true; url: string } | { valid: false; reason: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Image URL must not be empty.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: `Image URL is not a valid absolute URL: "${rawUrl}".` };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: `Image URL must use https:// (received ${parsed.protocol}).` };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Image URL must not contain embedded credentials.' };
  }

  if (parsed.port) {
    return { valid: false, reason: `Image URL must not specify a custom port (${parsed.port}).` };
  }

  if (parsed.hostname !== SITE_HOST) {
    return {
      valid: false,
      reason: `Image URL host must be "${SITE_HOST}" (expected origin ${SITE_ORIGIN}, received "${parsed.hostname}").`,
    };
  }

  if (parsed.search || parsed.hash) {
    return { valid: false, reason: 'Image URL must not contain query parameters or URL fragments.' };
  }

  if (!parsed.pathname.startsWith('/pins/') || !parsed.pathname.endsWith('.png')) {
    return {
      valid: false,
      reason: `Image URL must point to a vertical /pins/<filename>.png asset (received "${parsed.pathname}").`,
    };
  }

  const filename = parsed.pathname.slice('/pins/'.length);
  if (!filename || filename.includes('/') || !MANIFEST_PIN_FILENAMES.has(filename)) {
    return {
      valid: false,
      reason: `Pin image "${filename}" is not listed in lib/seo/pins.manifest.json.`,
    };
  }

  return { valid: true, url: parsed.href };
}

export function validateBoardDraft(draft: BoardDraft, index: number): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const name = draft.name.trim();

  if (!name) {
    issues.push({ scope: 'board', index, field: 'name', message: 'Board name must not be empty.' });
  } else if (name.length > MAX_BOARD_NAME_LENGTH) {
    issues.push({
      scope: 'board',
      index,
      field: 'name',
      message: `Board name exceeds ${MAX_BOARD_NAME_LENGTH} characters.`,
    });
  }

  if (draft.description && draft.description.trim().length > MAX_BOARD_DESCRIPTION_LENGTH) {
    issues.push({
      scope: 'board',
      index,
      field: 'description',
      message: `Board description exceeds ${MAX_BOARD_DESCRIPTION_LENGTH} characters.`,
    });
  }

  return issues;
}

export function validatePinDraft(
  draft: PinDraft,
  index: number
): { issues: ValidationIssue[]; canonicalDestinationUrl?: string; routePath?: string; imageUrl?: string } {
  const issues: ValidationIssue[] = [];

  if (!draft.boardName.trim()) {
    issues.push({ scope: 'pin', index, field: 'boardName', message: 'Pin boardName must not be empty.' });
  }

  const title = draft.title.trim();
  if (!title) {
    issues.push({ scope: 'pin', index, field: 'title', message: 'Pin title must not be empty.' });
  } else if (title.length > MAX_PIN_TITLE_LENGTH) {
    issues.push({
      scope: 'pin',
      index,
      field: 'title',
      message: `Pin title exceeds ${MAX_PIN_TITLE_LENGTH} characters.`,
    });
  }

  const description = draft.description.trim();
  if (!description) {
    issues.push({ scope: 'pin', index, field: 'description', message: 'Pin description must not be empty.' });
  } else if (description.length > MAX_PIN_DESCRIPTION_LENGTH) {
    issues.push({
      scope: 'pin',
      index,
      field: 'description',
      message: `Pin description exceeds ${MAX_PIN_DESCRIPTION_LENGTH} characters.`,
    });
  }

  if (draft.altText && draft.altText.trim().length > MAX_PIN_ALT_TEXT_LENGTH) {
    issues.push({
      scope: 'pin',
      index,
      field: 'altText',
      message: `Pin altText exceeds ${MAX_PIN_ALT_TEXT_LENGTH} characters.`,
    });
  }

  const destResult = validatePinDestinationUrl(draft.destinationUrl);
  if (!destResult.valid) {
    issues.push({ scope: 'pin', index, field: 'destinationUrl', message: destResult.reason });
  }

  const imageResult = validateImageUrl(draft.imageUrl);
  if (!imageResult.valid) {
    issues.push({ scope: 'pin', index, field: 'imageUrl', message: imageResult.reason });
  }

  return {
    issues,
    ...(destResult.valid
      ? { canonicalDestinationUrl: destResult.canonicalUrl, routePath: destResult.routePath }
      : {}),
    ...(imageResult.valid ? { imageUrl: imageResult.url } : {}),
  };
}

export interface ValidateBulkCsvPinDraftOptions {
  /**
   * Optional scheduled day offset relative to the CSV wave's start date (`0` = same day).
   * When provided, validated against `maxWindowDays` (default `MAX_BULK_CSV_SCHEDULE_DAYS`).
   */
  readonly scheduleOffsetDays?: number;
  /**
   * Maximum allowed scheduling horizon in days (default `MAX_BULK_CSV_SCHEDULE_DAYS = 30`).
   */
  readonly maxWindowDays?: number;
}

/**
 * Validates that a scheduled Bulk Create CSV `Publish date` day offset is a
 * non-negative integer within Pinterest Business Hub's scheduling window
 * (`0..maxWindowDays`, default 30 days).
 */
export function validateBulkCsvScheduleOffset(
  dayOffset: number,
  index: number,
  maxWindowDays: number = MAX_BULK_CSV_SCHEDULE_DAYS
): ValidationIssue | null {
  if (!Number.isInteger(maxWindowDays) || maxWindowDays <= 0) {
    throw new Error(`Expected positive integer maxWindowDays, received ${maxWindowDays}.`);
  }

  if (!Number.isInteger(dayOffset) || dayOffset < 0) {
    return {
      scope: 'pin',
      index,
      field: 'publishDate',
      message: `Scheduled Publish date offset must be a non-negative integer within ${maxWindowDays} days (received ${dayOffset}).`,
    };
  }

  if (dayOffset > maxWindowDays) {
    return {
      scope: 'pin',
      index,
      field: 'publishDate',
      message: `Scheduled Publish date offset (+${dayOffset} days) exceeds Pinterest Bulk Create CSV scheduling limit of ${maxWindowDays} days.`,
    };
  }

  return null;
}

/**
 * Validates a `PinDraft` against Pinterest Business Hub Bulk Create CSV rules,
 * enforcing the stricter 500-character description limit (`MAX_BULK_CSV_DESCRIPTION_LENGTH`)
 * and optional 30-day scheduling horizon (`MAX_BULK_CSV_SCHEDULE_DAYS`)
 * in addition to all canonical `validatePinDraft()` checks.
 */
export function validateBulkCsvPinDraft(
  draft: PinDraft,
  index: number,
  options?: ValidateBulkCsvPinDraftOptions
): { issues: ValidationIssue[]; canonicalDestinationUrl?: string; routePath?: string; imageUrl?: string } {
  const base = validatePinDraft(draft, index);
  const issues = [...base.issues];
  const description = draft.description.trim();
  const hasDescriptionLengthIssue = issues.some((issue) => issue.field === 'description');

  if (!hasDescriptionLengthIssue && description.length > MAX_BULK_CSV_DESCRIPTION_LENGTH) {
    issues.push({
      scope: 'pin',
      index,
      field: 'description',
      message: `Pin description exceeds Pinterest Bulk Create CSV limit of ${MAX_BULK_CSV_DESCRIPTION_LENGTH} characters (received ${description.length}).`,
    });
  }

  if (options?.scheduleOffsetDays !== undefined) {
    const scheduleIssue = validateBulkCsvScheduleOffset(
      options.scheduleOffsetDays,
      index,
      options.maxWindowDays ?? MAX_BULK_CSV_SCHEDULE_DAYS
    );
    if (scheduleIssue) {
      issues.push(scheduleIssue);
    }
  }

  return {
    ...base,
    issues,
  };
}
