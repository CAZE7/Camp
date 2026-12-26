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

import type { Node } from '../domain/graph';
import { normalizeBatteryChemistry, peukertExponentOf, usableCapacityWithPeukertAh } from '../peukert';
import { VDE_BATTERY_DOD, VDE_DOD_REFERENCE } from '../vde-standards';
import { deriveBatteryBanks, type BatteryBankModel } from './batteryBank';

export interface HouseBankCapacityOptions {
  /** Optional bereits abgeleitetes Bankmodell (z. B. `context.graph.batteryBanks`). */
  bankModel?: BatteryBankModel;
  /** Durchschnittlicher System-Entladestrom in A für die Peukert-Reduktion (Standard: 0). */
  averageSystemCurrentA?: number;
}

export interface HouseBankCapacitySummary {
  /** Anzahl der berücksichtigten Aufbaubatteriebänke (`role === 'house'`). */
  houseBankCount: number;
  /** Gesamte Nennkapazität aller Aufbaubatteriebänke in Ah (bank-genau, nicht roh summiert). */
  nominalCapacityAh: number;
  /** Peukert-korrigierte nutzbare Kapazität aller Aufbaubatteriebänke in Ah. */
  usableCapacityAh: number;
  /** Kapazitätsgewichtete zulässige Entladetiefe (DoD-Anteil, 0..1). */
  effectiveDod: number;
  /** Konservativster (höchster) Peukert-Exponent über die Aufbaubatterien. */
  maxPeukertExponent: number;
  /** Summe der parallelen Stränge über alle Aufbaubatteriebänke. */
  totalParallelStrings: number;
  /** Entladestrom je parallelem Strang in A (`averageSystemCurrentA / totalParallelStrings`). */
  perStringCurrentA: number;
  /** Kurzbezeichnung der Batteriebank (z. B. „200 Ah LiFePO4“ oder „Keine Aufbaubatterie“). */
  batterySummary: string;
}

/**
 * Fasst Nennkapazität, Peukert-korrigierte nutzbare Kapazität, effektive DoD
 * und Bank-Kurzbezeichnung für alle Aufbaubatteriebänke zusammen.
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
      effectiveDod: VDE_DOD_REFERENCE,
      maxPeukertExponent: 1,
      totalParallelStrings: 0,
      perStringCurrentA: 0,
      batterySummary: 'Keine Aufbaubatterie',
    };
  }

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const rawCurrentA = options.averageSystemCurrentA;
  const averageSystemCurrentA =
    typeof rawCurrentA === 'number' && Number.isFinite(rawCurrentA) && rawCurrentA > 0 ? rawCurrentA : 0;
  const totalParallelStrings = houseBanks.reduce((sum, bank) => sum + Math.max(1, bank.parallelCount), 0);
  const perStringCurrentA = totalParallelStrings > 0 ? averageSystemCurrentA / totalParallelStrings : 0;

  let nominalCapacityAh = 0;
  let usableCapacityAh = 0;
  let weightedDodSum = 0;
  let maxPeukertExponent = 1;
  const chemistries = new Set<string>();

  for (const bank of houseBanks) {
    const members = bank.batteryIds
      .map((id) => nodeById.get(id))
      .filter((node): node is Node => node !== undefined);
    const bankCapacityAh = bank.capacityAh > 0 ? bank.capacityAh : 0;
    const parallelCount = Math.max(1, bank.parallelCount);
    const perStringCapacityAh = bankCapacityAh / parallelCount;

    const memberChemistries = new Set<string>();
    let minDod = Number.POSITIVE_INFINITY;
    let maxExponent = 1;
    for (const member of members) {
      const data = member.data as Record<string, unknown> | undefined;
      const memberChemistry = normalizeBatteryChemistry(data?.chemistry) ?? 'LiFePO4';
      memberChemistries.add(memberChemistry);
      const memberDod = VDE_BATTERY_DOD[memberChemistry] ?? VDE_DOD_REFERENCE;
      if (memberDod < minDod) minDod = memberDod;
      const memberExp = peukertExponentOf(data);
      if (memberExp > maxExponent) maxExponent = memberExp;
    }

    const bankDod = Number.isFinite(minDod) ? minDod : VDE_DOD_REFERENCE;
    const peukertExponent = maxExponent;
    if (peukertExponent > maxPeukertExponent) {
      maxPeukertExponent = peukertExponent;
    }

    nominalCapacityAh += bankCapacityAh;
    weightedDodSum += bankCapacityAh * bankDod;
    usableCapacityAh +=
      parallelCount *
      usableCapacityWithPeukertAh(perStringCapacityAh, bankDod, perStringCurrentA, peukertExponent);

    if (bankCapacityAh > 0) {
      for (const chem of memberChemistries) {
        chemistries.add(chem);
      }
    }
  }

  const effectiveDod = nominalCapacityAh > 0 ? weightedDodSum / nominalCapacityAh : VDE_DOD_REFERENCE;
  const chemistryLabel =
    chemistries.size === 1 ? Array.from(chemistries)[0]! : chemistries.size > 1 ? 'Mix' : 'LiFePO4';
  const roundedCap = Math.round(nominalCapacityAh);
  const batterySummary = roundedCap > 0 ? `${roundedCap} Ah ${chemistryLabel}` : 'Keine Aufbaubatterie';

  return {
    houseBankCount: houseBanks.length,
    nominalCapacityAh,
    usableCapacityAh,
    effectiveDod,
    maxPeukertExponent,
    totalParallelStrings,
    perStringCurrentA,
    batterySummary,
  };
}
