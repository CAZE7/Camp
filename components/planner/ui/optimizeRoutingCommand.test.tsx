/**
 * Regression zur Nutzer-Rückmeldung 2026-10-26: „Optimieren“ war ein eigener
 * Chip in der Werkzeugleiste und stand zusätzlich im `⋯`-Menü — neben
 * „Vorschlag prüfen“ wirkte das wie zwei Automatikknöpfe. Der Chip ist weg,
 * die Aktion lebt im Menü. Der Befehl bleibt derselbe und bleibt gesperrt,
 * solange kein gültiger Routingstand vorliegt oder der Optimierungslauf
 * bereits verbraucht ist.
 */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useOptimizeRoutingCommand } from './optimizeRoutingCommand';
import * as cableRouteStore from '../../edges/utils/cableRouteStore';
import { clearCableRoutes, publishCableRouteGeneration } from '../../edges/utils/cableRouteStore';
import { usePlannerStore } from '../../../store/usePlannerStore';
import type { PlannerBusyState } from '../../../store/plannerCapabilities';

afterEach(() => {
  cleanup();
  clearCableRoutes();
  usePlannerStore.setState({
    viewMode: 'electric',
    nodes: [],
    edges: [],
    waterNodes: [],
    readOnlyShare: false,
  });
});

describe('useOptimizeRoutingCommand', () => {
  it('ist ohne aktuellen Plan gesperrt und wird mit einem gültigen Stand und mindestens einer Leitung frei', () => {
    usePlannerStore.setState({
      edges: [{ id: 'e1', source: 'b1', target: 'c1', data: {} } as never],
    });
    const { result } = renderHook(() => useOptimizeRoutingCommand());
    expect(result.current.disabled).toBe(true);

    act(() =>
      publishCableRouteGeneration({
        hash: 'h',
        generation: 1,
        revision: 1,
        allowed: true,
        converged: true,
        state: 'valid',
      })
    );
    expect(result.current.disabled).toBe(false);

    // Nach dem Optimierungslauf bleibt der zweite Lauf gesperrt.
    act(() =>
      publishCableRouteGeneration({
        hash: 'h',
        generation: 1,
        revision: 2,
        allowed: true,
        converged: true,
        state: 'partial',
        optimization: { attempted: 4, accepted: 1, budgetExhausted: true },
      })
    );
    expect(result.current.disabled).toBe(true);
  });

  it('bleibt im Elektrikplan bei null Leitungen trotz gültiger Routing-Generation gesperrt', () => {
    act(() => {
      usePlannerStore.setState({
        viewMode: 'electric',
        nodes: [{ id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: {} } as never],
        edges: [],
      });
      publishCableRouteGeneration({
        hash: 'h',
        generation: 1,
        revision: 1,
        allowed: true,
        converged: true,
        state: 'valid',
      });
    });

    const { result } = renderHook(() => useOptimizeRoutingCommand());
    expect(result.current.disabled).toBe(true);
  });

  it('bleibt im Wasserplan trotz gültiger Elektrik-Routing-Generation gesperrt', () => {
    act(() => {
      usePlannerStore.setState({
        viewMode: 'water',
        edges: [{ id: 'e1', source: 'b1', target: 'c1', data: {} } as never],
      });
      publishCableRouteGeneration({
        hash: 'h',
        generation: 1,
        revision: 1,
        allowed: true,
        converged: true,
        state: 'valid',
      });
    });

    const { result } = renderHook(() => useOptimizeRoutingCommand());
    expect(result.current.disabled).toBe(true);
  });

  it('sperrt disabled und blockiert run, solange der Planer busy ist', () => {
    const optimizeSpy = vi.spyOn(cableRouteStore, 'requestCableRouteOptimization');
    try {
      act(() => {
        usePlannerStore.setState({
          viewMode: 'electric',
          nodes: [{ id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: {} } as never],
          edges: [{ id: 'e1', source: 'b1', target: 'c1', data: {} } as never],
        });
        publishCableRouteGeneration({
          hash: 'h',
          generation: 1,
          revision: 1,
          allowed: true,
          converged: true,
          state: 'valid',
        });
      });

      const { result, rerender } = renderHook(
        ({ busy }: { busy: PlannerBusyState }) => useOptimizeRoutingCommand(busy),
        { initialProps: { busy: 'layoutV2' as PlannerBusyState } }
      );

      for (const busy of ['export', 'wire', 'layout', 'layoutV2', 'check'] as const) {
        rerender({ busy });
        expect(result.current.disabled).toBe(true);
        act(() => {
          result.current.run();
        });
        expect(optimizeSpy).not.toHaveBeenCalled();
      }

      rerender({ busy: null });
      expect(result.current.disabled).toBe(false);
      act(() => {
        result.current.run();
      });
      expect(optimizeSpy).toHaveBeenCalledTimes(1);
    } finally {
      optimizeSpy.mockRestore();
    }
  });
});
