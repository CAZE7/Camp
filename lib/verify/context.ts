/**
 * lib/verify/context.ts — Eingabe-Rahmen der Verifikations-Pipeline.
 *
 * Hier stehen die **Annahmen**, mit denen die Engine rechnet, an EINER Stelle.
 * Der Unterschied zu einem stillen Default ist die Reportpflicht: jede Annahme
 * dieses Moduls wird über `assumptionStatements` in `VerificationReport.
 * limitations` ausgewiesen. Ein Bericht, der mit 30 °C Umgebung rechnet und das
 * nicht sagt, wäre genau die stille Behauptung, die Regel M verbietet.
 *
 * Alle Werte sind überschreibbar; die Voreinstellungen entsprechen den
 * Referenzbedingungen der Tabellenwerte (`VDE_AMPACITY`, 30 °C Luft) und der
 * konservativen Leiter-Betriebstemperatur (70 °C PVC) aus `physics.ts`.
 */

import type { Node } from '../domain/graph';
import { countDistinctConduitCircuits } from '../conduitAssignments';
import { resolveDcReturnPairs, type DcReturnPairModel } from '../electricalGraph/dcReturnPairs';

import type { PlanEdge } from './graph';
import { MAX_CONDUCTOR_TEMPERATURE_C, REFERENCE_AMBIENT_C } from './physics';
import {
  resolveCableConditions,
  type CableConditionFields,
  type ResolvedCableConditions,
} from '../cableConditions';
import type { InsulationClass } from './physics';
import type { UpstreamChain } from './pathSearch';
import { isVerificationProfile } from './rules';
import type { PortGraph } from './topology';
import {
  INSTALLATION_CONTEXTS,
  type ConductionGraph,
  type InstallationContext,
  type VerificationProfile,
} from './types';

/**
 * Umgebungs- und Verlegebedingungen des Laufs.
 *
 * Bewusst NICHT `AmpacityConditions` (den Namen belegt `physics.ts` für die
 * Eingabe der einzelnen I_z-Rechnung); diese Form beschreibt die ANNAHMEN des
 * gesamten Laufs, aus denen je Kante eine physikalische Eingabe wird.
 */
export interface RunConditions {
  /** Umgebungstemperatur in °C. */
  ambientC: number;
  /** Isolierstoff der Leitung (bestimmt die Grenzleitertemperatur). */
  insulation: InsulationClass;
  /** Anzahl belasteter Stromkreise in derselben Trasse (1 = keine Häufung). */
  bundledCircuits: number;
}

/** Optionen eines Verifikationslaufs. */
export interface VerificationOptions {
  /** Regelprofil (Filter über die Herkunft der Anforderung). */
  profile: VerificationProfile;
  /** Installationskontext (Fahrzeug, Marine, stationär). */
  context: InstallationContext;
  /** Umgebungsbedingungen — gelten für alle Kanten ohne eigene Angabe. */
  ampacity: RunConditions;
  /** Häufung je Kante (`edgeId` → Anzahl Stromkreise), überschreibt `ampacity`. */
  bundlingByEdge: Readonly<Record<string, number>>;
  /** Leiter-Betriebstemperatur der ΔU-Rechnung in °C. */
  voltageDropTemperatureC: number;
  /**
   * Referenzstrom der Peukert-Rechnung (PWR-001) in A.
   * `null` = `C_20 / 20 h` (die Referenz der Peukert-Formel selbst).
   */
  energyReferenceCurrentA: number | null;
  /**
   * Tagesenergie, die der Plan zusätzlich decken muss (Wh) — z. B. aus einer
   * Bedarfsrechnung. `null` = nur die Geräte des Plans zählen.
   */
  additionalDailyEnergyWh: number | null;
}

/** Voreinstellungen: Tabellenreferenz + konservativer Betriebspunkt. */
export const DEFAULT_VERIFICATION_OPTIONS: Readonly<VerificationOptions> = Object.freeze({
  profile: 'NORM_CORE',
  context: 'VEHICLE',
  ampacity: Object.freeze({
    ambientC: REFERENCE_AMBIENT_C,
    insulation: 'PVC',
    bundledCircuits: 1,
  }),
  bundlingByEdge: Object.freeze({}),
  voltageDropTemperatureC: MAX_CONDUCTOR_TEMPERATURE_C.PVC,
  energyReferenceCurrentA: null,
  additionalDailyEnergyWh: null,
});

/**
 * Erzeugt vollständige Optionen aus Teilangaben.
 *
 * @throws RangeError bei unplausiblen Werten — die Engine rechnet nicht mit
 *   einer Umgebungstemperatur oberhalb der Grenzleitertemperatur und nicht mit
 *   einer Häufung < 1 weiter, als wäre nichts.
 */
export function verificationOptions(overrides: Partial<VerificationOptions> = {}): VerificationOptions {
  const merged: VerificationOptions = {
    ...DEFAULT_VERIFICATION_OPTIONS,
    ...overrides,
    ampacity: { ...DEFAULT_VERIFICATION_OPTIONS.ampacity, ...(overrides.ampacity ?? {}) },
    bundlingByEdge: overrides.bundlingByEdge ?? DEFAULT_VERIFICATION_OPTIONS.bundlingByEdge,
  };
  // Profil und Kontext sind geschlossene Wertemengen. Ein Tippfehler darf
  // NICHT zu »keine Regel angewandt« führen: eine leere Regelliste wäre ein
  // grünes Zertifikat ohne Prüfung — genau der stille Fallback, den Regel M
  // verbietet. Deshalb hier hart abbrechen statt weiterrechnen.
  if (!isVerificationProfile(merged.profile)) {
    throw new RangeError(
      `verificationOptions: unbekanntes Regelprofil „${String(merged.profile)}“ — zulässig: NORM_CORE, CAMP_MODEL, PRACTICE`
    );
  }
  if (!(INSTALLATION_CONTEXTS as readonly string[]).includes(merged.context)) {
    throw new RangeError(
      `verificationOptions: unbekannter Installationskontext „${String(merged.context)}“ — zulässig: ${INSTALLATION_CONTEXTS.join(', ')}`
    );
  }
  const tMax = MAX_CONDUCTOR_TEMPERATURE_C[merged.ampacity.insulation];
  if (!Number.isFinite(merged.ampacity.ambientC) || merged.ampacity.ambientC >= tMax) {
    throw new RangeError(
      `verificationOptions: Umgebungstemperatur ${merged.ampacity.ambientC} °C ist für ${merged.ampacity.insulation} (T_max ${tMax} °C) unzulässig`
    );
  }
  if (!(merged.ampacity.bundledCircuits >= 1)) {
    throw new RangeError(
      `verificationOptions: Häufung muss ≥ 1 Stromkreis sein (erhielt ${merged.ampacity.bundledCircuits})`
    );
  }
  if (!(merged.voltageDropTemperatureC > 0) || merged.voltageDropTemperatureC >= 200) {
    throw new RangeError(
      `verificationOptions: Leiter-Betriebstemperatur ${merged.voltageDropTemperatureC} °C ist unplausibel`
    );
  }
  return merged;
}

/** Kontext eines Passes: Plan, Modell und Annahmen. */
export interface PassContext {
  /** Plan-Knoten (Originalform — einige Prüfungen brauchen `node.data`). */
  nodes: readonly Node[];
  /** Plan-Kanten (Originalform). */
  edges: readonly PlanEdge[];
  /** Übersetztes Modell. */
  graph: ConductionGraph;
  /** Annahmen und Profil des Laufs. */
  options: VerificationOptions;
  /**
   * Aus Leerrohr-Zuordnungen abgeleitete Stromkreisanzahl je belasteter Kante
   * (`edgeId` → maximale Anzahl eigenständiger belasteter Stromkreise über alle
   * Leerrohre, denen die Kante zugeordnet ist; nur Einträge mit `n ≥ 2`).
   */
  conduitBundlingByEdge?: Readonly<Record<string, number>>;
  /** Vorberechneter Port-Graph des Laufs (optional, wird bei Bedarf lazy erzeugt). */
  portGraph?: PortGraph;
  /** Pro-Lauf-Cache für `upstreamChain`, geschlüsselt nach `cable.edgeId`. */
  upstreamChainCache?: Map<string, UpstreamChain>;
  /** Pro-Lauf-Cache für die DC-Rückleiter-Paarung (`resolveDcReturnPairs`). */
  dcReturnPairs?: DcReturnPairModel;
}

const EMPTY_CONDUIT_BUNDLING: Readonly<Record<string, number>> = Object.freeze({});

/**
 * Leitet je belasteter Kante die maximale Anzahl eigenständiger Stromkreise
 * aus allen Leerrohr-Knoten des Plans ab.
 *
 * - Nutzt `countDistinctConduitCircuits`, damit DC-Plus-/Minus-Paare als EIN
 *   Stromkreis zählen und reine Masse-/PE-Potentialausgleichsleiter außen vor bleiben.
 * - Schließt `NON_ELECTRICAL`- und `FLUID`-Leitungen aus.
 * - Bei Mehrfachzuordnung einer Kante in mehrere Leerrohre gilt das Maximum.
 * - Deterministische Sortierung von Leerrohren und Kanten-IDs.
 */
export function deriveConduitBundlingByEdge(
  nodes: readonly Node[],
  edges: readonly PlanEdge[],
  graph: ConductionGraph
): Readonly<Record<string, number>> {
  const conduits = nodes.filter((node) => node.type === 'conduit').sort((a, b) => a.id.localeCompare(b.id));
  if (conduits.length === 0) return EMPTY_CONDUIT_BUNDLING;

  const edgeById = new Map<string, PlanEdge>();
  for (const edge of edges) {
    edgeById.set(edge.id, edge);
  }

  const maxByEdge = new Map<string, number>();

  for (const conduit of conduits) {
    const rawAssigned = (conduit.data as { assignedEdges?: unknown } | undefined)?.assignedEdges;
    if (!Array.isArray(rawAssigned) || rawAssigned.length === 0) continue;

    const assignedSorted = [
      ...new Set(
        rawAssigned.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
      ),
    ].sort((a, b) => a.localeCompare(b));
    if (assignedSorted.length === 0) continue;

    const assignedPlanEdges: PlanEdge[] = [];
    for (const edgeId of assignedSorted) {
      const cable = graph.cableById.get(edgeId);
      if (!cable || cable.domain === 'NON_ELECTRICAL' || cable.domain === 'FLUID') {
        continue;
      }
      const planEdge = edgeById.get(edgeId);
      if (planEdge) assignedPlanEdges.push(planEdge);
    }
    if (assignedPlanEdges.length === 0) continue;

    const { circuitCount, loadedEdgeIds } = countDistinctConduitCircuits(assignedPlanEdges, nodes);
    if (circuitCount < 2) continue;

    for (const edgeId of loadedEdgeIds) {
      const prev = maxByEdge.get(edgeId) ?? 0;
      if (circuitCount > prev) {
        maxByEdge.set(edgeId, circuitCount);
      }
    }
  }

  if (maxByEdge.size === 0) return EMPTY_CONDUIT_BUNDLING;

  const sortedRecord: Record<string, number> = {};
  for (const edgeId of [...maxByEdge.keys()].sort((a, b) => a.localeCompare(b))) {
    const count = maxByEdge.get(edgeId);
    if (count !== undefined) {
      sortedRecord[edgeId] = count;
    }
  }
  return Object.freeze(sortedRecord);
}

/** Erzeugt einen `PassContext` inklusive deterministischer Leerrohr-Häufungsmap. */
export function createPassContext(
  nodes: readonly Node[],
  edges: readonly PlanEdge[],
  graph: ConductionGraph,
  options: VerificationOptions
): PassContext {
  return {
    nodes,
    edges,
    graph,
    options,
    conduitBundlingByEdge: deriveConduitBundlingByEdge(nodes, edges, graph),
  };
}

/**
 * Liefert das gemeinsame DC-Rückleiter-Paarungsmodell des aktuellen
 * `PassContext` und berechnet es bei Bedarf einmalig lazy.
 */
export function dcReturnPairsFor(context: PassContext): DcReturnPairModel {
  if (!context.dcReturnPairs) {
    context.dcReturnPairs = resolveDcReturnPairs(context.nodes, context.edges);
  }
  return context.dcReturnPairs;
}

function conduitBundlingFor(context: PassContext, edgeId: string): number | undefined {
  const map =
    context.conduitBundlingByEdge ?? deriveConduitBundlingByEdge(context.nodes, context.edges, context.graph);
  const count = map[edgeId];
  return typeof count === 'number' && Number.isFinite(count) && count >= 2 ? count : undefined;
}

/** Explizit konfigurierte Häufung einer Kante (ohne Leerrohr-Ableitung). */
export function explicitBundledCircuitsFor(context: PassContext, edgeId: string): number {
  const explicit = context.options.bundlingByEdge[edgeId];
  if (typeof explicit === 'number' && Number.isFinite(explicit) && explicit >= 1) return explicit;
  return context.options.ampacity.bundledCircuits;
}

/**
 * Effektive Häufung einer Kante: konservatives Maximum aus expliziter
 * Lauf-/Kantenangabe und abgeleiteter Leerrohr-Stromkreisanzahl.
 */
export function bundledCircuitsFor(context: PassContext, edgeId: string): number {
  const configured = explicitBundledCircuitsFor(context, edgeId);
  const conduit = conduitBundlingFor(context, edgeId);
  return conduit !== undefined ? Math.max(configured, conduit) : configured;
}

/**
 * Klartext der Annahmen für den Report (`VerificationReport.limitations`).
 * Nie leer — jeder Lauf nennt seine Rechengrundlage.
 */
export function assumptionStatements(
  options: VerificationOptions,
  conduitBundlingByEdge?: Readonly<Record<string, number>>
): string[] {
  const conduitEntries = conduitBundlingByEdge
    ? Object.entries(conduitBundlingByEdge).filter(([, count]) => Number.isFinite(count) && count > 1)
    : [];
  const hasConduitGrouping = conduitEntries.length > 0;
  const statements = [
    `Umgebungstemperatur ${options.ampacity.ambientC} °C, Isolierstoff ${options.ampacity.insulation}, Häufung ${options.ampacity.bundledCircuits} Stromkreis(e) — Vorgabe des Laufs, nicht je Kabel gemessen.`,
    `Spannungsfall mit Leiter-Betriebstemperatur ${options.voltageDropTemperatureC} °C (einheitlich für Dimensionierung, Live-Anzeige und Prüfung; 20 °C nur für Kurzschluss- und Nachschlageformeln).`,
    'Leitungen mit eigener Verlegebedingung (Kabel-Inspektor) werden gegen ihre eigene I_z geprüft; Datenblatt-I_z übersteuert die Tabellenrechnung. Preset-Temperaturen und f₃ = 1,0 sind Annahmen, keine Messwerte oder Normzitate (docs/KABEL-VERLEGEBEDINGUNGEN.md).',
  ];
  if (
    options.ampacity.bundledCircuits > 1 ||
    Object.keys(options.bundlingByEdge).length > 0 ||
    hasConduitGrouping
  ) {
    statements.push(
      'Häufungsfaktoren setzen gleichartige, gleichzeitig belastete Stromkreise in einer gemeinsamen Trasse voraus (VDE_GROUP_FACTORS-Transkription).'
    );
  }
  if (hasConduitGrouping) {
    const maxConduitN = Math.max(...conduitEntries.map(([, count]) => count));
    statements.push(
      `Leerrohr-Häufung automatisch aus den Leerrohr-Zuordnungen abgeleitet (${conduitEntries.length} Leitung(en), bis zu n = ${maxConduitN} Stromkreise; konservatives Maximum mit Lauf- und Kabelangaben, sofern kein Datenblatt-I_z vorliegt).`
    );
  }
  if (options.additionalDailyEnergyWh !== null) {
    statements.push(
      `Zusätzlicher Tagesbedarf ${options.additionalDailyEnergyWh} Wh wurde der Energiebilanz hinzugerechnet (Angabe des Aufrufers).`
    );
  }
  return statements;
}

// ============================================================================
// P0-3 — Verlegebedingungen je Leitung (statt nur globaler Laufannahmen)
// ============================================================================

export type CableConditionResolution =
  | { kind: 'none' }
  | { kind: 'resolved'; conditions: ResolvedCableConditions }
  | { kind: 'invalid'; message: string };

/**
 * Liest ausschließlich die explizit auf der Kante hinterlegten Verlegebedingungen
 * (ohne automatische Leerrohr-Häufung). Gedacht für Quervergleiche wie AMP-006.
 */
export function explicitCableConditionsFor(context: PassContext, edgeId: string): CableConditionResolution {
  const data = context.edges.find((edge) => edge.id === edgeId)?.data as CableConditionFields | undefined;
  if (!data) return { kind: 'none' };
  const explicit =
    data.installationCondition !== undefined ||
    data.ambientC !== undefined ||
    data.bundledCircuits !== undefined ||
    data.cableInsulation !== undefined ||
    data.manufacturerIzA !== undefined;
  if (!explicit) return { kind: 'none' };
  try {
    const conditions = resolveCableConditions(data);
    // Auch eine AUSDRÜCKLICH gewählte „Referenz" ist eine eigene Bedingung:
    // sie soll die Laufannahme überschreiben, nicht still wieder auf sie
    // zurückfallen. Nur Kanten ohne jedes Feld nutzen `options.ampacity`.
    return { kind: 'resolved', conditions };
  } catch (error) {
    return { kind: 'invalid', message: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Liest die effektiven Verlegebedingungen EINER Kante. Ohne explizite Angabe gelten
 * unverändert die Laufannahmen (`options.ampacity`) — gespeicherte Pläne
 * behalten damit ihr bisheriges Prüfergebnis.
 *
 * Liegt die Kante in einem Leerrohr mit ≥ 2 eigenständigen Stromkreisen und trägt
 * kein Hersteller-Datenblatt-I_z (`manufacturerIzA`), wird die Häufung konservativ
 * auf das Maximum aus Kanten-, Lauf- und Leerrohr-Häufung angehoben. Überschreitet
 * das Ergebnis `VDE_GROUP_FACTORS_MAX_N` (9), wird `kind === 'invalid'` geliefert
 * (Regel M — kein stiller Deckel).
 */
export function cableConditionsFor(context: PassContext, edgeId: string): CableConditionResolution {
  const base = explicitCableConditionsFor(context, edgeId);
  if (base.kind !== 'resolved') return base;
  if (base.conditions.manufacturerIzA !== undefined) return base;

  const conduitN = conduitBundlingFor(context, edgeId);
  if (conduitN === undefined) return base;

  const effectiveBundled = Math.max(base.conditions.bundledCircuits, bundledCircuitsFor(context, edgeId));
  if (effectiveBundled <= base.conditions.bundledCircuits) return base;

  try {
    const merged = resolveCableConditions({
      installationCondition: 'custom',
      ambientC: base.conditions.ambientC,
      bundledCircuits: effectiveBundled,
      cableInsulation: base.conditions.insulationId,
    });
    return { kind: 'resolved', conditions: merged };
  } catch (error) {
    return { kind: 'invalid', message: error instanceof Error ? error.message : String(error) };
  }
}
