'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';

import { Label } from '@/components/ui/label';
import { buttonVariants } from '@/components/ui/button';
import { formatFixedDe } from '@/components/nodes/formatNumber';
import {
  CALCULATOR_SELECT_CLASS,
  CalculatorField,
  CalculatorMetricList,
  CalculatorResultPanel,
  CalculatorShell,
  CalculatorStaleBanner,
  SystemVoltageSelect,
} from '@/components/rechner/CalculatorPrimitives';
import {
  INVERTER_BOUNDS,
  calculatorFieldError,
  parseCalculatorInput,
  summarizeFieldErrors,
} from '@/components/rechner/inputBounds';
import {
  type InverterLoadQueryInput,
  parseInverterSizingQuery,
  serializeInverterSizingQuery,
  useLocationSearch,
  useSyncCalculatorQuery,
} from '@/components/rechner/queryParams';
import { SizingHandoffFooter } from '@/components/rechner/SizingHandoffFooter';
import { useLastValidCalculation } from '@/components/rechner/useLastValidCalculation';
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
import { cn } from '@/lib/utils';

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
  pending?: boolean;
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

interface ValidSnapshot {
  readonly result: InverterSizingResult;
  readonly systemVoltageV: number;
  readonly shareQuery: string;
}

interface RowErrors {
  readonly watts?: string;
  readonly multiplier?: string;
}
type PendingFocusTarget =
  { kind: 'remove'; rowId: number } | { kind: 'name'; rowId: number } | { kind: 'add' };

export function WechselrichterRechner() {
  const search = useLocationSearch();
  const hydrated = useMemo(
    () => parseInverterSizingQuery(search, SYSTEM_VOLTAGES, INVERTER_LOAD_CATEGORIES),
    [search]
  );

  const [voltageOverride, setVoltage] = useState<string | undefined>(undefined);
  const [appliancesOverride, setAppliances] = useState<ApplianceRow[] | undefined>(undefined);

  const addButtonRef = useRef<HTMLButtonElement | null>(null);
  const removeButtonRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const nameInputRefs = useRef<Map<number, HTMLInputElement>>(new Map());
  const pendingFocusRef = useRef<PendingFocusTarget | null>(null);

  const voltage = voltageOverride ?? hydrated.voltage ?? '12';
  const appliances: readonly ApplianceRow[] = appliancesOverride ?? hydrated.appliances ?? INITIAL_APPLIANCES;
  const hasUserEdited = voltageOverride !== undefined || appliancesOverride !== undefined;

  const systemVoltageV = Number(voltage);

  const allEmpty = appliances.every((row) => row.wattsRaw.trim() === '');

  const { rowErrors, errorSummary, currentValid } = useMemo(() => {
    const errors = new Map<number, RowErrors>();
    const activeErrors: string[] = [];
    const parsedLoads: InverterLoadInput[] = [];
    const serializableLoads: InverterLoadQueryInput[] = [];

    if (!allEmpty) {
      for (const row of appliances) {
        const isPendingEmptyWatts = row.pending === true && row.wattsRaw.trim() === '';
        const wattsError = isPendingEmptyWatts
          ? undefined
          : calculatorFieldError(row.wattsRaw, 'Die Verbraucherleistung', INVERTER_BOUNDS.watts, 'W');
        const multiplierError =
          row.customMultiplierRaw.trim() !== ''
            ? calculatorFieldError(
                row.customMultiplierRaw,
                'Der Anlauffaktor',
                INVERTER_BOUNDS.surgeMultiplier
              )
            : undefined;

        if (wattsError !== undefined) activeErrors.push(wattsError);
        if (multiplierError !== undefined) activeErrors.push(multiplierError);

        if (wattsError !== undefined || multiplierError !== undefined) {
          errors.set(row.id, { watts: wattsError, multiplier: multiplierError });
        } else {
          const watts = parseCalculatorInput(row.wattsRaw);
          const surgeMultiplier =
            row.customMultiplierRaw.trim() !== ''
              ? (parseCalculatorInput(row.customMultiplierRaw) ?? undefined)
              : undefined;
          if (watts !== null) {
            parsedLoads.push({
              watts,
              loadCategory: row.loadCategory,
              surgeMultiplier,
            });
            serializableLoads.push({
              name: row.name,
              watts,
              loadCategory: row.loadCategory,
              surgeMultiplier,
            });
          }
        }
      }
    }

    const summary = summarizeFieldErrors(activeErrors);
    const snapshot: ValidSnapshot | null =
      allEmpty || summary !== undefined || parsedLoads.length === 0
        ? null
        : {
            result: sizeInverter({
              loads: parsedLoads,
              systemVoltageV,
            }),
            systemVoltageV,
            shareQuery: serializeInverterSizingQuery({
              systemVoltageV,
              loads: serializableLoads,
            }),
          };

    return {
      rowErrors: errors,
      errorSummary: summary,
      currentValid: snapshot,
    };
  }, [allEmpty, appliances, systemVoltageV]);

  useSyncCalculatorQuery(currentValid?.shareQuery ?? null, hasUserEdited);

  const { displayedSnapshot, isStale, panelState, preserveLastValid } = useLastValidCalculation({
    allEmpty,
    currentValid,
    invalidMessage: errorSummary ?? 'Bitte Eingaben vervollständigen.',
  });

  const handleVoltageChange = (next: string) => {
    preserveLastValid();
    setVoltage(next);
  };

  const updateAppliance = (id: number, patch: Partial<Omit<ApplianceRow, 'id'>>) => {
    preserveLastValid();
    setAppliances((prev) =>
      (prev ?? [...appliances]).map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  };

  const addAppliance = (preset?: { name: string; watts: string; loadCategory: InverterLoadCategory }) => {
    preserveLastValid();
    const nextFocusRowId = appliances.reduce((max, row) => Math.max(max, row.id), 0) + 1;
    if (!preset) {
      pendingFocusRef.current = { kind: 'name', rowId: nextFocusRowId };
    }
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
          pending: !preset,
        },
      ];
    });
  };

  const removeAppliance = (id: number) => {
    preserveLastValid();
    const removedIndex = appliances.findIndex((row) => row.id === id);
    if (removedIndex !== -1) {
      const nextRows = appliances.filter((row) => row.id !== id);
      if (nextRows.length > 1) {
        const targetRow = nextRows[Math.min(removedIndex, nextRows.length - 1)]!;
        pendingFocusRef.current = { kind: 'remove', rowId: targetRow.id };
      } else if (nextRows.length === 1) {
        pendingFocusRef.current = { kind: 'name', rowId: nextRows[0]!.id };
      } else {
        pendingFocusRef.current = { kind: 'add' };
      }
    }
    setAppliances((prev) => (prev ?? [...appliances]).filter((row) => row.id !== id));
  };

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    pendingFocusRef.current = null;

    const firstRemainingRowId = appliances[0]?.id;
    const firstRemainingNameInput =
      firstRemainingRowId !== undefined ? nameInputRefs.current.get(firstRemainingRowId) : undefined;

    let target: HTMLElement | null | undefined;
    if (pending.kind === 'remove') {
      target =
        removeButtonRefs.current.get(pending.rowId) ??
        nameInputRefs.current.get(pending.rowId) ??
        firstRemainingNameInput ??
        addButtonRef.current;
    } else if (pending.kind === 'name') {
      target = nameInputRefs.current.get(pending.rowId) ?? firstRemainingNameInput ?? addButtonRef.current;
    } else {
      target = addButtonRef.current;
    }

    target?.focus();
  }, [appliances]);

  return (
    <CalculatorShell
      inputs={
        <>
          <SystemVoltageSelect
            id="wechselrichter-spannung"
            value={voltage}
            onChange={handleVoltageChange}
            hint="Bestimmt den geschätzten DC-Eingangsstrom bei Entladeschlussspannung und 85 % Wirkungsgrad."
          />

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-ink">Gleichzeitige 230-V-Verbraucher</span>
              <button
                ref={addButtonRef}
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
                  className="border border-control-border bg-surface-raised px-2.5 py-1 text-xs text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="divide-y divide-rule border-t border-rule">
              {appliances.map((row, index) => {
                const catFactor = LOAD_CATEGORY_SURGE_MULTIPLIERS[row.loadCategory];
                const activeMultiplier = effectiveSurgeMultiplier({
                  loadCategory: row.loadCategory,
                  surgeMultiplier: parseCalculatorInput(row.customMultiplierRaw) ?? undefined,
                });
                const errorsForRow = rowErrors.get(row.id);
                return (
                  <div key={row.id} className="relative py-4">
                    <fieldset className="m-0 min-w-0 border-0 p-0">
                      <legend
                        className={
                          appliances.length > 1
                            ? 'block w-full py-3 pr-32 text-xs leading-5 font-medium text-ink-soft'
                            : 'block w-full text-xs leading-5 font-medium text-ink-soft'
                        }
                      >
                        {`Verbraucher ${index + 1} · Faktor ${formatFixedDe(activeMultiplier, activeMultiplier % 1 === 0 ? 0 : 2)}×`}
                      </legend>
                      {appliances.length > 1 && (
                        <button
                          ref={(node) => {
                            if (node) {
                              removeButtonRefs.current.set(row.id, node);
                            } else {
                              removeButtonRefs.current.delete(row.id);
                            }
                          }}
                          type="button"
                          onClick={() => removeAppliance(row.id)}
                          aria-label={`Verbraucher ${index + 1} entfernen`}
                          className="absolute top-4 right-0 inline-flex min-h-11 items-center gap-1.5 border border-control-border bg-surface-raised px-3 text-xs font-medium text-ink-soft transition-colors hover:border-ink hover:text-signal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
                        >
                          <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          Entfernen
                        </button>
                      )}

                      <div className="mt-3 space-y-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="space-y-1">
                            <Label htmlFor={`wechselrichter-name-${row.id}`}>Bezeichnung (optional)</Label>
                            <input
                              ref={(node) => {
                                if (node) {
                                  nameInputRefs.current.set(row.id, node);
                                } else {
                                  nameInputRefs.current.delete(row.id);
                                }
                              }}
                              id={`wechselrichter-name-${row.id}`}
                              type="text"
                              value={row.name}
                              onChange={(event) => updateAppliance(row.id, { name: event.target.value })}
                              placeholder="z. B. Kühlschrank"
                              className="h-11 w-full border border-control-border bg-bone px-2.5 text-base text-ink outline-none focus-visible:border-ink focus-visible:ring-2 focus-visible:ring-ink md:text-sm"
                            />
                          </div>
                          <CalculatorField
                            id={`wechselrichter-leistung-${row.id}`}
                            label="Leistung in Watt"
                            min={INVERTER_BOUNDS.watts.min}
                            max={INVERTER_BOUNDS.watts.max}
                            step="10"
                            value={row.wattsRaw}
                            onChange={(value) => updateAppliance(row.id, { wattsRaw: value, pending: false })}
                            onBlur={() => {
                              if (row.pending) updateAppliance(row.id, { pending: false });
                            }}
                            error={errorsForRow?.watts}
                            placeholder="z. B. 120"
                            spacing="compact"
                          />
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                              className={CALCULATOR_SELECT_CLASS}
                            >
                              {INVERTER_LOAD_CATEGORIES.map((category) => (
                                <option key={category} value={category}>
                                  {LOAD_CATEGORY_LABELS[category]}
                                </option>
                              ))}
                            </select>
                          </div>
                          <CalculatorField
                            id={`wechselrichter-faktor-${row.id}`}
                            label="Eigener Faktor (optional)"
                            min={INVERTER_BOUNDS.surgeMultiplier.min}
                            max={INVERTER_BOUNDS.surgeMultiplier.max}
                            step="0.25"
                            value={row.customMultiplierRaw}
                            onChange={(value) => updateAppliance(row.id, { customMultiplierRaw: value })}
                            error={errorsForRow?.multiplier}
                            placeholder={`Standard: ${formatFixedDe(catFactor, catFactor % 1 === 0 ? 0 : 2)}`}
                            spacing="compact"
                          />
                        </div>
                      </div>
                    </fieldset>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      }
      result={
        <CalculatorResultPanel
          state={panelState}
          emptyMessage="Mindestens einen 230-V-Verbraucher mit Leistung in Watt eintragen — der Rechner nennt die nötige Dauerleistung, die Anlaufspitze und den geschätzten DC-Eingangsstrom."
          sticky
        >
          {displayedSnapshot !== null && (
            <div className="space-y-4">
              {isStale && <CalculatorStaleBanner />}

              <div className={cn('space-y-4', isStale && 'text-ink-soft')}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="panel-title">Erforderliche Dauerleistung</p>
                    <p
                      className={cn(
                        'font-mono text-2xl font-semibold tabular-nums',
                        isStale ? 'text-ink-soft' : 'text-ink'
                      )}
                    >
                      {formatFixedDe(displayedSnapshot.result.continuousWatts, 0)} W
                    </p>
                  </div>
                  <div>
                    <p className="panel-title">Erforderliche Spitzenleistung</p>
                    <p
                      className={cn(
                        'font-mono text-2xl font-semibold tabular-nums',
                        isStale ? 'text-ink-soft' : 'text-ink'
                      )}
                    >
                      {formatFixedDe(displayedSnapshot.result.peakSurgeWatts, 0)} W
                    </p>
                  </div>
                </div>

                <CalculatorMetricList
                  stale={isStale}
                  items={[
                    [
                      'Geschätzter DC-Dauerstrom',
                      `${formatFixedDe(displayedSnapshot.result.dcInputAmps, 1)} A`,
                    ],
                    [
                      'DC-Spitzenstrom beim Anlauf',
                      `${formatFixedDe(displayedSnapshot.result.peakDcInputAmps, 1)} A`,
                    ],
                    [
                      'Systemspannung · Mindestspannung',
                      `${formatFixedDe(displayedSnapshot.systemVoltageV, 0)} V · ${formatFixedDe(displayedSnapshot.result.floorVoltageV, 2)} V`,
                    ],
                    [
                      'Wirkungsgrad (Modellwert)',
                      `${formatFixedDe(displayedSnapshot.result.efficiency * 100, 0)} %`,
                    ],
                  ]}
                />

                {displayedSnapshot.result.dcInputAmps > MAX_MODELED_DESIGN_CURRENT_A && (
                  <p className="text-base text-signal">
                    Über {formatMaxDesignCurrentLabel()} DC-Dauerstrom: Eine einzelne Leitung bis{' '}
                    {formatMaxCrossSectionLabel()} reicht im Standardmodell nicht aus — prüfe ein 24-V- oder
                    48-V-Bordnetz oder eine fachlich geplante Parallelführung.
                  </p>
                )}

                <p className="caption-xs text-ink-soft">
                  Die Anlaufspitze nimmt an, dass das Gerät mit dem größten Anlauf-Zusatzbedarf startet,
                  während alle übrigen Geräte bereits laufen. Kabelquerschnitt und Sicherung richten sich nach
                  dem DC-Dauerstrom.
                </p>
              </div>

              <SizingHandoffFooter
                summary={`Übergibt ${formatFixedDe(displayedSnapshot.result.continuousWatts, 0)} W Dauerleistung (${formatFixedDe(displayedSnapshot.result.peakSurgeWatts, 0)} W Spitze, ${formatFixedDe(displayedSnapshot.systemVoltageV, 0)} V) an den Schaltplan.`}
                shareQuery={displayedSnapshot.shareQuery}
                transferDisabled={isStale}
                onTransfer={() => {
                  if (isStale) return;
                  useAppStore.getState().setSizingHandoff('inverter', {
                    continuousWatts: displayedSnapshot.result.continuousWatts,
                    peakSurgeWatts: displayedSnapshot.result.peakSurgeWatts,
                    dcInputAmps: displayedSnapshot.result.dcInputAmps,
                    systemVoltageV: displayedSnapshot.systemVoltageV,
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
