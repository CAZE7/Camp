/**
 * lib/seo/staticContent/elektrikPlanung.ts — Gemeinsame Fachdaten und Texte der
 * statischen Flaggschiff-Seite `/elektrik-planung/`.
 *
 * Reine Datenschicht unter `lib/` (kein React, keine App-/Component-Importe),
 * damit sowohl `app/elektrik-planung/page.tsx` und `components/elektrik/` als
 * auch `lib/seo/llms.ts` aus derselben Quelle lesen.
 */

import { formatCrossSectionList, formatCrossSectionRange } from '../../ampacityFormat';
import { SYSTEM_VOLTAGES } from '../../cableSizing';
import {
  FUSE_MAP,
  FUSE_MAX_UNPROTECTED_LENGTH_M,
  VDE_AMPACITY,
  VDE_SIZES,
  designAmpacity,
} from '../../electrical';
import { COPPER_CONDUCTIVITY_70C_MS_PER_MM2, COPPER_OPERATING_TEMPERATURE_C } from '../../materials';
import { VDE_BATTERY_DOD } from '../../vde-standards';
import { formatHyphenatedVoltageList } from '../../voltageFormat';
import { pageByPath } from '../inventory';
import type { ContentLink, ContentSection, FaqEntry, RichText } from '../types';

const PLANER_PAGE = pageByPath('/elektrik-planung/');
const CROSS_SECTION_LIST = formatCrossSectionList();
const CROSS_SECTION_RANGE = formatCrossSectionRange();
const ALL_SYSTEM_HYPHEN_UND = formatHyphenatedVoltageList([...SYSTEM_VOLTAGES, 230], 'und');

/** Einleitungssatz unter der Überschrift. */
export const PAGE_LEAD = `Ob Kühlbox, Standheizung oder Wechselrichter: Jede 12-V-Leitung wird über Spannungsfall und Strombelastbarkeit dimensioniert und direkt an der Batterie abgesichert. Der Rechner liefert die Normgröße für deine Leitung, der Planer zeichnet daraus die vollständige ${ALL_SYSTEM_HYPHEN_UND}Anlage mit Stückliste.`;

/** Merkmalsliste der Anwendung (maschinenlesbare Beschreibung, `WebApplication`). */
export const APPLICATION_FEATURES: readonly string[] = PLANER_PAGE?.webApplication?.features ?? [];

export const DOD_LABEL: Record<string, string> = {
  LiFePO4: 'LiFePO4',
  AGM: 'AGM',
  Gel: 'Gel',
  Blei: 'Nassblei',
};

export const NORMEN: readonly { norm: string; bereich: string }[] = [
  {
    norm: 'DIN VDE 0298-4',
    bereich: 'Strombelastbarkeit von Leitungen (Verlegeart B2, 30 °C, 2 belastete Adern)',
  },
  {
    norm: 'DIN VDE 0100-430',
    bereich: 'Schutz bei Überstrom: Koordination von Betriebsstrom, Sicherung und Leitungsbelastbarkeit',
  },
  {
    norm: 'DIN VDE 0100-520',
    bereich: 'Auswahl und Errichtung elektrischer Betriebsmittel, Spannungsfall',
  },
  {
    norm: 'DIN VDE 0100-721',
    bereich: 'Elektrische Anlagen in Caravans und Motorcaravans — 12 V und 230 V im Fahrzeug',
  },
  {
    norm: 'ISO 13297:2020 Clause 12.1 / ABYC E-11',
    bereich: 'Schutzorgan am Quellpunkt bei Kleinspannungs-Gleichstromanlagen',
  },
];

/**
 * Fachliche Fragen mit den Antworten, die auch das Akkordeon zeigt.
 *
 * Die Werte sind die des Modells: Spannungsfall-Grenze 3 % der Nennspannung
 * (0,36 V bei 12 V, `VOLTAGE_DROP_PCT_PLAN_LIMIT`), Kupfer-Leitfähigkeit
 * κ ≈ 47,76 m/(Ω·mm²) bei 70 °C (`lib/materials.ts`), Entladetiefen je Chemie
 * (`VDE_BATTERY_DOD`), Schutzorgan innerhalb von 0,2 m ab der Quelle
 * (`FUSE_MAX_UNPROTECTED_LENGTH_M`, planerinterne Vorgabe; historisch ISO 10133:2000 §8.1).
 */
export const ELEKTRIK_FAQ: readonly FaqEntry[] = [
  {
    question: 'Wie hoch darf der Spannungsabfall in einem 12-V-Kreis sein?',
    answer:
      'Der Rechner dimensioniert mit 3 % der Nennspannung, bei 12 V also mit 0,36 V. Für empfindliche Verbraucher wie Kompressor-Kühlschränke, Funkgeräte oder Laderegler sind 2 % (0,24 V, in Tabellen häufig auf 0,25 V gerundet) die bessere Zielmarke: Bei 10 A über 5 m Leitung ergibt die 3-%-Grenze 6 mm², die 2-%-Grenze bereits 10 mm². Beide Prozentwerte sind Planungsannahmen — DIN VDE 0298-4 nennt Strombelastbarkeiten, keine Spannungsfall-Grenzwerte.',
  },
  {
    question: 'Wie berechnet man den Kabelquerschnitt für Kupferleitungen?',
    answer: `Mit A = (2 · L · I) / (κ · ΔU): A ist der Querschnitt in mm², L die einfache Leitungslänge in Metern, der Faktor 2 steht für Hin- und Rückleitung, I der Betriebsstrom in Ampere, ΔU der zulässige Spannungsfall in Volt und κ die Leitfähigkeit des Leiters. Für Kupfer rechnet der Planer einheitlich bei ${COPPER_OPERATING_TEMPERATURE_C} °C Betriebstemperatur mit κ ≈ ${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2).replace('.', ',')} m/(Ω·mm²). Das Ergebnis wird immer auf die nächste Normgröße aufgerundet: ${CROSS_SECTION_LIST}.`,
  },
  {
    question: 'Wie tief dürfen LiFePO4- und AGM-Batterien entladen werden?',
    answer:
      'LiFePO4 bis 90 % Entladetiefe, AGM und Gel bis 50 %, Nassblei bis 30 %. Aus einer 100-Ah-Batterie werden damit 90 Ah (LiFePO4) beziehungsweise 50 Ah (AGM) nutzbare Kapazität. Der Planer hinterlegt diese Entladetiefen je Chemie und rechnet zusätzlich den Peukert-Effekt: Bei hohen Strömen sinkt die entnehmbare Kapazität weiter, weshalb die nutzbare Kapazität nicht allein aus der Nennkapazität folgt.',
  },
  {
    question: 'Wo muss die Sicherung in der 12-V-Anlage sitzen?',
    answer:
      'Unmittelbar am Pluspol der Batterie, vor der ersten ungeschützten Leitungsstrecke. Der Planer prüft 0,2 m ab der Quelle als planerinterne Planungsvorgabe (ISO 10133:2000 §8.1 nannte historisch 200 mm; ISO 13297:2020 Clause 12.1 nennt 175 mm für Small Craft); DIN VDE 0100-721 verlangt den Überstromschutz nahe der Batterie, ohne eine Länge zu nennen. Die Sicherung schützt die Leitung, nicht das Gerät: Ihre Größe folgt der Belastbarkeit des Querschnitts — im Modell 70 % der Tabellenwerte nach DIN VDE 0298-4, Verlegeart B2 — und nicht dem Verbraucher.',
  },
];

export function elektrikPlanungLlmsContent(): {
  lead: RichText;
  sections: readonly ContentSection[];
  faq: readonly FaqEntry[];
  related: readonly ContentLink[];
} {
  const ampacityRows = VDE_SIZES.map((size) => [
    `${size.toFixed(1).replace('.', ',')} mm²`,
    `${VDE_AMPACITY[size]} A`,
    `${designAmpacity(size).toFixed(1).replace('.', ',')} A`,
    `${FUSE_MAP[size]} A`,
  ]);

  const dodDefinitions = Object.entries(VDE_BATTERY_DOD).map(([chemie, dod]) => ({
    term: DOD_LABEL[chemie] ?? chemie,
    description: `${Math.round(dod * 100)} %`,
  }));

  const sections: ContentSection[] = [
    {
      id: 'merkmale',
      heading: 'Funktionsumfang der Elektroplanung',
      list: { items: APPLICATION_FEATURES },
    },
    {
      id: 'rechner',
      heading: 'Kabelquerschnitt und Absicherung berechnen',
      body: [
        `Der Rechner dimensioniert eine 12-V-Leitung nach Spannungsfall und Strombelastbarkeit und nennt die Sicherung, die am Batteriepol sitzt. Das Ergebnis ist immer eine Normgröße aus der Reihe ${CROSS_SECTION_RANGE}.`,
        `Gerechnet wird mit 3 % zulässigem Spannungsfall, κ ≈ ${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2).replace('.', ',')} m/(Ω·mm²) für Kupfer bei ${COPPER_OPERATING_TEMPERATURE_C} °C Betriebstemperatur und einem Derating von 0,7 auf die Tabellenwerte der DIN VDE 0298-4.`,
      ],
    },
    {
      id: 'formel',
      heading: 'Leitungsquerschnitt über den Spannungsfall',
      body: [
        'Jede Leitung hat einen Widerstand. Bei Hin- und Rückleitung fällt über beiden Leitern Spannung ab — das ist der Spannungsfall ΔU. Der Widerstand sinkt mit größerem Querschnitt, deshalb ergibt sich der kleinste zulässige Querschnitt, indem die Formel nach A aufgelöst wird:',
        'Für das 12-V-Bordnetz rechnet der Planer mit 3 % von 12 V, also 0,36 V. Für empfindliche Verbraucher — Kompressor-Kühlschrank, Funkgerät, Laderegler — ist die 2-%-Grenze die bessere Zielmarke; sie liegt bei 0,24 V und wird in Tabellenwerken häufig auf 0,25 V gerundet. Der Unterschied ist erheblich: 10 A über 5 m ergeben mit 3 % einen Querschnitt von 5,82 mm² (gewählt: 6 mm²), mit 2 % von 8,72 mm² (gewählt: 10 mm²).',
        'Zur Leitfähigkeit: Bei 20 °C Kaltleiter-Temperatur liegt Kupfer bei κ = 58 m/(Ω·mm²) bzw. ρ = 0,0175 Ω·mm²/m. Unter Last erwärmt sich die Leitung; bei der konservativen PVC-Grenzleitertemperatur von 70 °C steigt der Widerstand um knapp 20 % auf ρ ≈ 0,02094 Ω·mm²/m (κ ≈ 47,76 m/(Ω·mm²)). Der Planer rechnet alle Spannungsfälle einheitlich auf dieser 70-°C-Basis — damit liegen die Empfehlungen auf der sicheren Seite.',
      ],
      formula: {
        expression: 'A = (2 · L · I) / (κ · ΔU)',
        caption: 'Kleinster Leitungsquerschnitt, damit bei Strom I über die Länge L höchstens ΔU abfällt.',
      },
      definitions: [
        { term: 'A', description: 'Leitungsquerschnitt in mm²' },
        {
          term: 'L',
          description: 'einfache Leitungslänge in Metern (der Faktor 2 steht für Hin- und Rückleitung)',
        },
        { term: 'I', description: 'Betriebsstrom in Ampere' },
        {
          term: 'κ',
          description: `Leitfähigkeit des Leiters, für Kupfer ca. ${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2).replace('.', ',')} m/(Ω·mm²) bei ${COPPER_OPERATING_TEMPERATURE_C} °C`,
        },
        { term: 'ΔU', description: 'zulässiger Spannungsfall in Volt' },
      ],
    },
    {
      id: 'belastbarkeit',
      heading: 'Strombelastbarkeit der Normquerschnitte',
      body: [
        'Der Spannungsfall bestimmt nur, wie viel Spannung am Verbraucher ankommt. Zusätzlich muss der Leiter den Strom thermisch tragen. Die Tabelle nennt die Werte des Modells für Kupfer, Verlegeart B2, 30 °C und zwei belastete Adern — ohne Häufung mehrerer Leitungen.',
      ],
      table: {
        caption: 'Strombelastbarkeit, Design-Belastbarkeit und größte Normsicherung je Querschnitt',
        head: ['Querschnitt', 'Belastbarkeit (Tabelle)', 'Design-Belastbarkeit (0,7 ×)', 'Größte Sicherung'],
        rows: ampacityRows,
        note: 'Die Design-Belastbarkeit ist der Tabellenwert mit dem Derating 0,7; sie deckt Umgebungstemperaturen über 30 °C und Bündelung pauschal ab. Die letzte Spalte ist die größte Sicherung, die den Leiter nach diesem Modell noch schützt — nicht die Sicherung, die zu einem Verbraucher passt.',
      },
    },
    {
      id: 'kapazitaet',
      heading: 'Nutzbare Batteriekapazität',
      body: [
        'Die Nennkapazität einer Batterie ist nicht die Kapazität, die du entnehmen kannst. Nutzbar ist nur der Anteil bis zur zulässigen Entladetiefe (Depth of Discharge, DoD):',
        'Beispiel: Eine 100-Ah-LiFePO4-Batterie liefert 90 Ah, eine 100-Ah-AGM-Batterie dagegen nur 50 Ah. Bei hohen Entladeströmen kommt der Peukert-Effekt hinzu — die entnehmbare Kapazität sinkt weiter, weil der Innenwiderstand mit dem Strom steigt. Der Planer rechnet ihn für die Batteriebilanz mit.',
      ],
      formula: {
        expression: 'C_nutz = C_nenn · DoD',
        caption: 'Nutzbare Kapazität als Produkt aus Nennkapazität und Entladetiefe.',
      },
      definitions: dodDefinitions,
    },
    {
      id: 'absicherung',
      heading: 'Absicherung und Normen',
      body: [
        `Ein Kurzschluss in einer ungeschützten Leitung wird zur Heizung: Der Strom einer 100-Ah-LiFePO4 ist hoch genug, um eine 2,5-mm²-Leitung in Sekunden in Brand zu setzen. Deshalb sitzt das Schutzorgan unmittelbar am Pluspol der Batterie, bevor die erste Leitung ungeschützt geführt wird. Der Planer prüft dafür ${FUSE_MAX_UNPROTECTED_LENGTH_M * 100} cm ab der Quelle — eine planerinterne Planungsvorgabe. ISO 13297:2020 Clause 12.1 (175 mm, Small Craft; Amd 1:2022); historisch ISO 10133:2000 §8.1 (200 mm, zurückgezogen); 0,2 m ist eine planerinterne Planungsvorgabe. Die Anwendbarkeit auf Camper ist nicht nachgewiesen. DIN VDE 0100-721 verlangt den Überstromschutz ebenfalls nahe der Batterie, nennt aber keine Länge.`,
        'Bemessen wird die Sicherung nicht nach dem Gerät, sondern nach dem Kabel. Maßgeblich ist die Kette I_B ≤ I_n ≤ I_z: Der Betriebsstrom I_B darf die Nennstromstärke der Sicherung I_n nicht überschreiten, und die Sicherung darf die Belastbarkeit des Leiters I_z nicht überschreiten. Ein zu dünnes Kabel ist daher kein „Puffer", sondern bestimmt die Obergrenze der Sicherung — dickere Leitung ist der günstigere Weg zu einer größeren Sicherung als eine Sicherung, die im Kurzschlussfall nicht mehr schützt.',
        'Schritt für Schritt mit Tabelle: [Sicherung berechnen (12 V)](/camper-elektrik/sicherungen/), vom Betriebsstrom über die Leitungsgrenze bis zur Bauform.',
        'Die Tabellen des Planers folgen DIN VDE 0298-4, Verlegeart B2. Leitungen im Fahrzeug werden überwiegend nach ISO 6722 (FLRY) ausgeführt — dieser Nachweis wird hier nicht getrennt geführt; die Werte der verwendeten Spalte liegen damit auf der konservativen Seite. Normaussagen dieses Abschnitts sind Referenzen auf den Geltungsbereich der genannten Regelwerke, keine Rechtsprüfung.',
      ],
      definitions: NORMEN.map((entry) => ({
        term: entry.norm,
        description: entry.bereich,
      })),
      callout: {
        tone: 'info',
        text: 'Die 230-V-Seite des Fahrzeugs ist ein eigener Fall: Für Landstromanschlüsse gilt die Prüfung nach DIN VDE 0100-721 durch eine Elektrofachkraft. Der Planer hilft beim Aufbau, er ersetzt keine Abnahme.',
      },
    },
    {
      id: 'planer',
      heading: 'Schaltplan zeichnen und automatisch verdrahten',
      body: [
        'Der Planer nimmt dir die Rechnung auf der ganzen Anlage ab: Bauteile setzen, verbinden lassen — Querschnitt, Sicherung und Längen landen gleichzeitig in der Stückliste. Der Plan liegt lokal im Browser, du kannst ihn also unterbrechen und später weiterführen.',
      ],
      links: [
        { href: '/planer/', label: 'Planer im Vollbild öffnen' },
        {
          href: '/planer/?template=ladebooster-solar',
          label: 'Beispiel: LiFePO4 mit Ladebooster und Solar öffnen',
        },
        {
          href: '/planer/?template=wochenende',
          label: 'Beispiel: Wochenend-Camper ohne 230V öffnen',
        },
        { href: '/camper-elektrik/schaltplan/', label: 'Aufbau eines Schaltplans lesen' },
      ],
    },
  ];

  const related: ContentLink[] = [
    { href: '/camper-elektrik/kabelquerschnitt/', label: 'Kabelquerschnitt für 12 V bemessen' },
    { href: '/camper-elektrik/spannungsabfall/', label: 'Spannungsabfall einer Leitung verstehen' },
    { href: '/camper-elektrik/sicherungen/', label: 'Sicherungen passend zur Leitung auswählen' },
    { href: '/camper-elektrik/batterie/', label: 'Batterie, Verbrauch und Autarkie dimensionieren' },
    { href: '/guides/camper-ausbauguide/', label: 'Elektrik im Ausbau-Guide' },
    { href: '/tools/heizung/', label: 'Heizlast berechnen' },
    { href: '/tools/dach/', label: 'Dachfläche belegen' },
  ];

  return {
    lead: PAGE_LEAD,
    sections,
    faq: ELEKTRIK_FAQ,
    related,
  };
}
