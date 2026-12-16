import solarReferencePlan from '@/knownPlans/solar.json';

/**
 * DS 2.0 · Lese-Projektion des eingefrorenen Referenzplans (`knownPlans/solar.json`).
 *
 * Absichtlich KEIN Produkt-Import: kein Store, kein Router, kein Validator,
 * keine elektrische Rechnung. Die Datei kopiert Anzeigewerte in flache
 * Strings und ordnet sie für die gestalterische Beurteilung auf einem
 * 24-px-Raster an. Die Trassen sind für die Ansicht gesetzt und werden in der
 * Oberfläche als Studienanordnung gekennzeichnet — sie sind keine Ausgabe des
 * produktiven Routing-Engines.
 */

type SourceNode = (typeof solarReferencePlan.autoWire.nodes)[number];

const NODE_W = 176;
const NODE_H = 84;

/** Rasterankere der Studienanordnung (Spalten × Zeilen, Vielfache von 8). */
const SHEET_LAYOUT: Record<string, { x: number; y: number; kindCode: string; group: string }> = {
  'solar-1': { x: 48, y: 72, kindCode: 'PV', group: 'Quelle' },
  'mppt-1': { x: 296, y: 72, kindCode: 'MPPT', group: 'Ladung' },
  'auto:0:plus-schiene': { x: 568, y: 72, kindCode: 'BUS+', group: 'Verteilung' },
  'auto:2:12v-sicherungskasten': { x: 840, y: 72, kindCode: 'FUSE', group: 'Verteilung' },
  'auto:3:smart-shunt': { x: 48, y: 264, kindCode: 'SHNT', group: 'Messung' },
  'battery-1': { x: 296, y: 264, kindCode: 'BAT', group: 'Speicher' },
  'auto:1:minus-schiene': { x: 568, y: 264, kindCode: 'BUS−', group: 'Verteilung' },
  'cons-fridge': { x: 840, y: 264, kindCode: 'LOAD', group: 'Verbraucher' },
};

function valueLines(node: SourceNode): string[] {
  const data = node.data;
  const out: string[] = [];
  if ('watts' in data && typeof data.watts === 'number') out.push(`${data.watts} W`);
  if ('amps' in data && typeof data.amps === 'number') out.push(`${data.amps} A`);
  if ('rating' in data && typeof data.rating === 'number') out.push(`${data.rating} A`);
  if ('capacity' in data && typeof data.capacity === 'number') out.push(`${data.capacity} Ah`);
  if ('chemistry' in data && typeof data.chemistry === 'string') out.push(data.chemistry);
  if ('role' in data && data.role === 'positive') out.push('Plus-Sammelschiene');
  if ('role' in data && data.role === 'negative') out.push('Rückleiter-Schiene');
  return out;
}

export type PlanNode = {
  id: string;
  label: string;
  type: string;
  code: string;
  group: string;
  values: string[];
  x: number;
  y: number;
  w: number;
  h: number;
  /** Studiensicht: Bauteil mit angelegter Auswahl (reiner UI-Zustand). */
  selected?: boolean;
};

export const PLAN_NODES: PlanNode[] = solarReferencePlan.autoWire.nodes.flatMap((node) => {
  const layout = SHEET_LAYOUT[node.id];
  if (!layout) return [];
  return [
    {
      id: node.id,
      label: node.data.label,
      type: node.type,
      code: layout.kindCode,
      group: layout.group,
      values: valueLines(node),
      x: layout.x,
      y: layout.y,
      w: NODE_W,
      h: NODE_H,
    },
  ];
});

export type PlanEdge = {
  id: string;
  from: string;
  to: string;
  fromLabel: string;
  toLabel: string;
  path: string;
  /* Etikettenmittelpunkt auf der Trasse (Studienanordnung). */
  label: { x: number; y: number };
  text: string;
  wire: 'plus' | 'minus' | 'solar' | 'ac';
  /** Länge ist im Referenzplan als Annahme markiert. */
  assumed: boolean;
  crossSection?: number;
  fuse?: number;
};

const labelOf = (id: string) => PLAN_NODES.find((node) => node.id === id)?.label ?? id;

/**
 * Trassen von Hand gesetzt, ausschließlich in den freien Bändern des Blatts:
 * orthogonal, 90°, eine einzige Querung mit 6-px-Brücke (Batterie-Plus über der
 * Rückleiter-Trasse). Plus verlässt ein Bauteil rechts, der Rückleiter kehrt auf
 * der unteren Spur zurück — dasselbe Prinzip wie im Produkt, hier als Anordnung
 * dieser Studie. Etikettenmittelpunkte liegen auf dem freien Lauf, nie auf einem
 * Bauteil.
 */
const EDGE_DRAW: Record<string, Omit<PlanEdge, 'id' | 'from' | 'to' | 'fromLabel' | 'toLabel'>> = {
  // Quelle → Laderegler: zwei Leitungen durch die 72-px-Gasse zwischen Spalte 1 und 2
  'e-auto-8': {
    path: 'M 224 100 H 296',
    label: { x: 260, y: 100 },
    text: '10 mm²',
    wire: 'solar',
    assumed: true,
    crossSection: 10,
    fuse: 25,
  },
  'e-auto-9': {
    path: 'M 224 124 H 296',
    label: { x: 260, y: 124 },
    text: '10 mm²',
    wire: 'minus',
    assumed: true,
    crossSection: 10,
  },
  // Laderegler → Plusschiene
  'e-auto-10': {
    path: 'M 472 100 H 568',
    label: { x: 520, y: 100 },
    text: '6 mm²',
    wire: 'plus',
    assumed: true,
    crossSection: 6,
    fuse: 20,
  },
  // Laderegler → Rückschiene: Längsschnitt durch das freie Band, Etikett über der Brücke
  'e-auto-11': {
    path: 'M 472 124 H 504 V 316 H 568',
    label: { x: 504, y: 240 },
    text: '6 mm² · Rückleiter',
    wire: 'minus',
    assumed: true,
    crossSection: 6,
  },
  // Batterie Plus → Plusschiene: gebrückte Querung der Rückleiter-Trasse
  'e-auto-1': {
    path: 'M 472 292 H 498 A 6 6 0 0 1 510 292 H 536 V 206 H 656 V 148',
    label: { x: 612, y: 188 },
    text: '4 mm² · 0,2 m',
    wire: 'plus',
    assumed: true,
    crossSection: 4,
    fuse: 20,
  },
  // Batterie ↔ Shunt: Messleitung an der Batterie
  'e-auto-2': {
    path: 'M 224 292 H 296',
    label: { x: 260, y: 292 },
    text: '4 mm²',
    wire: 'plus',
    assumed: true,
    crossSection: 4,
  },
  'e-auto-3': {
    path: 'M 136 340 V 404 H 656 V 340',
    label: { x: 396, y: 404 },
    text: '4 mm² · 0,5 m · Messleitung',
    wire: 'minus',
    assumed: true,
    crossSection: 4,
  },
  // Verteilung: Schiene → Sicherungskasten
  'e-auto-4': {
    path: 'M 744 100 H 840',
    label: { x: 792, y: 100 },
    text: '1,5 mm²',
    wire: 'plus',
    assumed: true,
    crossSection: 1.5,
    fuse: 5,
  },
  'e-auto-5': {
    path: 'M 840 124 H 780 V 316 H 744',
    label: { x: 780, y: 220 },
    text: '1,5 mm² · Rückleiter',
    wire: 'minus',
    assumed: true,
    crossSection: 1.5,
  },
  // Verbraucher: rechts um das Blatt herum, damit keine Trasse ein Bauteil schneidet
  'e-auto-6': {
    path: 'M 1016 100 H 1064 V 292 H 1016',
    label: { x: 1010, y: 206 },
    text: '2,5 mm² · 3 m · 5 A',
    wire: 'plus',
    assumed: true,
    crossSection: 2.5,
    fuse: 5,
  },
  'e-auto-7': {
    path: 'M 744 316 H 840',
    label: { x: 792, y: 316 },
    text: '2,5 mm²',
    wire: 'minus',
    assumed: true,
    crossSection: 2.5,
  },
};

export const PLAN_EDGES: PlanEdge[] = solarReferencePlan.autoWire.edges.flatMap((edge) => {
  const draw = EDGE_DRAW[edge.id];
  if (!draw) return [];
  const data = edge.data as Record<string, unknown>;
  return [
    {
      id: edge.id,
      from: edge.source,
      to: edge.target,
      fromLabel: labelOf(edge.source),
      toLabel: labelOf(edge.target),
      ...draw,
      crossSection: typeof data.crossSection === 'number' ? data.crossSection : draw.crossSection,
      assumed: data.lengthIsAssumption === true,
    },
  ];
});

export const PLAN_SUMMARY = {
  title: 'Camper-Solaranlage',
  source: 'knownPlans/solar.json',
  nodes: PLAN_NODES.length,
  edges: PLAN_EDGES.length,
  systemVoltage: solarReferencePlan.electrical.systemVoltage,
  assumedLengths: PLAN_EDGES.filter((edge) => edge.assumed).length,
  sheet: { width: 1092, height: 468 },
};

/** Katalogstruktur der Bauteilbibliothek — Reihenfolge wie im Produktkatalog. */
export const CATALOG_GROUPS: ReadonlyArray<{
  name: string;
  items: ReadonlyArray<{ id: string; name: string; meta: string; code: string; key: string }>;
}> = [
  {
    name: 'Strom speichern',
    items: [
      {
        id: 'battery',
        name: 'Batterie',
        meta: 'Speichert Energie für alle Verbraucher',
        code: 'BAT',
        key: 'B',
      },
    ],
  },
  {
    name: 'Strom verteilen',
    items: [
      {
        id: 'busbar-plus',
        name: 'Plus-Schiene',
        meta: 'Sammelt alle Plus-Leitungen',
        code: 'BUS+',
        key: 'P',
      },
      { id: 'busbar-minus', name: 'Minus-Schiene', meta: 'Rückleiter-Sammelschiene', code: 'BUS−', key: 'M' },
    ],
  },
  {
    name: 'Strom laden',
    items: [
      { id: 'solar', name: 'Solarpanel', meta: 'Quelle über den Laderegler', code: 'PV', key: 'S' },
      { id: 'mppt', name: 'MPPT Solarregler', meta: 'Lädt mit MPP-Tracking', code: 'MPPT', key: 'R' },
      { id: 'charger', name: 'Ladegerät', meta: 'Landstrom auf 12 V', code: 'CHG', key: 'L' },
      { id: 'booster', name: 'Ladebooster', meta: 'Lädt über die Lichtmaschine', code: 'BSTR', key: 'O' },
    ],
  },
  {
    name: '230 Volt',
    items: [
      { id: 'inverter', name: 'Wechselrichter', meta: '12 V auf 230 V', code: 'INV', key: 'W' },
      { id: 'rcd', name: 'Fehlerstromschutz', meta: 'RCD 30 mA', code: 'RCD', key: 'F' },
    ],
  },
  {
    name: 'Schutz und Einbau',
    items: [
      { id: 'fuse', name: 'Sicherung', meta: 'Leitungsschutz', code: 'FUSE', key: 'U' },
      { id: 'shunt', name: 'Smart Shunt', meta: 'Strom- und Ladezustand', code: 'SHNT', key: 'H' },
    ],
  },
  {
    name: 'Geräte-Vorlagen',
    items: [
      {
        id: 'fridge',
        name: 'Kompressorkühlschrank',
        meta: 'Verbraucher mit Anlaufstrom',
        code: 'LOAD',
        key: 'K',
      },
      { id: 'light', name: 'LED-Beleuchtung', meta: 'Dauerlast', code: 'LOAD', key: 'E' },
      { id: 'pump', name: 'Wasserpumpe', meta: 'Schaltlast', code: 'LOAD', key: 'W' },
    ],
  },
];
