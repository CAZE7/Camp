'use client';

import { useMemo, useState } from 'react';

import { formatFixedDe } from '@/components/nodes/formatNumber';
import {
  CALCULATOR_SELECT_CLASS,
  CalculatorField,
  CalculatorMetricList,
  CalculatorPresetStrip,
  CalculatorResultPanel,
  CalculatorShell,
} from '@/components/rechner/CalculatorPrimitives';
import { isWithinBounds, parseCalculatorInput, rangeMessage } from '@/components/rechner/inputBounds';
import {
  parseLadeboosterSizingQuery,
  serializeLadeboosterSizingQuery,
  useLocationSearch,
  useSyncCalculatorQuery,
} from '@/components/rechner/queryParams';
import { SizingHandoffFooter } from '@/components/rechner/SizingHandoffFooter';
import { Label } from '@/components/ui/label';
import type { AlternatorLoadState } from '@/lib/alternator';
import {
  calculateLadeboosterSizing,
  LADEBOOSTER_BOUNDS,
  LADEBOOSTER_CHEMISTRIES,
  LADEBOOSTER_DEFAULTS,
  LADEBOOSTER_DEVICE_CLASS_FALLBACK,
  type LadeboosterChemistry,
  type LadeboosterSizingResult,
} from '@/lib/ladeboosterSizing';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

/**
 * components/rechner/LadeboosterRechner.tsx — Ladestrom-, Geräteklassen- und
 * Lichtmaschinenlast-Rechner für DC-DC-Ladebooster im 12-V-Bordnetz.
 *
 * Alle Formeln, Grenzen und Schwellen stammen aus `lib/ladeboosterSizing.ts`
 * (Rule D). Eingaben rechnen live mit `DecimalInput` (deutsches Komma); bei
 * unvollständigen oder ungültigen Einzelwerten erscheinen feldbezogene
 * Hinweise direkt unter dem Feld, während das letzte gültige Ergebnis
 * gedimmt sichtbar bleibt und die Planer-Übergabe bis zur Korrektur sperrt.
 */

const CHEMISTRY_LABEL: Record<LadeboosterChemistry, string> = {
  lifepo4: 'LiFePO4',
  lead: 'AGM / Gel / Blei',
};

const ALTERNATOR_STATE_LABEL: Record<AlternatorLoadState, string> = {
  ok: 'Reserve',
  warn: 'nahe Nennleistung',
  bad: 'überlastet',
};

const LADEBOOSTER_PRESETS: readonly {
  readonly id: string;
  readonly label: string;
  readonly batteryAh: number;
  readonly chemistry: LadeboosterChemistry;
  readonly driveHours: number;
  readonly alternatorA: number;
}[] = [
  {
    id: 'wochenende',
    label: 'Wochenend-Camper (100 Ah · 3 h)',
    batteryAh: 100,
    chemistry: 'lifepo4',
    driveHours: 3,
    alternatorA: 120,
  },
  {
    id: 'reisefahrzeug',
    label: 'Reisefahrzeug (330 Ah · 5 h)',
    batteryAh: LADEBOOSTER_DEFAULTS.batteryAh,
    chemistry: LADEBOOSTER_DEFAULTS.chemistry,
    driveHours: LADEBOOSTER_DEFAULTS.driveHours,
    alternatorA: LADEBOOSTER_DEFAULTS.alternatorA,
  },
  {
    id: 'autark',
    label: 'Autark-Van (400 Ah · 4 h)',
    batteryAh: 400,
    chemistry: 'lifepo4',
    driveHours: 4,
    alternatorA: 220,
  },
];

interface ValidSnapshot {
  readonly result: LadeboosterSizingResult;
  readonly batteryAh: number;
  readonly chemistry: LadeboosterChemistry;
  readonly driveHours: number;
  readonly alternatorA: number;
  readonly shareQuery: string;
}

const ERROR_ID = 'ladebooster-fehler';

function buildGuidanceText(result: LadeboosterSizingResult, driveHours: number): string {
  const classPhrase =
    result.deviceClass === LADEBOOSTER_DEVICE_CLASS_FALLBACK
      ? `Empfehlung: ${result.deviceClass}`
      : `daraus ergibt sich die ${result.deviceClass}`;

  let targetText: string;
  if (result.windowPosition === 'above') {
    targetText =
      `Für ${formatFixedDe(driveHours, 1)} Stunden wären ${formatFixedDe(result.targetCurrentA, 0)} A nötig. ` +
      `Das obere ${result.windowName} begrenzt den Auslegungsstrom auf ${formatFixedDe(result.sizedCurrentA, 0)} A (${formatFixedDe(result.cMax, 2)} C) — ` +
      `${classPhrase}. Prüfe Batterie und BMS, bevor du mehr Strom zulässt.`;
  } else if (result.windowPosition === 'below') {
    targetText =
      `Für ${formatFixedDe(driveHours, 1)} Stunden brauchst du ${formatFixedDe(result.targetCurrentA, 0)} A (${formatFixedDe(result.cRate, 2)} C). ` +
      `Das untere ${result.windowName} hebt den Auslegungsstrom auf ${formatFixedDe(result.sizedCurrentA, 0)} A (${formatFixedDe(result.cMin, 2)} C) an — ` +
      `${classPhrase}.`;
  } else {
    targetText =
      `Für ${formatFixedDe(driveHours, 1)} Stunden brauchst du ${formatFixedDe(result.targetCurrentA, 0)} A (${formatFixedDe(result.cRate, 2)} C). ` +
      `Das liegt im ${result.windowName}; ${
        result.deviceClass === LADEBOOSTER_DEVICE_CLASS_FALLBACK
          ? `Empfehlung: ${result.deviceClass}.`
          : `die ${result.deviceClass} passt.`
      }`;
  }

  const loadText =
    result.alternatorState === 'bad'
      ? ' Die Lichtmaschine wäre rechnerisch überlastet — über 80 % Last ist ein Prüfauftrag, keine Freigabe.'
      : result.alternatorState === 'warn'
        ? ' Die Lichtmaschine arbeitet nahe ihrer Nennleistung. Reserve für Licht, Lüftung und Steuergeräte einplanen.'
        : ' Die Lichtmaschine hätte rechnerisch Reserve.';

  return `${targetText}${loadText}`;
}

export function LadeboosterRechner() {
  const search = useLocationSearch();
  const hydrated = useMemo(() => parseLadeboosterSizingQuery(search, LADEBOOSTER_CHEMISTRIES), [search]);

  const [batteryAhOverride, setBatteryAhRaw] = useState<string | undefined>(undefined);
  const [chemistryOverride, setChemistry] = useState<LadeboosterChemistry | undefined>(undefined);
  const [driveHoursOverride, setDriveHoursRaw] = useState<string | undefined>(undefined);
  const [alternatorAOverride, setAlternatorARaw] = useState<string | undefined>(undefined);
  const [lastValid, setLastValid] = useState<ValidSnapshot | null>(null);

  const batteryAhRaw = batteryAhOverride ?? hydrated.batteryAhRaw ?? String(LADEBOOSTER_DEFAULTS.batteryAh);
  const chemistry = chemistryOverride ?? hydrated.chemistry ?? LADEBOOSTER_DEFAULTS.chemistry;
  const driveHoursRaw =
    driveHoursOverride ?? hydrated.driveHoursRaw ?? String(LADEBOOSTER_DEFAULTS.driveHours);
  const alternatorARaw =
    alternatorAOverride ?? hydrated.alternatorARaw ?? String(LADEBOOSTER_DEFAULTS.alternatorA);

  const hasUserEdited =
    batteryAhOverride !== undefined ||
    chemistryOverride !== undefined ||
    driveHoursOverride !== undefined ||
    alternatorAOverride !== undefined;

  const batteryAh = parseCalculatorInput(batteryAhRaw);
  const driveHours = parseCalculatorInput(driveHoursRaw);
  const alternatorA = parseCalculatorInput(alternatorARaw);

  const allEmpty = batteryAhRaw.trim() === '' && driveHoursRaw.trim() === '' && alternatorARaw.trim() === '';

  const batteryAhError = allEmpty
    ? undefined
    : batteryAh === null
      ? 'Bitte Batteriekapazität (50–1.200 Ah) eingeben.'
      : !isWithinBounds(batteryAh, LADEBOOSTER_BOUNDS.batteryAh)
        ? rangeMessage('Die Batteriekapazität', LADEBOOSTER_BOUNDS.batteryAh, 'Ah')
        : undefined;

  const driveHoursError = allEmpty
    ? undefined
    : driveHours === null
      ? 'Bitte gewünschte Fahrzeit (1–24 h) eingeben.'
      : !isWithinBounds(driveHours, LADEBOOSTER_BOUNDS.driveHours)
        ? rangeMessage('Die gewünschte Fahrzeit', LADEBOOSTER_BOUNDS.driveHours, 'h')
        : undefined;

  const alternatorAError = allEmpty
    ? undefined
    : alternatorA === null
      ? 'Bitte Lichtmaschinen-Nennstrom (40–400 A) eingeben.'
      : !isWithinBounds(alternatorA, LADEBOOSTER_BOUNDS.alternatorA)
        ? rangeMessage('Der Lichtmaschinen-Nennstrom', LADEBOOSTER_BOUNDS.alternatorA, 'A')
        : undefined;

  const currentValid: ValidSnapshot | null = useMemo(() => {
    if (
      allEmpty ||
      batteryAhError !== undefined ||
      driveHoursError !== undefined ||
      alternatorAError !== undefined ||
      batteryAh === null ||
      driveHours === null ||
      alternatorA === null
    ) {
      return null;
    }
    return {
      result: calculateLadeboosterSizing({
        batteryAh,
        chemistry,
        driveHours,
        alternatorA,
      }),
      batteryAh,
      chemistry,
      driveHours,
      alternatorA,
      shareQuery: serializeLadeboosterSizingQuery({
        batteryAh,
        chemistry,
        driveHours,
        alternatorA,
      }),
    };
  }, [
    allEmpty,
    alternatorA,
    alternatorAError,
    batteryAh,
    batteryAhError,
    chemistry,
    driveHours,
    driveHoursError,
  ]);

  useSyncCalculatorQuery(currentValid?.shareQuery ?? null, hasUserEdited);

  const preserveLastValid = () => {
    if (currentValid !== null) {
      setLastValid(currentValid);
    }
  };

  const handleBatteryAhChange = (next: string) => {
    preserveLastValid();
    setBatteryAhRaw(next);
  };

  const handleChemistryChange = (next: LadeboosterChemistry) => {
    preserveLastValid();
    setChemistry(next);
  };

  const handleDriveHoursChange = (next: string) => {
    preserveLastValid();
    setDriveHoursRaw(next);
  };

  const handleAlternatorAChange = (next: string) => {
    preserveLastValid();
    setAlternatorARaw(next);
  };

  const displayedSnapshot = allEmpty ? null : (currentValid ?? lastValid);
  const isStale = !allEmpty && currentValid === null && lastValid !== null;

  const panelState = allEmpty
    ? ({ kind: 'empty' } as const)
    : displayedSnapshot !== null
      ? ({ kind: 'result' } as const)
      : ({
          kind: 'invalid',
          message:
            batteryAhError ?? driveHoursError ?? alternatorAError ?? 'Bitte Eingaben vervollständigen.',
        } as const);

  return (
    <CalculatorShell
      inputs={
        <>
          <CalculatorPresetStrip
            contextNote="12 V Bordnetz"
            presets={LADEBOOSTER_PRESETS.map((preset) => ({
              id: preset.id,
              label: preset.label,
              active:
                batteryAh === preset.batteryAh &&
                chemistry === preset.chemistry &&
                driveHours === preset.driveHours &&
                alternatorA === preset.alternatorA,
              onSelect: () => {
                preserveLastValid();
                setBatteryAhRaw(String(preset.batteryAh));
                setChemistry(preset.chemistry);
                setDriveHoursRaw(String(preset.driveHours));
                setAlternatorARaw(String(preset.alternatorA));
              },
            }))}
          />

          <CalculatorField
            id="ladebooster-kapazitaet"
            label="Batteriekapazität (Ah)"
            min={LADEBOOSTER_BOUNDS.batteryAh.min}
            max={LADEBOOSTER_BOUNDS.batteryAh.max}
            step="10"
            value={batteryAhRaw}
            onChange={handleBatteryAhChange}
            error={batteryAhError}
            placeholder="z. B. 330"
          />

          <div className="space-y-2">
            <Label htmlFor="ladebooster-chemie">Batteriechemie</Label>
            <select
              id="ladebooster-chemie"
              value={chemistry}
              onChange={(event) => handleChemistryChange(event.target.value as LadeboosterChemistry)}
              className={CALCULATOR_SELECT_CLASS}
            >
              {LADEBOOSTER_CHEMISTRIES.map((entry) => (
                <option key={entry} value={entry}>
                  {CHEMISTRY_LABEL[entry]}
                </option>
              ))}
            </select>
          </div>

          <CalculatorField
            id="ladebooster-fahrzeit"
            label="Gewünschte Fahrzeit (h)"
            min={LADEBOOSTER_BOUNDS.driveHours.min}
            max={LADEBOOSTER_BOUNDS.driveHours.max}
            step="0.5"
            value={driveHoursRaw}
            onChange={handleDriveHoursChange}
            error={driveHoursError}
            placeholder="z. B. 5"
          />

          <CalculatorField
            id="ladebooster-lichtmaschine"
            label="Lichtmaschine (A)"
            min={LADEBOOSTER_BOUNDS.alternatorA.min}
            max={LADEBOOSTER_BOUNDS.alternatorA.max}
            step="5"
            value={alternatorARaw}
            onChange={handleAlternatorAChange}
            error={alternatorAError}
            placeholder="z. B. 180"
          />

          <p className="caption-xs text-ink-soft">
            90 % Wirkungsgrad, 20 A Fahrzeuglast, 20 % Zuschlag für die Konstantspannungsphase.
          </p>
        </>
      }
      result={
        <CalculatorResultPanel
          state={panelState}
          emptyMessage="Batteriekapazität, Fahrzeit und Lichtmaschinen-Nennstrom eintragen — der Rechner zeigt Ladestrom, passende Geräteklasse und Lichtmaschinenlast."
          errorId={ERROR_ID}
        >
          {displayedSnapshot !== null && (
            <div className="space-y-4">
              {isStale && (
                <p className="border border-rule bg-bone px-3 py-2 text-xs text-ink-soft">
                  Letztes gültiges Ergebnis — Eingabe vervollständigen.
                </p>
              )}

              <div className={cn('space-y-4', isStale && 'text-ink-soft')}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="panel-title">Geräteklasse</p>
                    <p
                      className={cn(
                        'font-mono text-2xl font-semibold tabular-nums',
                        isStale ? 'text-ink-soft' : 'text-ink'
                      )}
                    >
                      {displayedSnapshot.result.deviceClass}
                    </p>
                  </div>
                  <div>
                    <p className="panel-title">Bedarf für deine Fahrzeit</p>
                    <p
                      className={cn(
                        'font-mono text-2xl font-semibold tabular-nums',
                        isStale ? 'text-ink-soft' : 'text-ink'
                      )}
                    >
                      {formatFixedDe(displayedSnapshot.result.targetCurrentA, 0)} A ·{' '}
                      {formatFixedDe(displayedSnapshot.result.cRate, 2)} C
                    </p>
                  </div>
                </div>

                <CalculatorMetricList
                  items={[
                    ...(displayedSnapshot.result.windowPosition !== 'within'
                      ? ([
                          [
                            'Auslegungsstrom (im C-Fenster)',
                            <span key="sized-current" className={isStale ? 'text-ink-soft' : undefined}>
                              {formatFixedDe(displayedSnapshot.result.sizedCurrentA, 0)} A (
                              {displayedSnapshot.result.windowPosition === 'above'
                                ? `begrenzt auf ${formatFixedDe(displayedSnapshot.result.cMax, 1)} C`
                                : `angehoben auf ${formatFixedDe(displayedSnapshot.result.cMin, 1)} C`}
                              )
                            </span>,
                          ],
                        ] as const)
                      : []),
                    [
                      'Lichtmaschinenlast',
                      <span
                        key="alternator-load"
                        className={cn(
                          displayedSnapshot.result.alternatorState === 'bad' && 'font-semibold text-signal',
                          isStale && displayedSnapshot.result.alternatorState !== 'bad' && 'text-ink-soft'
                        )}
                      >
                        {formatFixedDe(displayedSnapshot.result.totalAlternatorLoadA, 0)} A ·{' '}
                        {formatFixedDe(displayedSnapshot.result.alternatorUtilizationPercent, 0)} % (
                        {ALTERNATOR_STATE_LABEL[displayedSnapshot.result.alternatorState]})
                      </span>,
                    ],
                    [
                      `${displayedSnapshot.result.windowName} (${formatFixedDe(displayedSnapshot.result.cMin, 1)}–${formatFixedDe(displayedSnapshot.result.cMax, 1)} C)`,
                      <span key="c-window" className={isStale ? 'text-ink-soft' : undefined}>
                        {formatFixedDe(displayedSnapshot.result.minCurrentA, 0)}–
                        {formatFixedDe(displayedSnapshot.result.maxCurrentA, 0)} A
                      </span>,
                    ],
                  ]}
                />

                <p
                  className={
                    displayedSnapshot.result.alternatorState === 'bad'
                      ? 'text-sm text-signal'
                      : 'text-sm leading-relaxed text-ink-soft'
                  }
                >
                  {buildGuidanceText(displayedSnapshot.result, displayedSnapshot.driveHours)}
                </p>

                <p className="caption-xs text-ink-soft">
                  Faustregel, keine Messung: Der Rechner ist bewusst konservativ und ersetzt weder das
                  Datenblatt deiner Batterie noch die Prüfung von BMS, Verkabelung und Lichtmaschine.
                </p>
              </div>

              <SizingHandoffFooter
                summary={`Übergibt ${displayedSnapshot.result.deviceClass} (${formatFixedDe(displayedSnapshot.result.sizedCurrentA, 0)} A Auslegungsstrom, ${formatFixedDe(displayedSnapshot.result.totalAlternatorLoadA, 0)} A Lichtmaschinenlast) an den Schaltplan.`}
                shareQuery={displayedSnapshot.shareQuery}
                transferDisabled={isStale}
                secondaryAction={{
                  label: 'Zum Ladebooster-Vergleich',
                  href: '/camper-elektrik/ladebooster/#vergleich',
                  onTransfer: () => {},
                }}
                onTransfer={() => {
                  if (isStale) return;
                  useAppStore.getState().setSizingHandoff('ladebooster', {
                    sizedCurrentA: displayedSnapshot.result.sizedCurrentA,
                    targetCurrentA: displayedSnapshot.result.targetCurrentA,
                    deviceClass: displayedSnapshot.result.deviceClass,
                    totalAlternatorLoadA: displayedSnapshot.result.totalAlternatorLoadA,
                    alternatorUtilizationPercent: displayedSnapshot.result.alternatorUtilizationPercent,
                    alternatorA: displayedSnapshot.alternatorA,
                    batteryAh: displayedSnapshot.batteryAh,
                    chemistry: displayedSnapshot.chemistry,
                    driveHours: displayedSnapshot.driveHours,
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
