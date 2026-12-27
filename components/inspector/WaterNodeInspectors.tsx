'use client';

import { ValidatingInput, COMMON_RULES, type ValidationRule } from '../ui/ValidatingInput';
import { InspectorSection } from './InspectorSection';
import { getSystemVoltage } from '../planner/utils/voltage';
import {
  BOILER_HEAT_SOURCES,
  BOILER_HEAT_SOURCE_LABELS,
  isElectricBoilerHeatSource,
  isLikelyElectricBoilerConsumer,
  isLikelyWaterPumpConsumer,
  syncedWaterNodeDailyAh,
  type BoilerHeatSource,
} from '../../lib/water';
import type { NodeDataPatch, PlannerFlowNode, WaterNodeData } from '../nodes/types';

export type WaterInspectorUpdate = (id: string, patch: NodeDataPatch) => void;

const MAX_TANK_LITERS_RULE: ValidationRule = {
  validate: (v: number) => v > 0 && v <= 2_000,
  message: 'Tankvolumen muss zwischen 1 und 2.000 L liegen.',
};

const MAX_FLOW_RATE_RULE: ValidationRule = {
  validate: (v: number) => v > 0 && v <= 100,
  message: 'Fördermenge muss zwischen 0,1 und 100 L/min liegen.',
};

const MAX_PRESSURE_BAR_RULE: ValidationRule = {
  validate: (v: number) => v > 0 && v <= 15,
  message: 'Druck muss zwischen 0,1 und 15 bar liegen.',
};

const DUTY_MINUTES_RULE: ValidationRule = {
  validate: (v: number) => v >= 0 && v <= 1_440,
  message: 'Laufzeit muss zwischen 0 und 1.440 min/Tag liegen.',
};

const BOILER_VOLUME_RULE: ValidationRule = {
  validate: (v: number) => v > 0 && v <= 200,
  message: 'Boiler-Volumen muss zwischen 1 und 200 L liegen.',
};

const WATTS_RULE: ValidationRule = {
  validate: (v: number) => v >= 0 && v <= 10_000,
  message: 'Leistung muss zwischen 0 und 10.000 W liegen.',
};

function formatAhDe(value: number): string {
  return value.toFixed(1).replace('.', ',');
}

function isBoilerHeatSource(value: unknown): value is BoilerHeatSource {
  return typeof value === 'string' && (BOILER_HEAT_SOURCES as readonly string[]).includes(value);
}

/** Inspektor für Frischwasser- und Abwassertank (Tankvolumen in Litern). */
export function WaterTankInspector({
  node,
  onUpdateNodeData,
}: {
  node: PlannerFlowNode;
  onUpdateNodeData?: WaterInspectorUpdate;
}) {
  const data = (node.data ?? {}) as WaterNodeData;
  const isGray = node.type === 'grayWaterTank';

  return (
    <div className="space-y-3">
      <InspectorSection title="Speicher" defaultOpen>
        <div className="flex flex-col gap-3">
          <div>
            <label htmlFor={`${node.id}-capacityLiters`} className="insp-field__label">
              Tankvolumen (L)
            </label>
            <ValidatingInput
              isFloat
              allowEmpty
              id={`${node.id}-capacityLiters`}
              min="1"
              step="5"
              placeholder={isGray ? 'z. B. 80' : 'z. B. 100'}
              value={data.capacityLiters ?? ''}
              rules={[MAX_TANK_LITERS_RULE]}
              onValidChange={(value) => onUpdateNodeData?.(node.id, { capacityLiters: value })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { capacityLiters: undefined })}
              className="insp-field__input min-h-11"
            />
            <p className="insp-field__help">
              {isGray
                ? 'Empfohlen: mindestens 70 % des Frischwassertank-Volumens, damit das Grauwasser sicher aufgenommen wird.'
                : 'Basis für die Grauwasser-Verhältnisprüfung (empfohlen: Abwassertank ≥ 70 % des Frischwassertanks).'}
            </p>
          </div>
        </div>
      </InspectorSection>
    </div>
  );
}

/** Inspektor für die Druckwasserpumpe inkl. Energiebilanz-Kopplung. */
export function WaterPumpInspector({
  node,
  onUpdateNodeData,
  electricNodes,
}: {
  node: PlannerFlowNode;
  onUpdateNodeData?: WaterInspectorUpdate;
  electricNodes?: PlannerFlowNode[];
}) {
  const data = (node.data ?? {}) as WaterNodeData;
  const syncEnabled = data.syncToEnergyBalance === true;
  const sysVoltage = getSystemVoltage(electricNodes ?? []);
  const previewAh = syncedWaterNodeDailyAh(
    { ...node, data: { ...data, syncToEnergyBalance: true } },
    sysVoltage
  );
  const hasDuplicateConsumer = (electricNodes ?? []).some(isLikelyWaterPumpConsumer);

  return (
    <div className="space-y-3">
      <InspectorSection title="Hydraulik & Elektrik" defaultOpen>
        <div className="flex flex-col gap-3">
          <div>
            <label htmlFor={`${node.id}-flowRateLpm`} className="insp-field__label">
              Fördermenge (L/min)
            </label>
            <ValidatingInput
              isFloat
              allowEmpty
              id={`${node.id}-flowRateLpm`}
              min="0.1"
              step="0.1"
              placeholder="z. B. 11,3"
              value={data.flowRateLpm ?? ''}
              rules={[MAX_FLOW_RATE_RULE]}
              onValidChange={(value) => onUpdateNodeData?.(node.id, { flowRateLpm: value })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { flowRateLpm: undefined })}
              className="insp-field__input min-h-11"
            />
          </div>

          <div>
            <label htmlFor={`${node.id}-cutoffPressureBar`} className="insp-field__label">
              Abschaltdruck (bar)
            </label>
            <ValidatingInput
              isFloat
              allowEmpty
              id={`${node.id}-cutoffPressureBar`}
              min="0.1"
              step="0.1"
              placeholder="z. B. 3,1"
              value={data.cutoffPressureBar ?? ''}
              rules={[MAX_PRESSURE_BAR_RULE]}
              onValidChange={(value) => onUpdateNodeData?.(node.id, { cutoffPressureBar: value })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { cutoffPressureBar: undefined })}
              className="insp-field__input min-h-11"
            />
            <p className="insp-field__help">
              Wird gegen den maximal zulässigen Betriebsdruck von Boiler und Armaturen geprüft.
            </p>
          </div>

          <div>
            <label htmlFor={`${node.id}-watts`} className="insp-field__label">
              Leistung (W)
            </label>
            <ValidatingInput
              isFloat
              allowEmpty
              id={`${node.id}-watts`}
              min="0"
              step="1"
              placeholder="z. B. 96"
              value={data.watts ?? ''}
              rules={[WATTS_RULE]}
              onValidChange={(value) => onUpdateNodeData?.(node.id, { watts: value })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { watts: undefined })}
              className="insp-field__input min-h-11"
            />
          </div>

          <div>
            <label htmlFor={`${node.id}-dailyDutyMinutes`} className="insp-field__label">
              Laufzeit (min/Tag)
            </label>
            <ValidatingInput
              isFloat
              allowEmpty
              id={`${node.id}-dailyDutyMinutes`}
              min="0"
              step="1"
              placeholder="z. B. 15"
              value={data.dailyDutyMinutes ?? ''}
              rules={[DUTY_MINUTES_RULE]}
              onValidChange={(value) => onUpdateNodeData?.(node.id, { dailyDutyMinutes: value })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { dailyDutyMinutes: undefined })}
              className="insp-field__input min-h-11"
            />
          </div>
        </div>
      </InspectorSection>

      <InspectorSection title="Energiebilanz-Kopplung" defaultOpen>
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={`${node.id}-syncToEnergyBalance`} className="text-sm font-medium text-foreground">
              In Energiebilanz übernehmen
            </label>
            <input
              id={`${node.id}-syncToEnergyBalance`}
              type="checkbox"
              role="switch"
              aria-checked={syncEnabled}
              checked={syncEnabled}
              onChange={(event) => onUpdateNodeData?.(node.id, { syncToEnergyBalance: event.target.checked })}
              className="h-5 w-5 cursor-pointer accent-[var(--wire-dc)]"
            />
          </div>

          <div
            data-testid="pump-energy-sync-badge"
            className={`flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs ${
              syncEnabled ? '' : 'opacity-60'
            }`}
          >
            <span className="text-muted-foreground">{syncEnabled ? 'Kopplung aktiv' : 'Kopplung aus'}</span>
            <span className="font-mono font-semibold text-foreground tabular-nums">
              +{formatAhDe(previewAh)} Ah/Tag an Elektrikplan
            </span>
          </div>

          {syncEnabled && hasDuplicateConsumer && (
            <p role="alert" className="insp-note text-xs font-medium text-destructive">
              Hinweis: Im Elektrikplan existiert bereits ein manueller Pumpen-Verbraucher. Prüfe, ob die Last
              doppelt gezählt wird.
            </p>
          )}
        </div>
      </InspectorSection>
    </div>
  );
}

/** Inspektor für Warmwasser-Boiler (Volumen, Wärmequelle, Maximaldruck, optionale Stromkopplung). */
export function BoilerInspector({
  node,
  onUpdateNodeData,
  electricNodes,
}: {
  node: PlannerFlowNode;
  onUpdateNodeData?: WaterInspectorUpdate;
  electricNodes?: PlannerFlowNode[];
}) {
  const data = (node.data ?? {}) as WaterNodeData;
  const heatSource = isBoilerHeatSource(data.boilerHeatSource) ? data.boilerHeatSource : '';
  const isElectric = isElectricBoilerHeatSource(heatSource);
  const syncEnabled = data.syncToEnergyBalance === true;
  const sysVoltage = getSystemVoltage(electricNodes ?? []);
  const previewAh = syncedWaterNodeDailyAh(
    { ...node, data: { ...data, syncToEnergyBalance: true } },
    sysVoltage
  );
  const hasDuplicateConsumer = (electricNodes ?? []).some(isLikelyElectricBoilerConsumer);

  return (
    <div className="space-y-3">
      <InspectorSection title="Boiler-Daten" defaultOpen>
        <div className="flex flex-col gap-3">
          <div>
            <label htmlFor={`${node.id}-boilerVolumeLiters`} className="insp-field__label">
              Boiler-Volumen (L)
            </label>
            <ValidatingInput
              isFloat
              allowEmpty
              id={`${node.id}-boilerVolumeLiters`}
              min="1"
              step="1"
              placeholder="z. B. 10"
              value={data.boilerVolumeLiters ?? ''}
              rules={[BOILER_VOLUME_RULE]}
              onValidChange={(value) => onUpdateNodeData?.(node.id, { boilerVolumeLiters: value })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { boilerVolumeLiters: undefined })}
              className="insp-field__input min-h-11"
            />
          </div>

          <div className="flex flex-col">
            <label htmlFor={`${node.id}-boilerHeatSource`} className="insp-field__label">
              Wärmequelle
            </label>
            <select
              id={`${node.id}-boilerHeatSource`}
              value={heatSource}
              onChange={(event) => {
                const next = event.target.value;
                onUpdateNodeData?.(node.id, {
                  boilerHeatSource: next === '' ? undefined : (next as BoilerHeatSource),
                });
              }}
              className="insp-field__input min-h-11"
            >
              <option value="">— nicht angegeben —</option>
              {BOILER_HEAT_SOURCES.map((source) => (
                <option key={source} value={source}>
                  {BOILER_HEAT_SOURCE_LABELS[source]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor={`${node.id}-maxPressureBar`} className="insp-field__label">
              Max. Betriebsdruck (bar)
            </label>
            <ValidatingInput
              isFloat
              allowEmpty
              id={`${node.id}-maxPressureBar`}
              min="0.1"
              step="0.1"
              placeholder="z. B. 2,8"
              value={data.maxPressureBar ?? ''}
              rules={[MAX_PRESSURE_BAR_RULE]}
              onValidChange={(value) => onUpdateNodeData?.(node.id, { maxPressureBar: value })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { maxPressureBar: undefined })}
              className="insp-field__input min-h-11"
            />
            <p className="insp-field__help">
              Typisch: 2,8 bar bei Truma/Elgena-Niederdruckboilern. Liegt der Pumpen-Abschaltdruck darüber,
              ist ein Druckminderer erforderlich.
            </p>
          </div>
        </div>
      </InspectorSection>

      {isElectric && (
        <InspectorSection title="Elektrische Heizleistung & Kopplung" defaultOpen>
          <div className="flex flex-col gap-3">
            <div>
              <label htmlFor={`${node.id}-watts`} className="insp-field__label">
                Heizleistung (W)
              </label>
              <ValidatingInput
                isFloat
                allowEmpty
                id={`${node.id}-watts`}
                min="0"
                step="10"
                placeholder={heatSource === 'electric_230v' ? 'z. B. 660' : 'z. B. 200'}
                value={data.watts ?? ''}
                rules={[COMMON_RULES.positive, WATTS_RULE]}
                onValidChange={(value) => onUpdateNodeData?.(node.id, { watts: value })}
                onEmptyChange={() => onUpdateNodeData?.(node.id, { watts: undefined })}
                className="insp-field__input min-h-11"
              />
            </div>

            <div>
              <label htmlFor={`${node.id}-dailyDutyMinutes`} className="insp-field__label">
                Aufheizzeit (min/Tag)
              </label>
              <ValidatingInput
                isFloat
                allowEmpty
                id={`${node.id}-dailyDutyMinutes`}
                min="0"
                step="5"
                placeholder="z. B. 45"
                value={data.dailyDutyMinutes ?? ''}
                rules={[DUTY_MINUTES_RULE]}
                onValidChange={(value) => onUpdateNodeData?.(node.id, { dailyDutyMinutes: value })}
                onEmptyChange={() => onUpdateNodeData?.(node.id, { dailyDutyMinutes: undefined })}
                className="insp-field__input min-h-11"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={`${node.id}-syncToEnergyBalance`}
                className="text-sm font-medium text-foreground"
              >
                In Energiebilanz übernehmen
              </label>
              <input
                id={`${node.id}-syncToEnergyBalance`}
                type="checkbox"
                role="switch"
                aria-checked={syncEnabled}
                checked={syncEnabled}
                onChange={(event) =>
                  onUpdateNodeData?.(node.id, { syncToEnergyBalance: event.target.checked })
                }
                className="h-5 w-5 cursor-pointer accent-[var(--wire-dc)]"
              />
            </div>

            <div
              data-testid="boiler-energy-sync-badge"
              className={`flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs ${
                syncEnabled ? '' : 'opacity-60'
              }`}
            >
              <span className="text-muted-foreground">{syncEnabled ? 'Kopplung aktiv' : 'Kopplung aus'}</span>
              <span className="font-mono font-semibold text-foreground tabular-nums">
                +{formatAhDe(previewAh)} Ah/Tag an Elektrikplan
              </span>
            </div>

            {syncEnabled && hasDuplicateConsumer && (
              <p role="alert" className="insp-note text-xs font-medium text-destructive">
                Hinweis: Im Elektrikplan existiert bereits ein manueller Boiler-/Warmwasser-Verbraucher.
              </p>
            )}
          </div>
        </InspectorSection>
      )}
    </div>
  );
}

const WATER_DEVICE_HELP: Record<string, string> = {
  accumulator:
    'Das Druckausgleichsgefäß sitzt hinter der Druckpumpe, beruhigt den Wasserfluss und schont die Pumpenmembran.',
  preFilter: 'Der Vorfilter gehört auf die Saugseite zwischen Frischwassertank und Wasserpumpe.',
  mixingValve:
    'Das thermische Mischventil mischt heißes Boilerwasser mit Kaltwasser und schützt Spüle und Dusche vor Verbrühungen.',
  drinkingFilter:
    'Der Trinkwasserfilter (z. B. Aktivkohle/Membran) sitzt im Kaltwasserzweig vor der Entnahmestelle.',
  frostDrain:
    'Das Frostschutzventil entleert Boiler und tiefste Leitungsabschnitte bei Frostgefahr (z. B. < 3 °C).',
  sink: 'Die Spüle erhält Kalt- und optional Warmwasser sowie eine getrennte Abwasserleitung (≥ 19 mm).',
  shower: 'Die Dusche erhält Kalt- und Warmwasser über das Mischventil sowie einen Abwasserablauf (≥ 19 mm).',
};

/** Inspektor für weitere Wasser-Bauteile (Druckausgleich, Filter, Mischventil, Frostschutz, Entnahmestellen). */
export function WaterDeviceInspector({
  node,
  onUpdateNodeData,
}: {
  node: PlannerFlowNode;
  onUpdateNodeData?: WaterInspectorUpdate;
}) {
  const data = (node.data ?? {}) as WaterNodeData;
  const nodeType = node.type ?? '';
  const showMaxPressure =
    nodeType === 'accumulator' || nodeType === 'mixingValve' || nodeType === 'drinkingFilter';
  const showFrostStatus = nodeType === 'frostDrain';

  return (
    <div className="space-y-3">
      <p className="insp-note">
        {WATER_DEVICE_HELP[nodeType] ?? 'Hydraulische Komponente im Wasserkreislauf.'}
      </p>

      {showMaxPressure && (
        <InspectorSection title="Druckgrenze" defaultOpen>
          <div>
            <label htmlFor={`${node.id}-maxPressureBar`} className="insp-field__label">
              Max. Betriebsdruck (bar)
            </label>
            <ValidatingInput
              isFloat
              allowEmpty
              id={`${node.id}-maxPressureBar`}
              min="0.1"
              step="0.1"
              placeholder="z. B. 4,0"
              value={data.maxPressureBar ?? ''}
              rules={[MAX_PRESSURE_BAR_RULE]}
              onValidChange={(value) => onUpdateNodeData?.(node.id, { maxPressureBar: value })}
              onEmptyChange={() => onUpdateNodeData?.(node.id, { maxPressureBar: undefined })}
              className="insp-field__input min-h-11"
            />
          </div>
        </InspectorSection>
      )}

      {showFrostStatus && (
        <InspectorSection title="Winterfestigkeit" defaultOpen>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={`${node.id}-frostDrainProtected`} className="text-sm font-medium text-foreground">
              Automatisches Frostschutzventil aktiv
            </label>
            <input
              id={`${node.id}-frostDrainProtected`}
              type="checkbox"
              role="switch"
              aria-checked={data.frostDrainProtected !== false}
              checked={data.frostDrainProtected !== false}
              onChange={(event) => onUpdateNodeData?.(node.id, { frostDrainProtected: event.target.checked })}
              className="h-5 w-5 cursor-pointer accent-[var(--wire-dc)]"
            />
          </div>
          <p className="insp-field__help mt-1">
            Markiert den Wasserkreislauf in der Prüfzeile als wintergeschützt, sobald das Ventil am Boiler
            oder tiefsten Leitungsabschnitt sitzt.
          </p>
        </InspectorSection>
      )}
    </div>
  );
}
