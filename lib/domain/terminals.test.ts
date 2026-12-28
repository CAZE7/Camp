import { describe, expect, it } from 'vitest';
import {
  formatHandlePolarityLabel,
  formatTerminalLabel,
  formatWireId,
  resolveTerminalSpec,
  studBoltSortOrder,
  terminalBucketKey,
  terminalKindSortOrder,
  wireIdForEdge,
} from './terminals';

describe('lib/domain/terminals — Anschluss-Spezifikation (Regel M & ARCH-001)', () => {
  it('weist Bolzen-Komponenten Rohrkabelschuhe passend zum Querschnitt zu', () => {
    expect(resolveTerminalSpec({ nodeType: 'battery', domain: 'DC_12V', crossSectionMm2: 50 })).toEqual({
      kind: 'stud',
      bolt: 'M10',
    });
    expect(resolveTerminalSpec({ nodeType: 'busbar', domain: 'DC_12V', crossSectionMm2: 16 })).toEqual({
      kind: 'stud',
      bolt: 'M8',
    });
    expect(resolveTerminalSpec({ nodeType: 'shunt', domain: 'DC_12V', crossSectionMm2: 6 })).toEqual({
      kind: 'stud',
      bolt: 'M6',
    });
    expect(resolveTerminalSpec({ nodeType: 'mainSwitch', domain: 'DC_12V', crossSectionMm2: 35 })).toEqual({
      kind: 'stud',
      bolt: 'M10',
    });
  });

  it('unterscheidet am Wechselrichter zwischen DC-Bolzen und AC-Schraubklemme', () => {
    const dcEnd = resolveTerminalSpec({
      nodeType: 'inverter',
      handleId: 'plus',
      handleType: 'target',
      domain: 'DC_12V',
      crossSectionMm2: 35,
    });
    const acEnd = resolveTerminalSpec({
      nodeType: 'inverter',
      handleId: 'plus',
      handleType: 'source',
      domain: 'AC_230V',
      crossSectionMm2: 2.5,
    });
    expect(dcEnd).toEqual({ kind: 'stud', bolt: 'M10' });
    expect(acEnd).toEqual({ kind: 'ferrule' });
  });

  it('weist electroblock für AC und DC-Zweige < 10 mm² Aderendhülsen und für DC-Zuleitungen ≥ 10 mm² Rohrkabelschuhe zu', () => {
    expect(
      resolveTerminalSpec({
        nodeType: 'electroblock',
        handleId: 'ac_in',
        handleType: 'target',
        domain: 'AC_230V',
        crossSectionMm2: 2.5,
      })
    ).toEqual({ kind: 'ferrule' });

    for (const smallDc of [1.5, 2.5, 4, 6]) {
      expect(
        resolveTerminalSpec({
          nodeType: 'electroblock',
          handleId: 'plus',
          handleType: 'source',
          domain: 'DC_12V',
          crossSectionMm2: smallDc,
        })
      ).toEqual({ kind: 'ferrule' });
    }

    expect(
      resolveTerminalSpec({
        nodeType: 'electroblock',
        handleId: 'plus',
        handleType: 'target',
        domain: 'DC_12V',
        crossSectionMm2: 10,
      })
    ).toEqual({ kind: 'stud', bolt: 'M8' });

    expect(
      resolveTerminalSpec({
        nodeType: 'electroblock',
        handleId: 'plus',
        handleType: 'target',
        domain: 'DC_12V',
        crossSectionMm2: 16,
      })
    ).toEqual({ kind: 'stud', bolt: 'M8' });

    expect(
      resolveTerminalSpec({
        nodeType: 'electroblock',
        handleId: 'plus',
        handleType: 'target',
        domain: 'DC_12V',
        crossSectionMm2: 35,
      })
    ).toEqual({ kind: 'stud', bolt: 'M10' });
  });

  it('weist Schraubklemmen-Geräten auch bei ≥ 10 mm² keine M8-Rohrkabelschuhe zu', () => {
    for (const nodeType of ['mpptController', 'dcdcCharger', 'acBatteryCharger', 'acCharger'] as const) {
      for (const crossSectionMm2 of [10, 16, 25]) {
        const spec = resolveTerminalSpec({
          nodeType,
          handleId: 'plus',
          handleType: 'source',
          domain: 'DC_12V',
          crossSectionMm2,
        });
        expect(spec).toEqual({ kind: 'ferrule' });
        expect(formatTerminalLabel(spec, crossSectionMm2)).toBe(`Aderendhülse ${crossSectionMm2} mm²`);
      }
    }
  });

  it('weist Solarmodulen (solar und roofSolar) unabhängig vom Querschnitt MC4-Stecker zu', () => {
    for (const nodeType of ['solar', 'roofSolar'] as const) {
      for (const crossSectionMm2 of [4, 6, 10]) {
        const spec = resolveTerminalSpec({
          nodeType,
          handleId: 'plus',
          handleType: 'source',
          domain: 'Solar',
          crossSectionMm2,
        });
        expect(spec).toEqual({ kind: 'mc4' });
        expect(formatTerminalLabel(spec, crossSectionMm2)).toBe(`MC4-Stecker ${crossSectionMm2} mm²`);
        expect(terminalBucketKey(spec, crossSectionMm2)).toBe(`mc4:${crossSectionMm2}`);
      }
    }
  });

  it('meldet transferSwitch und unbekannte Bauteiltypen explizit als offen statt M8-Fallback (Regel M)', () => {
    const atsSpec = resolveTerminalSpec({
      nodeType: 'transferSwitch',
      handleId: 'ac_out',
      handleType: 'source',
      domain: 'AC_230V',
      crossSectionMm2: 16,
    });
    expect(atsSpec.kind).toBe('unknown');
    expect(formatTerminalLabel(atsSpec, 16)).toContain('offen');
    expect(formatTerminalLabel(atsSpec, 16)).not.toContain('Rohrkabelschuh');

    const unknownSpec = resolveTerminalSpec({
      nodeType: 'legacyUnknownDevice',
      domain: 'DC_12V',
      crossSectionMm2: 25,
    });
    expect(unknownSpec.kind).toBe('unknown');
    expect(formatTerminalLabel(unknownSpec, 25)).toContain('offen');

    const missingSpec = resolveTerminalSpec({
      nodeType: undefined,
      domain: 'DC_12V',
      crossSectionMm2: 16,
    });
    expect(missingSpec.kind).toBe('unknown');
  });

  it('erzeugt stabile Gruppierungsschlüssel und deutsche Labels', () => {
    const stud = resolveTerminalSpec({ nodeType: 'busbar', domain: 'DC_12V', crossSectionMm2: 16 });
    const ferrule = resolveTerminalSpec({
      nodeType: 'mpptController',
      domain: 'DC_12V',
      crossSectionMm2: 16,
    });
    expect(terminalBucketKey(stud, 16)).toBe('stud:16:M8');
    expect(terminalBucketKey(ferrule, 16)).toBe('ferrule:16');
    expect(formatTerminalLabel(stud, 16)).toBe('Rohrkabelschuh 16 mm² M8');
    expect(formatTerminalLabel({ kind: 'ferrule' }, 2.5)).toBe('Aderendhülse 2,5 mm²');
  });

  it('formatiert Handle-Polaritäten für DC, Solar und AC', () => {
    expect(formatHandlePolarityLabel('plus', 'DC_12V')).toBe('+');
    expect(formatHandlePolarityLabel('minus', 'DC_12V')).toBe('-');
    expect(formatHandlePolarityLabel('slot-1-plus', 'DC_12V')).toBe('F1+');
    expect(formatHandlePolarityLabel('slot-1-minus', 'DC_12V')).toBe('F1-');
    expect(formatHandlePolarityLabel('slot-2-plus', 'DC_12V')).toBe('F2+');
    expect(formatHandlePolarityLabel('slot-2-minus', 'DC_12V')).toBe('F2-');
    expect(formatHandlePolarityLabel('slot-3-plus', 'DC_12V')).toBe('F3+');
    expect(formatHandlePolarityLabel('slot-3-minus', 'DC_12V')).toBe('F3-');
    expect(formatHandlePolarityLabel('slot-4-plus', 'DC_12V')).toBe('F4+');
    expect(formatHandlePolarityLabel('slot-4-minus', 'DC_12V')).toBe('F4-');
    expect(formatHandlePolarityLabel('plus', 'Solar')).toBe('+');
    expect(formatHandlePolarityLabel('minus', 'Solar')).toBe('-');
    expect(formatHandlePolarityLabel('ac_shore_in', 'AC_230V')).toBe('AC Landstrom');
    expect(formatHandlePolarityLabel('ac_inv_in', 'AC_230V')).toBe('AC WR');
    expect(formatHandlePolarityLabel('ac_in', 'AC_230V')).toBe('AC-In');
    expect(formatHandlePolarityLabel('ac_out', 'AC_230V')).toBe('AC-Out');
    expect(formatHandlePolarityLabel('plus', 'AC_230V')).toBe('L/N/PE');
    expect(formatHandlePolarityLabel('pv_plus', 'Solar')).toBe('PV+');
    expect(formatHandlePolarityLabel('pv_minus', 'Solar')).toBe('PV-');
    expect(formatHandlePolarityLabel('dc_in_plus', 'DC_12V')).toBe('DC-In+');
    expect(formatHandlePolarityLabel('dc_in_minus', 'DC_12V')).toBe('DC-In-');
    expect(formatHandlePolarityLabel('dc_out_plus', 'DC_12V')).toBe('12V-Out+');
    expect(formatHandlePolarityLabel('dc_out_minus', 'DC_12V')).toBe('12V-Out-');
  });

  it('weist allen 8 Powerstation-Handles eindeutige, nicht-unbekannte Anschlussarten zu', () => {
    for (const handleId of ['pv_plus', 'pv_minus'] as const) {
      expect(
        resolveTerminalSpec({
          nodeType: 'powerstation',
          handleId,
          handleType: 'target',
          domain: 'Solar',
          crossSectionMm2: 6,
        })
      ).toEqual({ kind: 'mc4' });
    }

    for (const [handleId, handleType] of [
      ['ac_in', 'target'],
      ['ac_out', 'source'],
    ] as const) {
      expect(
        resolveTerminalSpec({
          nodeType: 'powerstation',
          handleId,
          handleType,
          domain: 'AC_230V',
          crossSectionMm2: 2.5,
        })
      ).toEqual({ kind: 'ferrule' });
    }

    for (const [handleId, handleType] of [
      ['dc_in_plus', 'target'],
      ['dc_in_minus', 'target'],
      ['dc_out_plus', 'source'],
      ['dc_out_minus', 'source'],
    ] as const) {
      expect(
        resolveTerminalSpec({
          nodeType: 'powerstation',
          handleId,
          handleType,
          domain: 'DC_12V',
          crossSectionMm2: 6,
        })
      ).toEqual({ kind: 'ferrule' });

      expect(
        resolveTerminalSpec({
          nodeType: 'powerstation',
          handleId,
          handleType,
          domain: 'DC_12V',
          crossSectionMm2: 10,
        })
      ).toEqual({ kind: 'stud', bolt: 'M8' });

      expect(
        resolveTerminalSpec({
          nodeType: 'powerstation',
          handleId,
          handleType,
          domain: 'DC_12V',
          crossSectionMm2: 35,
        })
      ).toEqual({ kind: 'stud', bolt: 'M10' });
    }
  });

  it('erzeugt deterministische Kabel-IDs anhand der Plan-Kantenreihenfolge', () => {
    expect(formatWireId(0)).toBe('-W01');
    expect(formatWireId(9)).toBe('-W10');
    const edges = [{ id: 'e-a' }, { id: 'e-b' }, { id: 'e-c' }];
    expect(wireIdForEdge(edges, 'e-a')).toBe('-W01');
    expect(wireIdForEdge(edges, 'e-c')).toBe('-W03');
    expect(wireIdForEdge(edges, 'missing')).toBeUndefined();
  });

  it('unterscheidet Sicherungs-Anschlüsse (Bolzen vs. Verteilerklemme) und Sortierreihenfolgen', () => {
    expect(
      resolveTerminalSpec({
        nodeType: 'fuse',
        domain: 'DC_12V',
        crossSectionMm2: 35,
        nodeData: { fuseType: 'mega', rating: 150 },
      })
    ).toEqual({ kind: 'stud', bolt: 'M10' });
    expect(
      resolveTerminalSpec({
        nodeType: 'fuse',
        domain: 'DC_12V',
        crossSectionMm2: 6,
        nodeData: { rating: 40 },
      })
    ).toEqual({ kind: 'stud', bolt: 'M6' });
    expect(
      resolveTerminalSpec({
        nodeType: 'fuse',
        domain: 'DC_12V',
        crossSectionMm2: 2.5,
        nodeData: { rating: 15, fuseType: 'ato' },
      })
    ).toEqual({ kind: 'ferrule' });

    const unknownSpec = resolveTerminalSpec({
      nodeType: 'transferSwitch',
      domain: 'AC_230V',
      crossSectionMm2: 4,
    });
    expect(terminalBucketKey(unknownSpec, 4)).toBe('unknown:4');

    expect(terminalKindSortOrder('stud')).toBeLessThan(terminalKindSortOrder('ferrule'));
    expect(terminalKindSortOrder('ferrule')).toBeLessThan(terminalKindSortOrder('mc4'));
    expect(terminalKindSortOrder('mc4')).toBeLessThan(terminalKindSortOrder('unknown'));
    expect(studBoltSortOrder('M6')).toBeLessThan(studBoltSortOrder('M8'));
    expect(studBoltSortOrder('M8')).toBeLessThan(studBoltSortOrder('M10'));
    expect(studBoltSortOrder('M10')).toBeLessThan(studBoltSortOrder(undefined));

    expect(formatHandlePolarityLabel('pv-in', 'Solar')).toBe('PV');
    expect(formatHandlePolarityLabel('unknown-handle', 'DC_12V')).toBeUndefined();
  });
});
