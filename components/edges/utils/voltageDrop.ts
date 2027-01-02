import type { Node, Edge } from '@xyflow/react';
import type { CableEdgeData } from '../CableEdge';
import {
  assessCableSelection,
  getEdgeDomain,
  MAX_MODELED_CROSS_SECTION_MM2,
  voltageDropLimitPercent,
  type CableSelection,
} from '../../../lib/electrical';
import { cableSizingFor } from '../../../lib/cableConditions';
import { AC_SYSTEM_VOLTAGE, getSystemVoltage } from '../../../lib/vde-standards';
import {
  getCableCurrents,
  type CableCurrentExplanation,
  type CableCurrentModel,
} from '../../../lib/electricalGraph/currentFlow';
import { solarDropBasisVoltageOf, solarPanelEndOf, type SolarArrayTopology } from '../../../lib/solar';
import { PX_PER_METER } from '../../../lib/units';
import { COPPER_CONDUCTIVITY_70C_MS_PER_MM2 } from '../../../lib/materials';

/**
 * Einheitliche Spannungsfall-Berechnung für Kabel-Kanten.
 *
 * Wird sowohl von der Kanten-Darstellung (CableEdge) als auch von der
 * Canvas-Ebene (FlowCanvas, für zIndex der Fehler-Kanten) verwendet, damit
 * Farbe und Höhe einer Leitung nie auseinanderlaufen. Enthält bewusst keine
 * Änderungen an den Berechnungen in lib/electrical.ts.
 */

export type CableLengthResolution = { length: number; estimated: boolean };

/**
 * Resolves the electrical length shown/used for a cable edge. Explicit plan
 * data wins; for planning assumptions (`lengthIsAssumption`), the conservative
 * maximum of stored and routed length is used when both exist. Otherwise use
 * the routed path in canvas pixels, then the endpoint distance, and finally
 * the caller's fallback when geometry is unavailable.
 */
export function resolveCableLength(
  rawLength: unknown,
  sourcePosition: { x: number; y: number } | undefined,
  targetPosition: { x: number; y: number } | undefined,
  routeLengthPx?: number,
  fallbackMeters = 1,
  lengthIsAssumption = false
): CableLengthResolution {
  const storedM =
    typeof rawLength === 'number' && Number.isFinite(rawLength) && rawLength >= 0 ? rawLength : undefined;
  const routedM =
    typeof routeLengthPx === 'number' && Number.isFinite(routeLengthPx) && routeLengthPx >= 0
      ? routeLengthPx / PX_PER_METER
      : undefined;

  if (storedM !== undefined) {
    if (lengthIsAssumption) {
      return {
        length: routedM !== undefined ? Math.max(storedM, routedM) : storedM,
        estimated: true,
      };
    }
    return { length: storedM, estimated: false };
  }

  if (routedM !== undefined) {
    return { length: routedM, estimated: true };
  }

  if (sourcePosition && targetPosition) {
    const distancePx = Math.hypot(targetPosition.x - sourcePosition.x, targetPosition.y - sourcePosition.y);
    if (Number.isFinite(distancePx)) return { length: distancePx / PX_PER_METER, estimated: true };
  }

  return { length: fallbackMeters, estimated: true };
}

export type EdgeDropInputs = {
  isAC: boolean;
  I: number;
  length: number;
  /**
   * Der VERLEGTE Querschnitt (gespeicherter Wert, sonst die Empfehlung).
   *
   * AUDIT ELE-001: Vorher stand hier `calculateCrossSection(I, length,
   * edge.data.crossSection)` — das ist das Maximum aus Empfehlung und
   * gespeichertem Wert, also die EMPFEHLUNG. Eine zu dünn gespeicherte
   * Leitung (2,5 mm² gespeichert, 10 mm² gerechnet) wurde damit mit 10 mm²
   * bewertet: Der Spannungsfall fiel von real 11,49 % auf gerechnete 2,87 %,
   * die Kante blieb fehlerfrei. Anzeige und Prüfung rechnen jetzt mit dem
   * verlegten Querschnitt; `recommendedCrossSection` steht daneben.
   */
  crossSection: number;
  /** Querschnitt, den Spannungsfall + Thermik fordern (mm²). */
  recommendedCrossSection: number;
  /** true = der verlegte Querschnitt ist kleiner als die Empfehlung. */
  undersized: boolean;
  sysVoltage: number;
};

export type CableEdgeEvaluationInput = {
  edge: Pick<Edge<CableEdgeData>, 'id' | 'source' | 'target' | 'sourceHandle' | 'targetHandle' | 'data'>;
  sourceNode: Node | undefined;
  targetNode: Node | undefined;
  nodes?: readonly Node[];
  edges?: readonly Edge[];
  routeLengthPx?: number;
  sourcePosition?: { x: number; y: number };
  targetPosition?: { x: number; y: number };
  /** Optionaler bereits aufgelöster Betriebsstrom (vermeidet doppelten Lookup in CableEdge). */
  operatingCurrent?: number;
  /** Optionale bereits aufgelöste Stromfluss-Erklärung aus `getCableCurrents` (vermeidet doppelten Lookup). */
  currentExplanation?: CableCurrentExplanation;
  /** Optionale bereits aufgelöste DC-Systemspannung (vermeidet doppelten Lookup in CableEdge); `null` = DC-Inselspannung nicht bestimmbar (kein globaler Fallback). */
  dcSystemVoltage?: number | null;
  /** Optionale bereits aufgelöste Solar-String-Topologie (vermeidet Neuberechnung pro Solar-Kante). */
  solarTopology?: SolarArrayTopology;
  /** Optionaler Lazy-Getter für die Solar-String-Topologie (wird nur für Solar-Kanten aufgerufen). */
  getSolarTopology?: () => SolarArrayTopology;
  /** Optionaler Fallback für Länge ohne Geometrie (Default: 2 m für AC, 1 m für DC/Solar). */
  fallbackLengthMeters?: number;
  /** Optionale bereits aufgelöste Kabellänge in Metern (z. B. aus `edgeLengthOf` im Kabelplan). */
  resolvedLengthMeters?: number;
};

export type CableEdgeEvaluation = EdgeDropInputs & {
  edgeDomain: 'DC_12V' | 'AC_230V' | 'Solar';
  lengthIsEstimated: boolean;
  selection: CableSelection;
  /** `true`, wenn die DC-Inselspannung explizit nicht bestimmbar ist (z. B. Spannungskonflikt / ungeklärte Bank-Topologie). */
  voltageUnverifiable?: boolean;
};

/**
 * Gemeinsame Kanten-Auswertung für `CableEdge`, `errorEdges` und `leitungAria`:
 * löst Domäne, Länge, Betriebsstrom, Bezugsspannung (inkl. Solar-String-Vmp über
 * `solarDropBasisVoltageOf`) sowie verlegten/empfohlenen Querschnitt inkl.
 * Verlegebedingungen an genau EINER Stelle auf.
 */
export function evaluateCableEdge(input: CableEdgeEvaluationInput): CableEdgeEvaluation {
  const {
    edge,
    sourceNode,
    targetNode,
    nodes,
    edges,
    routeLengthPx,
    sourcePosition,
    targetPosition,
    operatingCurrent,
    currentExplanation,
    dcSystemVoltage,
    solarTopology,
    getSolarTopology,
    fallbackLengthMeters,
    resolvedLengthMeters,
  } = input;

  let edgeDomain: 'DC_12V' | 'AC_230V' | 'Solar' =
    edge.data?.edgeDomain ??
    getEdgeDomain(sourceNode?.type, targetNode?.type, edge.sourceHandle, edge.targetHandle);
  if (
    ['solar', 'roofSolar'].includes(sourceNode?.type ?? '') ||
    ['solar', 'roofSolar'].includes(targetNode?.type ?? '')
  ) {
    edgeDomain = 'Solar';
  }
  const isAC = edgeDomain === 'AC_230V';
  const isSolarPanelEdge = Boolean(solarPanelEndOf(sourceNode, targetNode));

  const resolvedExplanation =
    currentExplanation ??
    (nodes && edges && nodes.length > 0 && edges.length > 0 && (operatingCurrent === undefined || !isAC)
      ? getCableCurrents(nodes as Node[], edges as Edge<CableEdgeData>[]).byEdgeId.get(edge.id)
      : undefined);

  const isSolarFlowEdge = !isAC && resolvedExplanation?.calculationMethod === 'solar-panel';
  if (isSolarFlowEdge) {
    edgeDomain = 'Solar';
  }
  const isSolarEdge = isSolarPanelEdge || isSolarFlowEdge;

  const lengthIsAssumption = edge.data?.lengthIsAssumption === true;
  const lengthResolution =
    typeof resolvedLengthMeters === 'number' &&
    Number.isFinite(resolvedLengthMeters) &&
    resolvedLengthMeters >= 0
      ? { length: resolvedLengthMeters, estimated: lengthIsAssumption }
      : resolveCableLength(
          edge.data?.length,
          sourcePosition ?? sourceNode?.position,
          targetPosition ?? targetNode?.position,
          routeLengthPx,
          fallbackLengthMeters ?? (isAC ? 2 : 1),
          lengthIsAssumption
        );
  const { length, estimated: lengthIsEstimated } = lengthResolution;

  const I = operatingCurrent !== undefined ? operatingCurrent : (resolvedExplanation?.operatingCurrent ?? 0);

  let sysVoltage: number;
  let voltageUnverifiable = false;
  if (isAC) {
    sysVoltage = AC_SYSTEM_VOLTAGE;
  } else if (isSolarEdge) {
    const explainedVoltage = resolvedExplanation?.voltage;
    if (
      isSolarFlowEdge &&
      typeof explainedVoltage === 'number' &&
      Number.isFinite(explainedVoltage) &&
      explainedVoltage > 0
    ) {
      sysVoltage = explainedVoltage;
    } else if (nodes && edges) {
      const topology = solarTopology ?? getSolarTopology?.();
      sysVoltage = solarDropBasisVoltageOf({ nodes, edges, edge, topology });
    } else {
      sysVoltage = solarDropBasisVoltageOf(undefined);
    }
  } else if (dcSystemVoltage === null) {
    // Regel M: Bei explizit unbestimmbarer DC-Inselspannung (`voltage-conflict`
    // oder `unassigned-bank-topology`) niemals still auf `getSystemVoltage`
    // zurückfallen.
    sysVoltage = 0;
    voltageUnverifiable = true;
  } else {
    sysVoltage = dcSystemVoltage ?? getSystemVoltage((nodes ?? []) as Node[]);
  }

  const data = edge.data;
  const hasConditionFields =
    data !== undefined &&
    (data.installationCondition !== undefined ||
      data.ambientC !== undefined ||
      data.bundledCircuits !== undefined ||
      data.cableInsulation !== undefined ||
      data.manufacturerIzA !== undefined);
  const cableConditions = hasConditionFields ? data : undefined;

  const storedCrossSection =
    typeof data?.crossSection === 'number' && Number.isFinite(data.crossSection) && data.crossSection > 0
      ? data.crossSection
      : undefined;

  let selection: CableSelection;
  if (voltageUnverifiable) {
    const sizing = cableSizingFor(cableConditions);
    if (!sizing.valid) {
      // Regel M: Bei ungültigen Verlegebedingungen niemals still die
      // Referenz-Belastbarkeit als gültige Empfehlung ausgeben. Da die
      // DC-Inselspannung zusätzlich nicht bestimmbar ist, bleibt nur der
      // Mindestquerschnitt 1,5 mm² (ohne Spannungsfall- oder Thermik-Zusage).
      const recommendedCrossSection = 1.5;
      const installedCrossSection = storedCrossSection ?? recommendedCrossSection;
      selection = {
        installedCrossSection,
        recommendedCrossSection,
        crossSectionIsStored: storedCrossSection !== undefined,
        undersized:
          storedCrossSection !== undefined && installedCrossSection < recommendedCrossSection - 1e-9,
        beyondModeledRange: false,
        requiredTableCurrentA: null,
        maximumModeledCurrentA: 0,
        conditionsValid: false,
        ...(sizing.error !== undefined ? { conditionsError: sizing.error } : {}),
      };
    } else {
      const thermalBoundary = sizing.thermalCrossSection(I);
      const recommendedCrossSection =
        thermalBoundary.status === 'within-model'
          ? thermalBoundary.crossSectionMm2
          : MAX_MODELED_CROSS_SECTION_MM2;
      const installedCrossSection = storedCrossSection ?? recommendedCrossSection;
      const beyondModeledRange = thermalBoundary.status === 'outside-model';
      selection = {
        installedCrossSection,
        recommendedCrossSection,
        crossSectionIsStored: storedCrossSection !== undefined,
        undersized:
          storedCrossSection !== undefined && installedCrossSection < recommendedCrossSection - 1e-9,
        beyondModeledRange,
        requiredTableCurrentA: beyondModeledRange ? I : null,
        maximumModeledCurrentA: thermalBoundary.maximumModeledCurrentA,
        conditionsValid: true,
      };
    }
  } else {
    selection = assessCableSelection(
      I,
      length,
      storedCrossSection,
      isAC ? 'AC_230V' : 'DC_12V',
      sysVoltage,
      cableConditions
    );
  }

  return {
    edgeDomain,
    isAC,
    I,
    length,
    lengthIsEstimated,
    crossSection: selection.installedCrossSection,
    recommendedCrossSection: selection.recommendedCrossSection,
    undersized: selection.undersized,
    sysVoltage,
    selection,
    ...(voltageUnverifiable ? { voltageUnverifiable: true } : {}),
  };
}

/**
 * Optionale pro Durchlauf vorberechnete Modell-Eingaben für `edgeDropInputs`,
 * damit ein Durchlauf über alle Kanten Strommodell, DC-Systemspannung und
 * Solar-Topologie höchstens einmal bestimmt.
 */
export type EdgeDropPassContext = {
  cableCurrents?: CableCurrentModel;
  dcSystemVoltage?: number;
  solarTopology?: SolarArrayTopology;
  getSolarTopology?: () => SolarArrayTopology;
};

/**
 * Rechnet Nennstrom, Länge, Querschnitt und Systemspannung einer Kante aus —
 * identisch zur Anzeige in CableEdge.
 *
 * @param edges Alle Kanten des Plans (für die AC-Last-Berechnung entlang des
 *              AC-Pfads ab der Quell-Node).
 */
export function edgeDropInputs(
  edge: Edge<CableEdgeData>,
  sourceNode: Node | undefined,
  targetNode: Node | undefined,
  nodes: Node[],
  edges: Edge[] = [],
  routeLengthPx?: number,
  passContext?: EdgeDropPassContext
): EdgeDropInputs {
  const currentExplanation = passContext?.cableCurrents?.byEdgeId.get(edge.id);
  const operatingCurrent = passContext?.cableCurrents
    ? (currentExplanation?.operatingCurrent ?? 0)
    : undefined;
  const { isAC, I, length, crossSection, recommendedCrossSection, undersized, sysVoltage } =
    evaluateCableEdge({
      edge,
      sourceNode,
      targetNode,
      nodes,
      edges,
      routeLengthPx,
      operatingCurrent,
      currentExplanation,
      dcSystemVoltage: passContext?.dcSystemVoltage,
      solarTopology: passContext?.solarTopology,
      getSolarTopology: passContext?.getSolarTopology,
    });
  return { isAC, I, length, crossSection, recommendedCrossSection, undersized, sysVoltage };
}

/**
 * Kumulierter Spannungsfall in % (inkl. Vorschaltpfad) für eine Kante.
 *
 * Gilt für DC UND AC: 3 % von 12 V = 0,36 V, 3 % von 230 V = 6,9 V.
 *
 * **Normzitat korrigiert (AUDIT ELE-010):** Hier stand „(DIN VDE 0298-4)“.
 * Die 0298-4 enthält Strombelastbarkeiten, KEINE Spannungsfall-Grenzwerte —
 * `lib/electrical.ts` widerspricht dem ausdrücklich. Die 3 % sind eine
 * dokumentierte Planungs-/Praxisannahme des Modells (üblich sind 3 % Licht /
 * 5 % Sonstiges), keine Klauselgröße. Früher wurden AC-Leitungen hier
 * pauschal übersprungen — lange, hoch belastete 230-V-Leitungen blieben ohne
 * Fehleranzeige.
 */
export function hasVoltageDropError(
  input: Pick<EdgeDropInputs, 'isAC' | 'I' | 'length' | 'crossSection' | 'sysVoltage'> & {
    cumulativeDropVolts: number;
  }
): { totalDropPercentage: number; hasDropError: boolean } {
  const { I, length, crossSection, sysVoltage, cumulativeDropVolts } = input;
  const ownDrop = (I * (length * 2)) / (COPPER_CONDUCTIVITY_70C_MS_PER_MM2 * crossSection);
  const ownPct = sysVoltage > 0 ? (ownDrop / sysVoltage) * 100 : 0;
  const pathPct = sysVoltage > 0 ? (cumulativeDropVolts / sysVoltage) * 100 : 0;
  const totalDropPercentage = ownPct + pathPct;

  // BEFUND K-2 (Behebung 2026-11-06): Die Grenze kam hier als Literal 3 und
  // in `calculateCrossSection` als 4,6 V (2 % von 230 V) — dieselbe Leitung
  // wurde also mit zwei Maßstäben gemessen. Jetzt gilt für AC dieselbe Grenze,
  // mit der dimensioniert wird; DC bleibt bei 3 % (byte-gleich).
  const limit = voltageDropLimitPercent(input.isAC ? 'AC_230V' : 'DC_12V');
  return { totalDropPercentage, hasDropError: totalDropPercentage > limit };
}
