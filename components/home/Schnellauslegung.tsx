'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowRight, RotateCcw, Save } from 'lucide-react';

import { StepperSlider } from '@/components/ui/StepperSlider';
import { Label } from '@/components/ui/label';
import { BATTERY_CHEMISTRIES, type BatteryChemistry, sizeBattery } from '@/lib/batterySizing';
import { sizeSolarArray } from '@/lib/solarSizing';

/**
 * components/home/Schnellauslegung.tsx — die lebende Rechnung auf der
 * Startseite.
 *
 * Zwei Regler, ein Ergebnis, sofort: Tagesbedarf und Autarkietage eingeben,
 * und die Seite nennt Batteriegröße, Modulleistung und die Energiebilanz
 * eines Tages. Das ist der interaktive Kern der Startseite — vorher stand
 * dort eine statische Vorschau.
 *
 * Die Rechnung liegt in `lib/batterySizing.ts` und `lib/solarSizing.ts`
 * (Rule D): Die Anzeige wählt nur Eingaben und stellt Ergebnisse dar. Alle
 * angezeigten Werte sind Ergebnisse dieser beiden Module, keine eigenen
 * Zahlen der Oberfläche.
 *
 * Was hier bewusst NICHT steht: ein erfundener Beispielplan. Die Vorschau
 * (`PlanPreview`) bleibt ohne elektrische Werte, weil der Planer sie aus
 * dem eigenen Plan berechnet.
 *
 * Das gemerkte Setup bleibt auf dem Gerät (localStorage) — dieselbe Haltung
 * wie der Planer-Plan: lokal, ohne Konto, ohne Server.
 */

/** Schlüssel des gemerkten Setups auf diesem Gerät. */
const STORAGE_KEY = 'elektroplaner-schnellauslegung-v1';

const CHEMISTRY_LABEL: Record<BatteryChemistry, string> = {
  LiFePO4: 'LiFePO₄ (Lithium)',
  AGM: 'AGM',
  Gel: 'Gel',
  Blei: 'Nassblei',
};

/** Grenzen der Regler — dieselben Zahlen wie im öffentlichen Rechner. */
const BEDARF_MIN = 100;
const BEDARF_MAX = 3000;
const BEDARF_STEP = 50;
const TAGE_MIN = 1;
const TAGE_MAX = 7;

type Setup = {
  dailyEnergyWh: number;
  autonomyDays: number;
  chemistry: BatteryChemistry;
  systemVoltageV: number;
};

const STANDARD_SETUP: Setup = {
  dailyEnergyWh: 500,
  autonomyDays: 1,
  chemistry: 'LiFePO4',
  systemVoltageV: 12,
};

const format = (value: number, digits = 0): string =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Liest das gemerkte Setup — defensiv, weil der Speicher von Hand veränderbar ist. */
function readStoredSetup(): Setup | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Setup>;
    const { dailyEnergyWh, autonomyDays, chemistry, systemVoltageV } = parsed;
    if (typeof dailyEnergyWh !== 'number' || !Number.isFinite(dailyEnergyWh)) return null;
    if (dailyEnergyWh < BEDARF_MIN || dailyEnergyWh > BEDARF_MAX) return null;
    if (typeof autonomyDays !== 'number' || !Number.isFinite(autonomyDays)) return null;
    if (autonomyDays < TAGE_MIN || autonomyDays > TAGE_MAX) return null;
    if (typeof systemVoltageV !== 'number' || (systemVoltageV !== 12 && systemVoltageV !== 24)) {
      return null;
    }
    if (!BATTERY_CHEMISTRIES.includes(chemistry as BatteryChemistry)) return null;
    return {
      dailyEnergyWh,
      autonomyDays,
      chemistry: chemistry as BatteryChemistry,
      systemVoltageV,
    };
  } catch {
    // Ein kaputter Speichereintrag ist kein Grund, die Seite zu blockieren.
    return null;
  }
}

/** Dauer des Aufzählens in Millisekunden. */
const ANIMATION_MS = 400;

/** Abfrage des Systems für „weniger Bewegung“. */
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** Abonniert die Änderung der Bewegungseinstellung des Systems. */
function subscribeReducedMotion(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => undefined;
  }
  const liste = window.matchMedia(REDUCED_MOTION_QUERY);
  liste.addEventListener('change', onChange);
  return () => liste.removeEventListener('change', onChange);
}

/** Will der Nutzer weniger Bewegung? Dann zählt keine Zahl weich hoch. */
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () =>
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(REDUCED_MOTION_QUERY).matches
        : false,
    () => false
  );
}

/**
 * Zählt eine Zahl weich auf den neuen Wert — außer bei reduzierter Bewegung.
 *
 * Der Zielwert steht im State nur als Startwert; läuft die Animation, wird
 * er in der Bildschleife fortgeschrieben (ein Rückruf außerhalb des
 * Renderdurchlaufs, deshalb ohne Zustandswechsel im Effekt selbst).
 */
function useAnimatedNumber(value: number): number {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(value);
  const targetRef = useRef(value);

  useEffect(() => {
    if (reduced) return;
    const from = targetRef.current;
    targetRef.current = value;
    if (from === value) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / ANIMATION_MS);
      const eased = 1 - (1 - progress) ** 3;
      setDisplay(from + (value - from) * eased);
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, reduced]);

  // Bei reduzierter Bewegung steht der Zielwert direkt in der Anzeige.
  return reduced ? value : display;
}

/** Eine Zahl, die weich auf ihren Wert zählt. */
function Zaehlwert({ value, unit, digits = 0 }: { value: number; unit: string; digits?: number }) {
  const animated = useAnimatedNumber(value);
  return (
    <span className="font-mono text-2xl font-semibold text-ink tabular-nums">
      {format(animated, digits)}
      <span className="ml-1 text-base font-normal text-ink-soft">{unit}</span>
    </span>
  );
}

export function Schnellauslegung() {
  const [setup, setSetup] = useState<Setup>(STANDARD_SETUP);
  const [message, setMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Gemerktes Setup übernehmen (nur einmal beim Laden). Die Übernahme läuft
  // über einen Microtask: Der Server kennt den Speicher nicht — ein
  // synchroner State-Wechsel im Effekt würde einen zweiten Render-Durchlauf
  // und damit ein Hydration-Gefilde auslösen (Muster wie in
  // components/analytics/Analytics.tsx).
  useEffect(() => {
    const stored = readStoredSetup();
    if (!stored) return;
    let active = true;
    window.queueMicrotask(() => {
      if (!active) return;
      setSetup(stored);
      setSaved(true);
      setMessage('Gemerktes Setup wiederhergestellt.');
    });
    return () => {
      active = false;
    };
  }, []);

  const battery = useMemo(
    () =>
      sizeBattery({
        dailyEnergyWh: setup.dailyEnergyWh,
        autonomyDays: setup.autonomyDays,
        systemVoltageV: setup.systemVoltageV,
        chemistry: setup.chemistry,
      }),
    [setup]
  );

  const solar = useMemo(
    () =>
      sizeSolarArray({
        dailyEnergyWh: setup.dailyEnergyWh,
        systemVoltageV: setup.systemVoltageV,
        panelWatts: 100,
      }),
    [setup]
  );

  const balken = useMemo(
    () => [
      { label: 'Solar-Ertrag', wert: solar.expectedYieldWh, farbe: 'bg-wire-solar' },
      { label: 'Tagesbedarf', wert: setup.dailyEnergyWh, farbe: 'bg-oxide' },
      { label: 'Batterie nutzbar', wert: battery.usableWhOfRecommendation, farbe: 'bg-wire-dc' },
    ],
    [battery.usableWhOfRecommendation, setup.dailyEnergyWh, solar.expectedYieldWh]
  );
  const balkenMax = Math.max(...balken.map((balken) => balken.wert), 1);

  const update = (partial: Partial<Setup>) => {
    setSetup((current) => ({ ...current, ...partial }));
    setMessage(null);
    // Das gemerkte Setup stimmt nicht mehr, sobald ein Wert geändert wird —
    // der Hinweis „Auf diesem Gerät gemerkt" darf nicht stehen bleiben.
    setSaved(false);
  };

  const merken = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(setup));
      setSaved(true);
      setMessage(
        `Setup gemerkt: ${format(setup.dailyEnergyWh)} Wh Tagesbedarf, ${format(setup.autonomyDays)} ${setup.autonomyDays === 1 ? 'Tag' : 'Tage'} autark, ${CHEMISTRY_LABEL[setup.chemistry]}.`
      );
    } catch {
      setMessage('Der Browser lässt das Merken nicht zu — die Werte bleiben nur in dieser Sitzung.');
    }
  };

  const zuruecksetzen = () => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ohne Speicherzugriff bleibt es beim Zurücksetzen der Werte selbst.
    }
    setSetup(STANDARD_SETUP);
    setSaved(false);
    setMessage('Setup zurückgesetzt.');
  };

  const deckung = Math.round(solar.coverageFactor * 100);

  return (
    <div className="grid gap-6 border border-rule bg-bone p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:p-6">
      <div className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="schnell-bedarf">Tagesbedarf in Wattstunden</Label>
          <StepperSlider
            id="schnell-bedarf"
            min={BEDARF_MIN}
            max={BEDARF_MAX}
            step={BEDARF_STEP}
            value={setup.dailyEnergyWh}
            onChange={(value) => update({ dailyEnergyWh: value })}
            unit=" Wh"
            ariaLabel="Tagesbedarf in Wattstunden"
            ariaDescribedBy="schnell-bedarf-hinweis"
          />
          <p id="schnell-bedarf-hinweis" className="caption-xs text-ink-soft">
            Summe aus Leistung × Nutzungsdauer aller Verbraucher an einem Tag.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="schnell-tage">Autarke Tage ohne Ladung</Label>
          <StepperSlider
            id="schnell-tage"
            min={TAGE_MIN}
            max={TAGE_MAX}
            step={1}
            value={setup.autonomyDays}
            onChange={(value) => update({ autonomyDays: value })}
            unit={setup.autonomyDays === 1 ? ' Tag' : ' Tage'}
            ariaLabel="Autarke Tage ohne Ladung"
            ariaDescribedBy="schnell-tage-hinweis"
          />
          <p id="schnell-tage-hinweis" className="caption-xs text-ink-soft">
            Wie viele Tage die Batterie ohne Sonne, Fahren oder Landstrom tragen soll.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="schnell-spannung">Systemspannung</Label>
            <select
              id="schnell-spannung"
              value={setup.systemVoltageV}
              onChange={(event) => update({ systemVoltageV: Number(event.target.value) })}
              className="h-11 w-full border border-rule bg-surface-panel px-2.5 text-base text-ink outline-none focus-visible:border-ink focus-visible:ring-2 focus-visible:ring-ink md:text-sm"
            >
              <option value={12}>12 V</option>
              <option value={24}>24 V</option>
            </select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="schnell-chemie">Chemie</Label>
            <select
              id="schnell-chemie"
              value={setup.chemistry}
              onChange={(event) => update({ chemistry: event.target.value as BatteryChemistry })}
              className="h-11 w-full border border-rule bg-surface-panel px-2.5 text-base text-ink outline-none focus-visible:border-ink focus-visible:ring-2 focus-visible:ring-ink md:text-sm"
            >
              {BATTERY_CHEMISTRIES.map((chemistry) => (
                <option key={chemistry} value={chemistry}>
                  {CHEMISTRY_LABEL[chemistry]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={merken}
            className="inline-flex h-11 items-center gap-2 rounded border border-control-border bg-surface-raised px-3 text-sm font-medium text-ink transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            Setup merken
          </button>
          <button
            type="button"
            onClick={zuruecksetzen}
            className="inline-flex h-11 items-center gap-2 rounded border border-control-border bg-surface-raised px-3 text-sm font-medium text-ink transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Zurücksetzen
          </button>
          {saved && <span className="caption-xs text-ink-soft">Auf diesem Gerät gemerkt.</span>}
        </div>

        {/* EINE Meldung, im Dokumentfluss — das Muster des Planers
            (PlannerMessageSlot): eine neue Meldung ersetzt die alte. */}
        <p
          role="status"
          aria-live="polite"
          data-testid="schnellauslegung-meldung"
          className="caption-xs min-h-4 text-ink-soft"
        >
          {message}
        </p>
      </div>

      <div className="flex flex-col gap-5 border border-rule bg-surface-raised p-5">
        <div>
          <p className="panel-title">Batterie</p>
          <Zaehlwert value={battery.recommendedNominalAh} unit="Ah" />
          <p className="mt-1 text-sm text-ink-soft">
            Empfohlene Nennkapazität · nutzbar {format(battery.usableWhOfRecommendation)} Wh bei{' '}
            {format(battery.dodFraction * 100)} % Entladetiefe
          </p>
        </div>

        <div>
          <p className="panel-title">Solar</p>
          <Zaehlwert value={solar.recommendedPeakWatts} unit="Wp" />
          <p className="mt-1 text-sm text-ink-soft">
            {solar.panelCount} {solar.panelCount === 1 ? 'Modul' : 'Module'} à {format(solar.panelWatts)} Wp ·
            rechnerischer Ertrag {format(solar.expectedYieldWh)} Wh am Tag
          </p>
        </div>

        <div>
          <p className="panel-title">Energiebilanz eines Tages</p>
          <ul className="mt-2 space-y-2">
            {balken.map((balken) => (
              <li key={balken.label}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="text-ink-soft">{balken.label}</span>
                  <span className="font-mono text-ink">{format(balken.wert)} Wh</span>
                </div>
                <div className="mt-1 h-2 w-full bg-surface-hover" aria-hidden="true">
                  <div
                    className={`h-2 ${balken.farbe} motion-safe:transition-[width] motion-safe:duration-[var(--motion-swap)]`}
                    style={{ width: `${Math.round((balken.wert / balkenMax) * 100)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p
          role="status"
          aria-live="polite"
          data-testid="schnellauslegung-ergebnis"
          className="text-sm text-ink"
        >
          {battery.recommendedNominalAh} Ah Batterie, {solar.recommendedPeakWatts} Wp Solar — der Solarertrag
          deckt {deckung} % des Tagesbedarfs.
        </p>

        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule pt-4">
          <Link
            href="/rechner/batteriekapazitaet/"
            className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
          >
            Batterie-Rechner
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            href="/rechner/solaranlage/"
            className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
          >
            Solar-Rechner
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <p className="caption-xs text-ink-soft">
          Modell: 100-W-Module, 3,0 kWh je kWp und Tag, ohne Abschlag. Der volle Rechner rechnet
          Winterauslegung, Abschläge und Modulgrößen mit.
        </p>
      </div>
    </div>
  );
}
