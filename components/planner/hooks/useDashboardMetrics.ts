import { useMemo, useState, useEffect } from 'react';
import { AUTARKY_NOT_CALCULATED } from '../utils/autarky';
import {
  type ConsumerNodeData,
  type SolarNodeData,
  type ChargerNodeData,
  type InverterNodeData,
} from '@/components/nodes/types';
import { formatFixedDe } from '@/components/nodes/formatNumber';
import { type Node, type Edge } from '@xyflow/react';
import { getSystemVoltage } from '../utils/voltage';
import { isAcConverterNodeType, readAcConverterChargerAmps } from '../../../lib/domain/acConverter';
import {
  converterEfficiencyFraction,
  createShoreOnlyAcContext,
  DEFAULT_CONVERTER_EFFICIENCY_FRACTION,
  isShoreOnlyConsumer230v,
  resolveConsumer230vEfficiency,
} from '../../../lib/domain/converterEfficiency';
import { VDE_SOLAR_VMP_VOLTAGE, VDE_CHARGE_DERATING_FACTOR } from '@/lib/vde-standards';
import { summarizeHouseBankCapacity } from '../../../lib/electricalGraph/houseBankCapacity';
import { solarArrayTopologyOf, solarVmpOf } from '../../../lib/solar';
import {
  DEFAULT_SOLAR_REGION_ID,
  defaultMonthForSeason,
  getMonthlySolarFactor,
  REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY,
  type SolarMonth,
  type SolarRegionId,
} from '@/lib/solarIrradiance';

import {
  calculateEnergyBalance,
  computeBatteryStats,
  defaultPresetForSeason,
  isHeaterConsumer,
  solarFactorForPreset,
  type ConsumptionComputationResult,
  type DuplicateWaterLoadNotice,
  type EnergyBalancePrecomputed,
  type EnergyBalanceResult,
  type EnergyBalanceScenario,
  type SolarYieldPresetId,
} from '@/lib/energyBalance';
import { safeText } from '@/lib/safeText';
import {
  isElectricBoilerHeatSource,
  isLikelyElectricBoilerConsumer,
  isLikelyWaterPumpConsumer,
  syncedWaterNodeDailyAh,
} from '@/lib/water';

/** Ohne eingetragenen Verbrauch gibt es keine Autonomiezeit — weder 0 noch „unendlich“. */

export type DashboardMetricsBalanceScenario = Partial<EnergyBalanceScenario>;

export interface DashboardMetricsOptions {
  electricalRevision?: number;
  includeEnergyBalance?: boolean;
}

export interface BaseDashboardMetricsResult {
  dailyConsumptionAh: number;
  syncedWaterLoadsAh: number;
  duplicateWaterLoads: readonly DuplicateWaterLoadNotice[];
  autarkyStr: string;
  chargingTimeStr: string;
  totalSolarVoltage: number;
  totalSolarAmps: number;
  hasDirectBatteryToConsumer: boolean;
  solarNodesCount: number;
  systemVoltage: number;
  hasAmbiguousTopology: boolean;
  hasMixedVoltages: boolean;
}

export interface DashboardMetricsResult extends BaseDashboardMetricsResult {
  energyBalance: EnergyBalanceResult;
}

interface ComputedBaseDashboardMetrics {
  metrics: BaseDashboardMetricsResult;
  precomputed: EnergyBalancePrecomputed;
}

interface BaseMetricsCacheEntry {
  nodeCount: number;
  edgeCount: number;
  edgesRef: readonly Edge[];
  waterNodesRef: readonly Node[];
  result: ComputedBaseDashboardMetrics;
}

const EMPTY_WATER_NODES: Node[] = [];

let cachedElectricalRevision: number | null = null;
const baseMetricsCache = new Map<string, BaseMetricsCacheEntry>();
let baseMetricsComputeCount = 0;

function resolveSolarFactor(
  season: 'summer' | 'winter',
  scenario?: {
    regionId?: SolarRegionId;
    month?: SolarMonth;
    solarPresetId?: SolarYieldPresetId;
    manualYieldKwhPerKwpDay?: number;
  }
): number {
  const manualYield = scenario?.manualYieldKwhPerKwpDay;
  if (manualYield !== undefined && Number.isFinite(manualYield) && manualYield >= 0) {
    return Math.min(1, manualYield / REFERENCE_SUMMER_YIELD_KWH_PER_KWP_DAY);
  }
  const regionId = scenario?.regionId;
  const month = scenario?.month;
  const solarPresetId = scenario?.solarPresetId;
  const usesPresetOnly = regionId === undefined && month === undefined && solarPresetId !== undefined;
  const rawSolarFactor = usesPresetOnly
    ? solarFactorForPreset(solarPresetId)
    : getMonthlySolarFactor(regionId ?? DEFAULT_SOLAR_REGION_ID, month ?? defaultMonthForSeason(season));
  return Number.isFinite(rawSolarFactor) && rawSolarFactor >= 0 ? rawSolarFactor : 1;
}

function computeBaseDashboardMetrics(
  nodes: Node[],
  edges: Edge[],
  waterNodes: Node[],
  season: 'summer' | 'winter',
  calculatedSolarWatts: number,
  solarFactor: number
): ComputedBaseDashboardMetrics {
  baseMetricsComputeCount += 1;

  const sysVoltage = getSystemVoltage(nodes);
  const categories = categorizeNodes(nodes);

  // AUDIT DOM-002-Nachpflege (Peukert): erst die Last bestimmen, dann die
  // nutzbare Kapazität peukert-gewichtet — der Faktor hängt von der
  // Dauerstromhöhe ab (Tagesdurchschnitt). Nennkapazität×DoD allein
  // überschätzte die Autarkie gerade bei stark belasteten Blei-Bänken.
  const isWinter = season === 'winter';
  const consumptionResult = calculateDailyConsumption(
    categories.consumers,
    categories.consumers230v,
    categories.inverters,
    categories.manualPumpConsumerIds,
    categories.manualBoilerConsumerIds,
    nodes,
    edges,
    waterNodes,
    isWinter,
    sysVoltage
  );
  const dailyConsumptionAh = consumptionResult.breakdown.totalAh;
  const syncedWaterLoadsAh = consumptionResult.breakdown.waterLoadsAh;

  const houseBankSummary = summarizeHouseBankCapacity(nodes, {
    averageSystemCurrentA: dailyConsumptionAh > 0 ? dailyConsumptionAh / 24 : 0,
    referenceVoltageV: sysVoltage,
  });
  const batteryStats = computeBatteryStats(nodes, dailyConsumptionAh, sysVoltage, houseBankSummary);
  const usableCapacityAh = batteryStats.usableCapacityAh;
  const nominalCapacityAh = batteryStats.nominalCapacityAh;

  const autarkyStr = calculateAutarky(usableCapacityAh, dailyConsumptionAh);

  const { totalSolarAmps, totalSolarVoltage, seasonalSolarWatts } = calculateSolarMetrics(
    categories.solarNodes,
    edges,
    solarFactor
  );

  const chargingTimeStr = calculateChargingTime(
    categories.chargers,
    totalSolarAmps,
    seasonalSolarWatts,
    calculatedSolarWatts,
    nominalCapacityAh,
    categories.solarNodes.length,
    solarFactor,
    sysVoltage
  );

  const hasDirectBatteryToConsumer = checkDirectBatteryConnection(edges, categories.nodeTypeMap);

  return {
    metrics: {
      dailyConsumptionAh,
      syncedWaterLoadsAh,
      duplicateWaterLoads: consumptionResult.duplicateWaterLoads,
      autarkyStr,
      chargingTimeStr,
      totalSolarVoltage,
      totalSolarAmps,
      hasDirectBatteryToConsumer,
      solarNodesCount: categories.solarNodes.length,
      systemVoltage: sysVoltage,
      hasAmbiguousTopology: batteryStats.hasAmbiguousTopology,
      hasMixedVoltages: batteryStats.hasMixedVoltages,
    },
    precomputed: {
      isWinter,
      consumption: consumptionResult,
      battery: {
        nominalCapacityAh: batteryStats.nominalCapacityAh,
        usableCapacityAh: batteryStats.usableCapacityAh,
        nominalEnergyWh: batteryStats.nominalEnergyWh,
        usableEnergyWh: batteryStats.usableEnergyWh,
        effectiveDod: batteryStats.effectiveDod,
        batterySummary: batteryStats.batterySummary,
        hasAmbiguousTopology: batteryStats.hasAmbiguousTopology,
        hasMixedVoltages: batteryStats.hasMixedVoltages,
      },
    },
  };
}

/**
 * Memoisierte Basis-Kennzahlen (Verbrauch, Peukert-Batteriebank, Autarkie,
 * Solar, Ladezeit), gekeyt auf `electricalRevision`, `season`,
 * `calculatedSolarWatts` und `solarPresetId`.
 */
export function getMemoizedBaseDashboardMetrics(
  nodes: Node[],
  edges: Edge[],
  waterNodes: Node[],
  season: 'summer' | 'winter',
  calculatedSolarWatts: number,
  solarPresetId: SolarYieldPresetId,
  electricalRevision?: number
): BaseDashboardMetricsResult {
  const solarFactor = resolveSolarFactor(season, { solarPresetId });
  return getMemoizedBaseDashboardMetricsInternal(
    nodes,
    edges,
    waterNodes,
    season,
    calculatedSolarWatts,
    solarFactor,
    electricalRevision
  ).metrics;
}

function getMemoizedBaseDashboardMetricsInternal(
  nodes: Node[],
  edges: Edge[],
  waterNodes: Node[],
  season: 'summer' | 'winter',
  calculatedSolarWatts: number,
  solarFactor: number,
  electricalRevision?: number
): ComputedBaseDashboardMetrics {
  if (typeof electricalRevision !== 'number') {
    return computeBaseDashboardMetrics(nodes, edges, waterNodes, season, calculatedSolarWatts, solarFactor);
  }

  if (cachedElectricalRevision !== electricalRevision) {
    baseMetricsCache.clear();
    cachedElectricalRevision = electricalRevision;
  }

  const cacheKey = `${season}|${calculatedSolarWatts}|${solarFactor}`;
  const cached = baseMetricsCache.get(cacheKey);
  if (
    cached &&
    cached.nodeCount === nodes.length &&
    cached.edgeCount === edges.length &&
    cached.edgesRef === edges &&
    cached.waterNodesRef === waterNodes
  ) {
    return cached.result;
  }

  const result = computeBaseDashboardMetrics(
    nodes,
    edges,
    waterNodes,
    season,
    calculatedSolarWatts,
    solarFactor
  );
  baseMetricsCache.set(cacheKey, {
    nodeCount: nodes.length,
    edgeCount: edges.length,
    edgesRef: edges,
    waterNodesRef: waterNodes,
    result,
  });
  return result;
}

/** Nur für Tests: Basis-Metrik-Cache zurücksetzen und Berechnungszähler lesen. */
export function resetBaseDashboardMetricsCache(): void {
  cachedElectricalRevision = null;
  baseMetricsCache.clear();
  baseMetricsComputeCount = 0;
}

export function getBaseDashboardMetricsComputeCount(): number {
  return baseMetricsComputeCount;
}

export function useDashboardMetrics(
  nodes: Node[],
  edges: Edge[],
  season: 'summer' | 'winter',
  calculatedSolarWatts: number,
  balanceScenario?: DashboardMetricsBalanceScenario,
  waterNodes?: Node[],
  options?: DashboardMetricsOptions & { includeEnergyBalance?: true }
): DashboardMetricsResult;
export function useDashboardMetrics(
  nodes: Node[],
  edges: Edge[],
  season: 'summer' | 'winter',
  calculatedSolarWatts: number,
  balanceScenario: DashboardMetricsBalanceScenario | undefined,
  waterNodes: Node[] | undefined,
  options: DashboardMetricsOptions & { includeEnergyBalance: false }
): BaseDashboardMetricsResult;
export function useDashboardMetrics(
  nodes: Node[],
  edges: Edge[],
  season: 'summer' | 'winter',
  calculatedSolarWatts: number,
  balanceScenario?: DashboardMetricsBalanceScenario,
  waterNodes: Node[] = EMPTY_WATER_NODES,
  options?: DashboardMetricsOptions
): DashboardMetricsResult | BaseDashboardMetricsResult {
  const electricalRevision = options?.electricalRevision;
  const includeEnergyBalance = options?.includeEnergyBalance !== false;

  const [debouncedNodes, setDebouncedNodes] = useState(nodes);
  const [debouncedEdges, setDebouncedEdges] = useState(edges);
  const [debouncedWaterNodes, setDebouncedWaterNodes] = useState(waterNodes);
  const [debouncedRevision, setDebouncedRevision] = useState(electricalRevision);

  useEffect(() => {
    const hasRevision = typeof electricalRevision === 'number';
    const revisionChanged = hasRevision && electricalRevision !== debouncedRevision;
    const canShortCircuitByRevision =
      hasRevision && !revisionChanged && nodes.length === debouncedNodes.length && edges === debouncedEdges;

    const nodesChanged = canShortCircuitByRevision
      ? false
      : revisionChanged
        ? nodes !== debouncedNodes
        : nodes !== debouncedNodes &&
          (nodes.length !== debouncedNodes.length ||
            nodes.some((n, i) => {
              const prev = debouncedNodes[i];
              if (!prev) return true;
              if (n === prev) return false;
              return (
                n.id !== prev.id ||
                n.type !== prev.type ||
                (n.data !== prev.data &&
                  (n.data?.watts !== prev.data?.watts ||
                    n.data?.capacity !== prev.data?.capacity ||
                    n.data?.capacityWh !== prev.data?.capacityWh ||
                    n.data?.amps !== prev.data?.amps ||
                    n.data?.hours !== prev.data?.hours ||
                    n.data?.nominalVoltage !== prev.data?.nominalVoltage ||
                    n.data?.chemistry !== prev.data?.chemistry ||
                    n.data?.role !== prev.data?.role ||
                    n.data?.bankId !== prev.data?.bankId ||
                    n.data?.bankTopology !== prev.data?.bankTopology ||
                    n.data?.bankSeries !== prev.data?.bankSeries ||
                    n.data?.bankParallel !== prev.data?.bankParallel ||
                    n.data?.label !== prev.data?.label ||
                    n.data?.peukertExponent !== prev.data?.peukertExponent ||
                    n.data?.efficiency !== prev.data?.efficiency ||
                    n.data?.acSourceId !== prev.data?.acSourceId ||
                    n.data?.interlocked !== prev.data?.interlocked ||
                    n.data?.voltage !== prev.data?.voltage ||
                    n.data?.vmp !== prev.data?.vmp ||
                    n.data?.continuousPower !== prev.data?.continuousPower ||
                    n.data?.idleWatts !== prev.data?.idleWatts ||
                    n.data?.idleW !== prev.data?.idleW ||
                    n.data?.chargerAmps !== prev.data?.chargerAmps ||
                    n.data?.shoreHours !== prev.data?.shoreHours))
              );
            }));

    const edgesChanged = canShortCircuitByRevision
      ? false
      : revisionChanged
        ? edges !== debouncedEdges
        : edges !== debouncedEdges &&
          (edges.length !== debouncedEdges.length ||
            edges.some((e, i) => {
              const prev = debouncedEdges[i];
              if (!prev) return true;
              if (e === prev) return false;
              return (
                e.id !== prev.id ||
                e.source !== prev.source ||
                e.target !== prev.target ||
                e.sourceHandle !== prev.sourceHandle ||
                e.targetHandle !== prev.targetHandle ||
                (e.data !== prev.data && JSON.stringify(e.data) !== JSON.stringify(prev.data))
              );
            }));

    const waterNodesChanged =
      waterNodes !== debouncedWaterNodes &&
      (waterNodes.length !== debouncedWaterNodes.length ||
        waterNodes.some((n, i) => {
          const prev = debouncedWaterNodes[i];
          if (!prev) return true;
          if (n === prev) return false;
          return (
            n.id !== prev.id ||
            n.type !== prev.type ||
            (n.data !== prev.data &&
              (n.data?.watts !== prev.data?.watts ||
                n.data?.dailyDutyMinutes !== prev.data?.dailyDutyMinutes ||
                n.data?.syncToEnergyBalance !== prev.data?.syncToEnergyBalance ||
                n.data?.boilerHeatSource !== prev.data?.boilerHeatSource ||
                n.data?.label !== prev.data?.label))
          );
        }));

    if (nodesChanged || edgesChanged || waterNodesChanged || revisionChanged) {
      const handler = setTimeout(() => {
        if (nodesChanged) setDebouncedNodes(nodes);
        if (edgesChanged) setDebouncedEdges(edges);
        if (waterNodesChanged) setDebouncedWaterNodes(waterNodes);
        if (revisionChanged) setDebouncedRevision(electricalRevision);
      }, 300);
      return () => clearTimeout(handler);
    }
  }, [
    nodes,
    edges,
    waterNodes,
    electricalRevision,
    debouncedNodes,
    debouncedEdges,
    debouncedWaterNodes,
    debouncedRevision,
  ]);

  const solarPresetId = balanceScenario?.solarPresetId;
  const regionId = balanceScenario?.regionId;
  const month = balanceScenario?.month;
  const manualYieldKwhPerKwpDay = balanceScenario?.manualYieldKwhPerKwpDay;
  const drivingHoursOverride = balanceScenario?.drivingHoursOverride;
  const shoreChargingEnabled = balanceScenario?.shoreChargingEnabled;
  const shoreHoursOverride = balanceScenario?.shoreHoursOverride;

  const effectiveRegionId = regionId ?? DEFAULT_SOLAR_REGION_ID;
  const effectiveMonth = month ?? defaultMonthForSeason(season);
  const usesPresetOnly = regionId === undefined && month === undefined && solarPresetId !== undefined;
  const solarFactor = resolveSolarFactor(season, {
    regionId,
    month,
    solarPresetId,
    manualYieldKwhPerKwpDay,
  });

  const baseResult = useMemo(
    () =>
      getMemoizedBaseDashboardMetricsInternal(
        debouncedNodes,
        debouncedEdges,
        debouncedWaterNodes,
        season,
        calculatedSolarWatts,
        solarFactor,
        debouncedRevision
      ),
    [
      debouncedNodes,
      debouncedEdges,
      debouncedWaterNodes,
      season,
      calculatedSolarWatts,
      solarFactor,
      debouncedRevision,
    ]
  );

  return useMemo(() => {
    if (!includeEnergyBalance) {
      return baseResult.metrics;
    }

    const energyBalance: EnergyBalanceResult = calculateEnergyBalance({
      nodes: debouncedNodes,
      edges: debouncedEdges,
      waterNodes: debouncedWaterNodes,
      systemVoltage: baseResult.metrics.systemVoltage,
      calculatedSolarWatts,
      scenario: usesPresetOnly
        ? {
            solarPresetId,
            manualYieldKwhPerKwpDay,
            drivingHoursOverride,
            shoreChargingEnabled,
            shoreHoursOverride,
          }
        : {
            regionId: effectiveRegionId,
            month: effectiveMonth,
            solarPresetId: solarPresetId ?? defaultPresetForSeason(season),
            manualYieldKwhPerKwpDay,
            drivingHoursOverride,
            shoreChargingEnabled,
            shoreHoursOverride,
          },
      precomputed: baseResult.precomputed,
    });

    return {
      ...baseResult.metrics,
      duplicateWaterLoads: energyBalance.duplicateWaterLoads,
      energyBalance,
    };
  }, [
    includeEnergyBalance,
    baseResult,
    debouncedNodes,
    debouncedEdges,
    debouncedWaterNodes,
    season,
    calculatedSolarWatts,
    usesPresetOnly,
    effectiveRegionId,
    effectiveMonth,
    solarPresetId,
    manualYieldKwhPerKwpDay,
    drivingHoursOverride,
    shoreChargingEnabled,
    shoreHoursOverride,
  ]);
}

// --- Helper Functions ---

function readNonNegativeNumber(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function readOptionalHours(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return undefined;
  return Math.min(24, num);
}

function categorizeNodes(nodes: Node[]) {
  const result = {
    nodeTypeMap: {} as Record<string, string | undefined>,
    consumers: [] as Node[],
    consumers230v: [] as Node[],
    inverters: [] as Node[],
    solarNodes: [] as Node[],
    chargers: [] as Node[],
    manualPumpConsumerIds: [] as string[],
    manualBoilerConsumerIds: [] as string[],
  };

  for (const n of nodes) {
    result.nodeTypeMap[n.id] = n.type;
    if (isLikelyWaterPumpConsumer(n)) {
      result.manualPumpConsumerIds.push(n.id);
    }
    if (isLikelyElectricBoilerConsumer(n)) {
      result.manualBoilerConsumerIds.push(n.id);
    }
    switch (n.type) {
      case 'consumer':
        result.consumers.push(n);
        break;
      case 'consumer230v':
        result.consumers230v.push(n);
        break;
      case 'inverter':
      case 'powerstation':
        result.inverters.push(n);
        if (readAcConverterChargerAmps(n.data as Record<string, unknown> | undefined) > 0) {
          result.chargers.push(n);
        }
        break;
      case 'solar':
      case 'roofSolar':
        result.solarNodes.push(n);
        break;
      case 'charger':
      case 'mpptController':
      case 'dcdcCharger':
      case 'acBatteryCharger':
        result.chargers.push(n);
        break;
    }
  }

  return result;
}

function calculateDailyConsumption(
  consumers: Node[],
  consumers230v: Node[],
  inverters: Node[],
  manualPumpConsumerIds: readonly string[],
  manualBoilerConsumerIds: readonly string[],
  allNodes: Node[],
  edges: Edge[],
  waterNodes: readonly Node[],
  isWinter: boolean,
  sysVoltage: number
): ConsumptionComputationResult {
  let dcConsumersAh = 0;
  let winterHeaterFactorApplied = false;

  for (const n of consumers) {
    const w = readNonNegativeNumber((n.data as ConsumerNodeData | undefined)?.watts);
    const h = readNonNegativeNumber((n.data as ConsumerNodeData | undefined)?.hours);
    let consumption = (w / sysVoltage) * h;

    // Seasonal adjustment only for heaters
    if (isWinter && consumption > 0 && isHeaterConsumer(n)) {
      consumption *= 2;
      winterHeaterFactorApplied = true;
    }

    dcConsumersAh += consumption;
  }

  let maxAcHours = 0;
  let rawAcConsumersWh = 0;
  let acConsumersAh = 0;
  let shoreAcConsumersWh = 0;
  const shoreAcContext = createShoreOnlyAcContext(allNodes, edges);
  for (const n of consumers230v) {
    const w = readNonNegativeNumber((n.data as ConsumerNodeData | undefined)?.watts);
    const h = readNonNegativeNumber((n.data as ConsumerNodeData | undefined)?.hours);
    if (isShoreOnlyConsumer230v(n.id, allNodes, edges, shoreAcContext)) {
      shoreAcConsumersWh += w * h;
      continue;
    }
    if (w > 0 && h > maxAcHours) {
      maxAcHours = h;
    }
    const inverterEff = resolveConsumer230vEfficiency(n, allNodes, edges).fraction;
    rawAcConsumersWh += w * h;
    acConsumersAh += ((w / sysVoltage) * h) / inverterEff;
  }

  // M3: Eigenverbrauch / Leerlaufaufnahme aktiver Wechselrichter einbeziehen.
  let inverterIdleAh = 0;
  if (inverters.length > 0) {
    for (const inv of inverters) {
      const data = inv.data as (InverterNodeData & { idleW?: number }) | undefined;
      const idleWatts = readNonNegativeNumber(data?.idleWatts ?? data?.idleW);
      if (idleWatts <= 0) continue;
      const explicitHours = readOptionalHours(data?.hours);
      const activeHours =
        explicitHours !== undefined ? explicitHours : maxAcHours > 0 ? Math.min(24, maxAcHours) : 24;
      inverterIdleAh += (idleWatts * activeHours) / sysVoltage;
    }
  }

  let effectiveInverterEfficiency = DEFAULT_CONVERTER_EFFICIENCY_FRACTION.inverter;
  const acConsumersWh = acConsumersAh * sysVoltage;
  if (rawAcConsumersWh > 0 && acConsumersWh > 0) {
    effectiveInverterEfficiency = rawAcConsumersWh / acConsumersWh;
  } else if (inverters.length > 0) {
    let weightedSum = 0;
    let totalPower = 0;
    let fallbackSum = 0;
    for (const inv of inverters) {
      const data = inv.data as Record<string, unknown> | undefined;
      const eff = converterEfficiencyFraction('inverter', data?.efficiency);
      const power = readNonNegativeNumber(data?.continuousPower ?? data?.watts);
      fallbackSum += eff;
      if (power > 0) {
        weightedSum += power * eff;
        totalPower += power;
      }
    }
    effectiveInverterEfficiency = totalPower > 0 ? weightedSum / totalPower : fallbackSum / inverters.length;
  }

  let waterLoadsAh = 0;
  const duplicateWaterLoads: DuplicateWaterLoadNotice[] = [];
  for (const wNode of waterNodes) {
    const wData = wNode.data as Record<string, unknown> | undefined;
    if (wData?.syncToEnergyBalance !== true) continue;
    const ah = syncedWaterNodeDailyAh(wNode, sysVoltage);
    if (ah > 0) {
      waterLoadsAh += ah;
    }
    const label = safeText(wData.label) || (wNode.type === 'boiler' ? 'Boiler' : 'Wasserpumpe');
    if (wNode.type === 'pump' && manualPumpConsumerIds.length > 0) {
      duplicateWaterLoads.push({
        waterNodeId: wNode.id,
        waterNodeType: 'pump',
        waterNodeLabel: label,
        matchingElectricNodeIds: [...manualPumpConsumerIds],
      });
    } else if (
      wNode.type === 'boiler' &&
      isElectricBoilerHeatSource(wData.boilerHeatSource) &&
      manualBoilerConsumerIds.length > 0
    ) {
      duplicateWaterLoads.push({
        waterNodeId: wNode.id,
        waterNodeType: 'boiler',
        waterNodeLabel: label,
        matchingElectricNodeIds: [...manualBoilerConsumerIds],
      });
    }
  }

  const totalAh = dcConsumersAh + acConsumersAh + inverterIdleAh + waterLoadsAh;

  return {
    breakdown: {
      dcConsumersAh,
      dcConsumersWh: dcConsumersAh * sysVoltage,
      acConsumersAh,
      acConsumersWh,
      shoreAcConsumersWh,
      inverterIdleAh,
      inverterIdleWh: inverterIdleAh * sysVoltage,
      waterLoadsAh,
      waterLoadsWh: waterLoadsAh * sysVoltage,
      totalAh,
      totalWh: totalAh * sysVoltage,
    },
    winterHeaterFactorApplied,
    effectiveInverterEfficiency,
    duplicateWaterLoads,
  };
}

function calculateAutarky(usableCapacityAh: number, dailyConsumptionAh: number): string {
  // QA B-02: Eine Vorlage ohne Verbrauchsangaben zeigte „Unendlich“. Das ist
  // falsch — die Autonomie ist ohne Verbrauch nicht bestimmt.
  if (!(dailyConsumptionAh > 0)) return AUTARKY_NOT_CALCULATED;
  if (usableCapacityAh <= 0) return '0 Tage / 0 Stunden';
  const autarkyHours = usableCapacityAh / (dailyConsumptionAh / 24);
  return `${Math.floor(autarkyHours / 24)} Tage / ${Math.floor(autarkyHours % 24)} Stunden`;
}

function calculateSolarMetrics(solarNodes: Node[], edges: Edge[], solarFactor: number) {
  let totalSolarAmps = 0;
  let totalSolarVoltage = 0;
  let rawSolarWatts = 0;

  if (solarNodes.length > 0) {
    const topology = solarArrayTopologyOf(solarNodes, edges);
    let maxStringV = 0;

    for (const string of topology.strings) {
      let stringV = 0;
      let stringMinA = Infinity;
      for (const s of string.panels) {
        const sData = s.data as SolarNodeData | undefined;
        const w = Math.max(0, Number(sData?.watts) || 0);
        const hasVoltageOrPower =
          Math.max(0, Number(sData?.vmp) || 0) > 0 || Math.max(0, Number(sData?.voltage) || 0) > 0 || w > 0;
        const v = hasVoltageOrPower ? Number(solarVmpOf(s)) : 0;
        const explicitAmps = Math.max(0, Number(sData?.amps) || 0);
        const a = explicitAmps > 0 ? explicitAmps : w > 0 && v > 0 ? w / v : 0;

        rawSolarWatts += w > 0 ? w : v * a;
        stringV += v;
        if (a < stringMinA) stringMinA = a;
      }
      if (stringV > maxStringV) maxStringV = stringV;
      totalSolarAmps += stringMinA === Infinity ? 0 : stringMinA;
    }

    totalSolarVoltage = maxStringV;
  }

  // Saison-/Preset-Faktor konsistent zum aktiven Preset in lib/energyBalance.ts
  totalSolarAmps *= solarFactor;

  return {
    totalSolarAmps,
    totalSolarVoltage,
    seasonalSolarWatts: rawSolarWatts * solarFactor,
  };
}

function calculateChargingTime(
  chargers: Node[],
  totalSolarAmps: number,
  seasonalSolarWatts: number,
  calculatedSolarWatts: number,
  nominalCapacityAh: number,
  solarNodesCount: number,
  solarFactor: number,
  sysVoltage: number
): string {
  const mpptControllers = chargers.filter((c) => c.type === 'mpptController');
  const otherChargers = chargers.filter((c) => c.type !== 'mpptController');

  let totalChargerAmps = 0;
  for (const ch of otherChargers) {
    // `amps` (bzw. `chargerAmps` bei Wechselrichter-Ladegerät-Kombis) ist der
    // AUSGANGS-Nennstrom des Ladegeräts. Der Wirkungsgrad gehört auf die
    // Eingangsseite; ihn hier abzuziehen verkürzte die angezeigte Ladezeit
    // künstlich (Regression).
    const rawAmps = isAcConverterNodeType(ch.type)
      ? readAcConverterChargerAmps(ch.data as Record<string, unknown> | undefined)
      : Math.max(0, Number((ch.data as ChargerNodeData | undefined)?.amps) || 0);
    totalChargerAmps += rawAmps;
  }

  const fallbackPvWatts = calculatedSolarWatts > 0 ? calculatedSolarWatts * solarFactor : 0;
  const availablePvWatts = solarNodesCount > 0 ? seasonalSolarWatts : fallbackPvWatts;

  // K2: MPPT-Laderegler und PV-Module bilden EINEN gemeinsamen Ladepfad.
  // Vorher wurden Regler-Nennstrom (z. B. 20 A) UND Modulstrom (z. B. 10 A)
  // addiert (= 30 A aus 200 W!). Korrekt ist min(MPPT-Ausgangsgrenze, PV-Leistung / Systemspannung).
  if (mpptControllers.length > 0) {
    let mpptMaxAmps = 0;
    let weightedEffNumerator = 0;
    let rawMpptSum = 0;
    for (const mppt of mpptControllers) {
      const mData = mppt.data as ChargerNodeData;
      const rawAmps = Math.max(0, Number(mData?.amps) || 0);
      const eff = converterEfficiencyFraction('mpptController', mData?.efficiency);
      // Ausgangsgrenze = Nennstrom des Reglers; der Wirkungsgrad steckt
      // bereits in der PV→Batterie-Umrechnung (pvBatteryAmps).
      mpptMaxAmps += rawAmps;
      weightedEffNumerator += rawAmps * eff;
      rawMpptSum += rawAmps;
    }
    if (solarNodesCount > 0 || calculatedSolarWatts > 0) {
      const avgEff =
        rawMpptSum > 0
          ? weightedEffNumerator / rawMpptSum
          : DEFAULT_CONVERTER_EFFICIENCY_FRACTION.mpptController;
      const pvBatteryAmps =
        availablePvWatts > 0 && sysVoltage > 0 ? (availablePvWatts * avgEff) / sysVoltage : totalSolarAmps;
      totalChargerAmps += Math.min(mpptMaxAmps, pvBatteryAmps);
    }
  } else if (solarNodesCount > 0) {
    totalChargerAmps += totalSolarAmps;
  } else if (calculatedSolarWatts > 0) {
    // Solar-Arbeitsspannung zentral aus VDE_SOLAR_VMP_VOLTAGE (18V typ. 12V-Modul)
    totalChargerAmps += fallbackPvWatts / VDE_SOLAR_VMP_VOLTAGE;
  }

  let chargingTimeStr = 'Kein Ladegerät';
  if (totalChargerAmps > 0 && nominalCapacityAh > 0) {
    // Ladeverlustfaktor zentral aus VDE_CHARGE_DERATING_FACTOR (1.15 = +15% CC/CV).
    // „0–100 %" lädt die NENNkapazität. Die nutzbare (DoD-reduzierte)
    // Kapazität gilt für die Autarkie, nicht für den Ladehub.
    const chargingTime = (nominalCapacityAh / totalChargerAmps) * VDE_CHARGE_DERATING_FACTOR;
    chargingTimeStr = `${formatFixedDe(chargingTime, 1)} Stunden`;
  } else if (chargers.length > 0 || solarNodesCount > 0 || calculatedSolarWatts > 0) {
    chargingTimeStr = '0 Ladeleistung';
  }
  return chargingTimeStr;
}

function checkDirectBatteryConnection(
  edges: Edge[],
  nodeTypeMap: Record<string, string | undefined>
): boolean {
  for (const e of edges) {
    const sType = nodeTypeMap[e.source];
    const tType = nodeTypeMap[e.target];
    if (
      (sType === 'battery' && (tType === 'consumer' || tType === 'consumer230v' || tType === 'inverter')) ||
      (tType === 'battery' && (sType === 'consumer' || sType === 'consumer230v' || sType === 'inverter'))
    ) {
      return true;
    }
  }
  return false;
}
