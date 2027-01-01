/**
 * lib/connectionRules.ts — reine Verbindungsregeln (AUDIT ARCH-002, V1).
 *
 * Die fachlichen Entscheidungen von `isValidConnection` (Domänen-Trennung
 * AC/DC, Polarität, Serien-Exception, Wasser-Sonderfälle, Duplikat-Verbot)
 * lebten im Store-Slice — nur über den Store testbar und unsichtbar für
 * Regel-Vergleiche gegen `collectEdgeErrors` (Konsistenz ungeschützt).
 * Hier sind sie eine reine Funktion; der Store (store/slices/graphSlice.ts)
 * delegiert 1:1.
 *
 * DENY-BY-DEFAULT (AUDIT V1)
 * ==========================
 * Bis zu dieser Fassung war die Funktion **fail-open**: erlaubt war alles, was
 * keine der expliziten Negativregeln traf. Messbare Folgen — alle fünf
 * Verbindungen wurden durchgewinkt:
 *
 *   Dachfenster → Batterie, unbekannter Typ → Batterie, Verbraucher → Batterie
 *   aus fremdem Modus, Batterie ‖ Batterie anderer Chemie, Self-Loop.
 *
 * Der Grund war strukturell: Ein unbekannter Knoten lieferte über
 * `getHandleDomain(undefined, …)` den Default `DC_12V` — „konservativ" heißt an
 * dieser Stelle „dieselbe Domäne wie fast alles andere", die Domänen-Trennung
 * konnte also nur greifen, wenn BEIDE Endpunkte bekannt waren. Die Reihenfolge
 * ist deshalb umgedreht: Zuerst werden die Existenzfragen beantwortet (zwei
 * verschiedene, bekannte, im aktiven Modus verbindbare Endpunkte), danach
 * folgen die fachlichen Negativregeln. Der Default ist NEIN.
 *
 * Die Typ- und Rollen-Tabellen liegen in `lib/domain/connectionPolicy.ts`
 * (Deny-by-default braucht eine Liste dessen, was der Planer kennt) und werden
 * dort gegen die Bauteil-Registry getestet — `lib/` darf nach ARCH-001 nicht
 * von `components/` abhängen.
 *
 * BEWUSST ERLAUBT (dokumentierte Modellgrenze, kein Versehen):
 * `consumer → battery` gleichpolig bleibt zulässig. Das Modell kennt auf
 * DC-Handles keine Quell-/Senken-Semantik: AutoWire erzeugt selbst
 * `Schiene → Verbraucher` (Plus) und `Verbraucher → Schiene` (Minus-Rückleiter),
 * und der Rückleiter eines Verbrauchers zur Batterie ist fachlich korrekt.
 * Ein Verbot bräuchte ein Rollenmodell je Bauteiltyp — das ist eine eigene
 * Entscheidung, keine Nebenwirkung dieser Härtung.
 */

import type { Edge, Node, PlannerConnection } from './domain/graph';
import { getHandleDomain } from './electrical';
import {
  allowedPoleForNode,
  busbarRoleOf,
  handlePolarity,
  isConnectableNodeType,
  isGrayWaterBackflow,
  type ConnectionMode,
} from './domain/connectionPolicy';
import {
  batteryVoltagesCompatible,
  canConnectBatteriesInSeries,
  chemistriesParallelSafe,
} from './autoWire/primitives';
import { findAcBackfeedFindings } from './electricalGraph/acSystem';

/**
 * Schmale Node-Sicht — der Store reicht seine nodesMap-Werte durch.
 * `data` wird für Rollen-Entscheidungen gelesen (Sammelschiene Plus/Minus,
 * Batterie-Chemie), ist aber optional: Knoten ohne Daten sind keine
 * Sonderrolle, sondern fallen auf die dokumentierten Defaults.
 */
export type ConnectionNode = {
  id: string;
  type?: string;
  data?: Record<string, unknown>;
};

export interface ConnectionRulesInput {
  connection: PlannerConnection;
  /** Knoten-Suche für Quelle/Ziel (aus beliebiger Map). */
  getNode: (id: string) => ConnectionNode | undefined;
  viewMode: ConnectionMode;
  /** Kanten des aktiven Modus (für Duplikat- und AC-Rückspeise-Prüfung). */
  activeEdges: (Pick<Edge, 'source' | 'target' | 'sourceHandle' | 'targetHandle'> & { id?: string })[];
  /** Optional: beim Umhängen einer bestehenden Kante diese Kante von Duplikat-/Backfeed-Prüfungen ausnehmen. */
  ignoreEdgeId?: string;
}

export type ConnectionRejectionReason =
  | 'missing-endpoint'
  | 'self-loop'
  | 'unknown-node'
  | 'non-connectable-node'
  | 'water-direction'
  | 'ac-dc-mismatch'
  | 'polarity-mismatch'
  | 'solar-requires-mppt'
  | 'incompatible-battery-chemistry'
  | 'incompatible-battery-voltage'
  | 'busbar-short-circuit'
  | 'ac-dual-source-backfeed'
  | 'duplicate-edge';

export type ConnectionEvaluation = { allowed: true } | { allowed: false; reason: ConnectionRejectionReason };

/**
 * Bewertet eine geplante Verbindung und liefert bei Ablehnung den auslösenden
 * Regelgrund zurück. Reine Funktion ohne Store-Zugriff.
 *
 * Reihenfolge: Existenzfragen (Deny-by-default) → Domäne → Fachregeln →
 * Duplikat. Jede Ablehnung liefert `{ allowed: false, reason }`; erlaubt wird
 * erst am Ende.
 */
export function evaluateConnection(input: ConnectionRulesInput): ConnectionEvaluation {
  const { connection, getNode, viewMode, activeEdges, ignoreEdgeId } = input;
  const effectiveEdges =
    ignoreEdgeId !== undefined ? activeEdges.filter((edge) => edge.id !== ignoreEdgeId) : activeEdges;

  // ── 1. Existenzfragen: ohne zwei verschiedene bekannte Endpunkte geht nichts
  const sourceId = connection.source;
  const targetId = connection.target;
  if (!sourceId || !targetId) return { allowed: false, reason: 'missing-endpoint' };
  // Self-Loop: topologisch sinnlos, ließ Spannungsfall-Rekursionen über eine
  // Null-Länge-Kante laufen. `onConnect` fing ihn ab — `isValidConnection`
  // nicht, jeder andere Aufrufer (Heilung, Programmcode) konnte ihn ziehen.
  if (sourceId === targetId) return { allowed: false, reason: 'self-loop' };

  const sourceNode = getNode(sourceId);
  const targetNode = getNode(targetId);
  // Unbekannter/fehlender Knoten: vorher lieferte die Domänen-Funktion für
  // `undefined` den Default DC_12V und die Verbindung galt als erlaubt.
  if (!sourceNode || !targetNode) return { allowed: false, reason: 'unknown-node' };
  // Typ muss bekannt UND im aktiven Modus verbindbar sein (Dachfenster und
  // Dachhintergrund haben keine Anschlüsse; ein Wasserbauteil gehört nicht in
  // den Stromplan und umgekehrt).
  if (!isConnectableNodeType(sourceNode.type, viewMode)) {
    return { allowed: false, reason: 'non-connectable-node' };
  }
  if (!isConnectableNodeType(targetNode.type, viewMode)) {
    return { allowed: false, reason: 'non-connectable-node' };
  }

  if (viewMode === 'water') {
    if (isGrayWaterBackflow(sourceNode.type, targetNode.type)) {
      return { allowed: false, reason: 'water-direction' };
    }
  } else {
    // ── 2. Strikte Domänen-Trennung
    const isSolarType = (type?: string): boolean => type === 'solar' || type === 'roofSolar';
    const sourceSolar = isSolarType(sourceNode.type);
    const targetSolar = isSolarType(targetNode.type);
    const solarPair = sourceSolar && targetSolar;

    const sourceDomain = getHandleDomain(sourceNode.type, connection.sourceHandle, 'source');
    const targetDomain = getHandleDomain(targetNode.type, connection.targetHandle, 'target');
    // AC ↔ DC und AC ↔ Solar bleiben strikt verboten.
    const isAcMismatch = (sourceDomain === 'AC_230V') !== (targetDomain === 'AC_230V');
    if (isAcMismatch) {
      return { allowed: false, reason: 'ac-dc-mismatch' }; // Blocker!
    }
    // Am `mpptController` sind PV-Eingänge (target) bereits 'Solar' und
    // Batterie-Ausgänge (source) 'DC_12V'. Nur der Alt-Typ `charger` (ohne
    // getrennte PV-Handles) darf noch als Solar→DC-Brücke dienen.
    const isLegacySolarChargerBridge = sourceSolar && targetNode.type === 'charger';
    if (sourceDomain !== targetDomain && !isLegacySolarChargerBridge) {
      return { allowed: false, reason: 'solar-requires-mppt' };
    }

    // ── 3. Polarität über die Rollen-Tabelle, nicht über Handle-Namen
    // Vorher: `handleId.includes('plus')`. Damit war `surplus` ein Plus-Pol und
    // `in`/`plus` je nach Richtung einmal blockiert, einmal erlaubt.
    const sourcePolarity = handlePolarity(connection.sourceHandle);
    const targetPolarity = handlePolarity(connection.targetHandle);

    // Serien-Exception für Solarmodule (Strings) sowie Batterien derselben
    // erklärten `series`- oder `series-parallel`-Bank mit passender Chemie und
    // Nennspannung (`canConnectBatteriesInSeries`). Undeklarierte, gemischte
    // oder ungleichspannige Batterie-Paare bleiben als Kurzschlusspfad gesperrt
    // (AUDIT ELE-001).
    const isBatterySeriesException =
      sourceNode.type === 'battery' &&
      targetNode.type === 'battery' &&
      canConnectBatteriesInSeries(sourceNode, targetNode);
    const isSeriesException = solarPair || isBatterySeriesException;

    // AC nutzt L/N/PE, nicht plus/minus — DC-Polarität nur im DC/Solar-Kreis.
    const isAcCircuit = sourceDomain === 'AC_230V' || targetDomain === 'AC_230V';
    if (!isAcCircuit && !isSeriesException && sourcePolarity !== targetPolarity) {
      return { allowed: false, reason: 'polarity-mismatch' }; // Polaritäts-Mismatch: strikt blockiert
    }

    // Direkte Solar↔Batterie- und Solar↔Verbraucher-Verbindungen sind fachlich
    // falsch: Ein Solarmodul speist nie ohne Laderegler eine Batterie und nie
    // direkt ein 12-V-Gerät. Zulässig sind Solar↔Solar (Strings) und
    // Solar→MPPT-PV-Eingang (bzw. Alt-Typ `charger`). AUDIT ELE-002.
    if (
      (sourceSolar &&
        !solarPair &&
        targetNode.type !== 'mpptController' &&
        targetNode.type !== 'powerstation' &&
        targetNode.type !== 'charger') ||
      (targetSolar && !solarPair)
    ) {
      return { allowed: false, reason: 'solar-requires-mppt' };
    }

    // ── 4. Batterie ‖ Batterie: nur bei parallelsicherer Chemie (AUDIT AUTO-003)
    // AutoWire verweigert dieselbe Verbindung beim automatischen Verdrahten
    // (AGM ‖ Gel ‖ LiFePO4 ‖ Li-Ion vertragen sich nicht: Ladeschlussspannung,
    // Innenwiderstand, Spannungsfenster). Beim Ziehen war sie erlaubt — die
    // Live-Validierung meldete den Widerspruch erst, nachdem die Kante im Plan
    // stand. Gleiche Prüfung, gleiche Logik (`chemistriesParallelSafe`),
    // früherer Zeitpunkt.
    if (sourceNode.type === 'battery' && targetNode.type === 'battery') {
      if (!chemistriesParallelSafe(sourceNode, targetNode)) {
        return { allowed: false, reason: 'incompatible-battery-chemistry' };
      }
      if (!batteryVoltagesCompatible(sourceNode, targetNode)) {
        return { allowed: false, reason: 'incompatible-battery-voltage' };
      }
    }

    // ── 5. Plus-Schiene ↔ Minus-Schiene ist ein Kurzschluss über die Batterie
    // (AUDIT AW-RAIL-01). Die Polaritätsregel sieht ihn nicht, wenn beide
    // Schienen denselben Handle-Namen tragen (`plus` → `plus`): gleicher Name,
    // entgegengesetzte Rolle. Die Rolle steht in `data.role`, ersatzweise im
    // Label — dieselbe Logik wie `resolveRails` in lib/autoWire/routing.ts.
    if (sourceNode.type === 'busbar' && targetNode.type === 'busbar') {
      const sourceRole = busbarRoleOf(sourceNode.data);
      const targetRole = busbarRoleOf(targetNode.data);
      if (
        (sourceRole === 'positive' && targetRole === 'negative') ||
        (sourceRole === 'negative' && targetRole === 'positive')
      ) {
        return { allowed: false, reason: 'busbar-short-circuit' };
      }
    }

    // ── 5b. Einpolige DC-Bauteile (typisierte Sammelschiene, Shunt, Sicherung,
    // Masse, Hauptschalter) akzeptieren ausschließlich ihren vorgesehenen Pol.
    if (!isAcCircuit) {
      const sourceAllowedPole = allowedPoleForNode(sourceNode.type, sourceNode.data);
      if (sourceAllowedPole !== null && sourcePolarity !== sourceAllowedPole) {
        return { allowed: false, reason: 'polarity-mismatch' };
      }
      const targetAllowedPole = allowedPoleForNode(targetNode.type, targetNode.data);
      if (targetAllowedPole !== null && targetPolarity !== targetAllowedPole) {
        return { allowed: false, reason: 'polarity-mismatch' };
      }
    }
  }

  // ── 6. Bereits vorhandene identische Verbindung nicht still akzeptieren.
  const duplicate = effectiveEdges.some(
    (edge) =>
      edge.source === connection.source &&
      edge.target === connection.target &&
      edge.sourceHandle === connection.sourceHandle &&
      edge.targetHandle === connection.targetHandle
  );
  if (duplicate) return { allowed: false, reason: 'duplicate-edge' };

  // ── 7. 230-V-Rückspeiseschutz: keine parallele Speisung aus ≥ 2 nicht
  // verriegelten AC-Quellen auf denselben Verbraucher oder Verteiler.
  if (viewMode !== 'water') {
    const sourceDomain = getHandleDomain(sourceNode.type, connection.sourceHandle, 'source');
    const targetDomain = getHandleDomain(targetNode.type, connection.targetHandle, 'target');
    if (sourceDomain === 'AC_230V' && targetDomain === 'AC_230V') {
      if (createsAcDualSourceBackfeed(connection, getNode, effectiveEdges)) {
        return { allowed: false, reason: 'ac-dual-source-backfeed' };
      }
    }
  }

  // Bewusst KEINE generische Zyklusprüfung: Ein funktionierender Stromkreis
  // ist topologisch immer ein Zyklus (Plus-Leitung hin, Minus-Rückleitung
  // zurück). Die Prüfung blockierte den Rückleiter consumer− → battery−,
  // sobald die Plus-Leitung battery+ → consumer+ existierte. Der
  // Spannungsfall-Walk (cumulativeDropAt) ist gegen echte Zyklen abgesichert.

  return { allowed: true };
}

/**
 * Prüft, ob eine neue 230-V-Verbindung einen zusätzlichen ungesicherten
 * Parallelpfad aus zwei oder mehr nicht verriegelten AC-Quellen erzeugt.
 */
function createsAcDualSourceBackfeed(
  connection: PlannerConnection,
  getNode: (id: string) => ConnectionNode | undefined,
  activeEdges: Pick<Edge, 'source' | 'target' | 'sourceHandle' | 'targetHandle'>[]
): boolean {
  const sourceId = connection.source;
  const targetId = connection.target;
  if (!sourceId || !targetId) return false;

  const nodeIds = new Set<string>([sourceId, targetId]);
  for (const edge of activeEdges) {
    nodeIds.add(edge.source);
    nodeIds.add(edge.target);
  }

  const graphNodes: Node[] = [];
  for (const id of nodeIds) {
    const node = getNode(id);
    if (!node) continue;
    graphNodes.push({
      id: node.id,
      type: node.type,
      position: { x: 0, y: 0 },
      data: node.data ?? {},
    });
  }

  const existingEdges: Edge[] = activeEdges.map((edge, index) => ({
    id: `existing-${index}`,
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle ?? null,
    targetHandle: edge.targetHandle ?? null,
  }));
  const candidateEdge: Edge = {
    id: 'candidate-ac-edge',
    source: sourceId,
    target: targetId,
    sourceHandle: connection.sourceHandle ?? null,
    targetHandle: connection.targetHandle ?? null,
  };

  const before = findAcBackfeedFindings(graphNodes, existingEdges);
  const after = findAcBackfeedFindings(graphNodes, [...existingEdges, candidateEdge]);
  if (after.length === 0) return false;

  const beforeByNode = new Map(before.map((finding) => [finding.nodeId, new Set(finding.sourceIds)]));
  for (const finding of after) {
    const previousSources = beforeByNode.get(finding.nodeId);
    if (!previousSources) return true;
    for (const srcId of finding.sourceIds) {
      if (!previousSources.has(srcId)) return true;
    }
  }
  return false;
}

/**
 * Darf diese Verbindung gezogen werden? Reine Funktion ohne Store-Zugriff.
 *
 * Boolescher Wrapper um `evaluateConnection` für bestehende Aufrufer.
 */
export function isConnectionAllowed(input: ConnectionRulesInput): boolean {
  return evaluateConnection(input).allowed;
}
