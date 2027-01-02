import { describe, expect, it, beforeEach } from 'vitest';
import {
  BUILTIN_COMPONENT_SPECS,
  HARDWARE_PRESETS,
  PRESET_MANAGED_KEYS_BY_TYPE,
  USER_OWNED_PRESET_SWAP_KEYS,
  buildDetachHardwarePresetPatch,
  buildHardwarePresetPatch,
  compareNodeToPreset,
  componentCount,
  getComponentSpec,
  getHardwarePreset,
  getHardwarePresetById,
  hasComponentSpec,
  isUserOwnedPresetSwapKey,
  listAllHardwarePresetsForType,
  listHardwarePresets,
  listHardwarePresetsForType,
  listPresetManufacturers,
  normalizePresetManufacturer,
  resolveHardwarePreset,
} from './index';
import { createCustomPreset } from '../../lib/domain/customPresets';
import { sanitizeNodeDataBySchema } from '../../lib/nodeSchema';
import {
  HARDWARE_PRESET_MANUFACTURERS,
  HARDWARE_PRESET_MANUFACTURER_ALIASES,
  HARDWARE_PRESET_NODE_TYPES,
  PRESET_MANAGED_KEYS_BY_TYPE as DOMAIN_PRESET_MANAGED_KEYS_BY_TYPE,
} from '../../lib/domain/hardwarePresetMetadata';
import { evaluateNodeRcdBadgeStatus } from '../../lib/acProtection';
import { internalResistanceMilliOhmOf, isFuseTypeRatedForCurrent } from '../../lib/shortCircuit';
import { verificationOptions } from '../../lib/verify/context';
import { buildConductionGraph } from '../../lib/verify/graph';
import { checkBreakingCapacity } from '../../lib/verify/ampacity';
import { checkIslandFaultLoop } from '../../lib/verify/protection';
import { usePlannerStore } from '../../store/usePlannerStore';

describe('Hardware-Preset-Katalog (components/registry/hardwarePresets.ts)', () => {
  it('registriert keine doppelten React-Flow-Knotentypen in der Registry', () => {
    expect(componentCount()).toBe(BUILTIN_COMPONENT_SPECS.length);
  });

  it('hat eindeutige Preset-IDs und verweist ausschließlich auf bekannte Registry-Typen', () => {
    const ids = HARDWARE_PRESETS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(HARDWARE_PRESETS.length).toBeGreaterThanOrEqual(20);

    for (const preset of HARDWARE_PRESETS) {
      expect(
        preset.id.startsWith('custom-'),
        `${preset.id}: eingebautes Preset darf nicht mit custom- beginnen`
      ).toBe(false);
      expect(hasComponentSpec(preset.type), `${preset.id}: unbekannter Typ ${preset.type}`).toBe(true);
      const spec = getComponentSpec(preset.type);
      expect(spec?.mode, `${preset.id}: Mode stimmt nicht mit Spec überein`).toBe(preset.mode);
      expect(spec?.selectable, `${preset.id}: zeigt auf nicht-auswählbaren Typ`).not.toBe(false);
    }
  });

  it('hält Hersteller, Knotentypen und Labels exakt synchron mit lib/domain/hardwarePresetMetadata', () => {
    expect(HARDWARE_PRESETS).toHaveLength(105);

    const gpvPresets = HARDWARE_PRESETS.filter(
      (preset) => preset.type === 'fuse' && preset.data.fuseType === 'gpv'
    );
    expect(gpvPresets.map((preset) => preset.id)).toEqual([
      'littelfuse-spf-15a-gpv',
      'littelfuse-spf-30a-gpv',
    ]);
    for (const preset of gpvPresets) {
      expect(preset.manufacturer).toBe('Littelfuse');
      expect(preset.supportedVoltages).toEqual([12, 24, 48]);
      expect(preset.data.fuseMaxVoltageV).toBe(1_000);
      expect(preset.data.fuseBreakingCapacity).toBe(10_000);
    }

    const liveManufacturers = new Set<string>(HARDWARE_PRESETS.map((preset) => preset.manufacturer));
    const canonicalManufacturers = new Set<string>(HARDWARE_PRESET_MANUFACTURERS);
    expect([...liveManufacturers].sort()).toEqual([...canonicalManufacturers].sort());

    for (const alias of Object.keys(HARDWARE_PRESET_MANUFACTURER_ALIASES)) {
      expect(liveManufacturers.has(alias), `Veralteter Hersteller-Alias darf nicht vorkommen: ${alias}`).toBe(
        false
      );
    }
    expect(liveManufacturers.has('Blue Sea')).toBe(false);
    expect(normalizePresetManufacturer('Blue Sea')).toBe('Blue Sea Systems');
    expect(normalizePresetManufacturer('  blue sea  ')).toBe('Blue Sea Systems');
    expect(normalizePresetManufacturer('Blue Sea Systems')).toBe('Blue Sea Systems');
    const electricManufacturers = listPresetManufacturers('electric');
    expect(electricManufacturers.filter((m) => m.toLowerCase().includes('blue sea'))).toEqual([
      'Blue Sea Systems',
    ]);

    const liveNodeTypes = new Set<string>(HARDWARE_PRESETS.map((preset) => preset.type));
    const canonicalNodeTypes = new Set<string>(HARDWARE_PRESET_NODE_TYPES);
    expect([...liveNodeTypes].sort()).toEqual([...canonicalNodeTypes].sort());

    const labels = HARDWARE_PRESETS.map((preset) => preset.label);
    const seenLabels = new Set<string>();
    const duplicateLabels: string[] = [];
    for (const label of labels) {
      if (seenLabels.has(label)) duplicateLabels.push(label);
      seenLabels.add(label);
    }
    expect(duplicateLabels, `Doppelte Preset-Labels gefunden: ${duplicateLabels.join(', ')}`).toEqual([]);

    // Keine doppelten elektrischen Signaturen (Hersteller, Typ, Spannungen, elektrische Daten).
    // Dokumentierte Ausnahme: SmartShunt 500A (ohne Display) vs. BMV-712 Smart (mit Runddisplay)
    // sind zwei verschiedene Victron-Produkte, deren Shunt-Datenmodell nur `rating: 500` erfasst.
    const ALLOWED_SHARED_ELECTRICAL_PAIRS = new Set([
      'victron-bmv-712-smart-500a <-> victron-smartshunt-500a',
    ]);
    const METADATA_KEYS = new Set(['presetId', 'manufacturer', 'model']);
    const seenElectricalSignatures = new Map<string, string>();
    const duplicateElectricalSignatures: string[] = [];
    for (const preset of HARDWARE_PRESETS) {
      const voltages = [...(preset.supportedVoltages ?? [])].sort((a, b) => a - b);
      const electricalEntries = Object.entries(preset.data)
        .filter(([key]) => !METADATA_KEYS.has(key))
        .sort(([a], [b]) => a.localeCompare(b));
      const signature = JSON.stringify([preset.manufacturer, preset.type, voltages, electricalEntries]);
      const existingId = seenElectricalSignatures.get(signature);
      if (existingId) {
        const pairKey = [existingId, preset.id].sort().join(' <-> ');
        if (!ALLOWED_SHARED_ELECTRICAL_PAIRS.has(pairKey)) {
          duplicateElectricalSignatures.push(pairKey);
        }
      } else {
        seenElectricalSignatures.set(signature, preset.id);
      }
    }
    expect(
      duplicateElectricalSignatures,
      `Doppelte elektrische Preset-Signaturen gefunden: ${duplicateElectricalSignatures.join(', ')}`
    ).toEqual([]);

    // Keine normalisierten Produktfamilien-Kollisionen innerhalb verwandter Typen (z. B. busbar vs. fusedBusbar)
    const RELATED_TYPE_GROUP: Readonly<Record<string, string>> = {
      busbar: 'dc-distribution',
      fusedBusbar: 'dc-distribution',
    };
    const normalizeProductFamily = (model: string): string =>
      model
        .toLowerCase()
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const seenProductFamilies = new Map<string, string>();
    const duplicateProductFamilies: string[] = [];
    for (const preset of HARDWARE_PRESETS) {
      const typeGroup = RELATED_TYPE_GROUP[preset.type] ?? preset.type;
      const voltages = [...(preset.supportedVoltages ?? [])].sort((a, b) => a - b);
      const familyKey = JSON.stringify([
        preset.manufacturer,
        typeGroup,
        normalizeProductFamily(preset.model),
        voltages,
      ]);
      const existingId = seenProductFamilies.get(familyKey);
      if (existingId) {
        duplicateProductFamilies.push(`${existingId} <-> ${preset.id}`);
      } else {
        seenProductFamilies.set(familyKey, preset.id);
      }
    }
    expect(
      duplicateProductFamilies,
      `Doppelte Produktfamilien-Presets gefunden: ${duplicateProductFamilies.join(', ')}`
    ).toEqual([]);
  });

  it('löst die entfernte Duplikat-ID bluesea-m-series-6006-300a rückwärtskompatibel auf blue-sea-m-series-6006 auf', () => {
    expect(HARDWARE_PRESETS.some((preset) => preset.id === 'bluesea-m-series-6006-300a')).toBe(false);

    const canonical = getHardwarePreset('blue-sea-m-series-6006');
    const viaRetiredAlias = getHardwarePreset('bluesea-m-series-6006-300a');
    expect(canonical).toBeDefined();
    expect(canonical?.manufacturer).toBe('Blue Sea Systems');
    expect(viaRetiredAlias).toBe(canonical);

    const legacySavedNode = {
      type: 'mainSwitch',
      data: {
        label: 'Blue Sea m-Series 6006 (300A)',
        presetId: 'bluesea-m-series-6006-300a',
        manufacturer: 'Blue Sea Systems',
        model: 'm-Series Mini On-Off Battery Switch 6006',
        rating: 300,
      },
    };
    const comparison = compareNodeToPreset(legacySavedNode);
    expect(comparison.hasPresetId).toBe(true);
    expect(comparison.preset?.id).toBe('blue-sea-m-series-6006');
    expect(comparison.isModified).toBe(false);
  });

  it('löst die entfernte Duplikat-ID ective-us-12-12a rückwärtskompatibel auf ective-us-12-ats auf', () => {
    expect(HARDWARE_PRESETS.some((preset) => preset.id === 'ective-us-12-12a')).toBe(false);

    const canonical = getHardwarePreset('ective-us-12-ats');
    const viaRetiredAlias = getHardwarePreset('ective-us-12-12a');
    expect(canonical).toBeDefined();
    expect(canonical?.manufacturer).toBe('Ective');
    expect(viaRetiredAlias).toBe(canonical);

    const legacySavedNode = {
      type: 'transferSwitch',
      data: {
        label: 'Ective US 12 (12A ATS)',
        presetId: 'ective-us-12-12a',
        manufacturer: 'Ective',
        model: 'US 12 (230V / 12A ATS)',
        transferSwitchAmps: 12,
        interlocked: true,
      },
    };
    const comparison = compareNodeToPreset(legacySavedNode);
    expect(comparison.hasPresetId).toBe(true);
    expect(comparison.preset?.id).toBe('ective-us-12-ats');
    expect(comparison.isModified).toBe(false);
  });

  it('jedes Preset besteht sanitizeNodeDataBySchema ohne entfernte Felder', () => {
    for (const preset of HARDWARE_PRESETS) {
      const { data, removedFields } = sanitizeNodeDataBySchema(
        preset.type,
        preset.data as Record<string, unknown>
      );
      expect(removedFields, `${preset.id}: entfernte Felder ${removedFields.join(', ')}`).toEqual([]);
      expect(data.presetId).toBe(preset.id);
      expect(data.manufacturer).toBe(preset.manufacturer);
      expect(data.model).toBe(preset.model);
    }
  });

  it('deckt alle geforderten Marken und Hardware-Kategorien mit technischen Eckdaten ab', () => {
    const electricManufacturers = listPresetManufacturers('electric');
    expect(electricManufacturers).toEqual(expect.arrayContaining(['Victron Energy', 'Renogy', 'Ective']));
    const waterManufacturers = listPresetManufacturers('water');
    expect(waterManufacturers).toContain('Seaflo');

    const batteries = HARDWARE_PRESETS.filter((p) => p.type === 'battery');
    expect(batteries.some((b) => b.data.chemistry === 'LiFePO4')).toBe(true);
    expect(batteries.some((b) => b.data.chemistry === 'AGM')).toBe(true);
    for (const battery of batteries) {
      expect(typeof battery.data.capacity).toBe('number');
      expect(typeof battery.data.nominalVoltage).toBe('number');
      if (battery.data.chemistry === 'LiFePO4') {
        expect(typeof battery.data.bmsContinuousDischarge).toBe('number');
        expect(typeof battery.data.bmsPeakDischarge).toBe('number');
        expect(typeof battery.data.bmsContinuousCharge).toBe('number');
      }
    }

    const mppts = HARDWARE_PRESETS.filter((p) => p.type === 'mpptController');
    expect(mppts.length).toBeGreaterThan(0);
    for (const mppt of mppts) {
      expect(typeof mppt.data.amps).toBe('number');
      expect(typeof mppt.data.efficiency).toBe('number');
      expect(typeof mppt.data.maxPvVoltage).toBe('number');
    }

    const dcdc = HARDWARE_PRESETS.filter((p) => p.type === 'dcdcCharger');
    expect(dcdc.length).toBeGreaterThan(0);
    for (const charger of dcdc) {
      expect(typeof charger.data.amps).toBe('number');
      expect(typeof charger.data.efficiency).toBe('number');
    }

    const acChargers = HARDWARE_PRESETS.filter((p) => p.type === 'acBatteryCharger');
    expect(acChargers.length).toBeGreaterThan(0);
    for (const charger of acChargers) {
      expect(typeof charger.data.amps).toBe('number');
      expect(typeof charger.data.efficiency).toBe('number');
    }

    const panels = HARDWARE_PRESETS.filter((p) => p.type === 'solar');
    expect(panels.length).toBeGreaterThan(0);
    for (const panel of panels) {
      expect(typeof panel.data.watts).toBe('number');
      expect(typeof panel.data.vmp).toBe('number');
      expect(panel.data.voltage).toBeUndefined();
      expect(typeof panel.data.amps).toBe('number');
      expect(typeof panel.data.voc).toBe('number');
      expect(typeof panel.data.isc).toBe('number');
      expect(typeof panel.data.tempCoefficient).toBe('number');
      // Kanonische Einheit: Bruch pro Kelvin (z. B. -0.0035), nicht Prozentwert (-0.35).
      expect(Math.abs(panel.data.tempCoefficient as number)).toBeLessThan(0.02);
    }

    const inverters = HARDWARE_PRESETS.filter((p) => p.type === 'inverter');
    expect(inverters.length).toBeGreaterThanOrEqual(12);
    for (const inverter of inverters) {
      expect(typeof inverter.data.continuousPower).toBe('number');
      expect(typeof inverter.data.watts).toBe('number');
      expect(typeof inverter.data.idleWatts).toBe('number');
      expect(typeof inverter.data.surgePower).toBe('number');
      expect(typeof inverter.data.efficiency).toBe('number');
      expect(inverter.data.efficiency as number).toBeGreaterThan(0);
      expect(inverter.data.efficiency as number).toBeLessThanOrEqual(100);
    }

    const mp1600 = HARDWARE_PRESETS.find((p) => p.id === 'victron-multiplus-12-1600-70');
    expect(mp1600?.data).toMatchObject({
      chargerAmps: 70,
      hasTransferSwitch: true,
      transferSwitchAmps: 16,
      acInputLimitAmps: 16,
      neutralEarthBond: 'dynamic',
    });
    const mp2000 = HARDWARE_PRESETS.find((p) => p.id === 'victron-multiplus-12-2000-80');
    expect(mp2000?.data).toMatchObject({
      chargerAmps: 80,
      hasTransferSwitch: true,
      transferSwitchAmps: 32,
      acInputLimitAmps: 32,
      neutralEarthBond: 'dynamic',
    });
    const mp3000 = HARDWARE_PRESETS.find((p) => p.id === 'victron-multiplus-12-3000-120-50');
    expect(mp3000?.data).toMatchObject({
      continuousPower: 2400,
      chargerAmps: 120,
      hasTransferSwitch: true,
      transferSwitchAmps: 50,
      neutralEarthBond: 'dynamic',
    });

    // Schutz- und Verteilungs-Presets decken alle sechs erweiterten Typen ab
    for (const protectionType of [
      'fuse',
      'mainSwitch',
      'busbar',
      'shunt',
      'transferSwitch',
      'shorePower',
    ] as const) {
      const matching = HARDWARE_PRESETS.filter((p) => p.type === protectionType);
      expect(matching.length, `Fehlende Presets für ${protectionType}`).toBeGreaterThan(0);
    }

    const pumps = listHardwarePresets('water').filter((p) => p.type === 'pump');
    expect(pumps.length).toBeGreaterThan(0);

    const electricPresets = listHardwarePresets('electric');
    expect(electricPresets.length).toBeGreaterThanOrEqual(45);
    for (const preset of electricPresets) {
      expect(Array.isArray(preset.supportedVoltages), `${preset.id}: supportedVoltages fehlt`).toBe(true);
      expect(preset.supportedVoltages?.length, `${preset.id}: supportedVoltages leer`).toBeGreaterThan(0);
    }

    expect(HARDWARE_PRESETS.some((p) => p.id === 'victron-lynx-distributor-1000')).toBe(false);
    const lynxLegacy = getHardwarePreset('victron-lynx-distributor-1000');
    expect(lynxLegacy?.type).toBe('busbar');
    expect(lynxLegacy?.data).toMatchObject({
      role: 'dual',
      rating: 1000,
      fused: true,
      fuseSlots: 4,
      fuseType: 'mega',
    });
    expect(lynxLegacy?.supportedVoltages).toEqual([12, 24]);
    const legacyLynxComparison = compareNodeToPreset({
      type: 'busbar',
      data: {
        label: 'Victron Lynx Distributor (1000A)',
        ...lynxLegacy!.data,
      },
    });
    expect(legacyLynxComparison.hasPresetId).toBe(true);
    expect(legacyLynxComparison.preset?.id).toBe('victron-lynx-distributor-1000');
    expect(legacyLynxComparison.isModified).toBe(false);

    expect(HARDWARE_PRESETS.some((p) => p.id === 'blue-sea-st-blade-12')).toBe(false);
    const stBlade12Legacy = getHardwarePreset('blue-sea-st-blade-12');
    expect(stBlade12Legacy?.type).toBe('fuse');
    expect(stBlade12Legacy?.data).toMatchObject({
      rating: 100,
      fuseType: 'ato',
    });
    expect(stBlade12Legacy?.supportedVoltages).toEqual([12, 24]);
    const legacyStBlade12Comparison = compareNodeToPreset({
      type: 'fuse',
      data: {
        label: 'Blue Sea ST Blade 12-fach Sicherungskasten',
        ...stBlade12Legacy!.data,
      },
    });
    expect(legacyStBlade12Comparison.hasPresetId).toBe(true);
    expect(legacyStBlade12Comparison.isTypeMismatch).toBe(false);
    expect(legacyStBlade12Comparison.preset?.id).toBe('blue-sea-st-blade-12');
    expect(legacyStBlade12Comparison.isModified).toBe(false);

    const stBlade12Dual = HARDWARE_PRESETS.find((p) => p.id === 'bluesea-st-blade-12-dual');
    expect(stBlade12Dual?.type).toBe('busbar');
    expect(stBlade12Dual?.manufacturer).toBe('Blue Sea Systems');
    expect(stBlade12Dual?.model).toBe('ST Blade Fuse Block 5026 (12-fach)');
    expect(stBlade12Dual?.supportedVoltages).toEqual([12, 24]);
    expect(stBlade12Dual?.data).toMatchObject({
      role: 'dual',
      rating: 100,
      fused: true,
      fuseSlots: 12,
      branchFuseRating: 15,
      fuseType: 'ato',
    });

    const lynxM10 = HARDWARE_PRESETS.find((p) => p.id === 'victron-lynx-distributor-m10');
    expect(lynxM10?.supportedVoltages).toEqual([12, 24]);

    const lynxM1048v = HARDWARE_PRESETS.find((p) => p.id === 'victron-lynx-distributor-m10-48v');
    expect(lynxM1048v?.supportedVoltages).toEqual([48]);
    expect(lynxM1048v?.data).toMatchObject({
      slot1FuseType: 'mega',
      slot1MaxVoltageV: 58,
      slot1BreakingCapacityA: 2_000,
    });

    const smartShunt = HARDWARE_PRESETS.find((p) => p.id === 'victron-smartshunt-500a');
    expect(smartShunt?.data).toMatchObject({ rating: 500 });
    expect(smartShunt?.supportedVoltages).toEqual([12, 24, 48]);

    const brands = new Set<string>(electricPresets.map((p) => p.manufacturer));
    for (const requiredBrand of [
      'Victron Energy',
      'Votronic',
      'Büttner',
      'Liontron',
      'Supervolt',
      'Blue Sea Systems',
    ]) {
      expect(brands.has(requiredBrand), `Hersteller fehlt: ${requiredBrand}`).toBe(true);
    }

    // Multi-Volt-Abdeckung: Multi-Volt-MPPTs & Solarmodule unterstützen mehrere Spannungen;
    // native 24-V- und 48-V-Modelle existieren für Batterien, Wechselrichter, DC-DC und AC-Lader.
    expect(mppts.filter((p) => (p.supportedVoltages?.length ?? 0) >= 2).length).toBeGreaterThanOrEqual(6);
    expect(mppts.some((p) => p.supportedVoltages?.includes(24) && p.supportedVoltages?.includes(48))).toBe(
      true
    );
    expect(panels.every((p) => p.supportedVoltages?.includes(24) && p.supportedVoltages?.includes(48))).toBe(
      true
    );
    for (const nativeType of ['battery', 'inverter', 'dcdcCharger', 'acBatteryCharger'] as const) {
      const ofType = electricPresets.filter((p) => p.type === nativeType);
      expect(
        ofType.some((p) => p.supportedVoltages?.includes(24)),
        `${nativeType}: kein 24-V-Modell vorhanden`
      ).toBe(true);
      expect(
        ofType.some((p) => p.supportedVoltages?.includes(48)),
        `${nativeType}: kein 48-V-Modell vorhanden`
      ).toBe(true);
    }
  });

  it('nutzt verifizierte Datenblattwerte in NET-002 (MultiPlus) und Kurzschluss-Ri (Ective AGM)', () => {
    const multiplus = getHardwarePreset('victron-multiplus-12-1600-70')!;
    const nodes = [
      { id: 'bat-1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie', capacity: 200 } },
      {
        id: 'inv-1',
        type: 'inverter',
        position: { x: 200, y: 0 },
        data: { label: multiplus.label, ...multiplus.data },
      },
      { id: 'c1', type: 'consumer230v', position: { x: 400, y: 0 }, data: { label: 'Last 1', watts: 600 } },
      { id: 'c2', type: 'consumer230v', position: { x: 400, y: 100 }, data: { label: 'Last 2', watts: 400 } },
    ];
    const edges = [
      { id: 'e-dc', source: 'bat-1', target: 'inv-1', sourceHandle: 'plus', targetHandle: 'plus', data: {} },
      {
        id: 'e-ac1',
        source: 'inv-1',
        target: 'c1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V' as const },
      },
      {
        id: 'e-ac2',
        source: 'inv-1',
        target: 'c2',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'AC_230V' as const },
      },
    ];
    const graph = buildConductionGraph(nodes, edges);
    const result = checkIslandFaultLoop({
      nodes,
      edges,
      graph,
      options: verificationOptions(),
    });
    expect(result.ruleId).toBe('NET-002-island-fault-loop');
    expect(result.events.some((event) => event.kind === 'UNVERIFIABLE')).toBe(false);

    // Batterie mit verifiziertem Datenblatt-Ri nutzt diesen direkt statt der Faustformel
    const agmPreset = getHardwarePreset('ective-edc-120-agm')!;
    expect(agmPreset.data.internalResistance).toBe(4.5);
    const agmNode = {
      id: 'bat-agm',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { label: agmPreset.label, ...agmPreset.data },
    };
    expect(internalResistanceMilliOhmOf(agmNode)).toBe(4.5);

    // Regel M: Modelle ohne belegten Datenblattwert lassen das Feld bewusst leer
    const phoenix = getHardwarePreset('victron-phoenix-12-500')!;
    expect(phoenix.data.neutralEarthBond).toBeUndefined();
    const victronSmart = getHardwarePreset('victron-lifepo4-12-100-smart')!;
    expect(victronSmart.data.internalResistance).toBeUndefined();
    expect(victronSmart.data.peukertExponent).toBe(1.05);
  });
});

describe('Preset-Platzierung über Store (onCustomDrop & addNode)', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
    });
  });

  it('onCustomDrop übernimmt alle Preset-Daten und bleibt danach editierbar', () => {
    const mppt = HARDWARE_PRESETS.find((p) => p.id === 'victron-smartsolar-mppt-100-30')!;
    const dropEvent = new CustomEvent('custom-node-drop', {
      detail: {
        clientX: 250,
        clientY: 180,
        type: mppt.type,
        label: mppt.label,
        data: mppt.data,
      },
    });

    usePlannerStore.getState().onCustomDrop(dropEvent, (p) => p);

    const nodes = usePlannerStore.getState().nodes;
    expect(nodes).toHaveLength(1);
    const placed = nodes[0]!;
    expect(placed.type).toBe('mpptController');
    expect(placed.data.label).toBe('Victron SmartSolar MPPT 100/30');
    expect(placed.data.presetId).toBe('victron-smartsolar-mppt-100-30');
    expect(placed.data.manufacturer).toBe('Victron Energy');
    expect(placed.data.model).toBe('SmartSolar MPPT 100/30');
    expect(placed.data.amps).toBe(30);
    expect(placed.data.maxPvVoltage).toBe(100);
    expect(placed.data.maxPvIsc).toBe(35);
    expect(placed.data.startupVoltageOffset).toBe(5);
    expect(placed.data.efficiency).toBe(98);

    // Nachbearbeitung im Inspector darf nicht auf Preset-Defaults zurückspringen,
    // wird aber von compareNodeToPreset dynamisch als Drift erkannt.
    expect(compareNodeToPreset(placed).isModified).toBe(false);

    // Kosmetische Felder & Layout-Anker erzeugen keinen Drift
    usePlannerStore.getState().updateNodeData(placed.id, {
      label: 'Dach-MPPT',
      designator: 'U1',
      starterAutoLayoutX: 120,
      starterAutoLayoutY: 80,
    });
    expect(compareNodeToPreset(usePlannerStore.getState().nodes[0]).isModified).toBe(false);

    // Elektrische Änderung markiert Drift dynamisch, ohne presetId destruktiv zu löschen
    usePlannerStore.getState().updateNodeData(placed.id, { amps: 35, maxPvVoltage: 150 });
    const updated = usePlannerStore.getState().nodes[0]!;
    expect(updated.data.amps).toBe(35);
    expect(updated.data.maxPvVoltage).toBe(150);
    expect(updated.data.presetId).toBe('victron-smartsolar-mppt-100-30');

    const drift = compareNodeToPreset(updated);
    expect(drift.isModified).toBe(true);
    expect(drift.preset?.id).toBe('victron-smartsolar-mppt-100-30');
    expect(drift.changedFields.map((d) => d.field).sort()).toEqual(['amps', 'maxPvVoltage']);
  });

  it('compareNodeToPreset meldet bei frisch platzierten Presets keinen Drift und erkennt Drift in gespeicherten Altdaten', () => {
    for (const preset of HARDWARE_PRESETS) {
      usePlannerStore.setState({
        viewMode: preset.mode,
        nodes: [],
        edges: [],
        waterNodes: [],
        waterEdges: [],
      });
      usePlannerStore
        .getState()
        .addNode(
          preset.type,
          preset.label,
          { x: 100, y: 100 },
          typeof preset.data.watts === 'number' ? preset.data.watts : undefined,
          preset.data
        );
      const placedList =
        preset.mode === 'water' ? usePlannerStore.getState().waterNodes : usePlannerStore.getState().nodes;
      const comparison = compareNodeToPreset(placedList[0]);
      expect(
        comparison.isModified,
        `${preset.id}: frisch platziertes Preset darf keinen Drift melden (${comparison.changedFields.map((f) => f.field).join(', ')})`
      ).toBe(false);
    }

    // Gespeicherter Altplan ohne Persistenz-Migration: bereits editierte Batterie sofort erkannt
    const savedEditedBattery = {
      type: 'battery',
      data: {
        label: 'Aufbaubatterie',
        presetId: 'victron-lifepo4-12-100-smart',
        manufacturer: 'Victron Energy',
        model: 'LiFePO4 Battery 12,8V/100Ah Smart',
        capacity: 150,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bankId: 'house-bank',
        bankTopology: 'parallel',
      },
    };
    const savedDrift = compareNodeToPreset(savedEditedBattery);
    expect(savedDrift.isModified).toBe(true);
    expect(savedDrift.changedFields).toEqual([{ field: 'capacity', presetValue: 100, actualValue: 150 }]);
  });

  it('addNode übernimmt alle Solar- und Wechselrichter-Datenblattwerte ohne Default-Überschreibung', () => {
    const panel = HARDWARE_PRESETS.find((p) => p.id === 'victron-bluesolar-175w-mono')!;
    const inverter = HARDWARE_PRESETS.find((p) => p.id === 'victron-multiplus-12-1600-70')!;

    usePlannerStore
      .getState()
      .addNode(panel.type, panel.label, { x: 100, y: 100 }, panel.data.watts as number, panel.data);
    usePlannerStore
      .getState()
      .addNode(
        inverter.type,
        inverter.label,
        { x: 500, y: 100 },
        inverter.data.watts as number,
        inverter.data
      );

    const [placedPanel, placedInverter] = usePlannerStore.getState().nodes;
    expect(placedPanel?.data.watts).toBe(175);
    expect(placedPanel?.data.vmp).toBe(19.4);
    expect(placedPanel?.data.voltage).toBeUndefined();
    expect(placedPanel?.data.amps).toBe(9.03);
    expect(placedPanel?.data.voc).toBe(23.7);
    expect(placedPanel?.data.isc).toBe(9.89);
    expect(placedPanel?.data.tempCoefficient).toBe(-0.0035);

    expect(placedInverter?.data.continuousPower).toBe(1300);
    expect(placedInverter?.data.watts).toBe(1300);
    expect(placedInverter?.data.surgePower).toBe(2800);
    expect(placedInverter?.data.idleWatts).toBe(10);
  });

  it('jedes für 48 V freigegebene Sicherungs-/Verteiler-Preset besteht AMP-004-breaking-capacity im 48-V-Plan', () => {
    const presets48V = HARDWARE_PRESETS.filter(
      (p) =>
        p.supportedVoltages?.includes(48) &&
        (p.type === 'fuse' || p.type === 'fusedBusbar' || (p.type === 'busbar' && p.data.fused === true))
    );
    expect(presets48V.length).toBeGreaterThanOrEqual(4);

    for (const preset of presets48V) {
      const batNode = {
        id: 'bat-48',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: '48V Batterie',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 51.2,
          // 30 mΩ → Ik = 1707 A (< 2000 A AIC für 58-V-MRBF und 58-V-MEGA)
          internalResistance: 30,
        },
      };
      const targetNode = {
        id: 'preset-node',
        type: preset.type,
        position: { x: 300, y: 0 },
        data: { label: preset.label, ...preset.data },
      };
      const loadNode = {
        id: 'load-48',
        type: 'consumer',
        position: { x: 600, y: 0 },
        data: { label: '48V Last', watts: 1000, hours: 1 },
      };
      const edges =
        preset.type === 'fusedBusbar'
          ? [
              {
                id: 'e-in',
                source: 'bat-48',
                target: 'preset-node',
                sourceHandle: 'plus',
                targetHandle: 'plus',
                data: { length: 0.5, crossSection: 25, fuseSize: 100, fuseType: 'classT', fuseOffset: 0.1 },
              },
              {
                id: 'e-out',
                source: 'preset-node',
                target: 'load-48',
                sourceHandle: 'slot-1-plus',
                targetHandle: 'plus',
                data: { length: 1.0, crossSection: 25 },
              },
            ]
          : [
              {
                id: 'e-in',
                source: 'bat-48',
                target: 'preset-node',
                sourceHandle: 'plus',
                targetHandle: 'plus',
                data: { length: 0.5, crossSection: 25, fuseSize: 100, fuseType: 'classT', fuseOffset: 0.1 },
              },
              {
                id: 'e-out',
                source: 'preset-node',
                target: 'load-48',
                sourceHandle: 'plus',
                targetHandle: 'plus',
                data: { length: 1.0, crossSection: 25 },
              },
            ];
      const nodes = [batNode, targetNode, loadNode];
      const graph = buildConductionGraph(nodes, edges);
      const result = checkBreakingCapacity({
        nodes,
        edges,
        graph,
        options: verificationOptions({ profile: 'CAMP_MODEL', context: 'VEHICLE' }),
      });
      const violations = result.events.filter((e) => e.kind === 'VIOLATION' || e.kind === 'UNVERIFIABLE');
      expect(
        violations,
        `${preset.id}: unerwartete AMP-004-Befunde im 48-V-Plan: ${violations.map((v) => v.message).join('; ')}`
      ).toEqual([]);
    }
  });
});

describe('Inline-Hardware-Preset-Helfer (listHardwarePresetsForType, getHardwarePresetById, buildHardwarePresetPatch)', () => {
  it('listHardwarePresetsForType liefert Presets für alle unterstützten Typen und [] für nicht unterstützte', () => {
    for (const type of [
      'battery',
      'mpptController',
      'dcdcCharger',
      'acBatteryCharger',
      'solar',
      'inverter',
      'pump',
    ] as const) {
      const presets = listHardwarePresetsForType(type);
      expect(presets.length, `Fehlende Presets für ${type}`).toBeGreaterThan(0);
      expect(presets.every((preset) => preset.type === type)).toBe(true);
    }

    expect(listHardwarePresetsForType('consumer')).toEqual([]);
    expect(listHardwarePresetsForType('ground')).toEqual([]);
    expect(listHardwarePresetsForType(undefined)).toEqual([]);
    expect(listHardwarePresetsForType(null)).toEqual([]);
  });

  it('getHardwarePresetById löst bekannte IDs auf und gibt undefined für unbekannte zurück', () => {
    const preset = getHardwarePresetById('victron-lifepo4-12-200-smart');
    expect(preset?.id).toBe('victron-lifepo4-12-200-smart');
    expect(preset?.manufacturer).toBe('Victron Energy');
    expect(getHardwarePresetById('does-not-exist')).toBeUndefined();
    expect(getHardwarePresetById(undefined)).toBeUndefined();
  });

  it('PRESET_MANAGED_KEYS_BY_TYPE deckt sämtliche Datenblatt-Schlüssel aller HARDWARE_PRESETS ab', () => {
    const metadataKeys = new Set(['presetId', 'manufacturer', 'model']);
    for (const preset of HARDWARE_PRESETS) {
      const managed = new Set(PRESET_MANAGED_KEYS_BY_TYPE[preset.type]);
      for (const key of Object.keys(preset.data)) {
        if (metadataKeys.has(key) || isUserOwnedPresetSwapKey(preset.type, key)) continue;
        expect(
          managed.has(key),
          `${preset.id} (${preset.type}): Schlüssel "${key}" fehlt in PRESET_MANAGED_KEYS_BY_TYPE`
        ).toBe(true);
      }
    }
    expect(PRESET_MANAGED_KEYS_BY_TYPE.solar).toContain('voltage');
    expect(PRESET_MANAGED_KEYS_BY_TYPE.powerstation).toContain('watts');
    expect(USER_OWNED_PRESET_SWAP_KEYS.has('role')).toBe(false);
    expect(isUserOwnedPresetSwapKey('battery', 'role')).toBe(true);
    expect(isUserOwnedPresetSwapKey('busbar', 'role')).toBe(false);
  });

  it('löscht Legacy-Alias voltage beim Solar-Preset-Wechsel', () => {
    const solarPreset = getHardwarePresetById('victron-bluesolar-115w-mono')!;
    const legacySolarData: Record<string, unknown> = {
      label: 'Solarpanel',
      watts: 200,
      voltage: 22,
      designator: 'PV-1',
    };

    const patch = buildHardwarePresetPatch(solarPreset, legacySolarData);

    expect('voltage' in patch).toBe(true);
    expect(patch.voltage).toBeUndefined();
    expect(patch.vmp).toBe(solarPreset.data.vmp);
    expect(patch.watts).toBe(solarPreset.data.watts);
    expect(patch.presetId).toBe(solarPreset.id);
  });

  it('löscht Legacy-Alias watts beim Powerstation-Preset-Wechsel', () => {
    const powerstationPreset = getHardwarePresetById('ecoflow-delta-2-max')!;
    const legacyPowerstationData: Record<string, unknown> = {
      label: 'Powerstation',
      capacityWh: 1000,
      watts: 1200,
      designator: 'PS-1',
    };

    const patch = buildHardwarePresetPatch(powerstationPreset, legacyPowerstationData);

    expect('watts' in patch).toBe(true);
    expect(patch.watts).toBeUndefined();
    expect(patch.continuousPower).toBe(powerstationPreset.data.continuousPower);
    expect(patch.capacityWh).toBe(powerstationPreset.data.capacityWh);
    expect(patch.presetId).toBe(powerstationPreset.id);
  });

  it('löscht veraltete BMS-Felder beim Wechsel von LiFePO4 auf AGM und bewahrt Nutzerfelder', () => {
    const lifepo4 = getHardwarePresetById('victron-lifepo4-12-200-smart')!;
    const agm = getHardwarePresetById('victron-agm-12-110')!;

    const currentNodeData: Record<string, unknown> = {
      ...lifepo4.data,
      label: lifepo4.label,
      designator: 'G1',
      starterAutoLayoutX: 120,
      starterAutoLayoutY: 240,
      role: 'starter',
      bankId: 'bank-main',
      bankTopology: 'parallel',
      bankSeries: 1,
      bankParallel: 2,
      hours: 8,
      acSourceId: 'shore-1',
      concurrentDevices: ['c-1'],
    };

    const patch = buildHardwarePresetPatch(agm, currentNodeData);

    // Neue AGM-Daten und Metadaten gesetzt
    expect(patch.presetId).toBe('victron-agm-12-110');
    expect(patch.manufacturer).toBe('Victron Energy');
    expect(patch.model).toBe('AGM Deep Cycle 12V/110Ah');
    expect(patch.capacity).toBe(110);
    expect(patch.chemistry).toBe('AGM');
    expect(patch.nominalVoltage).toBe(12);
    expect(patch.hasInternalBms).toBe(false);
    expect(patch.hasExternalBms).toBe(false);

    // Veraltete LiFePO4-BMS-Felder explizit als undefined zum Löschen markiert
    expect(patch.bmsContinuousDischarge).toBeUndefined();
    expect('bmsContinuousDischarge' in patch).toBe(true);
    expect(patch.bmsPeakDischarge).toBeUndefined();
    expect('bmsPeakDischarge' in patch).toBe(true);
    expect(patch.bmsContinuousCharge).toBeUndefined();
    expect('bmsContinuousCharge' in patch).toBe(true);
    expect(patch.internalResistance).toBeUndefined();
    expect('internalResistance' in patch).toBe(true);

    // Nutzerfelder bleiben unberührt (nicht im Patch enthalten)
    for (const preservedKey of [
      'designator',
      'starterAutoLayoutX',
      'starterAutoLayoutY',
      'role',
      'bankId',
      'bankTopology',
      'bankSeries',
      'bankParallel',
      'hours',
      'acSourceId',
      'concurrentDevices',
    ]) {
      expect(preservedKey in patch, `Nutzerfeld ${preservedKey} darf nicht überschrieben werden`).toBe(false);
    }

    // Label entsprach dem vorherigen Preset → wird auf das neue Preset aktualisiert
    expect(patch.label).toBe(agm.label);

    // Starter-Batterie mit übernommenem AGM-Preset gilt nicht als Drift
    const swappedNode = {
      type: 'battery',
      data: {
        ...currentNodeData,
        ...patch,
      },
    };
    expect(compareNodeToPreset(swappedNode).isModified).toBe(false);
  });

  it('löscht veraltete Kombi-Felder beim Wechsel von MultiPlus auf reinen Wechselrichter', () => {
    const multiplus = getHardwarePresetById('victron-multiplus-12-1600-70')!;
    const phoenix = getHardwarePresetById('victron-phoenix-12-500')!;

    const patch = buildHardwarePresetPatch(phoenix, {
      ...multiplus.data,
      label: multiplus.label,
    });

    expect(patch.continuousPower).toBe(400);
    expect(patch.chargerAmps).toBeUndefined();
    expect('chargerAmps' in patch).toBe(true);
    expect(patch.hasTransferSwitch).toBeUndefined();
    expect('hasTransferSwitch' in patch).toBe(true);
    expect(patch.transferSwitchAmps).toBeUndefined();
    expect('transferSwitchAmps' in patch).toBe(true);
    expect(patch.acInputLimitAmps).toBeUndefined();
    expect('acInputLimitAmps' in patch).toBe(true);
    expect(patch.neutralEarthBond).toBeUndefined();
    expect('neutralEarthBond' in patch).toBe(true);
  });

  it('aktualisiert label nur bei leerem, Standard- oder vorherigem Preset-Label und bewahrt eigene Namen', () => {
    const agm = getHardwarePresetById('victron-agm-12-110')!;
    const lifepo4 = getHardwarePresetById('victron-lifepo4-12-200-smart')!;
    const defaultBatteryLabel = getComponentSpec('battery')?.label ?? 'Batterie';

    // 1. Leeres Label → aktualisieren
    expect(buildHardwarePresetPatch(lifepo4, { label: '' }).label).toBe(lifepo4.label);
    // 2. Standard-Label des Bauteiltyps → aktualisieren
    expect(buildHardwarePresetPatch(lifepo4, { label: defaultBatteryLabel }).label).toBe(lifepo4.label);
    // 3. Vorheriges Preset-Label → aktualisieren
    expect(buildHardwarePresetPatch(lifepo4, { label: agm.label, presetId: agm.id }).label).toBe(
      lifepo4.label
    );
    // 4. Benutzerdefiniertes Label → unverändert bewahren
    const customPatch = buildHardwarePresetPatch(lifepo4, {
      label: 'Unterm Beifahrersitz',
      presetId: agm.id,
    });
    expect('label' in customPatch).toBe(false);
  });

  it('löscht 48V-Slot-Datenblattwerte beim Wechsel vom 48V- auf den 12/24V-Lynx-Distributor', () => {
    const lynx48v = getHardwarePresetById('victron-lynx-distributor-m10-48v')!;
    const lynx12v = getHardwarePresetById('victron-lynx-distributor-m10')!;

    const patch = buildHardwarePresetPatch(lynx12v, {
      ...lynx48v.data,
      label: lynx48v.label,
    });

    for (const slot of [1, 2, 3, 4] as const) {
      expect(patch[`slot${slot}MaxVoltageV`]).toBeUndefined();
      expect(`slot${slot}MaxVoltageV` in patch).toBe(true);
      expect(patch[`slot${slot}BreakingCapacityA`]).toBeUndefined();
      expect(`slot${slot}BreakingCapacityA` in patch).toBe(true);
    }
  });

  it('setzt nominalVoltage auf allen Wechselrichter-Presets passend zu supportedVoltages und bewahrt shoreHours ohne Drift', () => {
    const inverterPresets = listHardwarePresetsForType('inverter');
    expect(inverterPresets.length).toBeGreaterThan(0);

    for (const preset of inverterPresets) {
      const expectedVoltage = preset.supportedVoltages?.[0];
      expect(expectedVoltage, `${preset.id} muss supportedVoltages definieren`).toBeDefined();
      expect(preset.data.nominalVoltage, `${preset.id} muss nominalVoltage setzen`).toBe(expectedVoltage);
    }

    const multiplus12 = getHardwarePresetById('victron-multiplus-12-3000-120-50')!;
    const multiplus24 = getHardwarePresetById('victron-multiplus-24-3000-70-50')!;
    const multiplus48 = getHardwarePresetById('victron-multiplus-ii-48-3000-35-32')!;

    const currentInverterData: Record<string, unknown> = {
      ...multiplus12.data,
      label: multiplus12.label,
      shoreHours: 3.5,
    };

    const patch24 = buildHardwarePresetPatch(multiplus24, currentInverterData);
    expect(patch24.nominalVoltage).toBe(24);
    expect('shoreHours' in patch24).toBe(false);

    const swapped24 = {
      type: 'inverter',
      data: {
        ...currentInverterData,
        ...patch24,
      },
    };
    expect(swapped24.data.shoreHours).toBe(3.5);
    expect(compareNodeToPreset(swapped24).isModified).toBe(false);

    const patch48 = buildHardwarePresetPatch(multiplus48, swapped24.data);
    expect(patch48.nominalVoltage).toBe(48);
    expect('shoreHours' in patch48).toBe(false);
  });

  it('bewahrt shoreHours beim Elektroblock-Preset-Wechsel und meldet keinen falschen Drift', () => {
    const eblPresets = listHardwarePresetsForType('electroblock');
    expect(eblPresets.length).toBeGreaterThanOrEqual(2);
    const [firstEbl, secondEbl] = eblPresets;
    const currentData: Record<string, unknown> = {
      ...firstEbl!.data,
      label: firstEbl!.label,
      shoreHours: 4.5,
    };

    const patch = buildHardwarePresetPatch(secondEbl!, currentData);
    expect('shoreHours' in patch).toBe(false);

    const swappedNode = {
      type: 'electroblock',
      data: {
        ...currentData,
        ...patch,
      },
    };
    expect(swappedNode.data.shoreHours).toBe(4.5);
    expect(compareNodeToPreset(swappedNode).isModified).toBe(false);
  });

  it('buildDetachHardwarePresetPatch löscht nur Preset-Metadaten', () => {
    expect(buildDetachHardwarePresetPatch()).toEqual({
      presetId: undefined,
      manufacturer: undefined,
      model: undefined,
    });
  });

  it('löst custom-* Presets in listAllHardwarePresetsForType, compareNodeToPreset und buildHardwarePresetPatch auf', () => {
    const { list: customPresets, created: customMppt } = createCustomPreset([], {
      type: 'mpptController',
      label: 'Mein 24V MPPT 40A',
      manufacturer: 'Eigenes Modell',
      model: 'MPPT 150/40',
      supportedVoltages: [12, 24, 48],
      data: { amps: 40, maxPvVoltage: 150, efficiency: 98 },
    });

    const combined = listAllHardwarePresetsForType('mpptController', customPresets);
    expect(combined[0]?.id).toBe(customMppt.id);
    expect(combined[0]?.isCustom).toBe(true);
    expect(combined.some((p) => p.id === 'victron-smartsolar-mppt-100-30' && !p.isCustom)).toBe(true);

    // Unveränderter Knoten gegen Custom-Preset → kein Drift
    const cleanNode = {
      type: 'mpptController',
      data: {
        label: customMppt.label,
        ...customMppt.data,
      },
    };
    const cleanComparison = compareNodeToPreset(cleanNode, customPresets);
    expect(cleanComparison.preset?.id).toBe(customMppt.id);
    expect(cleanComparison.preset?.isCustom).toBe(true);
    expect(cleanComparison.isModified).toBe(false);

    // Ohne customPresets bleibt Abwärtskompatibilität erhalten
    expect(compareNodeToPreset(cleanNode).preset).toBeNull();

    // Elektrische Änderung am Custom-Preset → Drift erkannt & Reset stellt Custom-Werte wieder her
    const driftedNode = {
      type: 'mpptController',
      data: {
        ...cleanNode.data,
        amps: 55,
      },
    };
    const driftedComparison = compareNodeToPreset(driftedNode, customPresets);
    expect(driftedComparison.isModified).toBe(true);
    expect(driftedComparison.changedFields).toEqual([{ field: 'amps', presetValue: 40, actualValue: 55 }]);

    const resetPatch = buildHardwarePresetPatch(
      driftedComparison.preset!,
      driftedNode.data,
      undefined,
      customPresets
    );
    expect(resetPatch.amps).toBe(40);
    expect(resetPatch.presetId).toBe(customMppt.id);

    // Wechsel von Custom-Preset auf Standardmodell aktualisiert Label, wenn es dem Custom-Label entsprach
    const victronMppt = getHardwarePresetById('victron-smartsolar-mppt-100-30')!;
    const swapPatch = buildHardwarePresetPatch(victronMppt, cleanNode.data, undefined, customPresets);
    expect(swapPatch.label).toBe(victronMppt.label);
  });

  it('aktualisiert und löscht fuseMaxVoltageV beim Wechsel eines Sicherungs-Presets', () => {
    const { list: customFuses, created: custom58vFuse } = createCustomPreset([], {
      type: 'fuse',
      label: '58V MRBF 200A',
      manufacturer: 'Blue Sea Systems',
      model: 'MRBF 200A 58V',
      supportedVoltages: [12, 24, 48],
      data: { rating: 200, fuseType: 'mrbf', fuseMaxVoltageV: 58, fuseBreakingCapacity: 2_000 },
    });
    const mega32v = getHardwarePresetById('victron-mega-fuse-200a-32v')!;
    const customResolved = listAllHardwarePresetsForType('fuse', customFuses)[0]!;

    // Wechsel auf 58V-Sicherung setzt fuseMaxVoltageV
    const to58v = buildHardwarePresetPatch(customResolved, {
      ...mega32v.data,
      label: mega32v.label,
    });
    expect(to58v.fuseMaxVoltageV).toBe(58);

    // Rückwechsel auf Preset ohne fuseMaxVoltageV löscht veraltetes fuseMaxVoltageV explizit
    const backTo32v = buildHardwarePresetPatch(
      mega32v,
      {
        ...custom58vFuse.data,
        label: custom58vFuse.label,
      },
      undefined,
      customFuses
    );
    expect('fuseMaxVoltageV' in backTo32v).toBe(true);
    expect(backTo32v.fuseMaxVoltageV).toBeUndefined();
  });

  it('bewahrt EBL-Retrofit-Flags und fusedBusbar-Slot-Labels beim Modellwechsel ohne Fehl-Drift', () => {
    const ebl99 = getHardwarePresetById('schaudt-ebl-99')!;
    const ebl119 = getHardwarePresetById('schaudt-ebl-119')!;
    const eblNodeData: Record<string, unknown> = {
      ...ebl99.data,
      label: ebl99.label,
      shuntRouting: 'internal',
      trennrelaisDisabled: true,
      trennrelaisMode: 'disabled',
    };

    const eblPatch = buildHardwarePresetPatch(ebl119, eblNodeData);
    expect('shuntRouting' in eblPatch).toBe(false);
    expect('trennrelaisDisabled' in eblPatch).toBe(false);
    expect('trennrelaisMode' in eblPatch).toBe(false);

    const swappedEbl = { type: 'electroblock', data: { ...eblNodeData, ...eblPatch } };
    expect(swappedEbl.data.shuntRouting).toBe('internal');
    expect(swappedEbl.data.trennrelaisDisabled).toBe(true);
    expect(swappedEbl.data.trennrelaisMode).toBe('disabled');
    expect(compareNodeToPreset(swappedEbl).isModified).toBe(false);

    const lynx12v = getHardwarePresetById('victron-lynx-distributor-m10')!;
    const lynx48v = getHardwarePresetById('victron-lynx-distributor-m10-48v')!;
    const busbarNodeData: Record<string, unknown> = {
      ...lynx12v.data,
      label: lynx12v.label,
      slot1Label: 'MultiPlus 3000',
      slot2Label: 'Orion XS',
      slot3Label: 'MPPT Dach',
      slot4Label: 'Kühlschrank & Licht',
    };

    const busbarPatch = buildHardwarePresetPatch(lynx48v, busbarNodeData);
    for (const slotKey of ['slot1Label', 'slot2Label', 'slot3Label', 'slot4Label'] as const) {
      expect(slotKey in busbarPatch, `${slotKey} darf beim Wechsel nicht überschrieben werden`).toBe(false);
    }

    const swappedBusbar = { type: 'fusedBusbar', data: { ...busbarNodeData, ...busbarPatch } };
    expect(swappedBusbar.data.slot1Label).toBe('MultiPlus 3000');
    expect(swappedBusbar.data.slot4Label).toBe('Kühlschrank & Licht');
    expect(compareNodeToPreset(swappedBusbar).isModified).toBe(false);
  });

  it('aktualisiert busbar role beim Preset-Wechsel, trennt inkompatible Kanten im Store und meldet keinen Drift', () => {
    const dualBusbar = getHardwarePresetById('blue-sea-dualbus-plus-150a')!;
    const negativeBusbar = getHardwarePresetById('bluesea-2301-busbar-150a')!;

    // 1. Wechsel von positiver Standard-Sammelschiene auf zweipoliges Preset bewahrt benutzerdefiniertes Label
    const dualPatch = buildHardwarePresetPatch(dualBusbar, {
      label: 'Hauptverteiler Heck',
      role: 'positive',
      rating: 100,
    });
    expect(dualPatch.role).toBe('dual');
    expect('label' in dualPatch).toBe(false);
    expect(
      compareNodeToPreset({
        type: 'busbar',
        data: { label: 'Hauptverteiler Heck', role: 'positive', rating: 100, ...dualPatch },
      }).isModified
    ).toBe(false);

    // 2. Wechsel von positiver auf negative Sammelschiene im Store aktualisiert role und trennt Plus-Leitung
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Aufbaubatterie', capacity: 100, nominalVoltage: 12.8 },
        },
        {
          id: 'bus-1',
          type: 'busbar',
          position: { x: 240, y: 0 },
          data: { label: 'Sammelschiene', role: 'positive', rating: 100 },
        },
      ],
      edges: [
        {
          id: 'e-plus',
          source: 'bat-1',
          target: 'bus-1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1 },
        },
      ],
    });

    const busNode = usePlannerStore.getState().nodes.find((n) => n.id === 'bus-1')!;
    const negPatch = buildHardwarePresetPatch(negativeBusbar, busNode.data as Record<string, unknown>);
    expect(negPatch.role).toBe('negative');

    usePlannerStore.getState().updateNodeData('bus-1', negPatch);

    const updatedBus = usePlannerStore.getState().nodes.find((n) => n.id === 'bus-1')!;
    expect(updatedBus.data.role).toBe('negative');
    expect(usePlannerStore.getState().edges).toHaveLength(0);
    expect(compareNodeToPreset(updatedBus).isModified).toBe(false);
  });

  it('platziert blue-sea-dualbus-plus-150a mit role dual und zweipoliger Beschreibung', () => {
    const dualBusPlus = getHardwarePresetById('blue-sea-dualbus-plus-150a')!;
    expect(dualBusPlus.data.role).toBe('dual');
    expect(dualBusPlus.description).toMatch(/zweipolig/i);
    expect(dualBusPlus.specsSummary).toContain('Zweipolig (+/-)');

    usePlannerStore.setState({ viewMode: 'electric', nodes: [], edges: [] });
    usePlannerStore
      .getState()
      .addNode(dualBusPlus.type, dualBusPlus.label, { x: 100, y: 100 }, undefined, dualBusPlus.data);

    const placed = usePlannerStore.getState().nodes.find((n) => n.type === 'busbar')!;
    expect(placed).toBeDefined();
    expect(placed.data.role).toBe('dual');
    expect(placed.data.rating).toBe(150);
    expect(compareNodeToPreset(placed).isModified).toBe(false);
  });

  it('bewahrt bestehende Polarität bei polungsneutralen Sammelschienen-Presets (PowerBar 600A) und fällt sonst auf positive zurück', () => {
    const powerBar = getHardwarePresetById('blue-sea-powerbar-600a')!;
    const dualBusPlus = getHardwarePresetById('blue-sea-dualbus-plus-150a')!;

    // 1. Positive Sammelschiene -> PowerBar 600A behält positive, kein Drift
    const posData: Record<string, unknown> = { label: 'Plus-Schiene', role: 'positive', rating: 250 };
    const posPatch = buildHardwarePresetPatch(powerBar, posData);
    expect(posPatch.role).toBe('positive');
    expect(posPatch.rating).toBe(600);
    expect(compareNodeToPreset({ type: 'busbar', data: { ...posData, ...posPatch } }).isModified).toBe(false);

    // 2. Negative Sammelschiene im Store -> PowerBar 600A behält negative, kein Drift, Minus-Kabel bleiben intakt
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Aufbaubatterie', capacity: 100, nominalVoltage: 12.8 },
        },
        {
          id: 'bus-neg',
          type: 'busbar',
          position: { x: 240, y: 0 },
          data: { label: 'Minus-Schiene', role: 'negative', rating: 250 },
        },
      ],
      edges: [
        {
          id: 'e-minus',
          source: 'bat-1',
          target: 'bus-neg',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { length: 1 },
        },
      ],
    });

    const negNode = usePlannerStore.getState().nodes.find((n) => n.id === 'bus-neg')!;
    const negPatch = buildHardwarePresetPatch(powerBar, negNode.data as Record<string, unknown>);
    expect(negPatch.role).toBe('negative');
    usePlannerStore.getState().updateNodeData('bus-neg', negPatch);

    const updatedNeg = usePlannerStore.getState().nodes.find((n) => n.id === 'bus-neg')!;
    expect(updatedNeg.data.role).toBe('negative');
    expect(updatedNeg.data.rating).toBe(600);
    expect(usePlannerStore.getState().edges).toHaveLength(1);
    expect(usePlannerStore.getState().edges[0]?.id).toBe('e-minus');
    expect(compareNodeToPreset(updatedNeg).isModified).toBe(false);

    // 3. Zweipolige Sammelschiene -> PowerBar 600A behält dual, kein Drift
    const dualToPowerBar = buildHardwarePresetPatch(powerBar, {
      label: 'Verteiler',
      role: 'dual',
      rating: 150,
    });
    expect(dualToPowerBar.role).toBe('dual');
    expect(
      compareNodeToPreset({
        type: 'busbar',
        data: { label: 'Verteiler', role: 'dual', rating: 150, ...dualToPowerBar },
      }).isModified
    ).toBe(false);

    // 4. Unbeschriftete Sammelschiene ohne role -> PowerBar 600A fällt auf positive zurück (nie undefined/unknown)
    const unlabeledPatch = buildHardwarePresetPatch(powerBar, { label: 'Sammelschiene', rating: 250 });
    expect(unlabeledPatch.role).toBe('positive');
    expect(
      compareNodeToPreset({
        type: 'busbar',
        data: { label: 'Sammelschiene', rating: 250, ...unlabeledPatch },
      }).isModified
    ).toBe(false);

    // 5. Wechsel auf Blue Sea DualBus Plus 150A setzt role: 'dual' und behält gültige Leitungen auf beiden Polen
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Aufbaubatterie', capacity: 100, nominalVoltage: 12.8 },
        },
        {
          id: 'bus-dual',
          type: 'busbar',
          position: { x: 240, y: 0 },
          data: { label: 'Sammelschiene', role: 'positive', rating: 250 },
        },
      ],
      edges: [
        {
          id: 'e-plus',
          source: 'bat-1',
          target: 'bus-dual',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1 },
        },
        {
          id: 'e-minus',
          source: 'bat-1',
          target: 'bus-dual',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { length: 1 },
        },
      ],
    });

    const targetBus = usePlannerStore.getState().nodes.find((n) => n.id === 'bus-dual')!;
    const toDualPatch = buildHardwarePresetPatch(dualBusPlus, targetBus.data as Record<string, unknown>);
    expect(toDualPatch.role).toBe('dual');
    usePlannerStore.getState().updateNodeData('bus-dual', toDualPatch);

    const updatedDual = usePlannerStore.getState().nodes.find((n) => n.id === 'bus-dual')!;
    expect(updatedDual.data.role).toBe('dual');
    expect(usePlannerStore.getState().edges).toHaveLength(2);
    expect(compareNodeToPreset(updatedDual).isModified).toBe(false);
  });

  it('löscht veraltete RCD-/Spannungs-, Sicherungs-i2A- und Landstrom-Felder beim Modellwechsel', () => {
    // 1. Wechselrichter mit hasRcd/rcdType/rcdProofNoSmoothDc/systemVoltageV -> reiner Wechselrichter ohne RCD
    const phoenix = getHardwarePresetById('victron-phoenix-12-500')!;
    const inverterPatch = buildHardwarePresetPatch(phoenix, {
      label: 'Kombi 24V',
      nominalVoltage: 24,
      systemVoltageV: 24,
      hasRcd: true,
      rcdType: 'A',
      rcdProofNoSmoothDc: true,
    });
    expect(inverterPatch.nominalVoltage).toBe(12);
    expect('systemVoltageV' in inverterPatch).toBe(true);
    expect(inverterPatch.systemVoltageV).toBeUndefined();
    expect('hasRcd' in inverterPatch).toBe(true);
    expect(inverterPatch.hasRcd).toBeUndefined();
    expect('rcdType' in inverterPatch).toBe(true);
    expect(inverterPatch.rcdType).toBeUndefined();
    expect('rcdProofNoSmoothDc' in inverterPatch).toBe(true);
    expect(inverterPatch.rcdProofNoSmoothDc).toBeUndefined();

    // 2. Sicherung mit i2A -> Preset ohne i2A
    const megaFuse = getHardwarePresetById('victron-mega-fuse-200a-32v')!;
    const fusePatch = buildHardwarePresetPatch(megaFuse, {
      label: 'Sicherung',
      rating: 100,
      i2A: 145,
    });
    expect('i2A' in fusePatch).toBe(true);
    expect(fusePatch.i2A).toBeUndefined();

    // 3. Landstrom mit rcdType/acCurrentA/prospectiveIkA -> Preset setzt rcdType auf 'A' und leert ungesetzte Felder
    const shorePreset = listHardwarePresetsForType('shorePower')[0]!;
    const shorePatch = buildHardwarePresetPatch(shorePreset, {
      label: 'Landstrom',
      hasRcd: true,
      rcdType: 'B',
      acCurrentA: 16,
      prospectiveIkA: 1500,
    });
    expect('rcdType' in shorePatch).toBe(true);
    expect(shorePatch.rcdType).toBe('A');
    expect('acCurrentA' in shorePatch).toBe(true);
    expect(shorePatch.acCurrentA).toBeUndefined();
    expect('prospectiveIkA' in shorePatch).toBe(true);
    expect(shorePatch.prospectiveIkA).toBeUndefined();
  });

  it('re-exportiert PRESET_MANAGED_KEYS_BY_TYPE identisch aus lib/domain/hardwarePresetMetadata', () => {
    expect(PRESET_MANAGED_KEYS_BY_TYPE).toBe(DOMAIN_PRESET_MANAGED_KEYS_BY_TYPE);
  });

  it('lässt hasTransferSwitch bei allen reinen Wechselrichter-Presets nach addNode ungesetzt', () => {
    const pureInverters = HARDWARE_PRESETS.filter(
      (preset) => preset.type === 'inverter' && preset.data.hasTransferSwitch === undefined
    );
    expect(pureInverters.length).toBeGreaterThan(0);

    for (const preset of pureInverters) {
      usePlannerStore.setState({
        viewMode: 'electric',
        nodes: [],
        edges: [],
        waterNodes: [],
        waterEdges: [],
      });
      usePlannerStore
        .getState()
        .addNode(
          preset.type,
          preset.label,
          { x: 100, y: 100 },
          typeof preset.data.watts === 'number' ? preset.data.watts : undefined,
          preset.data
        );
      const placed = usePlannerStore.getState().nodes[0]!;
      const patch = buildHardwarePresetPatch(preset);
      expect(
        placed.data.hasTransferSwitch,
        `${preset.id}: addNode darf kein hasTransferSwitch injizieren`
      ).toBeUndefined();
      expect(patch.hasTransferSwitch).toBeUndefined();
    }
  });

  it('Parität: addNode und buildHardwarePresetPatch liefern für alle HARDWARE_PRESETS und Custom-Presets identische verwaltete Felder', () => {
    const customSolar = createCustomPreset([], {
      type: 'solar',
      manufacturer: 'CustomSolar',
      model: 'CS-400',
      data: { watts: 400, vmp: 31.2, voc: 37.5, isc: 13.5 },
    }).created;
    const customPureInverter = createCustomPreset([], {
      type: 'inverter',
      manufacturer: 'CustomInv',
      model: 'CI-500',
      data: { watts: 500, continuousPower: 500, efficiency: 90 },
    }).created;
    const customFusedBusbar = createCustomPreset([], {
      type: 'fusedBusbar',
      manufacturer: 'CustomDist',
      model: 'FB-500',
      data: { rating: 500, slot1Rating: 200, slot1FuseType: 'mega' },
    }).created;
    const customElectroblock = createCustomPreset([], {
      type: 'electroblock',
      manufacturer: 'CustomEBL',
      model: 'EBL-18',
      data: { eblModel: 'CustomEBL EBL-18', amps: 18, hasInternalTrennrelais: true },
    }).created;
    const customBusbarWithoutRole = createCustomPreset([], {
      type: 'busbar',
      manufacturer: 'CustomBus',
      model: 'Minus-Schiene 600A',
      data: { rating: 600 },
    }).created;

    const allPresets = [
      ...HARDWARE_PRESETS,
      customSolar,
      customPureInverter,
      customFusedBusbar,
      customElectroblock,
      customBusbarWithoutRole,
    ];

    for (const preset of allPresets) {
      usePlannerStore.setState({
        viewMode: preset.mode,
        nodes: [],
        edges: [],
        waterNodes: [],
        waterEdges: [],
      });

      usePlannerStore
        .getState()
        .addNode(
          preset.type,
          preset.label,
          { x: 100, y: 100 },
          typeof preset.data.watts === 'number' ? preset.data.watts : undefined,
          preset.data
        );

      const placedList =
        preset.mode === 'water' ? usePlannerStore.getState().waterNodes : usePlannerStore.getState().nodes;
      const placedData = placedList[0]!.data as Record<string, unknown>;
      const patch = buildHardwarePresetPatch(preset) as Record<string, unknown>;

      for (const managedKey of PRESET_MANAGED_KEYS_BY_TYPE[preset.type]) {
        expect(
          placedData[managedKey],
          `${preset.id} (${preset.type}).${managedKey}: addNode vs buildHardwarePresetPatch`
        ).toEqual(patch[managedKey]);
      }
    }
  });

  it('erkennt Typabweichungen in compareNodeToPreset (isTypeMismatch) und blockiert Cross-Type-Patches in buildHardwarePresetPatch', () => {
    const inverterPreset = HARDWARE_PRESETS.find((preset) => preset.type === 'inverter');
    expect(inverterPreset).toBeDefined();

    const batteryWithInverterPreset = {
      type: 'battery',
      data: {
        label: 'Aufbaubatterie',
        presetId: inverterPreset!.id,
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      },
    };

    const comparison = compareNodeToPreset(batteryWithInverterPreset);
    expect(comparison.isTypeMismatch).toBe(true);
    expect(comparison.hasPresetId).toBe(true);
    expect(comparison.preset).toBeNull();
    expect(comparison.mismatchedPreset?.id).toBe(inverterPreset!.id);
    expect(comparison.isModified).toBe(false);
    expect(comparison.changedFields).toEqual([
      { field: 'type', presetValue: 'inverter', actualValue: 'battery' },
    ]);

    const refusedPatch = buildHardwarePresetPatch(
      inverterPreset!,
      batteryWithInverterPreset.data,
      undefined,
      undefined,
      'battery'
    );
    expect(refusedPatch).toEqual({});
    expect(refusedPatch).not.toHaveProperty('continuousPower');
    expect(refusedPatch).not.toHaveProperty('surgePower');
    expect(refusedPatch).not.toHaveProperty('hasTransferSwitch');
  });

  it('bevorzugt customPresets vor eingebauten Presets bei ID-Kollision in resolveHardwarePreset und compareNodeToPreset', () => {
    const builtin = getHardwarePreset('victron-lifepo4-12-100-smart')!;
    expect(builtin.data.capacity).toBe(100);

    const shadowedCustom = {
      id: builtin.id,
      type: 'battery' as const,
      mode: 'electric' as const,
      label: 'Eigene Legacy-Batterie 280Ah',
      manufacturer: 'Eigenbau',
      model: 'LF280K',
      category: 'Eigene Modelle',
      description: 'Legacy-Custom-Preset mit kollidierender ID',
      specsSummary: '280 Ah · LiFePO4 · 12 V',
      supportedVoltages: [12] as const,
      data: {
        presetId: builtin.id,
        manufacturer: 'Eigenbau',
        model: 'LF280K',
        capacity: 280,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
      },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const resolvedWithCustom = resolveHardwarePreset(builtin.id, [shadowedCustom]);
    expect(resolvedWithCustom?.isCustom).toBe(true);
    expect(resolvedWithCustom?.label).toBe('Eigene Legacy-Batterie 280Ah');
    expect(resolvedWithCustom?.data.capacity).toBe(280);

    // Ohne passendes Custom-Preset wird weiterhin das eingebaute Preset aufgelöst
    const resolvedBuiltin = resolveHardwarePreset(builtin.id, []);
    expect(resolvedBuiltin?.isCustom).toBeUndefined();
    expect(resolvedBuiltin?.data.capacity).toBe(100);

    // compareNodeToPreset vergleicht gegen das Custom-Preset statt gegen das eingebaute Datenblatt
    const placedNode = {
      type: 'battery',
      data: {
        label: shadowedCustom.label,
        ...shadowedCustom.data,
      },
    };
    const comparison = compareNodeToPreset(placedNode, [shadowedCustom]);
    expect(comparison.preset?.isCustom).toBe(true);
    expect(comparison.isModified).toBe(false);
    expect(comparison.changedFields).toEqual([]);
  });

  it('hält für alle Katalog-Sicherungen und abgesicherten Verteiler gültige Nennströme nach isFuseTypeRatedForCurrent ein', () => {
    const fusePresets = HARDWARE_PRESETS.filter((preset) => preset.type === 'fuse');
    expect(fusePresets.length).toBeGreaterThan(0);
    for (const preset of fusePresets) {
      const rating = preset.data.rating;
      const fuseType = preset.data.fuseType;
      expect(typeof rating, `${preset.id}: rating muss eine Zahl sein`).toBe('number');
      expect(
        isFuseTypeRatedForCurrent(fuseType, rating as number),
        `${preset.id}: ${String(fuseType)} ist nicht für ${String(rating)} A zugelassen`
      ).toBe(true);
    }

    const fusedBusbarPresets = HARDWARE_PRESETS.filter(
      (preset) => preset.type === 'busbar' && preset.data.fused === true
    );
    expect(fusedBusbarPresets.some((preset) => preset.id === 'bluesea-st-blade-12-dual')).toBe(true);
    for (const preset of fusedBusbarPresets) {
      const branchRating = preset.data.branchFuseRating;
      const fuseType = preset.data.fuseType;
      expect(typeof branchRating, `${preset.id}: branchFuseRating muss eine Zahl sein`).toBe('number');
      expect(
        isFuseTypeRatedForCurrent(fuseType, branchRating as number),
        `${preset.id}: Zweigsicherung ${String(fuseType)} ist nicht für ${String(branchRating)} A zugelassen`
      ).toBe(true);
    }

    const multiSlotFusedBusbars = HARDWARE_PRESETS.filter((preset) => preset.type === 'fusedBusbar');
    for (const preset of multiSlotFusedBusbars) {
      const data = preset.data as Record<string, unknown>;
      for (const slot of [1, 2, 3, 4] as const) {
        const slotRating = data[`slot${slot}Rating`];
        const slotFuseType = data[`slot${slot}FuseType`];
        if (typeof slotRating === 'number' && typeof slotFuseType === 'string') {
          expect(
            isFuseTypeRatedForCurrent(slotFuseType, slotRating),
            `${preset.id} Slot ${slot}: ${slotFuseType} ist nicht für ${slotRating} A zugelassen`
          ).toBe(true);
        }
      }
    }
  });

  it('bluesea-st-blade-12-dual besteht AMP-004 (checkBreakingCapacity) im 12-V-Verteilerpfad ohne Sicherheitsverstoß', () => {
    const preset = HARDWARE_PRESETS.find((p) => p.id === 'bluesea-st-blade-12-dual');
    expect(preset).toBeDefined();

    const nodes = [
      {
        id: 'bat-12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: '12V LiFePO4 100Ah',
          capacity: 100,
          nominalVoltage: 12.8,
          chemistry: 'LiFePO4',
          internalResistanceMilliOhm: 20,
        },
      },
      {
        id: 'st-blade-12',
        type: preset!.type,
        position: { x: 200, y: 0 },
        data: {
          label: preset!.label,
          ...preset!.data,
        },
      },
      {
        id: 'load-12',
        type: 'consumer',
        position: { x: 400, y: 0 },
        data: { label: 'Kühlbox', watts: 60 },
      },
    ];
    const edges = [
      {
        id: 'e-bat-in-plus',
        source: 'bat-12',
        target: 'st-blade-12',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 1.0, crossSection: 16, fuseSize: 100, fuseType: 'mrbf', fuseOffset: 0.1 },
      },
      {
        id: 'e-bat-in-minus',
        source: 'st-blade-12',
        target: 'bat-12',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 1.0, crossSection: 16 },
      },
      {
        id: 'e-branch-plus',
        source: 'st-blade-12',
        target: 'load-12',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { length: 2.0, crossSection: 2.5 },
      },
      {
        id: 'e-branch-minus',
        source: 'load-12',
        target: 'st-blade-12',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { length: 2.0, crossSection: 2.5 },
      },
    ];

    const graph = buildConductionGraph(nodes, edges);
    const result = checkBreakingCapacity({
      nodes,
      edges,
      graph,
      options: verificationOptions({ profile: 'CAMP_MODEL', context: 'VEHICLE' }),
    });
    const violations = result.events.filter((e) => e.kind === 'VIOLATION');
    expect(
      violations,
      `bluesea-st-blade-12-dual: unerwartete AMP-004-Verstöße: ${violations.map((v) => v.message).join('; ')}`
    ).toEqual([]);
  });

  it('deklariert bei allen eingebauten Presets mit hasRcd: true einen gültigen, nicht-leeren rcdType', () => {
    const validRcdTypes = ['A', 'F', 'B'] as const;
    const presetsWithRcd = HARDWARE_PRESETS.filter((preset) => preset.data.hasRcd === true);
    expect(presetsWithRcd.length).toBeGreaterThan(0);

    for (const preset of presetsWithRcd) {
      const rcdType = preset.data.rcdType;
      expect(typeof rcdType, `${preset.id}: rcdType muss ein String sein`).toBe('string');
      expect(
        typeof rcdType === 'string' && rcdType.trim().length > 0,
        `${preset.id}: rcdType darf bei hasRcd: true nicht leer sein`
      ).toBe(true);
      expect(validRcdTypes, `${preset.id}: rcdType muss ein gültiger FI-Typ (A, F oder B) sein`).toContain(
        rcdType
      );

      if (preset.type === 'shorePower') {
        expect(
          evaluateNodeRcdBadgeStatus({
            hasRcd: preset.data.hasRcd,
            rcdType: preset.data.rcdType,
            sourceKind: 'shore',
          }),
          `${preset.id}: Shore-Power-Preset muss direkt als belegt (ok) bewertet werden`
        ).toEqual({
          status: 'ok',
          label: `RCD (30mA): Typ ${String(rcdType)}`,
        });
      }
    }
  });
});
