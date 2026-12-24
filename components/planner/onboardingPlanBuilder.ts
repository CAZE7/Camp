import type { PlannerFlowNode } from '../nodes/types';
import {
  buildVehicleOnboardingPlan,
  DEFAULT_CABLE_RUNS,
  estimateVehicleCableRuns,
  findVehicleTemplate,
  getVoltageOption,
  STROMQUELLEN,
  VERBRAUCHER,
  VOLTAGE_OPTIONS,
  type OnboardingConsumerId,
  type OnboardingOption,
  type OnboardingPlanSummary,
  type OnboardingSelection,
  type OnboardingSourceId,
  type SystemVoltage,
  type VehicleCableRuns,
  type VoltageOption,
} from '../../lib/onboardingPlan';

export {
  DEFAULT_CABLE_RUNS,
  estimateVehicleCableRuns,
  findVehicleTemplate,
  getVoltageOption,
  STROMQUELLEN,
  VERBRAUCHER,
  VOLTAGE_OPTIONS,
  type OnboardingConsumerId,
  type OnboardingOption,
  type OnboardingPlanSummary,
  type OnboardingSelection,
  type OnboardingSourceId,
  type SystemVoltage,
  type VehicleCableRuns,
  type VoltageOption,
};

export interface BuiltOnboardingPlan {
  nodes: PlannerFlowNode[];
  cableRuns: VehicleCableRuns;
  summary: OnboardingPlanSummary;
}

/**
 * UI-Adapter über der reinen Domänenlogik in `lib/onboardingPlan.ts` (ADR 0008).
 */
export function buildOnboardingPlan(selection: OnboardingSelection): BuiltOnboardingPlan {
  const built = buildVehicleOnboardingPlan(selection);
  return {
    nodes: built.nodes as PlannerFlowNode[],
    cableRuns: built.cableRuns,
    summary: built.summary,
  };
}
