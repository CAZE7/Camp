'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';

import {
  LADEBOOSTER_C_RATE_WINDOWS,
  LADEBOOSTER_DEFAULTS,
  calculateLadeboosterSizing,
  classifyLadeboosterDeviceClass,
} from '@/lib/ladeboosterSizing';
import { useAppStore } from '@/lib/store';

export interface LadeboosterDeviceHandoffLinkProps {
  /** Belegter Nenn-Ladestrom des Geräts in Ampere (`stromA` aus `GERAETE`). */
  stromA: number;
  className?: string;
  children: ReactNode;
}

/**
 * Schreibt eine geprüfte Geräteklasse aus dem Ladebooster-Vergleich in
 * `useAppStore().sizingHandoff.ladebooster` und markiert die Ankunft für
 * `/planer/`. Alle elektrischen Kennwerte stammen ausschließlich aus
 * `lib/ladeboosterSizing.ts` mit `LADEBOOSTER_DEFAULTS`.
 */
export function LadeboosterDeviceHandoffLink({
  stromA,
  className,
  children,
}: LadeboosterDeviceHandoffLinkProps) {
  const handleTransfer = () => {
    const minC = LADEBOOSTER_C_RATE_WINDOWS[LADEBOOSTER_DEFAULTS.chemistry].min;
    const sizing = calculateLadeboosterSizing({
      ...LADEBOOSTER_DEFAULTS,
      batteryAh: stromA / minC,
    });
    const store = useAppStore.getState();
    store.setSizingHandoff('ladebooster', {
      sizedCurrentA: stromA,
      targetCurrentA: stromA,
      deviceClass: classifyLadeboosterDeviceClass(stromA),
      totalAlternatorLoadA: sizing.totalAlternatorLoadA,
      alternatorUtilizationPercent: sizing.alternatorUtilizationPercent,
      alternatorA: LADEBOOSTER_DEFAULTS.alternatorA,
      batteryAh: LADEBOOSTER_DEFAULTS.batteryAh,
      chemistry: LADEBOOSTER_DEFAULTS.chemistry,
      driveHours: LADEBOOSTER_DEFAULTS.driveHours,
      updatedAt: Date.now(),
    });
    store.markSizingHandoffArrival();
  };

  return (
    <Link href="/planer/" onClick={handleTransfer} className={className}>
      {children}
    </Link>
  );
}
