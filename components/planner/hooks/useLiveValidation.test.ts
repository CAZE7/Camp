import { act, renderHook } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { useLiveValidation, useVerificationReport, type ValidationWarning } from './useLiveValidation';
import type { AutoWireReport } from '../../../lib/autoWire';
import { textContaining } from '../../../test-helpers/matchers'; // AUDIT T1
import { performAutoWiring } from '../../../lib/autoWire';
import { isStarterBattery } from '../../../lib/autoWire/validation';
import { TEMPLATE_AUTARK } from '../templates';
import { type Node, type Edge } from '@xyflow/react';
import { type CableEdgeData } from '../../edges/CableEdge';
import { clearCableRoutes, publishCableRouteFinalValidation } from '../../edges/utils/cableRouteStore';
import { getCableCurrents } from '../../../lib/electricalGraph/currentFlow';

/**
 * Befunde der Verifikations-Engine tragen `verify-`-IDs. Dieses Helferchen
 * hält die Tests der PLANER-Regeln frei von Engine-Befunden: Beide Quellen
 * speisen dieselbe Liste (so gewollt), aber die Engine hat ihre eigenen Tests
 * in `lib/verify/` — hier wird nur geprüft, was diese Datei beisteuert.
 */
const plannerWarnings = (warnings: ValidationWarning[]) =>
  warnings.filter((w) => !w.id.startsWith('verify-'));

describe('useLiveValidation', () => {
  it('leitet gesperrte Kantenkonflikte aus der Final-Validation als klickbare Warnungen ab', () => {
    act(() => clearCableRoutes());
    publishCableRouteFinalValidation({
      status: 'INVALID',
      counts: {
        edgeNodeCollisions: 1,
        edgeEdgeOverlaps: 0,
        clearanceViolations: 0,
        lockedRouteViolations: 1,
      },
      violations: [
        {
          invariant: 'I1',
          edgeId: 'locked-wire',
          otherId: 'obstacle',
          detail: 'Segment trifft das Bauteil obstacle.',
        },
      ],
      lockedRouteViolations: [
        {
          code: 'ROUTE-LOCK-ENDPOINT',
          edgeId: 'locked-wire',
          detail: 'Der gespeicherte Weg endet nicht am aktuellen Anschluss.',
        },
      ],
      edgeCount: 1,
    });
    const nodes: Node[] = [
      { id: 'battery', type: 'battery', position: { x: 0, y: 0 }, data: { capacity: 100 } },
      { id: 'load', type: 'consumer', position: { x: 300, y: 0 }, data: { watts: 60 } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'locked-wire',
        source: 'battery',
        target: 'load',
        data: {
          intent: 'locked',
          locked: true,
          lockedWaypoints: [
            { x: 10, y: 10 },
            { x: 20, y: 10 },
          ],
        },
      },
    ];
    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    const collision = result.current.find((warning) => warning.id.startsWith('route-lock-I1-locked-wire'));
    const endpoint = result.current.find((warning) => warning.id === 'ROUTE-LOCK-ENDPOINT-locked-wire');
    expect(collision).toEqual(
      expect.objectContaining({
        category: 'routing',
        focusType: 'edge',
        focusId: 'locked-wire',
        type: 'critical',
      })
    );
    expect(endpoint).toEqual(
      expect.objectContaining({
        category: 'routing',
        focusType: 'edge',
        focusId: 'locked-wire',
        ruleId: 'ROUTE-LOCK-ENDPOINT',
      })
    );
    act(() => clearCableRoutes());
  });

  it('should return empty warnings for empty nodes and edges', () => {
    const { result } = renderHook(() => useLiveValidation([], []));
    expect(result.current).toEqual([]);
  });

  it('should return empty warnings if nodes or edges are undefined', () => {
    // @ts-expect-error bewusst undefined für Robustheitstest übergeben
    const { result } = renderHook(() => useLiveValidation(undefined, undefined));
    expect(result.current).toEqual([]);
  });

  describe('Rule A5: Parallelschaltung inkompatibler Batterie-Chemien (AUTO-003)', () => {
    const battery = (id: string, chemistry: string): Node => ({
      id,
      type: 'battery',
      data: { label: `Batterie ${id}`, chemistry, capacity: 100 },
      position: { x: 0, y: 0 },
    });

    it('warnt kritisch bei AGM ‖ Gel auf einer Plus-Parallel-Kante', () => {
      const nodes = [battery('1', 'AGM'), battery('2', 'Gel')];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e1-2', source: '1', target: '2', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const warning = result.current.find((w) => w.id === 'battery-parallel-chemistry-e1-2');
      expect(warning).toEqual(
        expect.objectContaining({
          category: 'safety',
          type: 'critical',
          ruleId: 'AUTO-003-parallel-chemistry',
          measuredValue: 'AGM ‖ Gel',
        })
      );
    });

    it('LiFePO4 ‖ LiFePO4 bleibt zulässig (keine Chemie-Warnung)', () => {
      const nodes = [battery('1', 'LiFePO4'), battery('2', 'LiFePO4')];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e1-2', source: '1', target: '2', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges as never));
      expect(result.current.some((w) => w.id.startsWith('battery-parallel-chemistry'))).toBe(false);
    });

    it('Serien-Kante (plus↔minus) löst NICHT die Chemie-Regel aus (dafür A3)', () => {
      const nodes = [battery('1', 'AGM'), battery('2', 'Gel')];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e1-2', source: '1', target: '2', sourceHandle: 'plus', targetHandle: 'minus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      expect(result.current.some((w) => w.id === 'battery-parallel-chemistry-e1-2')).toBe(false);
    });

    it('warnt kritisch bei 12,8 V ‖ 25,6 V LiFePO4 auf einer Parallel-Kante', () => {
      const nodes: Node[] = [
        {
          id: '1',
          type: 'battery',
          data: { label: 'Aufbau 12V', chemistry: 'LiFePO4', nominalVoltage: 12.8, capacity: 100 },
          position: { x: 0, y: 0 },
        },
        {
          id: '2',
          type: 'battery',
          data: { label: 'Aufbau 24V', chemistry: 'LiFePO4', nominalVoltage: 25.6, capacity: 100 },
          position: { x: 200, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e1-2', source: '1', target: '2', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const warning = result.current.find((w) => w.id === 'battery-parallel-voltage-e1-2');
      expect(warning).toEqual(
        expect.objectContaining({
          category: 'safety',
          type: 'critical',
          ruleId: 'AUTO-003-parallel-voltage',
          measuredValue: '12.8 V ‖ 25.6 V',
        })
      );
    });

    it('erzeugt keine doppelte Chemie-Warnung bei direkter Batterie-zu-Batterie-Parallelkante', () => {
      const nodes = [battery('1', 'LiFePO4'), battery('2', 'AGM')];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e1-2', source: '1', target: '2', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const chemWarnings = plannerWarnings(result.current).filter(
        (w) => w.ruleId === 'AUTO-003-parallel-chemistry' || w.ruleId === 'BANK-MIXED-CHEMISTRY'
      );
      expect(chemWarnings).toHaveLength(1);
      expect(chemWarnings[0]).toEqual(
        expect.objectContaining({
          id: 'battery-parallel-chemistry-e1-2',
          category: 'safety',
          type: 'critical',
          ruleId: 'AUTO-003-parallel-chemistry',
        })
      );
    });

    it('warnt kritisch mit BANK-MIXED-CHEMISTRY bei deklarierter LiFePO4+AGM-Bank über Sammelschienen (ohne Duplikat)', () => {
      const nodes: Node[] = [
        {
          id: 'bat-lfp',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Aufbau LiFePO4',
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            capacity: 100,
            bmsContinuousCharge: 50,
            bmsContinuousDischarge: 100,
            bankId: 'haus-mix',
            bankTopology: 'parallel',
          },
        },
        {
          id: 'bat-agm',
          type: 'battery',
          position: { x: 0, y: 160 },
          data: {
            label: 'Aufbau AGM',
            chemistry: 'AGM',
            nominalVoltage: 12.8,
            capacity: 100,
            bmsContinuousCharge: 30,
            bmsContinuousDischarge: 80,
            bankId: 'haus-mix',
            bankTopology: 'parallel',
          },
        },
        {
          id: 'bus-plus',
          type: 'busbar',
          position: { x: 260, y: 80 },
          data: { label: 'Plus-Schiene', polarity: 'plus' },
        },
        {
          id: 'bus-minus',
          type: 'busbar',
          position: { x: 260, y: 220 },
          data: { label: 'Minus-Schiene', polarity: 'minus' },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e-lfp-p', source: 'bat-lfp', target: 'bus-plus', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'e-agm-p', source: 'bat-agm', target: 'bus-plus', sourceHandle: 'plus', targetHandle: 'plus' },
        {
          id: 'e-lfp-m',
          source: 'bat-lfp',
          target: 'bus-minus',
          sourceHandle: 'minus',
          targetHandle: 'minus',
        },
        {
          id: 'e-agm-m',
          source: 'bat-agm',
          target: 'bus-minus',
          sourceHandle: 'minus',
          targetHandle: 'minus',
        },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const chemWarnings = plannerWarnings(result.current).filter(
        (w) => w.ruleId === 'BANK-MIXED-CHEMISTRY' || w.ruleId === 'AUTO-003-parallel-chemistry'
      );
      expect(chemWarnings).toHaveLength(1);
      expect(chemWarnings[0]).toEqual(
        expect.objectContaining({
          id: 'battery-bank-mixed-chemistry-haus-mix',
          category: 'safety',
          type: 'critical',
          ruleId: 'BANK-MIXED-CHEMISTRY',
          focusType: 'node',
        })
      );
    });

    it('warnt kritisch mit AUTO-003-parallel-chemistry bei undeklariertem LiFePO4+AGM-Paar über Sammelschienen', () => {
      const nodes: Node[] = [
        {
          id: 'bat-lfp',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Aufbau LiFePO4', chemistry: 'LiFePO4', nominalVoltage: 12.8, capacity: 100 },
        },
        {
          id: 'bat-agm',
          type: 'battery',
          position: { x: 0, y: 160 },
          data: { label: 'Aufbau AGM', chemistry: 'AGM', nominalVoltage: 12.8, capacity: 100 },
        },
        {
          id: 'bus-plus',
          type: 'busbar',
          position: { x: 260, y: 80 },
          data: { label: 'Plus-Schiene', polarity: 'plus' },
        },
        {
          id: 'bus-minus',
          type: 'busbar',
          position: { x: 260, y: 220 },
          data: { label: 'Minus-Schiene', polarity: 'minus' },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e-lfp-p', source: 'bat-lfp', target: 'bus-plus', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'e-agm-p', source: 'bat-agm', target: 'bus-plus', sourceHandle: 'plus', targetHandle: 'plus' },
        {
          id: 'e-lfp-m',
          source: 'bat-lfp',
          target: 'bus-minus',
          sourceHandle: 'minus',
          targetHandle: 'minus',
        },
        {
          id: 'e-agm-m',
          source: 'bat-agm',
          target: 'bus-minus',
          sourceHandle: 'minus',
          targetHandle: 'minus',
        },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const chemWarnings = plannerWarnings(result.current).filter(
        (w) => w.ruleId === 'AUTO-003-parallel-chemistry' || w.ruleId === 'BANK-MIXED-CHEMISTRY'
      );
      expect(chemWarnings).toHaveLength(1);
      expect(chemWarnings[0]).toEqual(
        expect.objectContaining({
          category: 'safety',
          type: 'critical',
          ruleId: 'AUTO-003-parallel-chemistry',
          measuredValue: 'AGM ‖ LiFePO4',
        })
      );
    });

    it('erzeugt keine Chemie-Warnung für Starter-AGM + Aufbau-LiFePO4 entkoppelt über DC-DC-Ladebooster', () => {
      const nodes: Node[] = [
        {
          id: 'bat-start',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Starterbatterie',
            role: 'starter',
            chemistry: 'AGM',
            nominalVoltage: 12,
            capacity: 90,
          },
        },
        {
          id: 'dcdc',
          type: 'dcdcCharger',
          position: { x: 240, y: 0 },
          data: { label: 'Ladebooster 30 A', amps: 30 },
        },
        {
          id: 'bat-house',
          type: 'battery',
          position: { x: 480, y: 0 },
          data: {
            label: 'Aufbaubatterie',
            role: 'house',
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            capacity: 100,
          },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        {
          id: 'e-start-dcdc',
          source: 'bat-start',
          target: 'dcdc',
          sourceHandle: 'plus',
          targetHandle: 'in-plus',
        },
        {
          id: 'e-dcdc-house',
          source: 'dcdc',
          target: 'bat-house',
          sourceHandle: 'out-plus',
          targetHandle: 'plus',
        },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const chemWarnings = plannerWarnings(result.current).filter(
        (w) => w.ruleId === 'AUTO-003-parallel-chemistry' || w.ruleId === 'BANK-MIXED-CHEMISTRY'
      );
      expect(chemWarnings).toEqual([]);
    });
  });

  describe('Rule A6: MPPT-Voc-Fenster bei Kälte (ELE-007)', () => {
    const panel = (id: string, data: Record<string, unknown>): Node => ({
      id,
      type: 'solar',
      data,
      position: { x: 0, y: 0 },
    });

    it('warnt kritisch, wenn Kalt-Voc des Strings das Regler-Fenster überschreitet', () => {
      // 2 × 22 V STC in Serie; TK −0,35 %/K, T_min −20 °C → 2 · 22 · 1,1575 ≈ 50,9 V.
      const nodes = [
        panel('p1', { label: 'Panel 1', watts: 100, voc: 22 }),
        panel('p2', { label: 'Panel 2', watts: 100, voc: 22 }),
        {
          id: 'm',
          type: 'mpptController',
          data: { label: 'MPPT', amps: 20, maxPvVoltage: 50 },
          position: { x: 0, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 's-p1-p2', source: 'p1', target: 'p2' }, // Serie
        { id: 's-p2-m', source: 'p2', target: 'm' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const warning = result.current.find((w) => w.id === 'solar-voc-window-m');
      expect(warning).toEqual(
        expect.objectContaining({
          category: 'safety',
          type: 'critical',
          ruleId: 'ELE-007-voc-window',
          measuredValue: textContaining('51 V'),
        })
      );
    });

    it('warnt kritisch bei Kalt-Voc-Überschreitung auch über PV-Combiner-Sammelschienen (busbar)', () => {
      // 2 × 45 V STC in Serie; TK −0,35 %/K, T_min −20 °C → 2 · 45 · 1,1575 = 104,175 V > 75 V.
      const nodes: Node[] = [
        panel('p1', { label: 'Panel 1', watts: 200, voc: 45, vmp: 37, isc: 6, tempCoefficient: -0.0035 }),
        panel('p2', { label: 'Panel 2', watts: 200, voc: 45, vmp: 37, isc: 6, tempCoefficient: -0.0035 }),
        { id: 'pv-bus-p', type: 'busbar', data: { label: 'PV Plus-Schiene' }, position: { x: 100, y: 0 } },
        { id: 'pv-bus-m', type: 'busbar', data: { label: 'PV Minus-Schiene' }, position: { x: 100, y: 80 } },
        {
          id: 'm',
          type: 'mpptController',
          data: { label: 'SmartSolar 75/15', amps: 15, maxPvVoltage: 75, maxPvIsc: 15 },
          position: { x: 200, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 's-p1-p2', source: 'p1', target: 'p2', sourceHandle: 'plus', targetHandle: 'minus' },
        { id: 'p2-bus', source: 'p2', target: 'pv-bus-p', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'p1-bus', source: 'p1', target: 'pv-bus-m', sourceHandle: 'minus', targetHandle: 'minus' },
        { id: 'bus-mp', source: 'pv-bus-p', target: 'm', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'bus-mm', source: 'pv-bus-m', target: 'm', sourceHandle: 'minus', targetHandle: 'minus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const warning = result.current.find((w) => w.id === 'solar-voc-window-m');
      expect(warning).toEqual(
        expect.objectContaining({
          category: 'safety',
          type: 'critical',
          ruleId: 'ELE-007-voc-window',
          measuredValue: textContaining('104 V'),
        })
      );
    });

    it('warnt kritisch bei kombiniertem Isc über maxPvIsc auch über fusedBusbar-Combiner (2s2p)', () => {
      const p = (id: string): Node =>
        panel(id, { label: `Panel ${id}`, watts: 175, vmp: 19.4, voc: 23.7, isc: 9.89 });
      const nodes: Node[] = [
        p('p1'),
        p('p2'),
        p('p3'),
        p('p4'),
        { id: 'comb', type: 'fusedBusbar', data: { label: 'PV Combiner' }, position: { x: 100, y: 0 } },
        {
          id: 'm1',
          type: 'mpptController',
          data: { label: 'SmartSolar 75/15', amps: 15, maxPvVoltage: 75, maxPvIsc: 15 },
          position: { x: 200, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 's1', source: 'p1', target: 'p2', sourceHandle: 'plus', targetHandle: 'minus' },
        { id: 's2', source: 'p3', target: 'p4', sourceHandle: 'plus', targetHandle: 'minus' },
        { id: 'c1', source: 'p2', target: 'comb', sourceHandle: 'plus', targetHandle: 'slot1_plus' },
        { id: 'c2', source: 'p4', target: 'comb', sourceHandle: 'plus', targetHandle: 'slot2_plus' },
        { id: 'out-p', source: 'comb', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const iscWarning = result.current.find((w) => w.ruleId === 'ELE-007-isc-limit');
      expect(iscWarning).toEqual(
        expect.objectContaining({
          category: 'safety',
          type: 'critical',
          focusId: 'm1',
        })
      );
      expect(iscWarning?.measuredValue).toContain('19,8 A');
      // 2s2p bleibt bei ~54,9 V Kalt-Voc (< 75 V) -> keine fälschliche 4s1p-Überspannungswarnung
      expect(result.current.some((w) => w.ruleId === 'ELE-007-voc-window')).toBe(false);
    });

    it('bleibt still, wenn Kalt-Voc im Fenster liegt', () => {
      const nodes = [
        panel('p1', { label: 'Panel 1', watts: 100, voc: 22 }),
        {
          id: 'm',
          type: 'mpptController',
          data: { label: 'MPPT', amps: 20, maxPvVoltage: 60 },
          position: { x: 0, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [{ id: 's-p1-m', source: 'p1', target: 'm' }];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      expect(result.current.some((w) => w.id === 'solar-voc-window-m')).toBe(false);
    });

    it('nennt bei fehlendem maxPvVoltage die Auslegungstemperatur −20 °C (nicht −10 °C)', () => {
      const nodes: Node[] = [
        {
          id: 'm',
          type: 'mpptController',
          data: { label: 'MPPT', amps: 20 },
          position: { x: 0, y: 0 },
        },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, []));
      const warning = result.current.find((w) => w.id === 'solar-voc-window-unknown-m');
      expect(warning?.message).toContain('-20');
      expect(warning?.message).not.toContain('-10');
    });

    it('fordert fehlende Voc-Datenblattwerte als Hinweis an (nicht still schätzen)', () => {
      const nodes = [
        panel('p1', { label: 'Panel 1', watts: 100 }), // ohne voc
        {
          id: 'm',
          type: 'mpptController',
          data: { label: 'MPPT', amps: 20, maxPvVoltage: 50 },
          position: { x: 0, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [{ id: 's-p1-m', source: 'p1', target: 'm' }];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const warning = result.current.find((w) => w.id === 'solar-voc-missing-m');
      expect(warning).toEqual(
        expect.objectContaining({
          type: 'info',
          ruleId: 'ELE-007-voc-missing-data',
        })
      );
    });

    it('ohne maxPvVoltage am Regler ist das Eingangsfenster UNBEWERTET (nicht still „ok“)', () => {
      // AUDIT ELE-008: Vorher endete die Schleife hier mit `return` — der
      // „Voc fehlt“-Hinweis im else-Zweig war für genau diesen Fall
      // unerreichbar, und ein MPPT-String ohne Eingangsfenster blieb stumm.
      const nodes = [
        panel('p1', { label: 'Panel 1', watts: 100, voc: 40 }),
        { id: 'm', type: 'mpptController', data: { label: 'MPPT', amps: 20 }, position: { x: 0, y: 0 } },
      ];
      const edges: Edge<CableEdgeData>[] = [{ id: 's-p1-m', source: 'p1', target: 'm' }];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const unknown = result.current.find((w) => w.ruleId === 'ELE-007-voc-window-unknown');
      expect(unknown).toBeDefined();
      expect(unknown!.type).toBe('warning');
      expect(unknown!.measuredValue).toContain('fehlt');
      // Keine Falschmeldung: es wird kein Fensterverstoß behauptet.
      expect(result.current.some((w) => w.ruleId === 'ELE-007-voc-window')).toBe(false);
    });

    it('2s2p mit vier 175-W-Modulen an SmartSolar 100/50 (24-V-Bank) besteht Kalt-Voc, Isc und Startspannung', () => {
      const p175 = (id: string): Node =>
        panel(id, {
          label: `Panel ${id}`,
          watts: 175,
          vmp: 19.4,
          voltage: 19.4,
          amps: 9.03,
          voc: 23.7,
          isc: 9.89,
          tempCoefficient: -0.0035,
        });
      const nodes: Node[] = [
        p175('p1'),
        p175('p2'),
        p175('p3'),
        p175('p4'),
        {
          id: 'm1',
          type: 'mpptController',
          data: {
            label: 'Victron SmartSolar MPPT 100/50',
            amps: 50,
            maxPvVoltage: 100,
            maxPvIsc: 60,
            startupVoltageOffset: 5,
          },
          position: { x: 200, y: 0 },
        },
        {
          id: 'b1',
          type: 'battery',
          data: { label: '24V LiFePO4', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 25.6 },
          position: { x: 400, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 's1', source: 'p1', target: 'p2', sourceHandle: 'plus', targetHandle: 'minus' },
        { id: 's2', source: 'p3', target: 'p4', sourceHandle: 'plus', targetHandle: 'minus' },
        { id: 'par-p', source: 'p2', target: 'p4', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'par-m', source: 'p1', target: 'p3', sourceHandle: 'minus', targetHandle: 'minus' },
        { id: 'm-p', source: 'p4', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'm-m', source: 'p3', target: 'm1', sourceHandle: 'minus', targetHandle: 'minus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const solarRules = new Set([
        'ELE-007-voc-window',
        'ELE-007-isc-limit',
        'ELE-007-isc-limit-unknown',
        'ELE-007-startup-voltage',
        'ELE-007-parallel-mismatch',
        'ELE-007-solar-topology-ambiguous',
        'ELE-007-mppt-power-overload',
      ]);
      expect(result.current.filter((w) => solarRules.has(w.ruleId ?? ''))).toEqual([]);
    });

    it('warnt bei fehlender Startspannung (12-V-Panel an 24-V- und 48-V-Batteriebank)', () => {
      for (const nominalVoltage of [25.6, 51.2]) {
        const nodes: Node[] = [
          panel('p1', { label: '175W Panel', watts: 175, vmp: 19.4, voc: 23.7, isc: 9.89 }),
          {
            id: 'm1',
            type: 'mpptController',
            data: { label: 'MPPT 100/50', amps: 50, maxPvVoltage: 100, maxPvIsc: 60 },
            position: { x: 200, y: 0 },
          },
          {
            id: 'b1',
            type: 'battery',
            data: { label: `${nominalVoltage}V Bank`, capacity: 200, chemistry: 'LiFePO4', nominalVoltage },
            position: { x: 400, y: 0 },
          },
        ];
        const edges: Edge<CableEdgeData>[] = [
          { id: 'e1', source: 'p1', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
        ];
        const { result } = renderHook(() => useLiveValidation(nodes, edges));
        const startup = result.current.find((w) => w.ruleId === 'ELE-007-startup-voltage');
        expect(startup).toEqual(
          expect.objectContaining({
            category: 'topology',
            type: 'warning',
            focusId: 'm1',
          })
        );
        expect(startup?.message).toContain('Serie');
      }
    });

    it('warnt kritisch, wenn kombinierter paralleler Isc maxPvIsc überschreitet', () => {
      const p = (id: string): Node =>
        panel(id, { label: `Panel ${id}`, watts: 175, vmp: 19.4, voc: 23.7, isc: 9.89 });
      const nodes: Node[] = [
        p('p1'),
        p('p2'),
        p('p3'),
        p('p4'),
        {
          id: 'm1',
          type: 'mpptController',
          data: { label: 'SmartSolar 75/15', amps: 15, maxPvVoltage: 75, maxPvIsc: 15 },
          position: { x: 200, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e1', source: 'p1', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'e2', source: 'p2', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'e3', source: 'p3', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'e4', source: 'p4', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const iscWarning = result.current.find((w) => w.ruleId === 'ELE-007-isc-limit');
      expect(iscWarning).toEqual(
        expect.objectContaining({
          category: 'safety',
          type: 'critical',
          focusId: 'm1',
        })
      );
      expect(iscWarning?.measuredValue).toContain('39,6 A');
    });

    it('meldet MPPT-Isc-Überschreitung kritisch nach 400-W-Upgrade und warnt bei Altplan mit Isc < Imp', () => {
      // 1) Nach 400-W-Upgrade (isc geleert): Isc = 1,25 * 21,1 A = 26,375 A > 20 A maxPvIsc
      const upgradedNodes: Node[] = [
        panel('p-upgraded', { label: 'Solar 400W', watts: 400, vmp: 19.0, amps: 21.1 }),
        {
          id: 'm1',
          type: 'mpptController',
          data: { label: 'MPPT 20A Isc', amps: 30, maxPvVoltage: 100, maxPvIsc: 20 },
          position: { x: 200, y: 0 },
        },
      ];
      const upgradedEdges: Edge<CableEdgeData>[] = [
        { id: 'e1', source: 'p-upgraded', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      const { result: upgradedResult } = renderHook(() => useLiveValidation(upgradedNodes, upgradedEdges));
      const upgradedIscLimit = upgradedResult.current.find((w) => w.ruleId === 'ELE-007-isc-limit');
      expect(upgradedIscLimit).toEqual(
        expect.objectContaining({
          category: 'safety',
          type: 'critical',
          focusId: 'm1',
        })
      );
      expect(upgradedResult.current.some((w) => w.ruleId === 'ELE-007-isc-implausible')).toBe(false);

      // 2) Altplan mit veraltetem isc: 6.61 < amps: 21.1: Selbstheilung schlägt trotzdem auf maxPvIsc an + Datenblatt-Warnung
      const legacyNodes: Node[] = [
        panel('p-legacy', { label: 'Altplan 400W', watts: 400, vmp: 19.0, amps: 21.1, isc: 6.61 }),
        {
          id: 'm1',
          type: 'mpptController',
          data: { label: 'MPPT 20A Isc', amps: 30, maxPvVoltage: 100, maxPvIsc: 20 },
          position: { x: 200, y: 0 },
        },
      ];
      const legacyEdges: Edge<CableEdgeData>[] = [
        { id: 'e1', source: 'p-legacy', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      const { result: legacyResult } = renderHook(() => useLiveValidation(legacyNodes, legacyEdges));
      const legacyIscLimit = legacyResult.current.find((w) => w.ruleId === 'ELE-007-isc-limit');
      expect(legacyIscLimit).toEqual(
        expect.objectContaining({
          category: 'safety',
          type: 'critical',
          focusId: 'm1',
        })
      );
      const implausibleWarning = legacyResult.current.find((w) => w.ruleId === 'ELE-007-isc-implausible');
      expect(implausibleWarning).toEqual(
        expect.objectContaining({
          category: 'estimation',
          type: 'warning',
          focusId: 'p-legacy',
          focusType: 'node',
        })
      );
      expect(implausibleWarning?.message).toContain('Datenblatt');
    });

    it('warnt bei Widerspruch zwischen Solarleistung und Spannung × Strom, nicht aber bei Datenblatt-Rundung', () => {
      // 1) Reales Datenblatt (Victron 175 W: 19,4 V × 9,03 A = 175,18 W) → keine Warnung
      const coherentNodes: Node[] = [
        panel('p-ok', { label: 'Solar 175W', watts: 175, vmp: 19.4, amps: 9.03, voc: 23.7, isc: 9.89 }),
      ];
      const { result: coherentResult } = renderHook(() => useLiveValidation(coherentNodes, []));
      expect(coherentResult.current.some((w) => w.ruleId === 'ELE-007-solar-power-mismatch')).toBe(false);

      // 2) Altplan mit veralteter Leistung nach Spannungsänderung (175 W bei 36 V × 9,03 A ≈ 325 W) → Warnung
      const mismatchedNodes: Node[] = [
        panel('p-mismatch', { label: 'Solar Altplan', watts: 175, vmp: 36, amps: 9.03 }),
      ];
      const { result: mismatchResult } = renderHook(() => useLiveValidation(mismatchedNodes, []));
      const mismatchWarning = mismatchResult.current.find((w) => w.ruleId === 'ELE-007-solar-power-mismatch');
      expect(mismatchWarning).toEqual(
        expect.objectContaining({
          id: 'solar-power-mismatch-p-mismatch',
          category: 'estimation',
          type: 'warning',
          focusId: 'p-mismatch',
          focusType: 'node',
        })
      );
      expect(mismatchWarning?.message).toContain('175 W');
      expect(mismatchWarning?.message).toContain('325 W');
      expect(mismatchWarning?.message).toContain('Inspektor');
    });

    it('meldet fehlendes maxPvIsc am benutzerdefinierten MPPT als unbewertet (ELE-007-isc-limit-unknown)', () => {
      const nodes: Node[] = [
        panel('p1', { label: 'Panel 1', watts: 175, vmp: 19.4, voc: 23.7, isc: 9.89 }),
        {
          id: 'm1',
          type: 'mpptController',
          data: { label: 'Custom MPPT', amps: 30, maxPvVoltage: 100 },
          position: { x: 200, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e1', source: 'p1', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const unknownIsc = result.current.find((w) => w.ruleId === 'ELE-007-isc-limit-unknown');
      expect(unknownIsc).toEqual(
        expect.objectContaining({
          category: 'estimation',
          type: 'warning',
          focusId: 'm1',
        })
      );
      expect(result.current.some((w) => w.ruleId === 'ELE-007-isc-limit')).toBe(false);
    });

    it('meldet ungleiche parallele Strings (2s parallel zu 1s) als Topologie-Warnung', () => {
      const p = (id: string): Node =>
        panel(id, { label: `Panel ${id}`, watts: 175, vmp: 19.4, voc: 23.7, isc: 9.89 });
      const nodes: Node[] = [
        p('p1'),
        p('p2'),
        p('p3'),
        {
          id: 'm1',
          type: 'mpptController',
          data: { label: 'MPPT 100/50', amps: 50, maxPvVoltage: 100, maxPvIsc: 60 },
          position: { x: 200, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 's1', source: 'p1', target: 'p2', sourceHandle: 'plus', targetHandle: 'minus' },
        { id: 'e1', source: 'p2', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'e2', source: 'p3', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const mismatch = result.current.find((w) => w.ruleId === 'ELE-007-parallel-mismatch');
      expect(mismatch).toEqual(
        expect.objectContaining({
          category: 'topology',
          type: 'warning',
          focusId: 'm1',
        })
      );
    });

    it('meldet Solar↔Solar-Kanten ohne Handle-IDs als Schätz-Warnung (ELE-007-solar-topology-ambiguous)', () => {
      const nodes: Node[] = [
        panel('p1', { label: 'Panel 1', watts: 175, vmp: 19.4, voc: 23.7, isc: 9.89 }),
        panel('p2', { label: 'Panel 2', watts: 175, vmp: 19.4, voc: 23.7, isc: 9.89 }),
        {
          id: 'm1',
          type: 'mpptController',
          data: { label: 'MPPT 100/50', amps: 50, maxPvVoltage: 100, maxPvIsc: 60 },
          position: { x: 200, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e-amb', source: 'p1', target: 'p2' },
        { id: 'e-m', source: 'p2', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const amb = result.current.find((w) => w.ruleId === 'ELE-007-solar-topology-ambiguous');
      expect(amb).toEqual(
        expect.objectContaining({
          category: 'estimation',
          type: 'warning',
          focusId: 'e-amb',
        })
      );
    });

    it('Rule B prüft jeden MPPT gegen sein eigenes angeschlossenes Solarfeld (nicht nur global)', () => {
      // m1 (15 A @ 12,8 V = 192 W) bekommt 400 W → überlastet;
      // m2 (50 A @ 12,8 V = 640 W) bekommt 100 W → ok.
      // Global wären 500 W <= 832 W (früher still!).
      const nodes: Node[] = [
        panel('p1', { label: '400W', watts: 400, vmp: 20, voc: 24, isc: 10 }),
        panel('p2', { label: '100W', watts: 100, vmp: 20, voc: 24, isc: 5 }),
        {
          id: 'm1',
          type: 'mpptController',
          data: { label: 'MPPT Klein', amps: 15, maxPvVoltage: 75, maxPvIsc: 15 },
          position: { x: 200, y: 0 },
        },
        {
          id: 'm2',
          type: 'mpptController',
          data: { label: 'MPPT Groß', amps: 50, maxPvVoltage: 100, maxPvIsc: 60 },
          position: { x: 200, y: 120 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e1', source: 'p1', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'e2', source: 'p2', target: 'm2', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const overloads = result.current.filter((w) => w.ruleId === 'ELE-007-mppt-power-overload');
      expect(overloads).toHaveLength(1);
      expect(overloads[0]?.focusId).toBe('m1');
    });

    it('wertet roofSolar mit vmp=36 V für 24-V-MPPT-Startspannung statt 18-V-Fallback aus', () => {
      const nodes: Node[] = [
        {
          id: 'b24',
          type: 'battery',
          data: { label: '24V Bank', capacity: 100, nominalVoltage: 24, chemistry: 'LiFePO4' },
          position: { x: 0, y: 0 },
        },
        {
          id: 'rs1',
          type: 'roofSolar',
          data: { label: 'Dachpanel 36V', watts: 360, vmp: 36, voc: 43, isc: 10.5 },
          position: { x: 0, y: 100 },
        },
        {
          id: 'm1',
          type: 'mpptController',
          data: { label: 'MPPT 100/30', amps: 30, maxPvVoltage: 100, maxPvIsc: 35, startupVoltageOffset: 5 },
          position: { x: 200, y: 100 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e1', source: 'rs1', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus' },
        { id: 'e2', source: 'm1', target: 'b24', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      expect(result.current.find((w) => w.ruleId === 'ELE-007-startup-voltage')).toBeUndefined();
    });

    it('löst MPPT-Startspannung und -Leistungsgrenze auf einer 12-V-Starterinsel im 51,2-V-Aufbauplan korrekt auf', () => {
      const makeDualVoltagePlan = (panelWatts: number, panelIsc: number) => {
        const nodes: Node[] = [
          {
            id: 'house-48',
            type: 'battery',
            data: {
              label: '48V Aufbaubank',
              capacity: 100,
              nominalVoltage: 51.2,
              chemistry: 'LiFePO4',
              role: 'house',
            },
            position: { x: 400, y: 0 },
          },
          {
            id: 'starter-12',
            type: 'battery',
            data: {
              label: '12V Starterbatterie',
              capacity: 90,
              nominalVoltage: 12,
              chemistry: 'AGM',
              role: 'starter',
            },
            position: { x: 0, y: 0 },
          },
          {
            id: 'mppt-12',
            type: 'mpptController',
            data: { label: 'Starter-MPPT 75/10', amps: 10, maxPvVoltage: 75, maxPvIsc: 15 },
            position: { x: 0, y: 140 },
          },
          panel('pv-12', {
            label: `${panelWatts}W Panel`,
            watts: panelWatts,
            vmp: 18,
            voc: 22,
            isc: panelIsc,
          }),
        ];
        const edges: Edge<CableEdgeData>[] = [
          { id: 'e-pv', source: 'pv-12', target: 'mppt-12', sourceHandle: 'plus', targetHandle: 'pv_plus' },
          {
            id: 'e-bat',
            source: 'mppt-12',
            target: 'starter-12',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V', length: 1, crossSection: 4 },
          },
        ];
        return { nodes, edges };
      };

      // 100 W Panel (Vmp 18 V >= 12 V + 5 V = 17 V; 100 W <= 10 A * 12 V = 120 W): weder Startspannungs- noch Überlastwarnung
      const okPlan = makeDualVoltagePlan(100, 6);
      const okResult = renderHook(() => useLiveValidation(okPlan.nodes, okPlan.edges)).result;
      expect(okResult.current.find((w) => w.ruleId === 'ELE-007-startup-voltage')).toBeUndefined();
      expect(okResult.current.find((w) => w.ruleId === 'ELE-007-mppt-power-overload')).toBeUndefined();

      // 200 W Panel an 10-A-MPPT auf 12-V-Insel: Überlast bei 120 W statt 512 W
      const overloadPlan = makeDualVoltagePlan(200, 11);
      const overloadResult = renderHook(() =>
        useLiveValidation(overloadPlan.nodes, overloadPlan.edges)
      ).result;
      expect(overloadResult.current.find((w) => w.ruleId === 'ELE-007-startup-voltage')).toBeUndefined();
      const overload = overloadResult.current.find((w) => w.ruleId === 'ELE-007-mppt-power-overload');
      expect(overload).toBeDefined();
      expect(overload?.expectedValue).toBe('max. ~120 W');
    });

    it('erfindet bei Spannungskonflikt auf der MPPT-Insel keine Startspannungs- oder Überlastwarnung über globale Spannung (Regel M)', () => {
      const nodes: Node[] = [
        {
          id: 'b12',
          type: 'battery',
          data: { label: '12V', capacity: 100, nominalVoltage: 12, chemistry: 'AGM', role: 'house' },
          position: { x: 0, y: 0 },
        },
        {
          id: 'b24',
          type: 'battery',
          data: { label: '24V', capacity: 100, nominalVoltage: 24, chemistry: 'AGM', role: 'house' },
          position: { x: 0, y: 120 },
        },
        { id: 'bus', type: 'busbar', data: { label: 'Plus' }, position: { x: 200, y: 60 } },
        {
          id: 'mppt-conflict',
          type: 'mpptController',
          data: { label: 'MPPT', amps: 10, maxPvVoltage: 75, maxPvIsc: 15 },
          position: { x: 200, y: 200 },
        },
        panel('pv-c', { label: '200W Panel', watts: 200, vmp: 18, voc: 22, isc: 11 }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        {
          id: 'e-12',
          source: 'b12',
          target: 'bus',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V' },
        },
        {
          id: 'e-24',
          source: 'b24',
          target: 'bus',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V' },
        },
        {
          id: 'e-mppt',
          source: 'mppt-conflict',
          target: 'bus',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V' },
        },
        {
          id: 'e-pv',
          source: 'pv-c',
          target: 'mppt-conflict',
          sourceHandle: 'plus',
          targetHandle: 'pv_plus',
        },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      expect(result.current.find((w) => w.ruleId === 'ELE-007-startup-voltage')).toBeUndefined();
      expect(result.current.find((w) => w.ruleId === 'ELE-007-mppt-power-overload')).toBeUndefined();
    });
  });

  describe('Quellschutz (0,2-m-Regel) — Engine-Regel AMP-003 statt Planer-Regel', () => {
    /**
     * Die Planer-Regel „missing-fuse-*“ ist entfernt. Die 0,2-m-Regel steht in
     * der Regelmatrix der Engine (`AMP-003`) und rechnet dort mit Länge,
     * Querschnitt, Domäne und Schutzorgan. Diese Tests halten die Übergabe
     * fest — inklusive der Zusage, dass KEINE zweite Implementierung derselben
     * Aussage danebensteht: ohne die frühere Doppelmeldung „Quellschutz fehlt“
     * und ohne Engines Befund zu wiederholen.
     */
    const battery: Node = {
      id: 'b',
      type: 'battery',
      data: { label: 'Batterie', capacity: 100, chemistry: 'LiFePO4', internalResistanceMilliOhm: 15 },
      position: { x: 0, y: 0 },
    };
    const consumer: Node = {
      id: 'c',
      type: 'consumer',
      data: { label: 'Kühli', watts: 60 },
      position: { x: 100, y: 0 },
    };
    const cable = (data: Record<string, unknown>): Edge<CableEdgeData>[] => [
      { id: 'e1', source: 'b', target: 'c', sourceHandle: 'plus', targetHandle: 'plus', data },
    ];

    it('meldet 2 m ungeschützte Leitung ab der Quelle als kritischen Befund', () => {
      const { result } = renderHook(() =>
        useLiveValidation([battery, consumer], cable({ crossSection: 2.5, length: 2 }))
      );

      const warning = result.current.find((w) => w.ruleId === 'AMP-003-source-protection-position');
      expect(warning).toEqual(
        expect.objectContaining({
          category: 'safety',
          type: 'critical',
          focusId: 'e1',
          focusType: 'edge',
          measuredValue: '2',
          expectedValue: '0,2',
          unit: 'm',
        })
      );
      expect(warning!.message).toContain('ohne Schutzorgan');
      // Abhilfe kommt als fertiger Vorschlag aus dem Ereignis (kein zweiter Textpfad).
      expect(warning!.remedy).toContain('Sicherung');
      expect(warning!.source).toContain('ISO 13297:2020 Clause 12.1');
      expect(warning!.source).toContain('Planerinterne Planungsvorgabe 0,2 m');
    });

    it('meldet dieselbe Aussage nicht mehr unter der alten Planer-ID', () => {
      const { result } = renderHook(() =>
        useLiveValidation([battery, consumer], cable({ crossSection: 2.5, length: 2 }))
      );
      expect(result.current.filter((w) => w.id.startsWith('missing-fuse'))).toEqual([]);
    });

    it('meldet mit Sicherung keine AMP-003-Verletzung (ohne Länge keine erfundene)', () => {
      const { result } = renderHook(() =>
        useLiveValidation([battery, consumer], cable({ crossSection: 2.5, length: 2, fuseSize: 10 }))
      );
      const violations = result.current.filter(
        (w) => w.ruleId === 'AMP-003-source-protection-position' && w.type !== 'info'
      );
      expect(violations).toEqual([]);
    });

    it('ohne Querschnitt und Länge bleibt die ungeschützte Länge „nicht entscheidbar“', () => {
      // Die Engine erfindet keine Länge: Ohne Eingaben und ohne verschiedene Knotenpositionen
      // ist der 0,2-m-Vergleich nicht führbar — der Befund ist ein Hinweis auf die Lücke.
      const stackedConsumer = { ...consumer, position: { ...battery.position } };
      const { result } = renderHook(() => useLiveValidation([battery, stackedConsumer], cable({})));
      const gap = result.current.find(
        (w) => w.ruleId === 'AMP-003-source-protection-position' && w.type === 'info'
      );
      expect(gap).toBeDefined();
      expect(gap!.unverified).toBe(true);
    });
  });

  describe('Rule B: Overloaded Solar Regulator', () => {
    it('should generate warning if total solar watts exceeds MPPT capacity', () => {
      const nodes: Node[] = [
        { id: '1', type: 'solar', data: { watts: 400 }, position: { x: 0, y: 0 } },
        { id: '2', type: 'solar', data: { watts: 400 }, position: { x: 0, y: 0 } },
        {
          id: '3',
          type: 'mpptController',
          // maxPvVoltage gesetzt: hier geht es um die Leistungs-Regel, nicht um
          // das (separat geprüfte) Eingangsfenster.
          data: { amps: 30, maxPvVoltage: 100 },
          position: { x: 100, y: 0 },
        }, // MPPT capacity = 30 * 12 / 0.85 = ~423.5W
      ];

      const { result } = renderHook(() => useLiveValidation(nodes, []));
      const warnings = plannerWarnings(result.current);

      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toEqual(
        expect.objectContaining({
          id: 'solar-overload',
          category: 'estimation',
          type: 'warning',
          message: textContaining('Solarregler unterdimensioniert'),
        })
      );
    });

    it('should not generate warning if total solar watts is within MPPT capacity', () => {
      const nodes: Node[] = [
        { id: '1', type: 'solar', data: { watts: 100 }, position: { x: 0, y: 0 } },
        { id: '2', type: 'solar', data: { watts: 100 }, position: { x: 0, y: 0 } },
        {
          id: '3',
          type: 'mpptController',
          data: { amps: 30, maxPvVoltage: 100 },
          position: { x: 100, y: 0 },
        }, // MPPT capacity = 30 * 12 / 0.85 = ~423.5W
      ];

      const { result } = renderHook(() => useLiveValidation(nodes, []));
      expect(plannerWarnings(result.current)).toEqual([]);
    });
  });

  describe('Energiebilanz — Engine-Regel PWR-001 statt Planer-Regel „battery-capacity“', () => {
    /**
     * Die Planer-Regel „battery-capacity“ ist entfernt: Tagesbedarf gegen
     * nutzbare Kapazität rechnet die Engine (Peukert-gewichtet, mit
     * Datenblattfeldern aus `lib/peukert.ts`). Sie ist eine
     * Verfügbarkeitsaussage (EFFICIENCY_WARNING), keine Personengefahr —
     * deshalb erscheint sie als Warnung, nicht als kritischer Befund.
     */
    it('meldet knappe Kapazität als Warnung der Engine', () => {
      const nodes: Node[] = [
        { id: '1', type: 'battery', data: { capacity: 100 }, position: { x: 0, y: 0 } },
        { id: '2', type: 'consumer', data: { watts: 300, hours: 5 }, position: { x: 100, y: 0 } },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, []));

      const warning = result.current.find((w) => w.ruleId === 'PWR-001-energy-balance');
      expect(warning).toEqual(
        expect.objectContaining({
          category: 'estimation',
          type: 'warning',
          unit: 'Ah',
          measuredValue: '117,19',
          expectedValue: '90',
        })
      );
      expect(warning!.message).toContain('Energiebilanz');
    });

    it('bleibt still, wenn die nutzbare Kapazität den Tagesbedarf deckt', () => {
      const nodes: Node[] = [
        { id: '1', type: 'battery', data: { capacity: 150 }, position: { x: 0, y: 0 } },
        { id: '2', type: 'consumer', data: { watts: 300, hours: 5 }, position: { x: 100, y: 0 } },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, []));
      expect(result.current.filter((w) => w.ruleId === 'PWR-001-energy-balance')).toEqual([]);
    });

    it('meldet fehlende Verbrauchsangaben als „nicht entscheidbar“, nicht als Pass', () => {
      const nodes: Node[] = [
        { id: '1', type: 'battery', data: { capacity: 50 }, position: { x: 0, y: 0 } },
        { id: '2', type: 'consumer', data: { watts: 300 }, position: { x: 100, y: 0 } },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, []));

      const gap = result.current.find((w) => w.ruleId === 'PWR-001-energy-balance');
      expect(gap?.type).toBe('info');
      expect(gap?.unverified).toBe(true);
      expect(gap?.focusId).toBe('2');
      expect(gap?.message).toContain('Nutzungsdauer');
    });
  });

  describe('Rule E: DC-DC Charger Connection', () => {
    it('should warn if dcdcCharger is missing input or output', () => {
      const nodes: Node[] = [
        { id: '1', type: 'dcdcCharger', data: { label: 'Booster' }, position: { x: 0, y: 0 } },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, []));
      const warnings = plannerWarnings(result.current);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]!.id).toBe('dcdc-unconnected-1');
    });

    it('should not warn if dcdcCharger has input and output', () => {
      const nodes: Node[] = [
        { id: '1', type: 'battery', data: {}, position: { x: 0, y: 0 } },
        { id: '2', type: 'dcdcCharger', data: {}, position: { x: 0, y: 0 } },
        { id: '3', type: 'battery', data: {}, position: { x: 0, y: 0 } },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e1', source: '1', target: '2', data: {} },
        { id: 'e2', source: '2', target: '3', data: {} },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      expect(result.current.filter((w) => w.id.includes('dcdc-unconnected'))).toHaveLength(0);
    });
  });

  /**
   * Rule E2 (TOPO-002) — Prüfbericht 2026-09-28.
   *
   * Regel E prüfte nur, DASS Ein- und Ausgang existieren; ihre Meldung
   * versprach zusätzlich den „Aufbaubatterie-Pfad (Ausgang)". Genau der war
   * ungeprüft: Eine Kante Booster → Schiene genügte, auch wenn die Schiene mit
   * keiner Aufbaubatterie verbunden war. Diese Tests halten beides fest — den
   * gemeldeten Fall UND den AutoWire-Vertrag (dort darf nichts stehen).
   */
  describe('Rule E2 (TOPO-002): Ladebooster erreicht die Aufbaubatterie', () => {
    const starterBattery: Node = {
      id: 'starter',
      type: 'battery',
      data: { label: 'Starterbatterie' },
      position: { x: 0, y: 0 },
    };
    const houseBattery: Node = {
      id: 'house',
      type: 'battery',
      data: { role: 'house', label: 'Aufbaubatterie 200 Ah' },
      position: { x: 0, y: 0 },
    };
    const booster: Node = {
      id: 'booster',
      type: 'dcdcCharger',
      data: { label: 'Booster' },
      position: { x: 0, y: 0 },
    };
    const plusRail: Node = {
      id: 'plus-rail',
      type: 'busbar',
      data: { label: 'Plus-Schiene' },
      position: { x: 0, y: 0 },
    };
    const minusRail: Node = {
      id: 'minus-rail',
      type: 'busbar',
      data: { label: 'Minus-Schiene' },
      position: { x: 0, y: 0 },
    };
    const edge = (
      id: string,
      source: string,
      target: string,
      data: Record<string, unknown> = {}
    ): Edge<CableEdgeData> => ({ id, source, target, data });

    it('warnt, wenn der Booster nur die Starterseite erreicht', () => {
      // Schienen vorhanden, aber OHNE Verbindung zur Aufbaubatterie — der
      // gemeldete Fall: „geladen wird nur die Starterseite".
      const nodes = [starterBattery, booster, plusRail, minusRail, houseBattery];
      const edges = [
        edge('e-starter-plus', 'starter', 'booster'),
        edge('e-starter-minus', 'starter', 'booster'),
        edge('e-booster-plus', 'booster', 'plus-rail'),
        edge('e-booster-minus', 'booster', 'minus-rail'),
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const warning = result.current.find((w) => w.id === 'dcdc-house-path-booster');
      expect(warning).toEqual(
        expect.objectContaining({
          category: 'topology',
          type: 'warning',
          ruleId: 'TOPO-002-dcdc-house-path',
          focusId: 'booster',
          focusType: 'node',
          measuredValue: '0 erreichbare Aufbaubatterien',
        })
      );
      expect(warning!.message).toContain('kein Pfad');
    });

    it('bleibt still, wenn die Aufbaubatterie an denselben Schienen hängt', () => {
      const nodes = [starterBattery, booster, plusRail, minusRail, houseBattery];
      const edges = [
        edge('e-starter-plus', 'starter', 'booster'),
        edge('e-booster-plus', 'booster', 'plus-rail'),
        edge('e-booster-minus', 'booster', 'minus-rail'),
        edge('e-house-plus', 'house', 'plus-rail'),
        edge('e-house-minus', 'house', 'minus-rail'),
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      expect(result.current.filter((w) => w.ruleId === 'TOPO-002-dcdc-house-path')).toEqual([]);
    });

    it('meldet ehrlich, wenn im Plan gar keine Aufbaubatterie existiert', () => {
      const nodes = [starterBattery, booster, plusRail, minusRail];
      const edges = [
        edge('e-starter-plus', 'starter', 'booster'),
        edge('e-booster-plus', 'booster', 'plus-rail'),
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const warning = result.current.find((w) => w.id === 'dcdc-no-house-battery-booster');
      expect(warning?.ruleId).toBe('TOPO-002-dcdc-house-path');
      expect(warning!.message).toContain('keine Aufbaubatterie');
    });

    it('schweigt bei unvollständigem Anschluss — das meldet Regel E', () => {
      const { result } = renderHook(() => useLiveValidation([booster], []));
      expect(result.current.filter((w) => w.ruleId === 'TOPO-002-dcdc-house-path')).toEqual([]);
      expect(result.current.some((w) => w.id === 'dcdc-unconnected-booster')).toBe(true);
    });

    it('feuert im echten AutoWire-Plan, sobald die Verbindung zur Aufbaubatterie fehlt', () => {
      // Der gemeldete Fall in Reinform: Der Plan ist vollständig verdrahtet,
      // nur die Hausseite hängt an den Schienen nicht mehr dran (Kante gelöscht
      // oder nie entstanden). Regel E schweigt weiter — der Booster hat ja
      // Ein- und Ausgang —, genau deshalb braucht es diese Prüfung.
      const base = TEMPLATE_AUTARK as unknown as { nodes: Node[]; edges: Edge<CableEdgeData>[] };
      const wired = performAutoWiring(base.nodes, base.edges)!;
      const houseIds = new Set(
        wired.nodes.filter((n) => n.type === 'battery' && !isStarterBattery(n as never)).map((n) => n.id)
      );
      expect(houseIds.size, 'Aufbaubatterie im verdrahteten Plan').toBeGreaterThan(0);
      const withoutHouseSide = (wired.edges as Edge<CableEdgeData>[]).filter(
        (e) => !houseIds.has(e.source) && !houseIds.has(e.target)
      );
      const { result } = renderHook(() =>
        useLiveValidation(wired.nodes as Node[], withoutHouseSide as never)
      );
      const warning = result.current.find((w) => w.ruleId === 'TOPO-002-dcdc-house-path');
      expect(warning, 'Booster-Pfadmeldung nach Trennung der Hausseite').toBeDefined();
      expect(warning!.id).toContain('dcdc-house-path');
    });

    it('AutoWire-Pläne erfüllen die Pfadprüfung (kein stiller Durchlauf, kein Fehlalarm)', () => {
      const base = TEMPLATE_AUTARK as unknown as { nodes: Node[]; edges: Edge<CableEdgeData>[] };
      const wired = performAutoWiring(base.nodes, base.edges);
      if (!wired) throw new Error('performAutoWiring ohne Ergebnis');
      // Kontrollprobe gegen einen vakuösen Test: Ohne Booster und ohne
      // Aufbaubatterie im verdrahteten Plan prüft der Test gar nichts.
      expect(wired.nodes.some((n) => n.type === 'dcdcCharger')).toBe(true);
      expect(wired.nodes.some((n) => n.type === 'battery')).toBe(true);
      const { result } = renderHook(() => useLiveValidation(wired.nodes as Node[], wired.edges as never));
      expect(result.current.filter((w) => w.ruleId === 'TOPO-002-dcdc-house-path')).toEqual([]);
    });
  });

  describe('AUDIT ELE-002/003/005/009', () => {
    it('warnt kritisch bei direkter Solar→Batterie-Verbindung (ELE-009)', () => {
      const nodes: Node[] = [
        { id: 'p1', type: 'solar', data: { label: 'Panel', watts: 200 }, position: { x: 0, y: 0 } },
        { id: 'b1', type: 'battery', data: { label: 'Batterie', capacity: 100 }, position: { x: 0, y: 0 } },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'direct', source: 'p1', target: 'b1', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const warning = result.current.find((w) => w.id === 'solar-direct-direct');
      expect(warning).toBeDefined();
      expect(warning?.ruleId).toBe('ELE-009-solar-direct');
    });

    it('warnt bei BMS-Dauerstromüberschreitung', () => {
      const nodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          data: { label: 'Batterie', capacity: 100, bmsContinuousDischarge: 50, nominalVoltage: 12.8 },
          position: { x: 0, y: 0 },
        },
        {
          id: 'i1',
          type: 'inverter',
          data: { label: 'Inverter', continuousPower: 1500 },
          position: { x: 0, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'inv', source: 'b1', target: 'i1', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      expect(result.current.some((w) => w.id.startsWith('bms-discharge-b1'))).toBe(true);
    });

    it('meldet die BMS-Überschreitung als KRITISCH, nicht als Hinweis', () => {
      const nodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          data: { label: 'Batterie', capacity: 100, bmsContinuousDischarge: 50, nominalVoltage: 12.8 },
          position: { x: 0, y: 0 },
        },
        {
          id: 'i1',
          type: 'inverter',
          data: { label: 'Inverter', continuousPower: 1500 },
          position: { x: 0, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'inv', source: 'b1', target: 'i1', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const warning = result.current.find((w) => w.id.startsWith('bms-discharge-b1'));
      expect(warning?.type).toBe('critical');
      expect(warning?.category).toBe('safety');
      expect(warning?.ruleId).toBe('ELE-005-bms-discharge');
    });

    it('erkennt die BMS-LADEGRENZE auch auf der AutoWire-Kante Batterie→Schiene', () => {
      // AutoWire zeichnet Batterie→Schiene. Der Ladestrom fließt in
      // Gegenrichtung; die alte Prüfung sah nur „source= battery“ und
      // verglich ihn mit der ENTLADEgrenze — die Ladegrenze war nie wirksam.
      const nodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          data: {
            label: 'Batterie',
            capacity: 100,
            nominalVoltage: 12.8,
            bmsContinuousDischarge: 200,
            bmsContinuousCharge: 20,
          },
          position: { x: 0, y: 0 },
        },
        {
          id: 'bus',
          type: 'busbar',
          data: { label: 'Plus-Schiene', role: 'positive' },
          position: { x: 0, y: 0 },
        },
        {
          id: 'lader',
          type: 'acBatteryCharger',
          data: { label: 'AC-Ladegerät', amps: 50 },
          position: { x: 0, y: 0 },
        },
        {
          id: 'shore',
          type: 'shorePower',
          data: { label: 'Landstrom', rating: 16 },
          position: { x: 0, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'bat-bus', source: 'b1', target: 'bus', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
        {
          id: 'lader-bus',
          source: 'lader',
          target: 'bus',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: {},
        },
        {
          id: 'shore-lader',
          source: 'shore',
          target: 'lader',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V' },
        },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const warning = result.current.find((w) => w.id.startsWith('bms-charge-b1'));
      expect(warning?.type).toBe('critical');
      expect(warning?.ruleId).toBe('ELE-005-bms-charge');
      expect(warning?.measuredValue).toBe('50 A');
    });

    it('löst bei mpptController ohne Solarmodul kein falsches ELE-005-bms-discharge aus, prüft aber weiter die BMS-Ladegrenze', () => {
      const nodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          data: {
            label: 'Batterie',
            capacity: 100,
            nominalVoltage: 12.8,
            bmsContinuousDischarge: 25,
            bmsContinuousCharge: 50,
          },
          position: { x: 0, y: 0 },
        },
        {
          id: 'bus-plus',
          type: 'busbar',
          data: { label: 'Plus-Schiene', role: 'positive' },
          position: { x: 0, y: 0 },
        },
        {
          id: 'bus-minus',
          type: 'busbar',
          data: { label: 'Minus-Schiene', role: 'negative' },
          position: { x: 0, y: 0 },
        },
        {
          id: 'mppt',
          type: 'mpptController',
          data: { label: 'MPPT 30A', amps: 30, efficiency: 98 },
          position: { x: 0, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        {
          id: 'bat-bus-p',
          source: 'b1',
          target: 'bus-plus',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: {},
        },
        {
          id: 'bat-bus-m',
          source: 'b1',
          target: 'bus-minus',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: {},
        },
        {
          id: 'mppt-bus-p',
          source: 'mppt',
          target: 'bus-plus',
          sourceHandle: 'out_plus',
          targetHandle: 'plus',
          data: {},
        },
        {
          id: 'mppt-bus-m',
          source: 'mppt',
          target: 'bus-minus',
          sourceHandle: 'out_minus',
          targetHandle: 'minus',
          data: {},
        },
      ];

      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      expect(result.current.some((w) => w.ruleId === 'ELE-005-bms-discharge')).toBe(false);
      expect(result.current.some((w) => w.ruleId === 'ELE-005-bms-charge')).toBe(false);

      const lowChargeNodes: Node[] = nodes.map((n) =>
        n.id === 'b1' ? { ...n, data: { ...n.data, bmsContinuousCharge: 20 } } : n
      );
      const { result: lowChargeResult } = renderHook(() => useLiveValidation(lowChargeNodes, edges));
      expect(lowChargeResult.current.some((w) => w.ruleId === 'ELE-005-bms-discharge')).toBe(false);
      const chargeWarning = lowChargeResult.current.find((w) => w.ruleId === 'ELE-005-bms-charge');
      expect(chargeWarning?.type).toBe('critical');
      expect(chargeWarning?.measuredValue).toBe('30 A');
    });

    it('summiert getrennte Plus-Abgänge (70 A + 60 A = 130 A) gegen ein 100-A-BMS (ELE-005)', () => {
      const nodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          data: {
            label: 'Aufbaubatterie',
            capacity: 200,
            nominalVoltage: 12.8,
            bmsContinuousDischarge: 100,
          },
          position: { x: 0, y: 0 },
        },
        {
          id: 'c1',
          type: 'consumer',
          data: { label: 'Last A', amps: 70 },
          position: { x: 200, y: 0 },
        },
        {
          id: 'c2',
          type: 'consumer',
          data: { label: 'Last B', amps: 60 },
          position: { x: 200, y: 120 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e1', source: 'b1', target: 'c1', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
        { id: 'e2', source: 'b1', target: 'c2', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const bmsWarnings = result.current.filter((w) => w.ruleId === 'ELE-005-bms-discharge');
      expect(bmsWarnings).toHaveLength(1);
      expect(bmsWarnings[0]).toEqual(
        expect.objectContaining({
          id: 'bms-discharge-b1',
          category: 'safety',
          type: 'critical',
          focusId: 'b1',
          focusType: 'node',
          ruleId: 'ELE-005-bms-discharge',
          measuredValue: '130 A',
          expectedValue: 'max. 100 A',
          unit: 'A',
        })
      );
      expect(bmsWarnings[0]?.message).toContain('130 A');
    });

    it('summiert getrennte Plus-Ladezweige (30 A + 30 A = 60 A) gegen ein 50-A-BMS (ELE-005)', () => {
      const nodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          data: {
            label: 'Aufbaubatterie',
            capacity: 200,
            nominalVoltage: 12.8,
            bmsContinuousDischarge: 200,
            bmsContinuousCharge: 50,
          },
          position: { x: 0, y: 0 },
        },
        {
          id: 'chg1',
          type: 'acBatteryCharger',
          data: { label: 'Ladegerät 1', amps: 30 },
          position: { x: 200, y: 0 },
        },
        {
          id: 'chg2',
          type: 'acBatteryCharger',
          data: { label: 'Ladegerät 2', amps: 30 },
          position: { x: 200, y: 120 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e1', source: 'chg1', target: 'b1', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
        { id: 'e2', source: 'chg2', target: 'b1', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const bmsWarnings = result.current.filter((w) => w.ruleId === 'ELE-005-bms-charge');
      expect(bmsWarnings).toHaveLength(1);
      expect(bmsWarnings[0]).toEqual(
        expect.objectContaining({
          id: 'bms-charge-b1',
          category: 'safety',
          type: 'critical',
          focusId: 'b1',
          focusType: 'node',
          ruleId: 'ELE-005-bms-charge',
          measuredValue: '60 A',
          expectedValue: 'max. 50 A',
          unit: 'A',
        })
      );
      expect(bmsWarnings[0]?.message).toContain('60 A');
    });

    it('bleibt bei Einzelleitung exakt paritätisch (130 A über Sammelschiene an 100-A-BMS)', () => {
      const nodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          data: {
            label: 'Aufbaubatterie',
            capacity: 200,
            nominalVoltage: 12.8,
            bmsContinuousDischarge: 100,
          },
          position: { x: 0, y: 0 },
        },
        {
          id: 'bus',
          type: 'busbar',
          data: { label: 'Plus-Schiene', role: 'positive' },
          position: { x: 150, y: 0 },
        },
        {
          id: 'c1',
          type: 'consumer',
          data: { label: 'Last A', amps: 70 },
          position: { x: 300, y: 0 },
        },
        {
          id: 'c2',
          type: 'consumer',
          data: { label: 'Last B', amps: 60 },
          position: { x: 300, y: 120 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'bat-bus', source: 'b1', target: 'bus', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
        { id: 'bus-c1', source: 'bus', target: 'c1', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
        { id: 'bus-c2', source: 'bus', target: 'c2', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const bmsWarnings = result.current.filter((w) => w.ruleId === 'ELE-005-bms-discharge');
      expect(bmsWarnings).toHaveLength(1);
      expect(bmsWarnings[0]?.id).toBe('bms-discharge-b1');
      expect(bmsWarnings[0]?.measuredValue).toBe('130 A');
    });

    it('deckelt Beiträge je Komponente bei konservativen Parallelpfaden (full-per-path-unknown)', () => {
      // Zwei parallele Plus-Kabel mit ungleicher Datenlage (eines mit Länge/Querschnitt,
      // eines ohne) führen in currentFlow.ts zu full-per-path-unknown: beide Kanten
      // tragen konservativ 80 A für dieselbe Last c1. Die Batterie-Summe darf c1 nicht
      // doppelt (160 A) zählen, sondern deckelt auf entry.current = 80 A.
      const nodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          data: {
            label: 'Aufbaubatterie',
            capacity: 200,
            nominalVoltage: 12.8,
            bmsContinuousDischarge: 100,
          },
          position: { x: 0, y: 0 },
        },
        {
          id: 'bus',
          type: 'busbar',
          data: { label: 'Plus-Schiene', role: 'positive' },
          position: { x: 150, y: 0 },
        },
        {
          id: 'c1',
          type: 'consumer',
          data: { label: 'Last A', amps: 80 },
          position: { x: 300, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        {
          id: 'e-known',
          source: 'b1',
          target: 'bus',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1, crossSection: 25 },
        },
        {
          id: 'e-unknown',
          source: 'b1',
          target: 'bus',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: {},
        },
        { id: 'bus-c1', source: 'bus', target: 'c1', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
      ];
      const currentModel = getCableCurrents(nodes, edges);
      expect(currentModel.byEdgeId.get('e-known')?.splitMethod).toBe('full-per-path-unknown');
      expect(currentModel.byEdgeId.get('e-unknown')?.splitMethod).toBe('full-per-path-unknown');
      expect(currentModel.byEdgeId.get('e-known')?.operatingCurrent).toBe(80);
      expect(currentModel.byEdgeId.get('e-unknown')?.operatingCurrent).toBe(80);

      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      expect(result.current.filter((w) => w.ruleId === 'ELE-005-bms-discharge')).toHaveLength(0);

      // Gegen ein 50-A-BMS muss genau eine Warnung mit 80 A (nicht 160 A) erscheinen.
      const tightNodes: Node[] = nodes.map((n) =>
        n.id === 'b1' ? { ...n, data: { ...n.data, bmsContinuousDischarge: 50 } } : n
      );
      const { result: tightResult } = renderHook(() => useLiveValidation(tightNodes, edges));
      const tightWarnings = tightResult.current.filter((w) => w.ruleId === 'ELE-005-bms-discharge');
      expect(tightWarnings).toHaveLength(1);
      expect(tightWarnings[0]?.id).toBe('bms-discharge-b1');
      expect(tightWarnings[0]?.measuredValue).toBe('80 A');
    });

    it('ignoriert Durchgangsstrom auf positiven Batterie-Querverbindungen bei eigenen Abgängen', () => {
      const nodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          data: {
            label: 'Batterie 1',
            capacity: 100,
            nominalVoltage: 12.8,
            bmsContinuousDischarge: 80,
          },
          position: { x: 0, y: 0 },
        },
        {
          id: 'b2',
          type: 'battery',
          data: {
            label: 'Batterie 2',
            capacity: 100,
            nominalVoltage: 12.8,
            bmsContinuousDischarge: 80,
          },
          position: { x: 0, y: 120 },
        },
        {
          id: 'c1',
          type: 'consumer',
          data: { label: 'Last 1', amps: 60 },
          position: { x: 250, y: 0 },
        },
        {
          id: 'c2',
          type: 'consumer',
          data: { label: 'Last 2', amps: 60 },
          position: { x: 250, y: 120 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e-b1-c1', source: 'b1', target: 'c1', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
        { id: 'e-b2-c2', source: 'b2', target: 'c2', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
        { id: 'e-jump', source: 'b1', target: 'b2', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      expect(result.current.filter((w) => w.ruleId === 'ELE-005-bms-discharge')).toHaveLength(0);
    });

    it('erzeugt keine falschen ELE-005-BMS-Warnungen bei balancierter 2P-Daisy-Chain- und Diagonal-Bank (125 A Last, 60 A Ladung)', () => {
      const makeNodes = (): Node[] => [
        {
          id: 'b1',
          type: 'battery',
          data: {
            label: 'Batterie 1',
            capacity: 100,
            nominalVoltage: 12.8,
            chemistry: 'LiFePO4',
            bankId: 'house-bank',
            bankTopology: 'parallel',
            bmsContinuousDischarge: 100,
            bmsContinuousCharge: 50,
          },
          position: { x: 0, y: 0 },
        },
        {
          id: 'b2',
          type: 'battery',
          data: {
            label: 'Batterie 2',
            capacity: 100,
            nominalVoltage: 12.8,
            chemistry: 'LiFePO4',
            bankId: 'house-bank',
            bankTopology: 'parallel',
            bmsContinuousDischarge: 100,
            bmsContinuousCharge: 50,
          },
          position: { x: 0, y: 140 },
        },
        {
          id: 'load',
          type: 'consumer',
          data: { label: '1500W Last', watts: 1500 }, // 125 A
          position: { x: 300, y: 0 },
        },
        {
          id: 'chg',
          type: 'acBatteryCharger',
          data: { label: '60A Ladegerät', amps: 60 },
          position: { x: 300, y: 140 },
        },
      ];

      const daisyEdges: Edge<CableEdgeData>[] = [
        {
          id: 'e-jp',
          source: 'b1',
          target: 'b2',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { crossSection: 35, length: 0.3 },
        },
        {
          id: 'e-jn',
          source: 'b1',
          target: 'b2',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { crossSection: 35, length: 0.3 },
        },
        {
          id: 'e-lp',
          source: 'b2',
          target: 'load',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { crossSection: 70, length: 1 },
        },
        {
          id: 'e-ln',
          source: 'b2',
          target: 'load',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { crossSection: 70, length: 1 },
        },
        {
          id: 'e-cp',
          source: 'chg',
          target: 'b2',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { crossSection: 25, length: 1 },
        },
        {
          id: 'e-cn',
          source: 'chg',
          target: 'b2',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { crossSection: 25, length: 1 },
        },
      ];

      const diagonalEdges: Edge<CableEdgeData>[] = daisyEdges.map((edge) =>
        edge.id === 'e-ln' ? { ...edge, source: 'b1' } : edge.id === 'e-cn' ? { ...edge, target: 'b1' } : edge
      );

      for (const edges of [daisyEdges, diagonalEdges]) {
        const { result } = renderHook(() => useLiveValidation(makeNodes(), edges));
        expect(result.current.filter((w) => w.ruleId === 'ELE-005-bms-discharge')).toHaveLength(0);
        expect(result.current.filter((w) => w.ruleId === 'ELE-005-bms-charge')).toHaveLength(0);
      }
    });

    it('meldet ELE-005-bms-discharge gezielt auf der überlasteten Batterie einer gemischten Parallelbank', () => {
      const nodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          data: {
            label: 'Kleine Batterie',
            capacity: 100,
            nominalVoltage: 12.8,
            chemistry: 'LiFePO4',
            bmsContinuousDischarge: 50, // 62.5 A > 50 A → Überlast!
          },
          position: { x: 0, y: 0 },
        },
        {
          id: 'b2',
          type: 'battery',
          data: {
            label: 'Große Batterie',
            capacity: 100,
            nominalVoltage: 12.8,
            chemistry: 'LiFePO4',
            bmsContinuousDischarge: 100, // 62.5 A <= 100 A → OK
          },
          position: { x: 0, y: 140 },
        },
        {
          id: 'load',
          type: 'consumer',
          data: { label: '1500W Last', watts: 1500 }, // 125 A
          position: { x: 300, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        {
          id: 'e-jp',
          source: 'b1',
          target: 'b2',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { crossSection: 35, length: 0.3 },
        },
        {
          id: 'e-jn',
          source: 'b1',
          target: 'b2',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { crossSection: 35, length: 0.3 },
        },
        {
          id: 'e-lp',
          source: 'b2',
          target: 'load',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { crossSection: 70, length: 1 },
        },
        {
          id: 'e-ln',
          source: 'b2',
          target: 'load',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { crossSection: 70, length: 1 },
        },
      ];

      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const bmsWarnings = result.current.filter((w) => w.ruleId === 'ELE-005-bms-discharge');
      expect(bmsWarnings).toHaveLength(1);
      expect(bmsWarnings[0]?.id).toBe('bms-discharge-b1');
      expect(bmsWarnings[0]?.measuredValue).toBe('63 A');
    });

    // V2-LIMIT-001: Vorher wurde AUSSCHLIESSLICH das BMS geprüft. Jede andere
    // eingetragene Bauteilgrenze war unsichtbar.
    describe('Rule CMP: Bauteilgrenzen (V2-LIMIT-001)', () => {
      const overloadedBusbar = (rating: number): Node[] => [
        {
          id: 'b1',
          type: 'battery',
          data: { label: 'Batterie', capacity: 200, nominalVoltage: 12.8 },
          position: { x: 0, y: 0 },
        },
        {
          id: 'rail',
          type: 'busbar',
          data: { label: 'Plus-Schiene', role: 'positive', rating },
          position: { x: 0, y: 0 },
        },
        {
          id: 'i1',
          type: 'inverter',
          data: { label: 'Wechselrichter', continuousPower: 2000 },
          position: { x: 0, y: 0 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        { id: 'e1', source: 'b1', target: 'rail', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
        { id: 'e2', source: 'rail', target: 'i1', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
      ];

      it('eine überlastete Sammelschiene ist ein kritischer Befund', () => {
        const { result } = renderHook(() => useLiveValidation(overloadedBusbar(100), edges));
        const warning = result.current.find((w) => w.id === 'component-limit-rail');
        expect(warning?.type).toBe('critical');
        expect(warning?.ruleId).toBe('ELE-010-component-limit');
        expect(warning?.expectedValue).toBe('max. 100 A');
        expect(warning?.focusType).toBe('edge');
      });

      it('eine ausreichend dimensionierte Schiene erzeugt keinen Befund', () => {
        const { result } = renderHook(() => useLiveValidation(overloadedBusbar(300), edges));
        expect(result.current.some((w) => w.id === 'component-limit-rail')).toBe(false);
      });

      it('ohne eingetragene Grenze wird nichts behauptet (kein Lärm)', () => {
        const nodes = overloadedBusbar(100).map((node) =>
          node.id === 'rail' ? { ...node, data: { label: 'Plus-Schiene', role: 'positive' } } : node
        );
        const { result } = renderHook(() => useLiveValidation(nodes, edges));
        expect(result.current.some((w) => w.id === 'component-limit-rail')).toBe(false);
      });

      it('Nennbetrieb an der Grenze ist kein Befund (30-A-Regler liefert 30 A)', () => {
        const nodes: Node[] = [
          {
            id: 'b1',
            type: 'battery',
            data: { label: 'Batterie', capacity: 100, nominalVoltage: 12.8 },
            position: { x: 0, y: 0 },
          },
          { id: 'm1', type: 'mpptController', data: { label: 'MPPT', amps: 30 }, position: { x: 0, y: 0 } },
          { id: 's1', type: 'solar', data: { label: 'Panel', watts: 384 }, position: { x: 0, y: 0 } },
        ];
        const solarEdges: Edge<CableEdgeData>[] = [
          { id: 'e1', source: 's1', target: 'm1', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
          { id: 'e2', source: 'm1', target: 'b1', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
        ];
        const { result } = renderHook(() => useLiveValidation(nodes, solarEdges));
        expect(result.current.some((w) => w.id === 'component-limit-m1')).toBe(false);
      });
    });

    it('warnt bei ungültigen negativen Watt-Werten', () => {
      const nodes: Node[] = [
        { id: 'c1', type: 'consumer', data: { label: 'Gerät', watts: -60 }, position: { x: 0, y: 0 } },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, []));
      expect(result.current.some((w) => w.id === 'invalid-load-c1-watts')).toBe(true);
    });
  });

  describe('Mischspannung (ELE-008) — Planer-Regel, nicht Engine-Regel', () => {
    const node = (id: string, type: string, data: Record<string, unknown>): Node => ({
      id,
      type,
      position: { x: 0, y: 0 },
      data,
    });

    it('warnt bei Mischspannungsplan (ELE-008) — über das ECHTE Feld nominalVoltage', () => {
      // AUDIT ELE-006: Das Fixture benutzte `voltage`; der Produktivcode las
      // genau dieses Phantomfeld (`Number(b.data?.voltage) || 12`) und bekam
      // deshalb IMMER 12 V — die Regel konnte nie feuern, der Test war grün.
      const nodes = [
        node('b1', 'battery', { nominalVoltage: 12 }),
        node('b2', 'battery', { nominalVoltage: 24 }),
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, []));
      const warning = result.current.find((w) => w.ruleId === 'ELE-008-mixed-voltage');
      expect(warning).toBeDefined();
      expect(warning!.measuredValue).toMatch(/12 V/);
      expect(warning!.measuredValue).toMatch(/24 V/);
    });

    it('M9: meldet KEINE gefährliche Mischspannung, wenn 12-V-Starterbatterie und 24-V-Aufbaubatterie per Ladebooster getrennt sind', () => {
      const nodes = [
        node('starter', 'battery', { label: 'Starterbatterie', role: 'starter', nominalVoltage: 12 }),
        node('booster', 'dcdcCharger', { label: 'Ladebooster 12→24', amps: 30 }),
        node('house', 'battery', { label: 'Aufbaubatterie', role: 'house', nominalVoltage: 24 }),
        node('gnd', 'ground', { label: 'Masse' }),
      ];
      const edges: Edge[] = [
        { id: 'e1', source: 'starter', target: 'booster', sourceHandle: 'plus', targetHandle: 'in_plus' },
        { id: 'e2', source: 'booster', target: 'house', sourceHandle: 'out_plus', targetHandle: 'plus' },
        { id: 'e3', source: 'starter', target: 'gnd', sourceHandle: 'minus', targetHandle: 'minus' },
        { id: 'e4', source: 'house', target: 'gnd', sourceHandle: 'minus', targetHandle: 'minus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      expect(result.current.find((w) => w.ruleId === 'ELE-008-mixed-voltage')).toBeUndefined();
    });

    it('M9: meldet weiterhin kritische Mischspannung, wenn 12-V-Starter und 24-V-Aufbau direkt auf Plus verbunden sind', () => {
      const nodes = [
        node('starter', 'battery', { label: 'Starterbatterie', role: 'starter', nominalVoltage: 12 }),
        node('booster', 'dcdcCharger', { label: 'Ladebooster', amps: 30 }),
        node('house', 'battery', { label: 'Aufbaubatterie', role: 'house', nominalVoltage: 24 }),
      ];
      const edges: Edge[] = [
        { id: 'e-short', source: 'starter', target: 'house', sourceHandle: 'plus', targetHandle: 'plus' },
      ];
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      expect(result.current.find((w) => w.ruleId === 'ELE-008-mixed-voltage')).toBeDefined();
    });
  });
});

/**
 * Der große Standardplan ist die Referenz, die ein Erstbesucher sieht. Er
 * darf keine Warnungen und keine behebbaren Datenlücken zeigen: Batterie-
 * Nennspannungen, MIDI-I₂ und Class-T-I₂ sind in der Vorlage belegt. Übrig
 * bleiben ausschließlich benannte MODELLGRENZEN: die des
 * Wechselrichter-Ausgangs und (seit NET-003, 2026-11-04) die drei
 * 230-V-Befunde. Sie sind keine Planfehler und werden ausdrücklich als
 * „nicht überprüfbar" ausgewiesen — sonst sähe ein AC-Plan wie abgenommen aus.
 */
describe('Autark-Vorlage — großer Standardplan', () => {
  it('zeigt keine Warnungen, sondern nur benannte Modellgrenzen', () => {
    const { result } = renderHook(() => useLiveValidation(TEMPLATE_AUTARK.nodes, TEMPLATE_AUTARK.edges));

    expect(result.current.filter((warning) => warning.type !== 'info')).toEqual([]);
    expect(result.current.some((warning) => warning.ruleId === 'AMP-002-i2-vs-iz')).toBe(false);
    expect(result.current.some((warning) => warning.ruleId === 'ELE-008-voltage-unknown')).toBe(false);
    // 4 AC-Modellgrenzen (RCD-005 + 3× NET-003) + 8 ehrliche Regel-M-Hinweise (VDR-001/002)
    // für die 4 einpolig gezeichneten DC-Zweige der Vorlage ohne Minus-Rückleiter.
    expect(result.current).toHaveLength(12);
    const vdrGaps = result.current.filter(
      (warning) =>
        warning.ruleId === 'VDR-001-voltage-drop-edge' || warning.ruleId === 'VDR-002-voltage-drop-path'
    );
    expect(vdrGaps).toHaveLength(8);
    expect(vdrGaps.every((warning) => warning.unverified === true && warning.type === 'info')).toBe(true);
    const inverter = result.current.filter((warning) => warning.ruleId === 'RCD-005-loop-impedance');
    expect(inverter).toHaveLength(1);
    expect(inverter[0]?.title).toBe('Wechselrichter-Ausgang: Modellgrenze');
    const scope = result.current.filter((warning) => warning.ruleId === 'NET-003-ac-model-scope');
    expect(scope).toHaveLength(3);
    expect(scope.every((warning) => warning.unverified === true && warning.status === 'incomplete')).toBe(
      true
    );
    expect(scope.every((warning) => (warning.details?.acScopeItems?.length ?? 0) > 0)).toBe(true);
  });
});

/**
 * P0 / V2-BMS-002: Ein kritischer BMS-Konflikt aus dem AutoWire-Report muss
 * nach dem Anwenden AUCH im Live-Report als kritische Warnung erscheinen.
 * Erst damit greift das Freigabe-Gate (guidedSteps) und der
 * Plan kann nicht als „geeignet" freigegeben werden.
 */
describe('BMS-Designbudget im Live-Report (P0)', () => {
  it('12,8 V · 50-A-BMS · 1500-W-Wechselrichter ⇒ kritische, klickbare Warnung', () => {
    act(() => clearCableRoutes());
    const source: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Aufbaubatterie',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bmsContinuousDischarge: 50,
          bmsContinuousCharge: 50,
        },
      },
      {
        id: 'inv',
        type: 'inverter',
        position: { x: 400, y: 0 },
        data: { label: '1500-W-Wechselrichter', continuousPower: 1500, watts: 1500 },
      },
      {
        id: 'ac',
        type: 'consumer230v',
        position: { x: 800, y: 0 },
        data: { label: 'Kaffeemaschine', watts: 900 },
      },
    ];
    const wired = performAutoWiring(source as never, []);
    expect(wired).not.toBeNull();
    const { result } = renderHook(() =>
      useLiveValidation(
        wired!.nodes as Node[],
        wired!.edges as Edge<CableEdgeData>[],
        undefined,
        wired!.report
      )
    );
    const warning = result.current.find((candidate) => candidate.ruleId === 'AUTO-BMS-001');
    expect(warning).toEqual(expect.objectContaining({ type: 'critical', category: 'safety' }));
    expect(warning?.title).toContain('BMS');
    act(() => clearCableRoutes());
  });
});

/**
 * AUD-001 — die Bank-Rückfrage muss VOR Auto-Wire sichtbar sein.
 *
 * Der Filter ließ nur Zähl-/Deklarationsfehler durch und verwarf
 * `ambiguous-topology`. Damit erschien die eigentlich lösende Frage erst als
 * AutoWire-Konflikt — der Nutzer hatte bis dahin keinen Hinweis, dass zwei
 * Aufbaubatterien eine Erklärung brauchen.
 */
describe('useLiveValidation — AUD-001 Bank-Verschaltung', () => {
  const houseBattery = (id: string, data: Record<string, unknown> = {}): Node => ({
    id,
    type: 'battery',
    position: { x: 0, y: 0 },
    data: { label: id, capacity: 100, chemistry: 'LiFePO4', role: 'house', ...data },
  });

  it('zeigt die fehlende Bank-Erklärung als Warnung mit Fokus auf die Batterie', () => {
    act(() => clearCableRoutes());
    const nodes = [houseBattery('bat1'), houseBattery('bat2')];
    const { result } = renderHook(() => useLiveValidation(nodes, []));

    const warning = plannerWarnings(result.current).find(
      (entry) => entry.ruleId === 'BANK-AMBIGUOUS-TOPOLOGY'
    );
    expect(warning).toBeDefined();
    expect(warning?.focusId).toBe('bat1');
    expect(warning?.focusType).toBe('node');
    // Der Text nennt den Weg in der Oberfläche, nicht rohe Feldnamen.
    expect(warning?.message).toContain('Batteriebank');
    act(() => clearCableRoutes());
  });

  it('verschwindet, sobald die Parallelbank erklärt ist', () => {
    act(() => clearCableRoutes());
    const nodes = [
      houseBattery('bat1', { bankId: 'Aufbau', bankTopology: 'parallel' }),
      houseBattery('bat2', { bankId: 'Aufbau', bankTopology: 'parallel' }),
    ];
    const { result } = renderHook(() => useLiveValidation(nodes, []));

    expect(plannerWarnings(result.current).some((entry) => entry.ruleId === 'BANK-AMBIGUOUS-TOPOLOGY')).toBe(
      false
    );
    act(() => clearCableRoutes());
  });

  it('fragt nicht bei einer einzelnen Aufbaubatterie (kein Lärm im Normalfall)', () => {
    act(() => clearCableRoutes());
    const { result } = renderHook(() => useLiveValidation([houseBattery('bat1')], []));

    expect(plannerWarnings(result.current).some((entry) => entry.ruleId === 'BANK-AMBIGUOUS-TOPOLOGY')).toBe(
      false
    );
    act(() => clearCableRoutes());
  });
});

/**
 * AUD-011 — eine erklärte Serienbank darf nicht still falsch rechnen.
 *
 * `deriveBatteryBanks` berechnet für `series` eine Bankspannung
 * (Zellspannung × Reihen). `getSystemVoltage` nimmt aber die Vorrangbatterie
 * und `shortCircuit` schätzt rein parallel. Ein importierter Serien-Plan
 * bekäme 24 V in der Bank-Anzeige und 12,8 V in der Auslegung.
 *
 * Die UI bietet Serien nicht an (BatteryBankSection). Über eine Projektdatei
 * ist der Zustand aber erreichbar — dann muss er KRITISCH gemeldet werden,
 * nicht still getragen (Regel M: kein stiller Fallback).
 */
describe('useLiveValidation — Serien- und Reihe-Parallel-Bänke werden unterstützt', () => {
  const houseBattery = (id: string, data: Record<string, unknown> = {}): Node => ({
    id,
    type: 'battery',
    position: { x: 0, y: 0 },
    data: { label: id, capacity: 100, chemistry: 'LiFePO4', role: 'house', ...data },
  });

  it('meldet für eine gültige Reihenschaltung kein BANK-SERIES-UNSUPPORTED', () => {
    act(() => clearCableRoutes());
    const nodes = [
      houseBattery('bat1', { nominalVoltage: 12, bankId: '24V', bankTopology: 'series' }),
      houseBattery('bat2', { nominalVoltage: 12, bankId: '24V', bankTopology: 'series' }),
    ];
    const { result } = renderHook(() => useLiveValidation(nodes, []));

    expect(plannerWarnings(result.current).some((entry) => entry.ruleId === 'BANK-SERIES-UNSUPPORTED')).toBe(
      false
    );
    act(() => clearCableRoutes());
  });

  it('meldet für eine gültige 2S2P-Reihe-Parallel-Schaltung kein BANK-SERIES-UNSUPPORTED', () => {
    act(() => clearCableRoutes());
    const nodes = [
      houseBattery('b1', {
        nominalVoltage: 12,
        bankId: 'sp',
        bankTopology: 'series-parallel',
        bankSeries: 2,
        bankParallel: 2,
      }),
      houseBattery('b2', {
        nominalVoltage: 12,
        bankId: 'sp',
        bankTopology: 'series-parallel',
        bankSeries: 2,
        bankParallel: 2,
      }),
      houseBattery('b3', {
        nominalVoltage: 12,
        bankId: 'sp',
        bankTopology: 'series-parallel',
        bankSeries: 2,
        bankParallel: 2,
      }),
      houseBattery('b4', {
        nominalVoltage: 12,
        bankId: 'sp',
        bankTopology: 'series-parallel',
        bankSeries: 2,
        bankParallel: 2,
      }),
    ];
    const { result } = renderHook(() => useLiveValidation(nodes, []));
    expect(plannerWarnings(result.current).some((entry) => entry.ruleId === 'BANK-SERIES-UNSUPPORTED')).toBe(
      false
    );
    act(() => clearCableRoutes());
  });

  it('bleibt bei einer Parallelbank still (der unterstützte Fall)', () => {
    act(() => clearCableRoutes());
    const nodes = [
      houseBattery('bat1', { bankId: 'Aufbau', bankTopology: 'parallel' }),
      houseBattery('bat2', { bankId: 'Aufbau', bankTopology: 'parallel' }),
    ];
    const { result } = renderHook(() => useLiveValidation(nodes, []));
    expect(plannerWarnings(result.current).some((entry) => entry.ruleId === 'BANK-SERIES-UNSUPPORTED')).toBe(
      false
    );
    act(() => clearCableRoutes());
  });
});

describe('Wechselrichter-Anlaufspitze (ELE-011)', () => {
  it('warnt am Wechselrichter, wenn die Anlaufspitze surgePower überschreitet', () => {
    const nodes: Node[] = [
      {
        id: 'inv-1',
        type: 'inverter',
        position: { x: 0, y: 0 },
        data: {
          label: '1600W Inverter',
          continuousPower: 1600,
          surgePower: 2000,
          concurrentDevices: ['fridge', 'coffee'],
        },
      },
      {
        id: 'fridge',
        type: 'consumer230v',
        position: { x: 300, y: 0 },
        data: { label: 'Kühlschrank', watts: 350, loadCategory: 'compressor' },
      },
      {
        id: 'coffee',
        type: 'consumer230v',
        position: { x: 300, y: 120 },
        data: { label: 'Kaffeemaschine', watts: 500, loadCategory: 'resistive' },
      },
    ];

    // Dauer: 850 W; Anlaufspitze: 350 * 5 + 500 = 2250 W > 2000 W
    const { result } = renderHook(() => useLiveValidation(nodes, []));
    const surgeWarning = result.current.find((w) => w.ruleId === 'ELE-011-inverter-surge');
    expect(surgeWarning).toBeDefined();
    expect(surgeWarning?.type).toBe('warning');
    expect(surgeWarning?.focusId).toBe('inv-1');
    expect(surgeWarning?.focusType).toBe('node');
    expect(surgeWarning?.measuredValue).toBe('2250 W');
    expect(surgeWarning?.expectedValue).toBe('max. 2000 W');
  });

  it('gibt keine falsche Warnung aus, wenn surgePower ausreicht', () => {
    const nodes: Node[] = [
      {
        id: 'inv-1',
        type: 'inverter',
        position: { x: 0, y: 0 },
        data: {
          label: '1600W Inverter',
          continuousPower: 1600,
          surgePower: 3200,
          concurrentDevices: ['fridge', 'coffee'],
        },
      },
      {
        id: 'fridge',
        type: 'consumer230v',
        position: { x: 300, y: 0 },
        data: { label: 'Kühlschrank', watts: 350, loadCategory: 'compressor' },
      },
      {
        id: 'coffee',
        type: 'consumer230v',
        position: { x: 300, y: 120 },
        data: { label: 'Kaffeemaschine', watts: 500, loadCategory: 'resistive' },
      },
    ];

    const { result } = renderHook(() => useLiveValidation(nodes, []));
    expect(result.current.some((w) => w.ruleId === 'ELE-011-inverter-surge')).toBe(false);
    expect(result.current.some((w) => w.ruleId === 'ELE-011-inverter-surge-unknown')).toBe(false);
  });

  it('meldet fehlende surgePower bei gewählten gleichzeitigen Geräten explizit als ungeprüft', () => {
    const nodes: Node[] = [
      {
        id: 'inv-1',
        type: 'inverter',
        position: { x: 0, y: 0 },
        data: {
          label: 'Altplan-Inverter',
          continuousPower: 1600,
          concurrentDevices: ['pump'],
        },
      },
      {
        id: 'pump',
        type: 'consumer230v',
        position: { x: 300, y: 0 },
        data: { label: 'Wasserpumpe', watts: 300, loadCategory: 'pump' },
      },
    ];

    const { result } = renderHook(() => useLiveValidation(nodes, []));
    const unknown = result.current.find((w) => w.ruleId === 'ELE-011-inverter-surge-unknown');
    expect(unknown).toBeDefined();
    expect(unknown?.type).toBe('info');
    expect(unknown?.unverified).toBe(true);
    expect(unknown?.status).toBe('incomplete');
    expect(unknown?.focusId).toBe('inv-1');
    expect(result.current.some((w) => w.ruleId === 'ELE-011-inverter-surge')).toBe(false);
  });

  it('warnt an einer Powerstation bei überschrittener surgePower und meldet fehlende surgePower als ungeprüft', () => {
    const nodes: Node[] = [
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 0, y: 0 },
        data: {
          label: 'EcoFlow DELTA 2',
          continuousPower: 1800,
          surgePower: 2700,
          concurrentDevices: ['compressor', 'kettle'],
        },
      },
      {
        id: 'compressor',
        type: 'consumer230v',
        position: { x: 300, y: 0 },
        data: { label: 'Klimagerät', watts: 500, loadCategory: 'compressor' },
      },
      {
        id: 'kettle',
        type: 'consumer230v',
        position: { x: 300, y: 120 },
        data: { label: 'Wasserkocher', watts: 500, loadCategory: 'resistive' },
      },
    ];

    // Anlaufspitze: 500 * 5 + 500 = 3000 W > 2700 W
    const { result } = renderHook(() => useLiveValidation(nodes, []));
    const surgeWarning = result.current.find(
      (w) => w.ruleId === 'ELE-011-inverter-surge' && w.focusId === 'ps-1'
    );
    expect(surgeWarning).toBeDefined();
    expect(surgeWarning?.type).toBe('warning');
    expect(surgeWarning?.measuredValue).toBe('3000 W');
    expect(surgeWarning?.expectedValue).toBe('max. 2700 W');
    expect(surgeWarning?.title).toContain('Powerstation');

    // Fehlende surgePower -> ELE-011-inverter-surge-unknown
    const nodesMissingSurge: Node[] = nodes.map((n) =>
      n.id === 'ps-1' ? { ...n, data: { ...n.data, surgePower: undefined } } : n
    );
    const { result: missingResult } = renderHook(() => useLiveValidation(nodesMissingSurge, []));
    const unknown = missingResult.current.find(
      (w) => w.ruleId === 'ELE-011-inverter-surge-unknown' && w.focusId === 'ps-1'
    );
    expect(unknown).toBeDefined();
    expect(unknown?.unverified).toBe(true);
    expect(unknown?.status).toBe('incomplete');
    expect(unknown?.title).toContain('Powerstation');
  });

  it('prüft AMP-008 & AMP-009 auf Powerstation-Knoten, dedupliziert gegen verificationWarnings und ignoriert reine maxDcInAmps-Powerstations', () => {
    const nodes: Node[] = [
      {
        id: 'shore-1',
        type: 'shorePower',
        position: { x: 0, y: 0 },
        data: { label: 'Landstrom', rating: 16, hasRcd: true, rcdType: 'A', systemForm: 'TN-S' },
      },
      {
        id: 'ps-1',
        type: 'powerstation',
        position: { x: 300, y: 0 },
        data: {
          label: 'EcoFlow DELTA 2 Max',
          capacityWh: 2048,
          chemistry: 'LiFePO4',
          nominalVoltage: 12,
          continuousPower: 2400,
          hasTransferSwitch: true,
          transferSwitchAmps: 10,
          acInputLimitAmps: 10,
          chargerAmps: 100,
        },
      },
      {
        id: 'coffee-1',
        type: 'consumer230v',
        position: { x: 600, y: 0 },
        data: { label: 'Kaffeemaschine', watts: 1200 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-in',
        source: 'shore-1',
        sourceHandle: 'plus',
        target: 'ps-1',
        targetHandle: 'ac_in',
        type: 'cableEdge',
        data: { length: 2, crossSection: 2.5, fuseSize: 16, edgeDomain: 'AC_230V' },
      },
      {
        id: 'e-out',
        source: 'ps-1',
        sourceHandle: 'ac_out',
        target: 'coffee-1',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 1.5, crossSection: 2.5, fuseSize: 10, edgeDomain: 'AC_230V' },
      },
    ];

    // Mit regulärer Verifikation: genau eine AMP-008- und genau eine AMP-009-Warnung (keine Duplikate)
    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    const amp008 = result.current.filter(
      (w) => w.ruleId === 'AMP-008-transfer-switch-ampacity' && w.focusId === 'ps-1'
    );
    const amp009 = result.current.filter(
      (w) => w.ruleId === 'AMP-009-ac-input-limit' && w.focusId === 'ps-1'
    );
    expect(amp008).toHaveLength(1);
    expect(amp008[0]?.category).toBe('safety');
    expect(amp009).toHaveLength(1);
    expect(amp009[0]?.category).toBe('safety');

    // Ohne Kombi-Felder (nur maxDcInAmps gesetzt) darf AMP-009 NICHT ausgelöst werden
    const dcOnlyNodes: Node[] = nodes.map((n) =>
      n.id === 'ps-1'
        ? {
            ...n,
            data: {
              label: 'DC-Only Powerstation',
              capacityWh: 1024,
              chemistry: 'LiFePO4',
              nominalVoltage: 12,
              continuousPower: 1800,
              maxDcInAmps: 60,
              hasTransferSwitch: false,
            },
          }
        : n
    );
    const { result: dcOnlyResult } = renderHook(() => useLiveValidation(dcOnlyNodes, edges));
    expect(
      dcOnlyResult.current.some(
        (w) =>
          (w.ruleId === 'AMP-008-transfer-switch-ampacity' || w.ruleId === 'AMP-009-ac-input-limit') &&
          w.focusId === 'ps-1'
      )
    ).toBe(false);
  });
});

describe('Lichtmaschine & Euro-6-Steuerung (ALT-001 / ALT-002)', () => {
  const makeBoosterPlan = (
    starterData: Record<string, unknown>,
    boosterData: Record<string, unknown>,
    houseData: Record<string, unknown> = { role: 'house', chemistry: 'LiFePO4', nominalVoltage: 12 }
  ) => {
    const nodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Starterbatterie',
          role: 'starter',
          chemistry: 'AGM',
          nominalVoltage: 12,
          ...starterData,
        },
      },
      {
        id: 'booster',
        type: 'dcdcCharger',
        position: { x: 200, y: 0 },
        data: { label: 'Ladebooster', ...boosterData },
      },
      {
        id: 'house',
        type: 'battery',
        position: { x: 400, y: 0 },
        data: { label: 'Aufbaubatterie', ...houseData },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-in',
        source: 'starter',
        target: 'booster',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 35, length: 2 },
      },
      {
        id: 'e-out',
        source: 'booster',
        target: 'house',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 35, length: 2 },
      },
    ];
    return { nodes, edges };
  };

  it('meldet kritische Überlast (> 100 %) mit Ist- und Soll-Ampere bei 90-A-Lichtmaschine und 90-A-Booster + 20-A-Grundlast', () => {
    const { nodes, edges } = makeBoosterPlan(
      { alternatorAmps: 90, vehicleBaseLoadAmps: 20 },
      { amps: 90, efficiency: 90 }
    );
    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    const overload = result.current.find((w) => w.ruleId === 'ALT-001-alternator-overload');
    expect(overload).toBeDefined();
    expect(overload?.type).toBe('critical');
    expect(overload?.measuredValue).toContain('120 A');
    expect(overload?.expectedValue).toContain('90 A');
  });

  it('meldet Warnung bei > 80 % bis 100 % Lichtmaschinen-Auslastung', () => {
    // 70 A / 0.9 = 77.78 A + 20 A = 97.78 A / 115 A = 85 % → warning
    const { nodes, edges } = makeBoosterPlan({ alternatorAmps: 115 }, { amps: 70, efficiency: 90 });
    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    const highLoad = result.current.find((w) => w.ruleId === 'ALT-001-alternator-high-load');
    expect(highLoad).toBeDefined();
    expect(highLoad?.type).toBe('warning');
    expect(result.current.some((w) => w.ruleId === 'ALT-001-alternator-overload')).toBe(false);
  });

  it('meldet bei fehlendem alternatorAmps nur einen Info-Hinweis und keine falsche Überlast', () => {
    const { nodes, edges } = makeBoosterPlan({}, { amps: 90, efficiency: 90 });
    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    const missing = result.current.find((w) => w.ruleId === 'ALT-001-alternator-missing');
    expect(missing).toBeDefined();
    expect(missing?.type).toBe('info');
    expect(result.current.some((w) => w.ruleId === 'ALT-001-alternator-overload')).toBe(false);
    expect(result.current.some((w) => w.ruleId === 'ALT-001-alternator-high-load')).toBe(false);
  });

  it('warnt bei Euro-6-Lichtmaschine, wenn der Booster Spannungserkennung oder kein Steuersignal nutzt', () => {
    for (const controlSignal of ['voltage', 'none', undefined] as const) {
      const { nodes, edges } = makeBoosterPlan(
        { alternatorAmps: 150, smartAlternator: true },
        { amps: 30, efficiency: 87, controlSignal }
      );
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      const dplusWarn = result.current.find((w) => w.ruleId === 'ALT-002-euro6-dplus-missing');
      expect(dplusWarn, `controlSignal=${String(controlSignal)}`).toBeDefined();
      expect(dplusWarn?.type).toBe('warning');
    }
  });

  it('warnt NICHT bei Euro-6-Lichtmaschine, wenn D+ oder IGN konfiguriert ist', () => {
    for (const controlSignal of ['dplus', 'ign'] as const) {
      const { nodes, edges } = makeBoosterPlan(
        { alternatorAmps: 150, smartAlternator: true },
        { amps: 30, efficiency: 87, controlSignal }
      );
      const { result } = renderHook(() => useLiveValidation(nodes, edges));
      expect(result.current.some((w) => w.ruleId === 'ALT-002-euro6-dplus-missing')).toBe(false);
    }
  });

  it('überspringt Lichtmaschinen-Auslastung und meldet unverified Info-Hinweis bei mehrdeutiger Booster-Inselspannung', () => {
    const nodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Starterbatterie',
          role: 'starter',
          chemistry: 'AGM',
          nominalVoltage: 12,
          alternatorAmps: 90,
          vehicleBaseLoadAmps: 20,
        },
      },
      {
        id: 'booster',
        type: 'dcdcCharger',
        position: { x: 200, y: 0 },
        data: { label: 'Ladebooster 30A', amps: 30, efficiency: 92 },
      },
      {
        id: 'bus',
        type: 'busbar',
        position: { x: 350, y: 0 },
        data: { label: 'Aufbau Plus', role: 'positive' },
      },
      {
        id: 'h1',
        type: 'battery',
        position: { x: 500, y: 0 },
        data: { label: 'Aufbau 1', role: 'house', chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'h2',
        type: 'battery',
        position: { x: 500, y: 120 },
        data: { label: 'Aufbau 2', role: 'house', chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-in',
        source: 'starter',
        target: 'booster',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 16, length: 2 },
      },
      {
        id: 'e-out',
        source: 'booster',
        target: 'bus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 16, length: 2 },
      },
      {
        id: 'e-h1',
        source: 'bus',
        target: 'h1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 16, length: 1 },
      },
      {
        id: 'e-h2',
        source: 'bus',
        target: 'h2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 16, length: 1 },
      },
    ];

    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    const ambiguous = result.current.find((w) => w.ruleId === 'ALT-001-alternator-voltage-ambiguous');
    expect(ambiguous).toBeDefined();
    expect(ambiguous?.type).toBe('info');
    expect(ambiguous?.unverified).toBe(true);
    expect(result.current.some((w) => w.ruleId === 'ALT-001-alternator-overload')).toBe(false);
    expect(result.current.some((w) => w.ruleId === 'ALT-001-alternator-high-load')).toBe(false);
  });
});

describe('ELE-012: Einpolige Anschlüsse und Altplan-Kompatibilität', () => {
  it('meldet Minus-Kante am Sicherungskasten, Plus-Kante am Shunt und falschen Pol an typisierter Sammelschiene', () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie', capacity: 100 } },
      { id: 'shunt', type: 'shunt', position: { x: 100, y: 0 }, data: { label: 'SmartShunt' } },
      {
        id: 'fuse',
        type: 'fuse',
        position: { x: 200, y: 0 },
        data: { label: 'Sicherungskasten', rating: 40 },
      },
      {
        id: 'plus-bus',
        type: 'busbar',
        position: { x: 300, y: 0 },
        data: { label: 'Plus-Schiene', role: 'positive', rating: 250 },
      },
      { id: 'con', type: 'consumer', position: { x: 400, y: 0 }, data: { label: 'Kühlschrank', watts: 60 } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-shunt-plus',
        source: 'bat',
        target: 'shunt',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {},
      },
      {
        id: 'e-fuse-minus',
        source: 'bat',
        target: 'fuse',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: {},
      },
      {
        id: 'e-bus-minus',
        source: 'plus-bus',
        target: 'con',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: {},
      },
      // Korrekte Vergleichskante: Plus an Sicherungskasten
      {
        id: 'e-fuse-plus',
        source: 'plus-bus',
        target: 'fuse',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {},
      },
    ];

    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    const singlePoleWarnings = result.current.filter((w) => w.ruleId === 'ELE-012-single-pole-mismatch');

    expect(singlePoleWarnings).toHaveLength(3);
    expect(singlePoleWarnings.map((w) => w.focusId).sort()).toEqual([
      'e-bus-minus',
      'e-fuse-minus',
      'e-shunt-plus',
    ]);
    for (const warning of singlePoleWarnings) {
      expect(warning.type).toBe('critical');
      expect(warning.category).toBe('safety');
      expect(warning.unit).toBe('');
      expect(warning.remedy).toBeTruthy();
    }
  });

  it('meldet für untypisierte Alt-Sammelschienen ohne Rolle keine ELE-012-Falschwarnung', () => {
    const nodes: Node[] = [
      { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie', capacity: 100 } },
      { id: 'legacy-bus', type: 'busbar', position: { x: 200, y: 0 }, data: { label: 'Sammelschiene' } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      { id: 'e1', source: 'bat', target: 'legacy-bus', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
      {
        id: 'e2',
        source: 'bat',
        target: 'legacy-bus',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: {},
      },
    ];

    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    expect(result.current.filter((w) => w.ruleId === 'ELE-012-single-pole-mismatch')).toHaveLength(0);
  });
});

describe('Netzvorrangschaltung (ATS) & Kombi-Wechselrichter AC-Grenzen im Live-Report', () => {
  it('meldet eine Warnung für überlastete separate Netzvorrangschaltung (> 16 A)', () => {
    const nodes: Node[] = [
      {
        id: 'shore',
        type: 'shorePower',
        position: { x: 0, y: 0 },
        data: { label: 'Landstrom', rating: 32, hasRcd: true },
      },
      {
        id: 'inv',
        type: 'inverter',
        position: { x: 0, y: 120 },
        data: { label: 'WR', continuousPower: 4000, watts: 4000 },
      },
      {
        id: 'ats',
        type: 'transferSwitch',
        position: { x: 200, y: 60 },
        data: { label: 'ATS 16A', transferSwitchAmps: 16, interlocked: true },
      },
      {
        id: 'load',
        type: 'consumer230v',
        position: { x: 400, y: 60 },
        data: { label: 'Heizlüfter', watts: 4000 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-shore',
        source: 'shore',
        target: 'ats',
        sourceHandle: 'plus',
        targetHandle: 'ac_shore_in',
        data: { edgeDomain: 'AC_230V', length: 2 },
      },
      {
        id: 'e-inv',
        source: 'inv',
        target: 'ats',
        sourceHandle: 'plus',
        targetHandle: 'ac_inv_in',
        data: { edgeDomain: 'AC_230V', length: 2 },
      },
      {
        id: 'e-out',
        source: 'ats',
        target: 'load',
        sourceHandle: 'ac_out',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V', length: 2 },
      },
    ];

    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    const atsWarnings = result.current.filter(
      (w) => w.ruleId === 'AMP-008-transfer-switch-ampacity' && w.focusId === 'ats'
    );
    expect(atsWarnings).toHaveLength(1);
    expect(atsWarnings[0]?.type).not.toBe('info');
  });

  it('meldet Warnungen für überlasteten Kombi-Wechselrichter (Durchleitung + Ladegerät > 16 A)', () => {
    const nodes: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'LiFePO4', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8, role: 'house' },
      },
      {
        id: 'shore',
        type: 'shorePower',
        position: { x: 0, y: 160 },
        data: { label: 'Landstrom', rating: 32, hasRcd: true },
      },
      {
        id: 'mp',
        type: 'inverter',
        position: { x: 240, y: 80 },
        data: {
          label: 'Victron MultiPlus 12/1600/70',
          continuousPower: 1300,
          watts: 1300,
          chargerAmps: 70,
          chargerEfficiency: 90,
          hasTransferSwitch: true,
          transferSwitchAmps: 16,
          acInputLimitAmps: 16,
        },
      },
      {
        id: 'load',
        type: 'consumer230v',
        position: { x: 480, y: 80 },
        data: { label: 'Induktion', watts: 3000 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-dc',
        source: 'bat',
        target: 'mp',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1, crossSection: 50 },
      },
      {
        id: 'e-in',
        source: 'shore',
        target: 'mp',
        sourceHandle: 'plus',
        targetHandle: 'ac_in',
        data: { edgeDomain: 'AC_230V', length: 2 },
      },
      {
        id: 'e-out',
        source: 'mp',
        target: 'load',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V', length: 2 },
      },
    ];

    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    const atsWarnings = result.current.filter(
      (w) => w.ruleId === 'AMP-008-transfer-switch-ampacity' && w.focusId === 'mp'
    );
    const inputWarnings = result.current.filter(
      (w) => w.ruleId === 'AMP-009-ac-input-limit' && w.focusId === 'mp'
    );
    expect(atsWarnings).toHaveLength(1);
    expect(inputWarnings).toHaveLength(1);
  });
});

describe('NET-004-ac-backfeed im manuellen Live-Report ohne AutoWireReport', () => {
  it('zeigt eine kritische Sicherheitswarnung bei paralleler Einspeisung von Landstrom und Wechselrichter auf einen consumer230v', () => {
    const nodes: Node[] = [
      { id: 'shore', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'Landstrom' } },
      {
        id: 'inv',
        type: 'inverter',
        position: { x: 0, y: 160 },
        data: { label: 'Wechselrichter', continuousPower: 1500 },
      },
      {
        id: 'tv',
        type: 'consumer230v',
        position: { x: 320, y: 80 },
        data: { label: 'Steckdose', watts: 800 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-shore-tv',
        source: 'shore',
        target: 'tv',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V', length: 2, crossSection: 2.5 },
      },
      {
        id: 'e-inv-tv',
        source: 'inv',
        target: 'tv',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V', length: 2, crossSection: 2.5 },
      },
    ];

    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    const backfeedWarnings = result.current.filter((w) => w.ruleId === 'NET-004-ac-backfeed');
    expect(backfeedWarnings).toHaveLength(1);
    expect(backfeedWarnings[0]).toMatchObject({
      type: 'critical',
      category: 'safety',
      severity: 'critical',
      status: 'violated',
      focusId: 'tv',
      focusType: 'node',
    });
  });

  it('zeigt keine NET-004-ac-backfeed Warnung bei verriegelter Netzvorrangschaltung (interlocked: true)', () => {
    const nodes: Node[] = [
      { id: 'shore', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'Landstrom' } },
      {
        id: 'inv',
        type: 'inverter',
        position: { x: 0, y: 160 },
        data: { label: 'Wechselrichter', continuousPower: 1500 },
      },
      {
        id: 'ats',
        type: 'transferSwitch',
        position: { x: 200, y: 80 },
        data: { label: 'ATS', transferSwitchAmps: 16, interlocked: true },
      },
      {
        id: 'tv',
        type: 'consumer230v',
        position: { x: 400, y: 80 },
        data: { label: 'Steckdose', watts: 800 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'shore',
        target: 'ats',
        sourceHandle: 'plus',
        targetHandle: 'ac_shore_in',
        data: { edgeDomain: 'AC_230V', length: 2, crossSection: 2.5 },
      },
      {
        id: 'e2',
        source: 'inv',
        target: 'ats',
        sourceHandle: 'plus',
        targetHandle: 'ac_inv_in',
        data: { edgeDomain: 'AC_230V', length: 2, crossSection: 2.5 },
      },
      {
        id: 'e3',
        source: 'ats',
        target: 'tv',
        sourceHandle: 'ac_out',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V', length: 2, crossSection: 2.5 },
      },
    ];

    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    expect(result.current.filter((w) => w.ruleId === 'NET-004-ac-backfeed')).toEqual([]);
  });
});

describe('AMP-010 & AMP-011 Live-Validierung für Sammelschienen und Batterie-Shunts', () => {
  it('meldet fehlende Ratings als ungeprüft und Überlastung als kritisch ohne Duplikate zu Pass 3', () => {
    const nodes: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie', role: 'house', capacity: 200, chemistry: 'LiFePO4' },
      },
      {
        id: 'bus-plus',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Plus Busbar', role: 'positive', rating: 50 },
      },
      {
        id: 'shunt-1',
        type: 'shunt',
        position: { x: 200, y: 120 },
        data: { label: 'Smart Shunt' },
      },
      {
        id: 'load',
        type: 'consumer',
        position: { x: 420, y: 0 },
        data: { label: 'Großlast', watts: 1200, hours: 1 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'bat',
        target: 'bus-plus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 35, fuseSize: 125 },
      },
      {
        id: 'e2',
        source: 'bus-plus',
        target: 'load',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 35, fuseSize: 125 },
      },
      {
        id: 'e3',
        source: 'bat',
        target: 'shunt-1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 35 },
      },
      {
        id: 'e4',
        source: 'shunt-1',
        target: 'load',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 35 },
      },
    ];

    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    const busWarnings = result.current.filter(
      (w) => w.ruleId === 'AMP-010-busbar-ampacity' && w.focusId === 'bus-plus'
    );
    const shuntWarnings = result.current.filter(
      (w) => w.ruleId === 'AMP-011-shunt-ampacity' && w.focusId === 'shunt-1'
    );
    expect(busWarnings).toHaveLength(1);
    expect(shuntWarnings).toHaveLength(1);
    expect(shuntWarnings[0]!.unverified).toBe(true);
  });

  it('meldet bei umgekehrten Kanten an Sammelschiene und Shunt keinen doppelten Strom und erkennt echte Überlast', () => {
    const buildNodes = (busRating: number, shuntRating: number, watts: number): Node[] => [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie', role: 'house', capacity: 200, chemistry: 'LiFePO4' },
      },
      {
        id: 'bus-plus',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Plus Busbar', role: 'positive', rating: busRating },
      },
      {
        id: 'shunt-1',
        type: 'shunt',
        position: { x: 200, y: 120 },
        data: { label: 'Smart Shunt', rating: shuntRating },
      },
      {
        id: 'load',
        type: 'consumer',
        position: { x: 420, y: 0 },
        data: { label: 'Großlast', watts, hours: 1 },
      },
    ];
    // Beide Lastkanten bewusst umgekehrt gezeichnet (load -> bus-plus, load -> shunt-1)
    const reversedEdges: Edge<CableEdgeData>[] = [
      {
        id: 'e1',
        source: 'bat',
        target: 'bus-plus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 50, fuseSize: 200 },
      },
      {
        id: 'e2-rev',
        source: 'load',
        target: 'bus-plus',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 50, fuseSize: 200 },
      },
      {
        id: 'e3',
        source: 'bat',
        target: 'shunt-1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 50 },
      },
      {
        id: 'e4-rev',
        source: 'load',
        target: 'shunt-1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 50 },
      },
    ];

    // 1920 W / 12 V = 160 A ≤ 250 A Busbar & ≤ 200 A Shunt → keine falschen Überlastwarnungen
    const { result: okResult } = renderHook(() =>
      useLiveValidation(buildNodes(250, 200, 1920), reversedEdges)
    );
    expect(
      okResult.current.filter(
        (w) => w.ruleId === 'AMP-010-busbar-ampacity' || w.ruleId === 'AMP-011-shunt-ampacity'
      )
    ).toEqual([]);

    // 1920 W / 12 V = 160 A > 150 A Busbar & > 150 A Shunt → echte Überlast mit 160 A (nicht 320 A)
    const { result: overResult } = renderHook(() =>
      useLiveValidation(buildNodes(150, 150, 1920), reversedEdges)
    );
    const busOver = overResult.current.filter(
      (w) => w.ruleId === 'AMP-010-busbar-ampacity' && w.focusId === 'bus-plus'
    );
    const shuntOver = overResult.current.filter(
      (w) => w.ruleId === 'AMP-011-shunt-ampacity' && w.focusId === 'shunt-1'
    );
    expect(busOver).toHaveLength(1);
    expect(busOver[0]!.message).toContain('160');
    expect(busOver[0]!.message).not.toContain('320');
    expect(shuntOver).toHaveLength(1);
    expect(shuntOver[0]!.message).toContain('160');
    expect(shuntOver[0]!.message).not.toContain('320');
  });
});

describe('useLiveValidation & useVerificationReport — Grenzfälle, Bank-Fragen, A5b, ALT-001, AutoWire & Routing', () => {
  it('nutzt electricalRevision als Memo-Key in useVerificationReport und verarbeitet fehlende Labels/Typen', () => {
    const nodes: Node[] = [
      {
        id: 'b1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '   ', role: 'house', capacity: 100, chemistry: true },
      },
      {
        id: 'c1',
        type: 'consumer',
        position: { x: 200, y: 0 },
        data: { label: '', watts: Number.NaN, amps: -5 },
      },
      {
        id: 'c2',
        position: { x: 400, y: 0 },
        data: { label: 42, watts: -10 },
      } as unknown as Node,
    ];
    const edges: Edge<CableEdgeData>[] = [];

    const { result, rerender } = renderHook(
      ({ rev }: { rev?: number }) => ({
        report: useVerificationReport(nodes, edges, rev),
        warnings: useLiveValidation(nodes, edges, undefined, undefined, rev),
      }),
      { initialProps: { rev: 1 as number | undefined } }
    );
    const firstReport = result.current.report;
    rerender({ rev: 1 });
    expect(result.current.report).toBe(firstReport);

    rerender({ rev: undefined });
    expect(result.current.report).toBeDefined();
    const dataErrors = result.current.warnings.filter((w) => w.ruleId === 'DATA-001-invalid-load-value');
    expect(dataErrors.length).toBeGreaterThanOrEqual(2);
  });

  it('meldet Batteriebank-Fragen (missing-counts, member-count-mismatch, declaration-mismatch) und Einpol-Polungsfehler (A5b)', () => {
    const nodes: Node[] = [
      // Bank 1: missing-counts (series-parallel ohne bankSeries/bankParallel)
      {
        id: 'b-mc-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'MC 1',
          role: 'house',
          capacity: 100,
          bankId: 'bank-mc',
          bankTopology: 'series-parallel',
        },
      },
      {
        id: 'b-mc-2',
        type: 'battery',
        position: { x: 0, y: 80 },
        data: {
          label: 'MC 2',
          role: 'house',
          capacity: 100,
          bankId: 'bank-mc',
          bankTopology: 'series-parallel',
        },
      },
      // Bank 2: member-count-mismatch (2*2=4 aber nur 2 Mitglieder)
      {
        id: 'b-mm-1',
        type: 'battery',
        position: { x: 120, y: 0 },
        data: {
          label: 'MM 1',
          role: 'house',
          capacity: 100,
          bankId: 'bank-mm',
          bankTopology: 'series-parallel',
          bankSeries: 2,
          bankParallel: 2,
        },
      },
      {
        id: 'b-mm-2',
        type: 'battery',
        position: { x: 120, y: 80 },
        data: {
          label: 'MM 2',
          role: 'house',
          capacity: 100,
          bankId: 'bank-mm',
          bankTopology: 'series-parallel',
          bankSeries: 2,
          bankParallel: 2,
        },
      },
      // Bank 3: declaration-mismatch (eine Batterie series, eine parallel)
      {
        id: 'b-dm-1',
        type: 'battery',
        position: { x: 240, y: 0 },
        data: { label: 'DM 1', role: 'house', capacity: 100, bankId: 'bank-dm', bankTopology: 'series' },
      },
      {
        id: 'b-dm-2',
        type: 'battery',
        position: { x: 240, y: 80 },
        data: { label: 'DM 2', role: 'house', capacity: 100, bankId: 'bank-dm', bankTopology: 'parallel' },
      },
      // Einpolige Bauteile für Rule A5b
      { id: 'f1', type: 'fuse', position: { x: 360, y: 0 }, data: { label: 'Sicherung', rating: 30 } },
      { id: 'sh1', type: 'shunt', position: { x: 360, y: 80 }, data: { label: 'Shunt', rating: 500 } },
      {
        id: 'bus1',
        type: 'busbar',
        position: { x: 360, y: 160 },
        data: { label: 'Plus-Bus', role: 'positive', rating: 200 },
      },
      {
        id: 'sw1',
        type: 'mainSwitch',
        position: { x: 360, y: 240 },
        data: { label: 'Hauptschalter', rating: 200 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      // fuse an minus (source)
      {
        id: 'e-f',
        source: 'f1',
        target: 'b-mc-1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 10 },
      },
      // shunt an plus (target)
      {
        id: 'e-sh',
        source: 'b-mc-1',
        target: 'sh1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 10 },
      },
      // positive busbar an minus (target)
      {
        id: 'e-bus',
        source: 'b-mc-1',
        target: 'bus1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 10 },
      },
      // mainSwitch an minus (target)
      {
        id: 'e-sw',
        source: 'b-mc-1',
        target: 'sw1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 0.5, crossSection: 10 },
      },
      // AC_230V Kante wird in A5b übersprungen
      {
        id: 'e-ac-skip',
        source: 'b-mc-1',
        target: 'f1',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'AC_230V', length: 1, crossSection: 2.5 },
      },
    ];

    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    const rules = new Set(result.current.map((w) => w.ruleId));
    expect(rules.has('BANK-MISSING-COUNTS')).toBe(true);
    expect(rules.has('BANK-COUNT-MISMATCH')).toBe(true);
    expect(rules.has('BANK-DECLARATION-MISMATCH')).toBe(true);
    expect(result.current.filter((w) => w.id.startsWith('single-pole-mismatch-'))).toHaveLength(4);
  });

  it('durchläuft findConnectedStarterBatteries über Sammelschiene mit Entkopplung und ignoriert AC/Solar-Kanten', () => {
    const nodes: Node[] = [
      {
        id: 'starter',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Starterbatterie',
          role: 'starter',
          capacity: 95,
          alternatorAmps: 70,
          smartAlternator: true,
        },
      },
      {
        id: 'bus-st',
        type: 'busbar',
        position: { x: 150, y: 0 },
        data: { label: 'Starter-Bus', role: 'positive', rating: 200 },
      },
      {
        id: 'inv-dec',
        type: 'inverter',
        position: { x: 150, y: 120 },
        data: { label: 'WR', continuousPower: 500 },
      },
      {
        id: 'dcdc',
        type: 'dcdcCharger',
        position: { x: 300, y: 0 },
        data: { label: 'Ladebooster 60A', amps: 60 },
      },
      {
        id: 'house',
        type: 'battery',
        position: { x: 450, y: 0 },
        data: { label: 'Aufbau', role: 'house', capacity: 200 },
      },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-st-bus',
        source: 'starter',
        target: 'bus-st',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 16 },
      },
      {
        id: 'e-bus-inv',
        source: 'bus-st',
        target: 'inv-dec',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 16 },
      },
      {
        id: 'e-bus-ac',
        source: 'bus-st',
        target: 'inv-dec',
        sourceHandle: 'ac_out',
        targetHandle: 'ac_in',
        data: { edgeDomain: 'AC_230V', length: 1, crossSection: 2.5 },
      },
      {
        id: 'e-bus-dcdc',
        source: 'bus-st',
        target: 'dcdc',
        sourceHandle: 'plus',
        targetHandle: 'in_plus',
        data: { edgeDomain: 'DC_12V', length: 2, crossSection: 16 },
      },
      {
        id: 'e-dcdc-ac-ignore',
        source: 'inv-dec',
        target: 'dcdc',
        sourceHandle: 'ac_out',
        targetHandle: 'in_plus',
        data: { edgeDomain: 'AC_230V', length: 1, crossSection: 2.5 },
      },
      {
        id: 'e-dcdc-house',
        source: 'dcdc',
        target: 'house',
        sourceHandle: 'out_plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 16 },
      },
    ];

    const { result } = renderHook(() => useLiveValidation(nodes, edges));
    const rules = new Set(result.current.map((w) => w.ruleId));
    expect(rules.has('ALT-001-alternator-overload') || rules.has('ALT-002-smart-alternator-signal')).toBe(
      true
    );
  });

  it('bildet AutoWireReport-Konflikte/Fragen und alle Routing-Contract-/Lock-Violations (I1/I2/I3, contract, lock) ab', () => {
    const nodes: Node[] = [
      {
        id: 'bat',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbau', role: 'house', capacity: 100 },
      },
      { id: 'load', type: 'consumer', position: { x: 200, y: 0 }, data: { label: 'Licht', watts: 24 } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-locked',
        source: 'bat',
        target: 'load',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: {
          edgeDomain: 'DC_12V',
          length: 1,
          crossSection: 2.5,
          intent: 'locked',
          locked: true,
        },
      },
      {
        id: 'e-free',
        source: 'bat',
        target: 'load',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 2.5 },
      },
    ];

    const autoWireReport: AutoWireReport = {
      conflicts: [
        {
          kind: 'pinned-edge-violates-rule',
          ruleId: 'AUTO-PROT-001',
          severity: 'warning',
          message: 'Kantenkonflikt',
          nodeIds: ['bat'],
          edgeIds: ['e-locked'],
        },
        {
          kind: 'ambiguous-battery-topology',
          ruleId: 'AUTO-CUSTOM-RULE',
          severity: 'critical',
          message: 'Knotenkonflikt',
          nodeIds: ['bat'],
          edgeIds: [],
        },
        {
          kind: 'voltage-mismatch',
          ruleId: 'AUTO-PLAN-RULE',
          severity: 'info',
          message: 'Plankonflikt ohne Ziel',
          nodeIds: [],
          edgeIds: [],
        },
        {
          kind: 'dropped-user-edge',
          ruleId: 'AUTO-STALE',
          severity: 'warning',
          message: 'Veralteter Konflikt',
          nodeIds: ['deleted-node'],
          edgeIds: [],
        },
      ],
      questions: ['Welche Verschaltung soll verwendet werden?'],
    };

    act(() => clearCableRoutes());
    publishCableRouteFinalValidation({
      status: 'INVALID',
      edgeCount: 2,
      counts: {
        edgeNodeCollisions: 1,
        edgeEdgeOverlaps: 1,
        clearanceViolations: 1,
        lockedRouteViolations: 5,
      },
      violations: [
        { invariant: 'I1', edgeId: 'e-free', otherId: 'e-locked', detail: 'Kollision über otherId' },
        { invariant: 'I2', edgeId: 'e-locked', otherId: 'e-free', detail: 'Überdeckung I2' },
        { invariant: 'I3', edgeId: 'e-locked', detail: 'Mindestabstand I3' },
        { invariant: 'I1', edgeId: 'e-free', otherId: 'bat', detail: 'Nicht gesperrt -> überspringen' },
      ],
      contractViolations: [
        {
          code: 'ROUTE-MISSING-NODE',
          edgeId: 'e-locked',
          nodeId: 'bat',
          detail: 'Fehlender Knoten',
          remedy: 'Eigener Tipp',
        },
        {
          code: 'ROUTE-UNKNOWN-HANDLE',
          edgeId: 'e-locked',
          handleId: 'ghost',
          detail: 'Unbekannter Anschluss',
        },
        { code: 'ROUTE-OWN-NODE', edgeId: 'e-locked', detail: 'Layout-Vertrag -> nicht doppelt melden' },
      ],
      lockedRouteViolations: [
        { code: 'ROUTE-LOCK-MISSING', edgeId: 'e-locked', detail: 'Snapshot fehlt' },
        { code: 'ROUTE-LOCK-GEOMETRY', edgeId: 'e-locked', detail: 'Geometrie geändert' },
        { code: 'ROUTE-LOCK-INVALID', edgeId: 'e-locked', detail: 'Weg ungültig' },
        {
          code: 'ROUTE-LOCK-OTHER' as 'ROUTE-LOCK-INVALID',
          edgeId: 'e-locked',
          detail: 'Unbekannter Lock-Code',
        },
        { code: 'ROUTE-LOCK-MISSING', edgeId: 'e-free', detail: 'Freie Kante -> überspringen' },
      ],
    });

    try {
      const { result } = renderHook(() => useLiveValidation(nodes, edges, undefined, autoWireReport));
      const ids = result.current.map((w) => w.id);
      const rules = new Set(result.current.map((w) => w.ruleId));

      expect(ids).toContain('autowire-AUTO-PROT-001-e-locked');
      expect(ids).toContain('autowire-AUTO-CUSTOM-RULE-bat');
      expect(ids).toContain('autowire-AUTO-PLAN-RULE-plan');
      expect(ids.some((id) => id.includes('AUTO-STALE'))).toBe(false);
      expect(rules.has('AUTO-OPEN-QUESTION')).toBe(true);
      expect(rules.has('ROUTE-LOCK-I1')).toBe(true);
      expect(rules.has('ROUTE-LOCK-I2')).toBe(true);
      expect(rules.has('ROUTE-LOCK-I3')).toBe(true);
      expect(rules.has('ROUTE-MISSING-NODE')).toBe(true);
      expect(rules.has('ROUTE-UNKNOWN-HANDLE')).toBe(true);
      expect(rules.has('ROUTE-OWN-NODE')).toBe(false);
      expect(rules.has('ROUTE-LOCK-MISSING')).toBe(true);
      expect(rules.has('ROUTE-LOCK-GEOMETRY')).toBe(true);
      expect(rules.has('ROUTE-LOCK-INVALID')).toBe(true);
    } finally {
      act(() => clearCableRoutes());
    }
  });
});
