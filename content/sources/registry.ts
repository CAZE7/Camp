/**
 * content/sources/registry.ts — zentrale Quellenliste.
 *
 * Jede Zahl einer Seite verweist über `Provenance.refs` auf einen Eintrag hier.
 * Eine Quelle ohne Datum ist keine Quelle; die Prüfung lehnt sie ab.
 *
 * !!! ACHTUNG — PLATZHALTER !!!
 * Die Einträge unten sind Muster für die Fixtures und Tests. Vor dem ersten
 * echten Fahrzeugprofil werden sie durch geprüfte Belege ersetzt: Titel,
 * Stand-Datum und Seitenzahl müssen am Original nachgelesen sein. Ein
 * Platzhalter, der wie eine Quelle aussieht, ist schlimmer als keine Quelle.
 */

import type { Source, SourceId } from '../schema/types';

const id = (value: string): SourceId => value as SourceId;

export const SOURCES: readonly Source[] = [
  {
    id: id('vwn-aufbaurichtlinie-t6'),
    title: 'Aufbaurichtlinie Transporter T6 — Elektrik',
    publisher: 'Volkswagen Nutzfahrzeuge',
    date: '2019-03-01',
    kind: 'hersteller',
  },
  {
    id: id('stellantis-aufbaurichtlinie-ducato'),
    title: 'Aufbaurichtlinie Ducato — elektrische Anlage',
    publisher: 'Stellantis',
    date: '2021-06-01',
    kind: 'hersteller',
  },
  {
    id: id('vde-0100-721'),
    title: 'DIN VDE 0100-721: Errichten von Niederspannungsanlagen — Caravans',
    publisher: 'VDE Verlag',
    date: '2019-10-01',
    kind: 'norm',
  },
  {
    id: id('victron-orion-datenblatt'),
    title: 'Orion-Tr Smart DC-DC Ladegerät — Datenblatt',
    publisher: 'Victron Energy',
    date: '2023-05-01',
    kind: 'hersteller',
  },
  {
    id: id('messung-ladestrom-2026-11'),
    title: 'Eigene Messung Ladestrom an T6, 30 A Booster',
    publisher: '12V-Planer',
    date: '2026-11-18',
    kind: 'messung',
  },
  {
    id: id('fachliteratur-batterietechnik'),
    title: 'Batterietechnik für Wohnmobile — Ladeverfahren und Lebensdauer',
    publisher: 'Fachverlag (Platzhalter)',
    date: '2022-01-01',
    kind: 'fachliteratur',
  },
];

export const SOURCE_MAP: ReadonlyMap<string, Source> = new Map(
  SOURCES.map((source) => [source.id as string, source])
);

export function hasSource(sourceId: string): boolean {
  return SOURCE_MAP.has(sourceId);
}
