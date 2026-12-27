/**
 * lib/pinterest/workflow.ts — Guarded dry-run planner and human-approved
 * executor for Pinterest API v5 board setup and pin publishing.
 */

import { createHash, randomUUID } from 'node:crypto';

import type {
  ApprovalRecord,
  BoardPrivacy,
  PinterestBoard,
  PinterestPin,
  PinterestTransport,
  PlannedBoardAction,
  PlannedPinItem,
  PublishBatchInput,
  PublishExecutionResult,
  PublishLogEntry,
  PublishPlan,
  SkippedPinItem,
  ValidationIssue,
} from './types';
import { normalizeBoardName, validateBoardDraft, validatePinDraft } from './validation';

export const DEFAULT_MAX_PINS_PER_RUN = 5;
export const MAX_PINS_PER_RUN_HARD_CAP = 25;
export const DEFAULT_PACE_INTERVAL_MS = 5_000;

export const BACKGROUND_GUARD_ENV_KEYS = [
  'CI',
  'GITHUB_ACTIONS',
  'AUTOMATED_LOOP',
  'BACKGROUND_RUN',
] as const;

export interface PlanOptions {
  maxPinsPerRun?: number;
  paceIntervalMs?: number;
}

export interface ExecuteOptions {
  env?: Readonly<Record<string, string | undefined>>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  runId?: string;
}

function isTruthyEnv(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

/**
 * Blocks write actions during CI, background discovery, or unapproved loop runs.
 */
export function assertInteractiveApprovalAllowed(
  env: Readonly<Record<string, string | undefined>> = process.env
): void {
  for (const key of BACKGROUND_GUARD_ENV_KEYS) {
    if (isTruthyEnv(env[key])) {
      throw new Error(
        `Pinterest write actions are blocked because "${key}" is enabled. Writes require an interactive human-approved run.`
      );
    }
  }
}

/**
 * Normalizes a pin destination URL for deduplication by stripping all `utm_*`
 * query parameters and sorting remaining query parameters deterministically.
 */
export function normalizePinDestinationForDedup(destinationUrl: string): string {
  const trimmed = destinationUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  const keptEntries = [...parsed.searchParams.entries()]
    .filter(([key]) => !key.toLowerCase().startsWith('utm_'))
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));

  const normalizedSearch = new URLSearchParams(keptEntries).toString();
  return `${parsed.origin}${parsed.pathname}${normalizedSearch ? `?${normalizedSearch}` : ''}`;
}

function normalizePinKey(boardKey: string, destinationUrl: string, title: string): string {
  const normalizedTitle = title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const normalizedUrl = normalizePinDestinationForDedup(destinationUrl);
  return `${boardKey}::${normalizedUrl}::${normalizedTitle}`;
}

export function computePlanDigest(
  boards: readonly PlannedBoardAction[],
  pinsToPublish: readonly PlannedPinItem[]
): string {
  const canonicalPayload = {
    boards: boards.filter((board) => board.action !== 'reuse'),
    pinsToPublish,
  };
  return createHash('sha256').update(JSON.stringify(canonicalPayload), 'utf8').digest('hex');
}

/**
 * Dry-run planner: inspects existing boards and pins via read-only transport
 * calls, validates all drafts, computes idempotent board reuse/create/update
 * actions, skips already-published pins, enforces the per-run pin cap, and
 * performs ZERO writes.
 */
export async function buildPublishPlan(
  input: PublishBatchInput,
  transport: Pick<PinterestTransport, 'listBoards' | 'listPins'>,
  options: PlanOptions = {}
): Promise<PublishPlan> {
  const issues: ValidationIssue[] = [];

  const maxPinsPerRun = options.maxPinsPerRun ?? DEFAULT_MAX_PINS_PER_RUN;
  if (!Number.isInteger(maxPinsPerRun) || maxPinsPerRun < 1 || maxPinsPerRun > MAX_PINS_PER_RUN_HARD_CAP) {
    issues.push({
      scope: 'config',
      field: 'maxPinsPerRun',
      message: `maxPinsPerRun must be an integer between 1 and ${MAX_PINS_PER_RUN_HARD_CAP}.`,
    });
  }

  const paceIntervalMs = options.paceIntervalMs ?? DEFAULT_PACE_INTERVAL_MS;
  if (!Number.isFinite(paceIntervalMs) || paceIntervalMs < 0) {
    issues.push({
      scope: 'config',
      field: 'paceIntervalMs',
      message: 'paceIntervalMs must be a non-negative finite number.',
    });
  }

  const existingBoards = await transport.listBoards();
  const existingPins = await transport.listPins();

  const existingBoardByNorm = new Map<string, PinterestBoard>();
  for (const board of existingBoards) {
    existingBoardByNorm.set(normalizeBoardName(board.name), board);
  }

  const seenDraftBoards = new Set<string>();
  const plannedBoards: PlannedBoardAction[] = [];

  input.boards.forEach((draft, index) => {
    const draftIssues = validateBoardDraft(draft, index);
    issues.push(...draftIssues);
    if (draftIssues.length > 0) return;

    const trimmedName = draft.name.trim();
    const normalizedName = normalizeBoardName(trimmedName);

    if (seenDraftBoards.has(normalizedName)) {
      issues.push({
        scope: 'board',
        index,
        field: 'name',
        message: `Duplicate board draft "${trimmedName}" in the same batch.`,
      });
      return;
    }
    seenDraftBoards.add(normalizedName);

    const existing = existingBoardByNorm.get(normalizedName);
    if (existing) {
      const desiredDescription = draft.description?.trim();
      const desiredPrivacy: BoardPrivacy | undefined = draft.privacy;
      const descriptionChanged =
        desiredDescription !== undefined && desiredDescription !== (existing.description ?? '').trim();
      const privacyChanged = desiredPrivacy !== undefined && desiredPrivacy !== existing.privacy;

      if (draft.updateIfExists && (descriptionChanged || privacyChanged)) {
        plannedBoards.push({
          action: 'update',
          boardName: trimmedName,
          normalizedName,
          existingBoardId: existing.id,
          payload: {
            ...(descriptionChanged ? { description: desiredDescription } : {}),
            ...(privacyChanged ? { privacy: desiredPrivacy } : {}),
          },
        });
      } else {
        plannedBoards.push({
          action: 'reuse',
          boardName: trimmedName,
          normalizedName,
          existingBoardId: existing.id,
        });
      }
      return;
    }

    plannedBoards.push({
      action: 'create',
      boardName: trimmedName,
      normalizedName,
      payload: {
        name: trimmedName,
        ...(draft.description?.trim() ? { description: draft.description.trim() } : {}),
        privacy: draft.privacy ?? 'PUBLIC',
      },
    });
  });

  const knownBoardNames = new Set<string>([...existingBoardByNorm.keys(), ...seenDraftBoards]);

  const existingPinIndex = new Map<string, PinterestPin>();
  for (const pin of existingPins) {
    if (!pin.link || !pin.title) continue;
    existingPinIndex.set(normalizePinKey(pin.boardId, pin.link, pin.title), pin);
  }

  const eligiblePins: PlannedPinItem[] = [];
  const skippedPins: SkippedPinItem[] = [];
  const seenBatchPinKeys = new Set<string>();

  input.pins.forEach((draft, index) => {
    const validated = validatePinDraft(draft, index);
    issues.push(...validated.issues);
    if (
      validated.issues.length > 0 ||
      !validated.canonicalDestinationUrl ||
      !validated.routePath ||
      !validated.imageUrl
    ) {
      return;
    }

    const boardName = draft.boardName.trim();
    const normalizedBoardName = normalizeBoardName(boardName);
    if (!knownBoardNames.has(normalizedBoardName)) {
      issues.push({
        scope: 'pin',
        index,
        field: 'boardName',
        message: `Target board "${boardName}" does not exist remotely and is not declared in batch.boards.`,
      });
      return;
    }

    const existingBoard = existingBoardByNorm.get(normalizedBoardName);
    const title = draft.title.trim();

    if (existingBoard) {
      const existingPin = existingPinIndex.get(
        normalizePinKey(existingBoard.id, validated.canonicalDestinationUrl, title)
      );
      if (existingPin) {
        skippedPins.push({
          boardName,
          title,
          canonicalDestinationUrl: validated.canonicalDestinationUrl,
          existingPinId: existingPin.id,
          reason: 'already_exists',
        });
        return;
      }
    }

    const batchKey = normalizePinKey(normalizedBoardName, validated.canonicalDestinationUrl, title);
    if (seenBatchPinKeys.has(batchKey)) {
      issues.push({
        scope: 'pin',
        index,
        field: 'title',
        message: `Duplicate pin draft "${title}" for board "${boardName}" and URL "${validated.canonicalDestinationUrl}".`,
      });
      return;
    }
    seenBatchPinKeys.add(batchKey);

    eligiblePins.push({
      boardName,
      normalizedBoardName,
      ...(existingBoard ? { resolvedBoardId: existingBoard.id } : {}),
      title,
      description: draft.description.trim(),
      canonicalDestinationUrl: validated.canonicalDestinationUrl,
      routePath: validated.routePath,
      imageUrl: validated.imageUrl,
      ...(draft.altText?.trim() ? { altText: draft.altText.trim() } : {}),
    });
  });

  const safeCap =
    Number.isInteger(maxPinsPerRun) && maxPinsPerRun > 0 ? maxPinsPerRun : DEFAULT_MAX_PINS_PER_RUN;
  const pinsToPublish = eligiblePins.slice(0, safeCap);
  const deferredPins = eligiblePins.slice(safeCap);
  const planDigest = computePlanDigest(plannedBoards, pinsToPublish);

  return {
    valid: issues.length === 0,
    issues,
    boards: plannedBoards,
    pinsToPublish,
    skippedPins,
    deferredPins,
    maxPinsPerRun,
    paceIntervalMs,
    planDigest,
  };
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Executes a previously reviewed dry-run plan after verifying explicit human
 * approval and matching plan digest. Stops cleanly when `maxPinsPerRun` is
 * reached and logs every board/pin ID and timestamp for analytics tracking.
 */
export async function executeApprovedPublish(
  plan: PublishPlan,
  approval: ApprovalRecord,
  transport: Pick<PinterestTransport, 'createBoard' | 'updateBoard' | 'createPin'>,
  options: ExecuteOptions = {}
): Promise<PublishExecutionResult> {
  assertInteractiveApprovalAllowed(options.env);

  if (!plan.valid) {
    throw new Error(
      `Cannot execute an invalid publish plan (${plan.issues.length} validation issue(s)). Fix issues and re-run dry-run.`
    );
  }

  if (!approval.approved) {
    throw new Error(
      'Explicit human approval (approved: true) is required before executing Pinterest writes.'
    );
  }

  const approvedBy = approval.approvedBy.trim();
  if (!approvedBy) {
    throw new Error('Approval record must specify a non-empty approvedBy reviewer.');
  }

  if (Number.isNaN(Date.parse(approval.approvedAt))) {
    throw new Error(`Approval record has an invalid ISO timestamp: "${approval.approvedAt}".`);
  }

  if (approval.planDigest !== plan.planDigest) {
    throw new Error(
      `Approval digest mismatch: expected "${plan.planDigest}", received "${approval.planDigest}". Re-run dry-run and approve the latest plan.`
    );
  }

  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? (() => new Date());
  const runId = options.runId ?? randomUUID();

  const boardIdByNorm = new Map<string, string>();
  const boardsCreated: PinterestBoard[] = [];
  const boardsUpdated: PinterestBoard[] = [];
  const boardsReused: { boardName: string; boardId: string }[] = [];
  const pinsCreated: PinterestPin[] = [];
  const logs: PublishLogEntry[] = [];

  for (const boardAction of plan.boards) {
    if (boardAction.action === 'reuse') {
      boardIdByNorm.set(boardAction.normalizedName, boardAction.existingBoardId);
      boardsReused.push({ boardName: boardAction.boardName, boardId: boardAction.existingBoardId });
      logs.push({
        timestamp: now().toISOString(),
        runId,
        kind: 'board_reused',
        boardName: boardAction.boardName,
        boardId: boardAction.existingBoardId,
        approvedBy,
        planDigest: plan.planDigest,
      });
    } else if (boardAction.action === 'create') {
      const created = await transport.createBoard(boardAction.payload);
      boardIdByNorm.set(boardAction.normalizedName, created.id);
      boardsCreated.push(created);
      logs.push({
        timestamp: now().toISOString(),
        runId,
        kind: 'board_created',
        boardName: created.name,
        boardId: created.id,
        approvedBy,
        planDigest: plan.planDigest,
      });
    } else {
      const updated = await transport.updateBoard(boardAction.existingBoardId, boardAction.payload);
      boardIdByNorm.set(boardAction.normalizedName, updated.id);
      boardsUpdated.push(updated);
      logs.push({
        timestamp: now().toISOString(),
        runId,
        kind: 'board_updated',
        boardName: updated.name,
        boardId: updated.id,
        approvedBy,
        planDigest: plan.planDigest,
      });
    }
  }

  for (const skipped of plan.skippedPins) {
    logs.push({
      timestamp: now().toISOString(),
      runId,
      kind: 'pin_skipped_existing',
      boardName: skipped.boardName,
      pinId: skipped.existingPinId,
      destinationUrl: skipped.canonicalDestinationUrl,
      approvedBy,
      planDigest: plan.planDigest,
    });
  }

  for (let i = 0; i < plan.pinsToPublish.length; i += 1) {
    const pin = plan.pinsToPublish[i];
    if (!pin) continue;

    if (i > 0 && plan.paceIntervalMs > 0) {
      await sleep(plan.paceIntervalMs);
    }

    const boardId = boardIdByNorm.get(pin.normalizedBoardName) ?? pin.resolvedBoardId;
    if (!boardId) {
      throw new Error(
        `Unable to resolve board ID for pin "${pin.title}" targeting board "${pin.boardName}".`
      );
    }

    const createdPin = await transport.createPin({
      boardId,
      title: pin.title,
      description: pin.description,
      link: pin.canonicalDestinationUrl,
      imageUrl: pin.imageUrl,
      ...(pin.altText ? { altText: pin.altText } : {}),
    });

    pinsCreated.push(createdPin);
    logs.push({
      timestamp: now().toISOString(),
      runId,
      kind: 'pin_created',
      boardName: pin.boardName,
      boardId: createdPin.boardId,
      pinId: createdPin.id,
      destinationUrl: pin.canonicalDestinationUrl,
      approvedBy,
      planDigest: plan.planDigest,
    });
  }

  for (const deferred of plan.deferredPins) {
    logs.push({
      timestamp: now().toISOString(),
      runId,
      kind: 'pin_deferred_cap',
      boardName: deferred.boardName,
      ...(deferred.resolvedBoardId ? { boardId: deferred.resolvedBoardId } : {}),
      destinationUrl: deferred.canonicalDestinationUrl,
      approvedBy,
      planDigest: plan.planDigest,
    });
  }

  return {
    runId,
    planDigest: plan.planDigest,
    boardsCreated,
    boardsUpdated,
    boardsReused,
    pinsCreated,
    skippedPins: plan.skippedPins,
    deferredPins: plan.deferredPins,
    stoppedByCap: plan.deferredPins.length > 0,
    logs,
  };
}
