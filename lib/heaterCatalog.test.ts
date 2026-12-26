import { describe, expect, it } from 'vitest';

import { DEFAULT_HEATER, formatHeaterVoltageLabel, HEATER_CATALOG } from './heaterCatalog';

describe('lib/heaterCatalog', () => {
  it('enthält eindeutige IDs, plausible Leistungsbereiche und elektrische Betriebsdaten', () => {
    expect(HEATER_CATALOG.length).toBeGreaterThan(0);

    const ids = new Set<string>();
    const electricWattsSet = new Set<number>();
    for (const heater of HEATER_CATALOG) {
      expect(heater.id.trim().length).toBeGreaterThan(0);
      expect(ids.has(heater.id)).toBe(false);
      ids.add(heater.id);

      expect(heater.name.trim().length).toBeGreaterThan(0);
      expect(heater.description.trim().length).toBeGreaterThan(0);
      expect(heater.minPower).toBeGreaterThan(0);
      expect(heater.maxPower).toBeGreaterThanOrEqual(heater.minPower);
      expect(heater.electricWatts).toBeGreaterThan(0);
      expect(heater.supportedVoltages.length).toBeGreaterThan(0);
      for (const v of heater.supportedVoltages) {
        expect([12, 24, 48]).toContain(v);
      }
      electricWattsSet.add(heater.electricWatts);
    }
    expect(electricWattsSet.size).toBeGreaterThan(1);
  });

  it('setzt DEFAULT_HEATER auf den ersten Eintrag des Katalogs', () => {
    expect(DEFAULT_HEATER).toBe(HEATER_CATALOG[0]);
    expect(DEFAULT_HEATER.id).toBe('autoterm-2d');
  });

  it('formatiert unterstützte Spannungen als lesbares Label', () => {
    expect(formatHeaterVoltageLabel([12])).toBe('12 V');
    expect(formatHeaterVoltageLabel([12, 24])).toBe('12/24 V');
    expect(formatHeaterVoltageLabel([])).toBe('12 V');
    expect(formatHeaterVoltageLabel(undefined)).toBe('12 V');
  });
});
