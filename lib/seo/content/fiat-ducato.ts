/**
 * lib/seo/content/fiat-ducato.ts — Fahrzeug-Leitfaden `/camper-elektrik/fiat-ducato/`.
 *
 * Alle Innenmaße, Dachflächen und Planungs-Leitungslängen für Fiat Ducato,
 * Peugeot Boxer und Citroën Jumper (L1H1 bis L4H2) werden direkt aus
 * `lib/vehicleTemplates.ts`, `lib/vehicleCableLengths.ts` und
 * `lib/cableSizing.ts` berechnet — keine doppelt gepflegten Tabellenwerte.
 */

import { sizeCable } from '@/lib/cableSizing';
import { FUSE_MAX_UNPROTECTED_LENGTH_M } from '@/lib/electrical';
import { estimateVehicleCableLengths } from '@/lib/vehicleCableLengths';
import { vehicleTemplates } from '@/lib/vehicleTemplates';

import type { SeoPageContent } from '../types';

const de = (value: number, digits = 1): string => value.toFixed(digits).replace('.', ',');

const DUCATO_TEMPLATES = vehicleTemplates.filter((vehicle) => vehicle.id.startsWith('ducato-'));

const DUCATO_DIMENSION_ROWS = DUCATO_TEMPLATES.map((vehicle) => [
  vehicle.version,
  `${de(vehicle.length, 2)} m`,
  `${de(vehicle.width, 2)} m`,
  `${de(vehicle.height, 2)} m`,
  `${de(vehicle.roofLength, 2)} × ${de(vehicle.roofWidth, 2)} m`,
]);

const DUCATO_CABLE_ROWS = DUCATO_TEMPLATES.map((vehicle) => {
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

const L2H2_TEMPLATE = DUCATO_TEMPLATES.find((vehicle) => vehicle.id === 'ducato-l2h2')!;
const L2H2_LENGTHS = estimateVehicleCableLengths(L2H2_TEMPLATE);
const L2H2_BOOSTER_30 = sizeCable(30, L2H2_LENGTHS.starterToBooster);
const L2H2_BOOSTER_50 = sizeCable(50, L2H2_LENGTHS.starterToBooster);

const L3H2_TEMPLATE = DUCATO_TEMPLATES.find((vehicle) => vehicle.id === 'ducato-l3h2')!;
const L3H2_LENGTHS = estimateVehicleCableLengths(L3H2_TEMPLATE);
const L3H2_BOOSTER_50 = sizeCable(50, L3H2_LENGTHS.starterToBooster);

const MAX_UNPROTECTED_CM = Math.round(FUSE_MAX_UNPROTECTED_LENGTH_M * 100);

export const FIAT_DUCATO_CONTENT: SeoPageContent = {
  path: '/camper-elektrik/fiat-ducato/',
  slug: 'fiat-ducato',
  topicId: 'fiat-ducato',
  kind: 'cluster',
  title: 'Fiat Ducato Elektrik: Sitzkonsole, Kabel & Booster',
  absoluteTitle: true,
  description:
    'Fiat Ducato, Boxer & Jumper Elektrik planen: Platz unter der Sitzkonsole, Leitungslängen L1–L4, Euro-6-Lichtmaschine, D+-Signal, EBL-Hinweise und Schaltplan.',
  h1: 'Fiat Ducato Elektrik planen: Sitzkonsole, Kabelwege und Ladebooster',
  lead: 'Fiat Ducato, Peugeot Boxer und Citroën Jumper (Baureihen X250, X290 und Serie 8) teilen dieselbe Karosserie — und dieselben Fragen beim Elektrik-Ausbau: Welche LiFePO4-Batterie passt unter die Beifahrer-Sitzkonsole, wie lang werden die Kabelwege von L1H1 bis L4H2, wo liegt das D+-Signal und wie umgeht man das Serien-EBL beim Ladebooster? Diese Seite fasst die fahrzeugspezifischen Maße, Anschlusspunkte und Rechengrundlagen zusammen.',
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.7,
  contentRevision: '2026-12',
  sections: [
    {
      id: 'sitzkonsole-batterie',
      heading: 'Platz unter der Sitzkonsole: eine oder zwei LiFePO4-Batterien',
      body: [
        'Bei Ducato, Boxer und Jumper ist die Beifahrer-Sitzkonsole der häufigste Einbauort für die Aufbaubatterie, weil die Starterbatterie direkt daneben im Bodenfach des Fahrerfußraums sitzt. Die Standard-Konsole nimmt je nach Sitzgestell und Drehkonsole zwei nebeneinander liegende DIN-H8/L5-Gehäuse (jeweils rund 353 × 175 × 190 mm) oder eine einzelne flache Untersitz-LiFePO4-Batterie mit 200 bis 300 Ah auf.',
        'Entscheidend ist die Bauhöhe: Mit nachgerüsteter Drehkonsole (z. B. Sportscraft oder Aguti) schrumpft die lichte Höhe je nach Ausführung auf rund 190 mm über der Bodenplatte; Batterien mit 210 mm Höhe oder hoch stehenden M8-Polklemmen stoßen dann gegen die Drehmechanik. Vor dem Kauf immer die lichte Höhe unter der eigenen Drehkonsole inklusive Polabdeckung messen.',
      ],
      list: {
        items: [
          'Zwei Batterien unter einem Sitz: Möglich mit zwei schmalen DIN-H8-Gehäusen oder zwei 100-Ah-Untersitz-Modulen parallel — symmetrische Anschlussleitungen (gleiche Länge, gleicher Querschnitt) einplanen, damit sich die Ströme gleichmäßig verteilen.',
          'Batteriewechsel ohne Sitzausbau: Bei vielen Serien-Kastenwagen (z. B. Pössl, Knaus, Malibu) blockieren die vordere Kunststoffblende oder Querstreben der Konsole den direkten Auszug. Wer den Ausbau selbst plant, lässt die Rückseite der Konsole als Revisionsöffnung frei, um Polklemmen und Hauptsicherung ohne Lösen der vier Sitzschrauben zu erreichen.',
          'Polsicherung und Hauptschalter: Die Hauptsicherung sitzt unmittelbar am Pluspol (Planungsvorgabe im 12V-Planer maximal ' +
            `${MAX_UNPROTECTED_CM} cm ungeschützte Leitung), ein Pol-Sicherungshalter (MRBF) spart in der engen Ducato-Konsole wertvolle Zentimeter gegenüber separaten Mega-Haltern.`,
        ],
      },
      links: [
        {
          href: '/camper-elektrik/lifepo4/',
          label: 'LiFePO4 im Camper dimensionieren',
          description: 'Entladetiefe, BMS-Stromgrenzen und Kälteschutz bei Lithium-Batterien.',
        },
        {
          href: '/camper-elektrik/sicherungen/',
          label: 'Sicherungen nahe am Batteriepol auslegen',
          description: 'Warum Abschaltvermögen (MRBF/Class T) und Polabstand entscheiden.',
        },
      ],
    },
    {
      id: 'masse-leitungslangen',
      heading: 'Innenmaße, Dachfläche und Leitungslängen (L1H1 bis L4H2)',
      body: [
        'Die vier gängigen Radstände des Ducato unterscheiden sich nicht nur beim Möbelbau, sondern direkt beim Kupferquerschnitt: Je weiter Technikschrank, Dachdurchführung und Heckverbraucher von der Fahrerkabine entfernt liegen, desto schneller bestimmt der Spannungsfall statt der Strombelastbarkeit den nötigen Querschnitt.',
        `Die folgenden beiden Tabellen stammen unmittelbar aus den Fahrzeugvorlagen und dem Leitungslängen-Modell des 12V-Planers. Für einen Ducato ${L2H2_TEMPLATE.version} (${de(L2H2_TEMPLATE.length, 2)} m Innenlänge) rechnet das Modell beispielsweise mit ${de(L2H2_LENGTHS.starterToBooster)} m einfacher Strecke zwischen Starterbatterie und Ladebooster — das ergibt bei 30 A einen Querschnitt von ${de(L2H2_BOOSTER_30.crossSectionMm2)} mm² und bei 50 A bereits ${de(L2H2_BOOSTER_50.crossSectionMm2)} mm². Im ${L3H2_TEMPLATE.version} (${de(L3H2_LENGTHS.starterToBooster)} m) fordert ein 50-A-Booster ${de(L3H2_BOOSTER_50.crossSectionMm2)} mm².`,
      ],
      table: {
        caption: 'Innen- und nutzbare Dachmaße Fiat Ducato / Boxer / Jumper (Fahrzeugvorlagen)',
        head: ['Variante', 'Innenlänge', 'Innenbreite', 'Innenhöhe', 'Nutzbare Dachfläche'],
        rows: DUCATO_DIMENSION_ROWS,
        note: 'Die nutzbare Dachbreite von 1,40 m berücksichtigt die seitlichen Dachsicken und Befestigungspunkte. Im Dach-Planer lassen sich Solarmodule und Dachluken direkt auf diesen Maßen anordnen.',
      },
      subsections: [
        {
          heading: 'Abgeleitete Planungs-Leitungslängen je Variante',
          body: [
            'Sitzt die Aufbaubatterie direkt unter dem Beifahrersitz statt im Heckschrank, verkürzt sich die Strecke Starterbatterie → Ladebooster auf rund 1,5 bis 2,0 m — die übrigen Strecken (Solar vom Dach, Landstrom, Verbraucher im Heck) bleiben im Bereich der Modellwerte.',
          ],
        },
      ],
      links: [
        {
          href: '/tools/dach/',
          label: 'Solarpanels auf dem Ducato-Dach planen',
          description: 'Ducato L1H1 bis L4H2 direkt im interaktiven Dach-Planer auswählen.',
        },
        {
          href: '/planer/?template=kastenwagen',
          label: 'Kastenwagen-Schaltplan im 12V-Planer öffnen',
          description: '100 Ah LiFePO4, 200 W Solar, 30-A-Booster und Wechselrichter direkt anpassen.',
        },
      ],
    },
    {
      id: 'leitungstabelle',
      heading: 'Leitungslängen und Booster-Querschnitt im Vergleich',
      body: [
        'Alle Längen sind einfache Strecken in Metern; das Berechnungsmodell berücksichtigt intern Hin- und Rückleitung (Faktor 2) bei 12 V, 3 % zulässigem Spannungsfall und Derating 0,7 nach DIN VDE 0298-4.',
      ],
      table: {
        caption:
          'Planungs-Leitungslängen und Booster-Querschnitt (30 A / 50 A bei 12 V) für Ducato L1H1–L4H2',
        head: [
          'Variante',
          'Starter → Booster',
          'Solar → MPPT',
          'Landstrom → Lader',
          'Verbraucher-Abzweig',
          'Booster-Kabel (30 A / 50 A)',
        ],
        rows: DUCATO_CABLE_ROWS,
        note: 'Gerechnet für die modellierte Haupttrasse (Technik im Aufbau). Bei Montage des Boosters direkt in der Sitzkonsole zählt die tatsächlich gemessene einfache Leitungslänge.',
      },
      links: [
        {
          href: '/camper-elektrik/kabelquerschnitt/',
          label: 'Kabelquerschnitt für eigene Längen berechnen',
          description: 'Spannungsfall und Strombelastbarkeit für jede gemessene Strecke prüfen.',
        },
      ],
    },
    {
      id: 'kabelwege-massepunkte',
      heading: 'Starterbatterie, Kabeldurchführungen und Massepunkte',
      body: [
        'Eine Besonderheit des Ducato gegenüber Sprinter oder Bulli: Die Starterbatterie liegt nicht im Motorraum, sondern im geschlossenen Batteriekasten im Fahrerfußraum (unter einer Kunststoffklappe vor dem Fahrersitz). Das verkürzt den Weg zur Fahrer- und Beifahrer-Sitzkonsole erheblich — eine Motorraum-Durchführung ist für die 12-V-Hauptleitung meist gar nicht nötig.',
        'Zwischen Fahrer- und Beifahrersitzkonsole verläuft quer unter dem Kabinenboden ein ab Werk vorhandener Kabelkanal. Wer Leitungen dort hindurchführt, legt sie konsequent in geschlossenes Wellrohr und sichert die Blechkanten der Konsolen-Ausschnitte mit Kantenschutzprofilen gegen Durchscheuern.',
      ],
      list: {
        items: [
          'Massepunkt an der Sitzkonsole: Die Konsolen-Befestigungsschrauben bieten nur dann einen niederohmigen Massekontakt, wenn Lackreste an der Kontaktfläche entfernt und korrosionsgeschützt verschraubt werden. Besser ist eine eigene Masse-Sammelschiene in der Konsole mit voll dimensionierter Rückleitung zur Starterbatterie.',
          'IBS-Sensor am Starter-Minuspol nicht umgehen: Ab Euro 6 misst ein Batteriesensor (IBS) direkt am Minuspol der Starterbatterie alle Lade- und Entladeströme. Rückleitungen des Aufbaus gehören immer fahrzeugseitig hinter den Sensor (Chassis-Massepunkt), niemals direkt an den Batteriepol vor dem Sensor.',
          'Dachdurchführung für Solar: Das Ducato-Dach hat ausgeprägte Längssicken. Eine wasserdichte Dachdurchführung sitzt entweder auf einem ebenen Sickenfüller oder mittig auf einer breiten Sicken-Hochfläche, damit die Klebefläche vollflächig abdichtet.',
        ],
      },
    },
    {
      id: 'euro6-dplus-booster',
      heading: 'Euro-6-Lichtmaschine, D+-Signal und Ladebooster',
      body: [
        'Modelle ab Euro 6d-Temp (X290 ab ca. 2019 und Ducato Serie 8/9) nutzen eine spannungsgeregelte Lichtmaschine mit Rekuperation. Während konstanter Fahrt sinkt die Bordnetzspannung häufig auf 12,2 bis 12,6 V ab — ein einfaches Trennrelais lädt eine LiFePO4-Aufbaubatterie dann kaum noch oder lässt sogar Strom zurückfließen. Ein DC-DC-Ladebooster hebt die Spannung geregelt auf die passende Ladekennlinie an.',
        'Für die zuverlässige Ansteuerung des Boosters ist ein echtes D+-Signal (Motor läuft) einer reinen Spannungserkennung vorzuziehen. Im Ducato liegt das Aufbaustecker-Interface (Bodybuilder-Stecker) im unteren Bereich der Beifahrer-B-Säule hinter der Kunststoffverkleidung. Da Fiat je nach Baujahr, Ausstattungspaket (Vorbereitung Wohnmobil) und Serie 8 sowohl aktiv-hohes (+12 V) als auch massegeschaltetes D+ (D+ aktiv low) verwendet, muss der passende Pin vor dem Anschluss immer mit dem Multimeter bei laufendem Motor und ausgeschaltetem Motor geprüft werden.',
      ],
      callout: {
        tone: 'info',
        text: 'Bei Ducato Serie 8 und neuer meldet das Bordnetzsteuergerät ungewöhnlich hohe Lasten ohne angelernten Verbraucher teils als Fehlermeldung. Den Ladebooster-Eingangsstrom passend zur Lichtmaschine wählen (üblich 30 bis 50 A bei 150–180-A-Lichtmaschine) und im Zweifel einen D+-Simulator oder das vorgesehene Aufbaustecker-Signal nutzen.',
      },
      links: [
        {
          href: '/camper-elektrik/ladebooster/',
          label: 'Ladebooster 30 A, 50 A oder 60 A auslegen und vergleichen',
          description: 'Entscheidungshilfe zwischen Trennrelais und DC-DC-Booster samt Kabeltabelle.',
        },
      ],
    },
    {
      id: 'ebl-und-landstrom',
      heading: 'Serien-EBL, Werksladebooster und 230-V-Landstrom',
      body: [
        'In ausgebauten Kastenwagen auf Ducato-Basis sitzen häufig ein Elektroblock (z. B. Schaudt EBL) und bei neueren Baujahren bereits ein ab Werk verbauter Ladebooster (oft 25 bis 45 A) unter dem Fahrer- oder Beifahrersitz. Wer auf eine größere LiFePO4-Bank oder einen stärkeren Booster umrüstet, muss das interne Trennrelais des EBL stilllegen oder den Booster gemäß Hersteller-Schaltbild in die Starter-Zuleitung einschleifen — sonst entsteht eine Parallelschaltung aus Booster und Relais, die den Booster im Kreis laden lässt.',
        'Für 230-V-Landstrom wird im Ducato meist eine CEE-Außensteckdose (blau, 16 A, mindestens IP44) in der Seitenwand hinter der B-Säule oder geschützt im Heckbereich montiert. Dahinter folgen zwingend ein zweipoliger FI-Schutzschalter (30 mA), Leitungsschutzschalter je Stromkreis und der Potentialausgleich zur Fahrzeugkarosserie.',
      ],
      callout: {
        tone: 'warning',
        text: 'Die 230-V-Landstromanlage (CEE-Einspeisung, FI-Schutzschalter 30 mA, Leitungsschutzschalter, Schutzleiter und Erstprüfung nach DIN VDE 0100-600 / 0100-721) darf ausschließlich eine Elektrofachkraft errichten und abnehmen. Vor allen Arbeiten an der 12-V-Fahrzeuganlage Starter- und Aufbaubatterie abklemmen.',
      },
      links: [
        {
          href: '/camper-elektrik/230v/',
          label: '230-V-Anlage im Camper: FI-Schutz und Abnahme',
          description: 'Schutzleiterquerschnitte, Abschaltbedingung und Prüfumfang.',
        },
        {
          href: '/tools/heizung/',
          label: 'Heizlast für deinen Ducato berechnen',
          description: 'Diesel-Standheizung anhand der Innenmaße L1H1 bis L4H2 auslegen.',
        },
      ],
    },
  ],
  faq: [
    {
      question: 'Passen zwei LiFePO4-Batterien unter den Beifahrersitz im Fiat Ducato?',
      answer:
        'Ja, in vielen Ducato-, Boxer- und Jumper-Sitzkonsolen (X250/X290) passen zwei schmale DIN-H8-Gehäuse (je ca. 353 × 175 × 190 mm) nebeneinander unter den Beifahrersitz. Entscheidend ist die tatsächliche lichte Höhe unter der verbauten Drehkonsole inklusive Polklemmen und Polabdeckung — diese vor dem Kauf am eigenen Sitz ausmessen.',
    },
    {
      question: 'Kann man die Aufbaubatterie im Ducato ohne Sitzausbau tauschen?',
      answer:
        'Bei vielen Serienausbauten lässt sich die Batterie nach Entfernen der vorderen oder hinteren Konsolenblende herausziehen, wenn keine Querstrebe im Weg sitzt. Bei engen Drehkonsolen oder zwei parallel verbauten Batterien müssen dennoch oft die vier Befestigungsschrauben des Sitzes gelöst werden — eine gute Planung hält deshalb die Rückseite der Konsole als Wartungszugang frei.',
    },
    {
      question: 'Wo finde ich das D+-Signal im Fiat Ducato?',
      answer:
        'Im unteren Bereich der Beifahrer-B-Säule sitzt hinter der Verkleidung der Aufbaustecker (Bodybuilder-Interface), der bei Fahrzeugen mit Wohnmobil-Vorbereitung ein D+-Signal führt. Da die Polung (aktiv +12 V oder aktiv Masse) je nach Baujahr und Serie 8 abweicht, muss der Pin vor dem Anschluss immer mit dem Multimeter geprüft werden.',
    },
    {
      question: 'Welcher Kabelquerschnitt passt für einen 30-A- oder 50-A-Ladebooster im Ducato?',
      answer: `Das hängt von der einfachen Leitungslänge ab: Im Ducato ${L2H2_TEMPLATE.version} rechnet das Modell für die Haupttrasse mit ${de(L2H2_LENGTHS.starterToBooster)} m einfacher Länge — das ergibt ${de(L2H2_BOOSTER_30.crossSectionMm2)} mm² bei 30 A und ${de(L2H2_BOOSTER_50.crossSectionMm2)} mm² bei 50 A. Sitzt der Booster direkt in der Sitzkonsole neben der Starterbatterie (ca. 2 m), genügen rechnerisch kleinere Querschnitte gemäß der Tabelle im Ladebooster-Leitfaden.`,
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
      href: '/camper-elektrik/vw-t6/',
      label: 'VW T6 & T6.1 Elektrik planen',
      description: 'Zweitbatterie unter dem Fahrersitz, Landstrom-Einführung und SmartShunt.',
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
    { href: '/camper-elektrik/lifepo4/', label: 'LiFePO4 im Camper' },
    { href: '/camper-elektrik/kabelquerschnitt/', label: 'Kabelquerschnitt 12 V berechnen' },
    { href: '/planer/?template=kastenwagen', label: 'Kastenwagen-Schaltplan im 12V-Planer öffnen' },
    { href: '/tools/dach/', label: 'Dach-Planer für Fiat Ducato' },
  ],
  sources: [
    {
      label: 'Fahrzeugvorlagen und Leitungsmodell im 12V-Planer',
      detail:
        'Innenmaße, nutzbare Dachflächen (L1H1 bis L4H2) sowie Planungs-Leitungslängen und Kabelquerschnitte stammen unmittelbar aus demselben Rechenmodell wie der Schaltplan-, Dach- und Heizlast-Planer.',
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
        'Wiederkehrende Einbaufragen aus DigiCamper und DucatoForum zu Doppelbatterien unter der Sitzkonsole, Batterietausch ohne Sitzausbau und Position von Werksladeboostern.',
    },
  ],
  assumptions: [
    'Die Leitungslängen in der Tabelle sind Planungs-Schätzwerte aus Innenlänge und Innenbreite für einen Technikschrank im Aufbau; kürzere Wege unter der Sitzkonsole sind direkt nachzumessen.',
    'Querschnitte sind für 12 V Nennspannung, 3 % zulässigen Spannungsfall und Derating 0,7 gerechnet.',
  ],
  limits: [
    'Steckerbelegungen am Ducato-Aufbaustecker (B-Säule) und Werksladebooster-Einbauorte variieren je nach Baujahr (X250, X290, Serie 8/9) und Aufbauhersteller — vor dem Anklemmen immer am Fahrzeug messen.',
    'Errichtung und Abnahme jeder 230-V-Anlage gehören in die Hände einer Elektrofachkraft.',
  ],
};
