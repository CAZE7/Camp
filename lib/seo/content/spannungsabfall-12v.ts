/**
 * lib/seo/content/spannungsabfall-12v.ts — Rechner-Landingpage
 * `/rechner/spannungsabfall-12v/`.
 *
 * Abgrenzung zur Themenseite `/camper-elektrik/spannungsabfall/`: Dort stehen
 * Herleitung, Grenzwerte und die Frage „welche Grenze ist die richtige?", hier
 * steht der Umgang mit dem Rechner — Eingaben, Ablesen, Beispiele aus der
 * Praxis und die typischen Eingabefehler. Zwei Seiten mit demselben Text wären
 * eine Dublette; zwei Seiten mit zwei Aufgaben sind eine Reihe.
 *
 * Alle Zahlen kommen aus `voltageDropFor` (lib/cableSizing.ts).
 */

import { maxCurrentForPlanLimit, voltageDropFor } from '@/lib/cableSizing';
import { VDE_SIZES, VOLTAGE_DROP_PCT_CRITICAL, VOLTAGE_DROP_PCT_PLAN_LIMIT } from '@/lib/electrical';
import { COPPER_CONDUCTIVITY_70C_MS_PER_MM2, COPPER_OPERATING_TEMPERATURE_C } from '@/lib/materials';

import type { SeoPageContent } from '../types';

const fmt = (value: number, digits: number): string => value.toFixed(digits).replace('.', ',');

/**
 * Drei Leitungen, wie sie in der Praxis häufig gewählt werden — nicht, wie sie
 * optimal wären. Genau darum stehen sie hier: Die Tabelle zeigt, dass die
 * „gefühlt passende" Größe bei 12 V regelmäßig über der Grenze liegt.
 */
const BEISPIELE = [
  { label: 'LED-Leuchte', currentA: 1.5, lengthM: 6, chosenMm2: 1.5 },
  { label: 'Kompressor-Kühlschrank', currentA: 8, lengthM: 4, chosenMm2: 2.5 },
  { label: 'Wechselrichter 1 000 W', currentA: 98, lengthM: 1.5, chosenMm2: 25 },
] as const;

const VERDICT_TEXT = {
  ziel: 'Zielbereich',
  planungsgrenze: 'an der Planungsgrenze',
  verstoss: 'Verstoß',
  kritisch: 'kritisch',
} as const;

/** Beispieltabelle: gewählter Querschnitt, Ergebnis, Empfehlung des Rechners. */
const BEISPIEL_ROWS = BEISPIELE.map((entry) => {
  const result = voltageDropFor(entry.currentA, entry.lengthM, entry.chosenMm2);
  const recommendation = result.recommendedCrossSectionMm2;
  return [
    entry.label,
    `${fmt(entry.currentA, 1)} A / ${fmt(entry.lengthM, 1)} m`,
    `${fmt(entry.chosenMm2, 1)} mm²`,
    `${fmt(result.dropV, 2)} V · ${fmt(result.dropPercent, 2)} %`,
    VERDICT_TEXT[result.verdict],
    recommendation === null ? 'außerhalb des Modellbereichs' : `${fmt(recommendation, 1)} mm²`,
  ];
});

/** Ab welchem Strom ein Querschnitt die 3-%-Grenze auf 5 m überschreitet. */
const GRENZSTROM_ROWS = VDE_SIZES.filter((size) => size <= 16).map((size) => [
  `${fmt(size, 1)} mm²`,
  `${fmt(maxCurrentForPlanLimit(size, 5), 1)} A`,
]);

export const SPANNUNGSABFALL_12V_CONTENT: SeoPageContent = {
  path: '/rechner/spannungsabfall-12v/',
  slug: 'spannungsabfall-12v',
  topicId: 'spannungsabfall',
  kind: 'rechner',
  title: 'Spannungsabfall-Rechner 12 V online: Leitung sofort prüfen',
  absoluteTitle: true,
  description:
    'Spannungsabfall-Rechner für 12V, 24V & 48V: Verlust in V, % und W aus Strom, Länge und Querschnitt (1,5–185 mm²) berechnen — mit 1/3/4-%-Grenze & Empfehlung.',
  h1: 'Spannungsabfall-Rechner 12 V (online, kostenlos)',
  lead: 'Strom, einfache Leitungslänge und Querschnitt eingeben, der Rechner zeigt den Spannungsabfall in Volt und Prozent und ob die Leitung im Zielbereich (1 %), an der Planungsgrenze (3 %) oder darüber liegt. Beispiel: Ein Kompressor-Kühlschrank mit 8 A an 4 m Leitung auf 2,5 mm² verliert 0,44 V (3,68 %), der Rechner empfiehlt 4 mm².',
  priority: 'P0',
  changeFrequency: 'monthly',
  sitemapPriority: 0.8,
  contentRevision: '2027-01',
  sections: [
    {
      id: 'rechner',
      heading: 'Leitung bewerten',
      body: [
        'Die Eingabe ist bewusst knapp: Betriebsstrom, einfache Länge und der Querschnitt, der verlegt ist oder verlegt werden soll. Das Ergebnis nennt den Verlust in Volt und Prozent, ordnet ihn ein und schlägt den Querschnitt vor, den die vollständige Bemessung wählen würde.',
      ],
      calculator: 'spannungsabfall',
      callout: {
        tone: 'info',
        text: 'Wie der Wert zustande kommt, mit Formel, Rechenbeispiel und Tabelle für alle Querschnitte, steht unter [Spannungsabfall bei 12 V berechnen](/camper-elektrik/spannungsabfall/).',
      },
    },
    {
      id: 'beispiele',
      heading: 'Drei typische Leitungen im Vergleich',
      body: [
        'Die Beispiele zeigen, warum der Spannungsfall bei 12 V fast immer die Leitung bestimmt und nicht die Strombelastbarkeit: Selbst eine 1,5-A-Leuchte verliert über 6 m deutlich Spannung, während der Wechselrichter mit 98 A auf 1,5 m nur mit einem sehr großen Querschnitt im Zielbereich bleibt.',
      ],
      table: {
        caption: 'Modellrechnung bei 12 V, Kupfer bei 20 °C — Empfehlung aus derselben Rechnung',
        head: ['Verbraucher', 'Strom / Länge', 'gewählt', 'ΔU', 'Einordnung', 'Empfehlung'],
        rows: BEISPIEL_ROWS,
        note: 'Die Empfehlung stammt aus der vollständigen Bemessung, die auch die Strombelastbarkeit prüft — beim Wechselrichter verlangt deshalb nicht der Spannungsfall (25 mm² genügt ihm) den größeren Querschnitt, sondern der Strom von 98 A.',
      },
    },
    {
      id: 'ablesen',
      heading: 'Ergebnis richtig lesen',
      definitions: [
        {
          term: '1 % — Zielbereich',
          description:
            'Der Verlust liegt unter 0,12 V. Diese Leitung hat Reserve für Übergangswiderstände an Klemmen und Sicherungen.',
        },
        {
          term: `${VOLTAGE_DROP_PCT_PLAN_LIMIT} % — Planungsgrenze`,
          description: `Der Verlust liegt bei höchstens 0,36 V. Das ist die Zielmarke, mit der der 12V-Planer dimensioniert — für die meisten Verbraucher ausreichend.`,
        },
        {
          term: `> ${VOLTAGE_DROP_PCT_PLAN_LIMIT} bis ${VOLTAGE_DROP_PCT_CRITICAL} % — Verstoß`,
          description: `Mehr als ${VOLTAGE_DROP_PCT_PLAN_LIMIT} % bis einschließlich ${VOLTAGE_DROP_PCT_CRITICAL} % gilt im Rechner als Verstoß. Empfindliche Verbraucher — Kompressor-Kühlschränke, Funkgeräte, Wechselrichter — können dann zu wenig Spannung erhalten.`,
        },
        {
          term: `> ${VOLTAGE_DROP_PCT_CRITICAL} % — kritisch`,
          description: 'Über der kritischen Stufe weist der Rechner den Status als kritisch aus.',
        },
      ],
      callout: {
        tone: 'info',
        text: `Der Rechner gibt den reinen Leitungswiderstand an: ΔU = (I · 2 · L) / (κ · A) mit κ ≈ ${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2).replace('.', ',')} m/(Ω·mm²) bei ${COPPER_OPERATING_TEMPERATURE_C} °C. Widerstände von Sicherungen, Schaltern und Steckverbindern kommen hinzu.`,
      },
    },
    {
      id: 'eingabe',
      heading: 'Was in welches Feld gehört',
      list: {
        items: [
          'Strom: der Nennstrom des Verbrauchers im Dauerbetrieb — nicht der Anlaufstrom. Ein Kompressor zieht beim Anlauf ein Vielfaches; das ist Sache der Sicherungsauswahl, nicht des Spannungsfalls.',
          'Länge: die einfache Strecke von der Batterie bis zum Verbraucher. Hin- und Rückweg stecken im Faktor 2 der Formel.',
          'Querschnitt: aus der Normreihe wählen — 1,5 / 2,5 / 4 / 6 / 10 / 16 / 25 mm². Zwischengrößen gibt es nicht; wer mit 5,7 mm² rechnet, bestellt am Ende doch 6 mm².',
          'Systemspannung: 12 V als Standard. Bei 24 V halbiert sich der Strom für dieselbe Leistung — und mit ihm der Spannungsfall.',
        ],
      },
    },
    {
      id: 'grenzstrom',
      heading: 'Wie viel Strom trägt ein Querschnitt auf 5 m?',
      table: {
        caption: 'Größter Strom bis zur 3-%-Planungsgrenze, aus der Umkehrung der Formel',
        head: ['Querschnitt', 'Strom auf 5 m'],
        rows: GRENZSTROM_ROWS,
        note: 'Für andere Längen gilt der umgekehrte Zusammenhang: doppelte Länge, halber Grenzstrom. Wird 2 % statt 3 % angesetzt, sinkt der Wert auf zwei Drittel.',
      },
    },
    {
      id: 'naechster-schritt',
      heading: 'Nächster Schritt',
      body: [
        'Wer den Querschnitt kennt, wählt die Sicherung nach der Leitung — nicht nach dem Verbraucher. Der 12V-Planer rechnet dieselbe Bewertung für alle Leitungen einer Anlage und prüft dabei auch, ob Betriebsstrom, Nennstrom und Belastbarkeit zusammenpassen.',
      ],
      links: [
        {
          href: '/camper-elektrik/spannungsabfall/',
          label: 'Spannungsabfall bei 12 V: Formel und Grenzwerte',
        },
        { href: '/camper-elektrik/kabelquerschnitt/', label: 'Kabelquerschnitt berechnen' },
        { href: '/camper-elektrik/sicherungen/', label: 'Sicherung passend zur Leitung wählen' },
        { href: '/planer/', label: '12V-Planer öffnen' },
      ],
    },
  ],
  faq: [
    {
      question:
        'Welchen Querschnitt wähle ich, wenn der Rechner ein Ergebnis zwischen zwei Normgrößen nennt?',
      answer:
        'Immer die nächste Normgröße nach oben. Die Empfehlung des Rechners ist bereits auf die Normreihe aufgerundet; wer genau dazwischen liegt, nimmt den nächstgrößeren Querschnitt. Reserve ist billiger als ein zweites Kabel.',
    },
    {
      question: 'Warum weicht die Empfehlung manchmal vom reinen Spannungsfall ab?',
      answer:
        'Weil die Bemessung zwei Kriterien prüft: Spannungsfall und Strombelastbarkeit der Leitung. Bei hohen Strömen — etwa einer Wechselrichter-Zuleitung mit 98 A — kann die Belastbarkeit den größeren Querschnitt verlangen, obwohl der Spannungsfall allein mit weniger auskäme.',
    },
    {
      question: 'Kann ich den Verlust durch ein zweites Kabel verkleinern?',
      answer:
        'Zwei parallel gelegte Leitungen halbieren den Widerstand, aber Parallelschaltungen sind nichts für den Laien: Beide Adern müssen gleiche Länge, gleichen Querschnitt und sichere Klemmverbindungen haben, und die Sicherung schützt weiterhin die einzelne Ader. Für die meisten Anwendungen ist der größere Querschnitt der einfachere Weg.',
    },
  ],
  related: [
    { href: '/camper-elektrik/spannungsabfall/', label: 'Spannungsabfall verstehen' },
    { href: '/camper-elektrik/kabelquerschnitt/', label: 'Kabelquerschnitt berechnen' },
    { href: '/camper-elektrik/sicherungen/', label: 'Sicherungen dimensionieren' },
    { href: '/rechner/batteriekapazitaet/', label: 'Batteriekapazität berechnen' },
    { href: '/rechner/', label: 'Alle Rechner im Überblick' },
    { href: '/planer/', label: '12V-Planer öffnen' },
  ],
  sources: [
    {
      label: 'Kupfer-Kennwerte in der Auslieferung',
      detail: `κ ≈ ${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2).replace('.', ',')} m/(Ω·mm²) bei ${COPPER_OPERATING_TEMPERATURE_C} °C, Modellwert im 12V-Planer.`,
    },
    {
      label: 'Spannungsfall-Modell',
      detail:
        'Die Grenzen 1 / 3 / 4 % und die Formel sind die Modellwerte, mit denen Rechner und Planer dieselbe Leitung bewerten.',
    },
    {
      label: 'DIN VDE 0100-520',
      detail: 'Auswahl und Errichtung elektrischer Betriebsmittel — Spannungsfall in Leitungsanlagen.',
      normId: 'din-vde-0100-520',
    },
  ],
  assumptions: [
    'Gerechnet wird mit dem Nennstrom als Dauerstrom; Anlaufströme sind nicht enthalten.',
    'Die Leitung ist eine Kupferader im Normalbetrieb; Übergangswiderstände sind nicht enthalten.',
    '1 / 3 / 4 % sind Modellgrenzen für die Planung, keine Normwerte für 12-V-Bordnetze.',
  ],
  limits: [
    'Gerechnet wird konservativ bei 70 °C Leitertemperatur (PVC-Grenzleitertemperatur); im kalten Zustand liegt der Verlust rund 17 % niedriger.',
    'Keine Aussage über Kurzschlussstrom oder Selektivität — dafür ist die Sicherungsauswahl zuständig.',
  ],
};
