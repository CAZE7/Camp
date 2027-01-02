'use client';

import { lazy, Suspense } from 'react';
import type { ComponentType, LazyExoticComponent, ReactNode } from 'react';

import type { CalculatorId } from '@/lib/seo/types';
import { ToolChunkErrorBoundary } from '@/components/ToolChunkErrorBoundary';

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

/** Dünner Client-Loader, der nur den angeforderten Rechner lazy nachlädt. */
export function CalculatorClientLoader({
  calculator,
  fallback,
}: {
  calculator: CalculatorId;
  fallback: ReactNode;
}) {
  const Calculator = CALCULATORS[calculator];
  return (
    <ToolChunkErrorBoundary toolName="Rechner" variant="panel" preservedContent={fallback}>
      <Suspense fallback={fallback}>
        <Calculator />
      </Suspense>
    </ToolChunkErrorBoundary>
  );
}
