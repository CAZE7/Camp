import { describe, expect, it } from 'vitest';
import {
  EDITABLE_PLANNER_CAPABILITIES,
  ELECTRIC_DOMAIN_CAPABILITIES,
  READ_ONLY_PLANNER_CAPABILITIES,
  SINGLE_LINE_PLANNER_CAPABILITIES,
  WATER_DOMAIN_CAPABILITIES,
  WATER_PLANNER_CAPABILITIES,
  getDomainCapabilities,
  selectDomainCapabilities,
  selectPlannerCapabilities,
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
      canEditDetailTopology: true,
      canRunAutoLayout: true,
      canUseComponentPalette: true,
      canToggleBackboneGrouping: true,
    });
  });

  it('disables detail topology, auto-layout, palette, and backbone grouping in electric single-line and circuits views while keeping project/save/onboarding active', () => {
    for (const planView of ['single-line', 'circuits'] as const) {
      const capabilities = selectPlannerCapabilities({
        readOnlyShare: false,
        viewMode: 'electric',
        planView,
      });
      expect(capabilities).toBe(SINGLE_LINE_PLANNER_CAPABILITIES);
      expect(Object.isFrozen(capabilities)).toBe(true);
      expect(capabilities).toEqual({
        isReadOnly: false,
        canMutatePlan: true,
        canSwitchProject: true,
        canSaveLocally: true,
        canApplySizingHandoff: true,
        canOpenOnboarding: true,
        canResetPlan: true,
        canEditDetailTopology: false,
        canRunAutoLayout: false,
        canUseComponentPalette: false,
        canToggleBackboneGrouping: false,
      });
    }
  });

  it('keeps water mode editable regardless of electric planView while disabling electrical backbone grouping', () => {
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
        canEditDetailTopology: true,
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
          canEditDetailTopology: false,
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
