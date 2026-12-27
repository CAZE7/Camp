/**
 * lib/seo/content/powerstation-oder-festverbau.ts — Cluster-Seite
 * `/camper-elektrik/powerstation-oder-festverbau/`.
 *
 * Vergleich tragbare Powerstation gegen 12-V-Festverbau im Camper.
 * Alle elektrischen Rechenwerte für den Festverbau stammen aus den
 * produktiven Rechenmodulen (`sizeBattery`, `sizeCable`, `VDE_BATTERY_DOD`,
 * `VDE_INVERTER_EFFICIENCY`, `dischargeFloorVoltage`) — keine doppelten
 * Formeln (ARCHITECTURE-RULES Rule D).
 */

import {
  formatCrossSectionRange,
  formatMaxCrossSectionLabel,
  formatMaxDesignCurrentLabel,
} from '@/lib/ampacityFormat';
import { sizeBattery, type BatteryChemistry } from '@/lib/batterySizing';
import { DC_NOMINAL_VOLTAGE_V, sizeCable } from '@/lib/cableSizing';
import {
  DEFAULT_SYSTEM_VOLTAGE,
  VDE_BATTERY_DOD,
  VDE_INVERTER_EFFICIENCY,
  dischargeFloorVoltage,
} from '@/lib/vde-standards';

import type { SeoPageContent } from '../types';

const FLOOR_V = dischargeFloorVoltage(DEFAULT_SYSTEM_VOLTAGE);
const CROSS_SECTION_RANGE = formatCrossSectionRange();
const MAX_CROSS_SECTION_LABEL = formatMaxCrossSectionLabel();
const MAX_DESIGN_CURRENT_LABEL = formatMaxDesignCurrentLabel();
const LIFEPO4_DOD_PCT = Math.round((VDE_BATTERY_DOD.LiFePO4 ?? 0.9) * 100);
const AGM_DOD_PCT = Math.round((VDE_BATTERY_DOD.AGM ?? 0.5) * 100);

/** DC-Eingangsstrom eines 12-V-Wechselrichters bei Entladeschlussspannung. */
const inverterInputCurrentA = (outputWatts: number): number =>
  outputWatts / VDE_INVERTER_EFFICIENCY / FLOOR_V;

const formatDe = (value: number, digits = 1): string => value.toFixed(digits).replace('.', ',');

const formatCrossSection = (mm2: number): string => `${formatDe(mm2, 1)} mm²`;

const BATTERY_SCENARIOS: readonly { dailyEnergyWh: number; chemistry: BatteryChemistry; label: string }[] = [
  { dailyEnergyWh: 1000, chemistry: 'LiFePO4', label: '1 000 Wh (LiFePO4)' },
  { dailyEnergyWh: 1000, chemistry: 'AGM', label: '1 000 Wh (AGM)' },
  { dailyEnergyWh: 2000, chemistry: 'LiFePO4', label: '2 000 Wh (LiFePO4)' },
  { dailyEnergyWh: 2000, chemistry: 'AGM', label: '2 000 Wh (AGM)' },
];

const BATTERY_COMPARISON_ROWS = BATTERY_SCENARIOS.map(({ dailyEnergyWh, chemistry, label }) => {
  const result = sizeBattery({
    dailyEnergyWh,
    autonomyDays: 1,
    systemVoltageV: DC_NOMINAL_VOLTAGE_V,
    chemistry,
  });
  return [
    label,
    `${Math.round(result.dodFraction * 100)} %`,
    `${formatDe(result.requiredNominalAh, 1)} Ah`,
    `${result.recommendedNominalAh} Ah`,
    `${formatDe(result.chargeCurrentA, 1)} A (in ${result.chargeWindowHours} h)`,
  ];
});

const INVERTER_SIZING_ROWS = [500, 1000, 1800, 2000].map((watts) => {
  const current = inverterInputCurrentA(watts);
  const sizing = sizeCable(current, 1.5, DC_NOMINAL_VOLTAGE_V);
  const outside = sizing.exceedsStandardRange;
  return [
    `${watts.toLocaleString('de-DE')} W`,
    `${current.toFixed(0)} A`,
    outside
      ? `außerhalb der Normreihe (> ${MAX_CROSS_SECTION_LABEL})`
      : formatCrossSection(sizing.crossSectionMm2),
    outside ? '—' : `${sizing.fuseA ?? '—'} A`,
    outside ? '—' : `${formatDe(sizing.voltageDropPercent, 2)} %`,
  ];
});

const CHARGE_8A = sizeCable(8, 4, DC_NOMINAL_VOLTAGE_V);
const CHARGE_30A = sizeCable(30, 4, DC_NOMINAL_VOLTAGE_V);
const CHARGE_50A = sizeCable(50, 4, DC_NOMINAL_VOLTAGE_V);

const CHARGING_TOPOLOGY_ROWS: readonly (readonly string[])[] = [
  [
    '12-V-Kfz-Steckdose (Zigarettenanzünder)',
    'ca. 8–10 A (~100 W)',
    `${formatCrossSection(CHARGE_8A.crossSectionMm2)} / ${CHARGE_8A.fuseA ?? '—'} A`,
    'Sehr langsam (1 000 Wh dauern > 10 h); Steckkontakt wird bei Dauerlast oft warm.',
  ],
  [
    'DC-DC-Lichtmaschinenlader / Ladebooster (30 A)',
    '30 A (~360–400 W)',
    `${formatCrossSection(CHARGE_30A.crossSectionMm2)} / ${CHARGE_30A.fuseA ?? '—'} A`,
    'Geregelter Ladestrom während der Fahrt; schützt Euro-6-Lichtmaschine und Zuleitung.',
  ],
  [
    'Starker DC-DC-Lader / Ladebooster (50 A)',
    '50 A (~600–700 W)',
    `${formatCrossSection(CHARGE_50A.crossSectionMm2)} / ${CHARGE_50A.fuseA ?? '—'} A`,
    'Schnelles Nachladen großer Speicher; erfordert dicke, sauber abgesicherte Hauptleitung.',
  ],
  [
    'Eigenes Dach- oder Falt-Solarmodul (MPPT)',
    'direkt am Solareingang',
    'nach Modulstrom und Herstellervorgabe',
    'Keine doppelten Wandlungsverluste; maximale Eingangsspannung (Voc bei Kälte) strikt prüfen.',
  ],
  [
    'Laden über vorhandene 12-V-Aufbaubatterie',
    '8–10 A (12 V) oder DC-DC',
    'wie 12-V-Steckdose bzw. DC-DC',
    'Doppelter Speicher- und Wandlungsverlust; nur als Übergangslösung sinnvoll.',
  ],
];

const COMPACT_LFP = sizeBattery({
  dailyEnergyWh: 1000,
  autonomyDays: 1,
  systemVoltageV: DC_NOMINAL_VOLTAGE_V,
  chemistry: 'LiFePO4',
});

const LARGE_LFP = sizeBattery({
  dailyEnergyWh: 2000,
  autonomyDays: 1,
  systemVoltageV: DC_NOMINAL_VOLTAGE_V,
  chemistry: 'LiFePO4',
});

export const POWERSTATION_ODER_FESTVERBAU_CONTENT: SeoPageContent = {
  path: '/camper-elektrik/powerstation-oder-festverbau/',
  slug: 'powerstation-oder-festverbau',
  topicId: 'powerstation-oder-festverbau',
  kind: 'cluster',
  title: 'Powerstation oder 12-V-Festverbau im Camper: Vergleich',
  absoluteTitle: true,
  description:
    'Powerstation oder 12-V-Festverbau im Camper: nutzbare Wh, Kosten, Laden über Lichtmaschine und Solar sowie 230-V-Schutzgrenzen nach DIN VDE 0100-721.',
  h1: 'Powerstation oder 12-V-Festverbau im Camper?',
  lead: 'Eine tragbare Powerstation vereint LiFePO4-Akku, Solarladeregler und 230-V-Wechselrichter in einem Gehäuse — ohne Kabelbau. Ab wann sie eine fest verbaute 12-V-Anlage ersetzt, wo ihre elektrischen Grenzen beim Laden und bei 230 V liegen und wie du sauber entscheidest, zeigt dieser Vergleich.',
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.7,
  contentRevision: '2026-12',
  sections: [
    {
      id: 'vergleich',
      heading: 'Powerstation und 12-V-Festverbau im direkten Vergleich',
      body: [
        'Beide Systeme lösen dieselbe Aufgabe — elektrische Energie speichern und für 12-V- oder 230-V-Verbraucher bereitstellen —, gehen aber technisch völlig verschiedene Wege. Die Powerstation kapselt Speicher, BMS, MPPT-Laderegler und Wechselrichter als geschlossenes Gerät; der Festverbau verteilt einzelne Komponenten im Fahrzeug und verbindet sie über eigene Leitungen und Sicherungen.',
        'Für eine faire Gegenüberstellung zählt nicht die Marketing-Kapazität, sondern die tatsächlich nutzbare Energie am Verbraucher sowie der Aufwand für Laden, Erweiterung und Absicherung.',
      ],
      table: {
        caption:
          'Systemvergleich: Tragbare Powerstation vs. 12-V-Festverbau (Beispielspannen, keine Markenbewertung)',
        head: [
          'Kriterium',
          'Tragbare Powerstation (1–2 kWh Klasse)',
          '12-V-Festverbau (LiFePO4 + Komponenten)',
        ],
        rows: [
          [
            'Nutzbare Energie (Wh)',
            'ca. 800–1 800 Wh (abzüglich Eigenverbrauch und Wechselrichterverlust)',
            `frei skalierbar: ab ${COMPACT_LFP.recommendedNominalAh} Ah (~1 000 Wh) bis ${LARGE_LFP.recommendedNominalAh} Ah (~2 000 Wh) und mehr`,
          ],
          [
            '230-V-Ausgangsleistung',
            'oft 1 000–2 400 W dauerhaft direkt am Gehäuse (intern oft höhere Zellspannung)',
            'frei wählbar; ab 1 800–2 000 W bei 12 V sehr hohe DC-Ströme (> 170 A) oder Wechsel auf 24 V nötig',
          ],
          [
            '12-V-Bordnetz-Integration',
            'begrenzt (meist ein 12-V-Ausgang mit 10–30 A); feste Verbraucher brauchen extra Verteilung',
            'vollständig integriert: Sicherungskasten, Hauptschalter, Licht, Wasserpumpe, Standheizung und Kühlbox',
          ],
          [
            'Erweiterbarkeit & Reparatur',
            'Zusatzakkus herstellergebunden; Defekt an Einzelteil betrifft meist das gesamte Gerät',
            'modular: Batterie, Ladebooster, MPPT und Wechselrichter einzeln tausch- und erweiterbar',
          ],
          [
            'Gewicht & Platzbedarf',
            'ca. 12–25 kg als kompakter Block; tragbar, aber im Fahrzeug formschlüssig zu sichern',
            'ca. 15–35 kg verteilt auf Stauraum (z. B. Sitzkonsole oder Radkasten)',
          ],
          [
            'Einbauaufwand',
            'sehr gering (sofort einsatzbereit; fester Ladeanschluss optional)',
            'mittel bis hoch (Schaltplan, Kabelkonfektion, Sicherungen, Verlegung und Dokumentation)',
          ],
          [
            'Typische Kostenspanne (Beispiel)',
            'ca. 600–1 800 € je nach Kapazität (1–2 kWh) ohne externes Zubehör',
            'ca. 900–2 400 € komplett inkl. LiFePO4, Ladebooster, MPPT, Sicherungen, Kabel und Wechselrichter',
          ],
        ],
        note: 'Die Kostenspannen sind grobe Beispielbereiche für den Vergleich ohne Markenempfehlung; reale Preise schwanken je nach Ausstattung, Ladetechnik und gewünschter Wechselrichterleistung.',
      },
    },
    {
      id: 'energie-und-kosten',
      heading: 'Nutzbare Energie, Kosten pro Wh und der 12-V-Hochstrom-Effekt',
      body: [
        `Im Festverbau entscheidet die Batteriechemie über die nutzbare Energie: Das Modell rechnet mit ${LIFEPO4_DOD_PCT} % Entladetiefe bei LiFePO4 und ${AGM_DOD_PCT} % bei AGM. Für 1 000 Wh nutzbaren Tagesbedarf ohne Reserve erfordert ein 12-V-System rechnerisch ${formatDe(COMPACT_LFP.requiredNominalAh, 1)} Ah (empfohlen ${COMPACT_LFP.recommendedNominalAh} Ah) in LiFePO4 — für 2 000 Wh entsprechend ${formatDe(LARGE_LFP.requiredNominalAh, 1)} Ah (empfohlen ${LARGE_LFP.recommendedNominalAh} Ah).`,
        'Bei kleinen Kapazitäten um 1 kWh liegen Powerstation und kompletter Festverbau preislich oft erstaunlich nah beieinander, weil im Festverbau Grundkosten für Ladebooster, MPPT-Regler, Sicherungsverteiler, Kabelschuhe und Werkzeug anfallen. Ab etwa 2 kWh oder mehreren autarken Tagen sinken die Kosten pro nutzbarer Wattstunde im Festverbau deutlich, weil zusätzlicher LiFePO4-Speicher günstiger skaliert als herstellergebundene Zusatzakkus.',
      ],
      table: {
        caption:
          'Modellrechnung Festverbau bei 12 V (1 Autarkietag, ohne Reservezuschlag — identisch zum Batterierechner)',
        head: [
          'Tagesbedarf & Chemie',
          'Entladetiefe (DoD)',
          'Nennkapazität rechnerisch',
          'Empfohlene Baugröße',
          'Nötiger Ladestrom',
        ],
        rows: BATTERY_COMPARISON_ROWS,
        note: 'Berechnet mit demselben Modell wie der [Batteriekapazitäts-Rechner](/rechner/batteriekapazitaet/). Alterung und Kälte sind nicht enthalten und gehören im Rechner in den sichtbaren Reservezuschlag.',
      },
      subsections: [
        {
          heading: 'Warum 1 800 W an 230 V im 12-V-Festverbau anspruchsvoller sind als in einer Powerstation',
          body: [
            `Tragbare Powerstations liefern oft 1 800 W oder mehr aus einer kompakten Box, weil der interne Akku häufig mit höherer Spannung (z. B. 48 V) arbeitet und die Leitungen zum internen Wechselrichter nur wenige Zentimeter lang sind. Im 12-V-Festverbau dagegen fließt bei ${VDE_INVERTER_EFFICIENCY.toLocaleString('de-DE')} Wirkungsgrad und ${formatDe(FLOOR_V, 1)} V Entladeschlussspannung schon bei 1 000 W ein DC-Strom von rund ${inverterInputCurrentA(1000).toFixed(0)} A — bei 1 800 W sind es rund ${inverterInputCurrentA(1800).toFixed(0)} A.`,
            'Die folgende Tabelle aus dem Leitungsmodell zeigt, warum ein großer 230-V-Verbraucher (Kaffeemaschine, Föhn, Induktion) im 12-V-Festverbau kurze Wege, massive Querschnitte oder den Wechsel auf ein 24-V-Bordnetz verlangt.',
          ],
        },
      ],
      links: [
        {
          href: '/rechner/batteriekapazitaet/',
          label: 'Batteriekapazität für den eigenen Bedarf berechnen',
          description: 'Tagesbedarf, Autarkietage und Chemie direkt durchrechnen.',
        },
        {
          href: '/camper-elektrik/wechselrichter/',
          label: 'Wechselrichter im Camper auslegen',
          description: 'Eingangsstrom, Zuleitung, Absicherung und Leerlaufverbrauch.',
        },
      ],
    },
    {
      id: 'wechselrichter-stroeme',
      heading: 'Rechenvergleich: DC-Zuleitung eines 12-V-Wechselrichters (1,5 m)',
      body: [
        `Wer eine Powerstation der 1 800-W- oder 2 000-W-Klasse durch einen festen 12-V-Wechselrichter ersetzen möchte, sollte den DC-Eingangsstrom nicht unterschätzen. Schon 1 800 W (~${inverterInputCurrentA(1800).toFixed(0)} A, 150,0 mm²) und 2 000 W (~${inverterInputCurrentA(2000).toFixed(0)} A, ${MAX_CROSS_SECTION_LABEL}) liegen am oberen Rand der modellierten Normreihe (${CROSS_SECTION_RANGE}, max. ${MAX_DESIGN_CURRENT_LABEL}); noch höhere Lasten (etwa 3 000 W) überschreiten die Reihe vollständig.`,
      ],
      table: {
        caption:
          'Modellrechnung: DC-Zuleitung am 12-V-Festverbau über 1,5 m einfache Länge (Wirkungsgrad 0,85; U_min 12,0 V)',
        head: [
          '230-V-Dauerleistung',
          'DC-Eingangsstrom',
          'Querschnitt (1,5 m)',
          'Sicherung',
          'Spannungsfall',
        ],
        rows: INVERTER_SIZING_ROWS,
        note: `Werte direkt aus dem Leitungsmodell (DIN VDE 0298-4, Verlegeart B2, Derating 0,7; 3-%-Spannungsfallgrenze). Oberhalb von ${MAX_CROSS_SECTION_LABEL} (${MAX_DESIGN_CURRENT_LABEL}) ist im 12-V-System ein Wechsel auf 24 V oder eine fachlich ausgelegte Sonderlösung erforderlich.`,
      },
    },
    {
      id: 'laden-im-fahrzeug',
      heading: 'Powerstation im Fahrzeug sicher laden: vier Wege im Vergleich',
      body: [
        'In der Praxis scheitern Powerstations im Camper selten an der Speicherkapazität, sondern am Nachladen. Eine leere 1 000-Wh- oder 2 000-Wh-Einheit über die serienmäßige 12-V-Steckdose zu füllen, dauert viele Fahrstunden — und belastet dünne Fahrzeugleitungen samt Steckkontakt dauerhaft nahe ihrer Grenze.',
        'Für einen sicheren Betrieb im Fahrzeug kommen vier Ladetopologien infrage. Die Querschnitte in der Tabelle gelten für eine typische 4-m-Leitung im 12-V-Bordnetz nach dem Leitungsmodell:',
      ],
      table: {
        caption: 'Ladetopologien im Fahrzeug mit Modell-Leitungsbemessung (4 m einfache Länge bei 12 V)',
        head: ['Ladeweg', 'Typischer Ladestrom', 'Leitung / Sicherung (4 m)', 'Praxiseinordnung'],
        rows: CHARGING_TOPOLOGY_ROWS,
        note: 'Jede fest verlegte Ladeleitung ab Starter- oder Aufbaubatterie wird unmittelbar am Batteriepol gegen Kurzschluss abgesichert. Details zur Absicherung stehen auf [Laden im Camper](/camper-elektrik/laden/).',
      },
      subsections: [
        {
          heading: 'Eigenes Solarmodul oder Laden aus der Aufbaubatterie?',
          body: [
            'Wenn bereits eine 12-V-Aufbaubatterie mit Dachsolar vorhanden ist, wirkt das Nachladen der Powerstation aus der Bordbatterie zunächst bequem. Elektrisch entstehen dabei aber mehrfache Verluste (Solar → MPPT → Bordbatterie → DC-DC/Steckdose → Powerstation → 230-V-Wechselrichter), und die 12-V-Steckdose drosselt die Leistung stark.',
            'Ein direkt an den Solareingang der Powerstation angeschlossenes Falt- oder Dachmodul umgeht diesen Umweg und nutzt den internen MPPT-Regler unmittelbar. Dabei müssen Leerlaufspannung (Voc bei Kälte) und maximaler Eingangsstrom strikt im Datenblatt-Fenster der Powerstation bleiben.',
          ],
        },
      ],
      links: [
        {
          href: '/camper-elektrik/laden/',
          label: 'Laden im Camper planen',
          description: 'Lichtmaschine, Ladebooster, Landstrom und Absicherung im Überblick.',
        },
        {
          href: '/camper-elektrik/batterie/',
          label: 'Camper-Batterie dimensionieren',
          description: 'Entladetiefe, Peukert-Effekt und Autarkie für den Festverbau.',
        },
      ],
    },
    {
      id: 'sicherheit-230v',
      heading: '230-V-Sicherheit: IT-Netz, fehlender Schutzleiter (PE) und Normgrenzen',
      body: [
        'Ein häufiger Irrtum in Camper-Foren betrifft die 230-V-Steckdosen einer Powerstation: Obwohl Schuko-Steckdosen verbaut sind, liefern tragbare Powerstations im Inselbetrieb in der Regel ein isoliertes Netz (IT-Netz / Schutztrennung) ohne geerdeten Neutralleiter und ohne Verbindung zur Fahrzeugmasse.',
        'Für ein einzelnes Gerät der Schutzklasse II (Eurostecker, schutzisoliertes Kunststoffgehäuse wie Laptop-Netzteil oder Ladegerät) ist die Schutztrennung vorgesehen. Problematisch wird es, sobald mehrere Geräte über Mehrfachsteckdosen oder Geräte der Schutzklasse I mit Metallgehäuse (z. B. Kaffeemaschine, Wasserkocher, Induktionsplatte) betrieben werden: Ohne definierten Schutzleiter-Potentialausgleich und ohne geerdeten Sternpunkt löst ein nachgeschalteter FI-Schutzschalter (RCD) bei einem ersten Körperschluss nicht wie am öffentlichen Netz aus.',
        'Noch kritischer ist der Versuch, eine Powerstation über Adapter oder Eigenbau-Kabel in fest verlegte Fahrzeug-Steckdosen einzuspeisen. Sobald 230 V fest im Fahrzeug verteilt oder mit Landstrom kombiniert werden, greifen die Anforderungen für elektrische Anlagen in Caravans und Motorcaravans.',
      ],
      callout: {
        tone: 'warning',
        text: 'Fest verlegte 230-V-Anlagen, Einspeisungen, Umschaltungen zwischen Landstrom und Wechselrichter sowie die Prüfung der Schutzmaßnahmen (Schutzleiter, FI/RCD, Abschaltbedingung) gehören nach DIN VDE 0100-721 zwingend in die Hände einer Elektrofachkraft. Keine Powerstation über Eigenbau-Adapter („Selbstmordkabel“) in das Fahrzeug-230-V-Netz einspeisen.',
      },
      links: [
        {
          href: '/camper-elektrik/230v/',
          label: '230-V-Anlage im Camper verstehen',
          description:
            'CEE-Einspeisung, FI-Schutz, Schutzleiterquerschnitt und Abnahme nach DIN VDE 0100-721.',
        },
      ],
    },
    {
      id: 'entscheidung',
      heading: 'Entscheidungshilfe: Wann passt welches System?',
      body: [
        'Die Entscheidung hängt weniger vom Budget ab als vom Fahrzeugkonzept und den dauerhaft betriebenen Verbrauchern. Die folgende Checkliste trennt beide Anwendungsfälle sauber:',
      ],
      list: {
        items: [
          'Powerstation sinnvoll: Wochenend- oder Mietfahrzeug, herausnehmbarer Ausbau, keine fest installierte Diesel-Standheizung oder 12-V-Beleuchtung, gelegentliche 230-V-Nutzung direkt am Gerät und Wunsch nach minimalem Einbauaufwand.',
          'Powerstation sinnvoll: Das Gerät soll auch außerhalb des Fahrzeugs genutzt werden (Garten, Werkstatt, Notstrom zu Hause) und wird unterwegs über Falt-Solar oder einen dedizierten DC-DC-Lader nachgeladen.',
          '12-V-Festverbau sinnvoll: Fest verbaute Verbraucher wie Kompressor-Kühlbox, Diesel-Standheizung, Druckwasserpumpe, Dachlüfter und fest verdrahtete Beleuchtung mit zentralem Sicherungskasten.',
          '12-V-Festverbau sinnvoll: Tagesbedarf über 1 000–1 500 Wh oder mehrtägige Autarkie, fester Dachsolar-Ausbau, schneller Ladebooster (30–50 A) und gewünschte Reparierbarkeit bzw. spätere Erweiterung.',
          '24-V-Festverbau prüfen: Wenn dauerhaft hohe 230-V-Leistungen ab ca. 1 800–2 000 W im Festverbau laufen sollen, weil die DC-Ströme bei 12 V über die Standard-Normreihe hinauswachsen.',
        ],
      },
      callout: {
        tone: 'info',
        text: 'Unsicher, wie groß dein Tagesbedarf wirklich ist? Ermittle zuerst die benötigte Kapazität im [Batteriekapazitäts-Rechner](/rechner/batteriekapazitaet/) und plane einen Festverbau anschließend direkt mit automatischer Kabel- und Sicherungsprüfung im [12V-Planer](/planer/).',
      },
      links: [
        {
          href: '/planer/?template=powerstation-hybrid',
          label: 'Powerstation-Hybrid-Setup im Planer öffnen',
          description:
            'Fertiges Beispiel mit EcoFlow DELTA 2 Max, 200 W Solar, Alternator Charger, 12-V-Verteiler und 230-V-Prüfung.',
        },
        {
          href: '/rechner/batteriekapazitaet/',
          label: 'Batteriekapazität berechnen',
          description: 'Tagesbedarf in Wh und Autarkietage in konkrete Ah umrechnen.',
        },
        {
          href: '/planer/',
          label: '12V-Planer öffnen',
          description: 'Festverbau mit Kabelquerschnitten, Sicherungen und Stückliste planen.',
        },
      ],
    },
  ],
  faq: [
    {
      question: 'Kann eine Powerstation eine feste 12-V-Anlage im Camper vollständig ersetzen?',
      answer:
        'Für einfache Wochenend- oder modulare Ausbauten mit wenigen Verbrauchern ja — vor allem, wenn Kühlbox und Ladegeräte direkt an der Powerstation hängen. Sobald fest verlegte 12-V-Verbraucher wie Diesel-Standheizung, Wasserpumpe, mehrere Lichtkreise und Dachsolar dauerhaft und sicher über einen zentralen Verteiler laufen sollen, ist ein 12-V-Festverbau sauberer, leichter erweiterbar und pro Wattstunde oft günstiger.',
    },
    {
      question: 'Wie lade ich eine Powerstation im Camper während der Fahrt am schnellsten und sichersten?',
      answer: `Die serienmäßige 12-V-Kfz-Steckdose liefert meist nur rund 8–10 A (~100 W) und braucht für 1 000 Wh über zehn Stunden. Schneller und sicherer ist ein dedizierter DC-DC-Lichtmaschinenlader bzw. Ladebooster mit 30 A oder 50 A über eine direkt an der Starterbatterie abgesicherte Leitung. Nach dem Leitungsmodell erfordert eine 4-m-Leitung bei 30 A bereits ${formatCrossSection(CHARGE_30A.crossSectionMm2)} und bei 50 A ${formatCrossSection(CHARGE_50A.crossSectionMm2)} bei 12 V.`,
    },
    {
      question:
        'Soll ich eine Powerstation über ein eigenes Solarmodul oder über die 12-V-Aufbaubatterie laden?',
      answer:
        'Ein direkt an den Solareingang der Powerstation angeschlossenes Modul ist elektrisch deutlich effizienter, weil der interne MPPT-Regler ohne Umweg über die Aufbaubatterie arbeitet. Das Laden aus einer vorhandenen 12-V-Aufbaubatterie verursacht doppelte Wandlungsverluste und ist über den 12-V-Eingang stark leistungsbegrenzt.',
    },
    {
      question:
        'Warum fehlt bei einer Powerstation oft der klassische Schutzleiter (PE) an der 230-V-Steckdose?',
      answer:
        'Tragbare Powerstations erzeugen im Inselbetrieb typischerweise ein ungeerdetes IT-Netz (Schutztrennung). Ein einzelnes schutzisoliertes Gerät der Schutzklasse II lässt sich so betreiben. Bei Geräten der Schutzklasse I mit Metallgehäuse, Mehrfachsteckdosen oder einer festen Einspeisung ins Fahrzeug-230-V-Netz greifen jedoch die Schutzanforderungen nach DIN VDE 0100-721 — Auslegung, Errichtung und Prüfung gehören dann in die Hände einer Elektrofachkraft.',
    },
    {
      question: 'Ab welcher Kapazität ist ein 12-V-Festverbau günstiger als eine Powerstation?',
      answer: `Bei rund 1 000 Wh liegen beide Konzepte häufig in einer ähnlichen Gesamtspanne, weil im Festverbau Grundkosten für Ladebooster, Solarregler, Verteiler, Sicherungen und Verkabelung anfallen. Ab etwa 2 000 Wh nutzbarer Energie (im 12-V-LiFePO4-Modell rund ${LARGE_LFP.recommendedNominalAh} Ah empfohlene Baugröße) skaliert der Festverbau in der Regel günstiger pro nutzbarer Wattstunde und bleibt bei Einzeldefekten modular reparierbar.`,
    },
  ],
  related: [
    { href: '/camper-elektrik/', label: 'Camper-Elektrik planen — Überblick' },
    { href: '/camper-elektrik/batterie/', label: 'Camper-Batterie dimensionieren' },
    { href: '/camper-elektrik/wechselrichter/', label: 'Wechselrichter im Camper auslegen' },
    { href: '/camper-elektrik/laden/', label: 'Laden im Camper: Ladebooster und Landstrom' },
    { href: '/camper-elektrik/230v/', label: '230-V-Anlage und Schutzmaßnahmen' },
    { href: '/rechner/batteriekapazitaet/', label: 'Batteriekapazitäts-Rechner' },
    { href: '/planer/', label: '12V-Planer öffnen' },
  ],
  sources: [
    {
      label: 'Batterie- und Leitungsmodell im 12V-Planer',
      detail: `Entladetiefen (LiFePO4 ${LIFEPO4_DOD_PCT} %, AGM ${AGM_DOD_PCT} %), Wechselrichter-Wirkungsgrad ${VDE_INVERTER_EFFICIENCY.toLocaleString('de-DE')}, Entladeschlussspannung ${formatDe(FLOOR_V, 1)} V sowie Normreihe DIN VDE 0298-4 (B2, Derating 0,7) und 3-%-Spannungsfallgrenze.`,
      normId: 'din-vde-0298-4',
    },
    {
      label: 'DIN VDE 0100-721',
      detail:
        'Elektrische Anlagen in Caravans und Motorcaravans — Anforderungen an 230-V-Anlagen, Schutzmaßnahmen, Einspeisung und Prüfung durch eine Elektrofachkraft.',
      normId: 'din-vde-0100-721',
    },
  ],
  assumptions: [
    'Alle Kapazitäts- und Leitungszahlen für den Festverbau gelten für ein 12-V-System ohne zusätzlichen Reservezuschlag; der Reservezuschlag ist im Batterierechner frei wählbar.',
    'Die genannten Kostenspannen (600–1 800 € bzw. 900–2 400 €) sind orientierende Beispielbereiche ohne Markenbindung; tatsächliche Marktpreise, Werkzeug- und Montagekosten weichen je nach Projekt ab.',
    'Die 4-m-Ladeleitungen in der Ladetabelle sind typische Fahrzeugstrecken (einfache Länge); längere Wege erhöhen den erforderlichen Querschnitt.',
  ],
  limits: [
    'Diese Seite ersetzt keine produktbezogene Prüfung einzelner Powerstation-Modelle (z. B. zulässige Solar-Leerlaufspannung, interne Zellspannung, zulässiger Dauerstrom am 12-V-Ausgang oder Herstellerfreigabe für Erdungsadapter).',
    'Aufbau, Änderung und Erstprüfung fester 230-V-Anlagen im Fahrzeug sowie die Bewertung von Schutzmaßnahmen im IT- oder TN-Netz sind ausschließlich Aufgabe einer Elektrofachkraft nach DIN VDE 0100-721.',
    'Mechanische Ladungssicherung schwerer Powerstations und Fahrzeugzulassung sind nicht Bestandteil dieser elektrischen Auslegung.',
  ],
};
