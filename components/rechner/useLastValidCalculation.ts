'use client';

import { useCallback, useState } from 'react';

import type { CalculatorPanelState } from '@/components/rechner/CalculatorPrimitives';

/**
 * components/rechner/useLastValidCalculation.ts — gemeinsamer Hook aller sechs
 * Elektro-Rechner für nicht-destruktive Live-Validierung.
 *
 * Hält den letzten gültigen Rechen-Snapshot über transiente Einzel-Bearbeitungen
 * hinweg fest, damit das Ergebnis nicht verschwindet, während Nutzer ein Feld
 * leeren oder korrigieren. Wenn alle Pflichtfelder leer sind (`allEmpty`), zeigt
 * das Panel weiterhin den Leerzustand (`emptyMessage`); bei ungültigen
 * Startwerten ohne Vorgänger (`lastValid === null`) zeigt es den Fehlerzustand.
 */

export interface UseLastValidCalculationOptions<TSnapshot> {
  readonly allEmpty: boolean;
  readonly currentValid: TSnapshot | null;
  readonly invalidMessage: string;
}

export interface UseLastValidCalculationResult<TSnapshot> {
  readonly displayedSnapshot: TSnapshot | null;
  readonly isStale: boolean;
  readonly panelState: CalculatorPanelState;
  readonly preserveLastValid: () => void;
}

export function useLastValidCalculation<TSnapshot>({
  allEmpty,
  currentValid,
  invalidMessage,
}: UseLastValidCalculationOptions<TSnapshot>): UseLastValidCalculationResult<TSnapshot> {
  const [lastValid, setLastValid] = useState<TSnapshot | null>(null);

  const preserveLastValid = useCallback(() => {
    if (currentValid !== null) {
      setLastValid(currentValid);
    }
  }, [currentValid]);

  const displayedSnapshot = allEmpty ? null : (currentValid ?? lastValid);
  const isStale = !allEmpty && currentValid === null && lastValid !== null;

  const panelState: CalculatorPanelState = allEmpty
    ? { kind: 'empty' }
    : displayedSnapshot !== null
      ? { kind: 'result' }
      : { kind: 'invalid', message: invalidMessage };

  return {
    displayedSnapshot,
    isStale,
    panelState,
    preserveLastValid,
  };
}
