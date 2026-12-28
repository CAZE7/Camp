import { describe, it, expect } from 'vitest';
import { PLANNER_STORAGE_KEY, LEGACY_PLANNER_STORAGE_KEY } from '../../lib/storageKeys';
import {
  PLANNER_STORAGE_VERSION,
  migratePlannerPersisted,
  persistOptions,
  stripNodeMeasurement,
} from './persistence';

/**
 * Vertragstest für den localStorage-Pfad des Planers.
 *
 * `version` + `migrate` in persistOptions sind die Schleuse für alte
 * Plan-Stände. Bis hierher prüfte nur storage.test.ts die Debounce-Runde —
 * die Migration selbst war ungetestet (Review-Befund, korrigierte Fassung
 * von „Persistenz-Versionierung").
 */

const validNode = { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: {} };
/** Migration vergibt die laufende Bezeichnung, wenn sie fehlt oder doppelt ist. */
const stampedNode = { ...validNode, data: { designator: 'G1' } };
const validEdge = { id: 'e1', source: 'bat', target: 'fuse', type: 'cableEdge', data: {} };

describe('persistOptions — Speicher-Vertrag', () => {
  it('fixiert Namen und Version (beide sind Teil des Contracts mit Alt-Ständen)', () => {
    expect(persistOptions.name).toBe(PLANNER_STORAGE_KEY);
    expect(persistOptions.version).toBe(PLANNER_STORAGE_VERSION);
    expect(typeof persistOptions.migrate).toBe('function');
  });

  it('persistiert nur die extern sichtbaren Felder (partialize)', () => {
    const full = {
      ...migratePlannerPersisted({}, PLANNER_STORAGE_VERSION),
      viewMode: 'electric',
      season: 'summer',
      energyBalanceRegionId: 'southern_europe',
      energyBalanceMonth: 3,
      vehicleTemplateId: 'sprinter-l3',
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
      isSidebarOpen: true,
      isInspectorOpen: false,
      backboneGrouping: true,
      guidedMode: false,
      detailLevel: 'overview',
      // Interne Felder, die NICHT persistiert werden dürfen:
      undoStack: ['x'],
      systemMessage: 'nur Laufzeit',
    };
    const subset = persistOptions.partialize?.(full as never) as Record<string, unknown>;
    expect(Object.keys(subset).sort()).toEqual(
      [
        'backboneGrouping',
        'detailLevel',
        'edges',
        'energyBalanceMonth',
        'energyBalanceRegionId',
        'guidedMode',
        'isInspectorOpen',
        'isSidebarOpen',
        'nodes',
        'season',
        'vehicleTemplateId',
        'viewMode',
        'waterEdges',
        'waterNodes',
      ].sort()
    );
    // Der gewählte Modus (geführt/Experte), Solar-Szenario und das Fahrzeugprofil überleben den Reload.
    expect(subset.guidedMode).toBe(false);
    expect(subset.detailLevel).toBe('overview');
    expect(subset.vehicleTemplateId).toBe('sprinter-l3');
    expect(subset.energyBalanceRegionId).toBe('southern_europe');
    expect(subset.energyBalanceMonth).toBe(3);
  });
});

describe('migratePlannerPersisted', () => {
  it('übernimmt einen wohlgeformten Stand vollständig', () => {
    const persisted = {
      viewMode: 'electric',
      season: 'winter',
      isSidebarOpen: false,
      isInspectorOpen: true,
      backboneGrouping: true,
      nodes: [validNode],
      edges: [validEdge],
      waterNodes: [validNode],
      waterEdges: [validEdge],
    };
    expect(migratePlannerPersisted(persisted, 1)).toEqual({
      ...persisted,
      nodes: [stampedNode],
      waterNodes: [stampedNode],
    });
  });

  it('validiert energyBalanceRegionId und energyBalanceMonth und lässt Altstände ohne diese Felder sauber durch', () => {
    expect(
      migratePlannerPersisted(
        {
          season: 'winter',
          energyBalanceRegionId: 'scandinavia',
          energyBalanceMonth: 1,
        },
        PLANNER_STORAGE_VERSION
      )
    ).toEqual({
      season: 'winter',
      energyBalanceRegionId: 'scandinavia',
      energyBalanceMonth: 1,
    });

    expect(
      migratePlannerPersisted(
        {
          season: 'summer',
          energyBalanceRegionId: 'southern_europe',
          energyBalanceMonth: null,
        },
        PLANNER_STORAGE_VERSION
      )
    ).toEqual({
      season: 'summer',
      energyBalanceRegionId: 'southern_europe',
      energyBalanceMonth: null,
    });

    // Ungültige Werte werden verworfen, sodass Store-Defaults greifen.
    expect(
      migratePlannerPersisted(
        {
          season: 'summer',
          energyBalanceRegionId: 'mars',
          energyBalanceMonth: 13,
        },
        PLANNER_STORAGE_VERSION
      )
    ).toEqual({
      season: 'summer',
    });

    // Legacy-Stand ohne Region/Monat bleibt ohne Fremdfelder gültig.
    expect(migratePlannerPersisted({ season: 'summer' }, 1)).toEqual({
      season: 'summer',
    });
  });

  it('liefert für leeren/korrupten Gesamtstand ein leeres Partial (Store-Defaults greifen)', () => {
    expect(migratePlannerPersisted(null, 1)).toEqual({});
    expect(migratePlannerPersisted(undefined, 1)).toEqual({});
    expect(migratePlannerPersisted('kaputt', 1)).toEqual({});
  });

  it('filtert korrupte Knoten heraus, behält die gültigen', () => {
    const result = migratePlannerPersisted(
      {
        nodes: [
          validNode,
          { type: 'battery', position: { x: 0, y: 0 } }, // ohne id
          { id: 'ohne-position' }, // ohne position
          null,
          'string',
        ],
      },
      1
    );
    expect(result.nodes).toEqual([stampedNode]);
  });

  it('filtert Kanten ohne id/source/target heraus', () => {
    const result = migratePlannerPersisted(
      {
        edges: [
          validEdge,
          { id: 'nur-id' },
          { id: 'e2', source: 'a' }, // ohne target
          { source: 'a', target: 'b' }, // ohne id
        ],
      },
      1
    );
    expect(result.edges).toEqual([validEdge]);
  });

  it('lehnt unbekannte Enums und Nicht-Booleans ab statt sie zu „heilen"', () => {
    const result = migratePlannerPersisted(
      {
        viewMode: 'elektrisch',
        season: 'fruehjahr',
        isSidebarOpen: 'ja',
        nodes: 'keine-liste',
      },
      1
    );
    expect(result).toEqual({});
  });

  it('übernimmt guidedMode nur als Boolean (sonst greift der Store-Default)', () => {
    expect(migratePlannerPersisted({ guidedMode: false }, 1)).toEqual({ guidedMode: false });
    expect(migratePlannerPersisted({ guidedMode: 'aus' }, 1)).toEqual({});
  });

  it('übernimmt detailLevel nur als bekannte Stufe', () => {
    expect(migratePlannerPersisted({ detailLevel: 'overview' }, 1)).toEqual({ detailLevel: 'overview' });
    expect(migratePlannerPersisted({ detailLevel: 'mini' }, 1)).toEqual({});
  });

  it('übernimmt keine unbekannten Felder', () => {
    const result = migratePlannerPersisted({ viewMode: 'water', plotzlichNeu: 42 }, 1);
    expect(result).toEqual({ viewMode: 'water' });
    expect('plotzlichNeu' in result).toBe(false);
  });

  it('verhält sich für die Alt-Version 0 identisch zu Version 1 (0→1 ist reine Validierung)', () => {
    const persisted = { viewMode: 'electric', nodes: [validNode, { kaputt: true }] };
    expect(migratePlannerPersisted(persisted, 0)).toEqual(migratePlannerPersisted(persisted, 1));
  });

  it('migriert bestehende v1-Pläne ohne vehicleTemplateId verlustfrei auf v2', () => {
    const v1Plan = {
      viewMode: 'electric',
      season: 'winter',
      nodes: [validNode],
      edges: [validEdge],
    };
    const migrated = migratePlannerPersisted(v1Plan, 1);
    expect(migrated).toEqual({
      viewMode: 'electric',
      season: 'winter',
      nodes: [stampedNode],
      edges: [validEdge],
    });
    expect('vehicleTemplateId' in migrated).toBe(false);
  });

  it('übernimmt vehicleTemplateId nur als gültige Fahrzeug-ID oder null', () => {
    expect(migratePlannerPersisted({ vehicleTemplateId: 'sprinter-l3' }, 2)).toEqual({
      vehicleTemplateId: 'sprinter-l3',
    });
    expect(migratePlannerPersisted({ vehicleTemplateId: null }, 2)).toEqual({
      vehicleTemplateId: null,
    });
    expect(migratePlannerPersisted({ vehicleTemplateId: 'unbekannt' }, 2)).toEqual({});
    expect(migratePlannerPersisted({ vehicleTemplateId: 123 }, 2)).toEqual({});
  });

  it('persistOptions.migrate delegiert auf migratePlannerPersisted', () => {
    const persisted = { season: 'winter', edges: [{ id: 'e', source: 'a', target: 'b' }] };
    // AUDIT PERSIST-001: Validierte Kanten werden normalisiert — fehlendes
    // `data` wird zum einheitlichen leeren Objekt (kein undefined downstream).
    expect(persistOptions.migrate?.(structuredClone(persisted), 1)).toEqual({
      ...persisted,
      edges: [{ id: 'e', source: 'a', target: 'b', data: {} }],
    });
  });

  it('DOM-003: Schema-Validierung entfernt falsch getippte bekannte Felder', () => {
    const persisted = {
      nodes: [
        {
          id: 'ok',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Aufbau', capacity: 100, chemistry: 'AGM' },
        },
        {
          id: 'muell',
          type: 'battery',
          position: { x: 1, y: 1 },
          data: { label: 'Alt', capacity: 'viel', chemistry: 42, watts: 'unklar' },
        },
      ],
    };
    const result = migratePlannerPersisted(persisted, 1);
    const ok = result.nodes?.find((n) => n.id === 'ok');
    const muell = result.nodes?.find((n) => n.id === 'muell');
    expect(ok?.data).toEqual({ label: 'Aufbau', capacity: 100, chemistry: 'AGM', designator: 'G1' });
    // Falsch getippte BEKANNTE Felder fliegen raus (Leseschicht fällt auf
    // dokumentierte Defaults), unbekannte bleiben:
    expect(muell?.data).toEqual({ label: 'Alt', designator: 'G2' });
  });

  it('DOM-004: Schema-Validierung entfernt falsch getippte bekannte Kantenfelder', () => {
    const persisted = {
      edges: [
        {
          id: 'ok',
          source: 'batt',
          target: 'fuse',
          data: { crossSection: 16, edgeDomain: 'DC_12V', autoWired: true, notiz: 'bleibt' },
        },
        {
          id: 'muell',
          source: 'batt',
          target: 'shunt',
          data: { crossSection: '2,5', fuseSize: 'ja', edgeDomain: 'HV_400V', autoWired: 1 },
        },
      ],
    };
    const result = migratePlannerPersisted(persisted, 1);
    expect(result.edges?.find((e) => e.id === 'ok')?.data).toEqual({
      crossSection: 16,
      edgeDomain: 'DC_12V',
      autoWired: true,
      notiz: 'bleibt',
    });
    // Aus 'muell' fällt JEDES falsch getippte Feld heraus — kein stilles
    // „Heilen“, der leere Rest bleibt als Objekt bestehen.
    expect(result.edges?.find((e) => e.id === 'muell')?.data).toEqual({});
  });

  it('erhält den fixierten Wegpunktsnapshot über Partialize, JSON und Hydrierung', () => {
    const lockedWaypoints = [
      { x: 12.5, y: 20 },
      { x: 80, y: 20 },
      { x: 80, y: 64.25 },
    ];
    const state = {
      viewMode: 'electric',
      season: 'summer',
      nodes: [],
      edges: [
        {
          ...validEdge,
          data: { locked: true, intent: 'locked', lockedWaypoints },
        },
      ],
      waterNodes: [],
      waterEdges: [],
      isSidebarOpen: true,
      isInspectorOpen: false,
      backboneGrouping: true,
      guidedMode: false,
      detailLevel: 'overview',
    };

    const partial = persistOptions.partialize?.(state as never);
    // localStorage ist eine Vertrauensgrenze: JSON.parse liefert absichtlich unknown.
    const fromStorage: unknown = JSON.parse(JSON.stringify(partial)) as unknown;
    const hydrated = migratePlannerPersisted(fromStorage, PLANNER_STORAGE_VERSION);

    expect(hydrated.edges?.[0]?.data).toMatchObject({
      locked: true,
      intent: 'locked',
      lockedWaypoints,
    });
  });
});

describe('S5 — persistierte Stände können den Prototypen nicht verseuchen', () => {
  it('entfernt __proto__/constructor/prototype rekursiv aus Knoten- und Kantendaten', () => {
    const hostile: unknown = JSON.parse(
      '{"id":"bat","type":"battery","position":{"x":0,"y":0},"data":{"__proto__":{"polluted":1},"constructor":{"prototype":{"x":1}},"volts":12,"nested":{"__proto__":{"deep":true}}}}'
    );
    const migrated = migratePlannerPersisted({ nodes: [hostile] }, PLANNER_STORAGE_VERSION);

    const node = (migrated.nodes as Array<Record<string, unknown>>)[0]!;
    const data = node.data as Record<string, unknown>;
    expect(Object.keys(data)).toContain('volts');
    expect(Object.keys(data)).not.toContain('__proto__');
    expect(Object.keys(data)).not.toContain('constructor');
    expect(Object.keys(data.nested as Record<string, unknown>)).not.toContain('__proto__');
    // Der eigentliche Beweis: kein neues Objekt erbt Angreifer-Felder.
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(data)).toBe(Object.prototype);
  });

  it('bleibt bei echten Plan-Daten unverändert (kein stiller Datenverlust)', () => {
    const node = {
      id: 'mppt',
      type: 'mppt',
      position: { x: 1, y: 2 },
      data: { watts: 200, panels: [{ id: 'p1', watts: 100 }] },
    };
    const migrated = migratePlannerPersisted({ nodes: [node] }, PLANNER_STORAGE_VERSION);
    const migratedNode = (migrated.nodes as Array<Record<string, unknown>>)[0]!;
    expect(migratedNode.data).toEqual({ watts: 200, panels: [{ id: 'p1', watts: 100 }] });
    expect(migratedNode.position).toEqual({ x: 1, y: 2 });
  });
});

/**
 * Statische Persistenz-Regression: React Flow schreibt über `dimensions`-
 * Changes (`setAttributes: true`) `measured` **und** `width`/`height` in den
 * Store-Knoten. Diese Werte sind ein Ergebnis der aktuellen Darstellung,
 * kein Planinhalt. Ein persistierter Messwert könnte daher beim nächsten Laden
 * einen temporär veralteten Startzustand erzeugen; dieser Test sichert das
 * Strippen ab, nicht die Ursache der gemeldeten Browser-Oszillation.
 */
describe('Messwerte sind kein Planinhalt', () => {
  const measured = {
    id: 'bat',
    type: 'battery',
    position: { x: 0, y: 0 },
    data: {},
    measured: { width: 844, height: 392 },
    width: 844,
    height: 392,
    initialWidth: 192,
  };

  it('stripNodeMeasurement entfernt Messfelder — und lässt Nutzerangaben stehen', () => {
    const stripped = stripNodeMeasurement(measured);

    expect(stripped).not.toBe(measured); // Kopie, kein In-place-Eingriff
    expect('measured' in stripped).toBe(false);
    expect('width' in stripped).toBe(false);
    expect('height' in stripped).toBe(false);
    expect(stripped.initialWidth).toBe(192);
    expect(stripped.id).toBe('bat');
  });

  it('stripNodeMeasurement lässt Knoten ohne Messfelder unangetastet (Identität)', () => {
    expect(stripNodeMeasurement(validNode as never)).toBe(validNode);
  });

  it('die Migration verwirft gespeicherte Messwerte', () => {
    const migrated = migratePlannerPersisted({ nodes: [measured], waterNodes: [measured] }, 1);

    expect(migrated.nodes?.[0]).not.toHaveProperty('measured');
    expect(migrated.nodes?.[0]).not.toHaveProperty('width');
    expect(migrated.nodes?.[0]).not.toHaveProperty('height');
    expect(migrated.waterNodes?.[0]).not.toHaveProperty('measured');
  });

  it('partialize schreibt keine Messwerte in den Speicher', () => {
    const full = {
      ...migratePlannerPersisted({}, PLANNER_STORAGE_VERSION),
      nodes: [measured],
      waterNodes: [measured],
      edges: [],
      waterEdges: [],
    };
    const subset = persistOptions.partialize?.(full as never) as {
      nodes: Record<string, unknown>[];
      waterNodes: Record<string, unknown>[];
    };

    expect(subset.nodes[0]).not.toHaveProperty('measured');
    expect(subset.nodes[0]).not.toHaveProperty('width');
    expect(subset.waterNodes[0]).not.toHaveProperty('height');
    // Der Planinhalt selbst bleibt vollständig.
    expect(subset.nodes[0]).toMatchObject({ id: 'bat', type: 'battery', data: {} });
  });

  it('holt einen Plan vom alten Schlüssel herüber (Namenswechsel ohne Datenverlust)', () => {
    // `persistOptions.storage` ist die JSON-Fassung: Sie liefert schon den
    // geparsten Stand, so wie ihn die Rehydrierung weiterreicht.
    const plan = JSON.stringify({ state: { nodes: [validNode], edges: [validEdge] }, version: 1 });
    window.localStorage.setItem(LEGACY_PLANNER_STORAGE_KEY, plan);

    const gelesen = persistOptions.storage!.getItem(PLANNER_STORAGE_KEY) as {
      state: { nodes: { id: string }[] };
      version: number;
    };

    // Gelesen wird der alte Stand unter dem neuen Schlüssel — sonst startete
    // ein Bestandsnutzer nach dem Relaunch mit leerer Zeichenfläche.
    expect(gelesen.version).toBe(1);
    expect(gelesen.state.nodes.map((node) => node.id)).toEqual(['bat']);

    window.localStorage.removeItem(LEGACY_PLANNER_STORAGE_KEY);
    window.localStorage.removeItem(PLANNER_STORAGE_KEY);
  });

  it('normalisiert Altplan-Kanten auf acBatteryCharger (targetHandle plus → ac_in)', () => {
    const migrated = migratePlannerPersisted(
      {
        nodes: [
          { id: 'shore-1', type: 'shorePower', position: { x: 0, y: 0 }, data: {} },
          { id: 'ac-1', type: 'acBatteryCharger', position: { x: 200, y: 0 }, data: { amps: 20 } },
          { id: 'bat-1', type: 'battery', position: { x: 400, y: 0 }, data: {} },
        ],
        edges: [
          {
            id: 'e-legacy-ac',
            source: 'shore-1',
            target: 'ac-1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            data: { edgeDomain: 'AC_230V' },
          },
          {
            id: 'e-dc-out',
            source: 'ac-1',
            target: 'bat-1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V' },
          },
        ],
      },
      1
    );

    const legacyAc = migrated.edges?.find((edge) => edge.id === 'e-legacy-ac');
    const dcOut = migrated.edges?.find((edge) => edge.id === 'e-dc-out');
    expect(legacyAc?.targetHandle).toBe('ac_in');
    expect(dcOut?.targetHandle).toBe('plus');
  });

  it('migriert Legacy-Elektroblock-Enums (bypassed / ebl_internal) vor Schema-Sanitizing und erhält kanonische Werte beim Round-Trip', () => {
    const migrated = migratePlannerPersisted(
      {
        nodes: [
          {
            id: 'ebl-1',
            type: 'electroblock',
            position: { x: 100, y: 100 },
            data: {
              label: 'Schaudt EBL 99',
              eblModel: 'schaudt-ebl-99',
              amps: 18,
              efficiency: 88,
              hasInternalTrennrelais: true,
              trennrelaisMode: 'bypassed',
              trennrelaisDisabled: true,
              hasInternalShunt: true,
              shuntRouting: 'ebl_internal',
            },
          },
          {
            id: 'ebl-bad',
            type: 'electroblock',
            position: { x: 400, y: 100 },
            data: {
              label: 'Defektes EBL',
              trennrelaisMode: 'kaputt',
              shuntRouting: 'unbekannt',
            },
          },
        ],
        edges: [],
      },
      PLANNER_STORAGE_VERSION
    );

    const ebl = migrated.nodes?.find((n) => n.id === 'ebl-1');
    expect(ebl?.data.trennrelaisMode).toBe('booster-loop');
    expect(ebl?.data.shuntRouting).toBe('internal');
    expect(ebl?.data.efficiency).toBe(88);

    // Round-Trip mit bereits kanonischen Werten bleibt verlustfrei
    const roundTripped = migratePlannerPersisted(migrated, PLANNER_STORAGE_VERSION);
    const eblAfterReload = roundTripped.nodes?.find((n) => n.id === 'ebl-1');
    expect(eblAfterReload?.data.trennrelaisMode).toBe('booster-loop');
    expect(eblAfterReload?.data.shuntRouting).toBe('internal');

    // Echte ungültige Werte werden weiterhin gemäß Regel N verworfen
    const badEbl = migrated.nodes?.find((n) => n.id === 'ebl-bad');
    expect(badEbl?.data).not.toHaveProperty('trennrelaisMode');
    expect(badEbl?.data).not.toHaveProperty('shuntRouting');
  });
});
