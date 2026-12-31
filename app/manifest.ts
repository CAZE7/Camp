import type { MetadataRoute } from 'next';

import { SITE_BASE_PATH, SITE_NAME } from '@/lib/site';

/**
 * Web-App-Manifest für Browser, Mobilgeräte und Suchmaschinen.
 *
 * `force-static` erzwingt die Vorabberechnung beim statischen Export
 * (`out/manifest.webmanifest`). Bewusst ohne `theme_color` / `background_color`:
 * `app/globals.css` bleibt die einzige Farbquelle des Projekts
 * (Wächter: `lib/designTokens.test.ts`). Bewusst `display: 'browser'`
 * (kein PWA-Service-Worker).
 */
export const dynamic = 'force-static';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE_NAME} — Camper-Elektrik & Ausbau`,
    short_name: SITE_NAME,
    description:
      'Kostenloser Schaltplan-Editor und Rechner für Camper-Elektrik (12 V, 24 V, 48 V, 230 V), Dachbelegung und Heizlast.',
    start_url: `${SITE_BASE_PATH}/`,
    display: 'browser',
    lang: 'de',
    icons: [
      {
        src: `${SITE_BASE_PATH}/icon.svg`,
        sizes: 'any',
        type: 'image/svg+xml',
      },
      {
        src: `${SITE_BASE_PATH}/icon-192.png`,
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: `${SITE_BASE_PATH}/icon-512.png`,
        sizes: '512x512',
        type: 'image/png',
      },
    ],
  };
}
