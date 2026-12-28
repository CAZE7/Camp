/**
 * Laufende Anlagenkennungen nach IEC-81346-Kennbuchstaben (G1, G2, W1, W2, W3, …) ohne React.
 *
 * Vorlagen und die SEO-Seite importieren dieses Modul aus Server-Komponenten.
 * Der Canvas-Kontext lebt getrennt in `designators.ts`.
 */

/** Bauteiltyp → kollisionsfreies Basis-Kürzel (Spiegel der `dinCode`s in `NodeSymbol`). */
export const NODE_TYPE_DESIGNATOR_BASE: Readonly<Record<string, string>> = {
  battery: 'G1',
  charger: 'G2',
  solar: 'G3',
  mpptController: 'G4',
  dcdcCharger: 'G5',
  acBatteryCharger: 'G6',
  powerstation: 'G7',
  consumer: 'E1',
  consumer230v: 'E2',
  fuse: 'F1',
  mainSwitch: 'Q1',
  ground: 'GND',
  inverter: 'T1',
  shorePower: 'X1',
  transferSwitch: 'K1',
  electroblock: 'A1',
  shunt: 'R1',
  busbar: 'W1',
  fusedBusbar: 'W2',
  conduit: 'W3',
};

/** Extrahiert den IEC-81346-Kennbuchstaben bzw. das Klassen-Präfix (z. B. `G1` → `G`, `W2` → `W`, `GND` → `GND`). */
export function designatorClassOf(base: string): string {
  const prefix = base.replace(/\d+$/, '');
  return prefix === '' ? base : prefix;
}

/** 1-basierte sequenzielle Nummerierung je Klasse ohne Punkt-Suffix (`G1`, `G2`, `W1`, `W2`, `GND`, `GND2`). */
export function designatorForIndex(base: string, index: number): string {
  const classPrefix = designatorClassOf(base);
  const number = Math.max(0, Math.floor(index)) + 1;
  if (classPrefix === 'GND') {
    return number === 1 ? 'GND' : `GND${number}`;
  }
  return `${classPrefix}${number}`;
}

function asNodeData(data: unknown): Record<string, unknown> {
  return data && typeof data === 'object' ? { ...(data as Record<string, unknown>) } : {};
}

/**
 * Knoten-ID → Bezeichnung, in Plan-Reihenfolge je IEC-81346-Klasse durchnummeriert.
 * Unbekannte Typen (Wasser, Dach, Altpläne) bekommen keinen Eintrag —
 * ihre Karten zeigen weiter das Basis-Kürzel ihrer Art.
 */
export function designatorMapFor(
  nodes: readonly { id: string; type?: string | null }[]
): Map<string, string> {
  const counters = new Map<string, number>();
  const map = new Map<string, string>();
  for (const node of nodes) {
    const base = node.type ? NODE_TYPE_DESIGNATOR_BASE[node.type] : undefined;
    if (!base) continue;
    const classPrefix = designatorClassOf(base);
    const index = counters.get(classPrefix) ?? 0;
    counters.set(classPrefix, index + 1);
    map.set(node.id, designatorForIndex(classPrefix, index));
  }
  return map;
}

/**
 * Schreibt die laufende Bezeichnung nach `data.designator`.
 *
 * Der Canvas-Kontext allein reicht nicht: Vorlagen, der Erststart-Plan und
 * migrierte Speicherstände zeigten weiter das statische Art-Kürzel, sobald
 * die Karte den Kontext nicht sah oder das Suffix abgeschnitten wurde.
 * Eine schon passende Bezeichnung bleibt die gleiche Referenz.
 */
export function nodesWithUniqueDesignators<T extends { id: string; type?: string | null; data?: unknown }>(
  nodes: readonly T[]
): T[] {
  const computed = designatorMapFor(nodes);
  return nodes.map((node) => {
    const next = computed.get(node.id);
    if (!next) return node;
    const data = asNodeData(node.data);
    if (data.designator === next) return node;
    return { ...node, data: { ...data, designator: next } };
  });
}

/** Kontext gewinnt, sonst die gespeicherte Bezeichnung (Vorlage, Import, Altplan). */
export function resolvedDesignator(
  map: ReadonlyMap<string, string>,
  id: string,
  data: { designator?: unknown } | null | undefined
): string | undefined {
  const fromPlan = map.get(id);
  if (fromPlan) return fromPlan;
  return typeof data?.designator === 'string' && data.designator.trim() !== '' ? data.designator : undefined;
}
