'use client';

import { useMemo, useState } from 'react';

import { DecimalInput } from '@/components/ui/DecimalInput';
import { Label } from '@/components/ui/label';
import { BATTERY_BOUNDS, isWithinBounds, rangeMessage } from '@/components/rechner/inputBounds';
import { parseBatterySizingQuery, useLocationSearch } from '@/components/rechner/queryParams';
import { SizingHandoffFooter } from '@/components/rechner/SizingHandoffFooter';
import {
  BATTERY_CHEMISTRIES,
  type BatteryChemistry,
  type BatterySizingResult,
  sizeBattery,
} from '@/lib/batterySizing';
import { SYSTEM_VOLTAGES, allowedVoltageDropFor } from '@/lib/cableSizing';
import { VOLTAGE_DROP_PCT_PLAN_LIMIT } from '@/lib/electrical';
import { useAppStore } from '@/lib/store';

/**
 * components/rechner/BatteriekapazitaetRechner.tsx — Kapazität aus Tagesbedarf,
 * Autarkietagen und Chemie.
 *
 * Die Rechnung steht in `lib/batterySizing.ts` (Rule D). Zwei Eigenschaften
 * sind bewusst: Der Reservezuschlag ist ein EINGABEWERT (das Modell kennt
 * keine Alterung — es erfindet deshalb auch keine Reserve), und der
 * Ergebnisbereich hat eine feste Mindesthöhe, damit nichts springt (CLS = 0).
 */

const CHEMISTRY_LABEL: Record<BatteryChemistry, string> = {
  LiFePO4: 'LiFePO4 (Lithium)',
  AGM: 'AGM',
  Gel: 'Gel',
  Blei: 'Nassblei',
};

type State =
  { kind: 'empty' } | { kind: 'invalid'; message: string } | { kind: 'result'; result: BatterySizingResult };

function parseInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/**
 * Deutsche Schreibweise mit Tausendergruppen — „93.520 Ah", nicht „93520 Ah".
 * `toFixed` + Komma-Ersetzung ließ die Gruppen weg, während der Rest der Seite
 * über `toLocaleString('de-DE')` gruppiert.
 */
const format = (value: number, digits: number): string =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const ERROR_ID = 'batterie-fehler';

export function BatteriekapazitaetRechner() {
  const search = useLocationSearch();
  const hydrated = useMemo(
    () => parseBatterySizingQuery(search, SYSTEM_VOLTAGES, BATTERY_CHEMISTRIES),
    [search]
  );

  const [energyOverride, setEnergyRaw] = useState<string | undefined>(undefined);
  const [daysOverride, setDaysRaw] = useState<string | undefined>(undefined);
  const [voltageOverride, setVoltage] = useState<string | undefined>(undefined);
  const [chemistryOverride, setChemistry] = useState<BatteryChemistry | undefined>(undefined);
  const [reserveOverride, setReserveRaw] = useState<string | undefined>(undefined);

  const energyRaw = energyOverride ?? hydrated.energyRaw ?? '';
  const daysRaw = daysOverride ?? hydrated.daysRaw ?? '1';
  const voltage = voltageOverride ?? hydrated.voltage ?? '12';
  const chemistry = chemistryOverride ?? hydrated.chemistry ?? 'LiFePO4';
  const reserveRaw = reserveOverride ?? hydrated.reserveRaw ?? '0';

  const energy = parseInput(energyRaw);
  const days = parseInput(daysRaw);
  const reserve = parseInput(reserveRaw) ?? 0;
  const systemVoltageV = Number(voltage);
  const planningDropLimitV = allowedVoltageDropFor(systemVoltageV);

  let state: State;
  if (energyRaw.trim() === '') {
    state = { kind: 'empty' };
  } else if (energy === null || days === null) {
    state = { kind: 'invalid', message: 'Bitte für Tagesbedarf und Autarkietage Zahlen eingeben.' };
  } else if (!isWithinBounds(energy, BATTERY_BOUNDS.energyWh)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Der Tagesbedarf', BATTERY_BOUNDS.energyWh, 'Wh'),
    };
  } else if (!isWithinBounds(days, BATTERY_BOUNDS.autonomyDays)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Die Zahl autarker Tage', BATTERY_BOUNDS.autonomyDays),
    };
  } else if (!isWithinBounds(reserve, BATTERY_BOUNDS.reservePercent)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Der Reservezuschlag', BATTERY_BOUNDS.reservePercent, '%'),
    };
  } else {
    state = {
      kind: 'result',
      result: sizeBattery({
        dailyEnergyWh: energy,
        autonomyDays: days,
        systemVoltageV: Number(voltage),
        chemistry,
        reservePercent: reserve,
      }),
    };
  }

  const isInvalid = state.kind === 'invalid';
  const energyInvalid = isInvalid && (energy === null || !isWithinBounds(energy, BATTERY_BOUNDS.energyWh));
  const daysInvalid = isInvalid && (days === null || !isWithinBounds(days, BATTERY_BOUNDS.autonomyDays));
  const reserveInvalid = isInvalid && !isWithinBounds(reserve, BATTERY_BOUNDS.reservePercent);

  return (
    <div className="grid gap-6 border border-rule bg-bone p-5 md:grid-cols-2 md:p-6">
      <div className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="batterie-energie">Tagesbedarf in Wattstunden</Label>
          <DecimalInput
            id="batterie-energie"
            inputMode="decimal"
            min={BATTERY_BOUNDS.energyWh.min}
            max={BATTERY_BOUNDS.energyWh.max}
            step="10"
            autoComplete="off"
            value={energyRaw}
            onChange={(event) => setEnergyRaw(event.target.value)}
            aria-invalid={energyInvalid || undefined}
            aria-describedby={
              energyInvalid ? `batterie-energie-hinweis ${ERROR_ID}` : 'batterie-energie-hinweis'
            }
            placeholder="z. B. 1000"
          />
          <p id="batterie-energie-hinweis" className="caption-xs text-ink-soft">
            Summe aus Leistung × Nutzungsdauer aller Verbraucher an einem Tag.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="batterie-tage">Autarke Tage ohne Ladung</Label>
          <DecimalInput
            id="batterie-tage"
            inputMode="decimal"
            min={BATTERY_BOUNDS.autonomyDays.min}
            max={BATTERY_BOUNDS.autonomyDays.max}
            step="0.5"
            autoComplete="off"
            value={daysRaw}
            onChange={(event) => setDaysRaw(event.target.value)}
            aria-invalid={daysInvalid || undefined}
            aria-describedby={daysInvalid ? `batterie-tage-hinweis ${ERROR_ID}` : 'batterie-tage-hinweis'}
            placeholder="z. B. 1"
          />
          <p id="batterie-tage-hinweis" className="caption-xs text-ink-soft">
            Wochenende etwa 1 Tag, Reisefahrzeug mit Solar 2 bis 3 Tage.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="batterie-spannung">Systemspannung</Label>
            <select
              id="batterie-spannung"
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
            <Label htmlFor="batterie-chemie">Chemie</Label>
            <select
              id="batterie-chemie"
              value={chemistry}
              onChange={(event) => setChemistry(event.target.value as BatteryChemistry)}
              className="h-11 w-full border border-control-border bg-bone px-2.5 text-base text-ink outline-none focus-visible:border-ink focus-visible:ring-2 focus-visible:ring-ink md:text-sm"
            >
              {BATTERY_CHEMISTRIES.map((entry) => (
                <option key={entry} value={entry}>
                  {CHEMISTRY_LABEL[entry]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="batterie-reserve">Reserve für Alterung und Kälte in Prozent</Label>
          <DecimalInput
            id="batterie-reserve"
            inputMode="decimal"
            min={BATTERY_BOUNDS.reservePercent.min}
            max={BATTERY_BOUNDS.reservePercent.max}
            step="5"
            autoComplete="off"
            value={reserveRaw}
            onChange={(event) => setReserveRaw(event.target.value)}
            aria-invalid={reserveInvalid || undefined}
            aria-describedby={
              reserveInvalid ? `batterie-reserve-hinweis ${ERROR_ID}` : 'batterie-reserve-hinweis'
            }
          />
          <p id="batterie-reserve-hinweis" className="caption-xs text-ink-soft">
            Standard 0: Das Modell kennt keine Alterung — die Reserve ist deine Entscheidung, nicht seine.
          </p>
        </div>
      </div>

      <div
        role="status"
        aria-live="polite"
        className="flex min-h-64 flex-col justify-center border border-rule bg-surface-raised p-5"
      >
        {state.kind === 'empty' && (
          <p className="text-md text-ink-soft">
            Tagesbedarf eintragen — der Rechner nennt die nötige Nennkapazität, die nutzbare Kapazität bei
            Nennlast und den Ladestrom für ein Ladefenster von 5 Stunden.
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
              <p className="panel-title">Empfohlene Nennkapazität</p>
              <p className="font-mono text-2xl font-semibold text-ink">
                {format(state.result.recommendedNominalAh, 0)} Ah
              </p>
              <p className="mt-1 text-base text-ink-soft">
                Rechnerisch nötig: {format(state.result.requiredNominalAh, 1)} Ah · Entladetiefe{' '}
                {format(state.result.dodFraction * 100, 0)} %
              </p>
            </div>

            <dl className="space-y-2 text-base">
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">Nutzbar bei Nennlast</dt>
                <dd className="font-mono text-ink">{format(state.result.usableAhOfRecommendation, 1)} Ah</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">Peukert-Faktor</dt>
                <dd className="font-mono text-ink">
                  {format(state.result.peukertFactor, 3)} (k = {format(state.result.peukertExponent, 2)})
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">Ladestrom (5 h Ladefenster)</dt>
                <dd className="font-mono text-ink">{format(state.result.chargeCurrentA, 1)} A</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">Systemspannung · Planungsgrenze</dt>
                <dd className="font-mono text-ink">
                  {format(systemVoltageV, 0)} V · {format(planningDropLimitV, 2)} V (
                  {VOLTAGE_DROP_PCT_PLAN_LIMIT} %)
                </dd>
              </div>
            </dl>

            {!state.result.sufficient && (
              <p className="text-base text-signal">
                Der Peukert-Faktor drückt die nutzbare Kapazität unter den Tagesbedarf — nächste Baugröße
                wählen oder den Bedarf senken.
              </p>
            )}

            <p className="caption-xs text-ink-soft">
              Ergebnis ohne Alterungs- und Temperaturmodell; die Reserve ist oben einstellbar.
            </p>

            <SizingHandoffFooter
              summary={`Übergibt ${format(state.result.recommendedNominalAh, 0)} Ah (${CHEMISTRY_LABEL[chemistry]}, ${voltage} V) an den Schaltplan.`}
              onTransfer={() => {
                if (energy === null || days === null) return;
                useAppStore.getState().setSizingHandoff('battery', {
                  recommendedNominalAh: state.result.recommendedNominalAh,
                  chemistry,
                  systemVoltageV: Number(voltage),
                  chargeCurrentA: state.result.chargeCurrentA,
                  dailyEnergyWh: energy,
                  autonomyDays: days,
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
