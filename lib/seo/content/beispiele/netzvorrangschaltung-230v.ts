/**
 * Beispielseite zur Vorlage `nvs-230v` (Alias nvs, netzvorrangschaltung).
 * Tabellenzeilen setzt `mitVorlagenTabellen` aus dem Graphen.
 */

import type { SeoPageContent } from '../../types';

export const NETZVORRANGSCHALTUNG_230V_CONTENT: SeoPageContent = {
  path: '/beispiele/netzvorrangschaltung-230v/',
  slug: 'netzvorrangschaltung-230v',
  topicId: 'netzvorrangschaltung-230v',
  kind: 'cluster',
  title: 'Camper-Schaltplan mit 230-V-Netzvorrangschaltung (NVS)',
  absoluteTitle: true,
  description:
    '230-V-Schaltplan mit verriegelter 16-A-Netzvorrangschaltung (NVS): Landstrom (TN-S, 30-mA-FI), vorgelagertes 20-A-Ladegerät und 600-W-Wechselrichter.',
  h1: '230 V mit Netzvorrangschaltung (NVS): Schaltplan-Beispiel',
  lead: 'Wenn Steckdosen im Camper sowohl über Landstrom als auch über einen Wechselrichter laufen sollen, trennt eine gegenseitig verriegelte Netzvorrangschaltung (NVS) beide 230-V-Quellen sauber voneinander. Die Vorlage im 12V-Planer legt das 20-A-Landstrom-Ladegerät bewusst vor die Umschaltung, damit der Wechselrichter nie seine eigene Batterie lädt.',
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
      links: [{ href: '/planer/?template=nvs-230v', label: 'Im Planer öffnen', variant: 'primary' }],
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
        'Tagesenergie aus den Startwerten: {{tagesWh}} Wh auf dem 230-V-Steckdosenkreis, ohne Leerlauf des Wechselrichters. Das sind Watt mal Stunden aus der Vorlage, die du im Planer an deine Geräte anpasst.',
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
          'Ladegerät immer VOR die NVS hängen: Das 230-V-Ladegerät (20 A) hängt direkt am Landstrom-Abgang (LS B10, 2-polig), nicht hinter der NVS. Hinter der NVS würde der Wechselrichter im Autarkbetrieb das Ladegerät speisen und eine verlustreiche Eigenladeschleife erzeugen.',
          'Gegenseitige Verriegelung ist Pflicht: Die 16-A-Netzvorrangschaltung schaltet allpolig und verriegelt Landstrom- und Wechselrichter-Eingang gegeneinander, damit keine Rückspeisung auf den CEE-Stecker oder den Wechselrichterausgang entsteht. Details erklärt der Ratgeber [Netzvorrangschaltung im Camper](/camper-elektrik/netzvorrangschaltung/).',
          'Zweipolige Absicherung auf den AC-Kreisen: Landstrom-Zuleitung (B16, 2-polig), Ladegerät-Abgang (B10, 2-polig) und Steckdosenkreis (B10, 2-polig) schalten Außen- und Neutralleiter gemeinsam frei; der Wechselrichterausgang ist zusätzlich über einen FI/LS B10 Typ B geschützt.',
          '230-V-Anlagen sind Sache der Elektrofachkraft: Aufbau, Erdung, Schutzleiterprüfung und Erstprüfung nach DIN VDE 0100-721 muss eine Elektrofachkraft übernehmen. Mehr dazu unter [230 V im Camper](/camper-elektrik/230v/).',
        ],
      },
    },
  ],
  faq: [
    {
      question: 'Warum sitzt das 230-V-Ladegerät vor der Netzvorrangschaltung?',
      answer:
        'Hängt das Ladegerät hinter der NVS, versorgt der Wechselrichter im Batteriebetrieb das Ladegerät und lädt die Batterie aus sich selbst heraus. Vor der NVS läuft das Ladegerät ausschließlich bei angeschlossenem Landstrom.',
    },
    {
      question: 'Welchen Querschnitt haben die 230-V-Leitungen in dieser Vorlage?',
      answer:
        'Alle vier 230-V-Verbindungen (Landstrom zu Ladegerät und NVS, Wechselrichter zur NVS sowie NVS zum Steckdosenkreis) sind mit 2,5 mm² flexibel ausgeführt und zweipolig über LS-Schalter bzw. FI/LS abgesichert.',
    },
    {
      question: 'Wie ist die DC-Seite des 600-W-Wechselrichters ausgelegt?',
      answer:
        'Die 200-Ah-LiFePO4-Batterie speist die Sammelschienen über 70 mm² (0,2 m) mit 100 A Class T. Vom Plus- und Minus-Verteiler gehen je 35 mm² (1 m) mit 60 A Class T zum Wechselrichter.',
    },
    {
      question: 'Darf ich eine Netzvorrangschaltung im Camper selbst anschließen?',
      answer:
        'Planung und Schaltplan-Entwurf kannst du im 12V-Planer vorbereiten. Errichtung, Verdrahtung und normgerechte Erstprüfung der 230-V-Anlage nach DIN VDE 0100-721 gehören in die Hände einer Elektrofachkraft.',
    },
  ],
  related: [
    { href: '/beispiele/', label: 'Alle Schaltplan-Beispiele' },
    { href: '/camper-elektrik/netzvorrangschaltung/', label: 'Netzvorrangschaltung im Camper (Ratgeber)' },
    { href: '/camper-elektrik/230v/', label: '230 V im Camper' },
    { href: '/beispiele/grosses-autark-setup/', label: 'Großes Autark-Setup' },
    { href: '/planer/?template=nvs-230v', label: 'NVS-Vorlage im Planer öffnen' },
  ],
  sources: [
    {
      label: 'DIN VDE 0100-721',
      detail:
        'Elektrische Anlagen in Caravans und Motorcaravans — maßgeblich für 230-V-Landstrom, Schutzmaßnahmen und Prüfung durch eine Elektrofachkraft.',
      normId: 'din-vde-0100-721',
    },
  ],
  assumptions: [
    'Die 500 W / 1 h (500 Wh) am 230-V-Steckdosenkreis sind Startwerte für den Planer, keine Gerätedaten.',
  ],
  limits: [
    'Der Planer modelliert 230-V-Kreise einleiterig als Planungsentwurf; Errichtung und Prüfung nach DIN VDE 0100-721 obliegen einer Elektrofachkraft.',
  ],
};
