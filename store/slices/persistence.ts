import { nodesWithUniqueDesignators } from '../../components/nodes/designatorModel';
import { normalizeElectroblockNodeData } from '../../lib/domain/electroblock';
import { sanitizeNodeDataBySchema } from '../../lib/nodeSchema'; // DOM-003
import { sanitizeEdgeDataBySchema } from '../../lib/edgeSchema'; // DOM-004
import { createJSONStorage, type PersistOptions } from 'zustand/middleware';

import { LEGACY_PLANNER_STORAGE_KEY, PLANNER_STORAGE_KEY, withLegacyTakeover } from '../../lib/storageKeys';
import { vehicleTemplates } from '../../lib/vehicleTemplates';
import { type Node, type Edge } from '@xyflow/react';
import { plannerDebouncedStorage } from '../storage';
import type { PlannerState } from './types';
import { isSolarMonth, isSolarRegionId } from '../../lib/solarIrradiance';

/**
 * Persistenz des Planner-Stores (M6-5 Slice; Historie: K1/Härtung aus #316).
 *
 * Alles, was localStorage-Formate versteht — Version, Migration, partialize —
 * lebt hier und NICHT im Store-Body. Der Speichername ist Teil des Contracts
 * mit bestehenden Planungen und darf nicht ohne Versionsschritt ändern.
 */
export const PLANNER_STORAGE_VERSION = 2;

const VALID_VEHICLE_TEMPLATE_IDS = new Set(vehicleTemplates.map((template) => template.id));

/**
 * AUDIT PERSIST-001: Form-Prüfung mit echten Typchecks statt reiner
 * Schlüssel-Existenz. Vorher passierten `{ id, position: null }` oder
 * `{ id, source: 5, target: null }` die Migration — position null erzeugt
 * NaN-Geometrie im Rendering, nicht-stringliche Enden crashen die
 * Graphlogik. „Retten statt Verwerfen" bleibt: nur nachweisbar unbrauchbare
 * Elemente fliegen, kaputte `data` werden zu `{}` neutralisiert.
 */
export function isNodeShape(value: unknown): value is Node {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== 'string' || v.id === '') return false;
  const pos = v.position;
  if (
    !pos ||
    typeof pos !== 'object' ||
    typeof (pos as Record<string, unknown>).x !== 'number' ||
    typeof (pos as Record<string, unknown>).y !== 'number' ||
    !Number.isFinite((pos as Record<string, unknown>).x) ||
    !Number.isFinite((pos as Record<string, unknown>).y)
  ) {
    return false;
  }
  if (v.data !== undefined && (typeof v.data !== 'object' || v.data === null)) return false;
  return true;
}

export function isEdgeShape(value: unknown): value is Edge {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== 'string' || v.id === '') return false;
  if (typeof v.source !== 'string' || typeof v.target !== 'string') return false;
  if (v.source === '' || v.target === '') return false;
  if (v.data !== undefined && (typeof v.data !== 'object' || v.data === null)) return false;
  return true;
}

/**
 * S5 (AUDIT): `__proto__`, `constructor` und `prototype` sind aus
 * persistierten Ständen zu entfernen, bevor sie in Zustands-Objekte gemerged
 * werden. `JSON.parse` legt `__proto__` als eigenes Datenfeld an — solange nur
 * gespreadet wird, ist das harmlos; sobald irgendwo `Object.assign` oder eine
 * Merge-Bibliothek ins Spiel kommt, wird daraus eine echte Prototyp-
 * verseuchung (jeder neue `{}` erbt dann Attacker-Felder).
 *
 * Die Kopie wird deshalb mit `Object.defineProperty` aufgebaut: eine Zuweisung
 * `out['__proto__'] = …` würde den Setter auslösen (genau der Angriff), ein
 * Datenfeld ist ungefährlich. Tiefenlimit 8 genügt für echte Plan-Daten
 * (Knoten → data → Punkte → Punkt) und beendet Zyklen.
 */
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stripDangerousKeys<T>(value: T, depth = 0): T {
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    // AUDIT T1: `Array.isArray` verengt ein generisches `T` auf `T & any[]` —
    // `.map()` lieferte damit `any` und die Rückgabe war untypt. Über
    // `unknown[]` gelesen bleibt nachvollziehbar, was hier rausgeht.
    const entries: unknown[] = value;
    return entries.map((entry) => stripDangerousKeys(entry, depth + 1)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    Object.defineProperty(out, key, {
      value: stripDangerousKeys(entry, depth + 1),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out as T;
}

/**
 * `data`-Block neutralisieren, wenn er kein plain object ist (String/Zahl aus Altdaten).
 *
 * AUDIT DOM-003: Anschließend deklaratives Feld-Schema (lib/nodeSchema.ts) —
 * bekannte Felder mit falschem Laufzeit-Typ (watts: 'viel', hasRcd: 'ja', …)
 * werden ENTFERNT, statt still in Berechnungen zu laufen. Unbekannte Felder
 * bleiben erhalten (Forward-Kompatibilität).
 */
function sanitizeNodeData<T extends Node>(node: T): T {
  if (!node.data || typeof node.data !== 'object') return { ...node, data: {} };
  const normalized = normalizeElectroblockNodeData(node.type, node.data as Record<string, unknown>);
  const { data } = sanitizeNodeDataBySchema(node.type, normalized);
  return { ...node, data: data };
}

/**
 * Messfelder, die React Flow über `dimensions`-Changes in den Knoten schreibt.
 *
 * Herkunft: `updateNodeInternals` (ResizeObserver, `setAttributes: true`) ruft
 * `onNodesChange` mit `{ type: 'dimensions', dimensions }`; `applyNodeChanges`
 * setzt daraus `measured` **und** `width`/`height`. Der Planner-Store hält
 * diese Werte bewusst (das Routing liest die gemessene Box als Pflichtquelle),
 * aber sie sind ein **Ergebnis der aktuellen Darstellung** — kein Planinhalt:
 * Fonts, Komponenten-Markup und Geräte bestimmen sie. Ein mitgespeicherter
 * Messwert behauptet beim nächsten Laden eine Größe, die in dieser Sitzung
 * nie gemessen wurde: `fitView`/`translateExtent` starten mit dem alten Kasten,
 * und bis der ResizeObserver korrigiert, routet der A*-Pass um eine Box, die es
 * so nicht (mehr) gibt. Das ist ein eigenständiges Risiko für den ersten
 * Routing-Pass nach dem Laden; ohne Browser-Trace ist es kein Beleg für die
 * Ursache der separat gemeldeten Oszillation.
 *
 * Deshalb gilt: Messwerte werden beim Speichern entfernt und beim Laden
 * verworfen; sie entstehen immer neu aus der DOM-Messung. `initialWidth`/
 * `initialHeight` bleiben unberührt — die sind eine Nutzerangabe, keine Messung.
 */
const MEASUREMENT_KEYS = ['measured', 'width', 'height'] as const;

export function stripNodeMeasurement<T extends Node>(node: T): T {
  let out = node;
  for (const key of MEASUREMENT_KEYS) {
    if (!(key in out)) continue;
    if (out === node) out = { ...node };
    delete (out as Record<string, unknown>)[key];
  }
  return out;
}

/**
 * DOM-004: Falsch getippte BEKANNTE Kantenfelder werden entfernt statt
 * „geheilt" — die Leseschicht fällt auf ihren dokumentierten Default zurück
 * (`lib/edgeSchema.ts`, symmetrisch zu `sanitizeNodeData` für `node.data`).
 * Unbekannte Felder bleiben erhalten (Forward-Kompatibilität).
 */
function sanitizeEdgeData<T extends Edge>(edge: T): T {
  if (!edge.data || typeof edge.data !== 'object') return { ...edge, data: {} };
  const { data, removedFields } = sanitizeEdgeDataBySchema(edge.data as Record<string, unknown>);
  if (removedFields.length === 0) return edge;
  return { ...edge, data };
}

/**
 * Normalisiert Altplan-Kanten auf das 230-V-Ladegerät: Vor der Aufspaltung der
 * Ladegerät-Handles zielte die Landstrom-Zuleitung auf `targetHandle: 'plus'`.
 * Beim Laden wird sie auf den neuen AC-Eingang `ac_in` umgehängt, damit
 * gespeicherte Pläne sauber andocken.
 */
export function normalizeLegacyChargerEdges<T extends Edge>(
  nodes: readonly Node[] | undefined,
  edges: readonly T[]
): T[] {
  if (!nodes || nodes.length === 0 || edges.length === 0) return edges as T[];
  const acChargerIds = new Set(
    nodes.filter((node) => node.type === 'acBatteryCharger').map((node) => node.id)
  );
  if (acChargerIds.size === 0) return edges as T[];
  let changed = false;
  const next = edges.map((edge) => {
    if (acChargerIds.has(edge.target) && edge.targetHandle === 'plus') {
      changed = true;
      return { ...edge, targetHandle: 'ac_in' };
    }
    return edge;
  });
  return changed ? next : (edges as T[]);
}

/**
 * Defensive Migration für den Planner-Store. Alte localStorage-Stände können
 * Felder in anderem Shape oder teilkorrupte Knoten/Kanten enthalten. Diese
 * Funktion normalisiert, bevor Zustand den Stand merged — so lösen veraltete
 * Stände keine Laufzeitfehler in Berechnungen aus.
 *
 * Semantik: RETTEN statt VERWERFEN. Ein einzelnes korruptes Element darf
 * nicht den ganzen Plan kosten — darum wird pro Element gefiltert, nicht
 * das ganze Array verworfen (Vertragstest: slices/persistence.test.ts).
 */
export function migratePlannerPersisted(persisted: unknown, version: number): Partial<PlannerState> {
  const p = (persisted ?? {}) as Partial<PlannerState>;
  const safe: Partial<PlannerState> = {};

  if (p.viewMode === 'electric' || p.viewMode === 'water') safe.viewMode = p.viewMode;
  if (p.season === 'summer' || p.season === 'winter') safe.season = p.season;
  if (isSolarRegionId(p.energyBalanceRegionId)) safe.energyBalanceRegionId = p.energyBalanceRegionId;
  if (p.energyBalanceMonth === null || isSolarMonth(p.energyBalanceMonth)) {
    safe.energyBalanceMonth = p.energyBalanceMonth;
  }
  if (p.vehicleTemplateId === null) {
    safe.vehicleTemplateId = null;
  } else if (typeof p.vehicleTemplateId === 'string' && VALID_VEHICLE_TEMPLATE_IDS.has(p.vehicleTemplateId)) {
    safe.vehicleTemplateId = p.vehicleTemplateId;
  }
  if (typeof p.isSidebarOpen === 'boolean') safe.isSidebarOpen = p.isSidebarOpen;
  if (typeof p.isInspectorOpen === 'boolean') safe.isInspectorOpen = p.isInspectorOpen;
  if (typeof p.backboneGrouping === 'boolean') safe.backboneGrouping = p.backboneGrouping;
  if (typeof p.guidedMode === 'boolean') safe.guidedMode = p.guidedMode;
  if (p.detailLevel === 'overview' || p.detailLevel === 'detail') safe.detailLevel = p.detailLevel;
  // `stripNodeMeasurement` in BEIDEN Richtungen (Laden hier, Speichern in
  // `partialize`): gemessene Boxen sind Darstellung, nicht Planinhalt.
  if (Array.isArray(p.nodes))
    safe.nodes = nodesWithUniqueDesignators(
      p.nodes.filter(isNodeShape).map(sanitizeNodeData).map(stripNodeMeasurement)
    );
  if (Array.isArray(p.edges))
    safe.edges = normalizeLegacyChargerEdges(safe.nodes, p.edges.filter(isEdgeShape).map(sanitizeEdgeData));
  if (Array.isArray(p.waterNodes))
    safe.waterNodes = nodesWithUniqueDesignators(
      p.waterNodes.filter(isNodeShape).map(sanitizeNodeData).map(stripNodeMeasurement)
    );
  if (Array.isArray(p.waterEdges)) safe.waterEdges = p.waterEdges.filter(isEdgeShape).map(sanitizeEdgeData);

  // Version 0 → 1: keine Feldumbenennungen, nur Validierung.
  // Version 1 → 2: optionales `vehicleTemplateId` ergänzt; bestehende v1-Pläne
  // ohne dieses Feld bleiben unverändert gültig (Store-Default `null`).
  void version;
  // S5 (AUDIT): Erst ganz zum Schluss — danach hat kein Fremdfeld mehr die
  // Chance, über einen Merge in den Prototypen zu gelangen.
  return stripDangerousKeys(safe);
}

export const persistOptions: PersistOptions<PlannerState, Partial<PlannerState>> = {
  name: PLANNER_STORAGE_KEY,
  version: PLANNER_STORAGE_VERSION,
  // Die Übernahme sitzt VOR dem Debounce-Adapter: Gelesen wird beim
  // Rehydrieren sofort, geschrieben wird der herübergeholte Stand erst mit
  // dem nächsten Flush (oder beim Verlassen der Seite) — ein zusätzlicher
  // Schreibvorgang, der den Start nicht aufhält.
  storage: createJSONStorage(() =>
    withLegacyTakeover(plannerDebouncedStorage, PLANNER_STORAGE_KEY, LEGACY_PLANNER_STORAGE_KEY)
  ),
  migrate: (persisted, version) => migratePlannerPersisted(persisted, version),
  partialize: (state) => ({
    viewMode: state.viewMode,
    season: state.season,
    energyBalanceRegionId: state.energyBalanceRegionId,
    energyBalanceMonth: state.energyBalanceMonth,
    vehicleTemplateId: state.vehicleTemplateId,
    nodes: state.nodes.map(stripNodeMeasurement),
    edges: state.edges,
    waterNodes: state.waterNodes.map(stripNodeMeasurement),
    waterEdges: state.waterEdges,
    isSidebarOpen: state.isSidebarOpen,
    isInspectorOpen: state.isInspectorOpen,
    backboneGrouping: state.backboneGrouping,
    guidedMode: state.guidedMode,
    detailLevel: state.detailLevel,
  }),
};
