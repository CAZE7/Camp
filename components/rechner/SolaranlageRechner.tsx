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
import {
  DEFAULT_SOLAR_REGION_ID,
  DEFAULT_SUMMER_MONTH,
  DEFAULT_WINTER_MONTH,
  formatAutarkMonthRange,
  getMonthlyFlatRoofYield,
  getSolarRegion,
  isWinterMonth,
  MONTH_LABELS_DE,
  SOLAR_MONTHS,
  SOLAR_REGION_IDS,
  SOLAR_REGIONS,
  type SolarMonth,
  type SolarRegionId,
} from '@/lib/solarIrradiance';
import { type SolarSizingResult, sizeSolarArray } from '@/lib/solarSizing';
import { useAppStore } from '@/lib/store';

/**
 * components/rechner/SolaranlageRechner.tsx — Modulleistung aus Tagesbedarf,
 * europäischer Reiseregion und Zielmonat (Flachdach) mit optionaler manueller
 * Ertragsvorgabe und 12-Monats-Deckungsübersicht.
 */

type State =
  { kind: 'empty' } | { kind: 'invalid'; message: string } | { kind: 'result'; result: SolarSizingResult };

/** „1 Panel à 100 Wp", aber „2 Panels à 100 Wp". */
function panelCountLabel(count: number): string {
  const n = formatFixedDe(count, 0);
  return count === 1 ? `${n} Panel à` : `${n} Panels à`;
}

const ERROR_ID = 'solar-fehler';

const SOLAR_PRESETS: readonly {
  readonly id: string;
  readonly label: string;
  readonly energyWh: number;
  readonly regionId: SolarRegionId;
  readonly month: SolarMonth;
  readonly voltage: string;
  readonly panelWatts: number;
  readonly deratePercent: number;
}[] = [
  {
    id: 'wochenende',
    label: 'Wochenend-Camper (600 Wh · Sommer)',
    energyWh: 600,
    regionId: DEFAULT_SOLAR_REGION_ID,
    month: DEFAULT_SUMMER_MONTH,
    voltage: '12',
    panelWatts: 100,
    deratePercent: 0,
  },
  {
    id: 'reisefahrzeug',
    label: 'Reisefahrzeug (1.000 Wh · Sommer)',
    energyWh: 1000,
    regionId: DEFAULT_SOLAR_REGION_ID,
    month: DEFAULT_SUMMER_MONTH,
    voltage: '12',
    panelWatts: 100,
    deratePercent: 0,
  },
  {
    id: 'ganzjahr',
    label: 'Ganzjahres-Camper (1.200 Wh · Winter)',
    energyWh: 1200,
    regionId: DEFAULT_SOLAR_REGION_ID,
    month: DEFAULT_WINTER_MONTH,
    voltage: '12',
    panelWatts: 200,
    deratePercent: 10,
  },
];

export function SolaranlageRechner() {
  const search = useLocationSearch();
  const hydrated = useMemo(() => parseSolarSizingQuery(search, SYSTEM_VOLTAGES, SOLAR_REGION_IDS), [search]);

  const [energyOverride, setEnergyRaw] = useState<string | undefined>(undefined);
  const [regionOverride, setRegionId] = useState<SolarRegionId | undefined>(undefined);
  const [monthOverride, setMonth] = useState<SolarMonth | undefined>(undefined);
  const [yieldOverride, setYieldOverride] = useState<string | null | undefined>(undefined);
  const [voltageOverride, setVoltage] = useState<string | undefined>(undefined);
  const [panelOverride, setPanelRaw] = useState<string | undefined>(undefined);
  const [derateOverride, setDerateRaw] = useState<string | undefined>(undefined);

  const energyRaw = energyOverride ?? hydrated.energyRaw ?? '1000';
  const regionId: SolarRegionId = regionOverride ?? hydrated.region ?? DEFAULT_SOLAR_REGION_ID;
  const month: SolarMonth = monthOverride ?? hydrated.month ?? DEFAULT_SUMMER_MONTH;
  const regionalYield = getMonthlyFlatRoofYield(regionId, month);
  const regionalYieldFormatted = formatFixedDe(regionalYield, 2);

  // `yieldOverride === null` bedeutet: Nutzer hat explizit auf den Regionswert zurückgesetzt.
  const isManualYieldMode =
    yieldOverride !== null && (yieldOverride !== undefined || hydrated.yieldRaw !== undefined);
  const yieldRaw = isManualYieldMode
    ? (yieldOverride ?? hydrated.yieldRaw ?? regionalYieldFormatted)
    : regionalYieldFormatted;

  const voltage = voltageOverride ?? hydrated.voltage ?? '12';
  const panelRaw = panelOverride ?? hydrated.panelRaw ?? '100';
  const derateRaw = derateOverride ?? hydrated.derateRaw ?? '0';

  const hasUserEdited =
    energyOverride !== undefined ||
    regionOverride !== undefined ||
    monthOverride !== undefined ||
    yieldOverride !== undefined ||
    voltageOverride !== undefined ||
    panelOverride !== undefined ||
    derateOverride !== undefined;

  const energy = parseCalculatorInput(energyRaw);
  const yieldPerKwp = parseCalculatorInput(yieldRaw);
  const panelWatts = parseCalculatorInput(panelRaw);
  const derate = parseCalculatorInput(derateRaw) ?? 0;
  const systemVoltageV = Number(voltage);
  const planningDropLimitV = allowedVoltageDropFor(systemVoltageV);
  const regionProfile = getSolarRegion(regionId);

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
        ...(isManualYieldMode ? { yieldKwhPerKwpDay: yieldPerKwp } : {}),
        regionId,
        month,
        systemVoltageV,
        panelWatts,
        deratePercent: derate,
      }),
    };
  }

  const shareQuery =
    state.kind === 'result' && energy !== null && yieldPerKwp !== null && panelWatts !== null
      ? serializeSolarSizingQuery({
          dailyEnergyWh: energy,
          region: regionId,
          month,
          ...(isManualYieldMode ? { yieldKwhPerKwpDay: yieldPerKwp } : {}),
          systemVoltageV,
          panelWatts,
          deratePercent: derate,
          ...(isWinterMonth(month) ? { winterDesign: true } : {}),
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

  const handleRegionChange = (nextRegion: SolarRegionId) => {
    setRegionId(nextRegion);
    setYieldOverride(null);
  };

  const handleMonthChange = (nextMonth: SolarMonth) => {
    setMonth(nextMonth);
    setYieldOverride(null);
  };

  const selectedEntry =
    state.kind === 'result' ? state.result.monthlyCoverage[state.result.month - 1] : undefined;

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
                regionId === preset.regionId &&
                month === preset.month &&
                !isManualYieldMode &&
                voltage === preset.voltage &&
                panelWatts === preset.panelWatts &&
                derate === preset.deratePercent,
              onSelect: () => {
                setEnergyRaw(String(preset.energyWh));
                setRegionId(preset.regionId);
                setMonth(preset.month);
                setYieldOverride(null);
                setVoltage(preset.voltage);
                setPanelRaw(String(preset.panelWatts));
                setDerateRaw(String(preset.deratePercent));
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="solar-region" className="mb-1.5 block text-sm font-medium text-ink">
                Reiseregion (Flachdach)
              </Label>
              <select
                id="solar-region"
                value={regionId}
                onChange={(event) => handleRegionChange(event.target.value as SolarRegionId)}
                className={CALCULATOR_SELECT_CLASS}
              >
                {SOLAR_REGIONS.map((region) => (
                  <option key={region.id} value={region.id}>
                    {region.label} ({region.latitudeLabel})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <Label htmlFor="solar-monat" className="mb-1.5 block text-sm font-medium text-ink">
                Zielmonat
              </Label>
              <select
                id="solar-monat"
                value={String(month)}
                onChange={(event) => handleMonthChange(Number(event.target.value) as SolarMonth)}
                className={CALCULATOR_SELECT_CLASS}
              >
                {SOLAR_MONTHS.map((m) => (
                  <option key={m} value={String(m)}>
                    {MONTH_LABELS_DE[m]} ({formatFixedDe(getMonthlyFlatRoofYield(regionId, m), 2)}{' '}
                    kWh/kWp/Tag)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <CalculatorField
              id="solar-ertrag"
              label="Spezifischer Ertrag in kWh je kWp und Tag"
              min={SOLAR_BOUNDS.yieldKwhPerKwpDay.min}
              max={SOLAR_BOUNDS.yieldKwhPerKwpDay.max}
              step="0.1"
              value={yieldRaw}
              onChange={(val) => setYieldOverride(val)}
              invalid={yieldInvalid}
              hint={
                isManualYieldMode
                  ? `Manueller Ertrag aktiv (überschreibt ${regionProfile.label} · ${MONTH_LABELS_DE[month]}: ${regionalYieldFormatted} kWh/kWp/Tag).`
                  : `Flachdach-Richtwert für ${regionProfile.label} (${regionProfile.latitudeLabel}) im ${MONTH_LABELS_DE[month]}: ${regionalYieldFormatted} kWh/kWp/Tag. Für eigene Annahmen direkt überschreiben.`
              }
              errorId={ERROR_ID}
            />
            {isManualYieldMode && (
              <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-oxide" data-testid="solar-manual-badge">
                  Manueller Ertrag aktiv
                </span>
                <button
                  type="button"
                  onClick={() => setYieldOverride(null)}
                  className="font-medium text-oxide underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  Regionswert nutzen ({regionalYieldFormatted})
                </button>
              </div>
            )}
          </div>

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
        </>
      }
      result={
        <CalculatorResultPanel
          state={state}
          emptyMessage="Tagesbedarf eintragen — der Rechner nennt Modulleistung, Panelanzahl, Ladestrom und die 12-Monats-Deckung."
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
                <p
                  className="mt-1 font-mono text-xs text-ink-soft tabular-nums"
                  data-testid="solar-active-assumption"
                >
                  {formatFixedDe(state.result.effectiveYieldKwhPerKwpDay, 2)} kWh/kWp/Tag ·{' '}
                  {state.result.isManualYield
                    ? `Manuell (${state.result.regionLabel} · ${state.result.monthLabel})`
                    : `${state.result.regionLabel} (${state.result.regionLatitudeLabel}) · ${state.result.monthLabel} · Flachdach`}
                </p>
              </div>

              {/* 12-Monats-Deckungsübersicht (Jan–Dez) */}
              <div className="rounded border border-rule/60 bg-accent/50 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">
                    Jahresverlauf (Jan–Dez) · {state.result.regionLabel}
                  </span>
                  <span
                    data-testid="solar-monthly-summary"
                    className={`font-mono text-xs font-medium ${
                      state.result.monthlyCoverage.some((entry) => entry.isSelfSustaining)
                        ? 'text-moss'
                        : 'text-signal'
                    }`}
                  >
                    {formatAutarkMonthRange(state.result.monthlyCoverage)}
                  </span>
                </div>

                {state.result.isManualYield && (
                  <p data-testid="solar-manual-chart-note" className="mb-2 text-xs text-ink-soft">
                    Zielmonat manuell ({formatFixedDe(state.result.effectiveYieldKwhPerKwpDay, 2)}{' '}
                    kWh/kWp/Tag) · übrige Monate: Flachdach
                  </p>
                )}

                <div className="max-w-full overflow-x-auto pb-1">
                  <div
                    data-testid="solar-monthly-coverage"
                    role="group"
                    aria-label="Monatliche Deckung Januar bis Dezember"
                    className="relative grid h-24 min-w-max grid-cols-[repeat(12,minmax(24px,1fr))] items-end gap-1 px-0.5 pt-3 pb-1"
                  >
                    <div
                      style={{ bottom: '49px' }}
                      className="pointer-events-none absolute right-0 left-0 z-20 flex justify-end border-t border-dashed border-ink-soft/60"
                    >
                      <span className="-mt-2 bg-surface-raised px-1 font-mono text-[10px] leading-none text-ink-soft tabular-nums">
                        100 %
                      </span>
                    </div>
                    {state.result.monthlyCoverage.map((entry) => {
                      const isSelected = entry.month === state.result.month;
                      const clampedCoverage = Math.min(1.6, entry.coverageFactor);
                      const heightPx = Math.max(4, Math.round((clampedCoverage / 1.6) * 56));
                      const coveragePct = formatFixedDe(entry.coverageFactor * 100, 0);
                      return (
                        <button
                          key={entry.month}
                          type="button"
                          data-month={entry.month}
                          data-status={entry.isSelfSustaining ? 'self_sustaining' : 'deficit'}
                          data-manual={entry.isManualOverride ? 'true' : undefined}
                          aria-pressed={isSelected}
                          aria-label={`${entry.monthLabel}: ${coveragePct} % Deckung, ${formatFixedDe(entry.effectiveYieldKwhPerKwpDay, 2)} kWh/kWp/Tag, ${entry.isSelfSustaining ? 'gedeckt' : 'Defizit'}`}
                          title={`${entry.monthLabel}: ${coveragePct} % Deckung (${formatFixedDe(entry.expectedDailyYieldWh, 0)} Wh/Tag)`}
                          onClick={() => setMonth(entry.month)}
                          className="group z-10 flex h-full min-h-6 w-full min-w-6! flex-col items-center justify-end gap-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        >
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 shrink-0 ${isSelected ? 'bg-oxide' : 'bg-transparent'}`}
                          />
                          <div
                            style={{ height: `${heightPx}px` }}
                            className={`w-full rounded-t-[2px] transition-opacity group-hover:opacity-85 ${
                              entry.isSelfSustaining ? 'bg-moss' : 'bg-signal'
                            } ${isSelected ? 'ring-2 ring-oxide ring-offset-1 ring-offset-surface-panel' : ''}`}
                          />
                          <span
                            className={`font-mono text-[10px] leading-none ${
                              isSelected ? 'font-semibold text-oxide' : 'text-ink-soft'
                            }`}
                          >
                            {entry.monthInitial}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {selectedEntry && (
                  <p
                    data-testid="solar-selected-month-readout"
                    className="mt-2 border-t border-rule/60 pt-2 font-mono text-xs text-ink tabular-nums"
                  >
                    {selectedEntry.monthLabel}
                    {selectedEntry.isManualOverride ? ' (Manuell)' : ''}:{' '}
                    {formatFixedDe(selectedEntry.coverageFactor * 100, 0)} % Deckung ·{' '}
                    {formatFixedDe(selectedEntry.expectedDailyYieldWh, 0)} Wh/Tag
                  </p>
                )}
              </div>

              <CalculatorMetricList
                items={[
                  [
                    'Angesetzter Ertrag',
                    `${formatFixedDe(state.result.effectiveYieldKwhPerKwpDay, 2)} kWh/kWp/Tag${state.result.isManualYield ? ' (Manuell)' : ' (Flachdach)'}`,
                  ],
                  [
                    'Region · Zielmonat',
                    `${state.result.regionLabel} (${state.result.regionLatitudeLabel}) · ${state.result.monthLabel}`,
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
                Horizontale Flachdach-Richtwerte je Region und Monat; Teilverschattung oder Schmutz über den
                Abschlag eingeben.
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
                    winterDesign: isWinterMonth(month),
                    regionId,
                    month,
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
