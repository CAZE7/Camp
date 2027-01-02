import { describe, expect, it, vi } from 'vitest';

import { checkSelectivity } from './ampacity';
import { computeAutoFixPlan } from './autoFixPlan';
import { verificationOptions, type PassContext } from './context';
import { buildConductionGraph, labelOfNode, neighborsOf, type PlanEdge } from './graph';
import { verifyPlan } from './pipeline';
import type { CableModel, CircuitComponent, ConductionGraph, PortKey, PortRef } from './types';
import {
  cachedUpstreamChain,
  effectiveOvercurrentDevice,
  isAdjacentUpstreamNodeType,
  isSourceNode,
  portGraphFor,
  protectionsOnCable,
  sortedCables,
  sortedPorts,
  upstreamChain,
  type ReachedSupply,
  type UpstreamChain,
  type UpstreamDevice,
} from './pathSearch';
import {
  fixtureEdge,
  fixtureNode,
  healthyDcPlan,
  houseBattery,
  islandPlan,
  type FixturePlan,
} from './planFixtures';
import { buildPortGraph, type PortGraph } from './topology';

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

function reverseEdge(edge: PlanEdge): PlanEdge {
  return {
    ...edge,
    source: edge.target,
    target: edge.source,
    sourceHandle: edge.targetHandle ?? null,
    targetHandle: edge.sourceHandle ?? null,
  };
}

function withReversedEdges(plan: FixturePlan, edgeIds: readonly string[]): FixturePlan {
  const toReverse = new Set(edgeIds);
  return {
    nodes: [...plan.nodes],
    edges: plan.edges.map((edge) => (toReverse.has(edge.id) ? reverseEdge(edge) : edge)),
  };
}

function chainSignature(chain: UpstreamChain): {
  devices: Array<{ hostId: string; host: string; distanceFromStartM: number | null; deviceType: string }>;
  sourceNodeIds: readonly string[];
  lengthToSourceM: number | null;
  lengthUnknown: boolean;
} {
  return {
    devices: chain.devices.map((entry) => ({
      hostId: entry.hostId,
      host: entry.placement.host,
      distanceFromStartM: entry.distanceFromStartM,
      deviceType: entry.placement.device.type,
    })),
    sourceNodeIds: chain.sourceNodeIds,
    lengthToSourceM: chain.lengthToSourceM,
    lengthUnknown: chain.lengthUnknown,
  };
}

describe('lib/verify/pathSearch — richtungsunabhängige Aufwärtssuche', () => {
  it('liefert identische Kette bei gedrehter Abgangsleitung und gedrehter Zuleitung', () => {
    const base = healthyDcPlan();
    const baseCtx = contextOf(base);
    const baseChain = upstreamChain(
      baseCtx.graph,
      buildPortGraph(baseCtx.graph),
      cableOf(baseCtx.graph, 'e-fuse-load')
    );

    for (const reversedIds of [['e-fuse-load'], ['e-bat-fuse'], ['e-bat-fuse', 'e-fuse-load']] as const) {
      const revCtx = contextOf(withReversedEdges(base, reversedIds));
      const revChain = upstreamChain(
        revCtx.graph,
        buildPortGraph(revCtx.graph),
        cableOf(revCtx.graph, 'e-fuse-load')
      );
      expect(chainSignature(revChain), `gedreht: ${reversedIds.join(',')}`).toEqual(
        chainSignature(baseChain)
      );
    }
  });

  it('liefert identische Kette bei gemischt gerichteten Parallel-Zuleitungen unterschiedlicher Länge', () => {
    const base = parallelFeedPlan();
    const variedLength: FixturePlan = {
      nodes: [...base.nodes],
      edges: base.edges.map((edge) =>
        edge.id === 'e-bat-fuse-b' ? { ...edge, data: { ...edge.data, length: 3 } } : edge
      ),
    };
    const baseCtx = contextOf(variedLength);
    const baseChain = upstreamChain(
      baseCtx.graph,
      buildPortGraph(baseCtx.graph),
      cableOf(baseCtx.graph, 'e-fuse-load')
    );

    for (const reversedIds of [
      ['e-bat-fuse-b'],
      ['e-bat-fuse'],
      ['e-bat-fuse', 'e-bat-fuse-b'],
      ['e-bat-fuse-b', 'e-fuse-load'],
    ] as const) {
      const revCtx = contextOf(withReversedEdges(variedLength, reversedIds));
      const revChain = upstreamChain(
        revCtx.graph,
        buildPortGraph(revCtx.graph),
        cableOf(revCtx.graph, 'e-fuse-load')
      );
      expect(chainSignature(revChain), `gedreht: ${reversedIds.join(',')}`).toEqual(
        chainSignature(baseChain)
      );
    }
  });

  it('schließt Geschwisterabzweige an einer Sammelschiene auch bei gemischten Richtungen aus', () => {
    const plan: FixturePlan = {
      nodes: [
        houseBattery('bat1'),
        fixtureNode('bus1', 'busbar', { label: 'Schiene' }),
        fixtureNode('fuseSib', 'fuse', { label: 'Geschwister-Sicherung', rating: 15, fuseType: 'ato' }),
        fixtureNode('load1', 'consumer', { label: 'Last 1', watts: 60, hours: 2 }),
        fixtureNode('load2', 'consumer', { label: 'Last 2', watts: 60, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-feed', 'bat1', 'plus', 'bus1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 60,
          fuseType: 'midi',
        }),
        fixtureEdge('e-b1', 'bus1', 'plus', 'load1', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 15,
          fuseType: 'ato',
        }),
        fixtureEdge('e-sib-a', 'bus1', 'plus', 'fuseSib', 'plus', {
          crossSection: 4,
          length: 1,
          fuseSize: 20,
          fuseType: 'ato',
        }),
        fixtureEdge('e-sib-b', 'fuseSib', 'plus', 'load2', 'plus', {
          crossSection: 4,
          length: 1,
          fuseSize: 10,
          fuseType: 'ato',
        }),
      ],
    };

    const baseCtx = contextOf(plan);
    const baseChain = upstreamChain(
      baseCtx.graph,
      buildPortGraph(baseCtx.graph),
      cableOf(baseCtx.graph, 'e-b1')
    );
    expect(baseChain.devices.map((entry) => entry.hostId)).toEqual(['e-feed']);
    expect(baseChain.sourceNodeIds).toEqual(['bat1']);
    expect(baseChain.lengthToSourceM).toBeCloseTo(1, 6);

    const mixedCtx = contextOf(withReversedEdges(plan, ['e-feed', 'e-b1', 'e-sib-a']));
    const mixedChain = upstreamChain(
      mixedCtx.graph,
      buildPortGraph(mixedCtx.graph),
      cableOf(mixedCtx.graph, 'e-b1')
    );
    expect(chainSignature(mixedChain)).toEqual(chainSignature(baseChain));
  });

  it('erkennt vorgelagerten mainSwitch richtungsunabhängig und nicht auf der Zuleitung selbst', () => {
    const plan: FixturePlan = {
      nodes: [
        houseBattery('bat1'),
        fixtureNode('sw1', 'mainSwitch', { label: 'Hauptschalter', rating: 250 }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-bat-sw', 'bat1', 'plus', 'sw1', 'plus', {
          crossSection: 16,
          length: 0.5,
          fuseSize: 60,
          fuseType: 'midi',
        }),
        fixtureEdge('e-sw-load', 'sw1', 'plus', 'load1', 'plus', {
          crossSection: 16,
          length: 1.5,
        }),
      ],
    };

    const baseCtx = contextOf(plan);
    const basePortGraph = buildPortGraph(baseCtx.graph);
    const baseBranch = cableOf(baseCtx.graph, 'e-sw-load');
    const baseBranchChain = upstreamChain(baseCtx.graph, basePortGraph, baseBranch);
    const baseFeeder = cableOf(baseCtx.graph, 'e-bat-sw');
    const baseFeederChain = upstreamChain(baseCtx.graph, basePortGraph, baseFeeder);

    expect(isAdjacentUpstreamNodeType(baseCtx.graph, baseBranch, baseBranchChain, 'mainSwitch')).toBe(true);
    expect(isAdjacentUpstreamNodeType(baseCtx.graph, baseFeeder, baseFeederChain, 'mainSwitch')).toBe(false);

    const revCtx = contextOf(withReversedEdges(plan, ['e-bat-sw', 'e-sw-load']));
    const revPortGraph = buildPortGraph(revCtx.graph);
    const revBranch = cableOf(revCtx.graph, 'e-sw-load');
    const revBranchChain = upstreamChain(revCtx.graph, revPortGraph, revBranch);
    const revFeeder = cableOf(revCtx.graph, 'e-bat-sw');
    const revFeederChain = upstreamChain(revCtx.graph, revPortGraph, revFeeder);

    expect(chainSignature(revBranchChain)).toEqual(chainSignature(baseBranchChain));
    expect(chainSignature(revFeederChain)).toEqual(chainSignature(baseFeederChain));
    expect(isAdjacentUpstreamNodeType(revCtx.graph, revBranch, revBranchChain, 'mainSwitch')).toBe(true);
    expect(isAdjacentUpstreamNodeType(revCtx.graph, revFeeder, revFeederChain, 'mainSwitch')).toBe(false);
  });

  it('fällt ohne erreichbare Quelle auf das PROTECTION-Bauteil am Nicht-LOAD-Endpunkt zurück (normal und gedreht)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('fuse1', 'fuse', { label: 'Sicherung', rating: 20, fuseType: 'ato' }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 2 }),
      ],
      edges: [fixtureEdge('e1', 'fuse1', 'plus', 'load1', 'plus', { crossSection: 4, length: 2 })],
    };

    for (const reversed of [[], ['e1']] as const) {
      const ctx = contextOf(withReversedEdges(plan, reversed));
      const cable = cableOf(ctx.graph, 'e1');
      const chain = upstreamChain(ctx.graph, buildPortGraph(ctx.graph), cable);
      expect(chain.sourceNodeIds).toEqual([]);
      expect(chain.lengthToSourceM).toBe(0);
      expect(chain.lengthUnknown).toBe(false);
      expect(chain.devices.map((entry) => entry.hostId)).toEqual(['fuse1']);
      expect(effectiveOvercurrentDevice(cable, chain)?.hostId).toBe('fuse1');
    }
  });

  it('findet vorgelagerten AC-RCD am Wechselrichter-Ausgang richtungsunabhängig und hält sourceNodeIds leer', () => {
    const plan: FixturePlan = {
      nodes: [
        houseBattery('bat1', 100),
        fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 1500, hasRcd: false }),
        fixtureNode('acbus', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('load230', 'consumer230v', { label: 'Steckdose', watts: 800 }),
      ],
      edges: [
        fixtureEdge('e-bat-inv', 'bat1', 'plus', 'inv1', 'plus', {
          crossSection: 35,
          length: 1,
          fuseSize: 150,
          fuseType: 'mega',
        }),
        fixtureEdge('e-inv-bus', 'inv1', 'plus', 'acbus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1.5,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        }),
        fixtureEdge('e-bus-load', 'acbus', 'plus', 'load230', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        }),
      ],
    };

    const baseCtx = contextOf(plan);
    const baseChain = upstreamChain(
      baseCtx.graph,
      buildPortGraph(baseCtx.graph),
      cableOf(baseCtx.graph, 'e-bus-load')
    );
    expect(baseChain.sourceNodeIds).toEqual([]);
    expect(baseChain.lengthToSourceM).toBeCloseTo(1.5, 6);
    expect(baseChain.devices.some((entry) => entry.hostId === 'e-inv-bus')).toBe(true);

    const revCtx = contextOf(withReversedEdges(plan, ['e-bus-load']));
    const revChain = upstreamChain(
      revCtx.graph,
      buildPortGraph(revCtx.graph),
      cableOf(revCtx.graph, 'e-bus-load')
    );
    expect(chainSignature(revChain)).toEqual(chainSignature(baseChain));
  });

  it('liefert in verifyPlan identische FAIL-Verdikte bei gedrehten Kanten für AMP-001, AMP-002, AMP-004, AMP-005 und RCD-006', () => {
    const checkStatusAndKinds = (
      plan: FixturePlan,
      ruleId: string,
      profile: 'NORM_CORE' | 'CAMP_MODEL' | 'PRACTICE' = 'PRACTICE'
    ) => {
      const report = verifyPlan({
        nodes: plan.nodes,
        edges: plan.edges,
        options: { profile, context: 'VEHICLE' },
      });
      const check = report.passes.flatMap((pass) => pass.checks).find((entry) => entry.ruleId === ruleId);
      const events = report.events
        .filter((event) => event.ruleId === ruleId)
        .map((event) => ({ kind: event.kind, entityId: event.entity.id }))
        .sort((a, b) => `${a.entityId}:${a.kind}`.localeCompare(`${b.entityId}:${b.kind}`));
      return { status: check?.status, events };
    };

    // AMP-001, AMP-002, AMP-004: Batterie (niedriges Ri → hoher I_k) → Sicherungskasten (40 A ATO) → dünne Leitung (1.5 mm²) → Last
    const dcProtectionPlan: FixturePlan = {
      nodes: [
        houseBattery('bat1', 200, 4),
        fixtureNode('fuse1', 'fuse', { label: 'Sicherungskasten', rating: 40, fuseType: 'ato' }),
        fixtureNode('load1', 'consumer', { label: 'Heizung', watts: 240, hours: 2 }),
      ],
      edges: [
        fixtureEdge('e-feed', 'bat1', 'plus', 'fuse1', 'plus', {
          crossSection: 16,
          length: 0.5,
          fuseSize: 80,
          fuseType: 'class-t',
        }),
        fixtureEdge('e-branch', 'fuse1', 'plus', 'load1', 'plus', {
          crossSection: 1.5,
          length: 2,
        }),
        fixtureEdge('e-ret', 'load1', 'minus', 'bat1', 'minus', { crossSection: 16, length: 2.5 }),
      ],
    };

    for (const ruleId of ['AMP-001-ib-in-iz', 'AMP-002-i2-vs-iz', 'AMP-004-breaking-capacity'] as const) {
      const normal = checkStatusAndKinds(dcProtectionPlan, ruleId);
      expect(normal.status, `${ruleId} normal`).toBe('FAIL');
      for (const reversed of [['e-branch'], ['e-feed'], ['e-feed', 'e-branch']] as const) {
        const flipped = checkStatusAndKinds(withReversedEdges(dcProtectionPlan, reversed), ruleId);
        expect(flipped, `${ruleId} gedreht: ${reversed.join(',')}`).toEqual(normal);
      }
    }

    // AMP-005: nicht-selektive Kaskade (20 A Zuleitung → 20 A Abgang)
    const dcSelectivityPlan: FixturePlan = {
      nodes: [
        houseBattery('bat1', 200, 15),
        fixtureNode('bus1', 'busbar', { label: 'Schiene' }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-feed', 'bat1', 'plus', 'bus1', 'plus', {
          crossSection: 16,
          length: 1,
          fuseSize: 20,
          fuseType: 'ato',
        }),
        fixtureEdge('e-branch', 'bus1', 'plus', 'load1', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 20,
          fuseType: 'ato',
        }),
        fixtureEdge('e-ret', 'load1', 'minus', 'bat1', 'minus', { crossSection: 4, length: 3 }),
      ],
    };
    const normalAmp005 = checkStatusAndKinds(dcSelectivityPlan, 'AMP-005-selectivity');
    expect(normalAmp005.status).toBe('FAIL');
    for (const reversed of [['e-branch'], ['e-feed'], ['e-feed', 'e-branch']] as const) {
      expect(
        checkStatusAndKinds(withReversedEdges(dcSelectivityPlan, reversed), 'AMP-005-selectivity'),
        `AMP-005 gedreht: ${reversed.join(',')}`
      ).toEqual(normalAmp005);
    }

    // RCD-006: zwei 30-mA-FI/LS in Reihe hinter Landstrom
    const acSelectivityPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', {
          label: 'Landstrom',
          hasRcd: true,
          rating: 16,
          systemForm: 'TN-S',
          prospectiveIkA: 1500,
        }),
        fixtureNode('acbus', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('load230', 'consumer230v', { label: 'Steckdose', watts: 800 }),
      ],
      edges: [
        fixtureEdge('e-ac-feed', 'shore1', 'plus', 'acbus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        }),
        fixtureEdge('e-ac-branch', 'acbus', 'plus', 'load230', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        }),
      ],
    };
    const normalRcd006 = checkStatusAndKinds(acSelectivityPlan, 'RCD-006-rcd-selectivity');
    expect(normalRcd006.status).toBe('FAIL');
    for (const reversed of [['e-ac-branch'], ['e-ac-feed'], ['e-ac-feed', 'e-ac-branch']] as const) {
      expect(
        checkStatusAndKinds(withReversedEdges(acSelectivityPlan, reversed), 'RCD-006-rcd-selectivity'),
        `RCD-006 gedreht: ${reversed.join(',')}`
      ).toEqual(normalRcd006);
    }
  });

  it('berechnet in autoFixPlan identische Selektivitäts-Mindestnennströme bei gedrehten Kanten', () => {
    const plan: FixturePlan = {
      nodes: [
        houseBattery('bat1', 200, 15),
        fixtureNode('bus1', 'busbar', { label: 'Schiene' }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 120, hours: 4 }),
      ],
      edges: [
        // 10 mm² (I_z ≈ 42 A), 60 A Sicherung → AMP-001 (I_n > I_z); Abgang hat 20 A → Selektivitäts-Untergrenze 32 A.
        fixtureEdge('e-feed', 'bat1', 'plus', 'bus1', 'plus', {
          crossSection: 10,
          length: 1,
          fuseSize: 60,
          fuseType: 'midi',
        }),
        fixtureEdge('e-branch', 'bus1', 'plus', 'load1', 'plus', {
          crossSection: 4,
          length: 2,
          fuseSize: 20,
          fuseType: 'ato',
        }),
        fixtureEdge('e-ret', 'load1', 'minus', 'bat1', 'minus', { crossSection: 10, length: 3 }),
      ],
    };

    const proposedFeedFuseOf = (candidate: FixturePlan): number | undefined => {
      const fixPlan = computeAutoFixPlan(candidate.nodes, candidate.edges, {
        profile: 'PRACTICE',
        context: 'VEHICLE',
      });
      const feedFix = fixPlan.edgeDiffs.find((fix) => fix.edgeId === 'e-feed');
      return feedFix?.patch.fuseSize;
    };

    const baseFuse = proposedFeedFuseOf(plan);
    expect(typeof baseFuse).toBe('number');
    expect(baseFuse).toBeGreaterThanOrEqual(32);

    for (const reversed of [['e-branch'], ['e-feed'], ['e-feed', 'e-branch']] as const) {
      expect(
        proposedFeedFuseOf(withReversedEdges(plan, reversed)),
        `autoFixPlan gedreht: ${reversed.join(',')}`
      ).toEqual(baseFuse);
    }
  });

  it('überbrückt verriegelte Netzvorrangschaltung (NVS) niemals transitiv zwischen Landstrom- und Wechselrichter-Eingang', () => {
    const nvsPlan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', hasRcd: true, rating: 16 }),
        fixtureNode('inv1', 'inverter', { label: 'WR', continuousPower: 2000, neutralEarthBond: 'always' }),
        fixtureNode('ats1', 'transferSwitch', { label: 'NVS', interlocked: true }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1.5,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 10,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    };

    for (const reversed of [[], ['e-shore-ats'], ['e-ats-load'], ['e-shore-ats', 'e-ats-load']] as const) {
      const candidate = withReversedEdges(nvsPlan, reversed);
      const graph = buildConductionGraph(candidate.nodes, candidate.edges);
      const portGraph = buildPortGraph(graph);

      const shoreChain = upstreamChain(graph, portGraph, cableOf(graph, 'e-shore-ats'));
      expect(shoreChain.devices, `e-shore-ats (${reversed.join(',')})`).toEqual([]);
      expect(shoreChain.sourceNodeIds, `e-shore-ats sources (${reversed.join(',')})`).toEqual(['shore1']);

      const invChain = upstreamChain(graph, portGraph, cableOf(graph, 'e-inv-ats'));
      expect(invChain.devices, `e-inv-ats (${reversed.join(',')})`).toEqual([]);
      expect(invChain.sourceNodeIds, `e-inv-ats sources (${reversed.join(',')})`).toEqual([]);

      const loadChain = upstreamChain(graph, portGraph, cableOf(graph, 'e-ats-load'));
      expect(
        [...new Set(loadChain.devices.map((d) => d.hostId))].sort(),
        `e-ats-load (${reversed.join(',')})`
      ).toEqual(['e-inv-ats', 'e-shore-ats']);
      expect(loadChain.sourceNodeIds, `e-ats-load sources (${reversed.join(',')})`).toEqual(['shore1']);
    }
  });

  it('liefert für die FI-Front hinter einer NVS alle unmittelbaren Zweig-FIs und stoppt bei seriellen Zwischen-FIs', () => {
    const frontierPlan = (invHasCableRcd: boolean): FixturePlan => ({
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', hasRcd: true, rating: 16 }),
        fixtureNode('bus1', 'busbar', { label: 'Landstrom-Unterverteiler' }),
        fixtureNode('inv1', 'inverter', {
          label: 'WR',
          continuousPower: 2000,
          hasRcd: true,
          neutralEarthBond: 'always',
        }),
        fixtureNode('ats1', 'transferSwitch', { label: 'NVS', interlocked: true }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose', watts: 800 }),
      ],
      edges: [
        fixtureEdge('e-shore-far', 'shore1', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-shore-near', 'bus1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 3,
          fuseSize: 16,
          acProtection: invHasCableRcd
            ? { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, poles: 2 }
            : { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-ats-load', 'ats1', 'ac_out', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 10,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
      ],
    });

    // Fall 1: Landstromzweig hat seriellen Zwischen-FI (`e-shore-near` vor `e-shore-far` und `shore1`),
    // Wechselrichterzweig hat keinen Kanten-FI → `e-shore-near` in FI-Front, `inv1` ungeschirmt, `e-shore-far` und `shore1` abgeschirmt.
    for (const reversed of [[], ['e-shore-near'], ['e-ats-load'], ['e-shore-near', 'e-ats-load']] as const) {
      const candidate = withReversedEdges(frontierPlan(false), reversed);
      const graph = buildConductionGraph(candidate.nodes, candidate.edges);
      const portGraph = buildPortGraph(graph);
      const chain = upstreamChain(graph, portGraph, cableOf(graph, 'e-ats-load'));

      expect(
        chain.immediateUpstreamRcdDevices?.map((d) => d.hostId),
        `immediateUpstreamRcdDevices (${reversed.join(',')})`
      ).toEqual(['e-shore-near']);
      expect(chain.unshieldedSupplyNodeIds, `unshieldedSupplyNodeIds (${reversed.join(',')})`).toEqual([
        'inv1',
      ]);
    }

    // Fall 2: Beide NVS-Zweige haben einen Kanten-FI → beide unmittelbaren Zweig-FIs in der Front,
    // `e-shore-far` bleibt dahinter verborgen und keine Versorgung ist ungeschirmt.
    const bothCandidate = frontierPlan(true);
    const bothGraph = buildConductionGraph(bothCandidate.nodes, bothCandidate.edges);
    const bothPortGraph = buildPortGraph(bothGraph);
    const bothChain = upstreamChain(bothGraph, bothPortGraph, cableOf(bothGraph, 'e-ats-load'));

    expect(bothChain.immediateUpstreamRcdDevices?.map((d) => d.hostId)).toEqual([
      'e-inv-ats',
      'e-shore-near',
    ]);
    expect(bothChain.unshieldedSupplyNodeIds).toEqual([]);
  });

  it('erkennt Powerstation-DC-Ausgang als DC-Versorgungsziel und meldet nachgelagerte Sicherungen nicht als vorgelagert', () => {
    const psPlan: FixturePlan = {
      nodes: [
        fixtureNode('ps1', 'powerstation', {
          label: 'Powerstation',
          capacityWh: 1280,
          maxDcOutAmps: 30,
          continuousPower: 2000,
        }),
        fixtureNode('lynx1', 'fusedBusbar', { label: 'Lynx Distributor', rating: 1000, slot4Rating: 30 }),
        fixtureNode('fuse1', 'fuse', { label: '12V Sicherungskasten', rating: 30 }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-ps-lynx', 'ps1', 'dc_out_plus', 'lynx1', 'plus', {
          crossSection: 10,
          length: 1,
          fuseSize: 50,
        }),
        fixtureEdge('e-lynx-fuse', 'lynx1', 'slot-4-plus', 'fuse1', 'plus', {
          crossSection: 6,
          length: 1,
          fuseSize: 30,
        }),
        fixtureEdge('e-fuse-load', 'fuse1', 'plus', 'load1', 'plus', {
          crossSection: 2.5,
          length: 2,
          fuseSize: 10,
        }),
        fixtureEdge('e-ret', 'load1', 'minus', 'ps1', 'dc_out_minus', { crossSection: 10, length: 3 }),
      ],
    };

    for (const reversed of [[], ['e-lynx-fuse'], ['e-ps-lynx', 'e-lynx-fuse']] as const) {
      const candidate = withReversedEdges(psPlan, reversed);
      const graph = buildConductionGraph(candidate.nodes, candidate.edges);
      const portGraph = buildPortGraph(graph);
      const chain = upstreamChain(graph, portGraph, cableOf(graph, 'e-lynx-fuse'));
      expect(
        chain.devices.map((d) => d.hostId),
        `e-lynx-fuse (${reversed.join(',')})`
      ).toEqual(['e-ps-lynx']);
      expect(chain.sourceNodeIds).toEqual([]);
    }
  });

  it('meldet erreichte AC-Versorgungen inkl. Wandler-Ausgänge und unbekannte Längen in reachedSupplies, ohne devices/sourceNodeIds zu verändern', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', hasRcd: true, rating: 16 }),
        fixtureNode('inv1', 'inverter', { label: 'Wechselrichter', continuousPower: 2000, hasRcd: true }),
        fixtureNode('ps1', 'powerstation', {
          label: 'Powerstation',
          capacityWh: 2048,
          continuousPower: 2000,
          hasRcd: true,
        }),
        fixtureNode('bus1', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose 1', watts: 800 }),
        fixtureNode('load2', 'consumer230v', { label: 'Steckdose 2', watts: 600 }),
        fixtureNode('load3', 'consumer230v', { label: 'Steckdose 3', watts: 400 }),
      ],
      edges: [
        fixtureEdge('e-shore-bus', 'shore1', 'plus', 'bus1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
        }),
        fixtureEdge('e-bus-load1', 'bus1', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 3,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        }),
        fixtureEdge('e-inv-load2', 'inv1', 'plus', 'load2', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1.5,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        }),
        fixtureEdge('e-ps-load3', 'ps1', 'ac_out', 'load3', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        }),
      ],
    };

    const graph = buildConductionGraph(plan.nodes, plan.edges);
    const portGraph = buildPortGraph(graph);

    const shoreBranchChain = upstreamChain(graph, portGraph, cableOf(graph, 'e-bus-load1'));
    expect(shoreBranchChain.devices).toEqual([]);
    expect(shoreBranchChain.sourceNodeIds).toEqual(['shore1']);
    expect(shoreBranchChain.reachedSupplies).toEqual([{ nodeId: 'shore1', distanceFromStartM: 2 }]);

    const invChain = upstreamChain(graph, portGraph, cableOf(graph, 'e-inv-load2'));
    expect(invChain.devices).toEqual([]);
    expect(invChain.sourceNodeIds).toEqual([]);
    expect(invChain.reachedSupplies).toEqual([{ nodeId: 'inv1', distanceFromStartM: 0 }]);

    const psChain = upstreamChain(graph, portGraph, cableOf(graph, 'e-ps-load3'));
    expect(psChain.devices).toEqual([]);
    expect(psChain.sourceNodeIds).toEqual([]);
    expect(psChain.reachedSupplies).toEqual([{ nodeId: 'ps1', distanceFromStartM: 0 }]);

    // Fehlende Länge auf der Zuleitung setzt distanceFromStartM der Versorgung auf null.
    const unknownLengthPlan: FixturePlan = {
      nodes: plan.nodes,
      edges: plan.edges.map((edge) =>
        edge.id === 'e-shore-bus' ? { ...edge, data: { edgeDomain: 'AC_230V', crossSection: 2.5 } } : edge
      ),
    };
    const unknownGraph = buildConductionGraph(unknownLengthPlan.nodes, unknownLengthPlan.edges);
    const unknownPortGraph = buildPortGraph(unknownGraph);
    const unknownChain = upstreamChain(unknownGraph, unknownPortGraph, cableOf(unknownGraph, 'e-bus-load1'));
    expect(unknownChain.reachedSupplies).toEqual([{ nodeId: 'shore1', distanceFromStartM: null }]);
    expect(unknownChain.lengthUnknown).toBe(true);
  });

  it('isoliert parallele Batteriezweige an mainSwitch und busbar vor Geschwister-Zweigsicherungen (richtungsunabhängig)', () => {
    const plan: FixturePlan = {
      nodes: [
        fixtureNode('b1', 'battery', {
          label: 'Batterie 1',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'haus',
          bankTopology: 'parallel',
        }),
        fixtureNode('b2', 'battery', {
          label: 'Batterie 2',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'haus',
          bankTopology: 'parallel',
        }),
        fixtureNode('ms', 'mainSwitch', { label: 'Hauptschalter', rating: 250 }),
        fixtureNode('bus', 'busbar', { label: 'Plus-Busbar', role: 'plus', rating: 300 }),
        fixtureNode('inv', 'inverter', { label: 'WR 1500W', watts: 1500 }),
      ],
      edges: [
        fixtureEdge('e-b1-ms', 'b1', 'plus', 'ms', 'plus', {
          crossSection: 70,
          length: 0.2,
          fuseSize: 100,
          fuseType: 'classT',
        }),
        fixtureEdge('e-b2-ms', 'b2', 'plus', 'ms', 'plus', {
          crossSection: 70,
          length: 0.2,
          fuseSize: 100,
          fuseType: 'classT',
        }),
        fixtureEdge('e-ms-bus', 'ms', 'plus', 'bus', 'plus', {
          crossSection: 120,
          length: 0.2,
          fuseSize: 160,
          fuseType: 'mrbf',
        }),
        fixtureEdge('e-bus-inv', 'bus', 'plus', 'inv', 'plus', {
          crossSection: 120,
          length: 1,
          fuseSize: 160,
          fuseType: 'anl',
        }),
      ],
    };

    for (const candidate of [plan, withReversedEdges(plan, ['e-b1-ms', 'e-b2-ms'])]) {
      const graph = buildConductionGraph(candidate.nodes, candidate.edges);
      const portGraph = buildPortGraph(graph);

      const chain1 = upstreamChain(graph, portGraph, cableOf(graph, 'e-b1-ms'));
      expect(chain1.devices).toEqual([]);
      expect(chain1.sourceNodeIds).toEqual(['b1']);
      expect(chain1.lengthToSourceM).toBe(0);

      const chain2 = upstreamChain(graph, portGraph, cableOf(graph, 'e-b2-ms'));
      expect(chain2.devices).toEqual([]);
      expect(chain2.sourceNodeIds).toEqual(['b2']);
      expect(chain2.lengthToSourceM).toBe(0);

      // Der Abgang Plus-Busbar -> WR sieht weiterhin die Hauptstrang-Sicherung als nächstes Organ.
      const invChain = upstreamChain(graph, portGraph, cableOf(graph, 'e-bus-inv'));
      expect(invChain.devices[0]?.hostId).toBe('e-ms-bus');
    }
  });
});

/**
 * Unbeschnittene Vollkomponenten-Referenzimplementierung von `upstreamChain`
 * (ohne Block-Cut-Index), um exakte Ausgabegleichheit der beschnittenen Suche
 * differentiell über alle Topologien zu belegen.
 */
function unprunedUpstreamChainReference(
  graph: ConductionGraph,
  portGraph: PortGraph,
  cable: CableModel
): UpstreamChain {
  type GoalKind = 'source' | 'converter-ac-output' | 'converter-dc-output';
  const goalKindOf = (component: CircuitComponent, port: PortRef): GoalKind | null => {
    if (component.behavior.kind === 'SOURCE') return 'source';
    if (
      cable.domain === 'AC_LV' &&
      component.behavior.kind === 'CONVERTER' &&
      component.behavior.outputDomain === 'AC_LV' &&
      port.handleId !== 'ac_in' &&
      (port.domain === 'AC_LV' || port.handleId === 'ac_out')
    ) {
      return 'converter-ac-output';
    }
    if (
      cable.domain === 'DC_ELV' &&
      component.behavior.kind === 'CONVERTER' &&
      component.behavior.dcOutputSource === true &&
      (port.handleId === 'dc_out_plus' || port.handleId === 'dc_out_minus')
    ) {
      return 'converter-dc-output';
    }
    return null;
  };
  const sortDevices = (devices: readonly UpstreamDevice[]): UpstreamDevice[] =>
    [...devices].sort((a, b) => {
      const byDistance =
        (a.distanceFromStartM ?? Number.POSITIVE_INFINITY) -
        (b.distanceFromStartM ?? Number.POSITIVE_INFINITY);
      if (byDistance !== 0) return byDistance;
      return `${a.hostId}:${a.label}`.localeCompare(`${b.hostId}:${b.label}`);
    });
  const sortDevicesByHost = (devices: readonly UpstreamDevice[]): UpstreamDevice[] =>
    [...devices].sort((a, b) =>
      `${a.placement.host}:${a.hostId}:${a.label}`.localeCompare(`${b.placement.host}:${b.hostId}:${b.label}`)
    );
  const nodeDevice = (
    component: CircuitComponent,
    distanceFromStartM: number | null
  ): UpstreamDevice | null => {
    if (component.behavior.kind !== 'PROTECTION') return null;
    return {
      placement: {
        device: component.behavior.device,
        host: 'node',
        hostId: component.nodeId,
        positionFromSourceM: null,
        assumedAtSource: false,
      },
      hostId: component.nodeId,
      distanceFromStartM,
      label: labelOfNode(graph, component.nodeId),
    };
  };

  const rawSeedKeys = [...new Set<PortKey>([cable.from.key, cable.to.key])]
    .filter((key) => {
      const port = portGraph.ports.get(key);
      return Boolean(port && graph.components.has(port.nodeId));
    })
    .sort();
  const directSourceSeedKeys = rawSeedKeys.filter((key) => {
    const port = portGraph.ports.get(key);
    return port ? graph.components.get(port.nodeId)?.behavior.kind === 'SOURCE' : false;
  });
  const seedKeys = directSourceSeedKeys.length > 0 ? directSourceSeedKeys : rawSeedKeys;

  interface ForwardEdge {
    from: PortKey;
    to: PortKey;
    kind: 'series' | 'cable';
    cableId: string | null;
  }

  const seedSet = new Set<PortKey>(seedKeys);
  const hops = new Map<PortKey, number>();
  const goalKindByPort = new Map<PortKey, GoalKind>();
  const incomingForward = new Map<PortKey, ForwardEdge[]>();
  const queue: PortKey[] = [];

  const addForwardEdge = (edge: ForwardEdge): void => {
    const list = incomingForward.get(edge.to);
    if (list) list.push(edge);
    else incomingForward.set(edge.to, [edge]);
  };

  for (const key of seedKeys) {
    hops.set(key, 0);
    queue.push(key);
  }

  for (const currentKey of queue) {
    const currentPort = portGraph.ports.get(currentKey);
    const currentComponent = currentPort ? graph.components.get(currentPort.nodeId) : undefined;
    if (!currentPort || !currentComponent) continue;

    const currentGoal = goalKindOf(currentComponent, currentPort);
    if (currentGoal !== null) {
      goalKindByPort.set(currentKey, currentGoal);
      continue;
    }

    const currentHop = hops.get(currentKey) ?? 0;
    const currentCanTakeSeries =
      seedSet.has(currentKey) ||
      (incomingForward.get(currentKey)?.some((edge) => edge.kind === 'cable') ?? false);
    for (const edge of portGraph.adjacency.get(currentKey) ?? []) {
      if (edge.kind === 'chassis') continue;
      if (edge.kind === 'series' && !currentCanTakeSeries) continue;
      if (edge.kind === 'cable') {
        if (!edge.cableId || edge.cableId === cable.edgeId || !graph.cableById.has(edge.cableId)) continue;
      }
      const nextPort = portGraph.ports.get(edge.to);
      const nextComponent = nextPort ? graph.components.get(nextPort.nodeId) : undefined;
      if (!nextPort || !nextComponent) continue;

      const nextGoal = goalKindOf(nextComponent, nextPort);
      const knownHop = hops.get(edge.to);
      if (knownHop === undefined) {
        hops.set(edge.to, currentHop + 1);
        queue.push(edge.to);
        addForwardEdge({ from: currentKey, to: edge.to, kind: edge.kind, cableId: edge.cableId });
      } else if (nextGoal !== null || currentHop < knownHop) {
        addForwardEdge({ from: currentKey, to: edge.to, kind: edge.kind, cableId: edge.cableId });
      }
    }
  }

  if (goalKindByPort.size === 0) {
    const fallbackByNode = new Map<string, UpstreamDevice>();
    for (const endpoint of [cable.from, cable.to]) {
      const component = graph.components.get(endpoint.nodeId);
      if (!component || component.behavior.kind === 'LOAD') continue;
      const entry = nodeDevice(component, 0);
      if (entry && !fallbackByNode.has(component.nodeId)) {
        fallbackByNode.set(component.nodeId, entry);
      }
    }
    const fallbackDevices = sortDevices([...fallbackByNode.values()]);
    return {
      devices: fallbackDevices,
      immediateUpstreamRcdDevices: sortDevicesByHost(
        fallbackDevices.filter((entry) => entry.placement.device.type === 'rcd')
      ),
      sourceNodeIds: [],
      reachedSupplies: [],
      unshieldedSupplyNodeIds: [],
      lengthToSourceM: 0,
      lengthUnknown: false,
      reachedPorts: [],
      upstreamEndpointKeys: [],
    };
  }

  const keptPorts = new Set<PortKey>();
  const backQueue: PortKey[] = [...goalKindByPort.keys()].sort();
  for (const goalKey of backQueue) keptPorts.add(goalKey);
  for (const targetKey of backQueue) {
    for (const edge of incomingForward.get(targetKey) ?? []) {
      if (!keptPorts.has(edge.from)) {
        keptPorts.add(edge.from);
        backQueue.push(edge.from);
      }
    }
  }

  const keptOutgoing = new Map<PortKey, ForwardEdge[]>();
  for (const targetKey of keptPorts) {
    for (const edge of incomingForward.get(targetKey) ?? []) {
      const list = keptOutgoing.get(edge.from);
      if (list) list.push(edge);
      else keptOutgoing.set(edge.from, [edge]);
    }
  }

  const topoOrder = [...keptPorts].sort((a, b) => {
    const aGoal = goalKindByPort.has(a) ? 1 : 0;
    const bGoal = goalKindByPort.has(b) ? 1 : 0;
    if (aGoal !== bGoal) return aGoal - bGoal;
    const hopDiff = (hops.get(a) ?? 0) - (hops.get(b) ?? 0);
    if (hopDiff !== 0) return hopDiff;
    return a.localeCompare(b);
  });

  const minDistM = new Map<PortKey, number>();
  const hasUnknown = new Map<PortKey, boolean>();
  for (const key of seedKeys) {
    if (!keptPorts.has(key)) continue;
    minDistM.set(key, 0);
    hasUnknown.set(key, false);
  }

  const protectionByNodeId = new Map<
    string,
    { component: CircuitComponent; distM: number; unknown: boolean }
  >();
  const cableProtectionByEdgeId = new Map<
    string,
    { traversed: CableModel; distM: number; unknown: boolean }
  >();

  for (const currentKey of topoOrder) {
    const currentDist = minDistM.get(currentKey);
    if (currentDist === undefined) continue;
    const currentUnknown = hasUnknown.get(currentKey) ?? false;
    const currentPort = portGraph.ports.get(currentKey);
    const currentComponent = currentPort ? graph.components.get(currentPort.nodeId) : undefined;
    if (currentComponent?.behavior.kind === 'PROTECTION') {
      const existing = protectionByNodeId.get(currentComponent.nodeId);
      if (!existing || (!currentUnknown && (existing.unknown || currentDist < existing.distM))) {
        protectionByNodeId.set(currentComponent.nodeId, {
          component: currentComponent,
          distM: currentDist,
          unknown: currentUnknown,
        });
      }
    }
    for (const edge of keptOutgoing.get(currentKey) ?? []) {
      let nextDist = currentDist;
      let nextUnknown = currentUnknown;
      if (edge.kind === 'cable' && edge.cableId) {
        const traversed = graph.cableById.get(edge.cableId);
        if (!traversed) continue;
        const step = traversed.lengthM === null ? 0 : traversed.lengthM;
        nextDist = currentDist + step;
        nextUnknown = currentUnknown || traversed.lengthM === null;
        if (traversed.protections.length > 0 && !cableProtectionByEdgeId.has(traversed.edgeId)) {
          cableProtectionByEdgeId.set(traversed.edgeId, {
            traversed,
            distM: nextDist,
            unknown: nextUnknown,
          });
        }
      }
      const prevDist = minDistM.get(edge.to);
      if (prevDist === undefined || nextDist < prevDist) {
        minDistM.set(edge.to, nextDist);
      }
      hasUnknown.set(edge.to, (hasUnknown.get(edge.to) ?? false) || nextUnknown);
    }
  }

  const devices: UpstreamDevice[] = [];
  for (const { component, distM, unknown } of protectionByNodeId.values()) {
    const entry = nodeDevice(component, unknown ? null : distM);
    if (entry) devices.push(entry);
  }
  for (const { traversed, distM, unknown } of cableProtectionByEdgeId.values()) {
    const label = `${labelOfNode(graph, traversed.from.nodeId)} → ${labelOfNode(graph, traversed.to.nodeId)}`;
    for (const placement of traversed.protections) {
      devices.push({
        placement,
        hostId: traversed.edgeId,
        distanceFromStartM: unknown ? null : distM,
        label,
      });
    }
  }

  const sourceNodeIds = new Set<string>();
  const reachedPorts: PortKey[] = [];
  const supplyDistByNodeId = new Map<string, number>();
  const supplyUnknownByNodeId = new Map<string, boolean>();
  let lengthUnknown = false;

  for (const [goalKey, kind] of goalKindByPort.entries()) {
    const dist = minDistM.get(goalKey);
    const port = portGraph.ports.get(goalKey);
    if (dist === undefined || !port) continue;
    const goalUnknown = hasUnknown.get(goalKey) === true;
    if (goalUnknown) lengthUnknown = true;
    if (kind === 'source') {
      sourceNodeIds.add(port.nodeId);
      reachedPorts.push(goalKey);
    }
    const prevSupplyDist = supplyDistByNodeId.get(port.nodeId);
    if (prevSupplyDist === undefined || dist < prevSupplyDist) {
      supplyDistByNodeId.set(port.nodeId, dist);
    }
    supplyUnknownByNodeId.set(port.nodeId, (supplyUnknownByNodeId.get(port.nodeId) ?? false) || goalUnknown);
  }

  const reachedSupplies: ReachedSupply[] = [...supplyDistByNodeId.entries()]
    .map(([nodeId, dist]) => ({
      nodeId,
      distanceFromStartM: supplyUnknownByNodeId.get(nodeId) ? null : dist,
    }))
    .sort((a, b) => {
      const byDistance =
        (a.distanceFromStartM ?? Number.POSITIVE_INFINITY) -
        (b.distanceFromStartM ?? Number.POSITIVE_INFINITY);
      if (byDistance !== 0) return byDistance;
      return a.nodeId.localeCompare(b.nodeId);
    });

  let lengthToSourceM: number | null = 0;
  if (lengthUnknown) {
    lengthToSourceM = null;
  } else {
    for (const dist of supplyDistByNodeId.values()) {
      lengthToSourceM = Math.max(lengthToSourceM, dist);
    }
  }

  const upstreamEndpointKeys = seedKeys.filter((key) => keptPorts.has(key));

  const immediateRcdNodeIds = new Set<string>();
  const immediateRcdCableIds = new Set<string>();
  const unshieldedSupplyNodeIds = new Set<string>();
  const frontierVisited = new Set<PortKey>(upstreamEndpointKeys);
  const frontierQueue: PortKey[] = [...upstreamEndpointKeys];

  for (const currentKey of frontierQueue) {
    const currentPort = portGraph.ports.get(currentKey);
    const currentComponent = currentPort ? graph.components.get(currentPort.nodeId) : undefined;
    if (!currentPort || !currentComponent) continue;

    if (currentComponent.behavior.kind === 'PROTECTION' && currentComponent.behavior.device.type === 'rcd') {
      immediateRcdNodeIds.add(currentComponent.nodeId);
      continue;
    }

    if (goalKindByPort.has(currentKey)) {
      unshieldedSupplyNodeIds.add(currentPort.nodeId);
      continue;
    }

    for (const edge of keptOutgoing.get(currentKey) ?? []) {
      if (edge.kind === 'cable' && edge.cableId) {
        const traversed = graph.cableById.get(edge.cableId);
        if (!traversed) continue;
        if (traversed.protections.some((placement) => placement.device.type === 'rcd')) {
          immediateRcdCableIds.add(traversed.edgeId);
          continue;
        }
      }

      if (!frontierVisited.has(edge.to)) {
        frontierVisited.add(edge.to);
        frontierQueue.push(edge.to);
      }
    }
  }

  const immediateUpstreamRcdDevices = sortDevicesByHost(
    devices.filter(
      (entry) =>
        entry.placement.device.type === 'rcd' &&
        ((entry.placement.host === 'node' && immediateRcdNodeIds.has(entry.hostId)) ||
          (entry.placement.host === 'edge-data' && immediateRcdCableIds.has(entry.hostId)))
    )
  );

  return {
    devices: sortDevices(devices),
    immediateUpstreamRcdDevices,
    sourceNodeIds: [...sourceNodeIds].sort(),
    reachedSupplies,
    unshieldedSupplyNodeIds: [...unshieldedSupplyNodeIds].sort(),
    lengthToSourceM,
    lengthUnknown,
    reachedPorts: [...reachedPorts].sort(),
    upstreamEndpointKeys,
  };
}

describe('lib/verify/pathSearch — Versorgungskern-Index (Äquivalenz & Skalierung)', () => {
  it('liefert exakt identische UpstreamChain-Ergebnisse wie die unbeschnittene Vollkomponenten-Suche über komplexe Topologien', () => {
    const multiBranchBusbar: FixturePlan = {
      nodes: [
        houseBattery('bat1', 200, 10),
        fixtureNode('sw1', 'mainSwitch', { label: 'Hauptschalter', rating: 250 }),
        fixtureNode('busPos', 'busbar', { label: 'Plus-Schiene', role: 'positive', rating: 300 }),
        fixtureNode('busNeg', 'busbar', { label: 'Minus-Schiene', role: 'negative', rating: 300 }),
        fixtureNode('fuseA', 'fuse', { label: 'Sicherung A', rating: 30, fuseType: 'ato' }),
        fixtureNode('fuseB', 'fuse', { label: 'Sicherung B', rating: 15, fuseType: 'ato' }),
        fixtureNode('loadA', 'consumer', { label: 'Last A', watts: 120, hours: 2 }),
        fixtureNode('loadB', 'consumer', { label: 'Last B', watts: 60, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-bat-sw', 'bat1', 'plus', 'sw1', 'plus', {
          crossSection: 25,
          length: 0.5,
          fuseSize: 100,
          fuseType: 'mega',
        }),
        fixtureEdge('e-sw-bus', 'sw1', 'plus', 'busPos', 'plus', { crossSection: 25, length: 0.5 }),
        fixtureEdge('e-bus-fa', 'busPos', 'plus', 'fuseA', 'plus', {
          crossSection: 6,
          length: 1,
          fuseSize: 30,
        }),
        fixtureEdge('e-fa-la', 'fuseA', 'plus', 'loadA', 'plus', { crossSection: 4, length: 2 }),
        fixtureEdge('e-bus-fb', 'busPos', 'plus', 'fuseB', 'plus', {
          crossSection: 4,
          length: 1,
          fuseSize: 15,
        }),
        fixtureEdge('e-fb-lb', 'fuseB', 'plus', 'loadB', 'plus', { crossSection: 2.5, length: 2.5 }),
        fixtureEdge('e-la-neg', 'loadA', 'minus', 'busNeg', 'minus', { crossSection: 4, length: 2 }),
        fixtureEdge('e-lb-neg', 'loadB', 'minus', 'busNeg', 'minus', { crossSection: 2.5, length: 2.5 }),
        fixtureEdge('e-neg-bat', 'busNeg', 'minus', 'bat1', 'minus', { crossSection: 25, length: 1 }),
      ],
    };

    const fusedBusbarClique: FixturePlan = {
      nodes: [
        fixtureNode('ps1', 'powerstation', {
          label: 'Powerstation',
          capacityWh: 1280,
          maxDcOutAmps: 30,
          continuousPower: 2000,
        }),
        fixtureNode('lynx1', 'fusedBusbar', {
          label: 'Lynx Distributor',
          rating: 1000,
          slot1Rating: 20,
          slot2Rating: 15,
          slot4Rating: 30,
        }),
        fixtureNode('fuse1', 'fuse', { label: 'Sicherung 1', rating: 20, fuseType: 'ato' }),
        fixtureNode('fuse2', 'fuse', { label: 'Sicherung 2', rating: 15, fuseType: 'ato' }),
        fixtureNode('load1', 'consumer', { label: 'Kühlbox', watts: 60, hours: 4 }),
        fixtureNode('load2', 'consumer', { label: 'Licht', watts: 24, hours: 4 }),
      ],
      edges: [
        fixtureEdge('e-ps-lynx', 'ps1', 'dc_out_plus', 'lynx1', 'plus', {
          crossSection: 10,
          length: 1,
          fuseSize: 50,
        }),
        fixtureEdge('e-lynx-f1', 'lynx1', 'slot-1-plus', 'fuse1', 'plus', {
          crossSection: 6,
          length: 1,
          fuseSize: 20,
        }),
        fixtureEdge('e-f1-l1', 'fuse1', 'plus', 'load1', 'plus', {
          crossSection: 2.5,
          length: 2,
          fuseSize: 10,
        }),
        fixtureEdge('e-lynx-f2', 'lynx1', 'slot-2-plus', 'fuse2', 'plus', {
          crossSection: 4,
          length: 1.5,
          fuseSize: 15,
        }),
        fixtureEdge('e-f2-l2', 'fuse2', 'plus', 'load2', 'plus', { crossSection: 2.5, length: 2 }),
        fixtureEdge('e-ret-1', 'load1', 'minus', 'ps1', 'dc_out_minus', { crossSection: 10, length: 3 }),
      ],
    };

    const nvsInterlocked: FixturePlan = {
      nodes: [
        fixtureNode('shore1', 'shorePower', { label: 'Landstrom', hasRcd: true, rating: 16 }),
        fixtureNode('inv1', 'inverter', { label: 'WR', continuousPower: 2000, neutralEarthBond: 'always' }),
        fixtureNode('ats1', 'transferSwitch', { label: 'NVS', interlocked: true }),
        fixtureNode('acbus', 'busbar', { label: 'AC-Verteiler' }),
        fixtureNode('load1', 'consumer230v', { label: 'Steckdose 1', watts: 800 }),
        fixtureNode('load2', 'consumer230v', { label: 'Steckdose 2', watts: 600 }),
      ],
      edges: [
        fixtureEdge('e-shore-ats', 'shore1', 'plus', 'ats1', 'ac_shore_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-inv-ats', 'inv1', 'plus', 'ats1', 'ac_inv_in', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1.5,
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-ats-bus', 'ats1', 'ac_out', 'acbus', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 1,
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-bus-l1', 'acbus', 'plus', 'load1', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 2,
          fuseSize: 10,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6, poles: 2 },
        }),
        fixtureEdge('e-bus-l2', 'acbus', 'plus', 'load2', 'plus', {
          edgeDomain: 'AC_230V',
          crossSection: 2.5,
          length: 3,
        }),
      ],
    };

    const disconnectedIslandsAndSupplied: FixturePlan = {
      nodes: [
        houseBattery('bat1', 100, 12),
        fixtureNode('fuseSup', 'fuse', { label: 'Versorgte Sicherung', rating: 20, fuseType: 'ato' }),
        fixtureNode('loadSup', 'consumer', { label: 'Versorgte Last', watts: 60, hours: 2 }),
        // Isolierte Komponente 1 (ohne Quelle)
        fixtureNode('fuseIso1', 'fuse', { label: 'Insel-Sicherung 1', rating: 15, fuseType: 'ato' }),
        fixtureNode('loadIso1', 'consumer', { label: 'Insel-Last 1', watts: 40, hours: 1 }),
        // Isolierte Komponente 2 mit mehreren Blöcken (ohne Quelle)
        fixtureNode('fuseIso2', 'fuse', { label: 'Insel-Sicherung 2', rating: 25, fuseType: 'ato' }),
        fixtureNode('busIso', 'busbar', { label: 'Insel-Schiene' }),
        fixtureNode('loadIso2a', 'consumer', { label: 'Insel-Last 2a', watts: 30, hours: 1 }),
        fixtureNode('loadIso2b', 'consumer', { label: 'Insel-Last 2b', watts: 30, hours: 1 }),
      ],
      edges: [
        fixtureEdge('e-bat-fsup', 'bat1', 'plus', 'fuseSup', 'plus', { crossSection: 10, length: 1 }),
        fixtureEdge('e-fsup-lsup', 'fuseSup', 'plus', 'loadSup', 'plus', { crossSection: 4, length: 2 }),
        fixtureEdge('e-iso1', 'fuseIso1', 'plus', 'loadIso1', 'plus', { crossSection: 4, length: 1.5 }),
        fixtureEdge('e-iso2-a', 'fuseIso2', 'plus', 'busIso', 'plus', { crossSection: 6, length: 1 }),
        fixtureEdge('e-iso2-b', 'busIso', 'plus', 'loadIso2a', 'plus', { crossSection: 2.5, length: 2 }),
        fixtureEdge('e-iso2-c', 'busIso', 'plus', 'loadIso2b', 'plus', { crossSection: 2.5, length: 2 }),
      ],
    };

    const pureZeroGoalIsland: FixturePlan = {
      nodes: [
        fixtureNode('fuseOnly', 'fuse', { label: 'Insel-Sicherung', rating: 20, fuseType: 'ato' }),
        fixtureNode('loadOnly', 'consumer', { label: 'Insel-Last', watts: 50, hours: 1 }),
      ],
      edges: [fixtureEdge('e-only', 'fuseOnly', 'plus', 'loadOnly', 'plus', { crossSection: 4, length: 2 })],
    };

    const cases: Array<{ name: string; plan: FixturePlan }> = [
      { name: 'multiBranchBusbar', plan: multiBranchBusbar },
      {
        name: 'multiBranchBusbar (reversed)',
        plan: withReversedEdges(multiBranchBusbar, ['e-bat-sw', 'e-bus-fa', 'e-fb-lb']),
      },
      { name: 'fusedBusbarClique', plan: fusedBusbarClique },
      {
        name: 'fusedBusbarClique (reversed)',
        plan: withReversedEdges(fusedBusbarClique, ['e-ps-lynx', 'e-lynx-f1', 'e-f2-l2']),
      },
      { name: 'parallelFeedPlan', plan: parallelFeedPlan() },
      {
        name: 'parallelFeedPlan (reversed)',
        plan: withReversedEdges(parallelFeedPlan(), ['e-bat-fuse-b', 'e-fuse-load']),
      },
      { name: 'nvsInterlocked', plan: nvsInterlocked },
      {
        name: 'nvsInterlocked (reversed)',
        plan: withReversedEdges(nvsInterlocked, ['e-shore-ats', 'e-ats-bus', 'e-bus-l1']),
      },
      { name: 'islandPlan', plan: islandPlan() },
      { name: 'disconnectedIslandsAndSupplied', plan: disconnectedIslandsAndSupplied },
      { name: 'pureZeroGoalIsland', plan: pureZeroGoalIsland },
    ];

    for (const { name, plan } of cases) {
      const graph = buildConductionGraph(plan.nodes, plan.edges);
      const portGraph = buildPortGraph(graph);
      for (const cable of graph.cables) {
        const actual = upstreamChain(graph, portGraph, cable);
        const expected = unprunedUpstreamChainReference(graph, portGraph, cable);
        expect(actual, `${name} / ${cable.edgeId}`).toEqual(expected);
      }
    }
  });

  it('besucht auf einem breiten Mehr-Abzweig-Plan pro Endleitung nur begrenzt viele Ports statt aller Geschwisterabzweige', () => {
    const branchCount = 20;
    const nodes = [
      houseBattery('bat1', 200, 10),
      fixtureNode('bus1', 'busbar', { label: 'Plus-Schiene', role: 'positive', rating: 300 }),
    ];
    const edges = [
      fixtureEdge('e-feed', 'bat1', 'plus', 'bus1', 'plus', {
        crossSection: 25,
        length: 1,
        fuseSize: 100,
        fuseType: 'mega',
      }),
    ];

    for (let i = 1; i <= branchCount; i += 1) {
      const fuseId = `fuse-${i}`;
      const loadId = `load-${i}`;
      nodes.push(
        fixtureNode(fuseId, 'fuse', { label: `Sicherung ${i}`, rating: 15, fuseType: 'ato' }),
        fixtureNode(loadId, 'consumer', { label: `Last ${i}`, watts: 48, hours: 2 })
      );
      edges.push(
        fixtureEdge(`e-bus-f-${i}`, 'bus1', 'plus', fuseId, 'plus', {
          crossSection: 4,
          length: 1,
          fuseSize: 15,
          fuseType: 'ato',
        }),
        fixtureEdge(`e-f-l-${i}`, fuseId, 'plus', loadId, 'plus', {
          crossSection: 2.5,
          length: 2,
        })
      );
    }

    const graph = buildConductionGraph(nodes, edges);
    const portGraph = buildPortGraph(graph);

    // Erster Aufruf wärmt den gemeinsamen Domänen-Index einmalig auf.
    const warmupChain = upstreamChain(graph, portGraph, cableOf(graph, 'e-f-l-2'));
    expect(warmupChain.sourceNodeIds).toEqual(['bat1']);

    // Nachgelagerte Suche für eine andere Endleitung darf die 19 Geschwisterabzweige nicht betreten.
    const adjacencyGetSpy = vi.spyOn(portGraph.adjacency, 'get');
    const leafChain = upstreamChain(graph, portGraph, cableOf(graph, 'e-f-l-1'));

    expect(leafChain.sourceNodeIds).toEqual(['bat1']);
    expect(leafChain.devices.map((entry) => entry.hostId)).toEqual(['fuse-1', 'e-bus-f-1', 'e-feed']);
    // Nur die Ports auf dem eigenen Pfad (load-1, fuse-1, bus1) — unabhängig von den 19 Geschwisterzweigen.
    expect(adjacencyGetSpy.mock.calls.length).toBeLessThanOrEqual(6);

    adjacencyGetSpy.mockRestore();
  });
});
