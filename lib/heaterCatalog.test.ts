import { describe, expect, it } from 'vitest';

import { DEFAULT_HEATER, HEATER_CATALOG } from './heaterCatalog';

describe('lib/heaterCatalog', () => {
  it('enthält eindeutige IDs und plausible Leistungsbereiche (0 < minPower <= maxPower)', () => {
    expect(HEATER_CATALOG.length).toBeGreaterThan(0);

    const ids = new Set<string>();
    for (const heater of HEATER_CATALOG) {
      expect(heater.id.trim().length).toBeGreaterThan(0);
      expect(ids.has(heater.id)).toBe(false);
      ids.add(heater.id);

      expect(heater.name.trim().length).toBeGreaterThan(0);
      expect(heater.description.trim().length).toBeGreaterThan(0);
      expect(heater.minPower).toBeGreaterThan(0);
      expect(heater.maxPower).toBeGreaterThanOrEqual(heater.minPower);
    }
  });

  it('setzt DEFAULT_HEATER auf den ersten Eintrag des Katalogs', () => {
    expect(DEFAULT_HEATER).toBe(HEATER_CATALOG[0]);
    expect(DEFAULT_HEATER.id).toBe('autoterm-2d');
  });
});
