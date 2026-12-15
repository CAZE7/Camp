import solarReferencePlan from '@/knownPlans/solar.json';

/**
 * Read-only presentation data from the frozen solar reference plan.
 * No Store, Router, Validator, or electrical rule is called here. Values are
 * copied to plain display strings at build/runtime for the isolated study UI.
 */
const sourceNodes = solarReferencePlan.autoWire.nodes;
const sourceEdges = solarReferencePlan.autoWire.edges;

function displayValues(nodeId: string): string[] {
  const node = sourceNodes.find((entry) => entry.id === nodeId);
  if (!node) return [];

  const data = node.data;
  const values: string[] = [];
  if ('capacity' in data && typeof data.capacity === 'number') values.push(`${data.capacity} Ah`);
  if ('chemistry' in data && typeof data.chemistry === 'string') values.push(data.chemistry);
  if ('watts' in data && typeof data.watts === 'number') values.push(`${data.watts} W`);
  if ('amps' in data && typeof data.amps === 'number') values.push(`${data.amps} A`);
  if ('rating' in data && typeof data.rating === 'number') values.push(`${data.rating} A`);
  if ('role' in data && typeof data.role === 'string')
    values.push(data.role === 'positive' ? 'Plus' : 'Minus');
  return values;
}

const DISPLAY_LAYOUT: Record<string, { left: number; top: number }> = {
  'solar-1': { left: 40, top: 70 },
  'mppt-1': { left: 260, top: 70 },
  'auto:0:plus-schiene': { left: 500, top: 70 },
  'battery-1': { left: 260, top: 245 },
  'auto:2:12v-sicherungskasten': { left: 500, top: 245 },
  'cons-fridge': { left: 720, top: 245 },
  'auto:3:smart-shunt': { left: 40, top: 420 },
  'auto:1:minus-schiene': { left: 500, top: 420 },
};

export const REFERENCE_NODES = sourceNodes.map((node) => ({
  id: node.id,
  label: node.data.label,
  kind: node.type,
  values: displayValues(node.id),
  position: DISPLAY_LAYOUT[node.id] ?? { left: 40, top: 70 },
}));

export type ReferenceNode = (typeof REFERENCE_NODES)[number];

export const REFERENCE_EDGES = sourceEdges.map((edge) => {
  const source = sourceNodes.find((node) => node.id === edge.source);
  const target = sourceNodes.find((node) => node.id === edge.target);
  const crossSection = 'crossSection' in edge.data ? edge.data.crossSection : undefined;
  const length = 'length' in edge.data ? edge.data.length : undefined;
  const assumedLength = 'lengthIsAssumption' in edge.data && edge.data.lengthIsAssumption === true;

  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceLabel: source?.data.label ?? edge.source,
    targetLabel: target?.data.label ?? edge.target,
    crossSection,
    length,
    assumedLength,
    domain: 'edgeDomain' in edge.data ? edge.data.edgeDomain : 'DC_12V',
  };
});

export type ReferenceEdge = (typeof REFERENCE_EDGES)[number];

export const REFERENCE_PLAN_SUMMARY = {
  title: 'Camper-Solaranlage',
  source: 'knownPlans/solar.json',
  nodes: REFERENCE_NODES.length,
  edges: REFERENCE_EDGES.length,
  systemVoltage: solarReferencePlan.electrical.systemVoltage,
  assumedLengthCount: REFERENCE_EDGES.filter((edge) => edge.assumedLength).length,
};

export const REFERENCE_WIRE_PATHS: ReadonlyArray<{
  edgeId: string;
  path: string;
  kind: 'plus' | 'return';
}> = [
  { edgeId: 'e-auto-8', path: 'M 220 96 H 260', kind: 'plus' },
  { edgeId: 'e-auto-9', path: 'M 220 132 H 244 V 146 H 260', kind: 'return' },
  { edgeId: 'e-auto-10', path: 'M 440 96 H 500', kind: 'plus' },
  { edgeId: 'e-auto-11', path: 'M 440 132 H 472 V 465 H 500', kind: 'return' },
  { edgeId: 'e-auto-1', path: 'M 440 285 H 470 V 118 H 500', kind: 'plus' },
  { edgeId: 'e-auto-2', path: 'M 260 320 H 230 V 465 H 220', kind: 'return' },
  { edgeId: 'e-auto-3', path: 'M 220 465 H 500', kind: 'return' },
  { edgeId: 'e-auto-4', path: 'M 590 160 V 245', kind: 'plus' },
  { edgeId: 'e-auto-5', path: 'M 590 420 V 335', kind: 'return' },
  { edgeId: 'e-auto-6', path: 'M 680 285 H 720', kind: 'plus' },
  { edgeId: 'e-auto-7', path: 'M 680 330 H 700 V 510 H 720 V 350', kind: 'return' },
];
