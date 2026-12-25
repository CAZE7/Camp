import { describe, expect, it, vi } from 'vitest';
import {
  buildCustomPresetFromNode,
  CUSTOM_PRESETS_STORAGE_KEY,
  deleteCustomPreset,
  extractUsedCustomPresets,
  loadCustomPresets,
  mergeImportedCustomPresets,
  renameCustomPreset,
  sanitizeCustomPreset,
  sanitizeCustomPresetList,
  saveCustomPreset,
  subscribeCustomPresets,
  summarizeNodeSpecs,
} from './customPresets';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    dump: () => map.get(CUSTOM_PRESETS_STORAGE_KEY) ?? null,
  };
}

describe('lib/domain/customPresets', () => {
  it('erzeugt ein schemakonformes Custom Preset aus einem Busbar-Knoten und entfernt ephemere Felder', () => {
    const preset = buildCustomPresetFromNode({
      type: 'busbar',
      label: 'Mein Lynx 1000',
      manufacturer: 'Victron Energy',
      model: 'Lynx Distributor Custom',
      data: {
        role: 'dual',
        rating: 1000,
        fused: true,
        fuseSlots: 4,
        branchFuseRating: 100,
        fuseType: 'mega',
        designator: 'X1',
        starterAutoLayoutX: 120,
      },
    });

    expect(preset).not.toBeNull();
    expect(preset?.mode).toBe('electric');
    expect(preset?.id).toMatch(/^custom:mein-lynx-1000-/);
    expect(preset?.data).toMatchObject({
      role: 'dual',
      rating: 1000,
      fused: true,
      fuseSlots: 4,
      branchFuseRating: 100,
      fuseType: 'mega',
      manufacturer: 'Victron Energy',
      model: 'Lynx Distributor Custom',
    });
    expect(preset?.data).not.toHaveProperty('designator');
    expect(preset?.data).not.toHaveProperty('starterAutoLayoutX');

    const invalidRange = buildCustomPresetFromNode({
      type: 'busbar',
      label: 'Fehlerhafte Slots',
      data: { role: 'dual', rating: 250, fuseSlots: 999 },
    });
    expect(invalidRange?.data).not.toHaveProperty('fuseSlots');
    expect(preset?.specsSummary).toContain('Zweipolig (+/-)');
    expect(preset?.specsSummary).toContain('1000 A');
    expect(preset?.specsSummary).toContain('4× 100 A MEGA');
  });

  it('erkennt Wasser-Bauteile korrekt als mode="water"', () => {
    const preset = buildCustomPresetFromNode({
      type: 'pump',
      label: 'Meine Druckpumpe',
      manufacturer: 'Lilie',
      data: { label: 'Meine Druckpumpe' },
    });
    expect(preset?.mode).toBe('water');
  });

  it('weist unbekannte Typen, fehlende Pflichtfelder und Mode-Widersprüche ab', () => {
    expect(sanitizeCustomPreset(null)).toBeNull();
    expect(sanitizeCustomPreset({ id: 'x', type: 'unknownType', label: 'Test', data: {} })).toBeNull();
    expect(
      sanitizeCustomPreset({ id: 'x', type: 'battery', mode: 'water', label: 'Wrong Mode', data: {} })
    ).toBeNull();

    const { presets, droppedCount } = sanitizeCustomPresetList([
      { id: 'custom:a', type: 'shunt', mode: 'electric', label: 'Shunt 500', data: { rating: 500 } },
      { id: 'custom:a', type: 'shunt', mode: 'electric', label: 'Duplikat', data: { rating: 500 } },
      { id: 'bad', type: 'not-a-type', label: 'Kaputt', data: {} },
    ]);
    expect(presets).toHaveLength(1);
    expect(droppedCount).toBe(2);
    expect(presets[0]?.specsSummary).toBe('500 A');
  });

  it('unterstützt save, load, rename, delete und benachrichtigt Subscriber', () => {
    const storage = createMemoryStorage();
    const listener = vi.fn();
    const unsubscribe = subscribeCustomPresets(listener);

    const preset = buildCustomPresetFromNode({
      id: 'custom:shunt-test',
      type: 'shunt',
      label: 'Mein Shunt',
      manufacturer: 'Victron Energy',
      data: { rating: 500 },
    })!;

    saveCustomPreset(preset, storage);
    expect(loadCustomPresets(storage)).toHaveLength(1);
    expect(listener).toHaveBeenCalledTimes(1);

    renameCustomPreset('custom:shunt-test', 'SmartShunt 500 A Wohnraum', storage);
    const afterRename = loadCustomPresets(storage);
    expect(afterRename[0]?.label).toBe('SmartShunt 500 A Wohnraum');
    expect(afterRename[0]?.data.label).toBe('SmartShunt 500 A Wohnraum');

    deleteCustomPreset('custom:shunt-test', storage);
    expect(loadCustomPresets(storage)).toHaveLength(0);
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe();
  });

  it('extrahiert referenzierte Custom Presets und führt Importe ohne Überschreiben zusammen', () => {
    const storage = createMemoryStorage();
    const localPreset = buildCustomPresetFromNode({
      id: 'custom:local-1',
      type: 'shunt',
      label: 'Lokal 500 A',
      data: { rating: 500 },
    })!;
    const importedDuplicate = buildCustomPresetFromNode({
      id: 'custom:local-1',
      type: 'shunt',
      label: 'Sollte Lokal Nicht Überschreiben',
      data: { rating: 1000 },
    })!;
    const importedNew = buildCustomPresetFromNode({
      id: 'custom:imported-2',
      type: 'busbar',
      label: 'Importierter Verteiler',
      data: { role: 'dual', rating: 600, fused: true, fuseSlots: 4, branchFuseRating: 80, fuseType: 'mega' },
    })!;

    saveCustomPreset(localPreset, storage);
    const merged = mergeImportedCustomPresets([importedDuplicate, importedNew], storage);
    expect(merged).toHaveLength(2);
    expect(merged.find((p) => p.id === 'custom:local-1')?.label).toBe('Lokal 500 A');
    expect(merged.find((p) => p.id === 'custom:imported-2')?.label).toBe('Importierter Verteiler');

    const used = extractUsedCustomPresets(
      [{ data: { presetId: 'custom:imported-2' } }, { data: { presetId: 'victron-smartshunt-500' } }],
      merged
    );
    expect(used.map((p) => p.id)).toEqual(['custom:imported-2']);
  });

  it('fasst Eckdaten für verschiedene Gerätetypen lesbar zusammen', () => {
    expect(
      summarizeNodeSpecs('battery', {
        nominalVoltage: 12.8,
        capacity: 200,
        chemistry: 'LiFePO4',
        bmsContinuousDischarge: 200,
      })
    ).toBe('12,8 V · 200 Ah · LiFePO4 · 200 A BMS');
    expect(summarizeNodeSpecs('inverter', { continuousPower: 2000, chargerAmps: 80 })).toBe(
      '2000 W · 80 A Lader'
    );
  });
});
