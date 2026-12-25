/**
 * lib/seo/content/sicherungen.ts — Cluster-Seite
 * `/camper-elektrik/sicherungen/`.
 *
 * Bauformen und Abschaltvermögen kommen aus `lib/shortCircuit.ts` (dort mit
 * Quellenlage dokumentiert) — diese Seite zitiert das Modell, sie erfindet
 * keine Herstellerdaten.
 */

import {
  FUSE_MAP,
  FUSE_MAX_UNPROTECTED_LENGTH_M,
  STANDARD_FUSE_SIZES,
  VDE_AMPACITY,
  VDE_SIZES,
  designAmpacity,
} from '@/lib/electrical';
import { FUSE_BREAKING_CAPACITY_A, FUSE_TYPE_LABELS } from '@/lib/shortCircuit';

import type { SeoPageContent } from '../types';

const NORM_ROWS = VDE_SIZES.filter((size) => size <= 25).map((size) => [
  `${size.toFixed(1).replace('.', ',')} mm²`,
  `${VDE_AMPACITY[size]?.toLocaleString('de-DE') ?? '—'} A`,
  `${designAmpacity(size).toFixed(1).replace('.', ',')} A`,
  `${FUSE_MAP[size] ?? '—'} A`,
]);

const FORMAT_ROWS = (
  Object.keys(FUSE_BREAKING_CAPACITY_A) as Array<keyof typeof FUSE_BREAKING_CAPACITY_A>
).map((type) => [FUSE_TYPE_LABELS[type], `${FUSE_BREAKING_CAPACITY_A[type].toLocaleString('de-DE')} A`]);

/**
 * Kleinster Modellquerschnitt je Norm-Nennstrom: der erste Querschnitt, dessen
 * größte zulässige Sicherung den Nennstrom noch trägt.
 */
const RATING_ROWS = STANDARD_FUSE_SIZES.filter((rating) => rating <= 60).map((rating) => {
  const smallest = VDE_SIZES.find((crossSection) => (FUSE_MAP[crossSection] ?? 0) >= rating);
  return [
    `${rating.toLocaleString('de-DE')} A`,
    smallest === undefined ? '—' : `${smallest.toFixed(1).replace('.', ',')} mm²`,
  ];
});

const EXAMPLE_CURRENTS = [4, 8, 12, 18, 22, 28, 35, 45] as const;
const EXAMPLE_FUSE_ROWS = EXAMPLE_CURRENTS.map((current) => {
  const fuse = STANDARD_FUSE_SIZES.find((rating) => rating >= current);
  if (fuse === undefined) throw new Error(`Keine Normsicherung für ${current} A im Beispieldatensatz`);
  const crossSection = VDE_SIZES.find((size) => (FUSE_MAP[size] ?? 0) >= fuse);
  return [
    `${current} A`,
    `${fuse} A`,
    crossSection === undefined ? '—' : `${crossSection.toFixed(1).replace('.', ',')} mm²`,
  ];
});

export const SICHERUNGEN_CONTENT: SeoPageContent = {
  path: '/camper-elektrik/sicherungen/',
  slug: 'sicherungen',
  topicId: 'sicherungen',
  kind: 'cluster',
  title: 'Sicherung berechnen (12 V): Größe, Ort und Bauform im Camper',
  absoluteTitle: true,
  description:
    'Sicherung für 12 V berechnen: Betriebsstrom ≤ Sicherung ≤ Belastbarkeit der Leitung. Mit Tabelle je Querschnitt, Beispielen und Sitz am Batteriepol.',
  h1: 'Sicherung berechnen (12 V): so groß wie nötig, so klein wie möglich',
  lead: 'Die Sicherung für einen 12-V-Kreis berechnest du in zwei Schritten: Sie muss größer oder gleich dem Betriebsstrom des Verbrauchers sein und darf die Belastbarkeit der Leitung nicht überschreiten (I_B ≤ I_n ≤ I_z). Gewählt wird der kleinste Normwert in diesem Fenster, zum Beispiel 15 A für einen Verbraucher mit 12 A auf 2,5 mm². Sie schützt die Leitung, nicht das Gerät, und sitzt deshalb unmittelbar am Pluspol der Batterie.',
  priority: 'P0',
  changeFrequency: 'monthly',
  sitemapPriority: 0.8,
  contentRevision: '2026-11',
  sections: [
    {
      id: 'berechnungsbeispiele',
      heading: 'Sicherung berechnen – Beispiele',
      table: {
        caption:
          'Modellwerte: kleinste Normsicherung über dem Betriebsstrom und der dafür nötige Mindestquerschnitt',
        head: [
          'Betriebsstrom I_B',
          'Sicherung I_n (kleinster Normwert ≥ I_B)',
          'Leitung mindestens (Modell)',
        ],
        rows: EXAMPLE_FUSE_ROWS,
        note: 'Die Spalte „Leitung mindestens“ ist nur die Grenze aus der Strombelastbarkeit. Bei längeren Leitungen verlangt der Spannungsfall oft mehr: Der Kühlschrank mit 8 A über 4 m braucht 4 mm², die Sicherung bleibt trotzdem 10 A. Den Querschnitt liest du in der [Kabelquerschnitt-Tabelle 12 V](/camper-elektrik/kabelquerschnitt/) ab.',
      },
    },
    {
      id: 'schutzziel',
      heading: 'Was eine Sicherung schützt — und was nicht',
      body: [
        'Ein Kurzschluss in einer ungeschützten 2,5-mm²-Leitung an einer 100-Ah-LiFePO4 kann zur Heizung werden: Je nach Batterie und BMS ist der Kurzschlussstrom hoch genug, um das Kupfer schnell zu erhitzen. Die Sicherung soll genau das verhindern — sie schützt die LEITUNG, nicht das Gerät dahinter.',
        'Ein zweites Missverständnis betrifft die Richtung: Eine zu kleine Sicherung schützt nicht besser, sie löst im Normalbetrieb aus. Eine zu große schützt nicht mehr, weil sie den Leiter thermisch überlastet zulässt. Die Größe liegt deshalb in einem Fenster — der Kette I_B ≤ I_n ≤ I_z.',
      ],
      definitions: [
        {
          term: 'I_B',
          description: 'Betriebsstrom des Kreises — was der Verbraucher im Dauerbetrieb zieht.',
        },
        { term: 'I_n', description: 'Nennstrom der Sicherung.' },
        {
          term: 'I_z',
          description:
            'Belastbarkeit der Leitung mit dem Derating des Modells (Tabellenwert × 0,7). Bei 2,5 mm² sind das 16,1 A.',
        },
      ],
    },
    {
      id: 'ort',
      heading: 'Der Ort: unmittelbar am Batteriepol',
      body: [
        `Die Sicherung sitzt unmittelbar am Pluspol der Batterie, bevor die erste Leitung ungeschützt geführt wird. Der Planer prüft dafür ${FUSE_MAX_UNPROTECTED_LENGTH_M * 100} cm ab der Quelle. ISO 13297:2020 Clause 12.1 (175 mm, Small Craft; Amd 1:2022); historisch ISO 10133:2000 §8.1 (200 mm, zurückgezogen); 0,2 m ist eine planerinterne Planungsvorgabe; die Anwendbarkeit auf Camper ist nicht nachgewiesen. DIN VDE 0100-721 verlangt den Überstromschutz ebenfalls nahe der Batterie, nennt aber keine Länge.`,
        'Praktisch bedeutet das: Die Leitung vom Pol zum Verteiler oder zum Trennschalter ist selbst ein Kabel, das geschützt werden muss. Sie wird am Pol abgesichert — nicht erst im Verteiler, denn genau die Strecke dazwischen ist die ungeschützte.',
      ],
      callout: {
        tone: 'warning',
        text: 'Eine Sicherung hinter einem Schalter schützt die Leitung zwischen Pol und Schalter nicht. Wer aus Bequemlichkeit im Verteiler absichert, hat genau dort keine Absicherung, wo der Kurzschlussstrom am größten ist.',
      },
    },
    {
      id: 'groesse',
      heading: 'Die Größe: erst der Leiter, dann der Verbraucher',
      table: {
        caption:
          'Leitungsgrenzen des Modells (Tabellenwerte nach DIN VDE 0298-4, B2, 30 °C; Derating 0,7 als Modellannahme)',
        head: ['Querschnitt', 'Tabelle', 'Design (×0,7)', 'Größte Sicherung'],
        rows: NORM_ROWS,
        note: 'Bei 2,5 mm² liegt das Fenster zwischen dem Betriebsstrom und 16 A. Ein Verbraucher mit 12 A bekommt also eine 15-A-Sicherung, nicht 20 A.',
      },
      body: [
        'Die letzte Spalte ist die Obergrenze, nicht die Empfehlung. Die konkrete Größe ist der kleinste Normwert, der über dem Betriebsstrom liegt und die Leitung nicht überlastet — bei 10 A auf 6 mm² also 10 A, bei 10 A auf 1,5 mm² ebenfalls 10 A, weil die Leitung mit 11,5 A Design-Belastbarkeit keine 16-A-Sicherung trägt.',
        'Wer eine größere Sicherung braucht, braucht zuerst ein dickeres Kabel. Das ist die einzige Richtung, in der die Kette verschoben werden darf.',
      ],
      subsections: [
        {
          heading: 'Nennströme und der kleinste Querschnitt, der sie noch schützt',
          body: [
            'Die Tabelle ordnet übliche Nennströme dem jeweils kleinsten Querschnitt zu, der sie nach dem Modell noch schützt. Sie ist als Orientierung gedacht: Der Hersteller des konkreten Schutzorgans nennt zusätzlich Auslösekennlinien (flink, träge, Zeit-Strom-Kurve), die das Modell nicht abbildet.',
          ],
        },
      ],
    },
    {
      id: 'nennstroeme',
      heading: 'Nennströme und passender Mindestquerschnitt',
      table: {
        caption: 'Kleinster Modellquerschnitt je Nennstrom (Auszug)',
        head: ['Nennstrom', 'Schützt ab Querschnitt'],
        rows: RATING_ROWS,
        note: 'Anders gelesen: Eine 30-A-Sicherung auf 6 mm² schützt diese Leitung mit 26,6 A Design-Belastbarkeit nicht mehr — hier gehört 10 mm² (36,4 A) darunter.',
      },
    },
    {
      id: 'bauform',
      heading: 'Die Bauform: Abschaltvermögen entscheidet',
      body: [
        'Der Nennstrom ist die halbe Antwort. Eine Sicherung muss den Kurzschlussstrom, der an ihrem Einbauort fließen kann, sicher abschalten — sonst entsteht ein Lichtbogen, den sie nicht löscht. Das Datenblatt nennt dafür das Abschaltvermögen; die Modelltabelle gibt typische Ankerwerte je Bauform.',
      ],
      table: {
        caption: 'Typisches DC-Abschaltvermögen je Bauform (Modellwerte; Nennspannung je Datenblatt)',
        head: ['Bauform', 'Abschaltvermögen (typisch)'],
        rows: FORMAT_ROWS,
        note: 'ATO/ATOF sind typischerweise bis 40 A erhältlich, Maxi bis 80 A; darüber entscheiden MEGA, ANL, MRBF oder Class T. Die Ankerwerte gelten je nach Bauform bei 14 V, 32 V oder 58 V — MRBF zum Beispiel 10 kA bei 14 V und 5 kA bei 32 V. Das Datenblatt des konkreten Produkts schlägt die Tabelle.',
      },
      subsections: [
        {
          heading: 'Warum nicht immer Class T?',
          body: [
            'Class T schaltet typischerweise 20 000 A ab und ist damit das Dach für Lithium-Spitzenbänke. Die Modellpolitik wählt trotzdem die kleinste Bauform, deren Abschaltvermögen den Kurzschlussstrom am Einbauort trägt: Höheres Abschaltvermögen erfordert eine robustere Lichtbogenlöschung und größere Bauformen; es ist kein Qualitätsmerkmal für kleine Ströme.',
          ],
        },
      ],
    },
    {
      id: 'beispiele',
      heading: 'Zwei Rechenbeispiele',
      list: {
        ordered: true,
        items: [
          'Kühlschrank, 8 A Dauerstrom, 4 m einfache Leitungslänge: Der Spannungsfall fordert 3,1 mm² → gewählt 4 mm² (ΔU 0,28 V = 2,3 %). Die Leitung trägt 21 A, die größte zulässige Sicherung ist 20 A — gewählt wird die 10-A-Sicherung am Pol, weil sie über dem Betriebsstrom liegt.',
          'Wechselrichter, 1 000 W bei 12 V: Der Eingangsstrom liegt bei rund 98 A (Wirkungsgrad 0,85, Entladeschlussspannung 12,0 V). Über 1,5 m fordert der Spannungsfall nur 14,1 mm² — maßgeblich ist die Strombelastbarkeit: 98 A verlangen 70 mm² (Design 120,4 A). Größte zulässige Sicherung: 100 A. Für Dauerlast ist diese Sicherung knapp; mehr Reserve oder ein 24-V-Bordnetz sind zu prüfen. Dazu gehört die Prüfung des Kurzschlussstroms gegen das Abschaltvermögen dieser Sicherung.',
        ],
      },
      callout: {
        tone: 'info',
        text: 'Das zweite Beispiel ist der klassische Fall: Der Querschnitt folgt dem Spannungsfall, die Sicherung folgt der Leitung — und wenn beide zusammen nicht passen, ist die Anlage nicht ausführbar. Der Planer markiert solche Kanten statt sie zu übergehen. Wer die Kette für die eigene Anlage durchrechnen will, kann hier einen [kostenlosen Camper-Schaltplan erstellen](/planer/).',
      },
    },
    {
      id: 'fehler',
      heading: 'Typische Fehler',
      list: {
        items: [
          'Sicherung im Verteiler statt am Pol — die ungeschützte Strecke bleibt bestehen.',
          'Sicherung nach Verbraucherdatenblatt statt nach Leitung wählen.',
          'Abschaltvermögen ignorieren: Eine 100-A-Sicherung in einer Bauform mit nur 1 000 A Abschaltvermögen kann an einer großen LiFePO4-Bank überfordert sein.',
          'Nur die Masse absichern und die Plusleitung ungeschützt lassen: Abgesichert wird die Plusleitung; die Fahrzeugmasse ist der Rückleiter.',
          'Sammelschienen ohne eigene Absicherung abgreifen: Jeder Abzweig braucht den Schutz, der zu seinem Querschnitt passt.',
        ],
      },
    },
  ],
  faq: [
    {
      question: 'Wo muss die Sicherung in der 12-V-Anlage sitzen?',
      answer:
        'Unmittelbar am Pluspol der Batterie, vor der ersten ungeschützten Leitungsstrecke. Der Planer prüft 0,2 m ab der Quelle als planerinterne Planungsvorgabe (ISO 13297:2020 Clause 12.1 nennt 175 mm für Small Craft); DIN VDE 0100-721 verlangt den Überstromschutz nahe der Batterie, ohne eine Länge zu nennen. Die Sicherung schützt die Leitung — ihre Größe folgt deshalb dem Querschnitt und nicht dem Verbraucher.',
    },
    {
      question: 'Welche Sicherung gehört zu welchem Kabelquerschnitt?',
      answer:
        'Die größte zulässige Sicherung folgt der Design-Belastbarkeit des Leiters (Tabellenwert × 0,7): 1,5 mm² → 10 A, 2,5 mm² → 16 A, 4 mm² → 20 A, 6 mm² → 25 A, 10 mm² → 32 A. Die tatsächliche Größe ist der kleinste Normwert über dem Betriebsstrom — bei 8 A auf 4 mm² also 10 A.',
    },
    {
      question: 'Reicht eine Sicherung für die ganze Anlage?',
      answer:
        'Nein. Abgesichert wird jede Leitung einzeln, beginnend mit der Hauptleitung am Batteriepol, danach jeder Abzweig mit dem Schutz, der zu seinem Querschnitt passt. Eine gemeinsame Sicherung würde nur die stärkste Leitung schützen und alle dünneren Abzweige ungeschützt lassen.',
    },
  ],
  related: [
    { href: '/camper-elektrik/', label: 'Camper-Elektrik planen — Überblick' },
    { href: '/camper-elektrik/kabelquerschnitt/', label: 'Kabelquerschnitt-Tabelle 12 V' },
    { href: '/camper-elektrik/spannungsabfall/', label: 'Spannungsabfall bei 12 V' },
    { href: '/camper-elektrik/batterie/', label: 'Batterie dimensionieren' },
    { href: '/camper-elektrik/schaltplan/', label: 'Schaltplan zeichnen' },
    { href: '/planer/', label: 'kostenlosen Camper-Schaltplan erstellen' },
  ],
  sources: [
    {
      label: 'DIN VDE 0100-430',
      detail: 'Schutz bei Überstrom: Koordination von Betriebsstrom, Sicherung und Leitungsbelastbarkeit.',
      normId: 'din-vde-0100-430',
    },
    {
      label: 'DIN VDE 0298-4',
      detail: 'Strombelastbarkeit der Leitungen (Verlegeart B2, Derating 0,7 im Modell).',
      normId: 'din-vde-0298-4',
    },
    {
      label: 'DIN VDE 0100-721',
      detail: 'Elektrische Anlagen in Caravans und Motorcaravans — Überstromschutz nahe der Stromquelle.',
      normId: 'din-vde-0100-721',
    },
    {
      label: 'ISO 13297:2020 Clause 12.1',
      detail: `ISO 13297:2020 Clause 12.1 (175 mm, Small Craft; Amd 1:2022); historisch ISO 10133:2000 §8.1 (200 mm, zurückgezogen); 0,2 m ist eine planerinterne Planungsvorgabe. Der Planer prüft ${FUSE_MAX_UNPROTECTED_LENGTH_M * 100} cm; für Caravans ist die Anwendbarkeit nicht nachgewiesen.`,
      normId: 'iso-13297-2020',
    },
    {
      label: 'Abschaltvermögen in der Auslieferung',
      detail:
        'Die Ankerwerte je Bauform sind Modellwerte im 12V-Planer, abgestützt auf Herstellerdatenblätter. Das Datenblatt des konkreten Produkts geht vor.',
    },
  ],
  assumptions: [
    'Die Sicherung ist ein Modell der Bauform, nicht eines konkreten Produkts: Auslösekennlinien und Alterung bildet das Modell nicht ab.',
    'Abschaltvermögen sind typische Herstelleranker, keine Zusage eines bestimmten Bauteils.',
  ],
  limits: [
    'Die Auswahl der Bauform ersetzt keinen Blick ins Datenblatt — vor allem bei Lithium-Bänken mit hohem Kurzschlussstrom.',
    'Der Kurzschlussstrom wird im Planer geschätzt (Batterie-Innenwiderstand, Leitungswiderstand); die Schätzung ist konservativ, aber keine Messung.',
    '230-V-Schutzeinrichtungen (Leitungsschutzschalter, RCD) folgen einer eigenen Betrachtung.',
  ],
};
