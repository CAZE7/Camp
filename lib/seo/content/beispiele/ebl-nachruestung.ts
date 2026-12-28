/**
 * Beispielseite zur Vorlage `ebl-retrofit` (Alias ebl, schaudt-ebl).
 * Tabellenzeilen setzt `mitVorlagenTabellen` aus dem Graphen.
 */

import type { SeoPageContent } from '../../types';

export const EBL_NACHRUESTUNG_CONTENT: SeoPageContent = {
  path: '/beispiele/ebl-nachruestung/',
  slug: 'ebl-nachruestung',
  topicId: 'ebl-nachruestung',
  kind: 'cluster',
  title: 'EBL-Nachrüstung Schaltplan: LiFePO4, Ladebooster & Solar',
  absoluteTitle: true,
  description:
    'Schaltplan für Serien-Wohnmobile mit Elektroblock (Schaudt EBL / CBE): 200 Ah LiFePO4, Smart Shunt, 30-A-Ladebooster, 200 W Solar und 230-V-Ladegerät.',
  h1: 'EBL-Nachrüstung: Schaltplan für LiFePO4, Ladebooster und Solar am Elektroblock',
  lead: 'In Serien-Wohnmobilen übernimmt ein Elektroblock (wie Schaudt EBL oder CBE DS300) die 12-V-Verteilung. Bei der Umrüstung auf LiFePO4 bleiben bestehende Verbraucherkreise am EBL erhalten, während 200 Ah LiFePO4, Smart Shunt, 30-A-Ladebooster, 200 W Solar (MPPT) und ein passendes 20-A-LiFePO4-Ladegerät sauber über zentrale Sammelschienen eingebunden werden.',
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
      links: [{ href: '/planer/?template=ebl-retrofit', label: 'Im Planer öffnen', variant: 'primary' }],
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
        'Tagesenergie aus den Startwerten: {{tagesWh}} Wh für Kühlschrank, Standheizung sowie LED-Licht und Wasserpumpe. Die Laufzeiten passt du im Planer an dein Wohnmobil an.',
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
          'Internes EBL-Trennrelais deaktivieren: Sobald ein externer 30-A-DC-DC-Ladebooster parallel zur Serienverkabelung arbeitet, muss das interne Trennrelais im Elektroblock deaktiviert sein, sonst entsteht ein ungewollter Bypass zwischen Starter- und Bordbatterie. Details stehen im [EBL-Integrations-Leitfaden](/camper-elektrik/ebl-integration/).',
          'Smart Shunt als einziger Minus-Flaschenhals: Alle Lade- und Entladeströme laufen über den zentralen Messshunt zur Minus-Sammelschiene (70 mm²), damit die Batterieanzeige den realen Ladezustand ohne Drift erfasst.',
          'Ladebooster beidseitig absichern: Von der Starterbatterie zum Booster liegen 25 mm² über 4 m mit 50 A Class T; ausgangsseitig zur Plus-Sammelschiene 16 mm² (1 m) mit 40 A MIDI.',
          '230-V-Landstrom-Zuleitung prüfen lassen: Das externe 20-A-LiFePO4-Ladegerät wird über 2,5 mm² mit FI/LS B16 Typ B vom Landstrom gespeist. Änderungen an der 230-V-Seite nach DIN VDE 0100-721 gehören in die Hände einer Elektrofachkraft.',
        ],
      },
    },
  ],
  faq: [
    {
      question: 'Kann der bestehende Schaudt EBL bei einer LiFePO4-Umrüstung bleiben?',
      answer:
        'Ja. Der Elektroblock bleibt als 12-V-Verteiler und Sicherungsblock für die Serienverbraucher bestehen. Neue Ladequellen (Booster, MPPT, LiFePO4-Ladegerät) speisen direkt die zentrale Plus-Sammelschiene, während das interne Trennrelais deaktiviert wird.',
    },
    {
      question: 'Warum nutzt die Vorlage ein separates 20-A-LiFePO4-Ladegerät?',
      answer:
        'Ältere EBL-interne Ladegeräte besitzen oft keine passende LiFePO4-Kennlinie oder liefern nur geringen Ladestrom. Ein eigenes 20-A-Ladegerät mit LiFePO4-Profil lädt direkt über die Sammelschiene.',
    },
    {
      question: 'Wie wird der Elektroblock an die neue Plus-Sammelschiene angebunden?',
      answer:
        'In dieser Vorlage über 16 mm² (1 m Länge) mit einer 40-A-MIDI-Sicherung direkt an der Plus-Sammelschiene. Die Verbraucherabgänge am EBL sind einzeln mit 10 A bzw. 15 A ATO abgesichert.',
    },
    {
      question: 'Wie viel Tagesenergie deckt diese EBL-Vorlage ab?',
      answer:
        'Aus den Startwerten ergeben sich {{tagesWh}} Wh pro Tag. Im 12V-Planer kannst du dein konkretes EBL-Modell und deine realen Verbraucher hinterlegen.',
    },
  ],
  related: [
    { href: '/beispiele/', label: 'Alle Schaltplan-Beispiele' },
    { href: '/camper-elektrik/ebl-integration/', label: 'Elektroblock (EBL) richtig einbinden' },
    { href: '/camper-elektrik/lifepo4-umruesten/', label: 'AGM auf LiFePO4 umrüsten' },
    { href: '/camper-elektrik/ladebooster/', label: 'Ladebooster auswählen und anschließen' },
    { href: '/planer/?template=ebl-retrofit', label: 'EBL-Nachrüstung im Planer öffnen' },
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
    'Nutzungsdauer, EBL-Standardwerte und Panel-Arbeitspunkt sind Annahmen für einen sinnvollen Erststart, keine herstellerspezifischen Prüfdaten.',
  ],
  limits: [
    'Je nach verbautem Elektroblock (Schaudt, CBE, Nordelettronica) weichen Klemmenbelegung und Trennrelais-Abschaltung ab; maßgeblich ist der Schaltplan des Fahrzeugherstellers.',
  ],
};
