import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import { serializePlannerProject } from '../../../store/projectFile';
import { decodeSharePlan } from '../../../store/sharePlan';
import { designatorMapFor } from '../../nodes/designators';
import { TEMPLATE_KASTENWAGEN } from '../templates';
import {
  buildCircuitTableCsv,
  deriveCircuitTable,
  getCircuitTableComputeCount,
  getMemoizedCircuitTable,
  resetCircuitTableCache,
} from './circuitTable';

vi.mock('../../nodes/designators', { spy: true });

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

  it('neutralizes leading =, +, -, @, tab, and CR characters in CSV cells', () => {
    const table = deriveCircuitTable(TEMPLATE_KASTENWAGEN.nodes, TEMPLATE_KASTENWAGEN.edges, {
      season: 'summer',
      plannerErrors: [],
    });
    const baseRow = table.rows[0]!;
    const formulaLabels = ['=1+1', '+1+1', '-1+1', '@SUM(1,2)', '\t=1+1', '\r=1+1'];
    const rows = formulaLabels.map((consumerLabel, idx) => ({
      ...baseRow,
      designator: `E${idx + 1}`,
      consumerLabel,
    }));

    const csv = buildCircuitTableCsv(rows, table.totals);
    expect(csv).toContain(";'\t=1+1;");
    expect(csv).toContain(';"\'\r=1+1";');
    expect(csv).toContain(";'=1+1;");
    expect(csv).toContain(";'+1+1;");
    expect(csv).toContain(";'-1+1;");
    expect(csv).toContain(';"\'@SUM(1,2)";');
  });

  it('neutralizes leading tab and CR consumer labels decoded from a #plan=r. share hash', async () => {
    const nodes: Node[] = TEMPLATE_KASTENWAGEN.nodes.map((node) => {
      if (node.id === 'cons-fridge') {
        return { ...node, data: { ...node.data, label: '\t=1+1' } };
      }
      if (node.id === 'cons-230v') {
        return { ...node, data: { ...node.data, label: '\r=1+1' } };
      }
      return node;
    });
    const projectJson = serializePlannerProject({
      viewMode: 'electric',
      season: 'summer',
      nodes,
      edges: TEMPLATE_KASTENWAGEN.edges,
      waterNodes: [],
      waterEdges: [],
    });
    const rawBase64Url = Buffer.from(projectJson, 'utf8').toString('base64url');
    const shareHash = `#plan=r.${rawBase64Url}`;

    const parsed = await decodeSharePlan(shareHash);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const table = deriveCircuitTable(parsed.plan.nodes, parsed.plan.edges as Edge<CableEdgeData>[], {
      season: 'summer',
      plannerErrors: [],
    });
    const csv = buildCircuitTableCsv(table.rows, table.totals);

    expect(csv).toContain(";'\t=1+1;");
    expect(csv).toContain(';"\'\r=1+1";');
    expect(csv).not.toContain(';\t=1+1;');
    expect(csv).not.toContain(';"\r=1+1";');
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

  it('deckt Winterfaktor, getrennte/ungesicherte Verbraucher, Sicherungsknoten, AC-Schutzvarianten, Fehlerstufen und CSV-Sonderfälle ab', () => {
    const nodes: Node[] = [
      {
        id: 'bat1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 25.6 },
      },
      {
        id: 'fuse1',
        type: 'fuse',
        position: { x: 100, y: 0 },
        data: { label: 'Hauptsicherung', rating: 40, fuseType: 'midi' },
      },
      {
        id: 'cons-heater',
        type: 'consumer',
        position: { x: 250, y: 0 },
        data: { label: 'Diesel-Standheizung', watts: 40, hours: 6 },
      },
      {
        id: 'cons-unfused',
        type: 'consumer',
        position: { x: 250, y: 80 },
        data: { label: 'LED-Licht', watts: 0, hours: 0 },
      },
      {
        id: 'cons-disconnected',
        type: 'consumer',
        position: { x: 250, y: 160 },
        data: { label: 'Lose Last', watts: 50, hours: 2 },
      },
      {
        id: 'shore1',
        type: 'shorePower',
        position: { x: 0, y: 240 },
        data: { label: 'Landstrom', systemForm: 'TN-S' },
      },
      {
        id: 'cons-ac-mcb',
        type: 'consumer230v',
        position: { x: 250, y: 240 },
        data: { label: 'Steckdose "Küche"; 1', watts: 1150, hours: 1 },
      },
      {
        id: 'cons-ac-none',
        type: 'consumer230v',
        position: { x: 250, y: 320 },
        data: { label: '-Föhn', watts: 1500, hours: 0.5 },
      },
    ];

    const edges = [
      {
        id: 'e-bat-fuse',
        source: 'bat1',
        target: 'fuse1',
        data: { crossSection: 10, length: 0.5 },
      },
      {
        id: 'e-fuse-heater',
        source: 'fuse1',
        target: 'cons-heater',
        data: { crossSection: 4, length: 3 },
      },
      {
        id: 'e-bat-unfused',
        source: 'bat1',
        target: 'cons-unfused',
        data: { crossSection: 1.5, length: 2, fuseType: 'custom-unknown' },
      },
      {
        id: 'e-ac-mcb',
        source: 'shore1',
        target: 'cons-ac-mcb',
        data: {
          edgeDomain: 'AC_230V' as const,
          crossSection: 2.5,
          length: 4,
          fuseSize: 16,
          acProtection: { kind: 'mcb' as const, characteristic: 'B' as const, poles: 2 as const },
        },
      },
      {
        id: 'e-ac-none',
        source: 'shore1',
        target: 'cons-ac-none',
        data: {
          edgeDomain: 'AC_230V' as const,
          crossSection: 2.5,
          length: 3,
        },
      },
    ];

    const table = deriveCircuitTable(nodes, edges, {
      season: 'winter',
      plannerErrors: [
        {
          code: 'CABLE_OVERLOAD',
          category: 'cable',
          severity: 'critical',
          message: 'Querschnitt zu klein',
          nodeIds: ['cons-ac-none'],
          edgeIds: [],
        },
        {
          code: 'VOLTAGE_DROP_EXCEEDED',
          category: 'voltage-drop',
          severity: 'warning',
          message: 'Spannungsfall erhöht',
          nodeIds: [],
          edgeIds: ['e-fuse-heater'],
        },
        {
          code: 'PLAN_INCOMPLETE',
          category: 'general',
          severity: 'info',
          message: 'Nur Hinweis',
          nodeIds: ['cons-ac-mcb'],
          edgeIds: [],
        },
      ],
    });

    const heaterRow = table.rows.find((r) => r.consumerNodeId === 'cons-heater');
    expect(heaterRow).toBeDefined();
    // Winter: 40 W * 6 h * 2 / 25.6 V = 18.75 -> ~18.8 Ah/Tag
    expect(heaterRow?.dailyAh).toBeCloseTo(18.75, 1);
    expect(heaterRow?.fuseSizeA).toBe(40);
    expect(heaterRow?.fuseLabel).toContain('40 A');
    expect(heaterRow?.status).toBe('warning');
    expect(heaterRow?.statusMessage).toContain('Spannungsfall erhöht');

    const unfusedRow = table.rows.find((r) => r.consumerNodeId === 'cons-unfused');
    expect(unfusedRow?.dailyAh).toBe(0);
    expect(unfusedRow?.status).toBe('warning');
    expect(unfusedRow?.statusMessage).toContain('Keine Sicherung');

    const disconnectedRow = table.rows.find((r) => r.consumerNodeId === 'cons-disconnected');
    expect(disconnectedRow?.crossSectionMm2).toBeNull();
    expect(disconnectedRow?.lengthM).toBeNull();
    expect(disconnectedRow?.status).toBe('warning');
    expect(disconnectedRow?.statusMessage).toContain('Nicht angeschlossen');

    const acMcbRow = table.rows.find((r) => r.consumerNodeId === 'cons-ac-mcb');
    expect(acMcbRow?.fuseLabel).toContain('16 A LS');
    expect(acMcbRow?.status).toBe('ok');

    const acNoneRow = table.rows.find((r) => r.consumerNodeId === 'cons-ac-none');
    expect(acNoneRow?.status).toBe('error');
    expect(acNoneRow?.statusMessage).toContain('Querschnitt zu klein');

    expect(table.totals.errorCount).toBeGreaterThanOrEqual(1);
    expect(table.totals.warningCount).toBeGreaterThanOrEqual(2);

    // CSV inkl. Solar-Domäne, null-Zellen, Quotes, Semikolon und Formelschutz
    const csv = buildCircuitTableCsv(
      [
        ...table.rows,
        {
          ...table.rows[0]!,
          designator: 'F99',
          consumerLabel: 'Solar-String',
          domain: 'Solar',
          crossSectionMm2: null,
          lengthM: null,
          currentA: null,
          dailyAh: 0,
          status: 'warning',
          statusMessage: 'Prüfen',
        },
      ],
      table.totals,
      25.6
    );
    expect(csv).toContain(';Solar;');
    expect(csv).toContain('"Steckdose ""Küche""; 1"');
    expect(csv).toContain("'-Föhn");
    expect(csv).toContain(';Prüfen');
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

  it('resolves fusedBusbar slot fuses (including ul248-classT) with status ok and no false missing-fuse warning', () => {
    const nodes: Node[] = [
      {
        id: 'bat-48',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'LiFePO4 48V', nominalVoltage: 51.2, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'dist-1',
        type: 'fusedBusbar',
        position: { x: 250, y: 0 },
        data: {
          label: 'Sicherungsverteiler',
          rating: 1000,
          slot1Rating: 200,
          slot1FuseType: 'ul248-classT',
          slot1Label: 'Heizung',
          slot2Rating: 60,
          slot2FuseType: 'mrbf',
          slot2Label: 'Kühlbox',
        },
      },
      {
        id: 'cons-1',
        type: 'consumer',
        position: { x: 550, y: 0 },
        data: { label: 'Standheizung', watts: 120, hours: 4 },
      },
      {
        id: 'cons-2',
        type: 'consumer',
        position: { x: 550, y: 180 },
        data: { label: 'Kompressorkühlbox', watts: 60, hours: 8 },
      },
    ];

    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-bat-plus',
        source: 'bat-48',
        target: 'dist-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 50, length: 0.5 },
      },
      {
        id: 'e-bat-minus',
        source: 'bat-48',
        target: 'dist-1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', crossSection: 50, length: 0.5 },
      },
      // Minus edge listed before plus edge to verify BFS does not miss slot-1-plus
      {
        id: 'e-slot1-minus',
        source: 'dist-1',
        target: 'cons-1',
        sourceHandle: 'slot-1-minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', crossSection: 16, length: 2 },
      },
      {
        id: 'e-slot1-plus',
        source: 'dist-1',
        target: 'cons-1',
        sourceHandle: 'slot-1-plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 16, length: 2 },
      },
      {
        id: 'e-slot2-plus',
        source: 'dist-1',
        target: 'cons-2',
        sourceHandle: 'slot-2-plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 6, length: 2 },
      },
    ];

    const table = deriveCircuitTable(nodes, edges, { season: 'summer', plannerErrors: [] });
    const heater = table.rows.find((r) => r.consumerNodeId === 'cons-1');
    expect(heater?.fuseNodeId).toBe('dist-1');
    expect(heater?.fuseSizeA).toBe(200);
    expect(heater?.fuseLabel).toBe('200 A Class T');
    expect(heater?.status).toBe('ok');
    expect(heater?.statusMessage).toBe('OK');

    const fridge = table.rows.find((r) => r.consumerNodeId === 'cons-2');
    expect(fridge?.fuseNodeId).toBe('dist-1');
    expect(fridge?.fuseSizeA).toBe(60);
    expect(fridge?.fuseLabel).toBe('60 A MRBF');
    expect(fridge?.status).toBe('ok');
  });

  it('gives fusedBusbar slot rating and type precedence over stale edge.data.fuseSize mirrors in deriveCircuitTable', () => {
    const nodes: Node[] = [
      {
        id: 'bat-12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'LiFePO4 12V', nominalVoltage: 12.8, capacity: 200, chemistry: 'LiFePO4' },
      },
      {
        id: 'dist-1',
        type: 'fusedBusbar',
        position: { x: 250, y: 0 },
        data: {
          label: 'Victron Lynx Distributor',
          rating: 1000,
          slot1Rating: 20,
          slot1FuseType: 'mega',
        },
      },
      {
        id: 'cons-1',
        type: 'consumer',
        position: { x: 550, y: 0 },
        data: { label: 'Kühlbox', watts: 60, hours: 8 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-bat-plus',
        source: 'bat-12',
        target: 'dist-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 35, length: 0.5 },
      },
      {
        id: 'e-slot1-plus',
        source: 'dist-1',
        target: 'cons-1',
        sourceHandle: 'slot-1-plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 10, length: 2, fuseSize: 10, fuseType: 'ato' },
      },
    ];

    const table = deriveCircuitTable(nodes, edges, { season: 'summer', plannerErrors: [] });
    const row = table.rows.find((r) => r.consumerNodeId === 'cons-1');
    expect(row?.fuseSizeA).toBe(20);
    expect(row?.fuseLabel).toBe('20 A MEGA');
    expect(row?.status).toBe('ok');
    expect(row?.statusMessage).toBe('OK');
  });

  it('preserves persisted data.designator via resolvedDesignator fallback and defaults to empty string when absent', () => {
    vi.mocked(designatorMapFor).mockReturnValueOnce(new Map());

    const nodes: Node[] = [
      {
        id: 'cons-persisted',
        type: 'consumer',
        position: { x: 0, y: 0 },
        data: { label: 'Kühlbox', watts: 45, hours: 6, designator: 'E9' },
      },
      {
        id: 'cons-empty',
        type: 'consumer',
        position: { x: 0, y: 100 },
        data: { label: 'Leselampe', watts: 10, hours: 2 },
      },
    ];

    const table = deriveCircuitTable(nodes, [], { season: 'summer', plannerErrors: [] });
    const persistedRow = table.rows.find((row) => row.consumerNodeId === 'cons-persisted');
    const emptyRow = table.rows.find((row) => row.consumerNodeId === 'cons-empty');

    expect(persistedRow?.designator).toBe('E9');
    expect(emptyRow?.designator).toBe('');

    const csv = buildCircuitTableCsv(table.rows, table.totals);
    expect(csv).toContain('E9;Kühlbox;');
    expect(csv).toContain('\r\n;Leselampe;');
  });

  it('reports dailyAh = 0 for shore-only consumer230v rows while preserving watts, hoursPerDay, currentA, and totalWatts', () => {
    const nodes: Node[] = [
      {
        id: 'bat1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbau', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'led1',
        type: 'consumer',
        position: { x: 200, y: 0 },
        data: { label: 'LED', watts: 12.8, hours: 2 },
      },
      {
        id: 'shore1',
        type: 'shorePower',
        position: { x: 0, y: 200 },
        data: { label: 'Landstrom', systemForm: 'TN-S' },
      },
      {
        id: 'heater230',
        type: 'consumer230v',
        position: { x: 200, y: 200 },
        data: { label: 'Heizlüfter', watts: 2000, hours: 2 },
      },
    ];
    const edges = [
      {
        id: 'e-dc',
        source: 'bat1',
        target: 'led1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' as const, crossSection: 1.5, length: 2, fuseSize: 5, fuseType: 'ato' },
      },
      {
        id: 'e-ac',
        source: 'shore1',
        target: 'heater230',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          edgeDomain: 'AC_230V' as const,
          crossSection: 2.5,
          length: 3,
          fuseSize: 16,
          acProtection: { kind: 'mcb' as const, characteristic: 'B' as const, poles: 2 as const },
        },
      },
    ];

    const table = deriveCircuitTable(nodes, edges, { season: 'summer', plannerErrors: [] });
    const heaterRow = table.rows.find((row) => row.consumerNodeId === 'heater230');
    const ledRow = table.rows.find((row) => row.consumerNodeId === 'led1');

    expect(heaterRow).toBeDefined();
    expect(heaterRow?.dailyAh).toBe(0);
    expect(heaterRow?.watts).toBe(2000);
    expect(heaterRow?.hoursPerDay).toBe(2);
    expect(heaterRow?.currentA).toBeGreaterThan(8);
    expect(ledRow?.dailyAh).toBeCloseTo(2.0, 2);
    expect(table.totals.totalDailyAh).toBeCloseTo(2.0, 2);
    expect(table.totals.totalWatts).toBeCloseTo(2012.8, 1);
  });

  it('keeps inverter-fed and ATS-with-inverter 230 V rows in dailyAh while excluding shore-only ATS rows', () => {
    const baseNodes: Node[] = [
      {
        id: 'bat1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbau', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      { id: 'shore1', type: 'shorePower', position: { x: 0, y: 120 }, data: { label: 'Landstrom' } },
      {
        id: 'inv1',
        type: 'inverter',
        position: { x: 0, y: 240 },
        data: { label: 'WR', continuousPower: 1500, efficiency: 90 },
      },
      {
        id: 'ats1',
        type: 'transferSwitch',
        position: { x: 150, y: 180 },
        data: { label: 'ATS', interlocked: true, transferSwitchAmps: 16 },
      },
      {
        id: 'sock1',
        type: 'consumer230v',
        position: { x: 300, y: 180 },
        data: { label: 'Steckdose', watts: 900, hours: 1 },
      },
    ];

    const atsWithInv = deriveCircuitTable(
      baseNodes,
      [
        {
          id: 'e1',
          source: 'shore1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_shore_in',
          data: { edgeDomain: 'AC_230V' as const, crossSection: 2.5, length: 2 },
        },
        {
          id: 'e2',
          source: 'inv1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_inv_in',
          data: { edgeDomain: 'AC_230V' as const, crossSection: 2.5, length: 2 },
        },
        {
          id: 'e3',
          source: 'ats1',
          target: 'sock1',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V' as const, crossSection: 2.5, length: 2, fuseSize: 16 },
        },
      ],
      { season: 'summer', plannerErrors: [] }
    );
    expect(atsWithInv.rows.find((r) => r.consumerNodeId === 'sock1')?.dailyAh).toBeCloseTo(
      900 / 0.9 / 12.8,
      2
    );

    const atsShoreOnly = deriveCircuitTable(
      baseNodes,
      [
        {
          id: 'e1',
          source: 'shore1',
          target: 'ats1',
          sourceHandle: 'plus',
          targetHandle: 'ac_shore_in',
          data: { edgeDomain: 'AC_230V' as const, crossSection: 2.5, length: 2 },
        },
        {
          id: 'e3',
          source: 'ats1',
          target: 'sock1',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V' as const, crossSection: 2.5, length: 2, fuseSize: 16 },
        },
      ],
      { season: 'summer', plannerErrors: [] }
    );
    expect(atsShoreOnly.rows.find((r) => r.consumerNodeId === 'sock1')?.dailyAh).toBe(0);
  });
});
