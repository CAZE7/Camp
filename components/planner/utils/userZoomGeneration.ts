/**
 * Zählt Nutzer-Zoomaktionen (Tasten/Zoom-Ereignisse) im Schaltplan-Canvas.
 *
 * AP-2: Automatische, verzögerte Einpass-Anforderungen (Ansichtswechsel, Einstieg)
 * merken sich die Generation beim Planen und laufen nur, wenn seither kein
 * Nutzer gezoomt hat. Sonst überschreibt ein verspäteter Einpass die Eingabe
 * des Nutzers (gemessen: 32 % statt des gewünschten Zooms). Reiner Zähler, kein Timer.
 */
let userZoomGeneration = 0;

export function bumpUserZoomGeneration(): void {
  userZoomGeneration += 1;
}

export function currentUserZoomGeneration(): number {
  return userZoomGeneration;
}

/**
 * Plant eine automatische Gesamtansicht (`planner-fit-view`) über `schedule`
 * (z. B. `setTimeout`/`requestAnimationFrame`). Die Generation wird bei der
 * PLANUNG erfasst: Hat der Nutzer bis zum Auslösen gezoomt, verfällt der Einpass,
 * weil seine Eingabe die neuere Absicht ist. Nutzerabsichten wie
 * „Gesamtübersicht“ dispatchen direkt und gehen nicht über diesen Helfer.
 */
export function scheduleAutoFit(schedule: (run: () => void) => void): void {
  const generation = currentUserZoomGeneration();
  schedule(() => {
    if (currentUserZoomGeneration() !== generation) return;
    window.dispatchEvent(new CustomEvent('planner-fit-view'));
  });
}
