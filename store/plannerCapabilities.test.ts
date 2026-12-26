import { describe, expect, it } from 'vitest';
import {
  EDITABLE_PLANNER_CAPABILITIES,
  ELECTRIC_DOMAIN_CAPABILITIES,
  READ_ONLY_PLANNER_CAPABILITIES,
  WATER_DOMAIN_CAPABILITIES,
  getDomainCapabilities,
  selectDomainCapabilities,
  selectPlannerCapabilities,
  selectPlannerContentCapabilities,
} from './plannerCapabilities';

describe('selectPlannerCapabilities', () => {
  it('enables all planner capabilities when not in read-only share mode', () => {
    const capabilities = selectPlannerCapabilities({ readOnlyShare: false });
    expect(capabilities).toBe(EDITABLE_PLANNER_CAPABILITIES);
    expect(capabilities).toEqual({
      isReadOnly: false,
      canMutatePlan: true,
      canSwitchProject: true,
      canSaveLocally: true,
      canApplySizingHandoff: true,
      canOpenOnboarding: true,
      canResetPlan: true,
    });
  });

  it('disables all mutating, project, save, handoff, onboarding, and reset capabilities in read-only share mode', () => {
    const capabilities = selectPlannerCapabilities({ readOnlyShare: true });
    expect(capabilities).toBe(READ_ONLY_PLANNER_CAPABILITIES);
    expect(capabilities).toEqual({
      isReadOnly: true,
      canMutatePlan: false,
      canSwitchProject: false,
      canSaveLocally: false,
      canApplySizingHandoff: false,
      canOpenOnboarding: false,
      canResetPlan: false,
    });
  });

  it('defaults safely to editable capabilities for partial or nullish states', () => {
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
