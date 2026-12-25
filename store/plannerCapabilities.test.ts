import { describe, expect, it } from 'vitest';
import {
  EDITABLE_PLANNER_CAPABILITIES,
  READ_ONLY_PLANNER_CAPABILITIES,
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
