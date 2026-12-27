import { describe, expect, it } from 'vitest';
import {
  CABLE_EDGE_TYPE,
  LEGACY_CABLE_EDGE_TYPE,
  createCableEdge,
  normalizeCableEdgeType,
} from './cableEdgeData';

describe('lib/domain/cableEdgeData — kanonischer Kabelkanten-Vertrag', () => {
  it('erzeugt Kabelkanten stets mit dem kanonischen Kantentyp cableEdge', () => {
    const withHandles = createCableEdge({
      id: 'e-1',
      source: 'bat',
      target: 'bus',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 1, crossSection: 16, edgeDomain: 'DC_12V' },
    });

    expect(withHandles).toEqual({
      id: 'e-1',
      type: CABLE_EDGE_TYPE,
      source: 'bat',
      target: 'bus',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 1, crossSection: 16, edgeDomain: 'DC_12V' },
    });

    const withoutHandles = createCableEdge({
      id: 'e-2',
      source: 'shore',
      target: 'ebl',
      data: { length: 2, crossSection: 2.5, edgeDomain: 'AC_230V' },
    });

    expect(withoutHandles.type).toBe('cableEdge');
    expect('sourceHandle' in withoutHandles).toBe(false);
    expect('targetHandle' in withoutHandles).toBe(false);
  });

  it('normalisiert veraltetes cable auf cableEdge und lässt andere Kantentypen unverändert', () => {
    expect(normalizeCableEdgeType(LEGACY_CABLE_EDGE_TYPE)).toBe(CABLE_EDGE_TYPE);
    expect(normalizeCableEdgeType(CABLE_EDGE_TYPE)).toBe(CABLE_EDGE_TYPE);
    expect(normalizeCableEdgeType('waterPipe')).toBe('waterPipe');
    expect(normalizeCableEdgeType(undefined)).toBeUndefined();
  });
});
