import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useLastValidCalculation } from './useLastValidCalculation';

interface Snapshot {
  readonly value: number;
}

describe('useLastValidCalculation', () => {
  it('zeigt gültige Ergebnisse ohne Stale-Markierung', () => {
    const snap: Snapshot = { value: 42 };
    const { result } = renderHook(() =>
      useLastValidCalculation({
        allEmpty: false,
        currentValid: snap,
        invalidMessage: 'Ungültig',
      })
    );

    expect(result.current.displayedSnapshot).toBe(snap);
    expect(result.current.isStale).toBe(false);
    expect(result.current.panelState).toEqual({ kind: 'result' });
  });

  it('erhält den letzten gültigen Snapshot über transiente ungültige Bearbeitungen hinweg', () => {
    const snapA: Snapshot = { value: 10 };
    const snapB: Snapshot = { value: 25 };

    const { result, rerender } = renderHook(
      ({
        allEmpty,
        currentValid,
        invalidMessage,
      }: {
        allEmpty: boolean;
        currentValid: Snapshot | null;
        invalidMessage: string;
      }) => useLastValidCalculation({ allEmpty, currentValid, invalidMessage }),
      {
        initialProps: {
          allEmpty: false,
          currentValid: snapA as Snapshot | null,
          invalidMessage: 'Bitte Eingaben prüfen.',
        },
      }
    );

    // Vor einer Bearbeitung aktuellen Stand sichern
    act(() => {
      result.current.preserveLastValid();
    });

    // Transiente ungültige Eingabe
    rerender({
      allEmpty: false,
      currentValid: null,
      invalidMessage: 'Feld außerhalb des Bereichs.',
    });

    expect(result.current.displayedSnapshot).toBe(snapA);
    expect(result.current.isStale).toBe(true);
    expect(result.current.panelState).toEqual({ kind: 'result' });

    // Weitere ungültige Bearbeitung darf lastValid nicht mit null überschreiben
    act(() => {
      result.current.preserveLastValid();
    });
    rerender({
      allEmpty: false,
      currentValid: null,
      invalidMessage: 'Weiterhin ungültig.',
    });

    expect(result.current.displayedSnapshot).toBe(snapA);
    expect(result.current.isStale).toBe(true);

    // Korrektur auf neuen gültigen Wert hebt isStale auf
    rerender({
      allEmpty: false,
      currentValid: snapB,
      invalidMessage: 'Bitte Eingaben prüfen.',
    });

    expect(result.current.displayedSnapshot).toBe(snapB);
    expect(result.current.isStale).toBe(false);
    expect(result.current.panelState).toEqual({ kind: 'result' });

    // Erneute transiente Bearbeitung sichert nun snapB
    act(() => {
      result.current.preserveLastValid();
    });
    rerender({
      allEmpty: false,
      currentValid: null,
      invalidMessage: 'Leer.',
    });

    expect(result.current.displayedSnapshot).toBe(snapB);
    expect(result.current.isStale).toBe(true);
  });

  it('wechselt auf empty, sobald alle Pflichtfelder geleert sind', () => {
    const snap: Snapshot = { value: 12 };
    const { result, rerender } = renderHook(
      ({ allEmpty, currentValid }: { allEmpty: boolean; currentValid: Snapshot | null }) =>
        useLastValidCalculation({
          allEmpty,
          currentValid,
          invalidMessage: 'Bitte eingeben.',
        }),
      {
        initialProps: { allEmpty: false, currentValid: snap as Snapshot | null },
      }
    );

    act(() => {
      result.current.preserveLastValid();
    });

    rerender({ allEmpty: true, currentValid: null });

    expect(result.current.displayedSnapshot).toBeNull();
    expect(result.current.isStale).toBe(false);
    expect(result.current.panelState).toEqual({ kind: 'empty' });
  });

  it('liefert panelState invalid, wenn ohne vorherigen gültigen Wert gestartet wird', () => {
    const { result } = renderHook(() =>
      useLastValidCalculation<Snapshot>({
        allEmpty: false,
        currentValid: null,
        invalidMessage: 'Wert außerhalb der Grenzen.',
      })
    );

    expect(result.current.displayedSnapshot).toBeNull();
    expect(result.current.isStale).toBe(false);
    expect(result.current.panelState).toEqual({
      kind: 'invalid',
      message: 'Wert außerhalb der Grenzen.',
    });
  });
});
