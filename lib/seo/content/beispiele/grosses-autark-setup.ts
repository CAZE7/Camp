/**
 * Beispielseite zur Vorlage `autark` (Alias grosses-autark-setup).
 * Tabellenzeilen setzt `mitVorlagenTabellen` aus dem Graphen.
 */

import type { SeoPageContent } from '../../types';

export const GROSSES_AUTARK_CONTENT: SeoPageContent = {
  path: '/beispiele/grosses-autark-setup/',
  slug: 'grosses-autark-setup',
  topicId: 'grosses-autark-setup',
  kind: 'cluster',
  title: 'Autark-Schaltplan mit Landstrom, 400 W Solar & 200 Ah',
  absoluteTitle: true,
  description:
    'Großes Autark-Setup als Schaltplan: 200 Ah LiFePO4, 400 W Solar, 20-A-Booster, 16-A-Landstrom, Standheizung und 600-W-Wechselrichter mit FI/LS.',
  h1: 'Großes Autark-Setup: Schaltplan mit Landstrom und 400 W Solar',
  lead: 'Für lange Standzeiten und den Winter kombiniert dieses Beispiel aus dem 12V-Planer drei Ladewege: 400 W Solar an einem 35-A-MPPT, einen 20-A-Ladebooster und 16-A-Landstrom. Die 200-Ah-LiFePO4-Batterie ist mit 100 A Class T auf 70 mm² abgesichert. Ein 600-W-Wechselrichter versorgt 230-V-Verbraucher, ergänzt um Kühlschrank, Standheizung und Dachlüfter auf 12 V.',
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.5,
  contentRevision: '2026-12',
  sections: [
    {
      id: 'oeffnen',
      heading: 'Im Planer öffnen',
      body: [
        'Die Vorlage lädst du direkt im 12V-Planer. Ein bereits gespeicherter eigener Plan wird nicht still überschrieben, der Planer fragt vorher nach.',
      ],
      links: [{ href: '/planer/?template=autark', label: 'Im Planer öffnen' }],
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
        'Tagesenergie aus den Startwerten: {{tagesWh}} Wh, ohne Leerlauf des Wechselrichters. Watt mal Stunden aus der Vorlage, eine Annahme, die du im Planer an deine Geräte anpasst.',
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
          'Hauptstrang bleibt unter 100 A: Laut Auslegung in der Vorlage fließen im ungünstigsten Fall 58,8 A Wechselrichter-Eingang, 11,7 A DC-Lasten und 22,2 A Booster-Eingang gleichzeitig, zusammen 92,7 A. Das passt zu 70 mm² und 100 A Class T. Einen größeren Wechselrichter darfst du nicht ohne neue Hauptsicherung einsetzen; der Planer meldet das.',
          'Standheizung braucht stabile Spannung: 4 mm² auf 4 m mit 15 A ATO. Zu viel Spannungsabfall in der Glühphase kann die Heizung abschalten. Der Planer meldet mehr als 3 % als Verstoß und mehr als 4 % als kritisch (κ = 58 m/(Ω·mm²)).',
          'Solar und Regler zusammen prüfen: Ein Arbeitspunkt von 31 V und eine Voc von 37 V stehen gegen 75 V maximale PV-Spannung. Wenn du weitere Module in Reihe ergänzt, prüft der Planer die Kälte-Leerlaufspannung gegen diese Grenze.',
          '230 V und Landstrom sind Sache der Elektrofachkraft: In der Vorlage sind beide 230-V-Leitungen über FI/LS mit Typ B geschützt (B16 Landstrom, B10 Verbraucher). Die Landstrominstallation muss nach DIN VDE 0100-721 eine Elektrofachkraft errichten und prüfen. Mehr dazu unter [230 V im Camper](/camper-elektrik/230v/).',
        ],
      },
    },
  ],
  faq: [
    {
      question: 'Wie groß sollte die Batterie für ein Wintersetup im Camper sein?',
      answer:
        'Diese Vorlage nutzt 200 Ah LiFePO4 bei rund {{tagesWh}} Wh Tagesbedarf aus den Startwerten. Mit deinen eigenen Verbrauchern rechnet der 12V-Planer Energiebilanz und Autarkie neu.',
    },
    {
      question: 'Wie wird Landstrom im Camper-Schaltplan abgesichert?',
      answer:
        'In diesem Beispiel mit 16 A, FI/RCD am Einspeisepunkt und einem FI/LS B16 Typ B auf der 2,5-mm²-Leitung zum Wechselrichter. Errichten und prüfen muss die 230-V-Anlage eine Elektrofachkraft nach DIN VDE 0100-721.',
    },
    {
      question: 'Welcher Querschnitt passt zu einem 600-W-Wechselrichter an 12 V?',
      answer:
        'In der Vorlage sind es 35 mm² über 1 m mit 60 A Class T an der Plus-Sammelschiene. Andere Längen oder Leistungen rechnet der Planer neu.',
    },
    {
      question: 'Warum hat der Ladebooster hier nur 20 A?',
      answer:
        'Damit der Batterie-Hauptstrang im ungünstigsten Fall unter 100 A bleibt. Mit Wechselrichter, DC-Lasten und Booster-Eingang sind es zusammen 92,7 A. Ein größerer Booster braucht eine neue Auslegung des Hauptstrangs.',
    },
  ],
  related: [
    { href: '/beispiele/', label: 'Alle Schaltplan-Beispiele' },
    { href: '/beispiele/autarker-kastenwagen/', label: 'Autarker Kastenwagen' },
    { href: '/camper-elektrik/schaltplan/', label: 'Schaltplan aufbauen und prüfen' },
    { href: '/camper-elektrik/230v/', label: '230 V im Camper' },
    { href: '/planer/?template=autark', label: 'Autark-Setup im Planer öffnen' },
  ],
  assumptions: [
    'Nutzungsdauer und der Panel-Arbeitspunkt sind Annahmen für einen sinnvollen Erststart, keine Produktdaten.',
    'Die Ströme 58,8 A, 11,7 A, 22,2 A und die Summe 92,7 A sind die Auslegung dieser Vorlage, damit der Hauptstrang unter 100 A bleibt. Sie sind keine Messung an einem Fahrzeug.',
  ],
  limits: [
    'Die Landstrominstallation muss nach DIN VDE 0100-721 eine Elektrofachkraft errichten und prüfen.',
  ],
};
