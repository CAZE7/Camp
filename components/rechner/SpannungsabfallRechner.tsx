'use client';

import { useMemo, useState } from 'react';

import { DecimalInput } from '@/components/ui/DecimalInput';
import { VOLTAGE_DROP_BOUNDS, isWithinBounds, rangeMessage } from './inputBounds';
import { parseVoltageDropQuery, useLocationSearch } from './queryParams';
import { SizingHandoffFooter } from './SizingHandoffFooter';
import { Label } from '@/components/ui/label';
import { SYSTEM_VOLTAGES, type VoltageDropResult, voltageDropFor } from '@/lib/cableSizing';
import { VDE_SIZES, VOLTAGE_DROP_PCT_CRITICAL, VOLTAGE_DROP_PCT_PLAN_LIMIT } from '@/lib/electrical';
import { useAppStore } from '@/lib/store';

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

type State =
  { kind: 'empty' } | { kind: 'invalid'; message: string } | { kind: 'result'; result: VoltageDropResult };

function parseInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/**
 * Deutsche Schreibweise mit Tausendergruppen, wie die anderen Rechner-Felder
 * und der Rest der Seite es schon immer gemacht haben.
 */
const format = (value: number, digits: number): string =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const ERROR_ID = 'spannung-fehler';

export function SpannungsabfallRechner() {
  const search = useLocationSearch();
  const hydrated = useMemo(() => parseVoltageDropQuery(search, SYSTEM_VOLTAGES, VDE_SIZES), [search]);

  const [currentOverride, setCurrentRaw] = useState<string | undefined>(undefined);
  const [lengthOverride, setLengthRaw] = useState<string | undefined>(undefined);
  const [crossSectionOverride, setCrossSection] = useState<string | undefined>(undefined);
  const [voltageOverride, setVoltage] = useState<string | undefined>(undefined);

  const currentRaw = currentOverride ?? hydrated.currentRaw ?? '';
  const lengthRaw = lengthOverride ?? hydrated.lengthRaw ?? '';
  const crossSection = crossSectionOverride ?? hydrated.crossSection ?? '2.5';
  const voltage = voltageOverride ?? hydrated.voltage ?? '12';

  const current = parseInput(currentRaw);
  const length = parseInput(lengthRaw);
  const section = Number(crossSection);
  const systemVoltageV = Number(voltage);

  let state: State;
  if (currentRaw.trim() === '' || lengthRaw.trim() === '') {
    state = { kind: 'empty' };
  } else if (current === null || length === null) {
    state = { kind: 'invalid', message: 'Bitte für Strom und Länge Zahlen eingeben.' };
  } else if (current <= 0 || length <= 0) {
    state = { kind: 'invalid', message: 'Strom und Länge müssen größer als null sein.' };
  } else if (!isWithinBounds(current, VOLTAGE_DROP_BOUNDS.currentA)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Der Betriebsstrom', VOLTAGE_DROP_BOUNDS.currentA, 'A'),
    };
  } else if (!isWithinBounds(length, VOLTAGE_DROP_BOUNDS.lengthM)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Die einfache Leitungslänge', VOLTAGE_DROP_BOUNDS.lengthM, 'm'),
    };
  } else {
    state = { kind: 'result', result: voltageDropFor(current, length, section, systemVoltageV) };
  }

  const isInvalid = state.kind === 'invalid';
  const currentInvalid =
    isInvalid && (current === null || !isWithinBounds(current, VOLTAGE_DROP_BOUNDS.currentA));
  const lengthInvalid =
    isInvalid && (length === null || !isWithinBounds(length, VOLTAGE_DROP_BOUNDS.lengthM));

  return (
    <div className="grid gap-6 border border-rule bg-bone p-5 md:grid-cols-2 md:p-6">
      <div className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="spannung-strom">Betriebsstrom I in Ampere</Label>
          <DecimalInput
            id="spannung-strom"
            inputMode="decimal"
            min={VOLTAGE_DROP_BOUNDS.currentA.min}
            max={VOLTAGE_DROP_BOUNDS.currentA.max}
            step="0.1"
            autoComplete="off"
            value={currentRaw}
            onChange={(event) => setCurrentRaw(event.target.value)}
            aria-invalid={currentInvalid || undefined}
            aria-describedby={
              currentInvalid ? `spannung-strom-hinweis ${ERROR_ID}` : 'spannung-strom-hinweis'
            }
            placeholder="z. B. 10"
          />
          <p id="spannung-strom-hinweis" className="caption-xs text-ink-soft">
            Nennstrom des Verbrauchers oder Summe eines Strangs.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="spannung-laenge">Einfache Leitungslänge L in Metern</Label>
          <DecimalInput
            id="spannung-laenge"
            inputMode="decimal"
            min={VOLTAGE_DROP_BOUNDS.lengthM.min}
            max={VOLTAGE_DROP_BOUNDS.lengthM.max}
            step="0.1"
            autoComplete="off"
            value={lengthRaw}
            onChange={(event) => setLengthRaw(event.target.value)}
            aria-invalid={lengthInvalid || undefined}
            aria-describedby={
              lengthInvalid ? `spannung-laenge-hinweis ${ERROR_ID}` : 'spannung-laenge-hinweis'
            }
            placeholder="z. B. 5"
          />
          <p id="spannung-laenge-hinweis" className="caption-xs text-ink-soft">
            Weg von der Batterie bis zum Verbraucher. Hin- und Rückleitung stecken im Faktor 2.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="spannung-spannung">Systemspannung</Label>
            <select
              id="spannung-spannung"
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
          </div>

          <div className="space-y-2">
            <Label htmlFor="spannung-querschnitt">Vorhandener Querschnitt in mm²</Label>
            <select
              id="spannung-querschnitt"
              value={crossSection}
              onChange={(event) => setCrossSection(event.target.value)}
              className="h-11 w-full border border-control-border bg-bone px-2.5 text-base text-ink outline-none focus-visible:border-ink focus-visible:ring-2 focus-visible:ring-ink md:text-sm"
            >
              {VDE_SIZES.map((size) => (
                <option key={size} value={String(size)}>
                  {format(size, 1)} mm²
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="caption-xs text-ink-soft">Aus der Normreihe — Zwischengrößen gibt es nicht.</p>
      </div>

      {/* Feste Mindesthöhe: der Wechsel zwischen Hinweis und Ergebnis verschiebt nichts darunter. */}
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-64 flex-col justify-center border border-rule bg-surface-raised p-5"
      >
        {state.kind === 'empty' && (
          <p className="text-md text-ink-soft">
            Strom, Länge und Querschnitt eintragen — der Rechner nennt den Spannungsfall und ordnet ihn ein.
          </p>
        )}

        {state.kind === 'invalid' && (
          <p id={ERROR_ID} className="text-md text-signal">
            {state.message}
          </p>
        )}

        {state.kind === 'result' && (
          <div className="space-y-4">
            <div>
              <p className="panel-title">Spannungsfall der Leitung</p>
              <p className="font-mono text-2xl font-semibold text-ink">
                {format(state.result.dropV, 2)} V · {format(state.result.dropPercent, 2)} %
              </p>
              <p className="mt-1 text-base text-ink-soft">{VERDICT_LABEL[state.result.verdict]}</p>
            </div>

            <dl className="space-y-2 text-base">
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">Empfehlung für diese Strecke</dt>
                <dd className="font-mono text-ink">
                  {state.result.recommendedCrossSectionMm2 === null
                    ? state.result.voltageDropRequiresBeyondStandard
                      ? 'außerhalb der Normreihe'
                      : 'außerhalb der Belastbarkeitstabelle'
                    : `${format(state.result.recommendedCrossSectionMm2, 1)} mm²`}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">Planungsgrenze</dt>
                <dd className="font-mono text-ink">
                  {format(state.result.allowedDropV, 2)} V · {VOLTAGE_DROP_PCT_PLAN_LIMIT} % (
                  {format(state.result.systemVoltageV, 0)} V)
                </dd>
              </div>
            </dl>

            {state.result.exceedsPlanLimit && (
              <p className="text-base text-signal">
                {state.result.recommendedCrossSectionMm2 === null
                  ? 'Der gewählte Querschnitt liegt über der Planungsgrenze. Auch die größte modellierte Normgröße reicht für diese Strecke nicht aus: Leitung teilen, Strecke verkürzen oder eine höhere Systemspannung prüfen.'
                  : 'Der gewählte Querschnitt liegt über der Planungsgrenze. Nächste Normgröße wählen, Strecke verkürzen oder die Empfehlung oben übernehmen.'}
              </p>
            )}

            <SizingHandoffFooter
              summary={`Merkt ${format(section, 1)} mm² (${format(state.result.dropPercent, 2)} % ΔU) als Leitungsreferenz für den Schaltplan vor.`}
              onTransfer={() => {
                if (current === null || length === null) return;
                useAppStore.getState().setSizingHandoff('voltageDrop', {
                  currentA: current,
                  lengthM: length,
                  crossSectionMm2: section,
                  dropV: state.result.dropV,
                  dropPercent: state.result.dropPercent,
                  recommendedCrossSectionMm2: state.result.recommendedCrossSectionMm2,
                  verdict: state.result.verdict,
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
