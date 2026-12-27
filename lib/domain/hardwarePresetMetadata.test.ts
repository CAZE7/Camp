import { describe, expect, it } from 'vitest';

import {
  HARDWARE_PRESET_MANUFACTURERS,
  HARDWARE_PRESET_MANUFACTURER_ALIASES,
  HARDWARE_PRESET_NODE_TYPES,
  HARDWARE_PRESET_NODE_TYPE_LABELS,
  formatGermanList,
  formatHardwarePresetCategoriesList,
  formatHardwarePresetDatasetDescription,
  formatHardwarePresetIntentKeyword,
  formatHardwarePresetManifestLabel,
  formatHardwarePresetManufacturersList,
  formatHardwarePresetStaticDescription,
} from './hardwarePresetMetadata';

describe('hardwarePresetMetadata', () => {
  it('definiert genau 14 eindeutige kanonische Hersteller und 15 eindeutige Knotentypen', () => {
    expect(HARDWARE_PRESET_MANUFACTURERS).toHaveLength(14);
    expect(new Set(HARDWARE_PRESET_MANUFACTURERS).size).toBe(14);
    expect(HARDWARE_PRESET_MANUFACTURERS).not.toContain('Blue Sea');
    expect(HARDWARE_PRESET_MANUFACTURERS).toContain('Blue Sea Systems');

    for (const [alias, canonical] of Object.entries(HARDWARE_PRESET_MANUFACTURER_ALIASES)) {
      expect(HARDWARE_PRESET_MANUFACTURERS).not.toContain(alias);
      expect(HARDWARE_PRESET_MANUFACTURERS).toContain(canonical);
    }

    expect(HARDWARE_PRESET_NODE_TYPES).toHaveLength(15);
    expect(new Set(HARDWARE_PRESET_NODE_TYPES).size).toBe(15);
    expect(Object.keys(HARDWARE_PRESET_NODE_TYPE_LABELS).sort()).toEqual(
      [...HARDWARE_PRESET_NODE_TYPES].sort()
    );
    for (const nodeType of HARDWARE_PRESET_NODE_TYPES) {
      expect(HARDWARE_PRESET_NODE_TYPE_LABELS[nodeType].trim().length).toBeGreaterThan(0);
    }
  });

  it('formatiert deutsche Listen für 0, 1, 2 und mehr Einträge deterministisch', () => {
    expect(formatGermanList([])).toBe('');
    expect(formatGermanList(['Victron Energy'])).toBe('Victron Energy');
    expect(formatGermanList(['Victron Energy', 'Renogy'])).toBe('Victron Energy und Renogy');
    expect(formatGermanList(['Victron Energy', 'Renogy', 'Ective'])).toBe(
      'Victron Energy, Renogy und Ective'
    );
  });

  it('erzeugt konsistente Discovery-Texte mit allen 14 Herstellern und 15 Kategorien', () => {
    const manufacturersList = formatHardwarePresetManufacturersList();
    const categoriesList = formatHardwarePresetCategoriesList();
    const manifestLabel = formatHardwarePresetManifestLabel();
    const staticDescription = formatHardwarePresetStaticDescription();
    const intentKeyword = formatHardwarePresetIntentKeyword();
    const datasetDescription = formatHardwarePresetDatasetDescription();

    for (const manufacturer of HARDWARE_PRESET_MANUFACTURERS) {
      expect(manufacturersList).toContain(manufacturer);
      expect(manifestLabel).toContain(manufacturer);
      expect(staticDescription).toContain(manufacturer);
      expect(intentKeyword).toContain(manufacturer);
      expect(datasetDescription).toContain(manufacturer);
    }

    for (const nodeType of HARDWARE_PRESET_NODE_TYPES) {
      const label = HARDWARE_PRESET_NODE_TYPE_LABELS[nodeType];
      expect(categoriesList).toContain(label);
      expect(staticDescription).toContain(label);
      expect(datasetDescription).toContain(label);
    }

    expect(datasetDescription).toBe(`${staticDescription}.`);
  });
});
