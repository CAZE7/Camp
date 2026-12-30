'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibleDialog, hasValidActiveFocus, restoreFallbackFocus } from './AccessibleDialog';
import { Button } from './button';

/**
 * In-App-Rückfrage statt nativer `window.confirm()`-Dialoge
 * (Nachtest 2026-10-16: Wizard ließ sich nicht schließen, weil die
 * native Rückfrage „Plan wird geleert“ jeden Schließversuch blockierte;
 * übernommen aus PR #536, B-23).
 *
 * `requestConfirm(message, options?)` liefert ein Promise<boolean>. Der Host
 * (`ConfirmDialogHost`) muss einmal im Baum eingehängt sein. Der Dialog
 * nutzt denselben `AccessibleDialog` wie alle anderen Planer-Overlays
 * (Fokusfalle, Esc, Fokus-Rückgabe) und trägt das Design der Anwendung.
 *
 * Esc und „Abbrechen“ liefern `false`. Eine neue Rückfrage verneint eine
 * noch offene.
 */

export interface ConfirmDialogOptions {
  /**
   * Optionaler Fallback-Resolver für den Fokus nach bestätigter Aktion, falls
   * die ausgelöste Mutation den ursprünglichen Auslöser aus dem DOM entfernt.
   */
  returnFocusOnConfirm?: () => HTMLElement | null;
}

type Pending = {
  message: string;
  resolve: (ok: boolean) => void;
  returnFocusOnConfirm?: () => HTMLElement | null;
};

let current: Pending | null = null;
const listeners = new Set<(next: Pending | null) => void>();

function emit(next: Pending | null) {
  current = next;
  listeners.forEach((listener) => listener(next));
}

export function requestConfirm(message: string, options?: ConfirmDialogOptions): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    current?.resolve(false);
    emit({
      message,
      resolve,
      returnFocusOnConfirm: options?.returnFocusOnConfirm,
    });
  });
}

export function ConfirmDialogHost() {
  const [request, setRequest] = useState<Pending | null>(null);
  const confirmedOnCloseRef = useRef(false);
  const postConfirmRafRef = useRef<number | null>(null);
  const postConfirmTokenRef = useRef(0);

  useEffect(() => {
    const listener = (next: Pending | null) => {
      if (next !== null) {
        confirmedOnCloseRef.current = false;
        postConfirmTokenRef.current += 1;
        if (postConfirmRafRef.current !== null) {
          window.cancelAnimationFrame(postConfirmRafRef.current);
          postConfirmRafRef.current = null;
        }
      }
      setRequest(next);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      postConfirmTokenRef.current += 1;
      if (postConfirmRafRef.current !== null) {
        window.cancelAnimationFrame(postConfirmRafRef.current);
        postConfirmRafRef.current = null;
      }
    };
  }, []);

  const answer = useCallback((ok: boolean) => {
    const active = current;
    confirmedOnCloseRef.current = ok;
    postConfirmTokenRef.current += 1;
    if (postConfirmRafRef.current !== null) {
      window.cancelAnimationFrame(postConfirmRafRef.current);
      postConfirmRafRef.current = null;
    }
    emit(null);
    active?.resolve(ok);
    if (ok && active) {
      const returnFocusOnConfirm = active.returnFocusOnConfirm;
      const token = postConfirmTokenRef.current;
      const scheduleCheck = (remainingFrames: number) => {
        postConfirmRafRef.current = window.requestAnimationFrame(() => {
          postConfirmRafRef.current = null;
          if (postConfirmTokenRef.current !== token || current !== null) return;
          if (!hasValidActiveFocus()) {
            restoreFallbackFocus({ resolveReturnFocus: returnFocusOnConfirm });
            return;
          }
          if (remainingFrames > 0) {
            scheduleCheck(remainingFrames - 1);
          }
        });
      };
      void Promise.resolve().then(() => {
        if (postConfirmTokenRef.current !== token || current !== null) return;
        scheduleCheck(1);
      });
    }
  }, []);

  const resolveReturnFocus = useCallback((): HTMLElement | null => {
    if (!confirmedOnCloseRef.current) return null;
    return request?.returnFocusOnConfirm?.() ?? null;
  }, [request]);

  if (!request) return null;

  return (
    <AccessibleDialog
      open
      onClose={() => answer(false)}
      resolveReturnFocus={resolveReturnFocus}
      title="Bitte bestätigen"
      showClose={false}
      closeOnBackdrop={false}
    >
      <p className="px-5 py-4 text-sm text-foreground">{request.message}</p>
      <div className="flex flex-wrap justify-end gap-3 px-5 pb-5">
        <Button variant="outline" onClick={() => answer(false)} className="min-h-11 px-6">
          Abbrechen
        </Button>
        <Button onClick={() => answer(true)} className="min-h-11 px-6">
          Fortfahren
        </Button>
      </div>
    </AccessibleDialog>
  );
}
