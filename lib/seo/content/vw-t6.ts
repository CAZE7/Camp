/**
 * lib/seo/content/vw-t6.ts — Fahrzeug-Leitfaden `/camper-elektrik/vw-t6/`.
 *
 * Alle Innenmaße, Dachflächen und Planungs-Leitungslängen für VW T6 und T6.1
 * (kurzer und langer Radstand, KR und LR) werden direkt aus
 * `lib/vehicleTemplates.ts`, `lib/vehicleCableLengths.ts` und
 * `lib/cableSizing.ts` berechnet — keine doppelt gepflegten Tabellenwerte.
 */

import { sizeCable } from '@/lib/cableSizing';
import { FUSE_MAX_UNPROTECTED_LENGTH_M } from '@/lib/electrical';
import { estimateVehicleCableLengths } from '@/lib/vehicleCableLengths';
import { vehicleTemplates } from '@/lib/vehicleTemplates';

import type { SeoPageContent } from '../types';

const de = (value: number, digits = 1): string => value.toFixed(digits).replace('.', ',');

const T6_TEMPLATES = vehicleTemplates.filter((vehicle) => vehicle.id.startsWith('vw-t6-'));

const T6_DIMENSION_ROWS = T6_TEMPLATES.map((vehicle) => [
  vehicle.version,
  `${de(vehicle.length, 2)} m`,
  `${de(vehicle.width, 2)} m`,
  `${de(vehicle.height, 2)} m`,
  `${de(vehicle.roofLength, 2)} × ${de(vehicle.roofWidth, 2)} m`,
]);

const T6_CABLE_ROWS = T6_TEMPLATES.map((vehicle) => {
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

const KR_TEMPLATE = T6_TEMPLATES.find((vehicle) => vehicle.id === 'vw-t6-kr')!;
const KR_LENGTHS = estimateVehicleCableLengths(KR_TEMPLATE);
const KR_BOOSTER_30 = sizeCable(30, KR_LENGTHS.starterToBooster);

const LR_TEMPLATE = T6_TEMPLATES.find((vehicle) => vehicle.id === 'vw-t6-lr')!;
const LR_LENGTHS = estimateVehicleCableLengths(LR_TEMPLATE);
const LR_BOOSTER_30 = sizeCable(30, LR_LENGTHS.starterToBooster);

const MAX_UNPROTECTED_CM = Math.round(FUSE_MAX_UNPROTECTED_LENGTH_M * 100);

export const VW_T6_CONTENT: SeoPageContent = {
  path: '/camper-elektrik/vw-t6/',
  slug: 'vw-t6',
  topicId: 'vw-t6',
  kind: 'cluster',
  title: 'VW T6 & T6.1 Elektrik: Zweitbatterie, Landstrom & Kabel',
  absoluteTitle: true,
  description:
    'VW T6 und T6.1 Elektrik planen: Zweitbatterie unter dem Fahrersitz, Landstrom- und CTEK-Kabeleinführung, SmartShunt, Euro-6-Ladebooster und Maße KR/LR.',
  h1: 'VW T6 und T6.1 Elektrik planen: Zweitbatterie, Kabeleinführung und Landstrom',
  lead: 'Im VW T6 und T6.1 entscheidet jeder Zentimeter unter dem Fahrersitz: Welche Zweitbatterie passt trotz Drehkonsole in die Sitzkiste, wie gelangen Landstrom- oder CTEK-Ladekabel sauber vom Motorraum in den Innenraum, wohin gehört ein SmartShunt und warum reicht das Werks-Trennrelais bei Euro-6-Rekuperation für LiFePO4 nicht aus? Dieser Leitfaden bündelt die fahrzeugspezifischen Maße, Kabelwege und Besonderheiten für kurzen (KR) und langen Radstand (LR).',
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.7,
  contentRevision: '2026-12',
  sections: [
    {
      id: 'zweitbatterie-fahrersitz',
      heading: 'Zweitbatterie unter dem Fahrersitz: Maße und Einbau',
      body: [
        'Die Fahrersitzkiste ist im VW T6 und T6.1 der vorgesehene Platz für die Zweitbatterie. Ohne Drehkonsole passt klassischerweise eine Batterie im Format DIN H7/L4 (ca. 315 × 175 × 190 mm) in die originale Halteplatte; bei verbauter Drehkonsole oder tiefer sitzender Sitzschiene schrumpft der nutzbare Raum teils auf DIN H6 (ca. 278 × 175 × 190 mm) oder spezielle Untersitz-LiFePO4-Gehäuse mit 175–190 mm Gesamthöhe.',
        'Entscheidend für den Alltag mit Kompressor-Kühlbox, Standheizung und USB-Dosen: Alle Aufbauverbraucher gehören über einen eigenen Sicherungskasten an die Zweitbatterie — niemals dauerhaft an die Starterbatterie im Motorraum. Die Hauptsicherung sitzt direkt am Pluspol der Zweitbatterie (Planungsvorgabe im 12V-Planer maximal ' +
          `${MAX_UNPROTECTED_CM} cm ungeschützte Leitung).`,
      ],
      list: {
        items: [
          'Mechanische Befestigung: Die Zweitbatterie muss über die originale Bodenleiste mit Haltebügel oder ein geprüftes Spannband fest mit der Konsole verschraubt sein — lose eingeklemmte Batterien sind bei einem Unfall ein Sicherheitsrisiko und ein Mangel bei der Hauptuntersuchung.',
          'Polabdeckung gegen die Sitzschiene: Zwischen Batteriepolen und der Unterseite der Drehkonsole bleiben oft nur wenige Millimeter. Immer isolierte Polabdeckungen und flach bauende Rohrkabelschuhe oder einen kompakten MRBF-Polsicherungshalter verwenden.',
          'Kompressor-Kühlbox richtig anschließen: Eine 12-V-Kühlbox zieht im Anlaufmoment 6 bis 8 A und schaltet bei zu großem Spannungsabfall am Unterspannungsschutz ab. Eine eigene, kurz gehaltene Zuleitung mit 4,0 oder 6,0 mm² ab dem Sicherungskasten unter dem Fahrersitz verhindert Fehlabschaltungen.',
        ],
      },
      links: [
        {
          href: '/planer/?template=wochenende',
          label: 'Wochenend-Camper-Schaltplan im 12V-Planer öffnen',
          description: 'Kompaktes Bulli-Setup mit Zweitbatterie, Sicherungskasten, LED, USB und Kühlbox.',
        },
        {
          href: '/camper-elektrik/lifepo4/',
          label: 'LiFePO4 im Camper auslegen',
          description: 'Warum eine 100-Ah-LiFePO4 eine deutlich schwerere AGM unter dem Sitz ersetzt.',
        },
      ],
    },
    {
      id: 'masse-und-kabelwege',
      heading: 'Maße und Leitungslängen: Kurzer (KR) vs. Langer Radstand (LR)',
      body: [
        `Der kurze Radstand (${de(KR_TEMPLATE.length, 2)} m Innenlänge) und der lange Radstand (${de(LR_TEMPLATE.length, 2)} m Innenlänge) des VW T6/T6.1 unterscheiden sich um genau 40 cm im Laderaum — das wirkt sich sowohl auf die nutzbare Dachfläche für Solarmodule als auch auf die Leitungslängen zu Heckverbrauchern, Dachdurchführung und Ladebooster aus.`,
        `Die folgenden Werte werden direkt aus den Fahrzeugvorlagen und dem Leitungslängen-Modell des 12V-Planers abgeleitet. Für die Haupttrasse Starterbatterie → Ladebooster rechnet das Modell mit ${de(KR_LENGTHS.starterToBooster)} m im KR (${de(KR_BOOSTER_30.crossSectionMm2)} mm² bei 30 A) und ${de(LR_LENGTHS.starterToBooster)} m im LR (${de(LR_BOOSTER_30.crossSectionMm2)} mm² bei 30 A).`,
      ],
      table: {
        caption: 'Innen- und nutzbare Dachmaße VW T6 / T6.1 Normaldach (Fahrzeugvorlagen)',
        head: ['Variante', 'Innenlänge', 'Innenbreite', 'Innenhöhe', 'Nutzbare Dachfläche'],
        rows: T6_DIMENSION_ROWS,
        note: 'Die Innenhöhe von 1,41 m gilt für das Normaldach (Flachdach). Bei Aufstelldach zählen Dachlast und Verlegung der Solarleitung über die hintere Dachkante bzw. Heckklappentülle zusätzlich.',
      },
      links: [
        {
          href: '/tools/dach/',
          label: 'Solarbelegung für VW T6/T6.1 im Dach-Planer prüfen',
          description: 'KR und LR direkt mit Modulen und Dachluken belegen.',
        },
        {
          href: '/tools/heizung/',
          label: 'Heizlast für VW T6 KR oder LR berechnen',
          description: 'Passende Standheizungsleistung für das kompakte Innenraumvolumen ermitteln.',
        },
      ],
    },
    {
      id: 'leitungstabelle-t6',
      heading: 'Planungs-Leitungslängen und Booster-Querschnitt im Bulli',
      body: [
        'Alle Angaben sind einfache Strecken in Metern bei 12 V Systemspannung. Das Modell verdoppelt die Länge intern für Hin- und Rückleitung und prüft 3 % Spannungsfall sowie die Strombelastbarkeit nach DIN VDE 0298-4 (Derating 0,7).',
      ],
      table: {
        caption: 'Planungs-Leitungslängen und Booster-Querschnitt (30 A / 50 A bei 12 V) für VW T6/T6.1',
        head: [
          'Variante',
          'Starter → Booster',
          'Solar → MPPT',
          'Landstrom → Lader',
          'Verbraucher-Abzweig',
          'Booster-Kabel (30 A / 50 A)',
        ],
        rows: T6_CABLE_ROWS,
        note: 'Sitzt der Ladebooster unmittelbar in der Fahrersitzkiste neben der Zweitbatterie, bleibt die Strecke Starterbatterie (Motorraum) → Fahrersitz meist bei 2,5 bis 3,0 m — exakt im Bereich der Tabelle.',
      },
      links: [
        {
          href: '/camper-elektrik/kabelquerschnitt/',
          label: 'Kabelquerschnitt für eigene Bulli-Strecken nachrechnen',
          description: 'Strom, Länge und Spannungsfall direkt für dein Setup prüfen.',
        },
      ],
    },
    {
      id: 'kabeleinfuehrung-landstrom',
      heading: 'Kabeleinführung in den Bulli: Landstrom, CTEK und Motorraum',
      body: [
        'Eine der häufigsten Praxisfragen im TX-Board betrifft den Weg des Stromkabels in den Innenraum — sei es für eine feste 230-V-Landstromeinspeisung oder für ein 230-V-Ladegerät (z. B. CTEK) zur Versorgung von Zweitbatterie und Kühlbox auf dem Campingplatz. Ein einfaches Einklemmen eines Verlängerungskabels in Tür- oder Heckklappendichtungen beschädigt auf Dauer Isolierung und Dichtung und ist für feste Anlagen unzulässig.',
        'Der bewährte Weg vom Motorraum unter den Fahrersitz führt über die werkseitigen Gummitüllen in der Spritzwand unterhalb der Starterbatterie (Zugang nach Ausbau der Starterbatterie und Batteriekonsole). Von dort verläuft die Leitung im Wellrohr unter dem Fahrerfußraum-Teppich direkt in die Fahrersitzkiste.',
      ],
      list: {
        items: [
          'Feste 230-V-Einspeisung: Häufig genutzt werden eine kompakte DEFA-MiniPlug-Buchse im Frontgrill bzw. Stoßfänger oder eine CEE-Einspeisung (IP44) im Motorraum bzw. an der Seitenwand. Dahinter folgen zwingend Zugentlastung, geschützte Verlegung in Wellrohr, FI-Schutzschalter (30 mA), Leitungsschutzschalter und Potentialausgleich an die Karosserie.',
          'Ladegerät (z. B. CTEK oder Victron Blue Smart) unter dem Sitz: Das Ladegerät sitzt belüftet in der Fahrer- oder Beifahrersitzkiste und lädt die Zweitbatterie mit kurzer, nahe am Pol abgesicherter 12-V-Leitung. Die Kühlbox läuft weiterhin auf 12 V über die Zweitbatterie, während das Ladegerät nachlädt.',
          'Keine Scheuerstellen: Jede Durchführung durch die Spritzwand muss mit intakter Gummitülle, Kantenschutz und Kabelbinder-Zugentlastung abgedichtet werden, damit kein Spritzwasser in den Fußraum gelangt.',
        ],
      },
      callout: {
        tone: 'warning',
        text: 'Alle 230-V-Arbeiten — von der Landstrom-Einspeisung über FI-Schutzschalter (30 mA) und Leitungsschutzschalter bis zur Erstprüfung nach DIN VDE 0100-600 und DIN VDE 0100-721 — dürfen ausschließlich durch eine Elektrofachkraft errichtet und abgenommen werden.',
      },
      links: [
        {
          href: '/camper-elektrik/230v/',
          label: '230-V-Landstrom im Camper richtig absichern',
          description: 'FI-Schutz, Schutzleiterquerschnitt und Prüfanforderungen im Überblick.',
        },
      ],
    },
    {
      id: 'smartshunt-und-werksbatterie',
      heading: 'SmartShunt, Massepunkt und Werks-Zweitbatterie (T6 vs. T6.1)',
      body: [
        'Um den Ladezustand (SoC) einer Zweitbatterie zuverlässig zu sehen, wird häufig ein Messwiderstand (z. B. Victron SmartShunt) direkt in der Fahrersitzkiste nachgerüstet. Die goldene Regel beim Anschluss: An der Batterieseite („Battery Minus“) des Shunts hängt ausschließlich der Minuspol der Zweitbatterie. Alle Verbraucher, Ladegeräte, der Ladebooster-Ausgang und die Verbindung zum Fahrzeug-Massepunkt unter dem Fahrersitz gehören auf die Lastseite („Load/System Minus“).',
        'Bei einem VW T6.1 mit werkseitiger Zweitbatterie ab Werk greift zusätzlich das Funktionssteuergerät (KFG) in das Energiemanagement ein und überwacht Lade- und Entladeströme über einen eigenen Sensor. Wer hier auf LiFePO4 umrüstet oder einen Ladebooster nachrüstet, prüft vorab, ob das werkseitige Trennrelais (J713 unter dem Fahrersitz) sauber stillgelegt und das KFG-Signal berücksichtigt wird, damit keine Fehlermeldungen oder unbemerkte Entladungen entstehen.',
      ],
      list: {
        items: [
          'Massepunkt unter dem Fahrersitz: In der Fahrersitzkiste befindet sich ab Werk ein verschraubter Massebolzen. Die Verbindung von der Lastseite des SmartShunts dorthin muss denselben Querschnitt tragen wie die stärkste Plusleitung.',
          'Keine „wilden“ Karosserie-Massen an der Batterie: Schließt man ein Ladegerät oder eine Kühlbox direkt am Batterie-Minuspol vor dem SmartShunt an, zählt der Shunt diesen Strom nicht mit — die Prozentanzeige driftet dann dauerhaft ab.',
        ],
      },
    },
    {
      id: 'euro6-rekuperation-booster',
      heading: 'Euro-6-Rekuperation, Trennrelais und Ladebooster im T6/T6.1',
      body: [
        'VW T6 und T6.1 mit BlueMotion-Technologie (Euro 6) regeln die Lichtmaschine stark lastabhängig: Im Schubbetrieb steigt die Spannung zur Rekuperation auf rund 14,8 V, bei gleichmäßiger Autobahnfahrt fällt sie auf etwa 12,2 bis 12,5 V ab. Ein einfaches Trennrelais lädt eine LiFePO4-Zweitbatterie unter diesen Bedingungen kaum zuverlässig — und bei voller LiFePO4-Ruhespannung (~13,3 V) kann während der Fahrt sogar Strom aus der Zweitbatterie zurück Richtung Starterbatterie fließen.',
        'Ein DC-DC-Ladebooster (im Bulli typischerweise 25 bis 30 A für 100-Ah-LiFePO4) ersetzt das Trennrelais in der Fahrersitzkiste. Er begrenzt den Ladestrom sauber, hebt die abgesenkte Euro-6-Spannung auf die passende Kennlinie an und sperrt Rückströme. Beide Seiten der Booster-Leitung — am Pluspol der Starterbatterie im Motorraum und am Pluspol der Zweitbatterie unter dem Fahrersitz — erhalten jeweils eine eigene, polnahe Sicherung passend zum Leitungsquerschnitt.',
      ],
      links: [
        {
          href: '/camper-elektrik/ladebooster/',
          label: 'Ladebooster für Euro-6-Fahrzeuge auslegen',
          description: 'Trennrelais vs. DC-DC-Booster, D+-Steuerung und Kabelquerschnitte.',
        },
        {
          href: '/camper-elektrik/fiat-ducato/',
          label: 'Vergleich: Fiat Ducato Elektrik planen',
          description: 'Wie sich Kastenwagen-Sitzkonsole und Kabelwege beim Ducato unterscheiden.',
        },
      ],
    },
  ],
  faq: [
    {
      question: 'Wie groß darf die Zweitbatterie unter dem Fahrersitz im VW T6 / T6.1 sein?',
      answer:
        'In die originale Fahrersitzkiste ohne Drehkonsole passt üblicherweise eine Batterie im Format DIN H7/L4 (ca. 315 × 175 × 190 mm). Mit nachgerüsteter Drehkonsole verringert sich die nutzbare Länge oder Höhe je nach Hersteller, sodass oft DIN H6 (ca. 278 mm Länge) oder flache Untersitz-LiFePO4-Gehäuse mit maximal 190 mm Höhe inklusive Polabdeckung nötig sind.',
    },
    {
      question: 'Wie führe ich ein Landstrom- oder CTEK-Kabel sauber in den VW T6?',
      answer:
        'Der saubere Weg führt vom Motorraum über die werkseitigen Gummitüllen in der Spritzwand unterhalb der Starterbatterie in den Fahrerfußraum und von dort im Wellrohr unter dem Teppich in die Fahrersitzkiste. Feste 230-V-Einspeisungen (z. B. DEFA oder CEE mit FI 30 mA und Schutzleiter) müssen von einer Elektrofachkraft errichtet und geprüft werden.',
    },
    {
      question: 'Wo wird ein SmartShunt im VW T6 angeschlossen?',
      answer:
        'Der SmartShunt sitzt direkt neben der Zweitbatterie unter dem Fahrersitz. An der Batterieseite des Shunts darf nur der Minuspol der Zweitbatterie angeschlossen sein; alle Verbraucher, Ladegeräte, Booster-Masse und die Leitung zum Fahrzeug-Massepunkt gehören auf die Lastseite des Shunts.',
    },
    {
      question: 'Reicht das originale Trennrelais im VW T6/T6.1 für eine LiFePO4-Zweitbatterie?',
      answer:
        'In der Regel nein: Durch die Euro-6-Lichtmaschinensteuerung mit Rekuperation fällt die Bordnetzspannung während der Fahrt oft unter die Ruhespannung der LiFePO4-Batterie. Ein DC-DC-Ladebooster (z. B. 25 bis 30 A) sorgt für geregelte Ladung, passende Ladeschlussspannung und verhindert Rückströme.',
    },
  ],
  related: [
    { href: '/camper-elektrik/', label: 'Camper-Elektrik planen — Überblick' },
    {
      href: '/camper-elektrik/ladebooster/',
      label: 'Ladebooster im Camper auslegen',
      description: 'Trennrelais vs. Booster bei Euro 6, 30 A vs. 50 A und Kabeltabelle.',
    },
    {
      href: '/camper-elektrik/fiat-ducato/',
      label: 'Fiat Ducato Elektrik planen',
      description: 'Sitzkonsole, Leitungslängen L1–L4, D+ und EBL beim Kastenwagen.',
    },
    {
      href: '/camper-elektrik/mercedes-sprinter/',
      label: 'Mercedes Sprinter Elektrik planen',
      description: 'Sitzkasten, EK1-Klemmleiste, PSM/D+, SAM-Modul und Leitungslängen L1–L4.',
    },
    {
      href: '/camper-elektrik/ford-transit-crafter/',
      label: 'Ford Transit, VW Crafter & MAN TGE Elektrik',
      description: 'Euro 6d-Temp, CBE DS300-TR, L2H2/L3H3-Tabellen und CAN-Bus-Ruhestrom.',
    },
    { href: '/camper-elektrik/230v/', label: '230-V-Anlage im Camper' },
    { href: '/camper-elektrik/lifepo4/', label: 'LiFePO4 im Camper' },
    { href: '/planer/?template=wochenende', label: 'Wochenend-Camper im 12V-Planer öffnen' },
    { href: '/tools/dach/', label: 'Dach-Planer für VW T6/T6.1' },
  ],
  sources: [
    {
      label: 'Fahrzeugvorlagen und Leitungsmodell im 12V-Planer',
      detail:
        'Innenmaße, nutzbare Dachflächen (VW T6/T6.1 KR und LR) sowie Planungs-Leitungslängen und Kabelquerschnitte stammen direkt aus demselben Modell wie der Schaltplan-, Dach- und Heizlast-Planer.',
    },
    {
      label: 'DIN VDE 0298-4, DIN VDE 0100-600 & DIN VDE 0100-721',
      detail:
        'Strombelastbarkeit (Verlegeart B2, Derating 0,7 als Modellannahme), 3 % Spannungsfall-Planungsgrenze, Erstprüfung sowie Anforderungen an Caravans und Motorcaravans.',
      normId: ['din-vde-0298-4', 'din-vde-0100-600', 'din-vde-0100-721'],
    },
    {
      label: 'Praxisfragen aus dem TX-Board',
      detail:
        'Auswertung wiederkehrender T6/T6.1-Elektrikfragen (u. a. TX-Board-Threads zu Zweitbatterie, Kühlbox-Versorgung, Landstrom-/CTEK-Einführung und SmartShunt-Einbau unter dem Fahrersitz).',
    },
  ],
  assumptions: [
    'Die Innen- und Dachmaße bilden den VW T6/T6.1 Kastenwagen mit Normaldach (KR 2,57 m / LR 2,97 m) ab; bei Hochdach oder Aufstelldach weichen Innenhöhe und Dachbelegung ab.',
    'Querschnitte gelten für 12 V Systemspannung, 3 % Planungsgrenze beim Spannungsfall und Derating 0,7.',
  ],
  limits: [
    'Belegung von Sicherungsträgern unter dem Fahrersitz und KFG-Varianten (T6 vs. T6.1) unterscheiden sich je nach Ausstattung ab Werk — vor Eingriffen Schaltplan und Sicherungsbelegung des eigenen Fahrzeugs prüfen.',
    'Aufbau und Erstprüfung einer 230-V-Landstromanlage gehören ausschließlich in die Hände einer Elektrofachkraft.',
  ],
};
