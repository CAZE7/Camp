'use client';

import type React from 'react';
import { useState, useMemo } from 'react';
import { vehicleTemplates, DEFAULT_VEHICLE_TEMPLATE } from '@/lib/vehicleTemplates';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { StepperSlider } from '@/components/ui/StepperSlider';
import { PageShell } from '@/components/brand/PageShell';
import { HEIZUNG_CRUMBS } from '@/components/seo/toolCrumbs';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Info,
  Thermometer,
  Snowflake,
  Ruler,
  Box,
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
import { assessHeizlast, type HeizlastReason } from '@/lib/heizlast';
import { useAppStore } from '@/lib/store';

// Outfit wird lokal über @fontsource-variable/outfit gebündelt (offline-fähiger Build).
const outfit = { className: 'font-outfit' };

export interface HeaterModel {
  id: string;
  name: string;
  type: 'Diesel' | 'Gas' | 'Elektro';
  minPower: number; // Watt
  maxPower: number; // Watt
  description: string;
}

export const HEATER_CATALOG: HeaterModel[] = [
  {
    id: 'autoterm-2d',
    name: 'Autoterm Air 2D (Diesel)',
    type: 'Diesel',
    minPower: 800,
    maxPower: 2000,
    description: 'Der bewährte Klassiker für kompakte bis mittlere Vans. Zuverlässig und sehr sparsam.',
  },
  {
    id: 'autoterm-4d',
    name: 'Autoterm Air 4D (Diesel)',
    type: 'Diesel',
    minPower: 1000,
    maxPower: 4000,
    description:
      'Leistungsstarke Heizung für große Transporter und LKW. Neigt bei Unterforderung zum Verrußen.',
  },
  {
    id: 'truma-combi-4',
    name: 'Truma Combi 4 (Gas)',
    type: 'Gas',
    minPower: 2000,
    maxPower: 4000,
    description: 'Kombinierte Gasheizung mit integriertem Warmwasserboiler.',
  },
  {
    id: 'truma-combi-6',
    name: 'Truma Combi 6 (Gas)',
    type: 'Gas',
    minPower: 2000,
    maxPower: 6000,
    description: 'Maximale Gasleistung für größte Liner und extreme Winterbedingungen.',
  },
  {
    id: 'china-2kw',
    name: 'Standard 2kW Air Heater',
    type: 'Diesel',
    minPower: 900,
    maxPower: 2000,
    description: 'Preisgünstiger 2 kW-Standardheizer.',
  },
  {
    id: 'china-5kw',
    name: 'Standard 5kW Air Heater',
    type: 'Diesel',
    minPower: 1500,
    maxPower: 5000,
    description: 'Sehr hohe Leistung, benötigt viel Raumvolumen, um Tot-Taktung zu vermeiden.',
  },
];

/** Vorrang-Heizgerät — Listenerstes Element, einmal bewiesen (noUncheckedIndexedAccess). */
export const DEFAULT_HEATER: HeaterModel = (() => {
  const first = HEATER_CATALOG[0];
  if (!first) throw new Error('HEATER_CATALOG ist leer — Default-Heizung ungültig');
  return first;
})();

// --- Berechnung ---
//
// Die Heizlast-Rechnung liegt in `lib/heizlast.ts` (Rule D: UI implementiert keine
// Berechnungen; `lib/**` liegt außerdem im Coverage-Gate). Sie liefert bei ΔT ≤ 0 ein
// begründetes `no-heating-demand` statt des früheren Sentinel-Werts 1 W —
// siehe `lib/heizlast.ts`, Kopfkommentar, Befund 2026-12-15.

// --- Helper: Info-Tooltip via native <details> (keine JS-Abhängigkeit, keyboard-accessible) ---
function InfoHint({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group inline-block align-middle">
      <summary
        className="group/info-trigger inline-flex h-11 w-11 cursor-pointer list-none items-center justify-center focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none [&::-webkit-details-marker]:hidden"
        aria-label={`Erklärung zu ${title} einblenden`}
        title={title}
      >
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-rule bg-bone text-ink-soft group-hover/info-trigger:bg-paper">
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </summary>
      <div className="mt-2 max-w-xs border border-rule bg-bone p-3 text-xs leading-relaxed text-ink-soft shadow-lg">
        <p className="mb-1 font-semibold text-ink">{title}</p>
        {children}
      </div>
    </details>
  );
}

// --- Section-Anchor ---
function SectionAnchor({ id, label, icon }: { id: string; label: string; icon: React.ReactNode }) {
  return (
    <a
      href={`#${id}`}
      className="flex min-h-11 items-center gap-2 border border-rule bg-bone px-3 py-2 text-xs font-medium text-ink hover:bg-paper focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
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
        <Select
          value={selectedVehicleId}
          items={Object.fromEntries(
            vehicleTemplates.map((v) => [v.id, `${v.brand} ${v.model} ${v.version}`])
          )}
          onValueChange={(val) => val && setSelectedVehicleId(val)}
        >
          <SelectTrigger id="vehicle" className="h-12 border-control-border bg-bone text-base font-medium">
            <SelectValue placeholder="Wähle dein Fahrzeug" />
          </SelectTrigger>
          <SelectContent className="border-rule">
            {vehicleTemplates.map((v) => (
              <SelectItem key={v.id} value={v.id} className="cursor-pointer px-4 py-3 focus:bg-paper">
                <div className="flex flex-col">
                  <span className="font-medium text-ink">
                    {v.brand} {v.model}
                  </span>
                  <span className="text-xs text-ink-soft">{v.version}</span>
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
        <Select
          value={selectedHeaterId}
          items={Object.fromEntries(HEATER_CATALOG.map((h) => [h.id, h.name]))}
          onValueChange={(val) => val && setSelectedHeaterId(val)}
        >
          <SelectTrigger id="heater" className="h-12 border-control-border bg-bone text-base font-medium">
            <SelectValue placeholder="Wähle dein Heizgerät" />
          </SelectTrigger>
          <SelectContent className="border-rule">
            {HEATER_CATALOG.map((h) => (
              <SelectItem key={h.id} value={h.id} className="cursor-pointer px-4 py-3 focus:bg-paper">
                <div className="flex flex-col">
                  <span className="font-medium text-ink">
                    {h.name}
                    {h.id === recommendedHeaterId && (
                      <span className="caption-xs ml-2 inline-flex items-center gap-1 font-semibold tracking-wider text-oxide uppercase">
                        <Check className="h-3 w-3" aria-hidden="true" /> Empfohlen
                      </span>
                    )}
                  </span>
                  <span className="text-xs text-ink-soft">
                    Leistung: {h.minPower} W – {h.maxPower} W · {h.type}
                  </span>
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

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
  unit,
  bounds,
  labelForRange,
  value,
  onValueChange,
}: {
  id: string;
  unit: string;
  bounds: { min: number; max: number };
  labelForRange: string;
  value: string;
  onValueChange: (raw: string) => void;
}) {
  const message = fieldIssue(value, labelForRange, bounds, unit);

  return (
    <div className="relative">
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
      {message && (
        <p id={`${id}-fehler`} role="alert" className="absolute top-full right-0 mt-1 text-xs text-signal">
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
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="temp-inside" className="text-sm font-medium text-ink">
                Innentemperatur
              </Label>
              <BoundedField
                id="temp-inside"
                unit="°C"
                bounds={HEIZUNG_BOUNDS.tempInsideC}
                labelForRange="Die Wunsch-Temperatur"
                value={tempInside}
                onValueChange={setTempInside}
              />
            </div>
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
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="temp-outside" className="text-sm font-medium text-ink">
                Außentemperatur
              </Label>
              <BoundedField
                id="temp-outside"
                unit="°C"
                bounds={HEIZUNG_BOUNDS.tempOutsideC}
                labelForRange="Die Außen-Temperatur"
                value={tempOutside}
                onValueChange={setTempOutside}
              />
            </div>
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
          {[0, 6, 19, 25, 32].map((val) => {
            const active = insulationThickness === val;
            return (
              <Button
                key={val}
                variant={active ? 'default' : 'outline'}
                onClick={() => setInsulationThickness(val)}
                aria-pressed={active}
                className={cn(
                  'flex h-14 flex-col items-center justify-center gap-0.5 border-rule',
                  active && 'bg-ink text-paper hover:bg-soot'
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
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Label htmlFor="window-area" className="text-sm font-medium text-ink">
                Fensterfläche
              </Label>
              <InfoHint title="Fensterfläche">
                Summe aller verglasten Flächen. Faustregel: kleines Heckfenster ≈ 0,3 m², große Seitenscheibe
                ≈ 0,8 m².
              </InfoHint>
            </div>
            <BoundedField
              id="window-area"
              unit="m²"
              bounds={HEIZUNG_BOUNDS.windowAreaM2}
              labelForRange="Die Fensterfläche"
              value={windowArea}
              onValueChange={setWindowArea}
            />
          </div>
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
          <div className="flex items-center justify-between gap-3">
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <Label htmlFor="insulation-coverage" className="text-sm font-medium text-ink">
                  Abdeckungsgrad der Dämmung
                </Label>
                <InfoHint title="Abdeckungsgrad">
                  Wie viel Prozent der Innenwand tatsächlich mit Armaflex belegt sind. 100 % schafft niemand —
                  Holme, Türrahmen und Fensterausschnitte fressen 10–15 %.
                </InfoHint>
              </div>
              <p className="caption-xs mt-1 text-ink-soft">Realistisch: 80–90 %.</p>
            </div>
            <BoundedField
              id="insulation-coverage"
              unit="%"
              bounds={HEIZUNG_BOUNDS.insulationCoveragePercent}
              labelForRange="Der Abdeckungsgrad"
              value={insulationCoverage}
              onValueChange={setInsulationCoverage}
            />
          </div>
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
            <Label htmlFor="quick-heat" className="text-sm font-semibold text-ink">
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
            aria-label="Aufheizzuschlag"
          />
        </div>
      </CardContent>
    </Card>
  );
}

function Metric({
  icon,
  label,
  value,
  unit,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  unit: string;
  hint?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-1 border border-rule bg-bone p-3">
      <div className="flex items-center gap-2 text-copper">
        <span aria-hidden="true">{icon}</span>
        <span className="kicker text-ink-soft">{label}</span>
        {hint}
      </div>
      <p className="measure text-xl font-semibold text-ink">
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
}) {
  return (
    <Card
      className="scroll-mt-24 rounded-none border border-rule bg-bone shadow-none ring-0"
      id="section-ergebnis"
    >
      <CardHeader className="border-b border-rule bg-paper">
        <CardTitle className="kicker text-ink-soft">Ergebnisse & Sicherheitsanalyse</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6 pt-6">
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
            {/* Metrics Row */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Metric
                icon={<Ruler className="h-4 w-4" />}
                label="Oberfläche"
                value={formatNumberDe(area, 1)}
                unit="m²"
              />
              <Metric
                icon={<Box className="h-4 w-4" />}
                label="Volumen"
                value={formatNumberDe(volume, 1)}
                unit="m³"
              />
              <Metric
                icon={<Wind className="h-4 w-4" />}
                label="Luftwechsel"
                value={formatNumberDe(airChangeRate, 2)}
                unit="/h"
                hint={
                  <InfoHint title="Luftwechselrate">
                    Wie oft die komplette Innenluft pro Stunde ausgetauscht wird. 0,5 = dicht, 1,0 = viele
                    Fenster/Ritzen.
                  </InfoHint>
                }
              />
              <Metric
                icon={<Thermometer className="h-4 w-4" />}
                label="U-Wert (Mix)"
                value={formatNumberDe(U_mix, 2)}
                unit="W/m²K"
                hint={
                  <InfoHint title="U-Wert">
                    Wie schnell Wärme durch die Wand verloren geht. 0,5 = sehr gut gedämmt, 2,0 = kaum
                    gedämmt.
                  </InfoHint>
                }
              />
            </div>

            {/* Thermal Loss Breakdown */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="flex flex-col items-start gap-1 border border-rule bg-paper p-3">
                <div className="flex items-center gap-2">
                  <span className="kicker text-ink-soft">Transmission</span>
                  <InfoHint title="Transmissionswärmeverlust">
                    Wärme, die durch Wände, Fenster und Dach verloren geht. Sinkt mit besserer Dämmung.
                  </InfoHint>
                </div>
                <p className="measure text-2xl font-semibold text-ink">
                  {formatNumberDe(Q_trans, 0)}{' '}
                  <span className="caption-xs font-semibold text-ink-soft">W</span>
                </p>
              </div>
              <div className="flex flex-col items-start gap-1 border border-rule bg-paper p-3">
                <div className="flex items-center gap-2">
                  <span className="kicker text-ink-soft">Lüftungsverlust</span>
                  <InfoHint title="Lüftungswärmeverlust">
                    Wärme, die durch Frischluft-Zufuhr und Ritzen entweicht. Steigt mit mehr Fensterfläche.
                  </InfoHint>
                </div>
                <p className="measure text-2xl font-semibold text-ink">
                  {formatNumberDe(Q_luft, 0)}{' '}
                  <span className="caption-xs font-semibold text-ink-soft">W</span>
                </p>
              </div>
            </div>

            {/* Main Result */}
            <div className="border-2 border-oxide/30 bg-paper p-6">
              <p className="kicker text-oxide">Benötigte Heizleistung (Q_total)</p>
              <div className="mt-3 flex flex-wrap items-baseline gap-3">
                <p className="measure text-2xl font-semibold tracking-tight text-ink md:text-6xl">
                  {formatNumberDe(Q_total, 0)}
                </p>
                <div className="flex flex-col">
                  <p className="text-lg leading-none font-semibold text-ink">Watt</p>
                  <p className="caption-xs font-semibold text-ink-soft">Max. Last</p>
                </div>
              </div>
              <p className="mt-3 text-sm text-ink-soft">
                Das ist die Leistung, die deine Heizung am kältesten Tag mindestens bringen muss.
              </p>
            </div>

            <ValidationCard validation={validation} recommendedName={recommendedName} />

            {/* Sizing Reference */}
            <div className="border border-rule bg-paper p-4">
              <p className="kicker text-ink-soft">Referenzwerte</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-soft">
                <li>
                  <strong className="text-ink">≤ 2 200 W:</strong> Ideal für kompakte 2 kW-Standheizungen.
                </li>
                <li>
                  <strong className="text-ink">2 200 – 4 500 W:</strong> Erfordert eine 4 kW-Heizung oder
                  zusätzliche Isolierung.
                </li>
                <li>
                  <strong className="text-ink">&gt; 4 500 W:</strong> Extrem hoher Bedarf. Überprüfe
                  Wärmebrücken oder nutze zwei getrennte Heizungen.
                </li>
              </ul>
            </div>
          </>
        )}
      </CardContent>

      <CardFooter className="justify-center border-t border-rule bg-paper py-3">
        <p className="caption-xs font-semibold tracking-widest text-ink-soft uppercase">
          Thermodynamik-Berechnung nach Camper-Standard
        </p>
      </CardFooter>
    </Card>
  );
}

// --- Main Page Component ---
export default function HeatingCalculatorPage() {
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(DEFAULT_VEHICLE_TEMPLATE.id);
  const [insulationThickness, setInsulationThickness] = useState<number>(19);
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
        message: `Heizung zu schwach: Das Fahrzeug erreicht bei Extremwetter nicht die Zieltemperatur. Q_total (${formatNumberDe(Q_total, 0)} W) überschreitet die maximale Heizleistung von ${selectedHeater.name} (${selectedHeater.maxPower} W).`,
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

  return (
    <PageShell variant="tool" breadcrumbs={HEIZUNG_CRUMBS} mainClassName="pb-16">
      <div className="mx-auto w-full max-w-3xl px-5 py-10">
        <Link
          href="/"
          className="mb-4 inline-flex min-h-11 items-center text-sm text-ink-soft hover:text-ink"
        >
          ← Zurück zur Startseite
        </Link>
        {/* Header */}
        <div>
          <p className="kicker text-copper">Werkzeug</p>
          <h1
            className={cn(
              'mt-2 font-display text-2xl font-semibold tracking-tight text-ink md:text-2xl',
              outfit.className
            )}
          >
            Heizlast-Rechner
          </h1>
          <p className="mt-2 max-w-xl text-sm text-ink-soft">
            Berechne die benötigte Heizleistung aus Fahrzeug, Dämmung und Wunschtemperatur — inklusive
            Empfehlung, welches Modell passt.
          </p>
        </div>

        {/* Sticky TOC */}
        <nav
          aria-label="Abschnitte"
          className="sticky top-2 z-20 -mx-2 mt-6 flex gap-2 overflow-x-auto rounded-none border border-rule bg-bone p-2"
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
          <SectionAnchor id="section-ergebnis" label="Ergebnis" icon={<Gauge className="h-4 w-4" />} />
        </nav>

        <div className="mt-8 space-y-6">
          <VehicleConfiguration
            selectedVehicleId={selectedVehicleId}
            setSelectedVehicleId={setSelectedVehicleId}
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
          />

          {calc?.ok && !notice && Q_total > 0 && (
            <div className="border border-rule bg-bone p-5">
              <SizingHandoffFooter
                summary={`Übergibt ${(recommendedHeater ?? selectedHeater).name} (${Math.round((recommendedHeater ?? selectedHeater).maxPower / 1000)} kW, 40 W 12-V-Betrieb) bei ${formatNumberDe(Q_total, 0)} W Heizlast an den Schaltplan.`}
                onTransfer={() => {
                  const heater = recommendedHeater ?? selectedHeater;
                  useAppStore.getState().setSizingHandoff('heater', {
                    heaterId: heater.id,
                    heaterName: heater.name,
                    heaterClassKw: Math.round((heater.maxPower / 1000) * 10) / 10,
                    fuelType: heater.type,
                    heatLoadW: Math.round(Q_total),
                    electricWatts: 40,
                    updatedAt: Date.now(),
                  });
                }}
              />
            </div>
          )}

          {/* Bridge zu weiteren Tools */}
          <div className="warn-card warn-card-info">
            <Info className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="text-sm">
              Bereit für den nächsten Schritt?{' '}
              <Link
                href="/planer/"
                onClick={() => {
                  if (!calc?.ok || notice || Q_total <= 0) return;
                  const heater = recommendedHeater ?? selectedHeater;
                  useAppStore.getState().setSizingHandoff('heater', {
                    heaterId: heater.id,
                    heaterName: heater.name,
                    heaterClassKw: Math.round((heater.maxPower / 1000) * 10) / 10,
                    fuelType: heater.type,
                    heatLoadW: Math.round(Q_total),
                    electricWatts: 40,
                    updatedAt: Date.now(),
                  });
                }}
                className="underline"
              >
                Plane die Stromversorgung im Schaltplan
              </Link>{' '}
              — dort werden Heizung und Verbraucher automatisch abgesichert und verkabelt. Bis etwa 2.200 W
              Heizlast reicht meist eine kompakte 2-kW-Standheizung, zwischen 2.200 und 4.500 W braucht es 4
              kW oder bessere Dämmung.
            </div>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
