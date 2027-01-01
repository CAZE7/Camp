/**
 * Beispielseite zur Vorlage `autark-48v` (Alias 48v, expedition-48v, 48v-autark).
 * Tabellenzeilen setzt `mitVorlagenTabellen` aus dem Graphen.
 */

import type { SeoPageContent } from '../../types';

export const EXPEDITION_48V_CONTENT: SeoPageContent = {
  path: '/beispiele/expedition-48v/',
  slug: 'expedition-48v',
  topicId: 'expedition-48v',
  kind: 'cluster',
  title: '48-V-Expeditionsmobil Schaltplan: 800 W Solar & 2000 W WR',
  absoluteTitle: true,
  description:
    '48-V-Camper-Schaltplan: 100 Ah LiFePO4 (51,2 V), 800 W Solar, 15-A-Ladebooster, Landstrom und 2000-W-Wechselrichter mit Kabelplan und Sicherungen.',
  h1: 'Expedition 48 V: Schaltplan mit 800 W Solar und 2000-W-Wechselrichter',
  lead: 'Ein 48-V-Bordnetz viertelt die Ströme gegenüber 12 V und macht hohe Wechselrichterleistungen wie 2000 W ohne extreme Kabelquerschnitte beherrschbar. Die Vorlage im 12V-Planer nutzt 100 Ah LiFePO4 bei 51,2 V Nennspannung (5,12 kWh), 800 W Solar an einem 30-A-MPPT (max. 150 V PV), einen 15-A-Ladebooster, 16-A-Landstrom und einen 2000-W-Wechselrichter.',
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.5,
  contentRevision: '2026-12',
  sections: [
    {
      id: 'oeffnen',
      heading: 'Vorlage direkt im Planer nutzen',
      body: [
        'Die Vorlage lädst du direkt im 12V-Planer. Ein bereits gespeicherter eigener Plan wird nicht still überschrieben, der Planer fragt vorher nach.',
      ],
      links: [{ href: '/planer/?template=autark-48v', label: 'Im Planer öffnen', variant: 'primary' }],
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
          '12-V-Zuleitung zum 48-V-Booster sauber dimensionieren: 15 A Ladestrom bei 51,2 V entsprechen auf der 12-V-Starterseite inklusive Wirkungsgrad rund 71 A. Deshalb liegen von der Starterbatterie zum Booster 50 mm² mit 80 A MRBF (4 m), während ausgangsseitig 6 mm² mit 20 A (Datenblatt, 10 kA) ausreichen.',
          'Selektivität am 48-V-Hauptstrang: Die Batterie speist die Sammelschiene über 70 mm² und 100 A Class T; der 2000-W-Wechselrichter hängt an 25 mm² und 60 A (Datenblatt, 10 kA). Bei 48 V Entladeschlussspannung zieht er knapp 50 A — deutlich unter dem 100-A-BMS-Limit.',
          'Höhere PV-Spannung nötig: Damit der MPPT-Regler eine 51,2-V-Batterie laden kann, arbeitet das 800-W-Modulfeld bei 72 V Arbeitspunkt und 88 V Leerlaufspannung (Voc) an einem 150-V-MPPT. Bei Frost steigt Voc weiter — der Planer prüft das gegen die Reglergrenze.',
          'Berührungsschutz und 230-V-Prüfung: Gleichspannungen ab 48 V (Ladeschlussspannung nahe 58 V) erfordern sorgfältige Abdeckung aller stromführenden Teile und passende DC-Schaltgeräte. Die 230-V-Seite (FI/LS B16 Typ B) gehört nach DIN VDE 0100-721 in die Hände einer Elektrofachkraft. Mehr dazu unter [230 V im Camper](/camper-elektrik/230v/).',
        ],
      },
    },
  ],
  faq: [
    {
      question: 'Warum reichen 25 mm² für einen 2000-W-Wechselrichter an 48 V?',
      answer:
        'Bei 48 V fließen für 2000 W Ausgangsleistung nur rund 49 A (inklusive Wechselrichter-Wirkungsgrad) — etwa ein Viertel des Stroms eines 12-V-Systems. Über 1 m Leitung genügen daher 25 mm² mit 60 A (Datenblatt, 10 kA).',
    },
    {
      question: 'Wie viel Energie speichert eine 100-Ah-48-V-LiFePO4-Batterie?',
      answer:
        'Bei 51,2 V Nennspannung entsprechen 100 Ah genau 5.120 Wh (5,12 kWh) — so viel wie eine 400-Ah-Batterie bei 12,8 V. Bei {{tagesWh}} Wh Tagesbedarf aus der Vorlage ergibt sich eine hohe Autarkie-Reserve.',
    },
    {
      question: 'Welche Sicherungsbauform ist bei 48 V wichtig?',
      answer:
        'Sicherungen müssen für mindestens 58 V bis 60 V DC Bemessungsspannung und hohe Abschaltströme einer LiFePO4-Bank zugelassen sein. In dieser Vorlage sichert eine 100 A Class T den Batterie-Hauptstrang ab; die 12-V-Starterleitung zum Booster nutzt 80 A MRBF, und die übrigen DC-Kreise unter 100 A verwenden Sicherungen mit 10 kA Abschaltvermögen nach Datenblatt.',
    },
    {
      question: 'Kann ich die 48-V-Vorlage für mein Expeditionsmobil anpassen?',
      answer:
        'Ja. Über „Im Planer öffnen“ lädst du den Schaltplan kostenlos im 12V-Planer und änderst Batteriekapazität, Solarleistung, Leitungslängen und Verbraucher nach Bedarf.',
    },
  ],
  related: [
    { href: '/beispiele/', label: 'Alle Schaltplan-Beispiele' },
    { href: '/beispiele/autark-24v/', label: 'Autark 24 V' },
    { href: '/beispiele/netzvorrangschaltung-230v/', label: '230 V mit Netzvorrangschaltung' },
    { href: '/camper-elektrik/kabelquerschnitt/', label: 'Kabelquerschnitt berechnen' },
    { href: '/camper-elektrik/sicherungen/', label: 'Sicherungen dimensionieren' },
    { href: '/planer/?template=autark-48v', label: 'Expedition 48 V im Planer öffnen' },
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
    'Nutzungsdauer, Panel-Arbeitspunkt (72 V / 11,1 A) und Verbraucherwerte sind Annahmen für einen sinnvollen Erststart, keine Produktdaten.',
  ],
  limits: [
    'DC-Schaltgeräte und Sicherungen müssen für die Ladeschlussspannung eines 48-V-Systems ausgelegt sein; die 230-V-Seite muss eine Elektrofachkraft errichten und prüfen.',
  ],
};
