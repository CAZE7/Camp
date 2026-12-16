export const VISUAL_VARIANTS = [
  {
    id: 'a',
    label: 'A',
    name: 'Restrained Industrial',
    short: 'Zurückhaltend, präzise, ruhig.',
    concept:
      'Warmes Papier, klare Typografie und eine einzige zurückhaltende Signalfarbe. Struktur entsteht durch Linien, Maßangaben und Lesefluss.',
    signature: 'Editoriale Werkstatt · feine Kanten · ruhige Hierarchie',
  },
  {
    id: 'b',
    label: 'B',
    name: 'Engineering Workshop',
    short: 'Werkzeugorientiert, technisch, nachvollziehbar.',
    concept:
      'Dunkler Arbeitschrom trifft auf eine explizite technische Arbeitsfläche. Koordinaten, Bauteilkennungen und nachvollziehbare Werkstattbereiche stehen im Vordergrund.',
    signature: 'Application-Chrome · Arbeitsblatt · technische Metadaten',
  },
  {
    id: 'c',
    label: 'C',
    name: 'Light Industrial',
    short: 'Hell, offen, modern und funktional.',
    concept:
      'Helle, großzügige Flächen mit kühlem Industrie-Akzent. Ergebnisse und Inhalte atmen; die technische Dichte bleibt dort, wo sie für die Aufgabe nötig ist.',
    signature: 'Offene Flächen · klare Werkzeuge · leichte Orientierung',
  },
] as const;

export type VisualVariantId = (typeof VISUAL_VARIANTS)[number]['id'];

export const VISUAL_SCREENS = [
  { id: 'start', label: 'Startseite', short: 'Start' },
  { id: 'ratgeber', label: 'Ratgeber', short: 'Wissen' },
  { id: 'rechner', label: 'Rechner', short: 'Rechner' },
  { id: 'planer', label: '12V-Elektroplaner', short: 'Planer' },
] as const;

export type VisualScreenId = (typeof VISUAL_SCREENS)[number]['id'];

export const HOME_TOOLS = [
  {
    number: '01',
    title: 'Schaltplan',
    copy: '12 V- und 230 V-Anlage zeichnen, verkabeln, Stückliste erzeugen.',
    href: 'planer',
    type: 'study',
  },
  {
    number: '02',
    title: 'Dach-Planer',
    copy: 'Solarpanels und Dachluken auf dem Fahrzeug platzieren, Gesamt-Watt ablesen.',
    href: '/tools/dach/',
    type: 'product',
  },
  {
    number: '03',
    title: 'Heizlast',
    copy: 'Benötigte Heizleistung aus Fahrzeug, Dämmung und Wunschtemperatur.',
    href: '/tools/heizung/',
    type: 'product',
  },
  {
    number: '04',
    title: 'Ausbau-Fahrplan',
    copy: 'Reihenfolge und Meilensteine für den Ausbau.',
    href: '/guides/ausbau-fahrplan/',
    type: 'product',
  },
] as const;

export const HOME_GUIDES = [
  { title: 'Camper-Ausbauguide', meta: 'Technik · Dämmung · 12 V · TÜV' },
  { title: 'Ausbau-Fahrplan', meta: 'Vom Entkernen zum Möbelbau' },
  { title: 'Holzausbau in sechs Schritten', meta: 'Möbelbau' },
  { title: 'Ausbau-Dokumentation', meta: 'Praxis · Rechenbeispiel' },
] as const;

export function isVisualVariant(value: string): value is VisualVariantId {
  return VISUAL_VARIANTS.some((variant) => variant.id === value);
}

export function isVisualScreen(value: string): value is VisualScreenId {
  return VISUAL_SCREENS.some((screen) => screen.id === value);
}
