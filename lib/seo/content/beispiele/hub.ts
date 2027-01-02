/**
 * lib/seo/content/beispiele/hub.ts — Übersicht `/beispiele/`.
 *
 * Anzahl, Namen und Pfade der Übersicht kommen aus `PLANNER_TEMPLATES`
 * (`lib/planner/templateCatalog.ts`). Die Deep-Links sind dieselben `href`-
 * Werte; ein Test hält das fest.
 */

import { SYSTEM_VOLTAGES } from '../../../cableSizing';
import { PLANNER_TEMPLATES } from '../../../planner/templateCatalog';
import { formatCompactVoltageList, formatHyphenatedVoltageList } from '../../../voltageFormat';
import type { SeoPageContent } from '../../types';

const TEMPLATE_COUNT = PLANNER_TEMPLATES.length;
const COMPACT_DC_VOLTAGES = formatCompactVoltageList(SYSTEM_VOLTAGES);
const DC_HYPHEN_VOLTAGES = formatHyphenatedVoltageList(SYSTEM_VOLTAGES);

export const BEISPIELE_HUB: SeoPageContent = {
  path: '/beispiele/',
  slug: 'beispiele',
  topicId: 'beispiele',
  kind: 'cluster',
  title: `Camper-Schaltplan Beispiele: ${TEMPLATE_COUNT} Vorlagen | 12V-Planer`,
  absoluteTitle: true,
  description: `${TEMPLATE_COUNT} fertige Camper-Schaltplan-Vorlagen (${COMPACT_DC_VOLTAGES}, 230 V NVS & EBL) – mit Sicherungen, Querschnitten und direktem Planer-Link.`,
  h1: `Camper-Schaltplan: ${TEMPLATE_COUNT} Beispiele zum Öffnen und Anpassen`,
  lead: `Hier findest du ${TEMPLATE_COUNT} vollständig verkabelte Camper-Schaltpläne aus dem 12V-Planer — vom Wochenend-Camper mit 100 Ah AGM über ${DC_HYPHEN_VOLTAGES}Autark-Setups bis zu 230 V mit Netzvorrangschaltung und EBL-Nachrüstung. Jedes Beispiel nennt Bauteile, Kabelquerschnitte, Leitungslängen und Sicherungen. Mit einem Klick öffnest du es im Planer und passt es an dein Fahrzeug an.`,
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.6,
  contentRevision: '2027-01',
  collection: PLANNER_TEMPLATES.map((template) => ({
    name: template.label,
    path: template.detailPath ?? template.href,
  })),
  sections: [
    {
      id: 'karten',
      heading: `Alle ${TEMPLATE_COUNT} Vorlagen`,
      table: {
        caption: 'Vorlagen im Direktvergleich',
        head: [
          'Vorlage',
          'Spannung',
          'Batterie',
          'Solar',
          '230 V / WR',
          'Tagesbedarf',
          'Bauteile / Leitungen',
          'Planer',
        ],
        rows: [],
      },
      subsections: [
        {
          heading: 'Wochenend-Camper',
          body: [
            'Minicamper und Bulli ohne 230 V: 100 Ah AGM, Sicherungskasten, LED-Licht, USB und Kühlbox. [Zur Detailseite](/beispiele/wochenend-camper/). [Im Planer öffnen](/planer/?template=wochenende). Fahrzeugdetails: [VW T6 & T6.1 Elektrik planen](/camper-elektrik/vw-t6/).',
          ],
        },
        {
          heading: 'Autarker Kastenwagen',
          body: [
            'Sprinter, Ducato, Transit und Crafter: 100 Ah LiFePO4, 200 W Solar mit MPPT, 30-A-Ladebooster, 500-W-Wechselrichter. [Zur Detailseite](/beispiele/autarker-kastenwagen/). [Im Planer öffnen](/planer/?template=kastenwagen). Fahrzeugdetails: [Fiat Ducato Elektrik planen](/camper-elektrik/fiat-ducato/), [Mercedes Sprinter Elektrik planen](/camper-elektrik/mercedes-sprinter/) und [Ford Transit, VW Crafter & MAN TGE](/camper-elektrik/ford-transit-crafter/).',
          ],
        },
        {
          heading: 'Großes Autark-Setup',
          body: [
            'Lange Standzeiten und Winter: 200 Ah LiFePO4, 400 W Solar, 20-A-Booster, Landstrom, Standheizung, 600-W-Wechselrichter. [Zur Detailseite](/beispiele/grosses-autark-setup/). [Im Planer öffnen](/planer/?template=autark).',
          ],
        },
        {
          heading: 'Autark 24 V',
          body: [
            '24-V-Bordnetz für große Camper: 200 Ah LiFePO4 (25,6 V), 400 W Solar, 20-A-Ladebooster, Landstrom und 1200-W-Wechselrichter. [Zur Detailseite](/beispiele/autark-24v/). [Im Planer öffnen](/planer/?template=autark-24v).',
          ],
        },
        {
          heading: 'Expedition 48 V',
          body: [
            '48-V-Bordnetz für hohe Leistungen bei geringeren Kabelquerschnitten: 100 Ah LiFePO4 (51,2 V), 800 W Solar, 15-A-Ladebooster, Landstrom und 2000-W-Wechselrichter. [Zur Detailseite](/beispiele/expedition-48v/). [Im Planer öffnen](/planer/?template=autark-48v).',
          ],
        },
        {
          heading: '230 V mit Netzvorrangschaltung (NVS)',
          body: [
            'Landstrom (TN-S, 30-mA-FI), vorgelagertes 20-A-Ladegerät vor der Umschaltung, verriegelte 16-A-Netzvorrangschaltung, 200 Ah LiFePO4 und 600-W-Wechselrichter. [Zur Detailseite](/beispiele/netzvorrangschaltung-230v/). [Zum NVS-Ratgeber](/camper-elektrik/netzvorrangschaltung/). [Im Planer öffnen](/planer/?template=nvs-230v).',
          ],
        },
        {
          heading: 'EBL-Nachrüstung (Serien-Wohnmobil)',
          body: [
            'Nachrüstung am bestehenden Elektroblock (Schaudt EBL, CBE DS300, Nordelettronica): 200 Ah LiFePO4 mit zentralem Smart Shunt, 30-A-Ladebooster, 200 W Solar mit MPPT, 230-V-Landstrom-Ladegerät und vorhandene EBL-Verteilung an der Sammelschiene. [Zur Detailseite](/beispiele/ebl-nachruestung/). [Zum EBL-Leitfaden](/camper-elektrik/ebl-integration/). [Im Planer öffnen](/planer/?template=ebl-retrofit).',
          ],
        },
        {
          heading: 'Powerstation Hybrid',
          body: [
            'Tragbare 2048-Wh-LiFePO4-Powerstation (EcoFlow DELTA 2 Max, 2.400 W AC-Wechselrichter) mit 200 W Solar, 800-W-Alternator-Charger ab Starterbatterie, CEE-Landstrom, 12-V-Sicherungskasten und 230-V-Abgang. [Zur Detailseite](/beispiele/powerstation-hybrid/). [Zum Ratgeber Powerstation vs. Festverbau](/camper-elektrik/powerstation-oder-festverbau/). [Im Planer öffnen](/planer/?template=powerstation-hybrid).',
          ],
        },
      ],
    },
    {
      id: 'nutzen',
      heading: 'So nutzt du die Beispiele',
      list: {
        ordered: true,
        items: [
          'Beispiel öffnen. Ein eigener Plan wird dabei nicht still überschrieben, der Planer fragt vorher nach.',
          'Batterie, Verbraucher und Leitungslängen an dein Fahrzeug anpassen.',
          'Der Planer rechnet Kabelquerschnitt, Sicherung und Spannungsabfall neu. Er meldet mehr als 3 % Spannungsabfall als Verstoß und mehr als 4 % als kritisch.',
          'Stückliste und Druckbericht öffnen oder den Plan als Link teilen.',
        ],
      },
      links: [
        { href: '/camper-elektrik/schaltplan/', label: 'Camper-Schaltplan aufbauen und prüfen' },
        { href: '/camper-elektrik/kabelquerschnitt/', label: 'Kabelquerschnitt-Tabelle 12 V' },
        { href: '/camper-elektrik/sicherungen/', label: 'Sicherungen dimensionieren' },
      ],
    },
  ],
  related: [
    { href: '/camper-elektrik/', label: 'Camper-Elektrik planen' },
    { href: '/camper-elektrik/fiat-ducato/', label: 'Fiat Ducato Elektrik planen' },
    { href: '/camper-elektrik/vw-t6/', label: 'VW T6 & T6.1 Elektrik planen' },
    { href: '/camper-elektrik/mercedes-sprinter/', label: 'Mercedes Sprinter Elektrik planen' },
    { href: '/camper-elektrik/ford-transit-crafter/', label: 'Ford Transit, VW Crafter & MAN TGE Elektrik' },
    { href: '/camper-elektrik/schaltplan/', label: 'Schaltplan für den Camper aufbauen' },
    { href: '/camper-elektrik/schaltplan-programme/', label: 'Schaltplan-Programme im Vergleich' },
    { href: '/planer/', label: '12V-Planer öffnen' },
  ],
  assumptions: [
    'Nutzungsdauer und Panel-Arbeitspunkt in den Vorlagen sind Annahmen für einen sinnvollen Erststart, keine Produktdaten.',
    'Die Tagesenergie auf den Detailseiten ist Watt mal Stunden aus diesen Startwerten. Leerlauf des Wechselrichters und Ladeverluste rechnet der Planer selbst.',
  ],
  limits: [
    'Die Beispiele sind Startpunkte. Sie ersetzen nicht die Anpassung an Leitungslängen, Verbraucher und die Abnahme einer 230-V-Anlage durch eine Elektrofachkraft.',
  ],
};
