/**
 * lib/seo/content/ebl-integration.ts — Themenseite `/camper-elektrik/ebl-integration/`.
 *
 * Leitfaden zur Nachrüstung von LiFePO4-Batterie, Ladebooster und MPPT-Solarregler
 * in Serien-Kastenwagen und Wohnmobilen mit Elektroblock ab Werk (Schaudt EBL 99,
 * EBL 119, EBL 211, EBL 227, CBE DS300, Nordelettronica NE274, Lippert).
 *
 * Alle Querschnitte, Spannungsfälle und Sicherungsgrenzen in den Tabellen und im
 * Fließtext werden beim Import direkt aus `lib/cableSizing.ts` und
 * `lib/electrical.ts` gerechnet — keine von Hand eingetragenen Rechenwerte.
 */

import { sizeCable } from '@/lib/cableSizing';
import {
  DERATE_FACTOR,
  FUSE_MAX_UNPROTECTED_LENGTH_M,
  VOLTAGE_DROP_PCT_PLAN_LIMIT,
  calculateMaxFuse,
} from '@/lib/electrical';

import type { SeoPageContent } from '../types';

/** Deutsche Schreibweise für Zahlen im Fließtext und in Tabellenzellen. */
const de = (value: number, digits = 1): string => value.toFixed(digits).replace('.', ',');

/** Derating als Text — abgeleitet aus der Modellkonstante. */
const DERATING_DE = DERATE_FACTOR.toFixed(1).replace('.', ',');

/** Maximal zulässiger ungeschützter Abstand ab Batteriepol in cm (Modellwert). */
const MAX_UNPROTECTED_CM = Math.round(FUSE_MAX_UNPROTECTED_LENGTH_M * 100);

/** Beschriftung des bestimmenden Kriteriums aus `sizeCable`. */
const CRITERION_LABELS: Record<string, string> = {
  voltageDrop: 'Spannungsfall',
  ampacity: 'Strombelastbarkeit',
  standardMinimum: 'Norm-Minimum',
};

/**
 * Typische Leitungsstrecken beim EBL-Umbau (12 V, einfache Länge):
 * - Booster-Bypass Starter → Booster (30 A / 45 A / 50 A)
 * - Booster → Plus-Sammelschiene (kurzer Weg im Sitzkasten)
 * - MPPT → Plus-Sammelschiene (20 A / 30 A)
 * - Busbar → EBL-Verteilung (Bestandsabgang bis 40 A)
 */
const RETROFIT_KABEL_BEISPIELE: readonly {
  pfad: string;
  currentA: number;
  lengthM: number;
}[] = [
  { pfad: 'Starterbatterie → Ladebooster (30 A, Sitzkasten)', currentA: 30, lengthM: 4 },
  { pfad: 'Starterbatterie → Ladebooster (45 A, z. B. WA 121545)', currentA: 45, lengthM: 4 },
  { pfad: 'Starterbatterie → Ladebooster (50 A, langer Weg)', currentA: 50, lengthM: 6 },
  { pfad: 'Ladebooster → Plus-Sammelschiene (30 A)', currentA: 30, lengthM: 1 },
  { pfad: 'MPPT-Ausgang → Plus-Sammelschiene (20 A)', currentA: 20, lengthM: 1.5 },
  { pfad: 'MPPT-Ausgang → Plus-Sammelschiene (30 A)', currentA: 30, lengthM: 2 },
  { pfad: 'Plus-Sammelschiene → EBL-Verteilung (40 A Bestand)', currentA: 40, lengthM: 1 },
];

const RETROFIT_KABEL_ROWS = RETROFIT_KABEL_BEISPIELE.map(({ pfad, currentA, lengthM }) => {
  const sizing = sizeCable(currentA, lengthM);
  return [
    pfad,
    `${currentA} A`,
    `${de(lengthM, lengthM % 1 === 0 ? 0 : 1)} m`,
    `${de(sizing.crossSectionMm2)} mm²`,
    `${de(sizing.voltageDropPercent)} %`,
    sizing.fuseA === null ? '—' : `${sizing.fuseA} A`,
    CRITERION_LABELS[sizing.criterion] ?? sizing.criterion,
  ];
});

/** Größte zulässige Sicherung je Querschnitt — direkt aus `calculateMaxFuse`. */
const maxSicherung = (crossSectionMm2: number): string => `${calculateMaxFuse(crossSectionMm2)} A`;

const FUSE_LIMIT_ROWS = [6, 10, 16, 25, 35, 50, 70].map((sectionMm2) => [
  `${de(sectionMm2)} mm²`,
  maxSicherung(sectionMm2),
]);

const BOOSTER_30A_4M = sizeCable(30, 4);
const BOOSTER_45A_4M = sizeCable(45, 4);
const MPPT_20A_1_5M = sizeCable(20, 1.5);
const EBL_FEED_40A_1M = sizeCable(40, 1);

const FAQ_QUERSCHNITT_EBL =
  `Die Querschnitte folgen im Modell aus der strengeren der beiden Grenzen: ` +
  `${VOLTAGE_DROP_PCT_PLAN_LIMIT} % Spannungsfall (einfache Länge intern verdoppelt) und ` +
  `Strombelastbarkeit mit Derating ${DERATING_DE}. Für einen 30-A-Booster über 4 m einfache Länge ` +
  `ergibt das ${de(BOOSTER_30A_4M.crossSectionMm2)} mm² (${de(BOOSTER_30A_4M.voltageDropPercent)} % ` +
  `Spannungsfall, Sicherung ${BOOSTER_30A_4M.fuseA ?? '—'} A), für 45 A über 4 m ` +
  `${de(BOOSTER_45A_4M.crossSectionMm2)} mm² und für die kurze Zuleitung von der Sammelschiene zur ` +
  `EBL-Verteilung (40 A, 1 m) ${de(EBL_FEED_40A_1M.crossSectionMm2)} mm² ` +
  `(max. ${maxSicherung(EBL_FEED_40A_1M.crossSectionMm2)}).`;

export const EBL_INTEGRATION_CONTENT: SeoPageContent = {
  path: '/camper-elektrik/ebl-integration/',
  slug: 'ebl-integration',
  topicId: 'ebl-integration',
  kind: 'cluster',
  title: 'EBL im Wohnmobil: LiFePO4, Ladebooster & Solar integrieren',
  absoluteTitle: true,
  description:
    'Schaudt EBL 99/119/211/227, CBE DS300 & Nordelettronica: LiFePO4, Ladebooster-Bypass, MPPT-Shunt, Parallelladung und 230-V-FI-Sicherheit mit Planer-Vorlage.',
  h1: 'Elektroblock (EBL) im Wohnmobil erweitern: LiFePO4, Ladebooster und Solar',
  lead: 'In Serien-Kastenwagen und Wohnmobilen steckt ab Werk fast immer ein Elektroblock — etwa Schaudt EBL 99, 119, 211 oder 227, CBE DS300, Nordelettronica NE274 oder ein Lippert-Verteiler. Wer eine LiFePO4-Batterie, einen Ladebooster oder einen MPPT-Solarregler nachrüstet, muss verstehen, welche Pfade über den EBL laufen bleiben und welche sauber über eine Haupt-Sammelschiene und einen zentralen Shunt geführt werden.',
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.7,
  contentRevision: '2027-01',
  sections: [
    {
      id: 'aufbau-serien-ebl',
      heading: 'Wie Serien-Elektroblöcke aufgebaut sind',
      body: [
        'Ein Elektroblock ab Werk bündelt mehrere Aufgaben in einem Gehäuse: Er verteilt 12 V über Flachsicherungen an Licht, Pumpe, Heizung und Kühlschrank, schaltet bei laufendem Motor ein Trennrelais zwischen Starter- und Aufbaubatterie, enthält meist ein eigenes 230-V-Ladegerät und misst den Strom oft über einen internen Messwiderstand (Shunt) für das Bedienpanel.',
        'Genau diese Bündelung wird beim Umbau auf LiFePO4, starke Ladebooster oder Solar zum Engpass: Die internen Relais, Leiterbahnen, Ladekennlinien und Steckverbinder sind für Blei- oder AGM-Batterien und moderate Ströme ausgelegt, nicht für 40 bis 60 A Dauerladestrom oder zusätzliche parallele Ladequellen.',
      ],
      definitions: [
        {
          term: 'Schaudt EBL 99, EBL 119, EBL 211 und EBL 227',
          description:
            'Weit verbreitet in Pössl, Hymer, Dethleffs, Carado, Sunlight und Adria. Enthält 12-V-Sicherungsverteilung, internes Trennrelais, 230-V-Ladegerät (oft 18 A, teilweise nur Blei/Gel/AGM-Kennlinie) und bei vielen Varianten einen internen Shunt sowie einen Solar-Steckplatz mit begrenztem Strom.',
        },
        {
          term: 'CBE DS300 (mit PC100/PC180/PC210/PC380)',
          description:
            'Verteilermodul in vielen italienischen und französischen Ausbauten. Das 230-V-Ladegerät sitzt meist separat (z. B. CB516), das interne Trennrelais schaltet über D+. Bei Booster-Nachrüstung wird der interne Ladezweig stillgelegt oder über eine Brücke/Bypass umgangen.',
        },
        {
          term: 'Nordelettronica NE274 / NE355 und Lippert-Verteiler',
          description:
            'Kombinierte Verteil- und Steuerplatinen mit fest verbauten Relais für Kühlschrank (AES/D+), Trittstufe und Batteriekopplung. Auch hier gilt: Hochstrom-Ladewege gehören nicht über die dünnen Platinenstecker, sondern an eine eigene Sammelschiene.',
        },
      ],
      callout: {
        tone: 'info',
        text: 'Der EBL muss beim Upgrade nicht ausgebaut werden: Er bleibt als bewährter 12-V-Sicherungskasten für die Bestandsverbraucher im Fahrzeug, während die hohen Lade- und Entladeströme sauber über eine Haupt-Sammelschiene laufen.',
      },
    },
    {
      id: 'lifepo4-booster-bypass',
      heading: 'LiFePO4 und Ladebooster: warum der Bypass nötig ist',
      body: [
        'Wird eine AGM- oder Gel-Batterie durch eine LiFePO4-Batterie ersetzt, genügt das interne Trennrelais im EBL in den meisten Fahrzeugen nicht mehr: Moderne Euro-6-Lichtmaschinen regeln die Spannung dynamisch herunter, und ohne Strombegrenzung können hohe Ausgleichsströme über die Bestandsleitungen und das EBL-Relais fließen.',
        'Beim sauberen Bypass-Aufbau speist die Starterbatterie den Ladebooster (etwa 30 A bis 50 A wie einen Schaudt WA 121545 oder Victron/Votronic DC-DC-Lader) über eine eigene, nah an der Starterbatterie abgesicherte Zuleitung. Der Booster-Ausgang geht direkt auf die Plus-Sammelschiene der LiFePO4-Batterie — nicht durch die engen Steckkontakte des EBL.',
      ],
      list: {
        items: [
          'Internes EBL-Trennrelais stilllegen oder gemäß Herstelleranleitung (z. B. Entfernen der entsprechenden Relais-Sicherung oder Umstecken auf Booster-Betrieb) verhindern, dass ein paralleler Bypass-Strom am Booster vorbeifließt.',
          'Den EBL-Eingang (Aufbaubatterie-Plus) über die Plus-Sammelschiene mit einer eigenen Sicherung versorgen — der EBL arbeitet damit weiter als 12-V-Verteiler für die vorhandenen Verbraucher.',
          `Jede neue Plusleitung unmittelbar am Batteriepol absichern — im Modell höchstens ${MAX_UNPROTECTED_CM} cm ungeschützte Leitungslänge ab Pol.`,
          'Kühlschrank-D+-Signal und Absorber-12-V-Zweig prüfen: Bei manchen Fahrzeugen (z. B. Adria Twin oder Pössl) speist der Booster-Ausgang oder ein separater Ausgang den Kühlschrank während der Fahrt.',
        ],
      },
      links: [
        {
          href: '/camper-elektrik/ladebooster/',
          label: 'Ladebooster im Camper auslegen und vergleichen',
          description: 'Entscheidung 30 A vs. 50 A, D+-Steuerung und Zuleitungsquerschnitte.',
        },
        {
          href: '/camper-elektrik/lifepo4/',
          label: 'LiFePO4 im Camper: BMS und Ladegrenzen',
          description: 'Ladeschlussspannung, Temperaturgrenzen und Entladetiefe.',
        },
        {
          href: '/camper-elektrik/kuehlschrank-12v/',
          label: '12-V-Kühlschrank, D+ und AES am EBL',
          description: 'Absorber-Relais, Kompressor-Zweig und Kabelquerschnitte im Überblick.',
        },
      ],
    },
    {
      id: 'mppt-shunt-platzierung',
      heading: 'MPPT-Solarregler und Shunt: richtig messen ohne Doppel-Shunt',
      body: [
        'Eine der häufigsten Fragen bei Fahrzeugen wie Adria Twin oder Pössl mit Schaudt EBL 227 und Ladebooster lautet: Kann ein MPPT-Solarregler parallel angeschlossen werden, ohne die Anzeige des EBL-Bedienpanels zu verfälschen? Die Antwort hängt allein davon ab, wo der Mess-Shunt im Minuspfad sitzt.',
        'Schließt man den MPPT-Regler direkt an die Batteriepole an, fließt der Solarstrom am internen EBL-Shunt vorbei — das Bordpanel zählt dann Entladungen, sieht aber die Solarladung nicht und zeigt nach wenigen Tagen falsche Prozentwerte. Gleichzeitig sind die Solar-Eingänge vieler Elektroblöcke strombegrenzt (oft 15 A) und liegen hinter unnötig langen Leitungswegen.',
      ],
      subsections: [
        {
          heading: 'Die saubere Lösung: ein zentraler Smart Shunt am LiFePO4-Minuspol',
          body: [
            'Alle Minusleitungen — vom EBL, vom Ladebooster, vom MPPT-Solarregler und vom 230-V-Ladegerät — treffen sich auf einer gemeinsamen Minus-Sammelschiene. Zwischen dieser Minus-Sammelschiene und dem Minuspol der LiFePO4-Batterie sitzt als einzige Verbindung ein externer Batteriemonitor (Smart Shunt).',
            'Damit sieht genau dieser eine Shunt 100 % aller Lade- und Entladeströme: Solar, Ladebooster, Landstrom und alle 12-V-Verbraucher über den EBL. Der Batteriepol selbst trägt auf der Minusseite nur die kurze, dicke Verbindung zum Shunt — keine weiteren Ringkabelschuhe.',
          ],
        },
      ],
      links: [
        {
          href: '/camper-elektrik/mppt/',
          label: 'MPPT-Laderegler richtig auslegen',
          description: 'Kalt-Leerlaufspannung, String-Sicherung und Ausgangsstrom.',
        },
      ],
    },
    {
      id: 'kabel-und-sicherungen',
      heading: 'Kabelquerschnitte und Sicherungen für den EBL-Umbau (gerechnet)',
      body: [
        `Alle Querschnitte, Spannungsfälle und Sicherungsvorschläge unten stammen direkt aus dem Rechenmodell dieser Seite (${VOLTAGE_DROP_PCT_PLAN_LIMIT} % Planungsgrenze für den Spannungsfall, Derating ${DERATING_DE} auf DIN VDE 0298-4 Verlegeart B2, einfache Länge intern für Hin- und Rückleitung verdoppelt). So passen MPPT-Zuleitung (${de(MPPT_20A_1_5M.crossSectionMm2)} mm² bei 20 A über 1,5 m), Booster-Bypass und EBL-Einspeisung (${de(EBL_FEED_40A_1M.crossSectionMm2)} mm² bei 40 A über 1 m) lückenlos zusammen.`,
      ],
      table: {
        caption:
          'Typische 12-V-Leitungen beim EBL-Retrofit (einfache Länge, gerechnet mit dem Modell dieser Auslieferung)',
        head: [
          'Leitungspfad',
          'Strom',
          'Länge',
          'Querschnitt',
          'Spannungsfall',
          'Sicherung',
          'Bestimmt durch',
        ],
        rows: RETROFIT_KABEL_ROWS,
        note: `Gerechnet bei 12 V Nennspannung. Die Sicherung schützt immer die Leitung, nicht das Gerät — jede Quelle (Starterbatterie, Aufbaubatterie) braucht ihre eigene polnahe Sicherung (max. ${MAX_UNPROTECTED_CM} cm im Modell).`,
      },
      subsections: [
        {
          heading: 'Maximale Leitungssicherung je Querschnitt (Modellgrenzen)',
          body: [
            `Für die Abstimmung zwischen Haupt-Sammelschiene, Ladebooster, MPPT und EBL-Zuleitung gilt die Kette I_B ≤ I_n ≤ I_z. Bei LiFePO4-Batterien mit hohem Kurzschlussstrom ist am Batterie-Hauptstrang eine Sicherung mit ausreichendem Abschaltvermögen (z. B. Class T oder MRBF) erforderlich — keine Standard-Flachsicherung.`,
          ],
        },
      ],
      links: [
        {
          href: '/camper-elektrik/kabelquerschnitt/',
          label: 'Kabelquerschnitt-Tabelle und Rechner 12 V',
          description: 'Normreihe, Formel und Spannungsfall im Detail.',
        },
        {
          href: '/camper-elektrik/sicherungen/',
          label: 'Sicherungen im Camper dimensionieren',
          description: 'Selektivität, Bauformen und Schutzorgan am Batteriepol.',
        },
      ],
    },
    {
      id: 'sicherungsgrenzen-tabelle',
      heading: 'Obergrenzen der Leitungssicherung im Überblick',
      body: [
        'Die folgende Übersicht zeigt die größte zulässige Sicherung je Normquerschnitt aus dem Berechnungsmodell. Sie hilft beim schnellen Abgleich, wenn Bestandsleitungen am EBL weiterverwendet oder neue Sammelschienen-Abgänge geplant werden.',
      ],
      table: {
        caption: 'Größte zulässige Sicherung je Kupferquerschnitt (Modellwert mit Derating)',
        head: ['Querschnitt', 'Größte zulässige Sicherung'],
        rows: FUSE_LIMIT_ROWS,
        note: `Modellwerte nach DIN VDE 0298-4 mit Derating ${DERATING_DE}. Bei Dauerlast etwa 25 % Reserve einplanen und das Abschaltvermögen der Sicherungsbauform an den Kurzschlussstrom der Batterie anpassen.`,
      },
    },
    {
      id: 'parallelladung',
      heading: 'Zusammenspiel mehrerer Ladequellen: EBL-Lader, Booster und Solar',
      body: [
        'Wenn kein Werksschaltplan vorliegt, entsteht häufig Unsicherheit, ob 230-V-Ladegerät, Ladebooster und MPPT-Solarregler gleichzeitig auf dieselbe LiFePO4-Batterie arbeiten dürfen. Grundsätzlich sind parallele Ladequellen an einer gemeinsamen Sammelschiene zulässig, sofern alle Quellen eine passende Ladeschlussspannung einhalten und der Summenstrom innerhalb des zulässigen BMS-Ladestroms der Batterie bleibt.',
      ],
      list: {
        items: [
          'Ladekennlinie des internen EBL-Ladegeräts prüfen: Ältere Blöcke (z. B. EBL 99 ohne Lithium-Profil) laden im Gel-Modus oft mit sehr langer Absorptionszeit oder 14,3–14,4 V, manche Blei-Profile nutzen ungeeignete Entsulfatierungs- oder Erhaltungsspannungen. Passt das Profil nicht zum LiFePO4-Datenblatt, das interne 230-V-Ladegerät deaktivieren (230-V-Kaltgerätestecker am EBL ziehen) und ein separates LiFePO4-Ladegerät über die Sammelschiene anschließen.',
          'D+-Steuerung beim Ladebooster nutzen: So startet der Booster nur bei laufendem Motor und läuft nicht ungewollt an, wenn Solar oder Landstrom die Spannung anheben.',
          'Summenladestrom gegen BMS und Batterie-Datenblatt abgleichen: Laden 20-A-Landstromlader und 20-A-MPPT gleichzeitig, fließen bis zu 40 A — bei einer 100-Ah-LiFePO4 meist im Bereich von 0,4 C, bei kleineren Zellen oder Kälte unter 0 °C aber kritisch.',
          'Spannungsschwellen: Das Gerät mit der höheren Ladeschlussspannung dominiert das Ladeende; alle übrigen Lader regeln ihren Strom automatisch herunter, sobald ihre Zielspannung erreicht ist.',
        ],
      },
      links: [
        {
          href: '/camper-elektrik/laden/',
          label: 'Laden im Camper: Lichtmaschine, Landstrom und Solar',
          description: 'Zusammenspiel aller drei Ladequellen im Überblick.',
        },
      ],
    },
    {
      id: '230v-fi-sicherheit',
      heading: '230 V am EBL: Landstrom, Wechselrichter und auslösende FI-Schalter',
      body: [
        'In vielen Bestandsfahrzeugen (etwa mit Schaudt EBL 99 oder 227) löst nach dem Nachrüsten eines Wechselrichters mit Netzvorrangschaltung (NVS) plötzlich der FI-Schutzschalter (RCD) am Landstrom aus — oder das EBL-Ladegerät lädt versehentlich die Batterie aus dem eigenen Wechselrichter im Kreis.',
        'Typische Ursachen sind eine fehlende allpolige Trennung (L und N) in der Umschaltung, eine unzulässige Verbindung von Neutralleiter (N) und Schutzleiter (PE) hinter dem FI, ein nicht abgekoppeltes EBL-Ladegerät auf der Steckdosenseite der NVS oder ein fehlender zweiter Schutz nach dem Wechselrichterausgang.',
      ],
      list: {
        items: [
          'Das 230-V-Ladegerät (intern im EBL oder extern) gehört ausschließlich an den Landstrom-Eingang VOR der Netzvorrangschaltung — niemals an den Wechselrichterausgang.',
          'Die Netzvorrangschaltung muss Phase (L) und Neutralleiter (N) allpolig und gegenseitig verriegelt umschalten.',
          'Löst der FI am Campingplatz oder im Fahrzeug aus, liegt ein echter Isolations-, Neutralleiter- oder Verschaltungsfehler vor — niemals den Schutzleiter abklemmen oder den FI überbrücken.',
        ],
      },
      callout: {
        tone: 'warning',
        text: 'Arbeiten an 230-V-Stromkreisen (Landstrom-Einspeisung, EBL-230-V-Anschluss, Wechselrichter mit Netzvorrangschaltung und Steckdosen) dürfen ausschließlich von einer Elektrofachkraft nach DIN VDE 0100-721 errichtet, geändert und messtechnisch geprüft werden.',
      },
      links: [
        {
          href: '/camper-elektrik/230v/',
          label: '230-V-Anlage im Camper: FI-Schutz und DIN VDE 0100-721',
          description: 'Schutzleiter, FI-Schalter, Schleifenimpedanz und Erstprüfung.',
        },
        {
          href: '/camper-elektrik/wechselrichter/',
          label: 'Wechselrichter im Camper auslegen',
          description: 'Wirkungsgrad, 12-V-Absicherung und Netzvorrangschaltung.',
        },
      ],
    },
    {
      id: 'planer-vorlage',
      heading: 'EBL-Nachrüstung im interaktiven Schaltplan prüfen',
      body: [
        'Um deine eigene Nachrüstung sauber zu dokumentieren und Querschnitte, Spannungsfälle sowie Sicherungsselektivität automatisch nachrechnen zu lassen, steht die Vorlage „EBL-Nachrüstung“ direkt im Planer bereit. Sie bildet den vorhandenen Elektroblock als beschrifteten 12-V-Verteilerblock ab, der aus der Plus-Sammelschiene gespeist wird — während Ladebooster, MPPT-Solarregler und 230-V-Ladegerät über die Sammelschiene und genau einen Smart Shunt im LiFePO4-Minuspfad laufen.',
        'Öffne die fertige Vorlage direkt im Browser und passe Batteriekapazität, Leitungslängen und Verbraucher an dein Fahrzeug an: [EBL-Nachrüstung im 12V-Planer öffnen](/planer/?template=ebl-retrofit).',
      ],
      links: [
        {
          href: '/planer/?template=ebl-retrofit',
          label: 'Vorlage „EBL-Nachrüstung“ im 12V-Planer öffnen',
          description:
            '200 Ah LiFePO4, Smart Shunt, 30-A-Ladebooster, MPPT-Solarregler, 230-V-Ladegerät und EBL-Verteilung.',
        },
        {
          href: '/beispiele/',
          label: 'Alle Schaltplan-Beispiele und Vorlagen ansehen',
        },
      ],
    },
  ],
  faq: [
    {
      question: 'Kann ich einen MPPT-Solarregler parallel zum Schaudt EBL 227 und Ladebooster anschließen?',
      answer:
        'Ja — technisch ist der Parallelbetrieb an einer gemeinsamen Sammelschiene der Standardweg. Entscheidend ist der Minuspfad: Schließt man den MPPT direkt an die Batteriepole an, umgeht der Solarstrom den internen EBL-Shunt und das Bordpanel zeigt falsche Werte. Mit einem zentralen externen Smart Shunt direkt am LiFePO4-Minuspol (und allen Minusleitungen auf der Minus-Sammelschiene dahinter) werden Solar, Booster, Landstrom und EBL-Verbraucher vollständig erfasst.',
    },
    {
      question: 'Welche Kabelquerschnitte brauche ich beim EBL-Umbau mit Ladebooster und MPPT?',
      answer: FAQ_QUERSCHNITT_EBL,
    },
    {
      question: 'Muss ich das interne 230-V-Ladegerät im EBL bei LiFePO4 abschalten?',
      answer:
        'Das hängt von der verbauten EBL-Generation und dem Datenblatt der LiFePO4-Batterie ab. Bietet der EBL eine passende Ladekennlinie ohne schädliche Entsulfatierungs- oder zu hohe Erhaltungsspannung, kann er oft im Gel- oder LiFePO4-Profil weiterlaufen. Fehlt ein geeignetes Profil oder ist mehr Ladestrom gewünscht, wird der 230-V-Stecker am EBL gezogen und ein separates LiFePO4-Ladegerät über die Sammelschiene angeschlossen.',
    },
    {
      question: 'Warum löst nach dem Wechselrichter-Einbau am EBL 99 der FI-Schalter aus?',
      answer:
        'Häufige Ursachen sind eine fehlende allpolige Umschaltung (L und N) in der Netzvorrangschaltung, eine fehlerhafte N-PE-Verbindung hinter dem FI oder ein über den Wechselrichterausgang gespeistes EBL-Ladegerät. Da es sich um 230-V-Schutztechnik handelt, muss eine Elektrofachkraft die Verdrahtung prüfen und nach DIN VDE 0100-721 abnehmen.',
    },
    {
      question: 'Darf ich das interne EBL-Trennrelais bei eingebautem Ladebooster aktiv lassen?',
      answer:
        'Nein. Wenn das interne Trennrelais parallel zum Ladebooster schließt, überbrückt es die Stromregelung des Boosters — es entsteht eine unkontrollierte Rückkopplung und im schlimmsten Fall ein zu hoher Strom über die dünneren Bestandsleitungen. Das Trennrelais muss nach Herstellervorgabe deaktiviert oder auf Booster-Betrieb umgestellt werden.',
    },
  ],
  related: [
    { href: '/camper-elektrik/', label: 'Camper-Elektrik planen — Überblick' },
    {
      href: '/camper-elektrik/ladebooster/',
      label: 'Ladebooster im Camper auslegen',
      description: '30 A bis 90 A, D+-Steuerung und Zuleitungsquerschnitte.',
    },
    {
      href: '/camper-elektrik/mppt/',
      label: 'MPPT-Laderegler auslegen',
      description: 'Spannungsfenster, Ströme und Absicherung am Solarkreis.',
    },
    {
      href: '/camper-elektrik/laden/',
      label: 'Laden im Camper: alle Ladequellen',
      description: 'Lichtmaschine, Landstrom und Solar im Zusammenspiel.',
    },
    {
      href: '/camper-elektrik/230v/',
      label: '230-V-Anlage und FI-Schutz',
      description: 'Landstrom, Schutzleiter und Prüfung nach DIN VDE 0100-721.',
    },
    {
      href: '/camper-elektrik/kuehlschrank-12v/',
      label: '12-V-Kühlschrank: Verkabelung, D+ & AES',
      description: 'Kompressor vs. Absorber, EBL-Kühlschrankrelais und Umrüstung.',
    },
    {
      href: '/planer/?template=ebl-retrofit',
      label: 'EBL-Nachrüstung im 12V-Planer öffnen',
      description: 'Vorlage mit Sammelschiene, Smart Shunt, Booster, MPPT und EBL-Verteilung.',
    },
  ],
  sources: [
    {
      label: 'DIN VDE 0298-4',
      detail:
        'Strombelastbarkeit der Leitungen — alle Tabellenwerte dieser Seite rechnen mit Verlegeart B2 und Derating 0,7 aus dem 12V-Planer-Modell.',
      normId: 'din-vde-0298-4',
    },
    {
      label: 'DIN VDE 0100-430',
      detail:
        'Schutz bei Überstrom: Abstimmung von Betriebsstrom, Sicherungsgröße und Leitungsbelastbarkeit.',
      normId: 'din-vde-0100-430',
    },
    {
      label: 'DIN VDE 0100-721',
      detail:
        'Elektrische Anlagen in Caravans und Motorcaravans: Bezugsrahmen für 230-V-Landstrom, FI-Schutz, allpolige Trennung und Erstprüfung durch eine Elektrofachkraft.',
      normId: 'din-vde-0100-721',
    },
    {
      label: 'ISO 13297:2020 Clause 12.1',
      detail:
        'Polnahe Absicherung am Batteriepluspol; die im Modell angesetzten 20 cm sind eine konservative Planungsvorgabe des 12V-Planers.',
      normId: 'iso-13297-2020',
    },
  ],
  assumptions: [
    'Gerechnet wird mit 12 V Nennspannung, Kupfer (κ ≈ 47,76 m/(Ω·mm²) bei 70 °C Betriebstemperatur), Derating 0,7 und 3 % Spannungsfall-Planungsgrenze.',
    'Leitungslängen in der Tabelle sind einfache Strecken; das Modell verdoppelt sie intern für Hin- und Rückleitung.',
    'Der geführte EBL-Umrüstungs-Assistent im Planer unterstützt sechs Werks-EBL-Modelle (Schaudt EBL 99/119/211/227, CBE DS300, Nordelettronica NE355) inklusive Trennrelais- und Shunt-Prüfungen (TOPO-007/TOPO-008); physische Stecker-Pinbelegungen und interne Brücken folgen weiterhin dem Herstellerhandbuch.',
  ],
  limits: [
    'Herstellerspezifische Pinbelegungen, D+-Eingänge und interne Brücken einzelner EBL-Baureihen (Schaudt, CBE, Nordelettronica, Lippert) ersetzt diese Seite nicht — maßgeblich ist immer das jeweilige Werkshandbuch.',
    'Errichtung, Änderung und Prüfung von 230-V-Kreisen (Landstrom, EBL-Netzeingang, Wechselrichter, Netzvorrangschaltung) gehören ausschließlich in die Hände einer Elektrofachkraft nach DIN VDE 0100-721.',
  ],
};
