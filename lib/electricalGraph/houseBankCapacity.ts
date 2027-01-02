/**
 * lib/electricalGraph/houseBankCapacity.ts — Gemeinsame Kapazitäts- und
 * Peukert-Auswertung für alle Aufbaubatteriebänke (`role === 'house'`).
 *
 * Eine einzige Domänenquelle (Regel B/D) für:
 * - `lib/energyBalance.ts` (`computeBatteryStats`)
 * - `lib/verify/powerPath.ts` (`PWR-001-energy-balance`)
 * - `components/planner/hooks/useDashboardMetrics.ts` (Autarkie & Ladezeit)
 * - `components/planner/utils/bom.ts` (`computeForumMetrics`)
 *
 * Baut auf `deriveBatteryBanks` (`lib/electricalGraph/batteryBank.ts`) auf:
 * - Starterbatterien (`role === 'starter'`) bleiben strikt ausgeschlossen.
 * - Reihenschaltungen (2S/4S) addieren ihre Spannung, NICHT ihre Ah-Kapazität;
 *   durch jeden Strang fließt der volle Strangstrom (`totalParallelStrings = 1`).
 * - Serien-Parallel-Bänke (z. B. 2S2P) skalieren Kapazität und teilen den
 *   Systemstrom durch `totalParallelStrings`.
 * - Undeklarierte/unentschiedene Bänke behalten den konservativen Fallback von
 *   `deriveBatteryBanks` (kleinste Einzelbatteriekapazität).
 */

import { BATTERY_VOLTAGE_TOLERANCE_V } from '../autoWire/primitives';
import type { Node } from '../domain/graph';
import { normalizeBatteryChemistry, peukertExponentOf, usableCapacityWithPeukertAh } from '../peukert';
import { compareIds } from '../sortOrder';
import { VDE_BATTERY_DOD, VDE_DOD_REFERENCE } from '../vde-standards';
import { deriveBatteryBanks, type BatteryBank, type BatteryBankModel } from './batteryBank';

export interface HouseBankCapacityOptions {
  /** Optional bereits abgeleitetes Bankmodell (z. B. `context.graph.batteryBanks`). */
  bankModel?: BatteryBankModel;
  /** Durchschnittlicher System-Entladestrom in A für die Peukert-Reduktion (Standard: 0). */
  averageSystemCurrentA?: number;
  /**
   * Optionale Ziel-Systemspannung in V zur Umrechnung gemischter Bankspannungen
   * aus Wh in bezogene Ah (`nominalEnergyWh / referenceVoltageV`).
   * Ohne Angabe werden bei gemischten Spannungen keine rohen Ah über
   * unterschiedliche Spannungen addiert.
   */
  referenceVoltageV?: number;
}

export interface HouseBankCapacitySummary {
  /** Anzahl der berücksichtigten Aufbaubatteriebänke (`role === 'house'`). */
  houseBankCount: number;
  /** Gesamte Nennkapazität aller Aufbaubatteriebänke in Ah (bank-genau, nicht roh summiert; bei gemischten Spannungen nur mit `referenceVoltageV` umgerechnet, sonst `0`). */
  nominalCapacityAh: number;
  /** Peukert-korrigierte nutzbare Kapazität aller Aufbaubatteriebänke in Ah (bei gemischten Spannungen nur mit `referenceVoltageV` umgerechnet, sonst `0`). */
  usableCapacityAh: number;
  /** Gesamte Nennenergie aller berücksichtigten Aufbaubatteriebänke in Wh (`Σ bankCapacityAh × nominalVoltage`). */
  nominalEnergyWh: number;
  /** Peukert-korrigierte nutzbare Energie aller berücksichtigten Aufbaubatteriebänke in Wh. */
  usableEnergyWh: number;
  /** Kapazitäts- bzw. energiegewichtete zulässige Entladetiefe (DoD-Anteil, 0..1). */
  effectiveDod: number;
  /** Konservativster (höchster) Peukert-Exponent über die Aufbaubatterien. */
  maxPeukertExponent: number;
  /** Summe der parallelen Stränge über alle Aufbaubatteriebänke (bei unentschiedener Topologie konservativ `1`). */
  totalParallelStrings: number;
  /** Entladestrom je parallelem Strang in A (`averageSystemCurrentA / totalParallelStrings`). */
  perStringCurrentA: number;
  /** `true`, wenn mindestens eine Aufbaubank unentschieden (`unassigned`) ist (Regel M: keine Addition). */
  hasAmbiguousTopology: boolean;
  /** `true`, wenn Aufbaubänke unterschiedliche Nennspannungen haben oder eine Bankspannung unbestimmt (`null`) ist. */
  hasMixedVoltages: boolean;
  /** Kurzbezeichnung der Batteriebank (z. B. „200 Ah LiFePO4“, „3840 Wh LiFePO4“ oder „Keine Aufbaubatterie“). */
  batterySummary: string;
}

interface EvaluatedHouseBank {
  bank: BatteryBank;
  capacityAh: number;
  voltageV: number;
  nominalWh: number;
  parallelCount: number;
  dod: number;
  peukertExponent: number;
  chemistries: Set<string>;
}

function evaluateHouseBank(bank: BatteryBank, nodeById: ReadonlyMap<string, Node>): EvaluatedHouseBank {
  const members = bank.batteryIds
    .map((id) => nodeById.get(id))
    .filter((node): node is Node => node !== undefined);
  const capacityAh = bank.capacityAh > 0 ? bank.capacityAh : 0;
  const rawVoltage = bank.nominalVoltage !== null ? Number(bank.nominalVoltage) : 0;
  const voltageV = Number.isFinite(rawVoltage) && rawVoltage > 0 ? rawVoltage : 0;
  const nominalWh = capacityAh * voltageV;
  const parallelCount = Math.max(1, bank.parallelCount);

  const chemistries = new Set<string>();
  let minDod = Number.POSITIVE_INFINITY;
  let maxExponent = 1;
  for (const member of members) {
    const data = member.data as Record<string, unknown> | undefined;
    const memberChemistry = normalizeBatteryChemistry(data?.chemistry) ?? 'LiFePO4';
    chemistries.add(memberChemistry);
    const memberDod = VDE_BATTERY_DOD[memberChemistry] ?? VDE_DOD_REFERENCE;
    if (memberDod < minDod) minDod = memberDod;
    const memberExp = peukertExponentOf(data);
    if (memberExp > maxExponent) maxExponent = memberExp;
  }

  return {
    bank,
    capacityAh,
    voltageV,
    nominalWh,
    parallelCount,
    dod: Number.isFinite(minDod) ? minDod : VDE_DOD_REFERENCE,
    peukertExponent: maxExponent,
    chemistries,
  };
}

function selectWeakestUnassignedBank(
  unassigned: readonly EvaluatedHouseBank[],
  averageSystemCurrentA: number,
  hasMixedVoltages: boolean
): EvaluatedHouseBank {
  const positive = unassigned.filter((entry) => entry.capacityAh > 0);
  const candidates = positive.length > 0 ? positive : unassigned;
  const allHaveNominalWh = candidates.every((entry) => entry.nominalWh > 0);

  return [...candidates].sort((left, right) => {
    if (hasMixedVoltages && allHaveNominalWh && left.nominalWh !== right.nominalWh) {
      return left.nominalWh - right.nominalWh;
    }
    if (left.capacityAh !== right.capacityAh) {
      return left.capacityAh - right.capacityAh;
    }
    const leftUsableAh = usableCapacityWithPeukertAh(
      left.capacityAh,
      left.dod,
      averageSystemCurrentA,
      left.peukertExponent
    );
    const rightUsableAh = usableCapacityWithPeukertAh(
      right.capacityAh,
      right.dod,
      averageSystemCurrentA,
      right.peukertExponent
    );
    if (leftUsableAh !== rightUsableAh) {
      return leftUsableAh - rightUsableAh;
    }
    return compareIds(left.bank.id, right.bank.id);
  })[0]!;
}

/**
 * Fasst Nennkapazität, Nennenergie (Wh), Peukert-korrigierte nutzbare Kapazität/Energie,
 * effektive DoD, Topologie-/Spannungs-Hinweise und Bank-Kurzbezeichnung für alle
 * Aufbaubatteriebänke zusammen.
 */
export function summarizeHouseBankCapacity(
  nodes: readonly Node[],
  options: HouseBankCapacityOptions = {}
): HouseBankCapacitySummary {
  const bankModel = options.bankModel ?? deriveBatteryBanks(nodes);
  const houseBanks = bankModel.banks.filter((bank) => bank.role === 'house');
  if (houseBanks.length === 0) {
    return {
      houseBankCount: 0,
      nominalCapacityAh: 0,
      usableCapacityAh: 0,
      nominalEnergyWh: 0,
      usableEnergyWh: 0,
      effectiveDod: VDE_DOD_REFERENCE,
      maxPeukertExponent: 1,
      totalParallelStrings: 0,
      perStringCurrentA: 0,
      hasAmbiguousTopology: false,
      hasMixedVoltages: false,
      batterySummary: 'Keine Aufbaubatterie',
    };
  }

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const rawCurrentA = options.averageSystemCurrentA;
  const averageSystemCurrentA =
    typeof rawCurrentA === 'number' && Number.isFinite(rawCurrentA) && rawCurrentA > 0 ? rawCurrentA : 0;
  const rawRefVoltage = options.referenceVoltageV;
  const referenceVoltageV =
    typeof rawRefVoltage === 'number' && Number.isFinite(rawRefVoltage) && rawRefVoltage > 0
      ? rawRefVoltage
      : undefined;

  const evaluatedBanks = houseBanks.map((bank) => evaluateHouseBank(bank, nodeById));
  const declaredBanks = evaluatedBanks.filter((entry) => entry.bank.topology !== 'unassigned');
  const unassignedBanks = evaluatedBanks.filter((entry) => entry.bank.topology === 'unassigned');
  const hasAmbiguousTopology = unassignedBanks.length > 0;

  const knownVoltages = evaluatedBanks.map((entry) => entry.voltageV).filter((voltage) => voltage > 0);
  const hasUnknownBankVoltage = evaluatedBanks.some((entry) => entry.voltageV <= 0);
  const hasVoltageSpread =
    knownVoltages.length > 1 &&
    !knownVoltages.every((voltage) => Math.abs(voltage - knownVoltages[0]!) <= BATTERY_VOLTAGE_TOLERANCE_V);
  const hasMixedVoltages = hasUnknownBankVoltage || hasVoltageSpread;

  // Regel M: Undeklarierte (`unassigned`) Aufbaubänke dürfen NICHT summiert werden.
  // Wenn nur unentschiedene Bänke vorliegen, greift der konservative Einzelbatterie-Fallback
  // (schwächste Einzelbatterie, 1 Strang, voller Systemstrom für Peukert).
  const isConservativeSingleFallback = unassignedBanks.length > 0 && declaredBanks.length === 0;
  const activeBanks: readonly EvaluatedHouseBank[] = isConservativeSingleFallback
    ? [selectWeakestUnassignedBank(unassignedBanks, averageSystemCurrentA, hasMixedVoltages)]
    : declaredBanks;

  const totalParallelStrings = isConservativeSingleFallback
    ? 1
    : hasMixedVoltages
      ? 1
      : activeBanks.reduce((sum, entry) => sum + entry.parallelCount, 0);
  const perStringCurrentA = totalParallelStrings > 0 ? averageSystemCurrentA / totalParallelStrings : 0;

  let rawNominalAhSum = 0;
  let rawUsableAhSum = 0;
  let nominalEnergyWh = 0;
  let usableEnergyWh = 0;
  let weightedDodAhSum = 0;
  let weightedDodWhSum = 0;
  let maxPeukertExponent = 1;
  const chemistries = new Set<string>();

  for (const entry of activeBanks) {
    const effectiveParallelCount = isConservativeSingleFallback ? 1 : entry.parallelCount;
    const perStringCapacityAh = entry.capacityAh / effectiveParallelCount;
    const bankPerStringCurrentA = hasMixedVoltages
      ? averageSystemCurrentA / effectiveParallelCount
      : perStringCurrentA;

    if (entry.peukertExponent > maxPeukertExponent) {
      maxPeukertExponent = entry.peukertExponent;
    }

    const bankUsableAh =
      effectiveParallelCount *
      usableCapacityWithPeukertAh(
        perStringCapacityAh,
        entry.dod,
        bankPerStringCurrentA,
        entry.peukertExponent
      );

    rawNominalAhSum += entry.capacityAh;
    rawUsableAhSum += bankUsableAh;
    nominalEnergyWh += entry.nominalWh;
    usableEnergyWh += bankUsableAh * entry.voltageV;
    weightedDodAhSum += entry.capacityAh * entry.dod;
    weightedDodWhSum += entry.nominalWh * entry.dod;

    if (entry.capacityAh > 0) {
      for (const chem of entry.chemistries) {
        chemistries.add(chem);
      }
    }
  }

  const nominalCapacityAh = hasMixedVoltages
    ? referenceVoltageV !== undefined
      ? nominalEnergyWh / referenceVoltageV
      : 0
    : rawNominalAhSum;
  const usableCapacityAh = hasMixedVoltages
    ? referenceVoltageV !== undefined
      ? usableEnergyWh / referenceVoltageV
      : 0
    : rawUsableAhSum;
  const effectiveDod = hasMixedVoltages
    ? nominalEnergyWh > 0
      ? weightedDodWhSum / nominalEnergyWh
      : rawNominalAhSum > 0
        ? weightedDodAhSum / rawNominalAhSum
        : VDE_DOD_REFERENCE
    : rawNominalAhSum > 0
      ? weightedDodAhSum / rawNominalAhSum
      : VDE_DOD_REFERENCE;

  const chemistryLabel =
    chemistries.size === 1 ? Array.from(chemistries)[0]! : chemistries.size > 1 ? 'Mix' : 'LiFePO4';
  const batterySummary = hasMixedVoltages
    ? Math.round(nominalEnergyWh) > 0
      ? `${Math.round(nominalEnergyWh)} Wh ${chemistryLabel}`
      : 'Keine Aufbaubatterie'
    : Math.round(nominalCapacityAh) > 0
      ? `${Math.round(nominalCapacityAh)} Ah ${chemistryLabel}`
      : 'Keine Aufbaubatterie';

  return {
    houseBankCount: houseBanks.length,
    nominalCapacityAh,
    usableCapacityAh,
    nominalEnergyWh,
    usableEnergyWh,
    effectiveDod,
    maxPeukertExponent,
    totalParallelStrings,
    perStringCurrentA,
    hasAmbiguousTopology,
    hasMixedVoltages,
    batterySummary,
  };
}
