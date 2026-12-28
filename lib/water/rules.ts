/**
 * lib/water/rules.ts — Deklarative Regelmatrix für die 12 Hydraulik- und
 * Winterfestigkeitsprüfungen des Wasserplaners (`lib/water/verifyWater.ts`).
 *
 * Schichtenregel (ADR-0008 / ARCHITECTURE-RULES Regel A & B):
 * Keine Imports aus `components/`, `store/`, `app/` oder `@xyflow/react`.
 *
 * Alle Grenzwerte werden direkt aus `lib/water/types.ts` importiert, sodass
 * Verifikation, `/data/water-rules.json`, `/planer.md` und `llms-full.txt`
 * aus einer einzigen Quelle stammen.
 */

import {
  MAX_PRESSURE_PIPE_VELOCITY_MPS,
  MIN_GRAY_DRAIN_DIAMETER_MM,
  MIN_GRAY_TO_FRESH_RATIO,
  WATER_PIPE_INNER_DIAMETERS,
  type WaterFinding,
  type WaterFindingSeverity,
  type WaterRuleId,
} from './types';

export type WaterRuleCategory = WaterFinding['category'];

export const WATER_RULE_SEVERITIES: readonly WaterFindingSeverity[] = [
  'critical',
  'warning',
  'info',
] as const;

export const WATER_RULE_CATEGORIES: readonly WaterRuleCategory[] = [
  'safety',
  'topology',
  'estimation',
] as const;

export interface WaterPressureDiameterThreshold {
  readonly minExclusiveFlowRateLpm: number | null;
  readonly maxFlowRateLpm: number | null;
  readonly minInnerDiameterMm: number;
  readonly label: string;
}

/**
 * Staffelung der empfohlenen Mindest-Innendurchmesser für Druckleitungen
 * (entspricht `recommendedPressureDiameterMm` in `lib/water/verifyWater.ts`).
 */
export const WATER_PRESSURE_DIAMETER_THRESHOLDS: readonly WaterPressureDiameterThreshold[] = [
  {
    minExclusiveFlowRateLpm: null,
    maxFlowRateLpm: 10,
    minInnerDiameterMm: 10,
    label: '≤ 10 L/min',
  },
  {
    minExclusiveFlowRateLpm: 10,
    maxFlowRateLpm: 15,
    minInnerDiameterMm: 12,
    label: '> 10 bis 15 L/min',
  },
  {
    minExclusiveFlowRateLpm: 15,
    maxFlowRateLpm: null,
    minInnerDiameterMm: 16,
    label: '> 15 L/min',
  },
] as const;

export interface WaterRuleSpec {
  readonly id: WaterRuleId;
  readonly title: string;
  /** Höchster bzw. primärer Schweregrad dieser Prüfregel. */
  readonly severity: WaterFindingSeverity;
  /** Alle möglichen Schweregrade je nach Unterfall in `verifyWaterPlan`. */
  readonly severities: readonly WaterFindingSeverity[];
  /** Primäre Kategorie dieser Prüfregel. */
  readonly category: WaterRuleCategory;
  /** Alle möglichen Kategorien je nach Unterfall in `verifyWaterPlan`. */
  readonly categories: readonly WaterRuleCategory[];
  /** Fachliche Anforderung in Klartext. */
  readonly requirement: string;
  /** Maßgeblicher Grenzwert bzw. Prüfkriterium. */
  readonly threshold: string;
  /** Empfohlene Maßnahme zur Behebung. */
  readonly remedy: string;
  /** true, wenn die Regel fehlende Nutzereingaben als offene Prüflücke (Regel M) meldet. */
  readonly unverifiedOnMissingInput?: boolean;
}

const MIN_GRAY_RATIO_PCT = Math.round(MIN_GRAY_TO_FRESH_RATIO * 100);
const MAX_VELOCITY_LABEL = MAX_PRESSURE_PIPE_VELOCITY_MPS.toFixed(1).replace('.', ',');

/**
 * Vollständige deklarative Matrix aller 12 deterministischen Wasser-Prüfregeln.
 * Die Bijection zu `lib/water/verifyWater.ts` wird in `lib/water/rules.test.ts` geprüft.
 */
export const WATER_RULE_MATRIX: readonly WaterRuleSpec[] = [
  {
    id: 'WATER-ORDER-PREFILTER',
    title: 'Vorfilter auf der Saugseite vor der Wasserpumpe',
    severity: 'warning',
    severities: ['warning'],
    category: 'topology',
    categories: ['topology'],
    requirement:
      'Zwischen Frischwassertank und Druckwasserpumpe muss ein Vorfilter auf der Saugseite eingebunden sein, um Ventile und Membran vor Schmutzpartikeln zu schützen.',
    threshold: 'Reihenfolge: Frischwassertank → Vorfilter → Wasserpumpe',
    remedy:
      'Vorfilter auf der Saugseite zwischen Frischwassertank und Pumpeneingang einsetzen oder versetzen.',
  },
  {
    id: 'WATER-ORDER-ACCUMULATOR',
    title: 'Druckausgleichsgefäß auf der Druckseite hinter der Pumpe',
    severity: 'warning',
    severities: ['warning', 'info'],
    category: 'topology',
    categories: ['topology'],
    requirement:
      'Ein Druckausgleichsgefäß gehört auf die Druckseite direkt hinter die Wasserpumpe (nicht auf die Saugseite) und wird bei angeschlossenen Verbrauchern oder Boilern empfohlen.',
    threshold: 'Reihenfolge: Wasserpumpe → Druckausgleichsgefäß',
    remedy:
      'Druckausgleichsgefäß direkt hinter dem Pumpenausgang anschließen (bei falscher Position von der Saugseite auf die Druckseite versetzen).',
  },
  {
    id: 'WATER-TANK-CAPACITY-MISSING',
    title: 'Tankvolumen (Frisch- oder Abwassertank) fehlt',
    severity: 'info',
    severities: ['info'],
    category: 'estimation',
    categories: ['estimation'],
    requirement:
      'Jeder Frisch- und Abwassertank muss ein positives Volumen in Litern tragen, damit das Tankverhältnis geprüft werden kann (Regel M: keine stillen Defaults).',
    threshold: 'capacityLiters > 0 L',
    remedy: 'Tankvolumen im Bauteil-Inspektor eintragen (z. B. 100 L Frischwasser, 80 L Abwasser).',
    unverifiedOnMissingInput: true,
  },
  {
    id: 'WATER-TANK-RATIO',
    title: 'Abwassertank-Volumen mindestens 70 % des Frischwassertanks',
    severity: 'warning',
    severities: ['warning'],
    category: 'topology',
    categories: ['topology'],
    requirement:
      'Das gesamte Abwasservolumen sollte mindestens 70 % des Frischwasservolumens erreichen, damit der Grauwassertank nicht vorzeitig überläuft.',
    threshold: `Grauwasser / Frischwasser ≥ ${MIN_GRAY_RATIO_PCT} % (Faktor ${MIN_GRAY_TO_FRESH_RATIO})`,
    remedy: `Abwassertank auf mindestens ${MIN_GRAY_RATIO_PCT} % des Frischwassertanks vergrößern oder Frischwassertank anpassen.`,
  },
  {
    id: 'WATER-PIPE-DIAMETER-MISSING',
    title: 'Rohr-Innendurchmesser der Wasserleitung fehlt',
    severity: 'info',
    severities: ['info'],
    category: 'estimation',
    categories: ['estimation'],
    requirement:
      'Für jede Wasserleitung muss ein Innendurchmesser (mm) gewählt sein, damit Durchfluss-, Ablauf- und Stücklistenprüfungen vollständig sind (Regel M).',
    threshold: `innerDiameterMm ∈ {${WATER_PIPE_INNER_DIAMETERS.join(', ')}} mm`,
    remedy:
      'Innendurchmesser im Leitungs-Inspektor wählen (z. B. 12 mm für Druckleitungen, 19 oder 25 mm für Abwasser).',
    unverifiedOnMissingInput: true,
  },
  {
    id: 'WATER-PIPE-DIAMETER-FLOW',
    title: 'Druckleitungs-Innendurchmesser passend zur Pumpen-Fördermenge',
    severity: 'warning',
    severities: ['warning', 'info'],
    category: 'topology',
    categories: ['topology', 'estimation'],
    requirement:
      'Frisch- und Warmwasser-Druckleitungen müssen groß genug für die maximale Pumpen-Fördermenge dimensioniert sein; fehlt die Fördermenge (L/min), wird eine offene Prüflücke gemeldet.',
    threshold: `≤ 10 L/min → ≥ 10 mm; > 10–15 L/min → ≥ 12 mm; > 15 L/min → ≥ 16 mm (v ≤ ${MAX_VELOCITY_LABEL} m/s)`,
    remedy:
      'Fördermenge (L/min) laut Pumpen-Datenblatt eintragen und Innendurchmesser der Druckleitung mindestens auf den empfohlenen Wert erhöhen.',
    unverifiedOnMissingInput: true,
  },
  {
    id: 'WATER-PIPE-DRAIN-DIAMETER',
    title: 'Mindest-Innendurchmesser für drucklose Abwasserleitungen',
    severity: 'warning',
    severities: ['warning'],
    category: 'topology',
    categories: ['topology'],
    requirement:
      'Drucklose Abwasser-/Grauwasserleitungen müssen einen ausreichenden Innendurchmesser haben, um langsames Ablaufen und Verstopfungen zu vermeiden.',
    threshold: `Abwasserleitung ≥ ${MIN_GRAY_DRAIN_DIAMETER_MM} mm (empfohlen 25 mm)`,
    remedy: `Innendurchmesser der Abwasserleitung auf mindestens ${MIN_GRAY_DRAIN_DIAMETER_MM} mm oder 25 mm erhöhen.`,
  },
  {
    id: 'WATER-PRESSURE-MISSING',
    title: 'Druckangabe (Pumpen-Abschaltdruck oder Boiler-Maximaldruck) fehlt',
    severity: 'info',
    severities: ['info'],
    category: 'estimation',
    categories: ['estimation'],
    requirement:
      'Pumpen-Abschaltdruck (bar) und maximal zulässiger Boiler-Betriebsdruck (bar) müssen aus den Gerätedatenblättern vorliegen, um Überdruck sicher auszuschließen (Regel M).',
    threshold: 'cutoffPressureBar > 0 bar (Pumpe) und maxPressureBar > 0 bar (Boiler)',
    remedy: 'Abschaltdruck der Pumpe und Maximaldruck des Boilers laut Datenblatt im Inspektor eintragen.',
    unverifiedOnMissingInput: true,
  },
  {
    id: 'WATER-BOILER-OVERPRESSURE',
    title: 'Pumpen-Abschaltdruck überschreitet Boiler-Maximaldruck',
    severity: 'critical',
    severities: ['critical'],
    category: 'safety',
    categories: ['safety'],
    requirement:
      'Der maximale Abschaltdruck der Wasserpumpe darf den zulässigen Betriebsdruck des Boilers nicht überschreiten, da sonst das Sicherheitsventil auslöst oder der Boiler beschädigt wird.',
    threshold: 'Pumpen-Abschaltdruck (bar) ≤ Boiler-Maximaldruck (bar)',
    remedy:
      'Druckminderer vor dem Boiler einbauen oder eine Wasserpumpe mit niedrigerem Abschaltdruck wählen.',
  },
  {
    id: 'WATER-HOT-SEPARATION',
    title: 'Warmwassertrennung und Leitungskennzeichnung am Boiler',
    severity: 'critical',
    severities: ['critical', 'warning'],
    category: 'safety',
    categories: ['safety'],
    requirement:
      'Leitungen ab dem Boiler-Ausgang müssen als temperaturfeste Warmwasserleitung (hot) markiert sein; Warmwasserleitungen dürfen niemals direkt in einen Frisch- oder Abwassertank zurückgeführt werden.',
    threshold: 'Boiler-Ausgang: pipeType = hot; Ziel ≠ freshWaterTank / grayWaterTank',
    remedy:
      'Boiler-Ausgang auf „Warmwasser“ umstellen und Warmwasserleitungen ausschließlich über Mischventil oder Entnahmestellen (Spüle/Dusche) führen.',
  },
  {
    id: 'WATER-FROST-DRAIN-MISSING',
    title: 'Frostschutzventil für Winterfestigkeit fehlt',
    severity: 'warning',
    severities: ['warning'],
    category: 'safety',
    categories: ['safety'],
    requirement:
      'In Wasserkreisläufen mit Boiler oder Druckwassersystem (Pumpe + Frischwassertank) muss mindestens ein Frostschutz-/Ablassventil zur Winterentleerung eingeplant sein.',
    threshold: '≥ 1 Frostschutzventil bei Boiler oder (Pumpe + Frischwassertank)',
    remedy:
      'Frostschutzventil aus der Kategorie „Schutz“ ergänzen und am Boiler oder tiefsten Leitungsabschnitt anbinden.',
  },
  {
    id: 'WATER-ENERGY-DUPLICATE',
    title: 'Mögliche Doppelzählung gekoppelter Wasser-Verbraucher im Elektrikplan',
    severity: 'warning',
    severities: ['warning'],
    category: 'estimation',
    categories: ['estimation'],
    requirement:
      'Wenn eine Wasserpumpe oder ein elektrischer Boiler mit der Energiebilanz gekoppelt ist (syncToEnergyBalance = true), darf kein gleichartiger manueller Verbraucher im Elektrikplan doppelt gezählt werden.',
    threshold: 'syncToEnergyBalance = true ohne parallelen Pumpen-/Boiler-Verbraucher im Elektrikplan',
    remedy:
      'Entweder den manuellen Pumpen-/Boiler-Verbraucher im Elektrikplan entfernen oder die Energiebilanz-Kopplung im Wasser-Inspektor deaktivieren.',
  },
] as const;

export const WATER_RULE_IDS: readonly WaterRuleId[] = WATER_RULE_MATRIX.map((rule) => rule.id);

const WATER_RULE_BY_ID: ReadonlyMap<WaterRuleId, WaterRuleSpec> = new Map(
  WATER_RULE_MATRIX.map((rule) => [rule.id, rule])
);

export function waterRuleSpec(id: WaterRuleId): WaterRuleSpec {
  const spec = WATER_RULE_BY_ID.get(id);
  if (!spec) {
    throw new RangeError(`Unbekannte Wasser-Prüfregel: ${String(id)}`);
  }
  return spec;
}
