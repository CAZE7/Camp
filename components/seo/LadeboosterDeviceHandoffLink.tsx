'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

import { buttonVariants } from '@/components/ui/button';
import {
  LADEBOOSTER_C_RATE_WINDOWS,
  LADEBOOSTER_DEFAULTS,
  calculateLadeboosterSizing,
  classifyLadeboosterDeviceClass,
} from '@/lib/ladeboosterSizing';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

export interface LadeboosterDeviceHandoffLinkProps {
  /** Belegter Nenn-Ladestrom des Geräts in Ampere (`stromA` aus `GERAETE`). */
  stromA: number;
  className?: string;
}

const LINK_CLASS = cn(
  buttonVariants({ size: 'sm' }),
  'h-auto min-h-11 max-w-full gap-1.5 py-2 text-left whitespace-normal no-underline! text-primary-foreground! hover:text-primary-foreground!'
);

/**
 * Schreibt eine geprüfte Geräteklasse aus dem Ladebooster-Vergleich in
 * `useAppStore().sizingHandoff.ladebooster` und markiert die Ankunft für
 * `/planer/`. Alle elektrischen Kennwerte stammen ausschließlich aus
 * `lib/ladeboosterSizing.ts` mit `LADEBOOSTER_DEFAULTS`.
 */
export function LadeboosterDeviceHandoffLink({ stromA, className }: LadeboosterDeviceHandoffLinkProps) {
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
    <Link href="/planer/" onClick={handleTransfer} className={cn(LINK_CLASS, className)}>
      Im Schaltplan nutzen
      <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
    </Link>
  );
}
