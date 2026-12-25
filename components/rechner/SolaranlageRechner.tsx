'use client';

import { useMemo, useState } from 'react';

import { DecimalInput } from '@/components/ui/DecimalInput';
import { Label } from '@/components/ui/label';
import { SOLAR_BOUNDS, isWithinBounds, rangeMessage } from '@/components/rechner/inputBounds';
import { parseSolarSizingQuery, useLocationSearch } from '@/components/rechner/queryParams';
import { SizingHandoffFooter } from '@/components/rechner/SizingHandoffFooter';
import { SYSTEM_VOLTAGES, allowedVoltageDropFor } from '@/lib/cableSizing';
import { VOLTAGE_DROP_PCT_PLAN_LIMIT } from '@/lib/electrical';
import { DEFAULT_YIELD_KWH_PER_KWP_DAY, type SolarSizingResult, sizeSolarArray } from '@/lib/solarSizing';
import { useAppStore } from '@/lib/store';

/**
 * components/rechner/SolaranlageRechner.tsx — Modulleistung aus Tagesbedarf,
 * Ertrag und Jahreszeit.
 *
 * Die Rechnung steht in `lib/solarSizing.ts` (Rule D). Der Winterfall ist ein
 * eigener Schalter statt einer Randnotiz: Eine Auslegung, die nur im Sommer
 * trägt, ist keine Auslegung — und beides gleichzeitig zu zeigen, macht den
 * Unterschied sichtbar. Feste Mindesthöhe im Ergebnisfeld (CLS = 0).
 */

type State =
  { kind: 'empty' } | { kind: 'invalid'; message: string } | { kind: 'result'; result: SolarSizingResult };

function parseInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/**
 * Deutsche Schreibweise mit Tausendergruppen — „1.161.620 Wp", nicht „1161620 Wp".
 * `toFixed` + Komma-Ersetzung ließ die Gruppen weg, während der Rest der Seite
 * (Knoten, Stückliste, SEO-Tabellen) über `toLocaleString('de-DE')` gruppiert.
 */
const format = (value: number, digits: number): string =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** „1 Panel à 100 Wp", aber „2 Panels à 100 Wp". */
function panelCountLabel(count: number): string {
  const n = format(count, 0);
  return count === 1 ? `${n} Panel à` : `${n} Panels à`;
}

const ERROR_ID = 'solar-fehler';

export function SolaranlageRechner() {
  const search = useLocationSearch();
  const hydrated = useMemo(() => parseSolarSizingQuery(search, SYSTEM_VOLTAGES), [search]);

  const [energyOverride, setEnergyRaw] = useState<string | undefined>(undefined);
  const [yieldOverride, setYieldRaw] = useState<string | undefined>(undefined);
  const [voltageOverride, setVoltage] = useState<string | undefined>(undefined);
  const [panelOverride, setPanelRaw] = useState<string | undefined>(undefined);
  const [derateOverride, setDerateRaw] = useState<string | undefined>(undefined);
  const [winterOverride, setWinter] = useState<boolean | undefined>(undefined);

  const energyRaw = energyOverride ?? hydrated.energyRaw ?? '';
  const yieldRaw =
    yieldOverride ?? hydrated.yieldRaw ?? String(DEFAULT_YIELD_KWH_PER_KWP_DAY).replace('.', ',');
  const voltage = voltageOverride ?? hydrated.voltage ?? '12';
  const panelRaw = panelOverride ?? hydrated.panelRaw ?? '100';
  const derateRaw = derateOverride ?? hydrated.derateRaw ?? '0';
  const winter = winterOverride ?? hydrated.winter ?? false;

  const energy = parseInput(energyRaw);
  const yieldPerKwp = parseInput(yieldRaw);
  const panelWatts = parseInput(panelRaw);
  const derate = parseInput(derateRaw) ?? 0;
  const systemVoltageV = Number(voltage);
  const planningDropLimitV = allowedVoltageDropFor(systemVoltageV);

  let state: State;
  if (energyRaw.trim() === '') {
    state = { kind: 'empty' };
  } else if (energy === null || yieldPerKwp === null || panelWatts === null) {
    state = { kind: 'invalid', message: 'Bitte für Bedarf, Ertrag und Panelgröße Zahlen eingeben.' };
  } else if (!isWithinBounds(energy, SOLAR_BOUNDS.energyWh)) {
    state = { kind: 'invalid', message: rangeMessage('Der Tagesbedarf', SOLAR_BOUNDS.energyWh, 'Wh') };
  } else if (!isWithinBounds(yieldPerKwp, SOLAR_BOUNDS.yieldKwhPerKwpDay)) {
    state = {
      kind: 'invalid',
      message: rangeMessage('Der spezifische Ertrag', SOLAR_BOUNDS.yieldKwhPerKwpDay, 'kWh/kWp/Tag'),
    };
  } else if (!isWithinBounds(panelWatts, SOLAR_BOUNDS.panelWatts)) {
    state = { kind: 'invalid', message: rangeMessage('Ein Panel', SOLAR_BOUNDS.panelWatts, 'Wp') };
  } else if (!isWithinBounds(derate, SOLAR_BOUNDS.deratePercent)) {
    state = { kind: 'invalid', message: rangeMessage('Der Abschlag', SOLAR_BOUNDS.deratePercent, '%') };
  } else {
    state = {
      kind: 'result',
      result: sizeSolarArray({
        dailyEnergyWh: energy,
        yieldKwhPerKwpDay: yieldPerKwp,
        systemVoltageV,
        panelWatts,
        winterDesign: winter,
        deratePercent: derate,
      }),
    };
  }

  const isInvalid = state.kind === 'invalid';
  const energyInvalid = isInvalid && (energy === null || !isWithinBounds(energy, SOLAR_BOUNDS.energyWh));
  const yieldInvalid =
    isInvalid && (yieldPerKwp === null || !isWithinBounds(yieldPerKwp, SOLAR_BOUNDS.yieldKwhPerKwpDay));
  const panelInvalid =
    isInvalid && (panelWatts === null || !isWithinBounds(panelWatts, SOLAR_BOUNDS.panelWatts));
  const derateInvalid = isInvalid && !isWithinBounds(derate, SOLAR_BOUNDS.deratePercent);

  return (
    <div className="grid gap-6 border border-rule bg-bone p-5 md:grid-cols-2 md:p-6">
      <div className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="solar-energie">Tagesbedarf in Wattstunden</Label>
          <DecimalInput
            id="solar-energie"
            inputMode="decimal"
            min={SOLAR_BOUNDS.energyWh.min}
            max={SOLAR_BOUNDS.energyWh.max}
            step="10"
            autoComplete="off"
            value={energyRaw}
            onChange={(event) => setEnergyRaw(event.target.value)}
            aria-invalid={energyInvalid || undefined}
            aria-describedby={energyInvalid ? `solar-energie-hinweis ${ERROR_ID}` : 'solar-energie-hinweis'}
            placeholder="z. B. 1000"
          />
          <p id="solar-energie-hinweis" className="caption-xs text-ink-soft">
            Derselbe Tagesbedarf wie in der Batterieauslegung.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="solar-ertrag">Spezifischer Ertrag in kWh je kWp und Tag</Label>
          <DecimalInput
            id="solar-ertrag"
            inputMode="decimal"
            min={SOLAR_BOUNDS.yieldKwhPerKwpDay.min}
            max={SOLAR_BOUNDS.yieldKwhPerKwpDay.max}
            step="0.1"
            autoComplete="off"
            value={yieldRaw}
            onChange={(event) => setYieldRaw(event.target.value)}
            aria-invalid={yieldInvalid || undefined}
            aria-describedby={yieldInvalid ? `solar-ertrag-hinweis ${ERROR_ID}` : 'solar-ertrag-hinweis'}
          />
          <p id="solar-ertrag-hinweis" className="caption-xs text-ink-soft">
            Standard {format(DEFAULT_YIELD_KWH_PER_KWP_DAY, 1)} (rund 1 100 kWh/kWp im Jahr). Flache Montage,
            Ost-West oder Verschattung: Wert senken.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="solar-spannung">Systemspannung</Label>
          <select
            id="solar-spannung"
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

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="solar-panel">Panel in Wp</Label>
            <DecimalInput
              id="solar-panel"
              inputMode="decimal"
              min={SOLAR_BOUNDS.panelWatts.min}
              max={SOLAR_BOUNDS.panelWatts.max}
              step="5"
              autoComplete="off"
              value={panelRaw}
              onChange={(event) => setPanelRaw(event.target.value)}
              aria-invalid={panelInvalid || undefined}
              aria-describedby={panelInvalid ? ERROR_ID : undefined}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="solar-abschlag">Abschlag in Prozent</Label>
            <DecimalInput
              id="solar-abschlag"
              inputMode="decimal"
              min={SOLAR_BOUNDS.deratePercent.min}
              max={SOLAR_BOUNDS.deratePercent.max}
              step="5"
              autoComplete="off"
              value={derateRaw}
              onChange={(event) => setDerateRaw(event.target.value)}
              aria-invalid={derateInvalid || undefined}
              aria-describedby={derateInvalid ? ERROR_ID : undefined}
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <input
            id="solar-winter"
            type="checkbox"
            checked={winter}
            onChange={(event) => setWinter(event.target.checked)}
            className="h-5 w-5 border border-control-border"
          />
          <Label htmlFor="solar-winter" className="min-h-11 cursor-pointer">
            Winterfall auslegen (35 % des Sommerertrags)
          </Label>
        </div>
      </div>

      <div
        role="status"
        aria-live="polite"
        className="flex min-h-64 flex-col justify-center border border-rule bg-surface-raised p-5"
      >
        {state.kind === 'empty' && (
          <p className="text-md text-ink-soft">
            Tagesbedarf eintragen — der Rechner nennt Modulleistung, Panelanzahl und den erwarteten Ladestrom.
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
              <p className="panel-title">Nötige Modulleistung</p>
              <p className="font-mono text-2xl font-semibold text-ink">
                {format(state.result.recommendedPeakWatts, 0)} Wp
              </p>
              <p className="mt-1 text-base text-ink-soft">
                {panelCountLabel(state.result.panelCount)} {format(state.result.panelWatts, 0)} Wp ·
                rechnerisch nötig {format(state.result.requiredPeakWatts, 0)} Wp
              </p>
            </div>

            <dl className="space-y-2 text-base">
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">Angesetzter Ertrag</dt>
                <dd className="font-mono text-ink">
                  {format(state.result.effectiveYieldKwhPerKwpDay, 2)} kWh/kWp/Tag
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">Jahreszeit</dt>
                <dd className="font-mono text-ink">
                  {state.result.seasonFactor === 1
                    ? 'Sommer (100 %)'
                    : `Winter (${format(state.result.seasonFactor * 100, 0)} %)`}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">
                  Erwarteter Ladestrom (MPP {format(state.result.effectiveMppVoltageV, 0)} V)
                </dt>
                <dd className="font-mono text-ink">{format(state.result.expectedChargeCurrentA, 1)} A</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">Systemspannung · Planungsgrenze</dt>
                <dd className="font-mono text-ink">
                  {format(state.result.systemVoltageV, 0)} V · {format(planningDropLimitV, 2)} V (
                  {VOLTAGE_DROP_PCT_PLAN_LIMIT} %)
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 border-t border-rule pt-2">
                <dt className="text-ink-soft">Deckung des Tagesbedarfs</dt>
                <dd className="font-mono text-ink">{format(state.result.coverageFactor * 100, 0)} %</dd>
              </div>
            </dl>

            <p className="caption-xs text-ink-soft">
              Keine Standortprognose: Neigung, Ausrichtung und Schattenwurf sind über den Abschlag einzugeben.
            </p>

            <SizingHandoffFooter
              summary={`Übergibt ${format(state.result.recommendedPeakWatts, 0)} Wp (${panelCountLabel(state.result.panelCount)} ${format(state.result.panelWatts, 0)} Wp) an den Schaltplan oder Dach-Planer.`}
              onTransfer={() => {
                useAppStore.getState().setSizingHandoff('solar', {
                  recommendedPeakWatts: state.result.recommendedPeakWatts,
                  panelWatts: state.result.panelWatts,
                  panelCount: state.result.panelCount,
                  expectedChargeCurrentA: state.result.expectedChargeCurrentA,
                  winterDesign: winter,
                  updatedAt: Date.now(),
                });
              }}
              secondaryAction={{
                label: 'Auf dem Dach planen',
                href: '/tools/dach/',
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
