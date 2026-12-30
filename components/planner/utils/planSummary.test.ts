import type { Edge, Node } from '@xyflow/react';
import { describe, expect, it } from 'vitest';

import { ELECTRIC_NODE_TYPES, WATER_NODE_TYPES } from '../../../lib/domain/connectionPolicy';
import { SOLAR_NODE_TYPES } from '../../../lib/domain/handleDomains';
import {
  PINTEREST_ELECTRIC_SUMMARY_NODE_TYPES,
  PINTEREST_WATER_SUMMARY_NODE_TYPES,
  collectProtectionSummary,
  countWaterBoilers,
  countWaterPumps,
  isSolarNode,
  summarizeDcdcChargers,
  summarizeSolarNodes,
} from './planSummary';

describe('planSummary — Registry-Parität gegen lib/domain/connectionPolicy.ts', () => {
  it('jeder Elektrik-Zusammenfassungs-Typ existiert in ELECTRIC_NODE_TYPES', () => {
    const unknown = PINTEREST_ELECTRIC_SUMMARY_NODE_TYPES.filter(
      (type) => !ELECTRIC_NODE_TYPES.includes(type)
    );
    expect(
      unknown,
      `Unbekannte Elektrik-Typen in PINTEREST_ELECTRIC_SUMMARY_NODE_TYPES: ${unknown.join(', ')}`
    ).toEqual([]);
  });

  it('jeder Wasser-Zusammenfassungs-Typ existiert in WATER_NODE_TYPES', () => {
    const unknown = PINTEREST_WATER_SUMMARY_NODE_TYPES.filter((type) => !WATER_NODE_TYPES.includes(type));
    expect(
      unknown,
      `Unbekannte Wasser-Typen in PINTEREST_WATER_SUMMARY_NODE_TYPES: ${unknown.join(', ')}`
    ).toEqual([]);
  });

  it('deckt alle kanonischen SOLAR_NODE_TYPES ab', () => {
    for (const solarType of SOLAR_NODE_TYPES) {
      expect(PINTEREST_ELECTRIC_SUMMARY_NODE_TYPES).toContain(solarType);
      expect(isSolarNode({ type: solarType })).toBe(true);
    }
  });
});

describe('planSummary — Solar-, Ladebooster- und Wasser-Aggregation', () => {
  it('summiert solar und roofSolar inklusive Vmp×A-Fallback', () => {
    const nodes: Node[] = [
      { id: 's1', type: 'solar', position: { x: 0, y: 0 }, data: { watts: 200 } },
      { id: 's2', type: 'roofSolar', position: { x: 100, y: 0 }, data: { watts: 350 } },
      { id: 's3', type: 'solar', position: { x: 200, y: 0 }, data: { vmp: 20, amps: 5 } },
      { id: 'b1', type: 'battery', position: { x: 300, y: 0 }, data: { capacity: 200 } },
    ];

    expect(summarizeSolarNodes(nodes)).toEqual({ count: 3, totalWatts: 650 });
  });

  it('aggregiert kanonische dcdcCharger-Knoten und ignoriert veraltete Typnamen', () => {
    const nodes: Node[] = [
      { id: 'dc1', type: 'dcdcCharger', position: { x: 0, y: 0 }, data: { amps: 30 } },
      { id: 'dc2', type: 'dcdcCharger', position: { x: 100, y: 0 }, data: { amps: 50 } },
      { id: 'legacy', type: 'dcdc', position: { x: 200, y: 0 }, data: { amps: 99 } },
    ];

    expect(summarizeDcdcChargers(nodes)).toEqual({ count: 2, totalAmps: 80 });
  });

  it('zählt kanonische pump- und boiler-Knoten und ignoriert veraltete Typnamen', () => {
    const nodes: Node[] = [
      { id: 'p1', type: 'pump', position: { x: 0, y: 0 }, data: {} },
      { id: 'b1', type: 'boiler', position: { x: 100, y: 0 }, data: {} },
      { id: 'legacy-p', type: 'waterPump', position: { x: 200, y: 0 }, data: {} },
      { id: 'legacy-b', type: 'waterBoiler', position: { x: 300, y: 0 }, data: {} },
    ];

    expect(countWaterPumps(nodes)).toBe(1);
    expect(countWaterBoilers(nodes)).toBe(1);
  });
});

describe('planSummary — Schutzorgane ohne Doppelzählung', () => {
  it('zählt belegte fusedBusbar-Slots einmalig und vermeidet Doppelzählung auf verdrahteten Slot-Kanten', () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { capacity: 200 } },
      {
        id: 'lynx',
        type: 'fusedBusbar',
        position: { x: 200, y: 0 },
        data: {
          slot1Rating: 100,
          slot1FuseType: 'mega',
          slot2Rating: 60,
          slot2FuseType: 'midi',
          slot3Rating: 30,
        },
      },
      { id: 'inv', type: 'inverter', position: { x: 400, y: 0 }, data: { continuousPower: 1200 } },
      { id: 'c1', type: 'consumer', position: { x: 400, y: 150 }, data: { watts: 120 } },
    ];
    const edges: Edge[] = [
      // Slot 1 belegt mit Plus- und Minus-Kante sowie gesetztem fuseSize → zählt exakt 1×
      {
        id: 'e-slot1-p',
        source: 'lynx',
        target: 'inv',
        sourceHandle: 'slot-1-plus',
        targetHandle: 'plus',
        data: { fuseSize: 100 },
      },
      {
        id: 'e-slot1-m',
        source: 'lynx',
        target: 'inv',
        sourceHandle: 'slot-1-minus',
        targetHandle: 'minus',
        data: { fuseSize: 100 },
      },
      // Slot 2 belegt → zählt 1×; Slot 3 unbelegt → zählt 0×
      {
        id: 'e-slot2-p',
        source: 'lynx',
        target: 'c1',
        sourceHandle: 'slot-2-plus',
        targetHandle: 'plus',
        data: {},
      },
    ];

    const summary = collectProtectionSummary(nodes, edges);
    expect(summary.busbarSlotFuses).toHaveLength(2);
    expect(summary.fusedDcEdges).toHaveLength(0);
    expect(summary.totalCount).toBe(2);
  });

  it('zählt Inline-Sicherungen, DC-Kanten-Sicherungen und AC-Schutzorgane ohne Doppelzählung', () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { capacity: 200 } },
      { id: 'fuse-1', type: 'fuse', position: { x: 150, y: 0 }, data: { rating: 60 } },
      { id: 'inv', type: 'inverter', position: { x: 300, y: 0 }, data: { continuousPower: 1200 } },
      { id: 'c1', type: 'consumer', position: { x: 300, y: 120 }, data: { watts: 120 } },
      { id: 'c230', type: 'consumer230v', position: { x: 450, y: 0 }, data: { watts: 500 } },
    ];
    const edges: Edge[] = [
      // Eingehende Kante auf Inline-Sicherung darf nicht doppelt gezählt werden
      { id: 'e-inline-in', source: 'bat', target: 'fuse-1', data: { fuseSize: 60 } },
      // Kante von Inline-Sicherung weg darf nicht doppelt gezählt werden
      { id: 'e-inline-out', source: 'fuse-1', target: 'inv', data: { fuseSize: 60 } },
      // Separate DC-Kante mit Sicherung auf Nicht-Sicherungs-Knoten zählt 1×
      { id: 'e-dc-branch', source: 'bat', target: 'c1', data: { fuseSize: 100 } },
      // AC-Kante mit acProtection + fuseSize zählt genau 1× als AC-Schutzorgan
      {
        id: 'e-ac',
        source: 'inv',
        target: 'c230',
        data: {
          edgeDomain: 'AC_230V',
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        },
      },
    ];

    const summary = collectProtectionSummary(nodes, edges);
    expect(summary.inlineFuses).toHaveLength(1);
    expect(summary.fusedDcEdges).toEqual([
      { edgeId: 'e-dc-branch', source: 'bat', target: 'c1', ratingA: 100, fuseType: undefined },
    ]);
    expect(summary.acProtectionEdges).toEqual([{ edgeId: 'e-ac', kind: 'rcbo', ratingA: 16 }]);
    expect(summary.totalCount).toBe(3);
  });

  it('zählt eingehende Zuleitungssicherung zu einem Sicherungsverteiler weiterhin mit', () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { capacity: 200 } },
      {
        id: 'dist-1',
        type: 'fuse',
        position: { x: 200, y: 0 },
        data: { label: 'Sicherungskasten', rating: 60 },
      },
      { id: 'c1', type: 'consumer', position: { x: 400, y: 0 }, data: { watts: 60 } },
      { id: 'c2', type: 'consumer', position: { x: 400, y: 120 }, data: { watts: 60 } },
    ];
    const edges: Edge[] = [
      { id: 'e-feeder', source: 'bat', target: 'dist-1', data: { fuseSize: 60 } },
      { id: 'e-branch-1', source: 'dist-1', target: 'c1', data: { fuseSize: 10 } },
      { id: 'e-branch-2', source: 'dist-1', target: 'c2', data: { fuseSize: 15 } },
    ];

    const summary = collectProtectionSummary(nodes, edges);
    expect(summary.inlineFuseNodeIds.has('dist-1')).toBe(false);
    expect(summary.inlineFuses).toHaveLength(0);
    expect(summary.fusedDcEdges.map((edge) => edge.edgeId)).toEqual(['e-feeder', 'e-branch-1', 'e-branch-2']);
    expect(summary.totalCount).toBe(3);
  });

  it('erfindet bei AC-Kanten ohne gültigen Nennstrom (fuseSize) keinen 16-A-Schalter', () => {
    const nodes: Node[] = [
      { id: 'inv', type: 'inverter', position: { x: 0, y: 0 }, data: { continuousPower: 1200 } },
      { id: 'c230', type: 'consumer230v', position: { x: 300, y: 0 }, data: { watts: 500 } },
    ];
    const edges: Edge[] = [
      {
        id: 'e-ac-missing',
        source: 'inv',
        target: 'c230',
        data: { edgeDomain: 'AC_230V', acProtection: { kind: 'rcbo' } },
      },
      {
        id: 'e-ac-zero',
        source: 'inv',
        target: 'c230',
        data: { edgeDomain: 'AC_230V', fuseSize: 0, acProtection: { kind: 'mcb' } },
      },
      {
        id: 'e-ac-neg',
        source: 'inv',
        target: 'c230',
        data: { edgeDomain: 'AC_230V', fuseSize: -16, acProtection: { kind: 'rcbo' } },
      },
      {
        id: 'e-ac-nan',
        source: 'inv',
        target: 'c230',
        data: { edgeDomain: 'AC_230V', fuseSize: Number.NaN, acProtection: { kind: 'mcb' } },
      },
      {
        id: 'e-ac-rated',
        source: 'inv',
        target: 'c230',
        data: { edgeDomain: 'AC_230V', fuseSize: 10, acProtection: { kind: 'mcb' } },
      },
    ];

    const summary = collectProtectionSummary(nodes, edges);
    expect(summary.acProtectionEdges).toEqual([{ edgeId: 'e-ac-rated', kind: 'mcb', ratingA: 10 }]);
    expect(summary.totalCount).toBe(1);
  });
});
