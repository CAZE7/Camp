/**
 * lib/seo/staticRevisions.ts — redaktionelle Stände der kanonischen statischen
 * Routen als leichtgewichtiges Datenmodul.
 *
 * Warum ausgelagert aus `inventory.ts`: Client-Routen wie `/tools/dach/` und
 * `/tools/heizung/` dürfen `inventory.ts` nicht importieren, weil das alle
 * Inhaltsseiten aus `lib/seo/content/` ins Client-Bundle ziehen und das
 * Erstaufbau-Budget (`initial-js-budget`) belasten würde. Beide Seiten — das
 * Inventar und die sichtbare `<time>`-Ausgabe — lesen stattdessen dieselbe
 * Konstante.
 */
export const STATIC_CONTENT_REVISIONS = {
  '/': '2026-11',
  '/elektrik-planung/': '2026-12',
  '/planer/': '2026-12',
  '/tools/dach/': '2026-12',
  '/tools/heizung/': '2026-12',
  '/guides/ausbau-fahrplan/': '2026-12',
  '/guides/camper-ausbauguide/': '2026-12',
  '/guides/holzausbau/': '2026-10',
  '/guides/': '2026-10',
  '/impressum/': '2026-11',
  '/datenschutz/': '2026-12',
} as const satisfies Record<string, string>;

export type StaticCanonicalPath = keyof typeof STATIC_CONTENT_REVISIONS;
