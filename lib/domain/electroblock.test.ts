import { describe, expect, it } from 'vitest';
import {
  EBL_SHUNT_ROUTINGS,
  EBL_TRENNRELAIS_MODES,
  ELECTROBLOCK_DEFAULTS,
  normalizeElectroblockNodeData,
  normalizeElectroblockShuntRouting,
  normalizeElectroblockTrennrelaisMode,
} from './electroblock';

describe('lib/domain/electroblock — kanonischer Domänenvertrag', () => {
  it('exportiert kanonische Enum-Tupel und gemeinsame Defaults', () => {
    expect(EBL_TRENNRELAIS_MODES).toEqual(['disabled', 'booster-loop', 'active']);
    expect(EBL_SHUNT_ROUTINGS).toEqual(['external', 'internal']);
    expect(ELECTROBLOCK_DEFAULTS).toEqual({
      amps: 18,
      efficiency: 88,
      hasInternalTrennrelais: true,
      trennrelaisDisabled: false,
      trennrelaisMode: 'active',
      hasInternalShunt: true,
      shuntRouting: 'external',
    });
  });

  it('normalisiert trennrelaisMode inkl. Legacy-Alias bypassed → booster-loop', () => {
    expect(normalizeElectroblockTrennrelaisMode('disabled')).toBe('disabled');
    expect(normalizeElectroblockTrennrelaisMode('booster-loop')).toBe('booster-loop');
    expect(normalizeElectroblockTrennrelaisMode('active')).toBe('active');
    expect(normalizeElectroblockTrennrelaisMode('bypassed')).toBe('booster-loop');

    expect(normalizeElectroblockTrennrelaisMode('unknown')).toBeUndefined();
    expect(normalizeElectroblockTrennrelaisMode(123)).toBeUndefined();
    expect(normalizeElectroblockTrennrelaisMode(null)).toBeUndefined();
    expect(normalizeElectroblockTrennrelaisMode(undefined)).toBeUndefined();
  });

  it('normalisiert shuntRouting inkl. Legacy-Alias ebl_internal → internal', () => {
    expect(normalizeElectroblockShuntRouting('external')).toBe('external');
    expect(normalizeElectroblockShuntRouting('internal')).toBe('internal');
    expect(normalizeElectroblockShuntRouting('ebl_internal')).toBe('internal');

    expect(normalizeElectroblockShuntRouting('other')).toBeUndefined();
    expect(normalizeElectroblockShuntRouting(false)).toBeUndefined();
    expect(normalizeElectroblockShuntRouting(null)).toBeUndefined();
    expect(normalizeElectroblockShuntRouting(undefined)).toBeUndefined();
  });

  it('migriert Legacy-Aliase in normalizeElectroblockNodeData ohne Mutation und ohne Regel-N-Bypass', () => {
    const legacy = {
      eblModel: 'schaudt-ebl-99',
      trennrelaisMode: 'bypassed',
      shuntRouting: 'ebl_internal',
    };
    const migrated = normalizeElectroblockNodeData('electroblock', legacy);
    expect(migrated).toEqual({
      eblModel: 'schaudt-ebl-99',
      trennrelaisMode: 'booster-loop',
      shuntRouting: 'internal',
    });
    // Eingabeobjekt bleibt unverändert
    expect(legacy.trennrelaisMode).toBe('bypassed');
    expect(legacy.shuntRouting).toBe('ebl_internal');

    // Bereits kanonische Daten behalten die Objektreferenz
    const canonical = {
      trennrelaisMode: 'booster-loop',
      shuntRouting: 'internal',
    };
    expect(normalizeElectroblockNodeData('electroblock', canonical)).toBe(canonical);

    // Andere Knotentypen bleiben unangetastet
    const otherNode = { trennrelaisMode: 'bypassed', shuntRouting: 'ebl_internal' };
    expect(normalizeElectroblockNodeData('battery', otherNode)).toBe(otherNode);
    expect(normalizeElectroblockNodeData(undefined, otherNode)).toBe(otherNode);

    // Ungültige Werte bleiben stehen, damit sanitizeNodeDataBySchema sie strikt verwirft
    const invalid = { trennrelaisMode: 'bogus', shuntRouting: 42 };
    expect(normalizeElectroblockNodeData('electroblock', invalid)).toBe(invalid);
  });
});
