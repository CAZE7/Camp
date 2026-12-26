/**
 * lib/sizingHandoffPlanner.ts — Schaltplan-spezifische Handoff-Helfer
 * (Kantenfilterung fuer DC-Kabeluebernahme).
 *
 * Bewusst getrennt von `lib/sizingHandoff.ts`, damit leichtgewichtige
 * Rechner-Seiten wie `/elektrik-planung/` keinen Kanten-/Handle-Domänen-Code
 * in ihr Initial-JS-Budget laden.
 */

import type { Edge, Node } from './domain/graph';
import { edgeDomainOf } from './domain/handleDomains';
import type { SizingHandoffState } from './sizingHandoff';

export interface EffectiveCableCrossSectionHandoff {
  source: 'cable' | 'voltageDrop';
  crossSectionMm2: number;
  currentA: number;
  lengthM: number;
  fuseA: number | null;
}

/**
 * Effektive Querschnittsempfehlung aus Kabelquerschnitt- oder
 * Spannungsfall-Rechner. Bei beiden Eintraegen gewinnt die neuere Berechnung.
 */
export function effectiveCableCrossSectionHandoff(
  handoff: SizingHandoffState | undefined
): EffectiveCableCrossSectionHandoff | null {
  const cable = handoff?.cable;
  const drop = handoff?.voltageDrop;
  const cableEntry = cable
    ? {
        source: 'cable' as const,
        crossSectionMm2: cable.crossSectionMm2,
        currentA: cable.currentA,
        lengthM: cable.lengthM,
        fuseA: cable.fuseA,
      }
    : null;
  const dropEntry = drop
    ? {
        source: 'voltageDrop' as const,
        crossSectionMm2: drop.recommendedCrossSectionMm2 ?? drop.crossSectionMm2,
        currentA: drop.currentA,
        lengthM: drop.lengthM,
        fuseA: null,
      }
    : null;

  if (cableEntry && dropEntry) {
    return cable!.updatedAt >= drop!.updatedAt ? cableEntry : dropEntry;
  }
  return cableEntry ?? dropEntry;
}

export interface EligibleDcCableEdgeOption {
  id: string;
  label: string;
  currentCrossSectionMm2: number | null;
  selected: boolean;
}

function nodeEndpointLabel(node: Node | undefined, fallbackId: string): string {
  const designator = typeof node?.data?.designator === 'string' ? node.data.designator.trim() : '';
  if (designator.length > 0) return designator;
  const label = typeof node?.data?.label === 'string' ? node.data.label.trim() : '';
  if (label.length > 0) return label;
  return fallbackId;
}

/**
 * Filtert alle DC-Kabelkanten (`DC_12V`) im Schaltplan als waehlbare Ziele
 * fuer die Uebernahme eines Kabelquerschnitts aus den Einzelrechnern.
 */
export function listEligibleDcCableEdges(
  edges: readonly Edge[],
  nodes: readonly Node[]
): EligibleDcCableEdgeOption[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const options: EligibleDcCableEdgeOption[] = [];

  for (const edge of edges) {
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    const data = (edge.data ?? {}) as Record<string, unknown>;
    const explicitDomain = data.edgeDomain;
    const domain: 'DC_12V' | 'AC_230V' | 'Solar' =
      explicitDomain === 'DC_12V' || explicitDomain === 'AC_230V' || explicitDomain === 'Solar'
        ? explicitDomain
        : edgeDomainOf(sourceNode?.type, targetNode?.type, edge.sourceHandle, edge.targetHandle);
    if (domain !== 'DC_12V') continue;

    const sourceLabel = nodeEndpointLabel(sourceNode, edge.source);
    const targetLabel = nodeEndpointLabel(targetNode, edge.target);
    const rawCrossSection = data.crossSection;
    const currentCrossSectionMm2 =
      typeof rawCrossSection === 'number' && Number.isFinite(rawCrossSection) && rawCrossSection > 0
        ? rawCrossSection
        : null;
    const suffix =
      currentCrossSectionMm2 !== null ? ` (${String(currentCrossSectionMm2).replace('.', ',')} mm²)` : '';

    options.push({
      id: edge.id,
      label: `${sourceLabel} → ${targetLabel}${suffix}`,
      currentCrossSectionMm2,
      selected: Boolean(edge.selected),
    });
  }

  return options;
}
