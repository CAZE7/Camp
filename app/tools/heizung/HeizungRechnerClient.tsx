'use client';

import type React from 'react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { vehicleTemplates, DEFAULT_VEHICLE_TEMPLATE } from '@/lib/vehicleTemplates';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { useUnmountFocusHandoff } from '@/components/ui/useUnmountFocusHandoff';
import { Switch } from '@/components/ui/switch';
import { StepperSlider } from '@/components/ui/StepperSlider';
import { cn } from '@/lib/utils';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Info,
  Thermometer,
  Check,
  Gauge,
} from 'lucide-react';
import { HeaterModulationBar, HeatLossSplitBar } from './HeizungThermalVisuals';
import { formatNumberDe } from '@/components/nodes/formatNumber';
import { CalculatorField, CalculatorStaleBanner } from '@/components/rechner/CalculatorBasePrimitives';
import { calculatorFieldError, HEIZUNG_BOUNDS, parseCalculatorInput } from '@/components/rechner/inputBounds';
import {
  parseHeizungQuery,
  serializeHeizungQuery,
  useLocationSearch,
  useSyncCalculatorQuery,
} from '@/components/rechner/queryParams';
import { SizingHandoffFooter } from '@/components/rechner/SizingHandoffFooter';
import { useLastValidCalculation } from '@/components/rechner/useLastValidCalculation';
import {
  assessHeizlast,
  DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM,
  HEIZUNG_INSULATION_THICKNESS_OPTIONS,
  type HeatLoadMetrics,
  type HeizlastReason,
} from '@/lib/heizlast';
import {
  DEFAULT_HEATER,
  formatHeaterVoltageLabel,
  HEATER_CATALOG,
  type HeaterModel,
} from '@/lib/heaterCatalog';
import { useAppStore } from '@/lib/store';
import { readSavedVehicleTemplateId, writeSavedVehicleTemplateId } from '@/lib/onboardingPlan';
import { useDismissableLayer } from '@/components/planner/ui/useDismissableLayer';
import { useClampedPopoverPosition } from '@/components/planner/ui/useClampedPopoverPosition';

export { DEFAULT_HEATER, HEATER_CATALOG };

// Outfit wird lokal über @fontsource-variable/outfit gebündelt (offline-fähiger Build).
const outfit = { className: 'font-outfit' };

// --- Berechnung ---
//
// Die Heizlast-Rechnung liegt in `lib/heizlast.ts` (Rule D: UI implementiert keine
// Berechnungen; `lib/**` liegt außerdem im Coverage-Gate). Sie liefert bei ΔT ≤ 0 ein
// begründetes `no-heating-demand` statt des früheren Sentinel-Werts 1 W —
// siehe `lib/heizlast.ts`, Kopfkommentar, Befund 2026-12-15.

// --- Responsive Media Query Hook (lg = 1024px) ---
const DESKTOP_LG_QUERY = '(min-width: 1024px)';

function subscribeDesktopLg(callback: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia(DESKTOP_LG_QUERY);
  mql.addEventListener('change', callback);
  return () => mql.removeEventListener('change', callback);
}

function getDesktopLgSnapshot() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia(DESKTOP_LG_QUERY).matches;
}

function getDesktopLgServerSnapshot() {
  return true;
}

const INFO_HINT_MARGIN = 16;
const INFO_HINT_OFFSET_Y = 4;
const INFO_HINT_FALLBACK_WIDTH = 240;

const ALLOWED_VEHICLE_IDS = vehicleTemplates.map((v) => v.id);
const ALLOWED_HEATER_IDS = HEATER_CATALOG.map((h) => h.id);
const DEFAULT_TEMP_INSIDE = '20';
const DEFAULT_TEMP_OUTSIDE = '-10';
const DEFAULT_WINDOW_AREA = '1';
const DEFAULT_INSULATION_COVERAGE = '85';
const DEFAULT_QUICK_HEAT = false;
const HEIZUNG_INPUT_CLASS =
  'h-11 border-control-border bg-surface-raised text-base font-semibold text-ink tabular-nums';

// --- Helper: Info-Tooltip via native <details> (keine JS-Abhängigkeit, keyboard-accessible) ---
function InfoHint({
  title,
  children,
  align = 'left',
  compact = false,
}: {
  title: string;
  children: React.ReactNode;
  align?: 'left' | 'right';
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const closeHint = useCallback(() => {
    if (detailsRef.current?.open) {
      detailsRef.current.open = false;
    }
    setOpen(false);
  }, []);

  useDismissableLayer({
    open,
    refs: [detailsRef],
    onDismiss: closeHint,
    returnFocusTo: summaryRef,
    restoreFocusPolicy: 'escape-if-inside',
  });

  const placePanel = useCallback(() => {
    const summary = summaryRef.current;
    const panel = panelRef.current;
    if (!summary || !panel) return;

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const summaryRect = summary.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const panelWidth =
      panelRect.width > 0
        ? panelRect.width
        : Math.min(INFO_HINT_FALLBACK_WIDTH, Math.max(0, viewportWidth - INFO_HINT_MARGIN * 2));
    const panelHeight = panelRect.height;

    const preferredLeft = align === 'right' ? summaryRect.right - panelWidth : summaryRect.left;
    const maxLeft = Math.max(INFO_HINT_MARGIN, viewportWidth - panelWidth - INFO_HINT_MARGIN);
    const left = Math.round(Math.min(Math.max(preferredLeft, INFO_HINT_MARGIN), maxLeft));

    let topEdge = INFO_HINT_MARGIN;
    const header = document.querySelector<HTMLElement>('header');
    if (header) {
      const headerRect = header.getBoundingClientRect();
      if (
        headerRect.height > 0 &&
        headerRect.top <= 0 &&
        headerRect.bottom > 0 &&
        headerRect.bottom < viewportHeight / 2
      ) {
        topEdge = Math.max(topEdge, Math.round(headerRect.bottom) + 8);
      }
    }

    let bottomEdge = viewportHeight - INFO_HINT_MARGIN;
    const bottomNav = document.querySelector<HTMLElement>('nav[data-mobile-bottom-nav]');
    if (bottomNav) {
      const navRect = bottomNav.getBoundingClientRect();
      if (navRect.height > 0 && navRect.top > 0 && navRect.top < viewportHeight) {
        bottomEdge = Math.min(bottomEdge, Math.round(navRect.top) - INFO_HINT_MARGIN);
      }
    }
    const summaryBar = document.querySelector<HTMLElement>('[data-testid="heizung-mobile-summary-bar"]');
    if (summaryBar) {
      const barRect = summaryBar.getBoundingClientRect();
      if (barRect.height > 0 && barRect.top >= summaryRect.bottom && barRect.top < viewportHeight) {
        bottomEdge = Math.min(bottomEdge, Math.round(barRect.top) - INFO_HINT_MARGIN);
      }
    }

    const topBelow = summaryRect.bottom + INFO_HINT_OFFSET_Y;
    const topAbove = summaryRect.top - INFO_HINT_OFFSET_Y - panelHeight;
    let top: number;
    if (topBelow + panelHeight <= bottomEdge) {
      top = topBelow;
    } else if (topAbove >= topEdge) {
      top = topAbove;
    } else {
      const spaceBelow = bottomEdge - topBelow;
      const spaceAbove = summaryRect.top - INFO_HINT_OFFSET_Y - topEdge;
      const rawTop = spaceAbove > spaceBelow ? topAbove : topBelow;
      const maxTop = Math.max(topEdge, bottomEdge - panelHeight);
      top = Math.min(Math.max(rawTop, topEdge), maxTop);
    }

    panel.style.left = `${left}px`;
    panel.style.top = `${Math.round(top)}px`;
  }, [align]);

  useClampedPopoverPosition({
    open,
    onPosition: placePanel,
    observeScroll: true,
    resizeObserverTargetRef: panelRef,
  });

  useLayoutEffect(() => {
    if (!open && panelRef.current) {
      panelRef.current.style.left = '';
      panelRef.current.style.top = '';
    }
  }, [open]);

  return (
    <details
      ref={detailsRef}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="group relative inline-block shrink-0 align-middle"
    >
      <summary
        ref={summaryRef}
        className={cn(
          'group/info-trigger inline-flex h-11 w-11 cursor-pointer list-none items-center justify-center focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none [&::-webkit-details-marker]:hidden',
          compact && '-my-2 -mr-2'
        )}
        aria-label={`Erklärung zu ${title}`}
        title={title}
      >
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-sm border border-control-border bg-bone text-ink-soft group-hover/info-trigger:bg-paper">
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </summary>
      <div
        ref={panelRef}
        className={cn(
          'z-popover w-60 max-w-[calc(100vw-2rem)] border border-rule-strong bg-bone p-3 text-xs leading-relaxed text-ink-soft',
          open ? 'fixed' : cn('absolute top-full mt-1', align === 'right' ? 'right-0' : 'left-0')
        )}
      >
        <p className="mb-1 font-semibold text-ink">{title}</p>
        {children}
      </div>
    </details>
  );
}

// --- Section-Anchor ---
function SectionAnchor({
  id,
  label,
  className,
  onClick,
}: {
  id: string;
  label: string;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <a
      href={`#${id}`}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-11 items-center border-b-2 border-transparent text-xs font-medium text-ink-soft transition-colors hover:border-copper hover:text-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none',
        className
      )}
    >
      {label}
    </a>
  );
}

// --- Extracted UI Components ---

function VehicleConfiguration({
  selectedVehicleId,
  setSelectedVehicleId,
}: {
  selectedVehicleId: string;
  setSelectedVehicleId: (id: string) => void;
}) {
  return (
    <section className="scroll-mt-24 py-6 first:pt-4" id="section-fahrzeug">
      <h2 className="text-md font-semibold text-ink">Fahrzeug-Konfiguration</h2>
      <p className="mt-1 text-sm text-ink-soft">
        Wähle dein Fahrzeug — Länge, Breite und Höhe werden automatisch übernommen.
      </p>
      <div className="mt-3.5">
        <Label htmlFor="vehicle" className="sr-only">
          Fahrzeug
        </Label>
        <NativeSelect
          id="vehicle"
          value={selectedVehicleId}
          onChange={(event) => {
            const val = event.target.value;
            if (val) setSelectedVehicleId(val);
          }}
          className="h-12 border-control-border bg-surface-raised text-base font-medium"
        >
          {vehicleTemplates.map((v) => (
            <option key={v.id} value={v.id}>
              {v.brand} {v.model} – {v.version}
            </option>
          ))}
        </NativeSelect>
      </div>
    </section>
  );
}

function HeaterSelection({
  selectedHeaterId,
  setSelectedHeaterId,
  recommendedHeaterId,
}: {
  selectedHeaterId: string;
  setSelectedHeaterId: (id: string) => void;
  recommendedHeaterId: string | null;
}) {
  const selected = HEATER_CATALOG.find((h) => h.id === selectedHeaterId);
  const showApplyRecommendation = Boolean(recommendedHeaterId && recommendedHeaterId !== selectedHeaterId);
  const { triggerRef: applyRecommendationRef, wrapAction: wrapApplyRecommendationAction } =
    useUnmountFocusHandoff<HTMLButtonElement>({
      visible: showApplyRecommendation,
      resolveReturnFocus: () => (typeof document !== 'undefined' ? document.getElementById('heater') : null),
    });
  const handleApplyRecommendation = wrapApplyRecommendationAction(() => {
    if (recommendedHeaterId) {
      setSelectedHeaterId(recommendedHeaterId);
    }
  });
  return (
    <section className="scroll-mt-24 py-6" id="section-heizgeraet">
      <h2 className="text-md font-semibold text-ink">Heizgeräte-Katalog</h2>
      <p className="mt-1 text-sm text-ink-soft">
        {recommendedHeaterId ? (
          <>
            Empfohlen für dein Setup:{' '}
            <strong className="font-semibold text-oxide">
              {HEATER_CATALOG.find((h) => h.id === recommendedHeaterId)?.name}
            </strong>
            .
          </>
        ) : (
          <>Wähle ein Modell — die Empfehlung erscheint, sobald deine Eingaben vollständig sind.</>
        )}
      </p>
      <div className="mt-3.5 space-y-3">
        <Label htmlFor="heater" className="sr-only">
          Heizgerät
        </Label>
        <NativeSelect
          id="heater"
          value={selectedHeaterId}
          onChange={(event) => {
            const val = event.target.value;
            if (val) setSelectedHeaterId(val);
          }}
          className="h-12 border-control-border bg-surface-raised text-base font-medium"
        >
          {HEATER_CATALOG.map((h) => {
            const recommendedSuffix = h.id === recommendedHeaterId ? ' — Empfohlen' : '';
            return (
              <option key={h.id} value={h.id}>
                {`${h.name} (${h.minPower}–${h.maxPower} W · ${h.type})${recommendedSuffix}`}
              </option>
            );
          })}
        </NativeSelect>

        {selected && <p className="text-sm leading-relaxed text-ink-soft">{selected.description}</p>}

        {showApplyRecommendation && recommendedHeaterId && (
          <Button
            ref={applyRecommendationRef}
            type="button"
            variant="outline"
            onClick={handleApplyRecommendation}
            className="w-full gap-2 border-oxide/40 bg-surface-raised text-oxide hover:bg-bone"
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            Empfehlung übernehmen: {HEATER_CATALOG.find((h) => h.id === recommendedHeaterId)?.name}
          </Button>
        )}
      </div>
    </section>
  );
}

function TemperatureInputs({
  tempInside,
  setTempInside,
  tempInsideError,
  tempOutside,
  setTempOutside,
  tempOutsideError,
}: {
  tempInside: string;
  setTempInside: (val: string) => void;
  tempInsideError?: string;
  tempOutside: string;
  setTempOutside: (val: string) => void;
  tempOutsideError?: string;
}) {
  const tempInsideValue = parseCalculatorInput(tempInside) ?? HEIZUNG_BOUNDS.tempInsideC.min;
  const tempOutsideValue = parseCalculatorInput(tempOutside) ?? HEIZUNG_BOUNDS.tempOutsideC.min;
  return (
    <section className="scroll-mt-24 py-6" id="section-temperatur">
      <h2 className="text-md font-semibold text-ink">Temperaturen</h2>
      <div className="mt-4 grid grid-cols-1 gap-8 md:grid-cols-2">
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="w-full text-sm font-semibold text-ink">Wunsch-Temperatur</legend>
          <p className="mt-1 text-xs text-ink-soft">Gemütliche Innenraum-Temperatur.</p>
          <div className="mt-3 space-y-3">
            <CalculatorField
              id="temp-inside"
              label="Innentemperatur"
              unit="°C"
              min={HEIZUNG_BOUNDS.tempInsideC.min}
              max={HEIZUNG_BOUNDS.tempInsideC.max}
              step={0.5}
              value={tempInside}
              onChange={setTempInside}
              error={tempInsideError}
              inputClassName={HEIZUNG_INPUT_CLASS}
            />
            <StepperSlider
              min={HEIZUNG_BOUNDS.tempInsideC.min}
              max={HEIZUNG_BOUNDS.tempInsideC.max}
              step={0.5}
              value={tempInsideValue}
              onChange={(val) => setTempInside(formatNumberDe(val, 1))}
              unit="°C"
              ariaLabel="Innentemperatur"
              className="mt-1"
            />
          </div>
        </fieldset>

        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="w-full text-sm font-semibold text-ink">Außen-Temperatur</legend>
          <p className="mt-1 text-xs text-ink-soft">Extremwert für den Auslegungsfall.</p>
          <div className="mt-3 space-y-3">
            <CalculatorField
              id="temp-outside"
              label="Außentemperatur"
              unit="°C"
              min={HEIZUNG_BOUNDS.tempOutsideC.min}
              max={HEIZUNG_BOUNDS.tempOutsideC.max}
              step={0.5}
              value={tempOutside}
              onChange={setTempOutside}
              error={tempOutsideError}
              inputClassName={HEIZUNG_INPUT_CLASS}
            />
            <StepperSlider
              min={HEIZUNG_BOUNDS.tempOutsideC.min}
              max={HEIZUNG_BOUNDS.tempOutsideC.max}
              step={0.5}
              value={tempOutsideValue}
              onChange={(val) => setTempOutside(formatNumberDe(val, 1))}
              unit="°C"
              ariaLabel="Außentemperatur"
              className="mt-1"
            />
          </div>
        </fieldset>
      </div>
    </section>
  );
}

function InsulationInputs({
  insulationThickness,
  setInsulationThickness,
}: {
  insulationThickness: number;
  setInsulationThickness: (val: number) => void;
}) {
  return (
    <section className="scroll-mt-24 py-6" id="section-daemmung">
      <h2 id="insulation-thickness-title" className="text-md font-semibold text-ink">
        Isolierung (Armaflex-Stärke)
      </h2>
      <p className="mt-1 text-sm text-ink-soft">
        Faustregel: 19 mm sind der Standard für Wand und Decke, 9 mm für den Boden.
      </p>
      <div
        role="group"
        aria-labelledby="insulation-thickness-title"
        className="mt-4 flex flex-wrap gap-3 md:grid md:grid-cols-5"
      >
        {HEIZUNG_INSULATION_THICKNESS_OPTIONS.map((val) => {
          const active = insulationThickness === val;
          return (
            <Button
              key={val}
              variant={active ? 'default' : 'outline'}
              onClick={() => setInsulationThickness(val)}
              aria-pressed={active}
              className={cn(
                'flex h-14 min-w-[4.5rem] flex-1 basis-[calc(33.333%-0.5rem)] flex-col items-center justify-center gap-0.5 md:min-w-0 md:basis-auto',
                active ? 'bg-ink text-paper hover:bg-ink/90' : 'bg-surface-raised hover:bg-bone'
              )}
            >
              <span className="text-lg leading-none font-semibold tabular-nums">{val}</span>
              <span className="caption-xs font-medium opacity-80">mm</span>
            </Button>
          );
        })}
      </div>
    </section>
  );
}

function AdvancedParameters({
  windowArea,
  setWindowArea,
  windowAreaError,
  insulationCoverage,
  setInsulationCoverage,
  insulationCoverageError,
  quickHeat,
  setQuickHeat,
  tempOutside,
  tempInside,
  open,
  onOpenChange,
}: {
  windowArea: string;
  setWindowArea: (val: string) => void;
  windowAreaError?: string;
  insulationCoverage: string;
  setInsulationCoverage: (val: string) => void;
  insulationCoverageError?: string;
  quickHeat: boolean;
  setQuickHeat: (val: boolean) => void;
  tempOutside: string;
  tempInside: string;
  open: boolean;
  onOpenChange: (nextOpen: boolean) => void;
}) {
  const windowAreaParsed = parseCalculatorInput(windowArea);
  const coverageParsed = parseCalculatorInput(insulationCoverage);
  const windowAreaValue = windowAreaParsed ?? HEIZUNG_BOUNDS.windowAreaM2.min;
  const coverageValue = coverageParsed ?? HEIZUNG_BOUNDS.insulationCoveragePercent.min;
  const insideText = parseCalculatorInput(tempInside);
  const outsideText = parseCalculatorInput(tempOutside);

  const summaryWindow = windowAreaParsed !== null ? `${formatNumberDe(windowAreaParsed, 1)} m²` : '—';
  const summaryCoverage = coverageParsed !== null ? `${formatNumberDe(coverageParsed, 0)} %` : '—';
  const summaryQuickHeat = quickHeat ? 'Aktiv (+30 %)' : 'Aus';

  return (
    <section className="scroll-mt-24 py-6" id="section-erweitert">
      <details
        data-testid="heizung-advanced-disclosure"
        open={open}
        onToggle={(event) => {
          const nextOpen = event.currentTarget.open;
          if (nextOpen !== open) {
            onOpenChange(nextOpen);
          }
        }}
        className="group/advanced"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-1 text-left transition-colors hover:text-oxide focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none [&::-webkit-details-marker]:hidden">
          <div className="min-w-0">
            <span className="block text-md font-semibold text-ink">Erweiterte Parameter</span>
            <span className="mt-1 block text-xs text-ink-soft">
              Fensterfläche: <strong className="font-medium text-ink">{summaryWindow}</strong> ·
              Abdeckungsgrad: <strong className="font-medium text-ink">{summaryCoverage}</strong> ·
              Aufheizzuschlag: <strong className="font-medium text-ink">{summaryQuickHeat}</strong>
            </span>
          </div>
          <ChevronDown
            className="h-4 w-4 shrink-0 text-ink-soft transition-transform group-open/advanced:rotate-180"
            aria-hidden="true"
          />
        </summary>

        <div className="mt-4 space-y-6 border-t border-rule pt-5">
          <p className="text-sm text-ink-soft">
            Feinjustierung — die Voreinstellungen liefern realistische Werte.
          </p>

          {/* Fensterfläche */}
          <div className="space-y-3">
            <CalculatorField
              id="window-area"
              label="Fensterfläche"
              labelSuffix={
                <InfoHint title="Fensterfläche">
                  Summe aller verglasten Flächen. Faustregel: kleines Heckfenster ≈ 0,3 m², große
                  Seitenscheibe ≈ 0,8 m².
                </InfoHint>
              }
              unit="m²"
              min={HEIZUNG_BOUNDS.windowAreaM2.min}
              max={HEIZUNG_BOUNDS.windowAreaM2.max}
              step={0.1}
              value={windowArea}
              onChange={setWindowArea}
              error={windowAreaError}
              inputClassName={HEIZUNG_INPUT_CLASS}
            />
            <StepperSlider
              min={HEIZUNG_BOUNDS.windowAreaM2.min}
              max={HEIZUNG_BOUNDS.windowAreaM2.max}
              step={0.1}
              value={windowAreaValue}
              onChange={(val) => setWindowArea(formatNumberDe(val, 1))}
              unit=" m²"
              ariaLabel="Fensterfläche"
              className="mt-1"
            />
          </div>

          {/* Abdeckungsgrad */}
          <div className="space-y-3">
            <CalculatorField
              id="insulation-coverage"
              label="Abdeckungsgrad der Dämmung"
              labelSuffix={
                <InfoHint title="Abdeckungsgrad">
                  Wie viel Prozent der Innenwand tatsächlich mit Armaflex belegt sind. 100 % schafft niemand —
                  Holme, Türrahmen und Fensterausschnitte fressen 10–15 %.
                </InfoHint>
              }
              unit="%"
              min={HEIZUNG_BOUNDS.insulationCoveragePercent.min}
              max={HEIZUNG_BOUNDS.insulationCoveragePercent.max}
              step={1}
              value={insulationCoverage}
              onChange={setInsulationCoverage}
              error={insulationCoverageError}
              inputClassName={HEIZUNG_INPUT_CLASS}
            />
            <p className="caption-xs text-ink-soft">Realistisch: 80–90 %.</p>
            <StepperSlider
              min={HEIZUNG_BOUNDS.insulationCoveragePercent.min}
              max={HEIZUNG_BOUNDS.insulationCoveragePercent.max}
              step={1}
              value={coverageValue}
              onChange={(val) => setInsulationCoverage(formatNumberDe(val, 0))}
              unit="%"
              ariaLabel="Abdeckungsgrad der Dämmung"
              className="mt-1"
            />
          </div>

          {/* Aufheizzuschlag */}
          <div className="flex items-start justify-between gap-4 border-t border-rule pt-4">
            <div className="flex-1">
              <Label id="quick-heat-label" htmlFor="quick-heat" className="text-sm font-semibold text-ink">
                Aufheizzuschlag (schnelles Warmwerden)
              </Label>
              <p className="caption-xs mt-1 text-ink-soft">
                {outsideText !== null && insideText !== null ? (
                  <>
                    Gibt extra Power, damit der Van nicht Stunden braucht, um von{' '}
                    {formatNumberDe(outsideText, 1)} °C auf {formatNumberDe(insideText, 1)} °C zu kommen (+30
                    % Reserve).
                  </>
                ) : (
                  <>Gibt extra Power, damit der Van nicht Stunden zum Aufheizen braucht (+30 % Reserve).</>
                )}
              </p>
            </div>
            <Switch
              id="quick-heat"
              checked={quickHeat}
              onCheckedChange={setQuickHeat}
              aria-labelledby="quick-heat-label"
            />
          </div>
        </div>
      </details>
    </section>
  );
}

function Metric({
  label,
  value,
  unit,
  hint,
  stale = false,
  className,
}: {
  label: string;
  value: string;
  unit: string;
  hint?: React.ReactNode;
  stale?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('flex min-w-0 flex-col items-start gap-1 py-2.5', className)}>
      <div className="flex min-h-7 w-full min-w-0 items-center justify-between gap-1 text-copper">
        <span className="min-w-0 text-xs leading-tight font-medium text-ink-soft">{label}</span>
        {hint}
      </div>
      <p className={cn('measure text-lg font-semibold', stale ? 'text-ink-soft' : 'text-ink')}>
        {value} <span className="caption-xs font-semibold text-ink-soft">{unit}</span>
      </p>
    </div>
  );
}

function ValidationCard({
  validation,
  recommendedName,
}: {
  validation: { status: string; message: string };
  recommendedName: string | null;
}) {
  if (validation.status === 'critical') {
    return (
      <div
        data-testid="heizung-status-band"
        className="flex items-start gap-2.5 rounded-none border-0 border-l-2 border-signal py-1 pl-3"
        role="alert"
      >
        <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-signal" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-signal">Fehler: Heizung zu schwach (unterdimensioniert)</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-soft">{validation.message}</p>
          {recommendedName && (
            <p className="mt-1.5 text-xs text-ink">
              <strong>Lösung:</strong> Wähle {recommendedName} — deckt die berechnete Last ab.
            </p>
          )}
        </div>
      </div>
    );
  }
  if (validation.status === 'warning') {
    return (
      <div
        data-testid="heizung-status-band"
        className="flex items-start gap-2.5 rounded-none border-0 border-l-2 border-warn py-1 pl-3"
        role="alert"
      >
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warn" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-warn">
            Hinweis: Heizung überdimensioniert (häufiges Takten)
          </p>
          <p className="mt-1 text-xs leading-relaxed text-ink-soft">{validation.message}</p>
          {recommendedName && (
            <p className="mt-1.5 text-xs text-ink">
              <strong>Lösung:</strong> Ein kleineres Gerät wie {recommendedName} liegt näher an der
              berechneten Last.
            </p>
          )}
        </div>
      </div>
    );
  }
  return (
    <div
      data-testid="heizung-status-band"
      className="flex items-start gap-2.5 rounded-none border-0 border-l-2 border-moss py-1 pl-3"
      role="status"
    >
      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-moss" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-moss">Auslegung passt</p>
        <p className="mt-1 text-xs leading-relaxed text-ink-soft">{validation.message}</p>
      </div>
    </div>
  );
}

/** Hinweis der Ergebnis-Karte, wenn nicht gerechnet werden kann. */
type ResultNotice = {
  tone: 'info' | 'critical';
  title: string;
  body: React.ReactNode;
};

/**
 * Text zu einem Ablehnungsgrund. `no-heating-demand` ist kein Fehler: Bei
 * ΔT ≤ 0 muss die Heizung nichts leisten — die Seite sagt das, statt wie vorher
 * „1 W" als Heizleistung auszuweisen.
 *
 * `invalid-inputs` erreicht die Seite im Normalbetrieb nicht, weil die Felder
 * vor der Rechnung prüfen (`fieldIssue`). Sie ist die Rückversicherung, falls die
 * Bibliothek doch eine Zahl verwirft, die durchgerutscht ist — und ihr Text
 * zeigt auf die Zahlenfelder, nicht auf die Fahrzeugmaße.
 */
function noticeFor(reason: HeizlastReason): ResultNotice {
  if (reason === 'invalid-inputs') {
    return {
      tone: 'critical',
      title: 'Eingabe keine verwertbare Zahl',
      body: (
        <>
          Mindestens eines der Felder enthält einen Wert, mit dem sich nicht rechnen lässt (leer, Text oder
          eine Zahl außerhalb des darstellbaren Bereichs). Bitte setze die betreffenden Werte neu — bis dahin
          wird die Rechnung zurückgehalten.
        </>
      ),
    };
  }
  if (reason === 'no-heating-demand') {
    return {
      tone: 'info',
      title: 'Kein Heizbedarf bei diesen Temperaturen',
      body: (
        <>
          Die gewünschte Innen-Temperatur liegt auf oder unter der Außentemperatur. Es geht keine Wärme
          verloren, die eine Heizung ersetzen müsste — eine Heizlast gibt es hier nicht zu berechnen. Für die
          Auslegung brauchst du die kälteste zu erwartende Außentemperatur, also einen Wert unter deiner
          Zieltemperatur.
        </>
      ),
    };
  }
  return {
    tone: 'critical',
    title: 'Ungültige Fahrzeugmaße',
    body: (
      <>
        Das Fahrzeugvolumen und die Oberfläche müssen größer als 0 sein. Bitte korrigiere die Maße unter{' '}
        <a href="#section-fahrzeug" className="underline">
          Fahrzeug-Konfiguration
        </a>
        .
      </>
    ),
  };
}

function ResultsView({
  area,
  volume,
  airChangeRate,
  U_mix,
  Q_trans,
  Q_luft,
  Q_total,
  referenceLoadAtMinus10C,
  selectedHeater,
  validation,
  notice,
  isStale,
  recommendedName,
  handoff,
}: {
  area: number;
  volume: number;
  airChangeRate: number;
  U_mix: number;
  Q_trans: number;
  Q_luft: number;
  Q_total: number;
  referenceLoadAtMinus10C: number;
  selectedHeater: HeaterModel;
  validation: { status: string; message: string };
  /**
   * Warum es kein Ergebnis gibt — `null` heißt: gerechnet werden durfte.
   *
   * Bewusst kein freier Text: der Ton (Hinweis vs. Fehler) ist Teil des
   * Contracts, damit „außen ist es wärmer als innen" nicht als Defekt aussieht.
   */
  notice: ResultNotice | null;
  isStale: boolean;
  recommendedName: string | null;
  handoff: React.ReactNode;
}) {
  const isDesktopLg = useSyncExternalStore(
    subscribeDesktopLg,
    getDesktopLgSnapshot,
    getDesktopLgServerSnapshot
  );
  const [detailsOverride, setDetailsOverride] = useState<boolean | null>(null);
  const detailsOpen = detailsOverride ?? !isDesktopLg;

  return (
    <section
      data-slot="card"
      className="scroll-mt-24 border border-rule bg-bone"
      id="section-ergebnis"
      aria-labelledby="heizung-ergebnis-titel"
    >
      <div className="flex items-center justify-between gap-2 border-b border-rule px-5 py-3">
        <h2 id="heizung-ergebnis-titel" className="text-sm font-semibold text-ink">
          Ergebnisse &amp; Sicherheitsanalyse
        </h2>
        <span className="caption-xs font-medium text-ink-soft">Max. Last</span>
      </div>
      <div className="space-y-4 px-5 py-4">
        {notice ? (
          <div
            data-testid="heizung-status-band"
            className={cn(
              'flex items-start gap-2.5 rounded-none border-0 border-l-2 py-1 pl-3',
              notice.tone === 'critical' ? 'border-signal' : 'border-rule-strong'
            )}
            role={notice.tone === 'critical' ? 'alert' : 'status'}
          >
            {notice.tone === 'critical' ? (
              <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-signal" aria-hidden="true" />
            ) : (
              <Thermometer className="mt-0.5 h-5 w-5 shrink-0 text-ink-soft" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <p
                className={cn(
                  'text-sm font-semibold',
                  notice.tone === 'critical' ? 'text-signal' : 'text-ink'
                )}
              >
                {notice.title}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-soft">{notice.body}</p>
            </div>
          </div>
        ) : (
          <>
            <div className={cn(isStale && 'text-ink-soft')}>
              <div
                role="status"
                aria-live="polite"
                aria-atomic="true"
                className={isStale ? 'mb-3.5' : 'sr-only'}
              >
                {isStale && <CalculatorStaleBanner />}
              </div>

              {/* Main Result */}
              <div role="status" aria-live="polite" aria-atomic="true" className="space-y-2">
                <p className={cn('kicker', isStale ? 'text-ink-soft' : 'text-oxide')}>
                  Benötigte Heizleistung
                </p>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p
                    className={cn(
                      'measure text-3xl leading-none font-semibold tracking-tight',
                      isStale ? 'text-ink-soft' : 'text-ink'
                    )}
                  >
                    {formatNumberDe(Q_total, 0)}{' '}
                    <span className={cn('text-lg font-semibold', isStale ? 'text-ink-soft' : 'text-ink')}>
                      Watt
                    </span>
                  </p>
                </div>
                <p className="caption-xs text-ink-soft">
                  Das ist die Leistung, die deine Heizung am kältesten Tag mindestens bringen muss.
                </p>
              </div>
            </div>

            {/* Data-driven SVG Thermal Visuals */}
            <HeaterModulationBar
              heater={selectedHeater}
              designLoadW={Q_total}
              referenceLoadAtMinus10CW={referenceLoadAtMinus10C}
              isStale={isStale}
            />

            <HeatLossSplitBar
              transmissionW={Q_trans}
              ventilationW={Q_luft}
              totalW={Q_total}
              isStale={isStale}
            />

            {/* Flat Hairline-Accented Fit Status */}
            <div className="border-t border-rule pt-3.5">
              <ValidationCard validation={validation} recommendedName={recommendedName} />
            </div>

            {/* Single consolidated planner handoff (visible above the fold at 1280x800) */}
            {handoff}

            {/* Collapsible Secondary Metrics & Sizing Reference (closed by default on desktop lg+) */}
            <details
              data-testid="heizung-details-disclosure"
              open={detailsOpen}
              onToggle={(event) => {
                const nextOpen = event.currentTarget.open;
                if (nextOpen !== detailsOpen) {
                  setDetailsOverride(nextOpen);
                }
              }}
              className="group/details"
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 border-t border-control-border py-2.5 text-left transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-ink">
                    {detailsOpen
                      ? 'Details & Referenzwerte ausblenden'
                      : 'Details & Referenzwerte einblenden'}
                  </span>
                  <span className="caption-xs mt-0.5 block truncate text-ink-soft">
                    {formatNumberDe(area, 1)} m² · {formatNumberDe(volume, 1)} m³ ·{' '}
                    {formatNumberDe(Q_trans, 0)} W Transmission
                  </span>
                </span>
                <ChevronDown
                  className="h-4 w-4 shrink-0 text-ink-soft transition-transform group-open/details:rotate-180"
                  aria-hidden="true"
                />
              </summary>

              <div className="mt-1 space-y-3">
                {/* Flat Hairline-Divided Metrics & Thermal Loss Grid */}
                <div className="divide-y divide-rule border-t border-rule">
                  <div className="grid grid-cols-2 divide-x divide-rule">
                    <Metric
                      label="Oberfläche"
                      value={formatNumberDe(area, 1)}
                      unit="m²"
                      stale={isStale}
                      className="pr-2.5"
                    />
                    <Metric
                      label="Volumen"
                      value={formatNumberDe(volume, 1)}
                      unit="m³"
                      stale={isStale}
                      className="pl-2.5"
                    />
                  </div>
                  <div className="grid grid-cols-2 divide-x divide-rule">
                    <Metric
                      label="Luftwechsel"
                      value={formatNumberDe(airChangeRate, 2)}
                      unit="/h"
                      stale={isStale}
                      className="pr-2.5"
                      hint={
                        <InfoHint title="Luftwechselrate" align="left" compact>
                          Wie oft die komplette Innenluft pro Stunde ausgetauscht wird. 0,5 = dicht, 1,0 =
                          viele Fenster/Ritzen.
                        </InfoHint>
                      }
                    />
                    <Metric
                      label="U-Wert (Mix)"
                      value={formatNumberDe(U_mix, 2)}
                      unit="W/m²K"
                      stale={isStale}
                      className="pl-2.5"
                      hint={
                        <InfoHint title="U-Wert" align="right" compact>
                          Wie schnell Wärme durch die Wand verloren geht. 0,5 = sehr gut gedämmt, 2,0 = kaum
                          gedämmt.
                        </InfoHint>
                      }
                    />
                  </div>
                  <div className="grid grid-cols-2 divide-x divide-rule">
                    <div className="flex min-w-0 flex-col items-start gap-1 py-2.5 pr-2.5">
                      <div className="flex min-h-7 w-full min-w-0 items-center justify-between gap-1">
                        <span className="min-w-0 text-xs leading-tight font-medium text-ink-soft">
                          Transmission
                        </span>
                        <InfoHint title="Transmissionswärmeverlust" align="left" compact>
                          Wärme, die durch Wände, Fenster und Dach verloren geht. Sinkt mit besserer Dämmung.
                        </InfoHint>
                      </div>
                      <p
                        className={cn(
                          'measure text-lg font-semibold',
                          isStale ? 'text-ink-soft' : 'text-ink'
                        )}
                      >
                        {formatNumberDe(Q_trans, 0)}{' '}
                        <span className="caption-xs font-semibold text-ink-soft">W</span>
                      </p>
                    </div>
                    <div className="flex min-w-0 flex-col items-start gap-1 py-2.5 pl-2.5">
                      <div className="flex min-h-7 w-full min-w-0 items-center justify-between gap-1">
                        <span className="min-w-0 text-xs leading-tight font-medium hyphens-auto text-ink-soft">
                          Lüftungsverlust
                        </span>
                        <InfoHint title="Lüftungswärmeverlust" align="right" compact>
                          Wärme, die durch Frischluft-Zufuhr und Ritzen entweicht. Steigt mit mehr
                          Fensterfläche.
                        </InfoHint>
                      </div>
                      <p
                        className={cn(
                          'measure text-lg font-semibold',
                          isStale ? 'text-ink-soft' : 'text-ink'
                        )}
                      >
                        {formatNumberDe(Q_luft, 0)}{' '}
                        <span className="caption-xs font-semibold text-ink-soft">W</span>
                      </p>
                    </div>
                  </div>
                </div>

                {/* Sizing Reference */}
                <div className="border-t border-rule pt-3">
                  <p className="text-xs font-semibold text-ink">Referenzwerte</p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-ink-soft">
                    <li>
                      <strong className="text-ink">≤ 2.200 W:</strong> Ideal für kompakte 2-kW-Standheizungen.
                    </li>
                    <li>
                      <strong className="text-ink">2.200 – 4.500 W:</strong> Erfordert eine 4-kW-Heizung oder
                      zusätzliche Isolierung.
                    </li>
                    <li>
                      <strong className="text-ink">&gt; 4.500 W:</strong> Extrem hoher Bedarf. Überprüfe
                      Wärmebrücken oder nutze zwei getrennte Heizungen.
                    </li>
                  </ul>
                </div>
              </div>
            </details>
          </>
        )}
      </div>

      <div className="border-t border-rule px-5 py-2.5 text-center">
        <p className="caption-xs text-ink-soft">Thermodynamik-Berechnung nach Camper-Standard</p>
      </div>
    </section>
  );
}

type HeizungValidation = {
  readonly status: 'ok' | 'warning' | 'critical';
  readonly message: string;
};

type HeizungSnapshot =
  | {
      readonly kind: 'computed';
      readonly metrics: HeatLoadMetrics;
      readonly referenceLoadAtMinus10C: number;
      readonly selectedHeater: HeaterModel;
      readonly validation: HeizungValidation;
      readonly recommendedHeater: HeaterModel | null;
      readonly shareQuery: string;
    }
  | {
      readonly kind: 'no-heating-demand';
      readonly notice: ResultNotice;
      readonly shareQuery: string;
    };

function buildHeizungValidation(
  Q_total: number,
  Q_at_minus_10: number,
  selectedHeater: HeaterModel
): HeizungValidation {
  if (Q_total > selectedHeater.maxPower) {
    return {
      status: 'critical',
      message: `Heizung zu schwach: Das Fahrzeug erreicht bei Extremwetter nicht die Zieltemperatur. Die berechnete Heizlast (${formatNumberDe(Q_total, 0)} W) überschreitet die maximale Heizleistung von ${selectedHeater.name} (${selectedHeater.maxPower} W).`,
    };
  }

  if (Q_at_minus_10 < selectedHeater.minPower) {
    return {
      status: 'warning',
      message: `Die Heizung ist für die berechnete Last überdimensioniert: Selbst bei −10 °C liegt der Bedarf bei nur ${formatNumberDe(Q_at_minus_10, 0)} W und damit unter der minimalen Modulationsgrenze von ${selectedHeater.minPower} W. Häufiges Takten kann die Brennkammer belasten; prüfen, ob ein kleineres Gerät besser passt.`,
    };
  }

  return {
    status: 'ok',
    message: `Heizgerät ${selectedHeater.name} deckt die berechnete Last ab und liegt im Modulationsbereich.`,
  };
}

function findRecommendedHeater(Q_total: number, Q_at_minus_10: number): HeaterModel | null {
  if (Q_total <= 0) return null;
  const candidates = HEATER_CATALOG.filter((h) => Q_total <= h.maxPower && Q_at_minus_10 >= h.minPower);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.maxPower - b.maxPower);
  return candidates[0] ?? null;
}

// --- Main Client Component ---
export function HeizungRechnerClient() {
  const search = useLocationSearch();
  const hydrated = useMemo(
    () =>
      parseHeizungQuery(
        search,
        ALLOWED_VEHICLE_IDS,
        ALLOWED_HEATER_IDS,
        HEIZUNG_INSULATION_THICKNESS_OPTIONS
      ),
    [search]
  );

  const [savedVehicleId, setSavedVehicleId] = useState<string | undefined>(undefined);

  useEffect(() => {
    const saved = readSavedVehicleTemplateId();
    if (saved) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe vehicle hydration from localStorage
      setSavedVehicleId(saved);
    }
  }, []);

  const [vehicleOverride, setVehicleOverride] = useState<string | undefined>(undefined);
  const [heaterOverride, setHeaterOverride] = useState<string | undefined>(undefined);
  const [insulationThicknessOverride, setInsulationThicknessOverride] = useState<number | undefined>(
    undefined
  );
  // Die vier Freitextfelder halten ihren Rohtext, nicht eine geparste Zahl.
  // Grund: `Number('') || 0` machte aus einem leeren oder unsinnigen Feld die 0 —
  // und 0 ist bei Temperaturen ein Eingabewert. Rohtext erlaubt „unvollständig"
  // als eigenen Zustand und damit eine echte Rückmeldung statt stiller Default.
  const [tempInsideOverride, setTempInsideOverride] = useState<string | undefined>(undefined);
  const [tempOutsideOverride, setTempOutsideOverride] = useState<string | undefined>(undefined);
  const [windowAreaOverride, setWindowAreaOverride] = useState<string | undefined>(undefined);
  const [insulationCoverageOverride, setInsulationCoverageOverride] = useState<string | undefined>(undefined);
  const [quickHeatOverride, setQuickHeatOverride] = useState<boolean | undefined>(undefined);
  const [advancedOpenOverride, setAdvancedOpenOverride] = useState<boolean | null>(null);
  const [isResultsVisible, setIsResultsVisible] = useState<boolean>(false);
  const resultsAsideRef = useRef<HTMLElement | null>(null);

  const selectedVehicleId =
    vehicleOverride ?? hydrated.vehicleId ?? savedVehicleId ?? DEFAULT_VEHICLE_TEMPLATE.id;
  const selectedHeaterId = heaterOverride ?? hydrated.heaterId ?? DEFAULT_HEATER.id;
  const insulationThickness =
    insulationThicknessOverride ?? hydrated.insulationThicknessMm ?? DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM;
  const tempInside = tempInsideOverride ?? hydrated.tempInsideRaw ?? DEFAULT_TEMP_INSIDE;
  const tempOutside = tempOutsideOverride ?? hydrated.tempOutsideRaw ?? DEFAULT_TEMP_OUTSIDE;
  const windowArea = windowAreaOverride ?? hydrated.windowAreaRaw ?? DEFAULT_WINDOW_AREA;
  const insulationCoverage =
    insulationCoverageOverride ?? hydrated.insulationCoverageRaw ?? DEFAULT_INSULATION_COVERAGE;
  const quickHeat = quickHeatOverride ?? hydrated.quickHeat ?? DEFAULT_QUICK_HEAT;

  const hasUserEdited =
    vehicleOverride !== undefined ||
    heaterOverride !== undefined ||
    insulationThicknessOverride !== undefined ||
    tempInsideOverride !== undefined ||
    tempOutsideOverride !== undefined ||
    windowAreaOverride !== undefined ||
    insulationCoverageOverride !== undefined ||
    quickHeatOverride !== undefined;

  useEffect(() => {
    const target = resultsAsideRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsResultsVisible(entry.isIntersecting);
        }
      },
      { threshold: 0.05 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  const selectedVehicle = useMemo(
    () => vehicleTemplates.find((v) => v.id === selectedVehicleId) ?? DEFAULT_VEHICLE_TEMPLATE,
    [selectedVehicleId]
  );

  const selectedHeater = useMemo(
    () => HEATER_CATALOG.find((h) => h.id === selectedHeaterId) ?? DEFAULT_HEATER,
    [selectedHeaterId]
  );

  // Eingabegrenzen werden geprüft, nicht nur beschriftet: `DecimalInput` ist ein
  // Textfeld, dort wirkt ein HTML-`max` nicht (components/rechner/inputBounds.ts).
  const tempInsideError = calculatorFieldError(
    tempInside,
    'Die Wunsch-Temperatur',
    HEIZUNG_BOUNDS.tempInsideC,
    '°C'
  );
  const tempOutsideError = calculatorFieldError(
    tempOutside,
    'Die Außen-Temperatur',
    HEIZUNG_BOUNDS.tempOutsideC,
    '°C'
  );
  const windowAreaError = calculatorFieldError(
    windowArea,
    'Die Fensterfläche',
    HEIZUNG_BOUNDS.windowAreaM2,
    'm²'
  );
  const insulationCoverageError = calculatorFieldError(
    insulationCoverage,
    'Der Abdeckungsgrad',
    HEIZUNG_BOUNDS.insulationCoveragePercent,
    '%'
  );

  const activeErrorCount = [
    tempInsideError,
    tempOutsideError,
    windowAreaError,
    insulationCoverageError,
  ].filter((message) => message !== undefined).length;

  const hasCustomAdvancedFromUrl =
    (hydrated.windowAreaRaw !== undefined && parseCalculatorInput(hydrated.windowAreaRaw) !== 1) ||
    (hydrated.insulationCoverageRaw !== undefined &&
      parseCalculatorInput(hydrated.insulationCoverageRaw) !== 85) ||
    hydrated.quickHeat === true;
  const hasAdvancedError = windowAreaError !== undefined || insulationCoverageError !== undefined;
  const advancedOpen = hasAdvancedError ? true : (advancedOpenOverride ?? hasCustomAdvancedFromUrl);

  const { currentValid, assessmentFailureReason } = useMemo<{
    currentValid: HeizungSnapshot | null;
    assessmentFailureReason: HeizlastReason | null;
  }>(() => {
    if (activeErrorCount > 0) {
      return { currentValid: null, assessmentFailureReason: null };
    }
    const inside = parseCalculatorInput(tempInside);
    const outside = parseCalculatorInput(tempOutside);
    const windows = parseCalculatorInput(windowArea);
    const coverage = parseCalculatorInput(insulationCoverage);
    if (inside === null || outside === null || windows === null || coverage === null) {
      return { currentValid: null, assessmentFailureReason: null };
    }

    const shareQuery = serializeHeizungQuery({
      vehicleId: selectedVehicle.id,
      heaterId: selectedHeater.id,
      insulationThicknessMm: insulationThickness,
      tempInsideC: inside,
      tempOutsideC: outside,
      windowAreaM2: windows,
      insulationCoveragePercent: coverage,
      quickHeat,
    });

    const assessment = assessHeizlast({
      vehicle: {
        length: selectedVehicle.length,
        width: selectedVehicle.width,
        height: selectedVehicle.height,
      },
      insulationThicknessMm: insulationThickness,
      tempInsideC: inside,
      tempOutsideC: outside,
      windowAreaM2: windows,
      insulationCoveragePercent: coverage,
      quickHeat,
    });

    if (!assessment.ok) {
      if (assessment.reason === 'no-heating-demand') {
        return {
          currentValid: {
            kind: 'no-heating-demand',
            notice: noticeFor('no-heating-demand'),
            shareQuery,
          },
          assessmentFailureReason: null,
        };
      }
      return { currentValid: null, assessmentFailureReason: assessment.reason };
    }

    return {
      currentValid: {
        kind: 'computed',
        metrics: assessment.metrics,
        referenceLoadAtMinus10C: assessment.referenceLoadAtMinus10C,
        selectedHeater,
        validation: buildHeizungValidation(
          assessment.metrics.Q_total,
          assessment.referenceLoadAtMinus10C,
          selectedHeater
        ),
        recommendedHeater: findRecommendedHeater(
          assessment.metrics.Q_total,
          assessment.referenceLoadAtMinus10C
        ),
        shareQuery,
      },
      assessmentFailureReason: null,
    };
  }, [
    activeErrorCount,
    selectedVehicle,
    selectedHeater,
    insulationThickness,
    tempInside,
    tempOutside,
    windowArea,
    insulationCoverage,
    quickHeat,
  ]);

  useSyncCalculatorQuery(currentValid?.shareQuery ?? null, hasUserEdited);

  const { displayedSnapshot, isStale, preserveLastValid } = useLastValidCalculation({
    allEmpty: false,
    currentValid,
    invalidMessage: `Bitte korrigiere die markierten Felder (${activeErrorCount}).`,
  });

  const handleSelectVehicle = useCallback(
    (vehicleId: string) => {
      preserveLastValid();
      setVehicleOverride(vehicleId);
      writeSavedVehicleTemplateId(vehicleId);
    },
    [preserveLastValid]
  );

  const handleSelectHeater = useCallback(
    (heaterId: string) => {
      preserveLastValid();
      setHeaterOverride(heaterId);
    },
    [preserveLastValid]
  );

  const handleInsulationThicknessChange = useCallback(
    (next: number) => {
      preserveLastValid();
      setInsulationThicknessOverride(next);
    },
    [preserveLastValid]
  );

  const handleTempInsideChange = useCallback(
    (next: string) => {
      preserveLastValid();
      setTempInsideOverride(next);
    },
    [preserveLastValid]
  );

  const handleTempOutsideChange = useCallback(
    (next: string) => {
      preserveLastValid();
      setTempOutsideOverride(next);
    },
    [preserveLastValid]
  );

  const handleWindowAreaChange = useCallback(
    (next: string) => {
      preserveLastValid();
      setWindowAreaOverride(next);
    },
    [preserveLastValid]
  );

  const handleInsulationCoverageChange = useCallback(
    (next: string) => {
      preserveLastValid();
      setInsulationCoverageOverride(next);
    },
    [preserveLastValid]
  );

  const handleQuickHeatChange = useCallback(
    (next: boolean) => {
      preserveLastValid();
      setQuickHeatOverride(next);
    },
    [preserveLastValid]
  );

  const computedSnapshot = displayedSnapshot?.kind === 'computed' ? displayedSnapshot : null;

  const area = computedSnapshot ? computedSnapshot.metrics.area : 0;
  const volume = computedSnapshot ? computedSnapshot.metrics.volume : 0;
  const airChangeRate = computedSnapshot ? computedSnapshot.metrics.airChangeRate : 0.5;
  const U_mix = computedSnapshot ? computedSnapshot.metrics.U_mix : 0;
  const Q_trans = computedSnapshot ? computedSnapshot.metrics.Q_trans : 0;
  const Q_luft = computedSnapshot ? computedSnapshot.metrics.Q_luft : 0;
  const Q_total = computedSnapshot ? computedSnapshot.metrics.Q_total : 0;
  const referenceLoadAtMinus10C = computedSnapshot ? computedSnapshot.referenceLoadAtMinus10C : 0;
  const displayedHeater = computedSnapshot ? computedSnapshot.selectedHeater : selectedHeater;

  const notice = useMemo<ResultNotice | null>(() => {
    if (displayedSnapshot?.kind === 'no-heating-demand') {
      return displayedSnapshot.notice;
    }
    if (computedSnapshot !== null) {
      return null;
    }
    if (assessmentFailureReason !== null) {
      return noticeFor(assessmentFailureReason);
    }
    return {
      tone: 'critical',
      title: 'Eingabe außerhalb des zulässigen Bereichs',
      body: `Bitte korrigiere die markierten Felder (${activeErrorCount}).`,
    };
  }, [displayedSnapshot, computedSnapshot, assessmentFailureReason, activeErrorCount]);

  const validation = computedSnapshot?.validation ?? { status: 'ok', message: '' };
  const recommendedHeater = computedSnapshot?.recommendedHeater ?? null;

  const mobileStatusLabel = notice
    ? notice.tone === 'critical'
      ? 'Eingabe prüfen'
      : 'Kein Bedarf'
    : validation.status === 'critical'
      ? 'Zu schwach'
      : validation.status === 'warning'
        ? 'Überdimensioniert'
        : 'Passend';

  const mobileStatusTone = notice
    ? notice.tone === 'critical'
      ? 'text-signal'
      : 'text-ink-soft'
    : isStale
      ? 'text-ink-soft'
      : validation.status === 'critical'
        ? 'text-signal'
        : validation.status === 'warning'
          ? 'text-warn-warning'
          : 'text-moss';

  const handoffNode =
    computedSnapshot !== null && computedSnapshot.metrics.Q_total > 0 ? (
      <SizingHandoffFooter
        summary={`Übergibt ${computedSnapshot.selectedHeater.name} (${Math.round((computedSnapshot.selectedHeater.maxPower / 1000) * 10) / 10} kW, ${computedSnapshot.selectedHeater.electricWatts} W bei ${formatHeaterVoltageLabel(computedSnapshot.selectedHeater.supportedVoltages)}) bei ${formatNumberDe(computedSnapshot.metrics.Q_total, 0)} W Heizlast an den Schaltplan.`}
        shareQuery={computedSnapshot.shareQuery}
        transferDisabled={isStale}
        onTransfer={() => {
          if (isStale) return;
          useAppStore.getState().setSizingHandoff('heater', {
            heaterId: computedSnapshot.selectedHeater.id,
            heaterName: computedSnapshot.selectedHeater.name,
            heaterClassKw: Math.round((computedSnapshot.selectedHeater.maxPower / 1000) * 10) / 10,
            fuelType: computedSnapshot.selectedHeater.type,
            heatLoadW: Math.round(computedSnapshot.metrics.Q_total),
            electricWatts: computedSnapshot.selectedHeater.electricWatts,
            supportedVoltages: [...computedSnapshot.selectedHeater.supportedVoltages],
            updatedAt: Date.now(),
          });
        }}
      />
    ) : null;

  return (
    <div className="mx-auto w-full max-w-5xl px-5 py-6 lg:py-8">
      {/* Header */}
      <div>
        <p className="kicker text-copper">Werkzeug</p>
        <h1
          className={cn(
            'mt-1.5 font-display text-2xl font-semibold tracking-tight text-ink md:text-2xl',
            outfit.className
          )}
        >
          Heizlast-Rechner
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-ink-soft">
          Berechne die benötigte Heizleistung aus Fahrzeug, Dämmung und Wunschtemperatur — inklusive
          Empfehlung, welches Modell passt.
        </p>
      </div>

      {/* Two-Column Calculator Layout */}
      <div className="mt-6 grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_380px] print:grid-cols-1">
        {/* Left Input Column — Open Hairline-Divided Worksheet */}
        <div className="min-w-0">
          {/* Non-sticky inline section jump row */}
          <nav
            aria-label="Abschnitte"
            className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-rule print:hidden"
          >
            <SectionAnchor id="section-fahrzeug" label="Fahrzeug" />
            <SectionAnchor id="section-heizgeraet" label="Heizgerät" />
            <SectionAnchor id="section-temperatur" label="Temperatur" />
            <SectionAnchor id="section-daemmung" label="Dämmung" />
            <SectionAnchor
              id="section-erweitert"
              label="Erweitert"
              onClick={() => setAdvancedOpenOverride(true)}
            />
            <SectionAnchor id="section-ergebnis" label="Ergebnis" className="lg:hidden" />
          </nav>

          <div className="divide-y divide-rule">
            <VehicleConfiguration
              selectedVehicleId={selectedVehicleId}
              setSelectedVehicleId={handleSelectVehicle}
            />

            <HeaterSelection
              selectedHeaterId={selectedHeaterId}
              setSelectedHeaterId={handleSelectHeater}
              recommendedHeaterId={recommendedHeater?.id ?? null}
            />

            <TemperatureInputs
              tempInside={tempInside}
              setTempInside={handleTempInsideChange}
              tempInsideError={tempInsideError}
              tempOutside={tempOutside}
              setTempOutside={handleTempOutsideChange}
              tempOutsideError={tempOutsideError}
            />

            <InsulationInputs
              insulationThickness={insulationThickness}
              setInsulationThickness={handleInsulationThicknessChange}
            />

            <AdvancedParameters
              windowArea={windowArea}
              setWindowArea={handleWindowAreaChange}
              windowAreaError={windowAreaError}
              insulationCoverage={insulationCoverage}
              setInsulationCoverage={handleInsulationCoverageChange}
              insulationCoverageError={insulationCoverageError}
              quickHeat={quickHeat}
              setQuickHeat={handleQuickHeatChange}
              tempOutside={tempOutside}
              tempInside={tempInside}
              open={advancedOpen}
              onOpenChange={setAdvancedOpenOverride}
            />
          </div>
        </div>

        {/* Right Sticky Live Result Rail */}
        <aside
          ref={resultsAsideRef}
          className="min-w-0 lg:sticky lg:top-[calc(var(--site-header-height)+1rem)] lg:z-overlay lg:max-h-[calc(100dvh-var(--site-header-height)-2rem)] lg:overflow-y-auto print:static print:top-auto print:z-auto print:max-h-none print:overflow-visible"
        >
          <ResultsView
            area={area}
            volume={volume}
            airChangeRate={airChangeRate}
            U_mix={U_mix}
            Q_trans={Q_trans}
            Q_luft={Q_luft}
            Q_total={Q_total}
            referenceLoadAtMinus10C={referenceLoadAtMinus10C}
            selectedHeater={displayedHeater}
            validation={validation}
            notice={notice}
            isStale={isStale}
            recommendedName={recommendedHeater?.name ?? null}
            handoff={handoffNode}
          />
        </aside>
      </div>

      {/* Mobile & Tablet Fixed Bottom Summary Bar (< lg), hidden while #section-ergebnis is visible */}
      {!isResultsVisible && (
        <div
          data-testid="heizung-mobile-summary-bar"
          className="fixed inset-x-0 bottom-[var(--mobile-bottom-nav-height)] z-overlay border-t border-rule bg-bone px-4 py-2 md:bottom-0 lg:hidden print:hidden"
        >
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <div className="flex min-w-0 items-baseline gap-2">
              <span className={cn('measure text-lg font-semibold', isStale ? 'text-ink-soft' : 'text-ink')}>
                {computedSnapshot !== null && !notice ? `${formatNumberDe(Q_total, 0)} W` : '—'}
              </span>
              <span className={cn('truncate text-xs font-semibold', mobileStatusTone)}>
                {mobileStatusLabel}
              </span>
            </div>
            <a
              href="#section-ergebnis"
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 bg-oxide px-3 py-2 text-xs font-semibold text-on-signal transition-colors hover:bg-oxide/90 focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
            >
              <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
              Zum Ergebnis
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
