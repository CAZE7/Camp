import type { Node } from './graph';

/**
 * Prüft, ob ein Knoten eine Standheizung / einen Heizverbraucher darstellt.
 * Gemeinsamer, leichtgewichtiger Domänen-Helfer ohne schwere Abhängigkeiten
 * (verhindert Bundle-Wachstum auf Rechner-/Tool-Routen).
 */
export function isHeaterConsumer(node: Pick<Node, 'type' | 'data'>): boolean {
  if (node.type === 'heater') return true;
  if (node.type !== 'consumer') return false;
  const rawLabel = (node.data as Record<string, unknown> | undefined)?.label;
  const label = typeof rawLabel === 'string' ? rawLabel.toLowerCase() : '';
  return label.includes('heiz') || label.includes('heater') || label.includes('autoterm');
}
