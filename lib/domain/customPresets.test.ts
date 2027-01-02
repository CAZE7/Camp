import { describe, expect, it } from 'vitest';
import { HARDWARE_PRESET_NODE_TYPES, PRESET_MANAGED_KEYS_BY_TYPE } from './hardwarePresetMetadata';
import {
  buildCustomPresetDraftFromNode,
  cleanCustomPresetFormDataForValidation,
  createCustomPreset,
  CUSTOM_PRESET_FIELD_LABELS,
  CUSTOM_PRESET_NODE_TYPES,
  deleteCustomPreset,
  deriveSpecsSummary,
  duplicateCustomPreset,
  exportCustomPresetsJson,
  extractUsedCustomPresets,
  formatNumericBoundsError,
  getDefaultCustomPresetData,
  importCustomPresetsJson,
  isNumericValueWithinBounds,
  loadCustomPresets,
  mergeCustomPresetLists,
  mergeImportedCustomPresets,
  normalizeCustomPresetFormData,
  prepareCustomPresetSaveData,
  renameCustomPreset,
  sanitizeCustomPresetList,
  saveCustomPresets,
  synchronizeCustomPresetSaveData,
  updateCustomPreset,
  validateCustomPresetData,
} from './customPresets';
import { CUSTOM_PRESETS_STORAGE_KEY, type MinimalStorage } from '../storageKeys';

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
    expect(CUSTOM_PRESET_NODE_TYPES).toHaveLength(16);
    expect(CUSTOM_PRESET_NODE_TYPES).toContain('powerstation');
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

    expect(
      deriveSpecsSummary(
        'shorePower',
        { rating: 16, systemForm: 'TN-S', hasRcd: true, rcdType: 'A' },
        [12, 24, 48]
      )
    ).toBe('16 A · 230 V AC · TN-S · FI/LS Typ A · 12/24/48 V');

    expect(
      deriveSpecsSummary(
        'inverter',
        { continuousPower: 2000, surgePower: 4000, hasRcd: true, rcdType: 'B' },
        [12]
      )
    ).toBe('2000 W · 4000 W Peak · FI/LS Typ B · 12 V');

    expect(deriveSpecsSummary('inverter', { continuousPower: 1500, hasRcd: true }, [12])).toBe(
      '1500 W · FI/LS · 12 V'
    );
  });

  it('infers voltage for batteries and inverters, defaults electroblocks to [12], and defaults other electric parts to [12, 24, 48]', () => {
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

    const inv12 = buildCustomPresetDraftFromNode({
      type: 'inverter',
      data: { label: '12V Inverter', nominalVoltage: 12 },
    });
    const inv24 = buildCustomPresetDraftFromNode({
      type: 'inverter',
      data: { label: '24V Inverter', nominalVoltage: 24 },
    });
    const inv48FromSystemV = buildCustomPresetDraftFromNode({
      type: 'inverter',
      data: { label: '48V Inverter', systemVoltageV: 48 },
    });
    const invNominalWins = buildCustomPresetDraftFromNode({
      type: 'inverter',
      data: { label: '24V Edited Inverter', nominalVoltage: 24, systemVoltageV: 12 },
    });
    const invUnset = buildCustomPresetDraftFromNode({
      type: 'inverter',
      data: { label: 'Generic Inverter', continuousPower: 1000 },
    });
    expect(inv12?.supportedVoltages).toEqual([12]);
    expect(inv24?.supportedVoltages).toEqual([24]);
    expect(inv48FromSystemV?.supportedVoltages).toEqual([48]);
    expect(invNominalWins?.supportedVoltages).toEqual([24]);
    expect(invUnset?.supportedVoltages).toEqual([12, 24, 48]);

    const eblDraft = buildCustomPresetDraftFromNode({
      type: 'electroblock',
      data: { label: 'Mein EBL' },
    });
    expect(eblDraft?.supportedVoltages).toEqual([12]);

    for (const type of ['mpptController', 'shorePower', 'fuse', 'fusedBusbar'] as const) {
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

  it('derives specs summaries across all remaining hardware types and empty fallback', () => {
    expect(deriveSpecsSummary('mpptController', { amps: 30, maxPvVoltage: 100 }, [12, 24])).toBe(
      '30 A · 100 V PV · 12/24 V'
    );
    expect(deriveSpecsSummary('dcdcCharger', { amps: 50 })).toBe('50 A');
    expect(deriveSpecsSummary('dcdcCharger', { amps: 30, outputVoltageV: 24 })).toBe('30 A · 24 V');
    expect(deriveSpecsSummary('acBatteryCharger', { amps: 25 })).toBe('25 A');
    expect(deriveSpecsSummary('solar', { watts: 200, vmp: 21.6 })).toBe('200 Wp · 21.6 V Vmp');
    expect(deriveSpecsSummary('inverter', { continuousPower: 1600, surgePower: 3000 })).toBe(
      '1600 W · 3000 W Peak'
    );
    expect(deriveSpecsSummary('inverter', { watts: 1200 })).toBe('1200 W');
    expect(deriveSpecsSummary('busbar', { rating: 250 })).toBe('250 A');
    expect(deriveSpecsSummary('shunt', { rating: 500 })).toBe('500 A');
    expect(deriveSpecsSummary('mainSwitch', { rating: 275 })).toBe('275 A');
    expect(deriveSpecsSummary('fuse', { rating: 100, fuseType: 'mega' })).toBe('100 A · mega');
    expect(deriveSpecsSummary('pump', { watts: 65 })).toBe('65 W');
    expect(deriveSpecsSummary('pump', {})).toBe('Wasserpumpe');
  });

  it('handles create/update/duplicate/rename edge cases, ID collisions, and water mode', () => {
    expect(() =>
      createCustomPreset([], { type: 'battery', manufacturer: '  ', model: 'X', data: {} })
    ).toThrow('Hersteller');
    expect(() =>
      createCustomPreset([], { type: 'battery', manufacturer: 'ACME', model: ' ', data: {} })
    ).toThrow('Modellbezeichnung');

    // Empty slug fallback + ID collision counter (2, 3) + water mode (no supportedVoltages)
    const r1 = createCustomPreset([], {
      type: 'pump',
      manufacturer: '!!!',
      model: '???',
      description: 'Eigene Druckpumpe',
      data: { watts: 45, label: 'ignored', nested: { ignored: true } as never },
    });
    expect(r1.created.id).toBe('custom-model');
    expect(r1.created.mode).toBe('water');
    expect(r1.created.supportedVoltages).toBeUndefined();
    expect(r1.created.description).toBe('Eigene Druckpumpe');

    const r2 = createCustomPreset(r1.list, {
      type: 'pump',
      manufacturer: '!!!',
      model: '???',
      data: { watts: 50 },
    });
    const r3 = createCustomPreset(r2.list, {
      type: 'pump',
      manufacturer: '!!!',
      model: '???',
      data: { watts: 55 },
    });
    expect(r2.created.id).toBe('custom-model-2');
    expect(r3.created.id).toBe('custom-model-3');

    // updateCustomPreset: missing ID, empty fields, water mode, default voltages
    expect(
      updateCustomPreset(r1.list, 'does-not-exist', {
        type: 'pump',
        manufacturer: 'A',
        model: 'B',
        data: {},
      }).updated
    ).toBeNull();
    expect(() =>
      updateCustomPreset(r1.list, r1.created.id, {
        type: 'pump',
        manufacturer: '',
        model: 'B',
        data: {},
      })
    ).toThrow('Hersteller');
    expect(() =>
      updateCustomPreset(r1.list, r1.created.id, {
        type: 'pump',
        manufacturer: 'A',
        model: '',
        data: {},
      })
    ).toThrow('Modellbezeichnung');

    const electricBase = createCustomPreset(r1.list, {
      type: 'busbar',
      manufacturer: 'Victron',
      model: 'Bus Base',
      data: { rating: 200 },
    });
    const updatedElectric = updateCustomPreset(electricBase.list, electricBase.created.id, {
      type: 'busbar',
      manufacturer: 'Victron',
      model: 'Bus',
      data: { rating: 250 },
    });
    expect(updatedElectric.updated?.supportedVoltages).toEqual([12]);

    const updatedWater = updateCustomPreset(updatedElectric.list, r1.created.id, {
      type: 'pump',
      manufacturer: 'Shurflo',
      model: 'TrailKing',
      data: { watts: 60 },
    });
    expect(updatedWater.updated?.supportedVoltages).toBeUndefined();

    // Rejecting type mutation on an existing preset leaves the stored preset untouched
    const beforeReject = structuredClone(updatedWater.list);
    expect(() =>
      updateCustomPreset(updatedWater.list, r1.created.id, {
        type: 'inverter',
        manufacturer: 'Victron',
        model: 'MultiPlus',
        data: { continuousPower: 3000 },
      })
    ).toThrow('Komponententyp');
    expect(updatedWater.list).toEqual(beforeReject);

    // duplicateCustomPreset missing ID
    expect(duplicateCustomPreset(r1.list, 'missing').duplicated).toBeNull();

    // renameCustomPreset: blank no-op and valid rename
    expect(renameCustomPreset(r1.list, r1.created.id, '   ')[0]?.label).toBe(r1.created.label);
    const renamed = renameCustomPreset(r1.list, r1.created.id, '  Neue Pumpe  ', '2026-05-01T00:00:00.000Z');
    expect(renamed[0]?.label).toBe('Neue Pumpe');
    expect(renamed[0]?.updatedAt).toBe('2026-05-01T00:00:00.000Z');
  });

  it('covers strict import validation branches, replace deduplication, merge updates, and storage/project helpers', () => {
    const baseEnvelope = (presets: unknown) =>
      JSON.stringify({
        schemaVersion: 1,
        kind: '12v-planer-custom-presets',
        exportedAt: '2026-01-01T00:00:00.000Z',
        presets,
      });

    // Envelope-level rejections
    expect(importCustomPresetsJson('[]', []).ok).toBe(false);
    expect(
      importCustomPresetsJson(JSON.stringify({ kind: 'wrong', schemaVersion: 1, presets: [] }), []).ok
    ).toBe(false);
    expect(
      importCustomPresetsJson(
        JSON.stringify({ kind: '12v-planer-custom-presets', schemaVersion: '2', presets: [] }),
        []
      ).ok
    ).toBe(false);
    expect(
      importCustomPresetsJson(
        JSON.stringify({ kind: '12v-planer-custom-presets', schemaVersion: null, presets: [] }),
        []
      ).ok
    ).toBe(false);
    expect(
      importCustomPresetsJson(
        JSON.stringify({ kind: '12v-planer-custom-presets', schemaVersion: 1, presets: 'nope' }),
        []
      ).ok
    ).toBe(false);

    // Entry-level rejections
    expect(importCustomPresetsJson(baseEnvelope([null]), []).ok).toBe(false);
    expect(importCustomPresetsJson(baseEnvelope([{ type: null }]), []).ok).toBe(false);
    expect(
      importCustomPresetsJson(baseEnvelope([{ type: 'battery', manufacturer: '', model: 'M' }]), []).ok
    ).toBe(false);
    expect(
      importCustomPresetsJson(
        baseEnvelope([{ type: 'battery', manufacturer: 'A', model: 'B', supportedVoltages: [36] }]),
        []
      ).ok
    ).toBe(false);
    expect(
      importCustomPresetsJson(
        baseEnvelope([{ type: 'battery', manufacturer: 'A', model: 'B', supportedVoltages: [] }]),
        []
      ).ok
    ).toBe(false);
    expect(
      importCustomPresetsJson(
        baseEnvelope([{ type: 'battery', manufacturer: 'A', model: 'B', supportedVoltages: '12' }]),
        []
      ).ok
    ).toBe(false);
    expect(
      importCustomPresetsJson(
        baseEnvelope([{ type: 'battery', manufacturer: 'A', model: 'B', data: [] }]),
        []
      ).ok
    ).toBe(false);

    // Replace mode with duplicate IDs + pump + minimal fields
    const replaced = importCustomPresetsJson(
      baseEnvelope([
        { id: 'custom-dup-id', type: 'battery', manufacturer: 'EVE', model: 'A' },
        {
          id: 'custom-dup-id',
          type: 'battery',
          manufacturer: 'EVE',
          model: 'B',
          supportedVoltages: [48, 24],
        },
        { type: 'pump', manufacturer: '!!!', model: '???' },
      ]),
      [],
      'replace',
      '2026-06-01T00:00:00.000Z'
    );
    expect(replaced.ok).toBe(true);
    if (replaced.ok) {
      expect(replaced.presets).toHaveLength(3);
      expect(replaced.presets[0]?.id).toBe('custom-dup-id');
      expect(replaced.presets[1]?.id).not.toBe('custom-dup-id');
      expect(replaced.presets[1]?.id.startsWith('custom-')).toBe(true);
      expect(replaced.presets[1]?.supportedVoltages).toEqual([24, 48]);
      expect(replaced.presets[2]?.mode).toBe('water');
      expect(replaced.presets[2]?.id.startsWith('custom-')).toBe(true);

      // Merge mode overwrites existing ID when types match, appends new ID, and allocates a fresh ID on cross-type conflict
      const merged = importCustomPresetsJson(
        baseEnvelope([
          {
            id: 'custom-dup-id',
            type: 'battery',
            manufacturer: 'EVE',
            model: 'A-Updated',
            data: { capacity: 300 },
          },
          {
            id: 'custom-dup-id',
            type: 'inverter',
            manufacturer: 'Victron',
            model: 'Phoenix 1200',
            data: { continuousPower: 1200, nominalVoltage: 12 },
          },
          {
            id: 'custom-brand-new',
            type: 'shunt',
            manufacturer: 'Victron',
            model: '500A',
            data: { rating: 500 },
          },
        ]),
        replaced.presets,
        'merge'
      );
      expect(merged.ok).toBe(true);
      if (merged.ok) {
        expect(merged.presets).toHaveLength(5);
        expect(merged.importedCount).toBe(3);
        const preservedBattery = merged.presets.find((p) => p.id === 'custom-dup-id');
        expect(preservedBattery?.type).toBe('battery');
        expect(preservedBattery?.model).toBe('A-Updated');
        const importedInverter = merged.presets.find((p) => p.type === 'inverter');
        expect(importedInverter).toBeDefined();
        expect(importedInverter?.id).not.toBe('custom-dup-id');
        expect(importedInverter?.id.startsWith('custom-')).toBe(true);
        expect(importedInverter?.data.presetId).toBe(importedInverter?.id);
      }
    }

    // Storage edge cases (empty, invalid JSON, non-array, throwing setItem)
    const storage = createMemoryStorage();
    expect(loadCustomPresets(storage)).toEqual([]);
    storage.setItem(CUSTOM_PRESETS_STORAGE_KEY, '{bad-json');
    expect(loadCustomPresets(storage)).toEqual([]);
    storage.setItem(CUSTOM_PRESETS_STORAGE_KEY, '{}');
    expect(loadCustomPresets(storage)).toEqual([]);
    storage.setItem(
      CUSTOM_PRESETS_STORAGE_KEY,
      JSON.stringify([{ type: 'battery', manufacturer: 'EVE', model: 'LF280' }, { type: 'invalid' }])
    );
    expect(loadCustomPresets(storage)).toHaveLength(1);

    const brokenStorage: MinimalStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => undefined,
    };
    expect(loadCustomPresets(brokenStorage)).toEqual([]);
    expect(saveCustomPresets([], brokenStorage)).toBe(false);

    // sanitizeCustomPresetList, extractUsedCustomPresets, mergeImportedCustomPresets
    expect(sanitizeCustomPresetList(undefined)).toEqual({ presets: [], droppedCount: 0 });
    expect(sanitizeCustomPresetList('bad')).toEqual({ presets: [], droppedCount: 1 });
    const sanitized = sanitizeCustomPresetList([
      { id: 'p1', type: 'shunt', manufacturer: 'V', model: 'S1', data: { rating: 300 } },
      { id: 'p1', type: 'shunt', manufacturer: 'V', model: 'S1', data: { rating: 300 } },
      { type: 'invalid' },
    ]);
    expect(sanitized.presets).toHaveLength(1);
    expect(sanitized.droppedCount).toBe(2);

    expect(extractUsedCustomPresets([], sanitized.presets)).toEqual([]);
    expect(extractUsedCustomPresets([{ data: {} }], sanitized.presets)).toEqual([]);
    expect(extractUsedCustomPresets([{ data: { presetId: 'p1' } }], sanitized.presets)).toHaveLength(1);

    const mergeStorage = createMemoryStorage();
    expect(mergeImportedCustomPresets([], mergeStorage)).toEqual([]);
    const afterFirstMerge = mergeImportedCustomPresets(sanitized.presets, mergeStorage);
    expect(afterFirstMerge).toHaveLength(1);
    // Re-importing same ID does not duplicate
    const afterSecondMerge = mergeImportedCustomPresets(sanitized.presets, mergeStorage);
    expect(afterSecondMerge).toHaveLength(1);
  });

  it('formats powerstation specs summaries and derives supportedVoltages from nominalVoltage', () => {
    const summary = deriveSpecsSummary(
      'powerstation',
      {
        capacityWh: 2048,
        chemistry: 'LiFePO4',
        continuousPower: 2400,
        maxPvVoltage: 60,
      },
      [12]
    );
    expect(summary).toBe('2048 Wh · LiFePO4 · 2400 W AC · 60 V PV · 12 V');
    expect(
      deriveSpecsSummary('powerstation', {
        capacityWh: 1024,
        chemistry: 'LiFePO4',
        continuousPower: 1800,
      })
    ).toBe('1024 Wh · LiFePO4 · 1800 W AC');

    const draft12 = buildCustomPresetDraftFromNode({
      type: 'powerstation',
      data: {
        label: 'Meine 12V Powerstation',
        manufacturer: 'EcoFlow',
        model: 'DELTA 2 Max',
        capacityWh: 2048,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        continuousPower: 2400,
        chargerEfficiency: 88,
        acSourceId: 'shore-1',
      },
    });
    expect(draft12?.supportedVoltages).toEqual([12]);
    expect(draft12?.data.chargerEfficiency).toBe(88);
    expect(draft12?.data).not.toHaveProperty('acSourceId');

    const draft24 = buildCustomPresetDraftFromNode({
      type: 'powerstation',
      data: {
        label: 'Meine 24V Powerstation',
        nominalVoltage: 25.6,
        capacityWh: 3000,
      },
    });
    expect(draft24?.supportedVoltages).toEqual([24]);

    const draft48 = buildCustomPresetDraftFromNode({
      type: 'powerstation',
      data: {
        label: 'Meine 48V Powerstation',
        nominalVoltage: 51.2,
        capacityWh: 4096,
      },
    });
    expect(draft48?.supportedVoltages).toEqual([48]);
  });

  it('provides complete initial form defaults and normalizes loaded preset data without mutating builtins', () => {
    expect(getDefaultCustomPresetData('dcdcCharger')).toMatchObject({
      amps: 30,
      controlSignal: 'dplus',
    });
    expect(getDefaultCustomPresetData('fuse')).toMatchObject({
      rating: 100,
      fuseType: 'midi',
    });
    expect(getDefaultCustomPresetData('shorePower')).toMatchObject({
      hasRcd: false,
      systemForm: 'TN-S',
    });
    expect(getDefaultCustomPresetData('busbar')).toMatchObject({
      role: 'positive',
      rating: 250,
    });
    expect(getDefaultCustomPresetData('pump')).toEqual({ watts: 90, kind: 'fresh' });

    // Loaded legacy data missing dropdown values gets normalized
    expect(normalizeCustomPresetFormData('dcdcCharger', { amps: 50 })).toEqual({
      amps: 50,
      controlSignal: 'dplus',
    });
    expect(normalizeCustomPresetFormData('fuse', { rating: 80 })).toEqual({
      rating: 80,
      fuseType: 'midi',
    });
    expect(normalizeCustomPresetFormData('shorePower', { rating: 16, hasRcd: true })).toEqual({
      rating: 16,
      hasRcd: true,
      systemForm: 'TN-S',
      rcdType: 'A',
    });
    expect(
      normalizeCustomPresetFormData('shorePower', {
        rating: 16,
        hasRcd: false,
        rcdType: 'B',
        rcdProofNoSmoothDc: true,
      })
    ).toEqual({
      rating: 16,
      hasRcd: false,
      systemForm: 'TN-S',
    });
    expect(normalizeCustomPresetFormData('busbar', { rating: 300 })).toEqual({
      rating: 300,
      role: 'positive',
    });
    expect(
      normalizeCustomPresetFormData('powerstation', {
        capacityWh: 2048,
        hasRcd: true,
        ignoredObject: { nested: true },
      })
    ).toEqual({
      capacityWh: 2048,
      hasRcd: true,
      chemistry: 'LiFePO4',
      rcdType: 'A',
    });
    expect(
      normalizeCustomPresetFormData('powerstation', {
        capacityWh: 2048,
        hasRcd: true,
        rcdType: 'B',
        chemistry: 'AGM',
      })
    ).toEqual({
      capacityWh: 2048,
      hasRcd: true,
      rcdType: 'B',
      chemistry: 'AGM',
    });
    expect(
      normalizeCustomPresetFormData('powerstation', {
        capacityWh: 2048,
        hasRcd: false,
        rcdType: 'A',
        rcdProofNoSmoothDc: true,
      })
    ).toEqual({
      capacityWh: 2048,
      hasRcd: false,
      chemistry: 'LiFePO4',
    });
    expect(normalizeCustomPresetFormData('inverter', { continuousPower: 2000, systemVoltageV: 24 })).toEqual({
      continuousPower: 2000,
      systemVoltageV: 24,
      nominalVoltage: 24,
    });
    expect(
      normalizeCustomPresetFormData('inverter', {
        continuousPower: 2000,
        hasRcd: true,
        neutralEarthBond: 'dynamic',
      })
    ).toEqual({
      continuousPower: 2000,
      hasRcd: true,
      neutralEarthBond: 'dynamic',
      rcdType: 'A',
    });
    expect(
      normalizeCustomPresetFormData('inverter', {
        continuousPower: 2000,
        hasRcd: true,
        rcdType: 'F',
        rcdProofNoSmoothDc: true,
      })
    ).toEqual({
      continuousPower: 2000,
      hasRcd: true,
      rcdType: 'F',
      rcdProofNoSmoothDc: true,
    });
    expect(
      normalizeCustomPresetFormData('inverter', {
        continuousPower: 2000,
        hasRcd: false,
        rcdType: 'A',
        rcdProofNoSmoothDc: true,
        neutralEarthBond: 'dynamic',
      })
    ).toEqual({
      continuousPower: 2000,
      hasRcd: false,
      neutralEarthBond: 'dynamic',
    });
  });

  it('validates custom preset data against NODE_DATA_SCHEMA and reports out-of-range fields in German', () => {
    expect(
      validateCustomPresetData('inverter', { continuousPower: 2000, efficiency: 92, nominalVoltage: 24 })
    ).toEqual({
      ok: true,
      errors: [],
    });

    const singleErr = validateCustomPresetData('inverter', { continuousPower: 2000, efficiency: 120 });
    expect(singleErr.ok).toBe(false);
    if (!singleErr.ok) {
      expect(singleErr.errors).toHaveLength(1);
      expect(singleErr.errors[0]?.field).toBe('efficiency');
      expect(singleErr.errors[0]?.label).toBe('Wirkungsgrad (%)');
      expect(singleErr.errors[0]?.message).toContain('0 bis 100');
      expect(singleErr.summary).toContain('Wirkungsgrad (%)');
    }

    const multiErr = validateCustomPresetData('battery', {
      capacity: -10,
      nominalVoltage: 2000,
      chemistry: 'Unknown',
    });
    expect(multiErr.ok).toBe(false);
    if (!multiErr.ok) {
      expect(multiErr.errors.map((e) => e.field)).toEqual(['capacity', 'nominalVoltage', 'chemistry']);
      expect(multiErr.summary).toContain('Kapazität (Ah)');
      expect(multiErr.summary).toContain('Nennspannung (V)');
      expect(multiErr.summary).toContain('Zellchemie');
    }

    // Strict-positive and edge bound formatting / checks
    expect(isNumericValueWithinBounds(50, { min: 0, max: 100, allowZero: true })).toBe(true);
    expect(isNumericValueWithinBounds(Number.NaN, { min: 0, max: 100, allowZero: true })).toBe(false);
    expect(isNumericValueWithinBounds(0, { min: 0, max: 100, allowZero: false })).toBe(false);
    expect(isNumericValueWithinBounds(-1, { min: 0, max: 100, allowZero: true })).toBe(false);
    expect(isNumericValueWithinBounds(101, { min: 0, max: 100, allowZero: true })).toBe(false);

    expect(formatNumericBoundsError({ min: 0, max: 1000, allowZero: false })).toBe(
      'Muss größer als 0 und höchstens 1.000 sein.'
    );
    expect(formatNumericBoundsError({ min: 0, max: undefined, allowZero: false })).toBe(
      'Muss größer als 0 sein.'
    );
    expect(formatNumericBoundsError({ min: -10, max: 10, allowZero: false })).toBe(
      'Erlaubter Bereich: -10 bis 10. Wert darf nicht 0 sein.'
    );
    expect(formatNumericBoundsError({ min: 1, max: undefined, allowZero: true })).toBe(
      'Muss mindestens 1 sein.'
    );
    expect(formatNumericBoundsError({ min: undefined, max: 50, allowZero: true })).toBe(
      'Darf höchstens 50 sein.'
    );
    expect(formatNumericBoundsError({ min: undefined, max: undefined, allowZero: true })).toBe(
      'Ungültiger Zahlenwert.'
    );
  });

  it('merges custom preset lists purely while preserving existing IDs and deduplicating incoming entries', () => {
    const existing = sanitizeCustomPresetList([
      {
        id: 'custom-bat-1',
        type: 'battery',
        label: 'Lokale Batterie (bearbeitet)',
        manufacturer: 'EVE',
        model: 'LF280K-Lokal',
        data: { capacity: 280, nominalVoltage: 12.8 },
      },
    ]).presets;

    const emptyResult = mergeCustomPresetLists(existing, []);
    expect(emptyResult.addedCount).toBe(0);
    expect(emptyResult.presets).toEqual(existing);
    expect(emptyResult.presets).not.toBe(existing);

    const incoming = sanitizeCustomPresetList([
      {
        id: 'custom-bat-1',
        type: 'battery',
        label: 'Importierte Batterie (soll lokal nicht überschreiben)',
        manufacturer: 'Other',
        model: 'OverwriteAttempt',
        data: { capacity: 100 },
      },
      {
        id: 'custom-shunt-1',
        type: 'shunt',
        label: 'Import-Shunt',
        manufacturer: 'Victron',
        model: 'SmartShunt 500A',
        data: { rating: 500 },
      },
    ]).presets;

    const duplicateIncoming = [...incoming, incoming[1]!];
    const merged = mergeCustomPresetLists(existing, duplicateIncoming);
    expect(merged.addedCount).toBe(1);
    expect(merged.presets).toHaveLength(2);
    expect(merged.presets[0]?.label).toBe('Lokale Batterie (bearbeitet)');
    expect(merged.presets[0]?.model).toBe('LF280K-Lokal');
    expect(merged.presets[1]?.id).toBe('custom-shunt-1');
    expect(existing).toHaveLength(1);
  });

  it('strictly rejects non-custom IDs and invalid datasheet fields on JSON import while keeping storage rescue non-strict', () => {
    const envelope = (presets: unknown[]) =>
      JSON.stringify({
        schemaVersion: 1,
        kind: '12v-planer-custom-presets',
        exportedAt: '2026-01-01T00:00:00.000Z',
        presets,
      });

    // Reject built-in ID collision
    const builtinIdRes = importCustomPresetsJson(
      envelope([
        {
          id: 'victron-lifepo4-12-100-smart',
          type: 'battery',
          manufacturer: 'Victron Energy',
          model: 'Fake',
          data: { capacity: 200 },
        },
      ]),
      []
    );
    expect(builtinIdRes.ok).toBe(false);
    if (!builtinIdRes.ok) {
      expect(builtinIdRes.error).toContain('custom-');
    }

    // Reject empty prefix / missing suffix / empty string / non-string explicit ID
    for (const badId of ['custom-', 'custom-   ', '', '   ', 123, null]) {
      const res = importCustomPresetsJson(
        envelope([
          { id: badId, type: 'battery', manufacturer: 'EVE', model: 'LF280K', data: { capacity: 280 } },
        ]),
        []
      );
      expect(res.ok, `expected rejection for id=${JSON.stringify(badId)}`).toBe(false);
    }

    // Missing id still auto-generates custom-<slug>
    const autoIdRes = importCustomPresetsJson(
      envelope([{ type: 'battery', manufacturer: 'EVE', model: 'LF280K', data: { capacity: 280 } }]),
      []
    );
    expect(autoIdRes.ok).toBe(true);
    if (autoIdRes.ok) {
      expect(autoIdRes.presets[0]?.id).toBe('custom-eve-lf280k');
    }

    // Reject out-of-range numeric field (single error)
    const outOfRangeRes = importCustomPresetsJson(
      envelope([
        {
          id: 'custom-bad-inv',
          type: 'inverter',
          manufacturer: 'Test',
          model: 'Inv',
          data: { continuousPower: 2000, efficiency: 120 },
        },
      ]),
      []
    );
    expect(outOfRangeRes.ok).toBe(false);
    if (!outOfRangeRes.ok) {
      expect(outOfRangeRes.error).toContain('Wirkungsgrad (%)');
      expect(outOfRangeRes.error).toContain('0 bis 100');
    }

    // Reject multiple invalid fields (out-of-range numeric + invalid enum)
    const multiInvalidRes = importCustomPresetsJson(
      envelope([
        {
          id: 'custom-bad-bat',
          type: 'battery',
          manufacturer: 'Test',
          model: 'Bat',
          data: { capacity: -50, chemistry: 'Nuclear' },
        },
      ]),
      []
    );
    expect(multiInvalidRes.ok).toBe(false);
    if (!multiInvalidRes.ok) {
      expect(multiInvalidRes.error).toContain('Kapazität (Ah)');
      expect(multiInvalidRes.error).toContain('Zellchemie');
    }

    // Reject invalid enum field
    const badEnumRes = importCustomPresetsJson(
      envelope([
        {
          id: 'custom-bad-fuse',
          type: 'fuse',
          manufacturer: 'Test',
          model: 'Fuse',
          data: { rating: 100, fuseType: 'unknown-type' },
        },
      ]),
      []
    );
    expect(badEnumRes.ok).toBe(false);
    if (!badEnumRes.ok) {
      expect(badEnumRes.error).toContain('Bauform');
    }

    // Valid legacy electroblock enum alias is normalized before strict validation
    const legacyEblImport = importCustomPresetsJson(
      envelope([
        {
          id: 'custom-ebl-legacy',
          type: 'electroblock',
          manufacturer: 'Schaudt',
          model: 'EBL 99',
          data: { amps: 18, trennrelaisMode: 'bypassed', shuntRouting: 'ebl_internal' },
        },
      ]),
      []
    );
    expect(legacyEblImport.ok).toBe(true);
    if (legacyEblImport.ok) {
      expect(legacyEblImport.presets[0]?.data.amps).toBe(18);
    }

    // Invalid electroblock enum is strictly rejected
    const badEblImport = importCustomPresetsJson(
      envelope([
        {
          id: 'custom-ebl-bad',
          type: 'electroblock',
          manufacturer: 'Schaudt',
          model: 'EBL 99',
          data: { amps: 18, trennrelaisMode: 'invalid-mode' },
        },
      ]),
      []
    );
    expect(badEblImport.ok).toBe(false);

    // Non-strict storage rescue: loadCustomPresets and sanitizeCustomPresetList still tolerate legacy IDs & strip bad fields
    const legacyEntry = {
      id: 'legacy-non-custom-id',
      type: 'battery',
      manufacturer: 'Legacy',
      model: 'Bat-200',
      data: { capacity: 200, chemistry: 'InvalidChem', nominalVoltage: 99999 },
    };
    const storage = createMemoryStorage();
    storage.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify([legacyEntry]));
    const loaded = loadCustomPresets(storage);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.id).toBe('legacy-non-custom-id');
    expect(loaded[0]?.data.capacity).toBe(200);
    expect(loaded[0]?.data.chemistry).toBeUndefined();
    expect(loaded[0]?.data.nominalVoltage).toBeUndefined();

    const rescued = sanitizeCustomPresetList([legacyEntry]);
    expect(rescued.droppedCount).toBe(0);
    expect(rescued.presets).toHaveLength(1);
    expect(rescued.presets[0]?.id).toBe('legacy-non-custom-id');
    expect(rescued.presets[0]?.data.capacity).toBe(200);
    expect(rescued.presets[0]?.data.chemistry).toBeUndefined();
  });

  it('uses German label Ausgangsspannung (V) when validating invalid dcdcCharger.outputVoltageV', () => {
    const result = validateCustomPresetData('dcdcCharger', { amps: 30, outputVoltageV: 0 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toEqual([
        expect.objectContaining({
          field: 'outputVoltageV',
          label: 'Ausgangsspannung (V)',
        }),
      ]);
      expect(result.summary).toContain('Ausgangsspannung (V)');
    }
  });

  it('normalizes legacy inverter watts into continuousPower without fabricating shorePower hasRcd or fusedBusbar slot fuse types', () => {
    expect(normalizeCustomPresetFormData('inverter', { watts: 1600, systemVoltageV: 24 })).toEqual({
      watts: 1600,
      continuousPower: 1600,
      systemVoltageV: 24,
      nominalVoltage: 24,
    });

    // Explicit continuousPower wins over legacy watts
    expect(
      normalizeCustomPresetFormData('inverter', { continuousPower: 2000, watts: 1000, nominalVoltage: 12 })
    ).toEqual({
      continuousPower: 2000,
      watts: 1000,
      nominalVoltage: 12,
    });

    // shorePower with omitted hasRcd keeps hasRcd unset and does not fabricate hasRcd: true
    const shore = normalizeCustomPresetFormData('shorePower', { rating: 16 });
    expect(shore).toEqual({ rating: 16, systemForm: 'TN-S' });
    expect(shore).not.toHaveProperty('hasRcd');

    // fusedBusbar with open slots does not fabricate slot fuse types
    const busbar = normalizeCustomPresetFormData('fusedBusbar', { rating: 400, slot1Rating: 100 });
    expect(busbar).toEqual({ rating: 400, slot1Rating: 100 });
    expect(busbar).not.toHaveProperty('slot1FuseType');
    expect(busbar).not.toHaveProperty('slot2FuseType');
  });

  it('prepares and synchronizes custom preset save data while removing stale mirror and empty fields', () => {
    // Clearing continuousPower and nominalVoltage removes stale watts and systemVoltageV
    const clearedInverter = prepareCustomPresetSaveData('inverter', {
      continuousPower: undefined,
      watts: 1000,
      nominalVoltage: undefined,
      systemVoltageV: 24,
      efficiency: 92,
    });
    expect(clearedInverter).toEqual({
      ok: true,
      data: { efficiency: 92 },
    });

    // Setting continuousPower and nominalVoltage syncs watts and systemVoltageV
    const syncedInverter = prepareCustomPresetSaveData('inverter', {
      continuousPower: 2500,
      nominalVoltage: 24,
      efficiency: 93,
    });
    expect(syncedInverter).toEqual({
      ok: true,
      data: {
        continuousPower: 2500,
        watts: 2500,
        nominalVoltage: 24,
        systemVoltageV: 24,
        efficiency: 93,
      },
    });

    // Invalid continuousPower reports only continuousPower (not duplicate watts error)
    const invalidInverter = prepareCustomPresetSaveData('inverter', {
      continuousPower: -100,
      watts: -100,
    });
    expect(invalidInverter.ok).toBe(false);
    if (!invalidInverter.ok) {
      expect(invalidInverter.errors.map((err) => err.field)).toEqual(['continuousPower']);
    }

    // fusedBusbar omits cleared slot ratings and unset fuse types
    const busbarSave = prepareCustomPresetSaveData('fusedBusbar', {
      rating: 400,
      slot1Rating: 200,
      slot1FuseType: undefined,
      slot2Rating: undefined,
      slot2FuseType: '',
      slot2Label: '',
    });
    expect(busbarSave).toEqual({
      ok: true,
      data: {
        rating: 400,
        slot1Rating: 200,
      },
    });

    // shorePower keeps hasRcd unset when omitted and strips stale rcdType if hasRcd !== true
    const shoreSave = prepareCustomPresetSaveData('shorePower', {
      rating: 16,
      systemForm: 'TN-S',
      rcdType: 'A',
    });
    expect(shoreSave).toEqual({
      ok: true,
      data: {
        rating: 16,
        systemForm: 'TN-S',
      },
    });

    // Direct helper checks for cleanCustomPresetFormDataForValidation and synchronizeCustomPresetSaveData
    expect(
      cleanCustomPresetFormDataForValidation('inverter', {
        continuousPower: 1500,
        watts: 1000,
        systemVoltageV: 12,
        idleWatts: '',
      })
    ).toEqual({ continuousPower: 1500 });

    expect(
      synchronizeCustomPresetSaveData('inverter', {
        continuousPower: 0,
        watts: 1000,
        nominalVoltage: 0,
        systemVoltageV: 12,
      })
    ).toEqual({ continuousPower: 0, nominalVoltage: 0 });
  });

  it('clears dependent busbar fuse fields when fused is false or omitted and preserves them when fused is true', () => {
    expect(
      normalizeCustomPresetFormData('busbar', {
        rating: 100,
        role: 'dual',
        fused: false,
        fuseSlots: 6,
        branchFuseRating: 15,
        fuseType: 'ato',
        fuseMaxVoltageV: 32,
        fuseBreakingCapacity: 1000,
      })
    ).toEqual({
      rating: 100,
      role: 'dual',
      fused: false,
    });

    expect(
      normalizeCustomPresetFormData('busbar', {
        rating: 250,
        fuseSlots: 4,
        branchFuseRating: 50,
        fuseType: 'midi',
        fuseMaxVoltageV: 58,
        fuseBreakingCapacity: 2000,
      })
    ).toEqual({
      rating: 250,
      role: 'positive',
    });

    expect(
      normalizeCustomPresetFormData('busbar', {
        rating: 100,
        role: 'dual',
        fused: true,
        fuseSlots: 6,
        branchFuseRating: 15,
        fuseType: 'ato',
        fuseMaxVoltageV: 32,
        fuseBreakingCapacity: 1000,
      })
    ).toEqual({
      rating: 100,
      role: 'dual',
      fused: true,
      fuseSlots: 6,
      branchFuseRating: 15,
      fuseType: 'ato',
      fuseMaxVoltageV: 32,
      fuseBreakingCapacity: 1000,
    });

    expect(
      prepareCustomPresetSaveData('busbar', {
        rating: 100,
        role: 'dual',
        fused: false,
        fuseSlots: 6,
        branchFuseRating: 15,
        fuseType: 'ato',
        fuseMaxVoltageV: 32,
        fuseBreakingCapacity: 1000,
      })
    ).toEqual({
      ok: true,
      data: {
        rating: 100,
        role: 'dual',
        fused: false,
      },
    });
  });

  it('includes DC protection ratings, fused busbar details, and shorePower prospectiveIkA in deriveSpecsSummary', () => {
    expect(
      deriveSpecsSummary(
        'fuse',
        { rating: 125, fuseType: 'mega', fuseMaxVoltageV: 58, fuseBreakingCapacity: 2000 },
        [48]
      )
    ).toBe('125 A · mega · max. 58 V DC · 2 kA AIC · 48 V');

    expect(
      deriveSpecsSummary('fuse', {
        rating: 30,
        fuseType: 'ato',
        fuseMaxVoltageV: 32,
        fuseBreakingCapacity: 1500,
      })
    ).toBe('30 A · ato · max. 32 V DC · 1500 A AIC');

    expect(
      deriveSpecsSummary(
        'fusedBusbar',
        {
          rating: 1000,
          slot1Rating: 125,
          slot1MaxVoltageV: 58,
          slot1BreakingCapacityA: 2000,
          slot2Rating: 60,
          slot2MaxVoltageV: 70,
          slot2BreakingCapacityA: 2500,
        },
        [48]
      )
    ).toBe('1000 A · 2× Sicherung · max. 58 V DC · 2 kA AIC · 48 V');

    expect(
      deriveSpecsSummary(
        'busbar',
        {
          rating: 100,
          fused: true,
          fuseSlots: 6,
          branchFuseRating: 15,
          fuseType: 'ato',
          fuseMaxVoltageV: 32,
          fuseBreakingCapacity: 1000,
        },
        [12, 24]
      )
    ).toBe('100 A · 6× ato · 15 A Abgang · max. 32 V DC · 1 kA AIC · 12/24 V');

    expect(deriveSpecsSummary('busbar', { rating: 100, fused: true, fuseSlots: 6 })).toBe(
      '100 A · 6× Sicherung'
    );
    expect(deriveSpecsSummary('busbar', { rating: 100, fused: true, fuseType: 'midi' })).toBe('100 A · midi');
    expect(deriveSpecsSummary('busbar', { rating: 100, fused: true })).toBe('100 A · Abgesichert');

    expect(
      deriveSpecsSummary(
        'shorePower',
        { rating: 16, systemForm: 'TN-S', hasRcd: true, rcdType: 'A', prospectiveIkA: 6000 },
        [12, 24, 48]
      )
    ).toBe('16 A · 230 V AC · TN-S · FI/LS Typ A · Ik 6 kA · 12/24/48 V');
  });

  it('maps every key in PRESET_MANAGED_KEYS_BY_TYPE to a specific German label in CUSTOM_PRESET_FIELD_LABELS', () => {
    const missingLabels: string[] = [];
    for (const [nodeType, keys] of Object.entries(PRESET_MANAGED_KEYS_BY_TYPE)) {
      for (const key of keys) {
        const label = CUSTOM_PRESET_FIELD_LABELS[key];
        if (!label || label.trim() === '' || label === 'Technischer Wert') {
          missingLabels.push(`${nodeType}.${key}`);
        }
      }
    }
    expect(missingLabels).toEqual([]);

    // Verify all 25 previously omitted fields report specific German labels on validation errors
    const invalidCases: Array<{
      type: keyof typeof PRESET_MANAGED_KEYS_BY_TYPE;
      field: string;
      invalidValue: unknown;
    }> = [
      { type: 'fuse', field: 'fuseMaxVoltageV', invalidValue: 0 },
      { type: 'fuse', field: 'fuseBreakingCapacity', invalidValue: 0 },
      { type: 'fuse', field: 'i2A', invalidValue: 0 },
      { type: 'busbar', field: 'fused', invalidValue: 'yes' },
      { type: 'busbar', field: 'fuseSlots', invalidValue: 99 },
      { type: 'busbar', field: 'branchFuseRating', invalidValue: -5 },
      { type: 'busbar', field: 'fuseType', invalidValue: 'invalid-fuse' },
      { type: 'busbar', field: 'fuseMaxVoltageV', invalidValue: 5000 },
      { type: 'busbar', field: 'fuseBreakingCapacity', invalidValue: 0 },
      { type: 'fusedBusbar', field: 'slot1MaxVoltageV', invalidValue: 0 },
      { type: 'fusedBusbar', field: 'slot2MaxVoltageV', invalidValue: 0 },
      { type: 'fusedBusbar', field: 'slot3MaxVoltageV', invalidValue: 0 },
      { type: 'fusedBusbar', field: 'slot4MaxVoltageV', invalidValue: 0 },
      { type: 'fusedBusbar', field: 'slot1BreakingCapacityA', invalidValue: 0 },
      { type: 'fusedBusbar', field: 'slot2BreakingCapacityA', invalidValue: 0 },
      { type: 'fusedBusbar', field: 'slot3BreakingCapacityA', invalidValue: 0 },
      { type: 'fusedBusbar', field: 'slot4BreakingCapacityA', invalidValue: 0 },
      { type: 'battery', field: 'internalResistance', invalidValue: -1 },
      { type: 'battery', field: 'hasInternalBms', invalidValue: 'yes' },
      { type: 'battery', field: 'hasExternalBms', invalidValue: 'yes' },
      { type: 'battery', field: 'peukertExponent', invalidValue: 5 },
      { type: 'solar', field: 'tempCoefficient', invalidValue: 0.5 },
      { type: 'inverter', field: 'chargerEfficiency', invalidValue: 150 },
      { type: 'inverter', field: 'acInputLimitAmps', invalidValue: -10 },
      { type: 'shorePower', field: 'prospectiveIkA', invalidValue: 500_000 },
    ];

    for (const tc of invalidCases) {
      const res = validateCustomPresetData(tc.type, { [tc.field]: tc.invalidValue });
      expect(res.ok, `${tc.type}.${tc.field} should fail validation`).toBe(false);
      if (!res.ok) {
        expect(res.errors[0]?.field).toBe(tc.field);
        expect(res.errors[0]?.label).toBe(CUSTOM_PRESET_FIELD_LABELS[tc.field]);
        expect(res.errors[0]?.label).not.toBe('Technischer Wert');
        expect(res.summary).toContain(CUSTOM_PRESET_FIELD_LABELS[tc.field]);
      }
    }
  });
});
