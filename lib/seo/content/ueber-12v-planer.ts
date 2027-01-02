/**
 * lib/seo/content/ueber-12v-planer.ts — Vertrauensseite
 * `/ueber-12v-planer/` (§19).
 *
 * Die Seite trug bis Oktober 2026 den Pfad `/ueber-werft/` und danach
 * `/ueber-elektroplaner/`. Beide bleiben als Umleitungsseiten erreichbar
 * (`app/ueber-werft/page.tsx`, `app/ueber-elektroplaner/page.tsx`), damit
 * bestehende Verweise weiterlaufen; im Index steht nur noch diese Adresse.
 *
 * Sie beantwortet die Frage „warum kann ich diesen Zahlen glauben?" mit dem,
 * was im Projekt tatsächlich nachprüfbar ist: Quellen, Rechenwege, Grenzen,
 * Prüfungen. Keine erfundenen Referenzen, keine fachliche Prüfung, die es
 * nicht gibt — es gibt keine.
 */

import { FUSE_BREAKING_CAPACITY_A, FUSE_TYPE_LABELS } from '@/lib/shortCircuit';
import {
  COPPER_CONDUCTIVITY_70C_MS_PER_MM2,
  COPPER_OPERATING_TEMPERATURE_C,
  COPPER_RESISTIVITY_70C_OHM_MM2_PER_M,
} from '@/lib/materials';
import { VDE_GROUP_FACTORS_MAX_N } from '@/lib/electrical';

import type { SeoPageContent } from '../types';

const CAPACITY_ROWS = (['ato', 'midi', 'anl', 'mrbf'] as const).map((type) => [
  FUSE_TYPE_LABELS[type],
  `${FUSE_BREAKING_CAPACITY_A[type].toLocaleString('de-DE')} A`,
]);

export const UEBER_12V_PLANER_CONTENT: SeoPageContent = {
  path: '/ueber-12v-planer/',
  slug: 'ueber-12v-planer',
  topicId: 'vertrauen',
  kind: 'vertrauen',
  title: 'Über 12V-Planer: Projekt, Methodik und Grenzen',
  absoluteTitle: true,
  description:
    '12V-Planer ist ein kostenloses Planungswerkzeug für den Camper-Ausbau: was es rechnet, worauf es sich stützt und wo die Grenzen liegen.',
  h1: 'Über 12V-Planer',
  lead: '12V-Planer ist ein kostenloses Planungs- und Rechenwerkzeug für den Camper-Ausbau: Elektrik, Dach, Heizlast. Diese Seite erklärt, wie die Zahlen entstehen, worauf sie sich stützen und wo die Grenzen liegen — damit jede Zahl auf ihre Weise überprüfbar bleibt.',
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.6,
  contentRevision: '2027-01',
  sections: [
    {
      id: 'projekt',
      heading: 'Das Projekt',
      body: [
        '12V-Planer entstand aus einer wiederkehrenden Beobachtung: Beim Camper-Ausbau entscheidet die PLANUNG über Sicherheit und Kosten — und gleichzeitig ist die Planung der Teil, für den es die wenigsten Werkzeuge gibt. Ein Kabelquerschnitt wird über den Daumen gewählt, eine Batterie nach Bauchgefühl, und der Fehler fällt im ersten Winter auf.',
        'Deshalb ist 12V-Planer kein Katalog und kein Blog mit Rechnern, sondern eine Werkstatt: Der Kern ist der interaktive Planer — Bauteile setzen, verbinden lassen, und dabei werden Querschnitt, Sicherung, Spannungsfall und Energiebilanz für jede Leitung geprüft. Dazu kommen Einzelrechner für die Fragen, die man vor dem Plan beantwortet: Kabel, Batterie, Solar, Heizlast, Dachbelegung.',
        '12V-Planer hieß früher „Elektroplaner Camper“ und war unter elektroplaner-camper.de erreichbar. Alte Links dorthin leiten automatisch auf 12v-planer.de weiter; es ist dasselbe Projekt.',
      ],
    },
    {
      id: 'methodik',
      heading: 'Wie gerechnet wird',
      list: {
        items: [
          `Spannungsfall über die Kupfer-Leitfähigkeit κ ≈ ${COPPER_CONDUCTIVITY_70C_MS_PER_MM2.toFixed(2).replace('.', ',')} m/(Ω·mm²) bei ${COPPER_OPERATING_TEMPERATURE_C} °C Betriebstemperatur (Kehrwert von ρ(70 °C) = ${COPPER_RESISTIVITY_70C_OHM_MM2_PER_M.toLocaleString('de-DE', { maximumFractionDigits: 8 })} Ω·mm²/m, konservativ an der PVC-Grenzleitertemperatur).`,
          'Querschnittsbemessung in beide Richtungen: A = I · 2L / (κ · ΔU) sucht den Querschnitt, ΔU = I · 2L / (κ · A) bewertet eine vorhandene Leitung. Es gibt keinen zweiten Rechenweg.',
          'Strombelastbarkeit nach DIN VDE 0298-4 (Verlegeart B2, 30 °C, zwei belastete Adern) mit einem dokumentierten Derating von 0,7 als Modellannahme für Bündelung und höhere Umgebungstemperatur.',
          `Sicherungen nach der Kette I_B ≤ I_n ≤ I_z: Die größte zulässige Sicherung folgt der belastbaren Leitung, nicht dem Verbraucher. Bündel bis ${VDE_GROUP_FACTORS_MAX_N} Stromkreise werden über Häufungsfaktoren des Modells abgebildet.`,
          'Kapazität über Entladetiefe je Chemie und den Peukert-Effekt — beides als Modellgröße benannt, nicht als Messung ausgegeben.',
          'Solar über statische 12-Monats-Flachdachkurven für fünf europäische Reiseregionen (Mitteleuropa: 4,20 kWh/kWp/Tag im Juni, 0,63 kWh/kWp/Tag bzw. 15 % im Dezember), optionalen manuellen Ertrag und Ladezeit-Aufschlag (1,15).',
        ],
      },
      body: [
        'Wo eine Größe eine Annahme ist, steht sie als Annahme auf der Seite — und wenn sie im Rechner veränderbar ist, steht sie als Eingabefeld dort. Eine Zahl, die niemand belegen kann, wird nicht als Ergebnis ausgegeben.',
      ],
    },
    {
      id: 'quellen',
      heading: 'Quellen und Bezugsrahmen',
      list: {
        items: [
          'DIN VDE 0298-4 — Strombelastbarkeit der Leitungen (Modellspalte Verlegeart B2).',
          'DIN VDE 0100-430 — Schutz bei Überstrom, Koordination von Betriebsstrom, Sicherung und Leitungsbelastbarkeit.',
          'DIN VDE 0100-520 — Auswahl und Errichtung elektrischer Betriebsmittel, Spannungsfall.',
          'DIN VDE 0100-721 — Elektrische Anlagen in Caravans und Motorcaravans.',
          'ISO 13297:2020 Clause 12.1 (175 mm, Small Craft; Amd 1:2022); historisch ISO 10133:2000 §8.1 (200 mm, zurückgezogen); 0,2 m ist eine planerinterne Planungsvorgabe; für Caravans ist die Anwendbarkeit nicht nachgewiesen.',
          'IEC 60364-5-54 (Schutzleiter), IEC 60898-1 (Leitungsschutzschalter), IEC 60364-4-41 (Abschaltbedingung) — die 230-V-Prüfungen.',
          'NEC 690.8 / 690.9 — Ableitung des Sicherungsfaktors im Solarkreis (1,5625 × Isc).',
        ],
      },
      body: [
        `Die Normwerte werden als Geltungsbereich zitiert, nicht als Rechtsauskunft. Wo eine Angabe aus Herstellerdatenblättern stammt (etwa die Abschaltvermögen der Sicherungsbauformen — ATO ${FUSE_BREAKING_CAPACITY_A.ato.toLocaleString('de-DE')} A, MIDI ${FUSE_BREAKING_CAPACITY_A.midi.toLocaleString('de-DE')} A, Class T ${FUSE_BREAKING_CAPACITY_A.classT.toLocaleString('de-DE')} A), sagt der Quelltext das ausdrücklich, und das Datenblatt des konkreten Produkts geht vor.`,
      ],
      table: {
        caption: 'Abschaltvermögen: typische Ankerwerte je Bauform (Modellwerte, Auszug)',
        head: ['Bauform', 'Abschaltvermögen (typisch)'],
        rows: CAPACITY_ROWS,
        note: 'Vollständige Tabelle mit 32-V-Bezug und Herstellerhinweisen: [Sicherungen im Camper](/camper-elektrik/sicherungen/).',
      },
    },
    {
      id: 'pruefung',
      heading: 'Wie die Seiten geprüft werden',
      body: [
        'Jede dieser Seiten ist Teil eines maschinell geprüften Exports: Titel, Beschreibung, Canonical-Verweis, Hauptüberschrift, Vorschaukarten, strukturierte Beschreibung, Brotkrumen und interne Verweise werden nach dem Bau automatisch gegen Regeln gehalten. Fehlt ein Ziel, ist ein Titel doppelt oder widerspricht die Sitemap einer noindex-Seite, wird der Lauf rot.',
        'Dasselbe gilt für die Rechnungen: Die Beispiele auf diesen Seiten werden beim Bau aus demselben Modell berechnet, das der Rechner benutzt — eine Seite kann also nicht andere Zahlen zeigen als das Werkzeug daneben.',
      ],
      links: [
        { href: '/rechner/', label: 'Alle Rechner im Überblick' },
        { href: '/camper-elektrik/', label: 'Camper-Elektrik planen' },
      ],
    },
    {
      id: 'datensaetze',
      heading: 'Maschinenlesbare Datensätze und LLMs-Dateien',
      body: [
        'Alle Referenztabellen, Konstanten, Kataloge und Prüfregeln von 12v-planer.de stehen nicht nur im Fließtext, sondern auch als statische JSON-Datensätze unter /data/ bereit — direkt abrufbar für eigene Prüfungen, Tabellenkalkulationen oder KI-Assistenten. Den zentralen Einstieg mit allen Rechner-Spezifikationen, Wertebereichen und Verweisen liefert [capabilities.json](/data/capabilities.json).',
        'Für Sprachmodelle und automatisierte Auswertungen bündelt 12v-planer.de zusätzlich eine kompakte Übersicht unter [llms.txt](/llms.txt), die vollständige Gesamtausgabe unter [llms-full.txt](/llms-full.txt) sowie fünf begrenzte Themenpakete (jeweils unter 250 KB) für Werkzeuge, Elektrik-Grundlagen, Laden & Fahrzeuge, Schaltplan-Beispiele und Ausbau.',
      ],
      links: [
        {
          href: '/data/capabilities.json',
          label: 'Rechner-Spezifikationen & Übersicht (capabilities.json)',
          description:
            'Alle Rechner, Eingabeparameter, Einheiten, gültige Wertebereiche, Formeln, Modellgrenzen und Verweise auf alle JSON-Datensätze.',
        },
        {
          href: '/data/cable-sizing-tables.json',
          label: 'Kabelquerschnitt- & VDE-Tabellen (cable-sizing-tables.json)',
          description:
            'DIN-VDE-0298-4-Normquerschnitte, Strombelastbarkeiten, 0,7-Derating, Sicherungszuordnung, Häufungsfaktoren und 12-V-, 24-V- sowie 48-V-Referenztabellen.',
        },
        {
          href: '/data/battery-solar-constants.json',
          label: 'Batterie-, Solar- & Wechselrichter-Konstanten (battery-solar-constants.json)',
          description:
            'Entladetiefen, Peukert-Exponenten, regionale 12-Monats-Solar-Flachdachkurven, MPP-Spannung und Wechselrichter-Faktoren.',
        },
        {
          href: '/data/heater-catalog.json',
          label: 'Standheizungs-Katalog & Heizlast-Konstanten (heater-catalog.json)',
          description:
            'Heizungsmodelle, Camper-Fahrzeugvorlagen, Referenz-Außentemperatur (−10 °C), U-Werte und Heizlast-Formeln.',
        },
        {
          href: '/data/ladebooster-catalog.json',
          label: 'Ladebooster-Katalog & Gerätevergleich (ladebooster-catalog.json)',
          description:
            'Neun verglichene DC-DC-Ladebooster (30–120 A) mit Leistungsklassen, Attributen, Einsatzfällen und Hersteller-Links.',
        },
        {
          href: '/data/templates.json',
          label: 'Schaltplan-Vorlagen (templates.json)',
          description:
            'Kanonische Starter-Schaltpläne mit Metadaten, Deep-Links in den Planer sowie Bauteil- und Leitungszusammenfassungen.',
        },
        {
          href: '/data/verification-rules.json',
          label: 'Elektrische Prüfregeln & Norm-Matrix (verification-rules.json)',
          description:
            'Alle deterministischen Prüfregeln des Planers über fünf Prüfdurchläufe mit Normbezügen, Herkunft, Schweregraden und Modellgrenzen.',
        },
        {
          href: '/data/hardware-presets.json',
          label: 'Hardware-Presets & Bauteilmodelle (hardware-presets.json)',
          description:
            'Kuratierte Herstellerdatenblatt-Presets realer Camper-Komponenten aus der Bauteil-Registry.',
        },
        {
          href: '/data/water-rules.json',
          label: 'Wasser-Prüfregeln & Hydraulik-Konstanten (water-rules.json)',
          description:
            'Deterministische Hydraulik- und Winterfestigkeitsregeln des Wasserplaners samt Rohr-Innendurchmessern und Abwasserverhältnis.',
        },
        {
          href: '/data/ebl-retrofit-catalog.json',
          label: 'EBL-Umrüstungs-Katalog & OEM-Modelle (ebl-retrofit-catalog.json)',
          description:
            'Serien-Elektroblöcke (Schaudt, CBE, Nordelettronica) mit Serien-Ladeströmen, Nachrüstoptionen und Herstellerhandbuch-Hinweisen.',
        },
        {
          href: '/llms.txt',
          label: 'LLMs-Index (llms.txt)',
          description:
            'Kompaktes Routenverzeichnis mit Rechengrundlagen, Deep-Links, Datensatz-Katalog und Verweisen auf alle Themenpakete.',
        },
        {
          href: '/llms-full.txt',
          label: 'Vollständige Gesamtausgabe (llms-full.txt)',
          description: 'Gesamte Textausgabe aller Wissensseiten, Tabellen, Formeln und häufigen Fragen.',
        },
        {
          href: '/llms-tools.txt',
          label: 'Themenpaket Werkzeuge & Rechner (llms-tools.txt)',
          description:
            'Flaggschiff-Werkzeuge, Einzelrechner, Methodik (Über 12V-Planer), JSON-Datensätze und Prüfregeln.',
        },
        {
          href: '/llms-elektrik.txt',
          label: 'Themenpaket Camper-Elektrik Grundlagen (llms-elektrik.txt)',
          description:
            'Kabelquerschnitt, Spannungsabfall, Sicherungen, Batterie, Solar, Wechselrichter und 230 V.',
        },
        {
          href: '/llms-elektrik-praxis.txt',
          label: 'Themenpaket Laden, Verbraucher & Fahrzeuge (llms-elektrik-praxis.txt)',
          description:
            'Ladebooster, EBL-Integration, Stromverbrauch, 12-V-Kühlschrank, Fehler und Fahrzeug-Guides.',
        },
        {
          href: '/llms-beispiele.txt',
          label: 'Themenpaket Schaltplan-Beispiele (llms-beispiele.txt)',
          description: 'Fertige 12-V-, 24-V- und 48-V-Schaltplan-Beispiele mit Bauteil- und Leitungslisten.',
        },
        {
          href: '/llms-ausbau.txt',
          label: 'Themenpaket Heizung, Dach & Ausbau (llms-ausbau.txt)',
          description:
            'Heizung & Dämmung, Ausbau-Guides, Wohnmobilzulassung sowie Dach- und Heizlast-Werkzeuge.',
        },
      ],
    },
    {
      id: 'grenzen',
      heading: 'Grenzen',
      list: {
        items: [
          '12V-Planer ersetzt keine Elektrofachkraft: Die 230-V-Anlage im Fahrzeug braucht Aufbau und Abnahme durch eine qualifizierte Person.',
          'Das Modell kennt keine Alterung, keine Zyklenzahl und keine Garantien von Bauteilen.',
          'Mechanische Fragen — Verlegung, Scheuerschutz, Befestigung, Brandverhalten, Zuladung — sind keine Rechengrößen.',
          'Batteriedaten einzelner Produkte (Ladespannungen, Temperaturfenster, BMS-Schwellen) stehen nicht im Modell; die Datenblätter der Hersteller sind dort die Quelle.',
          'Es gibt keine fachliche Prüfung durch eine externe Stelle. Wo eine Seite sich auf Normen stützt, steht die Bezugsnorm dabei; wo eine Größe eine Modellannahme ist, steht „Annahme" dabei.',
        ],
      },
    },
    {
      id: 'autor',
      heading: 'Autor: Jonas Rieckhoff',
      body: [
        'Ich bin Jonas Rieckhoff, Selbstausbauer und Betreiber von 12v-planer.de. Gemeinsam mit meinem Vater habe ich zuerst einen VW T6 ausgebaut, aktuell bauen wir einen Mercedes Sprinter aus — vom ersten falsch gewählten Kabelquerschnitt bis zum funktionierenden 12-V-System mit LiFePO4, Ladebooster und Solaranlage.',
        'Aus diesen Ausbauten entstand auch die Motivation für 12v-planer.de: „Das mit dem Strom ist so kompliziert – das muss auch einfacher gehen.“ Ich schreibe die Artikel als Erfahrungsberichte, nicht als generische Ratgeber. Jede Rechnung habe ich selbst nachgerechnet, jeden Fehler habe ich selbst gemacht und korrigiert. Wo ich keine eigene Messung habe, steht das ausdrücklich als Annahme oder Modellwert daneben.',
      ],
    },
    {
      id: 'kontakt',
      heading: 'Kontakt und Korrekturen',
      body: [
        'Fehlerfunde sind ausdrücklich willkommen — vor allem dort, wo eine Zahl einer Norm widerspricht. Die Anbieterkennzeichnung mit Kontaktweg steht im [Impressum](/impressum/); welche Daten die Seite verarbeitet, im [Datenschutz](/datenschutz/).',
      ],
    },
  ],
  faq: [
    {
      question: 'Kann ich mich auf die Berechnungen verlassen?',
      answer:
        'Die Berechnungen sind nachvollziehbar: Jede Seite nennt Formel, Eingabewerte und Annahmen, und die Beispiele werden aus demselben Modell erzeugt wie der Rechner. Verantwortung bleibt trotzdem beim Planenden — insbesondere bei 230 V, bei Batterien und bei mechanischen Fragen.',
    },
    {
      question: 'Wer hat die Inhalte fachlich geprüft?',
      answer:
        'Es gibt keine benannte fachliche Prüfung durch eine externe Person oder Stelle, und es wird keine behauptet. Angegeben sind stattdessen die Bezugsnormen, die Rechenwege und die Grenzen des Modells. Wer eine Prüfung durch eine Elektrofachkraft braucht, findet den Hinweis bei der jeweiligen Seite.',
    },
    {
      question: 'Warum steht auf den Seiten kein „Zuletzt aktualisiert"-Datum?',
      answer:
        'Weil ein automatisches Build-Datum pro Auslieferung nichts über eine inhaltliche Änderung aussagt. Stattdessen trägt jede Seite einen redaktionellen Stand (contentRevision), der nur geändert wird, wenn sich der Inhalt tatsächlich ändert — daraus werden sowohl lastModified in der sitemap.xml als auch dateModified in den strukturierten JSON-LD-Daten deterministisch abgeleitet.',
    },
  ],
  related: [
    { href: '/', label: 'Startseite' },
    { href: '/camper-elektrik/', label: 'Camper-Elektrik planen' },
    { href: '/rechner/', label: 'Alle Rechner' },
    { href: '/planer/', label: '12V-Planer öffnen' },
    { href: '/impressum/', label: 'Impressum' },
    { href: '/datenschutz/', label: 'Datenschutz' },
  ],
  sources: [
    {
      label: 'Modellwerte in der Auslieferung',
      detail:
        'Modellwerte im 12V-Planer: Kupfer-Kennwerte, Normreihe, Derating und Sicherungsgrenzen, Entladetiefen, Systemspannungen und Solarfaktoren, Abschaltvermögen der Sicherungsbauformen und das 230-V-Modell.',
    },
    {
      label: 'Prüfungen der Auslieferung',
      detail:
        'Der gebaute Export wird maschinell auf Kopfdaten, Verlinkung und strukturierte Daten geprüft; die elektrischen Invarianten laufen in der Test-Suite derselben Auslieferung.',
    },
    {
      label: 'Zitierte Normen und Bezugsrahmen',
      detail:
        'Primäre Normseiten zu den im Abschnitt „Quellen und Bezugsrahmen“ genannten Regelwerken für 12-V-, Solar- und 230-V-Prüfungen.',
      normId: [
        'din-vde-0298-4',
        'din-vde-0100-430',
        'din-vde-0100-520',
        'din-vde-0100-721',
        'iso-13297-2020',
        'iec-60364-5-54',
        'iec-60898-1',
        'iec-60364-4-41',
        'nec-690',
      ],
    },
  ],
  assumptions: [
    'Normzitate geben den Geltungsbereich der genannten Regelwerke wieder und sind keine Rechtsprüfung.',
    'Beispielwerte auf Themenseiten sind als Beispiel gekennzeichnet.',
  ],
  limits: [
    'Keine Haftung für Schäden aus der Umsetzung — die Verantwortung für die eigene Anlage bleibt beim Errichter.',
    'Keine Aussage über die Zulässigkeit eines konkreten Umbaus im Einzelfall (TÜV, Zulassung, Versicherung).',
  ],
};
