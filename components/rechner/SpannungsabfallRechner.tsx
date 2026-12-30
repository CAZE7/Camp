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
  CalculatorStaleBanner,
  SystemVoltageSelect,
} from './CalculatorPrimitives';
import { VOLTAGE_DROP_BOUNDS, isWithinBounds, parseCalculatorInput, rangeMessage } from './inputBounds';
import {
  parseVoltageDropQuery,
  serializeVoltageDropQuery,
  useLocationSearch,
  useSyncCalculatorQuery,
} from './queryParams';
import { SizingHandoffFooter } from './SizingHandoffFooter';
import { useLastValidCalculation } from './useLastValidCalculation';
import { Label } from '@/components/ui/label';
import { SYSTEM_VOLTAGES, type VoltageDropResult, voltageDropFor } from '@/lib/cableSizing';
import { VDE_SIZES, VOLTAGE_DROP_PCT_CRITICAL, VOLTAGE_DROP_PCT_PLAN_LIMIT } from '@/lib/electrical';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

/**
 * components/rechner/SpannungsabfallRechner.tsx — bewertet eine vorhandene
 * Leitung: Strom, Länge und Querschnitt eingeben, Spannungsfall ablesen.
 *
 * Die Rechnung steht in `lib/cableSizing.ts` (`voltageDropFor`, Rule D); hier
 * liegt nur die Eingabeaufbereitung. Der Ergebnisbereich hat eine feste
 * Mindesthöhe, damit der Wechsel zwischen Hinweis und Ergebnis nichts
 * verschiebt (CLS = 0), und ungültige Eingaben werden benannt statt als Null
 * behandelt (Rule M).
 */

const VERDICT_LABEL: Record<VoltageDropResult['verdict'], string> = {
  ziel: 'im Zielbereich (≤ 1 %)',
  planungsgrenze: `innerhalb der Planungsgrenze (≤ ${VOLTAGE_DROP_PCT_PLAN_LIMIT} %)`,
  verstoss: `über der Planungsgrenze (> ${VOLTAGE_DROP_PCT_PLAN_LIMIT} %)`,
  kritisch: `kritisch (> ${VOLTAGE_DROP_PCT_CRITICAL} %)`,
};

interface ValidSnapshot {
  readonly result: VoltageDropResult;
  readonly currentA: number;
  readonly lengthM: number;
  readonly section: number;
  readonly shareQuery: string;
}

const ERROR_ID = 'spannung-fehler';

const VOLTAGE_DROP_PRESETS: readonly {
  readonly id: string;
  readonly label: string;
  readonly currentA: number;
  readonly lengthM: number;
  readonly crossSection: string;
  readonly voltage: string;
}[] = [
  {
    id: 'kuehlbox',
    label: 'Kühlbox (5 A · 4 m · 2,5 mm²)',
    currentA: 5,
    lengthM: 4,
    crossSection: '2.5',
    voltage: '12',
  },
  {
    id: 'strang',
    label: 'Verbraucherstrang (10 A · 5 m · 2,5 mm²)',
    currentA: 10,
    lengthM: 5,
    crossSection: '2.5',
    voltage: '12',
  },
  {
    id: 'ladebooster',
    label: 'Ladebooster (30 A · 3 m · 10 mm²)',
    currentA: 30,
    lengthM: 3,
    crossSection: '10',
    voltage: '12',
  },
];

export function SpannungsabfallRechner() {
  const search = useLocationSearch();
  const hydrated = useMemo(() => parseVoltageDropQuery(search, SYSTEM_VOLTAGES, VDE_SIZES), [search]);

  const [currentOverride, setCurrentRaw] = useState<string | undefined>(undefined);
  const [lengthOverride, setLengthRaw] = useState<string | undefined>(undefined);
  const [crossSectionOverride, setCrossSection] = useState<string | undefined>(undefined);
  const [voltageOverride, setVoltage] = useState<string | undefined>(undefined);

  const currentRaw = currentOverride ?? hydrated.currentRaw ?? '10';
  const lengthRaw = lengthOverride ?? hydrated.lengthRaw ?? '5';
  const crossSection = crossSectionOverride ?? hydrated.crossSection ?? '2.5';
  const voltage = voltageOverride ?? hydrated.voltage ?? '12';

  const hasUserEdited =
    currentOverride !== undefined ||
    lengthOverride !== undefined ||
    crossSectionOverride !== undefined ||
    voltageOverride !== undefined;

  const current = parseCalculatorInput(currentRaw);
  const length = parseCalculatorInput(lengthRaw);
  const section = Number(crossSection);
  const systemVoltageV = Number(voltage);

  const allEmpty = currentRaw.trim() === '' && lengthRaw.trim() === '';

  const currentError = allEmpty
    ? undefined
    : current === null
      ? 'Bitte Betriebsstrom (0,1–500 A) eingeben.'
      : !isWithinBounds(current, VOLTAGE_DROP_BOUNDS.currentA)
        ? rangeMessage('Der Betriebsstrom', VOLTAGE_DROP_BOUNDS.currentA, 'A')
        : undefined;

  const lengthError = allEmpty
    ? undefined
    : length === null
      ? 'Bitte einfache Leitungslänge (0,1–100 m) eingeben.'
      : !isWithinBounds(length, VOLTAGE_DROP_BOUNDS.lengthM)
        ? rangeMessage('Die einfache Leitungslänge', VOLTAGE_DROP_BOUNDS.lengthM, 'm')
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
      result: voltageDropFor(current, length, section, systemVoltageV),
      currentA: current,
      lengthM: length,
      section,
      shareQuery: serializeVoltageDropQuery({
        currentA: current,
        lengthM: length,
        crossSectionMm2: section,
        systemVoltageV,
      }),
    };
  }, [allEmpty, current, currentError, length, lengthError, section, systemVoltageV]);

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

  const handleCrossSectionChange = (next: string) => {
    preserveLastValid();
    setCrossSection(next);
  };

  const handleVoltageChange = (next: string) => {
    preserveLastValid();
    setVoltage(next);
  };

  const isOutOfRange =
    displayedSnapshot !== null &&
    (displayedSnapshot.result.exceedsStandardRange ||
      displayedSnapshot.result.recommendedCrossSectionMm2 === null);
  const transferDisabled = isOutOfRange || isStale;

  return (
    <CalculatorShell
      inputs={
        <>
          <CalculatorPresetStrip
            presets={VOLTAGE_DROP_PRESETS.map((preset) => ({
              id: preset.id,
              label: preset.label,
              active:
                current === preset.currentA &&
                length === preset.lengthM &&
                crossSection === preset.crossSection &&
                voltage === preset.voltage,
              onSelect: () => {
                preserveLastValid();
                setCurrentRaw(String(preset.currentA));
                setLengthRaw(String(preset.lengthM));
                setCrossSection(preset.crossSection);
                setVoltage(preset.voltage);
              },
            }))}
          />

          <CalculatorField
            id="spannung-strom"
            label="Betriebsstrom I in Ampere"
            min={VOLTAGE_DROP_BOUNDS.currentA.min}
            max={VOLTAGE_DROP_BOUNDS.currentA.max}
            step="0.1"
            value={currentRaw}
            onChange={handleCurrentChange}
            error={currentError}
            hint="Nennstrom des Verbrauchers oder Summe eines Strangs."
            placeholder="z. B. 10"
          />

          <CalculatorField
            id="spannung-laenge"
            label="Einfache Leitungslänge L in Metern"
            min={VOLTAGE_DROP_BOUNDS.lengthM.min}
            max={VOLTAGE_DROP_BOUNDS.lengthM.max}
            step="0.1"
            value={lengthRaw}
            onChange={handleLengthChange}
            error={lengthError}
            hint="Weg von der Batterie bis zum Verbraucher. Hin- und Rückleitung stecken im Faktor 2."
            placeholder="z. B. 5"
          />

          <div className="grid grid-cols-2 gap-4">
            <SystemVoltageSelect id="spannung-spannung" value={voltage} onChange={handleVoltageChange} />

            <div className="space-y-2">
              <Label htmlFor="spannung-querschnitt">Vorhandener Querschnitt in mm²</Label>
              <select
                id="spannung-querschnitt"
                value={crossSection}
                onChange={(event) => handleCrossSectionChange(event.target.value)}
                className={CALCULATOR_SELECT_CLASS}
              >
                {VDE_SIZES.map((size) => (
                  <option key={size} value={String(size)}>
                    {formatFixedDe(size, 1)} mm²
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="caption-xs text-ink-soft">Aus der Normreihe — Zwischengrößen gibt es nicht.</p>
        </>
      }
      result={
        <CalculatorResultPanel
          state={panelState}
          emptyMessage="Strom, Länge und Querschnitt eintragen — der Rechner nennt den Spannungsfall und ordnet ihn ein."
          errorId={ERROR_ID}
        >
          {displayedSnapshot !== null && (
            <div className="space-y-4">
              {isStale && <CalculatorStaleBanner />}

              <div className={cn('space-y-4', isStale && 'text-ink-soft')}>
                <div>
                  <p className="panel-title">Spannungsfall der Leitung</p>
                  <p
                    className={cn(
                      'font-mono text-2xl font-semibold tabular-nums',
                      isStale ? 'text-ink-soft' : 'text-ink'
                    )}
                  >
                    {formatFixedDe(displayedSnapshot.result.dropV, 2)} V ·{' '}
                    {formatFixedDe(displayedSnapshot.result.dropPercent, 2)} %
                  </p>
                  <p className="mt-1 text-base text-ink-soft">
                    {VERDICT_LABEL[displayedSnapshot.result.verdict]}
                  </p>
                </div>

                <CalculatorMetricList
                  stale={isStale}
                  items={[
                    [
                      'Empfehlung für diese Strecke',
                      displayedSnapshot.result.recommendedCrossSectionMm2 === null
                        ? displayedSnapshot.result.voltageDropRequiresBeyondStandard
                          ? 'außerhalb der Normreihe'
                          : 'außerhalb der Belastbarkeitstabelle'
                        : `${formatFixedDe(displayedSnapshot.result.recommendedCrossSectionMm2, 1)} mm²`,
                    ],
                    [
                      'Planungsgrenze',
                      `${formatFixedDe(displayedSnapshot.result.allowedDropV, 2)} V · ${VOLTAGE_DROP_PCT_PLAN_LIMIT} % (${formatFixedDe(displayedSnapshot.result.systemVoltageV, 0)} V)`,
                    ],
                  ]}
                />

                {(displayedSnapshot.result.exceedsPlanLimit ||
                  displayedSnapshot.result.exceedsStandardRange) && (
                  <p className="text-base text-signal">
                    {displayedSnapshot.result.recommendedCrossSectionMm2 === null
                      ? displayedSnapshot.result.exceedsPlanLimit
                        ? 'Der gewählte Querschnitt liegt über der Planungsgrenze. Auch die größte modellierte Normgröße reicht für diese Strecke nicht aus: Leitung teilen, Strecke verkürzen oder eine höhere Systemspannung prüfen.'
                        : 'Der Betriebsstrom liegt über der hinterlegten Belastbarkeitstabelle. Keine modellierte Normgröße kann für den Schaltplan übernommen werden: Leitung teilen, Strom senken oder eine höhere Systemspannung prüfen.'
                      : 'Der gewählte Querschnitt liegt über der Planungsgrenze. Nächste Normgröße wählen, Strecke verkürzen oder die Empfehlung oben übernehmen.'}
                  </p>
                )}
              </div>

              <SizingHandoffFooter
                primaryLabel="Für Schaltplan-Kabel vormerken"
                summary={
                  isOutOfRange
                    ? 'Außerhalb der Standard-Normreihe — Übergabe an den Schaltplan deaktiviert, der Link kann weiterhin geteilt werden.'
                    : `Übernimmt ${formatFixedDe(displayedSnapshot.result.recommendedCrossSectionMm2!, 1)} mm² (${formatFixedDe(displayedSnapshot.result.dropPercent, 2)} % ΔU) auf ein wählbares DC-Kabel im Schaltplan — ohne DC-Kabel erscheint der Wert dort als Hinweis.`
                }
                shareQuery={displayedSnapshot.shareQuery}
                transferDisabled={transferDisabled}
                onTransfer={() => {
                  if (transferDisabled) return;
                  useAppStore.getState().setSizingHandoff('voltageDrop', {
                    currentA: displayedSnapshot.currentA,
                    lengthM: displayedSnapshot.lengthM,
                    crossSectionMm2: displayedSnapshot.section,
                    dropV: displayedSnapshot.result.dropV,
                    dropPercent: displayedSnapshot.result.dropPercent,
                    recommendedCrossSectionMm2: displayedSnapshot.result.recommendedCrossSectionMm2,
                    verdict: displayedSnapshot.result.verdict,
                    systemVoltageV: displayedSnapshot.result.systemVoltageV,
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
