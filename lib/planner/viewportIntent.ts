/**
 * Zuständigkeit für Ansichts-Anpassungen des Schaltplans (AP-2, PR #619).
 *
 * Regeln:
 * 1. Automatische Einpass-Aufträge (Auto-Wire, Vorlage, Strukturieren, Layout,
 *    Einstieg, Ansichtswechsel, Hinzufügen) laufen AUSSCHLIESSLICH über
 *    `requestAutoFit`. Niemand sonst ruft `planner-fit-view` für sie auf.
 * 2. Bewusste Nutzeraktionen („Gesamtübersicht“) laufen über `requestFullFit`
 *    und wirken sofort, ohne Prüfung.
 * 3. Pro Burst gibt es höchstens EINEN automatischen Einpass. Mehrere Aufträge
 *    werden zusammengelegt; der früheste Stand gewinnt, damit eine Nutzereingabe
 *    seit dem ersten Auftrag den ganzen Burst verwirft.
 * 4. Jede Nutzeränderung des Viewports (Zoom-Tasten, Pinch, Wheel, Ziehen)
 *    erhöht die Nutzer-Generation. Ein automatischer Einpass mit älterem Stand
 *    wird verworfen, statt den neueren Nutzerzoom zu überschreiben.
 *
 * Die Schicht liegt in `lib/` ohne React- oder UI-Import, damit Store und
 * Komponenten sie gleichermaßen nutzen dürfen.
 */

export const PLANNER_FIT_VIEW_EVENT = 'planner-fit-view';

let userViewportGeneration = 0;

/** Ein Nutzer hat den Viewport selbst verändert (Taste, Geste, Ziehen). */
export function noteUserViewportChange(): void {
  userViewportGeneration += 1;
}

/** Aktueller Stand der Nutzer-Generation. Vor einem asynchronen Auftrag lesen. */
export function currentUserViewportGeneration(): number {
  return userViewportGeneration;
}

interface PendingAutoFit {
  /** Frühester Stand aller zusammengelegten Anforderungen. */
  since: number;
  handle: ReturnType<typeof setTimeout> | number;
  viaTimer: boolean;
}

let pending: PendingAutoFit | null = null;

export interface AutoFitOptions {
  /**
   * Nutzer-Generation, die beim AUSLÖSEN des Auftrags gelten soll (z. B. beim
   * Start eines asynchronen Layouts). Fehlt sie, gilt der Stand bei der Anforderung.
   */
  since?: number;
  /** Verzögerung in ms (Timer statt Animation Frame). */
  delayMs?: number;
}

function fireAutoFit(): void {
  const current = pending;
  pending = null;
  if (!current) return;
  // Jeder Nutzerzoom seit dem frühesten Stand verwirft den Einpass.
  if (current.since !== userViewportGeneration) return;
  window.dispatchEvent(new CustomEvent(PLANNER_FIT_VIEW_EVENT));
}

/**
 * Fordert genau einen automatischen Einpass an. Weitere Anforderungen im selben
 * Burst werden zusammengelegt (kein doppelter Fit nach einem Layout).
 */
export function requestAutoFit(options: AutoFitOptions = {}): void {
  if (typeof window === 'undefined') return;
  const since = options.since ?? userViewportGeneration;
  if (pending) {
    if (since < pending.since) pending.since = since;
    return;
  }
  // Zustand ZUERST setzen: Ein synchron ausgeführter Frame würde sonst `fireAutoFit`
  // vor der Zuweisung ausführen und den Eintrag dauerhaft stehen lassen.
  const entry: PendingAutoFit = { since, handle: 0, viaTimer: options.delayMs !== undefined };
  pending = entry;
  entry.handle =
    options.delayMs !== undefined
      ? window.setTimeout(fireAutoFit, options.delayMs)
      : window.requestAnimationFrame(fireAutoFit);
}

/** Prüft, ob gerade ein automatischer Einpass ansteht. */
export function hasPendingAutoFit(): boolean {
  return pending !== null;
}

/** Hebt einen wartenden automatischen Einpass auf (z. B. beim Verlassen der Ansicht). */
export function cancelAutoFit(): void {
  if (!pending) return;
  if (typeof window !== 'undefined') {
    if (pending.viaTimer) window.clearTimeout(pending.handle as ReturnType<typeof setTimeout>);
    else window.cancelAnimationFrame(pending.handle as number);
  }
  pending = null;
}

/** Bewusste Gesamtübersicht: sofort, ohne Nutzer-Generation zu prüfen. */
export function requestFullFit(): void {
  if (typeof window === 'undefined') return;
  cancelAutoFit();
  window.dispatchEvent(new CustomEvent(PLANNER_FIT_VIEW_EVENT, { detail: { full: true } }));
}

/** Test-Hilfe: Zustand zwischen Fällen zurücksetzen. */
export function resetViewportIntentForTests(): void {
  cancelAutoFit();
  userViewportGeneration = 0;
}
