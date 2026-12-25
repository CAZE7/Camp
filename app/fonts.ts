import localFont from 'next/font/local';

/**
 * Selbst gehostete Schriften über `next/font/local` (offline-fähig, keine
 * externen Schriftanfragen, kompatibel mit `font-src 'self' data:`).
 *
 * Nur die 4 lateinischen WOFF2-Schnitte werden vorgeladen (`preload: true`).
 * Das griechische Subset von Inter (`interGreek`) nutzt `preload: false` und
 * eine explizite `unicode-range`, sodass Browser es erst auf technischen
 * Seiten mit griechischen Formelzeichen (`Δ`, `Σ`, `Ω`, `η`, `κ`, `λ`, `ρ`, `φ`)
 * bei Bedarf nachladen.
 */
export const inter = localFont({
  src: '../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  weight: '100 900',
  style: 'normal',
  display: 'swap',
  preload: true,
  adjustFontFallback: 'Arial',
  variable: '--font-inter',
});

export const interGreek = localFont({
  src: '../node_modules/@fontsource-variable/inter/files/inter-greek-wght-normal.woff2',
  weight: '100 900',
  style: 'normal',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  variable: '--font-inter-greek',
  declarations: [
    {
      prop: 'unicode-range',
      value: 'U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF',
    },
  ],
});

export const outfit = localFont({
  src: '../node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2',
  weight: '100 900',
  style: 'normal',
  display: 'swap',
  preload: true,
  adjustFontFallback: 'Arial',
  variable: '--font-outfit',
});

export const ibmPlexMono = localFont({
  src: [
    {
      path: '../node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2',
      weight: '500',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: true,
  adjustFontFallback: false,
  variable: '--font-ibm-plex-mono',
});

/** Kombinierte CSS-Variablen-Klassen für `<html>` in `app/layout.tsx`. */
export const fontVariables = [
  inter.variable,
  interGreek.variable,
  outfit.variable,
  ibmPlexMono.variable,
].join(' ');
