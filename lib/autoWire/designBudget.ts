/**
 * lib/autoWire/designBudget.ts — BMS ALS DESIGN-CONSTRAINT, NICHT ALS WARNUNG.
 *
 * P0 / V2-BMS-002 (Review 2026-11): `computeCurrentBudget()` und die
 * Batteriebank-Modellierung existierten bereits, aber `sizeDcEdges`/
 * `applyFuseSizes` dimensionierten ausschließlich gegen den LASTSTROM
 * (`modelCurrentOf`). Das Ergebnis war ein Plan, der „passendes Kabel +
 * passende Sicherung“ zeigte, obwohl die Batterie die Last gar nicht liefern
 * kann: 12,8 V, 50-A-BMS, 1500-W-Wechselrichter ⇒ ≈117 A idealisiert
 * (≈147 A im Strommodell mit η und Entladeschlussspannung).
 *
 * WICHTIG — was hier bewusst NICHT passiert: Der Laststrom wird **nicht** auf
 * das BMS-Budget gekappt. Ein Kabel für 50 A zu dimensionieren, während
 * 147 A fließen, wäre gefährlicher als die bisherige Warnung. Die
 * Dimensionierung bleibt physikalisch (`modelCurrentOf`); das BMS wird als
 * EIGENE, gleichrangige Grenze in `computeCurrentBudget` aufgenommen und das
 * Ergebnis wird als KRITISCHER KONFLIKT in den AutoWire-Report geschrieben.
 * Damit landet es vor dem Anwenden im Review-Dialog und danach über
 * `autoWireWarnings` als kritische Warnung im Release-Gate.
 *
 * Die Meldung trennt ausdrücklich vier Aussagen, die früher zu einer
 * „geeigneten Dimensionierung“ vermischt wurden:
 *
 * ```text
 * Kabel kann die Last tragen?        I_b ≤ I_z(verlegt)
 * Sicherung ist passend?             I_b ≤ I_n
 * Batterie kann die Last liefern?    I_b ≤ I_BMS,Entladung
 * Gesamtsystem ist geeignet?         I_b ≤ min(aller bekannten Grenzen)
 * ```
 *
 * Fehlende Grenzen werden NICHT erfunden (Regel M): ohne BMS-Angabe ist die
 * Versorgung „nicht bewertbar“ und wird als offene Frage gemeldet.
 */

import { deriveBatteryBanks, primaryHouseBank } from '../electricalGraph/batteryBank';
import { getBaseBatteryVoltage } from '../vde-standards';
import {
  computeCurrentBudget,
  evaluateLoadFeasibility,
  CURRENT_LIMIT_LABEL,
  type CurrentBudget,
  type CurrentLimits,
  type LoadFeasibility,
} from '../electricalGraph/currentBudget';
import { resolveComponentConstraints } from '../electricalGraph/constraints';
import { computeCableCurrents } from '../electricalGraph/currentFlow';
import { designAmpacity } from '../electrical';
import { cableSizingFor, type CableConditionFields } from '../cableConditions';
import { amps, type Amps, type Volts } from '../units';
import type { Node } from '../domain/graph';
import { MAX_CROSS_SECTION, type CableEdge } from './primitives';
import type { ConflictCollector } from './conflicts';

/** Regel-IDs des Design-Budgets — stabil für Tests und Warnzentrale. */
export const DESIGN_BUDGET_RULES = {
  missingBms: 'AUTO-BMS-000',
  exceeded: 'AUTO-BMS-001',
  headroom: 'AUTO-BMS-002',
  otherLimit: 'AUTO-BUDGET-001',
  invalidConstraint: 'AUTO-BUDGET-002',
} as const;

export type DesignBudgetAssessment = 'ok' | 'warning' | 'critical' | 'not-assessable';

export interface DesignBudgetVerdict {
  /** Bank, gegen die bewertet wurde (`undefined` = keine Aufbaubank bekannt). */
  bankId?: string;
  batteryIds: readonly string[];
  /** Benötigter Dauer-ENTLADEstrom der Bank in A (aus dem EINEN Strommodell). */
  requiredCurrent: Amps;
  /** Alle bekannten Grenzen — `limitedBy` nennt die kleinste. */
  budget: CurrentBudget;
  feasibility: LoadFeasibility;
  assessment: DesignBudgetAssessment;
  bmsLimit?: Amps;
  cableLimit?: Amps;
  fuseLimit?: Amps;
  componentLimit?: Amps;
  systemLimit?: Amps;
  /** Je `undefined`, wenn die Grenze nicht bewertbar ist — nie geraten. */
  cableCanCarry?: boolean;
  fuseSuitable?: boolean;
  batteryCanSupply?: boolean;
  /** Datenlücken, die eine Bewertung verhindern (Klartext). */
  notAssessable: readonly string[];
  /** Konkrete Lösungswege statt einer abstrakten Warnung. */
  remedies: readonly string[];
  /** Batterie-Plus-Leitungen, auf denen der Bedarf gemessen wurde. */
  edgeIds: readonly string[];
  /** Lastknoten (v. a. Wechselrichter), die den Bedarf verursachen. */
  loadNodeIds: readonly string[];
}

/** Ist die Kante eine DC-Plus-Leitung eines Mitglieds der Aufbaubank? */
const isBatteryPlusEdge = (edge: CableEdge, batteryIds: ReadonlySet<string>): boolean => {
  if (edge.data?.edgeDomain === 'AC_230V' || edge.data?.edgeDomain === 'Solar') return false;
  return (
    (batteryIds.has(edge.source) && (edge.sourceHandle?.includes('plus') ?? false)) ||
    (batteryIds.has(edge.target) && (edge.targetHandle?.includes('plus') ?? false))
  );
};

const finitePositive = (value: unknown): number | undefined => {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) && number > 0 ? number : undefined;
};

/** Kleinster Wert einer Liste; `undefined` bei leerer Liste (kein Ersatzwert). */
const minOf = (values: readonly number[]): Amps | undefined =>
  values.length > 0 ? amps(Math.min(...values)) : undefined;

/**
 * Bewertet den dimensionierten Plan gegen das kleinste bekannte Strombudget.
 * Rein: keine Mutation an `nodes`/`edges`, keine UI, kein Store.
 */
export function evaluateDesignBudget(
  nodes: readonly Node[],
  edges: readonly CableEdge[],
  sysVoltage: Volts,
  houseBatteryId?: string
): DesignBudgetVerdict {
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const bankModel = deriveBatteryBanks(nodes, getBaseBatteryVoltage(nodes, houseBatteryId));
  const bank =
    (houseBatteryId
      ? bankModel.banks.find(
          (candidate) => candidate.role === 'house' && candidate.batteryIds.includes(houseBatteryId)
        )
      : undefined) ?? primaryHouseBank(bankModel);
  const batteryIds = bank?.batteryIds ?? [];
  const batteryIdSet = new Set<string>(batteryIds);
  const plusEdges =
    batteryIdSet.size > 0 ? edges.filter((edge) => isBatteryPlusEdge(edge, batteryIdSet)) : [];

  // EINE Stromquelle: dasselbe Topologie-Modell wie Sizing, Anzeige und
  // Live-Validierung. Beiträge mit role 'load' sind Entladung; 'source'
  // (Ladegeräte) zählen NICHT gegen die Entladegrenze.
  // Bewusst die reine Variante ohne Render-Cache: AutoWire mutiert dieselbe
  // `edges`-Referenz noch während des Laufs; ein WeakMap-Treffer aus einem
  // Zwischenzustand würde `sizeDcEdges` (G7-Idempotenz) verfälschen.
  const currentModel = computeCableCurrents({ nodes, edges, systemVoltageV: sysVoltage });
  let required = 0;
  let modeled = false;
  const loadNodeIds = new Set<string>();
  for (const edge of plusEdges) {
    const entry = currentModel.byEdgeId.get(edge.id);
    if (!entry) continue;
    modeled = true;
    const contributions = entry.contributingLoads ?? [];
    if (contributions.length > 0) {
      for (const contribution of contributions) {
        if (contribution.role !== 'load') continue;
        required += contribution.contribution;
        loadNodeIds.add(contribution.componentId);
      }
    } else if (batteryIdSet.has(edge.source) && (edge.sourceHandle?.includes('plus') ?? false)) {
      // Fallback nur ohne Beitragsliste (z. B. expliziter totalAmps):
      // Richtung wie in der Live-Validierung, keine erfundene Zahl.
      required += entry.operatingCurrent ?? 0;
    }
  }
  const requiredCurrent = amps(required);

  // BEFUND K-4 (Behebung 2026-11-06): Die Kabelgrenze kommt aus DERSELBEN
  // I_z wie der Prüfbericht. Vorher stand hier `designAmpacity(cs)` — die
  // Tabellenpauschale 0,7 · Tabelle, ohne die Verlegebedingungen der Kante.
  // Bei 60 °C und 16 mm² ergab das 48,3 A im Budget und 34,5 A in AMP-001:
  // die UI zeigte „Kabel trägt", der Prüfbericht dieselbe Leitung als
  // Verletzung. 40 % Abweichung bei einem Wert, den beide „I_z" nennen.
  //
  // `cableSizingFor` ist die Fassade, die AutoWire schon für die
  // Dimensionierung nutzt; sie fällt für Kanten ohne Bedingungsfelder
  // byte-gleich auf `designAmpacity` zurück (`isReference`).
  const invalidConditionEdges: string[] = [];
  const cableLimits = plusEdges
    .map((edge) => {
      const crossSection = finitePositive(edge.data?.crossSection);
      if (crossSection === undefined) return undefined;
      const sizing = cableSizingFor((edge.data ?? {}) as CableConditionFields);
      // Ungültige Bedingungen (z. B. „60 °C" als Text): Das Budget übernimmt
      // den Wert NICHT still — die Leitung gilt dann als nicht bewertbar und
      // taucht in `notAssessable` auf. Dieselbe Entscheidung wie die Engine
      // (`cableConditionsFor` ⇒ `kind: 'invalid'` ⇒ UNVERIFIABLE).
      if (!sizing.valid) {
        invalidConditionEdges.push(edge.id);
        return undefined;
      }
      const modeledCrossSection = crossSection > MAX_CROSS_SECTION ? MAX_CROSS_SECTION : crossSection;
      return sizing.iz(modeledCrossSection);
    })
    .filter((value): value is number => value !== undefined && value > 0);
  const cableLimit = minOf(cableLimits);
  const fuseLimit = minOf(
    plusEdges
      .map((edge) => finitePositive(edge.data?.fuseSize))
      .filter((value): value is number => value !== undefined)
  );

  // Bauteilgrenzen aller DC-Backbone-Verteilorgane der Aufbaubank:
  // Plus-Zweig (Hauptschalter, Plus-Sammelschiene auch hinter Hauptschalter/Sicherung)
  // sowie Minus-Zweig (Shunt, Minus-Sammelschiene auch hinter Shunt).
  // Batterie und Wechselrichter sind Quelle bzw. Last, keine Durchgangsgrenze.
  const isDcBackboneEdge = (edge: CableEdge): boolean =>
    edge.data?.edgeDomain !== 'AC_230V' && edge.data?.edgeDomain !== 'Solar';

  const handleMatchesPole = (handle: string | null | undefined, pole: 'plus' | 'minus'): boolean =>
    handle?.includes(pole) ?? false;

  const collectBackboneNodes = (pole: 'plus' | 'minus'): Set<string> => {
    const found = new Set<string>();
    const visited = new Set<string>(batteryIds);
    const queue = [...batteryIds];
    const passthroughTypes = pole === 'plus' ? new Set(['mainSwitch', 'fuse']) : new Set(['shunt', 'fuse']);
    const distributionTypes =
      pole === 'plus'
        ? new Set(['mainSwitch', 'busbar', 'fusedBusbar'])
        : new Set(['shunt', 'busbar', 'fusedBusbar']);

    while (queue.length > 0) {
      const currentId = queue.shift()!;
      const currentNode = nodeMap.get(currentId);
      const requireExplicitPole = currentNode?.type === 'battery';

      for (const edge of edges) {
        if (!isDcBackboneEdge(edge)) continue;
        let nextId: string | null = null;
        if (edge.source === currentId) {
          if (
            !requireExplicitPole ||
            handleMatchesPole(edge.sourceHandle, pole) ||
            handleMatchesPole(edge.targetHandle, pole)
          ) {
            if (
              !edge.sourceHandle ||
              handleMatchesPole(edge.sourceHandle, pole) ||
              (!requireExplicitPole &&
                !handleMatchesPole(edge.sourceHandle, pole === 'plus' ? 'minus' : 'plus'))
            ) {
              nextId = edge.target;
            }
          }
        } else if (edge.target === currentId) {
          if (
            !requireExplicitPole ||
            handleMatchesPole(edge.targetHandle, pole) ||
            handleMatchesPole(edge.sourceHandle, pole)
          ) {
            if (
              !edge.targetHandle ||
              handleMatchesPole(edge.targetHandle, pole) ||
              (!requireExplicitPole &&
                !handleMatchesPole(edge.targetHandle, pole === 'plus' ? 'minus' : 'plus'))
            ) {
              nextId = edge.source;
            }
          }
        }

        if (!nextId) continue;
        const nextNode = nodeMap.get(nextId);
        if (!nextNode) continue;
        if (distributionTypes.has(nextNode.type ?? '')) {
          found.add(nextId);
        }
        if (passthroughTypes.has(nextNode.type ?? '') && !visited.has(nextId)) {
          visited.add(nextId);
          queue.push(nextId);
        }
      }
    }
    return found;
  };

  const backboneDistributionIds = new Set<string>([
    ...collectBackboneNodes('plus'),
    ...collectBackboneNodes('minus'),
  ]);
  const inspectedIds = new Set<string>(backboneDistributionIds);
  for (const edge of plusEdges) {
    inspectedIds.add(edge.source);
    inspectedIds.add(edge.target);
  }
  for (const id of batteryIds) {
    inspectedIds.add(id);
  }

  const componentCandidates: number[] = [];
  const rejectedConstraintMessages: string[] = [];
  const missingDistributionRatings: string[] = [];
  const sortedInspectedIds = [...inspectedIds].sort((a, b) => a.localeCompare(b));

  for (const id of sortedInspectedIds) {
    const node = nodeMap.get(id);
    if (!node) continue;
    const constraints = resolveComponentConstraints(node);
    const rejectedInputs = constraints.rejectedInputs ?? [];
    for (const rejected of rejectedInputs) {
      rejectedConstraintMessages.push(
        `Bauteil „${node.id}“: Grenzwert „${rejected.key}“ wurde verworfen (${rejected.reason}).`
      );
    }
    if (node.type === 'battery' || node.type === 'inverter') continue;
    const continuous = constraints.continuousCurrent;
    if (continuous !== undefined && continuous > 0) {
      componentCandidates.push(continuous);
    } else if (backboneDistributionIds.has(id) && !rejectedInputs.some((entry) => entry.key === 'rating')) {
      const typeLabel =
        node.type === 'mainSwitch'
          ? 'Batterie-Hauptschalter'
          : node.type === 'shunt'
            ? 'Batteriemonitor (Shunt)'
            : node.type === 'fusedBusbar'
              ? 'Sicherungsverteiler'
              : 'Sammelschiene';
      const rawLabel = (node.data as Record<string, unknown> | undefined)?.label;
      const nodeLabel =
        typeof rawLabel === 'string' && rawLabel.trim().length > 0 ? rawLabel.trim() : node.id;
      missingDistributionRatings.push(
        `${typeLabel} „${nodeLabel}“: zulässiger Dauerstrom fehlt — Belastbarkeit der DC-Verteilung ist nicht bewertbar.`
      );
    }
  }
  const componentLimit = minOf(componentCandidates);
  const systemLimit = amps(designAmpacity(MAX_CROSS_SECTION)); // Modellgrenze 70 mm²

  const bmsLimit = bank?.maxDischargeCurrent;
  const limits: CurrentLimits = {
    ...(bmsLimit !== undefined ? { bms: bmsLimit } : {}),
    ...(componentLimit !== undefined ? { component: componentLimit } : {}),
    ...(fuseLimit !== undefined ? { fuse: fuseLimit } : {}),
    ...(cableLimit !== undefined ? { cable: cableLimit } : {}),
    system: systemLimit,
  };
  const budget = computeCurrentBudget(limits);
  const subject = bank
    ? `Die Aufbaubatterie-Bank „${bank.id}“ (Entladung)`
    : 'Die Aufbaubatterie (Entladung)';
  const feasibility = evaluateLoadFeasibility(requiredCurrent, budget, subject);

  const notAssessable: string[] = [];
  if (!modeled) notAssessable.push('Für die Batterie-Plus-Leitungen liegt kein Strommodell vor.');
  if (invalidConditionEdges.length > 0)
    notAssessable.push(
      `Verlegebedingungen ungültig (${invalidConditionEdges.join(', ')}) — die Kabeltragfähigkeit ist nicht bewertbar, bis die Werte stimmen.`
    );
  notAssessable.push(...new Set(rejectedConstraintMessages));
  notAssessable.push(...new Set(missingDistributionRatings));
  if (bmsLimit === undefined)
    notAssessable.push(
      'Am Akku ist kein BMS-Dauerentladestrom eingetragen — die Lieferfähigkeit der Batterie ist nicht bewertbar.'
    );
  if (cableLimit === undefined)
    notAssessable.push('Kein dimensionierter Querschnitt an den Batterie-Plus-Leitungen.');
  if (fuseLimit === undefined)
    notAssessable.push('Keine Sicherung an den Batterie-Plus-Leitungen eingetragen.');

  const remedies: string[] = [];
  if (feasibility.limitedBy === 'bms') {
    remedies.push(
      'Batteriebank mit höherem zulässigem Dauerentladestrom wählen oder weitere parallelschaltbare Akkus ergänzen.'
    );
    remedies.push(
      'Wechselrichter mit geringerer Dauerleistung einsetzen oder die gleichzeitige 230-V-Last reduzieren.'
    );
    remedies.push('BMS-Grenzwert am Akku gegen das Datenblatt prüfen (Feld „BMS Dauerentladung").');
  } else if (feasibility.limitedBy !== 'unknown') {
    remedies.push(
      `Die kleinste Grenze ist ${CURRENT_LIMIT_LABEL[feasibility.limitedBy]}: Querschnitt, Sicherung und Verteilung auf diesen Strom auslegen oder die Last reduzieren.`
    );
  }

  return {
    ...(bank ? { bankId: bank.id } : {}),
    batteryIds,
    requiredCurrent,
    budget,
    feasibility,
    assessment:
      notAssessable.length > 0 && !feasibility.feasible
        ? 'critical'
        : notAssessable.length > 0
          ? 'not-assessable'
          : feasibility.severity === 'critical'
            ? 'critical'
            : feasibility.severity === 'warning'
              ? 'warning'
              : 'ok',
    ...(bmsLimit !== undefined ? { bmsLimit } : {}),
    ...(cableLimit !== undefined ? { cableLimit } : {}),
    ...(fuseLimit !== undefined ? { fuseLimit } : {}),
    ...(componentLimit !== undefined ? { componentLimit } : {}),
    systemLimit,
    ...(cableLimit !== undefined ? { cableCanCarry: required <= cableLimit } : {}),
    ...(fuseLimit !== undefined ? { fuseSuitable: required <= fuseLimit } : {}),
    ...(bmsLimit !== undefined ? { batteryCanSupply: required <= bmsLimit } : {}),
    notAssessable,
    remedies,
    edgeIds: plusEdges.map((edge) => edge.id),
    loadNodeIds: [...loadNodeIds].sort(),
  };
}

/**
 * Meldet das Budget-Ergebnis an den AutoWire-Report. Kritische Befunde
 * blockieren über `hasCriticalConflict` bzw. die Warnzentrale die Freigabe;
 * sie werden NICHT durch Still-Korrigieren des Plans „wegoptimiert“.
 */
export function addDesignBudgetConflicts(
  nodes: readonly Node[],
  edges: readonly CableEdge[],
  sysVoltage: Volts,
  houseBatteryId: string | undefined,
  collector: ConflictCollector
): DesignBudgetVerdict {
  const verdict = evaluateDesignBudget(nodes, edges, sysVoltage, houseBatteryId);
  if (verdict.requiredCurrent <= 0) return verdict;

  const round = (value: number) => `${Math.round(value)} A`;
  const nodeIds = [...verdict.batteryIds, ...verdict.loadNodeIds];
  const basis = `Benötigt: ${round(verdict.requiredCurrent)}. `;
  const parts = [
    verdict.cableCanCarry === undefined
      ? 'Kabeltragfähigkeit: nicht bewertbar'
      : `Kabel kann ${verdict.cableCanCarry ? 'die Last tragen' : 'die Last NICHT tragen'} (I_z ${round(verdict.cableLimit!)})`,
    verdict.fuseSuitable === undefined
      ? 'Sicherung: nicht bewertbar'
      : `Sicherung ${verdict.fuseSuitable ? 'passend' : 'NICHT passend'} (I_n ${round(verdict.fuseLimit!)})`,
    verdict.batteryCanSupply === undefined
      ? 'Batterie: nicht bewertbar (BMS-Grenze fehlt)'
      : `Batterie kann die Last ${verdict.batteryCanSupply ? 'liefern' : 'NICHT liefern'} (BMS ${round(verdict.bmsLimit!)})`,
  ].join(' · ');

  const rejectedConstraints = verdict.notAssessable.filter((item) => item.startsWith('Bauteil „'));
  if (rejectedConstraints.length > 0) {
    collector.add({
      kind: 'load-exceeds-limit',
      severity: 'warning',
      ruleId: DESIGN_BUDGET_RULES.invalidConstraint,
      message: `${basis}${rejectedConstraints.join(' ')} Bitte korrigiere oder entferne die ungültige Grenzwert-Eingabe; sie wurde nicht für die Auslegung verwendet.`,
      edgeIds: verdict.edgeIds,
      nodeIds,
    });
  }

  if (verdict.bmsLimit === undefined) {
    collector.add({
      kind: 'load-exceeds-limit',
      severity: 'warning',
      ruleId: DESIGN_BUDGET_RULES.missingBms,
      message: `${basis}${parts}. Die Versorgung ist fachlich NICHT bewertbar — ein passendes Kabel ist kein Nachweis, dass die Batterie liefern kann.`,
      edgeIds: verdict.edgeIds,
      nodeIds,
    });
    collector.ask(
      'Wie hoch ist der maximal zulässige Dauerentladestrom des BMS (Datenblatt der Aufbaubatterie)? Ohne diese Angabe bleibt die Systemauslegung unbewertet.'
    );
  }

  if (!verdict.feasibility.assessable) {
    // BEFUND E-2: „nicht bewertbar" ist kein Freigabeschein. Vorher lief die
    // Last hier in den `else`-Zweig und erzeugte gar keinen Eintrag — bei
    // fehlender BMS-, Kabel- und Sicherungsgrenze stand die Auslegung damit
    // ohne jeden Hinweis da. Jetzt gibt es einen benannten Eintrag mit dem
    // nächsten Schritt; `assessment` ist `not-assessable`, nicht `ok`.
    collector.add({
      kind: 'load-exceeds-limit',
      severity: 'warning',
      ruleId: DESIGN_BUDGET_RULES.otherLimit,
      message: `${basis}${parts}. Es ist keine Belastbarkeitsgrenze hinterlegt — die Lieferfähigkeit ist NICHT bewertet. Trage den Dauerentladestrom des BMS, die Sicherungsgröße oder den Leiterquerschnitt ein, damit die Auslegung prüfbar wird.`,
      edgeIds: verdict.edgeIds,
      nodeIds,
    });
  } else if (!verdict.feasibility.feasible) {
    const limitedByBms = verdict.feasibility.limitedBy === 'bms';
    const limitingName = limitedByBms
      ? CURRENT_LIMIT_LABEL.bms
      : verdict.feasibility.limitedBy === 'unknown'
        ? 'unbekannte Grenze'
        : CURRENT_LIMIT_LABEL[verdict.feasibility.limitedBy];
    const remedies = verdict.remedies.length > 0 ? ` Lösungswege: ${verdict.remedies.join(' ')}` : '';
    collector.add({
      kind: 'load-exceeds-limit',
      // KRITISCH und damit freigabesperrend, wenn das BMS die kleinste Grenze
      // ist. Andere Grenzen (Kabel/Sicherung/70-mm²-Modellgrenze) sind bereits
      // über `fuseWarning` kritisch in der Live-Validierung verankert; hier
      // stehen sie als benannter Hinweis, damit das Budget vollständig bleibt
      // und kein zweiter, abweichender Schweregrad entsteht.
      severity: limitedByBms ? 'critical' : 'warning',
      ruleId: limitedByBms ? DESIGN_BUDGET_RULES.exceeded : DESIGN_BUDGET_RULES.otherLimit,
      message: `${limitedByBms ? 'Kritisch: ' : ''}${basis}Kleinste Grenze: ${limitingName} (${round(verdict.budget.allowedCurrent ?? 0)}). ${parts}. Das Gesamtsystem ist für diese Last NICHT geeignet — die Dimensionierung von Kabel und Sicherung ersetzt nicht die Lieferfähigkeit der Batterie.${remedies}`,
      edgeIds: verdict.edgeIds,
      nodeIds,
    });
  } else if (verdict.assessment === 'warning' && verdict.feasibility.limitedBy === 'bms') {
    collector.add({
      kind: 'load-exceeds-limit',
      severity: 'warning',
      ruleId: DESIGN_BUDGET_RULES.headroom,
      message: `${basis}${parts}. Ohne Reserve: ${verdict.feasibility.message}`,
      edgeIds: verdict.edgeIds,
      nodeIds,
    });
  }
  return verdict;
}
