/**
 * lib/seo/content/mercedes-sprinter.ts — Fahrzeug-Leitfaden `/camper-elektrik/mercedes-sprinter/`.
 *
 * Alle Innenmaße, Dachflächen und Planungs-Leitungslängen für Mercedes-Benz Sprinter
 * (906/907, L1 bis L4) werden direkt aus `lib/vehicleTemplates.ts`,
 * `lib/vehicleCableLengths.ts` und `lib/cableSizing.ts` berechnet — keine
 * doppelt gepflegten Tabellenwerte.
 */

import { sizeCable } from '@/lib/cableSizing';
import { FUSE_MAX_UNPROTECTED_LENGTH_M } from '@/lib/electrical';
import { estimateVehicleCableLengths } from '@/lib/vehicleCableLengths';
import { vehicleTemplates } from '@/lib/vehicleTemplates';

import type { SeoPageContent } from '../types';

const de = (value: number, digits = 1): string => value.toFixed(digits).replace('.', ',');

const SPRINTER_TEMPLATES = vehicleTemplates.filter((vehicle) => vehicle.id.startsWith('sprinter-'));

const SPRINTER_DIMENSION_ROWS = SPRINTER_TEMPLATES.map((vehicle) => [
  vehicle.version,
  `${de(vehicle.length, 2)} m`,
  `${de(vehicle.width, 2)} m`,
  `${de(vehicle.height, 2)} m`,
  `${de(vehicle.roofLength, 2)} × ${de(vehicle.roofWidth, 2)} m`,
]);

const SPRINTER_CABLE_ROWS = SPRINTER_TEMPLATES.map((vehicle) => {
  const lengths = estimateVehicleCableLengths(vehicle);
  const booster30 = sizeCable(30, lengths.starterToBooster);
  const booster50 = sizeCable(50, lengths.starterToBooster);
  return [
    vehicle.version,
    `${de(lengths.starterToBooster)} m`,
    `${de(lengths.solarToMppt)} m`,
    `${de(lengths.shoreToCharger)} m`,
    `${de(lengths.consumerRun)} m`,
    `${de(booster30.crossSectionMm2)} / ${de(booster50.crossSectionMm2)} mm²`,
  ];
});

const L2_TEMPLATE = SPRINTER_TEMPLATES.find((vehicle) => vehicle.id === 'sprinter-l2')!;
const L2_LENGTHS = estimateVehicleCableLengths(L2_TEMPLATE);
const L2_BOOSTER_30 = sizeCable(30, L2_LENGTHS.starterToBooster);
const L2_BOOSTER_50 = sizeCable(50, L2_LENGTHS.starterToBooster);

const L3_TEMPLATE = SPRINTER_TEMPLATES.find((vehicle) => vehicle.id === 'sprinter-l3')!;
const L3_LENGTHS = estimateVehicleCableLengths(L3_TEMPLATE);
const L3_BOOSTER_50 = sizeCable(50, L3_LENGTHS.starterToBooster);

const MAX_UNPROTECTED_CM = Math.round(FUSE_MAX_UNPROTECTED_LENGTH_M * 100);

export const MERCEDES_SPRINTER_CONTENT: SeoPageContent = {
  path: '/camper-elektrik/mercedes-sprinter/',
  slug: 'mercedes-sprinter',
  topicId: 'mercedes-sprinter',
  kind: 'cluster',
  title: 'Mercedes Sprinter Elektrik: Sitzkasten, EK1 & Kabel',
  absoluteTitle: true,
  description:
    'Mercedes Sprinter (906/907/VS30) Elektrik planen: Sitzkasten, EK1-Klemmleiste, PSM/D+, SAM-Modul, Lichtmaschine, Massepunkte & Leitungslängen L1–L4.',
  h1: 'Mercedes Sprinter Elektrik planen: Sitzkasten, EK1, PSM und Kabelwege',
  lead: 'Ob Mercedes-Benz Sprinter 906 (NCV3) oder 907/910 (VS30): Beim Elektrik-Ausbau entscheiden fahrzeugspezifische Schnittstellen über einen sauberen Plan. Wo findet die LiFePO4-Aufbaubatterie im Sitzkasten oder Aufbau Platz, wie nutzt man die EK1-Klemmleiste und das PSM für das D+-Signal, worauf muss man bei Lichtmaschine, SAM-Steuergerät, Massepunkten und Drehkonsolen achten — und welche Kabelquerschnitte fordern L1 bis L4? Dieser Leitfaden bündelt die Praxisdaten aus den Fahrzeugvorlagen.',
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.7,
  contentRevision: '2026-12',
  sections: [
    {
      id: 'sitzkasten-batterie',
      heading: 'Sitzkasten und Batterieplatz im Sprinter 906, 907 und VS30',
      body: [
        'Die Starterbatterie sitzt beim Sprinter 906 und 907/VS30 gut geschützt im Bodenfach des Fahrerfußraums unter einer verschraubten Abdeckung. Im Fahrersitzkasten (Sitzkiste) konzentriert sich dagegen die Fahrzeugelektrik — dort sitzen Sicherungsträger, Relais, optional die EK1-Aufbauhersteller-Klemmleiste und bei entsprechender Ausstattung das Parametrierbare Sondermodul (PSM).',
        'Für eine kleine Aufbaubatterie (z. B. 100 Ah im kompakten DIN-Gehäuse) oder den Ladebooster wird häufig der Beifahrer-Sitzkasten genutzt, sofern dort keine werkseitige Zusatzbatterie (Code E28) oder der Beifahrer-Schwingsitz den Bauraum einschränkt. Wer eine größere LiFePO4-Bank (200 bis 400 Ah) samt Wechselrichter plant, weicht meist in einen eigenen Technikschrank über dem Hinterradkasten aus — dann zählen die längeren Haupttrassen aus der Tabelle unten.',
      ],
      list: {
        items: [
          'Bauhöhe bei Drehkonsolen prüfen: Niedrige Sitzkästen (Code S87/S88 für Drehsitze ab Werk) reduzieren die verfügbare Innenhöhe deutlich. Vor dem Kauf einer Untersitz-LiFePO4 immer die lichte Höhe inklusive Polklemmen, Polabdeckung und Drehmechanik messen.',
          'Werkseitige Zusatzbatterie (E28): Beim Sprinter 906 saß die optionale Zweitbatterie teils im Motorraum, beim 907/VS30 in der Regel unter dem Beifahrersitz. Bei einer Umrüstung auf LiFePO4 das Werks-Trennrelais stilllegen und durch einen geregelten DC-DC-Ladebooster ersetzen.',
          'Polnahe Absicherung: Die Hauptsicherung der Aufbaubatterie gehört unmittelbar an den Pluspol (Planungsvorgabe im 12V-Planer maximal ' +
            `${MAX_UNPROTECTED_CM} cm ungeschützte Leitung). Ein MRBF-Polsicherungshalter oder ein kompakter Mega-/Class-T-Halter direkt an der Batterie verhindert ungeschützte Abschnitte im engen Sitzkasten.`,
        ],
      },
      links: [
        {
          href: '/camper-elektrik/lifepo4/',
          label: 'LiFePO4-Batterie im Camper richtig dimensionieren',
          description: 'Entladetiefe, BMS-Stromgrenzen und Kälteschutz für den Sprinter-Ausbau.',
        },
        {
          href: '/camper-elektrik/sicherungen/',
          label: 'Hauptsicherung und Polabstand auslegen',
          description: 'Warum Abschaltvermögen (MRBF/Class T) und Sicherungsabstand entscheidend sind.',
        },
      ],
    },
    {
      id: 'masse-leitungslangen-sprinter',
      heading: 'Innenmaße, Dachfläche und Leitungslängen (L1 bis L4)',
      body: [
        'Vom kompakten L1 bis zum extralangen L4 verdoppelt sich die Laderaumlänge im Sprinter beinahe — entsprechend stark steigen die einfachen Leitungslängen zwischen Starterbatterie im Fahrerfußraum, Ladebooster im Technikschrank, Solarmodulen auf dem Dach und Verbrauchern im Heck.',
        `Die folgenden beiden Tabellen stammen direkt aus den Sprinter-Fahrzeugvorlagen (906/907) und dem Leitungslängen-Modell des 12V-Planers. Im Sprinter ${L2_TEMPLATE.version} (${de(L2_TEMPLATE.length, 2)} m Innenlänge) rechnet das Modell mit ${de(L2_LENGTHS.starterToBooster)} m einfacher Strecke zwischen Starterbatterie und Ladebooster — das erfordert bei 30 A einen Querschnitt von ${de(L2_BOOSTER_30.crossSectionMm2)} mm² und bei 50 A bereits ${de(L2_BOOSTER_50.crossSectionMm2)} mm². Im ${L3_TEMPLATE.version} (${de(L3_LENGTHS.starterToBooster)} m) fordert ein 50-A-Booster ${de(L3_BOOSTER_50.crossSectionMm2)} mm².`,
      ],
      table: {
        caption: 'Innen- und nutzbare Dachmaße Mercedes-Benz Sprinter 906/907 (Fahrzeugvorlagen)',
        head: ['Variante', 'Innenlänge', 'Innenbreite', 'Innenhöhe', 'Nutzbare Dachfläche'],
        rows: SPRINTER_DIMENSION_ROWS,
        note: 'Die nutzbare Dachbreite von 1,35 m berücksichtigt die gewölbte Dachkontur und Dachsicken des Sprinters. Im Dach-Planer lassen sich Solarmodule und Dachluken direkt auf allen vier Varianten anordnen.',
      },
      links: [
        {
          href: '/tools/dach/',
          label: 'Solarbelegung für Sprinter L1–L4 im Dach-Planer prüfen',
          description: 'Sprinter 906/907 L1 bis L4 direkt mit Solarmodulen und Dachluken planen.',
        },
        {
          href: '/planer/?template=kastenwagen',
          label: 'Kastenwagen-Schaltplan im 12V-Planer öffnen',
          description:
            '100 Ah LiFePO4, 200 W Solar, 30-A-Booster und Wechselrichter für den Sprinter anpassen.',
        },
      ],
    },
    {
      id: 'leitungstabelle-sprinter',
      heading: 'Planungs-Leitungslängen und Booster-Querschnitt (L1–L4)',
      body: [
        'Alle Längen sind einfache Strecken in Metern; das Berechnungsmodell berücksichtigt intern Hin- und Rückleitung (Faktor 2) bei 12 V Systemspannung, 3 % zulässigem Spannungsfall und Derating 0,7 nach DIN VDE 0298-4.',
      ],
      table: {
        caption: 'Planungs-Leitungslängen und Booster-Querschnitt (30 A / 50 A bei 12 V) für Sprinter L1–L4',
        head: [
          'Variante',
          'Starter → Booster',
          'Solar → MPPT',
          'Landstrom → Lader',
          'Verbraucher-Abzweig',
          'Booster-Kabel (30 A / 50 A)',
        ],
        rows: SPRINTER_CABLE_ROWS,
        note: 'Gerechnet für die modellierte Haupttrasse (Technikschrank im Aufbau). Sitzt der Ladebooster direkt im Beifahrer-Sitzkasten, verkürzt sich die Strecke Starter → Booster auf etwa 1,8 bis 2,5 m — dafür zählt immer die tatsächlich gemessene einfache Länge.',
      },
      links: [
        {
          href: '/camper-elektrik/kabelquerschnitt/',
          label: 'Kabelquerschnitt für eigene Sprinter-Strecken berechnen',
          description: 'Strom, gemessene Leitungslänge und Spannungsfall direkt prüfen.',
        },
      ],
    },
    {
      id: 'ek1-psm-dplus',
      heading: 'EK1-Klemmleiste, PSM und D+-Signal richtig abgreifen',
      body: [
        'Mercedes bietet ab Werk mit dem Ausstattungscode EK1 eine dreipolige Klemmleiste für Aufbauhersteller im Fahrersitzkasten an. Sie stellt übersichtlich drei abgesicherte Abgriffe bereit: Klemme D+ (Generator läuft, typischerweise mit 10 A abgesichert — ideal als reines Steuersignal für den Ladebooster), Klemme 30 (Dauerplus, typischerweise 25 A) und Klemme 15 (Zündungsplus, typischerweise 15 A).',
        'Wichtig für den Ladebooster: Die EK1-Klemme 30 darf niemals als Leistungszuleitung für einen 30-A- oder 50-A-Ladebooster missbraucht werden — sie ist nur für kleinere Verbraucher ausgelegt. Die eigentliche Hochstrom-Zuleitung des Boosters kommt über eine eigene, passend dimensionierte Sicherung direkt vom Vorsicherungsblock der Starterbatterie (bzw. dem freien Hochstrom-Abgang am Sicherungsträger im Fahrersitzkasten).',
      ],
      list: {
        items: [
          'D+ ohne EK1-Klemmleiste: Fehlt Code EK1, bietet sich ein spannungsgesteuerter Ladebooster mit Motorlauferkennung oder ein programmierter Ausgang des Parametrierbaren Sondermoduls (PSM, Code ED5/ED8) an. Beim VS30 (907) das D+-Signal vor dem Anschluss immer mit dem Multimeter bei laufendem und stehendem Motor verifizieren.',
          'PSM und Aufbaurichtlinien: Über das PSM lassen sich beim Sprinter (906 und 907) kundenspezifische Signale wie Motorlauf, Handbremse oder Unterspannungsschutz sauber herausführen, ohne in den Fahrzeug-CAN-Bus einzugreifen.',
          'Keine Stromdiebe an Fahrzeugkabelbäumen: Abgriffe an werksseitigen Steuerleitungen über Schneidklemmen führen im Sprinter häufig zu Übergangswiderständen und schwer auffindbaren Steuergeräte-Fehlern.',
        ],
      },
      links: [
        {
          href: '/camper-elektrik/ladebooster/',
          label: 'Ladebooster 30 A, 50 A oder 60 A auslegen',
          description: 'Euro-6-Lichtmaschine, D+-Steuerung und Kabelquerschnitte im Vergleich.',
        },
      ],
    },
    {
      id: 'lichtmaschine-sam-modul',
      heading: 'Lichtmaschine, Leistungsreserve und SAM-Steuergerät (VS30)',
      body: [
        'Je nach Motorisierung und Ausstattung verbaut Mercedes im Sprinter Lichtmaschinen zwischen 180 A und 250 A (bei älteren NCV3/906 teils 180 A, häufig auf 220 A nachgerüstet; beim 907/VS30 teils 200 A bis 250 A als Sonderausstattung). Da Fahrzeugsysteme wie elektrische Servolenkung, Kühlerlüfter, Beleuchtung und ggf. Sitz- oder Frontscheibenheizung erheblichen Strom ziehen, sollte ein Ladebooster nicht an der absoluten Nennleistungsgrenze der Lichtmaschine betrieben werden — im Praxisbetrieb gelten 30 bis 50 A (bei 220–250-A-Generator bis 60 A mit Temperaturüberwachung) als betriebssichere Größenordnung.',
        'Besondere Vorsicht verlangt das SAM-Steuergerät (Signal-Erfassungs- und Ansteuerungsmodul) im Fahrerfußraum links beim Sprinter 907/VS30: Es überwacht zahlreiche Fahrzeugstromkreise und reagiert empfindlich auf Spannungsspitzen, nicht sauber getrennte Massepfade oder falsche Eingriffe in Serien-Sicherungsplätze. In DACH-Sprinter-Foren wird zudem regelmäßig vor Feuchtigkeitseintritt über undichte Frontscheiben- oder Spritzwand-Durchführungen im Bereich des SAM gewarnt — jede nachgerüstete Kabeldurchführung muss dauerhaft wasserdicht ausgeführt sein.',
      ],
      callout: {
        tone: 'info',
        text: 'Vor Arbeiten am Fahrersitzkasten oder am Sicherungsblock des Sprinter 907/VS30 immer die Haupt-Trennstecker- bzw. Batterietrennstelle im Fahrerfußraum öffnen (nach Wartezeit für die Busruhe der Steuergeräte), damit das SAM-Modul und die Airbag-Steuerung keine Fehler im Fehlerspeicher ablegen.',
      },
    },
    {
      id: 'massepunkte-drehkonsole-landstrom',
      heading: 'Massepunkte, Drehkonsole und 230-V-Landstrom',
      body: [
        'Im Sprinter stehen mehrere werkseitige Massepunkte (u. a. im Fahrersitzkasten, im Beifahrersitzkasten und im Bereich der A- bzw. B-Säulen) als verschraubte Massebolzen zur Verfügung. Bei Euro-6-Modellen mit Batteriesensor am Minuspol der Starterbatterie darf die Masse-Rückleitung der Aufbauelektrik niemals direkt an den Starterbatterie-Pol vor dem Sensor geklemmt werden — sondern immer an einen offiziellen Chassis-Massepunkt hinter dem Sensor oder über eine voll dimensionierte Rückleitung an die gemeinsame Aufbau-Sammelschiene.',
        'Bei nachgerüsteten Drehkonsolen auf Fahrer- und Beifahrersitz müssen alle Leitungen, die durch die zentrale Drehöffnung laufen (Sitzbelegung, Airbag-Leitung ab Werk sowie ggf. nachgeführte Steuerleitungen), knickfrei, mit großzügiger Biegeschlaufe, Wellrohr-Scheuerschutz und beidseitiger Zugentlastung verlegt werden. Leistungsleitungen mit großen Querschnitten (Booster, Wechselrichter) gehören nicht durch den beweglichen Drehteller, sondern fest verlegt unterhalb der Konsole.',
      ],
      callout: {
        tone: 'warning',
        text: 'Die 230-V-Landstromanlage (CEE-Einspeisung, zweipoliger FI-Schutzschalter 30 mA, Leitungsschutzschalter, Schutzleiter/Potentialausgleich zur Sprinter-Karosserie und Erstprüfung nach DIN VDE 0100-600 sowie DIN VDE 0100-721) darf ausschließlich von einer Elektrofachkraft errichtet und abgenommen werden.',
      },
      links: [
        {
          href: '/camper-elektrik/230v/',
          label: '230-V-Landstrom im Camper normgerecht planen',
          description: 'FI-Schutz, Schutzleiterquerschnitt und Prüfumfang nach DIN VDE 0100-721.',
        },
        {
          href: '/tools/heizung/',
          label: 'Heizlast für deinen Sprinter L1–L4 berechnen',
          description: 'Standheizungsleistung direkt aus den Sprinter-Innenmaßen ermitteln.',
        },
      ],
    },
  ],
  faq: [
    {
      question:
        'Kann ich einen 30-A- oder 50-A-Ladebooster direkt an die EK1-Klemmleiste im Sprinter anschließen?',
      answer:
        'Nein. Die EK1-Klemmleiste im Fahrersitzkasten liefert ein ideales D+-Steuersignal (typisch 10 A abgesichert), aber Klemme 30 ist meist nur mit 25 A abgesichert und nicht für den Dauerstrom eines 30-A- oder 50-A-Ladeboosters ausgelegt. Die Leistungsleitung kommt über eine eigene Sicherung direkt vom Starterbatterie-Vorsicherungsblock.',
    },
    {
      question: 'Welcher Kabelquerschnitt passt für einen Ladebooster im Mercedes Sprinter L2 oder L3?',
      answer: `Im Sprinter ${L2_TEMPLATE.version} rechnet das Leitungsmodell für die Haupttrasse in den Aufbau mit ${de(L2_LENGTHS.starterToBooster)} m einfacher Länge — das ergibt ${de(L2_BOOSTER_30.crossSectionMm2)} mm² bei 30 A und ${de(L2_BOOSTER_50.crossSectionMm2)} mm² bei 50 A. Im ${L3_TEMPLATE.version} (${de(L3_LENGTHS.starterToBooster)} m) fordert ein 50-A-Booster ${de(L3_BOOSTER_50.crossSectionMm2)} mm². Bei Montage des Boosters direkt im Sitzkasten zählt die tatsächlich gemessene, kürzere Strecke.`,
    },
    {
      question: 'Worauf muss ich beim Sprinter VS30 (907) wegen des SAM-Steuergeräts achten?',
      answer:
        'Das SAM-Modul sitzt im Fahrerfußraum links und reagiert empfindlich auf Feuchtigkeit, Spannungsspitzen und unzulässige Abgriffe am Fahrzeugkabelbaum. Vor Arbeiten immer Busruhe abwarten und die Batterietrennstelle öffnen, keine Stromdiebe verwenden und alle Spritzwand-Durchführungen wasserdicht abdichten.',
    },
    {
      question: 'Wo liegen geeignete Massepunkte im Mercedes Sprinter?',
      answer:
        'Werkseitige verschraubte Massebolzen sitzen unter anderem im Fahrer- und Beifahrersitzkasten sowie im Bereich der A- und B-Säulen. Bei Euro-6-Fahrzeugen mit Batteriesensor gehört die Aufbaumasse immer an einen Chassis-Massepunkt hinter dem Sensor — niemals direkt an den Batteriepol vor dem Sensor.',
    },
  ],
  related: [
    { href: '/camper-elektrik/', label: 'Camper-Elektrik planen — Überblick' },
    {
      href: '/camper-elektrik/ladebooster/',
      label: 'Ladebooster im Camper auslegen',
      description: '30 A, 50 A oder 60 A, Euro-6-Steuerung und Kabelbemessung.',
    },
    {
      href: '/camper-elektrik/fiat-ducato/',
      label: 'Fiat Ducato Elektrik planen',
      description: 'Vergleich zu Ducato, Boxer & Jumper: Sitzkonsole, D+ und L1–L4.',
    },
    {
      href: '/camper-elektrik/ford-transit-crafter/',
      label: 'Ford Transit, VW Crafter & MAN TGE Elektrik',
      description: 'Euro-6d-Temp-Laden, CBE DS300-TR, CAN-Bus-Ruhestrom und Booster.',
    },
    {
      href: '/camper-elektrik/vw-t6/',
      label: 'VW T6 & T6.1 Elektrik planen',
      description: 'Zweitbatterie unter dem Fahrersitz, Landstrom-Einführung und SmartShunt.',
    },
    { href: '/planer/?template=kastenwagen', label: 'Kastenwagen-Schaltplan im 12V-Planer öffnen' },
    { href: '/tools/dach/', label: 'Dach-Planer für Mercedes Sprinter' },
  ],
  sources: [
    {
      label: 'Fahrzeugvorlagen und Leitungsmodell im 12V-Planer',
      detail:
        'Innenmaße, nutzbare Dachflächen (Sprinter 906/907 L1 bis L4) sowie Planungs-Leitungslängen und Kabelquerschnitte stammen unmittelbar aus demselben Rechenmodell wie der Schaltplan-, Dach- und Heizlast-Planer.',
    },
    {
      label: 'DIN VDE 0298-4, DIN VDE 0100-600 & DIN VDE 0100-721',
      detail:
        'Strombelastbarkeit (Verlegeart B2, Derating 0,7 als Modellannahme), 3 % Spannungsfall-Planungsgrenze, Erstprüfung sowie Schutzanforderungen für Caravans und Motorcaravans.',
      normId: ['din-vde-0298-4', 'din-vde-0100-600', 'din-vde-0100-721'],
    },
    {
      label: 'Praxisfragen aus dem Sprinter-Forum (DACH)',
      detail:
        'Wiederkehrende Ausbaufragen zu Sprinter 906 (NCV3) und 907/VS30: EK1-Klemmleiste, PSM/D+, Lichtmaschinen-Upgrade (180 A auf 220 A), SAM-Steuergerät, Massepunkte und Drehkonsole.',
    },
  ],
  assumptions: [
    'Die Leitungslängen in der Tabelle sind Planungs-Schätzwerte aus Innenlänge und Innenbreite für einen Technikschrank im Aufbau; kürzere Wege im Sitzkasten sind am Fahrzeug nachzumessen.',
    'Querschnitte gelten für 12 V Nennspannung, 3 % zulässigen Spannungsfall und Derating 0,7.',
  ],
  limits: [
    'Belegung der EK1-Klemmleiste, PSM-Programmierung und Sicherungsträger unterscheiden sich zwischen Sprinter 906 (NCV3) und 907/910 (VS30) sowie je nach Ausstattungscode — vor dem Anschluss immer mit den Aufbaurichtlinien und dem Multimeter am Fahrzeug prüfen.',
    'Errichtung und Abnahme jeder 230-V-Anlage gehören ausschließlich in die Hände einer Elektrofachkraft.',
  ],
};
