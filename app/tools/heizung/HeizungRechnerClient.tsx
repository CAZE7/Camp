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
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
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
  Snowflake,
  Ruler,
  Wind,
  Flame,
  Home,
  Check,
  Gauge,
} from 'lucide-react';
import { DecimalInput } from '../../../components/ui/DecimalInput';
import { formatNumberDe } from '@/components/nodes/formatNumber';
import { fieldIssue, HEIZUNG_BOUNDS, parseDecimal } from '@/components/rechner/inputBounds';
import { SizingHandoffFooter } from '@/components/rechner/SizingHandoffFooter';
import {
  assessHeizlast,
  DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM,
  HEIZUNG_INSULATION_THICKNESS_OPTIONS,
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
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-control-border bg-bone text-ink-soft group-hover/info-trigger:bg-paper">
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </summary>
      <div
        ref={panelRef}
        className={cn(
          'z-popover w-60 max-w-[calc(100vw-2rem)] border border-rule bg-bone p-3 text-xs leading-relaxed text-ink-soft shadow-lg',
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
  icon,
  className,
}: {
  id: string;
  label: string;
  icon: React.ReactNode;
  className?: string;
}) {
  return (
    <a
      href={`#${id}`}
      className={cn(
        'flex min-h-11 items-center gap-1.5 border border-control-border bg-bone px-2.5 py-2 text-xs font-medium text-ink hover:bg-paper focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none',
        className
      )}
    >
      <span aria-hidden="true" className="text-copper">
        {icon}
      </span>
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
    <Card
      className="scroll-mt-24 rounded-none border border-rule bg-bone shadow-none ring-0"
      id="section-fahrzeug"
    >
      <CardHeader>
        <CardTitle className="kicker flex items-center gap-2 text-ink-soft">
          <Home className="h-4 w-4" aria-hidden="true" />
          Fahrzeug-Konfiguration
        </CardTitle>
        <CardDescription className="text-sm text-ink-soft">
          Wähle dein Fahrzeug — Länge, Breite und Höhe werden automatisch übernommen.
        </CardDescription>
      </CardHeader>
      <CardContent>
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
          className="h-12 border-control-border bg-bone text-base font-medium"
        >
          {vehicleTemplates.map((v) => (
            <option key={v.id} value={v.id}>
              {v.brand} {v.model} – {v.version}
            </option>
          ))}
        </NativeSelect>
      </CardContent>
    </Card>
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
  return (
    <Card
      className="scroll-mt-24 rounded-none border border-rule bg-bone shadow-none ring-0"
      id="section-heizgeraet"
    >
      <CardHeader>
        <CardTitle className="kicker flex items-center gap-2 text-ink-soft">
          <Flame className="h-4 w-4" aria-hidden="true" />
          Heizgeräte-Katalog
        </CardTitle>
        <CardDescription className="text-sm text-ink-soft">
          {recommendedHeaterId ? (
            <>
              Empfohlen für dein Setup:{' '}
              <strong className="text-oxide">
                {HEATER_CATALOG.find((h) => h.id === recommendedHeaterId)?.name}
              </strong>
              .
            </>
          ) : (
            <>Wähle ein Modell — die Empfehlung erscheint, sobald deine Eingaben vollständig sind.</>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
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
          className="h-12 border-control-border bg-bone text-base font-medium"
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

        {selected && (
          <div className="border border-rule bg-paper p-3 text-sm text-ink-soft">{selected.description}</div>
        )}

        {recommendedHeaterId && recommendedHeaterId !== selectedHeaterId && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setSelectedHeaterId(recommendedHeaterId)}
            className="w-full gap-2 border-oxide/40 text-oxide hover:bg-paper"
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            Empfehlung übernehmen: {HEATER_CATALOG.find((h) => h.id === recommendedHeaterId)?.name}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Zahlenfeld mit geprüfter Obergrenze.
 *
 * `min`/`max` an einem `DecimalInput` sind Dekoration — das Feld erzwingt
 * `type="text"` (Komma-Fix, siehe `components/ui/DecimalInput.tsx`), und ein
 * HTML-`max` in einem Textfeld wirkt nicht. Die Grenze wird deshalb hier
 * geprüft und als Text ausgewiesen; der Wertverzicht bleibt sichtbar, statt
 * dass eine Zahl stillschweigend durchrechnet wird.
 */
function BoundedField({
  id,
  label,
  unit,
  bounds,
  labelForRange,
  value,
  onValueChange,
}: {
  id: string;
  label: React.ReactNode;
  unit: string;
  bounds: { min: number; max: number };
  labelForRange: string;
  value: string;
  onValueChange: (raw: string) => void;
}) {
  const message = fieldIssue(value, labelForRange, bounds, unit);

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        {label}
        <div className="relative shrink-0">
          <DecimalInput
            id={id}
            min={bounds.min}
            max={bounds.max}
            value={value}
            onChange={(event) => onValueChange(event.target.value)}
            className="h-11 w-24 border-control-border bg-paper pr-9 text-center text-lg font-semibold text-ink"
            aria-describedby={message ? `${id}-fehler` : `${id}-einheit`}
            aria-invalid={message ? true : undefined}
          />
          <span
            id={`${id}-einheit`}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-sm font-semibold text-ink-soft"
          >
            {unit}
          </span>
        </div>
      </div>
      {message && (
        <p id={`${id}-fehler`} role="alert" className="mt-1.5 text-xs text-signal">
          {message}
        </p>
      )}
    </div>
  );
}

function TemperatureInputs({
  tempInside,
  setTempInside,
  tempOutside,
  setTempOutside,
}: {
  tempInside: string;
  setTempInside: (val: string) => void;
  tempOutside: string;
  setTempOutside: (val: string) => void;
}) {
  const tempInsideValue = parseDecimal(tempInside) ?? HEIZUNG_BOUNDS.tempInsideC.min;
  const tempOutsideValue = parseDecimal(tempOutside) ?? HEIZUNG_BOUNDS.tempOutsideC.min;
  return (
    <div className="grid scroll-mt-24 grid-cols-1 gap-6 md:grid-cols-2" id="section-temperatur">
      <Card className="rounded-none border border-rule bg-bone shadow-none ring-0">
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="kicker font-heading flex w-full items-center gap-2 px-4 text-base leading-snug font-medium text-ink-soft">
            <Thermometer className="h-4 w-4 text-copper" aria-hidden="true" />
            Wunsch-Temperatur
          </legend>
          <p className="mt-1 px-4 text-sm text-ink-soft">Gemütliche Innenraum-Temperatur.</p>
          <CardContent className="mt-4 space-y-4">
            <BoundedField
              id="temp-inside"
              label={
                <Label htmlFor="temp-inside" className="text-sm font-medium text-ink">
                  Innentemperatur
                </Label>
              }
              unit="°C"
              bounds={HEIZUNG_BOUNDS.tempInsideC}
              labelForRange="Die Wunsch-Temperatur"
              value={tempInside}
              onValueChange={setTempInside}
            />
            <StepperSlider
              min={HEIZUNG_BOUNDS.tempInsideC.min}
              max={HEIZUNG_BOUNDS.tempInsideC.max}
              step={0.5}
              value={tempInsideValue}
              onChange={(val) => setTempInside(String(val))}
              unit="°C"
              ariaLabel="Innentemperatur"
              className="mt-2"
            />
          </CardContent>
        </fieldset>
      </Card>

      <Card className="rounded-none border border-rule bg-bone shadow-none ring-0">
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="kicker font-heading flex w-full items-center gap-2 px-4 text-base leading-snug font-medium text-ink-soft">
            <Snowflake className="h-4 w-4 text-warn-info" aria-hidden="true" />
            Außen-Temperatur
          </legend>
          <p className="mt-1 px-4 text-sm text-ink-soft">Extremwert für den Auslegungsfall.</p>
          <CardContent className="mt-4 space-y-4">
            <BoundedField
              id="temp-outside"
              label={
                <Label htmlFor="temp-outside" className="text-sm font-medium text-ink">
                  Außentemperatur
                </Label>
              }
              unit="°C"
              bounds={HEIZUNG_BOUNDS.tempOutsideC}
              labelForRange="Die Außen-Temperatur"
              value={tempOutside}
              onValueChange={setTempOutside}
            />
            <StepperSlider
              min={HEIZUNG_BOUNDS.tempOutsideC.min}
              max={HEIZUNG_BOUNDS.tempOutsideC.max}
              step={0.5}
              value={tempOutsideValue}
              onChange={(val) => setTempOutside(String(val))}
              unit="°C"
              ariaLabel="Außentemperatur"
              className="mt-2"
            />
          </CardContent>
        </fieldset>
      </Card>
    </div>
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
    <Card
      className="scroll-mt-24 rounded-none border border-rule bg-bone shadow-none ring-0"
      id="section-daemmung"
    >
      <CardHeader>
        <CardTitle id="insulation-thickness-title" className="kicker flex items-center gap-2 text-ink-soft">
          <Ruler className="h-4 w-4" aria-hidden="true" />
          Isolierung (Armaflex-Stärke)
        </CardTitle>
        <CardDescription className="text-sm text-ink-soft">
          Faustregel: 19 mm sind der Standard für Wand und Decke, 9 mm für den Boden.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div
          role="group"
          aria-labelledby="insulation-thickness-title"
          className="grid grid-cols-2 gap-3 md:grid-cols-5"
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
                  'flex h-14 flex-col items-center justify-center gap-0.5',
                  active && 'bg-ink text-paper hover:bg-ink/90'
                )}
              >
                <span className="text-lg leading-none font-semibold">{val}</span>
                <span className="caption-xs font-semibold tracking-widest uppercase opacity-80">mm</span>
              </Button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

function AdvancedParameters({
  windowArea,
  setWindowArea,
  insulationCoverage,
  setInsulationCoverage,
  quickHeat,
  setQuickHeat,
  tempOutside,
  tempInside,
}: {
  windowArea: string;
  setWindowArea: (val: string) => void;
  insulationCoverage: string;
  setInsulationCoverage: (val: string) => void;
  quickHeat: boolean;
  setQuickHeat: (val: boolean) => void;
  tempOutside: string;
  tempInside: string;
}) {
  const windowAreaValue = parseDecimal(windowArea) ?? HEIZUNG_BOUNDS.windowAreaM2.min;
  const coverageValue = parseDecimal(insulationCoverage) ?? HEIZUNG_BOUNDS.insulationCoveragePercent.min;
  const insideText = parseDecimal(tempInside);
  const outsideText = parseDecimal(tempOutside);
  return (
    <Card
      className="scroll-mt-24 rounded-none border border-rule bg-bone shadow-none ring-0"
      id="section-erweitert"
    >
      <CardHeader>
        <CardTitle className="kicker flex items-center gap-2 text-ink-soft">
          <Wind className="h-4 w-4" aria-hidden="true" />
          Erweiterte Parameter
        </CardTitle>
        <CardDescription className="text-sm text-ink-soft">
          Feinjustierung — die Voreinstellungen liefern realistische Werte.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        {/* Fensterfläche */}
        <div className="space-y-4">
          <BoundedField
            id="window-area"
            label={
              <div className="flex items-center gap-2">
                <Label htmlFor="window-area" className="text-sm font-medium text-ink">
                  Fensterfläche
                </Label>
                <InfoHint title="Fensterfläche">
                  Summe aller verglasten Flächen. Faustregel: kleines Heckfenster ≈ 0,3 m², große
                  Seitenscheibe ≈ 0,8 m².
                </InfoHint>
              </div>
            }
            unit="m²"
            bounds={HEIZUNG_BOUNDS.windowAreaM2}
            labelForRange="Die Fensterfläche"
            value={windowArea}
            onValueChange={setWindowArea}
          />
          <StepperSlider
            min={HEIZUNG_BOUNDS.windowAreaM2.min}
            max={HEIZUNG_BOUNDS.windowAreaM2.max}
            step={0.1}
            value={windowAreaValue}
            onChange={(val) => setWindowArea(String(val))}
            unit=" m²"
            ariaLabel="Fensterfläche"
            className="mt-2"
          />
        </div>

        {/* Abdeckungsgrad */}
        <div className="space-y-4">
          <BoundedField
            id="insulation-coverage"
            label={
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <Label htmlFor="insulation-coverage" className="text-sm font-medium text-ink">
                    Abdeckungsgrad der Dämmung
                  </Label>
                  <InfoHint title="Abdeckungsgrad">
                    Wie viel Prozent der Innenwand tatsächlich mit Armaflex belegt sind. 100 % schafft niemand
                    — Holme, Türrahmen und Fensterausschnitte fressen 10–15 %.
                  </InfoHint>
                </div>
                <p className="caption-xs mt-1 text-ink-soft">Realistisch: 80–90 %.</p>
              </div>
            }
            unit="%"
            bounds={HEIZUNG_BOUNDS.insulationCoveragePercent}
            labelForRange="Der Abdeckungsgrad"
            value={insulationCoverage}
            onValueChange={setInsulationCoverage}
          />
          <StepperSlider
            min={HEIZUNG_BOUNDS.insulationCoveragePercent.min}
            max={HEIZUNG_BOUNDS.insulationCoveragePercent.max}
            step={1}
            value={coverageValue}
            onChange={(val) => setInsulationCoverage(String(val))}
            unit="%"
            ariaLabel="Abdeckungsgrad der Dämmung"
            className="mt-2"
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
                  Gibt extra Power, damit der Van nicht Stunden braucht, um von {outsideText}°C auf{' '}
                  {insideText}°C zu kommen (+30 % Reserve).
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
      </CardContent>
    </Card>
  );
}

function Metric({
  label,
  value,
  unit,
  hint,
}: {
  label: string;
  value: string;
  unit: string;
  hint?: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-1 border border-rule bg-bone p-2.5">
      <div className="flex min-h-7 w-full min-w-0 items-center justify-between gap-1 text-copper">
        <span className="kicker min-w-0 leading-tight tracking-normal text-ink-soft">{label}</span>
        {hint}
      </div>
      <p className="measure text-lg font-semibold text-ink">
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
      <div className="warn-card warn-card-critical" role="alert">
        <AlertOctagon className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
        <div>
          <p className="text-base font-semibold">Fehler: Heizung zu schwach (unterdimensioniert)</p>
          <p className="mt-1 text-sm leading-relaxed">{validation.message}</p>
          {recommendedName && (
            <p className="mt-2 text-sm">
              <strong>Lösung:</strong> Wähle {recommendedName} — deckt die berechnete Last ab.
            </p>
          )}
        </div>
      </div>
    );
  }
  if (validation.status === 'warning') {
    return (
      <div className="warn-card warn-card-warning" role="alert">
        <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
        <div>
          <p className="text-base font-semibold">Hinweis: Heizung überdimensioniert (häufiges Takten)</p>
          <p className="mt-1 text-sm leading-relaxed">{validation.message}</p>
          {recommendedName && (
            <p className="mt-2 text-sm">
              <strong>Lösung:</strong> Ein kleineres Gerät wie {recommendedName} liegt näher an der
              berechneten Last.
            </p>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="warn-card warn-card-ok" role="status">
      <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
      <div>
        <p className="text-base font-semibold">Auslegung passt</p>
        <p className="mt-1 text-sm leading-relaxed">{validation.message}</p>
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
  validation,
  notice,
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
  selectedHeater: HeaterModel;
  validation: { status: string; message: string };
  /**
   * Warum es kein Ergebnis gibt — `null` heißt: gerechnet werden durfte.
   *
   * Bewusst kein freier Text: der Ton (Hinweis vs. Fehler) ist Teil des
   * Contracts, damit „außen ist es wärmer als innen" nicht als Defekt aussieht.
   */
  notice: ResultNotice | null;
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
    <Card
      className="scroll-mt-24 gap-0 rounded-none border border-rule bg-bone py-0 shadow-none ring-0"
      id="section-ergebnis"
    >
      <CardHeader className="border-b border-rule bg-paper px-4 py-3">
        <CardTitle className="kicker flex items-center gap-2 text-ink-soft">
          <Gauge className="h-4 w-4 text-copper" aria-hidden="true" />
          Ergebnisse &amp; Sicherheitsanalyse
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3.5 px-4 py-4">
        {notice ? (
          <div
            className={cn('warn-card', notice.tone === 'critical' ? 'warn-card-critical' : 'warn-card-info')}
            role={notice.tone === 'critical' ? 'alert' : 'status'}
          >
            {notice.tone === 'critical' ? (
              <AlertOctagon className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
            ) : (
              <Thermometer className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
            )}
            <div>
              <p className="text-base font-semibold">{notice.title}</p>
              <p className="mt-1 text-sm leading-relaxed">{notice.body}</p>
            </div>
          </div>
        ) : (
          <>
            {/* Main Result & Fit Status */}
            <div className="space-y-2.5 border border-oxide/30 bg-paper p-3.5">
              <div role="status" aria-live="polite" aria-atomic="true" className="space-y-2.5">
                <p className="kicker text-oxide">Benötigte Heizleistung</p>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="measure text-3xl leading-none font-semibold tracking-tight text-ink">
                    {formatNumberDe(Q_total, 0)} <span className="text-lg font-semibold text-ink">Watt</span>
                  </p>
                  <p className="caption-xs font-semibold text-ink-soft">Max. Last</p>
                </div>
                <p className="caption-xs text-ink-soft">
                  Das ist die Leistung, die deine Heizung am kältesten Tag mindestens bringen muss.
                </p>
              </div>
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
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 border border-control-border bg-paper px-3 py-2.5 text-left transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none [&::-webkit-details-marker]:hidden">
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

              <div className="mt-3 space-y-3.5">
                {/* 2x2 Metrics Grid */}
                <div className="grid grid-cols-2 gap-2.5">
                  <Metric label="Oberfläche" value={formatNumberDe(area, 1)} unit="m²" />
                  <Metric label="Volumen" value={formatNumberDe(volume, 1)} unit="m³" />
                  <Metric
                    label="Luftwechsel"
                    value={formatNumberDe(airChangeRate, 2)}
                    unit="/h"
                    hint={
                      <InfoHint title="Luftwechselrate" align="left" compact>
                        Wie oft die komplette Innenluft pro Stunde ausgetauscht wird. 0,5 = dicht, 1,0 = viele
                        Fenster/Ritzen.
                      </InfoHint>
                    }
                  />
                  <Metric
                    label="U-Wert (Mix)"
                    value={formatNumberDe(U_mix, 2)}
                    unit="W/m²K"
                    hint={
                      <InfoHint title="U-Wert" align="right" compact>
                        Wie schnell Wärme durch die Wand verloren geht. 0,5 = sehr gut gedämmt, 2,0 = kaum
                        gedämmt.
                      </InfoHint>
                    }
                  />
                </div>

                {/* Thermal Loss Breakdown */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="flex min-w-0 flex-col items-start gap-1 border border-rule bg-paper p-2.5">
                    <div className="flex min-h-7 w-full min-w-0 items-center justify-between gap-1">
                      <span className="kicker min-w-0 leading-tight tracking-normal text-ink-soft">
                        Transmission
                      </span>
                      <InfoHint title="Transmissionswärmeverlust" align="left" compact>
                        Wärme, die durch Wände, Fenster und Dach verloren geht. Sinkt mit besserer Dämmung.
                      </InfoHint>
                    </div>
                    <p className="measure text-lg font-semibold text-ink">
                      {formatNumberDe(Q_trans, 0)}{' '}
                      <span className="caption-xs font-semibold text-ink-soft">W</span>
                    </p>
                  </div>
                  <div className="flex min-w-0 flex-col items-start gap-1 border border-rule bg-paper p-2.5">
                    <div className="flex min-h-7 w-full min-w-0 items-center justify-between gap-1">
                      <span className="kicker min-w-0 leading-tight tracking-normal hyphens-auto text-ink-soft">
                        Lüftungsverlust
                      </span>
                      <InfoHint title="Lüftungswärmeverlust" align="right" compact>
                        Wärme, die durch Frischluft-Zufuhr und Ritzen entweicht. Steigt mit mehr
                        Fensterfläche.
                      </InfoHint>
                    </div>
                    <p className="measure text-lg font-semibold text-ink">
                      {formatNumberDe(Q_luft, 0)}{' '}
                      <span className="caption-xs font-semibold text-ink-soft">W</span>
                    </p>
                  </div>
                </div>

                {/* Sizing Reference */}
                <div className="border border-rule bg-paper p-3">
                  <p className="kicker text-ink-soft">Referenzwerte</p>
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
      </CardContent>

      <CardFooter className="justify-center border-t border-rule bg-paper py-2.5">
        <p className="caption-xs font-semibold tracking-widest text-ink-soft uppercase">
          Thermodynamik-Berechnung nach Camper-Standard
        </p>
      </CardFooter>
    </Card>
  );
}

// --- Main Client Component ---
export function HeizungRechnerClient() {
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(DEFAULT_VEHICLE_TEMPLATE.id);

  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get('vehicle');
    if (param && vehicleTemplates.some((v) => v.id === param)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe vehicle hydration from URL/localStorage
      setSelectedVehicleId(param);
      return;
    }
    const saved = readSavedVehicleTemplateId();
    if (saved) {
      setSelectedVehicleId(saved);
    }
  }, []);

  const handleSelectVehicle = useCallback((vehicleId: string) => {
    setSelectedVehicleId(vehicleId);
    writeSavedVehicleTemplateId(vehicleId);
  }, []);
  const [insulationThickness, setInsulationThickness] = useState<number>(
    DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM
  );
  // Die vier Freitextfelder halten ihren Rohtext, nicht eine geparste Zahl.
  // Grund: `Number('') || 0` machte aus einem leeren oder unsinnigen Feld die 0 —
  // und 0 ist bei Temperaturen ein Eingabewert. Rohtext erlaubt „unvollständig"
  // als eigenen Zustand und damit eine echte Rückmeldung statt stiller Default.
  const [tempInside, setTempInside] = useState<string>('20');
  const [tempOutside, setTempOutside] = useState<string>('-10');

  const [windowArea, setWindowArea] = useState<string>('1');
  const [insulationCoverage, setInsulationCoverage] = useState<string>('85');
  const [quickHeat, setQuickHeat] = useState<boolean>(false);
  const [selectedHeaterId, setSelectedHeaterId] = useState<string>(DEFAULT_HEATER.id);
  const [isResultsVisible, setIsResultsVisible] = useState<boolean>(false);
  const resultsAsideRef = useRef<HTMLElement | null>(null);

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
  const inputIssues = useMemo<string[]>(() => {
    const entries: Array<[string, string, { min: number; max: number }]> = [
      [tempInside, 'Die Wunsch-Temperatur', HEIZUNG_BOUNDS.tempInsideC],
      [tempOutside, 'Die Außen-Temperatur', HEIZUNG_BOUNDS.tempOutsideC],
      [windowArea, 'Die Fensterfläche', HEIZUNG_BOUNDS.windowAreaM2],
      [insulationCoverage, 'Der Abdeckungsgrad', HEIZUNG_BOUNDS.insulationCoveragePercent],
    ];
    return entries
      .map(([raw, label, bounds]) => fieldIssue(raw, label, bounds))
      .filter((issue): issue is string => issue !== null);
  }, [tempInside, tempOutside, windowArea, insulationCoverage]);

  const calc = useMemo(() => {
    if (inputIssues.length > 0) return null;
    const inside = parseDecimal(tempInside);
    const outside = parseDecimal(tempOutside);
    const windows = parseDecimal(windowArea);
    const coverage = parseDecimal(insulationCoverage);
    if (inside === null || outside === null || windows === null || coverage === null) return null;
    return assessHeizlast({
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
  }, [
    inputIssues,
    selectedVehicle,
    insulationThickness,
    tempInside,
    tempOutside,
    windowArea,
    insulationCoverage,
    quickHeat,
  ]);

  // Kein Ergebnis ist kein Ergebnis: die Metriken bleiben 0 und die Karte zeigt
  // einen Grund, statt mit einem erfundenen Wert zu rechnen oder zu glänzen.
  const area = calc?.ok ? calc.metrics.area : 0;
  const volume = calc?.ok ? calc.metrics.volume : 0;
  const airChangeRate = calc?.ok ? calc.metrics.airChangeRate : 0.5;
  const U_mix = calc?.ok ? calc.metrics.U_mix : 0;
  const Q_trans = calc?.ok ? calc.metrics.Q_trans : 0;
  const Q_luft = calc?.ok ? calc.metrics.Q_luft : 0;
  const Q_total = calc?.ok ? calc.metrics.Q_total : 0;
  const Q_at_minus_10 = calc?.ok ? calc.referenceLoadAtMinus10C : 0;

  // Die Einzeltexte stehen an den Feldern (`BoundedField`), hier nur der Zeigefinger —
  // dieselbe Meldung zweimal im Baum wäre für Screenreader eine Doppelansage.
  // Als `useMemo`, weil `validation` und `recommendedHeater` davon abhängen: ein
  // neues Objekt pro Render würde beide Rechnungen bei jedem Render ungültig machen.
  const notice = useMemo<ResultNotice | null>(() => {
    if (!calc) {
      return {
        tone: 'critical',
        title: 'Eingabe außerhalb des zulässigen Bereichs',
        body: `Bitte korrigiere die markierten Felder (${inputIssues.length}).`,
      };
    }
    return calc.ok ? null : noticeFor(calc.reason);
  }, [calc, inputIssues]);

  const validation = useMemo(() => {
    if (!calc?.ok || notice) return { status: 'ok', message: '' };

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
  }, [Q_total, Q_at_minus_10, selectedHeater, calc, notice]);

  // Empfehlung: kleinstes Modell, dessen [minPower, maxPower] Q_total abdeckt
  // UND dessen minPower auch bei Q_at_minus_10 unterschritten werden kann.
  const recommendedHeater = useMemo(() => {
    if (!calc?.ok || notice || Q_total <= 0) return null;
    const candidates = HEATER_CATALOG.filter((h) => Q_total <= h.maxPower && Q_at_minus_10 >= h.minPower);
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.maxPower - b.maxPower);
    return candidates[0];
  }, [Q_total, Q_at_minus_10, calc, notice]);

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
    : validation.status === 'critical'
      ? 'text-signal'
      : validation.status === 'warning'
        ? 'text-warn-warning'
        : 'text-moss';

  const handoffNode =
    calc?.ok && !notice && Q_total > 0 ? (
      <SizingHandoffFooter
        summary={`Übergibt ${selectedHeater.name} (${Math.round((selectedHeater.maxPower / 1000) * 10) / 10} kW, ${selectedHeater.electricWatts} W bei ${formatHeaterVoltageLabel(selectedHeater.supportedVoltages)}) bei ${formatNumberDe(Q_total, 0)} W Heizlast an den Schaltplan.`}
        onTransfer={() => {
          useAppStore.getState().setSizingHandoff('heater', {
            heaterId: selectedHeater.id,
            heaterName: selectedHeater.name,
            heaterClassKw: Math.round((selectedHeater.maxPower / 1000) * 10) / 10,
            fuelType: selectedHeater.type,
            heatLoadW: Math.round(Q_total),
            electricWatts: selectedHeater.electricWatts,
            supportedVoltages: [...selectedHeater.supportedVoltages],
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
      <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px] print:grid-cols-1">
        {/* Left Input Column */}
        <div className="min-w-0 space-y-6">
          {/* Non-sticky inline section jump row */}
          <nav
            aria-label="Abschnitte"
            className="flex flex-wrap gap-2 rounded-none border border-rule bg-bone p-2 print:hidden"
          >
            <SectionAnchor id="section-fahrzeug" label="Fahrzeug" icon={<Home className="h-4 w-4" />} />
            <SectionAnchor id="section-heizgeraet" label="Heizgerät" icon={<Flame className="h-4 w-4" />} />
            <SectionAnchor
              id="section-temperatur"
              label="Temperatur"
              icon={<Thermometer className="h-4 w-4" />}
            />
            <SectionAnchor id="section-daemmung" label="Dämmung" icon={<Ruler className="h-4 w-4" />} />
            <SectionAnchor id="section-erweitert" label="Erweitert" icon={<Wind className="h-4 w-4" />} />
            <SectionAnchor
              id="section-ergebnis"
              label="Ergebnis"
              icon={<Gauge className="h-4 w-4" />}
              className="lg:hidden"
            />
          </nav>

          <VehicleConfiguration
            selectedVehicleId={selectedVehicleId}
            setSelectedVehicleId={handleSelectVehicle}
          />

          <HeaterSelection
            selectedHeaterId={selectedHeaterId}
            setSelectedHeaterId={setSelectedHeaterId}
            recommendedHeaterId={recommendedHeater?.id ?? null}
          />

          <TemperatureInputs
            tempInside={tempInside}
            setTempInside={setTempInside}
            tempOutside={tempOutside}
            setTempOutside={setTempOutside}
          />

          <InsulationInputs
            insulationThickness={insulationThickness}
            setInsulationThickness={setInsulationThickness}
          />

          <AdvancedParameters
            windowArea={windowArea}
            setWindowArea={setWindowArea}
            insulationCoverage={insulationCoverage}
            setInsulationCoverage={setInsulationCoverage}
            quickHeat={quickHeat}
            setQuickHeat={setQuickHeat}
            tempOutside={tempOutside}
            tempInside={tempInside}
          />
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
            selectedHeater={selectedHeater}
            validation={validation}
            notice={notice}
            recommendedName={recommendedHeater?.name ?? null}
            handoff={handoffNode}
          />
        </aside>
      </div>

      {/* Mobile & Tablet Fixed Bottom Summary Bar (< lg), hidden while #section-ergebnis is visible */}
      {!isResultsVisible && (
        <div
          data-testid="heizung-mobile-summary-bar"
          className="fixed inset-x-0 bottom-[var(--mobile-bottom-nav-height)] z-overlay border-t border-rule bg-bone px-4 py-2 shadow-sm md:bottom-0 lg:hidden print:hidden"
        >
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="measure text-lg font-semibold text-ink">
                {calc?.ok && !notice ? `${formatNumberDe(Q_total, 0)} W` : '—'}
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
