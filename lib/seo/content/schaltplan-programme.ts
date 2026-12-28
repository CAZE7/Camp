/**
 * lib/seo/content/schaltplan-programme.ts — Vergleich `/camper-elektrik/schaltplan-programme/`.
 *
 * Nur nachprüfbare Funktionsunterschiede aus dem Entwurf vom 26.11.2026.
 * Fremd-Tool-Angaben tragen das Erhebungsdatum November 2026; sie wurden
 * für diese Seite nicht neu von den Herstellerseiten abgelesen. Keine
 * Nutzerzahlen, Preise außer „kostenlos" und keine Ranglisten.
 */

import { SYSTEM_VOLTAGES } from '../../cableSizing';
import { formatCompactVoltageList } from '../../voltageFormat';
import type { SeoPageContent } from '../types';

const SUPPORTED_DC_VOLTAGES = formatCompactVoltageList(SYSTEM_VOLTAGES);

export const SCHALTPLAN_PROGRAMME_CONTENT: SeoPageContent = {
  path: '/camper-elektrik/schaltplan-programme/',
  slug: 'schaltplan-programme',
  topicId: 'schaltplan-programme',
  kind: 'cluster',
  title: 'Camper-Schaltplan-Programme im Vergleich (kostenlos)',
  absoluteTitle: true,
  description:
    'Kostenlose Programme für den Camper-Schaltplan im Vergleich: 12V-Planer, VoltPlan, OCIP, draw.io und KiCad – Browser, Sprache, Konto und Berechnung.',
  h1: 'Camper-Schaltplan-Programme im Vergleich: 12V-Planer, VoltPlan, OCIP, draw.io und KiCad',
  lead: 'Welches kostenlose Programm eignet sich für einen Camper-Schaltplan? Wenn Kabelquerschnitte und Sicherungen mitgerechnet werden sollen, eignen sich spezialisierte Browser-Planer wie der 12V-Planer (früher Elektroplaner Camper) oder VoltPlan. Beide sind kostenlos und ohne Anmeldung nutzbar. Der OCIP-Stromlaufplaner zeichnet frei und prüft das DC-Netz auf Kurzschlusspfade, Verpolung und Spannungsfall, rechnet aber keine Strombelastbarkeit und keine Sicherungen. draw.io eignet sich für frei gestaltete Übersichtsbilder ohne Elektrik-Berechnung, KiCad für Elektronik-Schaltpläne und Platinen.',
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.6,
  contentRevision: '2026-12',
  sections: [
    {
      id: 'vergleich',
      heading: 'Was die Programme können',
      table: {
        caption: 'Kostenlose Programme für den Camper-Schaltplan',
        head: ['Kriterium', '12V-Planer', 'VoltPlan', 'OCIP Stromlaufplaner', 'draw.io', 'KiCad'],
        rows: [
          [
            'Preis',
            'kostenlos',
            'kostenlos (laut FAQ, inkl. Speichern im Konto)',
            'kostenlos',
            'kostenlos',
            'kostenlos, Open Source (GPL v3)',
          ],
          [
            'Wo es läuft',
            'Browser',
            'Browser',
            'Browser',
            'Browser und Desktop-App (Windows, macOS, Linux)',
            'Desktop (Windows, macOS, Linux)',
          ],
          [
            'Deutsch',
            'ja',
            'deutschsprachige Info-Seiten; Editor-Sprache nicht geprüft',
            'ja',
            'ja (Oberfläche umstellbar)',
            'ja (Oberfläche umstellbar)',
          ],
          [
            'Konto nötig',
            'nein, Plan bleibt lokal im Browser',
            'nein; Konto optional für benannte Projekte',
            'nein, Speichern im Browser oder als JSON-Datei',
            'nein („No sign-up required“)',
            'keine Anmeldung bekannt, aber Installation nötig',
          ],
          [
            'Systemspannung',
            SUPPORTED_DC_VOLTAGES,
            '12, 24 und 48 V',
            '12, 24 und 48 V',
            'beliebig (nur Zeichnung)',
            'beliebig (Elektronik)',
          ],
          [
            'Kabelquerschnitt automatisch',
            'ja, aus Spannungsabfall und Strombelastbarkeit (DIN VDE 0298-4)',
            'ja, über 3-%-Spannungsfall-Regel, AWG oder mm²',
            'nein; berechnet Spannungsfall je Ader aus deinem Querschnitt (eigener Querschnittsrechner separat)',
            'nein',
            'nein (nicht für Kfz-Verkabelung gedacht)',
          ],
          [
            'Sicherung automatisch',
            'ja',
            'ja, Vorschlag mit 125 % Dauerlast, Typen Flach/MIDI/ANL/Class T',
            'nein; meldet ungesicherte Pluspfade, rechnet aber keine Auslösung',
            'nein',
            'nein',
          ],
          [
            'Weitere Prüfungen',
            'Spannungsabfall (> 3 % Verstoß, > 4 % kritisch), Selektivität, Solar-Leerlaufspannung bei Kälte, 230-V-Kreis mit FI/RCD',
            'markiert überlastete Leitungen, meldet Verschaltungsfehler',
            'Kurzschlusspfade, Verpolung, fehlender Rückleiter',
            '–',
            '–',
          ],
          [
            '230-V-Seite',
            'planbar, mit FI/RCD-Schutz',
            'unterstützt (Landstrom, Wechselrichterausgang)',
            'nur als Zeichnung, ohne Prüfung',
            'nur Zeichnung',
            '–',
          ],
          [
            'Bauteile',
            'generische Camper-Bauteile, Werte frei editierbar',
            'Katalog mit Herstellerkomponenten (u. a. Victron, Renogy, BlueSea, EcoFlow) plus eigene',
            'Standard- und freie Bauteile mit eigenem elektrischem Modell',
            'allgemeine Formen und Symbole',
            'Elektronik-Symbol- und Footprint-Bibliotheken',
          ],
          [
            'Export / Teilen',
            'Stückliste, Druckbericht, PNG (mit Wasserzeichen), Link',
            'PNG, SVG, Druck, Lese-Link',
            'JSON-Projektdatei, Druck/PDF über den Druckdialog',
            'SVG, PNG, PDF',
            'Gerber, IPC-2581 (Platinen)',
          ],
          [
            'Gedacht für',
            'Camper- und Van-Ausbau (DACH)',
            '12/24/48-V-DC-Systeme: Camper, Boot, Off-Grid',
            'DC-Vorplanung im Fahrzeug',
            'Diagramme aller Art',
            'professionelle Elektronikentwicklung',
          ],
        ],
        note: 'Angaben zu VoltPlan, OCIP, draw.io und KiCad: Stand November 2026, von den jeweils verlinkten Seiten. Die Editor-Sprache von VoltPlan, kostenpflichtige Stufen und die iOS-App „Cable by VoltPlan“ sind nicht geprüft. Bei draw.io steht nur „kostenlos“, weil Startseite und Desktop-README unterschiedliche Lizenzen nennen. Die KiCad-Zelle „Weitere Prüfungen“ bleibt leer, weil eine ERC-Prüfung hier nicht belegt ist.',
      },
    },
    {
      id: 'wahl',
      heading: 'Wann welches Tool die bessere Wahl ist',
      subsections: [
        {
          heading: '12V-Planer',
          body: [
            'Wenn du deinen Camper-Ausbau komplett planen willst, von der Batterie bis zum Verbraucher, und Querschnitte, Sicherungen und Spannungsabfall im Modell des 12V-Planers gerechnet haben möchtest (Strombelastbarkeit nach DIN VDE 0298-4 mit Derating, Sicherung nahe am Pol nach ISO 13297:2020 Clause 12.1 (175 mm, Small Craft) als historisch eingeordnete Orientierung; 0,2 m bleibt planerinterne Planungsvorgabe). Dazu gibt es Stückliste und deutsche Oberfläche, ohne Konto. [Beispiel-Schaltpläne](/beispiele/) zeigen fertige Aufbauten.',
          ],
        },
        {
          heading: 'VoltPlan',
          body: [
            'Wenn du mit echten Herstellerkomponenten aus einem Katalog planen willst oder ein Boot ausbaust. Gut ist auch der Lese-Link, mit dem andere den Plan samt Kabel- und Sicherungstabelle ohne Konto sehen. Die Bemessungsregeln lehnen sich laut VoltPlan an NEC- und ABYC-Werte an, also an US-Regelwerke.',
          ],
        },
        {
          heading: 'OCIP Stromlaufplaner',
          body: [
            'Wenn du einen echten Stromlaufplan mit frei gelegten Leitungen, Relais (Öffner, Schließer, Wechsler), Kabelabzweigen und Gehäusen zeichnen willst und eine DC-Netzprüfung auf Kurzschlusspfade und Verpolung genügt. Kabelquerschnitt und Sicherung bemisst du selbst, OCIP hat dafür eigene Rechner.',
          ],
        },
        {
          heading: 'draw.io',
          body: [
            'Wenn du nur ein sauberes Übersichtsbild brauchst, etwa für die Dokumentation, das Forum oder die Werkstatt. Du kannst frei gestalten, im Browser oder offline als Desktop-App arbeiten und als SVG, PNG oder PDF exportieren. Querschnitte und Sicherungen musst du selbst nachschlagen.',
          ],
        },
        {
          heading: 'KiCad',
          body: [
            'Wenn du eigene Elektronik entwirfst, zum Beispiel eine Steuerplatine, einen Sensor-Adapter oder ein CAN-Modul. KiCad ist ein vollwertiges EDA-Programm für Schaltplan und Platinenlayout. Für die Verkabelung eines ganzen Campers ist es mehr Werkzeug als nötig.',
          ],
        },
        {
          heading: 'Faustregel',
          body: [
            'Rechnen und planen → 12V-Planer oder VoltPlan. Frei zeichnen mit DC-Prüfung → OCIP. Nur zeichnen → draw.io. Platinen und Elektronik → KiCad.',
          ],
        },
      ],
      callout: {
        tone: 'warning',
        text: 'Kein Programm ersetzt die Abnahme. Die 230-V-Seite (Landstrom, Wechselrichterausgang) muss nach DIN VDE 0100-721 eine Elektrofachkraft errichten und prüfen.',
      },
    },
  ],
  faq: [
    {
      question: 'Gibt es ein kostenloses Programm für den Camper-Schaltplan?',
      answer:
        'Ja, mehrere. Der 12V-Planer und VoltPlan laufen kostenlos im Browser und rechnen Kabelquerschnitte und Sicherungen automatisch. Der OCIP-Stromlaufplaner ist ebenfalls kostenlos, zeichnet frei und prüft das DC-Netz. draw.io und KiCad sind kostenlos, rechnen aber keine Camper-Verkabelung.',
    },
    {
      question: 'Kann ich einen Camper-Schaltplan mit draw.io erstellen?',
      answer:
        'Ja, als Zeichnung. draw.io ist ein allgemeines Diagrammwerkzeug für Browser und Desktop mit Export als SVG, PNG oder PDF. Es kennt aber weder Strom noch Kabellänge, deshalb musst du Querschnitte und Sicherungen selbst berechnen.',
    },
    {
      question: 'Eignet sich KiCad für die Camper-Elektrik?',
      answer:
        'KiCad ist auf Elektronik-Schaltpläne und Platinenlayout ausgelegt (Windows, macOS, Linux, GPL v3). Für eigene Steuerplatinen ist es ideal, für die Verkabelung von Batterie, Solar und Verbrauchern sind spezialisierte Camper-Planer schneller.',
    },
    {
      question: 'Was ist der Unterschied zwischen 12V-Planer und VoltPlan?',
      answer: `Beide rechnen Querschnitt und Sicherung für ${SUPPORTED_DC_VOLTAGES} automatisch und sind kostenlos. Der 12V-Planer ist auf deutsche Camper-Ausbauten ausgelegt, mit DIN VDE 0298-4 für die Strombelastbarkeit und ISO 13297:2020 Clause 12.1 als Small-Craft-Referenz; 0,2 m ist eine planerinterne Planungsvorgabe, dazu Stückliste und Plan lokal im Browser. VoltPlan bietet einen Herstellerkatalog und Bemessungsregeln nach NEC und ABYC.`,
    },
    {
      question: 'Ist der 12V-Planer dasselbe wie der Elektroplaner Camper?',
      answer:
        'Ja. Der 12V-Planer hieß früher Elektroplaner Camper. Die alte Adresse leitet dauerhaft auf 12v-planer.de weiter.',
    },
  ],
  related: [
    { href: '/camper-elektrik/', label: 'Camper-Elektrik planen' },
    { href: '/camper-elektrik/schaltplan/', label: 'Schaltplan für den Camper aufbauen' },
    { href: '/beispiele/', label: 'Beispiel-Schaltpläne öffnen' },
    { href: '/planer/', label: '12V-Planer öffnen' },
    { href: '/ueber-12v-planer/', label: 'Über 12V-Planer' },
  ],
  sources: [
    {
      label: 'VoltPlan',
      detail:
        '[voltplan.app, Schaltplan online erstellen](https://voltplan.app/de/schaltplan-online-erstellen) — Funktionen und FAQ, Stand November 2026: kostenlos, ohne Anmeldung, 12/24/48 V, 3-%-Regel, 125-%-Sicherungsregel, NEC/ABYC, PNG/SVG, Lese-Link, 230-V-Seite.',
    },
    {
      label: 'OCIP Stromlaufplaner',
      detail:
        '[ocipmechatronic.solutions](https://ocipmechatronic.solutions/tools/stromlaufplaner/) — Stand November 2026: kostenlos, ohne Konto, 12/24/48 V, DC-Netzprüfung. Grenzen dort genannt: keine Strombelastbarkeit und keine Sicherungsauslösung, AC nur Zeichnung, JSON und Druck.',
    },
    {
      label: 'draw.io',
      detail:
        '[drawio.com](https://www.drawio.com/) („Free forever · No sign-up required“, Export SVG/PNG/PDF), [Desktop-App](https://www.drawio.com/docs/security/desktop-secure-diagrams/) (Windows, Linux, macOS), [Sprache umstellen](https://www.drawio.com/docs/manual/editor/editor-language-change/). Stand November 2026.',
    },
    {
      label: 'KiCad',
      detail:
        '[kicad.org](https://www.kicad.org/about/kicad/) (EDA, Schaltplan und PCB, Gerber/IPC-2581, Windows/Linux/macOS, GPL v3). Deutsch laut [SourceForge-Projektseite](https://sourceforge.net/projects/kicad/). Stand November 2026.',
    },
    {
      label: '12V-Planer',
      detail:
        'Funktionen der eigenen Auslieferung: [Planer](/planer/) und [Über 12V-Planer](/ueber-12v-planer/).',
    },
    {
      label: 'Normbezüge der Modellprüfung',
      detail:
        'Strombelastbarkeit (DIN VDE 0298-4, Derating 0,7), 230-V-Anlagen in Caravans (DIN VDE 0100-721) und Batteriepol-Sicherungsorientierung (ISO 13297:2020 Clause 12.1).',
      normId: ['din-vde-0298-4', 'din-vde-0100-721', 'iso-13297-2020'],
    },
  ],
  assumptions: [
    'Fremd-Tool-Angaben geben wieder, was die verlinkten Seiten im November 2026 selbst geschrieben haben. Sie sind keine Messung und kein Test der Programme in dieser Auslieferung.',
  ],
  limits: [
    'Kein Programm auf dieser Seite ersetzt die Abnahme einer 230-V-Anlage durch eine Elektrofachkraft.',
    'Preise jenseits von „kostenlos“, Nutzerzahlen und Ranglisten sind bewusst nicht genannt, weil sie hier nicht belegt sind.',
  ],
};
