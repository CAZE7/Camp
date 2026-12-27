import { describe, expect, it } from 'vitest';
import { HARDWARE_PRESET_NODE_TYPES } from './hardwarePresetMetadata';
import {
  buildCustomPresetDraftFromNode,
  createCustomPreset,
  CUSTOM_PRESET_NODE_TYPES,
  deleteCustomPreset,
  deriveSpecsSummary,
  duplicateCustomPreset,
  exportCustomPresetsJson,
  importCustomPresetsJson,
  loadCustomPresets,
  saveCustomPresets,
  updateCustomPreset,
} from './customPresets';
import type { MinimalStorage } from '../storageKeys';

function createMemoryStorage(): MinimalStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('lib/domain/customPresets', () => {
  it('supports create, update, duplicate, delete and storage round-trip', () => {
    const storage = createMemoryStorage();
    const { list: list1, created } = createCustomPreset(
      [],
      {
        type: 'battery',
        label: 'EVE 280Ah Eigenbau',
        manufacturer: 'EVE',
        model: 'LF280K',
        supportedVoltages: [12],
        data: { capacity: 280, chemistry: 'LiFePO4', bmsContinuousDischarge: 200 },
      },
      '2026-01-01T00:00:00.000Z'
    );
    expect(created.id).toBe('custom-eve-lf280k');
    expect(created.specsSummary).toContain('280 Ah');
    expect(created.specsSummary).toContain('200 A BMS');

    const { list: list2, updated } = updateCustomPreset(
      list1,
      created.id,
      {
        type: 'battery',
        label: 'EVE 304Ah Eigenbau',
        manufacturer: 'EVE',
        model: 'LF304',
        supportedVoltages: [12, 24],
        data: { capacity: 304, chemistry: 'LiFePO4', bmsContinuousDischarge: 250 },
      },
      '2026-01-02T00:00:00.000Z'
    );
    expect(updated?.label).toBe('EVE 304Ah Eigenbau');
    expect(updated?.supportedVoltages).toEqual([12, 24]);

    const { list: list3, duplicated } = duplicateCustomPreset(list2, created.id);
    expect(list3).toHaveLength(2);
    expect(duplicated?.id).not.toBe(created.id);
    expect(duplicated?.label).toContain('(Kopie)');

    saveCustomPresets(list3, storage);
    const loaded = loadCustomPresets(storage);
    expect(loaded).toHaveLength(2);
    expect(loaded[0]?.label).toBe('EVE 304Ah Eigenbau');

    const afterDelete = deleteCustomPreset(loaded, created.id);
    expect(afterDelete).toHaveLength(1);
  });

  it('exports and imports JSON with strict validation', () => {
    const { list } = createCustomPreset([], {
      type: 'fusedBusbar',
      label: 'Mein Verteiler',
      manufacturer: 'Custom',
      model: 'Dist-400',
      supportedVoltages: [12, 24, 48],
      data: { rating: 400, slot1Rating: 200, slot1FuseType: 'mega' },
    });

    const json = exportCustomPresetsJson(list);
    const imported = importCustomPresetsJson(json, []);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.importedCount).toBe(1);
      expect(imported.presets[0]?.type).toBe('fusedBusbar');
      expect(imported.presets[0]?.data.rating).toBe(400);
    }

    // Strict rejections
    expect(importCustomPresetsJson('not-json', []).ok).toBe(false);
    expect(importCustomPresetsJson('{"schemaVersion":99,"presets":[]}', []).ok).toBe(false);
    expect(
      importCustomPresetsJson(
        JSON.stringify({
          schemaVersion: 1,
          kind: '12v-planer-custom-presets',
          exportedAt: '2026-01-01T00:00:00.000Z',
          presets: [{ id: 'bad', type: 'unknownType', manufacturer: 'X', model: 'Y', data: {} }],
        }),
        []
      ).ok
    ).toBe(false);
  });

  it('builds a draft from a placed canvas node and derives specs summaries', () => {
    const draft = buildCustomPresetDraftFromNode({
      type: 'shunt',
      data: { label: 'Mein 300A Shunt', rating: 300, manufacturer: 'Votronic', model: '400 S' },
    });
    expect(draft).not.toBeNull();
    expect(draft?.type).toBe('shunt');
    expect(draft?.data.rating).toBe(300);

    expect(buildCustomPresetDraftFromNode({ type: 'ground', data: {} })).toBeNull();
    expect(deriveSpecsSummary('transferSwitch', { transferSwitchAmps: 16 }, [12])).toBe('16 A ATS · 12 V');
  });

  it('derives CUSTOM_PRESET_NODE_TYPES from HARDWARE_PRESET_NODE_TYPES including electroblock and shorePower', () => {
    expect(CUSTOM_PRESET_NODE_TYPES).toEqual(HARDWARE_PRESET_NODE_TYPES);
    expect(CUSTOM_PRESET_NODE_TYPES).toHaveLength(15);
    expect(CUSTOM_PRESET_NODE_TYPES).toContain('electroblock');
    expect(CUSTOM_PRESET_NODE_TYPES).toContain('shorePower');

    expect(
      deriveSpecsSummary(
        'electroblock',
        { amps: 20, hasInternalTrennrelais: true, hasInternalShunt: true },
        [12, 24]
      )
    ).toBe('20 A Lader · Internes Trennrelais · Interner Shunt · 12/24 V');

    expect(
      deriveSpecsSummary('shorePower', { rating: 16, systemForm: 'TN-S', hasRcd: true }, [12, 24, 48])
    ).toBe('16 A · 230 V AC · TN-S · FI/LS · 12/24/48 V');
  });

  it('infers voltage from nominalVoltage for batteries and defaults non-battery electric parts to [12, 24, 48]', () => {
    const bat12 = buildCustomPresetDraftFromNode({
      type: 'battery',
      data: { label: '12V Akku', capacity: 100, nominalVoltage: 12.8 },
    });
    const bat24 = buildCustomPresetDraftFromNode({
      type: 'battery',
      data: { label: '24V Akku', capacity: 200, nominalVoltage: 25.6 },
    });
    const bat48 = buildCustomPresetDraftFromNode({
      type: 'battery',
      data: { label: '48V Akku', capacity: 100, nominalVoltage: 51.2 },
    });
    expect(bat12?.supportedVoltages).toEqual([12]);
    expect(bat24?.supportedVoltages).toEqual([24]);
    expect(bat48?.supportedVoltages).toEqual([48]);

    for (const type of ['mpptController', 'electroblock', 'shorePower', 'fuse', 'fusedBusbar'] as const) {
      const draft = buildCustomPresetDraftFromNode({
        type,
        data: { label: `Mein ${type}` },
      });
      expect(draft?.supportedVoltages, `${type} should default to [12, 24, 48]`).toEqual([12, 24, 48]);
    }

    const pumpDraft = buildCustomPresetDraftFromNode({
      type: 'pump',
      data: { label: 'Meine Pumpe', watts: 80 },
    });
    expect(pumpDraft?.supportedVoltages).toBeUndefined();
  });

  it('strips instance-scoped keys (bankId, bankTopology, bankSeries, bankParallel, acSourceId, concurrentDevices) when drafting and creating presets', () => {
    const batteryDraft = buildCustomPresetDraftFromNode({
      type: 'battery',
      data: {
        label: 'Bank-Akku',
        designator: 'G1',
        starterAutoLayoutX: 100,
        starterAutoLayoutY: 200,
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 25.6,
        bankId: 'house-bank',
        bankTopology: 'series-parallel',
        bankSeries: 2,
        bankParallel: 2,
        concurrentDevices: ['c1'],
      },
    });
    expect(batteryDraft).not.toBeNull();
    for (const leakedKey of [
      'label',
      'designator',
      'starterAutoLayoutX',
      'starterAutoLayoutY',
      'bankId',
      'bankTopology',
      'bankSeries',
      'bankParallel',
      'concurrentDevices',
    ]) {
      expect(leakedKey in (batteryDraft?.data ?? {}), `${leakedKey} leaked in draft`).toBe(false);
    }

    const eblDraft = buildCustomPresetDraftFromNode({
      type: 'electroblock',
      data: {
        label: 'Mein EBL',
        amps: 18,
        acSourceId: 'shore-1',
        concurrentDevices: ['c2'],
        designator: 'U1',
      },
    });
    expect(eblDraft).not.toBeNull();
    expect('acSourceId' in (eblDraft?.data ?? {})).toBe(false);
    expect('concurrentDevices' in (eblDraft?.data ?? {})).toBe(false);

    const { created } = createCustomPreset([], {
      type: 'electroblock',
      label: 'Mein EBL 24V',
      manufacturer: 'Schaudt',
      model: 'EBL-Custom',
      supportedVoltages: [12, 24, 48],
      data: {
        amps: 22,
        acSourceId: 'shore-99',
        concurrentDevices: ['load-1'],
        designator: 'U9',
      },
    });
    expect('acSourceId' in created.data).toBe(false);
    expect('concurrentDevices' in created.data).toBe(false);
    expect('designator' in created.data).toBe(false);
    expect(created.data.amps).toBe(22);
  });
});
