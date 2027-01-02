/**
 * lib/seo/content/kabelquerschnitt.ts — Cluster-Seite
 * `/camper-elektrik/kabelquerschnitt/`.
 *
 * Die Tabellen dieser Seite werden aus dem Modell GERECHNET (sizeCable,
 * voltageDropFor) statt abgeschrieben. Jede Zahl folgt der Formel
 * A = (2 · L · I) / (κ · ΔU) mit κ ≈ 47,76 m/(Ω·mm²) (70 °C), ΔU = 0,36 V (3 % bei 12 V)
 * und Derating 0,7 nach DIN VDE 0298-4 (Verlegeart B2).
 *
 * Information Gain: Die Zahlen stammen aus dem eigenen 12V-Planer,
 * nicht aus generischen KI-Tabellen. Praxis-Entscheidungen und Normverweise
 * sind als solche gekennzeichnet.
 */

import {
  formatCrossSectionList,
  formatCrossSectionNumber,
  formatCrossSectionRange,
  formatDerateFactorLabel,
  formatMaxCrossSectionLabel,
  formatMaxDesignCurrentLabel,
  formatMinCrossSectionLabel,
} from '@/lib/ampacityFormat';
import { maxCurrentForPlanLimit, sizeCable } from '@/lib/cableSizing';
import {
  FUSE_MAP,
  VDE_AMPACITY,
  VDE_SIZES,
  VOLTAGE_DROP_PCT_PLAN_LIMIT,
  designAmpacity,
} from '@/lib/electrical';
import { COPPER_CONDUCTIVITY_70C_MS_PER_MM2, COPPER_OPERATING_TEMPERATURE_C } from '@/lib/materials';

import type { SeoPageContent } from '../types';

/** Beispielhafte Ströme und ihre Bemessung über 5 m Leitung. */
const EXAMPLE_CURRENTS = [5, 10, 15, 20, 30] as const;

const EXAMPLE_ROWS = EXAMPLE_CURRENTS.map((current) => {
  const sizing = sizeCable(current, 5);
  return [
    `${current} A`,
    `${sizing.requiredCrossSectionMm2.toFixed(1).replace('.', ',')} mm²`,
    `${sizing.crossSectionMm2.toFixed(1).replace('.', ',')} mm²`,
    `${sizing.voltageDropPercent.toFixed(1).replace('.', ',')} %`,
    sizing.maxFuseA === null ? '—' : `${sizing.fuseA ?? '—'} A`,
  ];
});

const NORM_ROWS = VDE_SIZES.map((size) => [
  `${size.toFixed(1).replace('.', ',')} mm²`,
  `${VDE_AMPACITY[size]?.toLocaleString('de-DE') ?? '—'} A`,
  `${designAmpacity(size).toFixed(1).replace('.', ',')} A`,
  `${FUSE_MAP[size] ?? '—'} A`,
]);

const AMPERE_CURRENTS = [10, 15, 20, 25, 32, 40, 50, 63, 80, 100, 150] as const;
const AMPERE_LENGTHS = [1, 2, 3, 5, 7.5, 10] as const;
const MIN_CROSS_SECTION_LABEL = formatMinCrossSectionLabel();
const MAX_CROSS_SECTION_LABEL = formatMaxCrossSectionLabel();
const CROSS_SECTION_RANGE = formatCrossSectionRange();
const CROSS_SECTION_LIST = formatCrossSectionList();
const MAX_DESIGN_CURRENT_LABEL = formatMaxDesignCurrentLabel();
const DERATE_FACTOR_LABEL = formatDerateFactorLabel();

/**
 * Nur zum Erkennen der mit * markierten Aufschläge: 0,75 und 1 mm² ergänzen die
 * Normreihe `VDE_SIZES` nach unten, damit reine Spannungsfall-Querschnitte unter
 * dem Fahrzeug-Mindestquerschnitt (1,5 mm²) als Aufschlag erkennbar bleiben.
 */
const VOLTAGE_DROP_ROUNDING_SIZES: readonly number[] = [0.75, 1, ...VDE_SIZES];

/**
 * Ampere × Leitungslänge-Tabelle aus demselben Dimensionierungsmodell wie der
 * Rechner: Spannungsfall, thermische Belastbarkeit und Sicherungsgrenze.
 * Liegt der Bedarf über der größten Normgröße, wird die Zelle ausdrücklich als
 * außerhalb der Normreihe markiert.
 */
const AMPERE_ANCHORS = AMPERE_CURRENTS.map((current) => ({
  id: `${current}-ampere`,
  label: `${current} A`,
}));
const AMPERE_ROW_IDS = AMPERE_ANCHORS.map((anchor) => anchor.id);

/** Hinweis, wenn der Strom über der modellierten Normreihe liegt. */
const BEYOND_MODEL_CELL = `über ${MAX_CROSS_SECTION_LABEL}, bitte Fachbetrieb hinzuziehen`;

const AMPERE_ROWS = AMPERE_CURRENTS.map((current) => {
  // Die Modellgrenze hängt nur am Strom, nicht an der Länge.
  if (sizeCable(current, 1).beyondModeledRange) {
    return [`${current} A`, { text: BEYOND_MODEL_CELL, colSpan: AMPERE_LENGTHS.length }] as const;
  }
  return [
    `${current} A`,
    ...AMPERE_LENGTHS.map((length) => {
      const sizing = sizeCable(current, length);
      const rawVoltageDropArea = current / maxCurrentForPlanLimit(1, length);
      const dropOnlySize = VOLTAGE_DROP_ROUNDING_SIZES.find((size) => size >= rawVoltageDropArea);

      if (!dropOnlySize || sizing.exceedsStandardRange) return '—';

      const chosen = sizing.crossSectionMm2;
      const upliftMarker = chosen > dropOnlySize ? '*' : '';
      return `${formatCrossSectionNumber(chosen)}${upliftMarker}`;
    }),
  ];
});

export const KABELQUERSCHNITT_CONTENT: SeoPageContent = {
  path: '/camper-elektrik/kabelquerschnitt/',
  slug: 'kabelquerschnitt',
  topicId: 'kabelquerschnitt',
  kind: 'cluster',
  title: 'Kabelquerschnitt-Tabelle 12 V nach Ampere: Rechner & Formel',
  absoluteTitle: true,
  description:
    'Kabelquerschnitt-Tabelle 12 V nach Ampere: Werte von 10 bis 150 A, Formel und Rechner. Max. 3 % Spannungsfall, dann auf die nächste Normgröße aufrunden.',
  h1: 'Kabelquerschnitt-Tabelle 12 V nach Ampere',
  lead: 'Den Kabelquerschnitt für 12 V im Camper berechnest du mit der Formel A = (2 · L · I) / (κ · ΔU). Für 10 A über 5 m einfacher Leitung und 0,36 V zulässigem Spannungsfall (3 % von 12 V) ergibt das mit der Kupferleitfähigkeit κ ≈ 47,76 m/(Ω·mm²) bei 70 °C Betriebstemperatur den Wert A = (2 · 5 · 10) / (47,76 · 0,36) = 5,82 mm² — aufgerundet auf 6 mm² bleibt der tatsächliche Spannungsfall bei 0,35 V (2,9 %).',
  priority: 'P0',
  changeFrequency: 'monthly',
  sitemapPriority: 0.9,
  contentRevision: '2027-01',
  sections: [
    {
      id: 'ampere-tabelle',
      heading: 'Kabelquerschnitt-Tabelle 12 V nach Ampere',
      anchors: AMPERE_ANCHORS,
      body: [
        'Ob eine geplante oder bereits verlegte Leitung die Grenze einhält, prüfst du im [Spannungsabfall-Rechner für 12 V](/rechner/spannungsabfall-12v/): Strom, einfache Länge und Querschnitt eintragen und den Verlust in Volt und Prozent ablesen.',
        'Plane mit höchstens 3 % Spannungsfall (0,36 V bei 12 V), setze für L die einfache Länge von der Batterie bis zum Verbraucher ein — der Faktor 2 in der Formel berücksichtigt Hin- und Rückleiter — und runde auf die nächste Normgröße auf. Bei empfindlichen Verbrauchern wie einer Kompressor-Kühlbox, einem Funkgerät oder einem Laderegler sind 2 % (0,24 V) die bessere Zielmarke.',
        `Die Tabelle listet den gewählten Querschnitt nach Ampere und einfacher Länge, von 10 A bis 150 A. Bei 12 V entscheidet bei längeren Leitungen oft der Spannungsfall; bei hohen Strömen und kurzen Wegen bleibt die Strombelastbarkeit nach DIN VDE 0298-4 maßgeblich. ${MAX_DESIGN_CURRENT_LABEL} ist die Grenze des Modells.`,
      ],
      table: {
        caption:
          'Gewählter Kabelquerschnitt in mm² bei 12 V und höchstens 3 % Spannungsfall (0,36 V), gerechnet mit κ ≈ 47,76 m/(Ω·mm²) bei 70 °C. L ist die einfache Länge; Hin- und Rückleiter stecken im Faktor 2 der Formel. Aufgerundet auf die nächste Normgröße.',
        head: ['Strom', '1 m', '2 m', '3 m', '5 m', '7,5 m', '10 m'],
        rows: AMPERE_ROWS,
        rowIds: AMPERE_ROW_IDS,
        note: `Ströme über ${MAX_DESIGN_CURRENT_LABEL} überschreiten die Design-Grenze von ${MAX_CROSS_SECTION_LABEL} im Planer (Tabellenwert × ${DERATE_FACTOR_LABEL}). * Größer als der reine Spannungsfall, weil im Fahrzeug mindestens ${MIN_CROSS_SECTION_LABEL} gelten (DIN VDE 0100-721) oder die Strombelastbarkeit des Modells mehr verlangt.`,
      },
    },
    {
      id: 'kernantwort',
      heading: 'Wie dick muss das Kabel sein?',
      body: [
        'Ein konkretes Beispiel: Eine Kompressor-Kühlbox mit 4,5 A Betriebsstrom auf 5 m einfacher Leitung benötigt rechnerisch 2,62 mm². Die nächste verfügbare Normgröße ist 4 mm². Damit bleibt der Spannungsfall bei 0,24 V (2,0 %) — innerhalb der Planungsgrenze.',
        'Die Sicherung folgt der Leitung, nicht dem Verbraucher. Für 4 mm² erlaubt das Modell höchstens 20 A (Design-Belastbarkeit × Derating 0,7). Wird nur 10 A gezogen, wird eine 10-A-Sicherung gewählt — nie die größte mögliche.',
      ],
      callout: {
        tone: 'info',
        text: '[12V-Planer öffnen](/planer/) — eigenen Strom und eigene Länge eingeben, Querschnitt und Sicherung direkt berechnen lassen.',
      },
      calculator: 'kabelquerschnitt',
    },
    {
      id: 'formel',
      heading: 'Die Formel und was jeder Buchstabe bedeutet',
      formula: {
        expression: 'A = (2 · L · I) / (κ · ΔU)',
        caption:
          'A = Querschnitt in mm², L = einfache Leitungslänge in Metern, I = Betriebsstrom in A, κ = Leitfähigkeit von Kupfer in m/(Ω·mm²), ΔU = zulässiger Spannungsfall in V.',
      },
      definitions: [
        {
          term: '2 · L',
          description:
            'Hin- und Rückleitung — der Strom fließt zweimal durch die Strecke (hin zum Verbraucher, zurück zur Batterie).',
        },
        {
          term: 'κ ≈ ' + `${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2).replace('.', ',')} m/(Ω·mm²)`,
          description: `Leitfähigkeit von Kupfer bei ${COPPER_OPERATING_TEMPERATURE_C} °C Betriebstemperatur (konservative PVC-Grenzleitertemperatur; abgeleitet aus ρ₂₀ = 0,0175 Ω·mm²/m und α₂₀ = 0,00393 1/K).`,
        },
        {
          term: 'ΔU = 0,36 V',
          description: `${VOLTAGE_DROP_PCT_PLAN_LIMIT} % von 12 V — die Planungsgrenze des Modells. Für empfindliche Verbraucher (Kompressor-Kühlbox, Funkgerät, Laderegler) sind 2 % (0,24 V) die bessere Zielmarke.`,
        },
      ],
      body: [
        'Rechenbeispiel von Hand: 10 A über 5 m einfache Leitung. A = (2 · 5 · 10) / (47,76 · 0,36) = 100 / 17,19 = 5,82 mm². Aufgerundet auf die nächste Normgröße: 6 mm². Damit beträgt der tatsächliche Spannungsfall 100 / (47,76 · 6) = 0,349 V, also 2,9 % der Nennspannung.',
        'Vier Punkte, die in einfachen Querschnittsrechnern oft fehlen: (1) Niedrigste Betriebsspannung als Basis (z. B. 10,7 V bei entladener Bleibatterie unter Last), nicht 12 V Nennspannung. (2) 20 % Sicherheitspuffer für Wandlerverluste. (3) Komponentenspezifischer Spannungsfall statt pauschaler Werte — über 4 % (0,48 V bei 12 V) können empfindliche Geräte wegen Unterspannung abschalten. (4) Temperatur-Derating im geschlossenen Sitzkasten.',
      ],
    },
    {
      id: 'beispiele',
      heading: 'Rechenbeispiele für typische Camper-Verbraucher',
      body: [
        'Die Tabelle unten zeigt die Bemessung über 5 m einfache Leitungslänge bei 12 V, berechnet mit dem eigenen 12V-Planer. Alle Werte folgen der Formel und werden auf verfügbare Normgrößen aufgerundet.',
        `Was die Tabelle zeigt: Bei 10 A über 5 m bestimmt der Spannungsfall die Wahl, nicht die Wärme. Die hier modellierte Normreihe endet bei ${MAX_CROSS_SECTION_LABEL} — reicht sie nicht, helfen eine kürzere Strecke, eine aufgeteilte Leitung oder ein 24-V-Bordnetz.`,
      ],
      callout: {
        tone: 'experience',
        text: 'In unserem ersten Ausbau (VW T6) habe ich zuerst eine 1,5 mm²-Leitung zur Kühlbox verlegt. Bei laufendem Kompressor schaltete die Box in die Unterspannungsabschaltung, obwohl die Batterie voll war. Nach Neuverlegung mit 2,5 mm² ist der Fehler nicht mehr aufgetreten (5 Monate Betrieb, keine Abschaltung).',
      },
      table: {
        caption: 'Bemessung über 5 m einfache Leitungslänge bei 12 V (Modellwerte, 3 % Spannungsfall)',
        head: ['Strom', 'Rechnerisch nötig', 'Gewählt', 'Spannungsfall', 'Sicherung'],
        rows: EXAMPLE_ROWS,
        note: 'Die Sicherung folgt der Leitung, nicht dem Verbraucher: Sie darf den Querschnitt schützen, nicht ausreizen. Die Tabellenwerte sind ein gerundeter Modellauszug; das konkrete Normblatt geht vor.',
      },
    },
    {
      id: 'normreihe',
      heading: 'Die Normreihe mit Belastbarkeit und Sicherungsgrenze',
      body: [
        'Jeder Querschnitt hat eine maximale zulässige Sicherung. Diese folgt der Design-Belastbarkeit: Tabellenwert nach DIN VDE 0298-4 (Verlegeart B2, 30 °C, zwei belastete Adern) × Derating 0,7. Der Faktor 0,7 ist eine Modellannahme, kein Normwert.',
        'Zwei Zahlen stehen in jeder Zeile, weil sie oft verwechselt werden: Der Tabellenwert gilt für die Verlegeart B2 (mehradriges Kabel im Installationsrohr auf einer Wand) bei 30 °C. Das Design mit dem Faktor 0,7 deckt Bündelung und höhere Umgebungstemperaturen im Fahrzeug pauschal ab. Wer beides gleichsetzt, sichert zu hoch ab.',
        'Normverweis: DIN VDE 0100-721 verlangt für die Leitungen im Fahrzeug mindestens 1,5 mm² — auch wenn die Formel für eine 20-W-LED weniger ergeben würde. Für die Landstrom-Verlängerung gilt Tabelle 721.1 (bei 16 A mindestens 2,5 mm²). Massive Leiter der Klasse 1 (typische NYM-J) sind im Fahrzeug unzulässig; zulässig sind Leiter der Klasse 5 oder Klasse 2 mit mindestens 7 Drähten beziehungsweise umhüllte flexible Leitungen. Die 12-V-Anlage wird zusätzlich nach DIN EN 1648-1/-2 ausgelegt.',
      ],
      table: {
        caption: `Normreihe ${CROSS_SECTION_RANGE} — Modellwerte (Tabellenwerte nach DIN VDE 0298-4, B2; Derating ${DERATE_FACTOR_LABEL} als Modellannahme)`,
        head: ['Querschnitt', 'Tabelle', 'Design (×0,7)', 'Größte Sicherung'],
        rows: NORM_ROWS,
        note: '„Größte Sicherung" schützt den Leiter. Ein Verbraucher mit 8 A bekommt nicht automatisch eine 8-A-Sicherung, sondern die kleinste Größe, die den Betriebsstrom führt und unter der Leitungsgrenze bleibt.',
      },
      links: [
        {
          href: '/camper-elektrik/sicherungen/',
          label: 'Sicherungen richtig dimensionieren',
          description: 'Die Kette I_B ≤ I_n ≤ I_z und ihre Konsequenzen.',
        },
      ],
    },
    {
      id: 'pdf',
      heading: 'Tabelle als PDF speichern',
      body: [
        'Die Tabelle auf dieser Seite wird aus dem Modell berechnet und lässt sich direkt aus dem Browser als PDF speichern: Drucken öffnen, als Ziel „PDF speichern" wählen und die Seitenzahl auf die Tabelle eingrenzen.',
        'Für eine PDF-Vorlage mit vorausgefüllten Werten (Strom, Länge, Querschnitt, Sicherung) ist der 12V-Planer der richtige Ort. Dort lässt sich der komplette Schaltplan mit allen berechneten Leitungen als Stückliste exportieren.',
      ],
      callout: {
        tone: 'info',
        text: '[12V-Planer öffnen](/planer/) — berechnete Querschnitte und Sicherungen direkt im Schaltplan verwenden und als PDF exportieren.',
      },
      links: [
        {
          href: '/camper-elektrik/spannungsabfall/',
          label: 'Spannungsabfall bei 12 V nachrechnen',
          description: 'Tabelle je Querschnitt und Strom — und wann der Verbraucher abschaltet.',
        },
      ],
    },
    {
      id: 'spannungsfall',
      heading: 'Wann 2 % statt 3 % die richtige Zielmarke ist',
      body: [
        'Die 3-%-Grenze ist eine Planungsannahme, kein Normwert. Empfindliche Verbraucher — Kompressor-Kühlschränke, Funkgeräte, Laderegler, Spannungswandler — arbeiten mit 2 % deutlich zuverlässiger.',
        'Der Unterschied ist nicht klein: 10 A über 5 m ergeben mit 3 % einen Querschnitt von 4,79 mm² (gewählt 6 mm²), mit 2 % von 7,19 mm² (gewählt 10 mm²). Bei empfindlichen Geräten lohnt sich der dickere Querschnitt, um Unterspannungsabschaltungen zu vermeiden.',
      ],
      links: [
        {
          href: '/camper-elektrik/spannungsabfall/',
          label: 'Spannungsabfall bei 12 V nachrechnen',
          description: 'Tabelle je Querschnitt und Strom — und wann der Verbraucher abschaltet.',
        },
        {
          href: '/camper-elektrik/kuehlschrank-12v/',
          label: '12-V-Kühlschrank verkabeln und Unterspannung vermeiden',
          description: 'Kabelquerschnitt, Anlaufstrom und Batteriewächter für Kompressor und Absorber.',
        },
      ],
    },
    {
      id: 'fehler',
      heading: 'Typische Fehler bei der Querschnittswahl',
      list: {
        items: [
          'Nur die halbe Strecke rechnen: Wer die einfache Länge eingibt und den Faktor 2 vergisst, halbiert den Querschnitt.',
          'Nach Gerätesicherung dimensionieren: „Der Kühlschrank ist mit 15 A abgesichert, also reicht 2,5 mm²" dreht die Kette um — die Leitung bestimmt die Sicherung.',
          'Länge schätzen statt messen: Der Weg entlang der Karosserie ist fast immer länger als die Luftlinie — und Kabel werden entlang von Trassen geführt, nicht diagonal.',
          'Querschnitt am Verbraucher reduzieren: Jede Übergangsstelle ist ein Widerstand. Ein 0,75-mm²-Anschlusskabel am Ende einer 10-mm²-Leitung bringt den Spannungsfall zurück.',
          'Verlegeart ignorieren: Im Bündel oder im warmen Motorraum sinkt die Belastbarkeit — der Tabellenwert ohne Derating gilt dort nicht.',
        ],
      },
    },
    {
      id: 'naechster-schritt',
      heading: 'Vom Querschnitt in den Plan',
      body: [
        'Einzelne Leitungen lassen sich von Hand rechnen. Ab dem dritten Verbraucher lohnt der Plan: Der 12V-Planer rechnet für jede Kabelverbindung Strom, Querschnitt und Spannungsfall, setzt passende Sicherungen und erzeugt daraus die Stückliste.',
      ],
      callout: {
        tone: 'info',
        text: '[12V-Planer öffnen](/planer/) — die berechneten Querschnitte lassen sich dort direkt im Schaltplan verwenden.',
      },
    },
  ],
  faq: [
    {
      question: 'Wie berechne ich den Kabelquerschnitt für 12 V im Camper?',
      answer:
        'Mit der Formel A = (2 · L · I) / (κ · ΔU). L ist die einfache Länge in Metern, I der Betriebsstrom in Ampere, κ ≈ 47,76 m/(Ω·mm²) die Leitfähigkeit von Kupfer bei 70 °C Betriebstemperatur und ΔU der zulässige Spannungsfall — bei 3 % von 12 V also 0,36 V. Das Ergebnis rundest du auf die nächste Normgröße auf und prüfst zusätzlich die Strombelastbarkeit. Beispiel: 10 A über 5 m ergeben 5,82 mm², gewählt wird 6 mm².',
    },
    {
      question: 'Ist L die einfache Länge oder der Hin- und Rückweg?',
      answer:
        'L ist die einfache Länge von der Batterie bis zum Verbraucher. Hin- und Rückleiter stecken bereits im Faktor 2 der Formel. Wer die einfache Länge einsetzt und den Faktor 2 vergisst, halbiert den Querschnitt.',
    },
    {
      question: 'Welcher Querschnitt für 32 A bei 12 V?',
      answer:
        'Das hängt von der einfachen Leitungslänge ab. Bei 12 V, höchstens 3 % Spannungsfall (0,36 V) und κ ≈ 47,76 m/(Ω·mm²) bei 70 °C brauchst du für 32 A über 2 m 10 mm², über 3 m 16 mm², über 5 m 25 mm², über 7,5 m 35 mm² und über 10 m 50 mm². Auf nur 1 m würde der Spannungsfall 4 mm² erlauben (A = 64 / 17,19 = 3,72 mm²); die Strombelastbarkeit des Modells verlangt aber mindestens 10 mm², weil 6 mm² im Modell nur 26,6 A Design-Belastbarkeit und 25 A größte Sicherung hat, 10 mm² dagegen 36,4 A und 32 A.',
    },
    {
      question: 'Welcher Kabelquerschnitt ist im Camper für 12 V üblich?',
      answer:
        'Für Beleuchtung und kleine Verbraucher bis 5 A reichen 1,5 bis 2,5 mm². Kühlbox und Wasserpumpe liegen bei 2,5 bis 4 mm², Standheizungen und Wechselrichter-Zuleitungen bei 6 bis 16 mm² — bei längeren Leitungen entscheidet oft der Spannungsfall, bei hohen Strömen und kurzen Wegen die Strombelastbarkeit.',
    },
    {
      question: 'Rechnet man mit 3 % oder 2 % Spannungsfall?',
      answer:
        'Das Modell dimensioniert mit 3 % der Nennspannung, bei 12 V also 0,36 V. Für empfindliche Verbraucher wie Kompressor-Kühlschränke, Funkgeräte oder Laderegler ist 2 % (0,24 V) die bessere Zielmarke: Bei 10 A über 5 m ergibt die 3-%-Grenze 6 mm², die 2-%-Grenze 10 mm².',
    },
    {
      question: 'Darf ich zwei Kabel parallel verlegen, statt einen größeren Querschnitt zu nehmen?',
      answer:
        'Parallel verlegte Leitungen sind elektrisch möglich, aber im Fahrzeug nur mit gleicher Länge, gleichem Querschnitt und getrennter Absicherung sinnvoll — sonst trägt die kürzere Leitung den größeren Anteil, und beide müssen zusammen gegen den Gesamtstrom geschützt werden. Für einen sauberen Plan ist eine Leitung mit größerem Querschnitt fast immer die einfachere Lösung.',
    },
    {
      question: 'Warum rundet der Rechner immer auf?',
      answer: `Weil der Planer nur die genormte Reihe ${CROSS_SECTION_LIST} empfiehlt. Zwischengrößen sind am Markt zwar erhältlich, aber nicht Teil dieser modellierten Reihe. Aufrunden ist die konservative Richtung: mehr Querschnitt bedeutet weniger Spannungsfall und mehr Sicherungsreserve.`,
    },
  ],
  related: [
    { href: '/camper-elektrik/', label: 'Camper-Elektrik planen — Überblick' },
    { href: '/camper-elektrik/spannungsabfall/', label: 'Spannungsabfall bei 12 V' },
    { href: '/camper-elektrik/sicherungen/', label: 'Sicherungen im Camper' },
    { href: '/camper-elektrik/kuehlschrank-12v/', label: '12-V-Kühlschrank verkabeln & absichern' },
    { href: '/rechner/batteriekapazitaet/', label: 'Batteriekapazität berechnen' },
    { href: '/rechner/spannungsabfall-12v/', label: 'Spannungsabfall-Rechner' },
    { href: '/planer/', label: '12V-Planer öffnen' },
  ],
  sources: [
    {
      label: 'DIN VDE 0298-4',
      detail:
        'Strombelastbarkeit der Normreihe (Verlegeart B2, 30 °C, zwei belastete Adern). Der Faktor 0,7 ist eine dokumentierte Modellannahme, kein Normwert.',
      normId: 'din-vde-0298-4',
    },
    {
      label: 'DIN VDE 0100-721',
      detail:
        'Elektrische Anlagen in Caravans und Motorcaravans: Mindestquerschnitt 1,5 mm² für die Leitungen im Fahrzeug; massive Klasse-1-Leiter sind unzulässig; 12-V- und 230-V-Leitungen werden möglichst räumlich getrennt geführt, gemeinsame Verlegung nur mit Trennung oder Isolierung für die höchste Spannung.',
      normId: 'din-vde-0100-721',
    },
    {
      label: 'DIN VDE 0100-520',
      detail: 'Auswahl und Errichtung elektrischer Betriebsmittel — Spannungsfall ohne Temperaturzuschlag.',
      normId: 'din-vde-0100-520',
    },
    {
      label: 'DIN EN 1648-1/-2 & DIN ISO 6722',
      detail: 'Elektrische 12-V-Anlagen in Freizeitfahrzeugen und einadrige Fahrzeugleitungen.',
      normId: ['din-en-1648', 'din-iso-6722'],
    },
    {
      label: 'Kupfer-Kennwerte in der Auslieferung',
      detail:
        'κ ≈ 47,76 m/(Ω·mm²) bei 70 °C (abgeleitet aus ρ₂₀ = 0,0175 Ω·mm²/m und α₂₀ = 0,00393 1/K), Modellwert im 12V-Planer.',
    },
  ],
  assumptions: [
    'Der Spannungsfall wird konservativ bei 70 °C Leiter-Betriebstemperatur gerechnet (PVC-Grenzleitertemperatur), einheitlich in Rechnern, Planer und Verifikation.',
    'Das Derating 0,7 auf die Tabellenwerte ist eine dokumentierte Modellannahme für Bündelung und Umgebungstemperatur.',
    'Die Praxis-Entscheidung (VW T6, Kühlbox, 2,5 mm²) ist eine individuelle Erfahrung, keine allgemeine Empfehlung.',
  ],
  limits: [
    'Leitungen im Fahrzeug werden überwiegend nach ISO 6722 (FLRY) ausgeführt. Dieser Nachweis wird nicht getrennt geführt — die verwendete Spalte liegt damit auf der konservativen Seite.',
    'Der Rechner kennt nur Einzelleitungen: Parallele Leitungen, unterschiedliche Längen und Übergangswiderstände an Klemmstellen sind nicht modelliert.',
    'Für 230-V-Leitungen gilt eine eigene Betrachtung (Leitungsschutzschalter, FI-Schutz, Abnahme durch Elektrofachkraft nach DIN VDE 0100-721).',
  ],
};
