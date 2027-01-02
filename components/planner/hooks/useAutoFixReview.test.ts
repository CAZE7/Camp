import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import type { PlannerFlowNode } from '../../../store/slices/types';
import { usePlannerStore } from '../../../store/usePlannerStore';
import * as autoFixPlanModule from '../../../lib/verify/autoFixPlan';
import { fixtureEdge, fixtureNode, houseBattery } from '../../../lib/verify/planFixtures';
import { clearCableRoutes, publishCableRoutes } from '../../edges/utils/cableRouteStore';
import type { PathResult } from '../../edges/utils/pathfinding';
import { verificationReportFor, verificationWarnings } from '../utils/verificationWarnings';
import { useAutoFixReview } from './useAutoFixReview';

function buildFixableFixture() {
  const nodes: PlannerFlowNode[] = [
    houseBattery('bat1', 200, 15) as unknown as PlannerFlowNode,
    fixtureNode('bus1', 'busbar', {
      label: 'Verteiler',
      role: 'plus',
      rating: 250,
    }) as unknown as PlannerFlowNode,
    fixtureNode('load1', 'consumer', {
      label: 'Standheizung',
      watts: 240,
      hours: 2,
    }) as unknown as PlannerFlowNode,
    fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }) as unknown as PlannerFlowNode,
    fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }) as unknown as PlannerFlowNode,
  ];
  const edges: Edge<CableEdgeData>[] = [
    fixtureEdge('e-bat-bus', 'bat1', 'plus', 'bus1', 'plus', {
      crossSection: 16,
      length: 2,
      fuseSize: 40,
      fuseType: 'ato',
      fuseOffset: 0.45,
    }) as Edge<CableEdgeData>,
    fixtureEdge('e-bus-load1', 'bus1', 'plus', 'load1', 'plus', {
      crossSection: 1.5,
      length: 2,
      fuseSize: 15,
      fuseType: 'ato',
    }) as Edge<CableEdgeData>,
    fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', {
      crossSection: 16,
      length: 0.5,
    }) as Edge<CableEdgeData>,
    fixtureEdge('e-shunt-load1', 'shunt1', 'minus', 'load1', 'minus', {
      crossSection: 10,
      length: 3,
    }) as Edge<CableEdgeData>,
    fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', {
      crossSection: 16,
      length: 0.4,
    }) as Edge<CableEdgeData>,
  ];
  return { nodes, edges };
}

describe('useAutoFixReview', () => {
  beforeEach(() => {
    const { nodes, edges } = buildFixableFixture();
    usePlannerStore.setState({
      nodes,
      edges,
      waterNodes: [],
      waterEdges: [],
      viewMode: 'electric',
      planView: 'detail',
      readOnlyShare: false,
      plannerMessage: null,
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      electricalRevision: 1,
    });
  });

  afterEach(() => {
    cleanup();
    clearCableRoutes();
    vi.restoreAllMocks();
  });

  it('berechnet computeAutoFixPlan nicht, solange Ansicht und Dialog inaktiv sind', () => {
    const spy = vi.spyOn(autoFixPlanModule, 'computeAutoFixPlan');
    const { nodes, edges } = buildFixableFixture();
    const warnings = verificationWarnings(verificationReportFor(nodes, edges));

    const { result, rerender } = renderHook(({ active }) => useAutoFixReview({ warnings, active }), {
      initialProps: { active: false },
    });

    expect(spy).not.toHaveBeenCalled();
    expect(result.current.autoFixContext).toBeNull();
    expect(result.current.canOpenAutoFixReview).toBe(false);

    rerender({ active: true });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result.current.canOpenAutoFixReview).toBe(true);
    expect(result.current.autoFixContext?.plan.edgeDiffs.length).toBeGreaterThan(0);
  });

  it('sperrt Auto-Fix im schreibgeschützten Modus, im Wasserplan und ohne korrigierbare Regel', () => {
    const spy = vi.spyOn(autoFixPlanModule, 'computeAutoFixPlan');
    const { nodes, edges } = buildFixableFixture();
    const warnings = verificationWarnings(verificationReportFor(nodes, edges));

    // Schreibgeschützt
    usePlannerStore.setState({ readOnlyShare: true });
    const ro = renderHook(() => useAutoFixReview({ warnings, active: true }));
    expect(ro.result.current.canMutatePlan).toBe(false);
    expect(ro.result.current.canOpenAutoFixReview).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    ro.unmount();

    // Wasserplan
    usePlannerStore.setState({ readOnlyShare: false, viewMode: 'water' });
    const water = renderHook(() => useAutoFixReview({ warnings, active: true }));
    expect(water.result.current.canOpenAutoFixReview).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    water.unmount();

    // Nur unvollständige / nicht-fixierbare Hinweise
    usePlannerStore.setState({ readOnlyShare: false, viewMode: 'electric' });
    const nonFixable = renderHook(() =>
      useAutoFixReview({
        warnings: [
          {
            id: 'unverified-1',
            category: 'safety',
            type: 'info',
            message: 'Datenblatt fehlt',
            status: 'incomplete',
            ruleId: 'AMP-001-ib-in-iz',
          },
          {
            id: 'other-1',
            category: 'topology',
            type: 'warning',
            message: 'Sonstiger Hinweis',
            ruleId: 'UNKNOWN-RULE',
          },
        ],
        active: true,
      })
    );
    expect(nonFixable.result.current.canOpenAutoFixReview).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    nonFixable.unmount();
  });

  it('öffnet und schließt den Dialog und meldet übernommene Änderungen per setPlannerMessage', () => {
    const { nodes, edges } = buildFixableFixture();
    const warnings = verificationWarnings(verificationReportFor(nodes, edges));

    const { result } = renderHook(() => useAutoFixReview({ warnings, active: true }));

    expect(result.current.autoFixOpen).toBe(false);
    act(() => result.current.openAutoFixReview());
    expect(result.current.autoFixOpen).toBe(true);

    const patches = result.current.autoFixContext!.plan.edgeDiffs.map((diff) => diff.patch);
    expect(patches.length).toBe(2);

    act(() => result.current.handleApplyAutoFix([patches[0]!]));
    expect(usePlannerStore.getState().plannerMessage).toEqual({
      type: 'success',
      message: '1 Leitungsänderung aus der Korrektur-Vorschau übernommen.',
    });

    act(() => result.current.handleApplyAutoFix(patches));
    expect(usePlannerStore.getState().plannerMessage).toEqual({
      type: 'success',
      message: '1 Leitungsänderung aus der Korrektur-Vorschau übernommen.',
    });

    act(() => result.current.closeAutoFixReview());
    expect(result.current.autoFixOpen).toBe(false);
  });

  it('sperrt Auto-Fix in Einlinien- und Stromkreise-Ansicht und schließt einen offenen Dialog beim Ansichts-Wechsel', () => {
    const spy = vi.spyOn(autoFixPlanModule, 'computeAutoFixPlan');
    const { nodes, edges } = buildFixableFixture();
    const warnings = verificationWarnings(verificationReportFor(nodes, edges));

    for (const planView of ['circuits', 'single-line'] as const) {
      usePlannerStore.setState({ viewMode: 'electric', planView, readOnlyShare: false });
      const hook = renderHook(() => useAutoFixReview({ warnings, active: true }));
      expect(hook.result.current.canRunAutoFix).toBe(false);
      expect(hook.result.current.canOpenAutoFixReview).toBe(false);
      expect(hook.result.current.autoFixContext).toBeNull();
      act(() => hook.result.current.openAutoFixReview());
      expect(hook.result.current.autoFixOpen).toBe(false);
      hook.unmount();
    }
    expect(spy).not.toHaveBeenCalled();

    // Im Detailplan öffnen, dann in Stromkreise wechseln -> Dialog schließt automatisch
    usePlannerStore.setState({ viewMode: 'electric', planView: 'detail', readOnlyShare: false });
    const { result } = renderHook(() => useAutoFixReview({ warnings, active: true }));
    expect(result.current.canOpenAutoFixReview).toBe(true);
    act(() => result.current.openAutoFixReview());
    expect(result.current.autoFixOpen).toBe(true);

    act(() => {
      usePlannerStore.getState().setPlanView('circuits');
    });
    expect(result.current.canRunAutoFix).toBe(false);
    expect(result.current.autoFixOpen).toBe(false);
    expect(result.current.canOpenAutoFixReview).toBe(false);
  });

  it('reicht gesetzte geroutete Längen aus cableRouteStore an computeAutoFixPlan durch', () => {
    const nodes: PlannerFlowNode[] = [
      fixtureNode('bat1', 'battery', {
        label: 'Aufbaubatterie',
        role: 'house',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12,
        internalResistance: 5,
      }) as unknown as PlannerFlowNode,
      fixtureNode('load1', 'consumer', {
        label: 'Kühlbox',
        watts: 120,
        hours: 8,
      }) as unknown as PlannerFlowNode,
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }) as unknown as PlannerFlowNode,
    ];
    const edges: Edge<CableEdgeData>[] = [
      fixtureEdge('e-plus', 'bat1', 'plus', 'load1', 'plus', {
        crossSection: 4,
        length: 1.5,
        lengthIsAssumption: true,
        fuseSize: 15,
        fuseType: 'ato',
        fuseOffset: 0.1,
      }) as Edge<CableEdgeData>,
      fixtureEdge('e-minus', 'load1', 'minus', 'bat1', 'minus', {
        crossSection: 4,
        length: 1.5,
        lengthIsAssumption: true,
      }) as Edge<CableEdgeData>,
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', {
        crossSection: 16,
        length: 0.4,
      }) as Edge<CableEdgeData>,
    ];
    const makeRoute = (length: number): PathResult => ({
      path: `M 0 0 L ${length} 0`,
      labelX: length / 2,
      labelY: 0,
      offsetX: 0,
      offsetY: 0,
      waypoints: [
        { x: 0, y: 0 },
        { x: length, y: 0 },
      ],
      length,
      bends: 0,
      crossings: 0,
      usedSearch: 'catalog',
      fallbackHitsObstacles: false,
      tightMarginUsed: false,
      locked: false,
    });
    const routeLengths = new Map<string, number>([
      ['e-plus', 450],
      ['e-minus', 450],
    ]);
    publishCableRoutes(
      new Map<string, PathResult>([
        ['e-plus', makeRoute(450)],
        ['e-minus', makeRoute(450)],
      ])
    );
    usePlannerStore.setState({ nodes, edges, electricalRevision: 2 });

    const warnings = verificationWarnings(verificationReportFor(nodes, edges, routeLengths));
    expect(warnings.some((w) => w.ruleId === 'VDR-001-voltage-drop-edge')).toBe(true);

    const { result } = renderHook(() => useAutoFixReview({ warnings, active: true }));
    expect(result.current.canOpenAutoFixReview).toBe(true);
    expect(result.current.autoFixContext?.routeLengthPxByEdgeId).toBeInstanceOf(Map);
    const upgraded = (result.current.autoFixContext?.plan.edgeDiffs ?? []).filter(
      (diff) =>
        (diff.edgeId === 'e-plus' || diff.edgeId === 'e-minus') &&
        typeof diff.proposed.crossSection === 'number' &&
        diff.proposed.crossSection > 4
    );
    expect(upgraded.length).toBeGreaterThan(0);
  });
});
