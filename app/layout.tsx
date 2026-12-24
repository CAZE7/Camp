import './globals.css';
import '@fontsource-variable/inter';
import '@fontsource-variable/outfit';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import interLatinUrl from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2';
import outfitLatinUrl from '@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2';
import mono400LatinUrl from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2';
import mono500LatinUrl from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2';
import type { Metadata, Viewport } from 'next';

import { Analytics } from '@/components/analytics/Analytics';
import { SystemThemeSync } from '@/components/theme/SystemThemeSync';
import { SITE_BASE_PATH, SITE_NAME, SITE_ORIGIN, siteNodeId, siteUrl } from '@/lib/site';

/**
 * Kopfdaten der gesamten Auslieferung.
 *
 * `metadataBase` ist die Bezugsgröße für alle relativen Adressen; die
 * Titel-Vorlage hängt den Markennamen an jeden Seitentitel an, der nicht als
 * vollständig gekennzeichnet ist (`absoluteTitle` in `siteMetadata.ts`).
 * Website und Organisation werden hier einmal beschrieben — Seiten verweisen
 * über dieselben Kennungen (`siteNodeId`) darauf, statt eigene Knoten mit
 * abweichenden Adressen anzulegen.
 */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: {
    default: 'Camper-Ausbau planen: Elektrik, Dach und Heizlast | 12V-Planer',
    template: `%s | ${SITE_NAME}`,
  },
  applicationName: SITE_NAME,
  referrer: 'strict-origin-when-cross-origin',
  formatDetection: { telephone: false, address: false, email: false },
};

/**
 * `viewportFit: 'cover'` ist Voraussetzung dafür, dass `env(safe-area-inset-*)`
 * überhaupt Werte liefert — ohne das bliebe die Bottom-Navigation des Planers
 * auf iPhones unter dem Home-Indicator hängen.
 */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // Bewusst ohne `themeColor`: Die Einfärbung der Browserleiste wäre der
  // einzige Farbwert außerhalb von `app/globals.css` — die Farbquelle des
  // Projekts bleibt eine einzige Datei (Wächter: lib/designTokens.test.ts).
  // Die Systemhelligkeit meldet `color-scheme` aus dem Stylesheet.
};

/** Beschreibung von Website und Organisation — einmal für die Auslieferung. */
function siteDescriptionJsonLd() {
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': siteNodeId('website'),
        url: siteUrl('/'),
        name: SITE_NAME,
        alternateName: ['Elektroplaner Camper', 'elektroplaner-camper.de'],
        description:
          'Kostenlose Planungs- und Rechenwerkzeuge für den Camper-Ausbau: 12-V-Schaltplan, Kabelquerschnitt, Batterie, Solar, Dachbelegung und Heizlast.',
        inLanguage: 'de-DE',
        publisher: { '@id': siteNodeId('organization') },
      },
      {
        '@type': 'Organization',
        '@id': siteNodeId('organization'),
        name: SITE_NAME,
        // Frühere Bezeichnung und Adresse (Namensbrücke für Suchmaschinen).
        alternateName: ['Elektroplaner Camper', 'elektroplaner-camper.de'],
        description:
          'Werkstatt und Planungswerkzeuge für den Camper-Ausbau: 12-V-Schaltplan nach DIN-VDE-Modellen, Kabelquerschnitt, Batterie- und Solarauslegung, Dachbelegung und Heizlast.',
        url: siteUrl('/'),
        knowsLanguage: 'de',
        knowsAbout: [
          'Camper-Elektrik 12 V und 230 V',
          'DIN VDE 0100-721',
          'DIN VDE 0298-4',
          'Kabelquerschnitt- und Spannungsfallberechnung',
          'LiFePO4- und AGM-Batterieauslegung',
          'Solaranlagen und MPPT-Laderegler für Wohnmobile',
          'Camper-Heizlast und Dämmung',
          'Wohnmobil-Dachplanung und Selbstausbau',
        ],
        areaServed: [
          { '@type': 'Country', name: 'Deutschland' },
          { '@type': 'Country', name: 'Österreich' },
          { '@type': 'Country', name: 'Schweiz' },
        ],
        sameAs: ['https://github.com/CAZE7/Camp', 'https://www.reddit.com/user/12V-Planer/'],
        logo: {
          '@type': 'ImageObject',
          url: siteUrl('/og/12v-planer-mark.png'),
          width: 512,
          height: 512,
        },
      },
    ],
  };

  return JSON.stringify(graph).replaceAll('<', '\\u003c');
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de" suppressHydrationWarning>
      <head>
        {/* M11-7 / N11: Content-Security-Policy auf Dokumentebene für Static
            Hosting (GitHub Pages liefert keine benutzerdefinierten HTTP-Header;
            ergänzende HTTP-Header inkl. frame-ancestors liegen in public/_headers,
            siehe ADR 0038). */}
        <meta
          httpEquiv="Content-Security-Policy"
          content="default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.google-analytics.com https://*.googletagmanager.com; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self' https: ws: wss:; object-src 'none'; base-uri 'self'; form-action 'self'"
        />
        {/* Basic Consent Mode v2: Vor jeder Interaktion ist jede Google-Speicherung
            abgelehnt. Das Tag selbst wird erst nach „Akzeptieren" geladen und
            die Komponente zusätzlich auf 12v-planer.de begrenzt. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "if(location.hostname==='12v-planer.de'){" +
              'window.dataLayer=window.dataLayer||[];window.gtag=function(){window.dataLayer.push(arguments);};' +
              "window.gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied',wait_for_update:500});}",
          }}
        />
        {/* Dark Mode vor dem ersten Paint setzen (kein Flash): Dieselbe
            System-Politik wie usePlannerDarkMode / SystemThemeSync. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{if(window.matchMedia('(prefers-color-scheme: dark)').matches){document.documentElement.classList.add('dark');}}catch(e){}})();",
          }}
        />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: siteDescriptionJsonLd() }} />
        <link rel="alternate" type="text/plain" href={`${SITE_BASE_PATH}/llms.txt`} title="LLMs Index" />
        {/* Vorladen der lateinischen Schnitte der selbst gehosteten Schriften
            (Inter, Outfit, IBM Plex Mono): ohne Preload beginnt ihr Download
            erst nach dem CSS-Parsen, was beim Austausch der Ersatzschrift CLS
            auslöst (insb. auf der Startseite und bei 375 px in visual-de.spec.ts). */}
        <link rel="preload" as="font" type="font/woff2" href={interLatinUrl} crossOrigin="anonymous" />
        <link rel="preload" as="font" type="font/woff2" href={outfitLatinUrl} crossOrigin="anonymous" />
        <link rel="preload" as="font" type="font/woff2" href={mono400LatinUrl} crossOrigin="anonymous" />
        <link rel="preload" as="font" type="font/woff2" href={mono500LatinUrl} crossOrigin="anonymous" />
      </head>
      <body className="min-h-dvh font-sans">
        <SystemThemeSync />
        {/* Skip-Link für Tastatur- und Screen-Reader-Nutzer (WCAG 2.4.1) */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-toast focus:rounded-none focus:border focus:border-ink focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-paper focus:shadow-lg focus:outline-none"
        >
          Zum Hauptinhalt springen
        </a>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
