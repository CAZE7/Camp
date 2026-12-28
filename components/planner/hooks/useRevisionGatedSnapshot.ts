import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { PlannerState } from '../../../store/slices/types';
import { usePlannerStore } from '../../../store/usePlannerStore';

export type PlannerRevisionKey = 'electricalRevision' | 'contentRevision';

export type PrimitiveInvalidationKey = string | number | boolean | null | undefined;

export interface RevisionGatedSnapshotResult<
  TSnapshot,
  TRevisionKey extends PlannerRevisionKey = PlannerRevisionKey,
> {
  snapshot: TSnapshot;
  revision: PlannerState[TRevisionKey];
}

/**
 * Liest einen Store-Snapshot genau dann neu über `usePlannerStore.getState()`,
 * wenn sich die zugehörige Revisionsnummer (oder ein optionaler primitiver
 * Invalidierungsschlüssel) ändert. Reine Positions-Drags auf dem Canvas lösen
 * dadurch keine Re-Renders aus.
 *
 * Für isolierte Unit-Test-Mocks ohne numerische Revision (`typeof revision !== 'number'`)
 * wird direkt der Fallback-Snapshot aus dem Selektor verwendet, ohne
 * `usePlannerStore.getState()` aufzurufen.
 */
export function useRevisionGatedSnapshot<
  TSnapshot,
  TRevisionKey extends PlannerRevisionKey = PlannerRevisionKey,
>(
  revisionKey: TRevisionKey,
  readSnapshot: (state: PlannerState) => TSnapshot,
  selectInvalidationKey?: (state: PlannerState) => PrimitiveInvalidationKey
): RevisionGatedSnapshotResult<TSnapshot, TRevisionKey> {
  const { revision, invalidationKey } = usePlannerStore(
    useShallow((state) => ({
      revision: state[revisionKey],
      invalidationKey: selectInvalidationKey ? selectInvalidationKey(state) : undefined,
    }))
  );

  // Im produktiven Store ist `state[revisionKey]` immer eine Zahl, sodass der
  // Fallback konstant `null` bleibt und keine Subscription auf Graph-Arrays entsteht.
  // In partiellen Unit-Test-Mocks stabilisiert `useShallow` den zurückgegebenen
  // Fallback-Snapshot flach, sodass `useSyncExternalStore` nicht in eine
  // Endlosschleife läuft, wenn `readSnapshot` ein Objektliteral zurückgibt.
  const fallback = usePlannerStore(
    useShallow((state): TSnapshot | null =>
      typeof state[revisionKey] === 'number' ? null : readSnapshot(state)
    )
  );

  const snapshot = useMemo(() => {
    void invalidationKey;
    if (typeof revision !== 'number') {
      return fallback as TSnapshot;
    }
    return readSnapshot(usePlannerStore.getState());
  }, [revision, invalidationKey, fallback, readSnapshot]);

  return { snapshot, revision };
}
