'use client';

import { lazy, Suspense } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';

import { getCalculatorSummary } from '@/lib/calculatorSummaries';
import type { CalculatorId } from '@/lib/seo/types';

const CALCULATORS: Record<CalculatorId, LazyExoticComponent<ComponentType>> = {
  kabelquerschnitt: lazy(() =>
    import('@/components/elektrik/KabelquerschnittRechner').then((module) => ({
      default: module.KabelquerschnittRechner,
    }))
  ),
  spannungsabfall: lazy(() =>
    import('@/components/rechner/SpannungsabfallRechner').then((module) => ({
      default: module.SpannungsabfallRechner,
    }))
  ),
  batteriekapazitaet: lazy(() =>
    import('@/components/rechner/BatteriekapazitaetRechner').then((module) => ({
      default: module.BatteriekapazitaetRechner,
    }))
  ),
  solaranlage: lazy(() =>
    import('@/components/rechner/SolaranlageRechner').then((module) => ({
      default: module.SolaranlageRechner,
    }))
  ),
  wechselrichter: lazy(() =>
    import('@/components/rechner/WechselrichterRechner').then((module) => ({
      default: module.WechselrichterRechner,
    }))
  ),
  ladebooster: lazy(() =>
    import('@/components/rechner/LadeboosterRechner').then((module) => ({
      default: module.LadeboosterRechner,
    }))
  ),
};

export function CalculatorSummaryFallback({ calculator }: { calculator: CalculatorId }) {
  const summary = getCalculatorSummary(calculator);
  return (
    <div className="space-y-4 border border-rule bg-bone p-5 md:p-6" data-calculator-summary={summary.id}>
      <div className="border-b border-rule pb-3">
        <p className="kicker text-ink-soft">Standard-Referenzrechnung</p>
        <p className="mt-1 text-base font-semibold text-ink">{summary.title}</p>
        <p className="mt-1 text-sm text-ink-soft">{summary.subtitle}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <p className="kicker text-ink-soft">Standardeingaben</p>
          <dl className="mt-2 space-y-1.5 text-sm">
            {summary.defaultInputs.map((entry) => (
              <div
                key={entry.label}
                className="flex items-baseline justify-between gap-3 border-t border-rule pt-1.5"
              >
                <dt className="text-ink-soft">{entry.label}</dt>
                <dd className="font-mono font-medium text-ink">{entry.value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="border border-rule bg-surface-raised p-4">
          <p className="kicker text-ink-soft">Referenzergebnis</p>
          <dl className="mt-2 space-y-1.5 text-sm">
            {summary.referenceOutputs.map((entry) => (
              <div
                key={entry.label}
                className="flex items-baseline justify-between gap-3 border-t border-rule pt-1.5"
              >
                <dt className="text-ink-soft">{entry.label}</dt>
                <dd className="font-mono font-semibold text-ink">{entry.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <div className="border-t border-rule pt-3">
        <p className="font-mono text-sm text-ink">{summary.formula}</p>
        <p className="mt-1 text-xs text-ink-soft">{summary.formulaNote}</p>
        <p role="status" className="caption-xs mt-2 text-ink-soft">
          Interaktiver Rechner wird geladen …
        </p>
      </div>
    </div>
  );
}

/** Lädt genau den Rechner, den der Abschnitt tatsächlich rendert. */
export function CalculatorRenderer({ calculator }: { calculator: CalculatorId }) {
  const Calculator = CALCULATORS[calculator];
  return (
    <Suspense fallback={<CalculatorSummaryFallback calculator={calculator} />}>
      <Calculator />
    </Suspense>
  );
}
