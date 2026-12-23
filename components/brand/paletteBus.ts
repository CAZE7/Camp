/**
 * components/brand/paletteBus.ts — der eine Weg, die Palette zu öffnen.
 *
 * Die Palette hängt in der Kopfzeile, ihre Auslöser liegen an anderen
 * Stellen der Seite (die Suchfläche auf der Startseite zum Beispiel). Beide
 * müssen nicht denselben React-Baum teilen — deshalb dieser Bus.
 *
 * Er ist bewusst winzig: ein DOM-Ereignis mit einem Namen. Kein Zustand im
 * Store (der Planer-Store gehört der Anwendung), kein Context (der würde
 * die ganze Seite in einen Client-Baum ziehen).
 */

/** Name des DOM-Ereignisses, das die Palette öffnet. */
export const PALETTE_OPEN_EVENT = 'camp:palette-open';

/** Öffnet die Befehlspalette — vom Auslöser an beliebiger Stelle aufgerufen. */
export function openCommandPalette(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(PALETTE_OPEN_EVENT));
}

/**
 * Meldet Öffnungswünsche an die Palette. Rückgabe: Abmelden (für
 * `useEffect`).
 */
export function subscribeCommandPalette(onOpen: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = () => onOpen();
  window.addEventListener(PALETTE_OPEN_EVENT, handler);
  return () => window.removeEventListener(PALETTE_OPEN_EVENT, handler);
}
