'use client';

import { useMemo, useState } from 'react';

import { formatFixedDe } from '@/components/nodes/formatNumber';
import {
  CalculatorField,
  CalculatorMetricList,
  CalculatorPresetStrip,
  CalculatorResultPanel,
  CalculatorShell,
  CalculatorStaleBanner,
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
} from '@/components/rechner/cableSizingQueryParams';
import { SizingHandoffFooter } from '@/components/rechner/SizingHandoffFooter';
import { useLastValidCalculation } from '@/components/rechner/useLastValidCalculation';
import { formatMaxCrossSectionLabel } from '@/lib/ampacityFormat';
import { type CableSizing, SYSTEM_VOLTAGES, sizeCable } from '@/lib/cableSizing';
import { VOLTAGE_DROP_PCT_PLAN_LIMIT } from '@/lib/electrical';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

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

interface ValidSnapshot {
  readonly sizing: CableSizing;
  readonly currentA: number;
  readonly lengthM: number;
  readonly shareQuery: string;
}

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

  const allEmpty = currentRaw.trim() === '' && lengthRaw.trim() === '';

  const currentError = allEmpty
    ? undefined
    : current === null
      ? 'Bitte Betriebsstrom (0,1–500 A) eingeben.'
      : !isWithinBounds(current, CABLE_SIZING_BOUNDS.currentA)
        ? rangeMessage('Der Betriebsstrom', CABLE_SIZING_BOUNDS.currentA, 'A')
        : undefined;

  const lengthError = allEmpty
    ? undefined
    : length === null
      ? 'Bitte einfache Leitungslänge (0,1–100 m) eingeben.'
      : !isWithinBounds(length, CABLE_SIZING_BOUNDS.lengthM)
        ? rangeMessage('Die einfache Leitungslänge', CABLE_SIZING_BOUNDS.lengthM, 'm')
        : undefined;

  const currentValid: ValidSnapshot | null = useMemo(() => {
    if (
      allEmpty ||
      currentError !== undefined ||
      lengthError !== undefined ||
      current === null ||
      length === null
    ) {
      return null;
    }
    return {
      sizing: sizeCable(current, length, systemVoltageV),
      currentA: current,
      lengthM: length,
      shareQuery: serializeCableSizingQuery({
        currentA: current,
        lengthM: length,
        systemVoltageV,
      }),
    };
  }, [allEmpty, current, currentError, length, lengthError, systemVoltageV]);

  useSyncCalculatorQuery(currentValid?.shareQuery ?? null, hasUserEdited);

  const { displayedSnapshot, isStale, panelState, preserveLastValid } = useLastValidCalculation({
    allEmpty,
    currentValid,
    invalidMessage: currentError ?? lengthError ?? 'Bitte Eingaben vervollständigen.',
  });

  const handleCurrentChange = (next: string) => {
    preserveLastValid();
    setCurrentRaw(next);
  };

  const handleLengthChange = (next: string) => {
    preserveLastValid();
    setLengthRaw(next);
  };

  const handleVoltageChange = (next: string) => {
    preserveLastValid();
    setVoltage(next);
  };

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
                preserveLastValid();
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
            onChange={handleCurrentChange}
            error={currentError}
            hint="Nennstrom des Verbrauchers oder Summe der Ströme eines Strangs."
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
            onChange={handleLengthChange}
            error={lengthError}
            hint="Weg von der Batterie bis zum Verbraucher. Hin- und Rückleitung stecken bereits im Faktor 2 der Formel."
            placeholder="z. B. 5"
          />

          <SystemVoltageSelect id="rechner-spannung" value={voltage} onChange={handleVoltageChange} />
        </>
      }
      result={
        <CalculatorResultPanel
          state={panelState}
          emptyMessage="Strom und Länge eintragen — der Rechner nennt Querschnitt, Spannungsfall und Sicherung."
          errorId={ERROR_ID}
        >
          {displayedSnapshot !== null && (
            <SizingResult
              sizing={displayedSnapshot.sizing}
              currentA={displayedSnapshot.currentA}
              lengthM={displayedSnapshot.lengthM}
              shareQuery={displayedSnapshot.shareQuery}
              isStale={isStale}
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
  isStale,
}: {
  sizing: CableSizing;
  currentA: number;
  lengthM: number;
  shareQuery: string;
  isStale: boolean;
}) {
  const transferDisabled = sizing.exceedsStandardRange || isStale;
  const outOfRangeSummary =
    'Außerhalb der Standard-Normreihe — Übergabe an den Schaltplan deaktiviert, der Link kann weiterhin geteilt werden.';

  // Wenn der Spannungsfall selbst über die Normreihe hinausgeht, ist die
  // konkrete Forderung (z. B. 191,6 mm²) die nützlichere Aussage. Die
  // Modellgrenze der Belastbarkeitstabelle gilt nur, wenn der Querschnitt
  // ansonsten innerhalb der Reihe läge (z. B. 200 A auf 0,5 m).
  if (sizing.exceedsStandardRange && !sizing.voltageDropRequiresBeyondStandard) {
    return (
      <div className="space-y-4">
        {isStale && <CalculatorStaleBanner />}
        <div className={cn('space-y-3', isStale && 'text-ink-soft')}>
          <p className="panel-title text-signal">Außerhalb der Belastbarkeitstabelle</p>
          <p className={cn('text-md', isStale ? 'text-ink-soft' : 'text-ink')}>
            Für diesen Strom liegt keine hinterlegte Belastbarkeitstabelle vor. Die größte Modellstufe (
            {formatMaxCrossSectionLabel()}) trägt im Modell {formatFixedDe(sizing.maximumModeledCurrentA, 1)}{' '}
            A.
          </p>
          <p className="text-base text-ink-soft">
            Lösungen: Leitung aufteilen, mehrere Leitungen parallel verlegen, den Strom senken oder das System
            auf eine höhere Spannungsebene umstellen. Eine Sicherungsempfehlung wird für diesen Strom nicht
            ausgewiesen.
          </p>
        </div>
        <SizingHandoffFooter
          primaryLabel="Für Schaltplan-Kabel vormerken"
          summary={outOfRangeSummary}
          shareQuery={shareQuery}
          transferDisabled={transferDisabled}
          onTransfer={() => {}}
        />
      </div>
    );
  }

  if (sizing.exceedsStandardRange) {
    return (
      <div className="space-y-4">
        {isStale && <CalculatorStaleBanner />}
        <div className={cn('space-y-3', isStale && 'text-ink-soft')}>
          <p className="panel-title text-signal">Außerhalb der Normreihe</p>
          <p className={cn('text-md', isStale ? 'text-ink-soft' : 'text-ink')}>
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
        <SizingHandoffFooter
          primaryLabel="Für Schaltplan-Kabel vormerken"
          summary={outOfRangeSummary}
          shareQuery={shareQuery}
          transferDisabled={transferDisabled}
          onTransfer={() => {}}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {isStale && <CalculatorStaleBanner />}

      <div className={cn('space-y-4', isStale && 'text-ink-soft')}>
        <div>
          <p className="panel-title">Empfohlener Querschnitt</p>
          <p
            className={cn(
              'font-mono text-2xl font-semibold tabular-nums',
              isStale ? 'text-ink-soft' : 'text-ink'
            )}
          >
            {formatFixedDe(sizing.crossSectionMm2, 1)} mm²
          </p>
        </div>

        <CalculatorMetricList
          stale={isStale}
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
      </div>

      <SizingHandoffFooter
        primaryLabel="Für Schaltplan-Kabel vormerken"
        summary={`Übernimmt ${formatFixedDe(sizing.crossSectionMm2, 1)} mm²${sizing.fuseA !== null ? ` · ${formatFixedDe(sizing.fuseA, 0)} A Sicherung` : ''} auf ein wählbares DC-Kabel im Schaltplan — ohne DC-Kabel erscheint der Wert dort als Hinweis.`}
        shareQuery={shareQuery}
        transferDisabled={transferDisabled}
        onTransfer={() => {
          if (transferDisabled) return;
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
