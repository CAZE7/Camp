import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../lib/domain/cableEdgeData';
import type { PlannerFlowNode } from '../nodes/types';
import {
  buildEblRetrofitPlan,
  DEFAULT_EBL_RETROFIT_CONFIG,
  EBL_BOOSTER_OPTIONS,
  EBL_CAPACITY_OPTIONS,
  EBL_INVERTER_OPTIONS,
  EBL_MODELS,
  EBL_SOLAR_OPTIONS,
  evaluateEblChecklist,
  getEblModelSpec,
  type EblBoosterAmps,
  type EblCapacityAh,
  type EblChecklistItem,
  type EblChecklistStatus,
  type EblInverterWatts,
  type EblModelId,
  type EblModelSpec,
  type EblRetrofitConfig,
  type EblRetrofitSummary,
  type EblShuntMode,
  type EblSolarWp,
  type EblTrennrelaisMode,
} from '../../lib/eblRetrofit';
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
  DEFAULT_EBL_RETROFIT_CONFIG,
  EBL_BOOSTER_OPTIONS,
  EBL_CAPACITY_OPTIONS,
  EBL_INVERTER_OPTIONS,
  EBL_MODELS,
  EBL_SOLAR_OPTIONS,
  estimateVehicleCableRuns,
  evaluateEblChecklist,
  findVehicleTemplate,
  getEblModelSpec,
  getVoltageOption,
  STROMQUELLEN,
  VERBRAUCHER,
  VOLTAGE_OPTIONS,
  type EblBoosterAmps,
  type EblCapacityAh,
  type EblChecklistItem,
  type EblChecklistStatus,
  type EblInverterWatts,
  type EblModelId,
  type EblModelSpec,
  type EblRetrofitConfig,
  type EblRetrofitSummary,
  type EblShuntMode,
  type EblSolarWp,
  type EblTrennrelaisMode,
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

export interface BuiltEblOnboardingPlan {
  nodes: PlannerFlowNode[];
  edges: Edge<CableEdgeData>[];
  summary: EblRetrofitSummary;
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

/**
 * UI-Adapter über der reinen EBL-Umrüstungslogik in `lib/eblRetrofit.ts` (ADR 0008).
 */
export function buildEblOnboardingPlan(config: EblRetrofitConfig): BuiltEblOnboardingPlan {
  const built = buildEblRetrofitPlan(config);
  return {
    nodes: built.nodes as PlannerFlowNode[],
    edges: built.edges as Edge<CableEdgeData>[],
    summary: built.summary,
  };
}
