import { describe, it, expect, beforeEach } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import { TEMPLATE_KASTENWAGEN } from '../templates';
import {
  buildCircuitTableCsv,
  deriveCircuitTable,
  getCircuitTableComputeCount,
  getMemoizedCircuitTable,
  resetCircuitTableCache,
} from './circuitTable';

describe('circuitTable', () => {
  beforeEach(() => {
    resetCircuitTableCache();
  });

  it('derives one row per consumer circuit with fuse, cable, daily Ah, status, and totals', () => {
    const table = deriveCircuitTable(TEMPLATE_KASTENWAGEN.nodes, TEMPLATE_KASTENWAGEN.edges, {
      season: 'summer',
      plannerErrors: [],
    });

    expect(table.rows).toHaveLength(4);
    const fridge = table.rows.find((row) => row.consumerNodeId === 'cons-fridge');
    expect(fridge).toBeDefined();
    expect(fridge?.consumerLabel).toBe('Kompressorkühlschrank');
    expect(fridge?.fuseSizeA).toBe(10);
    expect(fridge?.crossSectionMm2).toBe(4);
    expect(fridge?.lengthM).toBe(3);
    expect(fridge?.conductorCount).toBe(2);
    // 60 W * 8 h / 12.8 V = 37.5 Ah/Tag
    expect(fridge?.dailyAh).toBeCloseTo(37.5, 1);
    expect(fridge?.status).toBe('ok');

    const acSocket = table.rows.find((row) => row.consumerNodeId === 'cons-230v');
    expect(acSocket?.domain).toBe('AC_230V');
    expect(acSocket?.conductorCount).toBe(3);
    expect(acSocket?.fuseLabel).toContain('FI/LS');

    expect(table.totals.circuitCount).toBe(4);
    expect(table.totals.totalLengthM).toBe(14);
    expect(table.totals.totalDailyAh).toBeGreaterThan(70);
  });

  it('memoizes on electricalRevision so dragging nodes does not trigger recomputation', () => {
    const errors: never[] = [];
    const first = getMemoizedCircuitTable(
      TEMPLATE_KASTENWAGEN.nodes,
      TEMPLATE_KASTENWAGEN.edges,
      10,
      'summer',
      errors
    );
    expect(getCircuitTableComputeCount()).toBe(1);

    const draggedNodes: Node[] = TEMPLATE_KASTENWAGEN.nodes.map((node) => ({
      ...node,
      position: { x: node.position.x + 50, y: node.position.y + 30 },
    }));
    const second = getMemoizedCircuitTable(draggedNodes, TEMPLATE_KASTENWAGEN.edges, 10, 'summer', errors);
    expect(second).toBe(first);
    expect(getCircuitTableComputeCount()).toBe(1);

    const third = getMemoizedCircuitTable(draggedNodes, TEMPLATE_KASTENWAGEN.edges, 11, 'summer', errors);
    expect(third).not.toBe(first);
    expect(getCircuitTableComputeCount()).toBe(2);
  });

  it('exports valid UTF-8 BOM CSV with all rows, totals footer, and formula injection protection', () => {
    const table = deriveCircuitTable(TEMPLATE_KASTENWAGEN.nodes, TEMPLATE_KASTENWAGEN.edges, {
      season: 'summer',
      plannerErrors: [],
    });
    const rowsWithFormula = table.rows.map((row, index) =>
      index === 0 ? { ...row, consumerLabel: '=SUM(A1:A2)' } : row
    );
    const csv = buildCircuitTableCsv(rowsWithFormula, table.totals);

    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.replace('\uFEFF', '').trim().split('\r\n');
    expect(lines).toHaveLength(table.rows.length + 2); // header + rows + totals
    expect(lines[0]).toContain('Verbraucher');
    expect(lines[0]).toContain('Tagesbedarf (Ah/Tag)');
    expect(lines[1]).toContain("'=SUM(A1:A2)");
    expect(lines[lines.length - 1]).toContain('Summe');
    expect(lines[lines.length - 1]).toContain('4 Stromkreise');
  });

  it('schreibt 24 V DC bzw. 48 V DC in den CSV-Export statt festem 12 V DC', () => {
    const table = deriveCircuitTable(TEMPLATE_KASTENWAGEN.nodes, TEMPLATE_KASTENWAGEN.edges, {
      season: 'summer',
      plannerErrors: [],
    });

    const csv24 = buildCircuitTableCsv(table.rows, table.totals, 25.6);
    expect(csv24).toContain(';24 V DC;');
    expect(csv24).not.toContain(';12 V DC;');

    const csv48 = buildCircuitTableCsv(table.rows, table.totals, 51.2);
    expect(csv48).toContain(';48 V DC;');
    expect(csv48).not.toContain(';12 V DC;');
  });

  it('berechnet dailyAh für 230-V-Verbraucher mit dem Wirkungsgrad des speisenden Wechselrichters (92 %)', () => {
    const nodes: Node[] = [
      {
        id: 'bat1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'inv1',
        type: 'inverter',
        position: { x: 200, y: 0 },
        data: { label: 'WR', continuousPower: 1500, watts: 1500, efficiency: 92 },
      },
      {
        id: 'c230',
        type: 'consumer230v',
        position: { x: 400, y: 0 },
        data: { label: 'Kaffeemaschine', watts: 920, hours: 1 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-ac',
        source: 'inv1',
        target: 'c230',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 2 },
      },
    ];

    const table = deriveCircuitTable(nodes, edges, { season: 'summer', plannerErrors: [] });
    expect(table.rows).toHaveLength(1);
    // 920 / 12.8 / 0.92 = 78.125 → 78.13 Ah
    expect(table.rows[0]?.dailyAh).toBeCloseTo(78.13, 2);
  });

  it('wählt die nächstgelegene Zweigsicherung nach Graph-Abstand statt alphabetischer ID und warnt bei ungesichertem AC_230V-Kreis', () => {
    const nodes: Node[] = [
      { id: 'bat-1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie', capacity: 200 } },
      {
        id: 'fuse-0-main',
        type: 'fuse',
        position: { x: 100, y: 0 },
        data: { label: 'Hauptsicherung', rating: 200, fuseType: 'classT' },
      },
      {
        id: 'bus-pos',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Plus-Schiene', role: 'positive' },
      },
      {
        id: 'fuse-branch-fridge',
        type: 'fuse',
        position: { x: 300, y: 0 },
        data: { label: 'Zweigsicherung Kühlschrank', rating: 15, fuseType: 'ato' },
      },
      {
        id: 'cons-fridge',
        type: 'consumer',
        position: { x: 400, y: 0 },
        data: { label: 'Kühlschrank', watts: 60, hours: 8 },
      },
      {
        id: 'inv-1',
        type: 'inverter',
        position: { x: 200, y: 200 },
        data: { label: 'Wechselrichter', continuousPower: 1200 },
      },
      {
        id: 'cons-ac-unfused',
        type: 'consumer230v',
        position: { x: 400, y: 200 },
        data: { label: 'Steckdose 230V', watts: 500, hours: 1 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'bat-1',
        target: 'fuse-0-main',
        data: { edgeDomain: 'DC_12V', crossSection: 50, length: 0.3 },
      },
      {
        id: 'e2',
        source: 'fuse-0-main',
        target: 'bus-pos',
        data: { edgeDomain: 'DC_12V', crossSection: 50, length: 0.5 },
      },
      {
        id: 'e3',
        source: 'bus-pos',
        target: 'fuse-branch-fridge',
        data: { edgeDomain: 'DC_12V', crossSection: 6, length: 1 },
      },
      {
        id: 'e4',
        source: 'fuse-branch-fridge',
        target: 'cons-fridge',
        data: { edgeDomain: 'DC_12V', crossSection: 4, length: 3 },
      },
      {
        id: 'e5',
        source: 'inv-1',
        target: 'cons-ac-unfused',
        data: { edgeDomain: 'AC_230V', crossSection: 2.5, length: 4 },
      },
    ];

    const table = deriveCircuitTable(nodes, edges, { season: 'summer', plannerErrors: [] });
    const fridge = table.rows.find((r) => r.consumerNodeId === 'cons-fridge');
    expect(fridge?.fuseNodeId).toBe('fuse-branch-fridge');
    expect(fridge?.fuseSizeA).toBe(15);
    expect(fridge?.status).toBe('ok');

    const ac = table.rows.find((r) => r.consumerNodeId === 'cons-ac-unfused');
    expect(ac?.domain).toBe('AC_230V');
    expect(ac?.fuseSizeA).toBeNull();
    expect(ac?.status).toBe('warning');
    expect(ac?.statusMessage).toBe('Keine Sicherung eingetragen');
  });
});
