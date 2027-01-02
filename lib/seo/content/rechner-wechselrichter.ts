/**
 * lib/seo/content/rechner-wechselrichter.ts — Rechner-Seite
 * `/rechner/wechselrichter/`.
 *
 * Der Rechner verwendet dieselbe reine Berechnungsfunktion `sizeInverter` wie
 * der 12V-Planer (Dauerleistung, Anlaufspitze mit Lastkategorie-Faktoren 1× bis
 * 5× und DC-Eingangsstrom für 12 V, 24 V und 48 V).
 */

import { LOAD_CATEGORY_SURGE_MULTIPLIERS, sizeInverter } from '@/lib/inverterSizing';
import { VDE_DISCHARGE_VOLTAGE_FACTOR, VDE_INVERTER_EFFICIENCY } from '@/lib/vde-standards';

import type { SeoPageContent } from '../types';

const EXAMPLE_12V = sizeInverter({
  loads: [
    { watts: 120, loadCategory: 'compressor' },
    { watts: 100, loadCategory: 'electronics' },
    { watts: 1000, loadCategory: 'resistive' },
  ],
  systemVoltageV: 12,
});

const EXAMPLE_24V = sizeInverter({
  loads: [
    { watts: 120, loadCategory: 'compressor' },
    { watts: 100, loadCategory: 'electronics' },
    { watts: 1000, loadCategory: 'resistive' },
  ],
  systemVoltageV: 24,
});

export const RECHNER_WECHSELRICHTER_CONTENT: SeoPageContent = {
  path: '/rechner/wechselrichter/',
  slug: 'rechner-wechselrichter',
  topicId: 'wechselrichter',
  kind: 'rechner',
  title: 'Wechselrichter-Größe für den Camper berechnen',
  absoluteTitle: true,
  description:
    'Wechselrichter für 12V, 24V & 48V berechnen: Dauerleistung, Anlaufspitze (1×–5× je Lastkategorie), DC-Eingangsstrom (85 % Wirkungsgrad) und Kabelquerschnitt.',
  h1: 'Wechselrichter-Größe berechnen',
  lead: 'Dieser Rechner ermittelt die nötige Dauerleistung, die kurzzeitige Anlaufspitze (Peak Surge) und den geschätzten DC-Eingangsstrom für 12-V-, 24-V- und 48-V-Systeme — mit denselben Formeln, die der 12V-Planer nutzt.',
  priority: 'P0',
  changeFrequency: 'monthly',
  sitemapPriority: 0.9,
  contentRevision: '2026-12',
  sections: [
    {
      id: 'rechner',
      heading: '230-V-Verbraucher und Systemspannung eingeben',
      body: [
        'Trage alle 230-V-Geräte ein, die gleichzeitig über den Wechselrichter laufen sollen, und wähle je Gerät die passende Lastkategorie. Bei bekannten Datenblattwerten kannst du den Anlauffaktor je Gerät einzeln überschreiben.',
      ],
      calculator: 'wechselrichter',
    },
    {
      id: 'lastkategorien',
      heading: 'Anlaufstrom-Faktoren nach Lastkategorie',
      body: [
        'Rein ohmsche Verbraucher wie Wasserkocher oder Heizlüfter ziehen beim Einschalten kaum mehr als ihre Nennleistung. Induktive Lasten mit Elektromotoren, Pumpen oder Kompressoren benötigen für Sekundenbruchteile bis wenige Sekunden ein Vielfaches ihrer Dauerleistung.',
      ],
      table: {
        caption: 'Anlaufstrom-Multiplikatoren im Wechselrichter-Modell',
        head: ['Lastkategorie', 'Faktor', 'Typische 230-V-Geräte'],
        rows: [
          [
            'Ohmscher Verbraucher',
            `${LOAD_CATEGORY_SURGE_MULTIPLIERS.resistive}×`,
            'Wasserkocher, Toaster, Kaffeemaschine, Heizlüfter',
          ],
          [
            'Elektronik / Schaltnetzteil',
            `${LOAD_CATEGORY_SURGE_MULTIPLIERS.electronics.toLocaleString('de-DE')}×`,
            'Laptop-Netzteil, Fernseher, Ladegeräte',
          ],
          [
            'Motor / Werkzeug',
            `${LOAD_CATEGORY_SURGE_MULTIPLIERS.motor}×`,
            'Bohrmaschine, Mixer, Staubsauger, Ventilator',
          ],
          [
            'Pumpe / Klima',
            `${LOAD_CATEGORY_SURGE_MULTIPLIERS.pump}×`,
            'Wasserpumpe, Druckpumpe, Dachklimaanlage',
          ],
          [
            'Kompressor / Kühlschrank',
            `${LOAD_CATEGORY_SURGE_MULTIPLIERS.compressor}×`,
            '230-V-Kompressorkühlschrank, Gefrierbox',
          ],
        ],
        note: 'Richtwerte für die Vorauslegung. Nenn- und Anlaufleistungen aus dem Gerätedatenblatt gehen immer vor und können als eigener Faktor eingetragen werden.',
      },
    },
    {
      id: 'formel',
      heading: 'Wie Dauerleistung, Anlaufspitze und DC-Strom gerechnet werden',
      formula: {
        expression: 'P_spitze = Σ P_i + max_i(P_i · (k_i − 1))   ·   I_DC = P_dauer / (U_min · η)',
        caption: `U_min = U_nenn · ${VDE_DISCHARGE_VOLTAGE_FACTOR.toLocaleString('de-DE')} (Entladeschlussspannung), η = ${(VDE_INVERTER_EFFICIENCY * 100).toLocaleString('de-DE')} % (konservativer Wirkungsgrad).`,
      },
      body: [
        `Das Modell nimmt an, dass das Gerät mit dem größten Anlauf-Zusatzbedarf startet, während alle übrigen ausgewählten Verbraucher bereits im Dauerbetrieb laufen. Im Beispiel mit Kompressor-Kühlschrank (120 W, 5×), Laptop-Netzteil (100 W, 1,25×) und Kaffeemaschine (1 000 W, 1×) ergibt das ${EXAMPLE_12V.continuousWatts.toLocaleString('de-DE')} W Dauerleistung und ${EXAMPLE_12V.peakSurgeWatts.toLocaleString('de-DE')} W Anlaufspitze.`,
        `Auf der Gleichstromseite zieht diese Dauerlast bei 12 V rund ${EXAMPLE_12V.dcInputAmps.toFixed(1).replace('.', ',')} A — bei 24 V halbiert sich der Strom auf ${EXAMPLE_24V.dcInputAmps.toFixed(1).replace('.', ',')} A. Kabelquerschnitt und Sicherung richten sich nach diesem DC-Dauerstrom, nicht nach der kurzzeitigen Anlaufspitze.`,
      ],
      callout: {
        tone: 'info',
        text: 'Dieselbe Anlaufspitzen-Rechnung läuft auch direkt im [12V-Planer](/planer/): Lastkategorie am 230-V-Verbraucher wählen, Spitzenleistung am Wechselrichter eintragen — die Live-Prüfung warnt sofort, wenn die Anlaufspitze zu hoch liegt.',
      },
    },
    {
      id: 'fehler',
      heading: 'Typische Fehler bei der Wechselrichter-Auswahl',
      list: {
        items: [
          'Nur nach Dauerleistung kaufen und die Spitzenleistung (Surge Rating) ignorieren — der Wechselrichter schaltet beim Start von Kühlschrank oder Pumpe ab.',
          'Anlaufströme aller Geräte gleichzeitig addieren statt das größte startende Gerät zu betrachten — das bläht die Auswahl unnötig auf und erhöht den Leerlaufverbrauch.',
          'Den DC-Eingangsstrom unterschätzen: Über 1 000 W bei 12 V fließen bereits rund 100 A Dauerstrom — ab dort wird ein 24-V- oder 48-V-System deutlich sinnvoller.',
          'Kabelquerschnitt oder Sicherung nach dem Anlaufstrom statt nach dem Dauerstrom auslegen.',
        ],
      },
      links: [
        {
          href: '/camper-elektrik/wechselrichter/',
          label: 'Wechselrichter im Camper auslegen',
          description: 'Zuleitung, Absicherung, Leerlaufverbrauch und 230-V-Schutz.',
        },
        {
          href: '/camper-elektrik/kabelquerschnitt/',
          label: 'Kabelquerschnitt berechnen',
          description: 'Passenden Querschnitt für den berechneten DC-Dauerstrom bestimmen.',
        },
      ],
    },
  ],
  faq: [
    {
      question: 'Wie groß muss die Spitzenleistung (Surge) eines Wechselrichters sein?',
      answer:
        'Sie muss mindestens so hoch sein wie die berechnete Anlaufspitze: also die Dauerleistung aller gleichzeitig laufenden Geräte plus der zusätzliche Anlaufbedarf des schwersten startenden Geräts (zum Beispiel 5× bei Kompressoren oder 4× bei Pumpen).',
    },
    {
      question: 'Werden DC-Kabel und Sicherung nach dem Anlaufstrom ausgelegt?',
      answer:
        'Nein. Kabelquerschnitt und Sicherung richten sich nach dem Dauerstrom im Betrieb. Kurzzeitige Anlaufströme von wenigen Sekunden erwärmen eine korrekt bemessene Kupferleitung nicht unzulässig, und träge DC-Sicherungen tolerieren kurze Stromspitzen.',
    },
    {
      question: 'Wann lohnt sich der Wechsel von 12 V auf 24 V oder 48 V?',
      answer:
        'Sobald der Wechselrichter dauerhaft über rund 1 000 W liefern soll. Bei 12 V liegen dann bereits knapp 100 A Dauerstrom an der Zuleitung an; bei 24 V halbiert und bei 48 V viertelt sich der Strom bei gleicher Leistung.',
    },
  ],
  related: [
    { href: '/camper-elektrik/wechselrichter/', label: 'Wechselrichter im Camper auslegen' },
    { href: '/camper-elektrik/stromverbrauch/', label: 'Stromverbrauch im Camper berechnen' },
    { href: '/camper-elektrik/kabelquerschnitt/', label: 'Kabelquerschnitt berechnen' },
    { href: '/rechner/batteriekapazitaet/', label: 'Batteriekapazität berechnen' },
    { href: '/rechner/', label: 'Alle Rechner im Überblick' },
    { href: '/planer/', label: '12V-Planer öffnen' },
  ],
  sources: [
    {
      label: 'Wirkungsgrad und Entladeschlussspannung',
      detail: `Wirkungsgrad ${(VDE_INVERTER_EFFICIENCY * 100).toLocaleString('de-DE')} % und Spannungsfaktor ${VDE_DISCHARGE_VOLTAGE_FACTOR.toLocaleString('de-DE')} — dieselben konservativen Modellwerte wie im 12V-Planer.`,
    },
    {
      label: 'Lastkategorie-Multiplikatoren',
      detail:
        'Praxisübliche Richtwerte für Anlaufströme (1× ohmsch, 1,25× Elektronik, 3× Motor, 4× Pumpe, 5× Kompressor), jederzeit pro Gerät überschreibbar.',
    },
  ],
  assumptions: [
    'Es startet jeweils das Gerät mit dem größten zusätzlichen Anlaufbedarf, während alle anderen ausgewählten Geräte im Dauerbetrieb laufen.',
    'Der DC-Eingangsstrom wird konservativ bei Entladeschlussspannung und 85 % Wirkungsgrad berechnet.',
  ],
  limits: [
    'Sanftanlauf-Schaltungen (Soft-Starter), Blindleistung (cos φ) und Kurvenform-Verzerrungen (modifizierter vs. reiner Sinus) sind nicht modelliert.',
    'Die zulässige Überlastdauer (z. B. 2 s vs. 5 s) hängt vom konkreten Wechselrichter ab und steht im Herstellerdatenblatt.',
  ],
};
