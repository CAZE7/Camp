/**
 * lib/seo/content/netzvorrangschaltung.ts — Cluster-Seite
 * `/camper-elektrik/netzvorrangschaltung/`.
 *
 * Erklärt die sichere Kombination aus Landstrom, Wechselrichter und
 * Netzvorrangschaltung (NVS / ATS) im Camper: Vergleich externe NVS gegen
 * Kombi-Gerät (MultiPlus), Trennung von Ladegerät/EBL vor der NVS, IT- vs.
 * TN-Netz und FI-Schutz hinter dem Wechselrichter, Diagnose bei auslösendem
 * Landstrom-FI sowie die klaren Grenzen nach DIN VDE 0100-721 und 0100-600.
 *
 * Alle rechnerischen Tabellenwerte stammen direkt aus `lib/acProtection.ts`,
 * `lib/cableSizing.ts` und `lib/vde-standards.ts` — keine zweite Zahlenquelle.
 */

import {
  AC_MODEL_VOLTAGE_V,
  MCB_BREAKING_CAPACITY_KA_OPTIONS,
  MCB_INSTANT_TRIP_MAX_MULTIPLE,
  UPSTREAM_IMPEDANCE_ASSUMPTION_OHM,
  acCableComposition,
  guaranteedTripCurrentA,
  maxLoopImpedanceOhm,
  protectiveEarthCrossSectionMm2,
} from '@/lib/acProtection';
import { formatMaxCrossSectionLabel, formatMaxDesignCurrentLabel } from '@/lib/ampacityFormat';
import { sizeCable } from '@/lib/cableSizing';
import { DEFAULT_SYSTEM_VOLTAGE, VDE_INVERTER_EFFICIENCY, dischargeFloorVoltage } from '@/lib/vde-standards';

import type { SeoPageContent } from '../types';

const FLOOR_V = dischargeFloorVoltage(DEFAULT_SYSTEM_VOLTAGE);
const MAX_CROSS_SECTION_LABEL = formatMaxCrossSectionLabel();
const MAX_DESIGN_CURRENT_LABEL = formatMaxDesignCurrentLabel();

/** DC-Eingangsstrom am 12-V-Bordnetz nach Modellwirkungsgrad und Entladeschlussspannung. */
const inverterInputCurrentA = (outputWatts: number): number =>
  outputWatts / VDE_INVERTER_EFFICIENCY / FLOOR_V;

/** Nennstrom auf der 230-V-Ausgangsseite (rein ohmsch bei Modellspannung). */
const inverterAcCurrentA = (outputWatts: number): number => outputWatts / AC_MODEL_VOLTAGE_V;

const INVERTER_FEED_ROWS = [600, 1000, 1500, 2000].map((watts) => {
  const dcCurrent = inverterInputCurrentA(watts);
  const acCurrent = inverterAcCurrentA(watts);
  const sizing = sizeCable(dcCurrent, 1.5);
  const outside = sizing.exceedsStandardRange;
  return [
    `${watts.toLocaleString('de-DE')} W`,
    `${acCurrent.toFixed(1).replace('.', ',')} A`,
    `${dcCurrent.toFixed(0)} A`,
    outside ? 'außerhalb der Normreihe' : `${sizing.crossSectionMm2.toFixed(1).replace('.', ',')} mm²`,
    outside ? '—' : `${sizing.fuseA ?? '—'} A`,
  ];
});

const AC_PROTECTION_ROWS = ([10, 16] as const).flatMap((rated) =>
  (['B', 'C'] as const).map((characteristic) => {
    const phaseMm2 = rated <= 10 ? 1.5 : 2.5;
    const peMm2 = protectiveEarthCrossSectionMm2(phaseMm2);
    return [
      `${rated} A, Charakteristik ${characteristic}`,
      `${acCableComposition(phaseMm2).label} (PE ${peMm2.toFixed(1).replace('.', ',')} mm²)`,
      `${guaranteedTripCurrentA(rated, characteristic)} A`,
      `${maxLoopImpedanceOhm(rated, characteristic).toFixed(2).replace('.', ',')} Ω`,
    ];
  })
);

const COMPARISON_ROWS: readonly (readonly string[])[] = [
  [
    'Quellentrennung',
    'Zwei allpolig schaltende, gegeneinander verriegelte Schütze/Relais (transferSwitch)',
    'Integriertes Transferrelais im Kombi-Gerät (hasTransferSwitch, z. B. Victron MultiPlus)',
  ],
  [
    'Ladegerät / EBL',
    'Separat vor der NVS direkt an der Landstromverteilung anschließen',
    'Internes Ladegerät ist ab Werk vom Wechselrichter-Ausgang getrennt; externes EBL weiterhin vor dem Eingang abzweigen',
  ],
  [
    'PE-N-Brücke im Inselbetrieb',
    'Muss über Wechselrichter-Datenblatt und Schutzkonzept geklärt werden; viele einfache WR liefern ein IT-Netz',
    'Oft integriertes Erdungsrelais (Ground Relay), das im Inselbetrieb N und PE definiert verbindet',
  ],
  [
    'Umschaltzeit & Fehleranfälligkeit',
    'Typisch 20–50 ms; zusätzliche Klemmstellen und Gehäuse im Verteiler',
    'Oft < 20 ms (USV-fähig); weniger externe Verdrahtung, aber höherer Gerätepreis',
  ],
  [
    'Geeignet für',
    'Nachrüstung bei vorhandenem reinem Wechselrichter und separatem 230-V-Ladegerät',
    'Neubau oder Komplettumbau mit einheitlichem Schutz- und Erdungskonzept',
  ],
];

export const NETZVORRANGSCHALTUNG_CONTENT: SeoPageContent = {
  path: '/camper-elektrik/netzvorrangschaltung/',
  slug: 'netzvorrangschaltung',
  topicId: 'netzvorrangschaltung',
  kind: 'cluster',
  title: 'Netzvorrangschaltung im Camper: NVS, FI-Schutz und Erdung',
  absoluteTitle: true,
  description:
    'Netzvorrangschaltung (NVS) im Camper sicher planen: externe NVS vs. Kombi-Gerät, Ladegerät trennen, IT- vs. TN-Netz, FI-Auslösung prüfen und Planer-Vorlage.',
  h1: 'Netzvorrangschaltung (NVS) im Camper sicher planen',
  lead: 'Wer Landstrom und Wechselrichter über dieselben 230-V-Steckdosen im Camper nutzen will, braucht eine verriegelte Netzvorrangschaltung, eine saubere Trennung des Ladegeräts und ein klares Erdungs- und FI-Konzept. Diese Seite erklärt die Topologie, typische Fehlerquellen nach Nachrüstungen und die Grenzen der Eigenleistung.',
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.7,
  contentRevision: '2026-12',
  sections: [
    {
      id: 'externe-nvs-vs-kombi',
      heading: 'Externe Netzvorrangschaltung vs. Kombi-Wechselrichter',
      body: [
        'Landstrom und Wechselrichter dürfen niemals gleichzeitig auf denselben 230-V-Stromkreis geschaltet werden. Ohne allpolige, gegeneinander verriegelte Umschaltung drohen Rückspeisung in die CEE-Einspeisung, Zerstörung des Wechselrichters und lebensgefährliche Spannung an offenen Steckerkontakten.',
        'Für die automatische Umschaltung gibt es zwei Bauarten: eine externe, mechanisch oder elektrisch verriegelte Netzvorrangschaltung (NVS / ATS) hinter einem reinen Wechselrichter — oder ein Kombi-Gerät aus Wechselrichter, Ladegerät und integriertem Transferrelais (etwa ein Victron MultiPlus). Beide Konzepte erfüllen die Quellentrennung, unterscheiden sich aber deutlich bei Verdrahtung, Erdungsrelais und Fehleranfälligkeit.',
      ],
      table: {
        caption: 'Vergleich: Externe verriegelte NVS gegen Kombi-Wechselrichter mit Transferrelais',
        head: ['Kriterium', 'Externe NVS (transferSwitch)', 'Kombi-Gerät (hasTransferSwitch)'],
        rows: COMPARISON_ROWS,
        note: 'Im 12V-Planer lassen sich beide Varianten abbilden: als eigener Knoten „Netzvorrangschaltung“ (verriegelt) oder als Kombi-Wechselrichter mit aktiviertem Transfer-Schalter.',
      },
    },
    {
      id: 'ladegeraet-ebl-trennen',
      heading: 'Ladegerät und EBL vor der NVS abzweigen — kein Eigenladekreis',
      body: [
        'Der häufigste Planungsfehler bei Nachrüstungen ist ein 230-V-Ladegerät oder ein serienmäßiger Elektroblock (EBL), der hinter der Netzvorrangschaltung am gemeinsamen Steckdosenkreis hängt. Sobald der Wechselrichter läuft, versorgt er dann das Ladegerät — die Batterie lädt sich über Wechselrichter- und Ladeverluste selbst leer, und ein AES-Kühlschrank schaltet fälschlich auf 230-V-Betrieb.',
        'Die richtige Reihenfolge trennt reine Landstrom-Verbraucher konsequent vor der Umschaltung ab: Von der CEE-Einspeisung über den Eingangs-FI/LS geht ein Zweig direkt zum 230-V-Ladegerät (und zum EBL sowie zu einem 230-V-Kühlschrankzweig) — und erst der zweite Zweig führt auf den Landstrom-Eingang der NVS. Hinter dem NVS-Ausgang sitzen ausschließlich die Steckdosen, die sowohl am Landstrom als auch autark über den Wechselrichter laufen sollen.',
        'Die vollständige Topologie mit Landstrom, vorgelagertem 230-V-Ladegerät, verriegelter 16-A-NVS und Wechselrichter kannst du direkt als Vorlage im Planer öffnen: [NVS-Schaltplan im 12V-Planer öffnen](/planer/?template=nvs-230v).',
      ],
      table: {
        caption: `Modellwerte für die 12-V-Zuleitung zum Wechselrichter (1,5 m einfach, η = ${VDE_INVERTER_EFFICIENCY.toLocaleString('de-DE')}, U_min = ${FLOOR_V.toFixed(1).replace('.', ',')} V) und AC-Strom bei ${AC_MODEL_VOLTAGE_V} V`,
        head: [
          'Wechselrichter',
          'AC-Strom (230 V)',
          'DC-Eingangsstrom',
          'DC-Querschnitt (1,5 m)',
          'DC-Sicherung',
        ],
        rows: INVERTER_FEED_ROWS,
        note: `Berechnet mit denselben Funktionen wie im Planer (\`sizeCable\`, \`dischargeFloorVoltage\`, \`VDE_INVERTER_EFFICIENCY\`). Bei 2.000 W (${inverterInputCurrentA(2000).toFixed(0)} A) erreicht die 12-V-Zuleitung über 1,5 m bereits die größte Normstufe (${MAX_CROSS_SECTION_LABEL} / 200 A); oberhalb von ${MAX_DESIGN_CURRENT_LABEL} (etwa bei 3.000 W) überschreitet der Strom die modellierte Normreihe bis ${MAX_CROSS_SECTION_LABEL} — dann sind ein 24-V-Bordnetz oder eine fachlich ausgelegte Sonderleitung nötig.`,
      },
      links: [
        {
          href: '/planer/?template=nvs-230v',
          label: 'NVS-Vorlage (Landstrom + Ladegerät + Wechselrichter) im Planer öffnen',
          description: 'Vorkonfigurierte 230-V-Topologie mit verriegelter 16-A-NVS und getrenntem Ladegerät.',
        },
        {
          href: '/camper-elektrik/kuehlschrank-12v/',
          label: 'AES- & 12-V-Kühlschrank richtig vom Wechselrichter trennen',
          description: 'Warum der 230-V-Kühlschrankzweig vor der NVS liegt und wie 12 V / D+ arbeiten.',
        },
      ],
    },
    {
      id: 'it-vs-tn-erdung-fi',
      heading: 'IT-Netz vs. TN-Netz, PE-N-Brücke und FI hinter dem Wechselrichter',
      body: [
        'Am Campingplatz speist die CEE-Säule ein geerdetes Netz (TN-S bzw. TT): Außenleiter (L) und Neutralleiter (N) haben einen definierten Bezug zur Erde (PE). Tritt ein Körperschluss an einem Metallgehäuse der Schutzklasse I auf, fließt ein Fehlerstrom über den Schutzleiter zurück zur Quelle — der 30-mA-FI erkennt die Differenz zwischen L und N und schaltet ab.',
        'Im autarken Wechselrichterbetrieb fehlt diese Erdverbindung zunächst: Ein einfacher, potentialfreier Wechselrichter bildet ein isoliertes IT-Netz. Ein normaler 30-mA-FI hinter einem rein isolierten Ausgang kann beim ersten Erdschluss nicht auslösen, weil kein geschlossener Fehlerstromkreis über PE zurück zur Quelle existiert. Für ein einzelnes Gerät der Schutzklasse I direkt am Wechselrichter ist daher die Schutztrennung ohne nachgeschaltete Mehrfachverteilung üblich; sobald mehrere Steckdosen über eine Verteilung und eine NVS versorgt werden, muss das Schutzkonzept eindeutig festgelegt sein.',
        'Kombi-Geräte mit internem Erdungsrelais oder fachgerecht verschaltete TN-Inselnetze schließen im Inselbetrieb eine definierte PE-N-Brücke vor dem ausgangsseitigen FI, öffnen diese Brücke aber zwangsweise, sobald Landstrom anliegt. Bei halbleitergesteuerten Quellen (Wechselrichter) reicht ein einfacher Typ-AC-FI nicht aus; je nach Herstellerfreigabe und möglichen glatten Gleichfehlerströmen ist ein FI Typ A, Typ F oder allstromsensitiver Typ B erforderlich. Das Modell bewertet AC-Kanten mit Schutzleiter nach IEC 60364-5-54 und LS-Auslösung nach IEC 60898-1 (B = ' +
          `${MCB_INSTANT_TRIP_MAX_MULTIPLE.B}× In, C = ${MCB_INSTANT_TRIP_MAX_MULTIPLE.C}× In, Icn ${MCB_BREAKING_CAPACITY_KA_OPTIONS.join('/')} kA).`,
      ],
      table: {
        caption: `AC-Schutzorgane, Schutzleiter und zulässiger Schleifenwiderstand (2/3-Regel bei ${AC_MODEL_VOLTAGE_V} V)`,
        head: [
          'Schutzorgan',
          'Leitung & PE (IEC 60364-5-54)',
          'Garantierter Auslösestrom',
          'Max. Zs (2/3-Regel)',
        ],
        rows: AC_PROTECTION_ROWS,
        note: `Die Zs-Werte gelten für den Landstrombetrieb (TN-Netz, Modellannahme vorgelagerte Impedanz ${UPSTREAM_IMPEDANCE_ASSUMPTION_OHM.toLocaleString('de-DE')} Ω). Im Wechselrichter-Inselbetrieb ist der Kurzschlussstrom elektronisch begrenzt — die magnetische LS-Abschaltung greift dort in der Regel nicht.`,
      },
      callout: {
        tone: 'warning',
        text: 'Eine dauerhafte PE-N-Brücke darf niemals am Landstrom aktiv bleiben. Eine falsch gesetzte Brücke hinter einem FI führt zum sofortigen Auslösen des Schutzschalters — oder gefährdet im Fehlerfall die Schutzfunktion. Erdungsrelais, Potentialausgleich und FI-Typ legt die Elektrofachkraft nach Gerätehandbuch fest.',
      },
    },
    {
      id: 'fi-loest-aus-checkliste',
      heading: 'Checkliste: Landstrom-FI löst nach NVS-Nachrüstung aus',
      body: [
        'Löst der FI im Camper oder an der Campingplatzsäule unmittelbar oder wenige Sekunden nach dem Einstecken des Landstroms aus, liegt die Ursache bei NVS-Nachrüstungen fast immer an einer unerlaubten Neutralleiter- oder PE-Verbindung. Die folgende Checkliste strukturiert, was vor Ort durch eine Elektrofachkraft geprüft und gemessen werden muss:',
      ],
      list: {
        ordered: true,
        items: [
          'Neutralleiter (N) und Schutzleiter (PE) getrennt prüfen: Hinter dem Eingangs-FI darf N nirgends mit PE oder der Fahrzeugmasse verbunden sein (auch nicht über eine fest verdrahtete PE-N-Brücke im Wechselrichter).',
          'N-Schienen von Landstrom- und Wechselrichterkreis trennen: Werden zwei FI-Schalter verbaut, braucht jeder FI seine eigene Neutralleiterschiene. Ein gemeinsamer N-Block lässt den vorgelagerten FI sofort auslösen.',
          'Allpolige Umschaltung (L und N) verifizieren: Die NVS muss sowohl L als auch N zweipolig und mit Zwangspause umschalten; klebende Relaiskontakte oder einpolige Umschaltung erzeugen Fehlerströme.',
          'Position von EBL, Ladegerät und 230-V-Kühlschrank prüfen: Hängen EBL oder Ladegerät fälschlich hinter der NVS statt davor, entstehen beim Umschalten ungewollte Rückspeise- und Fehlerstrompfade.',
          'Ableitströme und Netzfilter messen: Mehrere Schaltnetzteile (Ladegerät, EBL, Wechselrichter-Filter) summieren kapazitive Ableitströme gegen PE. Die Fachkraft misst Isolationswiderstand (R_iso) und Differenzstrom nach DIN VDE 0100-600.',
        ],
      },
    },
    {
      id: 'normen-und-fachkraft',
      heading: 'Normgrenzen: DIN VDE 0100-721 und Erstprüfung nach DIN VDE 0100-600',
      body: [
        'Für 230-V-Anlagen in Caravans und Motorcaravans gilt DIN VDE 0100-721; die Erstprüfung vor Inbetriebnahme folgt DIN VDE 0100-600. Dazu gehören Durchgängigkeit des Schutzleiters und Potentialausgleichs zur Fahrzeugkarosserie, Isolationsmessung, Prüfung der Abschaltbedingungen sowie reale Auslösezeit- und Auslösestrommessungen an jedem FI-Schutzschalter.',
        'Der 12V-Planer hilft dabei, die Topologie (Landstrom, vorgelagertes Ladegerät, verriegelte NVS, Wechselrichter und Steckdosenkreise) sauber zu strukturieren und Kabelquerschnitte sowie Schutzorgane vorab rechnerisch zu prüfen. Errichtung, Klemmenprüfung, Verifikation der PE-N-Verhältnisse und die messtechnische Abnahme bleiben zwingend Aufgabe einer Elektrofachkraft.',
      ],
      callout: {
        tone: 'warning',
        text: '230-V-Installationen, Eingriffe in den Schutzleiter, die Einrichtung einer PE-N-Brücke und die Erstprüfung nach DIN VDE 0100-600 dürfen nur durch eine Elektrofachkraft ausgeführt und dokumentiert werden.',
      },
    },
  ],
  faq: [
    {
      question: 'Warum darf das 230-V-Ladegerät oder der EBL nicht hinter der Netzvorrangschaltung hängen?',
      answer:
        'Hängt das Ladegerät hinter der NVS, versorgt der Wechselrichter im Autarkbetrieb das eigene Ladegerät. Die Batterie entlädt sich im Kreis über Wandlungsverluste, statt nur die gewünschten Steckdosen zu speisen. Deshalb werden Ladegerät, EBL und ggf. ein 230-V-Kühlschrankzweig immer vor der NVS direkt am Landstromzweig abgegriffen.',
    },
    {
      question: 'Löst ein normaler 30-mA-FI hinter einem Wechselrichter ohne Erdung aus?',
      answer:
        'Nein. Bildet der Wechselrichter ein isoliertes IT-Netz ohne Verbindung zwischen Neutralleiter und Schutzleiter, kann beim ersten Körperschluss kein Fehlerstrom über PE zur Quelle zurückfließen — der FI erkennt keine Stromdifferenz und löst nicht aus. Für mehrere Steckdosen hinter dem Wechselrichter braucht es ein abgestimmtes Schutzkonzept nach Gerätehandbuch (etwa ein definiertes TN-Inselnetz mit geschaltetem Erdungsrelais und geeignetem FI-Typ) durch eine Elektrofachkraft.',
    },
    {
      question: 'Warum fliegt der Landstrom-FI kurz nach dem Einstecken bei einer nachgerüsteten NVS?',
      answer:
        'Typische Ursachen sind eine noch aktive PE-N-Brücke hinter dem Eingangs-FI, eine gemeinsam genutzte Neutralleiterschiene zwischen zwei FI-Kreisen, eine nicht allpolig schaltende Umschaltung oder zu hohe summierte Ableitströme aus EBL, Ladegerät und Wechselrichter-Netzfiltern. Eine Elektrofachkraft klärt das per Isolations- und Differenzstrommessung nach DIN VDE 0100-600.',
    },
    {
      question: 'Brauche ich hinter dem Wechselrichter einen FI Typ A oder Typ B?',
      answer:
        'Ein Typ-AC-FI ist für Wechselrichter nicht geeignet. Je nach Schaltungstopologie des Wechselrichters können glatte Gleichfehlerströme entstehen, die einen Typ-A-FI vormagnetisieren („blind“ machen). Deshalb ist für Halbleiterquellen im Planer Typ B die formale Standardanforderung, sofern der Hersteller nicht ausdrücklich einen anderen Typ (z. B. Typ A oder Typ F) für sein Gerät freigibt.',
    },
  ],
  related: [
    { href: '/planer/?template=nvs-230v', label: 'NVS-Schaltplan im 12V-Planer öffnen' },
    { href: '/camper-elektrik/230v/', label: '230-V-Anlage im Camper: Landstrom und FI' },
    { href: '/camper-elektrik/wechselrichter/', label: 'Wechselrichter im Camper auslegen' },
    { href: '/camper-elektrik/sicherungen/', label: 'Sicherungen im Camper richtig setzen' },
    { href: '/camper-elektrik/kuehlschrank-12v/', label: '12-V-Kühlschrank: AES, D+ und 230-V-Trennung' },
    { href: '/camper-elektrik/', label: 'Camper-Elektrik planen — Überblick' },
    { href: '/ueber-12v-planer/', label: 'Über 12V-Planer: Rechengrundlagen und Grenzen' },
  ],
  sources: [
    {
      label: 'DIN VDE 0100-721',
      detail: 'Errichten von Niederspannungsanlagen — Elektrische Anlagen von Caravans und Motorcaravans.',
      normId: 'din-vde-0100-721',
    },
    {
      label: 'DIN VDE 0100-600',
      detail:
        'Prüfungen (Erstprüfung): Durchgängigkeit der Schutzleiter, Isolationswiderstand, Fehlerschutz, RCD-Auslösezeit und 2/3-Regel für den Schleifenwiderstand (Anhang D.6.4.3.7.2).',
      normId: 'din-vde-0100-600',
    },
    {
      label: 'IEC 60364-5-54, Tabelle 54.2 & IEC 60898-1',
      detail: `Schutzleiter-Mindestquerschnitt und magnetische Schnellauslösebereiche B (${MCB_INSTANT_TRIP_MAX_MULTIPLE.B}× In) / C (${MCB_INSTANT_TRIP_MAX_MULTIPLE.C}× In) mit Abschaltvermögen ${MCB_BREAKING_CAPACITY_KA_OPTIONS.join('/')} kA.`,
      normId: ['iec-60364-5-54', 'iec-60898-1'],
    },
    {
      label: 'Modellwerte im 12V-Planer',
      detail: `Wechselrichter-Wirkungsgrad ${VDE_INVERTER_EFFICIENCY.toLocaleString('de-DE')}, Entladeschlussspannung ${FLOOR_V.toFixed(1).replace('.', ',')} V bei ${DEFAULT_SYSTEM_VOLTAGE} V Nennspannung sowie AC-Modellspannung ${AC_MODEL_VOLTAGE_V} V.`,
    },
  ],
  assumptions: [
    'Der 12V-Planer arbeitet als Single-Line-Topologiemodell: Er prüft Quellentrennung (`transferSwitch` mit Verriegelung oder Kombi-Wechselrichter), AC-Kabelquerschnitt, Schutzleiterzuordnung und Schutzorgane, simuliert aber keine getrennte Einzelader-Neutralleiterführung.',
    `Für die Landstrom-Schleifenimpedanz gilt die Modellannahme ${UPSTREAM_IMPEDANCE_ASSUMPTION_OHM.toLocaleString('de-DE')} Ω (CEE-16-A-Näherung); im Betrieb zählt ausschließlich der vor Ort gemessene Wert.`,
    `Die DC-Zuleitungstabelle rechnet konservativ mit 1,5 m einfacher Länge, Wirkungsgrad ${VDE_INVERTER_EFFICIENCY.toLocaleString('de-DE')} und ${FLOOR_V.toFixed(1).replace('.', ',')} V Entladeschlussspannung.`,
  ],
  limits: [
    'Aufbau, Änderung, PE-N-Brücken-Konfiguration und Erstprüfung nach DIN VDE 0100-600 sind ausschließlich Aufgaben einer Elektrofachkraft — dieser Leitfaden und der 12V-Planer ersetzen keine Abnahme.',
    'Der Planer simuliert keine getrennte Neutralleiter-Klemmung, keine kapazitiven Ableitströme und keine Vor-Ort-Isolations- oder Schleifenmessungen.',
    'Herstellerspezifische Erdungsrelais, interne Schutztrennung und RCD-Freigaben richten sich zwingend nach dem jeweiligen Gerätehandbuch.',
  ],
};
