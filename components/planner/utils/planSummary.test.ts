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
  isDistributorFuseNode,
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
      { id: 'c230', type: 'consumer230v', position: { x: 450, y: 0 }, data: { watts: 500 } },
    ];
    const edges: Edge[] = [
      // Kante von Inline-Sicherung weg darf nicht doppelt gezählt werden
      { id: 'e-inline-out', source: 'fuse-1', target: 'inv', data: { fuseSize: 60 } },
      // Separate DC-Kante mit Sicherung zählt 1×
      { id: 'e-dc-branch', source: 'bat', target: 'fuse-1', data: { fuseSize: 100 } },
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
    expect(summary.fusedDcEdges).toHaveLength(1);
    expect(summary.acProtectionEdges).toEqual([{ edgeId: 'e-ac', kind: 'rcbo', ratingA: 16 }]);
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

  it('klassifiziert blue-sea-st-blade-12 bei 0 Abgängen, 1 Abgang und umbenanntem Label als Sicherungsverteiler', () => {
    const fuseBlockZeroBranches: Node = {
      id: 'fb-0',
      type: 'fuse',
      position: { x: 0, y: 0 },
      data: {
        presetId: 'blue-sea-st-blade-12',
        label: 'Blue Sea ST Blade 12-fach',
        model: 'ST Blade Fuse Block 12 Circuits (5026)',
        rating: 100,
        fuseType: 'ato',
      },
    };
    const renamedFuseBlock: Node = {
      id: 'fb-renamed',
      type: 'fuse',
      position: { x: 100, y: 0 },
      data: {
        presetId: 'blue-sea-st-blade-12',
        label: '12V Verbraucherpanel',
        rating: 100,
        fuseType: 'ato',
      },
    };
    const consumer: Node = {
      id: 'c-1',
      type: 'consumer',
      position: { x: 250, y: 0 },
      data: { label: 'Kühlbox', watts: 60 },
    };

    expect(isDistributorFuseNode(fuseBlockZeroBranches, 0)).toBe(true);
    expect(isDistributorFuseNode(fuseBlockZeroBranches, 1)).toBe(true);
    expect(isDistributorFuseNode(renamedFuseBlock, 0)).toBe(true);

    // 0 Abgänge: kein Inline-Sicherungsknoten
    const zeroBranchSummary = collectProtectionSummary([fuseBlockZeroBranches], []);
    expect(zeroBranchSummary.inlineFuseNodeIds.has('fb-0')).toBe(false);
    expect(zeroBranchSummary.inlineFuses).toHaveLength(0);
    expect(zeroBranchSummary.totalCount).toBe(0);

    // 1 Abgang: bleibt Verteiler und behält die 15-A-Zweigsicherung auf der Ausgangskante
    const oneBranchEdges: Edge[] = [
      {
        id: 'e-branch-15a',
        source: 'fb-0',
        target: 'c-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', fuseSize: 15, fuseType: 'ato' },
      },
    ];
    const oneBranchSummary = collectProtectionSummary([fuseBlockZeroBranches, consumer], oneBranchEdges);
    expect(oneBranchSummary.inlineFuseNodeIds.has('fb-0')).toBe(false);
    expect(oneBranchSummary.inlineFuses).toHaveLength(0);
    expect(oneBranchSummary.fusedDcEdges).toEqual([
      {
        edgeId: 'e-branch-15a',
        source: 'fb-0',
        target: 'c-1',
        ratingA: 15,
        fuseType: 'ato',
      },
    ]);
    expect(oneBranchSummary.totalCount).toBe(1);

    // Umbenanntes Label ohne Verteiler-Schlüsselwörter bleibt über presetId ein Verteiler
    const renamedSummary = collectProtectionSummary([renamedFuseBlock], []);
    expect(renamedSummary.inlineFuseNodeIds.has('fb-renamed')).toBe(false);
    expect(renamedSummary.inlineFuses).toHaveLength(0);
  });

  it('erkennt Mehrfach-Sicherungsblöcke über Textmuster, behält aber blue-sea-mrbf-250a als Einzelsicherung', () => {
    expect(isDistributorFuseNode({ data: { label: 'ATO Sicherungsblock' } }, 0)).toBe(true);
    expect(isDistributorFuseNode({ data: { label: 'Flachsicherung 6-fach' } }, 1)).toBe(true);
    expect(isDistributorFuseNode({ data: { model: 'ST Blade Fuse Block 12 Circuits (5026)' } }, 0)).toBe(
      true
    );

    const mrbfNode: Node = {
      id: 'mrbf-1',
      type: 'fuse',
      position: { x: 0, y: 0 },
      data: {
        presetId: 'blue-sea-mrbf-250a',
        label: 'Blue Sea MRBF Polsicherung 250A',
        manufacturer: 'Blue Sea Systems',
        model: 'MRBF Terminal Fuse Block + 250A',
        rating: 250,
        fuseType: 'mrbf',
      },
    };
    const busbar: Node = {
      id: 'bus-1',
      type: 'busbar',
      position: { x: 200, y: 0 },
      data: { label: 'Sammelschiene' },
    };
    const edges: Edge[] = [
      {
        id: 'e-mrbf-out',
        source: 'mrbf-1',
        target: 'bus-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', fuseSize: 250, fuseType: 'mrbf' },
      },
    ];

    expect(isDistributorFuseNode(mrbfNode, 0)).toBe(false);
    expect(isDistributorFuseNode(mrbfNode, 1)).toBe(false);

    const summary = collectProtectionSummary([mrbfNode, busbar], edges);
    expect(summary.inlineFuseNodeIds.has('mrbf-1')).toBe(true);
    expect(summary.inlineFuses).toEqual([{ nodeId: 'mrbf-1', ratingA: 250, fuseType: 'mrbf' }]);
    expect(summary.fusedDcEdges).toHaveLength(0);
    expect(summary.totalCount).toBe(1);
  });
});
