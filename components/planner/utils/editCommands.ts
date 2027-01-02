import { usePlannerStore } from '../../../store/usePlannerStore';
import { selectPlannerCapabilities } from '../../../store/plannerCapabilities';
import { getMemoizedSingleLineProjection } from '../../../lib/domain/singleLineProjection';
import { formatLiveRegionMessage } from '../../../lib/planner/liveRegionMessage';
import { requestConfirm } from '../../ui/ConfirmDialog';

export { formatLiveRegionMessage };

export type PlannerEditCommand = 'undo' | 'redo' | 'duplicate' | 'copy' | 'paste';

export interface ExecutePlannerEditCommandOptions {
  onFeedback?: (message: { type: 'info'; message: string }) => void;
}

function formatComponentCount(count: number): string {
  return count === 1 ? '1 Bauteil' : `${count} Bauteile`;
}

function activeDomainNodeCount(state: {
  viewMode?: 'electric' | 'water';
  nodes?: readonly unknown[];
  waterNodes?: readonly unknown[];
}): number {
  const list = state.viewMode === 'water' ? state.waterNodes : state.nodes;
  return Array.isArray(list) ? list.length : 0;
}

/**
 * Gemeinsamer Ausführungshelfer für Bearbeitungsbefehle (Tastaturkürzel in
 * `PlannerInner` und `Bearbeiten`-Menü in `usePlannerActions`).
 *
 * Ruft die zugehörige Store-Aktion auf und sendet nur dann eine höfliche
 * Statusmeldung (`role="status"` / `aria-live="polite"`) an `PlannerMessageSlot`,
 * wenn der Befehl tatsächlich Zustand verändert hat — No-Ops und durch
 * gesperrte Leitungen blockierte Aktionen erzeugen keine Falschmeldung.
 */
export function executePlannerEditCommand(
  command: PlannerEditCommand,
  options?: ExecutePlannerEditCommandOptions
): boolean {
  const before = usePlannerStore.getState();
  const capabilities = selectPlannerCapabilities(before);
  if (command === 'undo' || command === 'redo') {
    if (!capabilities.canMutatePlan) return false;
  } else if (!capabilities.canEditGraphElements) {
    return false;
  }

  switch (command) {
    case 'undo':
      before.undo();
      break;
    case 'redo':
      before.redo();
      break;
    case 'duplicate':
      before.duplicateSelected();
      break;
    case 'copy':
      before.copySelected();
      break;
    case 'paste':
      before.pasteClipboard();
      break;
  }

  const after = usePlannerStore.getState();
  let baseMessage: string | null = null;

  switch (command) {
    case 'undo': {
      const beforePast = Array.isArray(before.historyPast) ? before.historyPast : null;
      const afterPast = Array.isArray(after.historyPast) ? after.historyPast : null;
      if (beforePast && afterPast && afterPast !== beforePast && afterPast.length < beforePast.length) {
        baseMessage = 'Letzte Änderung rückgängig gemacht.';
      }
      break;
    }
    case 'redo': {
      const beforeFuture = Array.isArray(before.historyFuture) ? before.historyFuture : null;
      const afterFuture = Array.isArray(after.historyFuture) ? after.historyFuture : null;
      if (
        beforeFuture &&
        afterFuture &&
        afterFuture !== beforeFuture &&
        afterFuture.length < beforeFuture.length
      ) {
        baseMessage = 'Änderung wiederholt.';
      }
      break;
    }
    case 'copy': {
      const beforeClip = Array.isArray(before.clipboardNodes) ? before.clipboardNodes : null;
      const afterClip = Array.isArray(after.clipboardNodes) ? after.clipboardNodes : null;
      if (beforeClip && afterClip && afterClip !== beforeClip && afterClip.length > 0) {
        baseMessage = `${formatComponentCount(afterClip.length)} kopiert.`;
      }
      break;
    }
    case 'duplicate': {
      const added = activeDomainNodeCount(after) - activeDomainNodeCount(before);
      if (added > 0) {
        baseMessage = `${formatComponentCount(added)} dupliziert.`;
      }
      break;
    }
    case 'paste': {
      const added = activeDomainNodeCount(after) - activeDomainNodeCount(before);
      if (added > 0) {
        baseMessage = `${formatComponentCount(added)} eingefügt.`;
      }
      break;
    }
  }

  if (!baseMessage) return false;

  const message = formatLiveRegionMessage(baseMessage, after.plannerMessage?.message);
  const emit = options?.onFeedback ?? after.setPlannerMessage;
  emit?.({ type: 'info', message });
  return true;
}

export function formatDeleteBundledEdgeConfirmMessage(conductorCount: number): string {
  return `Dieses Leitungsbündel (${conductorCount} Leiter) wirklich löschen? Alle gebündelten Leiter werden gemeinsam entfernt. Du kannst die Aktion anschließend rückgängig machen.`;
}

export function formatDeleteSelectionConfirmMessage(
  totalCount: number,
  bundledConductorCount?: number
): string {
  if (typeof bundledConductorCount === 'number' && bundledConductorCount > 1) {
    if (totalCount === 1) {
      return formatDeleteBundledEdgeConfirmMessage(bundledConductorCount);
    }
    return `${totalCount} ausgewählte Elemente (${bundledConductorCount} gebündelte Leiter) wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.`;
  }
  if (totalCount === 1) {
    return '1 ausgewähltes Element wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.';
  }
  return `${totalCount} ausgewählte Elemente wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.`;
}

function countExpandedSingleLineEdges(state: ReturnType<typeof usePlannerStore.getState>): number {
  if (state.viewMode !== 'electric' || state.planView !== 'single-line' || state.selectedEdges.length === 0) {
    return state.selectedEdges.length;
  }
  const projection = getMemoizedSingleLineProjection(state.nodes, state.edges, state.electricalRevision ?? 0);
  const expanded = new Set<string>();
  for (const edge of state.selectedEdges) {
    const primaryId = projection.edgeIdToPrimaryId.get(edge.id) ?? edge.id;
    const bundledIds = projection.primaryIdToBundledIds.get(primaryId);
    if (bundledIds && bundledIds.length > 0) {
      for (const id of bundledIds) expanded.add(id);
    } else {
      expanded.add(edge.id);
    }
  }
  return expanded.size;
}

function resolvePlannerCanvasFocusTarget(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return document.querySelector<HTMLElement>('.de-canvas[tabindex="-1"]');
}

/**
 * Gemeinsamer Lösch-Helfer für `Bearbeiten -> Auswahl löschen` und die
 * `Entf`/`Backspace`-Taste. Liest vor und nach dem Dialog frischen Store-State,
 * damit ein Wechsel in `readOnlyShare` oder eine geleerte Auswahl während der
 * offenen Rückfrage nicht versehentlich löscht.
 */
export async function confirmDeleteSelection(): Promise<boolean> {
  const current = usePlannerStore.getState();
  if (!selectPlannerCapabilities(current).canEditGraphElements) return false;
  const totalSelected = current.selectedNodes.length + current.selectedEdges.length;
  if (totalSelected === 0) return false;

  const expandedEdges = countExpandedSingleLineEdges(current);
  const bundledConductorCount = expandedEdges > current.selectedEdges.length ? expandedEdges : undefined;
  const confirmed = await requestConfirm(
    formatDeleteSelectionConfirmMessage(totalSelected, bundledConductorCount),
    { returnFocusOnConfirm: resolvePlannerCanvasFocusTarget }
  );
  if (!confirmed) return false;

  const latest = usePlannerStore.getState();
  if (!selectPlannerCapabilities(latest).canEditGraphElements) return false;
  const selectedBefore = latest.selectedNodes.length + latest.selectedEdges.length;
  if (selectedBefore === 0) return false;

  latest.deleteSelected();

  const after = usePlannerStore.getState();
  const removedCount = selectedBefore - (after.selectedNodes.length + after.selectedEdges.length);
  if (removedCount > 0) {
    const baseMessage = removedCount === 1 ? '1 Element gelöscht.' : `${removedCount} Elemente gelöscht.`;
    after.setPlannerMessage?.({
      type: 'info',
      message: formatLiveRegionMessage(baseMessage, after.plannerMessage?.message),
    });
  }
  return true;
}
