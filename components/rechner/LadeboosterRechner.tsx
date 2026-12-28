'use client';

import { useMemo, useState } from 'react';

import { formatFixedDe } from '@/components/nodes/formatNumber';
import {
  CALCULATOR_SELECT_CLASS,
  CalculatorField,
  CalculatorMetricList,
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

/**
 * components/rechner/LadeboosterRechner.tsx — Ladestrom-, Geräteklassen- und
 * Lichtmaschinenlast-Rechner für DC-DC-Ladebooster.
 *
 * Alle Formeln, Grenzen und Schwellen stammen aus `lib/ladeboosterSizing.ts`
 * (Rule D). Eingaben rechnen live mit `DecimalInput` (deutsches Komma) und
 * ersetzen veraltete Kennzahlen bei ungültigen Werten vollständig durch eine
 * kontraststarke Fehlermeldung im `CalculatorResultPanel`.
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

type State =
  | { kind: 'empty' }
  | { kind: 'invalid'; message: string }
  | { kind: 'result'; result: LadeboosterSizingResult };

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

  let state: State;
  if (batteryAhRaw.trim() === '' && driveHoursRaw.trim() === '' && alternatorARaw.trim() === '') {
    state = { kind: 'empty' };
  } else if (batteryAh === null || driveHours === null || alternatorA === null) {
    state = {
      kind: 'invalid',
      message: 'Bitte für Batteriekapazität, Fahrzeit und Lichtmaschine Zahlen eingeben.',
    };
  } else if (!isWithinBounds(batteryAh, LADEBOOSTER_BOUNDS.batteryAh)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Die Batteriekapazität', LADEBOOSTER_BOUNDS.batteryAh, 'Ah'),
    };
  } else if (!isWithinBounds(driveHours, LADEBOOSTER_BOUNDS.driveHours)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Die gewünschte Fahrzeit', LADEBOOSTER_BOUNDS.driveHours, 'h'),
    };
  } else if (!isWithinBounds(alternatorA, LADEBOOSTER_BOUNDS.alternatorA)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Der Lichtmaschinen-Nennstrom', LADEBOOSTER_BOUNDS.alternatorA, 'A'),
    };
  } else {
    state = {
      kind: 'result',
      result: calculateLadeboosterSizing({
        batteryAh,
        chemistry,
        driveHours,
        alternatorA,
      }),
    };
  }

  const shareQuery =
    state.kind === 'result' && batteryAh !== null && driveHours !== null && alternatorA !== null
      ? serializeLadeboosterSizingQuery({
          batteryAh,
          chemistry,
          driveHours,
          alternatorA,
        })
      : null;

  useSyncCalculatorQuery(shareQuery, hasUserEdited);

  const isInvalid = state.kind === 'invalid';
  const batteryAhInvalid =
    isInvalid && (batteryAh === null || !isWithinBounds(batteryAh, LADEBOOSTER_BOUNDS.batteryAh));
  const driveHoursInvalid =
    isInvalid && (driveHours === null || !isWithinBounds(driveHours, LADEBOOSTER_BOUNDS.driveHours));
  const alternatorAInvalid =
    isInvalid && (alternatorA === null || !isWithinBounds(alternatorA, LADEBOOSTER_BOUNDS.alternatorA));

  return (
    <CalculatorShell
      inputs={
        <>
          <CalculatorField
            id="ladebooster-kapazitaet"
            label="Batteriekapazität (Ah)"
            min={LADEBOOSTER_BOUNDS.batteryAh.min}
            max={LADEBOOSTER_BOUNDS.batteryAh.max}
            step="10"
            value={batteryAhRaw}
            onChange={setBatteryAhRaw}
            invalid={batteryAhInvalid}
            errorId={ERROR_ID}
            placeholder="z. B. 330"
          />

          <div className="space-y-2">
            <Label htmlFor="ladebooster-chemie">Batteriechemie</Label>
            <select
              id="ladebooster-chemie"
              value={chemistry}
              onChange={(event) => setChemistry(event.target.value as LadeboosterChemistry)}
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
            onChange={setDriveHoursRaw}
            invalid={driveHoursInvalid}
            errorId={ERROR_ID}
            placeholder="z. B. 5"
          />

          <CalculatorField
            id="ladebooster-lichtmaschine"
            label="Lichtmaschine (A)"
            min={LADEBOOSTER_BOUNDS.alternatorA.min}
            max={LADEBOOSTER_BOUNDS.alternatorA.max}
            step="5"
            value={alternatorARaw}
            onChange={setAlternatorARaw}
            invalid={alternatorAInvalid}
            errorId={ERROR_ID}
            placeholder="z. B. 180"
          />

          <p className="caption-xs text-ink-soft">
            90 % Wirkungsgrad, 20 A Fahrzeuglast, 20 % Zuschlag für die Konstantspannungsphase.
          </p>
        </>
      }
      result={
        <CalculatorResultPanel
          state={state}
          emptyMessage="Batteriekapazität, Fahrzeit und Lichtmaschinen-Nennstrom eintragen — der Rechner zeigt Ladestrom, passende Geräteklasse und Lichtmaschinenlast."
          errorId={ERROR_ID}
        >
          {state.kind === 'result' && batteryAh !== null && driveHours !== null && alternatorA !== null && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="panel-title">Geräteklasse</p>
                  <p className="font-mono text-2xl font-semibold text-ink tabular-nums">
                    {state.result.deviceClass}
                  </p>
                </div>
                <div>
                  <p className="panel-title">Bedarf für deine Fahrzeit</p>
                  <p className="font-mono text-2xl font-semibold text-ink tabular-nums">
                    {formatFixedDe(state.result.targetCurrentA, 0)} A · {formatFixedDe(state.result.cRate, 2)}{' '}
                    C
                  </p>
                </div>
              </div>

              <CalculatorMetricList
                items={[
                  ...(state.result.windowPosition !== 'within'
                    ? ([
                        [
                          'Auslegungsstrom (im C-Fenster)',
                          `${formatFixedDe(state.result.sizedCurrentA, 0)} A (${
                            state.result.windowPosition === 'above'
                              ? `begrenzt auf ${formatFixedDe(state.result.cMax, 1)} C`
                              : `angehoben auf ${formatFixedDe(state.result.cMin, 1)} C`
                          })`,
                        ],
                      ] as const)
                    : []),
                  [
                    'Lichtmaschinenlast',
                    <span
                      key="alternator-load"
                      className={
                        state.result.alternatorState === 'bad' ? 'font-semibold text-signal' : undefined
                      }
                    >
                      {formatFixedDe(state.result.totalAlternatorLoadA, 0)} A ·{' '}
                      {formatFixedDe(state.result.alternatorUtilizationPercent, 0)} % (
                      {ALTERNATOR_STATE_LABEL[state.result.alternatorState]})
                    </span>,
                  ],
                  [
                    `${state.result.windowName} (${formatFixedDe(state.result.cMin, 1)}–${formatFixedDe(state.result.cMax, 1)} C)`,
                    `${formatFixedDe(state.result.minCurrentA, 0)}–${formatFixedDe(state.result.maxCurrentA, 0)} A`,
                  ],
                ]}
              />

              <p
                className={
                  state.result.alternatorState === 'bad'
                    ? 'text-sm text-signal'
                    : 'text-sm leading-relaxed text-ink-soft'
                }
              >
                {buildGuidanceText(state.result, driveHours)}
              </p>

              <p className="caption-xs text-ink-soft">
                Faustregel, keine Messung: Der Rechner ist bewusst konservativ und ersetzt weder das
                Datenblatt deiner Batterie noch die Prüfung von BMS, Verkabelung und Lichtmaschine.
              </p>

              <SizingHandoffFooter
                summary={`Übergibt ${state.result.deviceClass} (${formatFixedDe(state.result.sizedCurrentA, 0)} A Auslegungsstrom, ${formatFixedDe(state.result.totalAlternatorLoadA, 0)} A Lichtmaschinenlast) an den Schaltplan.`}
                shareQuery={shareQuery ?? ''}
                secondaryAction={{
                  label: 'Zum Ladebooster-Vergleich',
                  href: '/camper-elektrik/ladebooster/#vergleich',
                  onTransfer: () => {},
                }}
                onTransfer={() => {
                  useAppStore.getState().setSizingHandoff('ladebooster', {
                    sizedCurrentA: state.result.sizedCurrentA,
                    targetCurrentA: state.result.targetCurrentA,
                    deviceClass: state.result.deviceClass,
                    totalAlternatorLoadA: state.result.totalAlternatorLoadA,
                    alternatorUtilizationPercent: state.result.alternatorUtilizationPercent,
                    alternatorA,
                    batteryAh,
                    chemistry,
                    driveHours,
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
