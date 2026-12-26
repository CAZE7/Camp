import { describe, expect, it } from 'vitest';
import {
  EDITABLE_PLANNER_CAPABILITIES,
  ELECTRIC_DOMAIN_CAPABILITIES,
  READ_ONLY_PLANNER_CAPABILITIES,
  WATER_DOMAIN_CAPABILITIES,
  getDomainCapabilities,
  selectDomainCapabilities,
  selectPlannerCapabilities,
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
