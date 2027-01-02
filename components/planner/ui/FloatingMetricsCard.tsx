import { useId, useRef, useState } from 'react';
import type { Edge, Node } from '@xyflow/react';
import type { PlannerState } from '../../../store/slices/types';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { useAppStore } from '../../../lib/store';
import { useDashboardMetrics } from '../hooks/useDashboardMetrics';
import { useRevisionGatedSnapshot } from '../hooks/useRevisionGatedSnapshot';
import { useShallow } from 'zustand/react/shallow';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { AUTARKY_NOT_CALCULATED } from '../utils/autarky';
import { normalizeDisplayVoltage } from '../utils/systemVoltageLabel';
import { formatFixedComma } from '../../nodes/formatNumber';
import { DecimalInput } from '../../ui/DecimalInput';
import { useUnmountFocusHandoff } from '../../ui/useUnmountFocusHandoff';
import {
  calculateEnergyBalance,
  MANUAL_YIELD_MAX_KWH_PER_KWP_DAY,
  MANUAL_YIELD_MIN_KWH_PER_KWP_DAY,
  type EnergyBalanceResult,
} from '../../../lib/energyBalance';
import { useDismissableLayer } from './useDismissableLayer';
import {
  DEFAULT_SOLAR_REGION_ID,
  defaultMonthForSeason,
  formatAutarkMonthRange,
  SOLAR_REGIONS,
  type SolarMonth,
  type SolarRegionId,
} from '../../../lib/solarIrradiance';

const EMPTY_NODES: Node[] = [];
const EMPTY_EDGES: Edge[] = [];

function readElectricGraphSnapshot(state: PlannerState) {
  return {
    nodes: state.nodes ?? EMPTY_NODES,
    edges: state.edges ?? EMPTY_EDGES,
  };
}

function selectHasNodes(state: PlannerState): boolean {
  return (state.nodes?.length ?? 0) > 0;
}

export function useEnergyBalanceState() {
  const [fallbackRegionId, setFallbackRegionId] = useState<SolarRegionId>(DEFAULT_SOLAR_REGION_ID);
  const [fallbackMonth, setFallbackMonth] = useState<SolarMonth | null>(null);
  const [fallbackManualYieldOpen, setFallbackManualYieldOpen] = useState(false);
  const [fallbackManualYieldInput, setFallbackManualYieldInput] = useState('');
  const [fallbackDrivingHoursOverride, setFallbackDrivingHoursOverride] = useState<number | undefined>(
    undefined
  );
  const [fallbackShoreEnabled, setFallbackShoreEnabled] = useState(false);
  const [fallbackShoreHoursOverride, setFallbackShoreHoursOverride] = useState<number | undefined>(undefined);

  const {
    snapshot: { nodes, edges },
    revision: electricalRevision,
  } = useRevisionGatedSnapshot('electricalRevision', readElectricGraphSnapshot, selectHasNodes);
  const hasNodes = nodes.length > 0;

  const {
    waterNodes,
    season,
    viewMode,
    storeRegionId,
    setStoreRegionId,
    storeMonth,
    setStoreMonth,
    storeManualYieldOpen,
    setStoreManualYieldOpen,
    storeManualYieldInput,
    setStoreManualYieldInput,
    storeDrivingHoursOverride,
    setStoreDrivingHoursOverride,
    storeShoreEnabled,
    setStoreShoreEnabled,
    storeShoreHoursOverride,
    setStoreShoreHoursOverride,
  } = usePlannerStore(
    useShallow((state) => ({
      waterNodes: state.waterNodes,
      season: state.season,
      viewMode: state.viewMode,
      storeRegionId: state.energyBalanceRegionId,
      setStoreRegionId: state.setEnergyBalanceRegionId,
      storeMonth: state.energyBalanceMonth,
      setStoreMonth: state.setEnergyBalanceMonth,
      storeManualYieldOpen: state.energyBalanceManualYieldOpen,
      setStoreManualYieldOpen: state.setEnergyBalanceManualYieldOpen,
      storeManualYieldInput: state.energyBalanceManualYieldInput,
      setStoreManualYieldInput: state.setEnergyBalanceManualYieldInput,
      storeDrivingHoursOverride: state.energyBalanceDrivingHoursOverride,
      setStoreDrivingHoursOverride: state.setEnergyBalanceDrivingHoursOverride,
      storeShoreEnabled: state.energyBalanceShoreEnabled,
      setStoreShoreEnabled: state.setEnergyBalanceShoreEnabled,
      storeShoreHoursOverride: state.energyBalanceShoreHoursOverride,
      setStoreShoreHoursOverride: state.setEnergyBalanceShoreHoursOverride,
    }))
  );
  const calculatedSolarWatts = useAppStore((state) => state.calculatedSolarWatts) ?? 0;

  // In Produktion sind die Store-Setter immer vorhanden; der Fallback greift nur
  // für isolierte Unit-Tests, die `usePlannerStore` partiell mocken.
  const hasStoreOverrides = typeof setStoreRegionId === 'function' && typeof setStoreMonth === 'function';
  const activeRegionId: SolarRegionId = hasStoreOverrides
    ? (storeRegionId ?? DEFAULT_SOLAR_REGION_ID)
    : fallbackRegionId;
  const setSelectedRegionId = hasStoreOverrides ? setStoreRegionId : setFallbackRegionId;
  const selectedMonth: SolarMonth | null = hasStoreOverrides ? (storeMonth ?? null) : fallbackMonth;
  const setSelectedMonth = hasStoreOverrides ? setStoreMonth : setFallbackMonth;
  const manualYieldOpen = hasStoreOverrides ? Boolean(storeManualYieldOpen) : fallbackManualYieldOpen;
  const setManualYieldOpen = hasStoreOverrides ? setStoreManualYieldOpen : setFallbackManualYieldOpen;
  const manualYieldInput = hasStoreOverrides ? (storeManualYieldInput ?? '') : fallbackManualYieldInput;
  const setManualYieldInput = hasStoreOverrides ? setStoreManualYieldInput : setFallbackManualYieldInput;
  const drivingHoursOverride = hasStoreOverrides ? storeDrivingHoursOverride : fallbackDrivingHoursOverride;
  const setDrivingHoursOverride = hasStoreOverrides
    ? setStoreDrivingHoursOverride
    : setFallbackDrivingHoursOverride;
  const shoreEnabled = hasStoreOverrides ? Boolean(storeShoreEnabled) : fallbackShoreEnabled;
  const setShoreEnabled = hasStoreOverrides ? setStoreShoreEnabled : setFallbackShoreEnabled;
  const shoreHoursOverride = hasStoreOverrides ? storeShoreHoursOverride : fallbackShoreHoursOverride;
  const setShoreHoursOverride = hasStoreOverrides
    ? setStoreShoreHoursOverride
    : setFallbackShoreHoursOverride;

  const activeMonth: SolarMonth = selectedMonth ?? defaultMonthForSeason(season);
  const parsedManualYield =
    manualYieldOpen && manualYieldInput.trim() !== ''
      ? Number(manualYieldInput.replace(',', '.'))
      : undefined;
  const manualYieldKwhPerKwpDay =
    parsedManualYield !== undefined &&
    Number.isFinite(parsedManualYield) &&
    parsedManualYield >= MANUAL_YIELD_MIN_KWH_PER_KWP_DAY &&
    parsedManualYield <= MANUAL_YIELD_MAX_KWH_PER_KWP_DAY
      ? parsedManualYield
      : undefined;

  const metrics = useDashboardMetrics(
    nodes,
    edges,
    season,
    calculatedSolarWatts,
    {
      regionId: activeRegionId,
      month: activeMonth,
      manualYieldKwhPerKwpDay,
      drivingHoursOverride,
      shoreChargingEnabled: shoreEnabled,
      shoreHoursOverride: shoreEnabled ? shoreHoursOverride : 0,
    },
    waterNodes,
    { electricalRevision }
  );

  // Fallback für Unit-Tests, die useDashboardMetrics ohne energyBalance mocken.
  const balance: EnergyBalanceResult =
    metrics.energyBalance ??
    calculateEnergyBalance({
      nodes,
      edges,
      waterNodes,
      systemVoltage: metrics.systemVoltage ?? 12.8,
      calculatedSolarWatts,
      scenario: {
        regionId: activeRegionId,
        month: activeMonth,
        manualYieldKwhPerKwpDay,
        drivingHoursOverride,
        shoreChargingEnabled: shoreEnabled,
        shoreHoursOverride: shoreEnabled ? shoreHoursOverride : 0,
      },
    });

  const displayedConsumptionAh =
    metrics.energyBalance !== undefined
      ? balance.consumption.totalAh
      : balance.consumption.totalAh > 0
        ? balance.consumption.totalAh
        : (metrics.dailyConsumptionAh ?? 0);
  const displayedConsumptionWh =
    metrics.energyBalance !== undefined
      ? balance.consumption.totalWh
      : displayedConsumptionAh * balance.assumptions.systemVoltage;

  const isConsumptionZero =
    metrics.autarkyStr === AUTARKY_NOT_CALCULATED ||
    (metrics.dailyConsumptionAh ?? 0) <= 0 ||
    (displayedConsumptionAh <= 0 && balance.status === 'no_consumption');

  const displayDrivingHours = drivingHoursOverride ?? balance.assumptions.drivingHours;
  const displayShoreHours = shoreEnabled ? (shoreHoursOverride ?? balance.assumptions.shoreHours) : 0;

  return {
    nodes,
    hasNodes,
    season,
    viewMode,
    calculatedSolarWatts,
    metrics,
    balance,
    activeRegionId,
    setSelectedRegionId,
    activeMonth,
    selectedMonth,
    setSelectedMonth,
    manualYieldOpen,
    setManualYieldOpen,
    manualYieldInput,
    setManualYieldInput,
    manualYieldKwhPerKwpDay,
    displayDrivingHours,
    setDrivingHoursOverride,
    shoreEnabled,
    setShoreEnabled,
    shoreHoursOverride,
    displayShoreHours,
    setShoreHoursOverride,
    displayedConsumptionAh,
    displayedConsumptionWh,
    isConsumptionZero,
  };
}

export type EnergyBalanceState = ReturnType<typeof useEnergyBalanceState>;

export function EnergyBalanceView({
  state,
  showHeading = true,
}: {
  state: EnergyBalanceState;
  showHeading?: boolean;
}) {
  const [assumptionsOpen, setAssumptionsOpen] = useState(false);
  const manualYieldPanelId = useId();
  const manualYieldErrorId = useId();
  const assumptionsPanelId = useId();
  const regionSelectRef = useRef<HTMLSelectElement>(null);
  const monthButtonRefs = useRef<Partial<Record<SolarMonth, HTMLButtonElement | null>>>({});
  const shoreHoursInputRef = useRef<HTMLInputElement>(null);

  const {
    calculatedSolarWatts,
    metrics,
    balance,
    activeRegionId,
    setSelectedRegionId,
    activeMonth,
    selectedMonth,
    setSelectedMonth,
    manualYieldOpen,
    setManualYieldOpen,
    manualYieldInput,
    setManualYieldInput,
    manualYieldKwhPerKwpDay,
    displayDrivingHours,
    setDrivingHoursOverride,
    shoreEnabled,
    setShoreEnabled,
    shoreHoursOverride,
    displayShoreHours,
    setShoreHoursOverride,
    displayedConsumptionAh,
    displayedConsumptionWh,
    isConsumptionZero,
  } = state;

  const dcVoltageLabel = normalizeDisplayVoltage(balance.assumptions.systemVoltage);
  const isManualYieldInvalid = manualYieldInput.trim() !== '' && manualYieldKwhPerKwpDay === undefined;

  const { triggerRef: unpinMonthButtonRef, wrapAction: wrapUnpinMonthAction } =
    useUnmountFocusHandoff<HTMLButtonElement>({
      visible: selectedMonth !== null,
      resolveReturnFocus: () => monthButtonRefs.current[activeMonth] ?? regionSelectRef.current,
    });

  const { triggerRef: resetShoreHoursButtonRef, wrapAction: wrapResetShoreHoursAction } =
    useUnmountFocusHandoff<HTMLButtonElement>({
      visible: shoreEnabled && shoreHoursOverride !== undefined,
      resolveReturnFocus: () => shoreHoursInputRef.current,
    });

  const scenarioLabel = balance.assumptions.isManualYield
    ? 'Manuell'
    : `${balance.assumptions.monthLabel} ${balance.assumptions.regionLabel}`;
  const statusParts = [
    `Szenario ${scenarioLabel}`,
    isConsumptionZero
      ? AUTARKY_NOT_CALCULATED
      : balance.status === 'self_sustaining'
        ? `Netto-Bilanz +${formatFixedComma(balance.netBalanceAh, 1)} Ah pro Tag, Autarkie selbsttragend`
        : `Netto-Bilanz −${formatFixedComma(Math.abs(balance.netBalanceAh), 1)} Ah pro Tag, Autarkie ${formatFixedComma(balance.netAutonomyDays ?? 0, 1)} Tage`,
  ];
  if (!isConsumptionZero && balance.firstDodBreachDay !== null) {
    statusParts.push(
      `Entladegrenze (${balance.assumptions.dodFloorPercent} % Ladezustand) erreicht an Tag ${balance.firstDodBreachDay}`
    );
  }
  const statusSummary = `${statusParts.join('. ')}.`;
  const [initialStatusSummary] = useState(statusSummary);
  const [hasStatusChanged, setHasStatusChanged] = useState(false);
  if (!hasStatusChanged && statusSummary !== initialStatusSummary) {
    setHasStatusChanged(true);
  }

  const drivingHoursValueText = `${formatFixedComma(displayDrivingHours, 1)} Stunden pro Tag`;
  const shoreHoursValueText =
    shoreEnabled && shoreHoursOverride === undefined
      ? `${formatFixedComma(displayShoreHours, 1)} Stunden pro Tag, Gerätewert`
      : `${formatFixedComma(displayShoreHours, 1)} Stunden pro Tag`;

  const fiveDaySocPoints = balance.fiveDaySoc
    .map((point) => `Tag ${point.day}: ${Math.round(point.endOfDaySocPercent)} %`)
    .join(', ');
  const fiveDaySocBreachSuffix =
    balance.firstDodBreachDay !== null
      ? ` Entladegrenze erstmals unterschritten an Tag ${balance.firstDodBreachDay}.`
      : '';
  const fiveDaySocAriaLabel = `5-Tage-Verlauf Ladezustand: ${fiveDaySocPoints}. Entladegrenze ${balance.assumptions.dodFloorPercent} %.${fiveDaySocBreachSuffix}`;

  const barMaxHeightPx = 26;
  const dodLineBottomPx = Math.round(14 + (balance.assumptions.dodFloorPercent / 100) * barMaxHeightPx);

  const monthlyBarMaxPx = 48;
  const useYieldScale =
    isConsumptionZero || balance.monthlyAutonomy.every((entry) => entry.dailyRechargeAh <= 0);
  const maxMonthlyMetric = Math.max(
    ...balance.monthlyAutonomy.map((entry) =>
      useYieldScale ? entry.yieldKwhPerKwpDay : Math.max(entry.dailyRechargeAh, entry.dailyConsumptionAh)
    ),
    0.01
  );
  const consumptionThresholdBottomPx =
    !useYieldScale && balance.consumption.totalAh > 0
      ? Math.round(16 + (balance.consumption.totalAh / maxMonthlyMetric) * monthlyBarMaxPx)
      : null;
  const autarkSummaryText = isConsumptionZero
    ? 'Ohne Verbrauch'
    : formatAutarkMonthRange(balance.monthlyAutonomy);
  const hasAnyAutarkMonth =
    !isConsumptionZero && balance.monthlyAutonomy.some((entry) => entry.isSelfSustaining);

  return (
    <>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {hasStatusChanged ? statusSummary : ''}
      </div>

      {/* 1. Header & Europäische Reiseregion */}
      <div>
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          {showHeading ? (
            <h2 className="text-sm font-semibold text-ink">Energiebilanz</h2>
          ) : (
            <span className="text-xs font-semibold tracking-wide text-ink-soft uppercase">
              Solarertrag &amp; Szenario
            </span>
          )}
          <span className="font-mono text-xs text-ink-soft tabular-nums">
            {formatFixedComma(balance.assumptions.systemVoltage, 1)} V System
          </span>
        </div>

        <div className="mb-1 flex items-center justify-between gap-2">
          <label htmlFor="eb-region-select" className="text-xs font-medium text-ink-soft">
            Reiseregion
          </label>
          <button
            type="button"
            aria-expanded={manualYieldOpen}
            aria-controls={manualYieldPanelId}
            onClick={() => setManualYieldOpen((open) => !open)}
            className="min-h-6 shrink-0 rounded px-1.5 py-0.5 text-xs font-medium text-oxide underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {manualYieldOpen ? 'Region' : 'Manuell'}
          </button>
        </div>

        <select
          ref={regionSelectRef}
          id="eb-region-select"
          value={activeRegionId}
          onChange={(event) => {
            setSelectedRegionId(event.target.value as SolarRegionId);
            setManualYieldOpen(false);
          }}
          className="w-full rounded border border-control-border bg-surface-panel px-2 py-1.5 text-xs text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {SOLAR_REGIONS.map((region) => (
            <option key={region.id} value={region.id}>
              {region.label} ({region.latitudeLabel} · Flachdach)
            </option>
          ))}
        </select>

        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span
            className="min-w-0 flex-1 font-mono text-xs leading-snug break-words text-ink-soft tabular-nums"
            data-testid="eb-yield-caption"
          >
            {formatFixedComma(balance.assumptions.yieldKwhPerKwpDay, 2)} kWh/kWp/Tag ·{' '}
            {balance.assumptions.isManualYield
              ? `Manuell · ${balance.assumptions.monthLabel}`
              : `${balance.assumptions.monthLabel} · Flachdach`}
          </span>
          {selectedMonth !== null && (
            <button
              ref={unpinMonthButtonRef}
              type="button"
              data-testid="eb-unpin-month"
              onClick={wrapUnpinMonthAction(() => setSelectedMonth(null))}
              aria-label={`${balance.assumptions.monthLabel} fixiert – Fixierung aufheben und zur Saison zurückkehren`}
              className="inline-flex min-h-6 shrink-0 items-center gap-1 rounded border border-oxide/40 bg-oxide/10 px-2 py-0.5 font-mono text-xs font-medium text-oxide transition-colors hover:bg-oxide/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <span>{balance.assumptions.monthLabel} fixiert</span> <span aria-hidden="true">×</span>
            </button>
          )}
        </div>

        {manualYieldOpen && (
          <div
            id={manualYieldPanelId}
            className="mt-1.5 flex flex-col gap-1 rounded border border-rule/60 bg-accent/50 px-2 py-1"
          >
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="eb-manual-yield" className="text-xs text-ink-soft">
                Ertrag (kWh/kWp/Tag)
              </label>
              <DecimalInput
                id="eb-manual-yield"
                value={manualYieldInput}
                placeholder={formatFixedComma(balance.assumptions.yieldKwhPerKwpDay, 2)}
                aria-invalid={isManualYieldInvalid ? 'true' : undefined}
                aria-describedby={isManualYieldInvalid ? manualYieldErrorId : undefined}
                aria-errormessage={isManualYieldInvalid ? manualYieldErrorId : undefined}
                onChange={(event) => setManualYieldInput(event.target.value)}
                className={`h-auto w-20 bg-surface-panel px-2 py-0.5 text-right font-mono text-xs tabular-nums md:text-xs ${
                  isManualYieldInvalid
                    ? 'border-signal bg-signal/5 focus-visible:border-signal focus-visible:ring-signal'
                    : ''
                }`}
              />
            </div>
            {isManualYieldInvalid && (
              <p id={manualYieldErrorId} role="alert" className="text-xs font-semibold text-signal">
                Bitte einen Wert zwischen {MANUAL_YIELD_MIN_KWH_PER_KWP_DAY} und{' '}
                {MANUAL_YIELD_MAX_KWH_PER_KWP_DAY} kWh/kWp/Tag eingeben.
              </p>
            )}
          </div>
        )}
      </div>

      {/* 1b. Jahresverlauf (Jan–Dez) */}
      <div className="border-t border-rule/60 pt-2">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-ink">Jahresverlauf (Jan–Dez)</span>
          <span
            data-testid="eb-monthly-summary"
            className={`font-mono text-xs font-medium ${
              isConsumptionZero ? 'text-ink-soft' : hasAnyAutarkMonth ? 'text-moss' : 'text-signal'
            }`}
          >
            {autarkSummaryText}
          </span>
        </div>

        <div
          data-testid="eb-monthly-chart"
          role="group"
          aria-label="Jahresverlauf Januar bis Dezember"
          className="relative grid h-[86px] grid-cols-12 items-end gap-1 rounded border border-rule/50 bg-accent/50 px-2 pt-2.5 pb-1"
        >
          {consumptionThresholdBottomPx !== null && (
            <div
              style={{ bottom: `${consumptionThresholdBottomPx}px` }}
              aria-hidden="true"
              className="pointer-events-none absolute right-0 left-0 border-t border-dashed border-ink-soft/60"
            />
          )}

          {balance.monthlyAutonomy.map((entry) => {
            const isSelected = entry.month === activeMonth;
            const metricValue = useYieldScale ? entry.yieldKwhPerKwpDay : entry.dailyRechargeAh;
            const heightPx = Math.max(4, Math.round((metricValue / maxMonthlyMetric) * monthlyBarMaxPx));
            const statusTone =
              entry.status === 'no_consumption'
                ? 'bg-ink-soft/45'
                : entry.isSelfSustaining
                  ? 'bg-moss'
                  : 'bg-signal';
            const statusText =
              entry.status === 'no_consumption'
                ? 'ohne Verbrauch'
                : entry.isSelfSustaining
                  ? 'selbsttragend'
                  : 'Defizit';

            return (
              <button
                key={entry.month}
                ref={(element) => {
                  monthButtonRefs.current[entry.month] = element;
                }}
                type="button"
                data-testid={`eb-month-${entry.month}`}
                data-month={entry.month}
                data-status={entry.status}
                aria-pressed={isSelected}
                aria-label={`${entry.monthLabel}: ${formatFixedComma(entry.yieldKwhPerKwpDay, 2)} kWh/kWp/Tag, ${statusText}`}
                title={`${entry.monthLabel}: ${formatFixedComma(entry.yieldKwhPerKwpDay, 2)} kWh/kWp/Tag · ${formatFixedComma(entry.dailySolarAh, 1)} Ah Solar`}
                onClick={() => {
                  setSelectedMonth(selectedMonth === entry.month ? null : entry.month);
                  setManualYieldOpen(false);
                }}
                style={{ minWidth: 0 }}
                className="group z-10 flex h-full w-full min-w-0 flex-col items-center justify-end gap-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 shrink-0 ${isSelected ? 'bg-oxide' : 'bg-transparent'}`}
                />
                <div
                  style={{ height: `${heightPx}px` }}
                  className={`w-full rounded-t-[2px] transition-opacity group-hover:opacity-85 ${statusTone} ${
                    isSelected ? 'ring-2 ring-oxide ring-offset-1 ring-offset-surface-panel' : ''
                  }`}
                />
                <span
                  className={`font-mono text-xs leading-none ${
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

      {/* 2. Primäre Kennzahlen: Tagesverbrauch vs. Tagesladung */}
      <div className="grid grid-cols-2 gap-2">
        <div className="flex min-w-0 flex-col justify-between rounded border border-rule/50 bg-accent/50 p-2">
          <div>
            <div className="text-xs font-medium text-ink-soft">Tagesverbrauch</div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
              <span className="font-mono text-sm font-semibold text-ink tabular-nums">
                {formatFixedComma(displayedConsumptionAh, 1)} Ah
              </span>
              <span className="font-mono text-xs text-ink-soft tabular-nums">
                ({Math.round(displayedConsumptionWh)} Wh)
              </span>
            </div>
          </div>
          <div className="mt-1.5 flex flex-col gap-0.5 border-t border-rule/50 pt-1 text-xs text-ink-soft">
            <div className="flex items-baseline justify-between gap-1">
              <span className="min-w-0">{dcVoltageLabel}V Verbraucher</span>
              <span className="shrink-0 font-mono text-ink tabular-nums">
                {formatFixedComma(balance.consumption.dcConsumersAh, 1)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-1">
              <span className="min-w-0">230V Wechselrichter</span>
              <span className="shrink-0 font-mono text-ink tabular-nums">
                {formatFixedComma(balance.consumption.acConsumersAh, 1)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-1">
              <span className="min-w-0">Leerlauf</span>
              <span className="shrink-0 font-mono text-ink tabular-nums">
                {formatFixedComma(balance.consumption.inverterIdleAh, 1)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex min-w-0 flex-col justify-between rounded border border-rule/50 bg-accent/50 p-2">
          <div>
            <div className="text-xs font-medium text-ink-soft">Tagesladung</div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
              <span className="font-mono text-sm font-semibold text-ink tabular-nums">
                {formatFixedComma(balance.recharge.totalAh, 1)} Ah
              </span>
              <span className="font-mono text-xs text-ink-soft tabular-nums">
                ({Math.round(balance.recharge.totalWh)} Wh)
              </span>
            </div>
          </div>
          <div className="mt-1.5 flex flex-col gap-0.5 border-t border-rule/50 pt-1 text-xs text-ink-soft">
            <div className="flex justify-between gap-1">
              <span>Solar</span>
              <span className="font-mono text-ink tabular-nums">
                {formatFixedComma(balance.recharge.solarAh, 1)} Ah
              </span>
            </div>
            <div className="flex justify-between gap-1">
              <span>Ladebooster</span>
              <span className="font-mono text-ink tabular-nums">
                {formatFixedComma(balance.recharge.b2bDrivingAh, 1)} Ah
              </span>
            </div>
            {(balance.recharge.shoreAcAh > 0 || balance.assumptions.hasShoreCharger) && (
              <div className="flex justify-between gap-1">
                <span>Landstrom</span>
                <span className="font-mono text-ink tabular-nums">
                  {formatFixedComma(balance.recharge.shoreAcAh, 1)} Ah
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Netto-Bilanz & Autarkie-Status */}
      {isConsumptionZero ? (
        <div
          data-testid="eb-net-row"
          className="rounded border border-rule/60 bg-accent/60 px-2.5 py-1.5 text-xs text-ink"
        >
          <div className="font-semibold text-ink">{AUTARKY_NOT_CALCULATED}</div>
          <p className="mt-0.5 text-ink-soft">Bei Verbrauchern die Nutzung in h/Tag eintragen.</p>
        </div>
      ) : balance.status === 'self_sustaining' ? (
        <div
          data-testid="eb-net-row"
          className="flex items-center justify-between gap-2 rounded border border-moss/40 bg-moss/10 px-2.5 py-1.5"
        >
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-xs font-medium text-ink-soft">Netto-Bilanz</span>
            <span className="font-mono text-xs font-semibold text-moss tabular-nums">
              +{formatFixedComma(balance.netBalanceAh, 1)} Ah / Tag
            </span>
          </div>
          <span className="shrink-0 rounded border border-moss/40 bg-surface-panel px-2 py-0.5 text-xs font-semibold text-moss">
            Autarkie: Selbsttragend
          </span>
        </div>
      ) : (
        <div
          data-testid="eb-net-row"
          className="flex items-center justify-between gap-2 rounded border border-signal/40 bg-signal/10 px-2.5 py-1.5"
        >
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-xs font-medium text-ink-soft">Netto-Bilanz</span>
            <span className="font-mono text-xs font-semibold text-signal tabular-nums">
              −{formatFixedComma(Math.abs(balance.netBalanceAh), 1)} Ah / Tag
            </span>
          </div>
          <span className="shrink-0 rounded border border-signal/40 bg-surface-panel px-2 py-0.5 font-mono text-xs font-semibold text-signal tabular-nums">
            Autarkie: {formatFixedComma(balance.netAutonomyDays ?? 0, 1)} Tage
          </span>
        </div>
      )}

      {/* 4. Kompakte Inline-Steuerung: Fahrzeit (Ladebooster) & Landstrom */}
      <div className="flex flex-col gap-1.5 border-t border-rule/60 pt-2">
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="eb-driving-hours" className="text-xs font-medium text-ink">
              Fahrzeit (Ladebooster)
            </label>
            <span className="font-mono text-xs font-semibold text-ink tabular-nums">
              {formatFixedComma(displayDrivingHours, 1)} h/Tag
            </span>
          </div>
          <input
            id="eb-driving-hours"
            type="range"
            min="0"
            max="6"
            step="0.5"
            value={displayDrivingHours}
            aria-valuetext={drivingHoursValueText}
            onChange={(event) => setDrivingHoursOverride(Number(event.target.value))}
            className="h-1.5 w-full cursor-pointer accent-[var(--oxide)]"
          />
          {!balance.assumptions.hasB2bCharger && displayDrivingHours > 0 && (
            <span className="text-xs text-ink-soft">Kein Ladebooster im Plan</span>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <label id="eb-shore-label" htmlFor="eb-shore-switch" className="text-xs font-medium text-ink">
                Landstrom
              </label>
              <button
                id="eb-shore-switch"
                type="button"
                role="switch"
                aria-labelledby="eb-shore-label eb-shore-switch-state"
                aria-checked={shoreEnabled}
                onClick={() => setShoreEnabled((value) => !value)}
                className={`min-h-6 rounded border px-2.5 py-1 text-xs leading-none font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                  shoreEnabled
                    ? 'border-oxide bg-oxide text-on-signal'
                    : 'border-control-border bg-accent/60 text-ink-soft hover:text-ink'
                }`}
              >
                <span id="eb-shore-switch-state">{shoreEnabled ? 'Aktiv' : 'Aus'}</span>
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                {formatFixedComma(displayShoreHours, 1)} h/Tag
                {shoreEnabled && shoreHoursOverride === undefined && (
                  <span className="font-normal text-ink-soft"> (Gerätewert)</span>
                )}
              </span>
              {shoreEnabled && shoreHoursOverride !== undefined && (
                <button
                  ref={resetShoreHoursButtonRef}
                  type="button"
                  onClick={wrapResetShoreHoursAction(() => setShoreHoursOverride(undefined))}
                  className="rounded px-1.5 py-0.5 text-xs font-medium text-oxide underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  Zurücksetzen
                </button>
              )}
            </div>
          </div>
          <input
            ref={shoreHoursInputRef}
            id="eb-shore-hours"
            type="range"
            aria-label="Landstrom (h/Tag)"
            min="0"
            max="24"
            step="0.5"
            disabled={!shoreEnabled}
            value={displayShoreHours}
            aria-valuetext={shoreHoursValueText}
            onChange={(event) => setShoreHoursOverride(Number(event.target.value))}
            className="h-1.5 w-full cursor-pointer accent-[var(--oxide)] disabled:cursor-not-allowed disabled:opacity-40"
          />
          {shoreEnabled && !balance.assumptions.hasShoreCharger && displayShoreHours > 0 && (
            <span className="text-xs text-ink-soft">Kein AC-Ladegerät im Plan</span>
          )}
        </div>
      </div>

      {/* 5. 5-Tage-Verlauf (Ladezustand) */}
      <div className="border-t border-rule/60 pt-2">
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-ink">5-Tage-Verlauf (Ladezustand)</span>
          <span className="font-mono text-xs text-ink-soft tabular-nums">
            {balance.assumptions.monthShortLabel} · Entladegrenze {balance.assumptions.dodFloorPercent} %
          </span>
        </div>

        <div
          data-testid="eb-five-day-soc"
          role="img"
          aria-label={fiveDaySocAriaLabel}
          className="relative flex h-16 items-end justify-between gap-2 rounded border border-rule/50 bg-accent/50 px-2.5 pt-2 pb-1"
        >
          <div
            style={{ bottom: `${dodLineBottomPx}px` }}
            aria-hidden="true"
            className="pointer-events-none absolute right-0 left-0 border-t border-dashed border-signal/70"
          />

          {balance.fiveDaySoc.map((point) => {
            const barHeightPx = Math.max(3, Math.round((point.endOfDaySocPercent / 100) * barMaxHeightPx));
            const isBreach = point.belowDodFloor;
            return (
              <div
                key={point.day}
                data-day={point.day}
                data-dod-breach={point.isFirstDodBreach ? 'first' : isBreach ? 'below' : 'ok'}
                aria-hidden="true"
                className="z-10 flex h-full flex-1 flex-col items-center justify-end gap-0.5"
              >
                <span
                  className={`font-mono text-xs leading-none font-medium tabular-nums ${
                    isBreach ? 'text-signal' : 'text-moss'
                  }`}
                >
                  {Math.round(point.endOfDaySocPercent)}%
                </span>
                <div
                  style={{ height: `${barHeightPx}px` }}
                  className={`w-full rounded-t ${
                    point.isFirstDodBreach
                      ? 'bg-signal ring-1 ring-signal ring-offset-1 ring-offset-surface-panel'
                      : isBreach
                        ? 'bg-signal/75'
                        : 'bg-moss'
                  }`}
                />
                <span
                  className={`text-xs leading-none ${
                    point.isFirstDodBreach ? 'font-semibold text-signal' : 'text-ink-soft'
                  }`}
                >
                  T{point.day}
                </span>
              </div>
            );
          })}
        </div>

        {balance.firstDodBreachDay !== null && (
          <p className="mt-1 text-xs font-medium text-signal" data-testid="eb-dod-breach-note">
            Entladegrenze ({balance.assumptions.dodFloorPercent} % Ladezustand) erreicht an Tag{' '}
            {balance.firstDodBreachDay}.
          </p>
        )}
      </div>

      {/* 6. Referenz-Kennzahlen */}
      <dl className="space-y-0.5 border-t border-rule/60 pt-1.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-ink-soft">Autarkie</dt>
          <dd className="font-mono font-semibold text-ink tabular-nums">
            {(metrics.autarkyStr ?? '').replace('.', ',')}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-ink-soft">Ladezeit 0–100 %</dt>
          <dd className="font-mono font-semibold text-oxide tabular-nums">{metrics.chargingTimeStr ?? ''}</dd>
        </div>
        {(calculatedSolarWatts > 0 || metrics.solarNodesCount > 0) && (
          <div className="flex items-center justify-between gap-2">
            <dt className="text-ink-soft">Solarleistung</dt>
            <dd className="font-mono font-semibold text-warn-warning tabular-nums">
              {metrics.solarNodesCount > 0
                ? `${String(metrics.totalSolarVoltage ?? 0).replace('.', ',')} V / ${(metrics.totalSolarAmps ?? 0).toFixed(1).replace('.', ',')} A`
                : `${calculatedSolarWatts} W`}
            </dd>
          </div>
        )}
      </dl>

      {/* 7. Eingeklappte Rechenannahmen in Klartext (Regel M) */}
      <div className="border-t border-rule/60 pt-1.5">
        <button
          type="button"
          aria-expanded={assumptionsOpen}
          aria-controls={assumptionsPanelId}
          onClick={() => setAssumptionsOpen((open) => !open)}
          className="flex w-full items-center justify-between gap-2 rounded py-0.5 text-left text-xs font-medium text-ink-soft transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span>Rechenannahmen</span>
          <ChevronRight
            className={`h-3.5 w-3.5 shrink-0 transition-transform ${assumptionsOpen ? 'rotate-90' : ''}`}
            aria-hidden="true"
          />
        </button>

        {assumptionsOpen && (
          <dl
            id={assumptionsPanelId}
            data-testid="eb-assumptions"
            className="mt-1.5 space-y-1 rounded border border-rule/50 bg-accent/50 p-2 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <dt className="text-ink-soft">Entladegrenze</dt>
              <dd className="font-mono text-ink tabular-nums">
                {balance.assumptions.dodFloorPercent} % Ladezustand ({balance.assumptions.dodLimitPercent} %
                nutzbar)
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-ink-soft">Ladefaktor</dt>
              <dd className="font-mono text-ink tabular-nums">
                {formatFixedComma(balance.assumptions.chargeDeratingFactor, 2)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-ink-soft">Solarregler-Wirkungsgrad</dt>
              <dd className="font-mono text-ink tabular-nums">
                {Math.round(balance.assumptions.mpptEfficiency * 100)} %
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-ink-soft">Wechselrichter-Wirkungsgrad</dt>
              <dd className="font-mono text-ink tabular-nums">
                {Math.round(balance.assumptions.inverterEfficiency * 100)} %
              </dd>
            </div>
          </dl>
        )}
      </div>

      <p className="border-t border-rule/60 pt-1.5 text-xs leading-snug text-ink-soft">
        Region und Monat werden mit Plan, Link und Export gespeichert.
      </p>
    </>
  );
}

export function FloatingMetricsCard({ mobile = false }: { mobile?: boolean } = {}) {
  const [expanded, setExpanded] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const state = useEnergyBalanceState();
  const { hasNodes, viewMode, balance, isConsumptionZero } = state;

  const isVisible = viewMode === 'electric' && hasNodes;

  useDismissableLayer({
    open: isVisible && !mobile && expanded,
    refs: [cardRef],
    escapeCapture: true,
    preventEscapeDefault: true,
    stopEscapePropagation: true,
    returnFocusTo: triggerRef,
    ignoreWhenModalOpen: true,
    onDismiss: () => setExpanded(false),
  });

  if (!isVisible) return null;

  const scenarioLabel = balance.assumptions.isManualYield
    ? 'Manuell'
    : `${balance.assumptions.monthShortLabel} · ${balance.assumptions.regionLabel}`;
  const autarkyLabel = isConsumptionZero
    ? 'Ohne Verbrauch'
    : balance.status === 'self_sustaining'
      ? 'Selbsttragend'
      : `${formatFixedComma(balance.netAutonomyDays ?? 0, 1)} Tage`;
  const autarkyToneClass = isConsumptionZero
    ? 'text-ink-soft'
    : balance.status === 'self_sustaining'
      ? 'text-moss'
      : 'text-signal';

  return (
    <aside
      ref={cardRef}
      // Keine Glass-Fläche: Die Kennzahlen liegen auf einer deckenden Fläche,
      // die Kante trennt sie vom Raster — dahinter durchscheinende Leitungen
      // würden die Zahlen lesen lassen wie ein HUD aus einem Spiel.
      data-testid={mobile ? 'phone-floating-metrics-card' : undefined}
      className={
        mobile
          ? 'de-hud-card de-hud-card--compact relative block w-full overflow-visible rounded border border-[var(--de-rule-strong)] bg-surface-panel transition-colors duration-150'
          : 'de-hud-card de-hud-card--compact pointer-events-auto relative z-overlay hidden overflow-visible rounded border border-[var(--de-rule-strong)] bg-surface-panel transition-colors duration-150 sm:block'
      }
      aria-label="Aktuelle Kennzahlen des Elektrikplans"
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        aria-controls={panelId}
        className={
          mobile
            ? 'flex min-h-11 w-full items-center justify-between gap-1.5 rounded px-2.5 text-left text-xs font-semibold text-ink transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
            : 'flex min-h-10 items-center gap-1.5 rounded px-2.5 text-left text-xs font-semibold whitespace-nowrap text-ink transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
        }
      >
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="text-ink">Energiebilanz</span>
          <span aria-hidden="true" className="text-ink-soft">
            ·
          </span>
          <span className="text-ink-soft">{scenarioLabel}</span>
          <span aria-hidden="true" className="text-ink-soft">
            ·
          </span>
          <span className={`tabular-nums ${autarkyToneClass}`}>{autarkyLabel}</span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-ink-soft transition-transform ${expanded ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {/* UX-Reset 2026-09: Eingeklappt bleibt nur die kompakte Energiebilanz-Pille
          im oberen Streifen — der Plan hat die Fläche. Aufgeklappt öffnet sich
          der deckende Energiebilanz-Drawer darunter, mit Abstand zum rechten
          Inspector-Griff und oberhalb von „Hilfe & Fachwissen“. */}
      {expanded && (
        <section
          id={panelId}
          tabIndex={mobile ? undefined : 0}
          aria-label="Energiebilanz"
          className={
            mobile
              ? 'flex flex-col gap-2 border-t border-border bg-surface-panel p-3'
              : 'absolute top-full right-0 z-popover mt-1.5 flex max-h-[max(14rem,calc(100dvh-24.5rem))] w-[380px] max-w-[calc(100vw-1.5rem)] flex-col gap-2 overflow-y-auto rounded border border-[var(--de-rule-strong)] bg-surface-panel p-3 shadow-[var(--cad-shadow-overlay)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none xl:right-12 2xl:right-0 2xl:max-h-[max(14rem,calc(100dvh-22rem))]'
          }
        >
          <EnergyBalanceView state={state} showHeading={!mobile} />
        </section>
      )}
    </aside>
  );
}
