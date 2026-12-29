/**
 * lib/edgeSchema.ts — deklaratives Runtime-Schema für `edge.data` (AUDIT DOM-004, K3, N9).
 *
 * Symmetrisch zu `lib/nodeSchema.ts`: Bekannte Felder mit falschem Laufzeit-Typ
 * oder außerhalb `[min, max]` werden ENTFERNT statt still geheilt; unbekannte
 * Felder bleiben erhalten (Forward-Kompatibilität).
 */

export type EdgeDataFieldType = 'number' | 'string' | 'boolean' | 'object' | 'array';

export interface EdgeDataFieldSpec {
  type: EdgeDataFieldType;
  /** Erlaubte Werte (nur für 'string'). */
  enumValues?: readonly string[];
  /** Untere Schranke inklusive (nur für 'number'). */
  min?: number;
  /** Obere Schranke inklusive (nur für 'number'). */
  max?: number;
  /** false = 0 ist unzulässig (z. B. Kabelquerschnitt > 0 mm²). */
  allowZero?: boolean;
}

/** Bekannte Felder einer elektrischen Kante (`CableEdgeData`). */
export const EDGE_DATA_SCHEMA: Record<string, EdgeDataFieldSpec> = {
  length: { type: 'number', min: 0, max: 1_000 },
  crossSection: { type: 'number', min: 0, max: 500, allowZero: false },
  fuseSize: { type: 'number', min: 0, max: 10_000 },
  edgeDomain: { type: 'string', enumValues: ['DC_12V', 'AC_230V', 'Solar'] },
  dropWarning: { type: 'boolean' },
  fuseWarning: { type: 'boolean' },
  fuseOffset: { type: 'number', min: 0, max: 100 },
  fuseType: { type: 'string' },
  i2A: { type: 'number', min: 0, max: 100_000, allowZero: false },
  acProtection: { type: 'object' },
  fuseBreakingCapacity: { type: 'number', min: 0, max: 1_000_000 },
  fuseMaxVoltageV: { type: 'number', min: 0, max: 1_500, allowZero: false },
  autoWired: { type: 'boolean' },
  intent: { type: 'string', enumValues: ['locked', 'user', 'required', 'auto', 'suggested'] },
  locked: { type: 'boolean' },
  // Die Punktstruktur wird im Router geprüft, nicht hier still „repariert".
  lockedWaypoints: { type: 'array' },
  lengthIsAssumption: { type: 'boolean' },
  // P0-3: auswählbare Verlegebedingungen (lib/cableConditions.ts).
  installationCondition: {
    type: 'string',
    enumValues: [
      'reference',
      'interior-single',
      'interior-bundle',
      'cavity',
      'engine-bay',
      'roof-solar',
      'custom',
      'datasheet',
    ],
  },
  ambientC: { type: 'number', min: -40, max: 120 },
  bundledCircuits: { type: 'number', min: 1, max: 9 },
  cableInsulation: { type: 'string', enumValues: ['FLRY-B', 'FLR2X-B'] },
  manufacturerIzA: { type: 'number', min: 0, max: 100_000, allowZero: false },
};

function fieldIsValid(value: unknown, spec: EdgeDataFieldSpec): boolean {
  switch (spec.type) {
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return false;
      if (spec.allowZero === false && value === 0) return false;
      if (spec.min !== undefined && value < spec.min) return false;
      if (spec.max !== undefined && value > spec.max) return false;
      return true;
    }
    case 'string':
      if (typeof value !== 'string') return false;
      if (spec.enumValues && !spec.enumValues.includes(value)) return false;
      return true;
    case 'boolean':
      return typeof value === 'boolean';
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'array':
      return Array.isArray(value);
    default:
      return false;
  }
}

export interface EdgeNumericFieldBounds {
  readonly min: number | undefined;
  readonly max: number | undefined;
  readonly allowZero: boolean;
}

export function getEdgeNumericFieldBounds(field: string): EdgeNumericFieldBounds | null {
  const fieldSpec = EDGE_DATA_SCHEMA[field];
  if (!fieldSpec || fieldSpec.type !== 'number') return null;
  return {
    min: fieldSpec.min,
    max: fieldSpec.max,
    allowZero: fieldSpec.allowZero !== false,
  };
}

export function isEdgeDataFieldValid(field: string, value: unknown): boolean {
  if (value === undefined) return true;
  const fieldSpec = EDGE_DATA_SCHEMA[field];
  if (!fieldSpec) return true;
  return fieldIsValid(value, fieldSpec);
}

/**
 * Prüft/entfernt bekannte Felder mit falschem Typ oder außerhalb `[min, max]` aus `edge.data`.
 * Rückgabe: bereinigte Datenkopie + Namen der entfernten Felder (für Logs/Tests).
 * Unbekannte Felder bleiben unangetastet.
 */
export function sanitizeEdgeDataBySchema(data: Record<string, unknown>): {
  data: Record<string, unknown>;
  removedFields: string[];
} {
  const removedFields: string[] = [];
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    const spec = EDGE_DATA_SCHEMA[key];
    if (spec && value !== undefined && !fieldIsValid(value, spec)) {
      removedFields.push(key);
      continue;
    }
    out[key] = value;
  }
  return { data: out, removedFields };
}
