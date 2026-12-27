'use client';

import { useMemo, useState } from 'react';

import { Label } from '@/components/ui/label';
import { formatFixedDe } from '@/components/nodes/formatNumber';
import {
  CALCULATOR_SELECT_CLASS,
  CalculatorField,
  CalculatorMetricList,
  CalculatorPresetStrip,
  CalculatorResultPanel,
  CalculatorShell,
  SystemVoltageSelect,
} from '@/components/rechner/CalculatorPrimitives';
import {
  BATTERY_BOUNDS,
  isWithinBounds,
  parseCalculatorInput,
  rangeMessage,
} from '@/components/rechner/inputBounds';
import {
  parseBatterySizingQuery,
  serializeBatterySizingQuery,
  useLocationSearch,
  useSyncCalculatorQuery,
} from '@/components/rechner/queryParams';
import { SizingHandoffFooter } from '@/components/rechner/SizingHandoffFooter';
import {
  BATTERY_CHEMISTRIES,
  type BatteryChemistry,
  type BatterySizingResult,
  sizeBattery,
} from '@/lib/batterySizing';
import { SYSTEM_VOLTAGES, allowedVoltageDropFor } from '@/lib/cableSizing';
import { VOLTAGE_DROP_PCT_PLAN_LIMIT } from '@/lib/electrical';
import { useAppStore } from '@/lib/store';

/**
 * components/rechner/BatteriekapazitaetRechner.tsx — Kapazität aus Tagesbedarf,
 * Autarkietagen und Chemie.
 *
 * Die Rechnung steht in `lib/batterySizing.ts` (Rule D). Zwei Eigenschaften
 * sind bewusst: Der Reservezuschlag ist ein EINGABEWERT (das Modell kennt
 * keine Alterung — es erfindet deshalb auch keine Reserve), und der
 * Ergebnisbereich hat eine feste Mindesthöhe, damit nichts springt (CLS = 0).
 */

const CHEMISTRY_LABEL: Record<BatteryChemistry, string> = {
  LiFePO4: 'LiFePO4 (Lithium)',
  AGM: 'AGM',
  Gel: 'Gel',
  Blei: 'Nassblei',
};

type State =
  { kind: 'empty' } | { kind: 'invalid'; message: string } | { kind: 'result'; result: BatterySizingResult };

const ERROR_ID = 'batterie-fehler';

const BATTERY_PRESETS: readonly {
  readonly id: string;
  readonly label: string;
  readonly energyWh: number;
  readonly autonomyDays: number;
  readonly voltage: string;
  readonly chemistry: BatteryChemistry;
  readonly reservePercent: number;
}[] = [
  {
    id: 'wochenende',
    label: 'Wochenend-Camper (600 Wh · 1 Tag)',
    energyWh: 600,
    autonomyDays: 1,
    voltage: '12',
    chemistry: 'LiFePO4',
    reservePercent: 0,
  },
  {
    id: 'reisefahrzeug',
    label: 'Reisefahrzeug (1.000 Wh · 2 Tage)',
    energyWh: 1000,
    autonomyDays: 2,
    voltage: '12',
    chemistry: 'LiFePO4',
    reservePercent: 0,
  },
  {
    id: 'autark',
    label: 'Autark (1.600 Wh · 3 Tage)',
    energyWh: 1600,
    autonomyDays: 3,
    voltage: '12',
    chemistry: 'LiFePO4',
    reservePercent: 0,
  },
];

export function BatteriekapazitaetRechner() {
  const search = useLocationSearch();
  const hydrated = useMemo(
    () => parseBatterySizingQuery(search, SYSTEM_VOLTAGES, BATTERY_CHEMISTRIES),
    [search]
  );

  const [energyOverride, setEnergyRaw] = useState<string | undefined>(undefined);
  const [daysOverride, setDaysRaw] = useState<string | undefined>(undefined);
  const [voltageOverride, setVoltage] = useState<string | undefined>(undefined);
  const [chemistryOverride, setChemistry] = useState<BatteryChemistry | undefined>(undefined);
  const [reserveOverride, setReserveRaw] = useState<string | undefined>(undefined);

  const energyRaw = energyOverride ?? hydrated.energyRaw ?? '1000';
  const daysRaw = daysOverride ?? hydrated.daysRaw ?? '2';
  const voltage = voltageOverride ?? hydrated.voltage ?? '12';
  const chemistry = chemistryOverride ?? hydrated.chemistry ?? 'LiFePO4';
  const reserveRaw = reserveOverride ?? hydrated.reserveRaw ?? '0';

  const hasUserEdited =
    energyOverride !== undefined ||
    daysOverride !== undefined ||
    voltageOverride !== undefined ||
    chemistryOverride !== undefined ||
    reserveOverride !== undefined;

  const energy = parseCalculatorInput(energyRaw);
  const days = parseCalculatorInput(daysRaw);
  const reserve = parseCalculatorInput(reserveRaw) ?? 0;
  const systemVoltageV = Number(voltage);
  const planningDropLimitV = allowedVoltageDropFor(systemVoltageV);

  let state: State;
  if (energyRaw.trim() === '') {
    state = { kind: 'empty' };
  } else if (energy === null || days === null) {
    state = { kind: 'invalid', message: 'Bitte für Tagesbedarf und Autarkietage Zahlen eingeben.' };
  } else if (!isWithinBounds(energy, BATTERY_BOUNDS.energyWh)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Der Tagesbedarf', BATTERY_BOUNDS.energyWh, 'Wh'),
    };
  } else if (!isWithinBounds(days, BATTERY_BOUNDS.autonomyDays)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Die Zahl autarker Tage', BATTERY_BOUNDS.autonomyDays),
    };
  } else if (!isWithinBounds(reserve, BATTERY_BOUNDS.reservePercent)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Der Reservezuschlag', BATTERY_BOUNDS.reservePercent, '%'),
    };
  } else {
    state = {
      kind: 'result',
      result: sizeBattery({
        dailyEnergyWh: energy,
        autonomyDays: days,
        systemVoltageV: Number(voltage),
        chemistry,
        reservePercent: reserve,
      }),
    };
  }

  const shareQuery =
    state.kind === 'result' && energy !== null && days !== null
      ? serializeBatterySizingQuery({
          dailyEnergyWh: energy,
          autonomyDays: days,
          systemVoltageV,
          chemistry,
          reservePercent: reserve,
        })
      : null;

  useSyncCalculatorQuery(shareQuery, hasUserEdited);

  const isInvalid = state.kind === 'invalid';
  const energyInvalid = isInvalid && (energy === null || !isWithinBounds(energy, BATTERY_BOUNDS.energyWh));
  const daysInvalid = isInvalid && (days === null || !isWithinBounds(days, BATTERY_BOUNDS.autonomyDays));
  const reserveInvalid = isInvalid && !isWithinBounds(reserve, BATTERY_BOUNDS.reservePercent);

  return (
    <CalculatorShell
      inputs={
        <>
          <CalculatorPresetStrip
            presets={BATTERY_PRESETS.map((preset) => ({
              id: preset.id,
              label: preset.label,
              active:
                energy === preset.energyWh &&
                days === preset.autonomyDays &&
                voltage === preset.voltage &&
                chemistry === preset.chemistry &&
                reserve === preset.reservePercent,
              onSelect: () => {
                setEnergyRaw(String(preset.energyWh));
                setDaysRaw(String(preset.autonomyDays));
                setVoltage(preset.voltage);
                setChemistry(preset.chemistry);
                setReserveRaw(String(preset.reservePercent));
              },
            }))}
          />

          <CalculatorField
            id="batterie-energie"
            label="Tagesbedarf in Wattstunden"
            min={BATTERY_BOUNDS.energyWh.min}
            max={BATTERY_BOUNDS.energyWh.max}
            step="10"
            value={energyRaw}
            onChange={setEnergyRaw}
            invalid={energyInvalid}
            hint="Summe aus Leistung × Nutzungsdauer aller Verbraucher an einem Tag."
            errorId={ERROR_ID}
            placeholder="z. B. 1000"
          />

          <CalculatorField
            id="batterie-tage"
            label="Autarke Tage ohne Ladung"
            min={BATTERY_BOUNDS.autonomyDays.min}
            max={BATTERY_BOUNDS.autonomyDays.max}
            step="0.5"
            value={daysRaw}
            onChange={setDaysRaw}
            invalid={daysInvalid}
            hint="Wochenende etwa 1 Tag, Reisefahrzeug mit Solar 2 bis 3 Tage."
            errorId={ERROR_ID}
            placeholder="z. B. 1"
          />

          <div className="grid grid-cols-2 gap-4">
            <SystemVoltageSelect id="batterie-spannung" value={voltage} onChange={setVoltage} />

            <div className="space-y-2">
              <Label htmlFor="batterie-chemie">Chemie</Label>
              <select
                id="batterie-chemie"
                value={chemistry}
                onChange={(event) => setChemistry(event.target.value as BatteryChemistry)}
                className={CALCULATOR_SELECT_CLASS}
              >
                {BATTERY_CHEMISTRIES.map((entry) => (
                  <option key={entry} value={entry}>
                    {CHEMISTRY_LABEL[entry]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <CalculatorField
            id="batterie-reserve"
            label="Reserve für Alterung und Kälte in Prozent"
            min={BATTERY_BOUNDS.reservePercent.min}
            max={BATTERY_BOUNDS.reservePercent.max}
            step="5"
            value={reserveRaw}
            onChange={setReserveRaw}
            invalid={reserveInvalid}
            hint="Standard 0: Das Modell kennt keine Alterung — die Reserve ist deine Entscheidung, nicht seine."
            errorId={ERROR_ID}
          />
        </>
      }
      result={
        <CalculatorResultPanel
          state={state}
          emptyMessage="Tagesbedarf eintragen — der Rechner nennt die nötige Nennkapazität, die nutzbare Kapazität bei Nennlast und den Ladestrom für ein Ladefenster von 5 Stunden."
          errorId={ERROR_ID}
        >
          {state.kind === 'result' && (
            <div className="space-y-4">
              <div>
                <p className="panel-title">Empfohlene Nennkapazität</p>
                <p className="font-mono text-2xl font-semibold text-ink">
                  {formatFixedDe(state.result.recommendedNominalAh, 0)} Ah
                </p>
                <p className="mt-1 text-base text-ink-soft">
                  Rechnerisch nötig: {formatFixedDe(state.result.requiredNominalAh, 1)} Ah · Entladetiefe{' '}
                  {formatFixedDe(state.result.dodFraction * 100, 0)} %
                </p>
              </div>

              <CalculatorMetricList
                items={[
                  ['Nutzbar bei Nennlast', `${formatFixedDe(state.result.usableAhOfRecommendation, 1)} Ah`],
                  [
                    'Peukert-Faktor',
                    `${formatFixedDe(state.result.peukertFactor, 3)} (k = ${formatFixedDe(state.result.peukertExponent, 2)})`,
                  ],
                  ['Ladestrom (5 h Ladefenster)', `${formatFixedDe(state.result.chargeCurrentA, 1)} A`],
                  [
                    'Systemspannung · Planungsgrenze',
                    `${formatFixedDe(systemVoltageV, 0)} V · ${formatFixedDe(planningDropLimitV, 2)} V (${VOLTAGE_DROP_PCT_PLAN_LIMIT} %)`,
                  ],
                ]}
              />

              {!state.result.sufficient && (
                <p className="text-base text-signal">
                  Der Peukert-Faktor drückt die nutzbare Kapazität unter den Tagesbedarf — nächste Baugröße
                  wählen oder den Bedarf senken.
                </p>
              )}

              <p className="caption-xs text-ink-soft">
                Ergebnis ohne Alterungs- und Temperaturmodell; die Reserve ist oben einstellbar.
              </p>

              <SizingHandoffFooter
                summary={`Übergibt ${formatFixedDe(state.result.recommendedNominalAh, 0)} Ah (${CHEMISTRY_LABEL[chemistry]}, ${voltage} V) an den Schaltplan.`}
                shareQuery={shareQuery ?? ''}
                onTransfer={() => {
                  if (energy === null || days === null) return;
                  useAppStore.getState().setSizingHandoff('battery', {
                    recommendedNominalAh: state.result.recommendedNominalAh,
                    chemistry,
                    systemVoltageV: Number(voltage),
                    chargeCurrentA: state.result.chargeCurrentA,
                    dailyEnergyWh: energy,
                    autonomyDays: days,
                    updatedAt: Date.now(),
                  });
                }}
              />
            </div>
          )}
        </CalculatorResultPanel>
      }
    />
  );
}
