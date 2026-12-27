'use client';

import { useMemo, useState } from 'react';

import { Label } from '@/components/ui/label';
import { formatFixedDe } from '@/components/nodes/formatNumber';
import {
  CalculatorField,
  CalculatorMetricList,
  CalculatorPresetStrip,
  CalculatorResultPanel,
  CalculatorShell,
  SystemVoltageSelect,
} from '@/components/rechner/CalculatorPrimitives';
import {
  SOLAR_BOUNDS,
  isWithinBounds,
  parseCalculatorInput,
  rangeMessage,
} from '@/components/rechner/inputBounds';
import {
  parseSolarSizingQuery,
  serializeSolarSizingQuery,
  useLocationSearch,
  useSyncCalculatorQuery,
} from '@/components/rechner/queryParams';
import { SizingHandoffFooter } from '@/components/rechner/SizingHandoffFooter';
import { SYSTEM_VOLTAGES, allowedVoltageDropFor } from '@/lib/cableSizing';
import { VOLTAGE_DROP_PCT_PLAN_LIMIT } from '@/lib/electrical';
import { DEFAULT_YIELD_KWH_PER_KWP_DAY, type SolarSizingResult, sizeSolarArray } from '@/lib/solarSizing';
import { useAppStore } from '@/lib/store';

/**
 * components/rechner/SolaranlageRechner.tsx — Modulleistung aus Tagesbedarf,
 * Ertrag und Jahreszeit.
 *
 * Die Rechnung steht in `lib/solarSizing.ts` (Rule D). Der Winterfall ist ein
 * eigener Schalter statt einer Randnotiz: Eine Auslegung, die nur im Sommer
 * trägt, ist keine Auslegung — und beides gleichzeitig zu zeigen, macht den
 * Unterschied sichtbar. Feste Mindesthöhe im Ergebnisfeld (CLS = 0).
 */

type State =
  { kind: 'empty' } | { kind: 'invalid'; message: string } | { kind: 'result'; result: SolarSizingResult };

/** „1 Panel à 100 Wp", aber „2 Panels à 100 Wp". */
function panelCountLabel(count: number): string {
  const n = formatFixedDe(count, 0);
  return count === 1 ? `${n} Panel à` : `${n} Panels à`;
}

const ERROR_ID = 'solar-fehler';

const DEFAULT_YIELD_RAW = String(DEFAULT_YIELD_KWH_PER_KWP_DAY).replace('.', ',');

const SOLAR_PRESETS: readonly {
  readonly id: string;
  readonly label: string;
  readonly energyWh: number;
  readonly yieldKwhPerKwpDay: number;
  readonly voltage: string;
  readonly panelWatts: number;
  readonly deratePercent: number;
  readonly winterDesign: boolean;
}[] = [
  {
    id: 'wochenende',
    label: 'Wochenend-Camper (600 Wh · Sommer)',
    energyWh: 600,
    yieldKwhPerKwpDay: DEFAULT_YIELD_KWH_PER_KWP_DAY,
    voltage: '12',
    panelWatts: 100,
    deratePercent: 0,
    winterDesign: false,
  },
  {
    id: 'reisefahrzeug',
    label: 'Reisefahrzeug (1.000 Wh · Sommer)',
    energyWh: 1000,
    yieldKwhPerKwpDay: DEFAULT_YIELD_KWH_PER_KWP_DAY,
    voltage: '12',
    panelWatts: 100,
    deratePercent: 0,
    winterDesign: false,
  },
  {
    id: 'ganzjahr',
    label: 'Ganzjahres-Camper (1.200 Wh · Winter)',
    energyWh: 1200,
    yieldKwhPerKwpDay: DEFAULT_YIELD_KWH_PER_KWP_DAY,
    voltage: '12',
    panelWatts: 200,
    deratePercent: 10,
    winterDesign: true,
  },
];

export function SolaranlageRechner() {
  const search = useLocationSearch();
  const hydrated = useMemo(() => parseSolarSizingQuery(search, SYSTEM_VOLTAGES), [search]);

  const [energyOverride, setEnergyRaw] = useState<string | undefined>(undefined);
  const [yieldOverride, setYieldRaw] = useState<string | undefined>(undefined);
  const [voltageOverride, setVoltage] = useState<string | undefined>(undefined);
  const [panelOverride, setPanelRaw] = useState<string | undefined>(undefined);
  const [derateOverride, setDerateRaw] = useState<string | undefined>(undefined);
  const [winterOverride, setWinter] = useState<boolean | undefined>(undefined);

  const energyRaw = energyOverride ?? hydrated.energyRaw ?? '1000';
  const yieldRaw = yieldOverride ?? hydrated.yieldRaw ?? DEFAULT_YIELD_RAW;
  const voltage = voltageOverride ?? hydrated.voltage ?? '12';
  const panelRaw = panelOverride ?? hydrated.panelRaw ?? '100';
  const derateRaw = derateOverride ?? hydrated.derateRaw ?? '0';
  const winter = winterOverride ?? hydrated.winter ?? false;

  const hasUserEdited =
    energyOverride !== undefined ||
    yieldOverride !== undefined ||
    voltageOverride !== undefined ||
    panelOverride !== undefined ||
    derateOverride !== undefined ||
    winterOverride !== undefined;

  const energy = parseCalculatorInput(energyRaw);
  const yieldPerKwp = parseCalculatorInput(yieldRaw);
  const panelWatts = parseCalculatorInput(panelRaw);
  const derate = parseCalculatorInput(derateRaw) ?? 0;
  const systemVoltageV = Number(voltage);
  const planningDropLimitV = allowedVoltageDropFor(systemVoltageV);

  let state: State;
  if (energyRaw.trim() === '') {
    state = { kind: 'empty' };
  } else if (energy === null || yieldPerKwp === null || panelWatts === null) {
    state = { kind: 'invalid', message: 'Bitte für Bedarf, Ertrag und Panelgröße Zahlen eingeben.' };
  } else if (!isWithinBounds(energy, SOLAR_BOUNDS.energyWh)) {
    state = { kind: 'invalid', message: rangeMessage('Der Tagesbedarf', SOLAR_BOUNDS.energyWh, 'Wh') };
  } else if (!isWithinBounds(yieldPerKwp, SOLAR_BOUNDS.yieldKwhPerKwpDay)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Der spezifische Ertrag', SOLAR_BOUNDS.yieldKwhPerKwpDay, 'kWh/kWp/Tag'),
    };
  } else if (!isWithinBounds(panelWatts, SOLAR_BOUNDS.panelWatts)) {
    state = { kind: 'invalid', message: rangeMessage('Ein Panel', SOLAR_BOUNDS.panelWatts, 'Wp') };
  } else if (!isWithinBounds(derate, SOLAR_BOUNDS.deratePercent)) {
    state = { kind: 'invalid', message: rangeMessage('Der Abschlag', SOLAR_BOUNDS.deratePercent, '%') };
  } else {
    state = {
      kind: 'result',
      result: sizeSolarArray({
        dailyEnergyWh: energy,
        yieldKwhPerKwpDay: yieldPerKwp,
        systemVoltageV,
        panelWatts,
        winterDesign: winter,
        deratePercent: derate,
      }),
    };
  }

  const shareQuery =
    state.kind === 'result' && energy !== null && yieldPerKwp !== null && panelWatts !== null
      ? serializeSolarSizingQuery({
          dailyEnergyWh: energy,
          yieldKwhPerKwpDay: yieldPerKwp,
          systemVoltageV,
          panelWatts,
          deratePercent: derate,
          winterDesign: winter,
        })
      : null;

  useSyncCalculatorQuery(shareQuery, hasUserEdited);

  const isInvalid = state.kind === 'invalid';
  const energyInvalid = isInvalid && (energy === null || !isWithinBounds(energy, SOLAR_BOUNDS.energyWh));
  const yieldInvalid =
    isInvalid && (yieldPerKwp === null || !isWithinBounds(yieldPerKwp, SOLAR_BOUNDS.yieldKwhPerKwpDay));
  const panelInvalid =
    isInvalid && (panelWatts === null || !isWithinBounds(panelWatts, SOLAR_BOUNDS.panelWatts));
  const derateInvalid = isInvalid && !isWithinBounds(derate, SOLAR_BOUNDS.deratePercent);

  return (
    <CalculatorShell
      inputs={
        <>
          <CalculatorPresetStrip
            presets={SOLAR_PRESETS.map((preset) => ({
              id: preset.id,
              label: preset.label,
              active:
                energy === preset.energyWh &&
                yieldPerKwp === preset.yieldKwhPerKwpDay &&
                voltage === preset.voltage &&
                panelWatts === preset.panelWatts &&
                derate === preset.deratePercent &&
                winter === preset.winterDesign,
              onSelect: () => {
                setEnergyRaw(String(preset.energyWh));
                setYieldRaw(String(preset.yieldKwhPerKwpDay).replace('.', ','));
                setVoltage(preset.voltage);
                setPanelRaw(String(preset.panelWatts));
                setDerateRaw(String(preset.deratePercent));
                setWinter(preset.winterDesign);
              },
            }))}
          />

          <CalculatorField
            id="solar-energie"
            label="Tagesbedarf in Wattstunden"
            min={SOLAR_BOUNDS.energyWh.min}
            max={SOLAR_BOUNDS.energyWh.max}
            step="10"
            value={energyRaw}
            onChange={setEnergyRaw}
            invalid={energyInvalid}
            hint="Derselbe Tagesbedarf wie in der Batterieauslegung."
            errorId={ERROR_ID}
            placeholder="z. B. 1000"
          />

          <CalculatorField
            id="solar-ertrag"
            label="Spezifischer Ertrag in kWh je kWp und Tag"
            min={SOLAR_BOUNDS.yieldKwhPerKwpDay.min}
            max={SOLAR_BOUNDS.yieldKwhPerKwpDay.max}
            step="0.1"
            value={yieldRaw}
            onChange={setYieldRaw}
            invalid={yieldInvalid}
            hint={`Standard ${formatFixedDe(DEFAULT_YIELD_KWH_PER_KWP_DAY, 1)} (rund 1 100 kWh/kWp im Jahr). Flache Montage, Ost-West oder Verschattung: Wert senken.`}
            errorId={ERROR_ID}
          />

          <SystemVoltageSelect id="solar-spannung" value={voltage} onChange={setVoltage} />

          <div className="grid grid-cols-2 gap-4">
            <CalculatorField
              id="solar-panel"
              label="Panel in Wp"
              min={SOLAR_BOUNDS.panelWatts.min}
              max={SOLAR_BOUNDS.panelWatts.max}
              step="5"
              value={panelRaw}
              onChange={setPanelRaw}
              invalid={panelInvalid}
              errorId={ERROR_ID}
            />

            <CalculatorField
              id="solar-abschlag"
              label="Abschlag in Prozent"
              min={SOLAR_BOUNDS.deratePercent.min}
              max={SOLAR_BOUNDS.deratePercent.max}
              step="5"
              value={derateRaw}
              onChange={setDerateRaw}
              invalid={derateInvalid}
              errorId={ERROR_ID}
            />
          </div>

          <div className="flex items-center gap-3">
            <input
              id="solar-winter"
              type="checkbox"
              checked={winter}
              onChange={(event) => setWinter(event.target.checked)}
              className="h-5 w-5 border border-control-border"
            />
            <Label htmlFor="solar-winter" className="min-h-11 cursor-pointer">
              Winterfall auslegen (35 % des Sommerertrags)
            </Label>
          </div>
        </>
      }
      result={
        <CalculatorResultPanel
          state={state}
          emptyMessage="Tagesbedarf eintragen — der Rechner nennt Modulleistung, Panelanzahl und den erwarteten Ladestrom."
          errorId={ERROR_ID}
        >
          {state.kind === 'result' && (
            <div className="space-y-4">
              <div>
                <p className="panel-title">Nötige Modulleistung</p>
                <p className="font-mono text-2xl font-semibold text-ink">
                  {formatFixedDe(state.result.recommendedPeakWatts, 0)} Wp
                </p>
                <p className="mt-1 text-base text-ink-soft">
                  {panelCountLabel(state.result.panelCount)} {formatFixedDe(state.result.panelWatts, 0)} Wp ·
                  rechnerisch nötig {formatFixedDe(state.result.requiredPeakWatts, 0)} Wp
                </p>
              </div>

              <CalculatorMetricList
                items={[
                  [
                    'Angesetzter Ertrag',
                    `${formatFixedDe(state.result.effectiveYieldKwhPerKwpDay, 2)} kWh/kWp/Tag`,
                  ],
                  [
                    'Jahreszeit',
                    state.result.seasonFactor === 1
                      ? 'Sommer (100 %)'
                      : `Winter (${formatFixedDe(state.result.seasonFactor * 100, 0)} %)`,
                  ],
                  [
                    `Erwarteter MPPT-Ladestrom (${formatFixedDe(state.result.effectiveChargeVoltageV, 1)} V)`,
                    `${formatFixedDe(state.result.expectedChargeCurrentA, 1)} A`,
                  ],
                  [
                    'Systemspannung · Planungsgrenze',
                    `${formatFixedDe(state.result.systemVoltageV, 0)} V · ${formatFixedDe(planningDropLimitV, 2)} V (${VOLTAGE_DROP_PCT_PLAN_LIMIT} %)`,
                  ],
                  ['Deckung des Tagesbedarfs', `${formatFixedDe(state.result.coverageFactor * 100, 0)} %`],
                ]}
              />

              <p className="caption-xs text-ink-soft">
                Keine Standortprognose: Neigung, Ausrichtung und Schattenwurf sind über den Abschlag
                einzugeben.
              </p>

              <SizingHandoffFooter
                summary={`Übergibt ${formatFixedDe(state.result.recommendedPeakWatts, 0)} Wp (${panelCountLabel(state.result.panelCount)} ${formatFixedDe(state.result.panelWatts, 0)} Wp) an den Schaltplan oder Dach-Planer.`}
                shareQuery={shareQuery ?? ''}
                onTransfer={() => {
                  useAppStore.getState().setSizingHandoff('solar', {
                    recommendedPeakWatts: state.result.recommendedPeakWatts,
                    panelWatts: state.result.panelWatts,
                    panelCount: state.result.panelCount,
                    expectedChargeCurrentA: state.result.expectedChargeCurrentA,
                    winterDesign: winter,
                    updatedAt: Date.now(),
                  });
                }}
                secondaryAction={{
                  label: 'Auf dem Dach planen',
                  href: '/tools/dach/',
                }}
              />
            </div>
          )}
        </CalculatorResultPanel>
      }
    />
  );
}
