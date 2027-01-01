/**
 * P0-3 Integration: Verlegebedingungen wirken auf DIESELBEN Stellen wie
 * bisher die Pauschale — Querschnitt, Sicherung und Infeasibility-Marker.
 */
import { describe, expect, it } from 'vitest';
import { sizeDcEdges, sizeAcEdges, applyFuseSizes, markInfeasibleSizing } from './sizing';
import { performAutoWiring } from '../autoWire';
import { cableSizingFor } from '../cableConditions';
import { verifyPlan } from '../verify/pipeline';
import type { CableEdge } from './primitives';
import type { Node } from '../domain/graph';
import type { Volts } from '../units';

const SYS = 12.8 as Volts;

const plan = (condition?: Record<string, unknown>) => {
  const nodes: Node[] = [
    {
      id: 'bat',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
    },
    { id: 'bus', type: 'busbar', position: { x: 300, y: 0 }, data: { rating: 200 } },
    { id: 'load', type: 'consumer', position: { x: 600, y: 0 }, data: { watts: 360 } }, // 30 A bei 12 V
  ];
  const cable = (
    id: string,
    source: string,
    target: string,
    handle: string,
    extra: Record<string, unknown> = {}
  ): CableEdge => ({
    id,
    source,
    target,
    sourceHandle: handle,
    targetHandle: handle,
    data: { edgeDomain: 'DC_12V', length: 1, crossSection: 10, ...extra },
  });
  const edges: CableEdge[] = [
    cable('e-plus', 'bat', 'bus', 'plus', condition),
    cable('e-minus', 'bus', 'bat', 'minus'),
    cable('e-load-plus', 'bus', 'load', 'plus'),
    cable('e-load-minus', 'bus', 'load', 'minus'),
  ];
  return { nodes, edges };
};

const dimension = (condition?: Record<string, unknown>) => {
  const { nodes, edges } = plan(condition);
  const dc = edges.filter((edge) => edge.data?.edgeDomain !== 'AC_230V');
  sizeDcEdges(dc, nodes, edges, SYS);
  applyFuseSizes(dc, nodes, SYS, undefined, edges);
  markInfeasibleSizing(dc, nodes, SYS, edges);
  return edges.find((edge) => edge.id === 'e-plus')!.data!;
};

describe('AutoWire-Sizing mit Verlegebedingungen', () => {
  it('Referenzplan bleibt beim eingefrorenen 25-mm²-/50-A-Ergebnis', () => {
    const data = dimension();
    expect(data.crossSection).toBe(25);
    expect(data.fuseSize).toBe(50);
    expect(data.fuseWarning).toBe(false);
  });

  it('Motorraum 60 °C ⇒ dickeres Kabel, Sicherung bleibt unter I_z', () => {
    const data = dimension({ installationCondition: 'engine-bay' });
    const sizing = cableSizingFor({ installationCondition: 'engine-bay' });
    expect(data.crossSection).toBeGreaterThan(25);
    expect(data.fuseSize).toBeLessThanOrEqual(sizing.maxFuse(data.crossSection!));
    expect(data.fuseSize).toBeLessThanOrEqual(sizing.iz(data.crossSection!));
    expect(data.fuseWarning).toBe(false);
  });

  it('Herstellerangabe I_z = 25 A ⇒ kein 50-A-Schutzorgan, Plan wird als nicht ausführbar markiert', () => {
    // Bei MAX_CROSS_SECTION (185 mm²) kann AutoWire nicht weiter hochdimensionieren,
    // sodass `manufacturerIzA = 25 A` für diesen Querschnitt gültig bleibt und die
    // Sicherung auf ≤ 25 A begrenzt (kleinere Querschnitte werden hochdimensioniert
    // und verwerfen dabei ihr veraltetes Datenblatt-I_z).
    const data = dimension({ crossSection: 185, installationCondition: 'datasheet', manufacturerIzA: 25 });
    expect(data.fuseSize).toBeLessThanOrEqual(25);
    // Der Laststrom (30 A) ist mit diesem Datenblatt nicht mehr absicherbar:
    // der Marker bleibt sichtbar, statt den Plan „geeignet" zu nennen.
    expect(data.fuseWarning).toBe(true);
  });

  it('Golden-Master-Pfad ohne Verlegebedingungen bleibt unverändert', () => {
    const result = performAutoWiring(
      [
        {
          id: 'bat',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8, bmsContinuousDischarge: 300 },
        },
        {
          id: 'inv',
          type: 'inverter',
          position: { x: 400, y: 0 },
          data: { continuousPower: 1500, watts: 1500 },
        },
      ] as Node[],
      []
    );
    expect(result).not.toBeNull();
    expect(result!.edges.every((edge) => edge.data?.installationCondition === undefined)).toBe(true);
    expect(result!.edges.some((edge) => Number(edge.data?.crossSection) > 0)).toBe(true);
  });
});

/** Review-Korrektur: ungültige Plandaten dürfen AutoWire nicht abstürzen lassen. */
describe('Ungültige Verlegebedingungen im Produktpfad', () => {
  it('markieren die Leitung als nicht ausführbar, statt den Lauf abzubrechen', () => {
    expect(() => dimension({ installationCondition: 'custom', ambientC: 95 })).not.toThrow();
    const data = dimension({ installationCondition: 'custom', ambientC: 95 });
    expect(data.fuseWarning).toBe(true);
  });

  it('eigene Werte ohne Preset wirken auch im Sizing (nicht nur im Inspektor)', () => {
    const reference = dimension();
    const custom = dimension({ ambientC: 60 });
    expect(custom.crossSection).toBeGreaterThan(reference.crossSection!);
  });
});

describe('AC-Pfad nutzt dieselbe Bedingung wie der DC-Pfad', () => {
  const acPlan = (extra: Record<string, unknown> = {}) => {
    const nodes = [
      { id: 'shore', type: 'shorePower', position: { x: 0, y: 0 }, data: { rating: 200 } },
      { id: 'load', type: 'consumer', position: { x: 400, y: 0 }, data: { watts: 3000 } },
    ];
    const edge: CableEdge = {
      id: 'ac1',
      source: 'shore',
      target: 'load',
      sourceHandle: 'ac',
      targetHandle: 'ac',
      data: { edgeDomain: 'AC_230V', length: 2, crossSection: 240, ...extra },
    };
    return { nodes, edge };
  };

  it('>185-mm²-Zweig: Referenz akzeptiert 200 A, Motorraum nicht', () => {
    const reference = acPlan();
    sizeAcEdges([reference.edge], reference.nodes);
    expect(reference.edge.data!.fuseSize).toBe(200);

    const engine = acPlan({ installationCondition: 'engine-bay' });
    sizeAcEdges([engine.edge], engine.nodes);
    expect(engine.edge.data!.fuseSize).toBeLessThan(200);
  });

  it('ungültige AC-Bedingung ⇒ Warnmarke, kein Absturz', () => {
    const plan = acPlan({ installationCondition: 'custom', ambientC: 95 });
    expect(() => sizeAcEdges([plan.edge], plan.nodes)).not.toThrow();
    expect(plan.edge.data!.fuseWarning).toBe(true);
  });
});

describe('performAutoWiring erhält Verlegebedingungen und i2A über wiederholte Läufe', () => {
  const baseNodes = (): Node[] => [
    {
      id: 'bat',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8, bmsContinuousDischarge: 300 },
    },
    {
      id: 'inv',
      type: 'inverter',
      position: { x: 400, y: 0 },
      data: { continuousPower: 1500, watts: 1500 },
    },
  ];

  it('erhält Preset-Verlegebedingung und i2A über einen erneuten Auto-Wire-Lauf und nutzt sie fürs Sizing', () => {
    const first = performAutoWiring(baseNodes(), [])!;
    const targetEdge = first.edges.find(
      (edge) => edge.data?.autoWired === true && edge.target === 'inv' && edge.targetHandle === 'plus'
    )!;
    expect(targetEdge).toBeDefined();
    const referenceCrossSection = targetEdge.data!.crossSection!;

    const updatedEdges: CableEdge[] = first.edges.map((edge) =>
      edge.id === targetEdge.id
        ? {
            ...edge,
            data: {
              ...edge.data,
              installationCondition: 'engine-bay',
              i2A: 240,
            },
          }
        : edge
    );

    const second = performAutoWiring(first.nodes, updatedEdges)!;
    const restored = second.edges.find(
      (edge) =>
        edge.source === targetEdge.source && edge.target === targetEdge.target && edge.targetHandle === 'plus'
    )!;
    const sizing = cableSizingFor({ installationCondition: 'engine-bay' });

    expect(restored.data?.installationCondition).toBe('engine-bay');
    expect(restored.data?.crossSection).toBeGreaterThanOrEqual(referenceCrossSection);
    expect(restored.data?.fuseSize).toBeLessThanOrEqual(sizing.maxFuse(restored.data!.crossSection!));
    // Da die Verlegebedingung `engine-bay` den Sicherungsnennstrom verändert
    // (160 A → 125 A), wird das veraltete `i2A` des Vorlaufs verworfen.
    expect(restored.data?.fuseSize).not.toBe(targetEdge.data?.fuseSize);
    expect(restored.data?.i2A).toBeUndefined();

    // Bei unverändertem Sicherungsnennstrom bleibt ein gültiges `i2A` über
    // erneute Auto-Wire-Läufe erhalten.
    const withMatchingI2 = second.edges.map((edge) =>
      edge.id === restored.id ? { ...edge, data: { ...edge.data, i2A: 200 } } : edge
    );
    const third = performAutoWiring(second.nodes, withMatchingI2)!;
    const preserved = third.edges.find(
      (edge) =>
        edge.source === targetEdge.source && edge.target === targetEdge.target && edge.targetHandle === 'plus'
    )!;
    expect(preserved.data?.fuseSize).toBe(restored.data?.fuseSize);
    expect(preserved.data?.i2A).toBe(200);
  });

  it('erhält eigene Verlegebedingungen inklusive negativer Umgebungstemperatur und Datenblatt-Iz', () => {
    const first = performAutoWiring(baseNodes(), [])!;
    const fusedPlusEdges = first.edges.filter(
      (edge) =>
        edge.data?.autoWired === true &&
        edge.sourceHandle === 'plus' &&
        edge.targetHandle === 'plus' &&
        edge.data?.fuseSize !== undefined
    );
    expect(fusedPlusEdges.length).toBeGreaterThanOrEqual(2);
    const customTarget = fusedPlusEdges[0]!;
    const datasheetTarget = fusedPlusEdges[1]!;

    const updatedEdges: CableEdge[] = first.edges.map((edge) => {
      if (edge.id === customTarget.id) {
        return {
          ...edge,
          data: {
            ...edge.data,
            installationCondition: 'custom',
            ambientC: -10,
            bundledCircuits: 3,
            cableInsulation: 'FLR2X-B',
            i2A: 175,
          },
        };
      }
      if (edge.id === datasheetTarget.id) {
        return {
          ...edge,
          data: {
            ...edge.data,
            installationCondition: 'datasheet',
            manufacturerIzA: 25,
          },
        };
      }
      return edge;
    });

    const second = performAutoWiring(first.nodes, updatedEdges)!;
    const restoredCustom = second.edges.find((edge) => edge.id === customTarget.id)!;
    const restoredDatasheet = second.edges.find((edge) => edge.id === datasheetTarget.id)!;

    expect(restoredCustom.data?.installationCondition).toBe('custom');
    expect(restoredCustom.data?.ambientC).toBe(-10);
    expect(restoredCustom.data?.bundledCircuits).toBe(3);
    expect(restoredCustom.data?.cableInsulation).toBe('FLR2X-B');
    expect(restoredCustom.data?.i2A).toBe(175);

    expect(restoredDatasheet.data?.installationCondition).toBe('datasheet');
    expect(restoredDatasheet.data?.manufacturerIzA).toBe(25);
    expect(restoredDatasheet.data?.fuseSize).toBeLessThanOrEqual(25);
  });

  it('verwirft ungültige Zahlenwerte und lässt ungesetzte Bedingungsfelder auf Referenzkanten weg', () => {
    const first = performAutoWiring(baseNodes(), [])!;
    const targetEdge = first.edges.find((edge) => edge.data?.autoWired === true)!;
    const untouchedEdge = first.edges.find(
      (edge) => edge.data?.autoWired === true && edge.id !== targetEdge.id
    )!;

    const updatedEdges: CableEdge[] = first.edges.map((edge) =>
      edge.id === targetEdge.id
        ? {
            ...edge,
            data: {
              ...edge.data,
              ambientC: Number.NaN,
              bundledCircuits: 0,
              manufacturerIzA: -10,
              i2A: 0,
            },
          }
        : edge
    );

    const second = performAutoWiring(first.nodes, updatedEdges)!;
    const sanitized = second.edges.find((edge) => edge.id === targetEdge.id)!;
    const untouched = second.edges.find((edge) => edge.id === untouchedEdge.id)!;

    for (const candidate of [sanitized, untouched]) {
      expect('installationCondition' in (candidate.data ?? {})).toBe(false);
      expect('ambientC' in (candidate.data ?? {})).toBe(false);
      expect('bundledCircuits' in (candidate.data ?? {})).toBe(false);
      expect('cableInsulation' in (candidate.data ?? {})).toBe(false);
      expect('manufacturerIzA' in (candidate.data ?? {})).toBe(false);
      expect('i2A' in (candidate.data ?? {})).toBe(false);
    }
  });

  it('Szenario 2: verwirft manufacturerIzA beim Verkleinern einer 120-mm²-Auto-Kante auf 2,5 mm², sodass Überlast AMP-001 und AMP-002 meldet', () => {
    const initialNodes: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8, bmsContinuousDischarge: 200 },
      },
      {
        id: 'load',
        type: 'inverter',
        position: { x: 300, y: 0 },
        data: { label: 'Wechselrichter', continuousPower: 1800, watts: 1800, hours: 1 }, // ~150 A
      },
    ];
    const first = performAutoWiring(initialNodes, [])!;
    const loadPlusEdge = first.edges.find(
      (edge) =>
        edge.data?.autoWired === true &&
        edge.target === 'load' &&
        edge.sourceHandle === 'plus' &&
        edge.targetHandle === 'plus'
    )!;
    expect(loadPlusEdge).toBeDefined();

    // Nutzer hatte vorher eine 120-mm²-Kante mit Datenblatt-Iz = 180 A eingetragen
    const withDatasheetEdges: CableEdge[] = first.edges.map((edge) => {
      if (edge.id === loadPlusEdge.id) {
        return {
          ...edge,
          data: {
            ...edge.data,
            length: 0.5,
            crossSection: 120,
            installationCondition: 'datasheet',
            manufacturerIzA: 180,
          },
        };
      }
      if (edge.source === 'load' || edge.target === 'load') {
        return { ...edge, data: { ...edge.data, length: 0.5 } };
      }
      return edge;
    });

    // Last wird auf ~10 A (120 W) reduziert und AutoWire erneut ausgeführt
    const loweredNodes: Node[] = first.nodes.map((node) =>
      node.id === 'load' ? { ...node, data: { ...node.data, continuousPower: 120, watts: 120 } } : node
    );
    const second = performAutoWiring(loweredNodes, withDatasheetEdges)!;
    const downsizedEdge = second.edges.find((edge) => edge.id === loadPlusEdge.id)!;

    expect(downsizedEdge.data?.crossSection).toBe(2.5);
    expect(downsizedEdge.data?.manufacturerIzA).toBeUndefined();
    expect(downsizedEdge.data?.installationCondition).toBeUndefined();
    expect('manufacturerIzA' in (downsizedEdge.data ?? {})).toBe(false);
    expect('installationCondition' in (downsizedEdge.data ?? {})).toBe(false);
    expect(downsizedEdge.data?.fuseSize).toBeLessThanOrEqual(15);

    // Wird diese 2,5-mm²-Leitung später mit 100 A (1200 W) und 125-A-Sicherung belastet,
    // müssen AMP-001 und AMP-002 die Überlastung melden (kein stilles Bestehen durch altes 180-A-Iz).
    const overloadedNodes: Node[] = second.nodes.map((node) =>
      node.id === 'load'
        ? { ...node, type: 'consumer', data: { label: 'Großverbraucher', watts: 1200, hours: 1 } }
        : node
    );
    const overloadedEdges: CableEdge[] = second.edges.map((edge) =>
      edge.id === loadPlusEdge.id
        ? { ...edge, data: { ...edge.data, fuseSize: 125, fuseType: 'mega', i2A: 250 } }
        : edge
    );
    const report = verifyPlan({ nodes: overloadedNodes, edges: overloadedEdges });
    const ruleIds = report.events
      .filter((event) => event.kind === 'VIOLATION' && event.entity.id === loadPlusEdge.id)
      .map((event) => event.ruleId);
    expect(ruleIds).toEqual(expect.arrayContaining(['AMP-001-ib-in-iz', 'AMP-002-i2-vs-iz']));
  });

  it('erhält custom und ambientC auf Auto-Kanten, wenn sich der Querschnitt ändert und manufacturerIzA entfernt wird', () => {
    const initialNodes: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8, bmsContinuousDischarge: 200 },
      },
      {
        id: 'load',
        type: 'consumer',
        position: { x: 300, y: 0 },
        data: { label: 'Verbraucher', watts: 120, hours: 1 },
      },
    ];
    const first = performAutoWiring(initialNodes, [])!;
    const loadPlusEdge = first.edges.find(
      (edge) =>
        edge.data?.autoWired === true &&
        edge.target === 'load' &&
        edge.sourceHandle === 'plus' &&
        edge.targetHandle === 'plus'
    )!;

    const customEdges: CableEdge[] = first.edges.map((edge) =>
      edge.id === loadPlusEdge.id
        ? {
            ...edge,
            data: {
              ...edge.data,
              length: 0.5,
              crossSection: 120,
              installationCondition: 'custom',
              ambientC: 50,
              manufacturerIzA: 180,
            },
          }
        : edge
    );

    const second = performAutoWiring(first.nodes, customEdges)!;
    const updatedEdge = second.edges.find((edge) => edge.id === loadPlusEdge.id)!;

    expect(updatedEdge.data?.crossSection).toBeLessThan(120);
    expect(updatedEdge.data?.manufacturerIzA).toBeUndefined();
    expect(updatedEdge.data?.installationCondition).toBe('custom');
    expect(updatedEdge.data?.ambientC).toBe(50);
  });
});
