/**
 * lib/seo/content/standby-charger.ts — Cluster-Seite `/camper-elektrik/standby-charger/`.
 *
 * Erhaltungsladung der Starterbatterie aus der Bordbatterie (Standby-Charger):
 * Verkabelung im Winterlager, Bemessung der 2-A- bis 5-A-Ladeleitung aus
 * `lib/cableSizing.ts`, die 13,2-V-Ruhespannungsfalle bei LiFePO4 sowie das
 * Verhalten von EBL und CBE CB516 am Landstrom.
 *
 * Alle Querschnitte, Spannungsfälle und Sicherungsgrenzen in den Tabellen
 * werden beim Import aus dem Rechenmodell berechnet, nicht von Hand getippt.
 */

import { sizeCable, type SizingCriterion } from '@/lib/cableSizing';
import {
  DERATE_FACTOR,
  FUSE_MAX_UNPROTECTED_LENGTH_M,
  VOLTAGE_DROP_PCT_PLAN_LIMIT,
  calculateMaxFuse,
} from '@/lib/electrical';

import type { SeoPageContent } from '../types';

/** Deutsche Schreibweise für Zahlen im Fließtext und in Tabellenzellen. */
const de = (value: number, digits = 1): string => value.toFixed(digits).replace('.', ',');

/** Derating als Text — die Konstante selbst trägt einen Punkt als Dezimaltrenner. */
const DERATING_DE = DERATE_FACTOR.toFixed(1).replace('.', ',');

/** Maximale ungeschützte Leitungslänge ab Batteriepol in Zentimetern. */
const MAX_UNPROTECTED_CM = Math.round(FUSE_MAX_UNPROTECTED_LENGTH_M * 100);

/** Beschriftung des bestimmenden Kriteriums aus `sizeCable`. */
const CRITERION_LABELS: Record<SizingCriterion, string> = {
  voltageDrop: 'Spannungsfall',
  ampacity: 'Strombelastbarkeit',
  standardMinimum: 'Norm-Minimum',
};

/**
 * Typische Erhaltungsladeströme (2 A bis 5 A) über 2 m bis 6 m einfache Länge
 * (Bordbatterie → Starterbatterie, Hin- und Rückleitung intern verdoppelt).
 */
export const STANDBY_CABLE_CASES: readonly { currentA: number; lengthM: number }[] = [
  { currentA: 2, lengthM: 2 },
  { currentA: 2, lengthM: 4 },
  { currentA: 2, lengthM: 6 },
  { currentA: 3, lengthM: 2 },
  { currentA: 3, lengthM: 4 },
  { currentA: 3, lengthM: 6 },
  { currentA: 5, lengthM: 2 },
  { currentA: 5, lengthM: 4 },
  { currentA: 5, lengthM: 6 },
];

const KABEL_ROWS = STANDBY_CABLE_CASES.map(({ currentA, lengthM }) => {
  const sizing = sizeCable(currentA, lengthM);
  return [
    `${currentA} A`,
    `${de(lengthM, 0)} m`,
    `${de(sizing.crossSectionMm2)} mm²`,
    `${de(sizing.voltageDropPercent)} %`,
    sizing.fuseA === null ? '—' : `${sizing.fuseA} A`,
    CRITERION_LABELS[sizing.criterion],
  ];
});

/** Größte zulässige Sicherung eines Querschnitts als Text (Modellwert). */
const maxSicherung = (crossSectionMm2: number): string => `${calculateMaxFuse(crossSectionMm2)} A`;

const BEISPIEL_2A_4M = sizeCable(2, 4);
const BEISPIEL_3A_6M = sizeCable(3, 6);
const BEISPIEL_5A_6M = sizeCable(5, 6);

export const STANDBY_CHARGER_CONTENT: SeoPageContent = {
  path: '/camper-elektrik/standby-charger/',
  slug: 'standby-charger',
  topicId: 'standby-charger',
  kind: 'cluster',
  title: 'Standby-Charger: Starterbatterie im Camper laden',
  description:
    'Standby-Charger im Camper anschließen: Kabelquerschnitt, Absicherung, LiFePO4-Spannungsfalle sowie EBL- und CB516-Erhaltungsladung für den Winter.',
  h1: 'Standby-Charger: Starterbatterie im Camper erhalten',
  lead: 'Im Winterlager oder auf langen Standzeiten zieht der Ruhestrom des Basisfahrzeugs die Starterbatterie leer, während die Bordbatterie noch Reserven hat oder per Solar nachgeladen wird. Ein Standby-Charger überträgt einen begrenzten Erhaltungsladestrom von der Bord- zur Starterbatterie — funktioniert aber nur, wenn Verkabelung, Absicherung und Spannungslage zur Batteriechemie passen.',
  priority: 'P2',
  changeFrequency: 'monthly',
  sitemapPriority: 0.7,
  contentRevision: '2026-12',
  sections: [
    {
      id: 'wozu',
      heading: 'Warum die Starterbatterie im Stand leer wird',
      body: [
        'Moderne Basisfahrzeuge (Ducato, Sprinter, Transit, Crafter) verbrauchen auch bei abgezogenem Schlüssel Ruhestrom: Wegfahrsperre, Steuergeräte, Radio-Speicher, Alarmanlage oder nachgerüstete Tracker ziehen oft 20 bis 80 mA. Über einige Wochen Standzeit ohne Fahrt entlädt das eine Blei-Starterbatterie so weit, dass sie sulfatiert oder im Frühjahr nicht mehr startet.',
        'Solange das Fahrzeug am Landstrom hängt, übernehmen viele Werksladegeräte oder Elektroblocks (EBL) die Erhaltungsladung mit. Steht der Camper jedoch im Winterlager ohne 230-V-Anschluss — etwa unter einem Carport, in einer Halle oder mit Solaranlage im Freien — bleibt die Starterbatterie ohne gezielte Rückladung auf sich gestellt.',
        'Ein Standby-Charger (Erhaltungslader) schließt genau diese Lücke: Er zweigt einen kleinen, strombegrenzten Ladestrom (typisch 2 bis 5 A) von der Bordbatterie zur Starterbatterie ab, ohne beide Batterien dauerhaft hart zusammenzuschalten.',
      ],
    },
    {
      id: 'verkabelung-winterlager',
      heading: 'Verkabelung im Winterlager: Anschluss und Absicherung an beiden Polen',
      body: [
        'Der Standby-Charger wird parallel zur bestehenden Ladetechnik zwischen Pluspol der Bordbatterie (Eingang) und Pluspol der Starterbatterie (Ausgang) angeschlossen. Eine gemeinsame Masse zwischen Bord- und Starterbatterie ist erforderlich; je nach Gerät führt zusätzlich eine dünne Masseleitung zum Bezugspunkt des Geräts.',
        `Entscheidend für die Sicherheit ist die zweiseitige Absicherung: Weil sowohl die Bordbatterie als auch die Starterbatterie hohe Kurzschlussströme liefern können, braucht die Verbindungsleitung an beiden Enden eine Sicherung — jeweils so nah wie möglich am Batteriepol, im Modell höchstens ${MAX_UNPROTECTED_CM} cm entfernt.`,
        'Wer das Fahrzeug monatelang ohne Solar- oder Landstrom abstellt, sollte prüfen, ob ein schaltbarer Trennschalter oder eine automatische Abschaltspannung vorhanden ist. Sonst entlädt die Starterbatterie über den Winter schleichend die Bordbatterie mit.',
      ],
      list: {
        items: [
          `Zwei Sicherungen setzen: Eine Sicherung maximal ${MAX_UNPROTECTED_CM} cm hinter dem Pluspol der Bordbatterie, eine zweite maximal ${MAX_UNPROTECTED_CM} cm hinter dem Pluspol der Starterbatterie.`,
          'Leitung kurz und geschützt verlegen: Wer Bord- und Starterbatterie über einen gemeinsamen Verteiler oder die Sitzkonsole erreicht, spart Leitungslänge und Spannungsfall.',
          'Vorhandenen Ladebooster berücksichtigen: Manche Ladebooster (DC-DC-Lader) bieten bereits eine integrierte Rückladefunktion für die Starterbatterie — ein zusätzlicher Standby-Charger wäre dann doppelt und kann die Spannungsüberwachung stören.',
          'Masseverbindung prüfen: Bord- und Starterbatterie müssen über denselben Massepunkt (Chassis oder Minus-Sammelschiene) verbunden sein, sonst fließt kein Ladestrom.',
        ],
      },
      callout: {
        tone: 'warning',
        text: `Eine Leitung zwischen zwei Batterien ist beidseitig gespeist. Eine einzelne Sicherung schützt nur eine Hälfte — bei einem Kurzschluss gegen Karosserie speist die gegenüberliegende Batterie die Fehlerstelle ungeschützt. Deshalb gehören an beide Batteriepole Sicherungen innerhalb von ${MAX_UNPROTECTED_CM} cm.`,
      },
    },
    {
      id: 'kabelquerschnitt-tabelle',
      heading: 'Kabelquerschnitt und Sicherung für 2 A bis 5 A (Modellrechnung)',
      body: [
        `Obwohl ein Standby-Charger nur 2 bis 5 A führt, gilt im 12-V-Bordnetz das mechanische Norm-Minimum von 1,5 mm². Gerechnet wird im Modell mit DIN VDE 0298-4 (Derating ${DERATING_DE}) und einer Planungsgrenze von ${VOLTAGE_DROP_PCT_PLAN_LIMIT} % Spannungsfall über Hin- und Rückleitung.`,
        `Bei 2 A über 4 m einfacher Länge fordert das Modell ${de(BEISPIEL_2A_4M.crossSectionMm2)} mm² (${de(BEISPIEL_2A_4M.voltageDropPercent)} % Spannungsfall, Kriterium Norm-Minimum). Erst bei längeren Leitungen und höheren Strömen übernimmt der Spannungsfall: Bei 3 A über 6 m springt die Empfehlung auf ${de(BEISPIEL_3A_6M.crossSectionMm2)} mm², bei 5 A über 6 m auf ${de(BEISPIEL_5A_6M.crossSectionMm2)} mm².`,
      ],
      table: {
        caption:
          'Bemessung der Standby-Charger-Leitung bei 12 V, einfache Länge (Bordbatterie → Starterbatterie), gerechnet mit dem Modell dieser Auslieferung',
        head: ['Ladestrom', 'Länge (einfach)', 'Querschnitt', 'Spannungsfall', 'Sicherung', 'Bestimmt durch'],
        rows: KABEL_ROWS,
        note: `Gerechnet für 12 V mit doppelter Leitungslänge (Hin- und Rückweg), Derating ${DERATING_DE} und ${VOLTAGE_DROP_PCT_PLAN_LIMIT} % Spannungsfall-Grenze. Größte zulässige Sicherung im Modell: 1,5 mm² bis ${maxSicherung(1.5)}, 2,5 mm² bis ${maxSicherung(2.5)}, 4,0 mm² bis ${maxSicherung(4)}. Beide Batterieenden innerhalb von ${MAX_UNPROTECTED_CM} cm absichern.`,
      },
      subsections: [
        {
          heading: 'Warum „Norm-Minimum“ bei kleinen Strömen dominiert',
          body: [
            'Die Spalte „Bestimmt durch“ zeigt den praktischen Unterschied zu dicken Ladebooster-Leitungen: Bei 2 A bis 5 A auf kurzen Strecken ist nicht die Erwärmung (Strombelastbarkeit) die Grenze, sondern das Norm-Minimum von 1,5 mm² für mechanisch stabile Fahrzeugleitungen. Dünnere Litzen unter 1,5 mm² gehören nicht ungeschützt in den Batterieraum.',
            'Sobald der Standby-Charger 3 bis 5 A über 4 bis 6 m liefert — etwa zwischen Heck-Bordbatterie und Starterbatterie im Fußraum — wird der Spannungsfall maßgeblich. Jedes zehntel Volt Verlust auf der Leitung senkt direkt die Spannung, die an der Starterbatterie ankommt.',
          ],
        },
      ],
      links: [
        {
          href: '/camper-elektrik/kabelquerschnitt/',
          label: 'Kabelquerschnitt im Camper berechnen',
          description: 'Wie Strombelastbarkeit, Spannungsfall und Norm-Minimum zusammenspielen.',
        },
        {
          href: '/camper-elektrik/sicherungen/',
          label: 'Sicherungen richtig auslegen',
          description: 'Leitungsschutz nach I_B ≤ I_n ≤ I_z und Absicherung am Pol.',
        },
      ],
    },
    {
      id: 'lifepo4-spannungsfalle',
      heading: 'Die LiFePO4-Spannungsfalle: 13,2 V Ruhespannung und Dioden-Standby-Charger',
      body: [
        'Ein klassischer, diodenbasierter Standby-Charger (wie der einfache Votronic StandBy-Charger 12 V) wurde ursprünglich für Blei-Bordbatterien entwickelt. Er nutzt eine einfache Halbleiterstrecke mit etwa 0,6 bis 0,7 V Spannungsabfall und begrenzt den Strom, sobald die Bordbatterie geladen wird (typisch über 13,4 bis 14,4 V) und damit deutlich über der Starterbatterie liegt.',
        'Bei einer LiFePO4-Bordbatterie kippt dieses Prinzip in zwei Richtungen — und führt in der Praxis häufig zur Fehldiagnose „Gerät defekt“:',
      ],
      list: {
        items: [
          'Ruhespannung rund 13,2 bis 13,3 V: Eine LiFePO4-Batterie hält selbst ohne aktive Ladung eine Ruhespannung von etwa 13,2 V. Abzüglich 0,6 bis 0,7 V Dioden-Spannungsabfall bleiben am Ausgang nur rund 12,5 bis 12,6 V. Das reicht bei kühler Witterung oder leichtem Ruhestrom oft nicht aus, um eine Blei-Starterbatterie wirklich voll zu halten — die Starterbatterie fällt trotzdem langsam ab.',
          'Dauerhafter Rückfluss ohne Schwelle: Gleichzeitig liegt die LiFePO4-Ruhespannung dauerhaft über einer entladenen Blei-Starterbatterie (12,2 bis 12,4 V). Ein einfacher Dioden-Standby-Charger ohne definierte Einschaltschwelle trennt deshalb nie sauber ab und zieht die LiFePO4-Bordbatterie über Wochen still mit leer — bis das BMS abschaltet.',
          'Lösung 1 — LiFePO4-fähiger Standby-Charger: Geräte mit aktiver Elektronik und programmierbaren oder festen Ein-/Abschaltschwellen (z. B. StandBy-Charger Pro oder vergleichbare spannungsgesteuerte Erhaltungslader) schalten nur durch, wenn die Bordbatterie geladen wird oder ausreichend voll ist, und regeln eine definierte Ausgangsspannung für die Blei-Starterbatterie.',
          'Lösung 2 — MPPT-Solarregler mit zweitem Ausgang: Wer ohnehin eine Solaranlage nutzt, kann einen Dual-Ausgang-MPPT-Regler einsetzen, der einen eigenen, geregelten Erhaltungsladeausgang (typisch 1 bis 2 A) für die Starterbatterie mitbringt — ganz ohne Umweg über die LiFePO4-Ruhespannung.',
        ],
      },
      callout: {
        tone: 'info',
        text: 'Messen statt raten: Liegen am Eingang eines Dioden-Standby-Chargers 13,2 V (LiFePO4 in Ruhe) und am Ausgang nur 12,5 V an, ist das Gerät meist nicht defekt — die Dioden-Vorwärtsspannung frisst schlicht die Differenz, die für eine echte Erhaltungsladung (ca. 13,0 bis 13,2 V an Blei) nötig wäre.',
      },
      links: [
        {
          href: '/camper-elektrik/lifepo4/',
          label: 'LiFePO4 im Camper',
          description: 'Spannungskurve, BMS-Grenzen und Unterschiede zur Bleibatterie.',
        },
        {
          href: '/camper-elektrik/mppt/',
          label: 'MPPT-Laderegler auslegen',
          description: 'Solar-Laderegler, Ströme und Absicherung im Solarkreis.',
        },
      ],
    },
    {
      id: 'ebl-cb516-landstrom',
      heading: 'EBL und CBE CB516: Was ab Werk am Landstrom passiert',
      body: [
        'Viele Serien-Wohnmobile und Kastenwagen (etwa mit Schaudt Elektroblock EBL oder CBE-Verteilung mit CB516-Ladegerät) laden die Starterbatterie am Landstrom bereits mit — aber nach sehr unterschiedlichen Regeln und ausschließlich dann, wenn 230 V Landstrom anliegen.',
      ],
      definitions: [
        {
          term: 'Schaudt EBL (Elektroblock)',
          description:
            'Die meisten Schaudt-EBLs besitzen einen integrierten Erhaltungsladezweig (typisch max. 2 A) für die Starterbatterie. Er ist jedoch nur aktiv, solange das interne 230-V-Ladegerät am Landstrom läuft. Im Winterlager ohne Landstrom — oder wenn das EBL-Ladegerät zugunsten eines externen LiFePO4-Ladegeräts abgeschaltet wurde — wird die Starterbatterie nicht mehr nachgeladen.',
        },
        {
          term: 'CBE CB516 mit Verteiler (z. B. DS300 / DS470)',
          description:
            'Das CB516 selbst ist ein reines Bordbatterie-Ladegerät mit einem Ausgang. Die Erhaltungsladung der Starterbatterie erfolgt erst über die zugehörige CBE-Verteilerbox (sofern die Steuerleitung „S“ bzw. das Relais für Erhaltungsladung angeschlossen ist) — wiederum nur bei anliegendem Landstrom und begrenzt auf wenige Ampere.',
        },
        {
          term: 'Nachrüstung mit externem LiFePO4-Ladegerät',
          description:
            'Wird das Werksladegerät bei einem LiFePO4-Umbau stillgelegt oder durch ein externes Ladegerät direkt an der Bordbatterie ersetzt, entfällt die werksseitige Starterbatterie-Erhaltung oft komplett. Ein LiFePO4-kompatibler Standby-Charger oder ein zweiter Ladegeräte-Ausgang stellt diese Funktion unabhängig vom Landstrom wieder her.',
        },
      ],
      links: [
        {
          href: '/camper-elektrik/laden/',
          label: 'Laden im Camper — Überblick',
          description: 'Ladebooster, Landstrom, Lichtmaschine und Erhaltungsladung im Zusammenhang.',
        },
        {
          href: '/camper-elektrik/230v/',
          label: '230-V-Anlage und Landstrom',
          description: 'CEE-Einspeisung, FI-Schutzschalter und Fachkraft-Vorbehalt.',
        },
      ],
    },
    {
      id: 'fehler',
      heading: 'Typische Fehler bei der Erhaltungsladung',
      list: {
        items: [
          'Nur an einer Batterie absichern: Bei einem Kurzschluss auf der Verbindungsleitung speist die andere Batterie ungeschützt weiter.',
          'Einen reinen Dioden-Standby-Charger ohne Schaltschwellen dauerhaft an eine LiFePO4-Bordbatterie hängen — die Starterbatterie bekommt zu wenig Spannung, während die Bordbatterie langsam entladen wird.',
          'Auf die EBL- oder CB516-Erhaltungsladung verlassen, obwohl das Fahrzeug im Winter ohne 230-V-Landstrom steht.',
          'Leitungen unter 1,5 mm² verlegen, weil „ja nur 2 A fließen“ — mechanisch zu empfindlich und unter dem Norm-Minimum.',
          'Standby-Charger parallel zu einem Ladebooster betreiben, der bereits eine eigene Rückladefunktion besitzt, ohne das Verhalten laut Datenblatt zu prüfen.',
        ],
      },
    },
  ],
  faq: [
    {
      question: 'Wie schließe ich einen Standby-Charger für das Winterlager an?',
      answer: `Der Standby-Charger wird zwischen dem Pluspol der Bordbatterie (Eingang) und dem Pluspol der Starterbatterie (Ausgang) angeschlossen; beide Batterien teilen sich eine gemeinsame Masse. Wichtig sind zwei Sicherungen: je eine innerhalb von ${MAX_UNPROTECTED_CM} cm an beiden Batteriepolen. Für 2 A bis 4 m einfache Länge genügt das Norm-Minimum von ${de(BEISPIEL_2A_4M.crossSectionMm2)} mm² (5-A-Sicherung); bei 3 A über 6 m fordert das Modell ${de(BEISPIEL_3A_6M.crossSectionMm2)} mm².`,
    },
    {
      question: 'Warum funktioniert ein einfacher Standby-Charger an meiner LiFePO4-Batterie nicht richtig?',
      answer:
        'Ein diodenbasierter Standby-Charger verliert etwa 0,6 bis 0,7 V über seine Halbleiterstrecke. Bei einer LiFePO4-Ruhespannung von 13,2 V kommen an der Starterbatterie nur noch rund 12,5 V an — zu wenig, um eine Blei-Starterbatterie dauerhaft voll zu halten. Gleichzeitig trennt eine reine Diode ohne Einschaltschwelle nicht ab, sodass die Bordbatterie langsam entladen wird. Für LiFePO4 braucht es einen LiFePO4-fähigen Standby-Charger mit definierten Schaltschwellen oder einen Dual-Ausgang-MPPT-Regler.',
    },
    {
      question: 'Lädt mein EBL oder das CBE CB516 die Starterbatterie automatisch mit?',
      answer:
        'In vielen Serienfahrzeugen ja — aber nur, solange 230 V Landstrom angeschlossen sind und das Werksladegerät aktiv läuft. Beim CBE CB516 übernimmt nicht das Ladegerät allein, sondern die zugehörige Verteilerbox (z. B. DS300/DS470) die Erhaltungsladung der Starterbatterie über ein Steuersignal. Im Winterlager ohne Landstrom oder nach dem Stilllegen des Werksladegeräts für LiFePO4 findet keine Erhaltungsladung statt.',
    },
    {
      question: 'Braucht die Leitung vom Standby-Charger wirklich zwei Sicherungen?',
      answer: `Ja. Die Leitung verbindet zwei Spannungsquellen mit hohem Kurzschlussstrom — Bordbatterie und Starterbatterie. Eine Sicherung schützt immer nur die Seite hinter ihr. Damit ein Kurzschluss auf halber Strecke von beiden Batterien abgeschaltet wird, gehört jeweils eine Sicherung innerhalb von ${MAX_UNPROTECTED_CM} cm an den Pluspol der Bordbatterie und an den Pluspol der Starterbatterie.`,
    },
  ],
  related: [
    {
      href: '/camper-elektrik/laden/',
      label: 'Laden im Camper — Überblick',
      description: 'Alle Ladewege im Zusammenhang: Lichtmaschine, Booster, Landstrom und Erhaltung.',
    },
    {
      href: '/camper-elektrik/ladebooster/',
      label: 'Ladebooster auslegen',
      description: 'Ladung während der Fahrt, Querschnitte und Rückladefunktionen.',
    },
    {
      href: '/camper-elektrik/lifepo4/',
      label: 'LiFePO4 im Camper',
      description: 'Ruhespannung, BMS-Schutz und Ladekennlinien von Lithium-Batterien.',
    },
    {
      href: '/camper-elektrik/kabelquerschnitt/',
      label: 'Kabelquerschnitt berechnen',
      description: 'Norm-Minimum, Strombelastbarkeit und Spannungsfall bei 12 V.',
    },
    {
      href: '/camper-elektrik/sicherungen/',
      label: 'Sicherungen im Camper',
      description: 'Absicherung am Batteriepol und Koordination mit dem Querschnitt.',
    },
    {
      href: '/planer/',
      label: '12V-Planer öffnen',
      description: 'Batterien, Ladewege und Absicherungen im eigenen Schaltplan prüfen.',
    },
  ],
  sources: [
    {
      label: 'DIN VDE 0298-4',
      detail:
        'Strombelastbarkeit von Leitungen — Bemessungstabelle gerechnet mit dem Modellwert dieser Auslieferung (Derating 0,7 und Norm-Minimum 1,5 mm²).',
      normId: 'din-vde-0298-4',
    },
    {
      label: 'DIN VDE 0100-430',
      detail:
        'Schutz bei Überstrom: Abstimmung von Betriebsstrom, Sicherungsgröße und zulässiger Strombelastbarkeit der Leitung.',
      normId: 'din-vde-0100-430',
    },
    {
      label: 'ISO 13297:2020 Clause 12.1',
      detail:
        'ISO 13297:2020 Clause 12.1 (175 mm, Small Craft; Amd 1:2022); historisch ISO 10133:2000 §8.1 (200 mm, zurückgezogen); 0,2 m ist eine planerinterne Planungsvorgabe.',
      normId: 'iso-13297-2020',
    },
    {
      label: 'DIN VDE 0100-721',
      detail:
        'Elektrische Anlagen in Caravans und Motorcaravans: Bezugsrahmen für 12-V-Absicherung und Fachkraft-Vorbehalt bei 230-V-Landstrom.',
      normId: 'din-vde-0100-721',
    },
  ],
  assumptions: [
    'Gerechnet wird mit 12 V Nennspannung und typischen Erhaltungsladeströmen von 2 A bis 5 A.',
    'Die angegebene Länge ist die einfache Strecke zwischen Bord- und Starterbatterie; das Modell verdoppelt sie für Hin- und Rückleitung.',
    `Derating ${DERATING_DE}, Spannungsfall-Planungsgrenze ${VOLTAGE_DROP_PCT_PLAN_LIMIT} % und ${MAX_UNPROTECTED_CM} cm maximale ungeschützte Leitungslänge sind Modellannahmen des 12V-Planers.`,
  ],
  limits: [
    'Die Seite ersetzt keine Einbauanleitung für konkrete Standby-Charger-, EBL- oder CBE-Modelle — Schaltpläne und Schwellenwerte im jeweiligen Herstellerdatenblatt prüfen.',
    'Fahrzeugspezifische Ruheströme, Trennrelais-Beschaltungen ab Werk und D+-Signale variieren je nach Basisfahrzeug und Ausbauer.',
    'Arbeiten an der 230-V-Landstromanlage (EBL-Einspeisung, CB516-Netzzuleitung) sind ausschließlich Sache einer Elektrofachkraft.',
  ],
};
