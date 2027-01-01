import { describe, expect, it } from 'vitest';
import {
  CIRCUITS_PLANNER_CAPABILITIES,
  EDITABLE_PLANNER_CAPABILITIES,
  ELECTRIC_DOMAIN_CAPABILITIES,
  PLANNER_DISABLED_COPY,
  READ_ONLY_PLANNER_CAPABILITIES,
  SINGLE_LINE_PLANNER_CAPABILITIES,
  WATER_DOMAIN_CAPABILITIES,
  WATER_PLANNER_CAPABILITIES,
  getDomainCapabilities,
  resolvePlannerDisabledReasons,
  selectDomainCapabilities,
  selectPlannerCapabilities,
  selectPlannerContentCapabilities,
} from './plannerCapabilities';

describe('selectPlannerCapabilities', () => {
  it('enables all planner capabilities in electric detail mode when not read-only', () => {
    const capabilities = selectPlannerCapabilities({
      readOnlyShare: false,
      viewMode: 'electric',
      planView: 'detail',
    });
    expect(capabilities).toBe(EDITABLE_PLANNER_CAPABILITIES);
    expect(Object.isFrozen(capabilities)).toBe(true);
    expect(capabilities).toEqual({
      isReadOnly: false,
      canMutatePlan: true,
      canSwitchProject: true,
      canSaveLocally: true,
      canApplySizingHandoff: true,
      canOpenOnboarding: true,
      canResetPlan: true,
      canEditGraphElements: true,
      canEditDetailTopology: true,
      canRunAutoFix: true,
      canRunAutoLayout: true,
      canUseComponentPalette: true,
      canToggleBackboneGrouping: true,
    });
  });

  it('disables detail topology, auto-fix, auto-layout, palette, and backbone grouping in electric single-line and circuits views with explicit presets', () => {
    const expected = {
      isReadOnly: false,
      canMutatePlan: true,
      canSwitchProject: true,
      canSaveLocally: true,
      canApplySizingHandoff: true,
      canOpenOnboarding: true,
      canResetPlan: true,
      canEditGraphElements: false,
      canEditDetailTopology: false,
      canRunAutoFix: false,
      canRunAutoLayout: false,
      canUseComponentPalette: false,
      canToggleBackboneGrouping: false,
    };

    const singleLine = selectPlannerCapabilities({
      readOnlyShare: false,
      viewMode: 'electric',
      planView: 'single-line',
    });
    expect(singleLine).toBe(SINGLE_LINE_PLANNER_CAPABILITIES);
    expect(Object.isFrozen(singleLine)).toBe(true);
    expect(singleLine).toEqual(expected);

    const circuits = selectPlannerCapabilities({
      readOnlyShare: false,
      viewMode: 'electric',
      planView: 'circuits',
    });
    expect(circuits).toBe(CIRCUITS_PLANNER_CAPABILITIES);
    expect(Object.isFrozen(circuits)).toBe(true);
    expect(circuits).toEqual(expected);
  });

  it('keeps water mode editable regardless of electric planView while disabling electrical auto-fix and backbone grouping', () => {
    for (const planView of ['detail', 'single-line', 'circuits'] as const) {
      const capabilities = selectPlannerCapabilities({
        readOnlyShare: false,
        viewMode: 'water',
        planView,
      });
      expect(capabilities).toBe(WATER_PLANNER_CAPABILITIES);
      expect(Object.isFrozen(capabilities)).toBe(true);
      expect(capabilities).toEqual({
        isReadOnly: false,
        canMutatePlan: true,
        canSwitchProject: true,
        canSaveLocally: true,
        canApplySizingHandoff: true,
        canOpenOnboarding: true,
        canResetPlan: true,
        canEditGraphElements: true,
        canEditDetailTopology: true,
        canRunAutoFix: false,
        canRunAutoLayout: true,
        canUseComponentPalette: true,
        canToggleBackboneGrouping: false,
      });
    }
  });

  it('disables all mutating, project, save, handoff, onboarding, reset, and detail capabilities in read-only share mode across all viewMode and planView combinations', () => {
    for (const viewMode of ['electric', 'water'] as const) {
      for (const planView of ['detail', 'single-line', 'circuits'] as const) {
        const capabilities = selectPlannerCapabilities({
          readOnlyShare: true,
          viewMode,
          planView,
        });
        expect(capabilities).toBe(READ_ONLY_PLANNER_CAPABILITIES);
        expect(Object.isFrozen(capabilities)).toBe(true);
        expect(capabilities).toEqual({
          isReadOnly: true,
          canMutatePlan: false,
          canSwitchProject: false,
          canSaveLocally: false,
          canApplySizingHandoff: false,
          canOpenOnboarding: false,
          canResetPlan: false,
          canEditGraphElements: false,
          canEditDetailTopology: false,
          canRunAutoFix: false,
          canRunAutoLayout: false,
          canUseComponentPalette: false,
          canToggleBackboneGrouping: false,
        });
      }
    }
  });

  it('defaults safely to editable capabilities for partial or nullish states', () => {
    expect(selectPlannerCapabilities({ readOnlyShare: false })).toBe(EDITABLE_PLANNER_CAPABILITIES);
    expect(selectPlannerCapabilities({})).toBe(EDITABLE_PLANNER_CAPABILITIES);
    expect(selectPlannerCapabilities(undefined)).toBe(EDITABLE_PLANNER_CAPABILITIES);
    expect(selectPlannerCapabilities(null)).toBe(EDITABLE_PLANNER_CAPABILITIES);
  });
});

describe('selectDomainCapabilities / getDomainCapabilities', () => {
  it('enables electric domain capabilities in electric mode and defaults safely for partial/nullish states', () => {
    expect(getDomainCapabilities('electric')).toBe(ELECTRIC_DOMAIN_CAPABILITIES);
    expect(selectDomainCapabilities({ viewMode: 'electric' })).toBe(ELECTRIC_DOMAIN_CAPABILITIES);
    expect(selectDomainCapabilities({})).toBe(ELECTRIC_DOMAIN_CAPABILITIES);
    expect(selectDomainCapabilities(undefined)).toBe(ELECTRIC_DOMAIN_CAPABILITIES);
    expect(selectDomainCapabilities(null)).toBe(ELECTRIC_DOMAIN_CAPABILITIES);
    expect(ELECTRIC_DOMAIN_CAPABILITIES).toEqual({
      viewMode: 'electric',
      canLoadTemplates: true,
      canAutoWire: true,
      canOptimizeRouting: true,
      hasStructureOptions: true,
      hasSeasonSelection: true,
      hasCardDetailLevel: true,
      hasKabelplan: true,
      hasElectricDisplayControls: true,
      hasElectricalVerification: true,
    });
  });

  it('disables all electric-only domain capabilities in water mode', () => {
    expect(getDomainCapabilities('water')).toBe(WATER_DOMAIN_CAPABILITIES);
    expect(selectDomainCapabilities({ viewMode: 'water' })).toBe(WATER_DOMAIN_CAPABILITIES);
    expect(WATER_DOMAIN_CAPABILITIES).toEqual({
      viewMode: 'water',
      canLoadTemplates: false,
      canAutoWire: false,
      canOptimizeRouting: false,
      hasStructureOptions: false,
      hasSeasonSelection: false,
      hasCardDetailLevel: false,
      hasKabelplan: false,
      hasElectricDisplayControls: false,
      hasElectricalVerification: false,
    });
  });
});

describe('selectPlannerContentCapabilities', () => {
  it('disables export, auto-wire, layout, and routing optimization on an empty electric plan', () => {
    const caps = selectPlannerContentCapabilities({
      readOnlyShare: false,
      viewMode: 'electric',
      nodes: [],
      edges: [],
      waterNodes: [],
    });
    expect(caps).toEqual({
      hasActiveNodes: false,
      hasRoutableEdges: false,
      canExportPlan: false,
      canAutoWirePlan: false,
      canLayoutPlan: false,
      canOptimizeRoutingPlan: false,
    });
  });

  it('disables all content-gated actions on an empty water plan even if electric nodes/edges exist', () => {
    const caps = selectPlannerContentCapabilities({
      readOnlyShare: false,
      viewMode: 'water',
      nodes: [{ id: 'b1' }],
      edges: [{ id: 'e1' }],
      waterNodes: [],
    });
    expect(caps).toEqual({
      hasActiveNodes: false,
      hasRoutableEdges: false,
      canExportPlan: false,
      canAutoWirePlan: false,
      canLayoutPlan: false,
      canOptimizeRoutingPlan: false,
    });
  });

  it('enables export, auto-wire, and layout with electric components but keeps routing optimization disabled at 0 edges', () => {
    const caps = selectPlannerContentCapabilities({
      readOnlyShare: false,
      viewMode: 'electric',
      nodes: [{ id: 'b1' }],
      edges: [],
      waterNodes: [],
    });
    expect(caps).toEqual({
      hasActiveNodes: true,
      hasRoutableEdges: false,
      canExportPlan: true,
      canAutoWirePlan: true,
      canLayoutPlan: true,
      canOptimizeRoutingPlan: false,
    });
  });

  it('enables routing optimization when editable electric plan has at least one edge', () => {
    const caps = selectPlannerContentCapabilities({
      readOnlyShare: false,
      viewMode: 'electric',
      nodes: [{ id: 'b1' }, { id: 'c1' }],
      edges: [{ id: 'e1' }],
      waterNodes: [],
    });
    expect(caps).toEqual({
      hasActiveNodes: true,
      hasRoutableEdges: true,
      canExportPlan: true,
      canAutoWirePlan: true,
      canLayoutPlan: true,
      canOptimizeRoutingPlan: true,
    });
  });

  it('allows export and layout on a non-empty water plan while keeping electric-only actions disabled', () => {
    const caps = selectPlannerContentCapabilities({
      readOnlyShare: false,
      viewMode: 'water',
      nodes: [],
      edges: [],
      waterNodes: [{ id: 'tank-1' }],
    });
    expect(caps).toEqual({
      hasActiveNodes: true,
      hasRoutableEdges: false,
      canExportPlan: true,
      canAutoWirePlan: false,
      canLayoutPlan: true,
      canOptimizeRoutingPlan: false,
    });
  });

  it('allows export in read-only share mode on a non-empty plan while disabling mutating actions', () => {
    const caps = selectPlannerContentCapabilities({
      readOnlyShare: true,
      viewMode: 'electric',
      nodes: [{ id: 'b1' }],
      edges: [{ id: 'e1' }],
      waterNodes: [],
    });
    expect(caps).toEqual({
      hasActiveNodes: true,
      hasRoutableEdges: true,
      canExportPlan: true,
      canAutoWirePlan: false,
      canLayoutPlan: false,
      canOptimizeRoutingPlan: false,
    });
  });

  it('allows export in electric single-line view on a non-empty plan while disabling auto-wire, layout, and routing optimization', () => {
    const caps = selectPlannerContentCapabilities({
      readOnlyShare: false,
      viewMode: 'electric',
      planView: 'single-line',
      nodes: [{ id: 'b1' }, { id: 'c1' }],
      edges: [{ id: 'e1' }],
      waterNodes: [],
    });
    expect(caps).toEqual({
      hasActiveNodes: true,
      hasRoutableEdges: true,
      canExportPlan: true,
      canAutoWirePlan: false,
      canLayoutPlan: false,
      canOptimizeRoutingPlan: false,
    });
  });

  it('returns referentially stable frozen objects and defaults safely for partial/nullish states', () => {
    const a = selectPlannerContentCapabilities(undefined);
    const b = selectPlannerContentCapabilities(null);
    const c = selectPlannerContentCapabilities({});
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(Object.isFrozen(a)).toBe(true);
    expect(a.canExportPlan).toBe(false);
  });
});

describe('resolvePlannerDisabledReasons', () => {
  it('returns undefined for all gated controls in an editable populated electric detail plan with selection', () => {
    const reasons = resolvePlannerDisabledReasons({
      readOnlyShare: false,
      viewMode: 'electric',
      planView: 'detail',
      hasActiveNodes: true,
      hasRoutableEdges: true,
      busy: null,
      canUndo: true,
      canRedo: true,
      hasSelectedNodes: true,
      hasSelection: true,
      canPaste: true,
      selectedArrangeableCount: 3,
    });

    expect(Object.values(reasons).every((value) => value === undefined)).toBe(true);
  });

  it('enforces Tier 1 precedence: readOnlyShare overrides water, circuits, empty plan, busy, and selection blockers for mutating controls', () => {
    const reasons = resolvePlannerDisabledReasons({
      readOnlyShare: true,
      viewMode: 'water',
      planView: 'circuits',
      hasActiveNodes: false,
      hasRoutableEdges: false,
      busy: 'wire',
      canUndo: false,
      canRedo: false,
      hasSelectedNodes: false,
      hasSelection: false,
      canPaste: false,
      selectedArrangeableCount: 0,
    });

    expect(reasons.projects).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(reasons.mutatePlan).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(reasons.templates).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(reasons.autoWire).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(reasons.autoWireHint).toBe(PLANNER_DISABLED_COPY.readOnlyHint);
    expect(reasons.layout).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(reasons.layoutHint).toBe(PLANNER_DISABLED_COPY.readOnlyHint);
    expect(reasons.optimizeRouting).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(reasons.optimizeRoutingHint).toBe(PLANNER_DISABLED_COPY.readOnlyHint);
    expect(reasons.undo).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(reasons.redo).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(reasons.copyOrDuplicate).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(reasons.graphEditHint).toBe(PLANNER_DISABLED_COPY.readOnlyHint);
    expect(reasons.paste).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(reasons.deleteSelection).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(reasons.align).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(reasons.distribute).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(reasons.componentPalette).toBe(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(reasons.backboneGrouping).toBe(PLANNER_DISABLED_COPY.readOnlyReason);

    // Non-mutating domain/content blockers still apply in read-only mode
    expect(reasons.kabelplan).toBe(PLANNER_DISABLED_COPY.waterElectricOnlyReason);
    expect(reasons.exportPlan).toBe(PLANNER_DISABLED_COPY.emptyPlanReason);
  });

  it('enforces Tier 2 precedence: water domain overrides view and empty-plan blockers for electric-only features', () => {
    const reasons = resolvePlannerDisabledReasons({
      readOnlyShare: false,
      viewMode: 'water',
      planView: 'circuits',
      hasActiveNodes: false,
      hasRoutableEdges: false,
      busy: 'wire',
    });

    expect(reasons.templates).toBe(PLANNER_DISABLED_COPY.waterTemplatesReason);
    expect(reasons.autoWire).toBe(PLANNER_DISABLED_COPY.waterAutoWireReason);
    expect(reasons.autoWireHint).toBe(PLANNER_DISABLED_COPY.waterElectricOnlyHint);
    expect(reasons.optimizeRouting).toBe(PLANNER_DISABLED_COPY.waterElectricOnlyReason);
    expect(reasons.optimizeRoutingHint).toBe(PLANNER_DISABLED_COPY.waterElectricOnlyHint);
    expect(reasons.kabelplan).toBe(PLANNER_DISABLED_COPY.waterElectricOnlyReason);
    expect(reasons.backboneGrouping).toBe(PLANNER_DISABLED_COPY.waterElectricOnlyReason);

    // Water mode allows layout & export when populated, and reports empty plan when empty
    expect(reasons.layout).toBe(PLANNER_DISABLED_COPY.emptyPlanReason);
    expect(reasons.exportPlan).toBe(PLANNER_DISABLED_COPY.emptyPlanReason);
    expect(reasons.schematicViewOnly).toBeUndefined();
  });

  it('enforces Tier 3 precedence: electric single-line and circuits view restrictions override content/selection preconditions', () => {
    const singleLine = resolvePlannerDisabledReasons({
      readOnlyShare: false,
      viewMode: 'electric',
      planView: 'single-line',
      hasActiveNodes: false,
      hasRoutableEdges: false,
      selectedArrangeableCount: 1,
    });

    expect(singleLine.autoWire).toBe(PLANNER_DISABLED_COPY.detailPlanOnlyReason);
    expect(singleLine.autoWireHint).toBe(PLANNER_DISABLED_COPY.detailPlanOnlyHint);
    expect(singleLine.layout).toBe(PLANNER_DISABLED_COPY.detailPlanOnlyReason);
    expect(singleLine.optimizeRouting).toBe(PLANNER_DISABLED_COPY.detailPlanOnlyReason);
    expect(singleLine.componentPalette).toBe(PLANNER_DISABLED_COPY.detailPlanOnlyReason);
    expect(singleLine.backboneGrouping).toBe(PLANNER_DISABLED_COPY.detailPlanOnlyReason);
    expect(singleLine.copyOrDuplicate).toBe(PLANNER_DISABLED_COPY.detailPlanOnlyReason);
    expect(singleLine.exportPlan).toBe(PLANNER_DISABLED_COPY.emptyPlanReason);
    expect(singleLine.align).toBe(PLANNER_DISABLED_COPY.alignMinSelectionReason);
    expect(singleLine.distribute).toBe(PLANNER_DISABLED_COPY.distributeMinSelectionReason);
    expect(singleLine.schematicViewOnly).toBeUndefined();

    const circuits = resolvePlannerDisabledReasons({
      readOnlyShare: false,
      viewMode: 'electric',
      planView: 'circuits',
      hasActiveNodes: false,
      hasRoutableEdges: false,
      selectedArrangeableCount: 0,
    });

    expect(circuits.autoWire).toBe(PLANNER_DISABLED_COPY.detailPlanOnlyReason);
    expect(circuits.exportPlan).toBe(PLANNER_DISABLED_COPY.exportCircuitsReason);
    expect(circuits.exportPlanHint).toBe(PLANNER_DISABLED_COPY.exportCircuitsHint);
    expect(circuits.align).toBe(PLANNER_DISABLED_COPY.schematicViewOnlyReason);
    expect(circuits.distribute).toBe(PLANNER_DISABLED_COPY.schematicViewOnlyReason);
    expect(circuits.schematicViewOnly).toBe(PLANNER_DISABLED_COPY.schematicViewOnlyReason);
  });

  it('enforces Tier 4 preconditions: empty plan, missing edges, busy state, undo/redo, clipboard, and selection counts', () => {
    const emptyPlan = resolvePlannerDisabledReasons({
      readOnlyShare: false,
      viewMode: 'electric',
      planView: 'detail',
      hasActiveNodes: false,
      hasRoutableEdges: false,
      canUndo: false,
      canRedo: false,
      hasSelectedNodes: false,
      hasSelection: false,
      canPaste: false,
      selectedArrangeableCount: 1,
    });

    expect(emptyPlan.autoWire).toBe(PLANNER_DISABLED_COPY.emptyPlanReason);
    expect(emptyPlan.autoWireHint).toBe(PLANNER_DISABLED_COPY.emptyPlanHint);
    expect(emptyPlan.layout).toBe(PLANNER_DISABLED_COPY.emptyPlanReason);
    expect(emptyPlan.optimizeRouting).toBe(PLANNER_DISABLED_COPY.noEdgesReason);
    expect(emptyPlan.exportPlan).toBe(PLANNER_DISABLED_COPY.emptyPlanReason);
    expect(emptyPlan.undo).toBe(PLANNER_DISABLED_COPY.noUndoReason);
    expect(emptyPlan.redo).toBe(PLANNER_DISABLED_COPY.noRedoReason);
    expect(emptyPlan.copyOrDuplicate).toBe(PLANNER_DISABLED_COPY.noNodeSelectionReason);
    expect(emptyPlan.paste).toBe(PLANNER_DISABLED_COPY.emptyClipboardReason);
    expect(emptyPlan.deleteSelection).toBe(PLANNER_DISABLED_COPY.noSelectionReason);
    expect(emptyPlan.inspectSelection).toBe(PLANNER_DISABLED_COPY.noSelectionReason);
    expect(emptyPlan.align).toBe(PLANNER_DISABLED_COPY.alignMinSelectionReason);
    expect(emptyPlan.distribute).toBe(PLANNER_DISABLED_COPY.distributeMinSelectionReason);

    const busyExport = resolvePlannerDisabledReasons({
      readOnlyShare: false,
      viewMode: 'electric',
      planView: 'detail',
      hasActiveNodes: true,
      hasRoutableEdges: true,
      busy: 'export',
      selectedArrangeableCount: 2,
    });
    expect(busyExport.exportPlan).toBe(PLANNER_DISABLED_COPY.busyExportReason);
    expect(busyExport.autoWire).toBe(PLANNER_DISABLED_COPY.busyReason);
    expect(busyExport.autoWireHint).toBe(PLANNER_DISABLED_COPY.busyHint);
    expect(busyExport.layout).toBe(PLANNER_DISABLED_COPY.busyReason);
    expect(busyExport.layoutHint).toBe(PLANNER_DISABLED_COPY.busyHint);
    expect(busyExport.optimizeRouting).toBe(PLANNER_DISABLED_COPY.busyReason);
    expect(busyExport.optimizeRoutingHint).toBe(PLANNER_DISABLED_COPY.busyHint);
    expect(busyExport.align).toBeUndefined();
    expect(busyExport.distribute).toBe(PLANNER_DISABLED_COPY.distributeMinSelectionReason);

    for (const busy of ['export', 'wire', 'layout', 'layoutV2', 'check'] as const) {
      const busyReasons = resolvePlannerDisabledReasons({
        readOnlyShare: false,
        viewMode: 'electric',
        planView: 'detail',
        hasActiveNodes: true,
        hasRoutableEdges: true,
        busy,
      });
      expect(busyReasons.layout).toBe(PLANNER_DISABLED_COPY.busyReason);
      expect(busyReasons.layoutHint).toBe(PLANNER_DISABLED_COPY.busyHint);
      expect(busyReasons.optimizeRouting).toBe(PLANNER_DISABLED_COPY.busyReason);
      expect(busyReasons.optimizeRoutingHint).toBe(PLANNER_DISABLED_COPY.busyHint);

      // Empty plan and missing edges take priority over busy
      const emptyBusy = resolvePlannerDisabledReasons({
        readOnlyShare: false,
        viewMode: 'electric',
        planView: 'detail',
        hasActiveNodes: false,
        hasRoutableEdges: false,
        busy,
      });
      expect(emptyBusy.layout).toBe(PLANNER_DISABLED_COPY.emptyPlanReason);
      expect(emptyBusy.layoutHint).toBe(PLANNER_DISABLED_COPY.emptyPlanHint);
      expect(emptyBusy.optimizeRouting).toBe(PLANNER_DISABLED_COPY.noEdgesReason);
      expect(emptyBusy.optimizeRoutingHint).toBe(PLANNER_DISABLED_COPY.noEdgesHint);
    }
  });

  it('keeps inspectSelection independent of readOnlyShare, viewMode, and planView', () => {
    for (const readOnlyShare of [false, true]) {
      for (const viewMode of ['electric', 'water'] as const) {
        for (const planView of ['detail', 'single-line', 'circuits'] as const) {
          expect(
            resolvePlannerDisabledReasons({
              readOnlyShare,
              viewMode,
              planView,
              hasSelection: false,
            }).inspectSelection
          ).toBe(PLANNER_DISABLED_COPY.noSelectionReason);

          expect(
            resolvePlannerDisabledReasons({
              readOnlyShare,
              viewMode,
              planView,
              hasSelection: true,
            }).inspectSelection
          ).toBeUndefined();
        }
      }
    }
  });
});
