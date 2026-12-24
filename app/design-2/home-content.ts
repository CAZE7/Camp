/**
 * DS 2.0 · Inhaltsspiegel der Startseite.
 *
 * Dieselben Zeichenketten wie `app/page.tsx` (TOOLS, GUIDES, PAGE_SECTIONS),
 * damit der Prototyp gestalterisch und inhaltlich vergleichbar ist. Die Daten
 * liegen hier kopiert, weil der Produkttext in der Seitendatei steht und die
 * Studie diese Datei nicht umbauen darf.
 */

export const HOME_HERO = {
  eyebrow: 'Technische Praxis · Camper-Ausbau',
  h1: 'Camper planen — erst der Plan, dann das Blech.',
  lead: 'Dach, Elektrik, Heizung und Sicherheit an einem Ort. Werkzeuge und Guides helfen dir, den Camper-Ausbau strukturiert vorzubereiten.',
  sub: 'Rechnerwerte unterstützen die Vorbereitung; fachliche Prüfung und Abnahme bleiben separat.',
  primary: { label: 'Schaltplan starten', href: '/design-2/planer/' },
  secondary: { label: 'Erst den Fahrplan lesen', href: '/design-2/ratgeber/' },
  orderNote: 'Empfohlene Reihenfolge: Fahrplan lesen → Dach planen → Schaltplan zeichnen → Heizlast prüfen.',
  scopeNote: {
    title: '230 V nur als Planungshilfe:',
    body: 'Der Planer rechnet 230 V einteilerig: Strom, Querschnitt und Spannungsfall einer Leitung. Nicht abgebildet sind getrennte L/N/PE-Leiter, zweipolige Trennung, die Umschaltung zwischen Landstrom und Wechselrichter, der Schutz gegen Rückspeisung und der PE-Anschluss zur Karosserie. Diese Punkte weist der Prüfbericht als „nicht überprüfbar“ aus — Planung und Abnahme der 230 V-Anlage gehören in die Hände einer Elektrofachkraft.',
  },
} as const;

export const HOME_SECTIONS = [
  { no: '01', title: 'Werkzeuge', detail: 'Schaltplan, Dachlayout und Heizlast' },
  { no: '02', title: 'Rechner', detail: 'Schneller Zugriff auf Einzelrechner' },
  { no: '03', title: 'Guides', detail: 'Ausbau, Reihenfolge und Zulassung' },
] as const;

export type HomeTool = {
  readonly no: string;
  readonly title: string;
  readonly body: string;
  readonly cta: string;
  readonly href: string;
  readonly meta: string;
  readonly primary?: boolean;
  readonly badge?: string;
};

export const HOME_TOOLS: readonly HomeTool[] = [
  {
    no: '01',
    title: 'Schaltplan',
    body: '12 V- und 230 V-Anlage zeichnen, verkabeln, Stückliste erzeugen.',
    cta: 'Planer öffnen',
    href: '/design-2/planer/',
    primary: true,
    meta: '12 V · 230 V · Solar',
  },
  {
    no: '02',
    title: 'Dach-Planer',
    body: 'Solarpanels und Dachluken auf dem Fahrzeug platzieren, Gesamt-Watt ablesen.',
    cta: 'Dach planen',
    href: '/tools/dach/',
    meta: 'Layout · Watt',
  },
  {
    no: '03',
    title: 'Heizlast',
    body: 'Benötigte Heizleistung aus Fahrzeug, Dämmung und Wunschtemperatur.',
    cta: 'Heizlast prüfen',
    href: '/tools/heizung/',
    meta: 'W · Dämmung',
  },
  {
    no: '04',
    title: 'Ausbau-Fahrplan',
    body: 'Reihenfolge und Meilensteine für den Ausbau. Starte hier, wenn du keinen Plan hast.',
    cta: 'Fahrplan lesen',
    href: '/guides/ausbau-fahrplan/',
    meta: 'Reihenfolge',
    badge: 'Starte hier',
  },
] as const;

export const HOME_CALCULATORS = [
  {
    title: 'Spannungsfall 12 V',
    href: '/design-2/rechner/',
    note: 'Verlust in V und %, Empfehlung je Normreihe',
  },
  {
    title: 'Batteriekapazität',
    href: '/rechner/batteriekapazitaet/',
    note: 'Verbrauchertag auf Ah und Entladetiefe',
  },
  {
    title: 'Solaranlage',
    href: '/rechner/solaranlage/',
    note: 'Ertrag, Ladung und Füllstand im Tagesprofil',
  },
] as const;

export const HOME_GUIDES = [
  {
    no: '01',
    title: 'Camper-Ausbauguide',
    body: 'Wissen: Karosserie, Dämmung, Elektrik, Gas und TÜV — mit Normbezug und Praxiswerten.',
    meta: 'Technik',
    facts: ['Karosserie', 'Dämmung', '12 V', 'TÜV'],
    href: '/guides/camper-ausbauguide/',
  },
  {
    no: '02',
    title: 'Ausbau-Fahrplan',
    body: 'Die Reihenfolge der Gewerke: was kommt wann, und welche Fehler dich zwei Schritte zurückwerfen.',
    meta: 'Reihenfolge',
    facts: ['Vom Entkernen zum Möbelbau'],
    href: '/guides/ausbau-fahrplan/',
  },
  {
    no: '03',
    title: 'Holzausbau in sechs Schritten',
    body: 'Sechs Schritte für den Möbelbau.',
    meta: 'Möbelbau',
    facts: ['6 Schritte'],
    href: '/guides/holzausbau/',
  },
  {
    no: '04',
    title: 'Ausbau-Dokumentation',
    body: 'Der eigene Camper: Elektrik-Schritte, Tabelle, Rechenbeispiel.',
    meta: 'Praxis',
    facts: ['Rechenbeispiel'],
    href: '/camper-ausbau/',
  },
] as const;

export const HOME_CTA = {
  eyebrow: 'Werkzeug · Schaltplan',
  title: 'Vom Überblick zum eigenen Schaltplan.',
  body: 'Bauteile verbinden, Angaben strukturieren und den Plan dokumentieren. Vor dem Einbau bleibt eine fachliche Prüfung wichtig.',
  label: 'Planer öffnen',
  href: '/design-2/planer/',
} as const;
