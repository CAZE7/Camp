'use client';

import { useMemo, useState } from 'react';

import { formatFixedComma } from '@/components/nodes/formatNumber';
import {
  CalculatorField,
  CalculatorMetricList,
  CalculatorResultPanel,
  CalculatorShell,
  SystemVoltageSelect,
} from '@/components/rechner/CalculatorPrimitives';
import { parseCalculatorInput } from '@/components/rechner/inputBounds';
import { parseCableSizingQuery, useLocationSearch } from '@/components/rechner/queryParams';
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

export function KabelquerschnittRechner() {
  const search = useLocationSearch();
  const hydrated = useMemo(() => parseCableSizingQuery(search, SYSTEM_VOLTAGES), [search]);

  const [currentOverride, setCurrentRaw] = useState<string | undefined>(undefined);
  const [lengthOverride, setLengthRaw] = useState<string | undefined>(undefined);
  const [voltageOverride, setVoltage] = useState<string | undefined>(undefined);

  const currentRaw = currentOverride ?? hydrated.currentRaw ?? '';
  const lengthRaw = lengthOverride ?? hydrated.lengthRaw ?? '';
  const voltage = voltageOverride ?? hydrated.voltage ?? '12';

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
  } else {
    state = { kind: 'result', sizing: sizeCable(current, length, systemVoltageV) };
  }

  const isInvalid = state.kind === 'invalid';
  const currentInvalid = isInvalid && (current === null || current <= 0);
  const lengthInvalid = isInvalid && (length === null || length <= 0);

  return (
    <CalculatorShell
      inputs={
        <>
          <CalculatorField
            id="rechner-strom"
            name="betriebsstrom"
            label="Betriebsstrom I in Ampere"
            min="0.1"
            max="500"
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
            min="0.1"
            max="100"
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
            <SizingResult sizing={state.sizing} currentA={current!} lengthM={length!} />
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
}: {
  sizing: CableSizing;
  currentA: number;
  lengthM: number;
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
          {formatMaxCrossSectionLabel()}) trägt im Modell {formatFixedComma(sizing.maximumModeledCurrentA, 1)}{' '}
          A.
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
          Für diese Strecke fordert die Berechnung {formatFixedComma(sizing.requiredCrossSectionMm2, 1)} mm² —
          die Reihe endet bei {formatMaxCrossSectionLabel()}.
        </p>
        <p className="text-base text-ink-soft">
          Lösungen: Leitung aufteilen, mehrere Leitungen parallel verlegen oder das System auf eine höhere
          Spannungsebene umstellen. Mit dem größten verfügbaren Querschnitt bleibt der Spannungsfall bei{' '}
          {formatFixedComma(sizing.voltageDropPercent, 1)} % ({formatFixedComma(sizing.systemVoltageV, 0)} V ·
          Planungsgrenze {formatFixedComma(sizing.allowedVoltageDropV, 2)} V).
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="panel-title">Empfohlener Querschnitt</p>
        <p className="font-mono text-2xl font-semibold text-ink">
          {formatFixedComma(sizing.crossSectionMm2, 1)} mm²
        </p>
      </div>

      <CalculatorMetricList
        items={[
          [
            'Spannungsfall ΔU',
            `${formatFixedComma(sizing.voltageDropV, 2)} V · ${formatFixedComma(sizing.voltageDropPercent, 1)} %`,
          ],
          [
            'Sicherung am Batteriepol',
            <>
              {sizing.fuseA !== null ? `${formatFixedComma(sizing.fuseA, 0)} A` : '—'}
              {sizing.maxFuseA !== null && (
                <span className="text-ink-soft"> (max. {formatFixedComma(sizing.maxFuseA, 0)} A)</span>
              )}
            </>,
          ],
          [
            `Planungsgrenze (${formatFixedComma(sizing.systemVoltageV, 0)} V)`,
            `${formatFixedComma(sizing.allowedVoltageDropV, 2)} V · ${VOLTAGE_DROP_PCT_PLAN_LIMIT} %`,
          ],
          ['Maßgebend', CRITERION_LABEL[sizing.criterion]],
        ]}
      />

      <SizingHandoffFooter
        primaryLabel="Für Schaltplan-Kabel vormerken"
        summary={`Übernimmt ${formatFixedComma(sizing.crossSectionMm2, 1)} mm²${sizing.fuseA !== null ? ` · ${formatFixedComma(sizing.fuseA, 0)} A Sicherung` : ''} auf ein wählbares DC-Kabel im Schaltplan — ohne DC-Kabel erscheint der Wert dort als Hinweis.`}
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
