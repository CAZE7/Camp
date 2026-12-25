import { describe, it, expect, beforeEach } from 'vitest';
import type { Node } from '@xyflow/react';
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
});
