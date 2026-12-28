/**
 * lib/pinterest/dachCatalog.ts — Typed catalog of the 6 German (`de-DE`)
 * Pinterest DACH boards and their canonical route-to-board mapping, aligned
 * with `docs/marketing/pinterest-dach-playbook.md`.
 *
 * Pure domain metadata (no React, Zustand, or DOM imports).
 */

import type { BoardPrivacy } from './types';

export type DachBoardSlug =
  | 'schaltplan-vorlagen'
  | 'kabel-sicherungen-rechner'
  | 'batterie-solar-autarkie'
  | 'beispiel-schaltplaene'
  | 'dach-heizung-rechner'
  | 'camper-selbstausbau-guides';

export interface DachBoardDefinition {
  readonly slug: DachBoardSlug;
  readonly name: string;
  readonly description: string;
  readonly privacy: BoardPrivacy;
  readonly routes: readonly string[];
  readonly keywords: readonly string[];
}

export const DACH_BOARDS: readonly DachBoardDefinition[] = [
  {
    slug: 'schaltplan-vorlagen',
    name: '12V Schaltplan Vorlagen für Camper & Kastenwagen',
    description:
      'Kostenlose 12V-, 24V- und 48V-Schaltplan-Vorlagen für Kastenwagen, Sprinter, Ducato und Bulli. Direkt im Browser öffnen, anpassen und Querschnitte prüfen — ohne Anmeldung auf 12v-planer.de.',
    privacy: 'PUBLIC',
    routes: [
      '/planer/',
      '/camper-elektrik/schaltplan/',
      '/camper-elektrik/schaltplan-programme/',
      '/camper-elektrik/netzvorrangschaltung/',
      '/camper-elektrik/ebl-integration/',
      '/camper-elektrik/mercedes-sprinter/',
      '/camper-elektrik/ford-transit-crafter/',
      '/camper-elektrik/fiat-ducato/',
      '/camper-elektrik/vw-t6/',
    ],
    keywords: [
      '12V Schaltplan',
      'Camper Elektrik',
      'Schaltplan Vorlage',
      'Kastenwagen Ausbau',
      'Wohnmobil Elektrik',
    ],
  },
  {
    slug: 'kabel-sicherungen-rechner',
    name: '12V Kabelquerschnitt, Spannungsfall & Sicherungen',
    description:
      '12V-Kabelquerschnitt nach Ampere berechnen, Spannungsabfall unter 3 % halten und Sicherungen richtig dimensionieren. Online-Rechner, Tabellen und typische Elektrik-Fehler für den Camper-Ausbau.',
    privacy: 'PUBLIC',
    routes: [
      '/elektrik-planung/',
      '/rechner/',
      '/rechner/spannungsabfall-12v/',
      '/camper-elektrik/kabelquerschnitt/',
      '/camper-elektrik/spannungsabfall/',
      '/camper-elektrik/sicherungen/',
      '/camper-elektrik/fehler/',
    ],
    keywords: [
      '12V Kabelquerschnitt',
      'Spannungsfall berechnen',
      'Camper Sicherungen',
      'Camper Elektrik',
      'DIN VDE 0298-4',
    ],
  },
  {
    slug: 'batterie-solar-autarkie',
    name: 'Camper Batterie (LiFePO4/AGM), Solar & Laden',
    description:
      'LiFePO4- oder AGM-Batteriekapazität berechnen, Solaranlage und MPPT-Laderegler auslegen, Ladebooster vergleichen und 230-V-Wechselrichter sicher im Wohnmobil planen.',
    privacy: 'PUBLIC',
    routes: [
      '/rechner/batteriekapazitaet/',
      '/rechner/solaranlage/',
      '/rechner/wechselrichter/',
      '/rechner/ladebooster/',
      '/camper-elektrik/',
      '/camper-elektrik/batterie/',
      '/camper-elektrik/lifepo4/',
      '/camper-elektrik/lifepo4-umruesten/',
      '/camper-elektrik/agm/',
      '/camper-elektrik/solar/',
      '/camper-elektrik/mppt/',
      '/camper-elektrik/solartasche-und-verschaltung/',
      '/camper-elektrik/laden/',
      '/camper-elektrik/ladebooster/',
      '/camper-elektrik/standby-charger/',
      '/camper-elektrik/wechselrichter/',
      '/camper-elektrik/230v/',
      '/camper-elektrik/stromverbrauch/',
      '/camper-elektrik/kuehlschrank-12v/',
      '/camper-elektrik/powerstation-oder-festverbau/',
    ],
    keywords: [
      'Camper Batterie',
      'LiFePO4 Wohnmobil',
      'Camper Solaranlage',
      'MPPT Laderegler',
      'Ladebooster Camper',
    ],
  },
  {
    slug: 'beispiel-schaltplaene',
    name: 'Fertige Camper-Schaltpläne & Beispiel-Setups',
    description:
      'Praxisnahe Beispiel-Schaltpläne für den Camper-Selbstausbau: vom einfachen Wochenend-Bulli über den autarken Kastenwagen bis zum großen Winter-Autark-Setup mit Landstrom und Dokumentation.',
    privacy: 'PUBLIC',
    routes: [
      '/beispiele/',
      '/beispiele/wochenend-camper/',
      '/beispiele/autarker-kastenwagen/',
      '/beispiele/grosses-autark-setup/',
      '/beispiele/autark-24v/',
      '/beispiele/expedition-48v/',
      '/beispiele/netzvorrangschaltung-230v/',
      '/beispiele/ebl-nachruestung/',
      '/beispiele/powerstation-hybrid/',
      '/camper-ausbau/',
    ],
    keywords: [
      'Camper Schaltplan Beispiel',
      'Kastenwagen Elektrik',
      'Autark Camper',
      'Wohnmobil Schaltplan',
      'Camper Selbstausbau',
    ],
  },
  {
    slug: 'dach-heizung-rechner',
    name: 'Camper Dachplanung & Standheizung berechnen',
    description:
      'Solarpanels und Dachluken maßstabsgetreu auf dem Kastenwagen-Dach anordnen und die nötige Heizleistung (2 kW vs. 4 kW Diesel-Standheizung) nach Fahrzeuggröße und Dämmung berechnen.',
    privacy: 'PUBLIC',
    routes: [
      '/tools/dach/',
      '/tools/heizung/',
      '/heizung-daemmung/',
      '/heizung-daemmung/diesel-standheizung/',
    ],
    keywords: [
      'Camper Dachplanung',
      'Solarpanel Wohnmobil Dach',
      'Diesel Standheizung Camper',
      'Heizleistung berechnen',
      'Kastenwagen Ausbau',
    ],
  },
  {
    slug: 'camper-selbstausbau-guides',
    name: 'Camper Selbstausbau: Fahrplan, Holzbau & Zulassung',
    description:
      'Strukturierter Camper-Selbstausbau in der richtigen Reihenfolge: Ausbau-Fahrplan der Gewerke, Technik und Normen, Möbelbau aus Holz und Voraussetzungen für die Wohnmobilzulassung im DACH-Raum.',
    privacy: 'PUBLIC',
    routes: [
      '/',
      '/guides/',
      '/guides/ausbau-fahrplan/',
      '/guides/camper-ausbauguide/',
      '/guides/holzausbau/',
      '/wohnmobilzulassung/',
      '/ueber-12v-planer/',
    ],
    keywords: [
      'Camper Selbstausbau',
      'Ausbau Fahrplan',
      'Wohnmobilzulassung',
      'Camper Holzbau',
      'Kastenwagen Ausbau',
    ],
  },
];

export const DACH_BOARD_SLUGS: ReadonlySet<string> = new Set(DACH_BOARDS.map((board) => board.slug));

const DACH_BOARD_BY_SLUG: ReadonlyMap<string, DachBoardDefinition> = new Map(
  DACH_BOARDS.map((board) => [board.slug, board])
);

const DACH_BOARD_BY_ROUTE: ReadonlyMap<string, DachBoardDefinition> = new Map(
  DACH_BOARDS.flatMap((board) => board.routes.map((route) => [route, board] as const))
);

export function getDachBoardBySlug(slug: string): DachBoardDefinition | undefined {
  return DACH_BOARD_BY_SLUG.get(slug);
}

export function resolveDachBoardForRoute(routePath: string): DachBoardDefinition | undefined {
  return DACH_BOARD_BY_ROUTE.get(routePath);
}
