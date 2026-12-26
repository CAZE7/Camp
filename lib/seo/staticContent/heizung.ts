/**
 * lib/seo/staticContent/heizung.ts — Gemeinsame Fachdaten und SEO-Texte der
 * statischen Werkzeugseite `/tools/heizung/`.
 *
 * Reine Datenschicht unter `lib/` (kein React, keine App-/Component-Importe),
 * genutzt von `app/tools/heizung/heizungSeoTexte.ts`,
 * `app/tools/heizung/HeizungSeoContent.tsx` und `lib/seo/llms.ts`.
 */

import { HEATER_CATALOG } from '../../heaterCatalog';
import { HEIZLAST_CONSTANTS } from '../../heizlast';
import type { ContentLink, ContentSection, FaqEntry } from '../types';

function formatDe(value: number, digits: number): string {
  return value.toFixed(digits).replace('.', ',');
}

export const THERMO_CONSTANT_ROWS = [
  {
    symbol: 'U_Fenster',
    value: `${formatDe(HEIZLAST_CONSTANTS.U_FENSTER, 1)} W/(m²·K)`,
    meaning: 'Wärmedurchgangskoeffizient der Glasflächen (Einfachverglasung im Kastenwagen-Ausbau).',
  },
  {
    symbol: 'U_blank',
    value: `${formatDe(HEIZLAST_CONSTANTS.U_BLANK, 2)} W/(m²·K)`,
    meaning: 'Wärmedurchgangskoeffizient ungedämmter Blech- und GFK-Flächen (Holme, Rahmen).',
  },
  {
    symbol: 'λ_Armaflex',
    value: `${formatDe(HEIZLAST_CONSTANTS.K_ARMAFLEX, 3)} W/(m·K)`,
    meaning: 'Wärmeleitfähigkeit geschlossenzelliger Kautschukdämmung (z. B. Armaflex XG).',
  },
  {
    symbol: 'R_si + R_se',
    value: `${formatDe(HEIZLAST_CONSTANTS.R_OBERFLAECHEN, 2)} m²·K/W`,
    meaning: 'Summe der Wärmeübergangswiderstände an Innen- und Außenfläche.',
  },
  {
    symbol: 'c_Luft',
    value: `${formatDe(HEIZLAST_CONSTANTS.LUFTWAERME_KAPAZIT, 2)} Wh/(m³·h·K)`,
    meaning: 'Volumetrische Wärmekapazität der Raumluft für den Lüftungswärmeverlust.',
  },
  {
    symbol: 'n_Basis / n_Fenster',
    value: `${formatDe(HEIZLAST_CONSTANTS.LUFTWECHSEL_BASIS, 1)} /h + ${formatDe(HEIZLAST_CONSTANTS.LUFTWECHSEL_PRO_FENSTER, 1)} /h je m² (max. +${formatDe(HEIZLAST_CONSTANTS.LUFTWECHSEL_ZUSATZ_MAX, 1)} /h)`,
    meaning: 'Grundluftwechsel zuzüglich fensterabhängigem Infiltrationszuschlag.',
  },
  {
    symbol: 'Aufheizzuschlag',
    value: `× ${formatDe(HEIZLAST_CONSTANTS.AUFHEIZZUSCHLAG, 1)} (+30 %)`,
    meaning: 'Optionaler Leistungsfaktor für schnelles Aufheizen eines ausgekühlten Fahrzeugs.',
  },
  {
    symbol: 'T_Referenz',
    value: `${HEIZLAST_CONSTANTS.REFERENZ_AUSSENTEMPERATUR_C} °C`,
    meaning: 'Referenz-Außentemperatur zur Prüfung gegen die minimale Modulationsgrenze (Takten).',
  },
] as const;

export const HEIZUNG_FAQ: readonly FaqEntry[] = [
  {
    question: 'Reicht für meinen Camper eine 2-kW-Heizung oder brauche ich 4 kW?',
    answer:
      'Für gedämmte Kastenwagen bis etwa L2/L3 (19 mm Armaflex, moderate Fensterfläche) liegt die berechnete Heizlast bei −10 °C meist unter 2.000 W — hier arbeitet eine 2-kW-Heizung wie die Autoterm Air 2D sauber im Dauerbetrieb ohne häufiges Takten. Erst bei größeren L4-Fahrzeugen, geringer Dämmung, großen Glasflächen oder tiefen Wintertemperaturen über 2.200 W Bedarf ist ein 4-kW-Gerät sinnvoll.',
  },
  {
    question: 'Warum warnt der Rechner vor einer überdimensionierten Standheizung?',
    answer: `Diesel-Luftheizungen besitzen eine minimale Modulationsgrenze (z. B. 800 W bei 2-kW-Geräten, 1.000 W bis 1.500 W bei 4- bis 5-kW-Geräten). Liegt die Referenz-Heizlast bei ${HEIZLAST_CONSTANTS.REFERENZ_AUSSENTEMPERATUR_C} °C bereits unter dieser Mindestleistung, schaltet das Gerät ständig ein und aus. Häufiges Takten im Niedriglastbetrieb begünstigt Rußbildung in der Brennkammer und erhöht den Wartungsaufwand.`,
  },
  {
    question: 'Wie stark beeinflusst die Armaflex-Stärke den Wärmeverlust?',
    answer: `Im Modell wird für Armaflex eine Wärmeleitfähigkeit von λ = ${formatDe(HEIZLAST_CONSTANTS.K_ARMAFLEX, 3)} W/(m·K) angesetzt. Der Sprung von ungedämmtem Blech (U = ${formatDe(HEIZLAST_CONSTANTS.U_BLANK, 2)} W/(m²·K)) auf 19 mm Armaflex senkt den U-Wert der gedämmten Fläche auf etwa 1,43 W/(m²·K) — fast eine Viertelung des Transmissionsverlusts. Über 19 mm hinaus (25 mm oder 32 mm) nimmt der zusätzliche Gewinn pro Millimeter spürbar ab, während ungedämmte Holme und Fenster anteilig wichtiger werden.`,
  },
  {
    question: 'Was berücksichtigt der Abdeckungsgrad der Dämmung?',
    answer:
      'Kein Kastenwagen lässt sich zu 100 % lückenlos dämmen: Karosserieholme, Türrahmen, Schiebetür-Führungen und Fensterausschnitte bleiben als Wärmebrücken mit hohem U-Wert bestehen. Ein realistischer Abdeckungsgrad von 80 bis 90 % teilt die wand- und dachseitige Hüllfläche außerhalb der Glasflächen in gedämmte und blanke Blechanteile auf und verhindert zu optimistische Ergebnisse.',
  },
  {
    question: 'Wann sollte ich den Aufheizzuschlag von +30 % aktivieren?',
    answer:
      'Der Aufheizzuschlag multipliziert die stationäre Heizlast mit 1,3 (+30 % Leistungsreserve). Er ist hilfreich, wenn das Fahrzeug regelmäßig ausgekühlt gestartet wird (z. B. Wochenend-Trips im Winter) und schnell auf Zieltemperatur kommen soll. Für dauerhaft durchlaufenden Winterbetrieb genügt die stationäre Auslegung ohne Zuschlag.',
  },
];

export function heizungLlmsContent(): {
  sections: readonly ContentSection[];
  faq: readonly FaqEntry[];
  related: readonly ContentLink[];
} {
  const constantTableRows = THERMO_CONSTANT_ROWS.map((row) => [row.symbol, row.value, row.meaning]);

  const heaterTableRows = HEATER_CATALOG.map((heater) => [
    heater.name,
    heater.type,
    `${heater.minPower} W`,
    `${heater.maxPower} W`,
    heater.description,
  ]);

  const sections: ContentSection[] = [
    {
      id: 'heizung-methodik-titel',
      heading: 'Thermodynamische Berechnungsgrundlage und Modellannahmen',
      body: [
        'Der Rechner ermittelt die Heizlast eines Camper-Ausbaus aus zwei physikalischen Anteilen: dem Transmissionswärmeverlust über die Fahrzeughülle (Wände, Dach, Boden und Glasflächen) und dem Lüftungswärmeverlust durch Luftaustausch. Aus den Innenmaßen des gewählten Fahrzeugs (Länge, Breite, Höhe) entstehen Hüllfläche A und Raumvolumen V.',
        `Die nicht verglaste Hüllfläche wird entsprechend dem Abdeckungsgrad in gedämmte Fläche (U-Wert aus Oberflächenwiderstand R = ${formatDe(HEIZLAST_CONSTANTS.R_OBERFLAECHEN, 2)} m²·K/W plus Dämmschicht d / λ mit λ = ${formatDe(HEIZLAST_CONSTANTS.K_ARMAFLEX, 3)} W/(m·K)) und ungedämmte Blechfläche (U = ${formatDe(HEIZLAST_CONSTANTS.U_BLANK, 2)} W/(m²·K)) aufgeteilt; Fenster gehen pauschal mit U = ${formatDe(HEIZLAST_CONSTANTS.U_FENSTER, 1)} W/(m²·K) ein. Die Gesamtheizlast folgt der Beziehung Q_total = (Q_trans + Q_luft) · Zuschlag mit Q_trans = (Σ U_i · A_i) · ΔT und Q_luft = ${formatDe(HEIZLAST_CONSTANTS.LUFTWAERME_KAPAZIT, 2)} · V · n · ΔT.`,
        `Zusätzlich prüft das Modell die Referenzlast bei ${HEIZLAST_CONSTANTS.REFERENZ_AUSSENTEMPERATUR_C} °C gegen die minimale Modulationsleistung des gewählten Geräts, um überdimensionierte Heizungen mit häufigem Takten frühzeitig zu erkennen. Vertiefende Praxiswerte zu Dämmung und Verbrauch stehen im [Ratgeber Heizung & Dämmung](/heizung-daemmung/) sowie im Beitrag zur [Diesel-Standheizung im Camper](/heizung-daemmung/diesel-standheizung/).`,
      ],
      formula: {
        expression: `Q_total = (Q_trans + Q_luft) · Zuschlag; Q_trans = (Σ U_i · A_i) · ΔT; Q_luft = ${formatDe(HEIZLAST_CONSTANTS.LUFTWAERME_KAPAZIT, 2)} · V · n · ΔT`,
        caption: 'Gesamtheizlast aus Transmissionswärmeverlust (Q_trans) und Lüftungswärmeverlust (Q_luft).',
      },
      table: {
        caption: 'Verwendete thermodynamische Konstanten des Berechnungsmodells (`lib/heizlast.ts`).',
        head: ['Größe', 'Wert im Modell', 'Bedeutung'],
        rows: constantTableRows,
      },
    },
    {
      id: 'heizung-katalog-titel',
      heading: 'Heizgeräte-Vergleich: Leistungsbereiche aller sechs Katalogmodelle',
      body: [
        `Für die automatische Empfehlung vergleicht der Rechner deine berechnete Heizlast und die Referenzlast bei ${HEIZLAST_CONSTANTS.REFERENZ_AUSSENTEMPERATUR_C} °C mit den Modulationsbereichen aller sechs hinterlegten Standheizungen (Diesel und Gas).`,
      ],
      table: {
        caption: 'Vollständiger Heizgeräte-Katalog mit minimaler und maximaler Heizleistung in Watt.',
        head: ['Modell', 'Energieträger', 'Min. Leistung', 'Max. Leistung', 'Einsatzbereich'],
        rows: heaterTableRows,
      },
    },
  ];

  const related: ContentLink[] = [
    { href: '/heizung-daemmung/', label: 'Ratgeber Heizung & Dämmung' },
    { href: '/heizung-daemmung/diesel-standheizung/', label: 'Diesel-Standheizung im Camper' },
  ];

  return {
    sections,
    faq: HEIZUNG_FAQ,
    related,
  };
}
