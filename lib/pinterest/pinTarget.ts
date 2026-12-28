/**
 * lib/pinterest/pinTarget.ts — Shared target and UTM destination resolver for
 * Pinterest pins, used by both on-page save buttons (`lib/seo/pinCards.ts`)
 * and batch publishing (`lib/pinterest/batchGenerator.ts`).
 *
 * Pure domain logic (no React, Zustand, or app/component imports).
 */

import { PLANNER_TEMPLATES } from '../planner/templateCatalog';
import { siteUrl } from '../site';
import { getDachBoardBySlug, resolveDachBoardForRoute, type DachBoardDefinition } from './dachCatalog';

const PLANNER_TEMPLATE_BY_ID = new Map(PLANNER_TEMPLATES.map((template) => [template.id, template]));

export interface PinTargetInput {
  readonly id: string;
  readonly route: string;
  readonly templateId?: string;
}

export interface ResolvedPinTarget {
  readonly board: DachBoardDefinition;
  readonly routePath: string;
  readonly templateId?: string;
}

/**
 * Resolves the canonical DACH board and destination route for a pin card.
 * Throws a clear error if a `templateId` is unknown or a route has no DACH
 * board mapping — no silent fallbacks.
 */
export function resolvePinTarget(card: PinTargetInput): ResolvedPinTarget {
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
 * Builds the canonical Pinterest destination URL with mandatory organic DACH
 * UTM attribution (`utm_source=pinterest`, `utm_medium=organic`,
 * `utm_campaign=<boardSlug>`) and optional `template` query parameter.
 */
export function buildUtmDestinationUrl(
  routePath: string,
  boardSlug: string,
  templateId?: string,
  basePath: string = ''
): string {
  const params = new URLSearchParams();
  if (templateId) {
    params.set('template', templateId);
  }
  params.set('utm_source', 'pinterest');
  params.set('utm_medium', 'organic');
  params.set('utm_campaign', boardSlug);
  return `${siteUrl(routePath, basePath)}?${params.toString()}`;
}
