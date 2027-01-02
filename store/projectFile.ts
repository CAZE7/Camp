/**
 * Projektdatei (.json) — Export und strikter Import eines Plans.
 *
 * Zweck: Ein Plan soll außerhalb des Browser-Speichers gesichert, weitergegeben
 * und später wieder bearbeitet werden können. Die Datei ist die Wahrheit für
 * den fachlichen Planinhalt; Messwerte der Darstellung (`measured`, `width`,
 * `height`) gehören NICHT hinein (siehe `stripNodeMeasurement`).
 *
 * Vertrag (Format `camp-elektroplaner-projekt`, Version 1)
 * ---------------------------------------------------------
 *   {
 *     "format": "camp-elektroplaner-projekt",
 *     "formatVersion": 1,
 *     "savedAt": "<ISO-Zeitstempel>",
 *     "plan": {
 *       "viewMode": "electric" | "water",
 *       "season": "summer" | "winter",
 *       "nodes": [...], "edges": [...],
 *       "waterNodes": [...], "waterEdges": [...]
 *     }
 *   }
 *
 * Import-Regeln (kein stiller Fallback)
 * -------------------------------------
 *  - Ungültiges JSON, falsches `format`, fehlende/ungültige `formatVersion`,
 *    eine NEUERE `formatVersion` als diese App kennt, zu große Datei,
 *    fehlerhafte Elemente oder Verweise auf fehlende Knoten ⇒ Import wird
 *    VOLLSTÄNDIG abgelehnt (`ok: false`, mit Fehlerliste). Der Aufrufer darf
 *    dann den aktuellen Plan nicht anfassen.
 *  - Bekannte Datenfelder mit falschem Typ werden wie beim lokalen Laden
 *    entfernt, aber ausdrücklich als Warnung gemeldet (`warnings`).
 *  - Ältere Versionen laufen durch `MIGRATIONS`, bevor sie geprüft werden.
 *    Für Version 1 gibt es noch keine Vorgängerversion, daher ist die Tabelle
 *    leer. Jede künftige Schemaänderung ergänzt hier einen Schritt `n → n+1`.
 */
import type { Edge, Node } from '@xyflow/react';
import { sanitizeCustomPresetList, type CustomHardwarePreset } from '../lib/domain/customPresets';
import { normalizeElectroblockNodeData } from '../lib/domain/electroblock';
import { sanitizeEdgeDataBySchema } from '../lib/edgeSchema';
import { isKnownNodeType, sanitizeNodeDataBySchema } from '../lib/nodeSchema';
import {
  DEFAULT_SOLAR_REGION_ID,
  isSolarMonth,
  isSolarRegionId,
  type SolarMonth,
  type SolarRegionId,
} from '../lib/solarIrradiance';
import {
  isEdgeShape,
  isNodeShape,
  migratePlannerPersisted,
  stripNodeMeasurement,
} from './slices/persistence';

export const PROJECT_FILE_FORMAT = 'camp-elektroplaner-projekt';
export const PROJECT_FILE_VERSION = 1;
/** Obergrenze für eine Projektdatei. Ein realer Plan liegt weit darunter. */
export const PROJECT_FILE_MAX_BYTES = 5 * 1024 * 1024;

export type PlannerViewMode = 'electric' | 'water';
export type PlannerSeason = 'summer' | 'winter';

/** Fachlicher Planinhalt, wie er in einer Datei steht. */
export interface PlannerProjectContent {
  viewMode: PlannerViewMode;
  season: PlannerSeason;
  energyBalanceRegionId?: SolarRegionId;
  energyBalanceMonth?: SolarMonth | null;
  nodes: Node[];
  edges: Edge[];
  waterNodes: Node[];
  waterEdges: Edge[];
  /** Im Plan verwendete eigene Hardware-Modelle (optional, abwärtskompatibel). */
  customPresets?: CustomHardwarePreset[];
}

export type ProjectParseResult =
  { ok: true; plan: PlannerProjectContent; warnings: string[] } | { ok: false; errors: string[] };

type Migration = (document: Record<string, unknown>) => Record<string, unknown>;

/** Schritt `n → n+1` je Schlüssel `n`. Version 1 hat keinen Vorgänger. */
const MIGRATIONS: Readonly<Record<number, Migration>> = Object.freeze({});

const VIEW_MODES: readonly string[] = ['electric', 'water'];
const SEASONS: readonly string[] = ['summer', 'winter'];

/** Liefert einen sauberen, leeren Planinhalt (Elektrik, Sommer, keine Elemente). */
export function createEmptyProjectContent(): PlannerProjectContent {
  return {
    viewMode: 'electric',
    season: 'summer',
    nodes: [],
    edges: [],
    waterNodes: [],
    waterEdges: [],
  };
}

/**
 * Bereinigt einen Plan-Snapshot für Speicherung und Laden in der Projektbibliothek.
 *
 * Läuft durch `migratePlannerPersisted` (Formprüfung, Schema-Sanitisierung für
 * Knoten und Leitungen, `stripNodeMeasurement`, eindeutige Designatoren, Entfernen
 * gefährlicher Schlüssel) und filtert zusätzlich unbekannte Bauteiltypen sowie
 * Leitungen mit fehlenden Endknoten heraus.
 */
export function sanitizePlannerProjectContent(raw: unknown): PlannerProjectContent {
  const migrated = migratePlannerPersisted(raw, 1);

  const filterKnown = (rawNodes: Node[], rawEdges: Edge[]) => {
    const keptIds = new Set<string>();
    const keptNodes: Node[] = [];
    for (const node of rawNodes) {
      if (!isKnownNodeType(node.type)) continue;
      if (keptIds.has(node.id)) continue;
      keptIds.add(node.id);
      keptNodes.push(stripNodeMeasurement(node));
    }
    const keptEdgeIds = new Set<string>();
    const keptEdges: Edge[] = [];
    for (const edge of rawEdges) {
      if (keptEdgeIds.has(edge.id)) continue;
      if (!keptIds.has(edge.source) || !keptIds.has(edge.target)) continue;
      keptEdgeIds.add(edge.id);
      keptEdges.push(edge);
    }
    return { keptNodes, keptEdges };
  };

  const electric = filterKnown(migrated.nodes ?? [], migrated.edges ?? []);
  const water = filterKnown(migrated.waterNodes ?? [], migrated.waterEdges ?? []);

  return {
    viewMode: migrated.viewMode === 'water' ? 'water' : 'electric',
    season: migrated.season === 'winter' ? 'winter' : 'summer',
    ...(migrated.energyBalanceRegionId !== undefined
      ? { energyBalanceRegionId: migrated.energyBalanceRegionId }
      : {}),
    ...(migrated.energyBalanceMonth !== undefined ? { energyBalanceMonth: migrated.energyBalanceMonth } : {}),
    nodes: electric.keptNodes,
    edges: electric.keptEdges,
    waterNodes: water.keptNodes,
    waterEdges: water.keptEdges,
  };
}

/** Serialisiert den Planinhalt in das Dateiformat (stabil, lesbar formatiert). */
export function serializePlannerProject(
  content: PlannerProjectContent,
  savedAt: string = new Date().toISOString()
): string {
  const sanitizedCustomPresets =
    content.customPresets && content.customPresets.length > 0
      ? sanitizeCustomPresetList(content.customPresets).presets
      : [];
  const serializedRegionId =
    isSolarRegionId(content.energyBalanceRegionId) &&
    content.energyBalanceRegionId !== DEFAULT_SOLAR_REGION_ID
      ? content.energyBalanceRegionId
      : undefined;
  const serializedMonth = isSolarMonth(content.energyBalanceMonth) ? content.energyBalanceMonth : undefined;
  const document = {
    format: PROJECT_FILE_FORMAT,
    formatVersion: PROJECT_FILE_VERSION,
    savedAt,
    plan: {
      viewMode: content.viewMode,
      season: content.season,
      ...(serializedRegionId !== undefined ? { energyBalanceRegionId: serializedRegionId } : {}),
      ...(serializedMonth !== undefined ? { energyBalanceMonth: serializedMonth } : {}),
      nodes: content.nodes.map(stripNodeMeasurement),
      edges: content.edges,
      waterNodes: content.waterNodes.map(stripNodeMeasurement),
      waterEdges: content.waterEdges,
      ...(sanitizedCustomPresets.length > 0 ? { customPresets: sanitizedCustomPresets } : {}),
    },
  };
  return `${JSON.stringify(document, null, 2)}\n`;
}

/** Dateiname für den Export, z. B. `camp-plan-2026-10-12.json`. */
export function projectFileName(now: Date = new Date()): string {
  const iso = now.toISOString().slice(0, 10);
  return `camp-plan-${iso}.json`;
}

/** Liest eine lesbare Bauteil- oder Leitungsbezeichnung aus `data.label`, falls vorhanden. */
function extractReadableLabel(item: unknown): string | undefined {
  if (!item || typeof item !== 'object') return undefined;
  const data = (item as { data?: unknown }).data;
  if (!data || typeof data !== 'object') return undefined;
  const label = (data as { label?: unknown }).label;
  if (typeof label !== 'string') return undefined;
  const trimmed = label.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Prüft die Elemente einer Knoten-/Kantenliste und sammelt Fehler in `errors`.
 * Duplikate der ID
 * innerhalb derselben Liste sind ein Fehler: Der Store adressiert Elemente
 * über die ID, zwei gleiche IDs würden sich gegenseitig überschreiben.
 */
function checkElements(
  label: 'Bauteil' | 'Leitung' | 'Wasser-Bauteil' | 'Wasserleitung',
  items: unknown[],
  isValid: (value: unknown) => boolean,
  errors: string[]
): void {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    const readableLabel = extractReadableLabel(item);
    if (!isValid(item)) {
      errors.push(
        `${label}${readableLabel ? ` „${readableLabel}“` : ''} an Position ${index + 1} ist unvollständig oder hat ungültige Werte (z. B. Position oder Verbindungsenden).`
      );
      return;
    }
    const id = (item as { id: string }).id;
    if (seen.has(id)) {
      errors.push(
        readableLabel
          ? `Ein Eintrag für ${label} „${readableLabel}“ kommt mehrfach vor.`
          : `Mindestens ein Eintrag (${label}) kommt mehrfach vor.`
      );
    }
    seen.add(id);
  });
}

function checkEdgeReferences(
  edges: unknown[],
  nodeIds: ReadonlySet<string>,
  label: 'Leitung' | 'Wasserleitung',
  errors: string[]
): void {
  edges.forEach((edge, index) => {
    if (!isEdgeShape(edge)) return; // bereits als Formfehler gemeldet
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      errors.push(`Eine ${label} an Position ${index + 1} verweist auf einen fehlenden Knoten.`);
    }
  });
}

/**
 * Liest und prüft eine Projektdatei. Gibt NUR bei vollständig gültiger Datei
 * einen Plan zurück; sonst eine Fehlerliste, die der Oberfläche genügt, um dem
 * Nutzer zu sagen, was zu korrigieren ist.
 */
export function parsePlannerProject(text: string): ProjectParseResult {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > PROJECT_FILE_MAX_BYTES) {
    return {
      ok: false,
      errors: [
        `Die Datei ist ${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB groß; erlaubt sind höchstens ${PROJECT_FILE_MAX_BYTES / (1024 * 1024)} MB.`,
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['Die Datei ist kein gültiges JSON.'] };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, errors: ['Die Datei enthält kein Projektobjekt.'] };
  }

  let document = parsed as Record<string, unknown>;
  if (document.format !== PROJECT_FILE_FORMAT) {
    return {
      ok: false,
      errors: [
        'Die Datei ist keine Projektdatei des 12V-Planers. Bitte wähle eine aus dem Planer gespeicherte Projektdatei (.json).',
      ],
    };
  }

  const version = document.formatVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return {
      ok: false,
      errors: [
        'Die Dateiversion fehlt oder ist ungültig. Bitte exportiere den Plan erneut aus dem 12V-Planer.',
      ],
    };
  }
  if (version > PROJECT_FILE_VERSION) {
    return {
      ok: false,
      errors: [
        `Die Datei stammt aus einer neueren Version des Planers (Version ${version}); diese Version unterstützt nur bis Version ${PROJECT_FILE_VERSION}. Bitte aktualisiere den Planer und versuche es erneut.`,
      ],
    };
  }
  for (let v = version; v < PROJECT_FILE_VERSION; v += 1) {
    const migrate = MIGRATIONS[v];
    if (!migrate) {
      return {
        ok: false,
        errors: [
          `Diese ältere Dateiversion (Version ${v}) wird nicht mehr unterstützt. Bitte speichere den Plan in einer aktuellen Version neu.`,
        ],
      };
    }
    document = migrate(document);
  }

  const plan = document.plan;
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    return {
      ok: false,
      errors: [
        'Die Datei enthält keine gültigen Plandaten. Bitte prüfe, ob die Projektdatei vollständig gespeichert wurde.',
      ],
    };
  }
  const p = plan as Record<string, unknown>;
  const errors: string[] = [];

  if (typeof p.viewMode !== 'string' || !VIEW_MODES.includes(p.viewMode)) {
    errors.push(
      'Die eingestellte Ansicht (Elektrik oder Wasser) fehlt oder ist ungültig. Bitte exportiere die Projektdatei erneut.'
    );
  }
  if (typeof p.season !== 'string' || !SEASONS.includes(p.season)) {
    errors.push(
      'Die eingestellte Jahreszeit (Sommer oder Winter) fehlt oder ist ungültig. Bitte exportiere die Projektdatei erneut.'
    );
  }
  if (!Array.isArray(p.nodes)) errors.push('Die Bauteilliste des Elektrikplans fehlt oder ist beschädigt.');
  if (!Array.isArray(p.edges))
    errors.push('Die Verbindungsliste des Elektrikplans fehlt oder ist beschädigt.');
  // Wasserangaben dürfen fehlen (ältere Pläne ohne Wasserbereich).
  const waterNodes = p.waterNodes === undefined ? [] : p.waterNodes;
  const waterEdges = p.waterEdges === undefined ? [] : p.waterEdges;
  if (!Array.isArray(waterNodes)) errors.push('Die Bauteilliste des Wasserplans ist beschädigt.');
  if (!Array.isArray(waterEdges)) errors.push('Die Verbindungsliste des Wasserplans ist beschädigt.');

  if (errors.length > 0) return { ok: false, errors };

  const nodes = p.nodes as unknown[];
  const edges = p.edges as unknown[];
  const wNodes = waterNodes as unknown[];
  const wEdges = waterEdges as unknown[];

  checkElements('Bauteil', nodes, isNodeShape, errors);
  checkElements('Leitung', edges, isEdgeShape, errors);
  checkElements('Wasser-Bauteil', wNodes, isNodeShape, errors);
  checkElements('Wasserleitung', wEdges, isEdgeShape, errors);
  if (errors.length > 0) return { ok: false, errors };

  checkEdgeReferences(edges, new Set(nodes.map((n) => (n as Node).id)), 'Leitung', errors);
  checkEdgeReferences(wEdges, new Set(wNodes.map((n) => (n as Node).id)), 'Wasserleitung', errors);
  if (errors.length > 0) return { ok: false, errors };

  // Sanitisierung wie beim lokalen Laden: bekannte Felder mit falschem Typ oder
  // außerhalb des Wertebereichs werden entfernt und gemeldet, unbekannte
  // Bauteiltypen (N9) gefiltert, Messwerte der Darstellung verworfen.
  const warnings: string[] = [];
  const filterKnownNodes = (
    rawNodes: Node[],
    rawEdges: Edge[],
    domainLabel: 'Bauteil' | 'Wasser-Bauteil',
    edgeLabel: 'Leitung' | 'Wasserleitung'
  ) => {
    const keptIds = new Set<string>();
    const keptNodes: Node[] = [];
    for (const node of rawNodes) {
      if (!isKnownNodeType(node.type)) {
        const readableLabel = extractReadableLabel(node);
        warnings.push(
          readableLabel
            ? `${domainLabel} „${readableLabel}“ hat einen nicht unterstützten Typ und wurde beim Import übersprungen.`
            : `Ein ${domainLabel} mit nicht unterstütztem Typ wurde beim Import übersprungen.`
        );
        continue;
      }
      keptIds.add(node.id);
      keptNodes.push(node);
    }
    const keptEdges = rawEdges.filter((edge) => {
      if (keptIds.has(edge.source) && keptIds.has(edge.target)) return true;
      warnings.push(`Eine ${edgeLabel} zu einem übersprungenen Bauteil wurde entfernt.`);
      return false;
    });
    return { keptNodes, keptEdges };
  };

  const sanitizeNode = (node: Node, domainLabel: 'Bauteil' | 'Wasser-Bauteil'): Node => {
    const raw = (node.data ?? {}) as Record<string, unknown>;
    const normalized = normalizeElectroblockNodeData(node.type, raw);
    const { data, removedFields } = sanitizeNodeDataBySchema(node.type, normalized);
    if (removedFields.length > 0) {
      const readableLabel = extractReadableLabel({ data });
      if (readableLabel) {
        warnings.push(
          removedFields.length === 1
            ? `${domainLabel} „${readableLabel}“: Ein ungültiger Wert wurde zurückgesetzt.`
            : `${domainLabel} „${readableLabel}“: Ungültige Werte wurden zurückgesetzt.`
        );
      } else {
        warnings.push(
          removedFields.length === 1
            ? `Bei einem ${domainLabel} wurde ein ungültiger Wert zurückgesetzt.`
            : `Bei einem ${domainLabel} wurden ungültige Werte zurückgesetzt.`
        );
      }
    }
    return stripNodeMeasurement({ ...node, data } as Node);
  };
  const sanitizeEdge = (edge: Edge, edgeLabel: 'Leitung' | 'Wasserleitung'): Edge => {
    const raw = (edge.data ?? {}) as Record<string, unknown>;
    const { data, removedFields } = sanitizeEdgeDataBySchema(raw);
    if (removedFields.length > 0) {
      warnings.push(
        removedFields.length === 1
          ? `Bei einer ${edgeLabel} wurde ein ungültiger Wert zurückgesetzt.`
          : `Bei einer ${edgeLabel} wurden ungültige Werte zurückgesetzt.`
      );
    }
    return { ...edge, data } as Edge;
  };

  const electricFiltered = filterKnownNodes(nodes as Node[], edges as Edge[], 'Bauteil', 'Leitung');
  const waterFiltered = filterKnownNodes(
    wNodes as Node[],
    wEdges as Edge[],
    'Wasser-Bauteil',
    'Wasserleitung'
  );
  const customPresetsResult =
    p.customPresets !== undefined ? sanitizeCustomPresetList(p.customPresets) : null;
  if (customPresetsResult && customPresetsResult.droppedCount > 0) {
    warnings.push(
      `${customPresetsResult.droppedCount} ungültige(s) eigenes Modell(e) in der Projektdatei wurden verworfen.`
    );
  }
  let parsedRegionId: SolarRegionId | undefined;
  if (p.energyBalanceRegionId !== undefined) {
    if (isSolarRegionId(p.energyBalanceRegionId)) {
      parsedRegionId = p.energyBalanceRegionId;
    } else {
      warnings.push('Ungültige Reiseregion in der Projektdatei wurde verworfen.');
    }
  }
  let parsedMonth: SolarMonth | undefined;
  if (p.energyBalanceMonth !== undefined && p.energyBalanceMonth !== null) {
    if (isSolarMonth(p.energyBalanceMonth)) {
      parsedMonth = p.energyBalanceMonth;
    } else {
      warnings.push('Ungültiger Monat in der Projektdatei wurde verworfen.');
    }
  }

  return {
    ok: true,
    warnings,
    plan: {
      viewMode: p.viewMode as PlannerViewMode,
      season: p.season as PlannerSeason,
      ...(parsedRegionId !== undefined ? { energyBalanceRegionId: parsedRegionId } : {}),
      ...(parsedMonth !== undefined ? { energyBalanceMonth: parsedMonth } : {}),
      nodes: electricFiltered.keptNodes.map((node) => sanitizeNode(node, 'Bauteil')),
      edges: electricFiltered.keptEdges.map((edge) => sanitizeEdge(edge, 'Leitung')),
      waterNodes: waterFiltered.keptNodes.map((node) => sanitizeNode(node, 'Wasser-Bauteil')),
      waterEdges: waterFiltered.keptEdges.map((edge) => sanitizeEdge(edge, 'Wasserleitung')),
      ...(customPresetsResult && customPresetsResult.presets.length > 0
        ? { customPresets: customPresetsResult.presets }
        : {}),
    },
  };
}
