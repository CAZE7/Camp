/**
 * lib/verify/ampacity.ts — PASS 3: Ampazität, Schutz und Selektivität.
 *
 * Der Kern dieses Passes ist die Normungleichung aus IEC 60364-4-43 §433.1:
 *
 *   (1)  I_b ≤ I_n ≤ I_z
 *   (2)  I_2 ≤ 1,45 · I_z
 *
 * mit
 *   I_b  Betriebsstrom der Leitung (aus `calculateEdgeCurrent` / `acCurrentA`,
 *        NICHT neu gerechnet — eine Autorität je Frage),
 *   I_n  Bemessungsstrom des wirksamen Schutzorgans,
 *   I_z  Belastbarkeit nach Korrekturfaktoren (`physics.effectiveAmpacityA`),
 *   I_2  konventioneller Auslösestrom des Schutzorgans (`deviceClasses`).
 *
 * Dazu kommen die Regeln, die im Modell KEINE Ungleichung, sondern eine
 * Existenz- oder Topologieaussage sind:
 *   - AMP-003: Leitungsabgangsschutz an der Quelle innerhalb 0,2 m,
 *   - AMP-004: Abschaltvermögen ≥ prospektiver Kurzschlussstrom,
 *   - AMP-005: Selektivität der Kaskade (I²t oder Verhältnis-Heuristik),
 *   - AMP-006: Leerrohr-Füllgrad.
 *
 * Grundsatz „No Silent Fallback“: Jede Zahl, die zur Entscheidung fehlt
 * (Querschnitt, Länge, Nennstrom, I_2, Abschaltvermögen), erzeugt ein
 * UNVERIFIABLE-Ereignis mit benannter Entität und Remediation. Es gibt keinen
 * Zweig, der bei fehlenden Daten »passt schon« sagt.
 */

import {
  DERATE_FACTOR,
  FUSE_MAX_UNPROTECTED_LENGTH_M,
  STANDARD_FUSE_SIZES,
  VDE_GROUP_FACTORS_MAX_N,
  VDE_SIZES,
  evaluateCableProtection,
  maxFuseForDisplay,
  selectFuseSize,
} from '../electrical';
import { formatDeDecimal, formatDeFixed } from '../formatDe';
import {
  FUSE_SPECS,
  FUSE_TYPE_LABELS,
  bankShortCircuitCurrentA,
  isFuseType,
  isFuseTypeRatedForCurrent,
} from '../shortCircuit';
import { createDcShortCircuitSolver } from '../electricalGraph/shortCircuitPath';
import {
  hasAcConverterTransferSwitchScope,
  hasExplicitAcConverterField,
  isAcConverterNodeType,
  isCombiAcConverterData,
} from '../domain/acConverter';
import { busbarRoleOf, isBusbarFused } from '../domain/connectionPolicy';
import type { Node } from '../domain/graph';
import { summarizeNodeThroughCurrent, type NodeThroughCurrentCable } from '../electricalGraph/currentFlow';
import { mm2 } from '../units';
import {
  VDE_CABLE_OUTER_DIAMETERS,
  VDE_CONDUIT_INNER_DIAMETERS,
  VDE_MAX_CONDUIT_FILL_PERCENT,
  calculateConduitFillPercent,
  recommendConduitType,
} from '../vde-standards';

import {
  bundledCircuitsFor,
  cableConditionsFor,
  dcReturnPairsFor,
  explicitBundledCircuitsFor,
  explicitCableConditionsFor,
  type PassContext,
} from './context';
import {
  breakingCapacityOf,
  conventionalOperatingCurrentI2,
  describeDevice,
  isOvercurrentProtection,
  maxVoltageVOf,
  type OvercurrentProtectionDevice,
} from './deviceClasses';
import { auditEvent, checkOrNotApplicable } from './events';
import { behaviorOf, cablesAt, labelOfNode } from './graph';
import { calculateCorrectedIz, effectiveAmpacityA, type AmpacityResult } from './physics';
import { cableIzFor, tableCableIzFor, type ResolvedCableConditions } from '../cableConditions';
import { countDistinctConduitCircuits } from '../conduitAssignments';
import type { AuditEventDetails } from './types';
import {
  cachedUpstreamChain,
  effectiveOvercurrentDevice,
  isAdjacentUpstreamNodeType,
  isSourceNode,
  protectionsOnCable,
  sortedCables,
  type OvercurrentPlacement,
  type UpstreamDevice,
} from './pathSearch';

import { SELECTIVITY_RATIO_HEURISTIC, selectivityByEnergy } from './physics';
import type { AuditEvent, CableModel, CheckResult, ProtectionPlacement } from './types';

/** Vergleichstoleranz der Ungleichungen (reine Fließkommagrenze, keine Toleranz auf die Norm). */
const EPSILON_A = 1e-9;

/** IEC 60364-4-43 §433.1 Bedingung (2) — der Faktor steht in der Norm selbst. */
export const I2_IZ_FACTOR = 1.45;

/** Leitungen dieses Trägers sind DC-/Solarleitungen (AC hat eigene Regeln). */
const isDcLike = (cable: CableModel): boolean => cable.carrier === 'dc' || cable.carrier === 'solar';

/** Kabelbezeichnung für Meldungen (Quelle → Ziel). */
function cableLabel(context: PassContext, cable: CableModel): string {
  return `${labelOfNode(context.graph, cable.from.nodeId)} → ${labelOfNode(context.graph, cable.to.nodeId)}`;
}

/** Nächster größerer Normquerschnitt (oder null, wenn es keinen gibt). */
function nextCrossSectionFor(currentMm2: number): number | null {
  for (const size of VDE_SIZES) {
    if (size > currentMm2) return size;
  }
  return null;
}

/**
 * Auswege, wenn der Strom größer ist als das, was die Normreihe bis zum
 * größten Querschnitt unter den angesetzten Korrekturfaktoren tragen kann.
 *
 * Genau die drei Hebel, die AUDIT ELE-002 als EXPECTED BEHAVIOR für die
 * thermische Sättigung vorgibt (Parallelleitung / höhere Systemspannung /
 * Lastverlagerung). Vorher stand hier nur „Betriebsstrom senken oder Leitung
 * aufteilen" — ohne Zielwert und ohne einen der drei Wege zu benennen.
 *
 * Bewusst KEINE Parallelrechnung (n × A, Strom je Leiter) und kein
 * umgerechneter Zielwert: Das Modell führt parallel geführte Leiter nicht als
 * eine Leitung, eine ausgerechnete Zahl wäre eine Angabe ohne Gegenstand im
 * Plan (Regel M). Deshalb wird benannt, welcher Nachweis vor dem Umbau zu
 * führen ist — nicht sein Ergebnis. Die Bedingungen für Parallelleiter
 * (gleiche Länge, gleicher Querschnitt, gemeinsame Absicherung) sind wörtlich
 * die aus AUDIT ELE-002 (NORM/SOURCE), kein eigenes Normzitat.
 */
function structuralRemedy(): string {
  return (
    `dann muss die Last selbst kleiner werden: Systemspannung erhöhen (doppelte Spannung halbiert den Strom ` +
    `für dieselbe Leistung), große Verbraucher auf einen eigenen, höher gespannten Strang verlagern oder die ` +
    `Leitung in mehrere parallele Abgänge aufteilen — gleiche Länge, gleicher Querschnitt, gemeinsame ` +
    `Absicherung; dieser Prüflauf rechnet parallele Leiter nicht als eine Leitung, ihr Nachweis gehört vor ` +
    `dem Umbau geführt.`
  );
}

/**
 * Remediation, wenn I_b > I_z: Querschnitt erhöhen ODER Laststrom senken.
 *
 * Obergrenze für „Betriebsstrom senken" ist in BEIDEN Zweigen I_z (die
 * angesetzte Belastbarkeit) — nicht die Sicherungsstufe. Die alte Fassung
 * nannte `maxFuseForDisplay(nächster Querschnitt)`: Die Norm-Sicherung liegt
 * unter I_z (z. B. 35 mm² → I_z 77,7 A, aber Sicherungsstufe 63 A), also
 * wurde ein schärferer Zielwert ausgegeben als die Normungleichung verlangt.
 *
 * @param izA       angesetzte Belastbarkeit des GEPRÜFTEN Kabels.
 * @param izNextA   angesetzte Belastbarkeit des vorgeschlagenen Querschnitts
 *   (derselbe Rechenweg wie beim geprüften Kabel — `effectiveAmpacityA`),
 *   `null`, wenn der Vorschlag nicht in der Belastbarkeitstabelle steht.
 */
function remedyForAmpacity(
  currentA: number,
  currentMm2: number,
  izA: number,
  izNextA: number | null
): string {
  const needed = nextCrossSectionFor(currentMm2);
  if (needed === null || izNextA === null) {
    return (
      `Betriebsstrom auf ≤ ${formatDeFixed(izA, 1)} A senken — mehr trägt ${formatDeDecimal(currentMm2)} mm² unter den angesetzten ` +
      `Korrekturfaktoren nicht, und ${formatDeDecimal(currentMm2)} mm² ist der größte Querschnitt der Auslegungstabelle ` +
      `(Sicherungsstufe höchstens ${maxFuseForDisplay(currentMm2)} A). Reicht das nicht, ` +
      `${structuralRemedy()}`
    );
  }
  return (
    `Querschnitt ${formatDeDecimal(currentMm2)} mm² → ${formatDeDecimal(needed)} mm² erhöhen (trägt dann I_z = ${formatDeFixed(izNextA, 1)} A, ` +
    `Sicherungsstufe bis ${maxFuseForDisplay(needed)} A) oder Betriebsstrom auf ≤ ${formatDeFixed(izA, 1)} A senken ` +
    `(I_z des verlegten ${formatDeDecimal(currentMm2)} mm²).`
  );
}

/**
 * Remediation, wenn I_n > I_z: kleinere Sicherung ODER größerer Querschnitt.
 *
 * Der Vorschlag braucht I_b. Ohne ihn empfahl die alte Fassung pauschal
 * „Sicherung auf ≤ FUSE_MAP[Querschnitt] A verringern" — bei I_b = 158,7 A auf
 * 70 mm² also „Sicherung auf ≤ 100 A". Damit wäre I_b > I_n gebrochen:
 * dieselbe Bedingung (1) des §433.1, die diese Karte gerade prüft, und im
 * Betrieb eine auslösende Anlage. Eine Abhilfe, die den Befund gegen einen
 * anderen tauscht, ist keine.
 */
function remedyForFuseLargerThanAmpacity(
  ibA: number,
  crossSectionMm2: number,
  izA: number,
  izNextA: number | null = null
): string {
  const maxFuse = maxFuseForDisplay(crossSectionMm2);
  const candidateFuse = STANDARD_FUSE_SIZES.find(
    (size) => size + EPSILON_A >= ibA && size <= izA + EPSILON_A
  );
  if (candidateFuse !== undefined && candidateFuse <= maxFuse) {
    return (
      `Sicherung auf ${candidateFuse} A verringern — kleinste Normstufe, die ` +
      `I_b = ${formatDeFixed(ibA, 1)} A trägt und mit I_n ≤ I_z = ${formatDeFixed(izA, 1)} A vereinbar ist ` +
      `(zulässig bis ${Math.min(maxFuse, Math.floor(izA + EPSILON_A))} A).`
    );
  }
  const needed = nextCrossSectionFor(crossSectionMm2);
  if (needed !== null && izNextA !== null && izNextA + EPSILON_A >= ibA) {
    return (
      `Querschnitt ${formatDeDecimal(crossSectionMm2)} mm² → ${formatDeDecimal(needed)} mm² erhöhen (trägt dann I_z = ${formatDeFixed(izNextA, 1)} A), ` +
      `da zwischen Betriebsstrom I_b = ${formatDeFixed(ibA, 1)} A und I_z = ${formatDeFixed(izA, 1)} A keine Norm-Sicherungsstufe liegt.`
    );
  }
  return (
    `Eine kleinere Sicherung löst diesen Fall nicht: I_b = ${formatDeFixed(ibA, 1)} A liegt bereits über ` +
    `I_z = ${formatDeFixed(izA, 1)} A, und I_n muss ≥ I_b und ≤ I_z sein — Bedingung (1) ist für diese Leitung ` +
    `nicht erfüllbar. Eine Sicherung ≤ ${maxFuse} A würde im Normalbetrieb auslösen und den Befund nur ` +
    `auf I_b > I_n verschieben; ${structuralRemedy()}`
  );
}

/** Vorgelagertes Organ, das wirklich gegen Überstrom schützt (RCD fällt heraus). */
type OvercurrentUpstream = { entry: UpstreamDevice; device: OvercurrentProtectionDevice };

/**
 * Typprädikat über das GESAMTE Kettenglied: `isOvercurrentProtection` verengt
 * `placement.device` nicht, wenn es als Callback über `entry` läuft — die
 * Verengung muss am zurückgegebenen Typ hängen, nicht an einem Argument.
 */
function isOvercurrentUpstream(entry: UpstreamDevice): entry is UpstreamDevice & {
  placement: OvercurrentPlacement;
} {
  return isOvercurrentProtection(entry.placement.device);
}

/**
 * Obergrenze für den Nennstrom eines VORGELAGERTEN Schutzorgans — `null`,
 * wenn sie nicht bestimmbar ist.
 *
 * Sitzt das Organ in einer Leitung (`fuseSize` auf einer Kante), begrenzt
 * deren angesetzte Belastbarkeit I_z den Nennstrom: AMP-001 verlangt
 * I_n ≤ I_z für genau diese Leitung. Sitzt es als eigener Knoten
 * (Sicherungskasten) in Reihe, gibt es keine Leitung, die diesem Organ
 * zugeordnet wäre — dann ist die Grenze unbekannt und wird nicht erfunden.
 */
function upstreamRatingCeilingA(context: PassContext, entry: UpstreamDevice): number | null {
  if (entry.placement.host !== 'edge-data') return null;
  const cable = context.graph.cableById.get(entry.hostId);
  if (!cable) return null;
  const ampacity = ampacityOf(context, cable);
  if (ampacity === null) return null;
  return maxFuseForDisplay(cable.crossSectionMm2 ?? 0);
}

/**
 * Vorgabe für die Selektivitäts-Abhilfe: Nennstrom, den das vorgelagerte Organ
 * für das Verhältnis ≥ 1,6:1 bräuchte — gekappt an dem, was seine eigene
 * Leitung zulässt.
 *
 * Der unkapierte Wert war eine selbstzerstörende Vorgabe: Bei 100 A/100 A auf
 * einer 70-mm²-Kaskade stand dort „Vorgelagertes Schutzorgan auf ≥ 160,0 A
 * vergrößern" — 160 A über I_z = 120,4 A derselben Leitung, also genau der
 * AMP-001-Befund (I_n > I_z), den der Nutzer im selben Report bereits hat.
 * Eine Abhilfe, die einen kritischen Befund erzeugt, um einen anderen zu
 * schließen, ist keine.
 */
type SelectivityTarget =
  | { kind: 'raise'; ratingA: number }
  | { kind: 'capped'; ratingA: number; ceilingA: number }
  | { kind: 'unknown-ceiling'; ratingA: number };

function selectivityTargetA(downstreamA: number, ceilingA: number | null): SelectivityTarget {
  const needed = downstreamA * SELECTIVITY_RATIO_HEURISTIC;
  if (ceilingA === null) return { kind: 'unknown-ceiling', ratingA: needed };
  if (needed <= ceilingA + EPSILON_A) return { kind: 'raise', ratingA: needed };
  return { kind: 'capped', ratingA: needed, ceilingA };
}

/** Abhilfe-Text zur Selektivitätsvorgabe (beide Richtungen der Kaskade). */
function selectivityRemedy(target: SelectivityTarget): string {
  const prove = 'oder Hersteller-Selektivitätstabelle für dieses Paar nachweisen';
  switch (target.kind) {
    case 'raise':
      return (
        `Vorgelagerte Sicherung auf mindestens ${formatDeFixed(target.ratingA, 1)} A vergrößern ` +
        `(Verhältnis mindestens ${formatDeFixed(SELECTIVITY_RATIO_HEURISTIC, 1)}:1) ${prove}.`
      );
    case 'capped':
      return (
        `Über den Nennstrom ist diese Kaskade nicht selektiv zu bekommen: mindestens ${formatDeFixed(target.ratingA, 1)} A ` +
        `wären für das Verhältnis ${formatDeFixed(SELECTIVITY_RATIO_HEURISTIC, 1)}:1 nötig, die Leitung des ` +
        `vorgelagerten Schutzorgans lässt aber höchstens ${target.ceilingA} A zu ` +
        `(der Nennstrom darf die zulässige Strombelastbarkeit nicht übersteigen). ` +
        `Das nachgelagerte Schutzorgan auf höchstens ${formatDeFixed(target.ceilingA / SELECTIVITY_RATIO_HEURISTIC, 1)} A ` +
        `verkleinern (den Betriebsstrom dabei nicht unterschreiten), den Querschnitt der vorgelagerten Leitung erhöhen ${prove}.`
      );
    case 'unknown-ceiling':
      return (
        `Vorgelagerte Sicherung auf mindestens ${formatDeFixed(target.ratingA, 1)} A vergrößern ` +
        `(Verhältnis mindestens ${formatDeFixed(SELECTIVITY_RATIO_HEURISTIC, 1)}:1) — die Leitung, auf der dieses Organ ` +
        `sitzt, ist hier nicht zugeordnet, ihre Belastbarkeitsgrenze wurde deshalb nicht mitgeprüft; ` +
        `dass der Nennstrom die zulässige Strombelastbarkeit dieser Zuleitung nicht übersteigt, ist gesondert nachzuweisen — ${prove}.`
      );
    default: {
      const exhaustive: never = target;
      throw new RangeError(`selectivityRemedy: unbekannter Zieltyp ${String(exhaustive)}`);
    }
  }
}

/**
 * Herkunft des angesetzten Faktors — Reportpflicht.
 *
 * Die Engine setzt `min(DERATE_FACTOR, f₁·f₂)` (`physics.effectiveAmpacityA`).
 * Sind Umgebung und Häufung auf Referenz (f₁ = f₂ = 1,000), entscheidet die
 * Planer-Pauschale — im Report stand dann „Basis 172 A × 0.700; f₁ = 1.000,
 * f₂ = 1.000" ohne ein Wort dazu, woher die 0,700 kommen. 172 × 1 × 1 = 120,4
 * liest sich wie ein Rechenfehler, ist aber die dokumentierte Modellannahme
 * (AUDIT ELE-001: EINE Iz-Wahrheit für Dimensionierung und Sicherungsgrenze).
 */
function deratingExplanation(result: ReturnType<typeof effectiveAmpacityA>): string {
  const physics = result.ambientFactor * result.groupingFactor;
  if (Math.abs(result.combinedFactor - DERATE_FACTOR) <= 1e-12 && physics > DERATE_FACTOR + 1e-12) {
    return (
      ` — der Faktor ${formatDeFixed(DERATE_FACTOR, 3)} ist die pauschale Planer-Abminderung: ` +
      `Umgebungstemperatur und Häufung liegen auf Tabellenreferenz, ` +
      `die Pauschale ist hier der strengere Wert`
    );
  }
  return '';
}

/**
 * Zulässige Belastbarkeit I_z einer Leitung unter den Annahmen des Laufs.
 * `null`, wenn der Querschnitt fehlt oder nicht in der Tabelle steht.
 */
function ampacityAt(
  crossSectionMm2: number | null,
  conditions: Parameters<typeof effectiveAmpacityA>[1]
): ReturnType<typeof effectiveAmpacityA> | null {
  if (crossSectionMm2 === null) return null;
  try {
    return effectiveAmpacityA(crossSectionMm2, conditions);
  } catch {
    return null;
  }
}

/**
 * P0-3: Eine Leitung mit eigenen Verlegebedingungen wird gegen IHRE I_z
 * geprüft, nicht gegen die globale Laufannahme. Sonst dimensioniert AutoWire
 * für 60 °C, während AMP-001 weiterhin mit 0,7 · Tabelle „grün" meldet.
 */
function ampacityFromConditions(
  crossSectionMm2: number,
  conditions: ResolvedCableConditions
): AmpacityResult | null {
  try {
    const result = cableIzFor(crossSectionMm2, conditions);
    return {
      izA: result.correctedIz,
      baseAmpacityA: result.baseIz,
      ambientFactor: result.ambientFactor,
      groupingFactor: result.groupingFactor,
      combinedFactor: result.correctedIz / result.baseIz,
      // Ein Datenblattwert ist KEINE „Physik-Korrektur" der B2-Tabelle:
      // sonst stünde im Bericht eine Herstellerangabe als Rechenergebnis.
      basis:
        conditions.assessment === 'manufacturer-data'
          ? 'manufacturer-data'
          : conditions.assessment === 'reference-model'
            ? 'plan-model-pauschale'
            : 'plan-model-und-physik',
    };
  } catch {
    return null;
  }
}

function ampacityOf(context: PassContext, cable: CableModel): AmpacityResult | null {
  if (cable.crossSectionMm2 === null) return null;
  const resolution = cableConditionsFor(context, cable.edgeId);
  if (resolution.kind === 'resolved')
    return ampacityFromConditions(cable.crossSectionMm2, resolution.conditions);
  if (resolution.kind === 'invalid') return null;
  return ampacityAt(cable.crossSectionMm2, {
    ambientC: context.options.ampacity.ambientC,
    insulation: context.options.ampacity.insulation,
    bundledCircuits: bundledCircuitsFor(context, cable.edgeId),
  });
}

/**
 * Strukturierte Details für AMP-001-Befunde (Auftrag §14): Ib/In/Iz,
 * die contributors des Strommodells und die volle Iz-Faktoren-Aufschlüsselung.
 * Basis ist `calculateCorrectedIz` — dieselbe Rechnung wie `ampacityOf`,
 * aber mit benannten Faktoren (keine Doppelberechnung, nur dieselben Inputs).
 */
function ibInIzDetails(
  context: PassContext,
  cable: CableModel,
  ampacity: ReturnType<typeof effectiveAmpacityA> | null,
  inA: number | null
): AuditEventDetails {
  const explanation = cable.currentExplanation;
  const details: AuditEventDetails = {
    ibA: cable.currentA,
    inA,
    izA: ampacity?.izA ?? null,
  };
  if (explanation) {
    details.calculationMethod = explanation.calculationMethod;
    if (explanation.contributingLoads.length > 0) {
      details.contributors = explanation.contributingLoads.map((entry) => ({
        componentId: entry.componentId,
        label: entry.label,
        role: entry.role,
        contribution: entry.contribution,
      }));
    }
    if (explanation.assumptions.length > 0) details.assumptions = [...explanation.assumptions];
  }
  if (ampacity && cable.crossSectionMm2 !== null) {
    try {
      const own = cableConditionsFor(context, cable.edgeId);
      const breakdown =
        own.kind === 'resolved'
          ? cableIzFor(cable.crossSectionMm2, own.conditions)
          : calculateCorrectedIz(cable.crossSectionMm2, {
              ambientC: context.options.ampacity.ambientC,
              insulation: context.options.ampacity.insulation,
              bundledCircuits: bundledCircuitsFor(context, cable.edgeId),
            });
      details.izBreakdown = {
        baseIz: breakdown.baseIz,
        ambientFactor: breakdown.ambientFactor,
        groupingFactor: breakdown.groupingFactor,
        installationFactor: breakdown.installationFactor,
        plannerSafetyFactor:
          'plannerFactor' in breakdown ? breakdown.plannerFactor : breakdown.plannerSafetyFactor,
        correctedIz: breakdown.correctedIz,
        explanation: breakdown.explanation,
      };
    } catch {
      // Querschnitt nicht in der Tabelle — izBreakdown bleibt weg (izA ist null).
    }
  }
  return details;
}

/**
 * Angesetzte Belastbarkeit des NÄCHSTEN größeren Normquerschnitts — unter
 * denselben Bedingungen wie das geprüfte Kabel (Umgebung, Isolierstoff,
 * Häufung). Ohne ihn kann die Abhilfe nur raten, was ein dickerer Leiter
 * hier tatsächlich tragen würde; `null`, wenn es keine größere Stufe gibt
 * oder der Vorschlag nicht in der Belastbarkeitstabelle steht.
 */
function ampacityOfNextCrossSection(context: PassContext, cable: CableModel): number | null {
  const next = cable.crossSectionMm2 === null ? null : nextCrossSectionFor(cable.crossSectionMm2);
  const own = cableConditionsFor(context, cable.edgeId);
  if (own.kind === 'invalid') return null;
  if (own.kind === 'resolved' && next !== null) {
    try {
      return tableCableIzFor(next, own.conditions).correctedIz;
    } catch {
      return null;
    }
  }
  const result = ampacityAt(next, {
    ambientC: context.options.ampacity.ambientC,
    insulation: context.options.ampacity.insulation,
    bundledCircuits: bundledCircuitsFor(context, cable.edgeId),
  });
  return result?.izA ?? null;
}

type GoverningOvercurrentResolution =
  | { kind: 'direct'; placement: OvercurrentPlacement }
  | { kind: 'paired'; placement: OvercurrentPlacement; pairedPositiveEdgeIds: readonly string[] }
  | { kind: 'reference-tie' }
  | { kind: 'missing-positive' }
  | { kind: 'unmatched-return' }
  | { kind: 'ambiguous-return'; pairedPositiveEdgeIds: readonly string[] }
  | { kind: 'none' };

function isNegativeDcReturnCable(cable: CableModel): boolean {
  return cable.carrier === 'dc' && cable.from.polarity === 'negative' && cable.to.polarity === 'negative';
}

/**
 * Bestimmt das wirksame Überstrom-Schutzorgan einer Leitung für AMP-001 und
 * AMP-002. Für unabgesicherte DC-Minus-Rückleiter wird das Schutzorgan über
 * den gemeinsamen Rückleiter-Resolver (`dcReturnPairsFor`) aus der gepaarten
 * Plus-Zuleitung ermittelt. Reine, stromlose Masse-/Referenzverbindungen
 * (`ground` mit `I_b = 0`) bleiben ausgenommen; offene oder mehrdeutige
 * Rückleiter liefern einen expliziten Zustand für Regel M (`UNVERIFIABLE`).
 */
function resolveGoverningOvercurrentDevice(
  context: PassContext,
  cable: CableModel,
  chain: ReturnType<typeof cachedUpstreamChain>,
  allowUpstreamCable: boolean
): GoverningOvercurrentResolution {
  const direct = effectiveOvercurrentDevice(cable, chain, allowUpstreamCable);
  if (direct) return { kind: 'direct', placement: direct };

  if (isNegativeDcReturnCable(cable)) {
    const pair = dcReturnPairsFor(context).byNegativeEdgeId.get(cable.edgeId);
    const isNonCurrentGroundTie =
      pair?.isGroundTie === true && (cable.currentA === null || cable.currentA <= EPSILON_A);
    if (isNonCurrentGroundTie) {
      return { kind: 'reference-tie' };
    }
    if (!pair || pair.reason === 'unmatched' || pair.isGroundTie) {
      return { kind: 'unmatched-return' };
    }
    if (pair.reason === 'ambiguous') {
      return { kind: 'ambiguous-return', pairedPositiveEdgeIds: pair.positiveEdgeIds };
    }

    const distinctDevices = new Map<string, OvercurrentPlacement>();
    for (const posEdgeId of pair.positiveEdgeIds) {
      const posCable = context.graph.cableById.get(posEdgeId);
      if (!posCable) continue;
      const posChain = cachedUpstreamChain(context, posCable);
      const posUpstreamIsMainSwitch = isAdjacentUpstreamNodeType(
        context.graph,
        posCable,
        posChain,
        'mainSwitch'
      );
      const posEffective = effectiveOvercurrentDevice(posCable, posChain, posUpstreamIsMainSwitch);
      if (!posEffective) continue;
      const key = `${posEffective.host}:${posEffective.hostId}:${posEffective.device.ratedCurrentA}`;
      if (!distinctDevices.has(key)) {
        distinctDevices.set(key, posEffective);
      }
    }

    if (distinctDevices.size === 0) {
      return { kind: 'unmatched-return' };
    }
    if (distinctDevices.size > 1) {
      // Auf derselben eindeutigen Plus-Reihenkette (z. B. Inline-Sicherung auf
      // Batterie-Zuleitung unmittelbar vor einem Sicherungs-Knoten identischer
      // Nennung/Kennlinie wie im EBL-Retrofit) gelten elektrisch identische
      // Schutzorgane als eindeutig bestimmbar — unterschiedliche Nennströme
      // oder I_2-Werte bleiben strikt `ambiguous-return` (Regel M).
      const electricalSignatures = new Set(
        [...distinctDevices.values()].map((p) => {
          const subtype =
            p.device.type === 'mcb'
              ? (p.device.characteristic ?? 'mcb')
              : `${p.device.productClass ?? 'none'}:${p.device.variant ?? 'none'}`;
          return `${p.device.type}:${p.device.ratedCurrentA}:${p.device.i2A ?? 'null'}:${subtype}`;
        })
      );
      if (electricalSignatures.size > 1) {
        return { kind: 'ambiguous-return', pairedPositiveEdgeIds: pair.positiveEdgeIds };
      }
      const preferred =
        [...distinctDevices.values()].find((p) => p.host === 'node') ?? [...distinctDevices.values()][0]!;
      return { kind: 'paired', placement: preferred, pairedPositiveEdgeIds: pair.positiveEdgeIds };
    }
    const placement = [...distinctDevices.values()][0]!;
    return { kind: 'paired', placement, pairedPositiveEdgeIds: pair.positiveEdgeIds };
  }

  if (cable.from.polarity === 'positive' || cable.to.polarity === 'positive') {
    return { kind: 'missing-positive' };
  }
  return { kind: 'none' };
}

function describeEffectiveHost(
  context: PassContext,
  effective: OvercurrentPlacement,
  isPairedReturn: boolean
): string {
  if (effective.host === 'node') {
    return isPairedReturn
      ? `über das gepaarte Plus-Schutzorgan im Bauteil „${labelOfNode(context.graph, effective.hostId)}“`
      : `im Bauteil „${labelOfNode(context.graph, effective.hostId)}“`;
  }
  return isPairedReturn
    ? `über das gepaarte Plus-Schutzorgan auf Leitung „${effective.hostId}“`
    : `auf Leitung „${effective.hostId}“`;
}

// ============================================================================
// AMP-001 — I_b ≤ I_n ≤ I_z
// ============================================================================

export function checkIbInIz(context: PassContext): CheckResult {
  const ruleId = 'AMP-001-ib-in-iz' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;

  for (const cable of sortedCables(context.graph)) {
    const entity = { kind: 'edge' as const, id: cable.edgeId };
    const label = cableLabel(context, cable);

    // P0-3: ungültige Verlegebedingungen sind eine Datenlücke, kein stiller
    // Rückfall auf 30 °C — sonst wäre die Prüfung „grün" mit falscher Basis.
    const conditionResolution = cableConditionsFor(context, cable.edgeId);
    if (conditionResolution.kind === 'invalid') {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Kabel ${label}: Verlegebedingungen sind ungültig (${conditionResolution.message}) — I_z ist nicht bewertbar.`,
          autoFixRemedy:
            'Im Kabel-Inspektor Temperatur (unterhalb der Grenzleitertemperatur), Häufung (1…9) und Leitungstyp prüfen.',
        })
      );
      continue;
    }

    if (conditionResolution.kind === 'none') {
      const effectiveBundled = bundledCircuitsFor(context, cable.edgeId);
      if (!Number.isInteger(effectiveBundled) || effectiveBundled > VDE_GROUP_FACTORS_MAX_N) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: `Kabel ${label}: Häufung n = ${effectiveBundled} überschreitet das Tabellenmaximum (${VDE_GROUP_FACTORS_MAX_N} Stromkreise) — I_z ist ohne Herstellerangabe (manufacturerIzA) nicht bewertbar.`,
            autoFixRemedy:
              'Stromkreise auf mehrere Leerrohre aufteilen (höchstens 9 belastete Stromkreise je Rohr) oder Datenblatt-I_z im Kabel-Inspektor eintragen.',
          })
        );
        continue;
      }
    }

    if (cable.crossSectionMm2 === null) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Kabel ${label}: Querschnitt fehlt — I_z ist nicht bestimmbar, die Leitung ist damit nicht bewertbar.`,
          autoFixRemedy:
            'Querschnitt in mm² im Kabel-Inspektor eintragen (Normreihe 1,5/2,5/4/6/10/16/25/35/50/70 mm²).',
        })
      );
      continue;
    }

    const ampacity = ampacityOf(context, cable);
    if (ampacity === null) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Kabel ${label}: Querschnitt ${cable.crossSectionMm2} mm² steht nicht in der Belastbarkeitstabelle — kein Tabellenwert, keine Aussage.`,
          autoFixRemedy:
            'Querschnitt auf einen Normquerschnitt der Auslegungstabelle ändern (kein geratener Zwischenwert).',
        })
      );
      continue;
    }

    const ib = cable.currentA;
    if (ib === null) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Kabel ${label}: Betriebsstrom I_b ist nicht bestimmbar (weder Leistung noch Strom am Ziel deklariert).`,
          autoFixRemedy: 'Leistung (W) oder Strom (A) des Verbrauchers am Kabelende eintragen.',
        })
      );
      continue;
    }

    evaluated += 1;

    // Die Koordination I_b ≤ I_n ≤ I_z wird GENAU EINMAL entschieden
    // (`evaluateCableProtection`, lib/electrical.ts — Auftrag Phase 7). Die
    // Meldungen unten bleiben unverändert; sie übersetzen nur noch das Urteil
    // in Remediation und Anzeigetext.
    const verdict = evaluateCableProtection({
      ib,
      in: null,
      iz: ampacity.izA,
    });

    if (verdict.violations.includes('ib-over-iz')) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          calculatedValue: ib,
          allowedLimit: ampacity.izA,
          unit: 'A',
          details: ibInIzDetails(context, cable, ampacity, null),
          message: `Kabel ${label}: I_b = ${formatDeFixed(ib, 1)} A überschreitet die korrigierte Belastbarkeit I_z = ${formatDeFixed(ampacity.izA, 1)} A (Basis ${formatDeDecimal(ampacity.baseAmpacityA)} A × ${formatDeFixed(ampacity.combinedFactor, 3)}; f₁ = ${formatDeFixed(ampacity.ambientFactor, 3)}, f₂ = ${formatDeFixed(ampacity.groupingFactor, 3)})${deratingExplanation(ampacity)}.`,
          autoFixRemedy: remedyForAmpacity(
            ib,
            cable.crossSectionMm2,
            ampacity.izA,
            ampacityOfNextCrossSection(context, cable)
          ),
        })
      );
    }

    const chain = cachedUpstreamChain(context, cable);
    const upstreamIsMainSwitch = isAdjacentUpstreamNodeType(context.graph, cable, chain, 'mainSwitch');
    const resolved = resolveGoverningOvercurrentDevice(context, cable, chain, upstreamIsMainSwitch);
    if (resolved.kind !== 'direct' && resolved.kind !== 'paired') {
      if (resolved.kind === 'missing-positive') {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: `Kabel ${label}: kein Überstrom-Schutzorgan gefunden — I_n ist nicht bestimmbar (I_b ≤ I_z wurde dennoch geprüft). Die fehlende Absicherung an der Quelle wird separat gemeldet.`,
            autoFixRemedy:
              'Sicherung bzw. Schutzschalter in die Leitung setzen (Nennstrom mindestens so hoch wie der Betriebsstrom und höchstens so hoch wie die zulässige Strombelastbarkeit) oder die Leitung an ein vorhandenes, passend bemessenes Schutzorgan anschließen.',
          })
        );
      } else if (resolved.kind === 'ambiguous-return') {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: `Kabel ${label}: negativer DC-Rückleiter lässt sich nicht eindeutig einem einzelnen Plus-Schutzorgan zuordnen — I_n ist nicht prüfbar (Regel M).`,
            autoFixRemedy:
              'Rückleiter eindeutig einem geschützten Plus-Stromkreis zuordnen (z. B. über gemeinsame Minus-Sammelschiene/Shunt oder getrennte Rückleiter je Stromkreis).',
          })
        );
      } else if (resolved.kind === 'unmatched-return') {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: `Kabel ${label}: kein Überstrom-Schutzorgan über eine gepaarte Plus-Leitung identifizierbar — I_n ist nicht bestimmbar (I_b ≤ I_z wurde dennoch geprüft).`,
            autoFixRemedy:
              'Zugehörige Plus-Leitung vollständig verbinden und mit einem passenden Überstrom-Schutzorgan absichern.',
          })
        );
      }
      continue;
    }

    const effective = resolved.placement;
    const isPairedReturn = resolved.kind === 'paired';
    const hostDescription = describeEffectiveHost(context, effective, isPairedReturn);

    const device = effective.device;
    if (!(device.ratedCurrentA > 0)) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Kabel ${label}: das Schutzorgan (${describeDevice(device)}) hat keinen Nennstrom — ohne I_n ist die Ungleichung nicht prüfbar.`,
          autoFixRemedy:
            'Bemessungsstrom des Schutzorgans eintragen (Sicherungskasten: Nennstrom, Kabel: Sicherungsgröße).',
        })
      );
      continue;
    }

    const protectionVerdict = evaluateCableProtection({
      ib,
      in: device.ratedCurrentA,
      iz: ampacity.izA,
    });

    if (protectionVerdict.violations.includes('ib-over-in')) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          calculatedValue: ib,
          allowedLimit: device.ratedCurrentA,
          unit: 'A',
          equation: 'I_b ≤ I_n ≤ I_z (hier: I_b > I_n)',
          details: ibInIzDetails(context, cable, ampacity, device.ratedCurrentA),
          message: `Kabel ${label}: Betriebsstrom I_b = ${formatDeFixed(ib, 1)} A liegt über dem Nennstrom I_n = ${formatDeDecimal(device.ratedCurrentA)} A des wirksamen Schutzorgans (${describeDevice(device)}) ${hostDescription}.`,
          autoFixRemedy: `Schutzorgan mit einem Nennstrom von mindestens ${formatDeFixed(ib, 1)} A einsetzen (Vorschlag ${selectFuseSize(ib, cable.crossSectionMm2)} A), sofern dieser Nennstrom die zulässige Strombelastbarkeit von ${formatDeFixed(ampacity.izA, 1)} A nicht übersteigt — sonst Querschnitt erhöhen.`,
        })
      );
    }

    if (protectionVerdict.violations.includes('in-over-iz')) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          calculatedValue: device.ratedCurrentA,
          allowedLimit: ampacity.izA,
          unit: 'A',
          equation: 'I_b ≤ I_n ≤ I_z (hier: I_n > I_z)',
          details: ibInIzDetails(context, cable, ampacity, device.ratedCurrentA),
          message: isPairedReturn
            ? `Kabel ${label}: Nennstrom I_n = ${formatDeDecimal(device.ratedCurrentA)} A des Schutzorgans (${describeDevice(device)}) ${hostDescription} liegt über der Leitungsbelastbarkeit I_z = ${formatDeFixed(ampacity.izA, 1)} A.`
            : `Kabel ${label}: Nennstrom I_n = ${formatDeDecimal(device.ratedCurrentA)} A des Schutzorgans liegt über der Leitungsbelastbarkeit I_z = ${formatDeFixed(ampacity.izA, 1)} A.`,
          autoFixRemedy: remedyForFuseLargerThanAmpacity(
            ib,
            cable.crossSectionMm2,
            ampacity.izA,
            ampacityOfNextCrossSection(context, cable)
          ),
        })
      );
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// AMP-002 — I_2 ≤ 1,45 · I_z
// ============================================================================

export function checkI2VsIz(context: PassContext): CheckResult {
  const ruleId = 'AMP-002-i2-vs-iz' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;

  for (const cable of sortedCables(context.graph)) {
    // Nur das WIRKSAME Organ dieses Leiterabschnitts wird gegen dessen
    // Belastbarkeit geprüft (eigene Leitung, sonst das nächstgelegene
    // vorgelagerte) — sonst würde ein zusätzliches Organ am Leitungsanfang die
    // nachgelagerte Leitung doppelt bewerten (Fehlalarm).
    const chain = cachedUpstreamChain(context, cable);
    const upstreamIsMainSwitch = isAdjacentUpstreamNodeType(context.graph, cable, chain, 'mainSwitch');
    const resolved = resolveGoverningOvercurrentDevice(context, cable, chain, upstreamIsMainSwitch);
    if (resolved.kind !== 'direct' && resolved.kind !== 'paired') continue;
    const placement = resolved.placement;
    const isPairedReturn = resolved.kind === 'paired';
    const hostDescription = describeEffectiveHost(context, placement, isPairedReturn);
    const entity = { kind: 'edge' as const, id: cable.edgeId };
    const label = cableLabel(context, cable);

    // P0-3: dieselbe Datenlücke wie in AMP-001 — die Meldung darf nicht
    // fälschlich „Querschnitt fehlt" behaupten, wenn die Verlegebedingung
    // ungültig ist.
    const conditionResolution = cableConditionsFor(context, cable.edgeId);
    if (conditionResolution.kind === 'invalid') {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Kabel ${label}: Verlegebedingungen sind ungültig (${conditionResolution.message}) — I_z ist nicht bewertbar.`,
          autoFixRemedy:
            'Im Kabel-Inspektor Temperatur (unterhalb der Grenzleitertemperatur), Häufung (1…9) und Leitungstyp prüfen.',
        })
      );
      continue;
    }

    if (conditionResolution.kind === 'none') {
      const effectiveBundled = bundledCircuitsFor(context, cable.edgeId);
      if (!Number.isInteger(effectiveBundled) || effectiveBundled > VDE_GROUP_FACTORS_MAX_N) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: `Kabel ${label}: Häufung n = ${effectiveBundled} überschreitet das Tabellenmaximum (${VDE_GROUP_FACTORS_MAX_N} Stromkreise) — I_z ist ohne Herstellerangabe (manufacturerIzA) nicht bewertbar.`,
            autoFixRemedy:
              'Stromkreise auf mehrere Leerrohre aufteilen (höchstens 9 belastete Stromkreise je Rohr) oder Datenblatt-I_z im Kabel-Inspektor eintragen.',
          })
        );
        continue;
      }
    }

    {
      const device = placement.device;
      if (!(device.ratedCurrentA > 0)) continue;
      evaluated += 1;

      const ampacity = ampacityOf(context, cable);
      if (ampacity === null) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: `Kabel ${label}: Schutzorgan ${describeDevice(device)} vorhanden, aber I_z nicht bestimmbar (Querschnitt fehlt oder unbekannt).`,
            autoFixRemedy:
              'Querschnitt der geschützten Leitung auf einen Normquerschnitt der Tabelle setzen.',
          })
        );
        continue;
      }

      const conventional = conventionalOperatingCurrentI2(device);
      if (conventional.i2A === null) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: `Kabel ${label}: konventioneller Auslösestrom I_2 von ${describeDevice(device)} ist nicht belegt (${conventional.source}). Eine Annahme wäre eine erfundene Schutzwirkung.`,
            autoFixRemedy:
              'I_2 aus dem Produktdatenblatt im Feld `i2A` eintragen (oder Bauform/Fabrikat wählen, deren Produktnorm I_2 festlegt).',
          })
        );
        continue;
      }

      const limit = I2_IZ_FACTOR * ampacity.izA;
      if (conventional.i2A > limit + EPSILON_A) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            calculatedValue: conventional.i2A,
            allowedLimit: limit,
            unit: 'A',
            message: isPairedReturn
              ? `Kabel ${label}: I_2 = ${formatDeFixed(conventional.i2A, 1)} A (${conventional.source}) ${hostDescription} überschreitet 1,45 · I_z = ${formatDeFixed(limit, 1)} A.`
              : `Kabel ${label}: I_2 = ${formatDeFixed(conventional.i2A, 1)} A (${conventional.source}) überschreitet 1,45 · I_z = ${formatDeFixed(limit, 1)} A.`,
            autoFixRemedy: `Schutzorgan mit kleinerem I_2 wählen (I_n ≤ ${formatDeFixed(limit / (conventional.ratio ?? I2_IZ_FACTOR), 1)} A) oder Querschnitt erhöhen.`,
          })
        );
      }
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// AMP-003 — Leitungsabgangsschutz an der Energiequelle (0,2 m)
// ============================================================================

/**
 * Orientierte Position eines Schutzorgans entlang der betrachteten Leitung
 * relativ zum betretenen Kantenende (`entryEnd`).
 *
 * - Knoten-gebundene Organe (`fusedBusbar`-Slot, `busbar`-Abgangssicherung)
 *   sitzen physisch an einem festen Kantenende (`from` bei 0 m bzw. `to` bei
 *   `lengthM`). Bei Rückwärts-Traversierung (`entryEnd === 'to'`) wird der
 *   Abstand deshalb über `lengthM - posFromFrom` gespiegelt (ohne `lengthM`
 *   ⇒ `null`, also UNVERIFIABLE).
 * - Leitungs-Inline-Organe (`edge-data`): Ohne expliziten `fuseOffset`
 *   (`assumedAtSource === true`) gilt der Planervertrag „am Quellenpol“ (0 m);
 *   ein expliziter `positionFromSourceM` wird bei `entryEnd === 'to'` über
 *   `lengthM - positionFromSourceM` orientiert (ohne `lengthM` ⇒ `null`).
 */
function orientedPlacementPosition(
  cable: CableModel,
  placement: OvercurrentPlacement,
  entryEnd: 'from' | 'to'
): number | null {
  if (placement.host === 'node') {
    const posFromFrom = placement.assumedAtSource ? 0 : placement.positionFromSourceM;
    if (entryEnd === 'from') return posFromFrom;
    if (posFromFrom === null || cable.lengthM === null) return null;
    return Math.max(0, cable.lengthM - posFromFrom);
  }
  if (placement.assumedAtSource) return 0;
  if (placement.positionFromSourceM === null) return null;
  if (entryEnd === 'from') return placement.positionFromSourceM;
  if (cable.lengthM === null) return null;
  return Math.max(0, cable.lengthM - placement.positionFromSourceM);
}

/**
 * Position des ersten Überstrom-Schutzorgans auf dieser Leitung ab dem
 * betretenen Kantenende (`entryEnd`):
 * - `undefined`: kein Überstrom-Schutzorgan (I_n > 0) auf der Leitung,
 * - `null`: mindestens ein Schutzorgan vorhanden, aber Position unbestimmbar,
 * - `number`: kleinster bekannter Abstand in Metern.
 */
function firstOrientedProtectionPosition(
  cable: CableModel,
  entryEnd: 'from' | 'to'
): number | null | undefined {
  let best: number | null | undefined;
  for (const placement of dedupeByHost(cable.protections)) {
    if (!(placement.device.ratedCurrentA > 0)) continue;
    const position = orientedPlacementPosition(cable, placement, entryEnd);
    if (position === null) {
      if (best === undefined) best = null;
      continue;
    }
    if (best === undefined || best === null || position < best) best = position;
  }
  return best;
}

/**
 * Mehrfach gefundene Organe desselben Hosts (Kante/Knoten) nur einmal zählen —
 * und dabei auf Überstrom-Schutzorgane einschränken: Ein RCD hat keinen
 * Bemessungsstrom und darf in keiner §433.1-Ungleichung auftauchen.
 */
function dedupeByHost(placements: readonly ProtectionPlacement[]): OvercurrentPlacement[] {
  const seen = new Set<string>();
  const out: OvercurrentPlacement[] = [];
  for (const placement of placements) {
    if (!isOvercurrentProtection(placement.device)) continue;
    const key = `${placement.host}:${placement.hostId}:${placement.device.type}:${placement.device.ratedCurrentA}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(placement as OvercurrentPlacement);
  }
  return out;
}

/** Zulässige Port-Polarität für die Weiterführung eines positiven DC-Strangs über passive Knoten. */
const isPositiveOrNeutralPassPort = (polarity: CableModel['from']['polarity']): boolean =>
  polarity === 'positive' || polarity === 'none';

/** Knotenklassen, über die ein ungeschützter Quellenabgang ohne Schutzwirkung weiterläuft. */
const isSourceFeederPassThrough = (kind: ReturnType<typeof behaviorOf>['kind']): boolean =>
  kind === 'PASSIVE' || kind === 'MEASUREMENT';

export function checkSourceProtectionPosition(context: PassContext): CheckResult {
  const ruleId = 'AMP-003-source-protection-position' as const;
  const eventsByKey = new Map<string, AuditEvent>();
  let evaluated = 0;

  const recordEvent = (sourceNodeId: string, edgeId: string, candidate: AuditEvent): void => {
    const key = `${sourceNodeId}:${edgeId}`;
    const existing = eventsByKey.get(key);
    if (!existing) {
      eventsByKey.set(key, candidate);
      return;
    }
    // Ein bestätigter Verstoß (VIOLATION) dominiert UNVERIFIABLE (Regel M / Req. 6).
    if (existing.kind === 'UNVERIFIABLE' && candidate.kind === 'VIOLATION') {
      eventsByKey.set(key, candidate);
      return;
    }
    if (
      existing.kind === 'VIOLATION' &&
      candidate.kind === 'VIOLATION' &&
      (candidate.calculatedValue ?? 0) > (existing.calculatedValue ?? 0) + EPSILON_A
    ) {
      eventsByKey.set(key, candidate);
    }
  };

  const sourceNodeIds = [...context.graph.components.values()]
    .filter((component) => component.behavior.kind === 'SOURCE')
    .map((component) => component.nodeId)
    .sort((a, b) => a.localeCompare(b));

  interface FeederBfsState {
    nodeId: string;
    confirmedDistanceM: number;
    hasUnknownLength: boolean;
    anyLengthIsAssumption: boolean;
    incomingEdgeId: string | null;
  }

  for (const sourceNodeId of sourceNodeIds) {
    const sourceLabel = labelOfNode(context.graph, sourceNodeId);
    const incidentAtSource = [...cablesAt(context.graph, sourceNodeId)].sort((a, b) =>
      a.edgeId.localeCompare(b.edgeId)
    );

    const queue: FeederBfsState[] = [];
    const visitedKnown = new Set<string>([sourceNodeId]);
    const visitedUnknown = new Set<string>();

    const inspectCable = (
      cable: CableModel,
      entryEnd: 'from' | 'to',
      confirmedDistanceM: number,
      hasUnknownLength: boolean,
      anyLengthIsAssumption: boolean
    ): void => {
      const entity = { kind: 'edge' as const, id: cable.edgeId };
      const label = cableLabel(context, cable);
      const lengthIsAssumption = anyLengthIsAssumption || cable.lengthIsAssumption;
      const lengthNote = lengthIsAssumption ? ' (Länge ist eine Planungsannahme)' : '';
      const position = firstOrientedProtectionPosition(cable, entryEnd);
      const exitPort = entryEnd === 'from' ? cable.to : cable.from;
      const exitKind = behaviorOf(context.graph, exitPort.nodeId).kind;

      if (position !== undefined) {
        if (position === null) {
          recordEvent(
            sourceNodeId,
            cable.edgeId,
            auditEvent({
              ruleId,
              entity,
              kind: 'UNVERIFIABLE',
              message: `Leitung ${label} ab ${sourceLabel}: Schutzorgan vorhanden, aber ohne Einbauposition (Sicherungsabstand zum Pol fehlt und ist nicht als Polnähe markiert) — die 0,2-m-Regel ist nicht prüfbar.`,
              autoFixRemedy:
                'Sicherungsabstand ab Quelle in Metern im Kabel-Inspektor eintragen — oder die Sicherung am Pol belassen, dann gilt der Vertrag „am Pol“ (≤ 0,2 m).',
            })
          );
          return;
        }
        const totalProtectionDistanceM = confirmedDistanceM + position;
        if (totalProtectionDistanceM > FUSE_MAX_UNPROTECTED_LENGTH_M + EPSILON_A) {
          recordEvent(
            sourceNodeId,
            cable.edgeId,
            auditEvent({
              ruleId,
              entity,
              calculatedValue: totalProtectionDistanceM,
              allowedLimit: FUSE_MAX_UNPROTECTED_LENGTH_M,
              unit: 'm',
              message: `Leitung ${label} ab ${sourceLabel}: erstes Schutzorgan sitzt ${formatDeFixed(totalProtectionDistanceM, 2)} m von der Quelle entfernt${lengthNote} — zulässig sind höchstens ${formatDeFixed(FUSE_MAX_UNPROTECTED_LENGTH_M * 1000, 0)} mm.`,
              autoFixRemedy: `Sicherung an den ${sourceLabel}-Pol versetzen (Sicherungsabstand 0 m) oder einen zweiten Schutz unmittelbar am Pol ergänzen.`,
            })
          );
        }
        // Überstrom-Schutzorgan erreicht — dahinter endet der ungeschützte Abschnitt.
        return;
      }

      // Kein Schutzorgan auf dieser Leitung — ungeschützten Abschnitt akkumulieren.
      if (cable.lengthM === null) {
        recordEvent(
          sourceNodeId,
          cable.edgeId,
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: `Leitung ${label} ab ${sourceLabel}: kein Schutzorgan und keine Länge — die ungeschützte Länge ist nicht bestimmbar.`,
            autoFixRemedy:
              'Sicherung innerhalb 0,2 m am Quellenpol setzen ODER Leitungslänge eintragen (dann ist die 0,2-m-Grenze prüfbar).',
          })
        );
        if (isSourceFeederPassThrough(exitKind) && !visitedUnknown.has(exitPort.nodeId)) {
          visitedUnknown.add(exitPort.nodeId);
          queue.push({
            nodeId: exitPort.nodeId,
            confirmedDistanceM,
            hasUnknownLength: true,
            anyLengthIsAssumption: lengthIsAssumption,
            incomingEdgeId: cable.edgeId,
          });
        }
        return;
      }

      const nextDistanceM = confirmedDistanceM + cable.lengthM;
      if (nextDistanceM > FUSE_MAX_UNPROTECTED_LENGTH_M + EPSILON_A) {
        recordEvent(
          sourceNodeId,
          cable.edgeId,
          auditEvent({
            ruleId,
            entity,
            calculatedValue: nextDistanceM,
            allowedLimit: FUSE_MAX_UNPROTECTED_LENGTH_M,
            unit: 'm',
            message: `Leitung ${label} ab ${sourceLabel}: ${formatDeFixed(nextDistanceM, 2)} m ohne Schutzorgan${lengthNote} — zulässig sind höchstens ${formatDeFixed(FUSE_MAX_UNPROTECTED_LENGTH_M * 1000, 0)} mm.`,
            autoFixRemedy: `Sicherung mit I_n ≤ ${maxFuseForDisplay(cable.crossSectionMm2 ?? 2.5)} A unmittelbar am ${sourceLabel}-Pol anordnen (Sicherungsgröße und Abstand zum Pol im Kabel-Inspektor eintragen) oder die Leitung auf ≤ 0,2 m kürzen.`,
          })
        );
        return;
      }

      if (!isSourceFeederPassThrough(exitKind)) return;
      const visitedSet = hasUnknownLength ? visitedUnknown : visitedKnown;
      if (visitedSet.has(exitPort.nodeId)) return;
      visitedSet.add(exitPort.nodeId);
      queue.push({
        nodeId: exitPort.nodeId,
        confirmedDistanceM: nextDistanceM,
        hasUnknownLength,
        anyLengthIsAssumption: lengthIsAssumption,
        incomingEdgeId: cable.edgeId,
      });
    };

    for (const cable of incidentAtSource) {
      if (!isDcLike(cable)) continue;
      // Nur der Plus-Abgang einer Quelle (in beiden Kantenrichtungen): Der
      // Minus-/Masse-Rückweg wird über GND-001 und den Kurzschlusspfad geführt.
      let entryEnd: 'from' | 'to' | null = null;
      if (cable.from.nodeId === sourceNodeId && cable.from.polarity === 'positive') {
        entryEnd = 'from';
      } else if (cable.to.nodeId === sourceNodeId && cable.to.polarity === 'positive') {
        entryEnd = 'to';
      }
      if (entryEnd === null) continue;

      evaluated += 1;
      inspectCable(cable, entryEnd, 0, false, false);
    }

    let head = 0;
    while (head < queue.length) {
      const state = queue[head];
      head += 1;
      if (!state) continue;

      const incident = [...cablesAt(context.graph, state.nodeId)].sort((a, b) =>
        a.edgeId.localeCompare(b.edgeId)
      );
      for (const cable of incident) {
        if (!isDcLike(cable)) continue;
        if (cable.edgeId === state.incomingEdgeId) continue;

        let entryEnd: 'from' | 'to' | null = null;
        if (cable.from.nodeId === state.nodeId) {
          entryEnd = 'from';
        } else if (cable.to.nodeId === state.nodeId) {
          entryEnd = 'to';
        }
        if (entryEnd === null) continue;

        const entryPort = entryEnd === 'from' ? cable.from : cable.to;
        const exitPort = entryEnd === 'from' ? cable.to : cable.from;
        if (!isPositiveOrNeutralPassPort(entryPort.polarity)) continue;
        if (!isPositiveOrNeutralPassPort(exitPort.polarity)) continue;

        inspectCable(
          cable,
          entryEnd,
          state.confirmedDistanceM,
          state.hasUnknownLength,
          state.anyLengthIsAssumption
        );
      }
    }
  }

  const events = [...eventsByKey.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, event]) => event);

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// AMP-004 — Abschaltvermögen ≥ prospektiver Kurzschlussstrom
// ============================================================================

export function checkBreakingCapacity(context: PassContext): CheckResult {
  const ruleId = 'AMP-004-breaking-capacity' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;
  const batteries: Node[] = context.nodes.filter((node) => node.type === 'battery');
  const solver = createDcShortCircuitSolver(context.nodes, context.edges, {
    dcReturnPairs: dcReturnPairsFor(context),
    dcIslands: context.graph.dcVoltageIslands,
    batteryBanks: context.graph.batteryBanks,
    fallbackVoltageV: context.graph.systemVoltageV,
  });

  const formatBackupDevice = (backup: {
    label: string;
    ratedCurrentA: number;
    fuseType: keyof typeof FUSE_TYPE_LABELS | null;
    breakingCapacityA: number;
  }): string => {
    const typeText = backup.fuseType ? ` ${FUSE_TYPE_LABELS[backup.fuseType]}` : '';
    return `${backup.label} (${backup.ratedCurrentA} A${typeText}, Abschaltvermögen ${formatDeDecimal(backup.breakingCapacityA)} A)`;
  };

  const evaluateDcOrSolarPlacement = (params: {
    entity: { kind: 'edge' | 'node'; id: string };
    subjectLabel: string;
    device: OvercurrentProtectionDevice;
    isSolar: boolean;
    evalVoltageV: number;
    ikAtDevice: number;
    location: ReturnType<typeof solver.ikAtNodeLocation>;
    selfHost: 'edge' | 'node';
    selfHostId: string;
    bankId?: string;
  }): void => {
    const {
      entity,
      subjectLabel,
      device,
      isSolar,
      evalVoltageV,
      ikAtDevice,
      location,
      selfHost,
      selfHostId,
      bankId,
    } = params;

    const maxVoltageV = maxVoltageVOf(device);
    if (maxVoltageV !== null && evalVoltageV > maxVoltageV) {
      const message = isSolar
        ? `${subjectLabel}: ${describeDevice(device)} ist nur bis ${formatDeDecimal(maxVoltageV)} V DC zugelassen — bei ${formatDeFixed(evalVoltageV, 2)} V PV-Kalt-Leerlaufspannung (Modellannahme −20 °C, Standard-TK −0,35 %/K) droht ein stehender Gleichstrom-Lichtbogen (Brandgefahr).`
        : `${subjectLabel}: ${describeDevice(device)} ist nur bis ${formatDeDecimal(maxVoltageV)} V DC zugelassen — bei ${formatDeFixed(evalVoltageV, 1)} V Systemspannung droht ein stehender Gleichstrom-Lichtbogen (Brandgefahr). Geeignete Alternativen: MRBF (bis 58 V / 2 kA) oder Class T (bis 160 V / 20 kA).`;
      const autoFixRemedy = isSolar
        ? evalVoltageV > 32 &&
          evalVoltageV <= FUSE_SPECS.gpv.maxVoltageV &&
          device.ratedCurrentA >= FUSE_SPECS.gpv.minCurrentA &&
          device.ratedCurrentA <= FUSE_SPECS.gpv.maxCurrentA
          ? `Für PV-Stränge über 32 V eine PV-Zylindersicherung gPV (10×38 mm, bis 1 000 V DC, 1–30 A) wählen oder Sicherungsbauform leeren und explizite Datenblattwerte (max. Sicherungsspannung ≥ ${formatDeFixed(evalVoltageV, 2)} V und Abschaltvermögen) eintragen.`
          : `Spannungsfeste PV-geeignete Sicherung wählen (z. B. gPV 10×38 mm bis 1 000 V DC für 1–30 A, MRBF bis 58 V ab 30 A oder Class T bis 160 V ab 100 A) oder Sicherungsbauform leeren und explizite Datenblattwerte (max. Sicherungsspannung ≥ ${formatDeFixed(evalVoltageV, 2)} V und Abschaltvermögen) eintragen.`
        : `Spannungsfeste Bauform wählen (MRBF bis 58 V / 2 kA oder Class T bis 160 V / 20 kA) oder für eine Spezial-Sicherung explizite Datenblattwerte (max. Sicherungsspannung ≥ ${formatDeFixed(evalVoltageV, 1)} V und Abschaltvermögen) eintragen.`;
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'VIOLATION',
          calculatedValue: evalVoltageV,
          allowedLimit: maxVoltageV,
          unit: 'V',
          message,
          autoFixRemedy,
        })
      );
      return;
    }

    if (
      device.type === 'fuse' &&
      isFuseType(device.variant) &&
      !isFuseTypeRatedForCurrent(device.variant, device.ratedCurrentA)
    ) {
      const spec = FUSE_SPECS[device.variant];
      const boundA = device.ratedCurrentA < spec.minCurrentA ? spec.minCurrentA : spec.maxCurrentA;
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'VIOLATION',
          calculatedValue: device.ratedCurrentA,
          allowedLimit: boundA,
          unit: 'A',
          message: `${subjectLabel}: ${describeDevice(device)} liegt mit ${device.ratedCurrentA} A außerhalb des Katalog-Nennstrombereichs der Bauform (${spec.minCurrentA}–${spec.maxCurrentA} A) — das Tabellen-Abschaltvermögen ist für diesen Nennstrom nicht belegt.`,
          autoFixRemedy: `Passende Sicherungsbauform für ${device.ratedCurrentA} A wählen (Katalogbereich ${spec.minCurrentA}–${spec.maxCurrentA} A) oder Sicherungsbauform leeren und explizite Datenblattwerte (Abschaltvermögen und ggf. max. Sicherungsspannung) eintragen.`,
        })
      );
      return;
    }

    const breaking = breakingCapacityOf(device, evalVoltageV);
    if (breaking === null) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          calculatedValue: ikAtDevice,
          allowedLimit: null,
          unit: 'A',
          message: isSolar
            ? `${subjectLabel}: Abschaltvermögen von ${describeDevice(device)} ist nicht belegt — Sicherungsbauform angeben oder PV-Datenblattwert (Abschaltvermögen) eintragen (Strang-Kurzschlussstrom I_sc = ${formatDeFixed(ikAtDevice, 1)} A).`
            : `${subjectLabel}: Abschaltvermögen von ${describeDevice(device)} ist nicht belegt — Sicherungsbauform angeben oder Datenblattwert eintragen.`,
          autoFixRemedy: isSolar
            ? 'Passende PV-Bauform wählen (z. B. gPV 10×38 mm, bis 1 000 V DC, 1–30 A) oder Sicherungsbauform leeren und explizite Datenblattwerte (Abschaltvermögen und max. Sicherungsspannung) einer PV-Sicherung eintragen.'
            : 'Bauform der Sicherung wählen (z. B. Class T für hohe Kurzschlussströme) oder Abschaltvermögen aus dem Datenblatt eintragen.',
        })
      );
      return;
    }

    if (breaking < ikAtDevice) {
      // IEC 60364-4-43 / DIN VDE 0100-430 Abschnitt 434.5.1: Back-up-Schutz durch
      // eine qualifizierte vorgelagerte DC-Sicherung auf demselben Versorgungspfad.
      if (!isSolar && location !== null) {
        const backup = solver.findQualifiedUpstreamBackup({
          location,
          evalVoltageV,
          ikAtDeviceA: ikAtDevice,
          selfHost,
          selfHostId,
          bankId,
        });
        if (backup !== null) {
          events.push(
            auditEvent({
              ruleId,
              entity,
              kind: 'UNVERIFIABLE',
              calculatedValue: breaking,
              allowedLimit: ikAtDevice,
              unit: 'A',
              message: `${subjectLabel}: Eigenes Abschaltvermögen ${formatDeDecimal(breaking)} A von ${describeDevice(device)} liegt unter dem standortbezogenen Kurzschlussstrom ${formatDeFixed(ikAtDevice, 0)} A; vorgelagerter Back-up-Schutz nach IEC 60364-4-43 / DIN VDE 0100-430 Abschnitt 434.5.1 durch ${formatBackupDevice(backup)} angerechnet — Hersteller-I²t-Nachweis der Back-up-Koordination im Modell nicht prüfbar.`,
              autoFixRemedy: `Hersteller-Durchlassenergie (I²t) für die Kombination mit ${formatBackupDevice(backup)} prüfen oder eine Bauform mit eigenem Abschaltvermögen ≥ ${Math.ceil(ikAtDevice)} A einsetzen.`,
            })
          );
          return;
        }
      }

      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'VIOLATION',
          calculatedValue: breaking,
          allowedLimit: ikAtDevice,
          unit: 'A',
          message: isSolar
            ? `${subjectLabel}: Abschaltvermögen ${formatDeDecimal(breaking)} A liegt unter dem PV-Kurzschlussstrom I_sc = ${formatDeFixed(ikAtDevice, 1)} A am Einbauort von ${describeDevice(device)}.`
            : `${subjectLabel}: Abschaltvermögen ${formatDeDecimal(breaking)} A liegt unter dem prospektiven Kurzschlussstrom ${formatDeFixed(ikAtDevice, 0)} A am Einbauort von ${describeDevice(device)}.`,
          autoFixRemedy: isSolar
            ? `PV-Sicherung mit Abschaltvermögen ≥ ${Math.ceil(ikAtDevice)} A und ausreichender DC-Spannungsfestigkeit (≥ ${formatDeFixed(evalVoltageV, 2)} V) einsetzen.`
            : `Sicherung mit Abschaltvermögen ≥ ${Math.ceil(ikAtDevice)} A einsetzen (z. B. Class T oder Pol-Sicherung MRBF) oder eine qualifizierte Hauptsicherung vorschalten; ggf. Batterie-Innenwiderstand/Anzahl prüfen.`,
        })
      );
    }
  };

  // 1. Kanten- und FusedBusbar-Slot-Sicherungen direkt am eigenen Einbauort prüfen
  for (const cable of sortedCables(context.graph)) {
    if (!isDcLike(cable)) continue;
    const isSolarCable = cable.carrier === 'solar';
    // Nicht-Solar-DC-Leitungen ohne Batterie im Plan bzw. in batterielosen DC-Inseln
    // (z. B. isolierter Powerstation-Kreis) sehen keinen Batteriebank-Kurzschlussstrom.
    if (!isSolarCable && (batteries.length === 0 || cable.dcIslandStatus === 'no-battery')) {
      continue;
    }
    const ownPlacements = dedupeByHost(protectionsOnCable(cable));
    for (const placement of ownPlacements) {
      const device = placement.device;
      if (!(device.ratedCurrentA > 0)) continue;
      evaluated += 1;
      const entity = { kind: 'edge' as const, id: cable.edgeId };
      const label = cableLabel(context, cable);

      if (isSolarCable) {
        // PV-Zuleitungen sehen String-/Array-Kalt-Voc (Spannungsfestigkeit) und
        // String-/Array-I_sc (Abschaltvermögen), nicht den Batteriebank-I_k.
        // Regel M: fehlende oder unberechenbare Voc fällt nie auf Vmp zurück.
        const pvContext = cable.solarFuseContext;
        if (!pvContext || pvContext.status !== 'resolved') {
          const status = pvContext?.status ?? 'unresolved-topology';
          const message =
            status === 'missing-voc'
              ? `Kabel ${label}: Leerlaufspannung (Voc) mindestens eines Solarmoduls fehlt — die PV-Kalt-Leerlaufspannung bei −20 °C (Modellannahme, Standard-TK −0,35 %/K) und die DC-Spannungsgrenze von ${describeDevice(device)} sind nicht bestimmbar.`
              : status === 'uncomputable-voc'
                ? `Kabel ${label}: PV-Kalt-Leerlaufspannung bei −20 °C (Modellannahme) ist nicht berechenbar (ungültiger Temperaturkoeffizient oder Modulwert) — DC-Spannungsgrenze von ${describeDevice(device)} nicht prüfbar.`
                : status === 'missing-isc'
                  ? `Kabel ${label}: Kurzschlussstrom (I_sc) des PV-Strangs ist nicht bestimmbar — Abschaltvermögen von ${describeDevice(device)} nicht prüfbar.`
                  : `Kabel ${label}: zugehöriger PV-Strang ist nicht eindeutig auflösbar — Kalt-Voc und Kurzschlussstrom (I_sc) für ${describeDevice(device)} sind nicht bestimmbar.`;
          const autoFixRemedy =
            status === 'missing-voc'
              ? 'Datenblatt-Leerlaufspannung (Voc in V) an jedem Solarmodul im PV-Strang eintragen, damit Kalt-Voc und Sicherungsspannung prüfbar werden.'
              : status === 'uncomputable-voc'
                ? 'Leerlaufspannung (Voc) und negativen Temperaturkoeffizienten (z. B. −0,35 %/K) der Solarmodule im Inspektor prüfen.'
                : status === 'missing-isc'
                  ? 'Modulleistung (W) bzw. Datenblatt-Kurzschlussstrom (Isc in A) an den Solarmodulen eintragen.'
                  : 'PV-Leitung eindeutig zwischen Solarmodul(en) und Solarladeregler verbinden und Modul-Datenblattwerte (Voc, Isc) prüfen.';
          events.push(
            auditEvent({
              ruleId,
              entity,
              kind: 'UNVERIFIABLE',
              message,
              autoFixRemedy,
            })
          );
          continue;
        }
        evaluateDcOrSolarPlacement({
          entity,
          subjectLabel: `Kabel ${label}`,
          device,
          isSolar: true,
          evalVoltageV: pvContext.coldVocV,
          ikAtDevice: pvContext.faultCurrentA,
          location: null,
          selfHost: placement.host === 'node' ? 'node' : 'edge',
          selfHostId: placement.hostId,
        });
        continue;
      }

      // DC-Insel mit Spannungskonflikt oder unentschiedener Banktopologie:
      // Kein stiller Fallback auf eine globale Systemspannung (Regel M).
      if (
        cable.dcIslandStatus === 'voltage-conflict' ||
        cable.dcIslandStatus === 'unassigned-bank-topology' ||
        cable.dcIslandVoltageV === null
      ) {
        const isVoltageConflict = cable.dcIslandStatus === 'voltage-conflict';
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: isVoltageConflict
              ? `Kabel ${label}: widersprüchliche Spannungsangaben (Batteriespannung oder DC-DC-Ausgangsspannung) in derselben DC-Insel — Abschaltvermögen und DC-Spannungsgrenze von ${describeDevice(device)} sind nicht bestimmbar.`
              : `Kabel ${label}: Banktopologie der versorgenden DC-Insel ist nicht eindeutig deklariert — prospektiver Kurzschlussstrom am Einbauort von ${describeDevice(device)} ist nicht bestimmbar.`,
            autoFixRemedy: isVoltageConflict
              ? 'Batterien unterschiedlicher Nennspannung über einen spannungstrennenden Wandler trennen, einheitliche Nennspannung festlegen oder die Ausgangsspannung des speisenden DC-DC-Wandlers an die Batterie anpassen.'
              : 'Batteriebank-Topologie (parallel, series oder series-parallel mit Strangzahlen) im Batterie-Inspektor deklarieren, damit I_k bestimmbar wird.',
          })
        );
        continue;
      }

      const cableVoltageV = cable.dcIslandVoltageV ?? context.graph.systemVoltageV;
      const position = placement.assumedAtSource ? undefined : (placement.positionFromSourceM ?? undefined);
      const bankId = cable.dcIslandBankId !== undefined ? (cable.dcIslandBankId ?? undefined) : undefined;
      const resolvedLocation =
        cable.dcIslandBankId === null
          ? null
          : solver.ikAtEdgeLocation(cable.edgeId, position, cable.crossSectionMm2 ?? undefined, bankId);
      if (resolvedLocation === null) {
        const isMultiBankIsland = cable.dcIslandStatus === 'resolved' && cable.dcIslandBankId === null;
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: isMultiBankIsland
              ? `Kabel ${label}: mehrere Batteriebänke in derselben DC-Insel — prospektiver Kurzschlussstrom am Einbauort von ${describeDevice(device)} ist nicht eindeutig bestimmbar.`
              : `Kabel ${label}: prospektiver Kurzschlussstrom am Einbauort von ${describeDevice(device)} ist nicht bestimmbar (Batterie-Innenwiderstand fehlt).`,
            autoFixRemedy: isMultiBankIsland
              ? 'Batterien derselben DC-Insel zu einer gemeinsamen Batteriebank zusammenfassen oder über einen DC-DC-Wandler trennen.'
              : 'Batterie-Innenwiderstand (mΩ, Datenblatt) oder Kapazität/Chemie der Batterie eintragen — damit ist I_k schätzbar.',
          })
        );
        continue;
      }

      evaluateDcOrSolarPlacement({
        entity,
        subjectLabel: `Kabel ${label}`,
        device,
        isSolar: false,
        evalVoltageV: cableVoltageV,
        ikAtDevice: resolvedLocation.ikA,
        location: resolvedLocation,
        selfHost: placement.host === 'node' ? 'node' : 'edge',
        selfHostId: placement.hostId,
        bankId,
      });
    }
  }

  // 2. Eigenständige DC-Sicherungsknoten (`fuse`) einmalig an ihrem eigenen Einbauort prüfen
  if (batteries.length > 0) {
    const dcIslands = context.graph.dcVoltageIslands;
    const nodeById = new Map(context.nodes.map((n) => [n.id, n]));
    const fuseNodeIds = [...context.graph.components.keys()].sort((a, b) => a.localeCompare(b));

    for (const nodeId of fuseNodeIds) {
      const node = nodeById.get(nodeId);
      if (!node || node.type !== 'fuse') continue;
      const component = context.graph.components.get(nodeId);
      if (!component || component.behavior.kind !== 'PROTECTION') continue;
      const device = component.behavior.device;
      if (!isOvercurrentProtection(device) || !(device.ratedCurrentA > 0)) continue;

      const incidentCables = cablesAt(context.graph, nodeId);
      if (!incidentCables.some((c) => c.carrier === 'dc')) continue;

      const islandId = dcIslands?.islandIdByNodeId.get(nodeId);
      const island = islandId ? dcIslands?.islandById.get(islandId) : undefined;
      if (island?.status === 'no-battery') continue;

      evaluated += 1;
      const entity = { kind: 'node' as const, id: nodeId };
      const nodeLabel = `Sicherung ${labelOfNode(context.graph, nodeId)}`;

      if (
        island &&
        (island.status === 'voltage-conflict' ||
          island.status === 'unassigned-bank-topology' ||
          island.nominalVoltageV === null)
      ) {
        const isVoltageConflict = island.status === 'voltage-conflict';
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: isVoltageConflict
              ? `${nodeLabel}: widersprüchliche Spannungsangaben (Batteriespannung oder DC-DC-Ausgangsspannung) in derselben DC-Insel — Abschaltvermögen und DC-Spannungsgrenze von ${describeDevice(device)} sind nicht bestimmbar.`
              : `${nodeLabel}: Banktopologie der versorgenden DC-Insel ist nicht eindeutig deklariert — prospektiver Kurzschlussstrom am Einbauort von ${describeDevice(device)} ist nicht bestimmbar.`,
            autoFixRemedy: isVoltageConflict
              ? 'Batterien unterschiedlicher Nennspannung über einen spannungstrennenden Wandler trennen, einheitliche Nennspannung festlegen oder die Ausgangsspannung des speisenden DC-DC-Wandlers an die Batterie anpassen.'
              : 'Batteriebank-Topologie (parallel, series oder series-parallel mit Strangzahlen) im Batterie-Inspektor deklarieren, damit I_k bestimmbar wird.',
          })
        );
        continue;
      }

      const evalVoltageV = island?.nominalVoltageV ?? context.graph.systemVoltageV;
      const isMultiBankIsland = island?.status === 'resolved' && island.supplyingBank === null;
      const bankId = island ? (island.supplyingBank?.id ?? undefined) : undefined;
      const resolvedLocation = isMultiBankIsland ? null : solver.ikAtNodeLocation(nodeId, bankId);

      if (resolvedLocation === null) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: isMultiBankIsland
              ? `${nodeLabel}: mehrere Batteriebänke in derselben DC-Insel — prospektiver Kurzschlussstrom am Einbauort von ${describeDevice(device)} ist nicht eindeutig bestimmbar.`
              : `${nodeLabel}: prospektiver Kurzschlussstrom am Einbauort von ${describeDevice(device)} ist nicht bestimmbar (Batterie-Innenwiderstand fehlt).`,
            autoFixRemedy: isMultiBankIsland
              ? 'Batterien derselben DC-Insel zu einer gemeinsamen Batteriebank zusammenfassen oder über einen DC-DC-Wandler trennen.'
              : 'Batterie-Innenwiderstand (mΩ, Datenblatt) oder Kapazität/Chemie der Batterie eintragen — damit ist I_k schätzbar.',
          })
        );
        continue;
      }

      evaluateDcOrSolarPlacement({
        entity,
        subjectLabel: nodeLabel,
        device,
        isSolar: false,
        evalVoltageV,
        ikAtDevice: resolvedLocation.ikA,
        location: resolvedLocation,
        selfHost: 'node',
        selfHostId: nodeId,
        bankId,
      });
    }
  }

  // Falls Batterien vorhanden sind, aber keine DC-/PV-Sicherung bewertet wurde,
  // prüft das globale Quellenmodell weiterhin auf fehlendes Ri / unentschiedene Bank.
  if (batteries.length > 0 && evaluated === 0 && events.length === 0) {
    const bankIk = bankShortCircuitCurrentA(
      batteries,
      context.graph.systemVoltageV,
      context.graph.batteryBanks
    );
    if (bankIk === null) {
      const houseBanks = context.graph.batteryBanks.banks.filter((bank) => bank.role === 'house');
      const isUnassignedBank =
        houseBanks.length > 1 || houseBanks.some((bank) => bank.topology === 'unassigned');
      return checkOrNotApplicable(
        ruleId,
        [
          auditEvent({
            ruleId,
            entity: { kind: 'system', id: 'short-circuit-model' },
            kind: 'UNVERIFIABLE',
            message: isUnassignedBank
              ? 'Abschaltvermögen: der Kurzschlussstrom der Batteriebank ist nicht bestimmbar (Banktopologie nicht eindeutig deklariert) — kein Vergleich mit I_cn möglich.'
              : 'Abschaltvermögen: der Kurzschlussstrom der Batteriebank ist nicht bestimmbar (Innenwiderstand/Chemie fehlen) — kein Vergleich mit I_cn möglich.',
            autoFixRemedy: isUnassignedBank
              ? 'Batteriebank-Topologie (parallel, series oder series-parallel mit Strangzahlen) im Batterie-Inspektor deklarieren, damit I_k bestimmbar wird.'
              : 'Innenwiderstand (mΩ, Datenblatt) je Batterie eintragen oder Kapazität und Chemie angeben, damit I_k schätzbar wird.',
          }),
        ],
        0
      );
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// AMP-005 — Selektivität der Schutzkaskade
// ============================================================================

export function checkSelectivity(context: PassContext): CheckResult {
  const ruleId = 'AMP-005-selectivity' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;

  for (const cable of sortedCables(context.graph)) {
    const own = dedupeByHost(cable.protections);
    if (own.length === 0) continue;
    const downstream = own[0];
    if (!downstream) continue;

    const chain = cachedUpstreamChain(context, cable);

    const upstreamCandidates = chain.devices
      .filter(isOvercurrentUpstream)
      .map((entry): OvercurrentUpstream => ({ entry, device: entry.placement.device }))
      // Das NÄCHSTGELEGENE vorgelagerte Organ ist der Selektivitätspartner.
      // Vorher wurde nach Nennstrom absteigend sortiert und das GRÖSSTE
      // genommen — bei 200 A → 100 A → 80 A bestand 200/80 = 2,5, obwohl
      // 100/80 = 1,25 nicht selektiv ist.
      .sort((a, b) => {
        const aDistance = a.entry.distanceFromStartM ?? Number.POSITIVE_INFINITY;
        const bDistance = b.entry.distanceFromStartM ?? Number.POSITIVE_INFINITY;
        if (aDistance !== bDistance) return aDistance - bDistance;
        return a.device.ratedCurrentA - b.device.ratedCurrentA;
      });
    const upstream = upstreamCandidates[0];
    if (!upstream) continue;

    // Führen mehrere parallele Quellen-Zweigsicherungen (z. B. parallele
    // Batteriezweige auf einen gemeinsamen Hauptschalter-/Sammelschienen-Strang)
    // auf derselben kürzesten Entfernungsebene zusammen, teilt sich der Strom
    // auf N Zweige auf. Der 1:1-Reihenvergleich (I_n,Zweig vs. I_n,Hauptstrang)
    // wäre physikalisch unzulässig — Regel M: ehrlich als nicht entscheidbar melden.
    const nearestDist = upstream.entry.distanceFromStartM;
    const nearestTier = upstreamCandidates.filter((candidate) => {
      const d = candidate.entry.distanceFromStartM;
      if (nearestDist === null || d === null) return nearestDist === d;
      return Math.abs(d - nearestDist) <= 1e-9;
    });
    if (nearestTier.length >= 2) {
      const distinctSourceIds = new Set<string>();
      let allDirectSourceBranches = true;
      for (const candidate of nearestTier) {
        if (candidate.entry.placement.host !== 'edge-data') {
          allDirectSourceBranches = false;
          break;
        }
        const upCable = context.graph.cableById.get(candidate.entry.hostId);
        if (!upCable) {
          allDirectSourceBranches = false;
          break;
        }
        const fromIsSource = isSourceNode(context.graph, upCable.from.nodeId);
        const toIsSource = isSourceNode(context.graph, upCable.to.nodeId);
        if (fromIsSource === toIsSource) {
          allDirectSourceBranches = false;
          break;
        }
        distinctSourceIds.add(fromIsSource ? upCable.from.nodeId : upCable.to.nodeId);
      }
      if (allDirectSourceBranches && distinctSourceIds.size >= 2) {
        evaluated += 1;
        const entity = { kind: 'edge' as const, id: cable.edgeId };
        const label = cableLabel(context, cable);
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: `Kabel ${label}: Selektivität zwischen ${distinctSourceIds.size} parallelen Quellenzweig-Sicherungen und dem gemeinsamen Hauptstrang (${describeDevice(downstream.device)}) ist mit der 1,6:1-Reihenheuristik nicht entscheidbar (Stromteilung auf parallele Zweige).`,
            autoFixRemedy:
              'Selektivität zwischen parallelen Batterie-Zweigsicherungen und Hauptstrang-Sicherung anhand der Hersteller-Kennlinien (I²t bei anteiligem Zweigstrom) prüfen.',
          })
        );
        continue;
      }
    }

    const downstreamA = downstream.device.ratedCurrentA;
    const upstreamA = upstream.device.ratedCurrentA;
    const selectivity = selectivityTargetA(downstreamA, upstreamRatingCeilingA(context, upstream.entry));
    if (!(downstreamA > 0) || !(upstreamA > 0)) continue;

    evaluated += 1;
    const entity = { kind: 'edge' as const, id: cable.edgeId };
    const label = cableLabel(context, cable);
    const pair = `${describeDevice(upstream.device)} (vorgelagert) / ${describeDevice(downstream.device)} (nachgelagert)`;

    const ratio = upstreamA / downstreamA;
    const energy = energySelectivity(upstream.device, downstream.device);

    if (upstreamA < downstreamA) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          calculatedValue: upstreamA,
          allowedLimit: downstreamA,
          unit: 'A',
          message: `Kabel ${label}: vorgelagertes Schutzorgan ist KLEINER als das nachgelagerte (${pair}) — im Fehlerfall spricht die vorgelagerte Einrichtung zuerst an, die nachgelagerte kann nicht selektiv sein.`,
          autoFixRemedy: selectivityRemedy(selectivity),
        })
      );
      continue;
    }

    if (energy !== null) {
      if (!energy) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            message: `Kabel ${label}: Selektivität über Schmelzintegral widerlegt (${pair}) — I²t der vorgelagerten Einrichtung reicht nicht, um vor dem Löschen der nachgelagerten ansprechfrei zu bleiben.`,
            autoFixRemedy:
              'Vorgelagertes Schutzorgan mit größerem Schmelzintegral wählen (nächste Nennstromstufe, andere Kennlinie) oder Hersteller-Selektivitätstabellen verwenden.',
          })
        );
      }
      continue;
    }

    // Die Heuristik 1,6:1 ist nur für Schutzkaskaden ab 16 A belegt. Darunter
    // gilt sie NICHT — auch dann nicht, wenn das Verhältnis zufällig ≥ 1,6 ist.
    if (upstreamA < 16) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          calculatedValue: ratio,
          allowedLimit: SELECTIVITY_RATIO_HEURISTIC,
          message: `Kabel ${label}: Selektivität nicht entscheidbar (${pair}) — das Verhältnis 1,6:1 ist für gleichartige Sicherungen ab 16 A belegt; für kleinere Nennströme fehlen Herstellerdaten.`,
          autoFixRemedy:
            'Herstellerangaben bzw. I²t-Werte beider Geräte eintragen (Schmelzintegral / Ausschaltintegral) oder die Schutzkaskade so ändern, dass das vorgelagerte Organ ≥ 16 A hat.',
        })
      );
      continue;
    }

    if (ratio >= SELECTIVITY_RATIO_HEURISTIC) continue;

    events.push(
      auditEvent({
        ruleId,
        entity,
        calculatedValue: ratio,
        allowedLimit: SELECTIVITY_RATIO_HEURISTIC,
        message: `Kabel ${label}: Selektivität nicht belegt (${pair}) — Verhältnis ${formatDeFixed(ratio, 2)}:1 liegt unter ${formatDeFixed(SELECTIVITY_RATIO_HEURISTIC, 1)}:1.`,
        autoFixRemedy: selectivityRemedy(selectivity),
      })
    );
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

/** I²t-Vergleich, wenn beide Seiten Daten liefern — sonst null (nicht entscheidbar). */
function energySelectivity(
  upstream: { preArcingI2tA2s?: number | null },
  downstream: { clearingI2tA2s?: number | null }
): boolean | null {
  const pre = upstream.preArcingI2tA2s;
  const clearing = downstream.clearingI2tA2s;
  if (typeof pre !== 'number' || typeof clearing !== 'number') return null;
  if (!(pre > 0) || !(clearing > 0)) return null;
  return selectivityByEnergy({ upstreamPreArcingI2t: pre, downstreamClearingI2t: clearing });
}

// ============================================================================
// AMP-006 — Leerrohr-Füllgrad
// ============================================================================

/**
 * Ergebnis der Füllgrad-Rechnung EINES Leerrohrs.
 *
 * Explizite Ausgänge statt einer stillen Ersatz-Zahl: unbekannter Rohrtyp,
 * leere/verwaiste Zuordnung, fehlender Querschnitt und unbekannter Außendurchmesser
 * ergeben **keine** Prozentzahl (und vor allem keine 0 %). Dieselbe
 * Funktion speist die Regel AMP-006 und die Anzeige auf der Leerrohr-Karte —
 * damit zeigen Plan und Prüfbericht nie zwei verschiedene Füllgrade.
 */
export type ConduitFillOutcome =
  | { kind: 'known'; percent: number; overfilled: boolean; recommendedType: string | null }
  | { kind: 'unknown-type' }
  | { kind: 'missing-assignment' }
  | { kind: 'invalid-assignment'; count: number; unresolvedCount: number }
  | { kind: 'unresolved-assignment'; count: number }
  | { kind: 'missing-cross-section'; index: number }
  | { kind: 'unknown-cross-section'; index: number };

export function conduitFillOutcome(
  rawType: string | null,
  crossSections: readonly (number | null)[],
  unresolvedAssignmentCount = 0,
  invalidAssignmentCount = 0
): ConduitFillOutcome {
  if (rawType === null || !Object.prototype.hasOwnProperty.call(VDE_CONDUIT_INNER_DIAMETERS, rawType)) {
    return { kind: 'unknown-type' };
  }
  if (invalidAssignmentCount > 0) {
    return {
      kind: 'invalid-assignment',
      count: invalidAssignmentCount,
      unresolvedCount: unresolvedAssignmentCount,
    };
  }
  if (unresolvedAssignmentCount > 0) {
    return { kind: 'unresolved-assignment', count: unresolvedAssignmentCount };
  }
  if (crossSections.length === 0) return { kind: 'missing-assignment' };

  const missingIndex = crossSections.findIndex((value) => value === null || !Number.isFinite(value));
  if (missingIndex >= 0) return { kind: 'missing-cross-section', index: missingIndex };

  const unknownIndex = crossSections.findIndex(
    (value) => value !== null && !Object.prototype.hasOwnProperty.call(VDE_CABLE_OUTER_DIAMETERS, value)
  );
  if (unknownIndex >= 0) return { kind: 'unknown-cross-section', index: unknownIndex };

  const sections = crossSections.map((value) => mm2(value as number));
  const percent = calculateConduitFillPercent(rawType, sections);
  // The runtime check above and this guard make the public calculation's
  // unknown-data state explicit rather than turning it into a fabricated 0%.
  if (percent === null) return { kind: 'unknown-cross-section', index: 0 };
  const overfilled = percent > VDE_MAX_CONDUIT_FILL_PERCENT;
  return {
    kind: 'known',
    percent,
    overfilled,
    recommendedType: overfilled ? recommendConduitType(sections) : null,
  };
}

export function checkConduitFill(context: PassContext): CheckResult {
  const ruleId = 'AMP-006-conduit-fill' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;

  const conduits = [...context.nodes]
    .filter((node) => node.type === 'conduit')
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const node of conduits) {
    evaluated += 1;
    const entity = { kind: 'node' as const, id: node.id };
    const label = labelOfNode(context.graph, node.id);
    const data = node.data as Record<string, unknown> | undefined;
    const rawType = typeof data?.conduitType === 'string' ? data.conduitType : null;
    const rawAssigned = Array.isArray(data?.assignedEdges) ? (data.assignedEdges as unknown[]) : null;

    if (rawAssigned === null || rawAssigned.length === 0) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Leerrohr ${label}: keine Kabelzuordnung — welcher Füllgrad gilt, ist nicht bestimmbar.`,
          autoFixRemedy:
            'Der Leerrohr-Karte die durchgeführten Kabel zuordnen (zugeordnete Leitungen), damit der Füllgrad gerechnet werden kann.',
        })
      );
      continue;
    }

    const assigned = rawAssigned.filter(
      (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0
    );
    const invalidEntryCount = rawAssigned.length - assigned.length;
    const uniqueAssigned = [...new Set(assigned)];
    const duplicateReferenceCount = assigned.length - uniqueAssigned.length;
    const assignedSorted = uniqueAssigned.sort();
    const assignedCables = assignedSorted
      .map((edgeId) => ({ edgeId, cable: context.graph.cableById.get(edgeId) }))
      .filter((entry): entry is { edgeId: string; cable: CableModel } => entry.cable !== undefined);
    const unresolvedAssignmentCount = assignedSorted.filter(
      (edgeId) => !context.graph.cableById.has(edgeId)
    ).length;
    const invalidAssignmentCount = invalidEntryCount + duplicateReferenceCount;
    const crossSections = assignedCables.map((entry) => entry.cable.crossSectionMm2);
    const outcome = conduitFillOutcome(
      rawType,
      crossSections,
      unresolvedAssignmentCount,
      invalidAssignmentCount
    );

    if (outcome.kind === 'unknown-type') {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Leerrohr ${label}: Typ „${rawType ?? '(nicht angegeben)'}“ hat keinen Innendurchmesser in der Tabelle — der Füllgrad ist nicht bestimmbar.`,
          autoFixRemedy: `Leerrohrtyp aus der Tabelle wählen (${Object.keys(VDE_CONDUIT_INNER_DIAMETERS).join(', ')}).`,
        })
      );
      continue;
    }

    if (outcome.kind === 'missing-assignment') {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Leerrohr ${label}: keine auflösbare Kabelzuordnung — der Füllgrad ist nicht bestimmbar.`,
          autoFixRemedy: 'Dem Leerrohr mindestens ein vorhandenes elektrisches Kabel zuordnen.',
        })
      );
      continue;
    }

    if (outcome.kind === 'invalid-assignment') {
      const staleReferenceText =
        outcome.unresolvedCount > 0
          ? ` Zusätzlich verweisen ${outcome.unresolvedCount} eindeutige ID(s) auf keine vorhandene Kante.`
          : '';
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Leerrohr ${label}: ${outcome.count} doppelte oder leere/ungültige Kabelzuordnung(en).${staleReferenceText} Der Füllgrad ist nicht bestimmbar.`,
          autoFixRemedy:
            'Doppelte, leere oder ungültige Zuordnungen bereinigen und veraltete IDs entfernen oder die fehlenden Kabel wiederherstellen.',
        })
      );
      continue;
    }

    if (outcome.kind === 'unresolved-assignment') {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Leerrohr ${label}: ${outcome.count} Kabelzuordnung(en) verweisen nicht auf ein vorhandenes elektrisches Kabel.`,
          autoFixRemedy: 'Veraltete Zuordnungen entfernen oder die fehlenden Kabel im Plan wiederherstellen.',
        })
      );
      continue;
    }

    if (outcome.kind === 'unknown-cross-section') {
      const unknown = assignedCables[outcome.index]?.edgeId ?? '(unbekannt)';
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Leerrohr ${label}: für Kabel ${unknown} ist kein Außendurchmesser hinterlegt — der Füllgrad ist nicht bestimmbar.`,
          autoFixRemedy:
            'Kabelquerschnitt mit einem tabellierten Wert oder einem geprüften Hersteller-Außendurchmesser angeben.',
        })
      );
      continue;
    }

    if (outcome.kind === 'missing-cross-section') {
      const missing = assignedCables[outcome.index]?.edgeId ?? '(unbekannt)';
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Leerrohr ${label}: für Kabel ${missing} fehlt der Querschnitt — der Füllgrad wäre geraten.`,
          autoFixRemedy:
            'Querschnitt des zugeordneten Kabels eintragen oder das Kabel aus der Leerrohr-Zuordnung entfernen.',
        })
      );
      continue;
    }

    if (outcome.overfilled) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          calculatedValue: outcome.percent,
          allowedLimit: VDE_MAX_CONDUIT_FILL_PERCENT,
          unit: '%',
          message: `Leerrohr ${label} (${rawType}): Füllgrad ${outcome.percent.toFixed(0)} % überschreitet die zulässigen ${VDE_MAX_CONDUIT_FILL_PERCENT} %.`,
          autoFixRemedy: outcome.recommendedType
            ? `Größeres Leerrohr wählen (mindestens ${outcome.recommendedType}) oder Kabel auf ein zweites Rohr verteilen, bis der Füllgrad ≤ 40 % liegt.`
            : 'Kabel auf ein zweites Rohr verteilen oder die Leitung kürzen — auch das größte Rohr der Tabelle reicht bei diesem Bündel nicht.',
        })
      );
    }

    // Quervergleich Leerrohr → thermische Häufung und Spannungsband-Trennung:
    // Mehrere eigenständige Stromkreise im selben Leerrohr verlangen einen
    // Häufungsfaktor für mindestens min(n_Stromkreise, VDE_GROUP_FACTORS_MAX_N).
    // Plus-/Minusleiter desselben Zweigs zählen dabei als EIN Stromkreis;
    // nicht-elektrische bzw. Fluid-Leitungen bleiben ausgeschlossen.
    const assignedPlanEdges = assignedSorted
      .map((edgeId) => {
        const cable = context.graph.cableById.get(edgeId);
        if (cable && (cable.domain === 'NON_ELECTRICAL' || cable.domain === 'FLUID')) {
          return undefined;
        }
        return context.edges.find((edge) => edge.id === edgeId);
      })
      .filter((edge): edge is (typeof context.edges)[number] => edge !== undefined);
    const { circuitCount, loadedEdgeIds } = countDistinctConduitCircuits(assignedPlanEdges, context.nodes);
    if (circuitCount >= 2) {
      const requiredBundledN = Math.min(circuitCount, VDE_GROUP_FACTORS_MAX_N);
      const underBundledEdgeIds: string[] = [];
      for (const edgeId of loadedEdgeIds) {
        const resolved = explicitCableConditionsFor(context, edgeId);
        if (resolved.kind === 'invalid') continue;
        if (resolved.kind === 'resolved') {
          if (resolved.conditions.manufacturerIzA !== undefined) continue;
          if (resolved.conditions.bundledCircuits < requiredBundledN) {
            underBundledEdgeIds.push(edgeId);
          }
        } else if (explicitBundledCircuitsFor(context, edgeId) < requiredBundledN) {
          underBundledEdgeIds.push(edgeId);
        }
      }
      if (underBundledEdgeIds.length > 0) {
        const exceedsTableMax = circuitCount > VDE_GROUP_FACTORS_MAX_N;
        const tableCapNotice = exceedsTableMax
          ? ` (Hinweis: ${circuitCount} Stromkreise überschreiten den Tabellenbereich n = 1…${VDE_GROUP_FACTORS_MAX_N}; mindestens n = ${requiredBundledN} ansetzen oder auf ein zweites Leerrohr aufteilen.)`
          : '';
        const remedyCapHint = exceedsTableMax
          ? ` oder die ${circuitCount} Stromkreise (über Tabellenmaximum n = ${VDE_GROUP_FACTORS_MAX_N}) auf mehrere Leerrohre aufteilen`
          : '';
        events.push(
          auditEvent({
            ruleId,
            entity,
            severity: 'EFFICIENCY_WARNING',
            kind: 'VIOLATION',
            calculatedValue: circuitCount,
            allowedLimit: requiredBundledN,
            unit: 'Stromkreise',
            equation: `n_Häufung ≥ min(n_Stromkreise, ${VDE_GROUP_FACTORS_MAX_N}) ⇒ Häufungsfaktor k_B(n) anwenden`,
            counterexample: underBundledEdgeIds,
            message: `Leerrohr ${label} (${rawType}): ${circuitCount} Stromkreise liegen gemeinsam im Leerrohr, aber ${underBundledEdgeIds.length} zugeordnete Leitung(en) sind mit weniger als n = ${requiredBundledN} Häufungs-Stromkreisen bewertet.${tableCapNotice}`,
            autoFixRemedy: `Im Leerrohr-Inspektor den Häufungsfaktor (n = ${requiredBundledN}, VDE_GROUP_FACTORS) für die gebündelten Leitungen explizit anwenden${remedyCapHint} oder im Leitungs-Inspektor prüfen, ob die Stromkreise gleichzeitig belastet sind.`,
          })
        );
      }
    }

    // Trennung der Spannungsbänder: Band II (230 V AC / AC_LV) und Band I (DC-Kleinspannung / DC_ELV)
    // dürfen sich kein gemeinsames Leerrohr ohne räumliche Trennung oder spannungsfeste Isolierung teilen.
    const acBandEdgeIds: string[] = [];
    const dcBandEdgeIds: string[] = [];
    for (const edgeId of loadedEdgeIds) {
      const cable = context.graph.cableById.get(edgeId);
      if (!cable) continue;
      if (cable.domain === 'AC_LV') {
        acBandEdgeIds.push(edgeId);
      } else if (cable.domain === 'DC_ELV') {
        dcBandEdgeIds.push(edgeId);
      }
    }
    if (acBandEdgeIds.length > 0 && dcBandEdgeIds.length > 0) {
      const mixedEdgeIds = [...acBandEdgeIds, ...dcBandEdgeIds].sort();
      events.push(
        auditEvent({
          ruleId,
          entity,
          severity: 'CODE_VIOLATION',
          kind: 'VIOLATION',
          calculatedValue: 2,
          allowedLimit: 1,
          unit: 'Spannungsbänder',
          equation: 'Spannungsbänder im Leerrohr: ¬(AC_LV ∧ DC_ELV) ohne Trennung/Spannungsfestigkeit',
          counterexample: mixedEdgeIds,
          message: `Leerrohr ${label} (${rawType}): Band II (230 V AC: ${acBandEdgeIds.length} Leitung(en)) und Band I (DC-Kleinspannung: ${dcBandEdgeIds.length} Leitung(en)) liegen gemeinsam im selben Leerrohr ohne nachgewiesene Trennung oder spannungsfeste Isolierung.`,
          autoFixRemedy:
            '230-V-AC- und DC-Leitungen in getrennten Leerrohren verlegen, ein Leerrohr bzw. einen Kanal mit Trennwand verwenden oder ausschließlich Leitungen mit durchgehender Isolierung für die höchste auftretende Spannung (230 V AC) einsetzen.',
        })
      );
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// AMP-007 — Strombelastbarkeit Batterie-Hauptschalter
// ============================================================================

export function checkMainSwitchAmpacity(context: PassContext): CheckResult {
  const ruleId = 'AMP-007-main-switch-ampacity' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;

  const switches = context.nodes
    .filter((node) => node.type === 'mainSwitch')
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const sw of switches) {
    evaluated += 1;
    const entity = { kind: 'node' as const, id: sw.id };
    const label = labelOfNode(context.graph, sw.id);
    const rawRating = (sw.data as Record<string, unknown> | undefined)?.rating;
    const ratingA =
      typeof rawRating === 'number'
        ? rawRating
        : typeof rawRating === 'string'
          ? Number(rawRating.trim().replace(',', '.'))
          : Number.NaN;

    if (!Number.isFinite(ratingA) || ratingA <= 0) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Batterie-Hauptschalter „${label}“: zulässiger Dauerstrom (A) fehlt — die Belastbarkeit ist nicht prüfbar.`,
          autoFixRemedy:
            'Dauerstrom des Batterie-Hauptschalters in Ampere im Inspektor eintragen (z. B. 250 A).',
        })
      );
      continue;
    }

    const connected = cablesAt(context.graph, sw.id).filter(
      (cable) => cable.carrier === 'dc' || cable.carrier === 'solar'
    );
    if (connected.length === 0) continue;

    const summary = poleCurrentSummary(connected, sw.id);
    if (summary.hasUnknown) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Batterie-Hauptschalter „${label}“: nachgelagerter Betriebsstrom ist nicht bestimmbar — Belastbarkeit gegen ${formatDeFixed(ratingA, 1)} A nicht prüfbar.`,
          autoFixRemedy: 'Leistung (W) oder Strom (A) aller angeschlossenen Verbraucher eintragen.',
        })
      );
      continue;
    }

    const switchedCurrentA = summary.currentA;
    if (switchedCurrentA > ratingA + EPSILON_A) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          calculatedValue: switchedCurrentA,
          allowedLimit: ratingA,
          unit: 'A',
          equation: 'I_b,geschaltet ≤ I_n,Schalter',
          message: `Batterie-Hauptschalter „${label}“: geschalteter Betriebsstrom I_b = ${formatDeFixed(switchedCurrentA, 1)} A überschreitet den zulässigen Dauerstrom ${formatDeFixed(ratingA, 1)} A.`,
          autoFixRemedy: `Batterie-Hauptschalter mit mindestens ${Math.ceil(switchedCurrentA)} A Dauerstrom wählen oder die geschaltete Spitzenlast auf ≤ ${formatDeFixed(ratingA, 1)} A begrenzen.`,
        })
      );
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// AMP-008 — Strombelastbarkeit Netzvorrangschaltung (ATS) / Kombi-Wechselrichter
// ============================================================================

function parsePositiveRating(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : Number.NaN;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === '') return Number.NaN;
    const parsed = Number(trimmed.replace(',', '.'));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : Number.NaN;
  }
  return Number.NaN;
}

function isAcInCable(
  cable: {
    from: { nodeId: string; handleId: string | null };
    to: { nodeId: string; handleId: string | null };
  },
  nodeId: string
): boolean {
  return cable.to.nodeId === nodeId && cable.to.handleId === 'ac_in';
}

export function checkTransferSwitchAmpacity(context: PassContext): CheckResult {
  const ruleId = 'AMP-008-transfer-switch-ampacity' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;

  const candidates = context.nodes
    .filter((node) => {
      if (node.type === 'transferSwitch') return true;
      if (!isAcConverterNodeType(node.type)) return false;
      const data = node.data as Record<string, unknown> | undefined;
      return hasAcConverterTransferSwitchScope(data);
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const node of candidates) {
    evaluated += 1;
    const entity = { kind: 'node' as const, id: node.id };
    const label = labelOfNode(context.graph, node.id);
    const isAcConverter = isAcConverterNodeType(node.type);
    const isPowerstation = node.type === 'powerstation';
    const deviceKind = isPowerstation
      ? 'Powerstation'
      : isAcConverter
        ? 'Kombi-Wechselrichter (ATS)'
        : 'Netzvorrangschaltung';
    const data = node.data as Record<string, unknown> | undefined;
    const ratingA = parsePositiveRating(data?.transferSwitchAmps);

    if (!Number.isFinite(ratingA)) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `${deviceKind} „${label}“: Transferschalter-Nennstrom (transferSwitchAmps) fehlt oder ist ungültig — die Belastbarkeit ist nicht prüfbar.`,
          autoFixRemedy:
            'Zulässigen Dauerstrom des Transferschalters in Ampere im Inspektor eintragen (z. B. 16 A oder 32 A).',
        })
      );
      continue;
    }

    const acCables = cablesAt(context.graph, node.id).filter((cable) => cable.carrier === 'ac');
    if (acCables.length === 0) continue;

    if (isAcConverter) {
      const acInCables = acCables.filter((cable) => isAcInCable(cable, node.id));
      const acOutCables = acCables.filter((cable) => !isAcInCable(cable, node.id));
      if (acCables.some((cable) => cable.currentA === null)) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: `${deviceKind} „${label}“: AC-Betriebsstrom ist nicht bestimmbar — Belastbarkeit gegen ${formatDeFixed(ratingA, 1)} A nicht prüfbar.`,
            autoFixRemedy: 'Leistung (W) aller angeschlossenen 230-V-Verbraucher eintragen.',
          })
        );
        continue;
      }
      const acInA = acInCables.reduce((sum, cable) => sum + (cable.currentA ?? 0), 0);
      const acOutA = acOutCables.reduce((sum, cable) => sum + (cable.currentA ?? 0), 0);
      const effectiveA = Math.max(acInA, acOutA);
      if (effectiveA > ratingA + EPSILON_A) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            calculatedValue: effectiveA,
            allowedLimit: ratingA,
            unit: 'A',
            equation: 'I_AC,ATS ≤ I_n,ATS',
            message: `${deviceKind} „${label}“: AC-Strom I_AC = ${formatDeFixed(effectiveA, 1)} A überschreitet den Transferschalter-Nennstrom ${formatDeFixed(ratingA, 1)} A.`,
            autoFixRemedy: `${
              isPowerstation ? 'Powerstation' : 'Kombi-Wechselrichter'
            } mit höherem Transferschalter-Nennstrom (mindestens ${Math.ceil(effectiveA)} A) wählen oder 230-V-Last bzw. Ladestrom reduzieren.`,
          })
        );
      }
      continue;
    }

    // Standalone transferSwitch: bevorzugte Messung an den Ausgangsleitungen (`ac_out` / from === node.id).
    const outgoing = acCables.filter(
      (cable) => cable.from.nodeId === node.id || cable.from.handleId === 'ac_out'
    );
    const relevant = outgoing.length > 0 ? outgoing : acCables;

    if (relevant.some((cable) => cable.currentA === null)) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `${deviceKind} „${label}“: AC-Durchleitungsstrom ist nicht bestimmbar — Belastbarkeit gegen ${formatDeFixed(ratingA, 1)} A nicht prüfbar.`,
          autoFixRemedy: 'Leistung (W) aller angeschlossenen 230-V-Verbraucher eintragen.',
        })
      );
      continue;
    }

    const passThroughA =
      outgoing.length > 0
        ? relevant.reduce((sum, cable) => sum + (cable.currentA ?? 0), 0)
        : Math.max(...relevant.map((cable) => cable.currentA ?? 0));

    if (passThroughA > ratingA + EPSILON_A) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          calculatedValue: passThroughA,
          allowedLimit: ratingA,
          unit: 'A',
          equation: 'I_AC,ATS ≤ I_n,ATS',
          message: `${deviceKind} „${label}“: AC-Durchleitungsstrom I_AC = ${formatDeFixed(passThroughA, 1)} A überschreitet den zulässigen Dauerstrom ${formatDeFixed(ratingA, 1)} A.`,
          autoFixRemedy: `Netzvorrangschaltung mit mindestens ${Math.ceil(passThroughA)} A Dauerstrom wählen oder die gleichzeitig angeschlossene 230-V-Last auf ≤ ${formatDeFixed(ratingA, 1)} A begrenzen.`,
        })
      );
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// AMP-009 — AC-Eingangslimit Kombi-Wechselrichter
// ============================================================================

export function checkAcInputLimitAmpacity(context: PassContext): CheckResult {
  const ruleId = 'AMP-009-ac-input-limit' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;

  const converters = context.nodes
    .filter((node) => {
      if (!isAcConverterNodeType(node.type)) return false;
      const data = node.data as Record<string, unknown> | undefined;
      if (hasExplicitAcConverterField(data?.acInputLimitAmps)) return true;
      if (!isCombiAcConverterData(data)) return false;
      return cablesAt(context.graph, node.id).some(
        (cable) => cable.carrier === 'ac' && isAcInCable(cable, node.id)
      );
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const inv of converters) {
    evaluated += 1;
    const entity = { kind: 'node' as const, id: inv.id };
    const label = labelOfNode(context.graph, inv.id);
    const isPowerstation = inv.type === 'powerstation';
    const deviceKind = isPowerstation ? 'Powerstation' : 'Kombi-Wechselrichter';
    const inspectorName = isPowerstation ? 'Powerstation-Inspektor' : 'Wechselrichter-Inspektor';
    const data = inv.data as Record<string, unknown> | undefined;
    const limitA = parsePositiveRating(data?.acInputLimitAmps);

    if (!Number.isFinite(limitA)) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `${deviceKind} „${label}“: AC-Eingangslimit (acInputLimitAmps) fehlt oder ist ungültig — der Landstrom-Eingang ist nicht prüfbar.`,
          autoFixRemedy: `AC-Eingangslimit in Ampere im ${inspectorName} eintragen (z. B. 16 A für Campingplatz-Landstrom).`,
        })
      );
      continue;
    }

    const acInCables = cablesAt(context.graph, inv.id).filter(
      (cable) => cable.carrier === 'ac' && isAcInCable(cable, inv.id)
    );
    if (acInCables.length === 0) continue;

    if (acInCables.some((cable) => cable.currentA === null)) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `${deviceKind} „${label}“: AC-Eingangsstrom ist nicht bestimmbar — Prüfung gegen ${formatDeFixed(limitA, 1)} A nicht möglich.`,
          autoFixRemedy: 'Leistung (W) aller nachgelagerten 230-V-Verbraucher eintragen.',
        })
      );
      continue;
    }

    const acInCurrentA = acInCables.reduce((sum, cable) => sum + (cable.currentA ?? 0), 0);
    if (acInCurrentA > limitA + EPSILON_A) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          calculatedValue: acInCurrentA,
          allowedLimit: limitA,
          unit: 'A',
          equation: 'I_AC,in ≤ I_limit,AC',
          message: `${deviceKind} „${label}“: AC-Eingangsstrom I_AC,in = ${formatDeFixed(acInCurrentA, 1)} A (Durchleitung + Ladegerät) überschreitet das AC-Eingangslimit ${formatDeFixed(limitA, 1)} A.`,
          autoFixRemedy: `AC-Eingangslimit prüfen, 230-V-Last reduzieren oder integrierten Ladestrom (chargerAmps) senken, sodass I_AC,in ≤ ${formatDeFixed(limitA, 1)} A bleibt.`,
        })
      );
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// AMP-010 — Strombelastbarkeit DC-Sammelschiene & Sicherungsverteiler (ein- & zweipolig, inkl. Sicherungsplätze)
// ============================================================================

function cableToThroughCurrentInput(cable: CableModel): NodeThroughCurrentCable {
  const explanation = cable.currentExplanation;
  return {
    fromNodeId: cable.from.nodeId,
    toNodeId: cable.to.nodeId,
    operatingCurrent: cable.currentA,
    flowDirection: explanation?.flowDirection ?? 'unknown',
    path: explanation?.path,
    ...(explanation?.loadFlow !== undefined ? { loadFlow: explanation.loadFlow } : {}),
    ...(explanation?.altLoadFlow !== undefined ? { altLoadFlow: explanation.altLoadFlow } : {}),
    ...(explanation?.chargeFlow !== undefined ? { chargeFlow: explanation.chargeFlow } : {}),
    ...(explanation?.loadDirection !== undefined ? { loadDirection: explanation.loadDirection } : {}),
    ...(explanation?.chargeDirection !== undefined ? { chargeDirection: explanation.chargeDirection } : {}),
    ...(explanation?.loadPath !== undefined ? { loadPath: explanation.loadPath } : {}),
    ...(explanation?.chargePath !== undefined ? { chargePath: explanation.chargePath } : {}),
  };
}

function poleCurrentSummary(
  cables: readonly CableModel[],
  nodeId: string
): { currentA: number; hasUnknown: boolean } {
  const summary = summarizeNodeThroughCurrent(cables.map(cableToThroughCurrentInput), nodeId);
  return {
    currentA: summary.currentA,
    hasUnknown: summary.hasUnknown,
  };
}

export function checkBusbarAmpacity(context: PassContext): CheckResult {
  const ruleId = 'AMP-010-busbar-ampacity' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;

  const busbars = context.nodes
    .filter((node) => node.type === 'busbar' || node.type === 'fusedBusbar')
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const busbar of busbars) {
    evaluated += 1;
    const isFusedBusbarNode = busbar.type === 'fusedBusbar';
    const deviceLabel = isFusedBusbarNode ? 'Sicherungsverteiler' : 'Sammelschiene';
    const entity = { kind: 'node' as const, id: busbar.id };
    const label = labelOfNode(context.graph, busbar.id);
    const data = busbar.data as Record<string, unknown> | undefined;
    const ratingA = parsePositiveRating(data?.rating);
    const role = busbarRoleOf(data);
    const isFusedModeBusbar = busbar.type === 'busbar' && isBusbarFused(data);

    if (isFusedModeBusbar) {
      const branchRatingA = parsePositiveRating(data?.branchFuseRating);
      if (!Number.isFinite(branchRatingA)) {
        events.push(
          auditEvent({
            ruleId,
            entity,
            kind: 'UNVERIFIABLE',
            message: `Abgesicherte Sammelschiene „${label}“: Nennstrom der integrierten Abgangssicherung fehlt — Abgangsschutz ist nicht prüfbar.`,
            autoFixRemedy:
              'Nennstrom der integrierten Abgangssicherung in Ampere im Inspektor eintragen (z. B. 100 A).',
          })
        );
      }

      const fuseSlots = parsePositiveRating(data?.fuseSlots);
      if (Number.isFinite(fuseSlots)) {
        const positiveOutgoing = cablesAt(context.graph, busbar.id).filter(
          (cable) => isDcLike(cable) && cable.from.nodeId === busbar.id && cable.from.polarity === 'positive'
        );
        if (positiveOutgoing.length > fuseSlots) {
          events.push(
            auditEvent({
              ruleId,
              entity,
              calculatedValue: positiveOutgoing.length,
              allowedLimit: fuseSlots,
              unit: 'Abgänge',
              equation: 'N_Abgänge ≤ N_Sicherungsplätze',
              message: `Abgesicherte Sammelschiene „${label}“: ${positiveOutgoing.length} positive DC-Abgänge überschreiten die ${fuseSlots} verfügbaren Sicherungsplätze.`,
              autoFixRemedy: `Sicherungsplätze erhöhen, einen zweiten Verteiler ergänzen oder Abgänge auf maximal ${fuseSlots} reduzieren.`,
            })
          );
        }
      }
    }

    if (!Number.isFinite(ratingA)) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: isFusedBusbarNode
            ? `Sicherungsverteiler „${label}“: zulässiger Schienen-Dauerstrom (A) fehlt — die Belastbarkeit ist nicht prüfbar.`
            : `Sammelschiene „${label}“: zulässiger Dauerstrom (A) fehlt — die Belastbarkeit ist nicht prüfbar.`,
          autoFixRemedy: isFusedBusbarNode
            ? 'Zulässigen Dauerstrom der Sammelschiene in Ampere im Inspektor eintragen (z. B. 1000 A oder 200 A).'
            : 'Dauerstrom der Sammelschiene in Ampere laut Datenblatt im Inspektor eintragen (z. B. 250 A oder 1000 A).',
        })
      );
      continue;
    }

    const connected = cablesAt(context.graph, busbar.id).filter(isDcLike);
    if (connected.length === 0) continue;

    let railCurrentA: number;
    let hasUnknown: boolean;

    // Bei zweipoligen Sammelschienen und Sicherungsverteilern Plus- und Minus-Schiene
    // getrennt summieren und das Maximum nehmen, um Hin-/Rückleiter nicht doppelt zu zählen.
    if (role === 'dual' || isFusedBusbarNode) {
      const plusCables = connected.filter(
        (cable) =>
          (cable.from.nodeId === busbar.id && cable.from.polarity === 'positive') ||
          (cable.to.nodeId === busbar.id && cable.to.polarity === 'positive')
      );
      const minusCables = connected.filter(
        (cable) =>
          (cable.from.nodeId === busbar.id && cable.from.polarity === 'negative') ||
          (cable.to.nodeId === busbar.id && cable.to.polarity === 'negative')
      );
      const plusSummary = poleCurrentSummary(plusCables, busbar.id);
      const minusSummary = poleCurrentSummary(minusCables, busbar.id);
      hasUnknown = plusSummary.hasUnknown || minusSummary.hasUnknown;
      railCurrentA = Math.max(plusSummary.currentA, minusSummary.currentA);
    } else {
      const summary = poleCurrentSummary(connected, busbar.id);
      hasUnknown = summary.hasUnknown;
      railCurrentA = summary.currentA;
    }

    if (hasUnknown) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `${deviceLabel} „${label}“: angeschlossener DC-Betriebsstrom ist nicht bestimmbar — Belastbarkeit gegen ${formatDeFixed(ratingA, 1)} A nicht prüfbar.`,
          autoFixRemedy:
            'Leistung (W) oder Strom (A) aller angeschlossenen DC-Verbraucher und Quellen eintragen.',
        })
      );
      continue;
    }

    if (railCurrentA > ratingA + EPSILON_A) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          calculatedValue: railCurrentA,
          allowedLimit: ratingA,
          unit: 'A',
          equation: 'I_b,Schiene ≤ I_n,Schiene',
          message: `${deviceLabel} „${label}“: Dauerbetriebsstrom I_b = ${formatDeFixed(railCurrentA, 1)} A überschreitet den zulässigen Nennstrom ${formatDeFixed(ratingA, 1)} A.`,
          autoFixRemedy: `${deviceLabel} mit mindestens ${Math.ceil(railCurrentA)} A Dauerstrom wählen oder die Gesamtlast auf ≤ ${formatDeFixed(ratingA, 1)} A begrenzen.`,
        })
      );
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// AMP-011 — Strombelastbarkeit Batterie-Shunt
// ============================================================================

export function checkShuntAmpacity(context: PassContext): CheckResult {
  const ruleId = 'AMP-011-shunt-ampacity' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;

  const shunts = context.nodes
    .filter((node) => node.type === 'shunt')
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const shunt of shunts) {
    evaluated += 1;
    const entity = { kind: 'node' as const, id: shunt.id };
    const label = labelOfNode(context.graph, shunt.id);
    const ratingA = parsePositiveRating((shunt.data as Record<string, unknown> | undefined)?.rating);

    if (!Number.isFinite(ratingA)) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Batteriemonitor (Shunt) „${label}“: zulässiger Dauerstrom (A) fehlt — die Belastbarkeit ist nicht prüfbar.`,
          autoFixRemedy:
            'Dauerstrom des Shunts in Ampere laut Datenblatt im Inspektor eintragen (z. B. 500 A).',
        })
      );
      continue;
    }

    const connected = cablesAt(context.graph, shunt.id).filter(isDcLike);
    if (connected.length === 0) continue;

    const summary = poleCurrentSummary(connected, shunt.id);
    if (summary.hasUnknown) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Batteriemonitor (Shunt) „${label}“: Batteriestrom ist nicht bestimmbar — Belastbarkeit gegen ${formatDeFixed(ratingA, 1)} A nicht prüfbar.`,
          autoFixRemedy:
            'Leistung (W) oder Strom (A) aller angeschlossenen DC-Verbraucher und Quellen eintragen.',
        })
      );
      continue;
    }

    const shuntCurrentA = summary.currentA;

    if (shuntCurrentA > ratingA + EPSILON_A) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          calculatedValue: shuntCurrentA,
          allowedLimit: ratingA,
          unit: 'A',
          equation: 'I_b,Shunt ≤ I_n,Shunt',
          message: `Batteriemonitor (Shunt) „${label}“: Dauerbetriebsstrom I_b = ${formatDeFixed(shuntCurrentA, 1)} A überschreitet den zulässigen Nennstrom ${formatDeFixed(ratingA, 1)} A.`,
          autoFixRemedy: `Shunt mit mindestens ${Math.ceil(shuntCurrentA)} A Dauerstrom wählen oder die Gesamtlast auf ≤ ${formatDeFixed(ratingA, 1)} A begrenzen.`,
        })
      );
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

// ============================================================================
// AMP-012 — 12-V-DC-Ausgangsbelastbarkeit der Powerstation
// ============================================================================

export function checkPowerstationDcOutAmpacity(context: PassContext): CheckResult {
  const ruleId = 'AMP-012-powerstation-dc-out' as const;
  const events: AuditEvent[] = [];
  let evaluated = 0;

  const powerstations = context.nodes
    .filter((node) => node.type === 'powerstation')
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const ps of powerstations) {
    evaluated += 1;
    const entity = { kind: 'node' as const, id: ps.id };
    const label = labelOfNode(context.graph, ps.id);
    const data = ps.data as Record<string, unknown> | undefined;
    const maxDcOutAmps = parsePositiveRating(data?.maxDcOutAmps);

    if (!Number.isFinite(maxDcOutAmps)) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Powerstation „${label}“: maximal zulässiger 12-V-Ausgangsstrom fehlt — die 12-V-Überlastprüfung ist nicht prüfbar.`,
          autoFixRemedy:
            'Maximalen 12-V-DC-Ausgangsstrom (A) laut Datenblatt im Powerstation-Inspektor eintragen.',
        })
      );
      continue;
    }

    const isPsDcOutPort = (port: { nodeId: string; handleId: string | null }): boolean =>
      port.nodeId === ps.id && (port.handleId === 'dc_out_plus' || port.handleId === 'plus');

    const seenEdgeIds = new Set<string>();
    const dcOutCables = cablesAt(context.graph, ps.id).filter((cable) => {
      if (!isDcLike(cable)) return false;
      if (!(isPsDcOutPort(cable.from) || isPsDcOutPort(cable.to))) return false;
      if (seenEdgeIds.has(cable.edgeId)) return false;
      seenEdgeIds.add(cable.edgeId);
      return true;
    });
    if (dcOutCables.length === 0) continue;

    if (dcOutCables.some((cable) => cable.currentA === null)) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          kind: 'UNVERIFIABLE',
          message: `Powerstation „${label}“: 12-V-Ausgangsstrom ist nicht bestimmbar — Prüfung gegen ${formatDeFixed(maxDcOutAmps, 1)} A nicht möglich.`,
          autoFixRemedy: 'Leistung (W) oder Strom (A) aller angeschlossenen 12-V-Verbraucher eintragen.',
        })
      );
      continue;
    }

    const dcOutLoadA = dcOutCables.reduce((sum, cable) => sum + (cable.currentA ?? 0), 0);
    if (dcOutLoadA > maxDcOutAmps + EPSILON_A) {
      events.push(
        auditEvent({
          ruleId,
          entity,
          calculatedValue: dcOutLoadA,
          allowedLimit: maxDcOutAmps,
          unit: 'A',
          equation: 'I_b,DC-Out ≤ I_max,DC-Out',
          message: `Powerstation „${label}“: angeschlossene 12-V-Verbraucher ziehen ${formatDeFixed(dcOutLoadA, 1)} A — der 12-V-DC-Ausgang ist auf max. ${formatDeFixed(maxDcOutAmps, 1)} A begrenzt.`,
          autoFixRemedy: `12-V-Gesamtlast auf ≤ ${formatDeFixed(maxDcOutAmps, 1)} A reduzieren oder eine Powerstation mit höherem 12-V-DC-Ausgang (z. B. 30 A Anderson) wählen.`,
        })
      );
    }
  }

  return checkOrNotApplicable(ruleId, events, evaluated);
}

/** Alle Prüfungen des Passes 3 in Prüfreihenfolge. */
export function runPass3(context: PassContext): CheckResult[] {
  return [
    checkIbInIz(context),
    checkI2VsIz(context),
    checkSourceProtectionPosition(context),
    checkBreakingCapacity(context),
    checkSelectivity(context),
    checkConduitFill(context),
    checkMainSwitchAmpacity(context),
    checkTransferSwitchAmpacity(context),
    checkAcInputLimitAmpacity(context),
    checkBusbarAmpacity(context),
    checkShuntAmpacity(context),
    checkPowerstationDcOutAmpacity(context),
  ];
}
