/**
 * lib/pinterest/validation.ts — Canonical `12v-planer.de` route validation and
 * draft payload validation for Pinterest boards and pins.
 *
 * Destination URLs are validated strictly against `SITE_HOST` / `SITE_ORIGIN`
 * (`lib/site.ts`) and `SITEMAP_ROUTES` (`lib/seo/inventory.ts`) so pins never
 * point to non-canonical hosts, redirects, internal routes, or noindex pages.
 */

import { SITEMAP_ROUTES } from '../seo/inventory';
import { SITE_HOST, SITE_ORIGIN, siteUrl } from '../site';
import type { BoardDraft, PinDraft, ValidationIssue } from './types';

export const MAX_BOARD_NAME_LENGTH = 50;
export const MAX_BOARD_DESCRIPTION_LENGTH = 500;
export const MAX_PIN_TITLE_LENGTH = 100;
export const MAX_PIN_DESCRIPTION_LENGTH = 800;
export const MAX_PIN_ALT_TEXT_LENGTH = 500;

export const CANONICAL_DESTINATION_PATHS: ReadonlySet<string> = new Set(
  SITEMAP_ROUTES.map((route) => route.path)
);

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
 * `https://12v-planer.de` route from `SITEMAP_ROUTES`.
 *
 * Optional query parameters (such as `?template=kastenwagen` on `/planer/`)
 * are preserved on the canonical URL, while hash fragments are rejected.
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
