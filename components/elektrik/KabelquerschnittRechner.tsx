'use client';

import { useMemo, useState } from 'react';

import { formatFixedDe } from '@/components/nodes/formatNumber';
import {
  CalculatorField,
  CalculatorMetricList,
  CalculatorPresetStrip,
  CalculatorResultPanel,
  CalculatorShell,
  SystemVoltageSelect,
} from '@/components/rechner/CalculatorPrimitives';
import {
  CABLE_SIZING_BOUNDS,
  isWithinBounds,
  parseCalculatorInput,
  rangeMessage,
} from '@/components/rechner/inputBounds';
import {
  parseCableSizingQuery,
  serializeCableSizingQuery,
  useLocationSearch,
  useSyncCalculatorQuery,
} from '@/components/rechner/queryParams';
import { SizingHandoffFooter } from '@/components/rechner/SizingHandoffFooter';
import { formatMaxCrossSectionLabel } from '@/lib/ampacityFormat';
import { type CableSizing, SYSTEM_VOLTAGES, sizeCable } from '@/lib/cableSizing';
import { VOLTAGE_DROP_PCT_PLAN_LIMIT } from '@/lib/electrical';
import { useAppStore } from '@/lib/store';

/**
 * Kabelquerschnitt-Rechner für 12-V-Leitungen.
 *
 * Die Rechnung selbst steht in `lib/cableSizing.ts` (Rule D: die Anzeige
 * implementiert keine elektrischen Berechnungen). Hier liegt nur die
 * Eingabeaufbereitung: Text → Zahl, Bereichsprüfung, Formatierung.
 *
 * Drei Eigenschaften sind für die Seite wichtig:
 *   1. Der Ergebnisbereich hat eine feste Mindesthöhe. Ein Wechsel zwischen
 *      Hinweis und Ergebnis verschiebt damit nichts weiter unten (CLS = 0).
 *   2. Die Aktualisierung hängt an den Eingabefeldern und besteht aus zwei
 *      Multiplikationen sowie einem Lookup über zehn Normgrößen — sie bleibt
 *      deutlich unter dem Zeitbudget einer Eingabe (INP).
 *   3. Ungültige Eingaben werden sichtbar benannt, nicht stillschweigend als
 *      Null behandelt (Rule M). Reicht die Normreihe nicht, sagt der Rechner
 *      das statt eine scheinbar gültige Größe auszugeben.
 */

type SizingState =
  { kind: 'empty' } | { kind: 'invalid'; message: string } | { kind: 'result'; sizing: CableSizing };

const CRITERION_LABEL: Record<CableSizing['criterion'], string> = {
  voltageDrop: 'Spannungsfall',
  ampacity: 'Strombelastbarkeit',
  standardMinimum: 'Mindestquerschnitt',
};

const ERROR_ID = 'rechner-fehler';

const CABLE_SIZING_PRESETS: readonly {
  readonly id: string;
  readonly label: string;
  readonly currentA: number;
  readonly lengthM: number;
  readonly voltage: string;
}[] = [
  {
    id: 'kuehlbox',
    label: 'Kühlbox (5 A · 4 m)',
    currentA: 5,
    lengthM: 4,
    voltage: '12',
  },
  {
    id: 'strang',
    label: 'Verbraucherstrang (10 A · 5 m)',
    currentA: 10,
    lengthM: 5,
    voltage: '12',
  },
  {
    id: 'ladebooster',
    label: 'Ladebooster (30 A · 3 m)',
    currentA: 30,
    lengthM: 3,
    voltage: '12',
  },
];

export function KabelquerschnittRechner() {
  const search = useLocationSearch();
  const hydrated = useMemo(() => parseCableSizingQuery(search, SYSTEM_VOLTAGES), [search]);

  const [currentOverride, setCurrentRaw] = useState<string | undefined>(undefined);
  const [lengthOverride, setLengthRaw] = useState<string | undefined>(undefined);
  const [voltageOverride, setVoltage] = useState<string | undefined>(undefined);

  const currentRaw = currentOverride ?? hydrated.currentRaw ?? '10';
  const lengthRaw = lengthOverride ?? hydrated.lengthRaw ?? '5';
  const voltage = voltageOverride ?? hydrated.voltage ?? '12';

  const hasUserEdited =
    currentOverride !== undefined || lengthOverride !== undefined || voltageOverride !== undefined;

  const current = parseCalculatorInput(currentRaw);
  const length = parseCalculatorInput(lengthRaw);
  const systemVoltageV = Number(voltage);

  let state: SizingState;
  if (currentRaw.trim() === '' || lengthRaw.trim() === '') {
    state = { kind: 'empty' };
  } else if (current === null || length === null) {
    state = { kind: 'invalid', message: 'Bitte für Strom und Länge Zahlen eingeben.' };
  } else if (current <= 0 || length <= 0) {
    state = { kind: 'invalid', message: 'Strom und Länge müssen größer als null sein.' };
  } else if (!isWithinBounds(current, CABLE_SIZING_BOUNDS.currentA)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Der Betriebsstrom', CABLE_SIZING_BOUNDS.currentA, 'A'),
    };
  } else if (!isWithinBounds(length, CABLE_SIZING_BOUNDS.lengthM)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Die einfache Leitungslänge', CABLE_SIZING_BOUNDS.lengthM, 'm'),
    };
  } else {
    state = { kind: 'result', sizing: sizeCable(current, length, systemVoltageV) };
  }

  const shareQuery =
    state.kind === 'result' && current !== null && length !== null
      ? serializeCableSizingQuery({
          currentA: current,
          lengthM: length,
          systemVoltageV,
        })
      : null;

  useSyncCalculatorQuery(shareQuery, hasUserEdited);

  const isInvalid = state.kind === 'invalid';
  const currentInvalid =
    isInvalid && (current === null || !isWithinBounds(current, CABLE_SIZING_BOUNDS.currentA));
  const lengthInvalid =
    isInvalid && (length === null || !isWithinBounds(length, CABLE_SIZING_BOUNDS.lengthM));

  return (
    <CalculatorShell
      inputs={
        <>
          <CalculatorPresetStrip
            presets={CABLE_SIZING_PRESETS.map((preset) => ({
              id: preset.id,
              label: preset.label,
              active: current === preset.currentA && length === preset.lengthM && voltage === preset.voltage,
              onSelect: () => {
                setCurrentRaw(String(preset.currentA));
                setLengthRaw(String(preset.lengthM));
                setVoltage(preset.voltage);
              },
            }))}
          />

          <CalculatorField
            id="rechner-strom"
            name="betriebsstrom"
            label="Betriebsstrom I in Ampere"
            min={CABLE_SIZING_BOUNDS.currentA.min}
            max={CABLE_SIZING_BOUNDS.currentA.max}
            step="0.1"
            value={currentRaw}
            onChange={setCurrentRaw}
            invalid={currentInvalid}
            hint="Nennstrom des Verbrauchers oder Summe der Ströme eines Strangs."
            errorId={ERROR_ID}
            placeholder="z. B. 8"
          />

          <CalculatorField
            id="rechner-laenge"
            name="leitungslänge"
            label="Einfache Leitungslänge L in Metern"
            min={CABLE_SIZING_BOUNDS.lengthM.min}
            max={CABLE_SIZING_BOUNDS.lengthM.max}
            step="0.1"
            value={lengthRaw}
            onChange={setLengthRaw}
            invalid={lengthInvalid}
            hint="Weg von der Batterie bis zum Verbraucher. Hin- und Rückleitung stecken bereits im Faktor 2 der Formel."
            errorId={ERROR_ID}
            placeholder="z. B. 5"
          />

          <SystemVoltageSelect id="rechner-spannung" value={voltage} onChange={setVoltage} />
        </>
      }
      result={
        <CalculatorResultPanel
          state={state}
          emptyMessage="Strom und Länge eintragen — der Rechner nennt Querschnitt, Spannungsfall und Sicherung."
          errorId={ERROR_ID}
        >
          {state.kind === 'result' && (
            <SizingResult
              sizing={state.sizing}
              currentA={current!}
              lengthM={length!}
              shareQuery={shareQuery ?? ''}
            />
          )}
        </CalculatorResultPanel>
      }
    />
  );
}

function SizingResult({
  sizing,
  currentA,
  lengthM,
  shareQuery,
}: {
  sizing: CableSizing;
  currentA: number;
  lengthM: number;
  shareQuery: string;
}) {
  // Wenn der Spannungsfall selbst über die Normreihe hinausgeht, ist die
  // konkrete Forderung (z. B. 191,6 mm²) die nützlichere Aussage. Die
  // Modellgrenze der Belastbarkeitstabelle gilt nur, wenn der Querschnitt
  // ansonsten innerhalb der Reihe läge (z. B. 200 A auf 0,5 m).
  if (sizing.exceedsStandardRange && !sizing.voltageDropRequiresBeyondStandard) {
    return (
      <div className="space-y-3">
        <p className="panel-title text-signal">Außerhalb der Belastbarkeitstabelle</p>
        <p className="text-md text-ink">
          Für diesen Strom liegt keine hinterlegte Belastbarkeitstabelle vor. Die größte Modellstufe (
          {formatMaxCrossSectionLabel()}) trägt im Modell {formatFixedDe(sizing.maximumModeledCurrentA, 1)} A.
        </p>
        <p className="text-base text-ink-soft">
          Lösungen: Leitung aufteilen, mehrere Leitungen parallel verlegen, den Strom senken oder das System
          auf eine höhere Spannungsebene umstellen. Eine Sicherungsempfehlung wird für diesen Strom nicht
          ausgewiesen.
        </p>
      </div>
    );
  }

  if (sizing.exceedsStandardRange) {
    return (
      <div className="space-y-3">
        <p className="panel-title text-signal">Außerhalb der Normreihe</p>
        <p className="text-md text-ink">
          Für diese Strecke fordert die Berechnung {formatFixedDe(sizing.requiredCrossSectionMm2, 1)} mm² —
          die Reihe endet bei {formatMaxCrossSectionLabel()}.
        </p>
        <p className="text-base text-ink-soft">
          Lösungen: Leitung aufteilen, mehrere Leitungen parallel verlegen oder das System auf eine höhere
          Spannungsebene umstellen. Mit dem größten verfügbaren Querschnitt bleibt der Spannungsfall bei{' '}
          {formatFixedDe(sizing.voltageDropPercent, 1)} % ({formatFixedDe(sizing.systemVoltageV, 0)} V ·
          Planungsgrenze {formatFixedDe(sizing.allowedVoltageDropV, 2)} V).
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="panel-title">Empfohlener Querschnitt</p>
        <p className="font-mono text-2xl font-semibold text-ink">
          {formatFixedDe(sizing.crossSectionMm2, 1)} mm²
        </p>
      </div>

      <CalculatorMetricList
        items={[
          [
            'Spannungsfall ΔU',
            `${formatFixedDe(sizing.voltageDropV, 2)} V · ${formatFixedDe(sizing.voltageDropPercent, 1)} %`,
          ],
          [
            'Sicherung am Batteriepol',
            <>
              {sizing.fuseA !== null ? `${formatFixedDe(sizing.fuseA, 0)} A` : '—'}
              {sizing.maxFuseA !== null && (
                <span className="text-ink-soft"> (max. {formatFixedDe(sizing.maxFuseA, 0)} A)</span>
              )}
            </>,
          ],
          [
            `Planungsgrenze (${formatFixedDe(sizing.systemVoltageV, 0)} V)`,
            `${formatFixedDe(sizing.allowedVoltageDropV, 2)} V · ${VOLTAGE_DROP_PCT_PLAN_LIMIT} %`,
          ],
          ['Maßgebend', CRITERION_LABEL[sizing.criterion]],
        ]}
      />

      <SizingHandoffFooter
        primaryLabel="Für Schaltplan-Kabel vormerken"
        summary={`Übernimmt ${formatFixedDe(sizing.crossSectionMm2, 1)} mm²${sizing.fuseA !== null ? ` · ${formatFixedDe(sizing.fuseA, 0)} A Sicherung` : ''} auf ein wählbares DC-Kabel im Schaltplan — ohne DC-Kabel erscheint der Wert dort als Hinweis.`}
        shareQuery={shareQuery}
        onTransfer={() => {
          useAppStore.getState().setSizingHandoff('cable', {
            currentA,
            lengthM,
            crossSectionMm2: sizing.crossSectionMm2,
            fuseA: sizing.fuseA,
            maxFuseA: sizing.maxFuseA,
            voltageDropPercent: sizing.voltageDropPercent,
            criterion: sizing.criterion,
            systemVoltageV: sizing.systemVoltageV,
            updatedAt: Date.now(),
          });
        }}
      />
    </div>
  );
}
