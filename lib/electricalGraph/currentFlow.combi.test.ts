import { describe, expect, it } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import { explainCableCurrent, getCableCurrents } from './currentFlow';
import type { CableEdgeData } from '../../components/edges/CableEdge';

const mkNode = (id: string, type: string, data: Record<string, unknown>): Node => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data,
});

const mkEdge = (
  id: string,
  source: string,
  target: string,
  sourceHandle: string,
  targetHandle: string,
  data: Partial<CableEdgeData> = {}
): Edge<CableEdgeData> => ({ id, source, target, sourceHandle, targetHandle, data }) as Edge<CableEdgeData>;

describe('currentFlow — bidirektionale Kombi-Wechselrichter-Physik & ATS', () => {
  it('dimensioniert DC-Kabel des Kombi-Wechselrichters auf max(Wechselrichter-Strom, chargerAmps)', () => {
    // 300 W / (12,8 * 0,9375) / 0,85 ≈ 29,41 A < 70 A chargerAmps ⇒ 70 A gewinnt
    const nodes: Node[] = [
      mkNode('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8, role: 'house' }),
      mkNode('inv', 'inverter', {
        label: 'MultiPlus 12/1600/70',
        continuousPower: 300,
        watts: 300,
        chargerAmps: 70,
        chargerEfficiency: 90,
        hasTransferSwitch: true,
        transferSwitchAmps: 16,
        acInputLimitAmps: 16,
      }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      mkEdge('dc-plus', 'bat', 'inv', 'plus', 'plus'),
      mkEdge('dc-minus', 'bat', 'inv', 'minus', 'minus'),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('dc-plus')?.operatingCurrent).toBeCloseTo(70, 1);
    expect(model.byEdgeId.get('dc-minus')?.operatingCurrent).toBeCloseTo(70, 1);
    expect(model.byEdgeId.get('dc-plus')?.direction).toBe('bidirectional');
    expect(model.dualRoleTopology.get('inv')).toBe('bidirectional-converter');
  });

  it('berechnet AC-Landstrom-Eingangsstrom am Kombi als Durchleitung + Lade-Eingangsstrom', () => {
    // MultiPlus 12/1600/70 (70 A Lader, 90 % Effizienz, 12,8 V) + 3000 W 230-V-Last:
    // Durchleitung = 3000 / 230 = 13,043 A
    // Lader AC = (70 * 12,8) / 230 / 0,90 = 4,33 A
    // Summe ac_in ≈ 17,37 A (> 16 A ATS / AC-Limit)
    const nodes: Node[] = [
      mkNode('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8, role: 'house' }),
      mkNode('shore', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
      mkNode('inv', 'inverter', {
        label: 'Victron MultiPlus 12/1600/70',
        continuousPower: 1300,
        watts: 1300,
        chargerAmps: 70,
        chargerEfficiency: 90,
        hasTransferSwitch: true,
        transferSwitchAmps: 16,
        acInputLimitAmps: 16,
      }),
      mkNode('load1', 'consumer230v', { label: 'Induktion', watts: 2000 }),
      mkNode('load2', 'consumer230v', { label: 'Föhn', watts: 1000 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      mkEdge('dc-plus', 'bat', 'inv', 'plus', 'plus'),
      mkEdge('ac-in', 'shore', 'inv', 'plus', 'ac_in', { edgeDomain: 'AC_230V' }),
      mkEdge('ac-out-1', 'inv', 'load1', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
      mkEdge('ac-out-2', 'inv', 'load2', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
    ];

    const model = getCableCurrents(nodes, edges);
    const expectedChargerAc = Number(((70 * 12.8) / 230 / 0.9).toFixed(2));
    const expectedPassThrough = 3000 / 230;
    expect(model.byEdgeId.get('ac-in')?.operatingCurrent).toBeCloseTo(
      expectedPassThrough + expectedChargerAc,
      1
    );
    expect(model.byEdgeId.get('ac-out-1')?.operatingCurrent).toBeCloseTo(2000 / 230, 1);
    expect(model.byEdgeId.get('ac-out-2')?.operatingCurrent).toBeCloseTo(1000 / 230, 1);
  });

  it('nutzt 90-%-Standardwirkungsgrad bei leerer chargerEfficiency (wie acBatteryCharger)', () => {
    const nodes: Node[] = [
      mkNode('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12, role: 'house' }),
      mkNode('shore', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
      mkNode('inv', 'inverter', {
        label: 'Kombi ohne Effizienzangabe',
        continuousPower: 1300,
        chargerAmps: 70,
        hasTransferSwitch: true,
        transferSwitchAmps: 16,
        acInputLimitAmps: 16,
      }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      mkEdge('ac-in', 'shore', 'inv', 'plus', 'ac_in', { edgeDomain: 'AC_230V' }),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('ac-in')?.operatingCurrent).toBeCloseTo((70 * 12) / 230 / 0.9, 1);
  });

  it('meldet ac_in als unbestimmbar (null), wenn ein nachgelagerter 230-V-Verbraucher keine Watt-Angabe hat', () => {
    const nodes: Node[] = [
      mkNode('shore', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
      mkNode('inv', 'inverter', {
        label: 'Kombi',
        continuousPower: 1300,
        chargerAmps: 70,
        hasTransferSwitch: true,
        transferSwitchAmps: 16,
        acInputLimitAmps: 16,
      }),
      mkNode('unknown-load', 'consumer230v', { label: 'Unbekanntes Gerät' }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      mkEdge('ac-in', 'shore', 'inv', 'plus', 'ac_in', { edgeDomain: 'AC_230V' }),
      mkEdge('ac-out', 'inv', 'unknown-load', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('ac-in')?.operatingCurrent).toBeNull();
  });

  it('summiert Landstrom und Wechselrichter hinter einer separaten Netzvorrangschaltung (transferSwitch) NICHT doppelt', () => {
    const nodes: Node[] = [
      mkNode('shore', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
      mkNode('inv', 'inverter', { label: 'WR', continuousPower: 2500, watts: 2500 }),
      mkNode('ats', 'transferSwitch', { label: 'ATS', transferSwitchAmps: 16, interlocked: true }),
      mkNode('load', 'consumer230v', { label: 'Wasserkocher', watts: 2000 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      mkEdge('e-shore', 'shore', 'ats', 'plus', 'ac_shore_in', { edgeDomain: 'AC_230V' }),
      mkEdge('e-inv', 'inv', 'ats', 'plus', 'ac_inv_in', { edgeDomain: 'AC_230V' }),
      mkEdge('e-out', 'ats', 'load', 'ac_out', 'plus', { edgeDomain: 'AC_230V' }),
    ];

    const model = getCableCurrents(nodes, edges);
    const expected = 2000 / 230;
    expect(model.byEdgeId.get('e-shore')?.operatingCurrent).toBeCloseTo(expected, 1);
    expect(model.byEdgeId.get('e-inv')?.operatingCurrent).toBeCloseTo(expected, 1);
    expect(model.byEdgeId.get('e-out')?.operatingCurrent).toBeCloseTo(expected, 1);
  });

  it('explainCableCurrent formatiert fehlende Kanten, bekannte Ströme mit Contributors/Annahmen und unbekannte Ströme', () => {
    const nodes: Node[] = [
      mkNode('shore', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
      mkNode('inv', 'inverter', { label: 'MultiPlus', continuousPower: 2000, watts: 2000 }),
      mkNode('load-known', 'consumer230v', { label: 'Fön', watts: 1150 }),
      mkNode('load-unknown', 'consumer230v', { label: 'Unbekannt' }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      mkEdge('e-known', 'shore', 'load-known', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
      mkEdge('e-unknown', 'inv', 'load-unknown', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
    ];
    const model = getCableCurrents(nodes, edges);
    const labels = new Map<string, string>([
      ['shore', 'Landstrom'],
      ['load-known', 'Fön'],
    ]);

    expect(explainCableCurrent(model, 'missing-edge', labels)).toContain('nicht im Strommodell');

    const knownText = explainCableCurrent(model, 'e-known', labels);
    expect(knownText).toContain('Landstrom → Fön (e-known)');
    expect(knownText).toContain('Ib = 5.0 A');
    expect(knownText).toContain('Contributors:');

    const unknownText = explainCableCurrent(model, 'e-unknown', labels);
    expect(unknownText).toContain('Ib = nicht bestimmbar');
    expect(unknownText).toContain('inv → load-unknown (e-unknown)');
  });

  it('Powerstation behält acInputLimitAmps (10 A) bei 200-W-Last ohne chargerAmps und speist nicht über ac_in zurück', () => {
    const nodes: Node[] = [
      mkNode('shore', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
      mkNode('ac-bus', 'busbar', { label: 'AC-Verteiler', rating: 16 }),
      mkNode('shore-load', 'consumer230v', { label: 'Landstrom-Heizer', watts: 1000 }),
      mkNode('ps', 'powerstation', {
        label: 'EcoFlow DELTA 2',
        continuousPower: 1800,
        acInputLimitAmps: 10,
        transferSwitchAmps: 10,
        hasTransferSwitch: true,
      }),
      mkNode('ps-load', 'consumer230v', { label: 'Laptop', watts: 200 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      mkEdge('e-shore-bus', 'shore', 'ac-bus', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
      mkEdge('e-bus-shore-load', 'ac-bus', 'shore-load', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
      mkEdge('e-bus-ps-in', 'ac-bus', 'ps', 'plus', 'ac_in', { edgeDomain: 'AC_230V' }),
      mkEdge('e-ps-out', 'ps', 'ps-load', 'ac_out', 'plus', { edgeDomain: 'AC_230V' }),
    ];

    const model = getCableCurrents(nodes, edges);
    // ac_in behält acInputLimitAmps (10 A) statt auf 200/230 ≈ 0.87 A zusammenzubrechen
    expect(model.byEdgeId.get('e-bus-ps-in')?.operatingCurrent).toBeCloseTo(10, 2);
    // ac_out führt ausschließlich die 200-W-Last
    expect(model.byEdgeId.get('e-ps-out')?.operatingCurrent).toBeCloseTo(200 / 230, 2);
    // Keine Rückspeisung der Powerstation über ac_in auf die Landstrom-Last
    const shoreLoadEdge = model.byEdgeId.get('e-bus-shore-load');
    expect(shoreLoadEdge?.operatingCurrent).toBeCloseTo(1000 / 230, 2);
    expect(shoreLoadEdge?.contributingSources.some((c) => c.componentId === 'ps')).toBe(false);
  });

  it('Powerstation ohne acInputLimitAmps, chargerAmps und AC-Last lässt ac_in-Strom null (Regel M)', () => {
    const nodes: Node[] = [
      mkNode('shore', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
      mkNode('ps', 'powerstation', { label: 'Unkonfigurierte Powerstation', continuousPower: 1800 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      mkEdge('e-shore-ps', 'shore', 'ps', 'plus', 'ac_in', { edgeDomain: 'AC_230V' }),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('e-shore-ps')?.operatingCurrent).toBeNull();
  });
});
