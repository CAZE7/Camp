/**
 * lib/seo/content/ford-transit-crafter.ts — Fahrzeug-Leitfaden `/camper-elektrik/ford-transit-crafter/`.
 *
 * Innenmaße, Dachflächen und Planungs-Leitungslängen für Ford Transit (L2H2, L3H3)
 * werden direkt aus `lib/vehicleTemplates.ts`, `lib/vehicleCableLengths.ts` und
 * `lib/cableSizing.ts` berechnet — keine doppelt gepflegten Tabellenwerte.
 *
 * Ford Transit und VW Crafter / MAN TGE / Grand California werden strikt in
 * getrennten Abschnitten behandelt, damit Steckerbelegungen, Batterieplätze
 * und Fahrzeugmaße niemals verwechselt werden.
 */

import { sizeCable } from '@/lib/cableSizing';
import { FUSE_MAX_UNPROTECTED_LENGTH_M } from '@/lib/electrical';
import { estimateVehicleCableLengths } from '@/lib/vehicleCableLengths';
import { vehicleTemplates } from '@/lib/vehicleTemplates';

import type { SeoPageContent } from '../types';

const de = (value: number, digits = 1): string => value.toFixed(digits).replace('.', ',');

const TRANSIT_TEMPLATES = vehicleTemplates.filter((vehicle) => vehicle.id.startsWith('transit-'));

const TRANSIT_DIMENSION_ROWS = TRANSIT_TEMPLATES.map((vehicle) => [
  vehicle.version,
  `${de(vehicle.length, 2)} m`,
  `${de(vehicle.width, 2)} m`,
  `${de(vehicle.height, 2)} m`,
  `${de(vehicle.roofLength, 2)} × ${de(vehicle.roofWidth, 2)} m`,
]);

const TRANSIT_CABLE_ROWS = TRANSIT_TEMPLATES.map((vehicle) => {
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

const L2H2_TEMPLATE = TRANSIT_TEMPLATES.find((vehicle) => vehicle.id === 'transit-l2h2')!;
const L2H2_LENGTHS = estimateVehicleCableLengths(L2H2_TEMPLATE);
const L2H2_BOOSTER_30 = sizeCable(30, L2H2_LENGTHS.starterToBooster);
const L2H2_BOOSTER_50 = sizeCable(50, L2H2_LENGTHS.starterToBooster);

const L3H3_TEMPLATE = TRANSIT_TEMPLATES.find((vehicle) => vehicle.id === 'transit-l3h3')!;
const L3H3_LENGTHS = estimateVehicleCableLengths(L3H3_TEMPLATE);
const L3H3_BOOSTER_50 = sizeCable(50, L3H3_LENGTHS.starterToBooster);

const MAX_UNPROTECTED_CM = Math.round(FUSE_MAX_UNPROTECTED_LENGTH_M * 100);

export const FORD_TRANSIT_CRAFTER_CONTENT: SeoPageContent = {
  path: '/camper-elektrik/ford-transit-crafter/',
  slug: 'ford-transit-crafter',
  topicId: 'ford-transit-crafter',
  kind: 'cluster',
  title: 'Ford Transit, VW Crafter & MAN TGE: Elektrik planen',
  absoluteTitle: true,
  description:
    'Ford Transit (Euro 6d-Temp, CBE DS300-TR, L2H2/L3H3) sowie VW Crafter, MAN TGE & Grand California: Aufbaubatterie, CAN-Bus-Ruhestrom & Ladebooster.',
  h1: 'Ford Transit, VW Crafter & MAN TGE Elektrik planen',
  lead: 'Neben Ducato, Sprinter und Bulli wachsen zwei Kastenwagen-Plattformen im Camper-Ausbau besonders stark: der Ford Transit (oft als Basis für Serien-Wohnmobile mit CBE-Verteilung und Euro-6d-Temp-Lademanagement) sowie die baugleichen VW Crafter (ab 2017), MAN TGE und der VW Grand California. Damit Steckerbelegungen, Batterieplätze und Maße niemals durcheinandergeraten, trennt dieser Leitfaden beide Plattformen strikt in eigene Abschnitte.',
  priority: 'P2',
  changeFrequency: 'monthly',
  sitemapPriority: 0.7,
  contentRevision: '2026-12',
  sections: [
    {
      id: 'ford-transit-euro6-ds300',
      heading: 'Ford Transit: Euro-6d-Temp-Lichtmaschine und CBE DS300-TR',
      body: [
        'Beim Ford Transit ab Euro 6d-Temp regelt das Batteriemanagementsystem (BMS) die Lichtmaschine stark verbrauchsoptimiert: Nach dem Motorstart lädt der Generator kurzzeitig hoch, regelt bei konstanter Fahrt aber häufig auf 12,2 bis 12,6 V herunter. Ein klassisches Trennrelais reicht damit weder für eine volle LiFePO4-Ladung noch gegen Rückströme aus — ein geregelter DC-DC-Ladebooster ist bei Euro-6d-Temp-Modellen Pflicht.',
        'In vielen Serien-Wohnmobilen auf Ford-Transit-Basis (z. B. Challenger, Chausson, Benimar oder Rimor) übernimmt eine Verteilungsbox vom Typ CBE DS300-TR die 12-V-Verteilung. Wer hier eine LiFePO4-Batterie oder einen stärkeren Ladebooster nachrüstet, muss das interne Trennrelais der DS300-TR beachten: Wird der Booster einfach parallel angeschlossen, entsteht eine Rückspeiseschleife über das interne Relais. Stattdessen wird die Starter-Zuleitung sauber aufgetrennt oder das Relais nach Herstellervorgabe deaktiviert, während die Mess- und Schutzfunktionen der Verteilung erhalten bleiben.',
      ],
      list: {
        items: [
          'Batterieplatz unter dem Fahrersitz (Ford Transit): Im Transit sitzt die Starterbatterie (oft auch als Doppelbatterie-Anlage ab Werk) unter dem Fahrersitz. Der Beifahrer-Sitzkasten bietet sich je nach Ausstattung für Ladebooster, Sicherungsverteiler oder eine kompakte Untersitz-LiFePO4 an.',
          'Anschluss für Aufbauhersteller (CCP — Customer Connection Point): Viele Transit-Modelle besitzen am Fahrersitzkasten einen abgesicherten Aufbau-Anschlusspunkt mit Klemme 30 und optionalen Schnittstellen. Für 30-A- bis 50-A-Booster trotzdem immer Absicherung und Querschnitt gegen den tatsächlichen Dauerstrom prüfen und polnah absichern (Planungsvorgabe maximal ' +
            `${MAX_UNPROTECTED_CM} cm ungeschützte Leitung).`,
          'Massepunkt hinter dem BMS-Sensor: Auch beim Ford Transit misst ein Stromsensor direkt am Minuspol der Starterbatterie. Alle Aufbau-Masseleitungen gehören fahrzeugseitig hinter den Sensor an einen verschraubten Chassis-Massepunkt.',
        ],
      },
      links: [
        {
          href: '/camper-elektrik/ebl-integration/',
          label: 'CBE DS300 und EBL mit Ladebooster und LiFePO4 erweitern',
          description: 'Bypass-Verdrahtung, Trennrelais stilllegen und Shunt richtig setzen.',
        },
        {
          href: '/camper-elektrik/ladebooster/',
          label: 'Ladebooster 30 A oder 50 A für Euro 6d-Temp auslegen',
          description: 'Kennlinien, D+-Ansteuerung und Kabelquerschnitte im Überblick.',
        },
      ],
    },
    {
      id: 'ford-transit-masse',
      heading: 'Ford Transit: Innenmaße und Dachfläche (L2H2 und L3H3)',
      body: [
        'Für den Ford Transit hinterlegt der 12V-Planer zwei häufige Kastenwagen-Vorlagen (L2H2 und L3H3). Die folgende Tabelle liest Innenmaße und nutzbare Dachfläche direkt aus den Fahrzeugvorlagen — ohne manuell gepflegte Kopien.',
      ],
      table: {
        caption: 'Innen- und nutzbare Dachmaße Ford Transit (Fahrzeugvorlagen)',
        head: ['Variante', 'Innenlänge', 'Innenbreite', 'Innenhöhe', 'Nutzbare Dachfläche'],
        rows: TRANSIT_DIMENSION_ROWS,
        note: 'Die Werte gelten ausschließlich für die hinterlegten Ford-Transit-Vorlagen (L2H2 und L3H3) und nicht für VW Crafter oder MAN TGE.',
      },
      links: [
        {
          href: '/tools/dach/',
          label: 'Solarbelegung für Ford Transit im Dach-Planer prüfen',
          description: 'Transit L2H2 und L3H3 direkt mit Solarmodulen und Dachluken belegen.',
        },
        {
          href: '/tools/heizung/',
          label: 'Heizlast für Ford Transit L2H2 oder L3H3 berechnen',
          description: 'Passende Standheizungsleistung aus den Transit-Innenmaßen ableiten.',
        },
      ],
    },
    {
      id: 'ford-transit-leitungstabelle',
      heading: 'Ford Transit: Planungs-Leitungslängen und Booster-Querschnitt',
      body: [
        `Aus den Transit-Innenmaßen berechnet das Leitungsmodell des 12V-Planers die typischen einfachen Strecken bei einem Technikschrank im Aufbau. Im Transit ${L2H2_TEMPLATE.version} (${de(L2H2_LENGTHS.starterToBooster)} m Starter → Booster) ergibt das bei 30 A ${de(L2H2_BOOSTER_30.crossSectionMm2)} mm² und bei 50 A ${de(L2H2_BOOSTER_50.crossSectionMm2)} mm²; im ${L3H3_TEMPLATE.version} (${de(L3H3_LENGTHS.starterToBooster)} m) fordert ein 50-A-Booster ${de(L3H3_BOOSTER_50.crossSectionMm2)} mm².`,
        'Alle Angaben sind einfache Strecken in Metern; intern verdoppelt das Modell für Hin- und Rückleitung bei 12 V, 3 % zulässigem Spannungsfall und Derating 0,7 nach DIN VDE 0298-4.',
      ],
      table: {
        caption:
          'Planungs-Leitungslängen und Booster-Querschnitt (30 A / 50 A bei 12 V) für Ford Transit L2H2 & L3H3',
        head: [
          'Variante',
          'Starter → Booster',
          'Solar → MPPT',
          'Landstrom → Lader',
          'Verbraucher-Abzweig',
          'Booster-Kabel (30 A / 50 A)',
        ],
        rows: TRANSIT_CABLE_ROWS,
        note: 'Gilt nur für Ford Transit L2H2 und L3H3. Bei Montage des Boosters direkt unter dem Beifahrersitz zählt die tatsächlich gemessene einfache Leitungslänge.',
      },
      links: [
        {
          href: '/camper-elektrik/kabelquerschnitt/',
          label: 'Kabelquerschnitt für eigene Transit-Längen berechnen',
          description: 'Spannungsfall und Strombelastbarkeit für jede gemessene Strecke prüfen.',
        },
      ],
    },
    {
      id: 'vw-crafter-man-tge-batterie',
      heading: 'VW Crafter (ab 2017), MAN TGE & Grand California: Aufbaubatterie und Einbauorte',
      body: [
        'VW Crafter der zweiten Generation (SY/SZ ab Baujahr 2017) und MAN TGE laufen vom selben Band und teilen sich Karosserie, Bordnetzarchitektur und Steuergeräte — sie sind technisch vollständig getrennt vom Ford Transit und vom älteren Crafter 1 (der bis 2016 auf der Sprinter-906-Plattform basierte). Der VW Grand California baut ebenfalls auf dieser Crafter-Plattform auf.',
        'Anders als beim Ford Transit sitzt die Starterbatterie im Crafter/MAN TGE im Bodenfach des Fahrerfußraums, während für eine optionale Zweitbatterie ab Werk ein Batteriefach im Motorraum (vorne links) oder — beim Grand California — der hintere Technikschrank im Heck genutzt wird. Für größere LiFePO4-Bänke ist der Innenraum (Sitzkasten oder Technikschrank) dem Motorraum klar vorzuziehen, weil LiFePO4-Zellen dort vor Motorhitze und winterlichem Frost geschützt sind.',
      ],
      list: {
        items: [
          'Keine Vorlagenwerte für Crafter/MAN TGE raten: Im 12V-Planer sind aktuell noch keine eigenen Fahrzeugvorlagen für VW Crafter oder MAN TGE hinterlegt. Übernimm deshalb keine Transit- oder Sprinter-Tabellenwerte ungeprüft, sondern miss deine tatsächlichen einfachen Leitungslängen am Fahrzeug und prüfe sie direkt im Kabelquerschnitt-Rechner.',
          'VW Grand California (600 / 680): Die Aufbaubatterie sitzt im Heck-Technikschrank zusammen mit dem werkseitigen Ladegerät und Trennrelais. Bei einer LiFePO4-Umrüstung die Ladekennlinie des Werksladers prüfen und für die Fahrt einen geregelten Ladebooster statt des einfachen Trennrelais einplanen.',
          'KFG-Schnittstelle (Kundenspezifisches Funktionssteuergerät): Crafter und MAN TGE lassen sich ab Werk mit KFG und Aufbauhersteller-Klemmleiste unter dem Fahrersitz bestellen — für saubere D+- und Motorlauf-Signale ohne Eingriff in den CAN-Bus.',
        ],
      },
      links: [
        {
          href: '/camper-elektrik/kabelquerschnitt/',
          label: 'Eigene Crafter- oder MAN-TGE-Leitungslängen im Rechner prüfen',
          description: 'Gemessene Strecken für 12 V, 24 V oder 48 V direkt nach DIN VDE 0298-4 bemessen.',
        },
        {
          href: '/planer/?template=kastenwagen',
          label: 'Kastenwagen-Schaltplan im 12V-Planer öffnen',
          description: 'Vorlage öffnen und gemessene Leitungslängen für Crafter oder MAN TGE eintragen.',
        },
      ],
    },
    {
      id: 'crafter-tge-canbus-booster',
      heading: 'VW Crafter, MAN TGE & Grand California: CAN-Bus-Ruhestrom und Euro-6-Booster',
      body: [
        'Ein Dauerthema in Caliboard- und Crafter-/TGE-Foren ist die schleichende Entladung der Starter- oder Aufbaubatterie durch nicht einschlaffende Steuergeräte (CAN-Bus-Ruhestrom). Nach dem Abstellen und Verriegeln des Fahrzeugs benötigen die Steuergeräte beim Crafter/MAN TGE typischerweise 20 bis 45 Minuten, bis die vollständige Busruhe erreicht ist. Werden nachgerüstete Verbraucher, USB-Dosen, Ladebooster-Steuerleitungen oder Nachrüst-Radios an falsche Dauerplus-Abgriffe oder ohne saubere Trennung geklemmt, wecken sie den CAN-Bus zyklisch wieder auf.',
        'Für die Euro-6-Ladung während der Fahrt gilt im Crafter/MAN TGE dasselbe Prinzip wie bei allen modernen Rekuperations-Lichtmaschinen: Ein DC-DC-Ladebooster (typisch 30 bis 50 A) ersetzt das einfache Trennrelais, schützt das Fahrzeugbordnetz vor unkontrollierten Ladeströmen und liefert eine saubere LiFePO4-Kennlinie. Beim Grand California empfiehlt sich zusätzlich eine saubere Prüfung, ob ein Standby-Charger zur Starterbatterie-Erhaltungsladung bei langen Standzeiten sinnvoll ist.',
      ],
      list: {
        items: [
          'CAN-Bus-Ruhestrom richtig messen: Fahrzeug verriegeln (auch Motorhauben- bzw. Türkontakte brücken), mindestens 30 bis 45 Minuten warten und den Ruhestrom berührungslos mit einer DC-Stromzange oder über den SmartShunt prüfen — nicht durch Unterbrechen der Batterie während der Messung, weil das die Steuergeräte neu startet.',
          'Zwei getrennte Sicherungen an der Booster-Leitung: Sowohl am Pluspol der Starterbatterie (Fahrerfußraum) als auch am Pluspol der Aufbaubatterie gehört jeweils eine eigene, polnahe Sicherung passend zum Leitungsquerschnitt.',
          'Masseführung im Crafter/MAN TGE: Rückleitungen der Aufbauelektrik immer hinter dem werkseitigen Batteriesensor an einem zugelassenen Massepunkt oder über eine voll dimensionierte Minus-Rückleitung führen.',
        ],
      },
      callout: {
        tone: 'info',
        text: 'Wer einen älteren VW Crafter 1 (Baujahr 2006–2016) ausbaut, orientiert sich bei Karosserie, Sitzkasten und vielen Kabelwegen am weitgehend baugleichen Mercedes Sprinter 906 — nicht am neueren Crafter 2 / MAN TGE.',
      },
      links: [
        {
          href: '/camper-elektrik/standby-charger/',
          label: 'Standby-Charger gegen leere Starterbatterie planen',
          description: 'Erhaltungsladung der Starterbatterie bei langen Standzeiten und LiFePO4.',
        },
        {
          href: '/camper-elektrik/mercedes-sprinter/',
          label: 'Mercedes Sprinter (906/907) Leitfaden für Crafter-1-Plattform',
          description: 'Sitzkasten, Lichtmaschine, Massepunkte und L1–L4-Leitungslängen.',
        },
      ],
    },
    {
      id: 'landstrom-sicherheit-transit-crafter',
      heading: '230-V-Landstrom, Schutzleiter und Fachkraft-Abnahme',
      body: [
        'Ob Ford Transit, VW Crafter, MAN TGE oder Grand California: Sobald 230-V-Landstrom über eine CEE-Außensteckdose (blau, 16 A, mindestens IP44) eingespeist wird, gelten dieselben Schutzanforderungen nach DIN VDE 0100-721. Hinter der Einspeisung folgen eine möglichst kurze, geschützte Zuleitung im Wellrohr, ein zweipoliger FI-Schutzschalter (30 mA), Leitungsschutzschalter je Stromkreis und der niederohmige Potentialausgleich an die Fahrzeugkarosserie.',
      ],
      callout: {
        tone: 'warning',
        text: 'Die 230-V-Landstromanlage (CEE-Einspeisung, FI-Schutzschalter 30 mA, Leitungsschutzschalter, Schutzleiter/Potentialausgleich und Erstprüfung nach DIN VDE 0100-600 und DIN VDE 0100-721) darf ausschließlich von einer Elektrofachkraft errichtet und abgenommen werden. Vor allen 12-V-Arbeiten Starter- und Aufbaubatterie abklemmen.',
      },
      links: [
        {
          href: '/camper-elektrik/230v/',
          label: '230-V-Anlage im Camper richtig absichern',
          description: 'FI-Schutz, Schutzleiterquerschnitt und Prüfumfang im Detail.',
        },
      ],
    },
  ],
  faq: [
    {
      question: 'Braucht der Ford Transit mit Euro 6d-Temp zwingend einen Ladebooster für LiFePO4?',
      answer:
        'Ja, in der Praxis führt bei Euro-6d-Temp-Modellen kaum ein Weg am DC-DC-Ladebooster vorbei. Das Batteriemanagementsystem senkt die Lichtmaschinenspannung während der Fahrt häufig auf 12,2 bis 12,6 V ab — ein einfaches Trennrelais lädt eine LiFePO4-Batterie dann nicht mehr zuverlässig voll und verhindert keine Rückströme.',
    },
    {
      question: 'Worauf muss ich bei einem Ford Transit mit CBE DS300-TR achten?',
      answer:
        'Die CBE DS300-TR enthält ein internes Trennrelais zwischen Starter- und Aufbaubatterie. Bei der Nachrüstung eines Ladeboosters muss dieses interne Trennrelais deaktiviert bzw. die Starter-Ladeleitung sauber über den Booster geführt werden, damit kein Lade-Kurzschluss im Kreis entsteht.',
    },
    {
      question: 'Gibt es im 12V-Planer bereits fertige Fahrzeugvorlagen für VW Crafter und MAN TGE?',
      answer:
        'Noch nicht: Der 12V-Planer enthält aktuell Vorlagen für Fiat Ducato, Mercedes Sprinter (906/907), Ford Transit (L2H2/L3H3) und VW T6/T6.1. Für VW Crafter, MAN TGE und Grand California misst du deine einfachen Leitungslängen direkt am Fahrzeug und gibst sie im Kabelquerschnitt-Rechner oder im Schaltplan-Planer ein.',
    },
    {
      question:
        'Wie prüfe ich einen zu hohen Ruhestrom (CAN-Bus) im VW Crafter, MAN TGE oder Grand California?',
      answer:
        'Fahrzeug vollständig verriegeln, mindestens 30 bis 45 Minuten bis zur vollständigen CAN-Bus-Ruhe warten und den Strom berührungslos mit einer DC-Stromzange oder am SmartShunt ablesen. Bleibt der Ruhestrom deutlich erhöht, nachgerüstete Verbraucher, USB-Dosen und Ladebooster-Steuerleitungen einzeln abklemmen, um den Wecker einzugrenzen.',
    },
  ],
  related: [
    { href: '/camper-elektrik/', label: 'Camper-Elektrik planen — Überblick' },
    {
      href: '/camper-elektrik/mercedes-sprinter/',
      label: 'Mercedes Sprinter Elektrik planen',
      description: 'Sitzkasten, EK1-Klemmleiste, PSM/D+, SAM-Modul und L1–L4-Tabellen.',
    },
    {
      href: '/camper-elektrik/fiat-ducato/',
      label: 'Fiat Ducato Elektrik planen',
      description: 'Sitzkonsole, Leitungslängen L1–L4, Euro-6-D+ und Serien-EBL.',
    },
    {
      href: '/camper-elektrik/vw-t6/',
      label: 'VW T6 & T6.1 Elektrik planen',
      description: 'Zweitbatterie unter dem Fahrersitz, Landstrom-Einführung und SmartShunt.',
    },
    {
      href: '/camper-elektrik/ebl-integration/',
      label: 'EBL & CBE DS300 mit Ladebooster erweitern',
      description: 'Bypass-Verdrahtung, Trennrelais und SmartShunt-Einbau.',
    },
    { href: '/camper-elektrik/kabelquerschnitt/', label: 'Kabelquerschnitt 12 V berechnen' },
    { href: '/tools/dach/', label: 'Dach-Planer für Ford Transit' },
  ],
  sources: [
    {
      label: 'Fahrzeugvorlagen und Leitungsmodell im 12V-Planer',
      detail:
        'Innenmaße, nutzbare Dachflächen sowie Planungs-Leitungslängen und Kabelquerschnitte für Ford Transit (L2H2 und L3H3) stammen unmittelbar aus demselben Rechenmodell wie der Schaltplan-, Dach- und Heizlast-Planer.',
    },
    {
      label: 'DIN VDE 0298-4, DIN VDE 0100-600 & DIN VDE 0100-721',
      detail:
        'Strombelastbarkeit (Verlegeart B2, Derating 0,7 als Modellannahme), 3 % Spannungsfall-Planungsgrenze, Erstprüfung sowie Schutzanforderungen für Caravans und Motorcaravans.',
      normId: ['din-vde-0298-4', 'din-vde-0100-600', 'din-vde-0100-721'],
    },
    {
      label: 'Praxisfragen aus DACH-Camper-Foren',
      detail:
        'Wiederkehrende Einbaufragen aus Wohnmobilforum.de und Caliboard.de zu Ford Transit Euro 6d-Temp mit CBE DS300-TR sowie VW Crafter, MAN TGE und Grand California (Aufbaubatterie, CAN-Bus-Ruhestrom und Euro-6-Ladebooster).',
    },
  ],
  assumptions: [
    'Die Tabellenwerte gelten ausschließlich für die im 12V-Planer hinterlegten Ford-Transit-Vorlagen (L2H2 und L3H3); für VW Crafter, MAN TGE und Grand California sind eigene Messwerte in den Rechner einzutragen.',
    'Querschnitte sind für 12 V Nennspannung, 3 % zulässigen Spannungsfall und Derating 0,7 gerechnet.',
  ],
  limits: [
    'Ford Transit und VW Crafter / MAN TGE nutzen völlig unterschiedliche Bordnetze, Steckerbelegungen und Batterieplätze — Schaltpläne und Aufbaurichtlinien sind niemals zwischen beiden Plattformen übertragbar.',
    'Errichtung und Abnahme jeder 230-V-Anlage gehören ausschließlich in die Hände einer Elektrofachkraft.',
  ],
};
