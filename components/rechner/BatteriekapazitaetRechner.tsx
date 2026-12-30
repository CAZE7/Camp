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
  CalculatorStaleBanner,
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
import { useLastValidCalculation } from '@/components/rechner/useLastValidCalculation';
import {
  BATTERY_CHEMISTRIES,
  type BatteryChemistry,
  type BatterySizingResult,
  sizeBattery,
} from '@/lib/batterySizing';
import { SYSTEM_VOLTAGES, allowedVoltageDropFor } from '@/lib/cableSizing';
import { VOLTAGE_DROP_PCT_PLAN_LIMIT } from '@/lib/electrical';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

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

interface ValidSnapshot {
  readonly result: BatterySizingResult;
  readonly energy: number;
  readonly days: number;
  readonly voltage: string;
  readonly systemVoltageV: number;
  readonly planningDropLimitV: number;
  readonly chemistry: BatteryChemistry;
  readonly shareQuery: string;
}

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
  const reserveParsed = parseCalculatorInput(reserveRaw);
  const reserve = reserveRaw.trim() === '' ? 0 : reserveParsed;
  const systemVoltageV = Number(voltage);
  const planningDropLimitV = allowedVoltageDropFor(systemVoltageV);

  const allEmpty = energyRaw.trim() === '' && daysRaw.trim() === '';

  const energyError = allEmpty
    ? undefined
    : energy === null
      ? 'Bitte Tagesbedarf (1–20.000 Wh) eingeben.'
      : !isWithinBounds(energy, BATTERY_BOUNDS.energyWh)
        ? rangeMessage('Der Tagesbedarf', BATTERY_BOUNDS.energyWh, 'Wh')
        : undefined;

  const daysError = allEmpty
    ? undefined
    : days === null
      ? 'Bitte autarke Tage (0,5–14) eingeben.'
      : !isWithinBounds(days, BATTERY_BOUNDS.autonomyDays)
        ? rangeMessage('Die Zahl autarker Tage', BATTERY_BOUNDS.autonomyDays)
        : undefined;

  const reserveError = allEmpty
    ? undefined
    : reserve === null
      ? 'Bitte Reservezuschlag (0–50 %) eingeben.'
      : !isWithinBounds(reserve, BATTERY_BOUNDS.reservePercent)
        ? rangeMessage('Der Reservezuschlag', BATTERY_BOUNDS.reservePercent, '%')
        : undefined;

  const currentValid: ValidSnapshot | null = useMemo(() => {
    if (
      allEmpty ||
      energyError !== undefined ||
      daysError !== undefined ||
      reserveError !== undefined ||
      energy === null ||
      days === null ||
      reserve === null
    ) {
      return null;
    }
    return {
      result: sizeBattery({
        dailyEnergyWh: energy,
        autonomyDays: days,
        systemVoltageV,
        chemistry,
        reservePercent: reserve,
      }),
      energy,
      days,
      voltage,
      systemVoltageV,
      planningDropLimitV,
      chemistry,
      shareQuery: serializeBatterySizingQuery({
        dailyEnergyWh: energy,
        autonomyDays: days,
        systemVoltageV,
        chemistry,
        reservePercent: reserve,
      }),
    };
  }, [
    allEmpty,
    chemistry,
    days,
    daysError,
    energy,
    energyError,
    planningDropLimitV,
    reserve,
    reserveError,
    systemVoltageV,
    voltage,
  ]);

  useSyncCalculatorQuery(currentValid?.shareQuery ?? null, hasUserEdited);

  const { displayedSnapshot, isStale, panelState, preserveLastValid } = useLastValidCalculation({
    allEmpty,
    currentValid,
    invalidMessage: energyError ?? daysError ?? reserveError ?? 'Bitte Eingaben vervollständigen.',
  });

  const handleEnergyChange = (next: string) => {
    preserveLastValid();
    setEnergyRaw(next);
  };

  const handleDaysChange = (next: string) => {
    preserveLastValid();
    setDaysRaw(next);
  };

  const handleVoltageChange = (next: string) => {
    preserveLastValid();
    setVoltage(next);
  };

  const handleChemistryChange = (next: BatteryChemistry) => {
    preserveLastValid();
    setChemistry(next);
  };

  const handleReserveChange = (next: string) => {
    preserveLastValid();
    setReserveRaw(next);
  };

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
                preserveLastValid();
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
            onChange={handleEnergyChange}
            error={energyError}
            hint="Summe aus Leistung × Nutzungsdauer aller Verbraucher an einem Tag."
            placeholder="z. B. 1000"
          />

          <CalculatorField
            id="batterie-tage"
            label="Autarke Tage ohne Ladung"
            min={BATTERY_BOUNDS.autonomyDays.min}
            max={BATTERY_BOUNDS.autonomyDays.max}
            step="0.5"
            value={daysRaw}
            onChange={handleDaysChange}
            error={daysError}
            hint="Wochenende etwa 1 Tag, Reisefahrzeug mit Solar 2 bis 3 Tage."
            placeholder="z. B. 1"
          />

          <div className="grid grid-cols-2 gap-4">
            <SystemVoltageSelect id="batterie-spannung" value={voltage} onChange={handleVoltageChange} />

            <div className="space-y-2">
              <Label htmlFor="batterie-chemie">Chemie</Label>
              <select
                id="batterie-chemie"
                value={chemistry}
                onChange={(event) => handleChemistryChange(event.target.value as BatteryChemistry)}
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
            onChange={handleReserveChange}
            error={reserveError}
            hint="Standard 0: Das Modell kennt keine Alterung — die Reserve ist deine Entscheidung, nicht seine."
          />
        </>
      }
      result={
        <CalculatorResultPanel
          state={panelState}
          emptyMessage="Tagesbedarf eintragen — der Rechner nennt die nötige Nennkapazität, die nutzbare Kapazität bei Nennlast und den Ladestrom für ein Ladefenster von 5 Stunden."
          errorId={ERROR_ID}
        >
          {displayedSnapshot !== null && (
            <div className="space-y-4">
              {isStale && <CalculatorStaleBanner />}

              <div className={cn('space-y-4', isStale && 'text-ink-soft')}>
                <div>
                  <p className="panel-title">Empfohlene Nennkapazität</p>
                  <p
                    className={cn(
                      'font-mono text-2xl font-semibold tabular-nums',
                      isStale ? 'text-ink-soft' : 'text-ink'
                    )}
                  >
                    {formatFixedDe(displayedSnapshot.result.recommendedNominalAh, 0)} Ah
                  </p>
                  <p className="mt-1 text-base text-ink-soft">
                    Rechnerisch nötig: {formatFixedDe(displayedSnapshot.result.requiredNominalAh, 1)} Ah ·
                    Entladetiefe {formatFixedDe(displayedSnapshot.result.dodFraction * 100, 0)} %
                  </p>
                </div>

                <CalculatorMetricList
                  stale={isStale}
                  items={[
                    [
                      'Nutzbar bei Nennlast',
                      `${formatFixedDe(displayedSnapshot.result.usableAhOfRecommendation, 1)} Ah`,
                    ],
                    [
                      'Peukert-Faktor',
                      `${formatFixedDe(displayedSnapshot.result.peukertFactor, 3)} (k = ${formatFixedDe(displayedSnapshot.result.peukertExponent, 2)})`,
                    ],
                    [
                      'Ladestrom (5 h Ladefenster)',
                      `${formatFixedDe(displayedSnapshot.result.chargeCurrentA, 1)} A`,
                    ],
                    [
                      'Systemspannung · Planungsgrenze',
                      `${formatFixedDe(displayedSnapshot.systemVoltageV, 0)} V · ${formatFixedDe(displayedSnapshot.planningDropLimitV, 2)} V (${VOLTAGE_DROP_PCT_PLAN_LIMIT} %)`,
                    ],
                  ]}
                />

                {!displayedSnapshot.result.sufficient && (
                  <p className="text-base text-signal">
                    Der Peukert-Faktor drückt die nutzbare Kapazität unter den Tagesbedarf — nächste Baugröße
                    wählen oder den Bedarf senken.
                  </p>
                )}

                <p className="caption-xs text-ink-soft">
                  Ergebnis ohne Alterungs- und Temperaturmodell; die Reserve ist oben einstellbar.
                </p>
              </div>

              <SizingHandoffFooter
                summary={`Übergibt ${formatFixedDe(displayedSnapshot.result.recommendedNominalAh, 0)} Ah (${CHEMISTRY_LABEL[displayedSnapshot.chemistry]}, ${displayedSnapshot.voltage} V) an den Schaltplan.`}
                shareQuery={displayedSnapshot.shareQuery}
                transferDisabled={isStale}
                onTransfer={() => {
                  if (isStale) return;
                  useAppStore.getState().setSizingHandoff('battery', {
                    recommendedNominalAh: displayedSnapshot.result.recommendedNominalAh,
                    chemistry: displayedSnapshot.chemistry,
                    systemVoltageV: displayedSnapshot.systemVoltageV,
                    chargeCurrentA: displayedSnapshot.result.chargeCurrentA,
                    dailyEnergyWh: displayedSnapshot.energy,
                    autonomyDays: displayedSnapshot.days,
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
