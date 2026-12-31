/**
 * lib/seo/content/solaranlage.ts — Rechner-Seite `/rechner/solaranlage/`.
 *
 * Die Beispielwerte kommen aus `sizeSolarArray` — dieselbe Funktion, die den
 * Rechner antreibt. Sommer und Winter stehen bewusst nebeneinander: Eine
 * Auslegung, die nur im Juli trägt, ist keine Auslegung.
 */

import { DEFAULT_YIELD_KWH_PER_KWP_DAY, sizeSolarArray } from '@/lib/solarSizing';
import { VDE_CHARGE_DERATING_FACTOR } from '@/lib/vde-standards';

import type { SeoPageContent } from '../types';

const summer = sizeSolarArray({ dailyEnergyWh: 1000, systemVoltageV: 12, panelWatts: 100 });
const winter = sizeSolarArray({
  dailyEnergyWh: 1000,
  systemVoltageV: 12,
  panelWatts: 100,
  winterDesign: true,
});

export const SOLARANLAGE_CONTENT: SeoPageContent = {
  path: '/rechner/solaranlage/',
  slug: 'solaranlage',
  topicId: 'solar',
  kind: 'rechner',
  title: 'Solaranlage für den Camper berechnen',
  absoluteTitle: true,
  description:
    'Solaranlage berechnen: Tagesbedarf, spezifischer Ertrag und Jahreszeit ergeben Modulleistung, Panelanzahl und MPPT-Ladestrom — mit Sommer- und Winterrechnung.',
  h1: 'Solaranlage berechnen',
  lead: 'Dieser Rechner beantwortet zwei Fragen in einer: Wie viel Modulleistung deckt meinen Tagesbedarf — und reicht die Fläche dafür im Winter überhaupt? Sommer- und Winterfall stehen dabei getrennt, weil sie unterschiedliche Antworten geben.',
  priority: 'P0',
  changeFrequency: 'monthly',
  sitemapPriority: 0.9,
  contentRevision: '2026-12',
  sections: [
    {
      id: 'rechner',
      heading: 'Tagesbedarf, Ertrag und Panelgröße eingeben',
      body: [
        'Vier Angaben treiben die Rechnung: der Tagesbedarf in Wattstunden, der spezifische Ertrag am Einbauort (kWh je kWp und Tag), die Leistung eines Panels und die Jahreszeit. Optional kommt ein Abschlag für Verschattung und Ausrichtung hinzu — als Eingabe, weil das Modell den Einbauort nicht kennt.',
      ],
      calculator: 'solaranlage',
    },
    {
      id: 'eingaben',
      heading: 'Was die Eingaben bedeuten',
      definitions: [
        {
          term: 'Tagesbedarf (Wh)',
          description:
            'Dieselbe Zahl wie in der Batterieauslegung. Beide Rechnungen müssen vom selben Bedarf ausgehen.',
        },
        {
          term: 'Region & Monat',
          description:
            'Fünf europäische Reiseregionen (Skandinavien, Norddeutschland, Mitteleuropa, Alpenraum, Südeuropa) mit 12-Monats-Flachdachkurven (0° Dachneigung).',
        },
        {
          term: `Spezifischer Ertrag (kWh/kWp/Tag)`,
          description: `Standard Mitteleuropa Juni: ${DEFAULT_YIELD_KWH_PER_KWP_DAY.toFixed(2).replace('.', ',')} kWh/kWp/Tag auf dem Flachdach (Dezember: ${winter.effectiveYieldKwhPerKwpDay.toFixed(2).replace('.', ',')} kWh/kWp/Tag). Optional manuell überschreibbar.`,
        },
        {
          term: 'Panel (Wp)',
          description: 'Leistung eines Moduls. Bestimmt die Panelanzahl, nicht die benötigte Gesamtleistung.',
        },
        {
          term: 'Winterfall (Dezember)',
          description: `Wählt Monat 12 der gewählten Region — in Mitteleuropa ${winter.effectiveYieldKwhPerKwpDay.toFixed(2).replace('.', ',')} kWh/kWp/Tag (${Math.round(winter.seasonFactor * 100)} % des Juni-Referenzwerts).`,
        },
        {
          term: 'Abschlag (%)',
          description:
            'Verschattung, Ausrichtung, Verschmutzung. 20 bis 30 % sind für einen flachen Dachaufbau mit Luken und Boxen realistisch.',
        },
      ],
    },
    {
      id: 'formel',
      heading: 'Die Formel',
      formula: {
        expression: 'P_erf = (Bedarf_Wh / (Ertrag_Wh_je_kWp · η_MPPT)) · 1000 Wp · 1,15',
        caption: `Der Faktor ${VDE_CHARGE_DERATING_FACTOR} ist der Ladezeit-Aufschlag des Modells (CC/CV, Wärme, Alterung); η_MPPT = 0,95 berücksichtigt den MPPT-Reglerwirkungsgrad.`,
      },
      body: [
        'Der Rechner rundet anschließend auf ganze Panels auf — eine halbe Platte gibt es nicht. Der erwartete MPPT-Ladestrom auf der Batterieseite ergibt sich aus der installierten Modulleistung mal 95 % Reglerwirkungsgrad geteilt durch die nominale Batteriespannung (12,8 V bei 12-V-Systemen, 400 Wp ≈ 30 A); die Reglerauslegung orientiert sich an diesem batterieseitigen Ausgangsstrom.',
      ],
    },
    {
      id: 'beispiel',
      heading: 'Beispiel: 1 000 Wh Tagesbedarf',
      table: {
        caption: `Modellrechnung für 1 000 Wh Tagesbedarf am 12-V-Bordnetz, 100-Wp-Panels, Mitteleuropa Flachdach (Juni ${summer.effectiveYieldKwhPerKwpDay.toFixed(2).replace('.', ',')} / Dezember ${winter.effectiveYieldKwhPerKwpDay.toFixed(2).replace('.', ',')} kWh/kWp/Tag)`,
        head: ['Jahreszeit', 'Nötige Leistung', 'Empfehlung', 'MPPT-Ladestrom (12,8 V)'],
        rows: [
          [
            'Sommer (Juni)',
            `${summer.requiredPeakWatts.toFixed(0)} Wp`,
            `${summer.recommendedPeakWatts} Wp (${summer.panelCount} Panels)`,
            `${summer.expectedChargeCurrentA.toFixed(0)} A`,
          ],
          [
            'Winter (Dezember)',
            `${winter.requiredPeakWatts.toFixed(0)} Wp`,
            `${winter.recommendedPeakWatts} Wp (${winter.panelCount} Panels)`,
            `${winter.expectedChargeCurrentA.toFixed(0)} A`,
          ],
        ],
        note: `Der Winterfall fordert das ${(winter.requiredPeakWatts / summer.requiredPeakWatts).toFixed(1).replace('.', ',')}-Fache der Sommerleistung — auf den meisten Camper-Dächern ist das nicht unterzubringen.`,
      },
      body: [
        'Das ist keine Schwäche des Rechners, sondern die Physik: Im Winter steht die Sonne tief, die Einstrahlung ist gering, und ein flach montiertes Modul verliert zusätzlich. Wer im Winter autark stehen will, kombiniert Solar mit Laden während der Fahrt oder mit Landstrom — und senkt den Verbrauch.',
      ],
    },
    {
      id: 'grenzen-des-ergebnis',
      heading: 'Was das Ergebnis nicht sagt',
      list: {
        items: [
          'Es ist keine lokale Wetter- oder Ertragsprognose: Fünf europäische Reiseregionen mit 12-Monats-Flachdachkurven sind modelliert, lokale Neigung, Azimut und Einzelverschattung jedoch nicht.',
          'Es sagt nichts über die Batterie — die Auslegung der Kapazität ist eine eigene Rechnung.',
          'Es prüft nicht, ob die Module mechanisch aufs Dach passen; dafür gibt es den Dach-Planer.',
          'Es berücksichtigt keine Verschattung einzelner Panels innerhalb eines Strings; der Abschlag ist eine Pauschale.',
        ],
      },
      links: [
        { href: '/tools/dach/', label: 'Dach-Planer: Panels auf der Fläche platzieren' },
        {
          href: '/camper-elektrik/solar/',
          label: 'Solar im Camper auslegen',
          description: 'Ertrag, Verschattung und Laderegler.',
        },
        { href: '/camper-elektrik/mppt/', label: 'MPPT-Laderegler auslegen' },
        { href: '/rechner/batteriekapazitaet/', label: 'Batteriekapazität berechnen' },
      ],
    },
    {
      id: 'fehler',
      heading: 'Typische Fehler',
      list: {
        items: [
          'Den Sommerertrag für die Winterplanung verwenden.',
          'Den spezifischen Ertrag unverändert lassen, obwohl das Panel flach und teilverschattet liegt.',
          'Modulleistung mit Ladeleistung gleichsetzen: 100 Wp sind nicht 100 W am Batteriepol.',
          'Die Batterie kleiner wählen, weil „Solar ja nachlädt" — ohne Winterrechnung.',
          'Panels ohne Rücksicht auf die Verschattung in Reihe schalten.',
        ],
      },
      callout: {
        tone: 'info',
        text: 'Berechnete Leistung und Panelanzahl lassen sich im [12V-Planer](/planer/) als Solarquelle eintragen — dort fließen sie in die Energiebilanz ein.',
      },
    },
  ],
  faq: [
    {
      question: 'Wie viel Watt Solar brauche ich für den Camper?',
      answer: `Das ergibt sich aus dem Tagesbedarf: Bei 1 000 Wh auf einem Flachdach in Mitteleuropa fordert die Rechnung im Juni (${summer.effectiveYieldKwhPerKwpDay.toFixed(2).replace('.', ',')} kWh/kWp/Tag) ${summer.recommendedPeakWatts} Wp (${summer.panelCount} × 100-Wp-Panels), im Dezember (${winter.effectiveYieldKwhPerKwpDay.toFixed(2).replace('.', ',')} kWh/kWp/Tag) ${winter.recommendedPeakWatts} Wp. Der Winterwert übersteigt die Dachfläche der meisten Fahrzeuge — dort helfen Landstrom oder Laden während der Fahrt.`,
    },
    {
      question: 'Was ist ein realistischer spezifischer Ertrag?',
      answer:
        'Das Modell nutzt statische 12-Monats-Flachdachkurven für fünf europäische Reiseregionen: In Mitteleuropa (48°N) sind das 4,20 kWh/kWp/Tag im Juni, 2,60 kWh/kWp/Tag im September und 0,63 kWh/kWp/Tag (15 %) im Dezember. Verschattung durch Luken oder Dachboxen wird zusätzlich über den Abschlag berücksichtigt.',
    },
    {
      question: 'Warum rechnet der Rechner mit einem Ladezeit-Aufschlag von 15 %?',
      answer:
        'Weil eine Batterie nie die volle Energie aufnimmt, die ihr angeboten wird: Die letzte Ladephase (Konstantspannung) fließt mit abnehmendem Strom, Wärme und Alterung kosten zusätzlich. Der Faktor 1,15 stammt aus dem Modell und wird auch für die Ladezeit-Schätzung im Planer verwendet.',
    },
  ],
  related: [
    { href: '/camper-elektrik/solar/', label: 'Solar im Camper auslegen' },
    { href: '/camper-elektrik/mppt/', label: 'MPPT-Laderegler auslegen' },
    { href: '/rechner/batteriekapazitaet/', label: 'Batteriekapazität berechnen' },
    { href: '/tools/dach/', label: 'Dach-Planer' },
    { href: '/rechner/', label: 'Alle Rechner im Überblick' },
    { href: '/planer/', label: '12V-Planer öffnen' },
  ],
  sources: [
    {
      label: 'Modellwerte',
      detail: `Fünf europäische Reiseregionen mit 12-Monats-Flachdachkurven (Mitteleuropa Juni ${summer.effectiveYieldKwhPerKwpDay.toFixed(2).replace('.', ',')} kWh/kWp/Tag, Dezember ${winter.effectiveYieldKwhPerKwpDay.toFixed(2).replace('.', ',')} kWh/kWp/Tag = ${Math.round(winter.seasonFactor * 100)} %), Batterie-Nennspannung 12,8 V je 12-V-Stufe, MPPT-Wirkungsgrad 95 %, Ladezeit-Aufschlag 1,15 — Modellwerte im 12V-Planer.`,
    },
    {
      label: 'Ertragsstandard',
      detail:
        'Die regionalen Monatskurven sind statische Flachdach-Richtwerte (0° Dachneigung) im 12V-Planer, kein Messwert für einen konkreten Standort.',
    },
  ],
  assumptions: [
    'Der Ertragswert gilt für eine gut belüftete Flachdach-Montage (0°) ohne Verschattung.',
    'Die Auslegung rechnet den Tagesbedarf gegen den Tagesertrag; mehrtägige Schlechtwetterphasen sind nicht modelliert.',
  ],
  limits: [
    'Keine lokale Wetter- oder Standortprognose (Neigung, Azimut, individueller Schattenwurf).',
    'Keine elektrische String-Auslegung — Sicherungen, Kabel und Laderegler stehen auf der MPPT-Seite.',
    'Keine mechanische Prüfung der Dachfläche.',
  ],
};
