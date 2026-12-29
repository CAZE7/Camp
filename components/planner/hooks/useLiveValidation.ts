import { useMemo } from 'react';
import { type Node, type Edge } from '@xyflow/react';
import { type CableEdgeData } from '../../edges/CableEdge';
import {
  calculateAlternatorUtilization,
  calculateBoosterInputCurrent,
  hasSmartAlternatorControlSignal,
} from '../../../lib/alternator';
import {
  hasImplausibleSolarIsc,
  SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET,
  SOLAR_DESIGN_MIN_TEMPERATURE_C,
  solarArrayTopologyOf,
  solarImpOf,
  solarIscOf,
  solarPanelsOf,
} from '../../../lib/solar'; // ELE-007
import {
  batteryVoltagesCompatible,
  chemistriesParallelSafe,
  nominalVoltageOfBattery,
} from '../../../lib/autoWire/primitives'; // AUTO-003
import { isHouseBattery, reachesHouseBattery } from '../../../lib/autoWire/validation'; // TOPO-002
import type { VerificationReport } from '../../../lib/verify';

import {
  hasAcConverterTransferSwitchScope,
  hasExplicitAcConverterField,
  isAcConverterNodeType,
  isCombiAcConverterData,
} from '../../../lib/domain/acConverter';
import { getSystemVoltage } from '../utils/voltage';
import { isInverterLoadCategory, sizeInverter } from '../../../lib/inverterSizing';
import { getBaseBatteryVoltage } from '../../../lib/vde-standards';
// V2: Bauteilgrenzen und Strombudget kommen aus der elektrischen Ebene —
// eine Tabelle statt verstreuter `node.type ===`-Zweige.
import { deriveBatteryBanks } from '../../../lib/electricalGraph/batteryBank';
import type { DcVoltageIsland } from '../../../lib/electricalGraph/dcVoltageIslands';
import { componentCurrentLimit, resolveComponentConstraints } from '../../../lib/electricalGraph/constraints';
import { computeCurrentBudget, evaluateLoadFeasibility } from '../../../lib/electricalGraph/currentBudget';
import { classifySystemVoltage } from '../../../lib/electricalGraph/powerSystem';
// Topologieabhängige Stromberechnung (eine Rechnung pro Render, gecacht —
// dieselbe Quelle wie Verifikations-Engine und Kanten-Labels).
import { getCableCurrents } from '../../../lib/electricalGraph/currentFlow';
import {
  resolveDcdcSideVoltages,
  resolveDcVoltageIslands,
} from '../../../lib/electricalGraph/dcVoltageIslands';
import { amps, volts } from '../../../lib/units';
import { verificationReportFor, verificationWarnings } from '../utils/verificationWarnings';
import type { AutoWireConflict, AutoWireReport } from '../../../lib/autoWire/conflicts';
// AUDIT T1: Diagnose-Texte (Typ statt `[object Object]`) kommen aus derselben
// Stelle wie alle anderen Modellwert-Texte — keine zweite Implementierung.
import { diagnosticText } from '../../../lib/safeText';
import { allowedPoleForNode, handlePolarity } from '../../../lib/domain/connectionPolicy';
import { edgeDomainOf } from '../../../lib/domain/handleDomains';
import { isRouteLocked } from '../../../lib/electricalGraph/intent';
import { useCableRouteFinalValidation } from '../../edges/utils/cableRouteStore';

export interface ValidationWarning {
  id: string;
  category: 'safety' | 'topology' | 'monitoring' | 'estimation' | 'routing';
  type: 'critical' | 'warning' | 'info';
  /**
   * Nutzer-Schwere der Verifikations-Engine (Auftrag Phase 9):
   * `critical | error | warning | info`. `type` bleibt die dreistufige
   * Anzeigeklasse (Ampelfarbe); `severity` ist die feinere Aussage daneben.
   */
  severity?: 'critical' | 'error' | 'warning' | 'info';
  /** Zustand des Befunds: verletzt / Datenlage unvollständig / erfüllt / nicht anwendbar. */
  status?: 'violated' | 'incomplete' | 'satisfied' | 'not_applicable';
  /** Ursachengruppe (Auftrag Phase 10) — mehrere Befunde, eine Entscheidung. */
  rootCauseId?: string;
  message: string;
  /** Kurzer, laienverständlicher Titel für die Warn-Zentrale. */
  title?: string;
  /** ID der betroffenen Komponente/Leitung, die "Beheben" im Plan fokussiert. */
  focusId?: string;
  /** Ob focusId eine Node oder eine Kante (Leitung) ist. */
  focusType?: 'node' | 'edge';
  /**
   * Strukturierte Messwerte (AUDIT UX-001): Gemessener Ist-Wert der Regel,
   * erwarteter Grenzwert und Einheit — statt nur Prosa im message-String.
   * `ruleId` benennt die Regel maschinenlesbar, `source` die fachliche
   * Grundlage (Modellannahme oder Norm-Kontext).
   */
  ruleId?: string;
  measuredValue?: string;
  expectedValue?: string;
  unit?: string;
  source?: string;
  /**
   * Fertiger Reparaturvorschlag aus der Verifikations-Engine
   * (`AuditEvent.autoFixRemedy`). Gesetzt nur bei Engine-Befunden: Sie
   * formulieren ihre Abhilfe selbst; die Warn-Zentrale zeigt sie bevorzugt
   * an und fällt nur für Altbefunde auf ihre ID-basierte Textzuordnung
   * zurück (siehe `nextStep`).
   */
  remedy?: string;
  /**
   * Der Befund meldet eine **Datenlücke** („nicht entscheidbar"), keine
   * Verletzung. Die Warn-Zentrale formuliert die Folge-Zeile dann als
   * »ungeprüft« statt als »kann überhitzen« — ein UNPROVABLE als Defekt
   * auszugeben wäre eine Behauptung, die die Engine gerade nicht trifft.
   */
  unverified?: boolean;
  /**
   * Strukturierte Befund-Details (Auftrag §14/§16): Betriebsstrom/Nennstrom/
   * Belastbarkeit, contributors, Iz-Faktoren. Die Warn-Zentrale zeigt daraus
   * die kompakte Wertzeile („Betriebsstrom 158,7 A / Zulässig 120,4 A") und
   * das aufklappbare „Warum?\".
   */
  details?: ValidationWarningDetails;
}

/** Strukturierte Befund-Details (Spiegel von `AuditEventDetails`). */
export interface ValidationWarningDetails {
  ibA?: number | null;
  inA?: number | null;
  izA?: number | null;
  calculationMethod?: string;
  /** Knotenfolge des Versorgungspfads (Quelle → Verbraucher). */
  path?: readonly string[];
  /** Verteilungsregel der Parallelpfade (Auftrag Phase 2/4). */
  splitMethod?: string;
  splitConfidence?: string;
  /** Schutzkette eines 230-V-Stromkreises (Auftrag Phase 8). */
  consumerId?: string;
  sourceId?: string | null;
  rcdPresent?: boolean;
  rcdResidualCurrentA?: number | null;
  /** FI-Organe (Kanten-IDs), die diesen Stromkreis nicht schützen. */
  rcdsElsewhere?: readonly string[];
  /** Ursachengruppe (Auftrag Phase 10). */
  rootCauseId?: string;
  contributors?: readonly {
    componentId: string;
    label: string;
    role: 'load' | 'source';
    contribution: number;
  }[];
  assumptions?: readonly string[];
  izBreakdown?: {
    baseIz: number;
    ambientFactor: number;
    groupingFactor: number;
    installationFactor: number;
    plannerSafetyFactor: number;
    correctedIz: number;
    explanation: string;
  };
  protectionChain?: readonly string[];
  /** NET-003: Bewertungsstufe und einzelne 230-V-Modellgrenzen (nur Anzeige). */
  acAssessment?: 'computed' | 'assumption-based' | 'unverifiable';
  acScopeItems?: readonly {
    id: string;
    group: string;
    assessment: 'computed' | 'assumption-based' | 'unverifiable';
    title: string;
    basis: string;
    remedy: string;
  }[];
}

/** Reihenfolge der Schwere für die Sortierung in der Warn-Zentrale. */
export const SEVERITY_ORDER: Record<ValidationWarning['type'], number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

/**
 * AUDIT T1 — Nutzertext ohne `[object Object]`.
 *
 * Diese Datei baut Warnmeldungen aus Knotendaten, deren Felder typseitig lose
 * sind (`label` kommt als `{}` an, Rohwerte als `unknown`). In einem
 * Template-Literal wird daraus stillschweigend die Default-Stringifikation von
 * Object: Die Warn-Zentrale zeigte dann „[object Object]" statt des Bauteils —
 * in genau den Meldungen, die der Nutzer lesen soll, um einen Fehler zu finden.
 * `String(x)` war dabei keine Rettung, sondern dieselbe Falle mit Funktion drum.
 *
 * Bewusst NICHT `safeText` aus `lib/safeText.ts`: Das ist die join-kompatible
 * Variante für Sortierschlüssel und Cache-Signaturen (`true` -> `'true'`,
 * `NaN` -> `'NaN'`). Hier geht es um Nutzertext in einer Warnmeldung, also
 * gilt die Anzeige-Konvention: Boolesche als `ja`/`nein`, Leerzeichen-only und
 * nicht endliche Zahlen als Fallback. Zwei Verträge, zwei Funktionen — aber
 * derselbe Grundsatz, und `diagnosticText` (Diagnose ungültiger Eingaben) ist
 * identisch und liegt deshalb gemeinsam in `lib/safeText.ts`.
 */
function displayText(value: unknown, fallback: string): string {
  if (typeof value === 'string') return value.trim() === '' ? fallback : value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : fallback;
  if (typeof value === 'boolean') return value ? 'ja' : 'nein';
  return fallback;
}

/** Anzeigename eines Knotens: Label, sonst Typ, sonst der übergebene Fallback. */
function nodeLabel(node: { type?: string; data?: unknown } | undefined, fallback: string): string {
  const data = node?.data as { label?: unknown } | undefined;
  const label = displayText(data?.label, '');
  if (label !== '') return label;
  const type = displayText(node?.type, '');
  return type !== '' ? type : fallback;
}

/** Ein benanntes Datenfeld eines Knotens als Text (z. B. `chemistry`). */
function nodeField(node: { data?: unknown } | undefined, field: string, fallback: string): string {
  const data = node?.data as Record<string, unknown> | undefined;
  return displayText(data?.[field], fallback);
}

/**
 * Prüfbericht der Verifikations-Engine für den aktuellen Plan.
 *
 * Der Bericht wird genau EINMAL pro Plan berechnet und an alle Verbraucher
 * (`useLiveValidation`, Prüfsiegel) gereicht: Zwei getrennte Aufrufe könnten
 * bei einem Plan, der sich zwischen zwei Renders nicht ändert, nicht
 * auseinanderlaufen — aber sie würden die Rechnung doppelt bezahlen, und ein
 * späterer Zwischenspeicher hätte zwei Wahrheiten (Regel A: ein Plan, ein
 * Ergebnis).
 */
export function useVerificationReport(
  nodes: Node[],
  edges: Edge<CableEdgeData>[],
  electricalRevision?: number
): VerificationReport {
  const nodesKey = electricalRevision === undefined ? nodes : electricalRevision;
  const edgesKey = electricalRevision === undefined ? edges : electricalRevision;
  return useMemo(
    () => verificationReportFor(nodes, edges),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- When electricalRevision is provided, it tracks all electrical graph mutations so position-only array replacements do not re-run verifyPlan.
    [nodesKey, edgesKey]
  );
}

/**
 * Live-Prüfung des Plans — zwei Quellen, klar getrennt.
 *
 *   1. **Verifikations-Engine (`lib/verify`)** — Eigentümerin jeder Aussage,
 *      die in ihrer Regelmatrix steht: Konnektivität, Polarität, Domäne,
 *      Topologie, Ampazität (I_b/I_n/I_z, I₂, 0,2-m-Regel, Abschaltvermögen,
 *      Selektivität, Leerrohr), Spannungsfall, Energiebilanz, Erdung,
 *      Fehlerstromschutz, Netzform. Ihre Befunde kommen aus
 *      `verificationWarnings` — inklusive Klartext, Messwert, Grenzwert und
 *      Reparaturvorschlag; hier wird nichts davon nachgerechnet.
 *   2. **Planer-Hinweise (diese Datei)** — Aussagen, die die Engine NICHT
 *      trifft: Mischspannung, Batterie-Chemie, Solar-Voc-Fenster,
 *      Laderegler-Größe, BMS-Stromgrenzen, Ladebooster-Pfad,
 *      Wechselrichter-Minus, ungültige Lastwerte.
 *
 * Beide zusammen ergeben die Liste der Warn-Zentrale. Was in der Matrix der
 * Engine steht, wird hier NICHT ein zweites Mal geprüft: Zwei Implementierungen
 * derselben Aussage können auseinanderlaufen, und der Nutzer bekäme denselben
 * Befund zweimal in unterschiedlichen Worten (Regel M — eine Aussage, eine
 * Quelle).
 *
 * @param report Vorberechneter Prüfbericht (aus `useVerificationReport`).
 *   Fehlt er, wird er hier einmalig berechnet — der Aufrufer im Dashboard
 *   übergibt ihn, damit Anzeige und Prüfsiegel denselben Bericht sehen.
 */
export function useLiveValidation(
  nodes: Node[],
  edges: Edge<CableEdgeData>[],
  report?: VerificationReport,
  autoWireReport?: AutoWireReport | null,
  electricalRevision?: number
): ValidationWarning[] {
  // Quelle ist der vom globalen Router publizierte Final-Report (nicht der
  // Kanten-Tooltip und nicht der separate PlannerError-Store).
  const routingReport = useCableRouteFinalValidation();
  const nodesKey = electricalRevision === undefined ? nodes : electricalRevision;
  const edgesKey = electricalRevision === undefined ? edges : electricalRevision;
  return useMemo(() => {
    if (!nodes || !edges) return [];

    // Die Engine-Befunde stehen vorn: Sie tragen die Norm-/Datenblatt-Herkunft
    // und formulieren ihre Abhilfe selbst.
    const warnings: ValidationWarning[] = verificationWarnings(report ?? verificationReportFor(nodes, edges));

    // Single-pass node classification and indexing O(N) to avoid 8x nodes.filter scans
    const nodeMap = new Map<string, Node>();
    const shorePowerNodes: Node[] = [];
    const solarNodes: Node[] = [];
    const chargers: Node[] = [];
    const batteries: Node[] = [];
    const powerstations: Node[] = [];
    const consumers: Node[] = [];
    const acConverters: Node[] = [];
    const dcdcChargers: Node[] = [];
    const shunts: Node[] = [];

    for (const node of nodes) {
      nodeMap.set(node.id, node);

      if (isAcConverterNodeType(node.type)) {
        acConverters.push(node);
      }

      switch (node.type) {
        case 'shorePower':
          shorePowerNodes.push(node);
          break;
        case 'solar':
        case 'roofSolar':
          solarNodes.push(node);
          break;
        case 'charger':
        case 'mpptController':
          chargers.push(node);
          break;
        case 'battery':
          batteries.push(node);
          break;
        case 'powerstation':
          powerstations.push(node);
          break;
        case 'consumer':
        case 'consumer230v':
          consumers.push(node);
          break;
        case 'dcdcCharger':
          dcdcChargers.push(node);
          break;
        case 'shunt':
          shunts.push(node);
          break;
      }
    }

    // Pre-build target and source edge maps O(E) to eliminate O(N*E) nested array scans
    const edgesByTarget = new Map<string, Edge<CableEdgeData>[]>();
    const edgesBySource = new Map<string, Edge<CableEdgeData>[]>();

    // ELE-008: Mischspannungsplan verhindern
    //
    // AUDIT ELE-006: Hier stand `Number(b.data?.voltage) || 12`. Batterien
    // tragen ihre Nennspannung aber in `nominalVoltage` (components/nodes/types.ts,
    // geschrieben vom NodeInspector). Die Menge war damit IMMER {12} — die
    // Regel konnte nie feuern, während ihr CI-Test grün blieb, weil das
    // Fixture das Phantomfeld `voltage` benutzte. Gelesen wird jetzt das
    // echte Feld; der fehlende Wert ist ausdrücklich „unbekannt“ (nicht 12),
    // sonst entsteht dieselbe stille Gleichsetzung.
    if (batteries.length > 1) {
      const voltageKeyOf = (v: number): string => {
        const cls = classifySystemVoltage(volts(v));
        return cls === 'unknown' ? `${v}V` : cls;
      };
      const declaredEntries = batteries
        .map((b) => ({
          node: b,
          isHouse: isHouseBattery(b),
          voltage: Number((b.data as Record<string, unknown> | undefined)?.nominalVoltage),
        }))
        .filter((entry) => Number.isFinite(entry.voltage) && entry.voltage > 0);
      const hasUnknownVoltage = declaredEntries.length < batteries.length;
      if (hasUnknownVoltage) {
        warnings.push({
          id: 'mixed-voltage-unknown',
          category: 'estimation',
          type: 'info',
          title: 'Batterie-Nennspannung fehlt',
          ruleId: 'ELE-008-voltage-unknown',
          measuredValue: `${batteries.length - declaredEntries.length} × ohne Angabe`,
          expectedValue: 'Nennspannung je Batterie eintragen',
          // Kein Einheitenfeld: Der Messwert ist eine ANZAHL ohne Angabe, keine
          // Spannung. Vorher stand hier „V“ und die Zeile las sich
          // „Ist: 2 × ohne Angabe V“ (AUDIT UX-001, Einheiten-Disziplin).
          unit: '',
          source: 'Datenmodell: battery.nominalVoltage (NodeInspector)',
          message:
            'Hinweis: Bei mindestens einer Batterie ist die Nennspannung nicht eingetragen. Die Mischspannungs-Prüfung (12 V / 24 V) kann diese Batterie nicht einbeziehen — trage die Nennspannung im Batterie-Inspektor ein.',
        });
      }

      const houseEntries = declaredEntries.filter((entry) => entry.isHouse);
      const starterEntries = declaredEntries.filter((entry) => !entry.isHouse);
      const houseClasses = new Set(houseEntries.map((entry) => voltageKeyOf(entry.voltage)));
      const starterClasses = new Set(starterEntries.map((entry) => voltageKeyOf(entry.voltage)));
      const allClasses = new Set(declaredEntries.map((entry) => voltageKeyOf(entry.voltage)));

      // M9: Eine 12-V-Starterbatterie und eine 24-V-Aufbaubatterie, die über
      // einen DC-DC-Ladebooster (`dcdcCharger`) getrennt gekoppelt sind, sind
      // ein regulärer Spannungswandler-Aufbau und KEIN gefährlicher Kurzschluss.
      // Direkt auf dem Pluspfad verbundene Batterien unterschiedlicher Ebene
      // oder gemischte Aufbaubatterien bleiben dagegen kritisch.
      const hasDcdcCharger = nodes.some((n) => n.type === 'dcdcCharger');
      const hasDirectPositiveCoupling = (): boolean => {
        if (starterEntries.length === 0 || houseEntries.length === 0) return false;
        const houseIds = new Set(houseEntries.map((entry) => entry.node.id));
        const visited = new Set<string>(starterEntries.map((entry) => entry.node.id));
        const queue = [...visited];
        while (queue.length > 0) {
          const currentId = queue.shift()!;
          for (const edge of edges) {
            if (edge.source !== currentId && edge.target !== currentId) continue;
            const sHandle = (edge.sourceHandle ?? '').toLowerCase();
            const tHandle = (edge.targetHandle ?? '').toLowerCase();
            if (sHandle.includes('minus') || tHandle.includes('minus')) continue;
            const otherId = edge.source === currentId ? edge.target : edge.source;
            if (visited.has(otherId)) continue;
            const otherNode = nodeMap.get(otherId);
            if (!otherNode) continue;
            if (
              otherNode.type === 'dcdcCharger' ||
              otherNode.type === 'ground' ||
              otherNode.type === 'shunt' ||
              (otherNode.type === 'busbar' &&
                (otherNode.data as { role?: string } | undefined)?.role === 'negative')
            ) {
              continue;
            }
            if (houseIds.has(otherId)) return true;
            visited.add(otherId);
            queue.push(otherId);
          }
        }
        return false;
      };

      const decoupledViaBooster =
        houseClasses.size <= 1 &&
        starterClasses.size <= 1 &&
        houseEntries.length > 0 &&
        starterEntries.length > 0 &&
        hasDcdcCharger &&
        !hasDirectPositiveCoupling();

      if (allClasses.size > 1 && !decoupledViaBooster) {
        const distinctVoltages = Array.from(new Set(declaredEntries.map((entry) => entry.voltage)));
        warnings.push({
          id: 'mixed-voltage-batteries',
          category: 'topology',
          type: 'critical',
          title: 'Mischspannung (12 V / 24 V)',
          message:
            'Batterien mit unterschiedlichen Spannungsebenen ohne DC-DC-Trennung im Plan. Dies ist gefährlich und wird auf einem gemeinsamen Bus nicht unterstützt.',
          ruleId: 'ELE-008-mixed-voltage',
          measuredValue: distinctVoltages.join(' V, ') + ' V',
          expectedValue: 'einheitliche Spannungsebene (oder Trennung per Ladebooster)',
          unit: 'V',
        });
      }
    }

    for (const edge of edges) {
      let targetList = edgesByTarget.get(edge.target);
      if (!targetList) {
        targetList = [];
        edgesByTarget.set(edge.target, targetList);
      }
      targetList.push(edge);

      let sourceList = edgesBySource.get(edge.source);
      if (!sourceList) {
        sourceList = [];
        edgesBySource.set(edge.source, sourceList);
      }
      sourceList.push(edge);
    }

    const sysVoltage = getSystemVoltage(nodes);

    // EINE Stromrechnung pro Render (gecacht über die Store-Referenzen —
    // dieselbe Rechnung wie Engine und Kanten-Labels): topologieabhängig,
    // deterministisch, mit contributors. `null` = nicht bestimmbar (Daten-
    // lücke — bleibt hier bewusst unbewertet, die Engine weist sie aus).
    // Ohne expliziten Spannungswert: Das Modell löst die Systemspannung selbst
    // aus den Knoten auf (getSystemVoltage) — dieselbe Quelle wie Engine und
    // Edge-Label. So teilen sich alle drei Verbraucher EINE gecachte Rechnung
    // (Cache-Key nur über Referenzen von nodes/edges, nicht über Spannung).
    const currentModel = getCableCurrents(nodes, edges);

    // Die Bank-Topologie ist eine Eingabe, keine aus der Mitgliederzahl
    // erratene Verschaltung. Deklarierte Zählfehler müssen deshalb schon vor
    // Auto-Wire im Prüfzentrum sichtbar sein.
    const bankModel = deriveBatteryBanks(nodes, getBaseBatteryVoltage(nodes));
    const dcVoltageIslands = currentModel.dcVoltageIslands;
    const resolveIslandVoltage = (island: DcVoltageIsland | undefined): number | undefined => {
      if (!island) return undefined;
      if (island.status === 'voltage-conflict' || island.status === 'unassigned-bank-topology') {
        return undefined;
      }
      const v = island.nominalVoltageV;
      return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
    };
    const resolveMpptBatteryVoltage = (nodeId: string): number | undefined => {
      const islandId =
        dcVoltageIslands.islandIdByNodeId.get(nodeId) ?? dcVoltageIslands.converterOutputIslandId.get(nodeId);
      if (islandId !== undefined) {
        return resolveIslandVoltage(dcVoltageIslands.islandById.get(islandId));
      }
      return sysVoltage;
    };

    const actionableBankQuestions = bankModel.questions.filter(
      (question) =>
        question.kind === 'member-count-mismatch' ||
        question.kind === 'declaration-mismatch' ||
        question.kind === 'missing-counts' ||
        question.kind === 'ambiguous-topology'
    );
    for (const question of actionableBankQuestions) {
      if (question.kind === 'ambiguous-topology') {
        warnings.push({
          id: `battery-bank-ambiguous-${question.bankId}`,
          category: 'topology',
          type: 'warning',
          title: 'Batterie-Bank: Verschaltung noch nicht erklärt',
          focusId: question.batteryIds[0],
          focusType: 'node',
          ruleId: 'BANK-AMBIGUOUS-TOPOLOGY',
          unit: '',
          source: 'Batterie-Inspektor → Batteriebank',
          message:
            'Hinweis: Mehrere Aufbaubatterien sind noch nicht als Bank erklärt. Öffne die Batterie und wähle unter „Batteriebank" die Verschaltung (Parallel, Reihe oder Reihe-Parallel). Bis dahin bleibt eine weitere Batterie unverbunden und die Bank zählt wie ihre schwächste Einzelbatterie.',
        });
        continue;
      }
      const mismatch = question.kind !== 'missing-counts';
      warnings.push({
        id: `battery-bank-${question.kind}-${question.bankId}`,
        category: 'topology',
        type: mismatch ? 'critical' : 'warning',
        title:
          question.kind === 'member-count-mismatch'
            ? 'Batterie-Bank: Mitgliederzahl stimmt nicht'
            : question.kind === 'declaration-mismatch'
              ? 'Batterie-Bank: widersprüchliche Deklaration'
              : 'Batterie-Bank: Reihen-/Parallelzahlen fehlen',
        focusId: question.batteryIds[0],
        focusType: 'node',
        ruleId:
          question.kind === 'member-count-mismatch'
            ? 'BANK-COUNT-MISMATCH'
            : question.kind === 'declaration-mismatch'
              ? 'BANK-DECLARATION-MISMATCH'
              : 'BANK-MISSING-COUNTS',
        expectedValue:
          question.kind === 'missing-counts' ? 'bankSeries × bankParallel = Mitgliederzahl' : undefined,
        unit: '',
        source: 'Explizite Angaben am Batteriebank-Modell',
        message: `${mismatch ? 'Kritisch' : 'Hinweis'}: ${question.question}`,
      });
    }

    // --- Rule A5b: Einpolige DC-Bauteile (Shunt, Sicherung, typisierte Sammelschiene,
    // Masse, Hauptschalter) — Altpläne/Importe mit falscher Polung explizit melden. ---
    const poleText = (pole: 'plus' | 'minus'): string => (pole === 'plus' ? 'Plus (+)' : 'Minus (−)');
    edges.forEach((edge) => {
      if (edge.data?.edgeDomain === 'AC_230V') return;
      const sourceNode = nodeMap.get(edge.source);
      const targetNode = nodeMap.get(edge.target);
      const mismatches: Array<{
        node: Node;
        actual: 'plus' | 'minus';
        expected: 'plus' | 'minus';
      }> = [];

      if (sourceNode) {
        const expected = allowedPoleForNode(
          sourceNode.type,
          sourceNode.data as Record<string, unknown> | undefined
        );
        const actual = handlePolarity(edge.sourceHandle);
        if (expected !== null && actual !== null && actual !== expected) {
          mismatches.push({ node: sourceNode, actual, expected });
        }
      }
      if (targetNode) {
        const expected = allowedPoleForNode(
          targetNode.type,
          targetNode.data as Record<string, unknown> | undefined
        );
        const actual = handlePolarity(edge.targetHandle);
        if (expected !== null && actual !== null && actual !== expected) {
          mismatches.push({ node: targetNode, actual, expected });
        }
      }

      if (mismatches.length === 0) return;
      const first = mismatches[0]!;
      const affectedLabel = nodeLabel(first.node, first.node.type ?? 'Bauteil');
      const remedy =
        first.node.type === 'fuse'
          ? 'Leitung trennen: Sicherungen gehören ausschließlich in den Plus-Pfad, Minus-Leitungen direkt an die Minus-Sammelschiene führen.'
          : first.node.type === 'shunt'
            ? 'Leitung trennen: Der Batteriemonitor (Shunt) gehört ausschließlich in die Minus-Rückleitung der Batterie.'
            : first.node.type === 'busbar'
              ? `Leitung trennen und an eine ${poleText(first.actual)}-Sammelschiene anschließen oder die Polarität der Sammelschiene „${affectedLabel}“ im Inspektor anpassen.`
              : `Leitung trennen und ausschließlich über den ${poleText(first.expected)}-Anschluss von „${affectedLabel}“ verdrahten.`;

      warnings.push({
        id: `single-pole-mismatch-${edge.id}`,
        category: 'safety',
        type: 'critical',
        title: 'Falsche Polung an einpoligem Bauteil',
        focusId: edge.id,
        focusType: 'edge',
        ruleId: 'ELE-012-single-pole-mismatch',
        measuredValue: `${poleText(first.actual)} an „${affectedLabel}“`,
        expectedValue: `${poleText(first.expected)}`,
        unit: '',
        source: 'Einpolige Bauteilregel (lib/domain/connectionPolicy.ts)',
        remedy,
        message: `Kritisch: Die Leitung führt ${poleText(first.actual)} über „${affectedLabel}“, dieses Bauteil ist aber ausschließlich für ${poleText(first.expected)} zulässig. ${remedy}`,
      });
    });

    // --- Rule A5: Parallelschaltung inkompatibler Batterie-Chemien oder -Spannungen (AUTO-003) ---
    // Auto-Wire legt AGM ‖ Gel und 12 V ‖ 24 V nicht auf die Schiene, aber
    // bestehende/importierte Pläne können solche Kanten enthalten:
    // plus↔plus / minus↔minus zwischen Batterien ist eine Parallelschaltung.
    edges.forEach((edge) => {
      const sourceNode = nodeMap.get(edge.source);
      const targetNode = nodeMap.get(edge.target);
      if (sourceNode?.type !== 'battery' || targetNode?.type !== 'battery') return;
      const sPlus = edge.sourceHandle?.includes('plus') ?? false;
      const tPlus = edge.targetHandle?.includes('plus') ?? false;
      const sMinus = edge.sourceHandle?.includes('minus') ?? false;
      const tMinus = edge.targetHandle?.includes('minus') ?? false;
      const isParallel = (sPlus && tPlus) || (sMinus && tMinus);
      if (!isParallel) return; // plus↔minus = Serienfall, dafür gibt es A3
      if (!chemistriesParallelSafe(sourceNode, targetNode)) {
        warnings.push({
          id: `battery-parallel-chemistry-${edge.id}`,
          category: 'safety',
          type: 'critical',
          title: 'Batterie-Chemien nicht parallel-sicher',
          focusId: edge.id,
          focusType: 'edge',
          ruleId: 'AUTO-003-parallel-chemistry',
          measuredValue: `${nodeField(sourceNode, 'chemistry', '?')} ‖ ${nodeField(targetNode, 'chemistry', '?')}`,
          expectedValue: 'identische Chemie (z. B. AGM ‖ AGM)',
          unit: '',
          source: 'Modell: Ladeschlussspannungen/Fenster je Chemie (AGM ~14,4–14,7 V, Gel ~14,1–14,4 V)',
          message: `Kritisch: „${nodeLabel(sourceNode, 'Batterie')}“ (${nodeField(sourceNode, 'chemistry', '?')}) und „${nodeLabel(targetNode, 'Batterie')}“ (${nodeField(targetNode, 'chemistry', '?')}) sind parallel geschaltet. Unterschiedliche Chemien haben unterschiedliche Ladeschlussspannungen — ein Partner wird dauerhaft über- oder unterladen (Sulfatierung/Gasung). Trenne die Verbindung oder verwende identische Chemien.`,
        });
      }
      if (!batteryVoltagesCompatible(sourceNode, targetNode)) {
        const vSource = nominalVoltageOfBattery(sourceNode);
        const vTarget = nominalVoltageOfBattery(targetNode);
        warnings.push({
          id: `battery-parallel-voltage-${edge.id}`,
          category: 'safety',
          type: 'critical',
          title: 'Batterien mit unterschiedlicher Nennspannung parallel geschaltet',
          focusId: edge.id,
          focusType: 'edge',
          ruleId: 'AUTO-003-parallel-voltage',
          measuredValue: `${vSource} V ‖ ${vTarget} V`,
          expectedValue: 'identische Nennspannung (z. B. 12,8 V ‖ 12,8 V)',
          unit: 'V',
          source: 'Modell: Parallelschaltung erfordert identische Nennspannung (Toleranz ±0,01 V)',
          message: `Kritisch: „${nodeLabel(sourceNode, 'Batterie')}“ (${vSource} V) und „${nodeLabel(targetNode, 'Batterie')}“ (${vTarget} V) haben unterschiedliche Nennspannungen und sind parallel geschaltet. Dabei fließen unkontrollierte Ausgleichsströme mit Kurzschluss- und Brandgefahr. Trenne die Verbindung oder verwende Batterien mit gleicher Nennspannung.`,
        });
      }
    });

    // --- Rule A6: MPPT-Hüllkurve (NsMp-Topologie, Kalt-Voc, max. PV-Isc, Startspannung, Parallel-Mismatch) ---
    // Vorab: physikalische Plausibilität jedes Solarmoduls prüfen (gespeicherter Isc < Imp).
    for (const panel of solarPanelsOf(nodes)) {
      if (!hasImplausibleSolarIsc(panel)) continue;
      const rawIsc = Number((panel.data as Record<string, unknown> | undefined)?.isc || 0);
      const imp = Number(solarImpOf(panel));
      const fallbackIsc = Number(solarIscOf(panel));
      const rawIscText = rawIsc.toFixed(1).replace('.', ',');
      const impText = imp.toFixed(1).replace('.', ',');
      const fallbackIscText = fallbackIsc.toFixed(1).replace('.', ',');
      warnings.push({
        id: `solar-isc-implausible-${panel.id}`,
        category: 'estimation',
        type: 'warning',
        title: 'Kurzschlussstrom des Solarmoduls unplausibel — Datenblatt prüfen',
        focusId: panel.id,
        focusType: 'node',
        ruleId: 'ELE-007-isc-implausible',
        measuredValue: `${rawIscText} A (unter Betriebsstrom ${impText} A)`,
        expectedValue: `mindestens ${impText} A (Ersatzwert ${fallbackIscText} A)`,
        unit: 'A',
        source:
          'Physikalische Plausibilitätsgrenze: Kurzschlussstrom ist bei Solarmodulen stets größer als der Betriebsstrom; konservativer Ersatzwert 1,25 × Betriebsstrom',
        message: `Warnung: Am Solarmodul „${nodeLabel(
          panel,
          'Solarmodul'
        )}“ ist ein Kurzschlussstrom von ${rawIscText} A eingetragen, der unter dem Betriebsstrom von ${impText} A liegt. Das ist physikalisch nicht möglich (z. B. nach einer Leistungsänderung ohne neue Modulwerte). Für Kabel, Sicherung und Laderegler wird daher konservativ mit ${fallbackIscText} A gerechnet. Bitte die Modulwerte anhand des Datenblatts im Inspektor prüfen.`,
      });
    }

    // Polaritätsbewusste NsMp-Topologie einmal pro Planlauf bestimmen.
    const solarTopology = solarArrayTopologyOf(nodes, edges);

    // Kanten zwischen Solarmodulen ohne explizite Polaritäts-Handles (plus/minus)
    // explizit als Schätz-Hinweis melden statt still Serie oder Parallel zu raten.
    for (const amb of solarTopology.ambiguousEdges) {
      warnings.push({
        id: `solar-topology-ambiguous-${amb.edgeId}`,
        category: 'estimation',
        type: 'warning',
        title: 'Solar-Verschaltung nicht eindeutig (Polarität fehlt)',
        focusId: amb.edgeId,
        focusType: 'edge',
        ruleId: 'ELE-007-solar-topology-ambiguous',
        measuredValue: 'Handle-IDs fehlen',
        expectedValue: 'plus→minus (Serie) oder plus→plus / minus→minus (Parallel)',
        unit: '',
        source:
          'Regel M: fehlende Handle-IDs ⇒ Topologie unklar; für die Kalt-Voc-Prüfung konservativ als Serie gerechnet',
        message: `Hinweis: Eine Verbindung zwischen zwei Solarmodulen trägt keine eindeutigen Polaritäts-Anschlüsse (plus/minus). Serie (Ns) und Parallel (Mp) können nicht sicher unterschieden werden; für die Kalt-Voc-Prüfung wird konservativ eine Reihenschaltung angenommen. Verbindung über die Plus-/Minus-Anschlüsse neu ziehen.`,
      });
    }

    nodes.forEach((mppt) => {
      if (mppt.type !== 'mpptController' && mppt.type !== 'powerstation') return;
      const isPowerstation = mppt.type === 'powerstation';
      const deviceKindLabel = isPowerstation ? 'Powerstation' : 'Laderegler';
      const deviceFallback = isPowerstation ? 'Powerstation' : 'MPPT';
      const mpptData = mppt.data as Record<string, unknown> | undefined;
      const mpptArray = solarTopology.byMpptId.get(mppt.id);
      const hasConnectedStrings = (mpptArray?.strings.length ?? 0) > 0;

      // 1) Kalt-Voc gegen maxPvVoltage
      const maxPvVoltage = Number(mpptData?.maxPvVoltage || 0);
      if (maxPvVoltage <= 0) {
        // AUDIT ELE-008: fehlende maxPvVoltage immer explizit melden (UNKNOWN ≠ ok).
        warnings.push({
          id: `solar-voc-window-unknown-${mppt.id}`,
          category: 'estimation',
          type: 'warning',
          status: 'incomplete',
          unverified: true,
          title: isPowerstation
            ? 'PV-Eingangsspannung der Powerstation fehlt — Fenster unbewertet'
            : 'MPPT-Eingangsspannung nicht angegeben — Fenster unbewertet',
          focusId: mppt.id,
          focusType: 'node',
          ruleId: 'ELE-007-voc-window-unknown',
          measuredValue: 'maxPvVoltage fehlt',
          expectedValue: 'max. PV-Eingangsspannung laut Datenblatt',
          unit: '',
          source: 'Regel M: fehlende Eingabe ⇒ UNKNOWN; Modell prüft Voc(T_min) gegen maxPvVoltage',
          message: `Hinweis: An ${isPowerstation ? 'der Powerstation' : 'dem Laderegler'} ist die maximale PV-Eingangsspannung nicht eingetragen. Die Kalt-Voc-Prüfung (Strings können bei ${SOLAR_DESIGN_MIN_TEMPERATURE_C} °C über die Leerlaufspannung hinausgehen) ist damit unbewertet. Wert im Inspektor eintragen — erst dann prüft das Modell das Eingangsfenster.`,
        });
      } else if (mpptArray && hasConnectedStrings) {
        const worst = mpptArray.maxColdVoc;
        if (worst > maxPvVoltage) {
          warnings.push({
            id: `solar-voc-window-${mppt.id}`,
            category: 'safety',
            type: 'critical',
            title: isPowerstation
              ? 'PV-Eingangsspannung der Powerstation zu klein für Kalt-Voc'
              : 'MPPT-Eingangsspannung zu klein für Kalt-Voc',
            focusId: mppt.id,
            focusType: 'node',
            ruleId: 'ELE-007-voc-window',
            measuredValue: `Voc kalt ≈ ${Math.round(worst)} V (bei ${SOLAR_DESIGN_MIN_TEMPERATURE_C} °C)`,
            expectedValue: `max. ${maxPvVoltage} V`,
            unit: 'V',
            source: 'Modellannahme: Voc(T_min) = Voc_STC · (1 + |TK|·ΔT); TK-Default −0,35 %/K (c-Si)',
            message: `Kritisch: Die Leerlaufspannung des Solar-Strings (${mpptArray.notation}) steigt in der Kälte auf ≈ ${Math.round(
              worst
            )} V (Auslegungstemperatur ${SOLAR_DESIGN_MIN_TEMPERATURE_C} °C) — ${isPowerstation ? 'die Powerstation' : 'der Laderegler'} „${nodeLabel(
              mppt,
              deviceFallback
            )}“ erlaubt aber max. ${maxPvVoltage} V. Überspannung zerstört den PV-Eingang. Strings kürzen (weniger Panels in Serie) oder Gerät mit höherem PV-Eingangsbereich wählen.`,
          });
        } else if (mpptArray.missingVoc) {
          warnings.push({
            id: `solar-voc-missing-${mppt.id}`,
            category: 'estimation',
            type: 'info',
            title: 'Solar-Voc-Datenblattwerte fehlen',
            focusId: mppt.id,
            focusType: 'node',
            ruleId: 'ELE-007-voc-missing-data',
            measuredValue: 'Voc nicht angegeben',
            expectedValue: 'Voc (STC) je Panel',
            unit: '',
            source: 'Modell: Voc-Fensterprüfung nur mit Datenblattwert (schätzen wäre unehrlich)',
            message: ` Hinweis: Für die Kalt-Voc-Prüfung (${deviceKindLabel}) fehlt bei mindestens einem Panel der Datenblattwert „Leerlaufspannung Voc“. Trage ihn im Panel-Inspektor ein, damit das Eingangsfenster geprüft werden kann.`,
          });
        }
        // AUDIT S1: Voc ist eingetragen, aber die Kalt-Voc ist nicht auswertbar.
        if (mpptArray.uncomputableVoc) {
          warnings.push({
            id: `solar-voc-uncomputable-${mppt.id}`,
            category: 'estimation',
            type: 'warning',
            title: 'Kalt-Voc nicht auswertbar — Temperaturkoeffizient prüfen',
            focusId: mppt.id,
            focusType: 'node',
            ruleId: 'ELE-007-voc-uncomputable',
            measuredValue: 'Voc vorhanden, Temperaturfaktor ≤ 0',
            expectedValue: 'TK im Bereich −0,20…−0,50 %/K (c-Si)',
            unit: '',
            source: 'Modell: Voc(T) = Voc_STC · (1 + |TK|·(25 °C − T)); Faktor muss positiv sein',
            message: `Warnung: Bei mindestens einem Panel ist die kalte Leerlaufspannung nicht berechenbar — der eingetragene Temperaturkoeffizient Voc liegt außerhalb des Modellbereichs (üblich sind −0,20 bis −0,50 %/K für c-Si). Die Voc-Fensterprüfung (${deviceKindLabel}) ist damit AUSGEFALLEN, nicht bestanden. Wert im Panel-Inspektor korrigieren.`,
          });
        }
      }

      if (!mpptArray || !hasConnectedStrings) return;

      // 2) Kombinierter PV-Kurzschlussstrom (Σ Isc paralleler Strings) gegen maxPvIsc
      const maxPvIsc = Number(mpptData?.maxPvIsc || 0);
      if (maxPvIsc <= 0) {
        warnings.push({
          id: `solar-isc-limit-unknown-${mppt.id}`,
          category: 'estimation',
          type: 'warning',
          title: `${deviceKindLabel}-Kurzschlussstrom (max. PV Isc) nicht angegeben — unbewertet`,
          focusId: mppt.id,
          focusType: 'node',
          ruleId: 'ELE-007-isc-limit-unknown',
          measuredValue: 'maxPvIsc fehlt',
          expectedValue: 'max. PV-Kurzschlussstrom Isc laut Datenblatt',
          unit: '',
          source: 'Regel M: fehlende Eingabe ⇒ UNKNOWN; Modell prüft Σ Isc paralleler Strings gegen maxPvIsc',
          message: `Hinweis: An ${isPowerstation ? 'der Powerstation' : 'dem Laderegler'} „${nodeLabel(
            mppt,
            deviceFallback
          )}“ ist der maximal zulässige PV-Kurzschlussstrom (maxPvIsc) nicht eingetragen. Die Kurzschlussstrom-Prüfung (${mpptArray.notation}, Isc ≈ ${mpptArray.combinedIsc.toFixed(
            1
          )} A) ist damit unbewertet. Datenblattwert im Inspektor ergänzen.`,
        });
      } else if (mpptArray.combinedIsc > maxPvIsc) {
        warnings.push({
          id: `solar-isc-limit-${mppt.id}`,
          category: 'safety',
          type: 'critical',
          title: `${deviceKindLabel}-PV-Kurzschlussstrom (Isc) überschritten`,
          focusId: mppt.id,
          focusType: 'node',
          ruleId: 'ELE-007-isc-limit',
          measuredValue: `Isc gesamt ≈ ${mpptArray.combinedIsc.toFixed(1)} A (${mpptArray.notation})`,
          expectedValue: `max. ${maxPvIsc} A`,
          unit: 'A',
          source: 'Hersteller-Datenblattgrenze: Σ Isc paralleler Strings ≤ maxPvIsc',
          message: `Kritisch: Die parallelen Solar-Strings (${mpptArray.notation}) liefern zusammen ≈ ${mpptArray.combinedIsc.toFixed(
            1
          )} A Kurzschlussstrom — ${isPowerstation ? 'die Powerstation' : 'der Laderegler'} „${nodeLabel(
            mppt,
            deviceFallback
          )}“ erlaubt aber maximal ${maxPvIsc} A PV-Isc. Zu hoher Kurzschlussstrom kann den PV-Eingang beschädigen. Weniger Strings parallel schalten oder Gerät mit höherem max. PV-Isc wählen.`,
        });
      }

      // 3) Mindest-Startspannung: Vmp >= Vbat + startupVoltageOffset (nur klassische Buck-MPPT)
      const rawOffset = mpptData?.startupVoltageOffset;
      const startupOffset =
        typeof rawOffset === 'number' && Number.isFinite(rawOffset) && rawOffset >= 0
          ? rawOffset
          : Number(SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET);
      const mpptBatteryVoltage = resolveMpptBatteryVoltage(mppt.id);
      if (!isPowerstation && mpptBatteryVoltage !== undefined) {
        const requiredStartupV = mpptBatteryVoltage + startupOffset;
        if (mpptArray.operatingVmp < requiredStartupV) {
          warnings.push({
            id: `solar-startup-voltage-${mppt.id}`,
            category: 'topology',
            type: 'warning',
            title: 'Solarspannung reicht nicht für MPPT-Ladestart',
            focusId: mppt.id,
            focusType: 'node',
            ruleId: 'ELE-007-startup-voltage',
            measuredValue: `Vmp ≈ ${mpptArray.operatingVmp.toFixed(1)} V (${mpptArray.notation})`,
            expectedValue: `≥ ${requiredStartupV.toFixed(1)} V (Vbat + ${startupOffset} V)`,
            unit: 'V',
            source: `MPPT-Startbedingung: Vmp ≥ Vbat + ${startupOffset} V (Victron MPPT-Dimensionierung)`,
            message: `Warnung: Die String-Betriebsspannung am Laderegler „${nodeLabel(
              mppt,
              'MPPT'
            )}“ liegt bei ≈ ${mpptArray.operatingVmp.toFixed(
              1
            )} V (${mpptArray.notation}), für die ${mpptBatteryVoltage.toFixed(
              1
            )}-V-Batteriebank werden zum Ladestart aber mindestens ${requiredStartupV.toFixed(
              1
            )} V (Vbat + ${startupOffset} V) benötigt. Der MPPT kann nicht laden — Solarmodule in Serie schalten (z. B. 2s für 24 V oder 3s für 48 V).`,
          });
        }
      }

      // 4) Parallele Strings mit ungleicher Serienlänge oder Spannung
      if (mpptArray.hasParallelMismatch) {
        warnings.push({
          id: `solar-parallel-mismatch-${mppt.id}`,
          category: 'topology',
          type: 'warning',
          title: 'Parallele Solar-Strings mit unterschiedlicher Spannung',
          focusId: mppt.id,
          focusType: 'node',
          ruleId: 'ELE-007-parallel-mismatch',
          measuredValue: `${mpptArray.notation} (${mpptArray.strings.map((s) => `${s.vmp.toFixed(1)} V`).join(' ‖ ')})`,
          expectedValue: 'gleiche String-Länge und Spannung je Parallelstrang',
          unit: '',
          source: 'PV-Topologie: parallele Strings am selben MPPT müssen gleiche Spannung (Ns) aufweisen',
          message: `Warnung: Am Laderegler „${nodeLabel(
            mppt,
            'MPPT'
          )}“ hängen parallele Solar-Strings mit unterschiedlicher Serienlänge bzw. Betriebsspannung (${mpptArray.notation}). Der kürzere Strang zieht die Gesamtspannung herunter und verursacht Ertragsverluste sowie Rückströme. Alle parallelen Strings auf dieselbe Modulzahl (Ns) bringen oder getrennte MPPT-Regler verwenden.`,
        });
      }
    });

    // --- Rule A4: Direktes Solar an DC (ohne MPPT) ---
    edges.forEach((edge) => {
      const sourceNode = nodeMap.get(edge.source);
      const targetNode = nodeMap.get(edge.target);
      if (!sourceNode || !targetNode) return;

      const isSourceSolar = sourceNode.type === 'solar' || sourceNode.type === 'roofSolar';
      const isTargetSolar = targetNode.type === 'solar' || targetNode.type === 'roofSolar';

      if (isSourceSolar || isTargetSolar) {
        const otherNode = isSourceSolar ? targetNode : sourceNode;
        const isOtherSolar = otherNode.type === 'solar' || otherNode.type === 'roofSolar';
        const isCharger =
          otherNode.type === 'mpptController' ||
          otherNode.type === 'charger' ||
          otherNode.type === 'powerstation';
        const isFuse = otherNode.type === 'fuse';
        const isConduit = otherNode.type === 'conduit';
        const isGround = otherNode.type === 'ground'; // Solar minus to ground is sometimes OK

        if (!isOtherSolar && !isCharger && !isFuse && !isConduit && !isGround) {
          const solarNode = isSourceSolar ? sourceNode : targetNode;
          warnings.push({
            id: `solar-direct-${edge.id}`,
            category: 'topology',
            type: 'critical',
            title: 'Solar ohne Laderegler',
            message: `Kritisch: Das Solarmodul "${nodeLabel(solarNode, 'Solar')}" ist direkt mit "${nodeLabel(otherNode, '?')}" verbunden. Solarmodule müssen zwingend über einen Laderegler (MPPT) an das System angeschlossen werden!`,
            focusId: edge.id,
            focusType: 'edge',
            ruleId: 'ELE-009-solar-direct',
            measuredValue: `Solar → ${otherNode.type}`,
            expectedValue: 'Solar → Laderegler',
            unit: '',
          });
        }
      }
    });

    // --- Rule B: Overloaded Solar Regulator (je angeschlossenem MPPT, sonst globaler Fallback) ---
    if (solarNodes.length > 0 && chargers.length > 0) {
      let checkedAnyConnectedCharger = false;
      for (const charger of chargers) {
        const chargerArray = solarTopology.byMpptId.get(charger.id);
        if (!chargerArray || chargerArray.strings.length === 0) continue;
        checkedAnyConnectedCharger = true;
        const chargerBatteryVoltage = resolveMpptBatteryVoltage(charger.id);
        if (chargerBatteryVoltage === undefined) continue;
        const connectedWatts = Number(chargerArray.totalWatts);
        const chargerCapacity = (Number(charger.data.amps) || 0) * chargerBatteryVoltage;
        if (connectedWatts > chargerCapacity) {
          warnings.push({
            id: chargers.length === 1 ? 'solar-overload' : `solar-overload-${charger.id}`,
            category: 'estimation',
            type: 'warning',
            title: 'Solarregler zu klein',
            focusId: charger.id,
            focusType: 'node',
            ruleId: 'ELE-007-mppt-power-overload',
            measuredValue: `~${Math.round(connectedWatts)} W (${chargerArray.notation})`,
            expectedValue: `max. ~${Math.round(chargerCapacity)} W`,
            unit: 'W',
            source: 'Auslegung: angeschlossene Solarleistung ≤ Regler-Nennstrom × Systemspannung',
            message: `Hinweis: Solarregler „${nodeLabel(
              charger,
              'MPPT'
            )}“ unterdimensioniert (angeschlossenes Solarfeld ${chargerArray.notation}: ~${Math.round(
              connectedWatts
            )}W, MPPT max: ~${Math.round(chargerCapacity)}W).`,
          });
        }
      }

      if (!checkedAnyConnectedCharger) {
        const totalSolarWatts = solarNodes.reduce((acc, node) => acc + (Number(node.data.watts) || 0), 0);
        const mpptCapacity =
          chargers.reduce((acc, node) => acc + (Number(node.data.amps) || 0), 0) * sysVoltage;

        if (totalSolarWatts > mpptCapacity) {
          warnings.push({
            id: 'solar-overload',
            category: 'estimation',
            type: 'warning',
            title: 'Solarregler zu klein',
            focusId: chargers[0]?.id,
            focusType: 'node',
            message: `Hinweis: Solarregler unterdimensioniert (Solar: ~${totalSolarWatts}W, MPPT max: ~${Math.round(mpptCapacity)}W).`,
          });
        }
      }
    }

    // --- Rule BMMS: BMS-Dauerstromgrenzen (AUDIT ELE-005) ---
    // Die Batterie-/BMS-Grenzwerte sind im Datenmodell vorhanden, wurden aber
    // nie geprüft. Eine 50-A-BMS-Batterie mit einem 1,5-kW-Wechselrichter
    // (~138 A) wäre sonst ein „sicherer“ AutoWire-Plan. Bei explizit
    // eingetragener Grenze prüfen wir die berechneten DC-Ströme der
    // Batterie-Hauptleitungen.
    for (const battery of batteries) {
      const dischargeLimit = Number(battery.data?.bmsContinuousDischarge || 0);
      const chargeLimit = Number(battery.data?.bmsContinuousCharge || 0);
      for (const edge of edges) {
        const isBatterySourcePlus = edge.source === battery.id && !!edge.sourceHandle?.includes('plus');
        const isBatteryTargetPlus = edge.target === battery.id && !!edge.targetHandle?.includes('plus');
        if (!isBatterySourcePlus && !isBatteryTargetPlus) continue;
        // Topologieabhängiger Strom aus dem gemeinsamen Modell. Die Richtung
        // wird aus den Beiträgen bestimmt, NICHT aus der Zeichenrichtung:
        // AutoWire zeichnet Batterie→Schiene auch dann, wenn geladen wird.
        // Vorher wurde auf dieser Kante nur „Entladen“ geprüft — die
        // Ladegrenze des BMS war damit im Auto-Plan nie wirksam.
        const explanation = currentModel.byEdgeId.get(edge.id);
        const I = explanation?.operatingCurrent ?? null;
        if (I === null) continue; // nicht bestimmbar — die Engine weist es aus
        const contributions = explanation?.contributingLoads ?? [];
        const hasContributions = contributions.length > 0;
        const dischargeA = contributions
          .filter((entry) => entry.role === 'load')
          .reduce((sum, entry) => sum + entry.contribution, 0);
        const chargeA = contributions
          .filter((entry) => entry.role === 'source')
          .reduce((sum, entry) => sum + entry.contribution, 0);
        // Fallback nur ohne Beiträge (z. B. expliziter totalAmps): dann
        // entscheidet die Zeichenrichtung wie bisher.
        const effectiveDischarge = hasContributions ? dischargeA : isBatterySourcePlus ? I : 0;
        const effectiveCharge = hasContributions ? chargeA : isBatteryTargetPlus ? I : 0;
        if (dischargeLimit > 0 && effectiveDischarge > dischargeLimit + 1e-9) {
          warnings.push({
            id: `bms-discharge-${battery.id}-${edge.id}`,
            category: 'safety',
            type: 'critical',
            title: 'Batterie-/BMS-Dauerstrom überschritten',
            focusId: battery.id,
            focusType: 'node',
            ruleId: 'ELE-005-bms-discharge',
            measuredValue: `${Math.round(effectiveDischarge)} A`,
            expectedValue: `max. ${dischargeLimit} A`,
            unit: 'A',
            source: 'Batteriemodell: bmsContinuousDischarge (BMS-Grenze)',
            message: `Kritisch: Die Leitung von „${nodeLabel(
              battery,
              'Batterie'
            )}“ wird mit ≈${Math.round(effectiveDischarge)} A belastet, das BMS erlaubt dauerhaft nur ${dischargeLimit} A. Kabeldimensionierung und Sicherung schützen das Kabel, nicht das BMS — die Batterie kann abgeschaltet werden oder Schaden nehmen.`,
          });
        }
        if (chargeLimit > 0 && effectiveCharge > chargeLimit + 1e-9) {
          warnings.push({
            id: `bms-charge-${battery.id}-${edge.id}`,
            category: 'safety',
            type: 'critical',
            title: 'Batterie-/BMS-Ladestrom überschritten',
            focusId: battery.id,
            focusType: 'node',
            ruleId: 'ELE-005-bms-charge',
            measuredValue: `${Math.round(effectiveCharge)} A`,
            expectedValue: `max. ${chargeLimit} A`,
            unit: 'A',
            source: 'Batteriemodell: bmsContinuousCharge (BMS-Grenze)',
            message: `Kritisch: Der Ladezweig zu „${nodeLabel(
              battery,
              'Batterie'
            )}“ führt ≈${Math.round(effectiveCharge)} A, das BMS erlaubt dauerhaft nur ${chargeLimit} A Ladestrom.`,
          });
        }
      }
    }

    // --- Rule CMP: Bauteilgrenzen (V2-LIMIT-001) ---
    //
    // Befund: Geprüft wurden bisher NUR die BMS-Werte der Batterie. Jede
    // andere eingetragene Grenze — Nennstrom der Sammelschiene, Ladestrom des
    // Reglers, Dauerstrom des Boosters — stand im Plan, wurde aber von keiner
    // Regel gelesen. Eine 150-A-Schiene mit 300 A Last war ein „fertig
    // dimensionierter\" Plan mit grünem Haken.
    //
    // Die Grenzen kommen aus `resolveComponentConstraints` (eine Tabelle, kein
    // Typ-Vergleich), der Strom aus der EINEN Quelle `calculateEdgeCurrent`.
    // Es wird ausschließlich geprüft, was ausdrücklich eingetragen ist —
    // fehlende Angaben erzeugen hier keine Meldung (das wäre Lärm), sondern
    // bleiben in der Domänenschicht als „nicht bewertbar\" sichtbar.
    for (const node of nodes) {
      if (node.type === 'battery') continue; // deckt Rule BMMS ab
      const constraints = resolveComponentConstraints({
        type: node.type,
        data: node.data as Record<string, unknown>,
      });
      if (!constraints.allowedDomains?.includes('DC_12V')) continue;
      const limit = componentCurrentLimit(constraints);
      if (limit === undefined) continue;

      // Die eingetragene Grenze ist der NENNSTROM DES BAUTEILS — bei
      // Ladequellen (Charger/MPPT/DC-DC/AC-Ladegerät) die AUSGANGSseite.
      // Der Eingangszug eines galvanisch getrennten DC-DCs ist um 1/η HÖHER
      // als das Ausgangs-Rating — ihn gegen die Rating zu prüfen würde jede
      // normal arbeitende Ladequelle als kritisch melden (Kategoriedefekt).
      // Das Modell kennt beide Seiten getrennt: die EIGENEN
      // Quellenbeiträge (role 'source') und den Kabelgesamtwert.
      // Durchgangsbauwerke (Schiene, Shunt, Sicherung) injizieren nichts —
      // für sie ist der Kabelgesamtwert das korrekte Maß.
      let worst = 0;
      let worstEdgeId: string | undefined;
      let outputWorst = 0;
      let outputEdgeId: string | undefined;
      for (const edge of edges) {
        if (edge.source !== node.id && edge.target !== node.id) continue;
        if (edge.data?.edgeDomain === 'AC_230V') continue;
        const entry = currentModel.byEdgeId.get(edge.id);
        if (!entry) continue;
        const current = entry.operatingCurrent ?? null;
        if (current !== null && current > worst) {
          worst = current;
          worstEdgeId = edge.id;
        }
        for (const contribution of entry.contributingLoads) {
          if (contribution.componentId !== node.id || contribution.role !== 'source') continue;
          if (contribution.contribution > outputWorst) {
            outputWorst = contribution.contribution;
            outputEdgeId = edge.id;
          }
        }
      }
      const isRatedOnOutput = outputWorst > 0;
      if (isRatedOnOutput) {
        worst = outputWorst;
        worstEdgeId = outputEdgeId;
      }
      if (worst <= 0) continue;

      const verdict = evaluateLoadFeasibility(
        amps(worst),
        computeCurrentBudget({ component: limit }),
        `„${nodeLabel(node, 'Bauteil')}“`
      );
      // Nur die ÜBERSCHREITUNG ist ein Befund. Die 90-%-Reserve aus
      // `evaluateLoadFeasibility` gilt für Abschaltschwellen (BMS), nicht für
      // den Nennbetrieb eines Bauteils: Ein 30-A-Laderegler, der 30 A liefert,
      // tut genau das, wofür er gekauft wurde — eine Warnung darüber wäre
      // Lärm und würde echte Befunde zudecken.
      // BEFUND E-2: `feasible` allein genügt nicht mehr als Freigabe. Bei
      // unbekannter Grenze ist `feasible` jetzt `false` — wer nur darauf
      // schaut, würde aber „nicht bewertet" als „Bauteil überlastet" melden.
      // Das ist die falsche Richtung. Hier ist die Grenze immer bekannt
      // (`component: limit`), also gilt: nicht bewertbar ⇒ kein Befund;
      // bewertbar und überschritten ⇒ Befund.
      if (!verdict.assessable || verdict.feasible) continue;
      warnings.push({
        id: `component-limit-${node.id}`,
        category: 'safety',
        type: 'critical',
        title: 'Bauteil über seiner Belastungsgrenze',
        focusId: worstEdgeId ?? node.id,
        focusType: worstEdgeId ? 'edge' : 'node',
        ruleId: 'ELE-010-component-limit',
        measuredValue: `${Math.round(worst)} A`,
        expectedValue: `max. ${Math.round(limit)} A`,
        unit: 'A',
        source: 'Bauteildaten (Nennstrom/Dauerstrom laut Eingabe)',
        message: `Kritisch: ${verdict.message} Die Leitung ist zwar passend dimensioniert, das Bauteil selbst trägt diesen Strom aber nicht.`,
      });
    }

    // --- Rule INV-SURGE: Wechselrichter- & Powerstation-Anlaufspitze vs. surgePower ---
    // Prüft die gleichzeitig ausgewählten 230-V-Verbraucher (`concurrentDevices`)
    // gegen die eingetragene Spitzenleistung (`surgePower`) des AC-Wandlers.
    // Fehlt `surgePower`, wird kein stiller Default erfunden — stattdessen meldet
    // das Modell die Prüfung explizit als ungeprüft (Regel M).
    for (const inverter of acConverters) {
      const isPowerstation = inverter.type === 'powerstation';
      const deviceName = isPowerstation ? 'Powerstation' : 'Wechselrichter';
      const inspectorName = isPowerstation ? 'Powerstation-Inspektor' : 'Wechselrichter-Inspektor';
      const inverterData = inverter.data as Record<string, unknown> | undefined;
      const rawConcurrent = inverterData?.concurrentDevices;
      const selectedIds = new Set(
        Array.isArray(rawConcurrent)
          ? rawConcurrent.filter((entry): entry is string => typeof entry === 'string')
          : []
      );
      if (selectedIds.size === 0) continue;

      const selectedLoads = consumers
        .filter((consumer) => consumer.type === 'consumer230v' && selectedIds.has(consumer.id))
        .map((consumer) => {
          const cData = consumer.data as Record<string, unknown> | undefined;
          const rawWatts = Number(cData?.watts);
          return {
            watts: Number.isFinite(rawWatts) && rawWatts > 0 ? rawWatts : 0,
            loadCategory: isInverterLoadCategory(cData?.loadCategory) ? cData.loadCategory : undefined,
            surgeMultiplier: typeof cData?.surgeMultiplier === 'number' ? cData.surgeMultiplier : undefined,
          };
        });

      const sizing = sizeInverter({
        loads: selectedLoads,
        systemVoltageV: sysVoltage > 0 ? sysVoltage : 12,
      });
      if (sizing.peakSurgeWatts <= 0) continue;

      const rawSurgePower = inverterData?.surgePower;
      const surgePower =
        typeof rawSurgePower === 'number' && Number.isFinite(rawSurgePower) && rawSurgePower > 0
          ? rawSurgePower
          : undefined;

      if (surgePower === undefined) {
        warnings.push({
          id: `inverter-surge-unknown-${inverter.id}`,
          category: 'estimation',
          type: 'info',
          status: 'incomplete',
          unverified: true,
          title: isPowerstation
            ? 'Powerstation-Spitzenleistung nicht angegeben — Anlaufstrom ungeprüft'
            : 'Wechselrichter-Spitzenleistung nicht angegeben — Anlaufstrom ungeprüft',
          focusId: inverter.id,
          focusType: 'node',
          ruleId: 'ELE-011-inverter-surge-unknown',
          measuredValue: `Anlaufspitze ≈ ${Math.round(sizing.peakSurgeWatts)} W`,
          expectedValue: 'Spitzenleistung (W) laut Datenblatt eintragen',
          unit: '',
          source: 'Regel M: fehlende Datenblatt-Spitzenleistung ⇒ ungeprüft statt still angenommen',
          remedy: `Spitzenleistung (W) im ${inspectorName} eintragen, damit der Anlaufstrom geprüft werden kann.`,
          message: `Hinweis: ${isPowerstation ? 'An der Powerstation' : 'Am Wechselrichter'} „${nodeLabel(
            inverter,
            deviceName
          )}“ ist keine Spitzenleistung eingetragen. Die berechnete Anlaufspitze der gleichzeitig gewählten 230-V-Verbraucher liegt bei ≈ ${Math.round(
            sizing.peakSurgeWatts
          )} W (Dauerlast ${Math.round(
            sizing.continuousWatts
          )} W) und ist damit ungeprüft. Trage die Spitzenleistung laut Datenblatt im Inspektor ein.`,
        });
        continue;
      }

      if (sizing.peakSurgeWatts > surgePower + 1e-9) {
        warnings.push({
          id: `inverter-surge-${inverter.id}`,
          category: 'safety',
          type: 'warning',
          title: isPowerstation
            ? 'Powerstation-Spitzenleistung überschritten'
            : 'Wechselrichter-Spitzenleistung überschritten',
          focusId: inverter.id,
          focusType: 'node',
          ruleId: 'ELE-011-inverter-surge',
          measuredValue: `${Math.round(sizing.peakSurgeWatts)} W`,
          expectedValue: `max. ${Math.round(surgePower)} W`,
          unit: 'W',
          source: 'Wechselrichter-Anlaufstrommodell (Lastkategorie vs. Datenblatt-Spitzenleistung)',
          remedy: `${deviceName} mit höherer Spitzenleistung wählen oder gleichzeitig laufende 230-V-Verbraucher reduzieren.`,
          message: `Warnung: Die berechnete Anlaufspitze der gleichzeitig laufenden 230-V-Geräte liegt bei ≈ ${Math.round(
            sizing.peakSurgeWatts
          )} W (Dauerlast ${Math.round(sizing.continuousWatts)} W), ${
            isPowerstation ? 'die Powerstation' : 'der Wechselrichter'
          } „${nodeLabel(inverter, deviceName)}“ erlaubt aber nur ${Math.round(
            surgePower
          )} W Spitzenleistung. Beim Einschalten von Motoren, Pumpen oder Kompressoren kann ${
            isPowerstation ? 'die Powerstation' : 'der Wechselrichter'
          } abschalten.`,
        });
      }
    }

    // --- Rule ATS / AC-INPUT: Netzvorrangschaltung & Kombi-Landstrom-Limit ---
    // Nutzt ausschließlich die Ströme aus `currentModel` (`getCableCurrents`)
    // und die normalisierten Bauteilgrenzen aus `resolveComponentConstraints`.
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const isAcEdge = (edge: Edge<CableEdgeData>): boolean => {
      if (edge.data?.edgeDomain === 'AC_230V') return true;
      const sourceNode = nodeById.get(edge.source);
      const targetNode = nodeById.get(edge.target);
      return (
        edgeDomainOf(sourceNode?.type, targetNode?.type, edge.sourceHandle, edge.targetHandle) === 'AC_230V'
      );
    };
    const isInverterAcInEdge = (edge: Edge<CableEdgeData>, inverterId: string): boolean =>
      edge.target === inverterId && edge.targetHandle === 'ac_in';
    const hasRuleWarningForNode = (ruleId: string, nodeId: string): boolean =>
      warnings.some((warning) => warning.ruleId === ruleId && warning.focusId === nodeId);

    for (const ts of nodes.filter((node) => node.type === 'transferSwitch')) {
      if (hasRuleWarningForNode('AMP-008-transfer-switch-ampacity', ts.id)) continue;
      const constraints = resolveComponentConstraints({
        type: ts.type,
        data: ts.data as Record<string, unknown>,
      });
      const limitA = constraints.continuousCurrent;
      const rejected = constraints.rejectedInputs?.find((entry) => entry.key === 'transferSwitchAmps');
      const label = nodeLabel(ts, 'Netzvorrangschaltung');

      if (limitA === undefined) {
        warnings.push({
          id: `transfer-switch-rating-unknown-${ts.id}`,
          category: 'estimation',
          type: 'info',
          status: 'incomplete',
          unverified: true,
          title: 'Nennstrom der Netzvorrangschaltung nicht prüfbar',
          focusId: ts.id,
          focusType: 'node',
          ruleId: 'AMP-008-transfer-switch-ampacity',
          measuredValue: rejected ? `ungültige Eingabe (${rejected.raw})` : 'nicht angegeben',
          expectedValue: 'Dauerstrom (A) eintragen',
          unit: 'A',
          source: 'Regel M: fehlender oder ungültiger Transferschalter-Nennstrom ⇒ ungeprüft',
          remedy:
            'Zulässigen Dauerstrom (z. B. 16 A oder 32 A) im Inspektor der Netzvorrangschaltung eintragen.',
          message: `Hinweis: An der Netzvorrangschaltung „${label}“ fehlt ein gültiger Nennstrom (transferSwitchAmps) — die AC-Belastbarkeit ist ungeprüft.`,
        });
        continue;
      }

      const acEdges = edges.filter(
        (edge) => (edge.source === ts.id || edge.target === ts.id) && isAcEdge(edge)
      );
      if (acEdges.length === 0) continue;
      const outgoing = acEdges.filter((edge) => edge.source === ts.id || edge.sourceHandle === 'ac_out');
      const relevant = outgoing.length > 0 ? outgoing : acEdges;
      const currents = relevant.map((edge) => currentModel.byEdgeId.get(edge.id)?.operatingCurrent ?? null);

      if (currents.some((value) => value === null)) {
        warnings.push({
          id: `transfer-switch-current-unknown-${ts.id}`,
          category: 'estimation',
          type: 'info',
          status: 'incomplete',
          unverified: true,
          title: 'AC-Strom an der Netzvorrangschaltung nicht bestimmbar',
          focusId: ts.id,
          focusType: 'node',
          ruleId: 'AMP-008-transfer-switch-ampacity',
          measuredValue: 'unbestimmt',
          expectedValue: `max. ${limitA} A`,
          unit: 'A',
          source: 'Topologie-Strommodell (getCableCurrents)',
          remedy: 'Leistung (W) aller angeschlossenen 230-V-Verbraucher eintragen.',
          message: `Hinweis: Der AC-Durchleitungsstrom an „${label}“ ist nicht bestimmbar — Prüfung gegen ${limitA} A nicht möglich.`,
        });
        continue;
      }

      const passThroughA =
        outgoing.length > 0
          ? currents.reduce<number>((sum, value) => sum + (value ?? 0), 0)
          : Math.max(...currents.map((value) => value ?? 0));

      if (passThroughA > limitA + 1e-9) {
        warnings.push({
          id: `transfer-switch-overload-${ts.id}`,
          category: 'safety',
          type: 'critical',
          title: 'Netzvorrangschaltung überlastet',
          focusId: ts.id,
          focusType: 'node',
          ruleId: 'AMP-008-transfer-switch-ampacity',
          measuredValue: `${passThroughA.toFixed(1)} A`,
          expectedValue: `max. ${limitA} A`,
          unit: 'A',
          source: 'Topologie-Strommodell (getCableCurrents) vs. transferSwitchAmps',
          remedy: `Netzvorrangschaltung mit mindestens ${Math.ceil(passThroughA)} A wählen oder 230-V-Last auf ≤ ${limitA} A begrenzen.`,
          message: `Kritisch: Die Netzvorrangschaltung „${label}“ führt ${passThroughA.toFixed(1)} A AC-Durchleitungsstrom, erlaubt aber nur ${limitA} A Dauerstrom.`,
        });
      }
    }

    for (const inverter of acConverters) {
      const isPowerstation = inverter.type === 'powerstation';
      const combiName = isPowerstation ? 'Powerstation' : 'Kombi-Wechselrichter';
      const combiLocative = isPowerstation ? 'an der Powerstation' : 'am Kombi-Wechselrichter';
      const combiLocativeCap = isPowerstation ? 'An der Powerstation' : 'Am Kombi-Wechselrichter';
      const inspectorName = isPowerstation ? 'Powerstation-Inspektor' : 'Wechselrichter-Inspektor';
      const inverterData = inverter.data as Record<string, unknown> | undefined;
      const constraints = resolveComponentConstraints({
        type: inverter.type,
        data: inverterData,
      });
      const label = nodeLabel(inverter, isPowerstation ? 'Powerstation' : 'Wechselrichter');
      const acEdges = edges.filter(
        (edge) => (edge.source === inverter.id || edge.target === inverter.id) && isAcEdge(edge)
      );
      const acInEdges = acEdges.filter((edge) => isInverterAcInEdge(edge, inverter.id));
      const acOutEdges = acEdges.filter((edge) => !isInverterAcInEdge(edge, inverter.id));

      const hasAtsScope = hasAcConverterTransferSwitchScope(inverterData);

      if (hasAtsScope && !hasRuleWarningForNode('AMP-008-transfer-switch-ampacity', inverter.id)) {
        const atsLimitA = constraints.transferSwitchCurrent;
        const rejectedAts = constraints.rejectedInputs?.find((entry) => entry.key === 'transferSwitchAmps');
        if (atsLimitA === undefined) {
          warnings.push({
            id: `inverter-ats-rating-unknown-${inverter.id}`,
            category: 'estimation',
            type: 'info',
            status: 'incomplete',
            unverified: true,
            title: `Transferschalter-Nennstrom ${combiLocative} nicht prüfbar`,
            focusId: inverter.id,
            focusType: 'node',
            ruleId: 'AMP-008-transfer-switch-ampacity',
            measuredValue: rejectedAts ? `ungültige Eingabe (${rejectedAts.raw})` : 'nicht angegeben',
            expectedValue: 'Transferschalter-Nennstrom (A) eintragen',
            unit: 'A',
            source: 'Regel M: fehlender oder ungültiger Transferschalter-Nennstrom ⇒ ungeprüft',
            remedy: `Transferschalter-Nennstrom (z. B. 16 A oder 32 A) im ${inspectorName} eintragen.`,
            message: `Hinweis: ${combiLocativeCap} „${label}“ fehlt ein gültiger Transferschalter-Nennstrom (transferSwitchAmps) — die ATS-Belastbarkeit ist ungeprüft.`,
          });
        } else if (acEdges.length > 0) {
          const allCurrents = acEdges.map(
            (edge) => currentModel.byEdgeId.get(edge.id)?.operatingCurrent ?? null
          );
          if (allCurrents.some((value) => value === null)) {
            warnings.push({
              id: `inverter-ats-current-unknown-${inverter.id}`,
              category: 'estimation',
              type: 'info',
              status: 'incomplete',
              unverified: true,
              title: `AC-Strom ${combiLocative} nicht bestimmbar`,
              focusId: inverter.id,
              focusType: 'node',
              ruleId: 'AMP-008-transfer-switch-ampacity',
              measuredValue: 'unbestimmt',
              expectedValue: `max. ${atsLimitA} A`,
              unit: 'A',
              source: 'Topologie-Strommodell (getCableCurrents)',
              remedy: 'Leistung (W) aller angeschlossenen 230-V-Verbraucher eintragen.',
              message: `Hinweis: Der AC-Strom ${combiLocative} „${label}“ ist nicht bestimmbar — Prüfung gegen ${atsLimitA} A ATS-Nennstrom nicht möglich.`,
            });
          } else {
            const acInA = acInEdges.reduce(
              (sum, edge) => sum + (currentModel.byEdgeId.get(edge.id)?.operatingCurrent ?? 0),
              0
            );
            const acOutA = acOutEdges.reduce(
              (sum, edge) => sum + (currentModel.byEdgeId.get(edge.id)?.operatingCurrent ?? 0),
              0
            );
            const effectiveA = Math.max(acInA, acOutA);
            if (effectiveA > atsLimitA + 1e-9) {
              warnings.push({
                id: `inverter-ats-overload-${inverter.id}`,
                category: 'safety',
                type: 'critical',
                title: isPowerstation
                  ? 'Transferschalter in der Powerstation überlastet'
                  : 'Transferschalter im Kombi-Wechselrichter überlastet',
                focusId: inverter.id,
                focusType: 'node',
                ruleId: 'AMP-008-transfer-switch-ampacity',
                measuredValue: `${effectiveA.toFixed(1)} A`,
                expectedValue: `max. ${atsLimitA} A`,
                unit: 'A',
                source: 'Topologie-Strommodell (getCableCurrents) vs. transferSwitchAmps',
                remedy: `${combiName} mit höherem Transferschalter-Nennstrom (mindestens ${Math.ceil(effectiveA)} A) wählen oder 230-V-Last bzw. Ladestrom reduzieren.`,
                message: `Kritisch: Der integrierte Transferschalter von „${label}“ wird mit ${effectiveA.toFixed(1)} A belastet, erlaubt aber nur ${atsLimitA} A.`,
              });
            }
          }
        }
      }

      const hasRawInputLimit = hasExplicitAcConverterField(inverterData?.acInputLimitAmps);
      const isCombi = isCombiAcConverterData(inverterData);
      const hasInputLimitScope = hasRawInputLimit || (isCombi && acInEdges.length > 0);

      if (hasInputLimitScope && !hasRuleWarningForNode('AMP-009-ac-input-limit', inverter.id)) {
        const inputLimitA = constraints.acInputLimitCurrent;
        const rejectedLimit = constraints.rejectedInputs?.find((entry) => entry.key === 'acInputLimitAmps');
        if (inputLimitA === undefined) {
          warnings.push({
            id: `inverter-ac-input-limit-unknown-${inverter.id}`,
            category: 'estimation',
            type: 'info',
            status: 'incomplete',
            unverified: true,
            title: `AC-Eingangslimit ${combiLocative} nicht prüfbar`,
            focusId: inverter.id,
            focusType: 'node',
            ruleId: 'AMP-009-ac-input-limit',
            measuredValue: rejectedLimit ? `ungültige Eingabe (${rejectedLimit.raw})` : 'nicht angegeben',
            expectedValue: 'AC-Eingangslimit (A) eintragen',
            unit: 'A',
            source: 'Regel M: fehlendes oder ungültiges AC-Eingangslimit ⇒ ungeprüft',
            remedy: `AC-Eingangslimit (z. B. 16 A) im ${inspectorName} eintragen.`,
            message: `Hinweis: ${combiLocativeCap} „${label}“ fehlt ein gültiges AC-Eingangslimit (acInputLimitAmps) — der Landstrom-Eingang ist ungeprüft.`,
          });
        } else if (acInEdges.length > 0) {
          const inCurrents = acInEdges.map(
            (edge) => currentModel.byEdgeId.get(edge.id)?.operatingCurrent ?? null
          );
          if (inCurrents.some((value) => value === null)) {
            warnings.push({
              id: `inverter-ac-input-current-unknown-${inverter.id}`,
              category: 'estimation',
              type: 'info',
              status: 'incomplete',
              unverified: true,
              title: `AC-Eingangsstrom ${combiLocative} nicht bestimmbar`,
              focusId: inverter.id,
              focusType: 'node',
              ruleId: 'AMP-009-ac-input-limit',
              measuredValue: 'unbestimmt',
              expectedValue: `max. ${inputLimitA} A`,
              unit: 'A',
              source: 'Topologie-Strommodell (getCableCurrents)',
              remedy: 'Leistung (W) aller nachgelagerten 230-V-Verbraucher eintragen.',
              message: `Hinweis: Der AC-Eingangsstrom an „${label}“ ist nicht bestimmbar — Prüfung gegen ${inputLimitA} A AC-Eingangslimit nicht möglich.`,
            });
          } else {
            const acInA = inCurrents.reduce<number>((sum, value) => sum + (value ?? 0), 0);
            if (acInA > inputLimitA + 1e-9) {
              warnings.push({
                id: `inverter-ac-input-overload-${inverter.id}`,
                category: 'safety',
                type: 'critical',
                title: 'AC-Eingangslimit überschritten',
                focusId: inverter.id,
                focusType: 'node',
                ruleId: 'AMP-009-ac-input-limit',
                measuredValue: `${acInA.toFixed(1)} A`,
                expectedValue: `max. ${inputLimitA} A`,
                unit: 'A',
                source: 'Topologie-Strommodell (getCableCurrents) vs. acInputLimitAmps',
                remedy: `230-V-Durchleitungslast oder integrierten Ladestrom reduzieren, sodass der Landstrom-Eingang ≤ ${inputLimitA} A bleibt.`,
                message: `Kritisch: Der Landstrom-Eingang von „${label}“ zieht ${acInA.toFixed(1)} A (Durchleitung + Ladegerät) und überschreitet das AC-Eingangslimit von ${inputLimitA} A.`,
              });
            }
          }
        }
      }
    }

    // --- Rule AMP-010 / AMP-011: DC-Sammelschienen & Batterie-Shunts ---
    const isDcOrSolarEdge = (edge: Edge<CableEdgeData>): boolean => {
      const domain =
        edge.data?.edgeDomain ??
        edgeDomainOf(
          nodeById.get(edge.source)?.type,
          nodeById.get(edge.target)?.type,
          edge.sourceHandle,
          edge.targetHandle
        );
      return domain === 'DC_12V' || domain === 'Solar';
    };

    for (const busbar of nodes.filter((node) => node.type === 'busbar')) {
      if (hasRuleWarningForNode('AMP-010-busbar-ampacity', busbar.id)) continue;
      const constraints = resolveComponentConstraints({
        type: busbar.type,
        data: busbar.data as Record<string, unknown>,
      });
      const limitA = constraints.continuousCurrent;
      const rejected = constraints.rejectedInputs?.find((entry) => entry.key === 'rating');
      const label = nodeLabel(busbar, 'Sammelschiene');

      if (limitA === undefined) {
        warnings.push({
          id: `busbar-rating-unknown-${busbar.id}`,
          category: 'estimation',
          type: 'info',
          status: 'incomplete',
          unverified: true,
          title: 'Nennstrom der Sammelschiene nicht prüfbar',
          focusId: busbar.id,
          focusType: 'node',
          ruleId: 'AMP-010-busbar-ampacity',
          measuredValue: rejected ? `ungültige Eingabe (${rejected.raw})` : 'nicht angegeben',
          expectedValue: 'Dauerstrom (A) eintragen',
          unit: 'A',
          source: 'Regel M: fehlender oder ungültiger Sammelschienen-Nennstrom ⇒ ungeprüft',
          remedy:
            'Zulässigen Dauerstrom laut Datenblatt (z. B. 250 A) im Inspektor der Sammelschiene eintragen.',
          message: `Hinweis: An der Sammelschiene „${label}“ fehlt ein gültiger Dauerstrom (rating) — die DC-Belastbarkeit ist ungeprüft.`,
        });
        continue;
      }

      const dcEdges = edges.filter(
        (edge) => (edge.source === busbar.id || edge.target === busbar.id) && isDcOrSolarEdge(edge)
      );
      if (dcEdges.length === 0) continue;

      const currents = dcEdges.map((edge) => ({
        edge,
        current: currentModel.byEdgeId.get(edge.id)?.operatingCurrent ?? null,
      }));
      if (currents.some((entry) => entry.current === null)) {
        warnings.push({
          id: `busbar-current-unknown-${busbar.id}`,
          category: 'estimation',
          type: 'info',
          status: 'incomplete',
          unverified: true,
          title: 'DC-Strom an der Sammelschiene nicht bestimmbar',
          focusId: busbar.id,
          focusType: 'node',
          ruleId: 'AMP-010-busbar-ampacity',
          measuredValue: 'unbestimmt',
          expectedValue: `max. ${limitA} A`,
          unit: 'A',
          source: 'Topologie-Strommodell (getCableCurrents)',
          remedy: 'Leistung (W) oder Strom (A) aller angeschlossenen DC-Verbraucher und Quellen eintragen.',
          message: `Hinweis: Der DC-Betriebsstrom an der Sammelschiene „${label}“ ist nicht bestimmbar — Prüfung gegen ${limitA} A nicht möglich.`,
        });
        continue;
      }

      const incomingSum = currents
        .filter((entry) => entry.edge.target === busbar.id)
        .reduce((sum, entry) => sum + (entry.current ?? 0), 0);
      const outgoingSum = currents
        .filter((entry) => entry.edge.source === busbar.id)
        .reduce((sum, entry) => sum + (entry.current ?? 0), 0);
      const busbarCurrentA = Math.max(incomingSum, outgoingSum);

      if (busbarCurrentA > limitA + 1e-9) {
        warnings.push({
          id: `busbar-overload-${busbar.id}`,
          category: 'safety',
          type: 'critical',
          title: 'Sammelschiene überlastet',
          focusId: busbar.id,
          focusType: 'node',
          ruleId: 'AMP-010-busbar-ampacity',
          measuredValue: `${busbarCurrentA.toFixed(1)} A`,
          expectedValue: `max. ${limitA} A`,
          unit: 'A',
          source: 'Topologie-Strommodell (getCableCurrents) vs. Sammelschienen-Nennstrom',
          remedy: `Sammelschiene mit mindestens ${Math.ceil(busbarCurrentA)} A Dauerstrom wählen oder die Gesamtlast auf ≤ ${limitA} A begrenzen.`,
          message: `Kritisch: Die Sammelschiene „${label}“ führt ${busbarCurrentA.toFixed(1)} A Dauerstrom und überschreitet ihren Nennstrom von ${limitA} A.`,
        });
      }
    }

    for (const shunt of nodes.filter((node) => node.type === 'shunt')) {
      if (hasRuleWarningForNode('AMP-011-shunt-ampacity', shunt.id)) continue;
      const constraints = resolveComponentConstraints({
        type: shunt.type,
        data: shunt.data as Record<string, unknown>,
      });
      const limitA = constraints.continuousCurrent;
      const rejected = constraints.rejectedInputs?.find((entry) => entry.key === 'rating');
      const label = nodeLabel(shunt, 'Batteriemonitor (Shunt)');

      if (limitA === undefined) {
        warnings.push({
          id: `shunt-rating-unknown-${shunt.id}`,
          category: 'estimation',
          type: 'info',
          status: 'incomplete',
          unverified: true,
          title: 'Nennstrom des Batterie-Shunts nicht prüfbar',
          focusId: shunt.id,
          focusType: 'node',
          ruleId: 'AMP-011-shunt-ampacity',
          measuredValue: rejected ? `ungültige Eingabe (${rejected.raw})` : 'nicht angegeben',
          expectedValue: 'Dauerstrom (A) eintragen',
          unit: 'A',
          source: 'Regel M: fehlender oder ungültiger Shunt-Nennstrom ⇒ ungeprüft',
          remedy: 'Zulässigen Dauerstrom laut Datenblatt (z. B. 500 A) im Inspektor des Shunts eintragen.',
          message: `Hinweis: Am Batteriemonitor (Shunt) „${label}“ fehlt ein gültiger Dauerstrom (rating) — die DC-Belastbarkeit ist ungeprüft.`,
        });
        continue;
      }

      const dcEdges = edges.filter(
        (edge) => (edge.source === shunt.id || edge.target === shunt.id) && isDcOrSolarEdge(edge)
      );
      if (dcEdges.length === 0) continue;

      const currents = dcEdges.map((edge) => ({
        edge,
        current: currentModel.byEdgeId.get(edge.id)?.operatingCurrent ?? null,
      }));
      if (currents.some((entry) => entry.current === null)) {
        warnings.push({
          id: `shunt-current-unknown-${shunt.id}`,
          category: 'estimation',
          type: 'info',
          status: 'incomplete',
          unverified: true,
          title: 'Batteriestrom am Shunt nicht bestimmbar',
          focusId: shunt.id,
          focusType: 'node',
          ruleId: 'AMP-011-shunt-ampacity',
          measuredValue: 'unbestimmt',
          expectedValue: `max. ${limitA} A`,
          unit: 'A',
          source: 'Topologie-Strommodell (getCableCurrents)',
          remedy: 'Leistung (W) oder Strom (A) aller angeschlossenen DC-Verbraucher und Quellen eintragen.',
          message: `Hinweis: Der Batteriestrom am Shunt „${label}“ ist nicht bestimmbar — Prüfung gegen ${limitA} A nicht möglich.`,
        });
        continue;
      }

      const batterySideSum = currents
        .filter((entry) => entry.edge.target === shunt.id)
        .reduce((sum, entry) => sum + (entry.current ?? 0), 0);
      const loadSideSum = currents
        .filter((entry) => entry.edge.source === shunt.id)
        .reduce((sum, entry) => sum + (entry.current ?? 0), 0);
      const shuntCurrentA = Math.max(batterySideSum, loadSideSum);

      if (shuntCurrentA > limitA + 1e-9) {
        warnings.push({
          id: `shunt-overload-${shunt.id}`,
          category: 'safety',
          type: 'critical',
          title: 'Batterie-Shunt überlastet',
          focusId: shunt.id,
          focusType: 'node',
          ruleId: 'AMP-011-shunt-ampacity',
          measuredValue: `${shuntCurrentA.toFixed(1)} A`,
          expectedValue: `max. ${limitA} A`,
          unit: 'A',
          source: 'Topologie-Strommodell (getCableCurrents) vs. Shunt-Nennstrom',
          remedy: `Shunt mit mindestens ${Math.ceil(shuntCurrentA)} A Dauerstrom wählen oder die Gesamtlast auf ≤ ${limitA} A begrenzen.`,
          message: `Kritisch: Der Batteriemonitor (Shunt) „${label}“ führt ${shuntCurrentA.toFixed(1)} A Dauerstrom und überschreitet seinen Nennstrom von ${limitA} A.`,
        });
      }
    }

    // --- Rule AMP-012: Powerstation 12-V-DC-Ausgang ---
    // Wird zentral in `lib/verify/ampacity.ts` (`checkPowerstationDcOutAmpacity`)
    // geprüft und oben über `verificationWarnings(report)` in `warnings` eingespeist.

    // --- Rule E: DC-DC Charger Connection ---
    dcdcChargers.forEach((charger) => {
      const hasInput = (edgesByTarget.get(charger.id)?.length ?? 0) > 0;
      const hasOutput = (edgesBySource.get(charger.id)?.length ?? 0) > 0;

      if (!hasInput || !hasOutput) {
        warnings.push({
          id: `dcdc-unconnected-${charger.id}`,
          category: 'topology',
          type: 'warning',
          title: 'Ladebooster nicht komplett',
          focusId: charger.id,
          focusType: 'node',
          message: `Hinweis: Der Ladebooster (DC-DC) scheint nicht vollständig angeschlossen zu sein. Bitte Starterseite (Eingang) und Aufbaubatterie-Pfad (Ausgang) prüfen.`,
        });
      }
    });

    /**
     * Rule E2 (TOPO-002): Der Ladebooster erreicht keine Aufbaubatterie.
     *
     * Warum es diese Regel gibt (Prüfbericht 2026-09-28): Regel E prüft nur,
     * DASS ein Ein- und ein Ausgang existiert. Eine Kante Booster → Schiene
     * genügte damit auch dann, wenn die Schiene mit keiner Aufbaubatterie
     * verbunden war — während die Meldung „Aufbaubatterie-Pfad (Ausgang)
     * prüfen" genau das versprach. Ein Versprechen ohne Prüfung ist ein
     * stiller Fallback: Der Plan sah geprüft aus und war es nicht.
     *
     * Hier wird der Pfad tatsächlich gelaufen (`reachesHouseBattery`) — über
     * die Schienen, undirektional, weil die Aufbaubatterie in Richtung
     * Batterie → Schiene verdrahtet ist und der Lader in Richtung Lader →
     * Schiene. Zwei Fälle, zwei ehrliche Meldungen: keine Aufbaubatterie im
     * Plan (dann kann keine erreicht werden) oder vorhanden, aber nicht
     * angeschlossen.
     */
    if (dcdcChargers.length > 0) {
      const houseBatteries = batteries.filter(isHouseBattery);
      for (const charger of dcdcChargers) {
        const hasInput = (edgesByTarget.get(charger.id)?.length ?? 0) > 0;
        const hasOutput = (edgesBySource.get(charger.id)?.length ?? 0) > 0;
        // Unvollständig angeschlossen ⇒ Regel E meldet es bereits; hier gäbe
        // es sonst zwei Meldungen für denselben Sachverhalt.
        if (!hasInput || !hasOutput) continue;

        if (houseBatteries.length === 0 && powerstations.length === 0) {
          warnings.push({
            id: `dcdc-no-house-battery-${charger.id}`,
            category: 'topology',
            type: 'warning',
            title: 'Ladebooster ohne Aufbaubatterie im Plan',
            focusId: charger.id,
            focusType: 'node',
            ruleId: 'TOPO-002-dcdc-house-path',
            measuredValue: '0 Aufbaubatterien',
            expectedValue: '≥ 1 Aufbaubatterie am Ladepfad',
            unit: '',
            source:
              'Regel E2: Pfadprüfung Lader → Verteilung → Aufbaubatterie (Regel M: fehlendes Ziel ist UNKNOWN, nicht OK)',
            message: `Hinweis: Im Plan ist keine Aufbaubatterie vorhanden — der Ladebooster kann nichts laden. Eine Batterie mit Rolle „Aufbau" anlegen; die Starterseite zählt nicht.`,
          });
          continue;
        }

        if (!reachesHouseBattery(charger.id, nodes, edges)) {
          warnings.push({
            id: `dcdc-house-path-${charger.id}`,
            category: 'topology',
            type: 'warning',
            title: 'Ladebooster erreicht die Aufbaubatterie nicht',
            focusId: charger.id,
            focusType: 'node',
            ruleId: 'TOPO-002-dcdc-house-path',
            measuredValue: '0 erreichbare Aufbaubatterien',
            expectedValue: '≥ 1 erreichbare Aufbaubatterie',
            unit: '',
            source:
              'Regel E2: Pfadprüfung Lader → Verteilung → Aufbaubatterie (Regel M: keine stille Annahme „angeschlossen")',
            message: `Hinweis: Der Ladebooster hat Ein- und Ausgang, aber vom Ausgang führt kein Pfad zu einer Aufbaubatterie — geladen wird nur die Starterseite. Verbindung zur Verteilung/Sammelschiene prüfen, an der die Aufbaubatterie hängt.`,
          });
        }
      }

      // --- Rule ALT-001 & ALT-002: Lichtmaschinen-Auslastung & Euro-6-D+-Steuerung ---
      // Ordnet jeden angeschlossenen Ladebooster seiner Starterbatterie zu (BFS
      // über die DC-Eingangsseite, ohne Wandler zu queren) und prüft:
      //   - ALT-001: Gesamtlast (Σ Booster-Eingang + Fahrzeug-Grundlast) gegen
      //     alternatorAmps (> 80 % Warnung, > 100 % Kritisch; fehlender
      //     Nennstrom nur als Info-Hinweis, nie als falsche Überlast).
      //   - ALT-002: Intelligente Euro-6-Lichtmaschine ohne D+- oder IGN-Signal.
      const decouplingTypes = new Set(['dcdcCharger', 'inverter', 'acBatteryCharger']);
      const findConnectedStarterBatteries = (chargerId: string): Node[] => {
        const found: Node[] = [];
        const visited = new Set<string>([chargerId]);
        const queue: string[] = [];
        for (const edge of edgesByTarget.get(chargerId) ?? []) {
          const domain = edge.data?.edgeDomain;
          if (domain === 'AC_230V' || domain === 'Solar') continue;
          if (!visited.has(edge.source)) {
            visited.add(edge.source);
            queue.push(edge.source);
          }
        }
        while (queue.length > 0) {
          const currentId = queue.shift();
          if (currentId === undefined) break;
          const current = nodeMap.get(currentId);
          if (!current) continue;
          if (current.type === 'battery') {
            if (!isHouseBattery(current)) found.push(current);
            continue;
          }
          if (decouplingTypes.has(current.type ?? '')) continue;
          for (const edge of [
            ...(edgesBySource.get(currentId) ?? []),
            ...(edgesByTarget.get(currentId) ?? []),
          ]) {
            const domain = edge.data?.edgeDomain;
            if (domain === 'AC_230V' || domain === 'Solar') continue;
            const otherId = edge.source === currentId ? edge.target : edge.source;
            if (visited.has(otherId)) continue;
            visited.add(otherId);
            queue.push(otherId);
          }
        }
        return found;
      };

      const boostersByStarter = new Map<string, Node[]>();
      for (const charger of dcdcChargers) {
        const connectedStarters = findConnectedStarterBatteries(charger.id);
        for (const starter of connectedStarters) {
          const list = boostersByStarter.get(starter.id) ?? [];
          if (!list.some((item) => item.id === charger.id)) {
            list.push(charger);
          }
          boostersByStarter.set(starter.id, list);
        }
      }

      const dcIslandsForAlternator =
        boostersByStarter.size > 0
          ? resolveDcVoltageIslands(nodes, edges, { fallbackVoltageV: sysVoltage })
          : undefined;

      for (const [starterId, connectedBoosters] of boostersByStarter) {
        const starter = nodeMap.get(starterId);
        if (!starter || connectedBoosters.length === 0) continue;
        const starterData = starter.data as Record<string, unknown> | undefined;
        const starterName = nodeLabel(starter, 'Starterbatterie');

        const rawAltAmps = starterData?.alternatorAmps;
        const alternatorAmps =
          typeof rawAltAmps === 'number' && Number.isFinite(rawAltAmps) && rawAltAmps > 0 ? rawAltAmps : null;
        const rawBaseLoad = starterData?.vehicleBaseLoadAmps;
        const vehicleBaseLoadAmps =
          typeof rawBaseLoad === 'number' && Number.isFinite(rawBaseLoad) && rawBaseLoad >= 0
            ? rawBaseLoad
            : undefined;

        const boosterInputCurrentsA: number[] = [];
        const unresolvableBoosters: string[] = [];
        for (const charger of connectedBoosters) {
          const cData = charger.data as Record<string, unknown> | undefined;
          const rawAmps = cData?.amps;
          const outputAmps =
            typeof rawAmps === 'number' && Number.isFinite(rawAmps) && rawAmps > 0 ? rawAmps : 0;
          if (outputAmps <= 0) continue;
          const efficiency = typeof cData?.efficiency === 'number' ? cData.efficiency : null;
          const sideVoltages = resolveDcdcSideVoltages(
            charger.id,
            nodes,
            edges,
            sysVoltage,
            dcIslandsForAlternator
          );
          if (!sideVoltages) {
            unresolvableBoosters.push(nodeLabel(charger, 'Ladebooster'));
            continue;
          }
          const { vIn, vOut } = sideVoltages;
          boosterInputCurrentsA.push(calculateBoosterInputCurrent({ outputAmps, efficiency, vIn, vOut }));
        }

        if (alternatorAmps === null) {
          warnings.push({
            id: `alternator-missing-${starter.id}`,
            category: 'estimation',
            type: 'info',
            unverified: true,
            title: 'Lichtmaschinen-Nennstrom nicht angegeben',
            focusId: starter.id,
            focusType: 'node',
            ruleId: 'ALT-001-alternator-missing',
            measuredValue: 'nicht angegeben',
            expectedValue: 'Nennstrom der Lichtmaschine (A)',
            unit: '',
            source: 'Batteriemodell: battery.alternatorAmps (Starterbatterie)',
            remedy:
              'Trage im Inspektor der Starterbatterie den Nennstrom der Lichtmaschine (z. B. 150 A) ein, um die Auslastung zu prüfen.',
            message: `Hinweis: An „${starterName}“ ist ein Ladebooster angeschlossen, aber der Lichtmaschinen-Nennstrom ist nicht eingetragen. Ohne diese Angabe kann die Lichtmaschinen-Auslastung nicht geprüft werden.`,
          });
        } else if (unresolvableBoosters.length > 0) {
          warnings.push({
            id: `alternator-voltage-ambiguous-${starter.id}`,
            category: 'estimation',
            type: 'info',
            status: 'incomplete',
            unverified: true,
            title: 'Lichtmaschinen-Auslastung nicht prüfbar (Batteriespannung unklar)',
            focusId: starter.id,
            focusType: 'node',
            ruleId: 'ALT-001-alternator-voltage-ambiguous',
            measuredValue: 'unbestimmt',
            expectedValue: 'eindeutige Ein- und Ausgangsspannung am Ladebooster',
            unit: '',
            source: 'DC-Spannungsinseln (Eingangs- und Ausgangsspannung am Ladebooster)',
            remedy:
              'Widersprüchliche Batteriespannungen beheben oder für mehrere Batterien eine Bank-Topologie (Parallel/Serie) festlegen.',
            message: `Hinweis: Die Lichtmaschinen-Auslastung an „${starterName}“ kann nicht berechnet werden, weil die Batteriespannung an ${unresolvableBoosters.map((name) => `„${name}“`).join(', ')} nicht eindeutig ist (Spannungskonflikt oder nicht festgelegte Bank-Topologie).`,
          });
        } else if (boosterInputCurrentsA.length > 0) {
          const stats = calculateAlternatorUtilization({
            boosterInputCurrentsA,
            alternatorAmps,
            vehicleBaseLoadAmps,
          });
          const totalRounded = Math.round(stats.totalLoadAmps);
          const utilRounded = Math.round(stats.utilizationPercent);
          const altRounded = Math.round(stats.alternatorAmps);

          if (stats.state === 'bad') {
            warnings.push({
              id: `alternator-overload-${starter.id}`,
              category: 'safety',
              type: 'critical',
              title: 'Lichtmaschine überlastet',
              focusId: starter.id,
              focusType: 'node',
              ruleId: 'ALT-001-alternator-overload',
              measuredValue: `${totalRounded} A (${utilRounded} %)`,
              expectedValue: `max. ${altRounded} A`,
              unit: 'A',
              source: 'Lichtmaschinen-Auslastungsmodell (Booster-Eingang + Fahrzeug-Grundlast / Nennstrom)',
              remedy:
                'Ladebooster kleiner dimensionieren oder drosseln, damit die Gesamtlast innerhalb der Lichtmaschinen-Nennleistung bleibt.',
              message: `Kritisch: Die Gesamtlast an „${starterName}“ beträgt ≈ ${totalRounded} A (${Math.round(
                stats.boosterInputSumA
              )} A Booster-Eingang + ${Math.round(
                stats.vehicleBaseLoadAmps
              )} A Fahrzeug-Grundlast = ${utilRounded} %), die Lichtmaschine liefert aber nur ${altRounded} A Nennstrom. Booster kleiner dimensionieren oder drosseln.`,
            });
          } else if (stats.state === 'warn') {
            warnings.push({
              id: `alternator-high-load-${starter.id}`,
              category: 'safety',
              type: 'warning',
              title: 'Hohe Lichtmaschinen-Auslastung (> 80 %)',
              focusId: starter.id,
              focusType: 'node',
              ruleId: 'ALT-001-alternator-high-load',
              measuredValue: `${totalRounded} A (${utilRounded} %)`,
              expectedValue: `≤ ${Math.round(stats.alternatorAmps * 0.8)} A (80 % von ${altRounded} A)`,
              unit: 'A',
              source: 'Lichtmaschinen-Auslastungsmodell (80-%-Thermikreserve)',
              remedy:
                'Thermische Reserve für Leerlauf, Licht und Lüftung prüfen; gegebenenfalls Booster leicht drosseln.',
              message: `Warnung: Die Lichtmaschine an „${starterName}“ wird mit ≈ ${totalRounded} A (${utilRounded} % von ${altRounded} A inkl. ${Math.round(
                stats.vehicleBaseLoadAmps
              )} A Fahrzeug-Grundlast) nahe ihrer Nennleistung belastet. Reserve für Leerlauf, Licht und Lüftung einplanen.`,
            });
          }
        }

        if (starterData?.smartAlternator === true) {
          for (const charger of connectedBoosters) {
            const signal = (charger.data as Record<string, unknown> | undefined)?.controlSignal;
            if (hasSmartAlternatorControlSignal(signal)) continue;
            const signalLabel =
              signal === 'voltage'
                ? 'Spannungserkennung'
                : signal === 'none'
                  ? 'kein Steuersignal'
                  : 'nicht angegeben';
            warnings.push({
              id: `dcdc-euro6-dplus-${charger.id}`,
              category: 'topology',
              type: 'warning',
              title: 'Euro-6-Lichtmaschine: D+- oder IGN-Steuersignal fehlt',
              focusId: charger.id,
              focusType: 'node',
              ruleId: 'ALT-002-euro6-dplus-missing',
              measuredValue: signalLabel,
              expectedValue: 'D+ oder Zündplus (IGN / Klemme 15)',
              unit: '',
              source:
                'Euro-6-Regel: Intelligente Lichtmaschinen regeln die Spannung während der Fahrt herunter',
              remedy:
                'Im Booster-Inspektor das Steuersignal auf „D+ Signal“ oder „Zündplus (IGN / Klemme 15)“ umstellen und die Steuerleitung entsprechend anschließen.',
              message: `Warnung: „${starterName}“ ist als intelligente Euro-6-Lichtmaschine markiert, aber „${nodeLabel(
                charger,
                'Ladebooster'
              )}“ nutzt ${
                signal === 'voltage' ? 'nur Spannungserkennung' : 'kein D+- oder IGN-Steuersignal'
              }. Bei Rekuperation fällt die Bordspannung ab — ohne D+ oder Zündplus (IGN / Klemme 15) schaltet der Booster ab oder lädt unzuverlässig.`,
            });
          }
        }
      }
    }

    // --- Rule DATA: Ungültige Last-/Stromwerte (AUDIT ELE-009) ---
    // Negative Werte und NaN dürfen nicht still als 0 A verschwinden. Das
    // würde Kabel und Sicherung zu klein erscheinen lassen, während das Gerät
    // real Leistung zieht.
    for (const node of nodes) {
      const data = node.data as Record<string, unknown> | undefined;
      for (const field of ['watts', 'amps'] as const) {
        const raw = data?.[field];
        if (raw === undefined || raw === null || raw === '') continue;
        const value = Number(raw);
        if (!Number.isFinite(value) || value < 0) {
          warnings.push({
            id: `invalid-load-${node.id}-${field}`,
            category: 'safety',
            type: 'critical',
            title: 'Ungültiger Last-/Stromwert',
            focusId: node.id,
            focusType: 'node',
            ruleId: 'DATA-001-invalid-load-value',
            measuredValue: diagnosticText(raw),
            expectedValue: 'endlicher Wert ≥ 0',
            source: 'Datenmodell: watts/amps ≥ 0 (Import-/Altdaten-Validierung)',
            message: `Kritisch: Bei „${nodeLabel(node, '?')}“ ist ${
              field === 'watts' ? 'die Leistung' : 'der Strom'
            } ungültig (${diagnosticText(raw)}). Der Wert wird intern als 0 A behandelt und kann zu dünn dimensionierte Leitungen verbergen. Korrigiere die Angabe im Inspektor.`,
          });
        }
      }
    }

    // --- Auto-Wire-Bericht (V2-CONFLICT-001) ---------------------------
    // Der Automat entscheidet nicht heimlich. Was er NICHT entscheiden
    // konnte (offene Fragen) und wo seine Regel der Nutzereingabe
    // widerspricht, steht hier in derselben Liste wie jeder andere Befund —
    // vorher verschwand der Bericht im Rückgabewert von `performAutoWiring`.
    if (autoWireReport) {
      const bankQuestionTexts = new Set(actionableBankQuestions.map((question) => question.question));
      const autoWarnings = autoWireWarnings(autoWireReport, nodeMap, edges).filter(
        (warning) =>
          warning.ruleId !== 'AUTO-OPEN-QUESTION' ||
          ![...bankQuestionTexts].some((question) => warning.message.includes(question))
      );
      warnings.push(...autoWarnings);
    }

    // Final-Validation ist die kanonische Routing-Diagnose. Ein Befund wird
    // nur dann zur Lock-Warnung, wenn seine edgeId tatsächlich eine fixierte
    // Plan-Kante ist; Tooltip-Prosa wird nie als Datenquelle geparst.
    const lockedEdges = new Map(edges.filter(isRouteLocked).map((edge) => [edge.id, edge]));
    for (const violation of routingReport?.violations ?? []) {
      const lockedId = [violation.edgeId, violation.otherId].find(
        (id) => id !== undefined && lockedEdges.has(id)
      );
      if (!lockedId) continue;
      const invariant = violation.invariant;
      warnings.push({
        id: `route-lock-${invariant}-${lockedId}-${violation.otherId ?? 'node'}`,
        category: 'routing',
        type: invariant === 'I3' ? 'warning' : 'critical',
        title:
          invariant === 'I1'
            ? 'Fixierte Leitung kollidiert mit einem Bauteil'
            : invariant === 'I2'
              ? 'Fixierte Leitung überdeckt eine andere Leitung'
              : 'Fixierte Leitung unterschreitet den Mindestabstand',
        focusId: lockedId,
        focusType: 'edge',
        ruleId: `ROUTE-LOCK-${invariant}`,
        expectedValue:
          invariant === 'I1'
            ? 'keine Kollision'
            : invariant === 'I2'
              ? 'keine Überdeckung'
              : 'Mindestabstand eingehalten',
        source: 'Globaler Routing-Pass: Final-Validation der veröffentlichten Wegpunkte',
        remedy: 'Leitung entsperren, die Bauteile/Leitungsführung anpassen und bei Bedarf erneut fixieren.',
        message: violation.detail,
      });
    }
    // P0 / ROUTE-INPUT-001: Eingabefehler sind EIGENE Befunde mit Ort,
    // Ursache und Korrekturvorschlag. Die `nodeId` gehört in die ID: Eine
    // Leitung kann an Quelle UND Ziel denselben Fehler haben — zwei
    // Warnungen mit identischer ID würden sich sonst gegenseitig verdecken.
    // Reine Layout-Vertragsverletzungen wie `ROUTE-OWN-NODE` werden bereits
    // im Abschnitt „Kabeltrassen“ (`routingStatusView`) gezählt und dürfen
    // nicht zusätzlich als kritischer Planbefund doppelt gezählt werden.
    const inputTitles: Record<string, string> = {
      'ROUTE-MISSING-NODE': 'Leitung hat keinen gültigen Anschlusspunkt',
      'ROUTE-UNKNOWN-HANDLE': 'Angeforderter Anschluss existiert nicht',
    };
    for (const violation of routingReport?.contractViolations ?? []) {
      const inputTitle = inputTitles[violation.code];
      if (!inputTitle) continue;
      warnings.push({
        id: `${violation.code}-${violation.edgeId}-${violation.nodeId ?? violation.handleId ?? 'plan'}`,
        category: 'routing',
        type: 'critical',
        title: inputTitle,
        focusId: violation.nodeId ?? violation.edgeId,
        focusType: violation.nodeId ? 'node' : 'edge',
        ruleId: violation.code,
        expectedValue: 'vorhandenes Bauteil, gemessener Anschluss und eine vollständige orthogonale Route',
        source: 'Globaler Routing-Pass: Eingabe- und Ausgabevertrag',
        remedy:
          violation.remedy ??
          'Anschlüsse und Bauteilpositionen prüfen; gegebenenfalls die fixierte Trasse entsperren.',
        message: violation.detail,
      });
    }
    const lockRemedy = (code: string): string =>
      code === 'ROUTE-LOCK-MISSING'
        ? 'Leitung entsperren und erneut fixieren, damit ein unveränderlicher Wegpunktsnapshot gespeichert wird.'
        : 'Leitung entsperren, Bauteilposition oder Verbindung korrigieren und nach der Prüfung erneut fixieren.';
    const lockTitles: Record<string, string> = {
      'ROUTE-LOCK-MISSING': 'Fixierte Leitung hat keinen Wegpunktsnapshot',
      'ROUTE-LOCK-GEOMETRY': 'Fixierte Leitungsgeometrie wurde verändert',
      'ROUTE-LOCK-ENDPOINT': 'Fixierte Leitung passt nicht mehr zu ihren Anschlüssen',
      'ROUTE-LOCK-INVALID': 'Fixierter Leitungsweg ist ungültig',
    };
    for (const violation of routingReport?.lockedRouteViolations ?? []) {
      if (!lockedEdges.has(violation.edgeId)) continue;
      warnings.push({
        id: `${violation.code}-${violation.edgeId}`,
        category: 'routing',
        type: 'critical',
        title: lockTitles[violation.code] ?? 'Konflikt an fixierter Leitung',
        focusId: violation.edgeId,
        focusType: 'edge',
        ruleId: violation.code,
        expectedValue: 'gespeicherte Geometrie und aktuelle Anschlusspunkte stimmen überein',
        source: 'Globaler Routing-Pass: Lock-Snapshot-/Endpunktprüfung',
        remedy: lockRemedy(violation.code),
        message: violation.detail,
      });
    }

    return warnings;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- When electricalRevision is provided, it tracks all electrical graph mutations so position-only array replacements do not re-run validation.
  }, [nodesKey, edgesKey, report, autoWireReport, routingReport]);
}

/**
 * Bildet den Auto-Wire-Bericht auf Warnungen ab.
 *
 * Der Bericht ist eine MOMENTAUFNAHME des letzten Laufs. Befunde, deren
 * Bauteile oder Leitungen es nicht mehr gibt, werden deshalb verworfen:
 * Sonst stünde nach dem Löschen einer Batterie noch die Frage nach ihrer
 * Verschaltung in der Liste. Was der Nutzer dagegen NICHT geändert hat,
 * bleibt stehen, bis Auto-Wire erneut läuft — eine offene Entscheidung
 * verschwindet nicht dadurch, dass man woanders klickt.
 */
function autoWireWarnings(
  report: AutoWireReport,
  nodeMap: Map<string, Node>,
  edges: Edge<CableEdgeData>[]
): ValidationWarning[] {
  const edgeIds = new Set(edges.map((edge) => edge.id));
  const stillPresent = (conflict: AutoWireConflict) =>
    conflict.nodeIds.every((id) => nodeMap.has(id)) && conflict.edgeIds.every((id) => edgeIds.has(id));

  const out: ValidationWarning[] = [];
  for (const conflict of report.conflicts) {
    if (!stillPresent(conflict)) continue;
    const focusEdge = conflict.edgeIds[0];
    const focusNode = conflict.nodeIds[0];
    out.push({
      id: `autowire-${conflict.ruleId}-${focusEdge ?? focusNode ?? 'plan'}`,
      category: AUTO_WIRE_CATEGORY[conflict.kind],
      type: conflict.severity,
      title: AUTO_WIRE_RULE_TITLE[conflict.ruleId] ?? AUTO_WIRE_TITLE[conflict.kind],
      message: conflict.message,
      ruleId: conflict.ruleId,
      source: 'Auto-Verdrahtung',
      ...(focusEdge
        ? { focusId: focusEdge, focusType: 'edge' as const }
        : focusNode
          ? { focusId: focusNode, focusType: 'node' as const }
          : {}),
    });
  }

  // Offene Fragen sind keine Fehler, sondern fehlende Entscheidungen. Sie
  // stehen als Hinweis in der Liste, damit sie beantwortet werden — geraten
  // wird nicht (AUTO-BANK-001 / AUTO-AC-001).
  for (const [index, question] of report.questions.entries()) {
    out.push({
      id: `autowire-question-${index}`,
      category: 'topology',
      type: 'info',
      title: 'Offene Entscheidung',
      message: `${question}`,
      ruleId: 'AUTO-OPEN-QUESTION',
      source: 'Auto-Verdrahtung',
    });
  }
  return out;
}

const AUTO_WIRE_CATEGORY: Readonly<Record<AutoWireConflict['kind'], ValidationWarning['category']>> = {
  'pinned-edge-violates-rule': 'topology',
  'healed-user-edge': 'topology',
  'dropped-user-edge': 'topology',
  'ambiguous-battery-topology': 'topology',
  'ambiguous-ac-source': 'topology',
  'load-exceeds-limit': 'safety',
  'voltage-mismatch': 'safety',
  'fused-busbar-slot-overflow': 'topology',
};

/**
 * P0 / V2-BMS-002: Der generische Titel „Last übersteigt die zulässige
 * Belastbarkeit" lässt offen, WELCHE Grenze überschritten ist. Für das
 * Design-Budget werden die vier Fälle namentlich benannt — sonst ist im
 * Release-Gate nicht erkennbar, dass die Batterie (nicht das Kabel) die
 * Ursache ist.
 */
const AUTO_WIRE_RULE_TITLE: Readonly<Record<string, string>> = {
  'AUTO-BMS-001': 'BMS-Grenze überschritten: Batterie kann die Last nicht liefern',
  'AUTO-BMS-000': 'BMS-Dauerentladestrom fehlt: Lieferfähigkeit nicht bewertbar',
  'AUTO-BMS-002': 'BMS-Dauerentladung ohne Reserve',
  'AUTO-BUDGET-001': 'Gesamtsystem für diese Last nicht geeignet',
};

const AUTO_WIRE_TITLE: Readonly<Record<AutoWireConflict['kind'], string>> = {
  'pinned-edge-violates-rule': 'Benutzerentscheidung widerspricht einer Regel',
  'healed-user-edge': 'Eigene Leitung wurde eingefädelt',
  'dropped-user-edge': 'Eigene Leitung wurde entfernt',
  'ambiguous-battery-topology': 'Batterie-Verschaltung ist nicht erklärt',
  'ambiguous-ac-source': '230-V-Quelle ist nicht eindeutig',
  'load-exceeds-limit': 'Last übersteigt die zulässige Belastbarkeit',
  'voltage-mismatch': 'Bauteil passt nicht zur Spannungsebene',
  'fused-busbar-slot-overflow': 'Sicherungsverteiler-Plätze erschöpft',
};
