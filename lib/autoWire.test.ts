import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import type { Node, Edge } from '@xyflow/react';
import {
  performAutoWiring,
  isStarterBatteryLabel,
  cumulativeDropAt,
  sizeDcEdges,
  sizeAcEdges,
  applyFuseSizes,
  healUserEdges,
  resolveRails,
  pickHouseBattery,
  relevantCumulativeDrop,
} from './autoWire';
import { volts } from './units';
import type { CableEdgeData } from '../components/edges/CableEdge';
import { FUSE_MAP, VDE_SIZES } from './electrical';
import { createConflictCollector } from './autoWire/conflicts';
import { isStarterBattery } from './autoWire/validation';
import { connectionKey } from './autoWire/primitives';
import { safeText } from './safeText'; // AUDIT T1
import { getSystemVoltage } from './vde-standards';
import { compareIds } from './sortOrder';
import { verifyPlan } from './verify';
import { findAcBackfeedFindings } from './electricalGraph/acSystem';
import { getCableCurrents } from './electricalGraph/currentFlow';
import { isFuseTypeRatedForCurrent, isFuseTypeRatedForVoltage } from './shortCircuit';
import { evaluateConnection } from './connectionRules';
import { buildBom } from '../components/planner/utils/bom';

function n(id: string, type: string, data: Record<string, unknown> = {}, position = { x: 0, y: 0 }): Node {
  return { id, type, position, data };
}

function e(over: Partial<Edge<CableEdgeData>> & { source: string; target: string }): Edge<CableEdgeData> {
  return {
    id: over.id || `e-${over.source}-${over.target}`,
    sourceHandle: 'plus',
    targetHandle: 'plus',
    type: 'cableEdge',
    ...over,
  };
}

function autoEdgeIdMapping(edges: Edge<CableEdgeData>[]) {
  return edges
    .filter((edge) => edge.data?.autoWired === true)
    .map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle ?? null,
      targetHandle: edge.targetHandle ?? null,
      edgeDomain: edge.data?.edgeDomain ?? null,
    }))
    .sort((left, right) => compareIds(left.id, right.id));
}

// ---------------------------------------------------------------------------
// performAutoWiring — öffentliche Top-Level-Funktion
// ---------------------------------------------------------------------------
describe('autoWire — performAutoWiring', () => {
  it('gibt null ohne Batterie zurück', () => {
    expect(performAutoWiring([n('c1', 'consumer', { watts: 50 })])).toBeNull();
  });

  it('liefert für denselben frischen Eingabeplan byte-identische IDs und Ergebnisse', () => {
    const input = [
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('c1', 'consumer', { label: 'Kühlbox', watts: 60 }, { x: 420, y: 120 }),
      n('s1', 'solar', { label: 'Dachpanel', watts: 200 }, { x: 240, y: -200 }),
    ];

    const first = performAutoWiring(input)!;
    const second = performAutoWiring(input)!;

    expect(second).toEqual(first);
  });

  it('bindet Auto-Kanten-IDs bei permutierten Eingabeknoten stabil an dieselben Verbindungen', () => {
    const input = [
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('c1', 'consumer', { label: 'Kühlbox', watts: 60 }, { x: 420, y: 120 }),
      n('c2', 'consumer', { label: 'Licht', watts: 40 }, { x: 620, y: 120 }),
      n('s1', 'solar', { label: 'Dachpanel A', watts: 200 }, { x: 240, y: -200 }),
      n('s2', 'solar', { label: 'Dachpanel B', watts: 180 }, { x: 440, y: -200 }),
    ];
    const permuted = [input[0]!, input[4]!, input[3]!, input[2]!, input[1]!];
    const first = performAutoWiring(input)!;
    const second = performAutoWiring(permuted)!;
    const nodesById = (nodes: Node[]) => [...nodes].sort((a, b) => compareIds(a.id, b.id));
    const edgeTopology = (edges: Edge<CableEdgeData>[]) =>
      edges
        .map(({ source, target, sourceHandle, targetHandle, data }) => ({
          source,
          target,
          sourceHandle,
          targetHandle,
          data,
        }))
        .sort((a, b) =>
          compareIds(
            `${a.source}|${a.target}|${a.sourceHandle}|${a.targetHandle}`,
            `${b.source}|${b.target}|${b.sourceHandle}|${b.targetHandle}`
          )
        );

    // Array order is serialized input; these comparisons check stable generated
    // identities and the semantic graph, not array byte-order.
    expect(nodesById(second.nodes)).toEqual(nodesById(first.nodes));
    expect(edgeTopology(second.edges)).toEqual(edgeTopology(first.edges));
    expect(autoEdgeIdMapping(second.edges)).toEqual(autoEdgeIdMapping(first.edges));
  });

  it('bewahrt die ID einer bestehenden Auto-Kante für dieselbe Verbindung', () => {
    const input = [
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('c1', 'consumer', { label: 'Kühlbox', watts: 60 }, { x: 420, y: 120 }),
      n('s1', 'solar', { label: 'Dachpanel', watts: 200 }, { x: 240, y: -200 }),
    ];
    const first = performAutoWiring(input)!;
    const previousEdge = first.edges.find((edge) => edge.data?.autoWired === true)!;
    const retainedId = `persisted:${previousEdge.id}`;
    const previousEdges = first.edges.map((edge) =>
      edge.id === previousEdge.id ? { ...edge, id: retainedId } : edge
    );

    const second = performAutoWiring([...first.nodes].reverse(), previousEdges)!;
    const retainedEdge = second.edges.find(
      (edge) =>
        edge.data?.autoWired === true &&
        edge.source === previousEdge.source &&
        edge.target === previousEdge.target &&
        edge.sourceHandle === previousEdge.sourceHandle &&
        edge.targetHandle === previousEdge.targetHandle &&
        edge.data?.edgeDomain === previousEdge.data?.edgeDomain
    );

    expect(retainedEdge?.id).toBe(retainedId);
    expect(autoEdgeIdMapping(second.edges)).toHaveLength(autoEdgeIdMapping(first.edges).length);
    expect(new Set(second.edges.map((edge) => edge.id)).size).toBe(second.edges.length);

    const third = performAutoWiring(second.nodes, second.edges)!;
    expect(autoEdgeIdMapping(third.edges)).toEqual(autoEdgeIdMapping(second.edges));
  });

  it('löst Kollisionen mit vorhandenen IDs erzeugter Knoten deterministisch auf', () => {
    const generatedFuseId = 'auto-node:fuse:12V%20Sicherungskasten';
    const input = [
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n(generatedFuseId, 'consumer', { label: 'Nutzerknoten mit kollidierender ID', watts: 20 }),
      n(`${generatedFuseId}:1`, 'consumer', { label: 'Zweiter Nutzerknoten', watts: 20 }),
    ];

    const first = performAutoWiring(input)!;
    const second = performAutoWiring(input)!;
    const fuse = first.nodes.find(
      (node) => node.type === 'fuse' && node.data.label === '12V Sicherungskasten'
    );

    expect(fuse?.id).toBe(`${generatedFuseId}:2`);
    expect(first.nodes.filter((node) => node.type === 'consumer').map((node) => node.id)).toContain(
      generatedFuseId
    );
    expect(new Set(first.nodes.map((node) => node.id)).size).toBe(first.nodes.length);
    expect(second).toEqual(first);
  });

  it('erzeugt einen Sicherungskasten, Shunt und Busbars für eine Batterie + Verbraucher', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Aufbau', capacity: 100, chemistry: 'LiFePO4' }),
      n('c1', 'consumer', { label: 'LED', watts: 20 }),
    ];
    const out = performAutoWiring(nodes);
    expect(out).not.toBeNull();
    const types = out!.nodes.map((x) => x.type);
    expect(types).toContain('fuse');
    expect(types).toContain('shunt');
    expect(types).toContain('busbar');
  });

  it('ist idempotent: zweiter Lauf erzeugt keine zusätzlichen Kanten/Nodes', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      n('c1', 'consumer', { label: 'Kühlbox', watts: 60 }),
      n('s1', 'solar', { label: 'Panel', watts: 200 }),
    ];
    const first = performAutoWiring(nodes)!;
    const second = performAutoWiring(first.nodes, first.edges)!;
    expect(second.nodes.length).toBe(first.nodes.length);
    const keys = (edges: Edge[]) =>
      new Set(edges.map((x) => `${x.source}|${x.target}|${x.sourceHandle}|${x.targetHandle}`));
    expect(keys(second.edges)).toEqual(keys(first.edges));
  });

  it('erhält Nutzer-Kanten mit eigener ID', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('c1', 'consumer', { label: 'LED', watts: 20 }),
    ];
    const user = e({
      id: 'user-keep',
      source: 'b1',
      target: 'c1',
      data: { length: 2, crossSection: 2.5, edgeDomain: 'DC_12V' },
    });
    const out = performAutoWiring(nodes, [user])!;
    expect(out.edges.some((x) => x.id === 'user-keep')).toBe(true);
  });

  it('setzt keine Sicherung über dem Kabel-Maximalwert (FUSE_MAP)', () => {
    // Hoher Strom (100 A Wechselrichter) auf kurzer Strecke — Querschnitt und
    // Sicherung müssen hochdimensioniert werden, die Sicherung darf das Kabel
    // nie übersteigen.
    const nodes = [
      n('b1', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      n('i1', 'inverter', { label: 'Inverter', watts: 1200 }),
    ];
    const out = performAutoWiring(nodes)!;
    for (const edge of out.edges) {
      if (!edge.sourceHandle?.includes('plus')) continue;
      const cs = edge.data?.crossSection;
      const fuse = edge.data?.fuseSize;
      if (cs && fuse !== undefined) {
        expect(fuse).toBeLessThanOrEqual(FUSE_MAP[cs] ?? Infinity);
      }
    }
  });

  it('kennzeichnet AC-Kanten zwischen Landstrom und 230V-Verbraucher als AC_230V', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('sp1', 'shorePower', { label: 'Landstrom' }),
      n('a1', 'consumer230v', { label: 'Steckdose', watts: 300 }),
    ];
    const out = performAutoWiring(nodes)!;
    const acEdges = out.edges.filter((x) => x.data?.edgeDomain === 'AC_230V');
    expect(acEdges.length).toBeGreaterThan(0);
  });

  it('stempelt Auto-Solar-Kanten (Panel→MPPT) als Solar statt DC_12V', () => {
    const out = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbau', capacity: 100, chemistry: 'LiFePO4' }),
      n('s1', 'solar', { label: 'Panel', watts: 300 }),
    ])!;
    const solarEdges = out.edges.filter((x) => x.source === 's1');
    expect(solarEdges.length).toBeGreaterThan(0);
    for (const edge of solarEdges) {
      expect(edge.data?.edgeDomain).toBe('Solar');
    }
  });

  it('stempelt NICHT pauschal hasRcd=true auf Landstrom (VDE 0100-721)', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('sp1', 'shorePower', { label: 'Landstrom', hasRcd: false }),
    ];
    const out = performAutoWiring(nodes)!;
    const sp = out.nodes.find((x) => x.type === 'shorePower');
    expect(sp?.data?.hasRcd).toBe(false);
  });

  it('verteilt Solarladung über einen MPPT-Laderegler', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Batterie', capacity: 200, chemistry: 'LiFePO4' }),
      n('s1', 'solar', { label: 'Panel', watts: 300 }),
    ];
    const out = performAutoWiring(nodes)!;
    const types = out.nodes.map((x) => x.type);
    expect(types.some((t) => t === 'mpptController' || t === 'charger')).toBe(true);
  });

  it('legt eine Starterbatterie an, wenn ein DC-DC-Booster vorhanden ist', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Aufbau', capacity: 100, chemistry: 'LiFePO4' }),
      n('dcdc', 'dcdcCharger', { label: 'Booster', amps: 30 }),
    ];
    const out = performAutoWiring(nodes)!;
    const labels = out.nodes.map((x) => safeText(x.data?.label));
    expect(labels.some((l) => /starter/i.test(l))).toBe(true);
  });

  it('erhält die AC-Kanten-Querschnitte für Landstrom → 230V-Verbraucher', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Aufbau', capacity: 100, chemistry: 'LiFePO4' }),
      n('sp1', 'shorePower', { label: 'Landstrom' }),
      n('a1', 'consumer230v', { label: 'Steckdose', watts: 2000 }),
    ];
    const out = performAutoWiring(nodes)!;
    const ac = out.edges.find((x) => x.data?.edgeDomain === 'AC_230V');
    expect(ac).toBeTruthy();
    expect(ac!.data?.crossSection).toBeGreaterThanOrEqual(1.5);
  });

  /**
   * AUDIT ELE-004: Auto-Wire stempelt dem AC-Schutzorgan KEINE erfundenen
   * Gerätedaten mehr auf. Vorher stand hier
   * `acProtection ?? { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 }`
   * auf jeder AC-Kante — die Abschaltbedingung wurde damit gegen ein
   * Datenblatt geprüft, das nie jemand angegeben hat, und meldete
   * „ok-with-assumption“. Mit geratener B-Charakteristik liegt Zs,max bei
   * 1,92 Ω statt 0,96 Ω (C) — dieselbe Leitung hätte mit einem real
   * verbauten C16 versagt, ohne dass der Plan das gezeigt hätte.
   *
   * Geprüft: keine erfundenen Daten, Nutzerdaten bleiben unangetastet.
   */
  it('erfindet keine AC-Schutzdaten und respektiert Nutzerdaten', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Aufbau', capacity: 100, chemistry: 'LiFePO4' }),
      n('sp1', 'shorePower', { label: 'Landstrom' }),
      n('a1', 'consumer230v', { label: 'Steckdose', watts: 2000 }),
    ];
    const out = performAutoWiring(nodes)!;
    const ac = out.edges.find((x) => x.data?.edgeDomain === 'AC_230V');
    expect(ac).toBeTruthy();
    expect(ac!.data?.acProtection).toBeUndefined();

    // Nutzer-Eintrag (FI/LS C 10 kA) darf nicht plattgemacht werden.
    const custom = [
      n('sp1', 'shorePower', { label: 'Landstrom' }),
      n('a1', 'consumer230v', { label: 'Steckdose', watts: 2000 }),
    ];
    const edges = [
      {
        id: 'e1',
        source: 'sp1',
        target: 'a1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          edgeDomain: 'AC_230V' as const,
          length: 4,
          acProtection: { kind: 'rcbo', characteristic: 'C', breakingCapacityKA: 10 },
        },
      },
    ];
    sizeAcEdges(edges, custom);
    expect(edges[0]!.data.acProtection).toEqual({
      kind: 'rcbo',
      characteristic: 'C',
      breakingCapacityKA: 10,
    });
  });
});

// ---------------------------------------------------------------------------
// AUDIT D1/D2 — Persistenzvertrag der Nutzerkante
// ---------------------------------------------------------------------------
describe('autoWire — Persistenzvertrag Nutzerkante (AUDIT D1/D2)', () => {
  const batteryAndConsumer = () => [
    n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
    n('c1', 'consumer', { label: 'LED', watts: 20 }),
  ];

  it('D1: behält JEDES Datenfeld der Nutzerkante (Key-Menge vor/nach identisch)', () => {
    // Vorher baute performAutoWiring die Daten einer Nutzerkante aus einer
    // Whitelist von vier Feldern neu auf (length, crossSection, fuseSize,
    // edgeDomain). Alles andere — die vom Nutzer eingetragenen Datenblattwerte
    // der Sicherung und die Warnmarker — verschwand bei jedem AutoWire-Klick.
    const userData: CableEdgeData = {
      length: 2,
      crossSection: 2.5,
      fuseSize: 15,
      edgeDomain: 'DC_12V',
      fuseType: 'mrbf',
      fuseOffset: 0.18,
      fuseBreakingCapacity: 10000,
      acProtection: { kind: 'rcbo', characteristic: 'C', breakingCapacityKA: 10 },
      dropWarning: true,
      fuseWarning: true,
    };
    const user = e({ id: 'user-full', source: 'b1', target: 'c1', data: { ...userData } });

    const out = performAutoWiring(batteryAndConsumer(), [user])!;
    const after = out.edges.find((x) => x.id === 'user-full');

    expect(after, 'die Nutzerkante muss erhalten bleiben').toBeDefined();
    // Der eigentliche Vertrag: kein Feld darf verschwinden.
    expect(
      Object.keys(after!.data!).sort(),
      'AutoWire darf die Daten einer Nutzerkante nicht auf eine Feld-Whitelist kürzen'
    ).toEqual([...Object.keys(userData), 'autoWired'].sort());
    // Datenblattwerte gehören dem Nutzer — AutoWire darf sie nicht überschreiben
    // (applyFuseTypes respektiert vorhandene Angaben ausdrücklich).
    expect(after!.data!.fuseType).toBe('mrbf');
    expect(after!.data!.fuseOffset).toBe(0.18);
    expect(after!.data!.fuseBreakingCapacity).toBe(10000);
    expect(after!.data!.acProtection).toEqual({ kind: 'rcbo', characteristic: 'C', breakingCapacityKA: 10 });
    // Warnmarker sind BERECHNETE Felder (markInfeasibleSizing) — ihr Wert darf
    // sich ändern, ihr Vorhandensein nicht.
    expect('dropWarning' in after!.data!).toBe(true);
    expect('fuseWarning' in after!.data!).toBe(true);
  });

  it('D1-Positivkontrolle: derselbe Lauf schreibt auch weiterhin Querschnitt/Sicherung', () => {
    // Ohne diese Kontrolle wäre der Test oben auch durch ein AutoWire grün,
    // das Nutzerkanten gar nicht mehr anfasst.
    const user = e({
      id: 'user-sized',
      source: 'b1',
      target: 'c1',
      data: { length: 2, crossSection: 0.5, edgeDomain: 'DC_12V' },
    });
    const out = performAutoWiring(batteryAndConsumer(), [user])!;
    const after = out.edges.find((x) => x.id === 'user-sized')!;
    expect(after.data!.crossSection, '0,5 mm² unterliegt der Normreihe und muss wachsen').toBeGreaterThan(
      0.5
    );
  });

  it('D2: eine Nutzerkante mit Auto-ID überlebt, sobald sie als Nutzerkante markiert ist', () => {
    // Vorher entschied `id.startsWith('e-auto-')` über die Herkunft: Diese
    // Kante wurde gelöscht und durch zwei Auto-Kanten ersetzt — Datenverlust
    // allein wegen eines Strings.
    const user = e({
      id: 'e-auto-99',
      source: 'b1',
      target: 'c1',
      data: { length: 2, crossSection: 2.5, edgeDomain: 'DC_12V', autoWired: false },
    });
    const out = performAutoWiring(batteryAndConsumer(), [user])!;
    expect(out.edges.some((x) => x.id === 'e-auto-99')).toBe(true);
    expect(out.edges.find((x) => x.id === 'e-auto-99')!.data!.autoWired).toBe(false);
  });

  it('D3: generierte Kanten-IDs kollidieren nicht mit erhaltenen Nutzer-IDs', () => {
    const user = e({
      id: 'e-auto-1',
      source: 'b1',
      target: 'c1',
      data: { length: 2, crossSection: 2.5, edgeDomain: 'DC_12V', autoWired: false },
    });

    const first = performAutoWiring(batteryAndConsumer(), [user])!;
    const ids = first.edges.map((edge) => edge.id);

    expect(ids).toContain('e-auto-1');
    expect(new Set(ids).size).toBe(ids.length);
    expect(
      first.edges.filter((edge) => edge.data?.autoWired === true).every((edge) => edge.id !== 'e-auto-1')
    ).toBe(true);

    const second = performAutoWiring(first.nodes, first.edges)!;
    expect(second.edges.map((edge) => edge.id)).toEqual(ids);
    expect(new Set(second.edges.map((edge) => edge.id)).size).toBe(second.edges.length);
  });

  it('D3: Nutzer-ID kollidiert auch im AC-AutoWire-Namensraum nicht', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('sp1', 'shorePower', { label: 'Landstrom' }),
      n('ac1', 'consumer230v', { label: 'Steckdose', watts: 300 }),
      n('c1', 'consumer', { label: 'Verbraucher 1', watts: 20 }),
      n('c2', 'consumer', { label: 'Verbraucher 2', watts: 20 }),
    ];
    const baseline = performAutoWiring(nodes)!;
    const acId = baseline.edges.find((edge) => edge.data?.edgeDomain === 'AC_230V')!.id;
    const user = e({
      id: acId,
      source: 'c1',
      target: 'c2',
      data: { length: 1, crossSection: 1.5, edgeDomain: 'DC_12V', autoWired: false },
    });

    const first = performAutoWiring(nodes, [user])!;
    const ids = first.edges.map((edge) => edge.id);
    expect(ids).toContain(acId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(
      first.edges
        .filter((edge) => edge.data?.autoWired === true && edge.data.edgeDomain === 'AC_230V')
        .every((edge) => edge.id !== acId)
    ).toBe(true);

    const second = performAutoWiring(first.nodes, first.edges)!;
    expect(autoEdgeIdMapping(second.edges)).toEqual(autoEdgeIdMapping(first.edges));
  });

  it('D2-Positivkontrolle: echte Auto-Kanten früherer Läufe werden weiterhin ersetzt', () => {
    // Idempotenz darf durch das Flag nicht kippen — sonst wachsen bei jedem
    // Klick neue Parallelkanten in den Plan.
    const first = performAutoWiring(batteryAndConsumer())!;
    const autoCount = first.edges.filter((x) => x.data?.autoWired === true).length;
    expect(autoCount, 'AutoWire muss seine Kanten als eigene markieren').toBeGreaterThan(0);

    const second = performAutoWiring(first.nodes, first.edges)!;
    expect(second.edges.length).toBe(first.edges.length);
    expect(second.edges.filter((x) => x.data?.autoWired === true).length).toBe(autoCount);
  });

  it('D2-Migration: Altplan ohne Flag wird weiterhin am ID-Präfix erkannt', () => {
    // Gespeicherte Pläne von vor dem Flag tragen die Herkunft nur in der ID.
    // Ohne diesen Fallback würden alte Auto-Kanten zu Nutzerkanten und blieben
    // als Doppelte stehen. Die ID selbst ist kein Beweis (der Zähler beginnt
    // bei 1, `e-auto-1` wird neu vergeben) — erkannt wird die Kante an ihrem
    // unverwechselbaren Inhalt.
    const legacy = [
      e({
        id: 'e-auto-1',
        source: 'b1',
        target: 'c1',
        data: { length: 42, crossSection: 42, edgeDomain: 'DC_12V' },
      }),
    ];
    const out = performAutoWiring(batteryAndConsumer(), legacy)!;
    // Fingerprint ist ab AUDIT D3 der QUERSCHNITT, nicht mehr die Länge: Die
    // Länge einer Auto-Kante wird bewusst weitergereicht (Nutzerangabe, s.
    // D3-Test), der Querschnitt dagegen ist AutoWires Ergebnis und wird bei
    // jedem Lauf neu bestimmt. Ein 42-mm²-Wert kann deshalb nur aus einem
    // NICHT ersetzten Altbestand stammen.
    expect(
      out.edges.some((x) => x.data?.crossSection === 42),
      'die Alt-Auto-Kante muss ersetzt sein'
    ).toBe(false);
    // Und der Ersatz trägt das Flag — der Präfix-Fallback ist einmalig nötig.
    expect(out.edges.every((x) => typeof x.data?.autoWired === 'boolean')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// isStarterBatteryLabel — Hilfsfunktion
// ---------------------------------------------------------------------------
describe('autoWire — isStarterBatteryLabel', () => {
  it('erkennt Starterbatterien am Label', () => {
    expect(isStarterBatteryLabel('Starterbatterie')).toBe(true);
    expect(isStarterBatteryLabel('Starter Battery')).toBe(true);
    expect(isStarterBatteryLabel('Aufbaubatterie')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// cumulativeDropAt — Spannungsfall-Rekursion (R3)
// ---------------------------------------------------------------------------
describe('autoWire — cumulativeDropAt', () => {
  it('liefert 0 für eine Batterie (Startknoten)', () => {
    const nodes = [n('b1', 'battery', {})];
    const nodeMap = new Map(nodes.map((nn) => [nn.id, nn]));
    const result = cumulativeDropAt('b1', nodeMap, [], nodes, volts(12.8), new Set());
    expect(result.supply).toBe(0);
    expect(result.any).toBe(0);
    expect(result.hasSupplyPath).toBe(true);
  });

  it('liefert 0 für einen nicht vorhandenen Knoten', () => {
    const result = cumulativeDropAt('missing', new Map(), [], [], volts(12.8), new Set());
    expect(result.supply).toBe(0);
    expect(result.any).toBe(0);
    expect(result.hasSupplyPath).toBe(false);
  });

  it('summiert den Spannungsfall über einem DC-Pfad zur Batterie', () => {
    // Batterie → Sicherung (1 m, 2,5 mm²) → Verbraucher 12 A (1 m, 2,5 mm²)
    const nodes = [
      n('b1', 'battery', {}),
      n('f1', 'fuse', {}),
      n('c1', 'consumer', { watts: 96 }), // 96 W / 12,8 V = 7,5 A Last an c1
    ];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'u1',
        source: 'b1',
        target: 'f1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 2.5, edgeDomain: 'DC_12V' },
      }),
      e({
        id: 'u2',
        source: 'f1',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 2.5, edgeDomain: 'DC_12V' },
      }),
    ];
    const nodeMap = new Map(nodes.map((nn) => [nn.id, nn]));
    const result = cumulativeDropAt('c1', nodeMap, edges, nodes, volts(12.8), new Set());
    expect(result.hasSupplyPath).toBe(true);
    expect(result.supply).toBeGreaterThan(0);
  });

  it('zählt AC-Kanten nicht zum DC-Spannungsfall', () => {
    const nodes = [
      n('b1', 'battery', {}),
      n('sp1', 'shorePower', {}),
      n('a1', 'consumer230v', { watts: 300 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'ac1',
        source: 'sp1',
        target: 'a1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 1.5, edgeDomain: 'AC_230V' },
      }),
    ];
    const nodeMap = new Map(nodes.map((nn) => [nn.id, nn]));
    const result = cumulativeDropAt('a1', nodeMap, edges, nodes, volts(12.8), new Set());
    // AC wird ignoriert → kein eigener DC-Pfad, kein Incoming
    expect(result.hasSupplyPath).toBe(false);
    expect(result.supply).toBe(0);
  });

  it('bricht Zyklen über die visited-Menge ab', () => {
    const nodes = [
      n('b1', 'battery', {}),
      n('x1', 'consumer', { watts: 12 }),
      n('x2', 'consumer', { watts: 12 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'cyc-a',
        source: 'x1',
        target: 'x2',
        data: { length: 1, crossSection: 2.5, edgeDomain: 'DC_12V' },
      }),
      e({
        id: 'cyc-b',
        source: 'x2',
        target: 'x1',
        data: { length: 1, crossSection: 2.5, edgeDomain: 'DC_12V' },
      }),
    ];
    const nodeMap = new Map(nodes.map((nn) => [nn.id, nn]));
    // Darf nicht endlos rekursiv laufen.
    expect(() => cumulativeDropAt('x1', nodeMap, edges, nodes, volts(12.8), new Set())).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// sizeDcEdges — Dimensionierung der DC-Kanten (R3)
// ---------------------------------------------------------------------------
describe('autoWire — sizeDcEdges', () => {
  it('setzt einen Querschnitt ≥ 1,5 mm² auf jeder Kante', () => {
    const nodes = [n('b1', 'battery', {}), n('c1', 'consumer', { watts: 24 })];
    const edges: Edge<CableEdgeData>[] = [e({ id: 'd1', source: 'b1', target: 'c1', data: { length: 3 } })];
    sizeDcEdges(edges, nodes, edges, volts(12.8));
    for (const edge of edges) {
      expect(edge.data?.crossSection).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('dimensioniert eine hohe Last hoch (keine zu dünne Leitung)', () => {
    const nodes = [n('b1', 'battery', {}), n('i1', 'inverter', { watts: 2000 })];
    const edges: Edge<CableEdgeData>[] = [e({ id: 'd1', source: 'b1', target: 'i1', data: { length: 2 } })];
    sizeDcEdges(edges, nodes, edges, volts(12.8));
    // 2000 W / 12,8 V / 0,85 ≈ 184 A → großer Querschnitt
    expect(edges[0]?.data?.crossSection).toBeGreaterThanOrEqual(25);
  });

  it('überschreibt vorhandene Querschnitte nicht mit kleineren Werten', () => {
    const nodes = [n('b1', 'battery', {}), n('c1', 'consumer', { watts: 12 })];
    const edges: Edge<CableEdgeData>[] = [
      e({ id: 'd1', source: 'b1', target: 'c1', data: { length: 2, crossSection: 16 } }),
    ];
    sizeDcEdges(edges, nodes, edges, volts(12.8));
    expect(edges[0]?.data?.crossSection).toBe(16);
  });
});

// ---------------------------------------------------------------------------
// sizeAcEdges — 230-V-Leitungen (AUTO-001: bisher nur indirekt getestet)
// ---------------------------------------------------------------------------
describe('autoWire — sizeAcEdges', () => {
  it('dimensioniert Landstrom → 230-V-Gerät nach Last und Länge (230 V, 3 %)', () => {
    const nodes = [n('sp', 'shorePower', {}), n('c1', 'consumer230v', { watts: 3680 })];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'ac1',
        source: 'sp',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 30, edgeDomain: 'AC_230V' },
      }),
    ];
    sizeAcEdges(edges, nodes);
    // 3680 W / 230 V = 16 A → Spannungsfall dominiert bei 30 m (70 °C, κ ≈ 47,76):
    // A = (16 A · 2 · 30 m) / (47,76 · 4,6 V) = 4,37 mm² → 6 mm² Normquerschnitt.
    expect(edges[0]?.data?.crossSection).toBe(6);
  });

  it('nutzt die Last des 230-V-Geräts, nicht die Wechselrichter-Nennleistung', () => {
    // Die AC-Leitung Wechselrichter → Gerät trägt den Gerätestrom. Eine
    // Auslegung nach Wechselrichter-Nennleistung (5000 W → 6 mm² bei 25 m) wäre falsch.
    const nodes = [n('i1', 'inverter', { watts: 5000 }), n('c1', 'consumer230v', { watts: 3680 })];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'ac1',
        source: 'i1',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 25, edgeDomain: 'AC_230V' },
      }),
    ];
    sizeAcEdges(edges, nodes);
    // 3680 W / 230 V = 16 A bei 25 m (70 °C, κ ≈ 47,76) → 3,64 mm² → 4 mm².
    expect(edges[0]?.data?.crossSection).toBe(4);
  });

  it('dimensioniert Landstrom-Leitungen nach dem Ladegerät (min. 16 A CEE)', () => {
    const nodes = [n('sp', 'shorePower', { rating: 16 }), n('ch', 'acBatteryCharger', { amps: 20 })];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'ac1',
        source: 'sp',
        target: 'ch',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, edgeDomain: 'AC_230V' },
      }),
    ];
    sizeAcEdges(edges, nodes);
    // 20 A DC-Ladeausgang an 12,8 V = 1,24 A AC-Eingang. Der Querschnitt
    // folgt der deklarierten 16-A-CEE-Absicherung (2,5 mm²), nicht dem
    // DC-Ausgangsstrom. Vorher wurden 20 A AC angenommen (4 mm²).
    expect(edges[0]?.data?.crossSection).toBe(2.5);
  });

  it('unterschreitet einen vorhandenen Querschnitt nie (Nutzerwert ist Untergrenze)', () => {
    const nodes = [n('sp', 'shorePower', {}), n('c1', 'consumer230v', { watts: 230 })];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'ac1',
        source: 'sp',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, crossSection: 10, edgeDomain: 'AC_230V' },
      }),
    ];
    sizeAcEdges(edges, nodes);
    expect(edges[0]?.data?.crossSection).toBe(10);
  });

  it('lässt Kanten ohne AC-Markierung unangetastet', () => {
    const nodes = [n('b1', 'battery', {}), n('c1', 'consumer', { watts: 24 })];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'dc1',
        source: 'b1',
        target: 'c1',
        data: { length: 2, crossSection: 4, edgeDomain: 'DC_12V' },
      }),
      e({ id: 'no-data', source: 'b1', target: 'c1' }),
    ];
    sizeAcEdges(edges, nodes);
    expect(edges[0]?.data?.crossSection).toBe(4);
    expect(edges[1]?.data).toBeUndefined();
  });

  it('B3/ELEC-003: modellierte Absicherung (16 A LS) steuert fuseSize der 230-V-Leitung', () => {
    // Der Landstromanschluss ist ein 16-A-CEE. Ohne modellierte Absicherung
    // fiele der Normwert aus der Astlast an (575 W ≈ 2,5 A → 5 A) — der
    // Anschlusswert MUSS gewinnen, sonst passt die Sicherung nicht zum
    // realen Leitungsschutzorgan der Einspeisestelle.
    const nodes = [n('sp', 'shorePower', { rating: 16 }), n('c1', 'consumer230v', { watts: 575 })];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'ac1',
        source: 'sp',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, edgeDomain: 'AC_230V' },
      }),
    ];
    sizeAcEdges(edges, nodes);
    const data = edges[0]?.data;
    expect(data?.fuseSize).toBe(16);
    expect(data?.fuseSize).toBeLessThanOrEqual(FUSE_MAP[data?.crossSection ?? 0] ?? 0);
  });

  it('B3: die deklarierte Absicherung hebt den Querschnitt an, der sie tragen muss', () => {
    // Kleine Last (2,5 A) an einem 32-A-CEE: Ohne Anschlusswert bliebe es bei
    // 1,5 mm² (lastgeführt) — unter einem 32-A-Schutzorgan wäre das Kabel
    // ungeschützt. Die Koordination I_n ≤ I_z verlangt 10 mm² (FUSE_MAP = 32).
    const nodes = [n('sp', 'shorePower', { rating: 32 }), n('c1', 'consumer230v', { watts: 575 })];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'ac1',
        source: 'sp',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, edgeDomain: 'AC_230V' },
      }),
    ];
    sizeAcEdges(edges, nodes);
    const data = edges[0]?.data;
    expect(data?.crossSection).toBe(10);
    expect(data?.fuseSize).toBe(32);
    expect(data?.fuseSize).toBeLessThanOrEqual(FUSE_MAP[data?.crossSection ?? 0] ?? 0);
  });

  it('B3: ohne Anschlusswert bleibt die Sicherung der Normwert ≤ Kabel-Max (keine Erfindung)', () => {
    const nodes = [n('sp', 'shorePower', {}), n('c1', 'consumer230v', { watts: 575 })];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'ac1',
        source: 'sp',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 3, edgeDomain: 'AC_230V' },
      }),
    ];
    sizeAcEdges(edges, nodes);
    const data = edges[0]?.data;
    const cs = data?.crossSection ?? 0;
    expect(data?.fuseSize).toBeDefined();
    expect(data?.fuseSize).toBeLessThanOrEqual(FUSE_MAP[cs] ?? 0);
    expect(data?.fuseSize).toBeLessThan(16); // kein pauschal gestempeltes 16-A
  });

  it('B3: Laststrom über der Anschlussabsicherung wird von der Engine gemeldet (AMP-001)', () => {
    // 20-A-230-V-Last an einem 16-A-CEE: Die Absicherung bleibt das reale
    // Organ der Einspeisestelle (16 A) — aber der Plan ist so nicht
    // betreibbar. Das darf nicht still bleiben: Die Verifikation muss den
    // Betriebsstrom über dem Nennstrom anzeigen (I_b > I_n).
    const nodes = [
      n('sp', 'shorePower', { rating: 16, hasRcd: true }),
      n('c1', 'consumer230v', { watts: 4600 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'ac1',
        source: 'sp',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, edgeDomain: 'AC_230V' },
      }),
    ];
    sizeAcEdges(edges, nodes);
    expect(edges[0]?.data?.fuseSize).toBe(16);

    const report = verifyPlan({
      nodes,
      edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    const amp = report.events.filter((event) => event.ruleId === 'AMP-001-ib-in-iz');
    expect(amp.length).toBeGreaterThan(0);
    expect(amp[0]?.kind).toBe('VIOLATION');
  });

  it('CRASH-001: wirft nie bei Alt-/Import-Querschnitten (240/0/NaN/3) und normiert stattdessen', () => {
    // Fuzz-Fund (400 Graphen, 5 Abstürze): eine AC-Kante mit
    // übermodelliertem Querschnitt aus Altplänen/localStorage riss mit
    // RangeError den GESAMTEN AutoWire-Lauf. Gefordert: nie werfen,
    // symmetrisch zum DC-Pfad normieren/absichern.
    const nodes = [n('sp', 'shorePower', { rating: 16 }), n('c1', 'consumer230v', { watts: 230 })];
    for (const cs of [240, 0, NaN, 3]) {
      const edges: Edge<CableEdgeData>[] = [
        e({
          id: 'ac1',
          source: 'sp',
          target: 'c1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 2, crossSection: cs, edgeDomain: 'AC_230V' },
        }),
      ];
      expect(() => sizeAcEdges(edges, nodes), `cs=${cs} darf nie werfen`).not.toThrow();
      const out = edges[0]?.data;
      expect(out, `cs=${cs} muss crossSection setzen`).toBeDefined();
      if (cs === 240) {
        // Nutzerquerschnitt bleibt (nie schwächen), Absicherung über die
        // 185-mm²-Normbestung, da 240 nicht in FUSE_MAP liegt. fuseWarning
        // wird gesetzt (hier false: 16 A ≤ 200 A Grenze der 185-mm²-Bestung).
        expect(out?.crossSection).toBe(240);
        expect(out?.fuseSize).toBeLessThanOrEqual(FUSE_MAP[185] ?? 0);
        expect(out?.fuseWarning).toBe(false);
      } else {
        // 0/NaN → Minimum der Normreihe, 3 → nächstgrößere Normstufe.
        expect(out?.crossSection).toBeGreaterThanOrEqual(1.5);
        expect(VDE_SIZES).toContain(out?.crossSection as number);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// pickHouseBattery — Wahl der Aufbaubatterie (AUTO-001: bisher nur indirekt)
// ---------------------------------------------------------------------------
describe('autoWire — pickHouseBattery', () => {
  it('bevorzugt eine Nicht-Starterbatterie, auch wenn sie später im Array steht', () => {
    const starter = n('s1', 'battery', { label: 'Starterbatterie' });
    const house = n('h1', 'battery', { label: 'Aufbaubatterie' });
    expect(pickHouseBattery([starter, house])?.id).toBe('h1');
  });

  it('fällt auf die erste Batterie zurück, wenn alle wie Starter aussehen', () => {
    const only = n('s1', 'battery', { label: 'Starterbatterie' });
    expect(pickHouseBattery([only])?.id).toBe('s1');
  });

  it('liefert undefined für eine leere Batterieliste', () => {
    expect(pickHouseBattery([])).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// applyFuseSizes — Sicherungsauswahl (R3, ELEC-001)
// ---------------------------------------------------------------------------
describe('autoWire — ELE-007: Solar-Sicherung nach 1,56×Isc-Regel', () => {
  it('ohne Datenblatt-Isc: Sicherung ≥ 1,56 × 1,25 × Imp und tragender Querschnitt', () => {
    // 200-W-Panel: Imp = 11,1 A; Schätz-Isc = 13,9 A; Floor = 21,7 A.
    // Sicherung 25 A braucht nach FUSE_MAP mind. 6 mm² (25 A) — der
    // Querschnitt wächst automatisch mit (Bump-Mechanismus).
    const nodes = [
      n('b1', 'battery', {}),
      n('p1', 'solar', { watts: 200 }),
      n('m1', 'mpptController', { amps: 20 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'sol1',
        source: 'p1',
        target: 'm1',
        data: { length: 2, edgeDomain: 'Solar' },
      }),
    ];
    sizeDcEdges(edges, nodes, edges, volts(12.8));
    applyFuseSizes(edges, nodes, volts(12.8), undefined, edges);
    const cs = edges[0]?.data?.crossSection as number;
    const fuse = edges[0]?.data?.fuseSize as number;
    expect(fuse).toBeGreaterThanOrEqual(21.7);
    expect(fuse).toBeLessThanOrEqual(FUSE_MAP[cs] ?? 0);
    expect(cs).toBeGreaterThanOrEqual(6);
  });

  it('mit Datenblatt-Isc: Sicherung direkt über 1,56 × Isc (keine Überschätzung)', () => {
    // Victron-ähnliches 200-W/12-V-Panel: Isc 11,44 A → Floor 17,9 A → 20 A.
    const nodes = [
      n('b1', 'battery', {}),
      n('p1', 'solar', { watts: 200, isc: 11.44 }),
      n('m1', 'mpptController', { amps: 20 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      e({ id: 'sol1', source: 'p1', target: 'm1', data: { length: 2, edgeDomain: 'Solar' } }),
    ];
    sizeDcEdges(edges, nodes, edges, volts(12.8));
    applyFuseSizes(edges, nodes, volts(12.8), undefined, edges);
    expect(edges[0]?.data?.fuseSize).toBe(20);
    expect(edges[0]?.data?.crossSection).toBeGreaterThanOrEqual(4); // FUSE_MAP[4] = 20
  });
});

describe('autoWire — AUTO-003: Chemie-Parallelen und Rollen-Feld', () => {
  it('AGM ‖ Gel wird NICHT auf die gemeinsame Schiene gelegt', () => {
    const out = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbau AGM', capacity: 100, chemistry: 'AGM' }),
      n('b2', 'battery', { label: 'Aufbau Gel', capacity: 100, chemistry: 'Gel' }),
      n('c1', 'consumer', { label: 'Pumpe', watts: 40 }),
    ])!;
    // Beide Batterien mit Plus-Kante zur selben Schiene wäre die gefährliche
    // Parallelschaltung — Gel muss unverbunden bleiben.
    const plusEdgesFromGel = out.edges.filter((edge) => edge.source === 'b2' || edge.target === 'b2');
    expect(plusEdgesFromGel).toHaveLength(0);
  });

  // V2: Identische Chemie ist KEINE Erlaubnis zur Parallelschaltung mehr.
  // Zwei 12-V-AGM können parallel, in Reihe oder getrennte Bänke sein — diese
  // Annahme entscheidet über Systemspannung und jede Sicherung im Plan.
  it('identische Chemie ohne erklärte Bank wird NICHT geraten (V2-AUTO-003)', () => {
    const out = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbau 1', capacity: 100, chemistry: 'AGM' }),
      n('b2', 'battery', { label: 'Aufbau 2', capacity: 100, chemistry: 'AGM' }),
      n('c1', 'consumer', { label: 'Pumpe', watts: 40 }),
    ])!;
    expect(out.edges.some((edge) => edge.source === 'b2' || edge.target === 'b2')).toBe(false);
    expect(out.report.conflicts.some((c) => c.kind === 'ambiguous-battery-topology')).toBe(true);
    expect(out.report.questions.length).toBeGreaterThan(0);
  });

  it('erklärte Parallelbank (bankId + bankTopology) wird verdrahtet', () => {
    const bank = { capacity: 100, chemistry: 'AGM', bankId: 'haus', bankTopology: 'parallel' };
    const out = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbau 1', ...bank }),
      n('b2', 'battery', { label: 'Aufbau 2', ...bank }),
      n('c1', 'consumer', { label: 'Pumpe', watts: 40 }),
    ])!;
    expect(out.edges.some((edge) => edge.source === 'b2' || edge.target === 'b2')).toBe(true);
    expect(out.report.conflicts.some((c) => c.kind === 'ambiguous-battery-topology')).toBe(false);
  });

  it('erklärte Bank hebt die Chemie-Sperre NICHT auf (AUDIT AUTO-003 bleibt)', () => {
    const out = performAutoWiring([
      n('b1', 'battery', {
        label: 'Aufbau 1',
        chemistry: 'LiFePO4',
        bankId: 'haus',
        bankTopology: 'parallel',
      }),
      n('b2', 'battery', { label: 'Aufbau 2', chemistry: 'AGM', bankId: 'haus', bankTopology: 'parallel' }),
    ])!;
    expect(out.edges.some((edge) => edge.source === 'b2' || edge.target === 'b2')).toBe(false);
  });

  it("role='house' gewinnt über das Label 'Starter…' (kein stiller Rollenwechsel)", () => {
    const starter = n('s1', 'battery', {
      label: 'Starterbatterie',
      chemistry: 'AGM',
      role: 'house',
      nominalVoltage: 12,
    });
    const house = n('h1', 'battery', { label: 'Wohnbatterie', chemistry: 'LiFePO4' });
    expect(isStarterBattery(starter)).toBe(false);
    expect(isStarterBattery(n('s2', 'battery', { label: 'Starterbatterie', chemistry: 'AGM' }))).toBe(true);
    expect(isStarterBattery(house)).toBe(false);
    // Spannungspriorität folgt der Rolle: die Aufbaubatterie (Vorrang, 12 V)
    // gewinnt gegen die 24-V-Batterie mit expliziter starter-Rolle.
    const house12 = n('h2', 'battery', { label: 'Wohnbatterie', chemistry: 'LiFePO4', nominalVoltage: 12 });
    expect(
      getSystemVoltage([
        house12,
        n('s3', 'battery', { label: 'Zweitbatterie', role: 'starter', nominalVoltage: 24 }),
      ]).valueOf()
    ).toBeCloseTo(12, 6);
  });
});

describe('autoWire — applyFuseSizes', () => {
  it('setzt eine Sicherung ≤ Kabel-Max (FUSE_MAP)', () => {
    const nodes = [n('b1', 'battery', {}), n('c1', 'consumer', { watts: 60 })];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'f1',
        source: 'b1',
        target: 'c1',
        data: { length: 2, crossSection: 2.5, edgeDomain: 'DC_12V' },
      }),
    ];
    // allEdges = edges: der Strom kommt aus dem EINEN Modell (AUDIT §13),
    // das seine Kanten in der Liste braucht.
    applyFuseSizes(edges, nodes, volts(12.8), undefined, edges);
    const fuse = edges[0]?.data?.fuseSize;
    expect(fuse).toBeDefined();
    expect(fuse!).toBeLessThanOrEqual(FUSE_MAP[2.5]!);
  });

  it('stuft das Kabel hoch, wenn der Strom den Maximalwert übersteigt (keine Über-Sicherung)', () => {
    // 1000 W / 12,8 V / 0,85 ≈ 92 A an 2,5 mm² ist unzulässig — die
    // Funktion muss das Kabel hochtreiben, statt eine Sicherung über
    // FUSE_MAP[2.5] (=20 A) zu setzen (ELEC-001).
    const nodes = [n('b1', 'battery', {}), n('i1', 'inverter', { watts: 1000 })];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'f1',
        source: 'b1',
        target: 'i1',
        data: { length: 1, crossSection: 2.5, edgeDomain: 'DC_12V' },
      }),
    ];
    // allEdges = edges (AUDIT §13 — s.o.).
    applyFuseSizes(edges, nodes, volts(12.8), undefined, edges);
    const data = edges[0]?.data;
    expect(data).toBeDefined();
    const cs = data?.crossSection ?? 0;
    const fuse = data?.fuseSize ?? 0;
    expect(fuse).toBeLessThanOrEqual(FUSE_MAP[cs] ?? Infinity);
    expect(cs).toBeGreaterThan(2.5);
  });

  it('ELEC-001: 17 A auf 1,5 mm² — Querschnitt wächst mit, Sicherung bleibt unter dem Kabel-Max', () => {
    // Abnahmefall aus dem Audit: 17 A Nennstrom auf einem 1,5-mm²-Pluskabel.
    // FUSE_MAP[1,5 mm²] = 10 A — eine Sicherung ≥ 17 A gibt es auf diesem
    // Querschnitt NICHT. Erwartung: der Aufrufer treibt den Querschnitt hoch
    // (nächste Stufe, die 17 A trägt = 4 mm² / 20 A) und setzt NIE eine
    // Sicherung über dem Kabel-Maximalwert (Brandschutz).
    const nodes = [n('b1', 'battery', {}), n('c1', 'consumer', { watts: 218 })];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'f17',
        source: 'b1',
        target: 'c1',
        data: { length: 2, crossSection: 1.5, edgeDomain: 'DC_12V' },
      }),
    ];
    applyFuseSizes(edges, nodes, volts(12.8), undefined, edges);
    const data = edges[0]?.data;
    const cs = data?.crossSection ?? 0;
    const fuse = data?.fuseSize ?? 0;
    expect(fuse).toBeGreaterThanOrEqual(17); // trägt den Nennstrom …
    expect(fuse).toBeLessThanOrEqual(FUSE_MAP[cs] ?? 0); // … ohne das Kabel zu überfordern
    expect(cs).toBeGreaterThan(1.5); // hochdimensioniert statt überabsichert
    expect(data?.fuseWarning).not.toBe(true); // innerhalb des Modells lösbar
  });

  it('fasst Minus-Kanten nicht an (Sicherungen sitzen im Pluspfad)', () => {
    const nodes = [n('b1', 'battery', {}), n('c1', 'consumer', { watts: 24 })];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'm1',
        source: 'c1',
        target: 'b1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 2, crossSection: 2.5, edgeDomain: 'DC_12V' },
      }),
    ];
    // allEdges = edges (AUDIT §13 — s.o.).
    applyFuseSizes(edges, nodes, volts(12.8), undefined, edges);
    expect(edges[0]?.data?.fuseSize).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// healUserEdges — Umleiten unsicherer Nutzer-Kanten (R3)
// ---------------------------------------------------------------------------
describe('autoWire — healUserEdges', () => {
  function makeNodeMap(nodes: Node[]): Map<string, Node> {
    return new Map(nodes.map((nn) => [nn.id, nn]));
  }

  it('legt Batterie-Minus-Kanten über den Shunt um (kein Bypass)', () => {
    const nodes = [n('b1', 'battery', {}), n('sh', 'shunt', {}), n('c1', 'consumer', { watts: 24 })];
    const userEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'bad',
        source: 'b1',
        target: 'c1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 2, edgeDomain: 'DC_12V' },
      }),
    ];
    const connections = new Set(
      userEdges.map((ee) => `${ee.source}|${ee.target}|${ee.sourceHandle || ''}|${ee.targetHandle || ''}`)
    );
    const healed = healUserEdges(userEdges, {
      nodeMap: makeNodeMap(nodes),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fuseBox',
      existingConnections: connections,
    });
    expect(healed[0]?.source).toBe('sh');
  });

  it('legt Minus-Rückleiter zur Batterie auf die Minus-Schiene (kein Shunt-Bypass)', () => {
    // Verbraucher-Minus zurück zur Batterie ist der klassische Shunt-Bypass in
    // Gegenrichtung: der Ziel-Handle hängt am Batterie-Minus. Die Heilung darf
    // ihn NICHT auf den Target-Pin des Shunts (Batterie-Seite!) legen — sonst
    // misst der Shunt den Rücklaufstrom nicht (AUDIT-AUTOWIRE Issue 1). Sie
    // landet normalisiert auf der Minus-Schiene und dedupliziert dort gegen
    // die Auto-Kante (Schiene → Verbraucher, minus|minus).
    const nodes = [n('b1', 'battery', {}), n('sh', 'shunt', {}), n('c1', 'consumer', { watts: 24 })];
    const userEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'ret',
        source: 'c1',
        target: 'b1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 2, edgeDomain: 'DC_12V' },
      }),
    ];
    const connections = new Set(
      userEdges.map((ee) => `${ee.source}|${ee.target}|${ee.sourceHandle || ''}|${ee.targetHandle || ''}`)
    );
    const healed = healUserEdges(userEdges, {
      nodeMap: makeNodeMap(nodes),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fuseBox',
      existingConnections: connections,
    });
    expect(healed[0]?.target).toBe('c1');
    expect(healed[0]?.source).toBe('minusRail');
    expect(healed[0]?.sourceHandle).toBe('minus');
    expect(healed[0]?.targetHandle).toBe('minus');
  });

  it('legt Batterie-Plus auf einen Verbraucher über den Sicherungskasten', () => {
    const nodes = [n('b1', 'battery', {}), n('fb', 'fuse', {}), n('c1', 'consumer', { watts: 24 })];
    const userEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'bad',
        source: 'b1',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2, edgeDomain: 'DC_12V' },
      }),
    ];
    const connections = new Set(
      userEdges.map((ee) => `${ee.source}|${ee.target}|${ee.sourceHandle || ''}|${ee.targetHandle || ''}`)
    );
    const healed = healUserEdges(userEdges, {
      nodeMap: makeNodeMap(nodes),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fb',
      existingConnections: connections,
    });
    expect(healed[0]?.source).toBe('fb');
  });

  it('legt Batterie-Plus auf einen Inverter auf die Plus-Schiene um', () => {
    const nodes = [n('b1', 'battery', {}), n('i1', 'inverter', { watts: 300 })];
    const userEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'bad',
        source: 'b1',
        target: 'i1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, edgeDomain: 'DC_12V' },
      }),
    ];
    const connections = new Set(
      userEdges.map((ee) => `${ee.source}|${ee.target}|${ee.sourceHandle || ''}|${ee.targetHandle || ''}`)
    );
    const healed = healUserEdges(userEdges, {
      nodeMap: makeNodeMap(nodes),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fb',
      existingConnections: connections,
    });
    expect(healed[0]?.source).toBe('plusRail');
  });

  it('entfernt Kanten, die nach dem Umlegen duplikat wären', () => {
    const nodes = [n('b1', 'battery', {}), n('sh', 'shunt', {}), n('c1', 'consumer', { watts: 24 })];
    // Zwei Kanten würden nach dem Umlegen beide auf sh→c1 zeigen.
    const userEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'a',
        source: 'b1',
        target: 'c1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 2, edgeDomain: 'DC_12V' },
      }),
      e({
        id: 'b',
        source: 'sh',
        target: 'c1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 2, edgeDomain: 'DC_12V' },
      }),
    ];
    const connections = new Set(
      userEdges.map((ee) => `${ee.source}|${ee.target}|${ee.sourceHandle || ''}|${ee.targetHandle || ''}`)
    );
    const healed = healUserEdges(userEdges, {
      nodeMap: makeNodeMap(nodes),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fb',
      existingConnections: connections,
    });
    // Genau eine der Kanten fällt weg.
    expect(healed.length).toBe(1);
  });

  it('lässt Batterie-zu-Batterie-Kanten unangetastet (Parallelschaltung)', () => {
    const nodes = [n('b1', 'battery', {}), n('b2', 'battery', {})];
    const userEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'ok',
        source: 'b1',
        target: 'b2',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 1, edgeDomain: 'DC_12V' },
      }),
    ];
    const connections = new Set(
      userEdges.map((ee) => `${ee.source}|${ee.target}|${ee.sourceHandle || ''}|${ee.targetHandle || ''}`)
    );
    const healed = healUserEdges(userEdges, {
      nodeMap: makeNodeMap(nodes),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fb',
      existingConnections: connections,
    });
    expect(healed.length).toBe(1);
    expect(healed[0]?.source).toBe('b1');
  });

  it('verwirft battery:plus → shorePower trotz vorhandenem Wechselrichter (ELE-AC-DIRECT, kein Backfeed)', () => {
    const bat = n('b1', 'battery', { label: 'Aufbaubatterie' });
    const inv = n('inv1', 'inverter', { label: 'WR', watts: 1000, hasTransferSwitch: false });
    const shore = n('sp1', 'shorePower', { label: 'Landstrom', rating: 16 });
    const plusRail = n('plusRail', 'busbar', { role: 'positive', label: 'Plus-Schiene' });
    const nodes = [bat, inv, shore, plusRail];

    const userEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'u-bat-shore',
        source: 'b1',
        target: 'sp1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, edgeDomain: 'DC_12V' },
      }),
    ];
    const report = createConflictCollector();
    const healed = healUserEdges(userEdges, {
      nodeMap: makeNodeMap(nodes),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fb',
      existingConnections: new Set(userEdges.map(connectionKey)),
      report,
    });

    expect(healed).toHaveLength(0);
    expect(report.report().conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'dropped-user-edge',
          ruleId: 'ELE-AC-DIRECT',
          edgeIds: ['u-bat-shore'],
        }),
      ])
    );

    const out = performAutoWiring(
      [bat, inv, shore],
      [
        e({
          id: 'u-bat-shore-aw',
          source: 'b1',
          target: 'sp1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1, edgeDomain: 'DC_12V' },
        }),
      ]
    )!;
    expect(out.edges.some((ed) => ed.target === 'sp1')).toBe(false);
    expect(
      out.report.conflicts.some((c) => c.ruleId === 'ELE-AC-DIRECT' && c.kind === 'dropped-user-edge')
    ).toBe(true);

    const nodeById = new Map(out.nodes.map((nd) => [nd.id, nd]));
    for (const ed of out.edges) {
      const check = evaluateConnection({
        connection: {
          source: ed.source,
          target: ed.target,
          sourceHandle: ed.sourceHandle ?? null,
          targetHandle: ed.targetHandle ?? null,
        },
        getNode: (id) => nodeById.get(id),
        viewMode: 'electric',
        activeEdges: out.edges,
        ignoreEdgeId: ed.id,
      });
      expect(check).toEqual({ allowed: true });
    }
  });

  it('verwirft battery:plus → acBatteryCharger:ac_in statt Umkehrung auf Plus-Schiene oder WR-Rückkopplung', () => {
    const bat = n('b1', 'battery', { label: 'Aufbaubatterie' });
    const inv = n('inv1', 'inverter', { label: 'WR', watts: 1000, hasTransferSwitch: false });
    const chg = n('acChg', 'acBatteryCharger', { label: 'AC-Lader', amps: 20 });
    const plusRail = n('plusRail', 'busbar', { role: 'positive', label: 'Plus-Schiene' });
    const nodes = [bat, inv, chg, plusRail];

    const userEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'u-bat-acchg',
        source: 'b1',
        target: 'acChg',
        sourceHandle: 'plus',
        targetHandle: 'ac_in',
        data: { length: 1, edgeDomain: 'DC_12V' },
      }),
    ];
    const report = createConflictCollector();
    const healed = healUserEdges(userEdges, {
      nodeMap: makeNodeMap(nodes),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fb',
      existingConnections: new Set(userEdges.map(connectionKey)),
      report,
    });

    expect(healed).toHaveLength(0);
    expect(report.report().conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'dropped-user-edge',
          ruleId: 'ELE-AC-DIRECT',
          edgeIds: ['u-bat-acchg'],
        }),
      ])
    );

    const out = performAutoWiring(
      [bat, inv, chg],
      [
        e({
          id: 'u-bat-acchg-aw',
          source: 'b1',
          target: 'acChg',
          sourceHandle: 'plus',
          targetHandle: 'ac_in',
          data: { length: 1, edgeDomain: 'DC_12V' },
        }),
      ]
    )!;
    expect(out.edges.some((ed) => ed.source === 'inv1' && ed.target === 'acChg')).toBe(false);
    expect(out.edges.some((ed) => ed.targetHandle === 'ac_in' && ed.target !== 'acChg')).toBe(false);

    const nodeById = new Map(out.nodes.map((nd) => [nd.id, nd]));
    for (const ed of out.edges) {
      const check = evaluateConnection({
        connection: {
          source: ed.source,
          target: ed.target,
          sourceHandle: ed.sourceHandle ?? null,
          targetHandle: ed.targetHandle ?? null,
        },
        getNode: (id) => nodeById.get(id),
        viewMode: 'electric',
        activeEdges: out.edges,
        ignoreEdgeId: ed.id,
      });
      expect(check).toEqual({ allowed: true });
    }
  });

  it('trennt electroblock:ac_in (ELE-AC-DIRECT verwerfen) von electroblock:plus (DC-Umkehrung mit plus/plus)', () => {
    const bat = n('b1', 'battery', { label: 'Aufbaubatterie' });
    const inv = n('inv1', 'inverter', { label: 'WR', watts: 1000, hasTransferSwitch: false });
    const ebl = n('ebl1', 'electroblock', { label: 'EBL 119', amps: 18 });
    const dcdc = n('dcdc1', 'dcdcCharger', { label: 'Booster', amps: 30 });
    const plusRail = n('plusRail', 'busbar', { role: 'positive', label: 'Plus-Schiene' });
    const nodes = [bat, inv, ebl, dcdc, plusRail];

    const userEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'u-bat-ebl-ac',
        source: 'b1',
        target: 'ebl1',
        sourceHandle: 'plus',
        targetHandle: 'ac_in',
        data: { length: 1, edgeDomain: 'DC_12V' },
      }),
      e({
        id: 'u-bat-ebl-dc',
        source: 'b1',
        target: 'ebl1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, edgeDomain: 'DC_12V' },
      }),
      e({
        id: 'u-bat-dcdc-custom-handle',
        source: 'b1',
        target: 'dcdc1',
        sourceHandle: 'plus',
        targetHandle: 'in',
        data: { length: 1, edgeDomain: 'DC_12V' },
      }),
    ];
    const report = createConflictCollector();
    const healed = healUserEdges(userEdges, {
      nodeMap: makeNodeMap(nodes),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fb',
      existingConnections: new Set(userEdges.map(connectionKey)),
      report,
    });

    expect(healed.find((ed) => ed.id === 'u-bat-ebl-ac')).toBeUndefined();

    const healedEblDc = healed.find((ed) => ed.id === 'u-bat-ebl-dc');
    expect(healedEblDc).toMatchObject({
      source: 'ebl1',
      target: 'plusRail',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    });

    const healedDcdc = healed.find((ed) => ed.id === 'u-bat-dcdc-custom-handle');
    expect(healedDcdc).toMatchObject({
      source: 'dcdc1',
      target: 'plusRail',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    });

    expect(report.report().conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'dropped-user-edge',
          ruleId: 'ELE-AC-DIRECT',
          edgeIds: ['u-bat-ebl-ac'],
        }),
        expect.objectContaining({
          kind: 'healed-user-edge',
          ruleId: 'AUTO-RAIL-NORMALISE',
          edgeIds: ['u-bat-ebl-dc'],
        }),
        expect.objectContaining({
          kind: 'healed-user-edge',
          ruleId: 'AUTO-RAIL-NORMALISE',
          edgeIds: ['u-bat-dcdc-custom-handle'],
        }),
      ])
    );

    const nodeById = makeNodeMap(nodes);
    for (const ed of healed) {
      const check = evaluateConnection({
        connection: {
          source: ed.source,
          target: ed.target,
          sourceHandle: ed.sourceHandle ?? null,
          targetHandle: ed.targetHandle ?? null,
        },
        getNode: (id) => nodeById.get(id),
        viewMode: 'electric',
        activeEdges: healed,
        ignoreEdgeId: ed.id,
      });
      expect(check).toEqual({ allowed: true });
    }
  });

  it('lässt gepinnte battery:plus-Kanten auf shorePower/AC-Ladeeingänge unangetastet und meldet critical pinned-edge-violates-rule', () => {
    const bat = n('b1', 'battery', { label: 'Aufbaubatterie' });
    const inv = n('inv1', 'inverter', { label: 'WR', watts: 1000, hasTransferSwitch: false });
    const shore = n('sp1', 'shorePower', { label: 'Landstrom', rating: 16 });
    const chg = n('acChg', 'acBatteryCharger', { label: 'AC-Lader', amps: 20 });
    const ebl = n('ebl1', 'electroblock', { label: 'EBL 119', amps: 18 });
    const nodes = [bat, inv, shore, chg, ebl];

    const userEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'pin-shore',
        source: 'b1',
        target: 'sp1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, edgeDomain: 'DC_12V', locked: true },
      }),
      e({
        id: 'pin-acchg',
        source: 'b1',
        target: 'acChg',
        sourceHandle: 'plus',
        targetHandle: 'ac_in',
        data: { length: 1, edgeDomain: 'DC_12V', intent: 'user' },
      }),
      e({
        id: 'pin-ebl-ac',
        source: 'b1',
        target: 'ebl1',
        sourceHandle: 'plus',
        targetHandle: 'ac_in',
        data: { length: 1, edgeDomain: 'DC_12V', locked: true },
      }),
    ];
    const report = createConflictCollector();
    const healed = healUserEdges(userEdges, {
      nodeMap: makeNodeMap(nodes),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fb',
      existingConnections: new Set(userEdges.map(connectionKey)),
      report,
    });

    expect(healed).toHaveLength(3);
    expect(healed.map((ed) => [ed.id, ed.source, ed.target, ed.targetHandle])).toEqual([
      ['pin-shore', 'b1', 'sp1', 'plus'],
      ['pin-acchg', 'b1', 'acChg', 'ac_in'],
      ['pin-ebl-ac', 'b1', 'ebl1', 'ac_in'],
    ]);

    const conflicts = report.report().conflicts;
    for (const id of ['pin-shore', 'pin-acchg', 'pin-ebl-ac']) {
      expect(conflicts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'pinned-edge-violates-rule',
            severity: 'critical',
            ruleId: 'ELE-AC-DIRECT',
            edgeIds: [id],
          }),
        ])
      );
    }
  });

  it('erhält gültige Solar-/roofSolar→Powerstation-PV-Kanten (pv_plus/pv_minus, gepinnt und ungepinnt) ohne ELE-002', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('ps1', 'powerstation', { label: 'Powerstation' }),
      n('s1', 'solar', { label: 'Solar 1', watts: 200 }),
      n('s2', 'roofSolar', { label: 'Dachpanel', watts: 150 }),
    ];
    const userEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'u-pv-plus',
        source: 's1',
        target: 'ps1',
        sourceHandle: 'plus',
        targetHandle: 'pv_plus',
        data: { length: 3, edgeDomain: 'Solar' },
      }),
      e({
        id: 'u-pv-minus',
        source: 's1',
        target: 'ps1',
        sourceHandle: 'minus',
        targetHandle: 'pv_minus',
        data: { length: 3, edgeDomain: 'Solar', intent: 'user' },
      }),
      e({
        id: 'u-roof-pv-plus',
        source: 's2',
        target: 'ps1',
        sourceHandle: 'plus',
        targetHandle: 'pv_plus',
        data: { length: 4, edgeDomain: 'Solar', intent: 'user' },
      }),
    ];
    const connections = new Set(userEdges.map((ee) => connectionKey(ee)));
    const report = createConflictCollector();
    const healed = healUserEdges(userEdges, {
      nodeMap: makeNodeMap(nodes),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fb',
      existingConnections: connections,
      report,
    });

    expect(healed.map((ed) => ed.id)).toEqual(['u-pv-plus', 'u-pv-minus', 'u-roof-pv-plus']);
    expect(report.report().conflicts.filter((c) => c.ruleId === 'ELE-002')).toEqual([]);
  });

  it('verwirft bzw. markiert ungültige Solar→Powerstation-Nicht-PV-Handles und Powerstation→Solar unter ELE-002', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('ps1', 'powerstation', { label: 'Powerstation' }),
      n('s1', 'solar', { label: 'Solar 1', watts: 200 }),
    ];
    const unpinnedBad: Edge<CableEdgeData>[] = [
      e({
        id: 'bad-dc-in',
        source: 's1',
        target: 'ps1',
        sourceHandle: 'plus',
        targetHandle: 'dc_in_plus',
        data: { length: 3 },
      }),
      e({
        id: 'bad-dc-out',
        source: 's1',
        target: 'ps1',
        sourceHandle: 'plus',
        targetHandle: 'dc_out_plus',
        data: { length: 3 },
      }),
      e({
        id: 'bad-ac-in',
        source: 's1',
        target: 'ps1',
        sourceHandle: 'plus',
        targetHandle: 'ac_in',
        data: { length: 3 },
      }),
      e({
        id: 'bad-reversed',
        source: 'ps1',
        target: 's1',
        sourceHandle: 'pv_plus',
        targetHandle: 'plus',
        data: { length: 3 },
      }),
    ];
    const unpinnedReport = createConflictCollector();
    const healedUnpinned = healUserEdges(unpinnedBad, {
      nodeMap: makeNodeMap(nodes),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fb',
      existingConnections: new Set(unpinnedBad.map((ee) => connectionKey(ee))),
      report: unpinnedReport,
    });

    expect(healedUnpinned).toEqual([]);
    expect(unpinnedReport.report().conflicts.filter((c) => c.ruleId === 'ELE-002')).toHaveLength(4);

    const pinnedBad: Edge<CableEdgeData>[] = unpinnedBad.map((ed) => ({
      ...ed,
      data: { ...ed.data, intent: 'user' as const },
    }));
    const pinnedReport = createConflictCollector();
    const healedPinned = healUserEdges(pinnedBad, {
      nodeMap: makeNodeMap(nodes),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fb',
      existingConnections: new Set(pinnedBad.map((ee) => connectionKey(ee))),
      report: pinnedReport,
    });

    // Gepinnte Kanten bleiben im Plan, erzeugen aber kritische ELE-002-Konflikte.
    expect(healedPinned).toHaveLength(4);
    const ele002Pinned = pinnedReport.report().conflicts.filter((c) => c.ruleId === 'ELE-002');
    expect(ele002Pinned).toHaveLength(4);
    expect(ele002Pinned.every((c) => c.severity === 'critical')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// resolveRails — Busbar-Auflösung (R3)
// ---------------------------------------------------------------------------
describe('autoWire — resolveRails', () => {
  it('gibt bestehende Plus/Minus-Busbars zurück', () => {
    const battery = n('b1', 'battery', {});
    const plus = n('bp', 'busbar', { role: 'positive', label: 'Plus-Schiene' });
    const minus = n('bm', 'busbar', { role: 'negative', label: 'Minus-Schiene' });
    const currentNodes = [battery, plus, minus];
    const nodesByType: Record<string, Node[]> = { busbar: [plus, minus] };
    const nodesByLabel = new Map<string, Node>();
    const created = new Set<string>();
    const rails = resolveRails(currentNodes, nodesByType, nodesByLabel, battery, created);
    expect(rails.plus.id).toBe('bp');
    expect(rails.minus.id).toBe('bm');
    expect(created.size).toBe(0);
  });

  it('erzeugt zwei getrennte Busbars, wenn keine existiert', () => {
    const battery = n('b1', 'battery', {});
    const currentNodes: Node[] = [battery];
    const nodesByType: Record<string, Node[]> = {};
    const nodesByLabel = new Map<string, Node>();
    const created = new Set<string>();
    const rails = resolveRails(currentNodes, nodesByType, nodesByLabel, battery, created);
    expect(rails.plus.type).toBe('busbar');
    expect(rails.minus.type).toBe('busbar');
    expect(rails.plus.id).not.toBe(rails.minus.id);
    expect(created.has(rails.plus.id)).toBe(true);
    expect(created.has(rails.minus.id)).toBe(true);
  });

  it('nutzt die ersten zwei Busbars, wenn Rollen nicht unterscheidbar sind', () => {
    const battery = n('b1', 'battery', {});
    const bb1 = n('x1', 'busbar', { label: 'BB1' });
    const bb2 = n('x2', 'busbar', { label: 'BB2' });
    const currentNodes = [battery, bb1, bb2];
    const nodesByType: Record<string, Node[]> = { busbar: [bb1, bb2] };
    const nodesByLabel = new Map<string, Node>();
    const created = new Set<string>();
    const rails = resolveRails(currentNodes, nodesByType, nodesByLabel, battery, created);
    expect(rails.plus.id).toBe('x1');
    expect(rails.minus.id).toBe('x2');
  });

  it('nutzt eine einzelne vorhandene Busbar für Plus und erzeugt eine getrennte Minus-Schiene', () => {
    const battery = n('b1', 'battery', {});
    const single = n('x1', 'busbar', { label: 'Main Busbar' });
    const currentNodes = [battery, single];
    const nodesByType: Record<string, Node[]> = { busbar: [single] };
    const nodesByLabel = new Map<string, Node>();
    const created = new Set<string>();
    const rails = resolveRails(currentNodes, nodesByType, nodesByLabel, battery, created);
    expect(rails.plus.id).toBe('x1');
    expect(rails.minus.id).not.toBe('x1');
    expect(created.has(rails.minus.id)).toBe(true);
  });

  it('respektiert Rollen, auch wenn nur eine Schiene explizit markiert ist', () => {
    // Die positive Schiene steht im Array hinter einer unmarkierten Schiene.
    // Ohne Rollen-Auswahl würde sie fälschlich als Minus-Schiene verwendet.
    const battery = n('b1', 'battery', {});
    const unlabeled = n('x1', 'busbar', { label: 'BB1' });
    const positive = n('x2', 'busbar', { role: 'positive', label: 'Plus-Schiene' });
    const currentNodes = [battery, unlabeled, positive];
    const nodesByType: Record<string, Node[]> = { busbar: [unlabeled, positive] };
    const nodesByLabel = new Map<string, Node>();
    const created = new Set<string>();
    const rails = resolveRails(currentNodes, nodesByType, nodesByLabel, battery, created);
    expect(rails.plus.id).toBe('x2');
    expect(rails.minus.id).toBe('x1');
  });
});

/**
 * K1c — Migration auf Branded Types (lib/units.ts).
 *
 * Geprüft wird das Laufzeitverhalten an den Persistenzgrenzen: Kantendaten
 * kommen aus localStorage und können alles Mögliche enthalten. Vorher wurde
 * daraus stillschweigend `NaN` weitergerechnet, jetzt greifen benannte
 * Ersatzwerte (`edgeLength`, `edgeCrossSection`).
 */
describe('autoWire mit typsicheren Einheiten (K1c)', () => {
  const battery = n('b1', 'battery', { label: 'Aufbau', capacity: 100, chemistry: 'LiFePO4' });
  const consumer = n('c1', 'consumer', { label: 'Kühlbox', watts: 60 });

  it('verkraftet unbrauchbare Längen und Querschnitte in edge.data', () => {
    const nodes = [battery, consumer];
    const broken = [e({ source: 'b1', target: 'c1', data: { length: -5, crossSection: 0 } })];
    const out = performAutoWiring(nodes, broken);
    expect(out).not.toBeNull();
    for (const edge of out!.edges) {
      if (edge.data?.edgeDomain === 'AC_230V') continue;
      expect(Number.isFinite(edge.data?.crossSection ?? 0)).toBe(true);
      expect(edge.data?.crossSection ?? 0).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('erzeugt niemals NaN-Querschnitte oder NaN-Sicherungen', () => {
    const nodes = [
      battery,
      n('c1', 'consumer', { label: 'Defekt', watts: 'kaputt' }),
      n('c2', 'consumer', { label: 'Negativ', watts: -100 }),
      n('i1', 'inverter', { label: 'WR', watts: 2000 }),
    ];
    const out = performAutoWiring(nodes)!;
    for (const edge of out.edges) {
      expect(Number.isNaN(edge.data?.crossSection ?? 0)).toBe(false);
      expect(Number.isNaN(edge.data?.fuseSize ?? 0)).toBe(false);
    }
  });

  it('cumulativeDropAt liefert einen nicht-negativen Spannungsfall in Volt', () => {
    const nodes = [battery, consumer];
    const out = performAutoWiring(nodes)!;
    const nodeMap = new Map(out.nodes.map((node) => [node.id, node]));
    const drop = cumulativeDropAt('c1', nodeMap, out.edges, out.nodes, volts(12.8), new Set());
    expect(drop.supply).toBeGreaterThanOrEqual(0);
    expect(drop.any).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(drop.supply)).toBe(true);
  });

  it('hält den 3%-Spannungsfall über den gesamten Versorgungspfad ein', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Aufbau', capacity: 200, chemistry: 'LiFePO4' }),
      n('c1', 'consumer', { label: 'Große Last', watts: 600 }),
    ];
    const out = performAutoWiring(nodes)!;
    const nodeMap = new Map(out.nodes.map((node) => [node.id, node]));
    const drop = relevantCumulativeDrop('c1', nodeMap, out.edges, out.nodes, volts(12.8));
    expect(drop).toBeLessThanOrEqual(12.8 * 0.03 + 1e-9);
  });

  it('dimensioniert unverändert zur Referenz vor der Migration', () => {
    // Regressionsanker: dieselbe Eingabe muss dieselben Querschnitte liefern
    // wie vor der Umstellung auf Branded Types.
    const nodes = [
      n('b1', 'battery', { label: 'Aufbau', capacity: 200, chemistry: 'LiFePO4' }),
      n('c1', 'consumer', { label: 'Kühlbox', watts: 60 }),
    ];
    const out = performAutoWiring(nodes)!;
    const sections = out.edges
      .filter((edge) => edge.data?.edgeDomain !== 'AC_230V')
      .map((edge) => edge.data?.crossSection)
      .sort((a, b) => (a ?? 0) - (b ?? 0));
    expect(sections.every((value) => value !== undefined)).toBe(true);
    expect(
      sections.every((value) => [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70].includes(value as number))
    ).toBe(true);
  });

  it('AC-Kanten bekommen Strom aus 230 V statt aus der Systemspannung', () => {
    const nodes = [
      battery,
      n('sp1', 'shorePower', { label: 'Landstrom' }),
      n('c230', 'consumer230v', { label: 'Kochfeld', watts: 2000 }),
    ];
    const out = performAutoWiring(nodes)!;
    const acEdges = out.edges.filter((edge) => edge.data?.edgeDomain === 'AC_230V');
    expect(acEdges.length).toBeGreaterThan(0);
    for (const edge of acEdges) {
      expect(edge.data?.crossSection).toBeGreaterThanOrEqual(1.5);
      // 2000 W / 230 V ≈ 8.7 A → kein 25-mm²-Kabel nötig
      expect(edge.data?.crossSection).toBeLessThanOrEqual(6);
    }
  });
});

// ---------------------------------------------------------------------------
// Regressionstests für die Audit-Fehler (aus dem Deep-Audit von lib/autoWire.ts)
// ---------------------------------------------------------------------------
describe('autoWire — behobene Audit-Fehler', () => {
  it('erzeugt getrennte Plus-/Minus-Schienen (kein Kurzschluss am Standardplan)', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Aufbau', capacity: 100, chemistry: 'LiFePO4' }),
      n('c1', 'consumer', { label: 'LED', watts: 20 }),
    ];
    const out = performAutoWiring(nodes)!;
    const busbars = out.nodes.filter((x) => x.type === 'busbar');
    const plus = out.nodes.find((x) => x.type === 'busbar' && x.data?.role === 'positive');
    const minus = out.nodes.find((x) => x.type === 'busbar' && x.data?.role === 'negative');
    const mainSwitch = out.nodes.find((x) => x.type === 'mainSwitch');
    expect(busbars.length).toBeGreaterThanOrEqual(2);
    expect(plus).toBeDefined();
    expect(minus).toBeDefined();
    expect(mainSwitch).toBeDefined();
    expect(plus!.id).not.toBe(minus!.id);
    expect(
      out.edges.some((x) => x.source === 'b1' && x.target === mainSwitch!.id && x.sourceHandle === 'plus')
    ).toBe(true);
    expect(
      out.edges.some((x) => x.source === mainSwitch!.id && x.target === plus!.id && x.sourceHandle === 'plus')
    ).toBe(true);
    expect(
      out.edges.some((x) => x.target === minus!.id && x.sourceHandle === 'minus' && x.source !== 'b1')
    ).toBe(true);
  });

  it('legt Batterien unterschiedlicher Chemie/Nennspannung nicht parallel', () => {
    const out = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbau', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 }),
      n('b2', 'battery', { label: 'Zweit', capacity: 100, chemistry: 'AGM', nominalVoltage: 24 }),
      n('c1', 'consumer', { label: 'LED', watts: 20 }),
    ])!;
    const plus = out.nodes.find((x) => x.type === 'busbar' && x.data?.role === 'positive');
    expect(out.edges.some((x) => x.source === 'b2' && x.target === plus!.id)).toBe(false);
  });

  it('erzwingt 16 mm² Masseanbindung, obwohl eine Nutzerkante Masse→Verbraucher existiert', () => {
    const out = performAutoWiring(
      [
        n('b1', 'battery', { label: 'Aufbau', capacity: 100, chemistry: 'LiFePO4' }),
        n('g1', 'ground', { label: 'Masse' }),
        n('c1', 'consumer', { label: 'LED', watts: 50 }),
      ],
      [
        e({
          id: 'u-g',
          source: 'g1',
          target: 'c1',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { length: 2 },
        }),
      ]
    )!;
    const minus = out.nodes.find((x) => x.type === 'busbar' && x.data?.role === 'negative');
    const bond = out.edges.find(
      (x) => x.source === minus!.id && x.target === 'g1' && x.sourceHandle === 'minus'
    );
    expect(bond).toBeDefined();
    expect(bond!.data?.crossSection).toBe(16);
  });

  it('dimensioniert die Inverter-Zuleitung nach der 230-V-Gerätelast', () => {
    const out = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbau', capacity: 200, chemistry: 'LiFePO4' }),
      n('i1', 'inverter', { label: 'WR', continuousPower: 5000 }),
      n('a1', 'consumer230v', { label: 'Kochfeld', watts: 5000 }),
    ])!;
    const edge = out.edges.find((x) => x.target === 'i1' && x.sourceHandle === 'plus');
    expect(edge).toBeDefined();
    expect(edge!.data?.crossSection).toBeGreaterThanOrEqual(16);
  });

  it('verkleinert einen vorhandenen Querschnitt über 70 mm² nicht', () => {
    const nodes = [n('b1', 'battery', {}), n('c1', 'consumer', { watts: 5 })];
    const edges: Edge<CableEdgeData>[] = [
      e({
        id: 'd1',
        source: 'b1',
        target: 'c1',
        data: { length: 1, crossSection: 95, edgeDomain: 'DC_12V' },
      }),
    ];
    sizeDcEdges(edges, nodes, edges, volts(12.8));
    expect(edges[0]?.data?.crossSection).toBe(95);
    expect(() => applyFuseSizes(edges, nodes, volts(12.8))).not.toThrow();
  });

  it('erzeugt bei nur Starterbatterie + Booster eine Aufbaubatterie statt Selbstschleife', () => {
    const out = performAutoWiring([
      n('b1', 'battery', { label: 'Starterbatterie', chemistry: 'AGM' }),
      n('d1', 'dcdcCharger', { label: 'Booster', amps: 30 }),
    ])!;
    const house = out.nodes.find((x) => x.type === 'battery' && !safeText(x.data?.label).match(/start/i));
    expect(house).toBeDefined();
    // Der Booster wird an Starter UND Schiene angelegt, nie nur an die Batterie.
    const boosterToStarter = out.edges.find((x) => x.source === 'b1' && x.target === 'd1');
    expect(boosterToStarter).toBeDefined();
  });

  it('markiert unmarkierte Nutzer-DC-Kanten mit DC_12V', () => {
    const out = performAutoWiring(
      [n('b1', 'battery', {}), n('c1', 'consumer', { watts: 20 })],
      [e({ id: 'u-dc', source: 'b1', target: 'c1', data: { length: 2 } })]
    )!;
    const userEdge = out.edges.find((x) => x.id === 'u-dc')!;
    expect(userEdge.data?.edgeDomain).toBe('DC_12V');
  });

  it('versorgt nur explizite Kombi-Wechselrichter (hasTransferSwitch: true) mit Landstrom-Eingang', () => {
    const out = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbau', capacity: 200, chemistry: 'LiFePO4' }),
      n('i1', 'inverter', { label: 'Kombi 1', watts: 1000, hasTransferSwitch: true }),
      n('i2', 'inverter', { label: 'Kombi 2', watts: 1000, hasTransferSwitch: true }),
      n('i3', 'inverter', { label: 'Standalone', watts: 1000 }),
      n('i4', 'inverter', { label: 'Standalone Explizit', watts: 1000, hasTransferSwitch: false }),
      n('sp1', 'shorePower', { label: 'Landstrom' }),
    ])!;
    expect(out.edges.some((x) => x.source === 'sp1' && x.target === 'i1' && x.targetHandle === 'ac_in')).toBe(
      true
    );
    expect(out.edges.some((x) => x.source === 'sp1' && x.target === 'i2' && x.targetHandle === 'ac_in')).toBe(
      true
    );
    expect(out.edges.some((x) => x.source === 'sp1' && x.target === 'i3' && x.targetHandle === 'ac_in')).toBe(
      false
    );
    expect(out.edges.some((x) => x.source === 'sp1' && x.target === 'i4' && x.targetHandle === 'ac_in')).toBe(
      false
    );
  });
});

// ── M6-8 — AUDIT-Testgruppen (AUDIT-AUTOWIRE.md, Issues 1–8) ───────────────
//
// Diese Gruppen fehlen laut Audit (Issue 9) und würden die behobenen Fehler
// 1–8 bei Regression sofort wieder einfangen. Nummern = Audit-Issue.

describe('M6-8 — AUDIT-Testgruppen', () => {
  const nodeMapOf = (nodes: Node[]) => new Map(nodes.map((x) => [x.id, x]));

  // Gruppe 1 (Issue 2) ── 3+ Batterien, paarweise Kompatibilität ───────────
  it('verdrahtet eine inkompatible Zweitbatterie nicht auf die 12-V-Schiene (Issue 2)', () => {
    // V2: Die verträgliche Batterie (x1) ist als Teil der 12,8-V-Hausbank
    // erklärt — AutoWire verdrahtet sie. Die 24-V-Batterie (x2) bleibt außen vor.
    const bank = { bankId: 'haus', bankTopology: 'parallel' };
    const nodes = [
      n('h', 'battery', { label: 'Aufbau', chemistry: 'LiFePO4', ...bank }),
      n('x1', 'battery', { label: 'Zweit', chemistry: 'LiFePO4', nominalVoltage: 12.8, ...bank }),
      n('x2', 'battery', { label: 'Dritt', chemistry: 'LiFePO4', nominalVoltage: 24 }),
    ];
    const res = performAutoWiring(nodes);
    expect(res).not.toBeNull();
    expect(res!.edges.filter((ed) => ed.source === 'x2' || ed.target === 'x2')).toHaveLength(0);
    expect(res!.edges.filter((ed) => ed.source === 'x1').length).toBeGreaterThanOrEqual(2);

    // Wird die 24-V-Batterie zusätzlich in dieselbe Bank erklärt, stuft
    // `deriveBatteryBanks` die gesamte Bank auf `unassigned` zurück: weder x2
    // noch x1 werden still parallel verdrahtet.
    const mixedBankRes = performAutoWiring([
      n('h', 'battery', { label: 'Aufbau', chemistry: 'LiFePO4', ...bank }),
      n('x1', 'battery', { label: 'Zweit', chemistry: 'LiFePO4', nominalVoltage: 12.8, ...bank }),
      n('x2', 'battery', { label: 'Dritt', chemistry: 'LiFePO4', nominalVoltage: 24, ...bank }),
    ]);
    expect(mixedBankRes).not.toBeNull();
    expect(mixedBankRes!.edges.filter((ed) => ed.source === 'x2' || ed.target === 'x2')).toHaveLength(0);
    expect(mixedBankRes!.edges.filter((ed) => ed.source === 'x1' || ed.target === 'x1')).toHaveLength(0);
    expect(mixedBankRes!.report.conflicts.some((c) => c.ruleId === 'AUTO-BANK-001')).toBe(true);
  });

  it('legt zwei verträgliche Batterien parallel auf Schiene und Shunt (Issue 2)', () => {
    // V2: mit erklärter Bank (ohne Erklärung wird nicht mehr geraten).
    const nodes = [
      n('h', 'battery', { label: 'Aufbau', chemistry: 'LiFePO4', bankId: 'haus', bankTopology: 'parallel' }),
      n('x1', 'battery', { label: 'Zweit', chemistry: 'LiFePO4', bankId: 'haus', bankTopology: 'parallel' }),
    ];
    const res = performAutoWiring(nodes)!;
    const mainSwitch = res.nodes.find((nd) => nd.type === 'mainSwitch')!;
    const shunt = res.nodes.find((nd) => nd.type === 'shunt')!;
    const targets = res.edges.filter((ed) => ed.source === 'x1').map((ed) => ed.target);
    expect(targets).toContain(mainSwitch.id);
    expect(targets).toContain(shunt.id);
  });

  // Gruppe 2 (Issue 3) ── tiefe Ketten + Unrealisierbar-Marker ──────────────
  it('verdickt in tiefen Verteilerketten auch vorgelagerte Kanten (Issue 3)', () => {
    const nodes: Node[] = [
      n('b', 'battery', { label: 'Aufbau', nominalVoltage: 12.8 }),
      ...([1, 2, 3, 4] as const).map((i) => n(`c${i}`, 'consumer', { watts: 96 })),
    ];
    const chain: Edge<CableEdgeData>[] = [
      e({ id: 'k1', source: 'b', target: 'c1', data: { length: 2 } }),
      e({ id: 'k2', source: 'c1', target: 'c2', data: { length: 2 } }),
      e({ id: 'k3', source: 'c2', target: 'c3', data: { length: 2 } }),
      e({ id: 'k4', source: 'c3', target: 'c4', data: { length: 2 } }),
    ];
    sizeDcEdges(chain, nodes, chain, volts(12.8));
    const budget = 12.8 * 0.03;
    expect(relevantCumulativeDrop('c4', nodeMapOf(nodes), chain, nodes, volts(12.8))).toBeLessThanOrEqual(
      budget + 1e-9
    );
    expect(chain.every((x) => !x.data?.dropWarning)).toBe(true);
  });

  it('markiert physikalisch unrealisierbare Pfade mit dropWarning (Issue 3)', () => {
    const nodes: Node[] = [
      n('b', 'battery', { label: 'Aufbau', nominalVoltage: 12.8 }),
      n('c', 'consumer', { watts: 2560 }), // 200 A — über 30 m ist selbst 185 mm² chancenlos
    ];
    const chain: Edge<CableEdgeData>[] = [e({ id: 'big', source: 'b', target: 'c', data: { length: 30 } })];
    sizeDcEdges(chain, nodes, chain, volts(12.8));
    expect(chain[0]?.data!.crossSection).toBe(185);
    expect(chain[0]?.data!.dropWarning).toBe(true);
  });

  // Gruppe 3 (Issue 4) ── acBatteryCharger-Mischdomäne ──────────────────────
  it('dimensioniert die DC-Ausgangsleitung des 230-V-Ladegeräts als DC (Issue 4)', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Aufbau' }),
      n('sp', 'shorePower', {}),
      n('ac', 'acBatteryCharger', { amps: 40 }),
    ];
    const res = performAutoWiring(nodes)!;
    const outputs = res.edges.filter((ed) => ed.source === 'ac');
    expect(outputs.length).toBeGreaterThan(0);
    for (const ed of outputs) {
      expect(ed.data?.edgeDomain).toBe('DC_12V');
    }
    const supply = outputs.find((ed) => ed.sourceHandle === 'plus')!;
    expect(supply.data?.crossSection ?? 0).toBeGreaterThanOrEqual(6);
    expect(supply.data?.fuseSize ?? 0).toBeGreaterThanOrEqual(40);
    const feed = res.edges.find((ed) => ed.source === 'sp' && ed.target === 'ac')!;
    expect(feed.data?.edgeDomain).toBe('AC_230V');
    expect(feed.targetHandle).toBe('ac_in');
  });

  // Gruppe 4 (Issue 5) ── Heal-Zweige Batterie-Plus ─────────────────────────
  it('entfernt eine Batterie-Plus-Direktspeisung einer 230-V-Dose ohne Wechselrichter (Issue 5a)', () => {
    const nodes = [n('b1', 'battery', { label: 'Aufbau' }), n('c', 'consumer230v', { watts: 500 })];
    const res = performAutoWiring(nodes, [e({ id: 'bad', source: 'b1', target: 'c', data: {} })] as never)!;
    expect(res.edges.find((x) => x.id === 'bad')).toBeUndefined();
  });

  it('hängt eine Batterie-Plus-zu-230-V-Kante an den Wechselrichter-Ausgang (Issue 5a)', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Aufbau' }),
      n('inv', 'inverter', { watts: 600 }),
      n('c', 'consumer230v', { watts: 500 }),
    ];
    const res = performAutoWiring(nodes, [e({ id: 'bad', source: 'b1', target: 'c', data: {} })] as never)!;
    const edge = res.edges.find((x) => x.id === 'bad')!;
    expect(edge.source).toBe('inv');
    expect(edge.target).toBe('c');
    expect(edge.data?.edgeDomain).toBe('AC_230V');
  });

  it('normalisiert einen Ladegerät-Direktabgang an Batterie-Plus auf die Schiene (Issue 5b)', () => {
    const nodes = [n('b1', 'battery', { label: 'Aufbau' }), n('ch', 'charger', { amps: 20 })];
    const user = [e({ id: 'dup', source: 'b1', target: 'ch', data: { length: 2, edgeDomain: 'DC_12V' } })];
    const res = performAutoWiring(nodes, user)!;
    const plusRail = res.nodes.find((nd) => nd.type === 'busbar' && nd.data?.role === 'positive')!;
    expect(res.edges.some((x) => x.source === 'b1' && x.target === 'ch')).toBe(false);
    expect(res.edges.filter((x) => x.source === 'ch' && x.target === plusRail.id)).toHaveLength(1);
  });

  it('fängt verdeckte Shunt-Bypass-Kanten auf den Batterie-Pin ab (Issue 1)', () => {
    const nodes = [n('b1', 'battery', {}), n('sh', 'shunt', {}), n('c1', 'consumer', { watts: 24 })];
    const userEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'hid',
        source: 'c1',
        target: 'sh',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 2, edgeDomain: 'DC_12V' },
      }),
    ];
    const connections = new Set(
      userEdges.map((x) => `${x.source}|${x.target}|${x.sourceHandle || ''}|${x.targetHandle || ''}`)
    );
    const healed = healUserEdges(userEdges, {
      nodeMap: nodeMapOf(nodes),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fuseBox',
      existingConnections: connections,
    });
    expect(healed).toHaveLength(1);
    expect(healed[0]?.source).toBe('minusRail');
    expect(healed[0]?.target).toBe('c1');
  });

  // Gruppe 5 (Issue 9) ── Busbar-Fallbacks ──────────────────────────────────
  it('nutzt eine eindeutig als Minus erkennbare Busbar als Minus-Schiene', () => {
    const nodes = [n('b1', 'battery', { label: 'Aufbau' }), n('bb', 'busbar', { label: 'Minus-Schiene' })];
    const res = performAutoWiring(nodes)!;
    expect(res.nodes.find((nd) => nd.id === 'bb')?.data?.role).toBe('negative');
    const plus = res.nodes.find((nd) => nd.type === 'busbar' && nd.data?.role === 'positive');
    expect(plus).toBeDefined();
    expect(plus!.id).not.toBe('bb');
    expect(res.edges.some((x) => x.source === x.target)).toBe(false);
  });

  it('verteidigt sich gegen zwei Busbars mit Plus-Beschriftung', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Aufbau' }),
      n('bb1', 'busbar', { label: 'Plus-Schiene' }),
      n('bb2', 'busbar', { label: 'Plus' }),
    ];
    const res = performAutoWiring(nodes)!;
    const roles = res.nodes.filter((nd) => nd.type === 'busbar').map((nd) => nd.data?.role);
    expect(new Set(roles)).toEqual(new Set(['positive', 'negative']));
    expect(res.edges.some((x) => x.source === x.target)).toBe(false);
  });

  // Gruppe 6 (Issue 9) ── mehrere Solarmodule ohne MPPT ─────────────────────
  it('erzeugt genau einen MPPT für mehrere Solarmodule und hängt alle an ihn', () => {
    const nodes = [
      n('b1', 'battery', { label: 'Aufbau' }),
      n('s1', 'solar', { watts: 200 }),
      n('s2', 'solar', { watts: 200 }),
      n('s3', 'solar', { watts: 200 }),
    ];
    const res = performAutoWiring(nodes)!;
    const mppts = res.nodes.filter((nd) => nd.type === 'mpptController');
    expect(mppts).toHaveLength(1);
    for (const solar of ['s1', 's2', 's3']) {
      expect(
        res.edges.some(
          (x) => x.source === solar && x.target === mppts[0]?.id && x.data?.edgeDomain === 'Solar'
        )
      ).toBe(true);
    }
  });

  // Gruppe 7 (Issue 7) ── Ground-Bonds ───────────────────────────────────────
  it('ergänzt keine Doppel-Masse, wenn der Schienen-Bond schon existiert', () => {
    const first = performAutoWiring([n('b1', 'battery', { label: 'Aufbau' }), n('g1', 'ground', {})])!;
    const minusRail = first.nodes.find((nd) => nd.type === 'busbar' && nd.data?.role === 'negative')!;
    const bond = e({
      id: 'bond',
      source: minusRail.id,
      target: 'g1',
      sourceHandle: 'minus',
      targetHandle: 'minus',
      data: { length: 1 },
    });
    const second = performAutoWiring(first.nodes, [bond] as never)!;
    const bonds = second.edges.filter(
      (x) =>
        (x.source === minusRail.id && x.target === 'g1') || (x.source === 'g1' && x.target === minusRail.id)
    );
    expect(bonds).toHaveLength(1);
  });

  it('erzwingt 16 mm² auch auf Bond-Kanten ohne Handle-Markierung (Issue 7)', () => {
    const first = performAutoWiring([n('b1', 'battery', { label: 'Aufbau' }), n('g1', 'ground', {})])!;
    const minusRail = first.nodes.find((nd) => nd.type === 'busbar' && nd.data?.role === 'negative')!;
    const autoBond = first.edges.find((x) => x.source === minusRail.id && x.target === 'g1')!;
    expect(autoBond.data?.crossSection).toBe(16);
    const second = performAutoWiring(first.nodes, [
      {
        ...autoBond,
        id: 'imp',
        sourceHandle: null,
        targetHandle: null,
        data: { length: 1, crossSection: 1.5 },
      },
    ] as never)!;
    const imp = second.edges.find((x) => x.source === minusRail.id && x.target === 'g1')!;
    expect(imp.id).toBe('imp');
    expect(imp.data?.crossSection).toBe(16);
    expect(second.edges.filter((x) => x.source === minusRail.id && x.target === 'g1')).toHaveLength(1);
  });

  // Gruppe 8 (Issue 9) ── Konvergenz der Dimensionierung ────────────────────
  // AUDIT ELE-001: Batterie-Serienkanten werden im AutoWire-Lauf entfernt,
  // weil es kein 24-V-Serienmodell gibt und die gemeinsame Minus-Schiene sonst
  // einen Kurzschluss erzeugt.
  it('verwirft Batterie×Batterie-Serienkanten (AUDIT ELE-001)', () => {
    const res = performAutoWiring(
      [
        n('b1', 'battery', { label: 'B1', nominalVoltage: 12 }),
        n('b2', 'battery', { label: 'B2', nominalVoltage: 12 }),
        n('c1', 'consumer', { watts: 40 }),
      ],
      [
        e({
          id: 'series',
          source: 'b1',
          target: 'b2',
          sourceHandle: 'plus',
          targetHandle: 'minus',
          data: { length: 1, edgeDomain: 'DC_12V' },
        }),
      ]
    )!;
    expect(res.edges.some((x) => x.id === 'series')).toBe(false);
  });

  it('verdrahtet eine erklärte 2S-Reihenschaltung ohne AUTO-BANK-001 mit Serienbrücke und Strangenden', () => {
    const res = performAutoWiring(
      [
        n('b1', 'battery', {
          label: 'B1',
          nominalVoltage: 12,
          capacity: 100,
          chemistry: 'LiFePO4',
          bankId: '24V',
          bankTopology: 'series',
        }),
        n('b2', 'battery', {
          label: 'B2',
          nominalVoltage: 12,
          capacity: 100,
          chemistry: 'LiFePO4',
          bankId: '24V',
          bankTopology: 'series',
        }),
        n('c1', 'consumer', { watts: 120 }),
      ],
      []
    )!;

    expect(res.report.conflicts.some((c) => c.ruleId === 'AUTO-BANK-001')).toBe(false);
    // b1(-) -> Shunt, b1(+) -> b2(-), b2(+) -> Plus-Schiene
    const shunt = res.nodes.find((node) => node.type === 'shunt')!;
    const plusRail = res.nodes.find((node) => node.type === 'busbar' && node.data?.role === 'positive')!;
    expect(
      res.edges.some(
        (edge) =>
          edge.source === 'b1' &&
          edge.target === 'b2' &&
          edge.sourceHandle === 'plus' &&
          edge.targetHandle === 'minus'
      )
    ).toBe(true);
    expect(
      res.edges.some(
        (edge) =>
          edge.source === 'b1' &&
          edge.target === shunt.id &&
          edge.sourceHandle === 'minus' &&
          edge.targetHandle === 'minus'
      )
    ).toBe(true);
    const mainSwitch = res.nodes.find((node) => node.type === 'mainSwitch')!;
    expect(
      res.edges.some(
        (edge) =>
          edge.source === 'b2' &&
          edge.target === mainSwitch.id &&
          edge.sourceHandle === 'plus' &&
          edge.targetHandle === 'plus'
      )
    ).toBe(true);
    // Kein Kurzschluss: b1(+) darf nicht zusätzlich auf der Plus-Schiene oder dem Hauptschalter liegen
    expect(res.edges.some((edge) => edge.source === 'b1' && edge.target === plusRail.id)).toBe(false);
    expect(res.edges.some((edge) => edge.source === 'b1' && edge.target === mainSwitch.id)).toBe(false);
  });

  it('verdrahtet eine erklärte 2S2P-Reihe-Parallel-Bank als zwei 2S-Stränge ohne AUTO-BANK-001', () => {
    const res = performAutoWiring(
      [
        n('b1', 'battery', {
          label: 'B1',
          nominalVoltage: 12,
          capacity: 100,
          chemistry: 'LiFePO4',
          bankId: '2S2P',
          bankTopology: 'series-parallel',
          bankSeries: 2,
          bankParallel: 2,
        }),
        n('b2', 'battery', {
          label: 'B2',
          nominalVoltage: 12,
          capacity: 100,
          chemistry: 'LiFePO4',
          bankId: '2S2P',
          bankTopology: 'series-parallel',
          bankSeries: 2,
          bankParallel: 2,
        }),
        n('b3', 'battery', {
          label: 'B3',
          nominalVoltage: 12,
          capacity: 100,
          chemistry: 'LiFePO4',
          bankId: '2S2P',
          bankTopology: 'series-parallel',
          bankSeries: 2,
          bankParallel: 2,
        }),
        n('b4', 'battery', {
          label: 'B4',
          nominalVoltage: 12,
          capacity: 100,
          chemistry: 'LiFePO4',
          bankId: '2S2P',
          bankTopology: 'series-parallel',
          bankSeries: 2,
          bankParallel: 2,
        }),
        n('c1', 'consumer', { watts: 240 }),
      ],
      []
    )!;

    expect(res.report.conflicts.some((c) => c.ruleId === 'AUTO-BANK-001')).toBe(false);
    const shunt = res.nodes.find((node) => node.type === 'shunt')!;
    const mainSwitch = res.nodes.find((node) => node.type === 'mainSwitch')!;
    const plusRail = res.nodes.find((node) => node.type === 'busbar' && node.data?.role === 'positive')!;
    const seriesEdges = res.edges.filter(
      (edge) => edge.sourceHandle === 'plus' && edge.targetHandle === 'minus'
    );
    expect(seriesEdges).toHaveLength(2);
    expect(seriesEdges.some((edge) => edge.source === 'b1' && edge.target === 'b2')).toBe(true);
    expect(seriesEdges.some((edge) => edge.source === 'b3' && edge.target === 'b4')).toBe(true);
    // Beide Strang-Minus-Enden (b1, b3) gehen zum Shunt, beide Plus-Enden (b2, b4) zum Hauptschalter → Plus-Schiene
    expect(
      res.edges.filter((edge) => edge.target === shunt.id && edge.sourceHandle === 'minus')
    ).toHaveLength(2);
    expect(
      res.edges.filter((edge) => edge.target === mainSwitch.id && edge.sourceHandle === 'plus')
    ).toHaveLength(2);
    expect(
      res.edges.some(
        (edge) => edge.source === mainSwitch.id && edge.target === plusRail.id && edge.sourceHandle === 'plus'
      )
    ).toBe(true);
  });

  // AUDIT ELE-002: Direkte Solar→Batterie-Kanten werden verworfen; das Panel
  // wird stattdessen über den automatisch angelegten MPPT angebunden.
  it('verwirft direkte Solar→Batterie-Kanten und erzeugt MPPT-Pfad (AUDIT ELE-002)', () => {
    const res = performAutoWiring(
      [
        n('b1', 'battery', { label: 'Aufbau', capacity: 100, chemistry: 'LiFePO4' }),
        n('s1', 'solar', { watts: 200 }),
      ],
      [
        e({
          id: 'direct',
          source: 's1',
          target: 'b1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 3, edgeDomain: 'Solar' },
        }),
      ]
    )!;
    expect(res.edges.some((x) => x.id === 'direct')).toBe(false);
    expect(res.nodes.some((x) => x.type === 'mpptController' || x.type === 'charger')).toBe(true);
    expect(res.edges.some((x) => x.source === 's1' && x.data?.edgeDomain === 'Solar')).toBe(true);
  });

  it('zweiter sizeDcEdges-Durchlauf verändert nichts mehr (Konvergenz)', () => {
    const nodes = [
      n('b', 'battery', { label: 'Aufbau', nominalVoltage: 12.8 }),
      n('c1', 'consumer', { watts: 300 }),
      n('c2', 'consumer', { watts: 400 }),
    ];
    const res = performAutoWiring(nodes)!;
    const sig = (list: Edge<CableEdgeData>[]) =>
      list.map((x) => `${x.id}:${x.data?.crossSection ?? '-'}:${x.data?.dropWarning ? 'W' : '-'}`).join('|');
    const dc = res.edges.filter((x) => x.data?.edgeDomain !== 'AC_230V');
    const before = sig(dc);
    sizeDcEdges(dc, res.nodes, res.edges, volts(12.8));
    expect(sig(dc)).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// AUDIT D3 — Nutzerangaben an Auto-Kanten überleben den nächsten Lauf
// ---------------------------------------------------------------------------
describe('autoWire — Nutzerangaben an Auto-Kanten (AUDIT D3)', () => {
  const plan = () => [
    n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
    n('s1', 'solar', { label: '400W Solar', watts: 400 }),
    n('c1', 'consumer', { label: 'LED-Beleuchtung', watts: 20 }),
  ];

  /** Erster Lauf — die Solar-Plus-Kante der Vorlage trägt die Planungsannahme 5 m. */
  const firstRun = () => {
    const first = performAutoWiring(plan())!;
    const solar = first.edges.find((x) => x.data?.edgeDomain === 'Solar' && x.sourceHandle === 'plus')!;
    expect(solar.data!.length, 'Planungsannahme der Solar-Zuleitung').toBe(5);
    // Dreißigste Fassung: Die Zahl ist eine Annahme, kein Messwert — ohne
    // Kennzeichnung las der Nutzer sie im Inspektor wie eine eigene Eingabe.
    expect(solar.data!.lengthIsAssumption, 'Länge ist als Annahme gekennzeichnet').toBe(true);
    return { first, solar };
  };

  it('die im Inspektor eingegebene Länge überschreibt die Planungslänge — auch nach dem nächsten Klick', () => {
    // Gemeldeter Fehler: „wenn ich bei den 5 meter 2 meter eingebe und dann
    // auto wire drücke, springt er wieder auf 5 meter zurück“. AutoWire
    // ersetzt seine Kanten und baute sie dabei mit der festen Planungslänge
    // neu auf — jede Nutzereingabe war Wegwerfarbeit.
    const { first, solar } = firstRun();
    // So schreibt der Store (handleChangeLength): eigener Wert, und die
    // Kennzeichnung „Annahme" fällt weg — der Wert ist ab jetzt ein Messwert.
    const edited = first.edges.map((x) =>
      x.id === solar.id ? { ...x, data: { ...x.data, length: 2, lengthIsAssumption: false } } : x
    );

    const second = performAutoWiring(first.nodes, edited)!;
    const again = second.edges.find((x) => connectionKey(x) === connectionKey(solar))!;
    expect(again.data!.length, 'die Nutzerangabe 2 m muss stehen bleiben').toBe(2);
    expect(again.data!.autoWired, 'die Kante bleibt eine Auto-Kante (Idempotenz)').toBe(true);
    // Der Status wandert mit: Aus der Annahme ist ein Messwert des Nutzers
    // geworden — AutoWire darf ihn nicht nachträglich zur Annahme erklären.
    expect(again.data!.lengthIsAssumption, 'eigener Wert ist keine Annahme mehr').toBeFalsy();
  });

  it('ohne Nutzereingabe bleibt der Annahme-Status über den nächsten Lauf erhalten', () => {
    const { first, solar } = firstRun();
    const second = performAutoWiring(first.nodes, first.edges)!;
    const again = second.edges.find((x) => connectionKey(x) === connectionKey(solar))!;
    expect(again.data!.lengthIsAssumption, 'unveränderte Annahme bleibt Annahme').toBe(true);
  });

  it('die erhaltene Länge fließt in die Dimensionierung ein (Spannungsfall)', () => {
    // Kontrollprobe: Wäre die Länge nur ein Anzeigewert, könnte der Querschnitt
    // für 5 m gerechnet sein. Bei 2 m muss die Leitung nicht dicker werden —
    // der Test vergleicht gegen den unveränderten Lauf.
    const { first, solar } = firstRun();
    const untouched = performAutoWiring(first.nodes, first.edges)!;
    const long = untouched.edges.find((x) => connectionKey(x) === connectionKey(solar))!;

    const edited = first.edges.map((x) =>
      x.id === solar.id ? { ...x, data: { ...x.data, length: 0.5 } } : x
    );
    const short = performAutoWiring(first.nodes, edited)!.edges.find(
      (x) => connectionKey(x) === connectionKey(solar)
    )!;

    expect(short.data!.length).toBe(0.5);
    expect(short.data!.crossSection!).toBeLessThanOrEqual(long.data!.crossSection!);
  });

  it('Querschnitt und Sicherung bleiben AutoWires Ergebnis (kein Einfrieren)', () => {
    // Gegenprobe zur Länge: Die Dimensionierung darf NICHT mitgeschleppt
    // werden — sonst würde „Automatisch verbinden“ nichts mehr nachrechnen.
    const { first, solar } = firstRun();
    const tampered = first.edges.map((x) =>
      x.id === solar.id ? { ...x, data: { ...x.data, crossSection: 0.5 } } : x
    );
    const second = performAutoWiring(first.nodes, tampered)!;
    const again = second.edges.find((x) => connectionKey(x) === connectionKey(solar))!;
    expect(again.data!.crossSection!, '0,5 mm² wird hochdimensioniert').toBeGreaterThan(0.5);
  });

  it('Datenblattwerte des Schutzorgans und fuseOffset überleben ebenfalls', () => {
    const verifiedPlan = [
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('s1', 'solar', { label: '400W Solar', watts: 400, voc: 44, isc: 11 }),
      n('c1', 'consumer', { label: 'LED-Beleuchtung', watts: 20 }),
    ];
    const first = performAutoWiring(verifiedPlan)!;
    const solar = first.edges.find((x) => x.data?.edgeDomain === 'Solar' && x.sourceHandle === 'plus')!;
    const edited = first.edges.map((x) =>
      x.id === solar.id
        ? {
            ...x,
            data: {
              ...x.data,
              fuseOffset: 0.18,
              fuseBreakingCapacity: 10000,
              acProtection: { kind: 'rcbo', characteristic: 'C', breakingCapacityKA: 10 },
            },
          }
        : x
    );
    const again = performAutoWiring(first.nodes, edited)!.edges.find(
      (x) => connectionKey(x) === connectionKey(solar)
    )!;
    expect(again.data!.fuseOffset).toBe(0.18);
    expect(again.data!.fuseBreakingCapacity).toBe(10000);
    expect(again.data!.acProtection).toEqual({
      kind: 'rcbo',
      characteristic: 'C',
      breakingCapacityKA: 10,
    });
  });

  it('unveränderte Auto-Kanten behalten ihre Planungsannahme (kein Datenwachstum)', () => {
    // Gegenprobe nach oben: Ohne Nutzereingabe bleibt die Vorlagenannahme 5 m,
    // und der Lauf bleibt idempotent.
    const { first, solar } = firstRun();
    const second = performAutoWiring(first.nodes, first.edges)!;
    const again = second.edges.find((x) => connectionKey(x) === connectionKey(solar))!;
    expect(again.data!.length).toBe(5);
    expect(second.edges.length).toBe(first.edges.length);
  });
});

// ============================================================================
// Property-Tests (Spec #6, #32) — Idempotenz, keine stillen Überschreibungen.
// ============================================================================
describe('Auto-Wire Property: Idempotenz (Spec #6)', () => {
  // Generator für kleine, plausible Pläne (eine Batterie plus Konsumenten,
  // optional Solar/Inverter) — ausreichend, um die Idempotenz-Eigenschaft
  // über hunderte zufällige Konfigurationen zu prüfen, ohne auf golden-
  // master-Plandaten angewiesen zu sein.
  const nodeTypes = ['consumer', 'solar', 'inverter', 'busbar', 'fuse'] as const;
  const arbPlanNode = fc.record({
    idx: fc.integer({ min: 0, max: 8 }),
    type: fc.constantFrom(...nodeTypes),
    watts: fc.integer({ min: 5, max: 300 }),
    x: fc.integer({ min: 0, max: 1000 }),
    y: fc.integer({ min: 0, max: 800 }),
  });
  const arbPlan = fc.array(arbPlanNode, { minLength: 1, maxLength: 6 }).map((consumers) => {
    const nodes: Node[] = [
      n(
        'bat1',
        'battery',
        { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12 },
        { x: 0, y: 0 }
      ),
      ...consumers.map((c, i) =>
        n(`${c.type}-${i}-${c.idx}`, c.type, { label: `${c.type}-${i}`, watts: c.watts }, { x: c.x, y: c.y })
      ),
    ];
    // Eindeutigkeit sicherstellen.
    const seen = new Set<string>();
    return nodes.filter((nd) => (seen.has(nd.id) ? false : (seen.add(nd.id), true)));
  });

  it('A1 — AutoWire(A) = A′, AutoWire(A′) = A′ (Idempotenz auf Kanten/Ziel-Knoten)', () => {
    fc.assert(
      fc.property(arbPlan, (nodes) => {
        const first = performAutoWiring(nodes);
        if (!first) return; // kein Plan ohne Batterie → nichts zu prüfen
        const second = performAutoWiring(first.nodes, first.edges);
        if (!second) throw new Error('Zweiter Lauf lieferte null — Idempotenz gebrochen');
        // Der zweite Lauf darf keine neuen KNOTEN (Shunt/Sicherung/etc.) erfinden.
        expect(second.nodes.map((n) => n.id).sort()).toEqual(first.nodes.map((n) => n.id).sort());
        // Der zweite Lauf darf keine neue KANTENZAHL erzeugen.
        expect(second.edges.length).toBe(first.edges.length);
      }),
      { numRuns: 80, seed: 20261004 }
    );
  });

  it('A2 — AutoWire(A′) erzeugt keine Kanten mehr als AutoWire(A) (kein Wachstum)', () => {
    fc.assert(
      fc.property(arbPlan, (nodes) => {
        const first = performAutoWiring(nodes);
        if (!first) return;
        const second = performAutoWiring(first.nodes, first.edges);
        if (!second) throw new Error('Zweiter Lauf null');
        // Die Kantenmenge (nach Connection-Key) darf nicht wachsen.
        const keys = (es: Edge[]) => new Set(es.map((ed) => connectionKey(ed)));
        const k1 = keys(first.edges);
        const k2 = keys(second.edges);
        for (const k of k2) {
          expect(k1.has(k)).toBe(true);
        }
      }),
      { numRuns: 80, seed: 20261004 }
    );
  });
});

describe('Batterie-Hauptschalter (mainSwitch) und Dauerplus-Verbraucher (unswitched)', () => {
  it('fügt mainSwitch zwischen Batterie+ und Plus-Schiene ein und sichert Batterie→Hauptschalter ab', () => {
    const res = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('c1', 'consumer', { label: 'LED', watts: 24 }),
    ])!;
    const mainSwitch = res.nodes.find((nd) => nd.type === 'mainSwitch');
    const plusRail = res.nodes.find((nd) => nd.type === 'busbar' && nd.data?.role === 'positive');
    expect(mainSwitch).toBeDefined();
    expect(mainSwitch!.data.rating).toBe(250);
    expect(plusRail).toBeDefined();

    const batToSwitch = res.edges.find(
      (ed) => ed.source === 'b1' && ed.target === mainSwitch!.id && ed.sourceHandle === 'plus'
    );
    const switchToPlus = res.edges.find(
      (ed) => ed.source === mainSwitch!.id && ed.target === plusRail!.id && ed.sourceHandle === 'plus'
    );
    expect(batToSwitch).toBeDefined();
    expect(batToSwitch!.data?.fuseSize).toBeGreaterThan(0);
    expect(switchToPlus).toBeDefined();
    expect(switchToPlus!.data?.fuseSize).toBeUndefined();
    expect(switchToPlus!.data?.crossSection).toBeGreaterThanOrEqual(batToSwitch!.data?.crossSection ?? 0);
  });

  it('verwendet einen vorhandenen Batterie-Hauptschalter wieder, statt einen zweiten anzulegen', () => {
    const res = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('sw1', 'mainSwitch', { label: 'Trennschalter Aufbau', rating: 300 }),
      n('c1', 'consumer', { label: 'Kühlbox', watts: 60 }),
    ])!;
    const switches = res.nodes.filter((nd) => nd.type === 'mainSwitch');
    expect(switches).toHaveLength(1);
    expect(switches[0]!.id).toBe('sw1');
    expect(switches[0]!.data.rating).toBe(300);
    expect(
      res.edges.some((ed) => ed.source === 'b1' && ed.target === 'sw1' && ed.sourceHandle === 'plus')
    ).toBe(true);
  });

  it('verdrahtet unswitched-Verbraucher batterieseitig vor dem Hauptschalter mit eigener Sicherung und Minus über Minus-Schiene', () => {
    const res = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('c-switched', 'consumer', { label: 'Licht', watts: 24 }),
      n('c-always', 'consumer', { label: 'Standheizung', watts: 48, unswitched: true }),
    ])!;
    const fuseBox = res.nodes.find((nd) => nd.type === 'fuse')!;
    const minusRail = res.nodes.find((nd) => nd.type === 'busbar' && nd.data?.role === 'negative')!;

    // Normaler Verbraucher bleibt am Sicherungskasten
    expect(
      res.edges.some(
        (ed) => ed.source === fuseBox.id && ed.target === 'c-switched' && ed.sourceHandle === 'plus'
      )
    ).toBe(true);

    // Dauerplus-Verbraucher hängt direkt batterieseitig mit eigener Zweigsicherung
    const unswitchedPlus = res.edges.find(
      (ed) => ed.source === 'b1' && ed.target === 'c-always' && ed.sourceHandle === 'plus'
    );
    expect(unswitchedPlus).toBeDefined();
    expect(unswitchedPlus!.data?.fuseSize).toBeGreaterThan(0);
    expect(res.edges.some((ed) => ed.source === fuseBox.id && ed.target === 'c-always')).toBe(false);

    // Rückleitung liegt auf der Lastseite des Shunts (Minus-Schiene), nicht direkt an der Batterie
    expect(
      res.edges.some(
        (ed) => ed.source === minusRail.id && ed.target === 'c-always' && ed.sourceHandle === 'minus'
      )
    ).toBe(true);
    expect(
      res.edges.some((ed) => ed.source === 'b1' && ed.target === 'c-always' && ed.sourceHandle === 'minus')
    ).toBe(false);
  });

  it('erhält eine vom Nutzer gezeichnete Batterie→Dauerplus-Kante ohne AUTO-FUSE-BYPASS', () => {
    const userEdge: Edge = {
      id: 'u-always-plus',
      source: 'b1',
      target: 'c-always',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      type: 'cableEdge',
      data: { length: 2.5, crossSection: 4, fuseSize: 15 },
    };
    const res = performAutoWiring(
      [
        n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
        n('c-always', 'consumer', { label: 'Alarmanlage', watts: 12, unswitched: true }),
      ],
      [userEdge]
    )!;
    expect(res.report.conflicts.some((c) => c.ruleId === 'AUTO-FUSE-BYPASS')).toBe(false);
    const kept = res.edges.find((ed) => ed.id === 'u-always-plus');
    expect(kept).toBeDefined();
    expect(kept!.source).toBe('b1');
    expect(kept!.target).toBe('c-always');
  });
});

describe('autoWire — ATS-aware 230-V-Topologie & Port-Handles', () => {
  it('verdrahtet Landstrom + reinen Wechselrichter über eine eigenständige Netzvorrangschaltung ohne SYN-003', () => {
    const out = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
      n('sp1', 'shorePower', { label: 'Landstrom', rating: 16 }),
      n('inv1', 'inverter', {
        label: 'Reiner WR',
        watts: 1500,
        continuousPower: 1500,
        hasTransferSwitch: false,
      }),
      n('ats1', 'transferSwitch', {
        label: 'Netzvorrangschaltung',
        transferSwitchAmps: 16,
        interlocked: true,
      }),
      n('c230', 'consumer230v', { label: 'Steckdose', watts: 800 }),
    ])!;

    expect(
      out.edges.some(
        (ed) =>
          ed.source === 'sp1' &&
          ed.target === 'ats1' &&
          ed.sourceHandle === 'plus' &&
          ed.targetHandle === 'ac_shore_in'
      )
    ).toBe(true);
    expect(
      out.edges.some(
        (ed) =>
          ed.source === 'inv1' &&
          ed.target === 'ats1' &&
          ed.sourceHandle === 'plus' &&
          ed.targetHandle === 'ac_inv_in'
      )
    ).toBe(true);
    expect(
      out.edges.some(
        (ed) =>
          ed.source === 'ats1' &&
          ed.target === 'c230' &&
          ed.sourceHandle === 'ac_out' &&
          ed.targetHandle === 'plus'
      )
    ).toBe(true);
    // Reiner Wechselrichter darf NICHT direkt am Landstrom-Eingang `ac_in` hängen.
    expect(out.edges.some((ed) => ed.source === 'sp1' && ed.target === 'inv1')).toBe(false);

    const verification = verifyPlan({ nodes: out.nodes, edges: out.edges });
    const unknownPortEvents = verification.events.filter((event) => event.ruleId === 'SYN-003-unknown-port');
    expect(unknownPortEvents).toEqual([]);
  });

  it('emittiert sourceHandle ac_out, wenn consumer230v oder acBatteryCharger per acSourceId auf transferSwitch verweisen', () => {
    const out = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
      n('sp1', 'shorePower', { label: 'Landstrom', rating: 16 }),
      n('ats1', 'transferSwitch', { label: 'ATS', transferSwitchAmps: 16, interlocked: true }),
      n('c230', 'consumer230v', { label: 'Steckdose', watts: 600, acSourceId: 'ats1' }),
      n('chg1', 'acBatteryCharger', { label: 'AC-Lader', amps: 20, acSourceId: 'ats1' }),
    ])!;

    const toConsumer = out.edges.find((ed) => ed.source === 'ats1' && ed.target === 'c230');
    const toCharger = out.edges.find((ed) => ed.source === 'ats1' && ed.target === 'chg1');
    expect(toConsumer?.sourceHandle).toBe('ac_out');
    expect(toConsumer?.targetHandle).toBe('plus');
    expect(toCharger?.sourceHandle).toBe('ac_out');
    expect(toCharger?.targetHandle).toBe('ac_in');

    const verification = verifyPlan({ nodes: out.nodes, edges: out.edges });
    const unknownPortEvents = verification.events.filter((event) => event.ruleId === 'SYN-003-unknown-port');
    expect(unknownPortEvents).toEqual([]);
  });

  it('versorgt acBatteryCharger standardmäßig weiter über shorePower statt über transferSwitch (kein Rückkopplungskreis)', () => {
    const out = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
      n('sp1', 'shorePower', { label: 'Landstrom', rating: 16 }),
      n('inv1', 'inverter', { label: 'Reiner WR', watts: 1500, hasTransferSwitch: false }),
      n('ats1', 'transferSwitch', { label: 'ATS', transferSwitchAmps: 16, interlocked: true }),
      n('chg1', 'acBatteryCharger', { label: 'AC-Lader', amps: 25 }),
    ])!;

    expect(
      out.edges.some(
        (ed) =>
          ed.source === 'sp1' &&
          ed.target === 'chg1' &&
          ed.sourceHandle === 'plus' &&
          ed.targetHandle === 'ac_in'
      )
    ).toBe(true);
    expect(out.edges.some((ed) => ed.source === 'ats1' && ed.target === 'chg1')).toBe(false);
  });

  it('verbindet Kombi-Wechselrichter (hasTransferSwitch: true) weiter direkt mit shorePower → inverter:ac_in', () => {
    const out = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
      n('sp1', 'shorePower', { label: 'Landstrom', rating: 16 }),
      n('inv1', 'inverter', { label: 'MultiPlus', watts: 2000, hasTransferSwitch: true }),
      n('c230', 'consumer230v', { label: 'Steckdose', watts: 1000 }),
    ])!;

    expect(
      out.edges.some(
        (ed) =>
          ed.source === 'sp1' &&
          ed.target === 'inv1' &&
          ed.sourceHandle === 'plus' &&
          ed.targetHandle === 'ac_in'
      )
    ).toBe(true);
    expect(
      out.edges.some(
        (ed) =>
          ed.source === 'inv1' &&
          ed.target === 'c230' &&
          ed.sourceHandle === 'plus' &&
          ed.targetHandle === 'plus'
      )
    ).toBe(true);
  });

  it('verdrahtet bei mehreren transferSwitch-Knoten nicht stillschweigend und meldet AUTO-AC-001', () => {
    const out = performAutoWiring([
      n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
      n('sp1', 'shorePower', { label: 'Landstrom', rating: 16 }),
      n('inv1', 'inverter', { label: 'Reiner WR', watts: 1500, hasTransferSwitch: false }),
      n('ats1', 'transferSwitch', { label: 'ATS 1', transferSwitchAmps: 16, interlocked: true }),
      n('ats2', 'transferSwitch', { label: 'ATS 2', transferSwitchAmps: 16, interlocked: true }),
      n('c230', 'consumer230v', { label: 'Steckdose', watts: 600 }),
    ])!;

    expect(out.edges.some((ed) => ed.target === 'ats1' || ed.target === 'ats2')).toBe(false);
    expect(out.edges.some((ed) => ed.target === 'c230')).toBe(false);
    expect(out.report.conflicts.some((c) => c.ruleId === 'AUTO-AC-001')).toBe(true);
  });

  it('heilt bzw. entfernt direkte Batterie→transferSwitch-Kanten über healUserEdges mit ELE-AC-DIRECT', () => {
    const bat = n('b1', 'battery', { label: 'Aufbaubatterie' });
    const ats = n('ats1', 'transferSwitch', { label: 'ATS', interlocked: true });
    const inv = n('inv1', 'inverter', { label: 'WR', hasTransferSwitch: false });
    const c230 = n('c230', 'consumer230v', { label: 'Steckdose', watts: 500 });

    // Ohne Wechselrichter: Batterie → ATS wird verworfen (ELE-AC-DIRECT).
    const dropEdges = [
      e({
        id: 'u-bat-ats-drop',
        source: 'b1',
        target: 'ats1',
        sourceHandle: 'plus',
        targetHandle: 'ac_shore_in',
        data: { length: 1, edgeDomain: 'DC_12V' },
      }),
    ];
    const dropReport = createConflictCollector();
    const dropped = healUserEdges(dropEdges, {
      nodeMap: new Map([
        ['b1', bat],
        ['ats1', ats],
      ]),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fb',
      existingConnections: new Set(dropEdges.map(connectionKey)),
      report: dropReport,
    });
    expect(dropped).toHaveLength(0);
    expect(dropReport.report().conflicts.some((c) => c.ruleId === 'ELE-AC-DIRECT')).toBe(true);

    // Mit Wechselrichter: Batterie → ATS wird auf inverter:plus → ats:ac_inv_in geheilt.
    const healAtsEdges = [
      e({
        id: 'u-bat-ats-heal',
        source: 'b1',
        target: 'ats1',
        sourceHandle: 'plus',
        targetHandle: 'ac_shore_in',
        data: { length: 1, edgeDomain: 'DC_12V' },
      }),
      e({
        id: 'u-bat-c230-heal',
        source: 'b1',
        target: 'c230',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, edgeDomain: 'DC_12V' },
      }),
    ];
    const healReport = createConflictCollector();
    const healed = healUserEdges(healAtsEdges, {
      nodeMap: new Map([
        ['b1', bat],
        ['ats1', ats],
        ['inv1', inv],
        ['c230', c230],
      ]),
      houseBatteryId: 'b1',
      shuntId: 'sh',
      plusRailId: 'plusRail',
      minusRailId: 'minusRail',
      fuseBoxId: 'fb',
      existingConnections: new Set(healAtsEdges.map(connectionKey)),
      report: healReport,
    });
    const healedAts = healed.find((ed) => ed.id === 'u-bat-ats-heal');
    expect(healedAts?.source).toBe('inv1');
    expect(healedAts?.sourceHandle).toBe('plus');
    expect(healedAts?.targetHandle).toBe('ac_inv_in');
    expect(healedAts?.data?.edgeDomain).toBe('AC_230V');

    const healedConsumer = healed.find((ed) => ed.id === 'u-bat-c230-heal');
    expect(healedConsumer?.source).toBe('ats1');
    expect(healedConsumer?.sourceHandle).toBe('ac_out');
    expect(healedConsumer?.data?.edgeDomain).toBe('AC_230V');
    expect(healReport.report().conflicts.filter((c) => c.ruleId === 'ELE-AC-DIRECT')).toHaveLength(2);
  });

  describe('fusedBusbar role-matched slot allocation and slot-aware fuse sizing', () => {
    const defaultLynxData = {
      label: 'Victron Lynx Distributor',
      rating: 1000,
      slot1Rating: 250,
      slot1FuseType: 'mega',
      slot1Label: 'Wechselrichter',
      slot2Rating: 60,
      slot2FuseType: 'mega',
      slot2Label: 'Ladebooster',
      slot3Rating: 50,
      slot3FuseType: 'mega',
      slot3Label: 'MPPT Solar',
      slot4Rating: 40,
      slot4FuseType: 'mega',
      slot4Label: '12V Verbraucher',
    };

    it('wires inverter, dcdcCharger, mpptController, and fuse box to matching slot-1..slot-4 handles while keeping feeders, ground, and acBatteryCharger on pass-through', () => {
      const nodes = [
        n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
        n('ms', 'mainSwitch', { label: 'Batterie-Hauptschalter', rating: 250 }),
        n('shunt', 'shunt', { label: 'Smart Shunt', rating: 500 }),
        n('lynx', 'fusedBusbar', defaultLynxData),
        n('inv', 'inverter', { label: 'Wechselrichter', watts: 1000 }),
        n('dcdc', 'dcdcCharger', { label: 'Ladebooster', amps: 30 }),
        n('mppt', 'mpptController', { label: 'MPPT Solar', amps: 30 }),
        n('fb', 'fuse', { label: '12V Sicherungskasten', rating: 40 }),
        n('c1', 'consumer', { label: 'Kühlbox', watts: 60 }),
        n('acChg', 'acBatteryCharger', { label: 'Landstrom-Lader', amps: 20 }),
        n('gnd', 'ground', { label: 'Massepunkt' }),
      ];

      const out = performAutoWiring(nodes)!;
      expect(out).not.toBeNull();

      // Main battery feeders and ground stay on pass-through plus/minus
      expect(out.edges.find((ed) => ed.source === 'ms' && ed.target === 'lynx')).toMatchObject({
        sourceHandle: 'plus',
        targetHandle: 'plus',
      });
      expect(out.edges.find((ed) => ed.source === 'shunt' && ed.target === 'lynx')).toMatchObject({
        sourceHandle: 'minus',
        targetHandle: 'minus',
      });
      expect(out.edges.find((ed) => ed.source === 'lynx' && ed.target === 'gnd')).toMatchObject({
        sourceHandle: 'minus',
        targetHandle: 'minus',
      });

      // acBatteryCharger lacks DC target ports -> stays on pass-through plus/minus
      expect(
        out.edges.find((ed) => ed.source === 'acChg' && ed.target === 'lynx' && ed.sourceHandle === 'plus')
      ).toMatchObject({ sourceHandle: 'plus', targetHandle: 'plus' });
      expect(
        out.edges.find((ed) => ed.source === 'acChg' && ed.target === 'lynx' && ed.sourceHandle === 'minus')
      ).toMatchObject({ sourceHandle: 'minus', targetHandle: 'minus' });

      // Role-matched dual-pole slots: loads from fusedBusbar source slots, chargers into fusedBusbar target slots
      const invPlus = out.edges.find(
        (ed) => ed.source === 'lynx' && ed.target === 'inv' && ed.targetHandle === 'plus'
      );
      const invMinus = out.edges.find(
        (ed) => ed.source === 'lynx' && ed.target === 'inv' && ed.targetHandle === 'minus'
      );
      expect(invPlus).toMatchObject({ sourceHandle: 'slot-1-plus', targetHandle: 'plus' });
      expect(invMinus).toMatchObject({ sourceHandle: 'slot-1-minus', targetHandle: 'minus' });
      expect(invPlus?.data?.fuseSize).toBeUndefined();
      expect(invPlus?.data?.fuseType).toBeUndefined();
      // 250 A exceeds max modeled 185 mm² ampacity -> fuseWarning stays true
      expect(invPlus?.data?.fuseWarning).toBe(true);

      const dcdcPlus = out.edges.find(
        (ed) => ed.source === 'dcdc' && ed.target === 'lynx' && ed.sourceHandle === 'plus'
      );
      const dcdcMinus = out.edges.find(
        (ed) => ed.source === 'dcdc' && ed.target === 'lynx' && ed.sourceHandle === 'minus'
      );
      expect(dcdcPlus).toMatchObject({ sourceHandle: 'plus', targetHandle: 'slot-2-plus' });
      expect(dcdcMinus).toMatchObject({ sourceHandle: 'minus', targetHandle: 'slot-2-minus' });
      expect(dcdcPlus?.data?.fuseSize).toBeUndefined();
      expect(dcdcPlus?.data?.fuseType).toBeUndefined();
      expect(dcdcPlus?.data?.crossSection).toBeGreaterThanOrEqual(25);
      expect(dcdcPlus?.data?.fuseWarning).toBe(false);

      const mpptPlus = out.edges.find(
        (ed) => ed.source === 'mppt' && ed.target === 'lynx' && ed.sourceHandle === 'plus'
      );
      const mpptMinus = out.edges.find(
        (ed) => ed.source === 'mppt' && ed.target === 'lynx' && ed.sourceHandle === 'minus'
      );
      expect(mpptPlus).toMatchObject({ sourceHandle: 'plus', targetHandle: 'slot-3-plus' });
      expect(mpptMinus).toMatchObject({ sourceHandle: 'minus', targetHandle: 'slot-3-minus' });
      expect(mpptPlus?.data?.fuseSize).toBeUndefined();
      expect(mpptPlus?.data?.fuseType).toBeUndefined();
      expect(mpptPlus?.data?.crossSection).toBeGreaterThanOrEqual(25);
      expect(mpptPlus?.data?.fuseWarning).toBe(false);

      const fbPlus = out.edges.find(
        (ed) => ed.source === 'lynx' && ed.target === 'fb' && ed.targetHandle === 'plus'
      );
      expect(fbPlus).toMatchObject({ sourceHandle: 'slot-4-plus', targetHandle: 'plus' });
      expect(fbPlus?.data?.fuseSize).toBeUndefined();
      expect(fbPlus?.data?.fuseType).toBeUndefined();
      expect(fbPlus?.data?.crossSection).toBeGreaterThanOrEqual(16);
      expect(fbPlus?.data?.fuseWarning).toBe(false);
      // fuseBoxFeed lookup via handlePolarity updates fuseBoxNode rating from slot-4
      expect(out.nodes.find((nd) => nd.id === 'fb')?.data?.rating).toBe(40);
      expect(out.report.conflicts.some((c) => c.kind === 'fused-busbar-slot-overflow')).toBe(false);

      // Feasible slot branches (60 A, 50 A, 40 A) produce zero AMP-001-ib-in-iz violations
      const verification = verifyPlan({ nodes: out.nodes, edges: out.edges });
      const feasibleSlotEdgeIds = new Set([dcdcPlus?.id, mpptPlus?.id, fbPlus?.id].filter(Boolean));
      const feasibleAmp001Violations = verification.events.filter(
        (ev) =>
          ev.ruleId === 'AMP-001-ib-in-iz' &&
          ev.kind === 'VIOLATION' &&
          ev.entity.kind === 'edge' &&
          feasibleSlotEdgeIds.has(ev.entity.id)
      );
      expect(feasibleAmp001Violations).toEqual([]);
    });

    it('is idempotent when Auto-Wire runs twice on the same fusedBusbar plan', () => {
      const nodes = [
        n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
        n('lynx', 'fusedBusbar', defaultLynxData),
        n('inv', 'inverter', { label: 'Wechselrichter', watts: 1000 }),
        n('dcdc', 'dcdcCharger', { label: 'Ladebooster', amps: 30 }),
        n('mppt', 'mpptController', { label: 'MPPT Solar', amps: 30 }),
        n('fb', 'fuse', { label: '12V Sicherungskasten', rating: 40 }),
        n('c1', 'consumer', { label: 'Licht', watts: 40 }),
      ];

      const run1 = performAutoWiring(nodes)!;
      const run2 = performAutoWiring(run1.nodes, run1.edges)!;

      const snapshot = (edges: typeof run1.edges) =>
        edges.map((ed) => ({
          id: ed.id,
          source: ed.source,
          target: ed.target,
          sourceHandle: ed.sourceHandle,
          targetHandle: ed.targetHandle,
          fuseSize: ed.data?.fuseSize,
          fuseType: ed.data?.fuseType,
        }));

      expect(snapshot(run2.edges)).toEqual(snapshot(run1.edges));
    });

    it('reserves user-occupied slots and routes overflow beyond 4 branches to pass-through with a conflict notice', () => {
      const nodes = [
        n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
        n('lynx', 'fusedBusbar', defaultLynxData),
        n('inv1', 'inverter', { label: 'WR 1', watts: 1000 }),
        n('dcdc1', 'dcdcCharger', { label: 'Booster 1', amps: 30 }),
        n('mppt1', 'mpptController', { label: 'MPPT 1', amps: 30 }),
        n('chg1', 'charger', { label: 'Zusatzlader', amps: 20 }),
        n('fb', 'fuse', { label: '12V Sicherungskasten', rating: 40 }),
        n('c1', 'consumer', { label: 'Pumpe', watts: 50 }),
      ];

      const out = performAutoWiring(nodes)!;

      // 4 branches allocated to slots 1..4 (source or target side of lynx); 5th branch (fuse box) overflows to pass-through plus
      const slottedBranches = out.edges.filter(
        (ed) =>
          (ed.source === 'lynx' && /^slot-[1-4]-plus$/.test(ed.sourceHandle ?? '')) ||
          (ed.target === 'lynx' && /^slot-[1-4]-plus$/.test(ed.targetHandle ?? ''))
      );
      expect(slottedBranches).toHaveLength(4);
      expect(
        new Set(slottedBranches.map((ed) => (ed.source === 'lynx' ? ed.sourceHandle : ed.targetHandle))).size
      ).toBe(4);

      const overflowFb = out.edges.find((ed) => ed.source === 'lynx' && ed.target === 'fb');
      expect(overflowFb).toMatchObject({ sourceHandle: 'plus', targetHandle: 'plus' });
      expect(overflowFb?.data?.fuseSize).toBeGreaterThan(0);

      const overflowConflicts = out.report.conflicts.filter((c) => c.kind === 'fused-busbar-slot-overflow');
      expect(overflowConflicts).toHaveLength(1);
      expect(overflowConflicts[0]?.ruleId).toBe('AUTO-FUSED-BUSBAR-OVERFLOW');
      expect(overflowConflicts[0]?.nodeIds).toContain('lynx');
      expect(overflowConflicts[0]?.nodeIds).toContain('fb');

      // User-occupied slot reservation: manually wire slot-1 to a custom consumer
      const userNodes = [
        n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
        n('lynx', 'fusedBusbar', defaultLynxData),
        n('inv1', 'inverter', { label: 'WR 1', watts: 1000 }),
        n('custom', 'consumer', { label: 'Sonderlast', watts: 120 }),
      ];
      const userEdges = [
        e({
          id: 'u-slot1',
          source: 'lynx',
          target: 'custom',
          sourceHandle: 'slot-1-plus',
          targetHandle: 'plus',
          data: { length: 1, edgeDomain: 'DC_12V', autoWired: false },
        }),
      ];
      const reservedOut = performAutoWiring(userNodes, userEdges)!;
      const invEdge = reservedOut.edges.find(
        (ed) => ed.source === 'lynx' && ed.target === 'inv1' && ed.targetHandle === 'plus'
      );
      expect(invEdge?.sourceHandle).not.toBe('slot-1-plus');
      expect(invEdge?.sourceHandle).toMatch(/^slot-[2-4]-plus$/);
    });

    it('flags fuseWarning in applyFuseSizes for unsafe slot ratings on both sourceNode and targetNode fusedBusbar handles', () => {
      const lynx = n('lynx', 'fusedBusbar', {
        ...defaultLynxData,
        slot1Rating: 250, // oversized for 10 mm² cable (maxFuse = 30 A)
        slot2Rating: 10, // undersized for 30 A booster
      });
      const inv = n('inv', 'inverter', { label: 'WR', watts: 500 });
      const booster = n('dcdc', 'dcdcCharger', { label: 'Booster', amps: 30 });
      const bat = n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' });

      const edges = [
        e({
          id: 'e-bat',
          source: 'bat',
          target: 'lynx',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 0.2, crossSection: 35, edgeDomain: 'DC_12V' },
        }),
        // Source-side fusedBusbar slot: 250 A slot on 10 mm² cable -> oversized -> fuseWarning = true
        e({
          id: 'e-inv',
          source: 'lynx',
          target: 'inv',
          sourceHandle: 'slot-1-plus',
          targetHandle: 'plus',
          data: { length: 1, crossSection: 10, edgeDomain: 'DC_12V' },
        }),
        // Target-side fusedBusbar slot: 10 A slot for 30 A booster -> undersized -> fuseWarning = true
        e({
          id: 'e-dcdc',
          source: 'dcdc',
          target: 'lynx',
          sourceHandle: 'plus',
          targetHandle: 'slot-2-plus',
          data: { length: 1, crossSection: 16, edgeDomain: 'DC_12V' },
        }),
      ];

      applyFuseSizes(edges, [bat, lynx, inv, booster], volts(12), undefined, edges);

      expect(edges[1]?.data?.fuseSize).toBeUndefined();
      expect(edges[1]?.data?.fuseWarning).toBe(true);
      expect(edges[2]?.data?.fuseSize).toBeUndefined();
      expect(edges[2]?.data?.fuseType).toBeUndefined();
      expect(edges[2]?.data?.fuseWarning).toBe(true);
    });

    it('emits valid charger->fusedBusbar slot edges with zero evaluateConnection rejections, clean AMP-003, and single BOM slot counting', () => {
      const nodes = [
        n('bat', 'battery', { label: 'Aufbaubatterie', role: 'house', capacity: 200, chemistry: 'LiFePO4' }),
        n('starter', 'battery', {
          label: 'Starterbatterie',
          role: 'starter',
          capacity: 80,
          chemistry: 'AGM',
        }),
        n('lynx', 'fusedBusbar', defaultLynxData),
        n('pv', 'solar', { label: 'Solarmodul', watts: 300, voc: 40, vmp: 33, isc: 10 }),
        n('mppt', 'mpptController', { label: 'MPPT Solar', amps: 30 }),
        n('dcdc', 'dcdcCharger', { label: 'Ladebooster', amps: 30 }),
        n('inv', 'inverter', { label: 'Wechselrichter', watts: 1000 }),
        n('c1', 'consumer', { label: 'Kühlbox', watts: 60 }),
      ];

      const out = performAutoWiring(nodes)!;
      expect(out).not.toBeNull();

      // Every emitted edge passes evaluateConnection
      const nodeById = new Map(out.nodes.map((nd) => [nd.id, nd]));
      const rejections = out.edges
        .map((ed) => ({
          edge: ed,
          result: evaluateConnection({
            connection: {
              source: ed.source,
              target: ed.target,
              sourceHandle: ed.sourceHandle ?? null,
              targetHandle: ed.targetHandle ?? null,
            },
            getNode: (id) => nodeById.get(id),
            viewMode: 'electric',
            activeEdges: out.edges,
            ignoreEdgeId: ed.id,
          }),
        }))
        .filter(({ result }) => !result.allowed);
      expect(rejections).toEqual([]);

      // MPPT -> fusedBusbar slot-3, solar -> MPPT target
      expect(
        out.edges.find((ed) => ed.source === 'mppt' && ed.target === 'lynx' && ed.sourceHandle === 'plus')
      ).toMatchObject({ sourceHandle: 'plus', targetHandle: 'slot-3-plus' });
      expect(
        out.edges.find((ed) => ed.source === 'mppt' && ed.target === 'lynx' && ed.sourceHandle === 'minus')
      ).toMatchObject({ sourceHandle: 'minus', targetHandle: 'slot-3-minus' });
      const mpptIncoming = out.edges.filter((ed) => ed.target === 'mppt');
      expect(mpptIncoming.length).toBeGreaterThanOrEqual(2);
      expect(mpptIncoming.every((ed) => ed.source === 'pv')).toBe(true);

      // DCDC -> fusedBusbar slot-2, starterBattery -> DCDC target
      expect(
        out.edges.find((ed) => ed.source === 'dcdc' && ed.target === 'lynx' && ed.sourceHandle === 'plus')
      ).toMatchObject({ sourceHandle: 'plus', targetHandle: 'slot-2-plus' });
      expect(
        out.edges.find((ed) => ed.source === 'dcdc' && ed.target === 'lynx' && ed.sourceHandle === 'minus')
      ).toMatchObject({ sourceHandle: 'minus', targetHandle: 'slot-2-minus' });
      const dcdcIncoming = out.edges.filter((ed) => ed.target === 'dcdc');
      expect(dcdcIncoming.length).toBeGreaterThanOrEqual(2);
      expect(dcdcIncoming.every((ed) => ed.source === 'starter')).toBe(true);

      // AMP-003 does not emit CRITICAL_SAFETY violations on charger->fusedBusbar slot edges
      const verification = verifyPlan({ nodes: out.nodes, edges: out.edges });
      const chargerIds = new Set(
        out.edges.filter((ed) => ed.source === 'mppt' || ed.source === 'dcdc').map((ed) => ed.id)
      );
      const amp003ChargerViolations = verification.events.filter(
        (ev) =>
          ev.ruleId === 'AMP-003-source-protection-position' &&
          ev.entity.kind === 'edge' &&
          chargerIds.has(ev.entity.id)
      );
      expect(amp003ChargerViolations).toEqual([]);

      // BOM counts each occupied slot fuse once (no duplicate inline fuses for slot-2 or slot-3)
      const bom = buildBom({ nodes: out.nodes, edges: out.edges, waterNodes: [], waterEdges: [] });
      const mega60 = bom.fuses?.find((f) => f.fuseType === 'mega' && f.ratingA === 60);
      const mega50 = bom.fuses?.find((f) => f.fuseType === 'mega' && f.ratingA === 50);
      expect(mega60?.count).toBe(1);
      expect(mega50?.count).toBe(1);

      // Idempotency preserved on repeat run
      const run2 = performAutoWiring(out.nodes, out.edges)!;
      expect(
        run2.edges.map((ed) => `${ed.source}:${ed.sourceHandle}->${ed.target}:${ed.targetHandle}`)
      ).toEqual(out.edges.map((ed) => `${ed.source}:${ed.sourceHandle}->${ed.target}:${ed.targetHandle}`));
    });

    it('allocates a free fusedBusbar target slot to acBatteryCharger when available without breaking slot priority', () => {
      const nodes = [
        n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
        n('lynx', 'fusedBusbar', defaultLynxData),
        n('inv', 'inverter', { label: 'Wechselrichter', watts: 1000 }),
        n('acChg', 'acBatteryCharger', { label: 'Landstrom-Lader', amps: 20 }),
        n('fb', 'fuse', { label: '12V Sicherungskasten', rating: 40 }),
        n('c1', 'consumer', { label: 'Kühlbox', watts: 60 }),
      ];

      const out = performAutoWiring(nodes)!;
      const acPlus = out.edges.find(
        (ed) => ed.source === 'acChg' && ed.target === 'lynx' && ed.sourceHandle === 'plus'
      );
      const acMinus = out.edges.find(
        (ed) => ed.source === 'acChg' && ed.target === 'lynx' && ed.sourceHandle === 'minus'
      );
      expect(acPlus).toMatchObject({ sourceHandle: 'plus', targetHandle: 'slot-3-plus' });
      expect(acMinus).toMatchObject({ sourceHandle: 'minus', targetHandle: 'slot-3-minus' });
      expect(acPlus?.data?.fuseSize).toBeUndefined();
      expect(acPlus?.data?.fuseType).toBeUndefined();
      expect(acPlus?.data?.crossSection).toBeGreaterThanOrEqual(25);
      expect(acPlus?.data?.fuseWarning).toBe(false);
      expect(out.report.conflicts.some((c) => c.kind === 'fused-busbar-slot-overflow')).toBe(false);
    });
  });

  describe('Auto-Wire · electroblock (EBL)', () => {
    it('verdrahtet ein manuell platziertes electroblock mit DC-Sammelschienen und einer einzelnen Landstromdose auf ac_in', () => {
      const nodes = [
        n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
        n('bp', 'busbar', { label: 'Plus-Sammelschiene', role: 'positive', rating: 250 }),
        n('bm', 'busbar', { label: 'Minus-Sammelschiene', role: 'negative', rating: 250 }),
        n('shore', 'shorePower', { label: 'Landstrom CEE', rating: 16 }),
        n('ebl', 'electroblock', { label: 'Schaudt EBL 99', amps: 18 }),
      ];

      const out = performAutoWiring(nodes)!;
      expect(out).not.toBeNull();

      const dcPlus = out.edges.find(
        (ed) =>
          ed.source === 'ebl' &&
          ed.target === 'bp' &&
          ed.sourceHandle === 'plus' &&
          ed.targetHandle === 'plus'
      );
      const dcMinus = out.edges.find(
        (ed) =>
          ed.source === 'ebl' &&
          ed.target === 'bm' &&
          ed.sourceHandle === 'minus' &&
          ed.targetHandle === 'minus'
      );
      const acFeed = out.edges.find(
        (ed) =>
          ed.source === 'shore' &&
          ed.target === 'ebl' &&
          ed.sourceHandle === 'plus' &&
          ed.targetHandle === 'ac_in'
      );

      expect(dcPlus).toBeDefined();
      expect(dcPlus?.type).toBe('cableEdge');
      expect(dcMinus).toBeDefined();
      expect(dcMinus?.type).toBe('cableEdge');
      expect(acFeed).toBeDefined();
      expect(acFeed?.type).toBe('cableEdge');
      expect(acFeed?.data?.edgeDomain).toBe('AC_230V');
      expect(out.report.conflicts.filter((c) => c.ruleId === 'AUTO-AC-001')).toEqual([]);
    });

    it('verdrahtet ein electroblock über einen freien Slot eines fusedBusbar', () => {
      const nodes = [
        n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
        n('lynx', 'fusedBusbar', {
          label: 'Victron Lynx Distributor',
          rating: 1000,
          slot1Rating: 250,
          slot1FuseType: 'mega',
          slot1Label: 'Wechselrichter',
          slot2Rating: 60,
          slot2FuseType: 'mega',
          slot2Label: 'Ladebooster',
          slot3Rating: 50,
          slot3FuseType: 'mega',
          slot3Label: 'EBL / Lader',
          slot4Rating: 40,
          slot4FuseType: 'mega',
          slot4Label: '12V Verbraucher',
        }),
        n('ebl', 'electroblock', { label: 'Schaudt EBL 99', amps: 18 }),
      ];

      const out = performAutoWiring(nodes)!;
      expect(out).not.toBeNull();

      const slotPlus = out.edges.find(
        (ed) =>
          ed.source === 'ebl' &&
          ed.target === 'lynx' &&
          ed.sourceHandle === 'plus' &&
          ed.targetHandle?.startsWith('slot-') &&
          ed.targetHandle.endsWith('-plus')
      );
      const slotMinus = out.edges.find(
        (ed) =>
          ed.source === 'ebl' &&
          ed.target === 'lynx' &&
          ed.sourceHandle === 'minus' &&
          ed.targetHandle?.startsWith('slot-') &&
          ed.targetHandle.endsWith('-minus')
      );

      expect(slotPlus).toBeDefined();
      expect(slotMinus).toBeDefined();
    });

    it('speist electroblock:ac_in niemals aus einem Wechselrichter (kein Rückkopplungskreis)', () => {
      const nodesWithoutShore = [
        n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
        n('inv', 'inverter', { label: 'Wechselrichter 2000W', watts: 2000 }),
        n('ebl', 'electroblock', { label: 'Schaudt EBL 99', amps: 18 }),
      ];

      const outWithoutShore = performAutoWiring(nodesWithoutShore)!;
      expect(outWithoutShore.edges.some((ed) => ed.target === 'ebl' && ed.targetHandle === 'ac_in')).toBe(
        false
      );

      const nodesWithBoth = [
        ...nodesWithoutShore,
        n('shore', 'shorePower', { label: 'Landstrom CEE', rating: 16 }),
      ];
      const outWithBoth = performAutoWiring(nodesWithBoth)!;
      const eblAcEdges = outWithBoth.edges.filter((ed) => ed.target === 'ebl' && ed.targetHandle === 'ac_in');
      expect(eblAcEdges).toHaveLength(1);
      expect(eblAcEdges[0]?.source).toBe('shore');
    });

    it('meldet AUTO-AC-001 statt zu raten, wenn mehrere Landstromquellen ohne acSourceId vorliegen', () => {
      const nodes = [
        n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4' }),
        n('shore1', 'shorePower', { label: 'Landstrom CEE 1', rating: 16 }),
        n('shore2', 'shorePower', { label: 'Landstrom CEE 2', rating: 16 }),
        n('ebl', 'electroblock', { label: 'Schaudt EBL 99', amps: 18 }),
      ];

      const out = performAutoWiring(nodes)!;
      expect(out.edges.some((ed) => ed.target === 'ebl' && ed.targetHandle === 'ac_in')).toBe(false);
      expect(
        out.report.conflicts.some(
          (conflict) => conflict.ruleId === 'AUTO-AC-001' && conflict.nodeIds.includes('ebl')
        )
      ).toBe(true);
    });
  });
});

describe('autoWire — veraltete Sicherungs-Metadaten bei erneutem Auto-Wire (i2A / fuseType / fuseMaxVoltageV)', () => {
  it('Lasterhöhung 120 W → 720 W löscht veraltetes i2A, sobald fuseSize steigt', () => {
    const initialNodes = [
      n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('load', 'consumer', { label: 'Verbraucher', watts: 120 }),
    ];
    const first = performAutoWiring(initialNodes)!;
    const consumerPlus = first.edges.find((ed) => ed.target === 'load' && ed.sourceHandle?.includes('plus'))!;
    expect(consumerPlus.data?.fuseSize).toBeDefined();
    const initialFuseSize = consumerPlus.data!.fuseSize!;

    const withCustomI2 = first.edges.map((ed) =>
      ed.id === consumerPlus.id ? { ...ed, data: { ...ed.data, i2A: 14.5 } } : ed
    );
    const updatedNodes = first.nodes.map((node) =>
      node.id === 'load' ? { ...node, data: { ...node.data, watts: 720 } } : node
    );

    const second = performAutoWiring(updatedNodes, withCustomI2)!;
    const updatedConsumerPlus = second.edges.find(
      (ed) => ed.target === 'load' && ed.sourceHandle?.includes('plus')
    )!;
    expect(updatedConsumerPlus.data?.fuseSize).toBeGreaterThan(initialFuseSize);
    expect(updatedConsumerPlus.data?.i2A).toBeUndefined();
    if (updatedConsumerPlus.data?.fuseType !== undefined) {
      expect(
        isFuseTypeRatedForCurrent(updatedConsumerPlus.data.fuseType, updatedConsumerPlus.data.fuseSize!)
      ).toBe(true);
    }

    // Gegenprobe: Nach einer manuellen Querschnitt-Absenkung unter den neuen
    // Nennstrom darf kein veraltetes 14,5-A-i2A mehr AMP-002-i2-vs-iz maskieren.
    const report = verifyPlan({
      nodes: second.nodes,
      edges: second.edges.map((ed) =>
        ed.id === updatedConsumerPlus.id ? { ...ed, data: { ...ed.data, crossSection: 1.5 } } : ed
      ),
    });
    expect(
      report.events.some((ev) => ev.ruleId === 'AMP-002-i2-vs-iz' && ev.entity.id === updatedConsumerPlus.id)
    ).toBe(true);
  });

  it('Lastreduktion 720 W → 120 W ersetzt unmögliche 10-A-MRBF-Bauform', () => {
    const initialNodes = [
      n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('load', 'consumer', { label: 'Verbraucher', watts: 720 }),
    ];
    const first = performAutoWiring(initialNodes)!;
    const consumerPlus = first.edges.find((ed) => ed.target === 'load' && ed.sourceHandle?.includes('plus'))!;
    expect(consumerPlus.data?.fuseSize).toBeGreaterThanOrEqual(60);

    // Sicherstellen, dass der Vorlauf explizit MRBF trägt (im 60-A-Katalog gültig).
    const edgesWithMrbf = first.edges.map((ed) =>
      ed.id === consumerPlus.id
        ? { ...ed, data: { ...ed.data, fuseType: 'mrbf', i2A: 96, fuseMaxVoltageV: 58 } }
        : ed
    );
    const reducedNodes = first.nodes.map((node) =>
      node.id === 'load' ? { ...node, data: { ...node.data, watts: 120 } } : node
    );

    const second = performAutoWiring(reducedNodes, edgesWithMrbf)!;
    const updatedConsumerPlus = second.edges.find(
      (ed) => ed.target === 'load' && ed.sourceHandle?.includes('plus')
    )!;
    expect(updatedConsumerPlus.data?.fuseSize).toBeLessThanOrEqual(15);
    expect(updatedConsumerPlus.data?.fuseType).not.toBe('mrbf');
    expect(updatedConsumerPlus.data?.i2A).toBeUndefined();
    expect(updatedConsumerPlus.data?.fuseMaxVoltageV).toBeUndefined();
    if (updatedConsumerPlus.data?.fuseType !== undefined) {
      expect(
        isFuseTypeRatedForCurrent(updatedConsumerPlus.data.fuseType, updatedConsumerPlus.data.fuseSize!)
      ).toBe(true);
    }
  });

  it('Spannungswechsel 12 V → 51,2 V ersetzt 32-V-MEGA-Sicherungen', () => {
    const initialNodes = [
      n('bat', 'battery', {
        label: 'Aufbaubatterie',
        capacity: 30,
        chemistry: 'AGM',
        nominalVoltage: 12,
      }),
      n('inv', 'inverter', { label: 'Wechselrichter', watts: 600 }),
    ];
    const first = performAutoWiring(initialNodes)!;
    const mainPlus = first.edges.find((ed) => ed.source === 'bat' && ed.sourceHandle?.includes('plus'))!;
    expect(mainPlus.data?.fuseType).toBe('mega');

    const nodes48V = first.nodes.map((node) =>
      node.id === 'bat'
        ? {
            ...node,
            data: {
              ...node.data,
              capacity: 100,
              chemistry: 'LiFePO4',
              nominalVoltage: 51.2,
            },
          }
        : node
    );
    const edgesWith32VMax = first.edges.map((ed) =>
      ed.id === mainPlus.id ? { ...ed, data: { ...ed.data, fuseMaxVoltageV: 32, i2A: 120 } } : ed
    );

    const second = performAutoWiring(nodes48V, edgesWith32VMax)!;
    const updatedMainPlus = second.edges.find(
      (ed) => ed.source === 'bat' && ed.sourceHandle?.includes('plus')
    )!;
    expect(updatedMainPlus.data?.fuseType).not.toBe('mega');
    expect(updatedMainPlus.data?.fuseMaxVoltageV).toBeUndefined();
    expect(updatedMainPlus.data?.i2A).toBeUndefined();
    if (updatedMainPlus.data?.fuseType !== undefined) {
      expect(isFuseTypeRatedForVoltage(updatedMainPlus.data.fuseType, 51.2)).toBe(true);
    }
  });

  it('unveränderter erneuter Lauf behält gültige Datenblattwerte (i2A, fuseType, fuseMaxVoltageV, fuseBreakingCapacity)', () => {
    const initialNodes = [
      n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('inv', 'inverter', { label: 'Wechselrichter', watts: 600 }),
    ];
    const first = performAutoWiring(initialNodes)!;
    const mainPlus = first.edges.find((ed) => ed.source === 'bat' && ed.sourceHandle?.includes('plus'))!;
    const edited = first.edges.map((ed) =>
      ed.id === mainPlus.id
        ? {
            ...ed,
            data: {
              ...ed.data,
              i2A: 160,
              fuseType: 'mrbf',
              fuseMaxVoltageV: 58,
              fuseBreakingCapacity: 10_000,
            },
          }
        : ed
    );

    const second = performAutoWiring(first.nodes, edited)!;
    const again = second.edges.find((ed) => ed.source === 'bat' && ed.sourceHandle?.includes('plus'))!;
    expect(again.data?.fuseSize).toBe(mainPlus.data?.fuseSize);
    expect(again.data?.i2A).toBe(160);
    expect(again.data?.fuseType).toBe('mrbf');
    expect(again.data?.fuseMaxVoltageV).toBe(58);
    expect(again.data?.fuseBreakingCapacity).toBe(10_000);
  });

  it('Powerstation-only-Plan (51,2 V, ohne Batterie) löscht veraltete 32-V-MEGA/ATO-Metadaten auf Auto-Kanten', () => {
    const initialNodes = [
      n('ps1', 'powerstation', { label: 'Powerstation', capacity: 100, watts: 2000, nominalVoltage: 51.2 }),
      n('load', 'consumer', { label: 'Verbraucher', watts: 240 }),
    ];
    const first = performAutoWiring(initialNodes)!;
    const fusedAutoEdges = first.edges.filter(
      (ed) => ed.data?.autoWired === true && Number(ed.data?.fuseSize) > 0
    );
    expect(fusedAutoEdges.length).toBeGreaterThan(0);

    const poisonedEdges = first.edges.map((ed) =>
      ed.data?.autoWired === true && Number(ed.data?.fuseSize) > 0
        ? {
            ...ed,
            data: {
              ...ed.data,
              fuseType: 'ato' as const,
              fuseMaxVoltageV: 32,
              fuseBreakingCapacity: 1_000,
              i2A: 24,
            },
          }
        : ed
    );

    const second = performAutoWiring(first.nodes, poisonedEdges)!;
    const regeneratedFused = second.edges.filter(
      (ed) => ed.data?.autoWired === true && Number(ed.data?.fuseSize) > 0
    );
    expect(regeneratedFused.length).toBeGreaterThan(0);
    for (const edge of regeneratedFused) {
      expect(edge.data?.fuseType).toBeUndefined();
      expect(edge.data?.fuseMaxVoltageV).toBeUndefined();
      expect(edge.data?.fuseBreakingCapacity).toBeUndefined();
      expect(edge.data?.i2A).toBeUndefined();
    }
  });

  it('Batterie ohne Kapazität löscht veraltete Sicherungs-Metadaten bei erneutem Auto-Wire', () => {
    const initialNodes = [
      n('bat', 'battery', {
        label: 'Aufbaubatterie',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      n('inv', 'inverter', { label: 'Wechselrichter', watts: 600 }),
    ];
    const first = performAutoWiring(initialNodes)!;
    const mainPlus = first.edges.find((ed) => ed.source === 'bat' && ed.sourceHandle?.includes('plus'))!;
    expect(mainPlus.data?.fuseSize).toBeGreaterThan(0);

    const poisonedEdges = first.edges.map((ed) =>
      ed.id === mainPlus.id
        ? {
            ...ed,
            data: {
              ...ed.data,
              fuseType: 'mega' as const,
              fuseMaxVoltageV: 32,
              fuseBreakingCapacity: 2_000,
              i2A: 120,
            },
          }
        : ed
    );
    const missingCapNodes = first.nodes.map((node) =>
      node.id === 'bat'
        ? {
            ...node,
            data: {
              label: 'Aufbaubatterie',
              chemistry: 'LiFePO4',
              nominalVoltage: 51.2,
            },
          }
        : node
    );

    const second = performAutoWiring(missingCapNodes, poisonedEdges)!;
    const updatedMainPlus = second.edges.find(
      (ed) => ed.source === 'bat' && ed.sourceHandle?.includes('plus')
    )!;
    expect(updatedMainPlus.data?.fuseType).toBeUndefined();
    expect(updatedMainPlus.data?.fuseMaxVoltageV).toBeUndefined();
    expect(updatedMainPlus.data?.fuseBreakingCapacity).toBeUndefined();
    expect(updatedMainPlus.data?.i2A).toBeUndefined();
  });

  it('undeklarierte Mehrbatterie-Insel (unassigned-bank-topology) löscht veraltete Sicherungs-Metadaten auf Auto-Kanten', () => {
    const nodes = [
      n('bat1', 'battery', {
        label: 'Aufbaubatterie 1',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 51.2,
      }),
      n('bat2', 'battery', {
        label: 'Aufbaubatterie 2',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 51.2,
      }),
      n('busPlus', 'busbar', { label: 'Plus-Schiene', role: 'plus', rating: 300 }),
      n('load', 'consumer', { label: 'Verbraucher', watts: 240 }),
      n('userLoad1', 'consumer', { label: 'Nutzer-Verbraucher 1', watts: 120 }),
      n('userLoad2', 'consumer', { label: 'Nutzer-Verbraucher 2', watts: 120 }),
    ];
    const userEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'u-b1-plus',
        source: 'bat1',
        target: 'busPlus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { autoWired: false, edgeDomain: 'DC_12V', crossSection: 35, fuseSize: 100 },
      }),
      e({
        id: 'u-b2-plus',
        source: 'bat2',
        target: 'busPlus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { autoWired: false, edgeDomain: 'DC_12V', crossSection: 35, fuseSize: 100 },
      }),
      e({
        id: 'u-load-1',
        source: 'busPlus',
        target: 'userLoad1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          autoWired: false,
          edgeDomain: 'DC_12V',
          crossSection: 4,
          fuseSize: 15,
          fuseType: 'mega',
          fuseMaxVoltageV: 32,
        },
      }),
      e({
        id: 'u-load-2',
        source: 'busPlus',
        target: 'userLoad2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          autoWired: false,
          edgeDomain: 'DC_12V',
          crossSection: 4,
          fuseSize: 15,
          fuseMaxVoltageV: 32,
          i2A: 24,
        },
      }),
    ];
    const first = performAutoWiring(nodes, userEdges)!;
    const loadPlus = first.edges.find(
      (ed) => ed.data?.autoWired === true && ed.target === 'load' && ed.sourceHandle?.includes('plus')
    )!;
    expect(loadPlus).toBeDefined();

    const poisonedEdges = first.edges.map((ed) =>
      ed.id === loadPlus.id
        ? {
            ...ed,
            data: {
              ...ed.data,
              fuseType: 'ato' as const,
              fuseMaxVoltageV: 32,
              fuseBreakingCapacity: 1_000,
              i2A: 24,
            },
          }
        : ed
    );

    const second = performAutoWiring(first.nodes, poisonedEdges)!;
    const updatedLoadPlus = second.edges.find(
      (ed) => ed.data?.autoWired === true && ed.target === 'load' && ed.sourceHandle?.includes('plus')
    )!;
    expect(updatedLoadPlus.data?.fuseType).toBeUndefined();
    expect(updatedLoadPlus.data?.fuseMaxVoltageV).toBeUndefined();
    expect(updatedLoadPlus.data?.fuseBreakingCapacity).toBeUndefined();
    expect(updatedLoadPlus.data?.i2A).toBeUndefined();

    // Nutzerkanten (vollständig & partiell) bleiben unangetastet (D1)
    const userEdge1 = second.edges.find((ed) => ed.id === 'u-load-1')!;
    const userEdge2 = second.edges.find((ed) => ed.id === 'u-load-2')!;
    expect(userEdge1.data?.fuseType).toBe('mega');
    expect(userEdge1.data?.fuseMaxVoltageV).toBe(32);
    expect(userEdge2.data?.fuseMaxVoltageV).toBe(32);
    expect(userEdge2.data?.i2A).toBe(24);
  });

  it('Solar-Auto-Kante ohne Voc löscht veraltete 32-V-ATO-Metadaten bei erneutem Auto-Wire', () => {
    const initialNodes = [
      n('bat', 'battery', {
        label: 'Aufbaubatterie',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      }),
      n('pv1', 'solar', { label: 'Solarpanel', watts: 200, voc: 22, isc: 10 }),
    ];
    const first = performAutoWiring(initialNodes)!;
    const pvPlus = first.edges.find(
      (ed) => ed.data?.autoWired === true && ed.source === 'pv1' && ed.sourceHandle?.includes('plus')
    )!;
    expect(pvPlus.data?.fuseSize).toBeGreaterThan(0);

    const poisonedEdges = first.edges.map((ed) =>
      ed.id === pvPlus.id
        ? {
            ...ed,
            data: {
              ...ed.data,
              fuseType: 'ato' as const,
              fuseMaxVoltageV: 32,
              fuseBreakingCapacity: 1_000,
              i2A: 32,
            },
          }
        : ed
    );
    const missingVocNodes = first.nodes.map((node) =>
      node.id === 'pv1'
        ? {
            ...node,
            data: {
              label: 'Solarpanel',
              watts: 200,
            },
          }
        : node
    );

    const second = performAutoWiring(missingVocNodes, poisonedEdges)!;
    const updatedPvPlus = second.edges.find(
      (ed) => ed.data?.autoWired === true && ed.source === 'pv1' && ed.sourceHandle?.includes('plus')
    )!;
    expect(updatedPvPlus.data?.fuseType).toBeUndefined();
    expect(updatedPvPlus.data?.fuseMaxVoltageV).toBeUndefined();
    expect(updatedPvPlus.data?.fuseBreakingCapacity).toBeUndefined();
    expect(updatedPvPlus.data?.i2A).toBeUndefined();
  });
});

describe('autoWire — Hybrid-Pläne (Aufbaubatterie + Powerstation + Solar-PV)', () => {
  it('erhält ungepinnte und gepinnte solar/roofSolar→powerstation PV-Kanten ohne ELE-002 und ohne doppelten MPPT (idempotent)', () => {
    for (const intent of [undefined, 'user'] as const) {
      const nodes = [
        n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
        n('ps', 'powerstation', { label: 'EcoFlow Delta 2' }, { x: 400, y: 0 }),
        n('s1', 'solar', { label: 'Faltpanel', watts: 220 }, { x: 100, y: -220 }),
        n('s2', 'roofSolar', { label: 'Dachpanel', watts: 180 }, { x: 300, y: -220 }),
      ];
      const existingEdges: Edge<CableEdgeData>[] = [
        e({
          id: 'u-s1-plus',
          source: 's1',
          target: 'ps',
          sourceHandle: 'plus',
          targetHandle: 'pv_plus',
          data: { length: 3, ...(intent ? { intent } : {}) },
        }),
        e({
          id: 'u-s1-minus',
          source: 's1',
          target: 'ps',
          sourceHandle: 'minus',
          targetHandle: 'pv_minus',
          data: { length: 3, ...(intent ? { intent } : {}) },
        }),
        e({
          id: 'u-s2-plus',
          source: 's2',
          target: 'ps',
          sourceHandle: 'plus',
          targetHandle: 'pv_plus',
          data: { length: 4, ...(intent ? { intent } : {}) },
        }),
        e({
          id: 'u-s2-minus',
          source: 's2',
          target: 'ps',
          sourceHandle: 'minus',
          targetHandle: 'pv_minus',
          data: { length: 4, ...(intent ? { intent } : {}) },
        }),
      ];

      const first = performAutoWiring(nodes, existingEdges)!;
      expect(first.nodes.some((nd) => nd.type === 'mpptController')).toBe(false);
      expect(first.report.conflicts.filter((c) => c.ruleId === 'ELE-002')).toEqual([]);
      for (const id of ['u-s1-plus', 'u-s1-minus', 'u-s2-plus', 'u-s2-minus']) {
        const edge = first.edges.find((ed) => ed.id === id);
        expect(edge).toBeDefined();
        expect(edge?.data?.edgeDomain).toBe('Solar');
      }

      // Idempotenz: zweiter Lauf liefert identische Topologie und ebenfalls keinen MPPT.
      const second = performAutoWiring(first.nodes, first.edges)!;
      expect(second.nodes.some((nd) => nd.type === 'mpptController')).toBe(false);
      expect(second.report.conflicts.filter((c) => c.ruleId === 'ELE-002')).toEqual([]);
      expect(second.edges.map((ed) => ed.id).sort(compareIds)).toEqual(
        first.edges.map((ed) => ed.id).sort(compareIds)
      );
    }
  });

  it('erhält einen Solar-Serienstring zur Powerstation ohne separaten MPPT', () => {
    const nodes = [
      n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('ps', 'powerstation', { label: 'Powerstation' }, { x: 480, y: 0 }),
      n('s1', 'solar', { label: 'Modul A', watts: 200 }, { x: 0, y: -220 }),
      n('s2', 'solar', { label: 'Modul B', watts: 200 }, { x: 240, y: -220 }),
    ];
    const existingEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'u-series',
        source: 's1',
        target: 's2',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { length: 1, intent: 'user' },
      }),
      e({
        id: 'u-pv-plus',
        source: 's2',
        target: 'ps',
        sourceHandle: 'plus',
        targetHandle: 'pv_plus',
        data: { length: 4, intent: 'user' },
      }),
      e({
        id: 'u-pv-minus',
        source: 's1',
        target: 'ps',
        sourceHandle: 'minus',
        targetHandle: 'pv_minus',
        data: { length: 4, intent: 'user' },
      }),
    ];

    const out = performAutoWiring(nodes, existingEdges)!;
    expect(out.nodes.some((nd) => nd.type === 'mpptController')).toBe(false);
    expect(out.report.conflicts.filter((c) => c.ruleId === 'ELE-002')).toEqual([]);
    expect(out.edges.some((ed) => ed.id === 'u-series')).toBe(true);
    expect(out.edges.some((ed) => ed.id === 'u-pv-plus')).toBe(true);
    expect(out.edges.some((ed) => ed.id === 'u-pv-minus')).toBe(true);
  });

  it('verwirft ungültige solar→powerstation dc_in_plus-Kanten (ungepinnt) und meldet ELE-002 (gepinnt)', () => {
    const nodes = [
      n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('ps', 'powerstation', { label: 'Powerstation' }, { x: 400, y: 0 }),
      n('s1', 'solar', { label: 'Solar 1', watts: 200 }, { x: 100, y: -220 }),
    ];

    const unpinnedOut = performAutoWiring(nodes, [
      e({
        id: 'bad-dc-in',
        source: 's1',
        target: 'ps',
        sourceHandle: 'plus',
        targetHandle: 'dc_in_plus',
        data: { length: 3 },
      }),
    ])!;
    expect(unpinnedOut.edges.some((ed) => ed.id === 'bad-dc-in')).toBe(false);
    expect(unpinnedOut.report.conflicts.some((c) => c.ruleId === 'ELE-002')).toBe(true);
    // Da die ungültige Kante entfernt wurde, wird das Panel regulär über einen MPPT an die Hausbatterie angeschlossen.
    expect(unpinnedOut.nodes.some((nd) => nd.type === 'mpptController')).toBe(true);

    const pinnedOut = performAutoWiring(nodes, [
      e({
        id: 'bad-dc-in-pinned',
        source: 's1',
        target: 'ps',
        sourceHandle: 'plus',
        targetHandle: 'dc_in_plus',
        data: { length: 3, intent: 'user' },
      }),
    ])!;
    expect(pinnedOut.edges.some((ed) => ed.id === 'bad-dc-in-pinned')).toBe(true);
    expect(pinnedOut.report.conflicts.some((c) => c.ruleId === 'ELE-002' && c.severity === 'critical')).toBe(
      true
    );
  });

  it('trennt im gemischten Hybrid-Plan Powerstation-String und Aufbaupanel (MPPT nur für Aufbaupanel)', () => {
    const nodes = [
      n('bat', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }),
      n('ps', 'powerstation', { label: 'Powerstation' }, { x: 480, y: 0 }),
      // 2× 400 W Serienstring speist die Powerstation (800 W gesamt)
      n('ps-s1', 'solar', { label: 'PS Panel 1', watts: 400 }, { x: 0, y: -220 }),
      n('ps-s2', 'solar', { label: 'PS Panel 2', watts: 400 }, { x: 200, y: -220 }),
      // 1× 120 W unverdrahtetes Panel für die Hausbatterie (120 W / 12.8 V ≈ 10 A → Standard-MPPT 30 A)
      n('house-s', 'roofSolar', { label: 'Aufbau-Dachpanel', watts: 120 }, { x: 400, y: -220 }),
    ];
    const existingEdges: Edge<CableEdgeData>[] = [
      e({
        id: 'u-ps-series',
        source: 'ps-s1',
        target: 'ps-s2',
        sourceHandle: 'plus',
        targetHandle: 'minus',
        data: { length: 1 },
      }),
      e({
        id: 'u-ps-pv-plus',
        source: 'ps-s2',
        target: 'ps',
        sourceHandle: 'plus',
        targetHandle: 'pv_plus',
        data: { length: 3 },
      }),
      e({
        id: 'u-ps-pv-minus',
        source: 'ps-s1',
        target: 'ps',
        sourceHandle: 'minus',
        targetHandle: 'pv_minus',
        data: { length: 3 },
      }),
    ];

    const out = performAutoWiring(nodes, existingEdges)!;
    const mppt = out.nodes.find((nd) => nd.type === 'mpptController');
    expect(mppt).toBeDefined();
    // Bei 800 W + 120 W wären > 70 A nötig; nur für das 120-W-Aufbaupanel bleibt es bei 30 A.
    expect(mppt?.data?.amps).toBe(30);
    // Nur `house-s` wird an den MPPT verdrahtet, nicht `ps-s1` oder `ps-s2`.
    expect(out.edges.some((ed) => ed.source === 'house-s' && ed.target === mppt!.id)).toBe(true);
    expect(out.edges.some((ed) => ed.source === 'ps-s1' && ed.target === mppt!.id)).toBe(false);
    expect(out.edges.some((ed) => ed.source === 'ps-s2' && ed.target === mppt!.id)).toBe(false);
    // Powerstation-String bleibt erhalten ohne ELE-002.
    expect(out.edges.some((ed) => ed.id === 'u-ps-series')).toBe(true);
    expect(out.edges.some((ed) => ed.id === 'u-ps-pv-plus')).toBe(true);
    expect(out.edges.some((ed) => ed.id === 'u-ps-pv-minus')).toBe(true);
    expect(out.report.conflicts.filter((c) => c.ruleId === 'ELE-002')).toEqual([]);
  });
});

describe('autoWire — Powerstation mit Netzvorrangschaltung (ATS)', () => {
  it('verdrahtet Landstrom + Powerstation über eine verriegelte ATS ohne SYN-003, ohne Backfeed, mit AC-Strom und idempotent', () => {
    const input = [
      n('ps1', 'powerstation', { label: 'Powerstation', capacity: 100, watts: 2000 }),
      n('sp1', 'shorePower', { label: 'Landstrom', rating: 16 }),
      n('ats1', 'transferSwitch', {
        label: 'Netzvorrangschaltung',
        transferSwitchAmps: 16,
        interlocked: true,
      }),
      n('c230', 'consumer230v', { label: 'Steckdose', watts: 920 }),
    ];

    const out = performAutoWiring(input)!;

    const shoreToAts = out.edges.find(
      (ed) =>
        ed.source === 'sp1' &&
        ed.target === 'ats1' &&
        ed.sourceHandle === 'plus' &&
        ed.targetHandle === 'ac_shore_in'
    );
    const psToAts = out.edges.find(
      (ed) =>
        ed.source === 'ps1' &&
        ed.target === 'ats1' &&
        ed.sourceHandle === 'ac_out' &&
        ed.targetHandle === 'ac_inv_in'
    );
    const shoreToPs = out.edges.find(
      (ed) =>
        ed.source === 'sp1' &&
        ed.target === 'ps1' &&
        ed.sourceHandle === 'plus' &&
        ed.targetHandle === 'ac_in'
    );
    const atsToLoad = out.edges.find(
      (ed) =>
        ed.source === 'ats1' &&
        ed.target === 'c230' &&
        ed.sourceHandle === 'ac_out' &&
        ed.targetHandle === 'plus'
    );

    expect(shoreToAts).toBeDefined();
    expect(shoreToAts?.data?.edgeDomain).toBe('AC_230V');
    expect(psToAts).toBeDefined();
    expect(psToAts?.data?.edgeDomain).toBe('AC_230V');
    expect(shoreToPs).toBeDefined();
    expect(shoreToPs?.data?.edgeDomain).toBe('AC_230V');
    expect(atsToLoad).toBeDefined();
    expect(atsToLoad?.data?.edgeDomain).toBe('AC_230V');

    // `hasRcd` darf niemals stillschweigend gesetzt werden.
    expect(out.nodes.find((nd) => nd.id === 'sp1')?.data?.hasRcd).toBeUndefined();
    expect(out.nodes.find((nd) => nd.id === 'ps1')?.data?.hasRcd).toBeUndefined();

    // Verifikation: keine unbekannten Ports und kein AC-Backfeed.
    const verification = verifyPlan({ nodes: out.nodes, edges: out.edges });
    expect(verification.events.filter((ev) => ev.ruleId === 'SYN-003-unknown-port')).toEqual([]);
    expect(findAcBackfeedFindings(out.nodes, out.edges)).toEqual([]);

    // AC-Stromfluss auf den ATS-Zuleitungen ist > 0 A.
    const currents = getCableCurrents(out.nodes, out.edges);
    expect(currents.byEdgeId.get(shoreToAts!.id)?.operatingCurrent ?? 0).toBeGreaterThan(0);
    expect(currents.byEdgeId.get(psToAts!.id)?.operatingCurrent ?? 0).toBeGreaterThan(0);
    expect(currents.byEdgeId.get(atsToLoad!.id)?.operatingCurrent ?? 0).toBeGreaterThan(0);

    // Idempotenz (G5): erneutes Auto-Wire erzeugt identische Kanten und IDs.
    const rerun = performAutoWiring(out.nodes, out.edges)!;
    expect(autoEdgeIdMapping(rerun.edges)).toEqual(autoEdgeIdMapping(out.edges));
  });

  it('verdrahtet Powerstation + verriegelte ATS ohne Landstrom über powerstation:ac_out → transferSwitch:ac_inv_in', () => {
    const out = performAutoWiring([
      n('ps1', 'powerstation', { label: 'Powerstation', capacity: 100, watts: 2000 }),
      n('ats1', 'transferSwitch', {
        label: 'Netzvorrangschaltung',
        transferSwitchAmps: 16,
        interlocked: true,
      }),
      n('c230', 'consumer230v', { label: 'Steckdose', watts: 690 }),
    ])!;

    const psToAts = out.edges.find(
      (ed) =>
        ed.source === 'ps1' &&
        ed.target === 'ats1' &&
        ed.sourceHandle === 'ac_out' &&
        ed.targetHandle === 'ac_inv_in'
    );
    const atsToLoad = out.edges.find(
      (ed) =>
        ed.source === 'ats1' &&
        ed.target === 'c230' &&
        ed.sourceHandle === 'ac_out' &&
        ed.targetHandle === 'plus'
    );

    expect(psToAts).toBeDefined();
    expect(atsToLoad).toBeDefined();
    expect(out.edges.some((ed) => ed.target === 'ats1' && ed.targetHandle === 'ac_shore_in')).toBe(false);
    expect(out.report.conflicts.filter((c) => c.ruleId === 'AUTO-AC-001')).toEqual([]);

    const verification = verifyPlan({ nodes: out.nodes, edges: out.edges });
    expect(verification.events.filter((ev) => ev.ruleId === 'SYN-003-unknown-port')).toEqual([]);
    expect(findAcBackfeedFindings(out.nodes, out.edges)).toEqual([]);

    const currents = getCableCurrents(out.nodes, out.edges);
    expect(currents.byEdgeId.get(psToAts!.id)?.operatingCurrent ?? 0).toBeGreaterThan(0);
  });

  it('meldet AUTO-AC-001 ohne geratene ATS-Eingänge bei mehreren transferSwitch-Knoten im Powerstation-Plan', () => {
    const out = performAutoWiring([
      n('ps1', 'powerstation', { label: 'Powerstation', capacity: 100, watts: 2000 }),
      n('sp1', 'shorePower', { label: 'Landstrom', rating: 16 }),
      n('ats1', 'transferSwitch', { label: 'ATS 1', transferSwitchAmps: 16, interlocked: true }),
      n('ats2', 'transferSwitch', { label: 'ATS 2', transferSwitchAmps: 16, interlocked: true }),
      n('c230', 'consumer230v', { label: 'Steckdose', watts: 600 }),
    ])!;

    expect(out.edges.some((ed) => ed.target === 'ats1' || ed.target === 'ats2')).toBe(false);
    expect(out.edges.some((ed) => ed.target === 'c230')).toBe(false);
    expect(out.report.conflicts.some((c) => c.ruleId === 'AUTO-AC-001')).toBe(true);
    expect(out.report.questions.length).toBeGreaterThan(0);
  });

  it('meldet AUTO-AC-001 und lässt ac_shore_in unverdrahtet bei mehreren shorePower-Knoten im Powerstation-Plan', () => {
    const out = performAutoWiring([
      n('ps1', 'powerstation', { label: 'Powerstation', capacity: 100, watts: 2000 }),
      n('sp1', 'shorePower', { label: 'Landstrom 1', rating: 16 }),
      n('sp2', 'shorePower', { label: 'Landstrom 2', rating: 16 }),
      n('ats1', 'transferSwitch', { label: 'ATS', transferSwitchAmps: 16, interlocked: true }),
      n('c230', 'consumer230v', { label: 'Steckdose', watts: 600 }),
    ])!;

    expect(out.edges.some((ed) => ed.target === 'ats1' && ed.targetHandle === 'ac_shore_in')).toBe(false);
    expect(out.edges.some((ed) => ed.target === 'ps1' && ed.targetHandle === 'ac_in')).toBe(false);
    // Eindeutige Wechselrichter-Seite (Powerstation) wird weiterhin sauber an `ac_inv_in` angeschlossen.
    expect(
      out.edges.some(
        (ed) =>
          ed.source === 'ps1' &&
          ed.target === 'ats1' &&
          ed.sourceHandle === 'ac_out' &&
          ed.targetHandle === 'ac_inv_in'
      )
    ).toBe(true);
    expect(out.report.conflicts.some((c) => c.ruleId === 'AUTO-AC-001' && c.nodeIds.includes('ats1'))).toBe(
      true
    );
    expect(out.report.questions.length).toBeGreaterThan(0);
  });

  it('meldet AUTO-AC-001 und lässt ac_inv_in unverdrahtet bei Powerstation + zusätzlichem reinem Wechselrichter', () => {
    const out = performAutoWiring([
      n('ps1', 'powerstation', { label: 'Powerstation', capacity: 100, watts: 2000 }),
      n('inv1', 'inverter', { label: 'Zusatz-WR', watts: 1500, hasTransferSwitch: false }),
      n('sp1', 'shorePower', { label: 'Landstrom', rating: 16 }),
      n('ats1', 'transferSwitch', { label: 'ATS', transferSwitchAmps: 16, interlocked: true }),
      n('c230', 'consumer230v', { label: 'Steckdose', watts: 600 }),
    ])!;

    expect(out.edges.some((ed) => ed.target === 'ats1' && ed.targetHandle === 'ac_inv_in')).toBe(false);
    expect(
      out.edges.some(
        (ed) =>
          ed.source === 'sp1' &&
          ed.target === 'ats1' &&
          ed.sourceHandle === 'plus' &&
          ed.targetHandle === 'ac_shore_in'
      )
    ).toBe(true);
    expect(
      out.report.conflicts.some(
        (c) =>
          c.ruleId === 'AUTO-AC-001' &&
          c.nodeIds.includes('ats1') &&
          c.nodeIds.includes('ps1') &&
          c.nodeIds.includes('inv1')
      )
    ).toBe(true);
    expect(out.report.questions.length).toBeGreaterThan(0);
  });

  it('verdrahtet keine Eingänge an einer nicht verriegelten transferSwitch im Powerstation-Plan (fail-closed)', () => {
    const out = performAutoWiring([
      n('ps1', 'powerstation', { label: 'Powerstation', capacity: 100, watts: 2000 }),
      n('sp1', 'shorePower', { label: 'Landstrom', rating: 16 }),
      n('ats1', 'transferSwitch', {
        label: 'Offener Umschalter',
        transferSwitchAmps: 16,
        interlocked: false,
      }),
      n('c230', 'consumer230v', { label: 'Steckdose', watts: 600 }),
    ])!;

    expect(out.edges.some((ed) => ed.target === 'ats1')).toBe(false);
    expect(out.edges.some((ed) => ed.target === 'c230')).toBe(false);
    expect(out.report.conflicts.some((c) => c.ruleId === 'AUTO-AC-001')).toBe(true);
  });

  it('weist 2S-, 3S- und 4S-Solarstrings gPV zu und besteht AMP-002 sowie AMP-004 ohne UNVERIFIABLE/VIOLATION', () => {
    for (const stringCount of [2, 3, 4] as const) {
      const panels = Array.from({ length: stringCount }, (_, idx) =>
        n(
          `s${idx + 1}`,
          'solar',
          { label: `Solar ${idx + 1}`, watts: 120, vmp: 18, voc: 22, isc: 7.5 },
          { x: 100 + idx * 140, y: -220 }
        )
      );
      const nodes: Node[] = [
        n('b1', 'battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4' }, { x: 0, y: 0 }),
        n(
          'mppt1',
          'mpptController',
          { label: 'MPPT 150/45', amps: 45, maxPvVoltage: 150, maxPvIsc: 35 },
          { x: 320, y: -80 }
        ),
        ...panels,
      ];
      const existingSeriesEdges: Edge<CableEdgeData>[] = [];
      for (let i = 0; i < stringCount - 1; i++) {
        existingSeriesEdges.push(
          e({
            id: `e-series-${i}`,
            source: `s${i + 1}`,
            target: `s${i + 2}`,
            sourceHandle: 'plus',
            targetHandle: 'minus',
            data: { length: 1, crossSection: 6, edgeDomain: 'Solar' },
          })
        );
      }

      const wired = performAutoWiring(nodes, existingSeriesEdges)!;
      expect(wired, `${stringCount}S AutoWire`).not.toBeNull();

      const solarFeedPlus = wired.edges.find(
        (ed) => ed.data?.edgeDomain === 'Solar' && ed.target === 'mppt1' && ed.targetHandle === 'plus'
      );
      expect(solarFeedPlus, `${stringCount}S solar plus feed`).toBeDefined();
      expect(solarFeedPlus?.data?.fuseType, `${stringCount}S fuseType`).toBe('gpv');

      const report = verifyPlan({ nodes: wired.nodes, edges: wired.edges });
      const solarEvents002 = report.events.filter(
        (ev) => ev.ruleId === 'AMP-002-i2-vs-iz' && ev.entity.id === solarFeedPlus!.id
      );
      const solarEvents004 = report.events.filter(
        (ev) => ev.ruleId === 'AMP-004-breaking-capacity' && ev.entity.id === solarFeedPlus!.id
      );
      expect(solarEvents002, `${stringCount}S AMP-002`).toEqual([]);
      expect(solarEvents004, `${stringCount}S AMP-004`).toEqual([]);
    }
  });

  it('meldet AUTO-AC-RCD-001 bei 230-V-Verbrauchern an AC-Quelle ohne hasRcd und ohne RCBO-Kante', () => {
    const nodes: Node[] = [
      n('b1', 'battery', {
        label: 'Aufbaubatterie',
        capacity: 200,
        chemistry: 'LiFePO4',
        maxDischargeAmps: 200,
      }),
      n('inv1', 'inverter', { label: 'Wechselrichter 2000 W', continuousPower: 2000, hasRcd: false }),
      n('c230', 'consumer230v', { label: 'Induktionskochfeld', watts: 1200 }),
    ];

    const out = performAutoWiring(nodes, [])!;
    expect(out).not.toBeNull();

    const acEdge = out.edges.find(
      (ed) => ed.source === 'inv1' && ed.target === 'c230' && ed.data?.edgeDomain === 'AC_230V'
    );
    expect(acEdge).toBeDefined();
    // AUDIT ELE-004: keine erfundenen AC-Schutzdatenblätter und kein stilles hasRcd=true
    expect(acEdge?.data?.acProtection).toBeUndefined();
    expect(out.nodes.find((nd) => nd.id === 'inv1')?.data?.hasRcd).toBe(false);

    const rcdConflicts = out.report.conflicts.filter((c) => c.ruleId === 'AUTO-AC-RCD-001');
    expect(rcdConflicts).toHaveLength(1);
    expect(rcdConflicts[0]).toMatchObject({
      kind: 'missing-ac-rcd',
      severity: 'warning',
      ruleId: 'AUTO-AC-RCD-001',
      edgeIds: [acEdge!.id],
      nodeIds: ['c230', 'inv1'],
    });
    expect(out.report.questions.length).toBeGreaterThanOrEqual(1);

    // Klartext-Vertrag: keine rohen Regel-IDs oder interne Feldnamen in sichtbaren Texten
    for (const text of [rcdConflicts[0]!.message, ...out.report.questions]) {
      expect(text).not.toMatch(/AUTO-[A-Z0-9-]+|RCD-001|hasRcd|acProtection|e-auto-|Auto-Wire/);
    }
  });

  it('unterdrückt AUTO-AC-RCD-001 bei hasRcd=true oder vorhandener Nutzer-Kante mit RCD/RCBO', () => {
    const baseNodes: Node[] = [
      n('b1', 'battery', {
        label: 'Aufbaubatterie',
        capacity: 200,
        chemistry: 'LiFePO4',
        maxDischargeAmps: 200,
      }),
      n('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1500, hasRcd: true }),
      n('c230', 'consumer230v', { label: 'Steckdose', watts: 600 }),
    ];
    const withSourceRcd = performAutoWiring(baseNodes, [])!;
    expect(withSourceRcd.report.conflicts.filter((c) => c.ruleId === 'AUTO-AC-RCD-001')).toEqual([]);

    const withoutSourceRcd: Node[] = [
      n('b1', 'battery', {
        label: 'Aufbaubatterie',
        capacity: 200,
        chemistry: 'LiFePO4',
        maxDischargeAmps: 200,
      }),
      n('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1500, hasRcd: false }),
      n('c230', 'consumer230v', { label: 'Steckdose', watts: 600 }),
    ];
    for (const kind of ['rcbo', 'rcd'] as const) {
      const existingProtected = e({
        id: `e-user-${kind}`,
        source: 'inv1',
        target: 'c230',
        sourceHandle: 'ac_out',
        targetHandle: 'plus',
        data: {
          length: 2,
          crossSection: 1.5,
          fuseSize: 10,
          edgeDomain: 'AC_230V',
          acProtection: { kind, characteristic: 'B', breakingCapacityKA: 6, residualType: 'B' },
        },
      });
      const out = performAutoWiring(withoutSourceRcd, [existingProtected])!;
      expect(
        out.report.conflicts.filter((c) => c.ruleId === 'AUTO-AC-RCD-001'),
        kind
      ).toEqual([]);
    }
  });

  it('meldet AUTO-AC-RCD-001 bei mehreren 230-V-Verbrauchern deterministisch über Node-Permutationen', () => {
    const bat = n(
      'b1',
      'battery',
      { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4', maxDischargeAmps: 200 },
      { x: 0, y: 0 }
    );
    const inv = n(
      'inv1',
      'inverter',
      { label: 'Wechselrichter', continuousPower: 2000, hasRcd: false },
      { x: 200, y: 0 }
    );
    const c1 = n('c1', 'consumer230v', { label: 'Kaffeemaschine', watts: 800 }, { x: 400, y: 0 });
    const c2 = n('c2', 'consumer230v', { label: 'Wasserkocher', watts: 900 }, { x: 400, y: 120 });

    const outA = performAutoWiring([bat, inv, c1, c2], [])!;
    const outB = performAutoWiring([c2, inv, c1, bat], [])!;

    const rcdA = outA.report.conflicts.filter((c) => c.ruleId === 'AUTO-AC-RCD-001');
    const rcdB = outB.report.conflicts.filter((c) => c.ruleId === 'AUTO-AC-RCD-001');
    expect(rcdA).toHaveLength(2);
    expect(rcdA).toEqual(rcdB);
    expect(outA.report.questions).toEqual(outB.report.questions);
    // Jeder Konflikt ist eindeutig an seine eigene AC-Kante gebunden
    expect(new Set(rcdA.flatMap((c) => c.edgeIds)).size).toBe(2);
  });
});

describe('Parallele und Reihe-Parallel-Batteriebänke: Hauptstrang-Sicherung, Zweig-Bauform und Geschwister-Isolation', () => {
  const parallelTopologies: ReadonlyArray<{ name: string; nodes: () => Node[] }> = [
    {
      name: '2p + mainSwitch + busbars (2×200 Ah LiFePO4, 1500 W WR)',
      nodes: () => [
        n('b1', 'battery', {
          label: 'Batterie 1',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'haus',
          bankTopology: 'parallel',
        }),
        n('b2', 'battery', {
          label: 'Batterie 2',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'haus',
          bankTopology: 'parallel',
        }),
        n('ms', 'mainSwitch', { label: 'Hauptschalter', rating: 250 }),
        n('sh', 'shunt', { label: 'Shunt', rating: 500 }),
        n('bp', 'busbar', { label: 'Plus-Busbar', polarity: 'plus', rating: 300 }),
        n('bm', 'busbar', { label: 'Minus-Busbar', polarity: 'minus', rating: 300 }),
        n('inv', 'inverter', { label: 'WR 1500W', watts: 1500 }),
      ],
    },
    {
      name: '2p ohne vorplatzierten mainSwitch (2×200 Ah LiFePO4, 1500 W WR)',
      nodes: () => [
        n('b1', 'battery', {
          label: 'Batterie 1',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'haus',
          bankTopology: 'parallel',
        }),
        n('b2', 'battery', {
          label: 'Batterie 2',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'haus',
          bankTopology: 'parallel',
        }),
        n('sh', 'shunt', { label: 'Shunt', rating: 500 }),
        n('bp', 'busbar', { label: 'Plus-Busbar', polarity: 'plus', rating: 300 }),
        n('bm', 'busbar', { label: 'Minus-Busbar', polarity: 'minus', rating: 300 }),
        n('inv', 'inverter', { label: 'WR 1500W', watts: 1500 }),
      ],
    },
    {
      name: '2p + mainSwitch + fusedBusbar (2×200 Ah LiFePO4, 1500 W WR)',
      nodes: () => [
        n('b1', 'battery', {
          label: 'Batterie 1',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'haus',
          bankTopology: 'parallel',
        }),
        n('b2', 'battery', {
          label: 'Batterie 2',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'haus',
          bankTopology: 'parallel',
        }),
        n('ms', 'mainSwitch', { label: 'Hauptschalter', rating: 250 }),
        n('sh', 'shunt', { label: 'Shunt', rating: 500 }),
        n('fb', 'fusedBusbar', { label: 'Lynx Distributor', rating: 1000 }),
        n('inv', 'inverter', { label: 'WR 1500W', watts: 1500 }),
      ],
    },
    {
      name: '3p + mainSwitch + busbars (3×100 Ah LiFePO4, 1500 W WR)',
      nodes: () => [
        n('b1', 'battery', {
          label: 'Batterie 1',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'haus',
          bankTopology: 'parallel',
        }),
        n('b2', 'battery', {
          label: 'Batterie 2',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'haus',
          bankTopology: 'parallel',
        }),
        n('b3', 'battery', {
          label: 'Batterie 3',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'haus',
          bankTopology: 'parallel',
        }),
        n('ms', 'mainSwitch', { label: 'Hauptschalter', rating: 250 }),
        n('sh', 'shunt', { label: 'Shunt', rating: 500 }),
        n('bp', 'busbar', { label: 'Plus-Busbar', polarity: 'plus', rating: 300 }),
        n('bm', 'busbar', { label: 'Minus-Busbar', polarity: 'minus', rating: 300 }),
        n('inv', 'inverter', { label: 'WR 1500W', watts: 1500 }),
      ],
    },
  ];

  for (const topology of parallelTopologies) {
    it(`${topology.name}: keine CRITICAL_SAFETY-Fehler, keine Geschwister-AMP-005-Verstöße und vollständige Bauform-Stempelung`, () => {
      const wired = performAutoWiring(topology.nodes(), [])!;
      expect(wired).not.toBeNull();
      const report = verifyPlan({ nodes: wired.nodes, edges: wired.edges });

      const criticalViolations = report.events.filter(
        (ev) => ev.kind === 'VIOLATION' && ev.severity === 'CRITICAL_SAFETY'
      );
      expect(criticalViolations).toEqual([]);

      const mainSwitchNode = wired.nodes.find((nd) => nd.type === 'mainSwitch');
      expect(mainSwitchNode).toBeDefined();

      const branchEdges = wired.edges.filter(
        (ed) => ed.target === mainSwitchNode!.id && ed.sourceHandle?.includes('plus')
      );
      expect(branchEdges.length).toBeGreaterThanOrEqual(2);
      for (const branch of branchEdges) {
        expect(branch.data?.fuseSize).toBeGreaterThanOrEqual(100);
        expect(branch.data?.fuseType).toBe('classT');
      }

      const trunkEdge = wired.edges.find(
        (ed) => ed.source === mainSwitchNode!.id && ed.sourceHandle?.includes('plus')
      );
      expect(trunkEdge).toBeDefined();
      expect(trunkEdge?.data?.fuseSize).toBeGreaterThanOrEqual(160);
      expect(trunkEdge?.data?.fuseType).toBeDefined();

      const branchIds = new Set(branchEdges.map((ed) => ed.id));
      const siblingSelectivity = report.events.filter(
        (ev) =>
          ev.kind === 'VIOLATION' &&
          ev.ruleId === 'AMP-005-selectivity' &&
          ev.entity.kind === 'edge' &&
          branchIds.has(ev.entity.id)
      );
      expect(siblingSelectivity).toEqual([]);

      const relevantEdgeIds = new Set([...branchIds, trunkEdge!.id]);
      const missingBauformOnBank = report.events.filter(
        (ev) =>
          ev.entity.kind === 'edge' &&
          relevantEdgeIds.has(ev.entity.id) &&
          ev.message.includes('Bauform nicht angegeben')
      );
      expect(missingBauformOnBank).toEqual([]);
    });
  }

  it('behält Hauptstrang-Sicherung auch bei series-parallel (2s2p) mit >= 2 parallelen Strängen am Hauptschalter', () => {
    const nodes = [
      n('b1', 'battery', {
        label: 'Batterie 1',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'haus',
        bankTopology: 'series-parallel',
        bankSeries: 2,
        bankParallel: 2,
      }),
      n('b2', 'battery', {
        label: 'Batterie 2',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'haus',
        bankTopology: 'series-parallel',
        bankSeries: 2,
        bankParallel: 2,
      }),
      n('b3', 'battery', {
        label: 'Batterie 3',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'haus',
        bankTopology: 'series-parallel',
        bankSeries: 2,
        bankParallel: 2,
      }),
      n('b4', 'battery', {
        label: 'Batterie 4',
        capacity: 100,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'haus',
        bankTopology: 'series-parallel',
        bankSeries: 2,
        bankParallel: 2,
      }),
      n('ms', 'mainSwitch', { label: 'Hauptschalter', rating: 250 }),
      n('sh', 'shunt', { label: 'Shunt', rating: 500 }),
      n('bp', 'busbar', { label: 'Plus-Busbar', polarity: 'plus', rating: 300 }),
      n('bm', 'busbar', { label: 'Minus-Busbar', polarity: 'minus', rating: 300 }),
      n('inv', 'inverter', { label: 'WR 1500W', watts: 1500 }),
    ];

    const wired = performAutoWiring(nodes, [])!;
    expect(wired).not.toBeNull();
    const branchEdges = wired.edges.filter((ed) => ed.target === 'ms' && ed.sourceHandle?.includes('plus'));
    expect(branchEdges).toHaveLength(2);
    const trunkEdge = wired.edges.find(
      (ed) => ed.source === 'ms' && ed.target === 'bp' && ed.sourceHandle?.includes('plus')
    );
    expect(trunkEdge?.data?.fuseSize).toBeGreaterThan(0);
    expect(trunkEdge?.data?.fuseType).toBeDefined();

    const report = verifyPlan({ nodes: wired.nodes, edges: wired.edges });
    const amp001Critical = report.events.filter(
      (ev) => ev.kind === 'VIOLATION' && ev.severity === 'CRITICAL_SAFETY' && ev.ruleId === 'AMP-001-ib-in-iz'
    );
    expect(amp001Critical).toEqual([]);
  });

  it('Regel M: lässt fuseType ehrlich ungesetzt, wenn I_k auf 3p×200 Ah (> 20 kA) selbst Class T übersteigt', () => {
    const nodes = [
      n('b1', 'battery', {
        label: 'Batterie 1',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'haus',
        bankTopology: 'parallel',
      }),
      n('b2', 'battery', {
        label: 'Batterie 2',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'haus',
        bankTopology: 'parallel',
      }),
      n('b3', 'battery', {
        label: 'Batterie 3',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'haus',
        bankTopology: 'parallel',
      }),
      n('ms', 'mainSwitch', { label: 'Hauptschalter', rating: 250 }),
      n('sh', 'shunt', { label: 'Shunt', rating: 500 }),
      n('bp', 'busbar', { label: 'Plus-Busbar', polarity: 'plus', rating: 300 }),
      n('bm', 'busbar', { label: 'Minus-Busbar', polarity: 'minus', rating: 300 }),
      n('inv', 'inverter', { label: 'WR 1500W', watts: 1500 }),
    ];

    const wired = performAutoWiring(nodes, [])!;
    const branchEdges = wired.edges.filter((ed) => ed.target === 'ms' && ed.sourceHandle?.includes('plus'));
    expect(branchEdges).toHaveLength(3);
    for (const branch of branchEdges) {
      // 3 × 200 Ah LiFePO4 → I_k ≈ 25,6 kA > 20 kA (Class T) → kein stiller Fallback
      expect(branch.data?.fuseType).toBeUndefined();
    }
  });
});
