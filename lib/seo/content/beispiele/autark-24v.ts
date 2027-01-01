/**
 * Beispielseite zur Vorlage `autark-24v` (Alias 24v, 24v-autark).
 * Tabellenzeilen setzt `mitVorlagenTabellen` aus dem Graphen.
 */

import type { SeoPageContent } from '../../types';

export const AUTARK_24V_CONTENT: SeoPageContent = {
  path: '/beispiele/autark-24v/',
  slug: 'autark-24v',
  topicId: 'autark-24v',
  kind: 'cluster',
  title: '24-V-Camper-Schaltplan: 200 Ah LiFePO4 & 1200 W Inverter',
  absoluteTitle: true,
  description:
    '24-V-Schaltplan für große Camper: 200 Ah LiFePO4 (25,6 V), 400 W Solar, 20-A-Ladebooster, Landstrom und 1200-W-Wechselrichter mit Querschnitten.',
  h1: 'Autark 24 V: Schaltplan mit 200 Ah LiFePO4 und 1200-W-Wechselrichter',
  lead: 'Bei höheren Leistungen halbiert ein 24-V-Bordnetz die Ströme gegenüber 12 V und hält Kabelquerschnitte und Spannungsabfall im Rahmen. Die Vorlage im 12V-Planer verbindet 200 Ah LiFePO4 (25,6 V) über eine 100-A-Class-T-Hauptsicherung (70 mm²) mit 400 W Solar am 30-A-MPPT, einem 20-A-DC-DC-Ladebooster (12 V auf 24 V), 16-A-Landstrom und einem 1200-W-Wechselrichter.',
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.5,
  contentRevision: '2027-01',
  sections: [
    {
      id: 'oeffnen',
      heading: 'Vorlage direkt im Planer nutzen',
      body: [
        'Die Vorlage lädst du direkt im 12V-Planer. Ein bereits gespeicherter eigener Plan wird nicht still überschrieben, der Planer fragt vorher nach.',
      ],
      links: [{ href: '/planer/?template=autark-24v', label: 'Im Planer öffnen', variant: 'primary' }],
    },
    {
      id: 'bauteile',
      heading: 'Bauteile',
      table: {
        caption: 'Bauteile in der Vorlage',
        head: ['Bauteil', 'Wert in der Vorlage'],
        rows: [],
      },
    },
    {
      id: 'verkabelung',
      heading: 'Verkabelung und Absicherung',
      body: [
        'Tagesenergie aus den Startwerten: {{tagesWh}} Wh, ohne Leerlauf des Wechselrichters. Das sind Watt mal Stunden aus der Vorlage, eine Annahme, die du im Planer an deine Geräte anpasst.',
      ],
      table: {
        caption: 'Leitungen in der Vorlage',
        head: ['Leitung', 'Länge', 'Querschnitt', 'Sicherung / Schutz'],
        rows: [],
      },
    },
    {
      id: 'achten',
      heading: 'Worauf du bei diesem Aufbau achten solltest',
      list: {
        items: [
          '12-V-Eingangsseite des Ladeboosters deutlich dicker auslegen: Der 20-A-Booster lädt mit 25,6 V auf der Bordseite (10 mm², 25 A nach Datenblatt mit 10 kA Abschaltvermögen), zieht dafür auf der 12-V-Starterseite aber mehr als den doppelten Strom. Deshalb liegen zwischen Starterbatterie und Booster 35 mm² mit 63 A MRBF über 4 m.',
          'Wechselrichter über eigene Zuleitung an der Sammelschiene: Der 1200-W-Wechselrichter hängt mit 25 mm² und 60 A MRBF direkt an der Plus- und Minus-Sammelschiene — deutlich schlanker als ein vergleichbares 12-V-System.',
          'Solar-Spannung an 24 V anpassen: Das 400-W-Modulfeld arbeitet mit 36 V MPP-Spannung und 44 V Leerlaufspannung (Voc), damit der 30-A-MPPT-Regler (max. 100 V PV) die 25,6-V-Batterie zuverlässig laden kann.',
          '230 V und Landstrom sind Sache der Elektrofachkraft: Beide 230-V-Leitungen sind in der Vorlage über FI/LS Typ B (B16 Landstrom, B10 Verbraucher) geschützt. Errichtung und Erstprüfung nach DIN VDE 0100-721 gehören in die Hände einer Elektrofachkraft. Mehr dazu unter [230 V im Camper](/camper-elektrik/230v/).',
        ],
      },
    },
  ],
  faq: [
    {
      question: 'Wann lohnt sich ein 24-V-Bordnetz im Camper?',
      answer:
        'Ab etwa 1000 bis 1500 W Wechselrichterleistung oder langen Kabelwegen spart 24 V spürbar Kupferquerschnitt und reduziert den Spannungsabfall. In dieser Vorlage läuft ein 1200-W-Wechselrichter über 25 mm² statt deutlich dickerer 12-V-Leitungen.',
    },
    {
      question: 'Warum braucht die Leitung zum 24-V-Ladebooster 35 mm²?',
      answer:
        'Der Booster hebt die Spannung von 12 V (Starterbatterie) auf 24 V (Bordbatterie) an. Bei 20 A Ladestrom auf der 24-V-Seite fließt auf der 12-V-Eingangsseite inklusive Wirkungsgradverlust mehr als der doppelte Strom — über 4 m Länge erfordert das 35 mm² und 63 A MRBF.',
    },
    {
      question: 'Wie hoch ist der Tagesverbrauch in dieser 24-V-Vorlage?',
      answer:
        'Aus den Startwerten ergeben sich {{tagesWh}} Wh pro Tag für Kühlschrank, Standheizung, Dachlüfter und 30 Minuten 230-V-Kochfeld. Im 12V-Planer passt du jede Laufzeit an deinen Alltag an.',
    },
    {
      question: 'Brauche ich für 12-V-Geräte im 24-V-Camper einen Wandler?',
      answer:
        'Ja, reine 12-V-Verbraucher benötigen einen 24-V-auf-12-V-DC-DC-Wandler, sofern sie nicht nativ 24 V unterstützen (viele Kompressorkühlschränke und Standheizungen gibt es direkt als 24-V-Variante).',
    },
  ],
  related: [
    { href: '/beispiele/', label: 'Alle Schaltplan-Beispiele' },
    { href: '/beispiele/grosses-autark-setup/', label: 'Großes Autark-Setup (12 V)' },
    { href: '/beispiele/expedition-48v/', label: 'Expedition 48 V' },
    { href: '/camper-elektrik/kabelquerschnitt/', label: 'Kabelquerschnitt berechnen' },
    { href: '/camper-elektrik/230v/', label: '230 V im Camper' },
    { href: '/planer/?template=autark-24v', label: 'Autark 24 V im Planer öffnen' },
  ],
  sources: [
    {
      label: 'DIN VDE 0100-721',
      detail:
        'Elektrische Anlagen in Caravans und Motorcaravans — maßgeblich für die 230-V-Landstrominstallation und Prüfung durch eine Elektrofachkraft.',
      normId: 'din-vde-0100-721',
    },
  ],
  assumptions: [
    'Nutzungsdauer, Panel-Arbeitspunkt (36 V / 11,1 A) und Verbraucherwerte sind Annahmen für einen sinnvollen Erststart, keine Produktdaten.',
  ],
  limits: [
    'Aufbau und Erstprüfung der 230-V-Seite gehören nach DIN VDE 0100-721 in die Hände einer Elektrofachkraft.',
  ],
};
