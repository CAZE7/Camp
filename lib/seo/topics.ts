/**
 * lib/seo/topics.ts — der Themenbaum von Camp.
 *
 * Die Architektur ist bewusst ein Baum und kein Etikettensatz: Eine
 * Unterseite kennt ihr Elternthema, daraus entsteht die Brotkrumenspur
 * („Start → Camper-Elektrik → Kabelquerschnitt") und daraus wiederum die
 * Prüfung, ob zwischen Pillar und Cluster wirklich ein Verweis steht (§27).
 *
 * Zwei Regeln, die hier festgeschrieben sind:
 *   1. Tiefe ist erlaubt, aber begründet: `lifepo4` und `agm` hängen unter
 *      `batterie`, `mppt` unter `solar` — weil sie ohne diesen Kontext nicht
 *      zu erklären sind. Alle übrigen Elektrik-Themen hängen direkt am Pillar.
 *   2. Ein Thema ohne Seite hat trotzdem einen Eintrag, wenn es einen Platz
 *      in der Navigation hat (`rechner`, `vertrauen`) — der Inventar-Test
 *      verlangt umgekehrt, dass jede Seite ein bekanntes Thema nennt.
 */

export type TopicId = string;

export type Topic = {
  id: TopicId;
  /** Anzeigename in Brotkrumen, Verweislisten und Navigation. */
  label: string;
  /** Elternthema; ohne Angabe ist das Thema eine Wurzel. */
  parent?: TopicId;
  /** Pillar-Seite des Themas (Pfad im Export), falls sie existiert. */
  path?: string;
  /** Rolle im Graph — Pillars verbinden, Cluster vertiefen. */
  role: 'wurzel' | 'pillar' | 'cluster' | 'nebenbereich';
  /** Ein Satz, was den Nutzer hier erwartet (auch im Pillar-Raster sichtbar). */
  summary: string;
};

export const TOPICS: readonly Topic[] = [
  {
    id: 'start',
    label: 'Startseite',
    path: '/',
    role: 'wurzel',
    summary: 'Einstieg: Reihenfolge, Werkzeuge und Wissensseiten.',
  },
  {
    id: 'camper-elektrik',
    label: 'Camper-Elektrik',
    path: '/camper-elektrik/',
    role: 'pillar',
    summary: 'Elektrik im Camper planen: von der Batterie über Kabel und Sicherungen bis zum Schaltplan.',
  },
  {
    id: 'kabelquerschnitt',
    label: 'Kabelquerschnitt',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/kabelquerschnitt/',
    role: 'cluster',
    summary: 'Welche Leitung gehört an welchen Verbraucher? Querschnitt über Strom und Länge bestimmen.',
  },
  {
    id: 'spannungsabfall',
    label: 'Spannungsabfall',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/spannungsabfall/',
    role: 'cluster',
    summary: 'Wie viel Spannung verliert eine Leitung, und wann wird es für den Verbraucher zu wenig?',
  },
  {
    id: 'sicherungen',
    label: 'Sicherung berechnen',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/sicherungen/',
    role: 'cluster',
    summary: 'Wo sitzt die Sicherung, wie groß darf sie sein und was schützt sie eigentlich?',
  },
  {
    id: 'batterie',
    label: 'Batterie',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/batterie/',
    role: 'cluster',
    summary: 'Kapazität, Entladetiefe und Nutzungsdauer der Aufbaubatterie richtig bemessen.',
  },
  {
    id: 'lifepo4',
    label: 'LiFePO4',
    parent: 'batterie',
    path: '/camper-elektrik/lifepo4/',
    role: 'cluster',
    summary: 'Lithium-Eisenphosphat im Camper: Entladetiefe, BMS, Temperaturen und Ladegrenzen.',
  },
  {
    id: 'lifepo4-umruesten',
    label: 'LiFePO4 umrüsten',
    parent: 'lifepo4',
    path: '/camper-elektrik/lifepo4-umruesten/',
    role: 'cluster',
    summary:
      'Von AGM auf LiFePO4 umrüsten: Checkliste für EBL, Ladebooster und Sicherung, BMS-Diagnose (OVP/UVP) und SmartShunt.',
  },
  {
    id: 'agm',
    label: 'AGM',
    parent: 'batterie',
    path: '/camper-elektrik/agm/',
    role: 'cluster',
    summary: 'AGM und Gel: 50 % Entladetiefe, Ladekennlinie und der Vergleich mit LiFePO4.',
  },
  {
    id: 'ladebooster',
    label: 'Ladebooster',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/ladebooster/',
    role: 'cluster',
    summary:
      'Ladung aus der Lichtmaschine: Trennrelais oder DC-DC, 30 A oder 50 A — und welcher Querschnitt dazu gehört.',
  },
  {
    id: 'solar',
    label: 'Solar',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/solar/',
    role: 'cluster',
    summary: 'Wie viel Modulleistung deckt den Tagesverbrauch — im Sommer und im Winter?',
  },
  {
    id: 'mppt',
    label: 'MPPT-Laderegler',
    parent: 'solar',
    path: '/camper-elektrik/mppt/',
    role: 'cluster',
    summary: 'Laderegler auslegen: Spannungsfenster, Kalt-Leerlaufspannung, Ströme und Sicherungen.',
  },
  {
    id: 'solartasche-und-verschaltung',
    label: 'Solartasche & Verschaltung',
    parent: 'solar',
    path: '/camper-elektrik/solartasche-und-verschaltung/',
    role: 'cluster',
    summary:
      'Solartasche außen anschließen, 2s1p vs. 1s2p verschalten, Dual-MPPT abstimmen und Dachkabel führen.',
  },
  {
    id: 'wechselrichter',
    label: 'Wechselrichter',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/wechselrichter/',
    role: 'cluster',
    summary: '230 V aus 12 V: Wirkungsgrad, Leerlaufverbrauch, Kabel und Absicherung.',
  },
  {
    id: '230v',
    label: '230-V-Anlage',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/230v/',
    role: 'cluster',
    summary: 'Landstrom im Fahrzeug: Einspeisung, FI-Schutz, Absicherung und Abnahme.',
  },
  {
    id: 'netzvorrangschaltung',
    label: 'Netzvorrangschaltung (NVS)',
    parent: '230v',
    path: '/camper-elektrik/netzvorrangschaltung/',
    role: 'cluster',
    summary:
      'Landstrom und Wechselrichter sicher trennen: NVS vs. Kombi-Gerät, Ladegerät-Abzweig, IT-/TN-Netz und FI-Diagnose.',
  },
  {
    id: 'schaltplan',
    label: 'Schaltplan',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/schaltplan/',
    role: 'cluster',
    summary: 'Vom Aufbau des Plans bis zur Stückliste — und wie daraus die Verdrahtung wird.',
  },
  {
    id: 'schaltplan-programme',
    label: 'Schaltplan-Programme im Vergleich',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/schaltplan-programme/',
    role: 'cluster',
    summary: 'Kostenlose Programme für den Camper-Schaltplan: was sie rechnen und was sie nur zeichnen.',
  },
  {
    id: 'stromverbrauch',
    label: 'Stromverbrauch',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/stromverbrauch/',
    role: 'cluster',
    summary: 'Welche Verbraucher brauchen wie viel Strom — und wie groß muss die Batterie sein?',
  },
  {
    id: 'kuehlschrank-12v',
    label: '12-V-Kühlschrank',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/kuehlschrank-12v/',
    role: 'cluster',
    summary:
      'Kompressor vs. Absorber auf 12 V: Kabelquerschnitt, Unterspannungs-Diagnose, AES/D+ und Umrüstung.',
  },
  {
    id: 'fehler',
    label: 'Elektrik-Fehler',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/fehler/',
    role: 'cluster',
    summary: 'Die häufigsten Elektrik-Fehler im Selbstausbau — und wie man sie vermeidet.',
  },
  {
    id: 'laden',
    label: 'Laden',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/laden/',
    role: 'cluster',
    summary: 'Wie lädt die Bordbatterie — Lichtmaschine, Landstrom, Solar und Ladebooster im Vergleich.',
  },
  {
    id: 'ebl-integration',
    label: 'EBL-Integration',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/ebl-integration/',
    role: 'cluster',
    summary:
      'Elektroblock ab Werk (Schaudt EBL, CBE DS300, Nordelettronica) mit LiFePO4, Ladebooster, MPPT und Shunt erweitern.',
  },
  {
    id: 'standby-charger',
    label: 'Standby-Charger',
    parent: 'laden',
    path: '/camper-elektrik/standby-charger/',
    role: 'cluster',
    summary:
      'Erhaltungsladung der Starterbatterie aus der Bordbatterie: Verkabelung, Absicherung, LiFePO4-Spannungsfalle sowie EBL und CB516.',
  },
  {
    id: 'powerstation-oder-festverbau',
    label: 'Powerstation oder Festverbau',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/powerstation-oder-festverbau/',
    role: 'cluster',
    summary:
      'Tragbare Powerstation oder 12-V-Festverbau im Camper: nutzbare Energie, Laden im Fahrzeug und 230-V-Schutzgrenzen.',
  },
  {
    id: 'fiat-ducato',
    label: 'Fiat Ducato Elektrik',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/fiat-ducato/',
    role: 'cluster',
    summary: 'Ducato, Boxer und Jumper: Sitzkonsole, Leitungslängen L1–L4, Euro-6-Lichtmaschine, D+ und EBL.',
  },
  {
    id: 'vw-t6',
    label: 'VW T6 & T6.1 Elektrik',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/vw-t6/',
    role: 'cluster',
    summary:
      'T6 und T6.1 (KR/LR): Zweitbatterie unter dem Fahrersitz, Landstrom-Einführung, SmartShunt und Booster.',
  },
  {
    id: 'mercedes-sprinter',
    label: 'Mercedes Sprinter Elektrik',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/mercedes-sprinter/',
    role: 'cluster',
    summary:
      'Sprinter 906, 907 & VS30 (L1–L4): Sitzkasten, EK1-Klemmleiste, PSM/D+, SAM-Modul, Massepunkte und Booster.',
  },
  {
    id: 'ford-transit-crafter',
    label: 'Ford Transit, VW Crafter & MAN TGE Elektrik',
    parent: 'camper-elektrik',
    path: '/camper-elektrik/ford-transit-crafter/',
    role: 'cluster',
    summary:
      'Ford Transit (Euro 6d-Temp, CBE DS300-TR, L2H2/L3H3) sowie VW Crafter, MAN TGE & Grand California.',
  },
  {
    id: 'beispiele',
    label: 'Schaltplan-Beispiele',
    path: '/beispiele/',
    role: 'pillar',
    summary: 'Acht verkabelte Camper-Schaltpläne aus den Vorlagen des 12V-Planers, zum Öffnen und Anpassen.',
  },
  {
    id: 'wochenend-camper',
    label: 'Wochenend-Camper',
    parent: 'beispiele',
    path: '/beispiele/wochenend-camper/',
    role: 'cluster',
    summary: 'Wochenend-Camper ohne 230 V: 100 Ah AGM, Sicherungskasten, LED, USB und Kühlbox.',
  },
  {
    id: 'autarker-kastenwagen',
    label: 'Autarker Kastenwagen',
    parent: 'beispiele',
    path: '/beispiele/autarker-kastenwagen/',
    role: 'cluster',
    summary: '100 Ah LiFePO4, 200 W Solar, 30-A-Ladebooster und 500-W-Wechselrichter.',
  },
  {
    id: 'grosses-autark-setup',
    label: 'Großes Autark-Setup',
    parent: 'beispiele',
    path: '/beispiele/grosses-autark-setup/',
    role: 'cluster',
    summary: '200 Ah LiFePO4, 400 W Solar, Ladebooster, Landstrom und 600-W-Wechselrichter.',
  },
  {
    id: 'autark-24v',
    label: 'Autark 24 V',
    parent: 'beispiele',
    path: '/beispiele/autark-24v/',
    role: 'cluster',
    summary: '24-V-Bordnetz mit 200 Ah LiFePO4 (25,6 V), 400 W Solar, Ladebooster und 1200-W-Wechselrichter.',
  },
  {
    id: 'expedition-48v',
    label: 'Expedition 48 V',
    parent: 'beispiele',
    path: '/beispiele/expedition-48v/',
    role: 'cluster',
    summary: '48-V-Bordnetz mit 100 Ah LiFePO4 (51,2 V), 800 W Solar, Ladebooster und 2000-W-Wechselrichter.',
  },
  {
    id: 'netzvorrangschaltung-230v',
    label: '230 V mit Netzvorrangschaltung',
    parent: 'beispiele',
    path: '/beispiele/netzvorrangschaltung-230v/',
    role: 'cluster',
    summary:
      'Landstrom (TN-S, 30-mA-FI), vorgelagertes 20-A-Ladegerät, verriegelte 16-A-NVS und 600-W-Wechselrichter.',
  },
  {
    id: 'ebl-nachruestung',
    label: 'EBL-Nachrüstung',
    parent: 'beispiele',
    path: '/beispiele/ebl-nachruestung/',
    role: 'cluster',
    summary:
      'Serien-Wohnmobil mit Elektroblock (Schaudt EBL / CBE), 200 Ah LiFePO4, 30-A-Booster und 200 W Solar.',
  },
  {
    id: 'powerstation-hybrid',
    label: 'Powerstation Hybrid',
    parent: 'beispiele',
    path: '/beispiele/powerstation-hybrid/',
    role: 'cluster',
    summary:
      'Tragbare 2048-Wh-LiFePO4-Powerstation mit 200 W Solar, 800-W-Alternator-Charger, Landstrom, 12-V-Verteilung und 230-V-Abgang.',
  },
  {
    id: 'rechner',
    label: 'Rechner',
    path: '/rechner/',
    role: 'nebenbereich',
    summary: 'Alle Rechenwerkzeuge an einer Stelle: Kabel, Spannung, Batterie, Solar, Heizlast.',
  },
  {
    id: 'dachplanung',
    label: 'Dachplanung',
    path: '/tools/dach/',
    role: 'nebenbereich',
    summary: 'Solarpanels und Dachluken auf der Dachfläche platzieren und die Gesamtleistung ablesen.',
  },
  {
    id: 'heizlast',
    label: 'Heizlast',
    path: '/tools/heizung/',
    role: 'nebenbereich',
    summary: 'Nötige Heizleistung aus Fahrzeuggröße, Dämmung und Wunschtemperatur bestimmen.',
  },
  {
    id: 'ausbau',
    label: 'Guides',
    path: '/guides/',
    role: 'nebenbereich',
    summary: 'Reihenfolge, Gewerke und Wissen rund um den Ausbau des Fahrzeugs.',
  },
  {
    id: 'heizung',
    label: 'Heizung & Dämmung',
    path: '/heizung-daemmung/',
    role: 'pillar',
    summary: 'Heizlast, Dämmung und Heizsysteme für den Camper — mit Rechner und Praxiswissen.',
  },
  {
    id: 'diesel-standheizung',
    label: 'Diesel-Standheizung',
    parent: 'heizung',
    path: '/heizung-daemmung/diesel-standheizung/',
    role: 'cluster',
    summary: 'Leistung, Stromverbrauch des Gebläses, Absicherung und Abgas der Diesel-Standheizung.',
  },
  {
    id: 'wohnmobilzulassung',
    label: 'Wohnmobilzulassung',
    path: '/wohnmobilzulassung/',
    role: 'pillar',
    summary: 'Wohnmobil zulassen: TÜV, Schaltplan, Dokumente und die wichtigsten Vorschriften.',
  },
  {
    id: 'vertrauen',
    label: 'Über 12V-Planer',
    path: '/ueber-12v-planer/',
    role: 'nebenbereich',
    summary: 'Wie der 12V-Planer rechnet, worauf er sich stützt und wo die Grenzen des Modells liegen.',
  },
  {
    id: 'rechtliches',
    label: 'Rechtliches',
    role: 'nebenbereich',
    summary: 'Impressum und Datenschutz.',
  },
];

const BY_ID = new Map(TOPICS.map((topic) => [topic.id, topic]));

/** Thema zu seiner Kennung; unbekannte Kennungen sind ein Programmierfehler. */
export function topicOf(id: TopicId): Topic {
  const topic = BY_ID.get(id);
  if (!topic) throw new Error(`Unbekanntes Thema "${id}" — topics.ts ergänzen`);
  return topic;
}

/** Kennungen der direkten Kinder eines Themas in Deklarationsreihenfolge. */
export function childTopics(id: TopicId): Topic[] {
  return TOPICS.filter((topic) => topic.parent === id);
}

/**
 * Weg von der Wurzel bis zum Thema (einschließlich) — Grundlage der
 * Brotkrumenspur. Ein Zyklus wäre ein Programmierfehler und wirft.
 */
export function topicTrail(id: TopicId): Topic[] {
  const trail: Topic[] = [];
  const seen = new Set<TopicId>();
  let current: Topic = topicOf(id);
  while (true) {
    if (seen.has(current.id)) throw new Error(`Themenschleife bei "${current.id}"`);
    seen.add(current.id);
    trail.unshift(current);
    if (!current.parent) return trail;
    current = topicOf(current.parent);
  }
}
