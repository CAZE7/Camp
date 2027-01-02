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

  it('isoliert ac_inv_in gegen ac_shore_in an einer verriegelten ATS (keine Rückspeisung in Landstrom-Lasten und AC-Lader)', () => {
    // Dual-Source-Plan:
    // - Landstrom → Verteiler (fi) → Landstrom-Last (2000 W), AC-Lader (20 A @ 12,8 V, η=90 %), ATS:ac_shore_in
    // - Batterie (12,8 V) → Wechselrichter (1000 W, η=85 %) → ATS:ac_inv_in
    // - ATS:ac_out → Insel-Last (500 W)
    const nodes: Node[] = [
      mkNode('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8, role: 'house' }),
      mkNode('shore', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
      mkNode('fi', 'busbar', { label: 'AC-Verteiler' }),
      mkNode('shoreLoad', 'consumer230v', { label: 'Heizlüfter', watts: 2000 }),
      mkNode('chg', 'acBatteryCharger', { label: 'AC-Lader', amps: 20, efficiency: 90 }),
      mkNode('inv', 'inverter', { label: 'WR', continuousPower: 1000, watts: 1000, efficiency: 85 }),
      mkNode('ats', 'transferSwitch', { label: 'ATS', transferSwitchAmps: 16, interlocked: true }),
      mkNode('islandLoad', 'consumer230v', { label: 'Steckdose Insel', watts: 500 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      mkEdge('e-bat-inv', 'bat', 'inv', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      mkEdge('e-bat-inv-m', 'bat', 'inv', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      mkEdge('e-shore-fi', 'shore', 'fi', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
      mkEdge('e-fi-shoreLoad', 'fi', 'shoreLoad', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
      mkEdge('e-fi-chg', 'fi', 'chg', 'plus', 'ac_in', { edgeDomain: 'AC_230V' }),
      mkEdge('e-fi-ats', 'fi', 'ats', 'plus', 'ac_shore_in', { edgeDomain: 'AC_230V' }),
      mkEdge('e-inv-ats', 'inv', 'ats', 'plus', 'ac_inv_in', { edgeDomain: 'AC_230V' }),
      mkEdge('e-ats-island', 'ats', 'islandLoad', 'ac_out', 'plus', { edgeDomain: 'AC_230V' }),
    ];

    const model = getCableCurrents(nodes, edges);

    // DC-Wechselrichterstrom basiert nur auf max(1000 W, 500 W Insel) = 1000 W → 98,04 A (nicht 245,1 A).
    const expectedInvDc = 1000 / (12.8 * 0.9375) / 0.85;
    expect(model.byEdgeId.get('e-bat-inv')?.operatingCurrent).toBeCloseTo(expectedInvDc, 1);

    // WR → ATS trägt nur die Insel-Last (500 W / 230 V ≈ 2,17 A, nicht 10,87 A).
    const expectedIslandAc = 500 / 230;
    expect(model.byEdgeId.get('e-inv-ats')?.operatingCurrent).toBeCloseTo(expectedIslandAc, 2);
    expect(model.byEdgeId.get('e-ats-island')?.operatingCurrent).toBeCloseTo(expectedIslandAc, 2);

    // Landstrom-Abgänge werden nicht vom Wechselrichter gespeist.
    const shoreLoadEdge = model.byEdgeId.get('e-fi-shoreLoad');
    expect(shoreLoadEdge?.operatingCurrent).toBeCloseTo(2000 / 230, 2);
    expect(shoreLoadEdge?.contributingSources.some((c) => c.componentId === 'inv')).toBe(false);

    const chgAcExpected = Number(((20 * 12.8) / 230 / 0.9).toFixed(2));
    const chgEdge = model.byEdgeId.get('e-fi-chg');
    expect(chgEdge?.operatingCurrent).toBeCloseTo(chgAcExpected, 2);
    expect(chgEdge?.contributingSources.some((c) => c.componentId === 'inv')).toBe(false);

    // Landstrom-Zuleitung trägt Landstrom-Last + AC-Lader + Insel-Last.
    expect(model.byEdgeId.get('e-shore-fi')?.operatingCurrent).toBeCloseTo(
      2000 / 230 + chgAcExpected + expectedIslandAc,
      1
    );
  });

  it('behält bei nicht verriegelter oder unkonfigurierter ATS konservative Durchkopplung aller Ports', () => {
    for (const atsData of [
      { label: 'ATS offen', transferSwitchAmps: 16, interlocked: false },
      { label: 'ATS unkonfiguriert', transferSwitchAmps: 16 },
    ]) {
      const nodes: Node[] = [
        mkNode('bat', 'battery', {
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          role: 'house',
        }),
        mkNode('shore', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
        mkNode('fi', 'busbar', { label: 'AC-Verteiler' }),
        mkNode('shoreLoad', 'consumer230v', { label: 'Heizlüfter', watts: 2000 }),
        mkNode('inv', 'inverter', { label: 'WR', continuousPower: 1000, watts: 1000, efficiency: 85 }),
        mkNode('ats', 'transferSwitch', atsData),
        mkNode('islandLoad', 'consumer230v', { label: 'Steckdose Insel', watts: 500 }),
      ];
      const edges: Edge<CableEdgeData>[] = [
        mkEdge('e-bat-inv', 'bat', 'inv', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
        mkEdge('e-shore-fi', 'shore', 'fi', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
        mkEdge('e-fi-shoreLoad', 'fi', 'shoreLoad', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
        mkEdge('e-fi-ats', 'fi', 'ats', 'plus', 'ac_shore_in', { edgeDomain: 'AC_230V' }),
        mkEdge('e-inv-ats', 'inv', 'ats', 'plus', 'ac_inv_in', { edgeDomain: 'AC_230V' }),
        mkEdge('e-ats-island', 'ats', 'islandLoad', 'ac_out', 'plus', { edgeDomain: 'AC_230V' }),
      ];

      const model = getCableCurrents(nodes, edges);
      // Ohne Verriegelung koppelt die ATS alle Ports konservativ (2000 W + 500 W = 2500 W).
      expect(model.byEdgeId.get('e-bat-inv')?.operatingCurrent).toBeCloseTo(2500 / (12.8 * 0.9375) / 0.85, 1);
      expect(model.byEdgeId.get('e-inv-ats')?.operatingCurrent).toBeCloseTo(2500 / 230, 1);
    }
  });

  it('fällt bei fehlendem oder unbekanntem ATS-Handle fail-closed zurück (keine ungeprüfte Isolation)', () => {
    const nodes: Node[] = [
      mkNode('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8, role: 'house' }),
      mkNode('shore', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
      mkNode('fi', 'busbar', { label: 'AC-Verteiler' }),
      mkNode('shoreLoad', 'consumer230v', { label: 'Heizlüfter', watts: 2000 }),
      mkNode('inv', 'inverter', { label: 'WR', continuousPower: 1000, watts: 1000, efficiency: 85 }),
      mkNode('ats', 'transferSwitch', { label: 'ATS', transferSwitchAmps: 16, interlocked: true }),
      mkNode('islandLoad', 'consumer230v', { label: 'Steckdose Insel', watts: 500 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      mkEdge('e-bat-inv', 'bat', 'inv', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      mkEdge('e-shore-fi', 'shore', 'fi', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
      mkEdge('e-fi-shoreLoad', 'fi', 'shoreLoad', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
      mkEdge('e-fi-ats', 'fi', 'ats', 'plus', 'ac_shore_in', { edgeDomain: 'AC_230V' }),
      // Unbekanntes Ziel-Handle am ATS-Wechselrichter-Eingang → darf keine Isolation annehmen.
      mkEdge('e-inv-ats', 'inv', 'ats', 'plus', 'unknown_handle', { edgeDomain: 'AC_230V' }),
      mkEdge('e-ats-island', 'ats', 'islandLoad', 'ac_out', 'plus', { edgeDomain: 'AC_230V' }),
    ];

    const model = getCableCurrents(nodes, edges);
    expect(model.byEdgeId.get('e-bat-inv')?.operatingCurrent).toBeCloseTo(2500 / (12.8 * 0.9375) / 0.85, 1);
    expect(model.byEdgeId.get('e-inv-ats')?.operatingCurrent).toBeCloseTo(2500 / 230, 1);
  });

  it('blockiert umgekehrte ac_in-Kante am Kombi-Wechselrichter (keine Landstrom-Lasten in DC-Batteriestrom)', () => {
    const nodes: Node[] = [
      mkNode('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8, role: 'house' }),
      mkNode('shore', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
      mkNode('ac-bus', 'busbar', { label: 'AC-Verteiler', rating: 16 }),
      mkNode('shore-load', 'consumer230v', { label: 'Landstrom-Heizer', watts: 2260 }),
      mkNode('inv', 'inverter', {
        label: 'MultiPlus 12/1000',
        continuousPower: 1000,
        watts: 1000,
        efficiency: 85,
        chargerAmps: 50,
        chargerEfficiency: 90,
        hasTransferSwitch: true,
        transferSwitchAmps: 16,
        acInputLimitAmps: 16,
      }),
      mkNode('island-load', 'consumer230v', { label: 'Insel-Steckdose', watts: 500 }),
    ];
    const baseEdges: Edge<CableEdgeData>[] = [
      mkEdge('e-dc-plus', 'bat', 'inv', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      mkEdge('e-dc-minus', 'bat', 'inv', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      mkEdge('e-shore-bus', 'shore', 'ac-bus', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
      mkEdge('e-bus-shore-load', 'ac-bus', 'shore-load', 'plus', 'plus', { edgeDomain: 'AC_230V' }),
      mkEdge('e-inv-out', 'inv', 'island-load', 'ac_out', 'plus', { edgeDomain: 'AC_230V' }),
    ];

    const forwardModel = getCableCurrents(nodes, [
      ...baseEdges,
      mkEdge('e-ac-in', 'ac-bus', 'inv', 'plus', 'ac_in', { edgeDomain: 'AC_230V' }),
    ]);
    const reversedModel = getCableCurrents(nodes, [
      ...baseEdges,
      mkEdge('e-ac-in', 'inv', 'ac-bus', 'ac_in', 'plus', { edgeDomain: 'AC_230V' }),
    ]);

    // DC-Strom bleibt bei 1000 W / 12,0 V / 0,85 ≈ 98,04 A (nicht 2760 W → 270,59 A).
    const expectedDcA = 1000 / (12.8 * 0.9375) / 0.85;
    expect(forwardModel.byEdgeId.get('e-dc-plus')?.operatingCurrent).toBeCloseTo(expectedDcA, 1);
    expect(reversedModel.byEdgeId.get('e-dc-plus')?.operatingCurrent).toBeCloseTo(expectedDcA, 1);
    expect(reversedModel.byEdgeId.get('e-dc-minus')?.operatingCurrent).toBeCloseTo(expectedDcA, 1);
  });

  it('blockiert umgekehrte ac_in-Kante an einer Powerstation (Landstrom-Last bleibt isoliert)', () => {
    const nodes: Node[] = [
      mkNode('shore', 'shorePower', { label: 'Landstrom', rating: 16, hasRcd: true }),
      mkNode('ac-bus', 'busbar', { label: 'AC-Verteiler', rating: 16 }),
      mkNode('shore-load', 'consumer230v', { label: 'Landstrom-Heizer', watts: 2000 }),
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
      mkEdge('e-ps-in-rev', 'ps', 'ac-bus', 'ac_in', 'plus', { edgeDomain: 'AC_230V' }),
      mkEdge('e-ps-out', 'ps', 'ps-load', 'ac_out', 'plus', { edgeDomain: 'AC_230V' }),
    ];

    const model = getCableCurrents(nodes, edges);
    // Ausgang trägt ausschließlich die 200-W-Last, keine Rückspeisung über umgekehrtes ac_in.
    expect(model.byEdgeId.get('e-ps-out')?.operatingCurrent).toBeCloseTo(200 / 230, 2);
    const shoreLoadEdge = model.byEdgeId.get('e-bus-shore-load');
    expect(shoreLoadEdge?.operatingCurrent).toBeCloseTo(2000 / 230, 2);
    expect(shoreLoadEdge?.contributingSources.some((c) => c.componentId === 'ps')).toBe(false);
  });

  it('zählt weiterhin Lasten über eine umgekehrte ac_out-Kante am Wechselrichter', () => {
    const nodes: Node[] = [
      mkNode('bat', 'battery', { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8, role: 'house' }),
      mkNode('inv', 'inverter', { label: 'WR', continuousPower: 1000, watts: 1000, efficiency: 85 }),
      mkNode('island-load', 'consumer230v', { label: 'Wasserkocher', watts: 1500 }),
    ];
    const edges: Edge<CableEdgeData>[] = [
      mkEdge('e-dc-plus', 'bat', 'inv', 'plus', 'plus', { edgeDomain: 'DC_12V' }),
      mkEdge('e-dc-minus', 'bat', 'inv', 'minus', 'minus', { edgeDomain: 'DC_12V' }),
      // Umgekehrt gezeichnete Ausgangskante (Verbraucher:ac_in → WR:ac_out)
      mkEdge('e-out-rev', 'island-load', 'inv', 'ac_in', 'ac_out', { edgeDomain: 'AC_230V' }),
    ];

    const model = getCableCurrents(nodes, edges);
    // 1500 W > 1000 W Nennleistung ⇒ DC-Strom muss die 1500-W-Insel-Last abbilden (≈ 147,06 A).
    expect(model.byEdgeId.get('e-dc-plus')?.operatingCurrent).toBeCloseTo(1500 / (12.8 * 0.9375) / 0.85, 1);
    expect(model.byEdgeId.get('e-out-rev')?.operatingCurrent).toBeCloseTo(1500 / 230, 2);
  });
});
