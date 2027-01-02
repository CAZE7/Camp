/**
 * lib/seo/content/solartasche-und-verschaltung.ts — Cluster-Seite
 * `/camper-elektrik/solartasche-und-verschaltung/`.
 *
 * Alle elektrischen Kennwerte stammen direkt aus dem Domänenmodell:
 * - Topologie-Vergleich (2s1p vs. 1s2p) aus `solarArrayTopologyOf` (`lib/solar.ts`)
 * - Leitungsquerschnitte und Spannungsfälle für Solartaschen-Zuleitungen aus
 *   `sizeCable` (`lib/cableSizing.ts`) und `voltageDrop`/`dropPercent` (`lib/units.ts`)
 *
 * Kein React, keine App-Importe (ARCHITECTURE-RULES Rule A).
 */

import { DC_NOMINAL_VOLTAGE_V, sizeCable } from '@/lib/cableSizing';
import type { Edge, Node } from '@/lib/domain/graph';
import { COPPER_CONDUCTIVITY_70C_MS_PER_MM2, COPPER_OPERATING_TEMPERATURE_C } from '@/lib/materials';
import {
  SOLAR_CABLE_ISC_FACTOR,
  SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET,
  SOLAR_DESIGN_MIN_TEMPERATURE_C,
  SOLAR_FUSE_ISC_FACTOR,
  SOLAR_ISC_IMPFALLBACK_FACTOR,
  SOLAR_STC_TEMPERATURE_C,
  SOLAR_VOC_TEMP_COEFF_PER_KELVIN,
  solarArrayTopologyOf,
  type MpptSolarArrayTopology,
} from '@/lib/solar';
import { amps, dropPercent, meters, mm2, toNumber, volts, voltageDrop } from '@/lib/units';

import type { SeoPageContent } from '../types';

const MODULE_WATTS = 100;
const MODULE_VOC_V = 22;
const MODULE_VMP_V = 18;
const MODULE_IMP_A = 5.5;
const BATTERY_NOMINAL_FLOAT_V = 13.2;

function fmt(value: number, digits: number): string {
  return value.toFixed(digits).replace('.', ',');
}

function makePanel(id: string): Node {
  return {
    id,
    type: 'solar',
    position: { x: 0, y: 0 },
    data: {
      watts: MODULE_WATTS,
      voc: MODULE_VOC_V,
      vmp: MODULE_VMP_V,
      amps: MODULE_IMP_A,
    },
  };
}

const MPPT_NODE: Node = {
  id: 'mppt-1',
  type: 'mpptController',
  position: { x: 0, y: 0 },
  data: {},
};

const TOPOLOGY_NODES: readonly Node[] = [makePanel('panel-1'), makePanel('panel-2'), MPPT_NODE];

const SERIES_EDGES: readonly Edge[] = [
  { id: 'e-s1', source: 'panel-1', target: 'panel-2', sourceHandle: 'plus', targetHandle: 'minus' },
  { id: 'e-s2', source: 'panel-2', target: 'mppt-1', sourceHandle: 'plus', targetHandle: 'pv-plus' },
];

const PARALLEL_EDGES: readonly Edge[] = [
  { id: 'e-p1', source: 'panel-1', target: 'mppt-1', sourceHandle: 'plus', targetHandle: 'pv-plus' },
  { id: 'e-p2', source: 'panel-2', target: 'mppt-1', sourceHandle: 'plus', targetHandle: 'pv-plus' },
];

function resolveMpptTopology(edges: readonly Edge[], label: string): MpptSolarArrayTopology {
  const result = solarArrayTopologyOf(TOPOLOGY_NODES, edges, SOLAR_DESIGN_MIN_TEMPERATURE_C);
  const mppt = result.byMpptId.get(MPPT_NODE.id);
  if (!mppt) {
    throw new Error(`MPPT-Topologie "${label}" konnte nicht aufgelöst werden`);
  }
  return mppt;
}

const seriesTopology = resolveMpptTopology(SERIES_EDGES, '2s1p');
const parallelTopology = resolveMpptTopology(PARALLEL_EDGES, '1s2p');

const seriesCableCurrentA = toNumber(seriesTopology.combinedIsc) * SOLAR_CABLE_ISC_FACTOR;
const parallelCableCurrentA = toNumber(parallelTopology.combinedIsc) * SOLAR_CABLE_ISC_FACTOR;
const seriesFuseFloorA = toNumber(seriesTopology.combinedIsc) * SOLAR_FUSE_ISC_FACTOR;
const parallelFuseFloorA = toNumber(parallelTopology.combinedIsc) * SOLAR_FUSE_ISC_FACTOR;
const startupOffsetV = toNumber(SOLAR_DEFAULT_STARTUP_VOLTAGE_OFFSET);
const startupTargetV = BATTERY_NOMINAL_FLOAT_V + startupOffsetV;

const TOPOLOGY_ROWS: readonly (readonly string[])[] = [
  ['Topologie-Notation', seriesTopology.notation, parallelTopology.notation],
  [
    'Betriebsspannung Vmp (STC)',
    `${fmt(toNumber(seriesTopology.operatingVmp), 1)} V`,
    `${fmt(toNumber(parallelTopology.operatingVmp), 1)} V`,
  ],
  [
    `Kalt-Leerlaufspannung Voc (${SOLAR_DESIGN_MIN_TEMPERATURE_C} °C)`,
    `${fmt(toNumber(seriesTopology.maxColdVoc), 1)} V`,
    `${fmt(toNumber(parallelTopology.maxColdVoc), 1)} V`,
  ],
  [
    'Kombinierter Betriebsstrom Imp',
    `${fmt(toNumber(seriesTopology.combinedImp), 1)} A`,
    `${fmt(toNumber(parallelTopology.combinedImp), 1)} A`,
  ],
  [
    'Kombinierter Kurzschlussstrom Isc',
    `${fmt(toNumber(seriesTopology.combinedIsc), 2)} A`,
    `${fmt(toNumber(parallelTopology.combinedIsc), 2)} A`,
  ],
  [
    `Stringkabel-Bemessungsstrom (${fmt(SOLAR_CABLE_ISC_FACTOR, 2)} × Isc)`,
    `${fmt(seriesCableCurrentA, 2)} A`,
    `${fmt(parallelCableCurrentA, 2)} A`,
  ],
  [
    `Mindest-Stringsicherung (${fmt(SOLAR_FUSE_ISC_FACTOR, 4)} × Isc)`,
    `${fmt(seriesFuseFloorA, 1)} A`,
    `${fmt(parallelFuseFloorA, 1)} A`,
  ],
  [
    `Reserve zur MPPT-Startspannung (Vbat + ${fmt(startupOffsetV, 0)} V)`,
    `hoch (${fmt(toNumber(seriesTopology.operatingVmp) - startupTargetV, 1)} V über ${fmt(startupTargetV, 1)} V)`,
    `knapp (${fmt(toNumber(parallelTopology.operatingVmp) - startupTargetV, 1)} V zu ${fmt(startupTargetV, 1)} V)`,
  ],
];

type LeadScenario = {
  label: string;
  currentA: number;
  lengthM: number;
  voltageV: number;
};

const PORTABLE_LEAD_SCENARIOS: readonly LeadScenario[] = [
  {
    label: '100 Wp Solartasche, 5 m (PV-Seite, 18 V)',
    currentA: MODULE_IMP_A,
    lengthM: 5,
    voltageV: MODULE_VMP_V,
  },
  {
    label: '100 Wp Solartasche, 10 m (PV-Seite, 18 V)',
    currentA: MODULE_IMP_A,
    lengthM: 10,
    voltageV: MODULE_VMP_V,
  },
  {
    label: '200 Wp Solartasche, 5 m (PV-Seite, 18 V)',
    currentA: MODULE_IMP_A * 2,
    lengthM: 5,
    voltageV: MODULE_VMP_V,
  },
  {
    label: '200 Wp Solartasche, 10 m (PV-Seite, 18 V)',
    currentA: MODULE_IMP_A * 2,
    lengthM: 10,
    voltageV: MODULE_VMP_V,
  },
];

const PORTABLE_LEAD_ROWS: readonly (readonly string[])[] = PORTABLE_LEAD_SCENARIOS.map((scenario) => {
  const sizing = sizeCable(scenario.currentA, scenario.lengthM, scenario.voltageV);
  const thinDrop = voltageDrop(
    amps(scenario.currentA),
    meters(scenario.lengthM),
    mm2(2.5),
    COPPER_CONDUCTIVITY_70C_MS_PER_MM2
  );
  const thinPct = dropPercent(thinDrop, volts(scenario.voltageV));
  return [
    scenario.label,
    `${fmt(scenario.currentA, 1)} A`,
    `${fmt(sizing.crossSectionMm2, 1)} mm²`,
    `${fmt(sizing.voltageDropV, 2)} V (${fmt(sizing.voltageDropPercent, 1)} %)`,
    `${fmt(toNumber(thinDrop), 2)} V (${fmt(thinPct, 1)} %)`,
  ];
});

const portable200Wp10mPv = sizeCable(MODULE_IMP_A * 2, 10, MODULE_VMP_V);
const portable200Wp10mBat12V = sizeCable(14.5, 10, DC_NOMINAL_VOLTAGE_V);

export const SOLARTASCHE_UND_VERSCHALTUNG_CONTENT: SeoPageContent = {
  path: '/camper-elektrik/solartasche-und-verschaltung/',
  slug: 'solartasche-und-verschaltung',
  topicId: 'solartasche-und-verschaltung',
  kind: 'cluster',
  title: 'Solartasche anschließen & Solarmodule verschalten',
  absoluteTitle: true,
  description:
    'Solartasche anschließen (Anderson SB50, SAE), 2s1p vs. 1s2p berechnen, zwei MPPT-Regler abstimmen und Dachkabel wasserdicht verlegen.',
  h1: 'Solartasche anschließen & Solarmodule verschalten',
  lead: 'Ob tragbare Solartasche vor dem Kastenwagen, zwei Dachmodule in Reihe oder parallel oder zwei MPPT-Laderegler an einer Bordbatterie: Die Verschaltung entscheidet über Ertrag bei Teilverschattung, Kabelverluste und sichere Abschaltgrenzen.',
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.7,
  contentRevision: '2027-01',
  sections: [
    {
      id: 'reihe-oder-parallel',
      heading: 'Reihenschaltung (2s1p) vs. Parallelschaltung (1s2p) im Zahlenvergleich',
      body: [
        `Bei zwei baugleichen 100-Wp-Modulen (Voc ${MODULE_VOC_V} V, Vmp ${MODULE_VMP_V} V, Imp ${fmt(MODULE_IMP_A, 1)} A) bleiben die 200 Wp Gesamtleistung gleich — Spannung, Strom und Verschattungsverhalten ändern sich jedoch grundlegend. In Reihe (${seriesTopology.notation}) verdoppelt sich die Spannung auf ${fmt(toNumber(seriesTopology.operatingVmp), 1)} V Vmp, während der Strom bei ${fmt(toNumber(seriesTopology.combinedImp), 1)} A bleibt. Parallel (${parallelTopology.notation}) bleibt die Spannung bei ${fmt(toNumber(parallelTopology.operatingVmp), 1)} V, der Strom verdoppelt sich auf ${fmt(toNumber(parallelTopology.combinedImp), 1)} A.`,
        `Für den Ladestart verlangen viele MPPT-Regler eine PV-Spannung deutlich über der Batteriespannung — im Modell liegt die Startreserve bei +${fmt(startupOffsetV, 0)} V über Vbat (bei ${fmt(BATTERY_NOMINAL_FLOAT_V, 1)} V also ${fmt(startupTargetV, 1)} V). Eine Reihenschaltung überschreitet diese Schwelle auch morgens, abends oder bei warmen Modulen sicher. Dafür steigt die Kalt-Leerlaufspannung bei ${SOLAR_DESIGN_MIN_TEMPERATURE_C} °C auf ${fmt(toNumber(seriesTopology.maxColdVoc), 1)} V — ein 50-V-Regler wäre damit überschritten, erst ab 75 V oder 100 V besteht Reserve.`,
        'Bei Teilverschattung auf dem Camperdach (Dachluke, Markise, Baum) kehrt sich der Vorteil um: In Reihe zieht ein einzelnes verschattetes Modul den gesamten String-Strom herunter, sofern Bypass-Dioden den Strang nicht auf die Restspannung eines Moduls absenken. Parallel liefert das unverschattete Modul unabhängig weiter seinen vollen Strom.',
      ],
      table: {
        caption: `Modellvergleich für 2 × ${MODULE_WATTS} Wp (Voc ${MODULE_VOC_V} V, Vmp ${MODULE_VMP_V} V, Imp ${fmt(MODULE_IMP_A, 1)} A, T_min ${SOLAR_DESIGN_MIN_TEMPERATURE_C} °C)`,
        head: ['Kenngröße', 'Reihenschaltung (2s1p)', 'Parallelschaltung (1s2p)'],
        rows: TOPOLOGY_ROWS,
        note: `Berechnet mit dem NsMp-Topologie-Solver des 12V-Planers (Isc-Fallback ${fmt(SOLAR_ISC_IMPFALLBACK_FACTOR, 2)} × Imp, Temperaturkoeffizient ${fmt(SOLAR_VOC_TEMP_COEFF_PER_KELVIN * 100, 2)} %/K ab ${SOLAR_STC_TEMPERATURE_C} °C STC, Stringkabel ${fmt(SOLAR_CABLE_ISC_FACTOR, 2)} × Isc, Sicherungs-Untergrenze ${fmt(SOLAR_FUSE_ISC_FACTOR, 4)} × Isc).`,
      },
      callout: {
        tone: 'warning',
        text: `Bei ${seriesTopology.notation} erreicht die Kalt-Leerlaufspannung bereits ${fmt(toNumber(seriesTopology.maxColdVoc), 1)} V — ein 50-V-MPPT wird bei Frost beschädigt. Vor dem Verschalten immer die maximale Eingangsspannung im [MPPT-Ratgeber](/camper-elektrik/mppt/) prüfen.`,
      },
      links: [
        {
          href: '/camper-elektrik/mppt/',
          label: 'MPPT-Laderegler richtig auslegen',
          description: 'Kalt-Leerlaufspannung, Stromgrenzen und Stringsicherungen im Detail.',
        },
        {
          href: '/camper-elektrik/solar/',
          label: 'Solaranlage im Camper dimensionieren',
          description: 'Tagesbedarf, Sommer- und Winterertrag sowie Verschattungsabschläge.',
        },
      ],
    },
    {
      id: 'solartasche-anschliessen',
      heading: 'Mobile Solartasche außen anschließen — bei geschlossenen Türen',
      body: [
        'Eine tragbare Solartasche (100 Wp bis 200 Wp) spielt ihre Stärke aus, wenn der Camper im Schatten parkt und das Faltmodul in der Sonne steht. Damit kein Kabel durch Türgummis oder Fenster geklemmt wird, lohnt eine fest verbaute Außen- oder Einstiegssteckdose mit wetterfester Schutzkappe (z. B. im Sitzkasten-Ausschnitt, in einer Außenklappe oder in der Landstrom-Versorgungsbox).',
        'Der MPPT-Laderegler gehört dabei immer fest ins Fahrzeug möglichst nah an die Bordbatterie — niemals nach draußen an die Solartasche. Grund ist der Spannungsfall: Auf der PV-Seite fließen bei 18 V weniger Strom und kleine Verluste stören die Ladeendspannung nicht. Auf der 12-V-Batterieseite würde eine 10-m-Leitung für 200 Wp (rund 14,5 A) nach dem 3-%-Modell bereits ' +
          `${fmt(portable200Wp10mBat12V.crossSectionMm2, 1)} mm² fordern, während auf der 18-V-PV-Seite ${fmt(portable200Wp10mPv.crossSectionMm2, 1)} mm² genügen.`,
      ],
      definitions: [
        {
          term: 'Anderson SB50 (50 A)',
          description:
            'Verpolungssicherer, geschlechtsloser Hochstromstecker bis 50 A. Robust für häufiges Stecken im Außenbereich, für 4 bis 10 mm² geeignet; außen immer mit passender Staub- und Spritzschutzkappe verbauen.',
        },
        {
          term: 'SAE-Stecker (15–30 A)',
          description:
            'Kompakter Zweipol-Stecker, oft ab Werk an Faltmodulen vormontiert. Achtung: Die Polung ist zwischen Herstellern nicht einheitlich — vor dem ersten Anstecken unbedingt Plus und Minus mit dem Multimeter prüfen und bei Bedarf einen SAE-Polwender nutzen.',
        },
        {
          term: 'Sicherung nah an der Batterie',
          description:
            'Zwischen MPPT-Ausgang und Plus-Sammelschiene bzw. Batteriepol sitzt die Leitungssicherung so nah wie möglich am Batteriepol (typisch 15 A bis 25 A, passend zum Leitungsquerschnitt nach I_B ≤ I_n ≤ I_z). Auf der PV-Eingangsseite trennt ein zweipoliger DC-Trennschalter oder eine geeignete Sicherung das Kabel beim Abklemmen.',
        },
      ],
      table: {
        caption:
          'Empfohlene Zuleitung für 100-Wp- und 200-Wp-Solartaschen (PV-Seite bei 18 V Vmp, 3-%-Planungsgrenze)',
        head: [
          'Szenario',
          'Strom Imp',
          'Empfohlener Querschnitt',
          'Spannungsfall (empfohlen)',
          'Zum Vergleich: 2,5 mm²',
        ],
        rows: PORTABLE_LEAD_ROWS,
        note: `Berechnet mit dem Leitungsmodell des 12V-Planers (Kupfer κ ≈ ${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2).replace('.', ',')} m/(Ω·mm²) bei ${COPPER_OPERATING_TEMPERATURE_C} °C, Hin- und Rückleitung 2 × L, 3-%-Planungsgrenze). Dünne Beipackkabel mit 2,5 mm² verlieren bei 200 Wp auf 10 m spürbar Leistung und erwärmen sich unnötig.`,
      },
      links: [
        {
          href: '/camper-elektrik/kabelquerschnitt/',
          label: 'Kabelquerschnitt für 12 V und Solar berechnen',
          description: 'Normreihe, Strombelastbarkeit und Spannungsfall-Tabellen.',
        },
        {
          href: '/camper-elektrik/sicherungen/',
          label: 'Sicherungen nah am Batteriepol auslegen',
          description: 'Schutzorgan, Nennstrom und Absicherung der Ladeleitung.',
        },
      ],
    },
    {
      id: 'dual-mppt',
      heading: 'Zwei MPPT-Laderegler parallel: Dachmodul plus Solartasche ohne Frühabschaltung',
      body: [
        'Dachanlage und portable Solartasche gehören fast immer an zwei getrennte MPPT-Laderegler, weil Neigung, Ausrichtung, Modulspannung und Verschattung unterschiedlich sind. Beide Regler dürfen parallel dieselbe Aufbaubatterie laden — vorausgesetzt, ihre Ladekennlinien und Leitungswege sind sauber aufeinander abgestimmt.',
        'Ein typischer Fehler in der Praxis: Ein fest verbauter Dachregler (z. B. ein klassischer MPP-Regler) regelt plötzlich bei 13,1 V oder halbvoller Batterie ab, sobald der mobile MPPT der Solartasche dazugeschaltet wird. Ursache sind fast immer zwei Effekte, die sich addieren: Erstens hebt ein Spannungsfall auf zu dünnen oder langen Batterieleitungen die gemessene Spannung direkt am Reglerausgang künstlich an. Zweitens schiebt der Regler mit der höheren Absorptions- oder Float-Spannung die Busspannung nach oben — der niedriger eingestellte Regler „sieht" eine vermeintlich volle Batterie und schaltet vorzeitig in die Erhaltungsladung oder ab.',
      ],
      list: {
        ordered: true,
        items: [
          'Beide MPPT-Ausgänge über kurze, ausreichend dicke Leitungen mit eigener Sicherung auf dieselbe Plus- und Minus-Sammelschiene legen (nie über dünne Fahrzeug-Unterverteiler oder lange Umwege schleifen).',
          'An beiden Reglern identische Batteriechemie sowie gleiche Absorptions- und Erhaltungsspannung einstellen (bei LiFePO4 z. B. abgestimmte Ladeschlussspannung laut Batterie-Datenblatt, bei AGM identische Temperaturkompensation).',
          'Die Batterieleitungen beider Regler niederohmig halten (< 1 % Spannungsfall), damit kein Regler seine eigene Klemmenspannung künstlich hochtreibt.',
          'Wenn beide Regler ein gemeinsames Messnetz unterstützen (z. B. gemeinsamer Spannungssensor oder Funk-Synchronisation), diese Funktion aktivieren; bei gemischten Herstellern mindestens Spannungen und Abschaltkriterien manuell angleichen.',
          'Maximalen Gesamt-Ladestrom prüfen: Die Summe aus Dach-MPPT, Solartaschen-MPPT und ggf. Ladebooster darf den zulässigen Ladestrom der Batterie (BMS-Grenze bei LiFePO4 bzw. C/5 bei AGM) nicht überschreiten.',
        ],
      },
      callout: {
        tone: 'info',
        text: 'Mischen von zwei verschiedenen Solarmodulen am selben MPPT-Eingang führt fast immer zu Verlusten: Ungleiche Stringspannungen ziehen den Arbeitspunkt herunter. Ein eigener kompakter MPPT für die Solartasche löst das sauber.',
      },
      links: [
        {
          href: '/camper-elektrik/lifepo4/',
          label: 'LiFePO4-Ladegrenzen und BMS-Ströme prüfen',
          description: 'Ladeschlussspannung, Kälteschutz und maximaler Ladestrom.',
        },
        {
          href: '/camper-elektrik/laden/',
          label: 'Alle Ladequellen im Camper kombinieren',
          description: 'Zusammenspiel aus Solar, Ladebooster und Landstrom.',
        },
      ],
    },
    {
      id: 'dachdurchfuehrung',
      heading: 'Dachdurchführung und Kabelführung am Kastenwagen und Aufstelldach',
      body: [
        'Die beste elektrische Rechnung scheitert, wenn Wasser durch die Dachdurchführung kriecht oder das Solarkabel am Scharnier eines Aufstelldachs nach einer Saison durchscheuert. Eine saubere mechanische Verlegung gehört deshalb direkt zur Solarplanung.',
      ],
      list: {
        items: [
          'Wasserdichte Dachdurchführung mit passenden PG-/M-Kabelverschraubungen wählen und den Leitungsdurchmesser exakt an die Dichtung anpassen (nicht zwei Leitungen durch eine einzelne Runddichtung quetschen).',
          'Kabeldurchführung vollflächig mit UV-beständigem Konstruktionskleber/Dichtstoff (nach Herstellervorgabe gereinigt und geprimert) auf dem Dach abdichten; Schrauben im Blech vermeiden oder zusätzlich dauerelastisch eindichten.',
          'Vor dem Eintritt in die Verschraubung eine kleine Tropfschlaufe legen, damit Regenwasser am tiefsten Punkt abtropft statt entlang der Leitung in die Dichtung zu laufen.',
          'Im Außenbereich ausschließlich UV- und witterungsbeständige, doppelt isolierte Solarkabel (z. B. H1Z2Z2-K) verlegen und alle Steckverbinder (MC4) hochgebunden sowie nicht in stehendem Wasser auf dem Dachblech lagern.',
          'Am Aufstelldach die Leitung im Bereich der hinteren Schere oder Scharniere als flexible Schlaufe mit großzügigem Biegeradius, Wellrohr-/Scheuerschutz und beidseitiger Zugentlastung führen — vor dem endgültigen Fixieren mehrfach komplett öffnen und schließen.',
        ],
      },
      callout: {
        tone: 'info',
        text: 'Im [Dach-Planer](/tools/dach/) kannst du Solarpanels und Dachluken maßstabsgetreu auf deinem Fahrzeugdach anordnen, bevor du die Position der Dachdurchführung festlegst.',
      },
      links: [
        {
          href: '/tools/dach/',
          label: 'Dach-Planer öffnen',
          description: 'Panels und Dachluken auf der Dachfläche platzieren.',
        },
        {
          href: '/rechner/solaranlage/',
          label: 'Solaranlage berechnen',
          description: 'Modulleistung und Ladestrom für deinen Tagesbedarf ermitteln.',
        },
        {
          href: '/planer/',
          label: '12V-Planer öffnen',
          description: 'Solaranlage, MPPT, Sicherungen und Sammelschienen im Schaltplan prüfen.',
        },
      ],
    },
  ],
  faq: [
    {
      question: 'Welcher Stecker eignet sich am besten für eine Außensteckdose der Solartasche?',
      answer:
        'Für eine fest verbaute Außen- oder Einstiegssteckdose ist ein Anderson SB50 mit Wetterschutzkappe am zuverlässigsten: Er ist verpolungssicher, trägt bis 50 A und nimmt problemlos 4 bis 6 mm² Kabel auf. SAE-Stecker sind kompakter und oft vormontiert, erfordern aber zwingend eine Polaritätsprüfung mit dem Multimeter, weil die Belegung je nach Hersteller vertauscht sein kann.',
    },
    {
      question: 'Kann ich zwei MPPT-Laderegler parallel an einer Aufbaubatterie betreiben?',
      answer:
        'Ja, ein Dach-MPPT und ein separater MPPT für die Solartasche dürfen parallel dieselbe Batterie laden. Beide Regler müssen über kurze, dicke Leitungen mit eigener Sicherung an derselben Sammelschiene hängen und auf identische Absorptions- und Erhaltungsspannungen eingestellt sein — sonst erkennt ein Regler durch Spannungsfall oder fremde Ladespannung eine vermeintlich volle Batterie und schaltet zu früh ab.',
    },
    {
      question: 'Soll ich zwei Solarmodule auf dem Camper in Reihe (2s1p) oder parallel (1s2p) verschalten?',
      answer:
        'Bei häufiger Teilverschattung durch Dachluken, Bäume oder Markisen ist die Parallelschaltung (1s2p) meist robuster, weil das unverschattete Modul unabhängig weiterliefert. Die Reihenschaltung (2s1p) punktet bei freier Dachfläche, schwachem Licht und langen Leitungen, weil die doppelte Spannung den MPPT früher startet und den Strom halbiert — solange die Kalt-Leerlaufspannung bei −20 °C sicher unter der Reglergrenze bleibt.',
    },
  ],
  related: [
    { href: '/camper-elektrik/solar/', label: 'Solar im Camper auslegen' },
    { href: '/camper-elektrik/mppt/', label: 'MPPT-Laderegler auslegen' },
    { href: '/camper-elektrik/kabelquerschnitt/', label: '12V-Kabelquerschnitt berechnen' },
    { href: '/camper-elektrik/sicherungen/', label: 'Sicherungen im Camper' },
    { href: '/rechner/solaranlage/', label: 'Solaranlage berechnen' },
    { href: '/tools/dach/', label: 'Dach-Planer öffnen' },
    { href: '/planer/', label: '12V-Planer öffnen' },
  ],
  sources: [
    {
      label: 'NsMp-Topologie und Solar-Faktoren',
      detail: `Reihen-/Parallelvergleich aus dem Solar-Modell im 12V-Planer: Kalt-Voc bei ${SOLAR_DESIGN_MIN_TEMPERATURE_C} °C mit ${fmt(SOLAR_VOC_TEMP_COEFF_PER_KELVIN * 100, 2)} %/K ab ${SOLAR_STC_TEMPERATURE_C} °C, Isc-Fallback ${fmt(SOLAR_ISC_IMPFALLBACK_FACTOR, 2)} × Imp, Stringkabel ${fmt(SOLAR_CABLE_ISC_FACTOR, 2)} × Isc, Mindest-Sicherung ${fmt(SOLAR_FUSE_ISC_FACTOR, 4)} × Isc (NEC 690.8/690.9), MPPT-Startoffset +${fmt(startupOffsetV, 0)} V.`,
      normId: 'nec-690',
    },
    {
      label: 'Leitungsbemessung für Solartaschen',
      detail: `Querschnitte und Spannungsfälle aus dem Leitungsmodell im 12V-Planer bei Kupfer κ ≈ ${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2).replace('.', ',')} m/(Ω·mm²) (${COPPER_OPERATING_TEMPERATURE_C} °C), 3-%-Planungsgrenze und einfacher Leitungslänge L (Hin- und Rückleitung 2 × L).`,
    },
  ],
  assumptions: [
    `Das Vergleichsbeispiel nutzt zwei identische ${MODULE_WATTS}-Wp-Module (Voc ${MODULE_VOC_V} V, Vmp ${MODULE_VMP_V} V, Imp ${fmt(MODULE_IMP_A, 1)} A) ohne explizites Datenblatt-Isc.`,
    `Die Kabeltabelle der Solartasche rechnet mit ${MODULE_VMP_V} V MPP-Spannung auf der PV-Seite (MPPT nah an der Batterie verbaut) und 3 % zulässigem Spannungsfall.`,
  ],
  limits: [
    'Herstellerspezifische Laderegler-Funktionen (VE.Smart, Bluetooth-Sync, Temperaturfühler) und reale Kennlinien einzelner Bypass-Dioden sind im Modell nicht abgebildet.',
    'Die Dachdurchführungs-Checkliste ersetzt keine fahrzeug- oder klebstoffspezifische Montageanleitung.',
  ],
};
