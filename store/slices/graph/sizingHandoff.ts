import type { Node } from '@xyflow/react';
import { nodesWithUniqueDesignators } from '../../../components/nodes/designatorModel';
import { collidingNodeIds, findNearestFreePosition } from '../../../components/planner/utils/collision';
import { MAX_STANDARD_CROSS_SECTION_MM2 } from '../../../lib/cableSizing';
import { DEFAULT_CONVERTER_EFFICIENCY_PERCENT } from '../../../lib/domain/converterEfficiency';
import { newEntityId } from '../../../lib/id';
import { createPlannerError } from '../../../lib/planner/plannerError';
import {
  effectiveSolarHandoff,
  findUndersizedMpptControllers,
  isHeaterConsumerNode,
} from '../../../lib/sizingHandoff';
import {
  batteryHandoffCapacityWh,
  listEligibleDcCableEdges,
  resolveEdgeFuseUpdate,
  resolveSizingHandoffForSchematic,
  resolveSolarHandoffTarget,
} from '../../../lib/sizingHandoffPlanner';
import { isSolarMonth, isSolarRegionId } from '../../../lib/solarIrradiance';
import { getSystemVoltage } from '../../../lib/vde-standards';
import { vehicleTemplates } from '../../../lib/vehicleTemplates';
import { withHistoryIfChanged } from '../graphInternals';
import type { GraphSlice } from '../graphSlice';
import type { PlannerSlice, PlannerState } from '../types';
import { withElectricalRevisionIfChanged } from './shared';

export type SizingHandoffSlice = Pick<GraphSlice, 'applySizingHandoff'>;

export const createSizingHandoffSlice: PlannerSlice<SizingHandoffSlice> = (set, get) => ({
  applySizingHandoff: (handoff, fallbackCalculatedSolarWatts = 0, options) => {
    if (get().readOnlyShare) {
      return {
        appliedCount: 0,
        updatedNodeIds: [],
        createdNodeIds: [],
        updatedEdgeIds: [],
        undersizedMppt: [],
        voltageConflict: false,
        appliedVoltagePolicy: null,
        preservedVehicleId: null,
        cableSkippedExceedsStandardRange: false,
        adjustedFuseEdges: [],
      };
    }
    const currentNodes = get().nodes;
    const currentEdges = get().edges;
    const schematicVoltageV = currentNodes.length > 0 ? Number(getSystemVoltage(currentNodes)) : null;
    const resolved = resolveSizingHandoffForSchematic(handoff, schematicVoltageV, options?.voltagePolicy);
    const {
      voltageCompatibility: voltageCheck,
      appliedVoltagePolicy,
      shouldConvertVoltage,
      keptSchematicVoltageV: keptSchematicVoltage,
    } = resolved;

    let nextNodes = [...currentNodes];
    let nextEdges = currentEdges;
    const updatedNodeIds: string[] = [];
    const createdNodeIds: string[] = [];
    const updatedEdgeIds: string[] = [];
    let cableSkippedExceedsStandardRange = false;
    const adjustedFuseEdges: Array<{
      edgeId: string;
      previousFuseSize: number | null;
      nextFuseSize: number;
      clamped: boolean;
    }> = [];

    const buildElectricNode = (
      type: string,
      label: string,
      desiredPosition: { x: number; y: number },
      extraData: Record<string, unknown>
    ): Node => {
      const candidate = { id: 'new-component', type, data: {}, position: desiredPosition } as Node;
      const freePosition =
        collidingNodeIds(candidate, nextNodes as Node[]).length === 0
          ? desiredPosition
          : findNearestFreePosition(candidate, nextNodes as Node[]);
      const newNode: Node = {
        id: `${type}-${newEntityId()}`,
        type,
        position: freePosition,
        data: { label, ...extraData },
      };
      return newNode;
    };

    const preferPowerstationTarget = options?.powerstationTarget !== 'discrete';
    const existingPowerstation = nextNodes.find((n) => n.type === 'powerstation');
    const recordUpdatedNode = (nodeId: string) => {
      if (!updatedNodeIds.includes(nodeId)) {
        updatedNodeIds.push(nodeId);
      }
    };

    if (resolved.battery) {
      const { effectiveNominalAh, chemistry, nextNodeVoltageV, newNodeVoltageV } = resolved.battery;
      const existingBattery = nextNodes.find((n) => n.type === 'battery' && n.data?.role !== 'starter');
      if (existingBattery) {
        nextNodes = nextNodes.map((n) =>
          n.id === existingBattery.id
            ? {
                ...n,
                data: {
                  ...n.data,
                  capacity: effectiveNominalAh,
                  chemistry,
                  ...(nextNodeVoltageV !== undefined ? { nominalVoltage: nextNodeVoltageV } : {}),
                },
              }
            : n
        );
        recordUpdatedNode(existingBattery.id);
      } else if (preferPowerstationTarget && existingPowerstation) {
        const nextCapacityWh = batteryHandoffCapacityWh(resolved.battery);
        nextNodes = nextNodes.map((n) =>
          n.id === existingPowerstation.id
            ? {
                ...n,
                data: {
                  ...n.data,
                  capacityWh: nextCapacityWh,
                  chemistry,
                  ...(shouldConvertVoltage && nextNodeVoltageV !== undefined
                    ? { nominalVoltage: nextNodeVoltageV }
                    : {}),
                },
              }
            : n
        );
        recordUpdatedNode(existingPowerstation.id);
      } else {
        const created = buildElectricNode(
          'battery',
          'Aufbaubatterie',
          { x: 100, y: 200 },
          {
            capacity: effectiveNominalAh,
            chemistry,
            nominalVoltage: newNodeVoltageV,
            role: 'house',
          }
        );
        nextNodes = nextNodes.concat(created);
        createdNodeIds.push(created.id);
      }
    }

    const solarTarget = effectiveSolarHandoff(handoff, fallbackCalculatedSolarWatts);
    const preservedVehicleId =
      solarTarget?.vehicleId && vehicleTemplates.some((v) => v.id === solarTarget.vehicleId)
        ? solarTarget.vehicleId
        : null;
    if (solarTarget) {
      const solarResolution = resolveSolarHandoffTarget(nextNodes, solarTarget.watts);
      if (solarResolution.targetNode) {
        const targetId = solarResolution.targetNode.id;
        nextNodes = nextNodes.map((n) =>
          n.id === targetId
            ? {
                ...n,
                data: {
                  ...n.data,
                  ...solarResolution.dataPatch,
                },
              }
            : n
        );
        updatedNodeIds.push(targetId);
      } else {
        const created = buildElectricNode(
          'solar',
          'Solarmodul',
          { x: 100, y: 40 },
          {
            watts: solarResolution.watts,
            vmp: solarResolution.vmp,
            amps: solarResolution.amps,
          }
        );
        nextNodes = nextNodes.concat(created);
        createdNodeIds.push(created.id);
      }
    }

    if (handoff.heater) {
      const heaterLabel = `Standheizung ${handoff.heater.heaterClassKw} kW`;
      const existingHeater = nextNodes.find((n) => isHeaterConsumerNode(n));
      if (existingHeater) {
        nextNodes = nextNodes.map((n) =>
          n.id === existingHeater.id
            ? {
                ...n,
                data: {
                  ...n.data,
                  label: heaterLabel,
                  watts: handoff.heater!.electricWatts,
                },
              }
            : n
        );
        updatedNodeIds.push(existingHeater.id);
      } else {
        const created = buildElectricNode(
          'consumer',
          heaterLabel,
          { x: 420, y: 200 },
          {
            watts: handoff.heater.electricWatts,
            hours: 4,
          }
        );
        nextNodes = nextNodes.concat(created);
        createdNodeIds.push(created.id);
      }
    }

    if (handoff.inverter) {
      const { continuousWatts, peakSurgeWatts, systemVoltageV } = handoff.inverter;
      const existingInverter = nextNodes.find((n) => n.type === 'inverter');
      const existingInverterVoltage =
        typeof existingInverter?.data?.nominalVoltage === 'number' &&
        Number.isFinite(existingInverter.data.nominalVoltage) &&
        existingInverter.data.nominalVoltage > 0
          ? existingInverter.data.nominalVoltage
          : typeof existingInverter?.data?.systemVoltageV === 'number' &&
              Number.isFinite(existingInverter.data.systemVoltageV) &&
              existingInverter.data.systemVoltageV > 0
            ? existingInverter.data.systemVoltageV
            : null;
      const nextInverterVoltage =
        voltageCheck.compatible || shouldConvertVoltage
          ? systemVoltageV
          : (existingInverterVoltage ?? keptSchematicVoltage);
      if (existingInverter) {
        const currentLabel =
          typeof existingInverter.data?.label === 'string' ? existingInverter.data.label.trim() : '';
        const autoLabelMatch = currentLabel.match(/^(\d+(?:[.,]\d+)?)\s*W\s+(Inverter|Wechselrichter)$/i);
        const nextLabel = autoLabelMatch?.[2]
          ? `${Math.round(continuousWatts)}W ${autoLabelMatch[2]}`
          : existingInverter.data?.label;
        nextNodes = nextNodes.map((n) =>
          n.id === existingInverter.id
            ? {
                ...n,
                data: {
                  ...n.data,
                  ...(nextLabel !== undefined ? { label: nextLabel } : {}),
                  continuousPower: continuousWatts,
                  watts: continuousWatts,
                  surgePower: peakSurgeWatts,
                  systemVoltageV: nextInverterVoltage,
                  nominalVoltage: nextInverterVoltage,
                },
              }
            : n
        );
        recordUpdatedNode(existingInverter.id);
      } else if (preferPowerstationTarget && existingPowerstation) {
        nextNodes = nextNodes.map((n) =>
          n.id === existingPowerstation.id
            ? {
                ...n,
                data: {
                  ...n.data,
                  continuousPower: continuousWatts,
                  watts: continuousWatts,
                  surgePower: peakSurgeWatts,
                  ...(shouldConvertVoltage ? { nominalVoltage: nextInverterVoltage } : {}),
                },
              }
            : n
        );
        recordUpdatedNode(existingPowerstation.id);
      } else {
        const created = buildElectricNode(
          'inverter',
          `${Math.round(continuousWatts)}W Wechselrichter`,
          { x: 680, y: 440 },
          {
            continuousPower: continuousWatts,
            watts: continuousWatts,
            surgePower: peakSurgeWatts,
            systemVoltageV: nextInverterVoltage,
            nominalVoltage: nextInverterVoltage,
          }
        );
        nextNodes = nextNodes.concat(created);
        createdNodeIds.push(created.id);
      }
    }

    if (handoff.ladebooster) {
      const sizedAmps = Math.round(handoff.ladebooster.sizedCurrentA);
      const rawDriveHours = handoff.ladebooster.driveHours;
      const validDriveHours =
        typeof rawDriveHours === 'number' &&
        Number.isFinite(rawDriveHours) &&
        rawDriveHours >= 0 &&
        rawDriveHours <= 24
          ? rawDriveHours
          : undefined;
      const existingBooster = nextNodes.find((n) => n.type === 'dcdcCharger');
      if (existingBooster) {
        const currentLabel =
          typeof existingBooster.data?.label === 'string' ? existingBooster.data.label.trim() : '';
        const isAutoBoosterLabel = /^Ladebooster\s+\d+(?:[.,]\d+)?\s*A$/i.test(currentLabel);
        const nextLabel = isAutoBoosterLabel ? `Ladebooster ${sizedAmps} A` : existingBooster.data?.label;
        nextNodes = nextNodes.map((n) =>
          n.id === existingBooster.id
            ? {
                ...n,
                data: {
                  ...n.data,
                  ...(nextLabel !== undefined ? { label: nextLabel } : {}),
                  amps: sizedAmps,
                  ...(validDriveHours !== undefined ? { hours: validDriveHours } : {}),
                },
              }
            : n
        );
        updatedNodeIds.push(existingBooster.id);
      } else {
        const created = buildElectricNode(
          'dcdcCharger',
          `Ladebooster ${sizedAmps} A`,
          { x: 260, y: 40 },
          {
            amps: sizedAmps,
            efficiency: DEFAULT_CONVERTER_EFFICIENCY_PERCENT.dcdcCharger,
            ...(validDriveHours !== undefined ? { hours: validDriveHours } : {}),
          }
        );
        nextNodes = nextNodes.concat(created);
        createdNodeIds.push(created.id);
      }
    }

    // Ausdrücklich bestätigte Spannungsumstellung: übrige kompatible
    // Aufbaubatterien und Wechselrichter im selben Undo-Schritt angleichen
    // (Starterbatterien bleiben unberührt bei 12 V).
    if (shouldConvertVoltage && voltageCheck.targetVoltageV !== null) {
      const targetV = voltageCheck.targetVoltageV;
      nextNodes = nextNodes.map((n) => {
        if (n.type === 'battery' && n.data?.role !== 'starter') {
          if (n.data?.nominalVoltage === targetV) return n;
          if (!updatedNodeIds.includes(n.id) && !createdNodeIds.includes(n.id)) {
            updatedNodeIds.push(n.id);
          }
          return {
            ...n,
            data: {
              ...n.data,
              nominalVoltage: targetV,
            },
          };
        }
        if (n.type === 'inverter') {
          if (n.data?.systemVoltageV === targetV && n.data?.nominalVoltage === targetV) return n;
          if (!updatedNodeIds.includes(n.id) && !createdNodeIds.includes(n.id)) {
            updatedNodeIds.push(n.id);
          }
          return {
            ...n,
            data: {
              ...n.data,
              systemVoltageV: targetV,
              nominalVoltage: targetV,
            },
          };
        }
        return n;
      });
    }

    if (createdNodeIds.length > 0) {
      nextNodes = nodesWithUniqueDesignators(nextNodes);
    }

    const resolvedCable = resolved.cable;
    const targetEdgeId = options?.targetEdgeId ?? null;
    if (resolvedCable && targetEdgeId) {
      const eligibleIds = new Set(listEligibleDcCableEdges(currentEdges, currentNodes).map((e) => e.id));
      if (eligibleIds.has(targetEdgeId)) {
        if (resolvedCable.exceedsStandardRange || resolvedCable.crossSectionMm2 === null) {
          cableSkippedExceedsStandardRange = true;
          const warningVoltageV = resolvedCable.recomputed
            ? keptSchematicVoltage
            : (resolvedCable.effectiveVoltageV ?? keptSchematicVoltage);
          get().addPlannerError(
            createPlannerError({
              code: 'CABLE_OVERLOAD',
              severity: 'warning',
              category: 'cable',
              edgeIds: [targetEdgeId],
              message: `Kabelübergabe übersprungen: Bei ${warningVoltageV} V überschreitet die Leitung (${resolvedCable.currentA} A, ${resolvedCable.lengthM} m) die ${MAX_STANDARD_CROSS_SECTION_MM2}-mm²-Normreihe.`,
              explanation: resolvedCable.recomputed
                ? `Die Neuberechnung des Kabelquerschnitts für die beibehaltene Bordnetzspannung erfordert mehr als die größte modellierte Normgröße (${MAX_STANDARD_CROSS_SECTION_MM2} mm²). Die Zielkante wurde daher nicht verändert.`
                : `Die übergebene Leitung erfordert mehr als die größte modellierte Normgröße (${MAX_STANDARD_CROSS_SECTION_MM2} mm²). Die Zielkante wurde daher nicht verändert.`,
              suggestedFix:
                'Leitung aufteilen, Strecke verkürzen oder den Schaltplan auf die höhere Spannungsebene umstellen.',
              details: {
                currentA: resolvedCable.currentA,
                lengthM: resolvedCable.lengthM,
                schematicVoltageV: warningVoltageV,
                requiredCrossSectionMm2: resolvedCable.requiredCrossSectionMm2,
              },
            })
          );
        } else {
          const nextCrossSectionMm2 = resolvedCable.crossSectionMm2;
          const targetEdge = currentEdges.find((edge) => edge.id === targetEdgeId);
          const fuseUpdate = resolveEdgeFuseUpdate(targetEdge?.data?.fuseSize, resolvedCable);
          nextEdges = currentEdges.map((edge) =>
            edge.id === targetEdgeId
              ? {
                  ...edge,
                  data: {
                    ...edge.data,
                    crossSection: nextCrossSectionMm2,
                    ...(fuseUpdate.nextFuseSize !== null
                      ? {
                          fuseSize: fuseUpdate.nextFuseSize,
                          ...(fuseUpdate.changed ? { i2A: undefined } : {}),
                        }
                      : {}),
                  },
                }
              : edge
          );
          updatedEdgeIds.push(targetEdgeId);
          if (fuseUpdate.changed && fuseUpdate.nextFuseSize !== null) {
            adjustedFuseEdges.push({
              edgeId: targetEdgeId,
              previousFuseSize: fuseUpdate.previousFuseSize,
              nextFuseSize: fuseUpdate.nextFuseSize,
              clamped: fuseUpdate.clamped,
            });
          }
        }
      }
    }

    const solarScenarioPatch: Partial<PlannerState> = handoff.solar
      ? {
          season: handoff.solar.winterDesign ? 'winter' : 'summer',
          ...(isSolarRegionId(handoff.solar.regionId)
            ? { energyBalanceRegionId: handoff.solar.regionId }
            : {}),
          energyBalanceMonth: isSolarMonth(handoff.solar.month) ? handoff.solar.month : null,
        }
      : {};

    const statePatch: Partial<PlannerState> = {
      nodes: nextNodes,
      ...(updatedEdgeIds.length > 0 ? { edges: nextEdges } : {}),
      ...(preservedVehicleId !== null ? { vehicleTemplateId: preservedVehicleId } : {}),
      ...solarScenarioPatch,
    };
    set((state) => withHistoryIfChanged(state, withElectricalRevisionIfChanged(state, statePatch)));

    const undersizedMppt = solarTarget
      ? findUndersizedMpptControllers(nextNodes, solarTarget.watts, getSystemVoltage(nextNodes))
      : [];

    for (const finding of undersizedMppt) {
      get().addPlannerError(
        createPlannerError({
          code: 'COMPONENT_CURRENT_EXCEEDED',
          severity: 'warning',
          category: 'current',
          nodeIds: [finding.nodeId],
          message: `${finding.label} (${finding.ratedAmps} A) ist für ${solarTarget!.watts} W Solarleistung unterdimensioniert (mind. ${finding.requiredAmps} A erforderlich).`,
          explanation:
            'Die übernommene Solarleistung erzeugt mehr Ladestrom, als der vorhandene MPPT-Laderegler verarbeiten kann.',
          suggestedFix: `MPPT-Laderegler im Inspector auf mindestens ${Math.ceil(finding.requiredAmps)} A anpassen.`,
          details: {
            solarWatts: solarTarget!.watts,
            ratedAmps: finding.ratedAmps,
            requiredAmps: finding.requiredAmps,
          },
        })
      );
    }

    return {
      appliedCount: updatedNodeIds.length + createdNodeIds.length + updatedEdgeIds.length,
      updatedNodeIds,
      createdNodeIds,
      updatedEdgeIds,
      undersizedMppt,
      voltageConflict: !voltageCheck.compatible,
      appliedVoltagePolicy,
      preservedVehicleId,
      cableSkippedExceedsStandardRange,
      adjustedFuseEdges,
    };
  },
});
