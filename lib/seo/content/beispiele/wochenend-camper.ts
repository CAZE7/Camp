/**
 * Beispielseite zur Vorlage `minimalist` (Alias wochenende).
 * Tabellenzeilen setzt `mitVorlagenTabellen` aus dem Graphen.
 */

import type { SeoPageContent } from '../../types';

export const WOCHENEND_CAMPER_CONTENT: SeoPageContent = {
  path: '/beispiele/wochenend-camper/',
  slug: 'wochenend-camper',
  topicId: 'wochenend-camper',
  kind: 'cluster',
  title: 'Wochenend-Camper Schaltplan: Beispiel mit 100 Ah AGM',
  absoluteTitle: true,
  description:
    'Schaltplan für den Wochenend-Camper ohne 230 V: 100 Ah AGM, 25-A-Hauptsicherung am Pol, Sicherungskasten, LED, USB und Kühlbox – im 12V-Planer öffnen.',
  h1: 'Wochenend-Camper: Schaltplan-Beispiel ohne 230 V',
  lead: 'Für einen Wochenend-Camper ohne 230 V reicht ein einfacher Schaltplan: eine Bordbatterie, eine Hauptsicherung direkt am Pol und ein Sicherungskasten mit einzeln abgesicherten Verbrauchern. Die Vorlage im 12V-Planer nutzt dafür eine 100-Ah-AGM-Batterie mit 25-A-Hauptsicherung (Datenblatt, 10 kA) auf 16 mm² und 0,2 m. Dazu kommen LED-Licht (5 A), USB-Steckdosen (10 A) und Kühlbox (10 A) an ATO-Sicherungen.',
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
      links: [{ href: '/planer/?template=wochenende', label: 'Im Planer öffnen', variant: 'primary' }],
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
        'Tagesenergie aus den Startwerten: {{tagesWh}} Wh, also Watt mal Stunden aus der Vorlage. Das ist eine Annahme, die du im Planer an deine Geräte anpasst.',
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
          'Hauptsicherung direkt am Pol: Die 25-A-Sicherung (Datenblatt, 10 kA) sitzt 0,2 m hinter dem Pluspol. ISO 13297:2020 Clause 12.1 (175 mm, Small Craft; Amd 1:2022); historisch ISO 10133:2000 §8.1 (200 mm, zurückgezogen); 0,2 m ist eine planerinterne Planungsvorgabe. Für Caravans ist die Anwendbarkeit nicht nachgewiesen.',
          'Selektivität: 25 A vorn und höchstens 10 A in den Abgängen ergibt ein Verhältnis von 2,5. Der Planer prüft mindestens 1,6 als Daumenregel für gleichartige Sicherungen; das ist kein Normzitat und keine Garantie, welche Sicherung zuerst öffnet.',
          'Die Sicherung schützt die Leitung, nicht das Gerät: Wenn du einen Verbraucher tauschst oder die Leitung verlängerst, rechnet der Planer Querschnitt und Spannungsabfall neu (κ ≈ 47,76 m/(Ω·mm²) bei 70 °C). Mehr als 3 % gelten als Verstoß, mehr als 4 % als kritisch.',
          'Keine Ladequelle in der Vorlage: Die Batterie wird hier extern geladen. Wenn du in der Fahrt laden willst, ergänze im Planer einen Ladebooster, wie im Beispiel [Autarker Kastenwagen](/beispiele/autarker-kastenwagen/).',
        ],
      },
    },
  ],
  faq: [
    {
      question: 'Welche Hauptsicherung braucht ein einfacher Camper-Schaltplan?',
      answer:
        'In diesem Beispiel sind es 25 A (Datenblatt, 10 kA), direkt am Pluspol der 100-Ah-AGM-Batterie, auf 16 mm² und 0,2 m Leitung. Die Abgänge dahinter sind mit 5 A und 10 A ATO abgesichert, damit nur die betroffene Sicherung auslöst.',
    },
    {
      question: 'Reicht 2,5 mm² für LED-Licht und USB im Camper?',
      answer:
        'In der Vorlage ja: LED-Licht mit 20 W auf 5 m und USB mit 36 W auf 3 m laufen über je 2,5 mm². Bei längeren Leitungen oder mehr Leistung rechnet der 12V-Planer den Spannungsabfall neu und meldet mehr als 3 %.',
    },
    {
      question: 'Brauche ich für einen Wochenend-Camper 230 V?',
      answer:
        'Nein. Dieses Beispiel kommt ganz ohne Wechselrichter und Landstrom aus. Licht, USB und Kühlbox laufen direkt mit 12 V über den Sicherungskasten.',
    },
    {
      question: 'Kann ich das Beispiel an meinen Bulli anpassen?',
      answer:
        'Ja. Über „Im Planer öffnen“ lädst du die Vorlage im 12V-Planer, kostenlos und ohne Konto. Ein bereits gespeicherter eigener Plan wird nicht still überschrieben, der Planer fragt vorher nach.',
    },
  ],
  related: [
    { href: '/beispiele/', label: 'Alle Schaltplan-Beispiele' },
    { href: '/beispiele/autarker-kastenwagen/', label: 'Autarker Kastenwagen' },
    { href: '/camper-elektrik/schaltplan/', label: 'Schaltplan aufbauen und prüfen' },
    { href: '/camper-elektrik/sicherungen/', label: 'Sicherungen dimensionieren' },
    { href: '/planer/?template=wochenende', label: 'Wochenend-Camper im Planer öffnen' },
  ],
  sources: [
    {
      label: 'ISO 13297:2020 Clause 12.1',
      detail:
        'ISO 13297:2020 Clause 12.1 (175 mm, Small Craft; Amd 1:2022); historisch ISO 10133:2000 §8.1 (200 mm, zurückgezogen); 0,2 m ist eine planerinterne Planungsvorgabe.',
      normId: 'iso-13297-2020',
    },
  ],
  assumptions: [
    'Nutzungsdauer der Verbraucher sind Annahmen für einen sinnvollen Erststart, keine Produktdaten.',
  ],
  limits: ['Die Vorlage hat keine Ladequelle. Solar, Ladebooster und 230 V sind andere Beispiele.'],
};
