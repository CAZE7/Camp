/** P0-3: Persistenz der Verlegebedingungen im Store. */
import { act } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import { sanitizeEdgeDataBySchema } from '../lib/edgeSchema';
import { usePlannerStore } from './usePlannerStore';
import type { CableEdgeData } from '../components/edges/CableEdge';

const edge: Edge<CableEdgeData> = {
  id: 'e-conditions',
  source: 'n1',
  target: 'n2',
  data: { crossSection: 10 },
};

describe('handleChangeCableConditions', () => {
  beforeEach(() => {
    usePlannerStore.setState({ edges: [{ ...edge, data: { ...edge.data } }], waterEdges: [] });
  });

  const data = () => usePlannerStore.getState().edges[0]!.data!;

  it('setzt ein Preset und entfernt alte Zusatzwerte', () => {
    act(() => {
      usePlannerStore.getState().handleChangeCableConditions('e-conditions', {
        installationCondition: 'custom',
        ambientC: 60,
      });
    });
    expect(data().ambientC).toBe(60);
    act(() => {
      usePlannerStore.getState().handleChangeCableConditions('e-conditions', {
        installationCondition: 'engine-bay',
      });
    });
    expect(data().installationCondition).toBe('engine-bay');
    expect(data().ambientC).toBeUndefined();
  });

  it('setzt eigene Werte und Datenblatt-I_z', () => {
    act(() => {
      usePlannerStore.getState().handleChangeCableConditions('e-conditions', {
        installationCondition: 'datasheet',
        manufacturerIzA: 95,
        cableInsulation: 'FLR2X-B',
      });
    });
    expect(data().manufacturerIzA).toBe(95);
    expect(data().cableInsulation).toBe('FLR2X-B');
  });

  it('lehnt unbekannte Presets und nicht-endliche Zahlen ab', () => {
    act(() => {
      usePlannerStore.getState().handleChangeCableConditions('e-conditions', {
        installationCondition: 'zauberfaktor',
      });
    });
    expect(data().installationCondition).toBeUndefined();
    act(() => {
      usePlannerStore.getState().handleChangeCableConditions('e-conditions', {
        ambientC: Number.NaN,
      });
    });
    expect(data().ambientC).toBeUndefined();
  });

  it('reset entfernt alle Felder und legt eine Undo-Stufe an', () => {
    act(() => {
      usePlannerStore.getState().handleChangeCableConditions('e-conditions', {
        installationCondition: 'roof-solar',
      });
    });
    act(() => {
      usePlannerStore.getState().handleChangeCableConditions('e-conditions', { reset: true });
    });
    expect(data().installationCondition).toBeUndefined();
    // `withHistoryIfChanged` fasst mehrere Änderungen derselben Kante zu
    // EINER Undo-Stufe zusammen — kein Undo-Schritt je Tastendruck.
    expect(usePlannerStore.getState().historyPast.length).toBeGreaterThan(0);
    expect(usePlannerStore.getState().canUndo).toBe(true);
  });

  it('lehnt Werte außerhalb der Schema-Grenzen ab (kein Feld, das der Import verwirft)', () => {
    act(() => {
      usePlannerStore.getState().handleChangeCableConditions('e-conditions', {
        bundledCircuits: 12,
      });
    });
    expect(data().bundledCircuits).toBeUndefined();
    act(() => {
      usePlannerStore.getState().handleChangeCableConditions('e-conditions', {
        manufacturerIzA: -5,
      });
    });
    expect(data().manufacturerIzA).toBeUndefined();
    act(() => {
      usePlannerStore.getState().handleChangeCableConditions('e-conditions', {
        ambientC: 500,
      });
    });
    expect(data().ambientC).toBeUndefined();
  });
});

describe('edge store setters — EDGE_DATA_SCHEMA guards', () => {
  const initialEdge: Edge<CableEdgeData> = {
    id: 'e-schema',
    source: 'n1',
    target: 'n2',
    data: {
      length: 3,
      crossSection: 10,
      fuseSize: 40,
      fuseOffset: 0.15,
      i2A: 54,
    },
  };

  beforeEach(() => {
    usePlannerStore.setState({
      edges: [{ ...initialEdge, data: { ...initialEdge.data } }],
      waterEdges: [],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
    });
  });

  it('lässt state.edges und historyPast unverändert bei Werten außerhalb von EDGE_DATA_SCHEMA', () => {
    const beforeEdges = usePlannerStore.getState().edges;

    act(() => {
      const store = usePlannerStore.getState();
      store.handleChangeLength('e-schema', -1);
      store.handleChangeLength('e-schema', 1_001);
      store.handleChangeLength('e-schema', Number.NaN);
      store.handleChangeCrossSection('e-schema', 0);
      store.handleChangeCrossSection('e-schema', 501);
      store.handleChangeFuseSize('e-schema', -5);
      store.handleChangeFuseSize('e-schema', 10_001);
      store.handleChangeFuseOffset('e-schema', -0.1);
      store.handleChangeFuseOffset('e-schema', 101);
      store.handleChangeFuseI2('e-schema', -10);
      store.handleChangeFuseI2('e-schema', 100_001);
      store.handleChangeFuseI2('e-schema', Number.NaN);
      store.handleChangeCableConditions('e-schema', { ambientC: -41 });
      store.handleChangeCableConditions('e-schema', { ambientC: 121 });
      store.handleChangeCableConditions('e-schema', { bundledCircuits: 2.5 });
      store.handleChangeCableConditions('e-schema', { manufacturerIzA: 0 });
      store.handleChangeCableConditions('e-schema', { manufacturerIzA: 100_001 });
    });

    const state = usePlannerStore.getState();
    expect(state.edges).toBe(beforeEdges);
    expect(state.edges[0]!.data).toEqual(initialEdge.data);
    expect(state.historyPast).toHaveLength(0);
    expect(state.canUndo).toBe(false);
  });

  it('setzt i2A bei 0 auf undefined zurück und übernimmt gültige Grenzwerte persistenzsicher', () => {
    act(() => {
      const store = usePlannerStore.getState();
      store.handleChangeFuseI2('e-schema', 0);
    });
    expect(usePlannerStore.getState().edges[0]!.data!.i2A).toBeUndefined();
    expect(usePlannerStore.getState().historyPast.length).toBeGreaterThan(0);

    act(() => {
      const store = usePlannerStore.getState();
      store.handleChangeLength('e-schema', 1_000);
      store.handleChangeCrossSection('e-schema', 500);
      store.handleChangeFuseSize('e-schema', 10_000);
      store.handleChangeFuseOffset('e-schema', 100);
      store.handleChangeFuseI2('e-schema', 100_000);
      store.handleChangeCableConditions('e-schema', {
        installationCondition: 'datasheet',
        ambientC: 120,
        bundledCircuits: 9,
        manufacturerIzA: 100_000,
      });
    });

    const savedData = usePlannerStore.getState().edges[0]!.data!;
    expect(savedData.length).toBe(1_000);
    expect(savedData.crossSection).toBe(500);
    expect(savedData.fuseSize).toBe(10_000);
    expect(savedData.fuseOffset).toBe(100);
    expect(savedData.i2A).toBe(100_000);
    expect(savedData.ambientC).toBe(120);
    expect(savedData.bundledCircuits).toBe(9);
    expect(savedData.manufacturerIzA).toBe(100_000);

    const sanitized = sanitizeEdgeDataBySchema(savedData as Record<string, unknown>);
    expect(sanitized.removedFields).toEqual([]);
  });
});

describe('datasheet invalidation on cross-section changes in store', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      readOnlyShare: false,
      nodes: [],
      edges: [
        {
          id: 'e-ds',
          source: 'n1',
          target: 'n2',
          data: {
            crossSection: 2.5,
            fuseSize: 40,
            installationCondition: 'datasheet',
            manufacturerIzA: 15,
          },
        },
        {
          id: 'e-custom',
          source: 'n1',
          target: 'n3',
          data: {
            crossSection: 10,
            installationCondition: 'custom',
            ambientC: 60,
            bundledCircuits: 3,
            cableInsulation: 'FLR2X-B',
            manufacturerIzA: 45,
          },
        },
      ],
      waterEdges: [],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
    });
  });

  it('handleChangeCrossSection verwirft manufacturerIzA und datasheet mit Undo, behält aber custom-Felder und unveränderte Querschnitte', () => {
    // Gleicher Querschnitt: Datenblatt bleibt erhalten
    act(() => {
      usePlannerStore.getState().handleChangeCrossSection('e-ds', 2.5);
    });
    const unchanged = usePlannerStore.getState().edges.find((e) => e.id === 'e-ds')!.data!;
    expect(unchanged.installationCondition).toBe('datasheet');
    expect(unchanged.manufacturerIzA).toBe(15);

    // Geänderter Querschnitt auf datasheet-Leitung: Datenblatt wird entfernt
    act(() => {
      usePlannerStore.getState().handleChangeCrossSection('e-ds', 16);
    });
    const updatedDs = usePlannerStore.getState().edges.find((e) => e.id === 'e-ds')!.data!;
    expect(updatedDs.crossSection).toBe(16);
    expect(updatedDs.manufacturerIzA).toBeUndefined();
    expect(updatedDs.installationCondition).toBeUndefined();
    expect(usePlannerStore.getState().canUndo).toBe(true);

    // Undo stellt Querschnitt, installationCondition und manufacturerIzA wieder her
    act(() => {
      usePlannerStore.getState().undo();
    });
    const revertedDs = usePlannerStore.getState().edges.find((e) => e.id === 'e-ds')!.data!;
    expect(revertedDs.crossSection).toBe(2.5);
    expect(revertedDs.installationCondition).toBe('datasheet');
    expect(revertedDs.manufacturerIzA).toBe(15);

    // Geänderter Querschnitt auf custom-Leitung: manufacturerIzA weg, Umweltbedingungen bleiben
    act(() => {
      usePlannerStore.getState().handleChangeCrossSection('e-custom', 25);
    });
    const updatedCustom = usePlannerStore.getState().edges.find((e) => e.id === 'e-custom')!.data!;
    expect(updatedCustom.crossSection).toBe(25);
    expect(updatedCustom.manufacturerIzA).toBeUndefined();
    expect(updatedCustom.installationCondition).toBe('custom');
    expect(updatedCustom.ambientC).toBe(60);
    expect(updatedCustom.bundledCircuits).toBe(3);
    expect(updatedCustom.cableInsulation).toBe('FLR2X-B');
  });

  it('applyAutoFixPlan verwirft manufacturerIzA und datasheet bei Querschnitts-Patches und unterstützt Undo', () => {
    let applied = 0;
    act(() => {
      applied = usePlannerStore.getState().applyAutoFixPlan([
        { edgeId: 'e-ds', crossSection: 16 },
        { edgeId: 'e-custom', crossSection: 25 },
      ]);
    });
    expect(applied).toBe(2);

    const dsEdge = usePlannerStore.getState().edges.find((e) => e.id === 'e-ds')!.data!;
    expect(dsEdge.crossSection).toBe(16);
    expect(dsEdge.manufacturerIzA).toBeUndefined();
    expect(dsEdge.installationCondition).toBeUndefined();

    const customEdge = usePlannerStore.getState().edges.find((e) => e.id === 'e-custom')!.data!;
    expect(customEdge.crossSection).toBe(25);
    expect(customEdge.manufacturerIzA).toBeUndefined();
    expect(customEdge.installationCondition).toBe('custom');
    expect(customEdge.ambientC).toBe(60);

    act(() => {
      usePlannerStore.getState().undo();
    });
    const reverted = usePlannerStore.getState().edges.find((e) => e.id === 'e-ds')!.data!;
    expect(reverted.crossSection).toBe(2.5);
    expect(reverted.installationCondition).toBe('datasheet');
    expect(reverted.manufacturerIzA).toBe(15);
  });
});
