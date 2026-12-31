import { describe, expect, it } from 'vitest';
import {
  acEndpointRole,
  buildAcSystem,
  findAcBackfeedFindings,
  isInterlockedTransferSwitch,
  isShoreOnlyConsumer230v,
  resolveAcSourceForLoad,
} from './acSystem';
import type { Edge, Node } from '../domain/graph';
import {
  AC_BATTERY_CHARGER_AC_TARGET_HANDLES,
  INVERTER_AC_SOURCE_HANDLES,
  INVERTER_AC_TARGET_HANDLES,
} from '../domain/handleDomains';

const node = (id: string, type: string, data: Record<string, unknown> = {}): Node => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label: id, ...data },
});

const acEdge = (id: string, source: string, target: string, handles?: Partial<Edge>): Edge => ({
  id,
  source,
  target,
  sourceHandle: 'plus',
  targetHandle: 'plus',
  data: { edgeDomain: 'AC_230V' },
  ...handles,
});

describe('V2-AC — mehrere Quellen, Kreise und Verbraucher', () => {
  describe('acEndpointRole — Rollen kommen aus der Handle-Tabelle', () => {
    it('Landstrom speist immer ein, 230-V-Verbraucher verbrauchen immer', () => {
      expect(acEndpointRole('shorePower', 'plus', 'source')).toBe('emit');
      expect(acEndpointRole('consumer230v', 'plus', 'target')).toBe('consume');
    });

    it('der Wechselrichter ist an seinem Eingang Verbraucher und am Ausgang Quelle', () => {
      for (const handle of INVERTER_AC_TARGET_HANDLES) {
        expect(acEndpointRole('inverter', handle, 'target')).toBe('consume');
      }
      for (const handle of INVERTER_AC_SOURCE_HANDLES) {
        expect(acEndpointRole('inverter', handle, 'source')).toBe('emit');
      }
      expect(acEndpointRole('inverter', 'minus', 'source')).toBe('pass');
    });

    it('AC-Ladegerät verbraucht nur an seinem AC-Eingang', () => {
      expect(AC_BATTERY_CHARGER_AC_TARGET_HANDLES).toContain('ac_in');
      for (const handle of AC_BATTERY_CHARGER_AC_TARGET_HANDLES) {
        expect(acEndpointRole('acBatteryCharger', handle, 'target')).toBe('consume');
      }
      expect(acEndpointRole('acBatteryCharger', 'plus', 'source')).toBe('pass');
      expect(acEndpointRole('acBatteryCharger', 'minus', 'source')).toBe('pass');
    });

    it('transferSwitch: Eingänge verbrauchen, ac_out emittiert für source und target', () => {
      expect(acEndpointRole('transferSwitch', 'ac_shore_in', 'target')).toBe('consume');
      expect(acEndpointRole('transferSwitch', 'ac_inv_in', 'target')).toBe('consume');
      expect(acEndpointRole('transferSwitch', 'ac_out', 'source')).toBe('emit');
      expect(acEndpointRole('transferSwitch', 'ac_out', 'target')).toBe('emit');
      expect(acEndpointRole('transferSwitch', 'ac_shore_in', 'source')).toBe('pass');
      expect(acEndpointRole('transferSwitch', null, 'target')).toBe('pass');
    });

    it('alles andere leitet nur durch', () => {
      expect(acEndpointRole('busbar', 'plus', 'source')).toBe('pass');
      expect(acEndpointRole(undefined, null, 'source')).toBe('pass');
    });
  });

  it('erkennt Quellen und Lasten eines Plans', () => {
    const model = buildAcSystem(
      [
        node('shore', 'shorePower'),
        node('inv', 'inverter'),
        node('tv', 'consumer230v'),
        node('lader', 'acBatteryCharger'),
        node('batt', 'battery'),
      ],
      []
    );
    expect(model.sources.map((source) => source.id)).toEqual(['inv', 'shore']);
    expect(model.sources.find((source) => source.id === 'inv')?.kind).toBe('inverter');
    expect(model.loads.map((load) => load.id)).toEqual(['inv', 'lader', 'tv']);
  });

  // Der Kern des Befundes: Landstrom → Wechselrichter → Steckdose ist NICHT
  // ein Kreis mit zwei Quellen, sondern zwei Kreise.
  it('trennt Eingangs- und Ausgangskreis des Wechselrichters', () => {
    const model = buildAcSystem(
      [node('shore', 'shorePower'), node('inv', 'inverter'), node('tv', 'consumer230v')],
      [
        acEdge('e1', 'shore', 'inv', { targetHandle: 'ac_in' }),
        acEdge('e2', 'inv', 'tv', { sourceHandle: 'plus' }),
      ]
    );
    expect(model.circuits.map((circuit) => circuit.id)).toEqual(['ac:inv', 'ac:shore']);
    expect(model.circuits.find((c) => c.id === 'ac:shore')?.loadIds).toEqual(['inv']);
    expect(model.circuits.find((c) => c.id === 'ac:inv')?.loadIds).toEqual(['tv']);
    expect(model.sourceOfLoad.get('tv')).toBe('inv');
    expect(model.sourceOfLoad.get('inv')).toBe('shore');
    expect(model.conflicts).toEqual([]);
  });

  it('zwei Quellen auf einem Verbraucher sind ein Konflikt, keine Zuordnung', () => {
    const model = buildAcSystem(
      [node('shore', 'shorePower'), node('inv', 'inverter'), node('tv', 'consumer230v')],
      [acEdge('e1', 'shore', 'tv'), acEdge('e2', 'inv', 'tv')]
    );
    expect(model.sourceOfLoad.get('tv')).toBeNull();
    const conflict = model.conflicts.find((entry) => entry.loadId === 'tv');
    expect(conflict?.kind).toBe('multiple-sources');
    expect(conflict?.sourceIds).toEqual(['inv', 'shore']);
    expect(resolveAcSourceForLoad('tv', model)).toBeUndefined();
  });

  it('ausdrückliche Zuordnung (acSourceId) wählt eine Quelle vor der Verdrahtung, überdeckt aber keine physische Paralleleinspeisung', () => {
    const unwired = buildAcSystem(
      [
        node('shore', 'shorePower'),
        node('inv', 'inverter'),
        node('tv', 'consumer230v', { acSourceId: 'inv' }),
      ],
      []
    );
    expect(unwired.sourceOfLoad.get('tv')).toBe('inv');
    expect(resolveAcSourceForLoad('tv', unwired)).toBe('inv');
    expect(unwired.conflicts.some((entry) => entry.loadId === 'tv')).toBe(false);

    const dualWired = buildAcSystem(
      [
        node('shore', 'shorePower'),
        node('inv', 'inverter'),
        node('tv', 'consumer230v', { acSourceId: 'inv' }),
      ],
      [acEdge('e1', 'shore', 'tv'), acEdge('e2', 'inv', 'tv')]
    );
    expect(dualWired.sourceOfLoad.get('tv')).toBeNull();
    expect(resolveAcSourceForLoad('tv', dualWired)).toBeUndefined();
    const conflict = dualWired.conflicts.find((entry) => entry.loadId === 'tv');
    expect(conflict?.kind).toBe('multiple-sources');
    expect(conflict?.sourceIds).toEqual(['inv', 'shore']);
  });

  it('eine Zuordnung auf eine nicht existierende Quelle wird gemeldet, nicht ignoriert', () => {
    const model = buildAcSystem(
      [node('shore', 'shorePower'), node('tv', 'consumer230v', { acSourceId: 'gibt-es-nicht' })],
      [acEdge('e1', 'shore', 'tv')]
    );
    expect(model.conflicts[0]?.kind).toBe('unknown-source-reference');
    expect(model.sourceOfLoad.get('tv')).toBeNull();
    // Ein falscher Verweis wird NICHT durch die einzige Quelle „repariert".
    expect(resolveAcSourceForLoad('tv', model)).toBeUndefined();
  });

  it('ein unverbundener 230-V-Verbraucher ist ein Befund', () => {
    const model = buildAcSystem([node('shore', 'shorePower'), node('tv', 'consumer230v')], []);
    expect(model.conflicts.find((entry) => entry.loadId === 'tv')?.kind).toBe('no-source');
    // „Noch nicht verdrahtet" ist kein Zuordnungskonflikt: Bei genau EINER
    // Quelle im Plan ist die Zuordnung eindeutig — AutoWire darf verbinden.
    expect(resolveAcSourceForLoad('tv', model)).toBe('shore');
  });

  it('ein Wechselrichter ohne Landstrom ist der Normalfall, kein Konflikt', () => {
    const model = buildAcSystem(
      [node('inv', 'inverter'), node('tv', 'consumer230v')],
      [acEdge('e1', 'inv', 'tv')]
    );
    expect(model.conflicts).toEqual([]);
    expect(model.sourceOfLoad.get('tv')).toBe('inv');
  });

  it('Verteiler (FI, Sicherung) gehören zum Kreis, nicht zu den Lasten', () => {
    const model = buildAcSystem(
      [node('shore', 'shorePower'), node('fi', 'fuse'), node('tv', 'consumer230v')],
      [acEdge('e1', 'shore', 'fi'), acEdge('e2', 'fi', 'tv')]
    );
    const circuit = model.circuits[0]!;
    expect(circuit.distributionIds).toEqual(['fi']);
    expect(circuit.loadIds).toEqual(['tv']);
  });

  it('DC-Kanten gehören nicht ins AC-Modell', () => {
    const model = buildAcSystem(
      [node('inv', 'inverter'), node('busbar', 'busbar'), node('tv', 'consumer230v')],
      [{ ...acEdge('e1', 'busbar', 'inv'), data: { edgeDomain: 'DC_12V' } }]
    );
    expect(model.circuits.find((c) => c.id === 'ac:inv')?.loadIds).toEqual([]);
  });

  it('erkennt AC-Kanten ohne gespeicherte Domäne an den Handles', () => {
    const model = buildAcSystem(
      [node('shore', 'shorePower'), node('tv', 'consumer230v')],
      [{ id: 'e1', source: 'shore', target: 'tv', sourceHandle: 'plus', targetHandle: 'plus' }]
    );
    expect(model.sourceOfLoad.get('tv')).toBe('shore');
  });

  it('resolveAcSourceForLoad entscheidet nur, wenn es eindeutig ist', () => {
    const single = buildAcSystem([node('inv', 'inverter'), node('neu', 'consumer230v')], []);
    // Genau eine Quelle im Plan ⇒ eindeutig, auch ohne Verdrahtung.
    expect(resolveAcSourceForLoad('neu', single)).toBe('inv');

    const many = buildAcSystem(
      [node('inv', 'inverter'), node('shore', 'shorePower'), node('neu', 'consumer230v')],
      []
    );
    expect(resolveAcSourceForLoad('neu', many)).toBeUndefined();
  });

  it('ist reihenfolgeunabhängig (Determinismus)', () => {
    const nodes = [node('shore', 'shorePower'), node('inv', 'inverter'), node('tv', 'consumer230v')];
    const edges = [acEdge('e1', 'shore', 'inv', { targetHandle: 'ac_in' }), acEdge('e2', 'inv', 'tv')];
    const forward = buildAcSystem(nodes, edges);
    const backward = buildAcSystem([...nodes].reverse(), [...edges].reverse());
    expect(JSON.stringify(backward.circuits)).toBe(JSON.stringify(forward.circuits));
    expect(JSON.stringify(backward.sources)).toBe(JSON.stringify(forward.sources));
    expect([...backward.sourceOfLoad.entries()].sort()).toEqual([...forward.sourceOfLoad.entries()].sort());
  });

  describe('Kombi-Wechselrichter & Netzvorrangschaltung (transferSwitch)', () => {
    it('MultiPlus mit hasTransferSwitch: Landstrom → ac_in → 230-V-Last erzeugt keinen multiple-sources-Konflikt', () => {
      const model = buildAcSystem(
        [
          node('shore', 'shorePower'),
          node('mp', 'inverter', { hasTransferSwitch: true, transferSwitchAmps: 16, chargerAmps: 70 }),
          node('tv', 'consumer230v'),
        ],
        [
          acEdge('e1', 'shore', 'mp', { targetHandle: 'ac_in' }),
          acEdge('e2', 'mp', 'tv', { sourceHandle: 'plus' }),
        ]
      );
      expect(model.conflicts).toEqual([]);
      expect(model.sourceOfLoad.get('tv')).toBe('mp');
      expect(model.sourceOfLoad.get('mp')).toBe('shore');
    });

    it('Landstrom + reiner WR über verriegelte Netzvorrangschaltung (transferSwitch) → 230-V-Last: 0 Konflikte', () => {
      const model = buildAcSystem(
        [
          node('shore', 'shorePower'),
          node('inv', 'inverter'),
          node('ats', 'transferSwitch', { transferSwitchAmps: 16, interlocked: true }),
          node('tv', 'consumer230v'),
        ],
        [
          acEdge('e1', 'shore', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_shore_in' }),
          acEdge('e2', 'inv', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_inv_in' }),
          acEdge('e3', 'ats', 'tv', { sourceHandle: 'ac_out', targetHandle: 'plus' }),
        ]
      );
      expect(model.conflicts).toEqual([]);
      expect(model.sources.find((s) => s.id === 'ats')?.kind).toBe('transfer-switch');
      expect(model.sourceOfLoad.get('tv')).toBe('ats');
      expect(resolveAcSourceForLoad('tv', model)).toBe('ats');
    });

    it('Umgehung der Netzvorrangschaltung (direkte Paralleleinspeisung) meldet weiterhin multiple-sources', () => {
      const model = buildAcSystem(
        [
          node('shore', 'shorePower'),
          node('inv', 'inverter'),
          node('ats', 'transferSwitch', { transferSwitchAmps: 16, interlocked: true }),
          node('tv', 'consumer230v'),
        ],
        [
          acEdge('e1', 'shore', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_shore_in' }),
          acEdge('e2', 'ats', 'tv', { sourceHandle: 'ac_out', targetHandle: 'plus' }),
          acEdge('e3', 'inv', 'tv', { sourceHandle: 'plus', targetHandle: 'plus' }),
        ]
      );
      const conflict = model.conflicts.find((c) => c.loadId === 'tv');
      expect(conflict?.kind).toBe('multiple-sources');
      expect(conflict?.sourceIds).toEqual(['ats', 'inv']);
    });

    it('nicht verriegelte Netzvorrangschaltung (interlocked: false oder fehlend) meldet multiple-sources (fail-closed)', () => {
      expect(isInterlockedTransferSwitch(node('ats-true', 'transferSwitch', { interlocked: true }))).toBe(
        true
      );
      expect(isInterlockedTransferSwitch(node('ats-false', 'transferSwitch', { interlocked: false }))).toBe(
        false
      );
      expect(isInterlockedTransferSwitch(node('ats-omitted', 'transferSwitch', {}))).toBe(false);

      for (const atsData of [{ transferSwitchAmps: 16, interlocked: false }, { transferSwitchAmps: 16 }]) {
        const model = buildAcSystem(
          [
            node('shore', 'shorePower'),
            node('inv', 'inverter'),
            node('ats', 'transferSwitch', atsData),
            node('tv', 'consumer230v'),
          ],
          [
            acEdge('e1', 'shore', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_shore_in' }),
            acEdge('e2', 'inv', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_inv_in' }),
            acEdge('e3', 'ats', 'tv', { sourceHandle: 'ac_out', targetHandle: 'plus' }),
          ]
        );
        const conflict = model.conflicts.find((c) => c.loadId === 'tv');
        expect(conflict?.kind).toBe('multiple-sources');
        expect(conflict?.sourceIds).toEqual(['inv', 'shore']);
      }
    });

    it('findAcBackfeedFindings erkennt parallele Lasten, Verteiler und direkte Quell-Kopplung, lässt aber verriegelte ATS & Kombi-WR passieren', () => {
      // Direkte Paralleleinspeisung auf shared AC-Verteiler (ohne Last)
      const sharedBusFindings = findAcBackfeedFindings(
        [node('shore', 'shorePower'), node('inv', 'inverter'), node('bus', 'fuse')],
        [acEdge('e1', 'shore', 'bus'), acEdge('e2', 'inv', 'bus')]
      );
      expect(sharedBusFindings).toEqual([
        { nodeId: 'bus', nodeLabel: 'bus', kind: 'distribution', sourceIds: ['inv', 'shore'] },
      ]);

      // Verriegelte ATS: 0 Befunde
      const validAtsFindings = findAcBackfeedFindings(
        [
          node('shore', 'shorePower'),
          node('inv', 'inverter'),
          node('ats', 'transferSwitch', { transferSwitchAmps: 16, interlocked: true }),
          node('tv', 'consumer230v'),
        ],
        [
          acEdge('e1', 'shore', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_shore_in' }),
          acEdge('e2', 'inv', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_inv_in' }),
          acEdge('e3', 'ats', 'tv', { sourceHandle: 'ac_out', targetHandle: 'plus' }),
        ]
      );
      expect(validAtsFindings).toEqual([]);

      // Kombi-Wechselrichter (shore → ac_in → tv): 0 Befunde
      const validCombiFindings = findAcBackfeedFindings(
        [
          node('shore', 'shorePower'),
          node('mp', 'inverter', { hasTransferSwitch: true }),
          node('tv', 'consumer230v'),
        ],
        [
          acEdge('e1', 'shore', 'mp', { targetHandle: 'ac_in' }),
          acEdge('e2', 'mp', 'tv', { sourceHandle: 'plus' }),
        ]
      );
      expect(validCombiFindings).toEqual([]);
    });

    it('meldet Backfeed bei zwei Quellen auf derselben ATS-Eingangsklemme (ac_shore_in, ac_inv_in direkt & über getrennte Sicherungen)', () => {
      const baseNodes = [
        node('shore', 'shorePower'),
        node('inv', 'inverter'),
        node('ats', 'transferSwitch', { transferSwitchAmps: 16, interlocked: true }),
        node('tv', 'consumer230v'),
      ];

      // 1. Zwei Quellen direkt auf ats:ac_shore_in
      const sharedShoreIn = findAcBackfeedFindings(baseNodes, [
        acEdge('e1', 'shore', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_shore_in' }),
        acEdge('e2', 'inv', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_shore_in' }),
        acEdge('e3', 'ats', 'tv', { sourceHandle: 'ac_out', targetHandle: 'plus' }),
      ]);
      expect(sharedShoreIn).toEqual([
        { nodeId: 'ats', nodeLabel: 'ats', kind: 'distribution', sourceIds: ['inv', 'shore'] },
      ]);

      // 2. Zwei Quellen direkt auf ats:ac_inv_in
      const sharedInvInDirect = findAcBackfeedFindings(baseNodes, [
        acEdge('e1', 'shore', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_inv_in' }),
        acEdge('e2', 'inv', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_inv_in' }),
        acEdge('e3', 'ats', 'tv', { sourceHandle: 'ac_out', targetHandle: 'plus' }),
      ]);
      expect(sharedInvInDirect).toEqual([
        { nodeId: 'ats', nodeLabel: 'ats', kind: 'distribution', sourceIds: ['inv', 'shore'] },
      ]);

      // 3. Zwei Quellen über getrennte Sicherungen auf ats:ac_inv_in
      const fuseNodes = [...baseNodes, node('f1', 'fuse'), node('f2', 'fuse')];
      const fuseEdges = [
        acEdge('e1', 'shore', 'f1', { sourceHandle: 'plus', targetHandle: 'plus' }),
        acEdge('e2', 'f1', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_inv_in' }),
        acEdge('e3', 'inv', 'f2', { sourceHandle: 'plus', targetHandle: 'plus' }),
        acEdge('e4', 'f2', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_inv_in' }),
        acEdge('e5', 'ats', 'tv', { sourceHandle: 'ac_out', targetHandle: 'plus' }),
      ];
      const sharedInvViaFuses = findAcBackfeedFindings(fuseNodes, fuseEdges);
      expect(sharedInvViaFuses).toEqual([
        { nodeId: 'ats', nodeLabel: 'ats', kind: 'distribution', sourceIds: ['inv', 'shore'] },
      ]);

      // Determinismus bei umgekehrter Knoten-/Kantenreihenfolge
      expect(findAcBackfeedFindings([...fuseNodes].reverse(), [...fuseEdges].reverse())).toEqual(
        sharedInvViaFuses
      );
    });

    it('meldet Backfeed bei Rückspeisung einer externen Quelle auf ats:ac_out und gruppiert fehlende/unbekannte Zielhandles fail-closed', () => {
      const baseNodes = [
        node('shore', 'shorePower'),
        node('inv', 'inverter'),
        node('ats', 'transferSwitch', { transferSwitchAmps: 16, interlocked: true }),
        node('tv', 'consumer230v'),
      ];

      // 1. Externe Quelle direkt auf ats:ac_out (beide Quellen speisen sich gegenseitig zurück)
      const acOutBackfeed = findAcBackfeedFindings(baseNodes, [
        acEdge('e1', 'shore', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_out' }),
      ]);
      expect(acOutBackfeed).toEqual([
        { nodeId: 'ats', nodeLabel: 'ats', kind: 'source', sourceIds: ['ats', 'shore'] },
        { nodeId: 'shore', nodeLabel: 'shore', kind: 'source', sourceIds: ['ats', 'shore'] },
      ]);

      // 2. Externe Quelle über Sicherung auf ats:ac_out
      const viaFuse = findAcBackfeedFindings(
        [...baseNodes, node('f1', 'fuse')],
        [
          acEdge('e1', 'inv', 'f1', { sourceHandle: 'plus', targetHandle: 'plus' }),
          acEdge('e2', 'f1', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_out' }),
        ]
      );
      expect(viaFuse).toEqual([
        { nodeId: 'f1', nodeLabel: 'f1', kind: 'distribution', sourceIds: ['ats', 'inv'] },
      ]);

      // 3. Fehlende oder unbekannte Zielhandles an verriegelter ATS → gemeinsamer Fail-Closed-Bucket
      const unknownHandles = findAcBackfeedFindings(baseNodes, [
        acEdge('e1', 'shore', 'ats', { sourceHandle: 'plus', targetHandle: null }),
        acEdge('e2', 'inv', 'ats', { sourceHandle: 'plus', targetHandle: 'mystery_port' }),
      ]);
      expect(unknownHandles).toEqual([
        { nodeId: 'ats', nodeLabel: 'ats', kind: 'distribution', sourceIds: ['inv', 'shore'] },
      ]);

      // 4. Keine Falschmeldung, wenn EINE einzelne Quelle beide Eingänge speist
      const singleSourceBothInputs = findAcBackfeedFindings(baseNodes, [
        acEdge('e1', 'shore', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_shore_in' }),
        acEdge('e2', 'shore', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_inv_in' }),
        acEdge('e3', 'ats', 'tv', { sourceHandle: 'ac_out', targetHandle: 'plus' }),
      ]);
      expect(singleSourceBothInputs).toEqual([]);
    });
  });

  describe('isShoreOnlyConsumer230v — reine Landstrom-Lasten von Batteriebedarf trennen', () => {
    it('erkennt direkte Landstrom-Verdrahtung und explizite acSourceId auf shorePower', () => {
      const directNodes = [node('shore', 'shorePower'), node('heater', 'consumer230v', { watts: 2000 })];
      const directEdges = [acEdge('e1', 'shore', 'heater')];
      expect(isShoreOnlyConsumer230v('heater', directNodes, directEdges)).toBe(true);
      expect(isShoreOnlyConsumer230v('shore', directNodes, directEdges)).toBe(false);

      // Explizite acSourceId auf shorePower bleibt rein landstromgespeist, selbst wenn ein WR im Plan existiert
      const explicitNodes = [
        node('shore', 'shorePower'),
        node('inv', 'inverter'),
        node('heater', 'consumer230v', { watts: 2000, acSourceId: 'shore' }),
      ];
      expect(isShoreOnlyConsumer230v('heater', explicitNodes, [])).toBe(true);

      // Einzelne AC-Quelle im Plan = shorePower → unverdrahtete Last eindeutig Landstrom
      expect(isShoreOnlyConsumer230v('heater', directNodes, [])).toBe(true);
    });

    it('trennt gemischte Pläne (Landstrom-Kreis + WR-Kreis) und behält mehrdeutige/konfliktbehaftete Lasten konservativ im Batteriebedarf', () => {
      const nodes = [
        node('shore', 'shorePower'),
        node('inv', 'inverter'),
        node('boiler', 'consumer230v', { watts: 1200 }),
        node('coffee', 'consumer230v', { watts: 1000 }),
        node('unassigned', 'consumer230v', { watts: 500 }),
      ];
      const edges = [
        acEdge('e1', 'shore', 'boiler'),
        acEdge('e2', 'shore', 'inv', { targetHandle: 'ac_in' }),
        acEdge('e3', 'inv', 'coffee', { sourceHandle: 'plus' }),
      ];

      expect(isShoreOnlyConsumer230v('boiler', nodes, edges)).toBe(true);
      expect(isShoreOnlyConsumer230v('coffee', nodes, edges)).toBe(false);
      // Unverdrahtet bei zwei AC-Quellen → mehrdeutig → konservativ false (Regel M)
      expect(isShoreOnlyConsumer230v('unassigned', nodes, edges)).toBe(false);
      // Ohne jede AC-Quelle im Plan → konservativ false
      expect(isShoreOnlyConsumer230v('unassigned', [node('unassigned', 'consumer230v')], [])).toBe(false);
    });

    it('bleibt konservativ false bei Paralleleinspeisung, physischer WR-Leitung trotz acSourceId und Kombi-WR', () => {
      // Paralleleinspeisung (shore + inv direkt auf Last)
      const dualNodes = [node('shore', 'shorePower'), node('inv', 'inverter'), node('tv', 'consumer230v')];
      const dualEdges = [acEdge('e1', 'shore', 'tv'), acEdge('e2', 'inv', 'tv')];
      expect(isShoreOnlyConsumer230v('tv', dualNodes, dualEdges)).toBe(false);

      // Physisch am WR verdrahtet, auch wenn acSourceId logisch auf shore zeigt
      const mismatchNodes = [
        node('shore', 'shorePower'),
        node('inv', 'inverter'),
        node('tv', 'consumer230v', { acSourceId: 'shore' }),
      ];
      expect(isShoreOnlyConsumer230v('tv', mismatchNodes, [acEdge('e1', 'inv', 'tv')])).toBe(false);

      // Kombi-WR (hasTransferSwitch) kann im Autarkiebetrieb aus der Batterie speisen
      const combiNodes = [
        node('shore', 'shorePower'),
        node('mp', 'inverter', { hasTransferSwitch: true }),
        node('tv', 'consumer230v'),
      ];
      const combiEdges = [
        acEdge('e1', 'shore', 'mp', { targetHandle: 'ac_in' }),
        acEdge('e2', 'mp', 'tv', { sourceHandle: 'plus' }),
      ];
      expect(isShoreOnlyConsumer230v('tv', combiNodes, combiEdges)).toBe(false);
    });

    it('prüft verriegelte Netzvorrangschaltung (ATS) anhand ihrer tatsächlichen Eingangs-Quellen', () => {
      const baseNodes = [
        node('shore', 'shorePower'),
        node('inv', 'inverter'),
        node('ats', 'transferSwitch', { transferSwitchAmps: 16, interlocked: true }),
        node('socket', 'consumer230v', { watts: 1500 }),
      ];

      // ATS mit Landstrom + WR → kann aus Batterie speisen → false
      expect(
        isShoreOnlyConsumer230v('socket', baseNodes, [
          acEdge('e1', 'shore', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_shore_in' }),
          acEdge('e2', 'inv', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_inv_in' }),
          acEdge('e3', 'ats', 'socket', { sourceHandle: 'ac_out', targetHandle: 'plus' }),
        ])
      ).toBe(false);

      // ATS mit ausschließlich Landstrom am Eingang → true
      expect(
        isShoreOnlyConsumer230v('socket', baseNodes, [
          acEdge('e1', 'shore', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_shore_in' }),
          acEdge('e3', 'ats', 'socket', { sourceHandle: 'ac_out', targetHandle: 'plus' }),
        ])
      ).toBe(true);

      // ATS ohne verdrahtete Eingänge → fail-closed false
      expect(
        isShoreOnlyConsumer230v('socket', baseNodes, [
          acEdge('e3', 'ats', 'socket', { sourceHandle: 'ac_out', targetHandle: 'plus' }),
        ])
      ).toBe(false);

      // ATS mit Powerstation am Eingang → false
      const psNodes = [
        node('shore', 'shorePower'),
        node('ps', 'powerstation'),
        node('ats', 'transferSwitch', { transferSwitchAmps: 16, interlocked: true }),
        node('socket', 'consumer230v', { watts: 1500 }),
      ];
      expect(
        isShoreOnlyConsumer230v('socket', psNodes, [
          acEdge('e1', 'shore', 'ats', { sourceHandle: 'plus', targetHandle: 'ac_shore_in' }),
          acEdge('e2', 'ps', 'ats', { sourceHandle: 'ac_out', targetHandle: 'ac_inv_in' }),
          acEdge('e3', 'ats', 'socket', { sourceHandle: 'ac_out', targetHandle: 'plus' }),
        ])
      ).toBe(false);
    });
  });
});
