import { describe, it, expect } from 'vitest';
import {
  EDGE_DATA_SCHEMA,
  getEdgeNumericFieldBounds,
  isEdgeDataFieldValid,
  sanitizeEdgeDataBySchema,
} from './edgeSchema';

/**
 * Vertragstest für das deklarative Kanten-Schema (AUDIT DOM-004).
 *
 * Gepinnt wird die Semantik aus `lib/nodeSchema.ts`, nur für `edge.data`:
 * BEKANNTE Felder mit falschem Laufzeit-Typ werden ENTFERNT (kein stilles
 * „Heilen“), UNBEKANNTE Felder bleiben erhalten, `undefined` heißt „nicht
 * gesetzt“ und zählt nicht als Verstoß.
 */

describe('edgeSchema — Kantendaten-Schema (DOM-004)', () => {
  it('lässt vollständig gültige Kantendaten unverändert', () => {
    const data = {
      length: 5.5,
      crossSection: 16,
      fuseSize: 120,
      edgeDomain: 'DC_12V',
      dropWarning: false,
      fuseWarning: true,
      fuseOffset: 0.2,
      fuseType: 'MEGA',
      i2A: 54,
      acProtection: { kind: 'mcb', characteristic: 'C', breakingCapacityKA: 6 },
      fuseBreakingCapacity: 2000,
      autoWired: true,
      // Unbekanntes Feld: bleibt (Forward-Kompatibilität, wie bei nodeSchema).
      herkunft: 'import',
    };

    const result = sanitizeEdgeDataBySchema(data);

    expect(result.data).toEqual(data);
    expect(result.removedFields).toEqual([]);
  });

  it('entfernt falsch getippte BEKANNTE Felder statt sie zu heilen', () => {
    const result = sanitizeEdgeDataBySchema({
      length: '5,5',
      crossSection: '2,5',
      fuseSize: 'ja',
      dropWarning: 'nein',
      fuseOffset: null,
      fuseBreakingCapacity: Number.NaN,
      i2A: 0,
      autoWired: 1,
      notiz: 'unbekannt bleibt',
    });

    expect(result.data).toEqual({ notiz: 'unbekannt bleibt' });
    expect(result.removedFields.sort()).toEqual(
      [
        'autoWired',
        'crossSection',
        'dropWarning',
        'fuseBreakingCapacity',
        'fuseOffset',
        'fuseSize',
        'i2A',
        'length',
      ].sort()
    );
  });

  it('prüft edgeDomain gegen die erlaubten Domänen', () => {
    for (const domain of ['DC_12V', 'AC_230V', 'Solar']) {
      expect(sanitizeEdgeDataBySchema({ edgeDomain: domain }).removedFields).toEqual([]);
    }
    expect(sanitizeEdgeDataBySchema({ edgeDomain: 'HV_400V' }).removedFields).toEqual(['edgeDomain']);
  });

  it('akzeptiert einen Wegpunktsnapshot als Array und verwirft einen falschen Grundtyp', () => {
    const waypoints = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ];
    expect(sanitizeEdgeDataBySchema({ lockedWaypoints: waypoints }).data).toEqual({
      lockedWaypoints: waypoints,
    });
    expect(sanitizeEdgeDataBySchema({ lockedWaypoints: '0,0 100,0' }).removedFields).toEqual([
      'lockedWaypoints',
    ]);
  });

  it('akzeptiert für acProtection nur Objekt-Deskriptoren', () => {
    expect(sanitizeEdgeDataBySchema({ acProtection: { kind: 'rcbo' } }).data).toEqual({
      acProtection: { kind: 'rcbo' },
    });
    for (const broken of ['rcbo', 42, null, ['rcbo']]) {
      expect(sanitizeEdgeDataBySchema({ acProtection: broken }).removedFields).toEqual(['acProtection']);
    }
  });

  it('wertet undefined als „nicht gesetzt“ (kein Verstoß)', () => {
    expect(sanitizeEdgeDataBySchema({ length: undefined }).removedFields).toEqual([]);
  });

  it('jedes Schema-Feld greift wirklich (Feldliste und Prüfung bleiben synchron)', () => {
    // Wäre ein Feld im Schema deklariert, aber im Sanitizer wirkungslos,
    // fiele das hier auf: jeder Typ bekommt einen passenden Falschwert.
    for (const [key, spec] of Object.entries(EDGE_DATA_SCHEMA)) {
      const invalid = spec.type === 'number' ? '5,5' : spec.type === 'boolean' ? 'ja' : 42;
      expect(sanitizeEdgeDataBySchema({ [key]: invalid }).removedFields).toEqual([key]);
    }
  });

  it('K3 + N9: verwirft unphysikalische Kantenzahlen (<= 0 Querschnitt, negative Länge/Sicherung)', () => {
    const bad = sanitizeEdgeDataBySchema({
      length: -2,
      crossSection: 0,
      fuseSize: -10,
      fuseOffset: 250,
    });
    expect(bad.removedFields.sort()).toEqual(['crossSection', 'fuseOffset', 'fuseSize', 'length']);
  });

  it('P0-3: gültige Verlegebedingungen bleiben erhalten, unbekannte Werte werden entfernt', () => {
    const valid = sanitizeEdgeDataBySchema({
      installationCondition: 'engine-bay',
      ambientC: 60,
      bundledCircuits: 3,
      cableInsulation: 'FLR2X-B',
      manufacturerIzA: 95,
    });
    expect(valid.removedFields).toEqual([]);
    expect(valid.data.installationCondition).toBe('engine-bay');

    const invalid = sanitizeEdgeDataBySchema({
      installationCondition: 'zauberfaktor',
      bundledCircuits: 12,
      cableInsulation: 'Gummi',
      ambientC: 500,
    });
    expect(invalid.removedFields.sort()).toEqual([
      'ambientC',
      'bundledCircuits',
      'cableInsulation',
      'installationCondition',
    ]);
  });

  it('liefert numerische Grenzen über getEdgeNumericFieldBounds und null für nicht-numerische/unbekannte Felder', () => {
    expect(getEdgeNumericFieldBounds('length')).toEqual({ min: 0, max: 1_000, allowZero: true });
    expect(getEdgeNumericFieldBounds('crossSection')).toEqual({ min: 0, max: 500, allowZero: false });
    expect(getEdgeNumericFieldBounds('fuseSize')).toEqual({ min: 0, max: 10_000, allowZero: true });
    expect(getEdgeNumericFieldBounds('fuseOffset')).toEqual({ min: 0, max: 100, allowZero: true });
    expect(getEdgeNumericFieldBounds('i2A')).toEqual({ min: 0, max: 100_000, allowZero: false });
    expect(getEdgeNumericFieldBounds('ambientC')).toEqual({ min: -40, max: 120, allowZero: true });
    expect(getEdgeNumericFieldBounds('bundledCircuits')).toEqual({ min: 1, max: 9, allowZero: true });
    expect(getEdgeNumericFieldBounds('manufacturerIzA')).toEqual({ min: 0, max: 100_000, allowZero: false });

    expect(getEdgeNumericFieldBounds('edgeDomain')).toBeNull();
    expect(getEdgeNumericFieldBounds('locked')).toBeNull();
    expect(getEdgeNumericFieldBounds('unknownField')).toBeNull();
  });

  it('prüft einzelne Kantenfelder über isEdgeDataFieldValid symmetrisch zu nodeSchema', () => {
    expect(isEdgeDataFieldValid('length', undefined)).toBe(true);
    expect(isEdgeDataFieldValid('unknownField', 'beliebig')).toBe(true);

    expect(isEdgeDataFieldValid('length', 0)).toBe(true);
    expect(isEdgeDataFieldValid('length', 1_000)).toBe(true);
    expect(isEdgeDataFieldValid('length', -0.1)).toBe(false);
    expect(isEdgeDataFieldValid('length', 1_000.1)).toBe(false);
    expect(isEdgeDataFieldValid('length', Number.NaN)).toBe(false);

    expect(isEdgeDataFieldValid('crossSection', 0)).toBe(false);
    expect(isEdgeDataFieldValid('crossSection', 500)).toBe(true);
    expect(isEdgeDataFieldValid('crossSection', 501)).toBe(false);

    expect(isEdgeDataFieldValid('i2A', 0)).toBe(false);
    expect(isEdgeDataFieldValid('i2A', 100_000)).toBe(true);
    expect(isEdgeDataFieldValid('i2A', 100_001)).toBe(false);

    expect(isEdgeDataFieldValid('ambientC', -40)).toBe(true);
    expect(isEdgeDataFieldValid('ambientC', 90)).toBe(true);
    expect(isEdgeDataFieldValid('ambientC', 120)).toBe(true);
    expect(isEdgeDataFieldValid('ambientC', -41)).toBe(false);
    expect(isEdgeDataFieldValid('ambientC', 121)).toBe(false);

    expect(isEdgeDataFieldValid('installationCondition', 'engine-bay')).toBe(true);
    expect(isEdgeDataFieldValid('installationCondition', 'invalid')).toBe(false);
  });
});
