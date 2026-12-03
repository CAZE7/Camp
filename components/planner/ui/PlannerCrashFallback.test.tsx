import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PLANNER_STORAGE_KEY } from '@/lib/storageKeys';
import { usePlannerStore } from '@/store/usePlannerStore';
import {
  plannerDebouncedStorage,
  listSaveFailures,
  readPlannerRecoverySnapshots,
  resetSaveFailure,
} from '@/store/storage';
import { PlannerCrashFallback, resetCorruptedPlannerState } from './PlannerCrashFallback';

const planJson = (id: string) =>
  JSON.stringify({ state: { nodes: [{ id }], edges: [], waterNodes: [], waterEdges: [] }, version: 1 });

describe('PlannerCrashFallback (K3 Notfall-Rücksetzung)', () => {
  it('löscht korrupte localStorage-Daten, bereinigt #plan= aus der URL und stellt den Startplan wieder her', () => {
    window.localStorage.setItem(PLANNER_STORAGE_KEY, '{"corrupt":true}');
    window.history.replaceState(null, '', '/planer/?utm_source=forum&template=autark#plan=z.kaputt');
    usePlannerStore.setState({ nodes: [], edges: [] });

    const onRetry = vi.fn();
    render(<PlannerCrashFallback onRetry={onRetry} />);

    expect(screen.getByTestId('planner-crash-fallback')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('planner-crash-reset'));

    expect(window.localStorage.getItem(PLANNER_STORAGE_KEY)).toBeNull();
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('?utm_source=forum');
    expect(usePlannerStore.getState().nodes.length).toBeGreaterThan(0);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('Zurücksetzen mit ausstehendem Schreibvorgang: der Abschluss-Flush schreibt den alten Plan nicht zurück und meldet keinen Fremdeingriff', () => {
    resetSaveFailure();
    window.localStorage.setItem(PLANNER_STORAGE_KEY, planJson('alt'));
    // Basis lesen, dann ein Schreibvorgang, der noch im Debounce wartet.
    void plannerDebouncedStorage.getItem(PLANNER_STORAGE_KEY);
    void plannerDebouncedStorage.setItem(PLANNER_STORAGE_KEY, planJson('eigen'));

    // Dasselbe Verhalten wie die Fehlerseite (`app/planer/error.tsx`): gemeinsamer Reset-Pfad.
    resetCorruptedPlannerState();
    window.dispatchEvent(new Event('pagehide'));

    expect(window.localStorage.getItem(PLANNER_STORAGE_KEY) ?? '').not.toContain('"eigen"');
    expect(readPlannerRecoverySnapshots().some((entry) => entry.value.includes('"eigen"'))).toBe(false);
    expect(listSaveFailures().filter((failure) => failure.kind === 'conflict')).toEqual([]);
  });
});
