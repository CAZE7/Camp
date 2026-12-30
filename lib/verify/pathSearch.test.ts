import { describe, expect, it, vi } from 'vitest';

import { checkSelectivity } from './ampacity';
import { verificationOptions, type PassContext } from './context';
import { buildConductionGraph, neighborsOf } from './graph';
import type { ConductionGraph } from './types';
import {
  cachedUpstreamChain,
  effectiveOvercurrentDevice,
  isSourceNode,
  portGraphFor,
  protectionsOnCable,
  sortedCables,
  sortedPorts,
  upstreamChain,
} from './pathSearch';
import { fixtureEdge, fixtureNode, healthyDcPlan, islandPlan, type FixturePlan } from './planFixtures';
import { buildPortGraph } from './topology';

function contextOf(plan: FixturePlan): PassContext {
  return {
    nodes: plan.nodes,
    edges: plan.edges,
    graph: buildConductionGraph(plan.nodes, plan.edges),
    options: verificationOptions(),
  };
}

const cableOf = (graph: ConductionGraph, edgeId: string) => {
  const cable = graph.cableById.get(edgeId);
  if (!cable) throw new Error(`Kabel ${edgeId} fehlt im Modell`);
  return cable;
};

/** Zwei parallele Plus-Leitungen zwischen Batterie und Sicherungskasten. */
function parallelFeedPlan(): FixturePlan {
  const plan = healthyDcPlan();
  return {
    nodes: [...plan.nodes],
    edges: [
      ...plan.edges,
      fixtureEdge('e-bat-fuse-b', 'bat1', 'plus', 'fuse1', 'plus', {
        crossSection: 16,
        length: 1,
        fuseSize: 20,
        fuseType: 'ato',
      }),
    ],
  };
}

describe('lib/verify/pathSearch — Aufwärtssuche auf dem Port-Graphen', () => {
  it('findet Quelle, Schutzorgan und Weglänge der betrachteten Leitung', () => {
    const context = contextOf(healthyDcPlan());
    const chain = upstreamChain(
      context.graph,
      buildPortGraph(context.graph),
      cableOf(context.graph, 'e-fuse-load')
    );

    expect(chain.sourceNodeIds).toEqual(['bat1']);
    expect(chain.lengthUnknown).toBe(false);
    expect(chain.lengthToSourceM).toBeCloseTo(1, 6); // Batterie → Sicherungskasten
    expect(chain.reachedPorts.length).toBeGreaterThan(0);

    // Reihenfolge = Nähe zur betrachteten Leitung: erst das Knotenorgan im
    // Sicherungskasten (0 m), dann das Organ auf der Zuleitung (1 m).
    expect(chain.devices.map((entry) => entry.hostId)).toEqual(['fuse1', 'e-bat-fuse']);
    expect(chain.devices.map((entry) => entry.placement.host)).toEqual(['node', 'edge-data']);
    const upstream = chain.devices[1];
    expect(upstream?.label).toBe('Aufbaubatterie → Sicherungskasten');
    expect(upstream?.distanceFromStartM).toBeCloseTo(1, 6);
    expect(chain.devices[0]?.distanceFromStartM).toBeCloseTo(0, 6);
  });

  it('meldet eine unbekannte Weglänge als solche statt als 0 m', () => {
    const plan = healthyDcPlan();
    const patched: FixturePlan = {
      nodes: plan.nodes,
      edges: plan.edges.map((edge) =>
        edge.id === 'e-bat-fuse' ? { ...edge, data: { ...edge.data, length: undefined } } : edge
      ),
    };
    const context = contextOf(patched);
    const chain = upstreamChain(
      context.graph,
      buildPortGraph(context.graph),
      cableOf(context.graph, 'e-fuse-load')
    );

    expect(chain.lengthUnknown).toBe(true);
    expect(chain.lengthToSourceM).toBeNull();
    // Das Organ auf der unbekannt langen Leitung hat keinen Abstand — die
    // 0 m der Nachbarleitung bleibt davon unberührt.
    expect(chain.devices.find((entry) => entry.hostId === 'e-bat-fuse')?.distanceFromStartM).toBeNull();
    expect(chain.devices.find((entry) => entry.hostId === 'fuse1')?.distanceFromStartM).toBeCloseTo(0, 6);
  });

  it('zählt eine Parallelleitung nur einmal und sortiert bei Gleichstand stabil', () => {
    const context = contextOf(parallelFeedPlan());
    const chain = upstreamChain(
      context.graph,
      buildPortGraph(context.graph),
      cableOf(context.graph, 'e-fuse-load')
    );
    const hosts = chain.devices.map((entry) => entry.hostId);
    expect(hosts.slice().sort()).toEqual(['e-bat-fuse', 'e-bat-fuse-b', 'fuse1']);
    expect(hosts[0]).toBe('fuse1');
    // Der Knoten sitzt an der Leitung (0 m); die beiden Parallelleitungen
    // kommen bei gleichem Abstand über den ID-Tiebreaker in stabiler Ordnung.
    expect(chain.devices.map((entry) => entry.distanceFromStartM)).toEqual([0, 1, 1]);
  });

  it('führt Schutzorgane der Kette mit der Leitung selbst zusammen (nicht doppelt)', () => {
    const context = contextOf(healthyDcPlan());
    const cable = cableOf(context.graph, 'e-fuse-load');
    const chain = upstreamChain(context.graph, buildPortGraph(context.graph), cable);
    const together = protectionsOnCable(cable, chain);
    const ratings = together.map((placement) => placement.device.ratedCurrentA);
    expect(ratings).toEqual([10, 20, 20]); // nach Nennstrom sortiert: eigene 10 A zuerst
    expect(new Set(together.map((placement) => placement.hostId)).size).toBe(3);
  });

  it('wählt das eigene Organ vor dem vorgelagerten Knotenorgan', () => {
    const context = contextOf(parallelFeedPlan());
    const portGraph = buildPortGraph(context.graph);
    const cable = cableOf(context.graph, 'e-fuse-load');
    const chain = upstreamChain(context.graph, portGraph, cable);
    const device = effectiveOvercurrentDevice(cable, chain);
    expect(device?.hostId).toBe('e-fuse-load');
    expect(device?.device.ratedCurrentA).toBe(10);
  });

  it('fällt auf das nächstgelegene Knotenorgan zurück, wenn die Leitung selbst keines trägt', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Batterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('f1', 'fuse', { label: 'Hauptsicherung', rating: 40, fuseType: 'ato' }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e1', 'bat1', 'plus', 'f1', 'plus', { crossSection: 16, length: 0.2 }),
        fixtureEdge('e2', 'f1', 'plus', 'load1', 'plus', { crossSection: 4, length: 2 }),
      ],
    };
    const context = contextOf(plan);
    const cable = cableOf(context.graph, 'e2');
    const chain = upstreamChain(context.graph, buildPortGraph(context.graph), cable);
    expect(cable.protections).toEqual([]);
    const device = effectiveOvercurrentDevice(cable, chain);
    expect(device?.host).toBe('node');
    expect(device?.hostId).toBe('f1');
    expect(device?.device.ratedCurrentA).toBe(40);
  });

  it('nimmt das Knotenorgan hinter einer Quelle als Schutz der Folgeleitung', () => {
    const context = contextOf(healthyDcPlan());
    const stringLoaded: FixturePlan = {
      nodes: context.nodes.map((node) =>
        node.id === 'load1'
          ? fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 })
          : node
      ),
      edges: context.edges.map((edge) =>
        edge.id === 'e-fuse-load'
          ? { ...edge, data: { ...edge.data, fuseSize: undefined, fuseType: undefined } }
          : edge
      ),
    };
    const patched = contextOf(stringLoaded);
    const cable = cableOf(patched.graph, 'e-fuse-load');
    const chain = upstreamChain(patched.graph, buildPortGraph(patched.graph), cable);
    const device = effectiveOvercurrentDevice(cable, chain);
    expect(device?.host).toBe('node');
    expect(device?.hostId).toBe('fuse1');
    expect(device?.device.ratedCurrentA).toBe(20);
  });

  it('nimmt ein vorgelagertes Kantenorgan NICHT als Schutz der nachgelagerten Leitung', () => {
    // Hinter einer Sammelschiene (passiv) liegt nur das Kantenorgan der
    // Zuleitung: Es schützt seinen eigenen Abschnitt, die Folgeleitung bleibt
    // ohne wirksames Organ — der Befund kommt aus AMP-001.
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('bat1', 'battery', {
          label: 'Batterie',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
        }),
        fixtureNode('b1', 'busbar', { label: 'Schiene' }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 100, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e1', 'bat1', 'plus', 'b1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 20,
          fuseType: 'ato',
        }),
        fixtureEdge('e2', 'b1', 'plus', 'load1', 'plus', { crossSection: 4, length: 2 }),
      ],
    };
    const context = contextOf(plan);
    const cable = cableOf(context.graph, 'e2');
    const chain = upstreamChain(context.graph, buildPortGraph(context.graph), cable);
    expect(chain.devices.map((entry) => entry.placement.host)).toEqual(['edge-data']);
    expect(chain.devices.map((entry) => entry.hostId)).toEqual(['e1']);
    expect(effectiveOvercurrentDevice(cable, chain)).toBeNull();
    expect(effectiveOvercurrentDevice(cable)).toBeNull();
  });

  it('erkennt Quellen am Knoten und hält die Kantenliste deterministisch', () => {
    const context = contextOf(healthyDcPlan());
    expect(isSourceNode(context.graph, 'bat1')).toBe(true);
    expect(isSourceNode(context.graph, 'load1')).toBe(false);
    expect(isSourceNode(context.graph, 'gibt-es-nicht')).toBe(false);

    const ids = sortedCables(context.graph).map((cable) => cable.edgeId);
    expect(ids).toEqual([...ids].sort());
    expect(ids).toContain('e-bond');
    expect(sortedPorts(new Set([{ key: 'b::x' }, { key: 'a::y' }, { key: 'a::x' }]))).toEqual([
      'a::x',
      'a::y',
      'b::x',
    ]);
  });

  it('überquert den Wechselrichter-Ausgang nicht — dort endet die DC-Suche', () => {
    const context = contextOf(islandPlan());
    const cable = cableOf(context.graph, 'e-inv-load-a');
    const chain = upstreamChain(context.graph, buildPortGraph(context.graph), cable);
    // Die Wechselrichter-Ausgänge sind kein DC-Zweig: keine Quelle erreichbar,
    // also bleibt das eigene Organ der Leitung das wirksame.
    expect(chain.sourceNodeIds).toEqual([]);
    expect(chain.devices).toEqual([]);
    expect(chain.lengthToSourceM).toBe(0);
    expect(effectiveOvercurrentDevice(cable, chain)?.hostId).toBe('e-inv-load-a');
  });

  it('bleibt am Massezweig ohne Organ stehen und liefert die Knotennachbarn', () => {
    const context = contextOf(healthyDcPlan());
    const chain = upstreamChain(
      context.graph,
      buildPortGraph(context.graph),
      cableOf(context.graph, 'e-bond')
    );
    expect(chain.sourceNodeIds).toEqual(['bat1']);
    expect(chain.devices).toEqual([]);
    expect(effectiveOvercurrentDevice(cableOf(context.graph, 'e-bond'), chain)).toBeNull();
    expect(neighborsOf(context.graph, 'shunt1').sort()).toEqual(['bat1', 'load1']);
  });

  it('liefert in buildPortGraph bereits nach kind:to vorsortierte Adjazenzlisten', () => {
    const plan = parallelFeedPlan();
    const withSecondGround: FixturePlan = {
      nodes: [...plan.nodes, fixtureNode('gnd2', 'ground', { label: 'Masse 2' })],
      edges: [...plan.edges],
    };
    const graph = buildConductionGraph(withSecondGround.nodes, withSecondGround.edges);
    const portGraph = buildPortGraph(graph);

    expect(portGraph.adjacency.size).toBeGreaterThan(0);
    for (const edges of portGraph.adjacency.values()) {
      const keys = edges.map((edge) => `${edge.kind}:${edge.to}`);
      const expected = [...keys].sort((a, b) => a.localeCompare(b));
      expect(keys).toEqual(expected);
    }
  });

  it('initialisiert portGraphFor und cachedUpstreamChain lazy und berechnet jede Leitung höchstens einmal pro PassContext', () => {
    const context = contextOf(healthyDcPlan());
    expect(context.portGraph).toBeUndefined();
    expect(context.upstreamChainCache).toBeUndefined();

    const firstPortGraph = portGraphFor(context);
    const secondPortGraph = portGraphFor(context);
    expect(secondPortGraph).toBe(firstPortGraph);
    expect(context.portGraph).toBe(firstPortGraph);

    const adjacencyGetSpy = vi.spyOn(firstPortGraph.adjacency, 'get');
    const cable = cableOf(context.graph, 'e-fuse-load');

    const firstChain = cachedUpstreamChain(context, cable);
    const callsAfterFirst = adjacencyGetSpy.mock.calls.length;
    expect(callsAfterFirst).toBeGreaterThan(0);
    expect(context.upstreamChainCache?.get(cable.edgeId)).toBe(firstChain);

    const secondChain = cachedUpstreamChain(context, cable);
    expect(secondChain).toBe(firstChain);
    expect(adjacencyGetSpy.mock.calls.length).toBe(callsAfterFirst);

    adjacencyGetSpy.mockRestore();
  });

  it('überspringt upstreamChain in checkSelectivity für Leitungen ohne eigenes Schutzorgan', () => {
    const context = contextOf(healthyDcPlan());
    context.upstreamChainCache = new Map();

    const unprotectedCable = cableOf(context.graph, 'e-bond');
    const protectedCable = cableOf(context.graph, 'e-fuse-load');
    expect(unprotectedCable.protections).toHaveLength(0);
    expect(protectedCable.protections.length).toBeGreaterThan(0);

    checkSelectivity(context);

    expect(context.upstreamChainCache.has(unprotectedCable.edgeId)).toBe(false);
    expect(context.upstreamChainCache.has(protectedCable.edgeId)).toBe(true);
  });

  it('effectiveOvercurrentDevice überspringt Nicht-Überstromorgane und 0-A-Geräte in upstreamChain', () => {
    const plan = healthyDcPlan();
    const graph = buildConductionGraph(plan.nodes, plan.edges);
    const unprotectedCable = cableOf(graph, 'e-bond');
    const fakeChain = {
      devices: [
        {
          placement: {
            device: {
              type: 'rcd' as const,
              ratedResidualCurrentA: 0.03,
              residualType: 'A' as const,
              poles: 2 as const,
            },
            host: 'node' as const,
            hostId: 'rcd-1',
            positionFromSourceM: null,
            assumedAtSource: false,
          },
          hostId: 'rcd-1',
          distanceFromStartM: 1,
          label: 'RCD',
        },
        {
          placement: {
            device: {
              type: 'fuse' as const,
              productClass: null,
              ratedCurrentA: 0,
              i2A: null,
              breakingCapacityA: null,
              voltageRatingV: null,
            },
            host: 'node' as const,
            hostId: 'fuse-0',
            positionFromSourceM: null,
            assumedAtSource: false,
          },
          hostId: 'fuse-0',
          distanceFromStartM: 2,
          label: '0A Fuse',
        },
      ],
      sourceNodeIds: ['bat1'],
      lengthToSourceM: null,
      lengthUnknown: true,
      reachedPorts: [],
    };
    expect(effectiveOvercurrentDevice(unprotectedCable, fakeChain, true)).toBeNull();
  });

  it('upstreamChain markiert distanceFromStartM als null bei unbekannter Kabellänge vor Schutz-Knoten', () => {
    const nodes = [
      fixtureNode('bat1', 'battery', { label: 'Bat', role: 'house', capacity: 100, nominalVoltage: 12.8 }),
      fixtureNode('f1', 'fuse', { label: 'Sicherung', rating: 30, fuseType: 'ato' }),
      fixtureNode('bus1', 'busbar', { label: 'Bus', role: 'positive', rating: 100 }),
      fixtureNode('load1', 'consumer', { label: 'Last', watts: 60, hours: 1 }),
    ];
    const edges = [
      fixtureEdge('e1', 'bat1', 'plus', 'f1', 'plus', { crossSection: 6, length: 0.2 }),
      fixtureEdge('e2', 'f1', 'plus', 'bus1', 'plus', { crossSection: 6, length: undefined }),
      fixtureEdge('e3', 'bus1', 'plus', 'load1', 'plus', { crossSection: 4, length: 1 }),
      fixtureEdge('em', 'load1', 'minus', 'bat1', 'minus', { crossSection: 4, length: 1 }),
    ];
    const graph = buildConductionGraph(nodes, edges);
    const portGraph = buildPortGraph(graph);
    const chain = upstreamChain(graph, portGraph, cableOf(graph, 'e3'));
    expect(chain.lengthUnknown).toBe(true);
    expect(chain.devices.some((d) => d.hostId === 'f1' && d.distanceFromStartM === null)).toBe(true);
  });

  it('upstreamChain dedupliziert wiederholt erreichte Quelle und hält lengthToSourceM bei unbekannter Länge auf null', () => {
    const nodes = [
      fixtureNode('bat1', 'battery', { label: 'Bat 1', role: 'house', capacity: 100, nominalVoltage: 12.8 }),
      fixtureNode('bat2', 'battery', { label: 'Bat 2', role: 'house', capacity: 100, nominalVoltage: 12.8 }),
      fixtureNode('bus1', 'busbar', { label: 'Bus', role: 'positive', rating: 200 }),
      fixtureNode('load1', 'consumer', { label: 'Last', watts: 60, hours: 1 }),
    ];
    const edges = [
      // Zwei Zuleitungen: bat1 ohne Länge (length: null), bat2 mit bekannter Länge 2 m
      fixtureEdge('e-unk', 'bat1', 'plus', 'bus1', 'plus', {
        crossSection: 16,
        length: null as unknown as number,
        fuseSize: 50,
      }),
      fixtureEdge('e-known', 'bat2', 'plus', 'bus1', 'plus', { crossSection: 16, length: 2, fuseSize: 50 }),
      fixtureEdge('e-load', 'bus1', 'plus', 'load1', 'plus', { crossSection: 4, length: 1, fuseSize: 15 }),
      fixtureEdge('e-m', 'load1', 'minus', 'bat1', 'minus', { crossSection: 4, length: 1 }),
    ];
    const graph = buildConductionGraph(nodes, edges);
    const portGraph = buildPortGraph(graph);
    const chain = upstreamChain(graph, portGraph, cableOf(graph, 'e-load'));
    expect(chain.sourceNodeIds).toEqual(['bat1', 'bat2']);
    expect(chain.lengthUnknown).toBe(true);
    expect(chain.lengthToSourceM).toBeNull();
  });
});
