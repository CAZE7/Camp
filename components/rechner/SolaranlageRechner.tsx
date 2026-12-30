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
import { useLastValidCalculation } from '@/components/rechner/useLastValidCalculation';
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
import { cn } from '@/lib/utils';

/**
 * components/rechner/SolaranlageRechner.tsx — Modulleistung aus Tagesbedarf,
 * europäischer Reiseregion und Zielmonat (Flachdach) mit optionaler manueller
 * Ertragsvorgabe und 12-Monats-Deckungsübersicht.
 */

interface ValidSnapshot {
  readonly result: SolarSizingResult;
  readonly regionId: SolarRegionId;
  readonly month: SolarMonth;
  readonly planningDropLimitV: number;
  readonly shareQuery: string;
}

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
  const derateParsed = parseCalculatorInput(derateRaw);
  const derate = derateRaw.trim() === '' ? 0 : derateParsed;
  const systemVoltageV = Number(voltage);
  const planningDropLimitV = allowedVoltageDropFor(systemVoltageV);
  const regionProfile = getSolarRegion(regionId);

  const allEmpty = energyRaw.trim() === '' && yieldRaw.trim() === '' && panelRaw.trim() === '';

  const energyError = allEmpty
    ? undefined
    : energy === null
      ? 'Bitte Tagesbedarf (1–20.000 Wh) eingeben.'
      : !isWithinBounds(energy, SOLAR_BOUNDS.energyWh)
        ? rangeMessage('Der Tagesbedarf', SOLAR_BOUNDS.energyWh, 'Wh')
        : undefined;

  const yieldError = allEmpty
    ? undefined
    : yieldPerKwp === null
      ? 'Bitte spezifischen Ertrag (0,1–8 kWh/kWp/Tag) eingeben.'
      : !isWithinBounds(yieldPerKwp, SOLAR_BOUNDS.yieldKwhPerKwpDay)
        ? rangeMessage('Der spezifische Ertrag', SOLAR_BOUNDS.yieldKwhPerKwpDay, 'kWh/kWp/Tag')
        : undefined;

  const panelError = allEmpty
    ? undefined
    : panelWatts === null
      ? 'Bitte Panelgröße (5–600 Wp) eingeben.'
      : !isWithinBounds(panelWatts, SOLAR_BOUNDS.panelWatts)
        ? rangeMessage('Ein Panel', SOLAR_BOUNDS.panelWatts, 'Wp')
        : undefined;

  const derateError = allEmpty
    ? undefined
    : derate === null
      ? 'Bitte Abschlag (0–70 %) eingeben.'
      : !isWithinBounds(derate, SOLAR_BOUNDS.deratePercent)
        ? rangeMessage('Der Abschlag', SOLAR_BOUNDS.deratePercent, '%')
        : undefined;

  const currentValid: ValidSnapshot | null = useMemo(() => {
    if (
      allEmpty ||
      energyError !== undefined ||
      yieldError !== undefined ||
      panelError !== undefined ||
      derateError !== undefined ||
      energy === null ||
      yieldPerKwp === null ||
      panelWatts === null ||
      derate === null
    ) {
      return null;
    }
    return {
      result: sizeSolarArray({
        dailyEnergyWh: energy,
        ...(isManualYieldMode ? { yieldKwhPerKwpDay: yieldPerKwp } : {}),
        regionId,
        month,
        systemVoltageV,
        panelWatts,
        deratePercent: derate,
      }),
      regionId,
      month,
      planningDropLimitV,
      shareQuery: serializeSolarSizingQuery({
        dailyEnergyWh: energy,
        region: regionId,
        month,
        ...(isManualYieldMode ? { yieldKwhPerKwpDay: yieldPerKwp } : {}),
        systemVoltageV,
        panelWatts,
        deratePercent: derate,
        ...(isWinterMonth(month) ? { winterDesign: true } : {}),
      }),
    };
  }, [
    allEmpty,
    derate,
    derateError,
    energy,
    energyError,
    isManualYieldMode,
    month,
    panelError,
    panelWatts,
    planningDropLimitV,
    regionId,
    systemVoltageV,
    yieldError,
    yieldPerKwp,
  ]);

  useSyncCalculatorQuery(currentValid?.shareQuery ?? null, hasUserEdited);

  const { displayedSnapshot, isStale, panelState, preserveLastValid } = useLastValidCalculation({
    allEmpty,
    currentValid,
    invalidMessage:
      energyError ?? yieldError ?? panelError ?? derateError ?? 'Bitte Eingaben vervollständigen.',
  });

  const handleEnergyChange = (next: string) => {
    preserveLastValid();
    setEnergyRaw(next);
  };

  const handleRegionChange = (nextRegion: SolarRegionId) => {
    preserveLastValid();
    setRegionId(nextRegion);
    setYieldOverride(null);
  };

  const handleMonthChange = (nextMonth: SolarMonth) => {
    preserveLastValid();
    setMonth(nextMonth);
    setYieldOverride(null);
  };

  const handleMonthBarSelect = (nextMonth: SolarMonth) => {
    preserveLastValid();
    setMonth(nextMonth);
  };

  const handleYieldChange = (val: string) => {
    preserveLastValid();
    setYieldOverride(val);
  };

  const handleResetYield = () => {
    preserveLastValid();
    setYieldOverride(null);
  };

  const handleVoltageChange = (next: string) => {
    preserveLastValid();
    setVoltage(next);
  };

  const handlePanelChange = (next: string) => {
    preserveLastValid();
    setPanelRaw(next);
  };

  const handleDerateChange = (next: string) => {
    preserveLastValid();
    setDerateRaw(next);
  };

  const selectedEntry =
    displayedSnapshot !== null
      ? displayedSnapshot.result.monthlyCoverage[displayedSnapshot.result.month - 1]
      : undefined;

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
                preserveLastValid();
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
            onChange={handleEnergyChange}
            error={energyError}
            hint="Derselbe Tagesbedarf wie in der Batterieauslegung."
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
              onChange={handleYieldChange}
              error={yieldError}
              hint={
                isManualYieldMode
                  ? `Manueller Ertrag aktiv (überschreibt ${regionProfile.label} · ${MONTH_LABELS_DE[month]}: ${regionalYieldFormatted} kWh/kWp/Tag).`
                  : `Flachdach-Richtwert für ${regionProfile.label} (${regionProfile.latitudeLabel}) im ${MONTH_LABELS_DE[month]}: ${regionalYieldFormatted} kWh/kWp/Tag. Für eigene Annahmen direkt überschreiben.`
              }
            />
            {isManualYieldMode && (
              <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-oxide" data-testid="solar-manual-badge">
                  Manueller Ertrag aktiv
                </span>
                <button
                  type="button"
                  onClick={handleResetYield}
                  className="font-medium text-oxide underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  Regionswert nutzen ({regionalYieldFormatted})
                </button>
              </div>
            )}
          </div>

          <SystemVoltageSelect id="solar-spannung" value={voltage} onChange={handleVoltageChange} />

          <div className="grid grid-cols-2 gap-4">
            <CalculatorField
              id="solar-panel"
              label="Panel in Wp"
              min={SOLAR_BOUNDS.panelWatts.min}
              max={SOLAR_BOUNDS.panelWatts.max}
              step="5"
              value={panelRaw}
              onChange={handlePanelChange}
              error={panelError}
            />

            <CalculatorField
              id="solar-abschlag"
              label="Abschlag in Prozent"
              min={SOLAR_BOUNDS.deratePercent.min}
              max={SOLAR_BOUNDS.deratePercent.max}
              step="5"
              value={derateRaw}
              onChange={handleDerateChange}
              error={derateError}
            />
          </div>
        </>
      }
      result={
        <CalculatorResultPanel
          state={panelState}
          emptyMessage="Tagesbedarf eintragen — der Rechner nennt Modulleistung, Panelanzahl, Ladestrom und die 12-Monats-Deckung."
          errorId={ERROR_ID}
        >
          {displayedSnapshot !== null && (
            <div className="space-y-4">
              {isStale && <CalculatorStaleBanner />}

              <div className={cn('space-y-4', isStale && 'text-ink-soft')}>
                <div>
                  <p className="panel-title">Nötige Modulleistung</p>
                  <p
                    className={cn(
                      'font-mono text-2xl font-semibold tabular-nums',
                      isStale ? 'text-ink-soft' : 'text-ink'
                    )}
                  >
                    {formatFixedDe(displayedSnapshot.result.recommendedPeakWatts, 0)} Wp
                  </p>
                  <p className="mt-1 text-base text-ink-soft">
                    {panelCountLabel(displayedSnapshot.result.panelCount)}{' '}
                    {formatFixedDe(displayedSnapshot.result.panelWatts, 0)} Wp · rechnerisch nötig{' '}
                    {formatFixedDe(displayedSnapshot.result.requiredPeakWatts, 0)} Wp
                  </p>
                  <p
                    className="mt-1 font-mono text-xs text-ink-soft tabular-nums"
                    data-testid="solar-active-assumption"
                  >
                    {formatFixedDe(displayedSnapshot.result.effectiveYieldKwhPerKwpDay, 2)} kWh/kWp/Tag ·{' '}
                    {displayedSnapshot.result.isManualYield
                      ? `Manuell (${displayedSnapshot.result.regionLabel} · ${displayedSnapshot.result.monthLabel})`
                      : `${displayedSnapshot.result.regionLabel} (${displayedSnapshot.result.regionLatitudeLabel}) · ${displayedSnapshot.result.monthLabel} · Flachdach`}
                  </p>
                </div>

                {/* 12-Monats-Deckungsübersicht (Jan–Dez) */}
                <div
                  className={cn('rounded border border-rule/60 bg-accent/50 p-3', isStale && 'opacity-70')}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className={cn('text-xs font-semibold', isStale ? 'text-ink-soft' : 'text-ink')}>
                      Jahresverlauf (Jan–Dez) · {displayedSnapshot.result.regionLabel}
                    </span>
                    <span
                      data-testid="solar-monthly-summary"
                      className={`font-mono text-xs font-medium ${
                        displayedSnapshot.result.monthlyCoverage.some((entry) => entry.isSelfSustaining)
                          ? 'text-moss'
                          : 'text-signal'
                      }`}
                    >
                      {formatAutarkMonthRange(displayedSnapshot.result.monthlyCoverage)}
                    </span>
                  </div>

                  {displayedSnapshot.result.isManualYield && (
                    <p data-testid="solar-manual-chart-note" className="mb-2 text-xs text-ink-soft">
                      Zielmonat manuell (
                      {formatFixedDe(displayedSnapshot.result.effectiveYieldKwhPerKwpDay, 2)} kWh/kWp/Tag) ·
                      übrige Monate: Flachdach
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
                      {displayedSnapshot.result.monthlyCoverage.map((entry) => {
                        const isSelected = entry.month === displayedSnapshot.result.month;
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
                            onClick={() => handleMonthBarSelect(entry.month)}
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
                      className={cn(
                        'mt-2 border-t border-rule/60 pt-2 font-mono text-xs tabular-nums',
                        isStale ? 'text-ink-soft' : 'text-ink'
                      )}
                    >
                      {selectedEntry.monthLabel}
                      {selectedEntry.isManualOverride ? ' (Manuell)' : ''}:{' '}
                      {formatFixedDe(selectedEntry.coverageFactor * 100, 0)} % Deckung ·{' '}
                      {formatFixedDe(selectedEntry.expectedDailyYieldWh, 0)} Wh/Tag
                    </p>
                  )}
                </div>

                <CalculatorMetricList
                  stale={isStale}
                  items={[
                    [
                      'Angesetzter Ertrag',
                      `${formatFixedDe(displayedSnapshot.result.effectiveYieldKwhPerKwpDay, 2)} kWh/kWp/Tag${displayedSnapshot.result.isManualYield ? ' (Manuell)' : ' (Flachdach)'}`,
                    ],
                    [
                      'Region · Zielmonat',
                      `${displayedSnapshot.result.regionLabel} (${displayedSnapshot.result.regionLatitudeLabel}) · ${displayedSnapshot.result.monthLabel}`,
                    ],
                    [
                      `Erwarteter MPPT-Ladestrom (${formatFixedDe(displayedSnapshot.result.effectiveChargeVoltageV, 1)} V)`,
                      `${formatFixedDe(displayedSnapshot.result.expectedChargeCurrentA, 1)} A`,
                    ],
                    [
                      'Systemspannung · Planungsgrenze',
                      `${formatFixedDe(displayedSnapshot.result.systemVoltageV, 0)} V · ${formatFixedDe(displayedSnapshot.planningDropLimitV, 2)} V (${VOLTAGE_DROP_PCT_PLAN_LIMIT} %)`,
                    ],
                    [
                      'Deckung des Tagesbedarfs',
                      `${formatFixedDe(displayedSnapshot.result.coverageFactor * 100, 0)} %`,
                    ],
                  ]}
                />

                <p className="caption-xs text-ink-soft">
                  Horizontale Flachdach-Richtwerte je Region und Monat; Teilverschattung oder Schmutz über den
                  Abschlag eingeben.
                </p>
              </div>

              <SizingHandoffFooter
                summary={`Übergibt ${formatFixedDe(displayedSnapshot.result.recommendedPeakWatts, 0)} Wp (${panelCountLabel(displayedSnapshot.result.panelCount)} ${formatFixedDe(displayedSnapshot.result.panelWatts, 0)} Wp) an den Schaltplan oder Dach-Planer.`}
                shareQuery={displayedSnapshot.shareQuery}
                transferDisabled={isStale}
                onTransfer={() => {
                  if (isStale) return;
                  useAppStore.getState().setSizingHandoff('solar', {
                    recommendedPeakWatts: displayedSnapshot.result.recommendedPeakWatts,
                    panelWatts: displayedSnapshot.result.panelWatts,
                    panelCount: displayedSnapshot.result.panelCount,
                    expectedChargeCurrentA: displayedSnapshot.result.expectedChargeCurrentA,
                    winterDesign: isWinterMonth(displayedSnapshot.month),
                    regionId: displayedSnapshot.regionId,
                    month: displayedSnapshot.month,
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
