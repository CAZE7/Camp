/**
 * Beispielseite zur Vorlage `kastenwagen` (Alias autarker-kastenwagen).
 * Tabellenzeilen setzt `mitVorlagenTabellen` aus dem Graphen.
 */

import type { SeoPageContent } from '../../types';

export const AUTARKER_KASTENWAGEN_CONTENT: SeoPageContent = {
  path: '/beispiele/autarker-kastenwagen/',
  slug: 'autarker-kastenwagen',
  topicId: 'autarker-kastenwagen',
  kind: 'cluster',
  title: 'Kastenwagen-Schaltplan: LiFePO4, Solar & Ladebooster',
  absoluteTitle: true,
  description:
    'Kastenwagen-Schaltplan: 100 Ah LiFePO4, 200 W Solar mit 30-A-MPPT, 30-A-Ladebooster und 500-W-Wechselrichter – mit Querschnitten und Sicherungen.',
  h1: 'Autarker Kastenwagen: Schaltplan mit LiFePO4, Solar und Ladebooster',
  lead: 'Ein autarker Kastenwagen-Schaltplan verbindet Solar, Ladebooster und Bordbatterie über eine gemeinsame Plus- und Minus-Sammelschiene. Von dort gehen Sicherungskasten und Wechselrichter ab. Die Vorlage im 12V-Planer nutzt 100 Ah LiFePO4 mit 100-A-Class-T-Hauptsicherung auf 70 mm², 200 W Solar an einem 30-A-MPPT, einen 30-A-Ladebooster und einen 500-W-Wechselrichter. Es ist das Setup, das beim ersten Öffnen des Planers geladen ist.',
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
      links: [{ href: '/planer/?template=kastenwagen', label: 'Im Planer öffnen', variant: 'primary' }],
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
          'Jede Ladequelle beidseitig absichern: Der Ladebooster ist auf der Starterseite mit 40 A MRBF (25 mm²) und auf der Bordbatterieseite mit 40 A MIDI (16 mm²) abgesichert. Die Leitung kann von beiden Batterien aus gespeist werden.',
          'Wechselrichter als eigener Abgang: Er hängt mit 25 mm² und 60 A MRBF direkt an der Sammelschiene, nicht am Sicherungskasten. Der Sicherungskasten ist nur mit 40 A angebunden.',
          'Solar-Leerlaufspannung prüfen: Ein Modul mit Voc 22,5 V liegt weit unter der 75-V-Grenze des MPPT. Wenn du Module in Reihe schaltest, steigt die Leerlaufspannung, bei Kälte zusätzlich. Der Planer prüft das gegen die Reglergrenze.',
          'Spannungsabfall: Der Planer rechnet mit κ ≈ 47,76 m/(Ω·mm²) (70 °C Betriebstemperatur). Mehr als 3 % gelten als Verstoß, mehr als 4 % als kritisch. Lange Leitungen, etwa die 5 m vom Starter zum Booster, brauchen deshalb einen größeren Querschnitt.',
          '230 V nur vom Fachbetrieb: Die Steckdose hinter dem Wechselrichter ist in der Vorlage über einen FI/LS (B10, Typ B) geschützt. Aufbau und Erstprüfung der 230-V-Seite gehören in die Hände einer Elektrofachkraft. Mehr dazu unter [230 V im Camper](/camper-elektrik/230v/).',
        ],
      },
    },
  ],
  faq: [
    {
      question: 'Welche Hauptsicherung braucht eine 100-Ah-LiFePO4-Batterie im Kastenwagen?',
      answer:
        'In dieser Vorlage sind es 100 A Class T auf 70 mm² und 0,5 m Leitung zur Plus-Sammelschiene. Class T wird gewählt, weil sie hohe Kurzschlussströme einer Lithiumbatterie sicher abschaltet.',
    },
    {
      question: 'Wie wird ein 30-A-Ladebooster abgesichert?',
      answer:
        'Beidseitig abgesichert: mit 40 A MRBF auf 25 mm² über 5 m von der Starterbatterie und mit 40 A MIDI auf 16 mm² über 1 m zur Sammelschiene.',
    },
    {
      question: 'Welcher Querschnitt passt zum 500-W-Wechselrichter?',
      answer:
        'In der Vorlage sind es 25 mm² über 1 m, abgesichert mit 60 A MRBF direkt an der Plus-Sammelschiene. Wenn du die Leistung oder die Länge änderst, rechnet der 12V-Planer neu.',
    },
    {
      question: 'Ist das der Plan, der beim ersten Öffnen des 12V-Planers erscheint?',
      answer:
        'Ja. „Autarker Kastenwagen“ ist das Beispiel-Setup beim ersten Besuch. Mit „Im Planer öffnen“ lädst du ihn jederzeit neu.',
    },
  ],
  related: [
    { href: '/beispiele/', label: 'Alle Schaltplan-Beispiele' },
    { href: '/beispiele/wochenend-camper/', label: 'Wochenend-Camper' },
    { href: '/beispiele/grosses-autark-setup/', label: 'Großes Autark-Setup' },
    { href: '/camper-elektrik/schaltplan/', label: 'Schaltplan aufbauen und prüfen' },
    { href: '/camper-elektrik/230v/', label: '230 V im Camper' },
    { href: '/planer/?template=kastenwagen', label: 'Kastenwagen im Planer öffnen' },
  ],
  assumptions: [
    'Nutzungsdauer und der Panel-Arbeitspunkt sind Annahmen für einen sinnvollen Erststart, keine Produktdaten. Das 200-W-Modul übernimmt die Spannung des kleineren Moduls in der Vorlage und skaliert den Strom mit.',
  ],
  limits: ['Aufbau und Erstprüfung der 230-V-Seite gehören in die Hände einer Elektrofachkraft.'],
};
