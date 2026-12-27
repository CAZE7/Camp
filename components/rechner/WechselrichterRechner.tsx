'use client';

import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';

import { DecimalInput } from '@/components/ui/DecimalInput';
import { Label } from '@/components/ui/label';
import { buttonVariants } from '@/components/ui/button';
import { formatFixedDe } from '@/components/nodes/formatNumber';
import {
  INVERTER_BOUNDS,
  isWithinBounds,
  parseCalculatorInput,
  rangeMessage,
} from '@/components/rechner/inputBounds';
import { parseInverterSizingQuery, useLocationSearch } from '@/components/rechner/queryParams';
import { SizingHandoffFooter } from '@/components/rechner/SizingHandoffFooter';
import {
  MAX_MODELED_DESIGN_CURRENT_A,
  formatMaxCrossSectionLabel,
  formatMaxDesignCurrentLabel,
} from '@/lib/ampacityFormat';
import { SYSTEM_VOLTAGES } from '@/lib/cableSizing';
import {
  effectiveSurgeMultiplier,
  INVERTER_LOAD_CATEGORIES,
  LOAD_CATEGORY_LABELS,
  LOAD_CATEGORY_SURGE_MULTIPLIERS,
  sizeInverter,
  type InverterLoadCategory,
  type InverterLoadInput,
  type InverterSizingResult,
} from '@/lib/inverterSizing';
import { useAppStore } from '@/lib/store';

/**
 * components/rechner/WechselrichterRechner.tsx — Wechselrichter-Größe aus
 * gleichzeitigen 230-V-Verbrauchern, Lastkategorien (1× bis 5× Anlaufstrom)
 * und Systemspannung (12 V / 24 V / 48 V).
 *
 * Nutzt dieselbe reine Rechenfunktion `sizeInverter` wie der 12V-Planer.
 */

interface ApplianceRow {
  id: number;
  name: string;
  wattsRaw: string;
  loadCategory: InverterLoadCategory;
  customMultiplierRaw: string;
}

const INITIAL_APPLIANCES: readonly ApplianceRow[] = [
  {
    id: 1,
    name: 'Kompressor-Kühlschrank',
    wattsRaw: '120',
    loadCategory: 'compressor',
    customMultiplierRaw: '',
  },
  {
    id: 2,
    name: 'Laptop-Netzteil',
    wattsRaw: '100',
    loadCategory: 'electronics',
    customMultiplierRaw: '',
  },
];

const PRESET_APPLIANCES: readonly {
  label: string;
  name: string;
  watts: string;
  loadCategory: InverterLoadCategory;
}[] = [
  {
    label: '+ Kaffeemaschine (1.000 W, 1×)',
    name: 'Kaffeemaschine',
    watts: '1000',
    loadCategory: 'resistive',
  },
  { label: '+ Wasserpumpe (250 W, 4×)', name: 'Wasserpumpe', watts: '250', loadCategory: 'pump' },
  { label: '+ Elektrowerkzeug (600 W, 3×)', name: 'Elektrowerkzeug', watts: '600', loadCategory: 'motor' },
];

type State =
  { kind: 'empty' } | { kind: 'invalid'; message: string } | { kind: 'result'; result: InverterSizingResult };

const ERROR_ID = 'wechselrichter-fehler';

type ValidationField = 'watts' | 'multiplier';

interface ActiveValidationError {
  rowId: number;
  field: ValidationField;
  message: string;
}

export function WechselrichterRechner() {
  const search = useLocationSearch();
  const hydrated = useMemo(
    () => parseInverterSizingQuery(search, SYSTEM_VOLTAGES, INVERTER_LOAD_CATEGORIES),
    [search]
  );

  const [voltageOverride, setVoltage] = useState<string | undefined>(undefined);
  const [appliancesOverride, setAppliances] = useState<ApplianceRow[] | undefined>(undefined);

  const voltage = voltageOverride ?? hydrated.voltage ?? '12';
  const appliances: readonly ApplianceRow[] = appliancesOverride ?? hydrated.appliances ?? INITIAL_APPLIANCES;

  const systemVoltageV = Number(voltage);

  const updateAppliance = (id: number, patch: Partial<Omit<ApplianceRow, 'id'>>) => {
    setAppliances((prev) =>
      (prev ?? [...appliances]).map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  };

  const addAppliance = (preset?: { name: string; watts: string; loadCategory: InverterLoadCategory }) => {
    setAppliances((prev) => {
      const current = prev ?? [...appliances];
      const nextId = current.reduce((max, row) => Math.max(max, row.id), 0) + 1;
      return [
        ...current,
        {
          id: nextId,
          name: preset?.name ?? '',
          wattsRaw: preset?.watts ?? '',
          loadCategory: preset?.loadCategory ?? 'resistive',
          customMultiplierRaw: '',
        },
      ];
    });
  };

  const removeAppliance = (id: number) => {
    setAppliances((prev) => (prev ?? [...appliances]).filter((row) => row.id !== id));
  };

  let state: State;
  const parsedLoads: InverterLoadInput[] = [];
  const invalidWattsRowIds = new Set<number>();
  const invalidMultiplierRowIds = new Set<number>();
  let activeError: ActiveValidationError | null = null;

  for (const row of appliances) {
    if (row.wattsRaw.trim() === '') continue;
    let rowValid = true;
    const watts = parseCalculatorInput(row.wattsRaw);
    if (watts === null) {
      rowValid = false;
      invalidWattsRowIds.add(row.id);
      activeError ??= {
        rowId: row.id,
        field: 'watts',
        message: 'Bitte für alle 230-V-Verbraucher eine gültige Leistung in Watt eingeben.',
      };
    } else if (!isWithinBounds(watts, INVERTER_BOUNDS.watts)) {
      rowValid = false;
      invalidWattsRowIds.add(row.id);
      activeError ??= {
        rowId: row.id,
        field: 'watts',
        message: rangeMessage('Die Verbraucherleistung', INVERTER_BOUNDS.watts, 'W'),
      };
    }

    let surgeMultiplier: number | undefined;
    if (row.customMultiplierRaw.trim() !== '') {
      const parsedMultiplier = parseCalculatorInput(row.customMultiplierRaw);
      if (parsedMultiplier === null) {
        rowValid = false;
        invalidMultiplierRowIds.add(row.id);
        activeError ??= {
          rowId: row.id,
          field: 'multiplier',
          message: 'Bitte als Anlauffaktor-Überschreibung eine Zahl eingeben.',
        };
      } else if (!isWithinBounds(parsedMultiplier, INVERTER_BOUNDS.surgeMultiplier)) {
        rowValid = false;
        invalidMultiplierRowIds.add(row.id);
        activeError ??= {
          rowId: row.id,
          field: 'multiplier',
          message: rangeMessage('Der Anlauffaktor', INVERTER_BOUNDS.surgeMultiplier),
        };
      } else {
        surgeMultiplier = parsedMultiplier;
      }
    }

    if (rowValid && watts !== null) {
      parsedLoads.push({
        watts,
        loadCategory: row.loadCategory,
        surgeMultiplier,
      });
    }
  }

  if (activeError !== null) {
    state = { kind: 'invalid', message: activeError.message };
  } else if (parsedLoads.length === 0) {
    state = { kind: 'empty' };
  } else {
    state = {
      kind: 'result',
      result: sizeInverter({
        loads: parsedLoads,
        systemVoltageV,
      }),
    };
  }

  return (
    <div className="grid gap-6 border border-rule bg-bone p-5 md:grid-cols-2 md:p-6">
      <div className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="wechselrichter-spannung">Systemspannung</Label>
          <select
            id="wechselrichter-spannung"
            value={voltage}
            onChange={(event) => setVoltage(event.target.value)}
            className="h-11 w-full border border-control-border bg-bone px-2.5 text-base text-ink outline-none focus-visible:border-ink focus-visible:ring-2 focus-visible:ring-ink md:text-sm"
          >
            {SYSTEM_VOLTAGES.map((v) => (
              <option key={v} value={String(v)}>
                {v} V
              </option>
            ))}
          </select>
          <p className="caption-xs text-ink-soft">
            Bestimmt den geschätzten DC-Eingangsstrom bei Entladeschlussspannung und 85 % Wirkungsgrad.
          </p>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-ink">Gleichzeitige 230-V-Verbraucher</span>
            <button
              type="button"
              id="wechselrichter-geraet-hinzufuegen"
              onClick={() => addAppliance()}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
              Gerät hinzufügen
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {PRESET_APPLIANCES.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => addAppliance(preset)}
                className="border border-rule bg-surface-raised px-2.5 py-1 text-xs text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {appliances.map((row, index) => {
              const catFactor = LOAD_CATEGORY_SURGE_MULTIPLIERS[row.loadCategory];
              const activeMultiplier = effectiveSurgeMultiplier({
                loadCategory: row.loadCategory,
                surgeMultiplier: parseCalculatorInput(row.customMultiplierRaw) ?? undefined,
              });
              const wattsInvalid = invalidWattsRowIds.has(row.id);
              const multiplierInvalid = invalidMultiplierRowIds.has(row.id);
              const wattsDescribedByError = activeError?.rowId === row.id && activeError.field === 'watts';
              const multiplierDescribedByError =
                activeError?.rowId === row.id && activeError.field === 'multiplier';
              return (
                <div key={row.id} className="relative border border-rule bg-surface-raised p-3">
                  <fieldset className="m-0 min-w-0 border-0 p-0">
                    <legend
                      className={
                        appliances.length > 1
                          ? 'block w-full pr-24 text-xs leading-5 font-medium text-ink-soft'
                          : 'block w-full text-xs leading-5 font-medium text-ink-soft'
                      }
                    >
                      {`Verbraucher ${index + 1} · Faktor ${formatFixedDe(activeMultiplier, activeMultiplier % 1 === 0 ? 0 : 2)}×`}
                    </legend>
                    {appliances.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeAppliance(row.id)}
                        aria-label={`Verbraucher ${index + 1} entfernen`}
                        className="absolute top-0 right-3 inline-flex items-center gap-1 text-xs text-ink-soft hover:text-signal"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Entfernen
                      </button>
                    )}

                    <div className="mt-3 space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label htmlFor={`wechselrichter-name-${row.id}`}>Bezeichnung (optional)</Label>
                          <input
                            id={`wechselrichter-name-${row.id}`}
                            type="text"
                            value={row.name}
                            onChange={(event) => updateAppliance(row.id, { name: event.target.value })}
                            placeholder="z. B. Kühlschrank"
                            className="h-11 w-full border border-control-border bg-bone px-2.5 text-base text-ink outline-none focus-visible:border-ink focus-visible:ring-2 focus-visible:ring-ink md:text-sm"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`wechselrichter-leistung-${row.id}`}>Leistung in Watt</Label>
                          <DecimalInput
                            id={`wechselrichter-leistung-${row.id}`}
                            inputMode="decimal"
                            min={INVERTER_BOUNDS.watts.min}
                            max={INVERTER_BOUNDS.watts.max}
                            step="10"
                            autoComplete="off"
                            value={row.wattsRaw}
                            onChange={(event) => updateAppliance(row.id, { wattsRaw: event.target.value })}
                            aria-invalid={wattsInvalid || undefined}
                            aria-describedby={wattsDescribedByError ? ERROR_ID : undefined}
                            placeholder="z. B. 120"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label htmlFor={`wechselrichter-kategorie-${row.id}`}>Lastkategorie</Label>
                          <select
                            id={`wechselrichter-kategorie-${row.id}`}
                            value={row.loadCategory}
                            onChange={(event) =>
                              updateAppliance(row.id, {
                                loadCategory: event.target.value as InverterLoadCategory,
                              })
                            }
                            className="h-11 w-full border border-control-border bg-bone px-2.5 text-base text-ink outline-none focus-visible:border-ink focus-visible:ring-2 focus-visible:ring-ink md:text-sm"
                          >
                            {INVERTER_LOAD_CATEGORIES.map((category) => (
                              <option key={category} value={category}>
                                {LOAD_CATEGORY_LABELS[category]}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`wechselrichter-faktor-${row.id}`}>Eigener Faktor (optional)</Label>
                          <DecimalInput
                            id={`wechselrichter-faktor-${row.id}`}
                            inputMode="decimal"
                            min={INVERTER_BOUNDS.surgeMultiplier.min}
                            max={INVERTER_BOUNDS.surgeMultiplier.max}
                            step="0.25"
                            autoComplete="off"
                            value={row.customMultiplierRaw}
                            onChange={(event) =>
                              updateAppliance(row.id, { customMultiplierRaw: event.target.value })
                            }
                            aria-invalid={multiplierInvalid || undefined}
                            aria-describedby={multiplierDescribedByError ? ERROR_ID : undefined}
                            placeholder={`Standard: ${formatFixedDe(catFactor, catFactor % 1 === 0 ? 0 : 2)}`}
                          />
                        </div>
                      </div>
                    </div>
                  </fieldset>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div
        role="status"
        aria-live="polite"
        className="flex min-h-64 flex-col justify-center border border-rule bg-surface-raised p-5 md:sticky md:top-20 md:self-start"
      >
        {state.kind === 'empty' && (
          <p className="text-md text-ink-soft">
            Mindestens einen 230-V-Verbraucher mit Leistung in Watt eintragen — der Rechner nennt die nötige
            Dauerleistung, die Anlaufspitze (Peak Surge) und den geschätzten DC-Eingangsstrom.
          </p>
        )}

        {state.kind === 'invalid' && (
          <p id={ERROR_ID} className="text-md text-signal">
            {state.message}
          </p>
        )}

        {state.kind === 'result' && (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="panel-title">Erforderliche Dauerleistung</p>
                <p className="font-mono text-2xl font-semibold text-ink">
                  {formatFixedDe(state.result.continuousWatts, 0)} W
                </p>
              </div>
              <div>
                <p className="panel-title">Erforderliche Spitzenleistung</p>
                <p className="font-mono text-2xl font-semibold text-ink">
                  {formatFixedDe(state.result.peakSurgeWatts, 0)} W
                </p>
              </div>
            </div>

            <dl className="space-y-2 text-base">
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">Geschätzter DC-Dauerstrom</dt>
                <dd className="font-mono text-ink">{formatFixedDe(state.result.dcInputAmps, 1)} A</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">DC-Spitzenstrom beim Anlauf</dt>
                <dd className="font-mono text-ink">{formatFixedDe(state.result.peakDcInputAmps, 1)} A</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">Systemspannung · U_min</dt>
                <dd className="font-mono text-ink">
                  {formatFixedDe(systemVoltageV, 0)} V · {formatFixedDe(state.result.floorVoltageV, 2)} V
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">Wirkungsgrad (Modellwert)</dt>
                <dd className="font-mono text-ink">{formatFixedDe(state.result.efficiency * 100, 0)} %</dd>
              </div>
            </dl>

            {state.result.dcInputAmps > MAX_MODELED_DESIGN_CURRENT_A && (
              <p className="text-base text-signal">
                Über {formatMaxDesignCurrentLabel()} DC-Dauerstrom: Eine einzelne Leitung bis{' '}
                {formatMaxCrossSectionLabel()} reicht im Standardmodell nicht aus — prüfe ein 24-V- oder
                48-V-Bordnetz oder eine fachlich geplante Parallelführung.
              </p>
            )}

            <p className="caption-xs text-ink-soft">
              Die Anlaufspitze nimmt an, dass das Gerät mit dem größten Anlauf-Zusatzbedarf startet, während
              alle übrigen Geräte bereits laufen. Kabelquerschnitt und Sicherung richten sich nach dem
              DC-Dauerstrom.
            </p>

            <SizingHandoffFooter
              summary={`Übergibt ${formatFixedDe(state.result.continuousWatts, 0)} W Dauerleistung (${formatFixedDe(state.result.peakSurgeWatts, 0)} W Spitze, ${formatFixedDe(systemVoltageV, 0)} V) an den Schaltplan.`}
              onTransfer={() => {
                useAppStore.getState().setSizingHandoff('inverter', {
                  continuousWatts: state.result.continuousWatts,
                  peakSurgeWatts: state.result.peakSurgeWatts,
                  dcInputAmps: state.result.dcInputAmps,
                  systemVoltageV,
                  updatedAt: Date.now(),
                });
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
