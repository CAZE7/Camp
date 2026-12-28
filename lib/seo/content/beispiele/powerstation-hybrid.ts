/**
 * Beispielseite zur Vorlage `powerstation-hybrid` (Alias powerstation, ecoflow).
 * Tabellenzeilen setzt `mitVorlagenTabellen` aus dem Graphen.
 */

import type { SeoPageContent } from '../../types';

export const POWERSTATION_HYBRID_CONTENT: SeoPageContent = {
  path: '/beispiele/powerstation-hybrid/',
  slug: 'powerstation-hybrid',
  topicId: 'powerstation-hybrid',
  kind: 'cluster',
  title: 'Powerstation Hybrid Schaltplan: Solar, Alternator Charger & 12 V',
  absoluteTitle: true,
  description:
    'Schaltplan für tragbare 2048-Wh-LiFePO4-Powerstation im Camper: 200 W Solar, 800-W-Alternator-Charger, Landstrom, 12-V-Sicherungskasten und 230-V-Abgang.',
  h1: 'Powerstation Hybrid: Schaltplan für Solar, Alternator Charger und 12-V-Verteilung',
  lead: 'Eine tragbare Powerstation bündelt LiFePO4-Speicher, MPPT-Solarregler, Netzladegerät und 230-V-Wechselrichter in einem Gehäuse. Diese Hybrid-Vorlage zeigt, wie eine 2048-Wh-Powerstation über 200 W Solar, einen 800-W-Alternator-Charger ab der Starterbatterie und CEE-Landstrom geladen wird und parallel einen festen 12-V-Sicherungskasten sowie einen 230-V-Verbraucher versorgt.',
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
      links: [
        { href: '/planer/?template=powerstation-hybrid', label: 'Im Planer öffnen', variant: 'primary' },
      ],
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
        'Tagesenergie aus den Startwerten: {{tagesWh}} Wh für Kompressor-Kühlbox (12 V) und Kaffeemaschine (230 V). Die Laufzeiten und Gerätedaten passt du im Planer an dein Fahrzeug an.',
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
          'Kalt-Leerlaufspannung am PV-Eingang prüfen: Der integrierte MPPT-Eingang der Powerstation verträgt maximal 60 V. Bei Kälte steigt die Modul-Voc an — der Planer rechnet die Kalt-Voc bei −20 °C automatisch gegen das Datenblatt-Limit.',
          '12-V-Ausgangsgrenze der Powerstation beachten: Der geregelte 12-V-Ausgang liefert in dieser Vorlage maximal 30 A. Der angeschlossene Sicherungskasten ist über 10 mm² mit 30 A ATO abgesichert; starke Verbraucher gehören nicht an den 12-V-Ausgang.',
          'Alternator Charger beidseitig absichern: Die Zuleitung von der Starterbatterie (35 mm², 3 m) liegt an einer 60-A-Class-T-Sicherung, der Ausgang zur Powerstation (25 mm², 1 m) an 60 A MIDI.',
          '230-V-Inselbetrieb (IT-Netz) und Landstrom trennen: Im reinen Batteriebetrieb arbeitet die Powerstation ohne N-PE-Brücke als IT-Netz — ein nachgeschalteter FI/RCD löst im Erstfehlerfall nicht aus. Details zur Schutzabgrenzung stehen im Ratgeber [Powerstation oder Festverbau](/camper-elektrik/powerstation-oder-festverbau/).',
        ],
      },
    },
  ],
  faq: [
    {
      question: 'Wann lohnt sich ein Powerstation-Hybrid-Aufbau statt reinem Festverbau?',
      answer:
        'Wenn du den Speicher im Alltag außerhalb des Fahrzeugs nutzen oder die 230-V-Technik kompakt im Gehäuse halten willst, aber trotzdem fest verlegte 12-V-Verbraucher und schnelles Laden während der Fahrt brauchst.',
    },
    {
      question: 'Warum prüft der Planer die Solarspannung bei −20 °C?',
      answer:
        'Bei niedrigen Temperaturen steigt die Leerlaufspannung (Voc) von Solarmodulen deutlich an. Überschreitet sie die maximale PV-Eingangsspannung der Powerstation (hier 60 V), droht ein Defekt des integrierten MPPT-Eingangs.',
    },
    {
      question: 'Wie viel Tagesenergie deckt diese Powerstation-Vorlage ab?',
      answer:
        'Aus den Startwerten ergeben sich {{tagesWh}} Wh pro Tag. Im 12V-Planer kannst du dein konkretes Powerstation-Modell (z. B. EcoFlow, Bluetti oder Jackery) als Preset wählen und deine realen Verbraucher hinterlegen.',
    },
  ],
  related: [
    { href: '/beispiele/', label: 'Alle Schaltplan-Beispiele' },
    {
      href: '/camper-elektrik/powerstation-oder-festverbau/',
      label: 'Powerstation oder Festverbau im Vergleich',
    },
    { href: '/camper-elektrik/solar/', label: 'Solaranlage im Camper dimensionieren' },
    { href: '/camper-elektrik/230v/', label: '230-V-Anlage im Camper sicher planen' },
    { href: '/planer/?template=powerstation-hybrid', label: 'Powerstation Hybrid im Planer öffnen' },
  ],
  sources: [
    {
      label: 'DIN VDE 0100-721',
      detail:
        'Elektrische Anlagen in Caravans und Motorcaravans — maßgeblich für die 230-V-Landstromeinspeisung, Schutztrennung und Abnahme durch eine Elektrofachkraft.',
      normId: 'din-vde-0100-721',
    },
  ],
  assumptions: [
    'Nutzungsdauer, Gerätedaten und Panel-Arbeitspunkt sind Annahmen für einen sinnvollen Erststart, keine herstellerspezifischen Prüfdaten.',
  ],
  limits: [
    'Je nach Powerstation-Modell unterscheiden sich PV-Eingangsspannung, 12-V-Ausgangsstrom und Netzform (IT-Netz vs. N-PE-Brücke). Maßgeblich ist das Datenblatt des Herstellers sowie bei 230-V-Festinstallationen die Prüfung durch eine Elektrofachkraft.',
  ],
};
