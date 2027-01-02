/**
 * lib/domain/customPresets.ts — Reine Daten- & Validierungsschicht für
 * nutzerdefinierte Hardware-Modelle (Custom Preset Library).
 *
 * Regel A: Keine Imports aus `components/`, `store/` oder React.
 * Regel M: Ungültige Import-JSONs werden strikt mit klarer Fehlermeldung
 * abgewiesen statt still auf Defaults zurückzufallen.
 */

import { BUILTIN_COMPONENT_DEFAULTS } from './componentDefaults';
import { normalizeElectroblockNodeData } from './electroblock';
import {
  getNumericFieldBounds,
  sanitizeNodeDataBySchema,
  stripInstanceScopedNodeData,
  type NumericFieldBounds,
} from '../nodeSchema';
import { CUSTOM_PRESETS_STORAGE_KEY, type MinimalStorage } from '../storageKeys';
import { HARDWARE_PRESET_NODE_TYPES } from './hardwarePresetMetadata';

export const CUSTOM_PRESET_NODE_TYPES = HARDWARE_PRESET_NODE_TYPES;

export type CustomPresetNodeType = (typeof CUSTOM_PRESET_NODE_TYPES)[number];

export const CUSTOM_PRESET_VOLTAGES = [12, 24, 48] as const;
export type CustomPresetVoltage = (typeof CUSTOM_PRESET_VOLTAGES)[number];

export type CustomPresetDataValue = string | number | boolean | string[] | undefined | null;
export type CustomPresetData = Readonly<Record<string, CustomPresetDataValue>>;

export interface CustomHardwarePreset {
  id: string;
  type: CustomPresetNodeType;
  mode: 'electric' | 'water';
  label: string;
  manufacturer: string;
  model: string;
  category: string;
  description: string;
  specsSummary: string;
  supportedVoltages?: readonly CustomPresetVoltage[];
  data: CustomPresetData;
  createdAt: string;
  updatedAt: string;
}

export interface CustomPresetDraft {
  type: CustomPresetNodeType;
  label?: string;
  manufacturer: string;
  model: string;
  description?: string;
  supportedVoltages?: readonly CustomPresetVoltage[];
  data: Record<string, CustomPresetDataValue>;
}

export const CUSTOM_PRESET_EXPORT_SCHEMA_VERSION = 1;
export const CUSTOM_PRESET_EXPORT_KIND = '12v-planer-custom-presets';

export interface CustomPresetExportEnvelope {
  schemaVersion: typeof CUSTOM_PRESET_EXPORT_SCHEMA_VERSION;
  kind: typeof CUSTOM_PRESET_EXPORT_KIND;
  exportedAt: string;
  presets: readonly CustomHardwarePreset[];
}

export const CUSTOM_PRESET_TYPE_LABELS: Readonly<Record<CustomPresetNodeType, string>> = {
  battery: 'Batterie',
  powerstation: 'Powerstation',
  mpptController: 'Solar-Laderegler (MPPT)',
  dcdcCharger: 'Ladebooster (DC-DC)',
  acBatteryCharger: '230-V-Ladegerät',
  solar: 'Solarmodul',
  inverter: 'Wechselrichter',
  electroblock: 'Elektroblock (EBL)',
  fusedBusbar: 'Sicherungsverteiler (Busbar)',
  busbar: 'Sammelschiene',
  shunt: 'Batteriemonitor (Shunt)',
  fuse: 'Sicherung / Sicherungsblock',
  mainSwitch: 'Batterie-Hauptschalter',
  transferSwitch: 'Netzvorrangschaltung (ATS)',
  shorePower: 'Landstromeinspeisung',
  pump: 'Wasserpumpe',
};

export function isCustomPresetNodeType(value: unknown): value is CustomPresetNodeType {
  return typeof value === 'string' && (CUSTOM_PRESET_NODE_TYPES as readonly string[]).includes(value);
}

export function modeForCustomPresetType(type: CustomPresetNodeType): 'electric' | 'water' {
  return type === 'pump' ? 'water' : 'electric';
}

const CUSTOM_PRESET_FORM_SELECT_DEFAULTS: Partial<
  Record<CustomPresetNodeType, Readonly<Record<string, string>>>
> = {
  battery: { chemistry: 'LiFePO4' },
  dcdcCharger: { controlSignal: 'dplus' },
  busbar: { role: 'positive' },
  fuse: { fuseType: 'midi' },
  shorePower: { systemForm: 'TN-S' },
  powerstation: { chemistry: 'LiFePO4' },
};

/**
 * Liefert vollständige Startwerte für das Custom-Preset-Formular inkl. aller
 * im Formular angezeigten Dropdown-Vorbelegungen, ohne `BUILTIN_COMPONENT_DEFAULTS`
 * für reguläre Canvas-Bauteile zu verändern.
 */
export function getDefaultCustomPresetData(
  type: CustomPresetNodeType
): Record<string, CustomPresetDataValue> {
  const base: Record<string, CustomPresetDataValue> =
    type === 'pump'
      ? { watts: 90, kind: 'fresh' }
      : {
          ...((BUILTIN_COMPONENT_DEFAULTS as Readonly<Record<string, Record<string, CustomPresetDataValue>>>)[
            type
          ] ?? {}),
        };
  return normalizeCustomPresetFormData(type, base);
}

/**
 * Ergänzt fehlende Dropdown-Defaults (z. B. `controlSignal`, `fuseType`,
 * `systemForm`, `rcdType` bei aktiviertem FI) beim Laden gespeicherter Presets
 * im Formular und übernimmt bei Wechselrichtern eine vorhandene positive
 * `systemVoltageV` als `nominalVoltage`.
 */
export function normalizeCustomPresetFormData(
  type: CustomPresetNodeType,
  rawData: Record<string, unknown>
): Record<string, CustomPresetDataValue> {
  const out: Record<string, CustomPresetDataValue> = {};
  for (const [key, value] of Object.entries(rawData)) {
    if (
      value === null ||
      value === undefined ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      (Array.isArray(value) && value.every((entry) => typeof entry === 'string'))
    ) {
      out[key] = value as CustomPresetDataValue;
    }
  }

  const selectDefaults = CUSTOM_PRESET_FORM_SELECT_DEFAULTS[type];
  if (selectDefaults) {
    for (const [key, fallback] of Object.entries(selectDefaults)) {
      const current = out[key];
      if (typeof current !== 'string' || current.trim() === '') {
        out[key] = fallback;
      }
    }
  }

  if (type === 'shorePower' || type === 'inverter' || type === 'powerstation') {
    if (out.hasRcd === true) {
      const currentRcdType = out.rcdType;
      if (typeof currentRcdType !== 'string' || currentRcdType.trim() === '') {
        out.rcdType = 'A';
      }
    } else {
      delete out.rcdType;
      delete out.rcdProofNoSmoothDc;
    }
  }

  if (type === 'inverter') {
    const nominal = out.nominalVoltage;
    const hasPositiveNominal = typeof nominal === 'number' && Number.isFinite(nominal) && nominal > 0;
    const systemV = out.systemVoltageV;
    if (!hasPositiveNominal && typeof systemV === 'number' && Number.isFinite(systemV) && systemV > 0) {
      out.nominalVoltage = systemV;
    }
    const continuous = out.continuousPower;
    const hasPositiveContinuous =
      typeof continuous === 'number' && Number.isFinite(continuous) && continuous > 0;
    const watts = out.watts;
    if (!hasPositiveContinuous && typeof watts === 'number' && Number.isFinite(watts) && watts > 0) {
      out.continuousPower = watts;
    }
  }

  if (type === 'busbar' && out.fused !== true) {
    delete out.fuseSlots;
    delete out.branchFuseRating;
    delete out.fuseType;
    delete out.fuseMaxVoltageV;
    delete out.fuseBreakingCapacity;
  }

  return out;
}

/**
 * Bereinigt rohe Formulardaten für die Schema-Validierung vor dem Speichern:
 * entfernt leere/undefinierte Werte sowie abgeleitete Spiegelfelder
 * (z. B. `watts` und `systemVoltageV` bei Wechselrichtern), damit geleerte
 * Eingaben keine Altwerte hinterlassen und Fehler nicht doppelt gemeldet werden.
 */
export function cleanCustomPresetFormDataForValidation(
  type: CustomPresetNodeType,
  formData: Record<string, unknown>
): Record<string, CustomPresetDataValue> {
  const cleanData: Record<string, CustomPresetDataValue> = {};
  for (const [k, v] of Object.entries(formData)) {
    if (
      v !== undefined &&
      v !== '' &&
      (v === null ||
        typeof v === 'string' ||
        typeof v === 'number' ||
        typeof v === 'boolean' ||
        (Array.isArray(v) && v.every((entry) => typeof entry === 'string')))
    ) {
      cleanData[k] = v as CustomPresetDataValue;
    }
  }

  if (type === 'inverter') {
    delete cleanData.watts;
    delete cleanData.systemVoltageV;
  }

  return cleanData;
}

/**
 * Wendet typspezifische Feld-Synchronisation auf bereinigte Speicherdaten an
 * (z. B. `continuousPower` → `watts` und `nominalVoltage` → `systemVoltageV`
 * bei Wechselrichtern sowie Bereinigung von FI-Detailfeldern ohne aktiven FI).
 */
export function synchronizeCustomPresetSaveData(
  type: CustomPresetNodeType,
  cleanData: Record<string, CustomPresetDataValue>
): Record<string, CustomPresetDataValue> {
  const out: Record<string, CustomPresetDataValue> = { ...cleanData };

  if (type === 'inverter') {
    if (
      typeof out.continuousPower === 'number' &&
      Number.isFinite(out.continuousPower) &&
      out.continuousPower > 0
    ) {
      out.watts = out.continuousPower;
    } else {
      delete out.watts;
    }
    if (
      typeof out.nominalVoltage === 'number' &&
      Number.isFinite(out.nominalVoltage) &&
      out.nominalVoltage > 0
    ) {
      out.systemVoltageV = out.nominalVoltage;
    } else {
      delete out.systemVoltageV;
    }
  }

  if (type === 'shorePower' || type === 'inverter' || type === 'powerstation') {
    if (out.hasRcd !== true) {
      delete out.rcdType;
      delete out.rcdProofNoSmoothDc;
    }
  }

  if (type === 'busbar' && out.fused !== true) {
    delete out.fuseSlots;
    delete out.branchFuseRating;
    delete out.fuseType;
    delete out.fuseMaxVoltageV;
    delete out.fuseBreakingCapacity;
  }

  return out;
}

export type PrepareCustomPresetSaveDataResult =
  | {
      readonly ok: true;
      readonly data: Record<string, CustomPresetDataValue>;
    }
  | {
      readonly ok: false;
      readonly errors: readonly CustomPresetFieldValidationError[];
      readonly summary: string;
    };

/**
 * Bereitet Formulardaten vollständig für das Speichern vor: bereinigt leere und
 * abgeleitete Felder, prüft gegen `NODE_DATA_SCHEMA` und synchronisiert
 * typspezifische Spiegelfelder auf dem validierten Ergebnis.
 */
export function prepareCustomPresetSaveData(
  type: CustomPresetNodeType,
  formData: Record<string, unknown>
): PrepareCustomPresetSaveDataResult {
  const cleanData = cleanCustomPresetFormDataForValidation(type, formData);
  const validation = validateCustomPresetData(type, cleanData);
  if (!validation.ok) {
    return {
      ok: false,
      errors: validation.errors,
      summary: validation.summary,
    };
  }
  return {
    ok: true,
    data: synchronizeCustomPresetSaveData(type, cleanData),
  };
}

export const CUSTOM_PRESET_FIELD_LABELS: Readonly<Record<string, string>> = {
  capacity: 'Kapazität (Ah)',
  capacityWh: 'Kapazität (Wh)',
  chemistry: 'Zellchemie',
  nominalVoltage: 'Nennspannung (V)',
  systemVoltageV: 'Nennspannung (V)',
  hasInternalBms: 'Internes BMS vorhanden',
  hasExternalBms: 'Externes BMS vorhanden',
  bmsContinuousDischarge: 'BMS Dauerentladung (A)',
  bmsPeakDischarge: 'BMS Peak-Entladung (A)',
  bmsContinuousCharge: 'BMS Dauer-Ladestrom (A)',
  internalResistance: 'Innenwiderstand (mΩ)',
  peukertExponent: 'Peukert-Exponent (k)',
  amps: 'Strom (A)',
  maxPvVoltage: 'Max. PV-Spannung (V)',
  maxPvIsc: 'Max. PV-Isc (A)',
  maxDcInAmps: 'Max. DC-Eingang (A)',
  maxDcOutAmps: 'Max. DC-Ausgang (A)',
  efficiency: 'Wirkungsgrad (%)',
  outputVoltageV: 'Ausgangsspannung (V)',
  startupVoltageOffset: 'Startspannungs-Offset (V)',
  controlSignal: 'Steuersignal',
  dplusRequirement: 'D+-Anforderung',
  watts: 'Leistung (W)',
  voltage: 'Spannung (V)',
  vmp: 'Vmp (V)',
  voc: 'Voc (V)',
  isc: 'Isc (A)',
  tempCoefficient: 'Temp.-Koeffizient Voc (%/K)',
  continuousPower: 'Dauerleistung (W)',
  surgePower: 'Spitzenleistung (W)',
  idleWatts: 'Leerlaufverbrauch (W)',
  chargerAmps: 'Integrierter Lader (A)',
  chargerEfficiency: 'Lade-Wirkungsgrad (%)',
  hasTransferSwitch: 'Integrierte Netzvorrangschaltung (ATS)',
  transferSwitchAmps: 'Transferschalter (A)',
  acInputLimitAmps: 'AC-Eingangslimit (A)',
  rating: 'Nennstrom (A)',
  role: 'Polarität / Rolle',
  fused: 'Integrierte Sicherungen',
  fuseSlots: 'Sicherungsplätze',
  branchFuseRating: 'Abgangssicherung (A)',
  fuseType: 'Bauform',
  i2A: 'Prüfstrom I₂ (A)',
  fuseMaxVoltageV: 'Max. DC-Spannung (V)',
  fuseBreakingCapacity: 'Abschaltvermögen (A)',
  systemForm: 'Netzform',
  acCurrentA: 'AC-Strom (A)',
  prospectiveIkA: 'Prospektiver Kurzschlussstrom Ik (A)',
  neutralEarthBond: 'Netzform / N-PE',
  hasRcd: 'FI-Schutzschalter (RCD)',
  rcdType: 'FI-Typ',
  rcdProofNoSmoothDc: 'Herstellernachweis: keine glatten Gleichfehlerströme',
  interlocked: 'Gegenseitig verriegelt',
  eblModel: 'EBL-Modell',
  hasInternalShunt: 'Interner Shunt',
  hasInternalTrennrelais: 'Internes Trennrelais',
  kind: 'Wasserart',
  flowRateLpm: 'Fördermenge (L/min)',
  cutoffPressureBar: 'Abschaltdruck (bar)',
  dailyDutyMinutes: 'Laufzeit (min/Tag)',
  slot1FuseType: 'Abgang F1 Sicherungsbauform',
  slot2FuseType: 'Abgang F2 Sicherungsbauform',
  slot3FuseType: 'Abgang F3 Sicherungsbauform',
  slot4FuseType: 'Abgang F4 Sicherungsbauform',
  slot1Rating: 'Abgang F1 Strom (A)',
  slot2Rating: 'Abgang F2 Strom (A)',
  slot3Rating: 'Abgang F3 Strom (A)',
  slot4Rating: 'Abgang F4 Strom (A)',
  slot1MaxVoltageV: 'Abgang F1 Max. DC-Spannung (V)',
  slot2MaxVoltageV: 'Abgang F2 Max. DC-Spannung (V)',
  slot3MaxVoltageV: 'Abgang F3 Max. DC-Spannung (V)',
  slot4MaxVoltageV: 'Abgang F4 Max. DC-Spannung (V)',
  slot1BreakingCapacityA: 'Abgang F1 Abschaltvermögen (A)',
  slot2BreakingCapacityA: 'Abgang F2 Abschaltvermögen (A)',
  slot3BreakingCapacityA: 'Abgang F3 Abschaltvermögen (A)',
  slot4BreakingCapacityA: 'Abgang F4 Abschaltvermögen (A)',
};

function formatSchemaBound(value: number): string {
  return value.toLocaleString('de-DE');
}

export function formatNumericBoundsError(bounds: NumericFieldBounds): string {
  if (bounds.min === 0 && !bounds.allowZero) {
    return bounds.max !== undefined
      ? `Muss größer als 0 und höchstens ${formatSchemaBound(bounds.max)} sein.`
      : 'Muss größer als 0 sein.';
  }
  if (bounds.min !== undefined && bounds.max !== undefined) {
    const base = `Erlaubter Bereich: ${formatSchemaBound(bounds.min)} bis ${formatSchemaBound(bounds.max)}.`;
    return !bounds.allowZero && bounds.min < 0 && bounds.max > 0 ? `${base} Wert darf nicht 0 sein.` : base;
  }
  if (bounds.min !== undefined) {
    return `Muss mindestens ${formatSchemaBound(bounds.min)} sein.`;
  }
  if (bounds.max !== undefined) {
    return `Darf höchstens ${formatSchemaBound(bounds.max)} sein.`;
  }
  return 'Ungültiger Zahlenwert.';
}

export function isNumericValueWithinBounds(value: number, bounds: NumericFieldBounds): boolean {
  if (!Number.isFinite(value)) return false;
  if (!bounds.allowZero && value === 0) return false;
  if (bounds.min !== undefined && value < bounds.min) return false;
  if (bounds.max !== undefined && value > bounds.max) return false;
  return true;
}

export interface CustomPresetFieldValidationError {
  readonly field: string;
  readonly label: string;
  readonly message: string;
  readonly bounds: NumericFieldBounds | null;
}

export type CustomPresetValidationResult =
  | { readonly ok: true; readonly errors: readonly [] }
  | {
      readonly ok: false;
      readonly errors: readonly CustomPresetFieldValidationError[];
      readonly summary: string;
    };

/**
 * Prüft Custom-Preset-Daten gegen `NODE_DATA_SCHEMA`, ohne ungültige Felder
 * still zu entfernen. Liefert alle verletzten Felder inkl. deutscher
 * Fehlermeldungen für Inline-Feedback und Alert-Banner.
 */
export function validateCustomPresetData(
  type: CustomPresetNodeType,
  data: Record<string, unknown>
): CustomPresetValidationResult {
  const { removedFields } = sanitizeNodeDataBySchema(type, data);
  if (removedFields.length === 0) {
    return { ok: true, errors: [] };
  }

  const errors: CustomPresetFieldValidationError[] = removedFields.map((field) => {
    const bounds = getNumericFieldBounds(type, field);
    const label = CUSTOM_PRESET_FIELD_LABELS[field] ?? 'Technischer Wert';
    const message = bounds ? formatNumericBoundsError(bounds) : 'Ungültiger Wert.';
    return { field, label, message, bounds };
  });

  const first = errors[0]!;
  const summary =
    errors.length === 1
      ? `Speichern nicht möglich – „${first.label}“: ${first.message}`
      : `Speichern nicht möglich – ungültige Werte bei: ${errors.map((err) => `„${err.label}“`).join(', ')}.`;

  return { ok: false, errors, summary };
}

function normalizeVoltages(raw: unknown): CustomPresetVoltage[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const set = new Set<CustomPresetVoltage>();
  for (const item of raw as unknown[]) {
    if (item === 12 || item === 24 || item === 48) {
      set.add(item);
    } else {
      return undefined;
    }
  }
  return set.size > 0 ? [...set].sort((a, b) => a - b) : undefined;
}

function cleanDataRecord(
  type: CustomPresetNodeType,
  rawData: Record<string, unknown>,
  meta: { id: string; manufacturer: string; model: string }
): Record<string, CustomPresetDataValue> {
  const sanitized = stripInstanceScopedNodeData(
    type,
    sanitizeNodeDataBySchema(type, normalizeElectroblockNodeData(type, rawData)).data
  );
  const out: Record<string, CustomPresetDataValue> = {
    presetId: meta.id,
    manufacturer: meta.manufacturer,
    model: meta.model,
  };
  for (const [key, value] of Object.entries(sanitized)) {
    if (key === 'label') {
      continue;
    }
    if (
      value === null ||
      value === undefined ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      (Array.isArray(value) && value.every((v) => typeof v === 'string'))
    ) {
      out[key] = value as CustomPresetDataValue;
    }
  }
  return out;
}

function formatBreakingCapacity(amps: number): string {
  return amps >= 1000 && amps % 1000 === 0 ? `${amps / 1000} kA` : `${amps} A`;
}

export function deriveSpecsSummary(
  type: CustomPresetNodeType,
  data: Record<string, unknown>,
  supportedVoltages?: readonly CustomPresetVoltage[]
): string {
  const parts: string[] = [];
  const num = (key: string): number | null => {
    const val = data[key];
    return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : null;
  };
  const str = (key: string): string | null => {
    const val = data[key];
    return typeof val === 'string' && val.trim() !== '' ? val.trim() : null;
  };

  switch (type) {
    case 'battery': {
      const cap = num('capacity');
      const chem = str('chemistry');
      const bms = num('bmsContinuousDischarge');
      if (cap) parts.push(`${cap} Ah`);
      if (chem) parts.push(chem);
      if (bms) parts.push(`${bms} A BMS`);
      break;
    }
    case 'mpptController':
    case 'dcdcCharger':
    case 'acBatteryCharger': {
      const a = num('amps');
      const outV = type === 'dcdcCharger' ? num('outputVoltageV') : null;
      const maxPv = num('maxPvVoltage');
      if (a) parts.push(`${a} A`);
      if (outV) parts.push(`${outV} V`);
      if (maxPv) parts.push(`${maxPv} V PV`);
      break;
    }
    case 'solar': {
      const w = num('watts');
      const vmp = num('vmp');
      if (w) parts.push(`${w} Wp`);
      if (vmp) parts.push(`${vmp} V Vmp`);
      break;
    }
    case 'inverter': {
      const w = num('continuousPower') ?? num('watts');
      const surge = num('surgePower');
      if (w) parts.push(`${w} W`);
      if (surge) parts.push(`${surge} W Peak`);
      if (data.hasRcd === true) {
        const rcdType = str('rcdType');
        parts.push(rcdType ? `FI/LS Typ ${rcdType}` : 'FI/LS');
      }
      break;
    }
    case 'fusedBusbar': {
      const rating = num('rating');
      if (rating) parts.push(`${rating} A`);
      const slots = [1, 2, 3, 4].filter((i) => num(`slot${i}Rating`) !== null).length;
      if (slots > 0) parts.push(`${slots}× Sicherung`);
      const slotMaxVoltages = [1, 2, 3, 4]
        .map((i) => num(`slot${i}MaxVoltageV`))
        .filter((v): v is number => v !== null);
      if (slotMaxVoltages.length > 0) {
        parts.push(`max. ${Math.min(...slotMaxVoltages)} V DC`);
      }
      const slotBreakingCapacities = [1, 2, 3, 4]
        .map((i) => num(`slot${i}BreakingCapacityA`))
        .filter((v): v is number => v !== null);
      if (slotBreakingCapacities.length > 0) {
        parts.push(`${formatBreakingCapacity(Math.min(...slotBreakingCapacities))} AIC`);
      }
      break;
    }
    case 'busbar': {
      const rating = num('rating');
      if (rating) parts.push(`${rating} A`);
      if (data.fused === true) {
        const fuseSlots = num('fuseSlots');
        const branchRating = num('branchFuseRating');
        const ftype = str('fuseType');
        const maxV = num('fuseMaxVoltageV');
        const breakingA = num('fuseBreakingCapacity');
        if (fuseSlots && ftype) {
          parts.push(`${fuseSlots}× ${ftype}`);
        } else if (fuseSlots) {
          parts.push(`${fuseSlots}× Sicherung`);
        } else if (ftype) {
          parts.push(ftype);
        } else {
          parts.push('Abgesichert');
        }
        if (branchRating) parts.push(`${branchRating} A Abgang`);
        if (maxV) parts.push(`max. ${maxV} V DC`);
        if (breakingA) parts.push(`${formatBreakingCapacity(breakingA)} AIC`);
      }
      break;
    }
    case 'shunt':
    case 'mainSwitch': {
      const rating = num('rating');
      if (rating) parts.push(`${rating} A`);
      break;
    }
    case 'fuse': {
      const rating = num('rating');
      const ftype = str('fuseType');
      const maxV = num('fuseMaxVoltageV');
      const breakingA = num('fuseBreakingCapacity');
      if (rating) parts.push(`${rating} A`);
      if (ftype) parts.push(ftype);
      if (maxV) parts.push(`max. ${maxV} V DC`);
      if (breakingA) parts.push(`${formatBreakingCapacity(breakingA)} AIC`);
      break;
    }
    case 'electroblock': {
      const a = num('amps');
      if (a) parts.push(`${a} A Lader`);
      if (data.hasInternalTrennrelais === true) parts.push('Internes Trennrelais');
      if (data.hasInternalShunt === true) parts.push('Interner Shunt');
      break;
    }
    case 'transferSwitch': {
      const ats = num('transferSwitchAmps');
      if (ats) parts.push(`${ats} A ATS`);
      break;
    }
    case 'shorePower': {
      const rating = num('rating');
      const systemForm = str('systemForm');
      const prospectiveIkA = num('prospectiveIkA');
      if (rating) parts.push(`${rating} A`);
      parts.push('230 V AC');
      if (systemForm) parts.push(systemForm);
      if (data.hasRcd === true) {
        const rcdType = str('rcdType');
        parts.push(rcdType ? `FI/LS Typ ${rcdType}` : 'FI/LS');
      }
      if (prospectiveIkA) parts.push(`Ik ${formatBreakingCapacity(prospectiveIkA)}`);
      break;
    }
    case 'powerstation': {
      const capWh = num('capacityWh');
      const chem = str('chemistry');
      const acW = num('continuousPower') ?? num('watts');
      const maxPv = num('maxPvVoltage');
      if (capWh) parts.push(`${capWh} Wh`);
      if (chem) parts.push(chem);
      if (acW) parts.push(`${acW} W AC`);
      if (maxPv) parts.push(`${maxPv} V PV`);
      break;
    }
    case 'pump': {
      const w = num('watts');
      if (w) parts.push(`${w} W`);
      break;
    }
  }

  if (supportedVoltages && supportedVoltages.length > 0 && modeForCustomPresetType(type) === 'electric') {
    parts.push(`${supportedVoltages.join('/')} V`);
  }

  return parts.length > 0 ? parts.join(' · ') : CUSTOM_PRESET_TYPE_LABELS[type];
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function uniqueId(base: string, existingIds: ReadonlySet<string>): string {
  const prefix = base ? `custom-${base}` : 'custom-model';
  if (!existingIds.has(prefix)) return prefix;
  let counter = 2;
  while (existingIds.has(`${prefix}-${counter}`)) {
    counter += 1;
  }
  return `${prefix}-${counter}`;
}

export function createCustomPreset(
  existing: readonly CustomHardwarePreset[],
  draft: CustomPresetDraft,
  nowIso: string = new Date().toISOString()
): { list: CustomHardwarePreset[]; created: CustomHardwarePreset } {
  const manufacturer = draft.manufacturer.trim();
  const model = draft.model.trim();
  if (!manufacturer) throw new Error('Hersteller darf nicht leer sein.');
  if (!model) throw new Error('Modellbezeichnung darf nicht leer sein.');

  const label = (draft.label?.trim() || `${manufacturer} ${model}`).trim();
  const mode = modeForCustomPresetType(draft.type);
  const existingIds = new Set(existing.map((p) => p.id));
  const id = uniqueId(slugify(`${manufacturer}-${model}`), existingIds);
  const supportedVoltages: CustomPresetVoltage[] | undefined =
    mode === 'electric'
      ? draft.supportedVoltages && draft.supportedVoltages.length > 0
        ? [...draft.supportedVoltages]
        : [12]
      : undefined;
  const data = cleanDataRecord(draft.type, draft.data, { id, manufacturer, model });
  const specsSummary = deriveSpecsSummary(draft.type, data, supportedVoltages);

  const created: CustomHardwarePreset = {
    id,
    type: draft.type,
    mode,
    label,
    manufacturer,
    model,
    category: 'Eigene Modelle',
    description:
      draft.description?.trim() || `Eigenes Modell (${CUSTOM_PRESET_TYPE_LABELS[draft.type]}): ${label}.`,
    specsSummary,
    ...(supportedVoltages ? { supportedVoltages } : {}),
    data,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return { list: [...existing, created], created };
}

export function updateCustomPreset(
  existing: readonly CustomHardwarePreset[],
  id: string,
  draft: CustomPresetDraft,
  nowIso: string = new Date().toISOString()
): { list: CustomHardwarePreset[]; updated: CustomHardwarePreset | null } {
  const index = existing.findIndex((item) => item.id === id);
  if (index < 0) return { list: [...existing], updated: null };

  const previous = existing[index]!;
  if (draft.type !== previous.type) {
    throw new Error(
      'Der Komponententyp eines gespeicherten Modells kann nicht geändert werden. Bitte ein neues Modell anlegen.'
    );
  }
  const manufacturer = draft.manufacturer.trim();
  const model = draft.model.trim();
  if (!manufacturer) throw new Error('Hersteller darf nicht leer sein.');
  if (!model) throw new Error('Modellbezeichnung darf nicht leer sein.');

  const label = (draft.label?.trim() || `${manufacturer} ${model}`).trim();
  const mode = previous.mode;
  const supportedVoltages: CustomPresetVoltage[] | undefined =
    mode === 'electric'
      ? draft.supportedVoltages && draft.supportedVoltages.length > 0
        ? [...draft.supportedVoltages]
        : [12]
      : undefined;
  const data = cleanDataRecord(previous.type, draft.data, { id, manufacturer, model });
  const specsSummary = deriveSpecsSummary(previous.type, data, supportedVoltages);

  const updated: CustomHardwarePreset = {
    ...previous,
    type: previous.type,
    mode,
    label,
    manufacturer,
    model,
    description:
      draft.description?.trim() || `Eigenes Modell (${CUSTOM_PRESET_TYPE_LABELS[previous.type]}): ${label}.`,
    specsSummary,
    ...(supportedVoltages ? { supportedVoltages } : { supportedVoltages: undefined }),
    data,
    updatedAt: nowIso,
  };

  const list = existing.map((item) => (item.id === id ? updated : item));
  return { list, updated };
}

export function duplicateCustomPreset(
  existing: readonly CustomHardwarePreset[],
  id: string,
  nowIso: string = new Date().toISOString()
): { list: CustomHardwarePreset[]; duplicated: CustomHardwarePreset | null } {
  const source = existing.find((item) => item.id === id);
  if (!source) return { list: [...existing], duplicated: null };

  const copyModel = `${source.model} (Kopie)`;
  const copyLabel = `${source.label} (Kopie)`;
  const { list, created } = createCustomPreset(
    existing,
    {
      type: source.type,
      label: copyLabel,
      manufacturer: source.manufacturer,
      model: copyModel,
      description: source.description,
      supportedVoltages: source.supportedVoltages,
      data: { ...source.data },
    },
    nowIso
  );
  return { list, duplicated: created };
}

export function deleteCustomPreset(
  existing: readonly CustomHardwarePreset[],
  id: string
): CustomHardwarePreset[] {
  return existing.filter((item) => item.id !== id);
}

export function buildCustomPresetDraftFromNode(node: {
  type?: string | null;
  data?: Record<string, unknown>;
}): CustomPresetDraft | null {
  if (!isCustomPresetNodeType(node.type)) return null;
  const data = node.data ?? {};
  const rawLabel = typeof data.label === 'string' && data.label.trim() !== '' ? data.label.trim() : '';
  const rawManufacturer =
    typeof data.manufacturer === 'string' && data.manufacturer.trim() !== ''
      ? data.manufacturer.trim()
      : 'Eigenes Modell';
  const rawModel =
    typeof data.model === 'string' && data.model.trim() !== ''
      ? data.model.trim()
      : rawLabel || CUSTOM_PRESET_TYPE_LABELS[node.type];
  const label = rawLabel || `${rawManufacturer} ${rawModel}`;

  let supportedVoltages: CustomPresetVoltage[] | undefined;
  if (modeForCustomPresetType(node.type) === 'electric') {
    if (node.type === 'battery' || node.type === 'powerstation') {
      const nominalV = typeof data.nominalVoltage === 'number' ? data.nominalVoltage : undefined;
      if (nominalV && nominalV >= 40) supportedVoltages = [48];
      else if (nominalV && nominalV >= 20) supportedVoltages = [24];
      else supportedVoltages = [12];
    } else if (node.type === 'inverter') {
      const inverterV =
        typeof data.nominalVoltage === 'number' &&
        Number.isFinite(data.nominalVoltage) &&
        data.nominalVoltage > 0
          ? data.nominalVoltage
          : typeof data.systemVoltageV === 'number' &&
              Number.isFinite(data.systemVoltageV) &&
              data.systemVoltageV > 0
            ? data.systemVoltageV
            : undefined;
      if (inverterV !== undefined) {
        if (inverterV >= 40) supportedVoltages = [48];
        else if (inverterV >= 20) supportedVoltages = [24];
        else supportedVoltages = [12];
      } else {
        supportedVoltages = [...CUSTOM_PRESET_VOLTAGES];
      }
    } else if (node.type === 'electroblock') {
      supportedVoltages = [12];
    } else {
      supportedVoltages = [...CUSTOM_PRESET_VOLTAGES];
    }
  }

  const sanitized = stripInstanceScopedNodeData(
    node.type,
    sanitizeNodeDataBySchema(node.type, normalizeElectroblockNodeData(node.type, data)).data
  );
  const clean: Record<string, CustomPresetDataValue> = {};
  for (const [k, v] of Object.entries(sanitized)) {
    if (k === 'label') {
      continue;
    }
    if (
      v === null ||
      v === undefined ||
      typeof v === 'string' ||
      typeof v === 'number' ||
      typeof v === 'boolean' ||
      (Array.isArray(v) && v.every((entry) => typeof entry === 'string'))
    ) {
      clean[k] = v as CustomPresetDataValue;
    }
  }

  return {
    type: node.type,
    label,
    manufacturer: rawManufacturer,
    model: rawModel,
    supportedVoltages,
    data: clean,
  };
}

export function exportCustomPresetsJson(
  presets: readonly CustomHardwarePreset[],
  nowIso: string = new Date().toISOString()
): string {
  const envelope: CustomPresetExportEnvelope = {
    schemaVersion: CUSTOM_PRESET_EXPORT_SCHEMA_VERSION,
    kind: CUSTOM_PRESET_EXPORT_KIND,
    exportedAt: nowIso,
    presets,
  };
  return JSON.stringify(envelope, null, 2);
}

export type CustomPresetImportResult =
  { ok: true; presets: CustomHardwarePreset[]; importedCount: number } | { ok: false; error: string };

function validateRawPreset(
  raw: unknown,
  index: number,
  nowIso: string,
  options?: { strict?: boolean }
): { ok: true; preset: CustomHardwarePreset } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: `Eintrag #${index + 1} ist kein gültiges Objekt.` };
  }
  const obj = raw as Record<string, unknown>;
  if (!isCustomPresetNodeType(obj.type)) {
    const typeLabel = typeof obj.type === 'string' || typeof obj.type === 'number' ? String(obj.type) : '';
    return {
      ok: false,
      error: `Eintrag #${index + 1}: unbekannter oder nicht unterstützter Bauteiltyp „${typeLabel}“.`,
    };
  }
  const manufacturer = typeof obj.manufacturer === 'string' ? obj.manufacturer.trim() : '';
  const model = typeof obj.model === 'string' ? obj.model.trim() : '';
  if (!manufacturer || !model) {
    return {
      ok: false,
      error: `Eintrag #${index + 1}: Hersteller und Modellbezeichnung sind Pflichtfelder.`,
    };
  }
  const label =
    typeof obj.label === 'string' && obj.label.trim() !== '' ? obj.label.trim() : `${manufacturer} ${model}`;
  const mode = modeForCustomPresetType(obj.type);

  let supportedVoltages: CustomPresetVoltage[] | undefined;
  if (mode === 'electric') {
    if (obj.supportedVoltages !== undefined) {
      const normalized = normalizeVoltages(obj.supportedVoltages);
      if (!normalized) {
        return {
          ok: false,
          error: `Eintrag #${index + 1} („${label}“): ungültige Systemspannungen (erlaubt: 12, 24, 48).`,
        };
      }
      supportedVoltages = normalized;
    } else {
      supportedVoltages = [12];
    }
  }

  if (
    obj.data !== undefined &&
    (typeof obj.data !== 'object' || obj.data === null || Array.isArray(obj.data))
  ) {
    return { ok: false, error: `Eintrag #${index + 1} („${label}“): Feld „data“ muss ein Objekt sein.` };
  }

  const strict = options?.strict === true;
  const rawId = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (strict && obj.id !== undefined) {
    const suffix = rawId.startsWith('custom-') ? rawId.slice('custom-'.length).trim() : '';
    if (!rawId.startsWith('custom-') || suffix === '') {
      return {
        ok: false,
        error: `Eintrag #${index + 1} („${label}“): Ungültige Modell-ID – eigene Modelle müssen mit „custom-“ beginnen und eine Kennung enthalten.`,
      };
    }
  }
  const id = rawId || `custom-${slugify(`${manufacturer}-${model}`) || `import-${index + 1}`}`;
  const rawData = (obj.data as Record<string, unknown> | undefined) ?? {};
  const normalizedData = normalizeElectroblockNodeData(obj.type, rawData);
  if (strict) {
    const validation = validateCustomPresetData(obj.type, normalizedData);
    if (!validation.ok) {
      const details =
        validation.errors.length === 1
          ? `„${validation.errors[0]!.label}“: ${validation.errors[0]!.message}`
          : `ungültige Datenblatt-Werte bei: ${validation.errors.map((err) => `„${err.label}“`).join(', ')}.`;
      return {
        ok: false,
        error: `Eintrag #${index + 1} („${label}“): ${details}`,
      };
    }
  }
  const data = cleanDataRecord(obj.type, normalizedData, {
    id,
    manufacturer,
    model,
  });

  const description =
    typeof obj.description === 'string' && obj.description.trim() !== ''
      ? obj.description.trim()
      : `Eigenes Modell (${CUSTOM_PRESET_TYPE_LABELS[obj.type]}): ${label}.`;

  return {
    ok: true,
    preset: {
      id,
      type: obj.type,
      mode,
      label,
      manufacturer,
      model,
      category: 'Eigene Modelle',
      description,
      specsSummary: deriveSpecsSummary(obj.type, data, supportedVoltages),
      ...(supportedVoltages ? { supportedVoltages } : {}),
      data,
      createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : nowIso,
      updatedAt: nowIso,
    },
  };
}

export function importCustomPresetsJson(
  rawJson: string,
  existing: readonly CustomHardwarePreset[],
  mode: 'merge' | 'replace' = 'merge',
  nowIso: string = new Date().toISOString()
): CustomPresetImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Die Datei enthält kein gültiges JSON.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Ungültiges Bibliotheksformat: JSON-Objekt erwartet.' };
  }

  const envelope = parsed as Record<string, unknown>;
  if (envelope.kind !== CUSTOM_PRESET_EXPORT_KIND) {
    return {
      ok: false,
      error: `Unbekanntes Dateiformat (erwartet kind="${CUSTOM_PRESET_EXPORT_KIND}").`,
    };
  }
  if (envelope.schemaVersion !== CUSTOM_PRESET_EXPORT_SCHEMA_VERSION) {
    const versionLabel =
      typeof envelope.schemaVersion === 'string' || typeof envelope.schemaVersion === 'number'
        ? String(envelope.schemaVersion)
        : '';
    return {
      ok: false,
      error: `Nicht unterstützte Schema-Version „${versionLabel}“ (erwartet ${CUSTOM_PRESET_EXPORT_SCHEMA_VERSION}).`,
    };
  }
  if (!Array.isArray(envelope.presets)) {
    return { ok: false, error: 'Ungültiges Bibliotheksformat: Feld „presets“ muss eine Liste sein.' };
  }

  const validated: CustomHardwarePreset[] = [];
  for (let i = 0; i < envelope.presets.length; i += 1) {
    const res = validateRawPreset(envelope.presets[i], i, nowIso, { strict: true });
    if (!res.ok) return res;
    validated.push(res.preset);
  }

  if (mode === 'replace') {
    const seen = new Set<string>();
    const deduped: CustomHardwarePreset[] = [];
    for (const preset of validated) {
      const nextId = seen.has(preset.id) ? uniqueId(slugify(preset.label), seen) : preset.id;
      seen.add(nextId);
      deduped.push(
        nextId === preset.id ? preset : { ...preset, id: nextId, data: { ...preset.data, presetId: nextId } }
      );
    }
    return { ok: true, presets: deduped, importedCount: deduped.length };
  }

  const merged = [...existing];
  const byId = new Map(merged.map((p, idx) => [p.id, idx]));
  const usedIds = new Set(byId.keys());
  for (const preset of validated) {
    const existingIdx = byId.get(preset.id);
    if (existingIdx !== undefined) {
      const current = merged[existingIdx]!;
      if (current.type === preset.type) {
        merged[existingIdx] = preset;
      } else {
        const nextId = uniqueId(slugify(`${preset.manufacturer}-${preset.model}`), usedIds);
        usedIds.add(nextId);
        byId.set(nextId, merged.length);
        merged.push({
          ...preset,
          id: nextId,
          data: { ...preset.data, presetId: nextId },
        });
      }
    } else {
      usedIds.add(preset.id);
      byId.set(preset.id, merged.length);
      merged.push(preset);
    }
  }
  return { ok: true, presets: merged, importedCount: validated.length };
}

export function loadCustomPresets(storage?: MinimalStorage | null): CustomHardwarePreset[] {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return [];
  try {
    const raw = target.getItem(CUSTOM_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const nowIso = new Date().toISOString();
    const out: CustomHardwarePreset[] = [];
    for (let i = 0; i < parsed.length; i += 1) {
      const res = validateRawPreset(parsed[i], i, nowIso);
      if (res.ok) out.push(res.preset);
    }
    return out;
  } catch {
    return [];
  }
}

export function saveCustomPresets(
  presets: readonly CustomHardwarePreset[],
  storage?: MinimalStorage | null
): boolean {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!target) return false;
  try {
    target.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(presets));
    return true;
  } catch {
    return false;
  }
}

export function renameCustomPreset(
  existing: readonly CustomHardwarePreset[],
  id: string,
  nextLabel: string,
  nowIso: string = new Date().toISOString()
): CustomHardwarePreset[] {
  const trimmed = nextLabel.trim();
  if (!trimmed) return [...existing];
  return existing.map((preset) =>
    preset.id === id ? { ...preset, label: trimmed, updatedAt: nowIso } : preset
  );
}

/**
 * Validiert und bereinigt eine Liste von Custom-Presets aus einer Projektdatei.
 * Ungültige Einträge werden einzeln verworfen und in `droppedCount` gezählt (Regel M).
 */
export function sanitizeCustomPresetList(raw: unknown): {
  presets: CustomHardwarePreset[];
  droppedCount: number;
} {
  if (!Array.isArray(raw)) {
    return { presets: [], droppedCount: raw === undefined ? 0 : 1 };
  }
  const nowIso = new Date().toISOString();
  const presets: CustomHardwarePreset[] = [];
  const seenIds = new Set<string>();
  let droppedCount = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const res = validateRawPreset(raw[i], i, nowIso);
    if (!res.ok || seenIds.has(res.preset.id)) {
      droppedCount += 1;
      continue;
    }
    seenIds.add(res.preset.id);
    presets.push(res.preset);
  }
  return { presets, droppedCount };
}

/**
 * Filtert die Custom-Presets, die tatsächlich von mindestens einem Knoten des Plans
 * über `data.presetId` referenziert werden (für portablen Projektdatei-Export).
 */
export function extractUsedCustomPresets(
  nodes: ReadonlyArray<{ data?: unknown }>,
  customPresets: readonly CustomHardwarePreset[]
): CustomHardwarePreset[] {
  if (nodes.length === 0 || customPresets.length === 0) return [];
  const usedIds = new Set<string>();
  for (const node of nodes) {
    const data = node.data as Record<string, unknown> | undefined;
    if (typeof data?.presetId === 'string' && data.presetId.trim() !== '') {
      usedIds.add(data.presetId);
    }
  }
  if (usedIds.size === 0) return [];
  return customPresets.filter((preset) => usedIds.has(preset.id));
}

/**
 * Führt zwei Custom-Preset-Listen rein funktional zusammen, ohne Speicherzugriffe.
 * Bestehende lokale Modelle mit gleicher ID bleiben unverändert erhalten.
 */
export function mergeCustomPresetLists(
  existing: readonly CustomHardwarePreset[],
  incoming: readonly CustomHardwarePreset[]
): { presets: CustomHardwarePreset[]; addedCount: number } {
  if (incoming.length === 0) {
    return { presets: [...existing], addedCount: 0 };
  }
  const byId = new Set(existing.map((preset) => preset.id));
  const merged = [...existing];
  let addedCount = 0;
  for (const preset of incoming) {
    if (byId.has(preset.id)) continue;
    byId.add(preset.id);
    merged.push(preset);
    addedCount += 1;
  }
  return { presets: merged, addedCount };
}

/**
 * Führt importierte Custom-Presets (z. B. aus einer Projektdatei) in den lokalen
 * Speicher ein, ohne bestehende lokale Modelle zu überschreiben.
 */
export function mergeImportedCustomPresets(
  incoming: readonly CustomHardwarePreset[],
  storage?: MinimalStorage | null
): CustomHardwarePreset[] {
  const existing = loadCustomPresets(storage);
  const { presets: merged, addedCount } = mergeCustomPresetLists(existing, incoming);
  if (addedCount > 0) {
    saveCustomPresets(merged, storage);
  }
  return merged;
}
