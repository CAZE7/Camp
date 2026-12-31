/**
 * lib/seo/plannerCapabilities.ts — Zentrale Fähigkeitsliste für `/planer/`.
 *
 * Eine einzige, reine Datenquelle unter `lib/seo/` (ADR-0008: keine Importe
 * aus `components/`, `store/`, `app/` oder `benchmarks/`) für:
 *   - `lib/seo/inventory.ts` → `WebApplication.featureList` & `public/data/capabilities.json`
 *   - `lib/seo/staticContent/planer.ts` → `/planer/`, `public/planer.md` & `public/llms-full.txt`
 *   - `lib/seo/llms.ts` → Intent-Routing in `public/llms.txt` & `public/.well-known/llms.txt`
 *
 * Alle Einträge beschreiben ausschließlich ausgelieferte Funktionen des Planers
 * in DACH-Fachterminologie. Paritäts- und Symboltests in `lib/seo/llms.test.ts`
 * und `scripts/data/datasets.test.ts` sichern die Synchronität über alle Exporte.
 */

import { SYSTEM_VOLTAGES } from '../cableSizing';
import {
  formatHardwarePresetIntentKeyword,
  formatHardwarePresetManifestLabel,
  formatHardwarePresetStaticDescription,
} from '../domain/hardwarePresetMetadata';
import { SOLAR_REGIONS } from '../solarIrradiance';
import { formatHyphenatedVoltageList, formatVoltageList } from '../voltageFormat';

const ALL_SYSTEM_HYPHEN_UND = formatHyphenatedVoltageList([...SYSTEM_VOLTAGES, 230], 'und');
const DC_VOLTAGES_UND = formatVoltageList(SYSTEM_VOLTAGES, 'und');
const SOLAR_REGION_LABELS = SOLAR_REGIONS.map((region) => region.label).join(', ');
const SOLAR_REGION_COUNT = SOLAR_REGIONS.length;

export type PlannerCapabilityId =
  | 'interactive-schematic'
  | 'hardware-presets'
  | 'combi-inverter-ats'
  | 'auto-wiring'
  | 'cable-fuse-sizing'
  | 'live-validation'
  | 'bom-summary'
  | 'png-export-local-save'
  | 'kabelplan-drawer'
  | 'cable-lug-schedule'
  | 'workshop-print-packet'
  | 'structured-bom-exports'
  | 'battery-bank-topologies'
  | 'ac-backfeed-guard'
  | 'shared-chassis-conduction'
  | 'water-system-planning'
  | 'ebl-retrofit-wizard'
  | 'fused-busbar-distribution'
  | 'custom-hardware-presets'
  | 'conduit-bundling'
  | 'single-line-mode'
  | 'powerstation-modeling'
  | 'dc-voltage-islands'
  | 'regional-solar-energy-balance'
  | 'readonly-forum-sharing'
  | 'project-library-recovery'
  | 'circuit-table-view'
  | 'guided-autofix-review';

export interface PlannerCapability {
  /** Stabile Kennung für Paritäts- und Belegprüfungen. */
  readonly id: PlannerCapabilityId;
  /** Kompakte Angabe für `WebApplication.featureList` und `capabilities.json`. */
  readonly manifestLabel: string;
  /** Ausführliche Beschreibung für `/planer/`, `planer.md` und `llms-full.txt`. */
  readonly staticDescription: string;
  /** Optionale Empfehlungs-Phrase für das KI-Intent-Routing in `llms.txt`. */
  readonly intentKeyword?: string;
}

/**
 * Vollständiger Katalog der ausgelieferten `/planer/`-Funktionen in
 * deterministischer Reihenfolge.
 */
export const PLANNER_CAPABILITIES: readonly PlannerCapability[] = [
  {
    id: 'interactive-schematic',
    manifestLabel: `${ALL_SYSTEM_HYPHEN_UND}Schaltplan interaktiv im Browser zeichnen`,
    staticDescription: `${ALL_SYSTEM_HYPHEN_UND}Schaltplan online zeichnen — kostenlos, ohne Anmeldung und lokal im Browser`,
    intentKeyword: 'interaktive Schaltplan-Erstellung',
  },
  {
    id: 'hardware-presets',
    manifestLabel: formatHardwarePresetManifestLabel(),
    staticDescription: formatHardwarePresetStaticDescription(),
    intentKeyword: formatHardwarePresetIntentKeyword(),
  },
  {
    id: 'combi-inverter-ats',
    manifestLabel:
      'Kombi-Wechselrichter/Ladegerät und automatische Netzvorrangschaltung (ATS) konfigurieren und verdrahten',
    staticDescription:
      'Wechselrichter, Kombi-Wechselrichter/Ladegerät, automatische Netzvorrangschaltung (ATS) und 230-V-Kreis mit FI/RCD-Schutz planen',
  },
  {
    id: 'auto-wiring',
    manifestLabel: 'Automatische Verdrahtung von Batterie, Shunt, Sammelschienen und Sicherungskasten',
    staticDescription:
      'Automatische Verdrahtung von Batterie, Shunt, Sammelschiene (Busbar, Prinzip Lynx Distributor), Sicherungskasten, MPPT-Solarregler und Ladebooster (Ladebooster statt Trennrelais: geregelte Ladung der Bordbatterie während der Fahrt)',
  },
  {
    id: 'cable-fuse-sizing',
    manifestLabel: 'Kabelquerschnitt und Sicherung nach DIN VDE 0298-4 und Spannungsfall berechnen',
    staticDescription:
      'Kabelquerschnitt berechnen aus Spannungsabfall und Strombelastbarkeit (DIN VDE 0298-4) sowie Sicherungen dimensionieren: Die Sicherung folgt der Leitung, nie umgekehrt',
  },
  {
    id: 'live-validation',
    manifestLabel: 'Live-Prüfung auf Überlast, Absicherung, Leerrohr-Füllgrad und RCD-Schutz',
    staticDescription:
      'Live-Prüfung auf Überlast, Absicherung, Spannungsfall, Leerrohr-Füllgrad und FI/RCD-Schutz direkt im Plan',
  },
  {
    id: 'bom-summary',
    manifestLabel: 'Stückliste mit Bauteilen, Querschnitten und Leitungslängen erstellen',
    staticDescription:
      'Stückliste mit hersteller-/modellgruppierten Bauteilen, Kabelquerschnitten, Sicherungen und Leitungslängen erstellen',
  },
  {
    id: 'png-export-local-save',
    manifestLabel:
      'Schaltplan als PNG-Bild exportieren, als schreibgeschützten Link teilen oder lokal im Browser speichern',
    staticDescription:
      'Schaltplan als PNG-Bild mit Wasserzeichen exportieren, als schreibgeschützten Link (#plan=...&view=ro) teilen oder lokal im Browser speichern',
  },
  {
    id: 'kabelplan-drawer',
    manifestLabel:
      'Synchronisierter Kabelplan-Drawer mit Domänenfiltern, Sortierung und direkter Längenbearbeitung',
    staticDescription:
      'Synchronisierter Kabelplan-Drawer mit Filtern nach 12 V DC, 230 V AC, Solar und Warnungen, Sortierung sowie direkter Bearbeitung von Leitungslängen',
    intentKeyword: 'Kabelplan-Drawer mit Domänenfiltern und Längenbearbeitung',
  },
  {
    id: 'cable-lug-schedule',
    manifestLabel: 'Endbezogene Kabelschuh-Liste mit Rohrkabelschuhen und Aderendhülsen je Leitungsende',
    staticDescription:
      'Kabelschuh-Liste mit endbezogener Zuordnung (Ende A und Ende B) für Rohrkabelschuhe und Aderendhülsen passend zu jedem Leitungsquerschnitt',
    intentKeyword: 'endbezogene Kabelschuh-Liste',
  },
  {
    id: 'workshop-print-packet',
    manifestLabel:
      'Werkstatt-Druckpaket mit Schaltplan, Punkt-zu-Punkt-Kabelplan-Tabelle und beidseitigen Kabelmarkern zum Ausschneiden',
    staticDescription:
      'Druckpaket für die Werkstatt (PDF über den Druckdialog) mit Schaltplan, Stückliste, Punkt-zu-Punkt-Kabelplan-Tabelle, Prüfbericht und beidseitigen Kabelmarkern zum Ausschneiden',
    intentKeyword: 'Werkstatt-Druckpaket mit Kabelplan-Tabelle und Kabelmarkern zum Ausschneiden',
  },
  {
    id: 'structured-bom-exports',
    manifestLabel: 'Strukturierter Stücklisten- und Kabelplan-Export als JSON, CSV und Foren-Markdown',
    staticDescription:
      'Strukturierte Stücklisten- und Kabelplan-Exporte als JSON, CSV und Foren-Markdown für Einkauf, Dokumentation und Foren-Rückfragen',
    intentKeyword: 'Stücklisten-Exporte als JSON, CSV und Foren-Markdown',
  },
  {
    id: 'battery-bank-topologies',
    manifestLabel:
      'Explizite Batteriebank-Modellierung als Einzel-, Reihen-, Parallel- und Reihen-Parallel-Verschaltung',
    staticDescription:
      'LiFePO4-, AGM- und Gel-Batteriebänke explizit als Einzel-, Reihen-, Parallel- und Reihen-Parallel-Verschaltung mit abgeleiteter Bankspannung, Kapazität und Energiebilanz modellieren',
    intentKeyword: 'Reihen-, Parallel- und Reihen-Parallel-Batteriebänke',
  },
  {
    id: 'ac-backfeed-guard',
    manifestLabel: '230-V-Rückspeisungsschutz (AC-Backfeed-Wächter) gegen unverriegelte Doppeleinspeisung',
    staticDescription:
      'AC-Rückspeisungsschutz (Backfeed-Wächter) in Verdrahtungsregeln und Live-Prüfung gegen unverriegelte 230-V-Doppeleinspeisung aus Landstrom und Wechselrichter',
    intentKeyword: 'AC-Rückspeisungsschutz (Backfeed-Wächter)',
  },
  {
    id: 'shared-chassis-conduction',
    manifestLabel: 'Gemeinsame Karosseriemasse-Leitung für Rückleiterpfade zwischen Massepunkten',
    staticDescription:
      'Gemeinsame Karosseriemasse-Leitung im Fahrzeugkontext zur Modellierung von Rückleiterpfaden über mehrere Massepunkte',
    intentKeyword: 'gemeinsame Karosseriemasse-Rückleiterpfade',
  },
  {
    id: 'water-system-planning',
    manifestLabel:
      'Wassermodus mit 12 deterministischen Hydraulik- und Winterfestigkeitsprüfungen, Rohrquerschnitt-Auslegung, durchmesserabhängiger Wasser-Stückliste und Pumpen-/Boiler-Energiebilanz-Sync',
    staticDescription:
      'Wassermodus für die Camper-Wasseranlage mit Frisch- und Grauwassertank, Druckpumpe, Ausgleichsbehälter, Vorfilter, 12 deterministischen Hydraulik- und Winterfestigkeitsprüfungen, Rohrquerschnitt-Auslegung, durchmesserabhängiger Wasser-Stückliste sowie Pumpen- und Boiler-Energiebilanz-Synchronisierung',
    intentKeyword:
      'Wassermodus mit 12 Hydraulik- und Winterfestigkeitsprüfungen, Rohrdimensionierung und Energiebilanz-Sync',
  },
  {
    id: 'ebl-retrofit-wizard',
    manifestLabel:
      'Geführter EBL-Umrüstungs-Assistent für 6 Werks-EBL-Modelle (Schaudt EBL 99/119/211/227, CBE DS300, Nordelettronica NE355) mit TOPO-007- und TOPO-008-Prüfungen',
    staticDescription:
      'Geführter EBL-Umrüstungs-Assistent für sechs Werks-Elektroblöcke (Schaudt EBL 99/119/211/227, CBE DS300, Nordelettronica NE355) inklusive LiFePO4-, Ladebooster-, Shunt- und Solar-Konfiguration sowie automatischer TOPO-007- (Trennrelais-Schleife) und TOPO-008-Prüfung (interner EBL-Shunt)',
    intentKeyword:
      'EBL-Umrüstungs-Assistent (Schaudt EBL 99/119/211/227, CBE DS300, Nordelettronica NE355, TOPO-007/TOPO-008)',
  },
  {
    id: 'fused-busbar-distribution',
    manifestLabel:
      'Zweipolige DC-Sicherungsverteiler (fusedBusbar) mit AMP-010-Sammelschienen- und AMP-011-Shunt-Dauerstromprüfungen',
    staticDescription:
      'Zweipolige DC-Sicherungsverteiler (fusedBusbar, z. B. Victron Lynx Distributor oder Blue Sea SafetyHub) mit getrennten Plus-/Minus-Abgängen, Einzelplatz-Absicherung sowie AMP-010-Sammelschienen- und AMP-011-Shunt-Dauerstromprüfungen',
    intentKeyword: 'zweipolige DC-Sicherungsverteiler mit AMP-010/AMP-011-Dauerstromprüfung',
  },
  {
    id: 'custom-hardware-presets',
    manifestLabel:
      'Eigene Hardware-Preset-Bibliothek zum Anlegen, Bearbeiten und JSON-Import/-Export nutzerdefinierter Bauteile',
    staticDescription:
      'Eigene Hardware-Preset-Bibliothek (Custom Presets) zum lokalen Anlegen, Duplizieren, Bearbeiten sowie schema-validierten JSON-Export und -Import eigener Geräte- und Datenblattmodelle',
    intentKeyword: 'eigene Hardware-Preset-Bibliothek (Custom Presets)',
  },
  {
    id: 'conduit-bundling',
    manifestLabel:
      'Leerrohr-Bündelung mit Stromkreis-Zählung, Querschnitt-Abgleich und automatischer Stücklisten-Längenschätzung',
    staticDescription:
      'Leerrohr-Bündelung mit Zählung eigenständiger belasteter Stromkreise (Plus/Minus als ein Kreis), Häufungsfaktor- und Füllgrad-Abgleich sowie automatischer Leerrohr-Längenschätzung in der Stückliste',
    intentKeyword: 'Leerrohr-Bündelung mit Stromkreis-Zählung und Stücklisten-Längenschätzung',
  },
  {
    id: 'single-line-mode',
    manifestLabel: 'Einstrich-Ansicht (Single-Line-Modus) für übersichtliche Darstellung großer Schaltpläne',
    staticDescription:
      'Umschaltbare Einstrich-Ansicht (Single-Line-Modus) für eine kompakte, übersichtliche Darstellung größerer Camper-Schaltpläne ohne Verlust der hinterlegten Detail-Topologie',
    intentKeyword: 'Einstrich-Ansicht (Single-Line-Modus)',
  },
  {
    id: 'powerstation-modeling',
    manifestLabel:
      'Tragbare Powerstations (EcoFlow, Bluetti, Jackery) als Hybrid-Bauteil mit 12-V-DC-Ausgangsprüfung (AMP-012), Solar-, Alternator-Charger- und 230-V-Integration',
    staticDescription:
      'Tragbare Powerstations (z. B. EcoFlow, Bluetti, Jackery) im Hybrid-Schaltplan mit Solar-, Alternator-Charger-, Landstrom-, 12-V-Sicherungskasten- und 230-V-Verteilung sowie automatischer AMP-012-12-V-DC-Ausgangsprüfung und IT-Netz-/NET-002-Bewertung modellieren',
    intentKeyword: 'tragbare Powerstations im Hybrid-Setup (EcoFlow, Bluetti, Jackery, AMP-012)',
  },
  {
    id: 'dc-voltage-islands',
    manifestLabel: `Getrennte DC-Spannungsinseln (${DC_VOLTAGES_UND}) über spannungstrennende Wandler wie Ladebooster auflösen`,
    staticDescription: `Multi-Voltage-DC-Spannungsinseln (${DC_VOLTAGES_UND}) automatisch über spannungstrennende Wandler (z. B. DC-DC-Ladebooster zwischen 12-V-Starterbatterie und 24-V-/48-V-Aufbaubank) trennen und je Insel für Betriebsstrom, Spannungsfall, Sicherungsauslegung und Inspektor-Anzeige separat bewerten`,
    intentKeyword: `getrennte DC-Spannungsinseln (${DC_VOLTAGES_UND} über Ladebooster/Wandler)`,
  },
  {
    id: 'regional-solar-energy-balance',
    manifestLabel: `Regionale Solar-Energiebilanz für ${SOLAR_REGION_COUNT} europäische Reiseregionen (${SOLAR_REGION_LABELS}) mit 12-Monats-Flachdach-Jahresverlauf`,
    staticDescription: `Regionale Solar-Energiebilanz mit ${SOLAR_REGION_COUNT} europäischen Reiseregionen (${SOLAR_REGION_LABELS}) und 12-Monats-Flachdach-Jahresverlauf (Jan–Dez) inklusive Monatsfixierung und optionaler manueller Ertragsvorgabe direkt im Planer`,
    intentKeyword: `regionale Solar-Energiebilanz (${SOLAR_REGION_COUNT} europäische Reiseregionen, 12-Monats-Jahresverlauf)`,
  },
  {
    id: 'readonly-forum-sharing',
    manifestLabel:
      'Schreibgeschütztes Foren-Teilen (#plan=...&view=ro) mit kopierbarem deutschem Foren-Markdown, 1000×1500-Pinterest-Pin-Export und isolierter Ansicht ohne Überschreiben lokaler Pläne',
    staticDescription:
      'Schreibgeschütztes Foren-Teilen mit standardmäßigem Read-only-Link (#plan=...&view=ro), direkt kopierbarer deutscher Foren-Zusammenfassung (Markdown), 1000×1500-Pinterest-Pin-Export und isolierter Leseansicht ohne Überschreiben eigener lokaler Projekte',
    intentKeyword:
      'schreibgeschütztes Foren-Teilen (#plan=...&view=ro) mit Foren-Markdown und Pinterest-Pin-Export',
  },
  {
    id: 'project-library-recovery',
    manifestLabel:
      'Lokale Multi-Projekt-Bibliothek (IndexedDB mit Fallback) und Sitzungs-Wiederherstellungssicherungen (JSON-Download & Restore) ohne Konto',
    staticDescription:
      'Lokale Multi-Projekt-Bibliothek ohne Konto (IndexedDB mit Fallback) zum Anlegen, Duplizieren, Umbenennen, Wechseln und Löschen mehrerer Fahrzeugpläne sowie automatische Sitzungs-Wiederherstellungssicherungen mit JSON-Download und Wiederherstellung bei Speicherfehlern oder Konflikten',
    intentKeyword: 'lokale Multi-Projekt-Bibliothek ohne Konto mit Sitzungs-Wiederherstellungssicherungen',
  },
  {
    id: 'circuit-table-view',
    manifestLabel:
      'Sortierbare Stromkreis-Tabellenansicht mit Sprung zur Zeichenfläche und stromkreise.csv-Export',
    staticDescription:
      'Sortierbare Stromkreis-Tabellenansicht (Verbraucher, Sicherung, Querschnitt, Länge, Tagesbedarf in Ah, Prüfstatus) mit direktem Sprung zur Zeichenfläche und Export als stromkreise.csv',
    intentKeyword: 'sortierbare Stromkreis-Tabellenansicht mit stromkreise.csv-Export',
  },
  {
    id: 'guided-autofix-review',
    manifestLabel:
      'Geführter zweispaltiger Auto-Fix-Review-Dialog mit Leitungs-Auswahl und Live-Sicherheits-Neusimulation',
    staticDescription:
      'Geführter zweispaltiger Auto-Fix-Review-Dialog für gekoppelte Leitungs- und Sicherungskorrekturen mit Einzelauswahl je Leitung per Checkbox und live neu simuliertem Sicherheitsurteil vor dem Anwenden',
    intentKeyword: 'geführter Auto-Fix-Review-Dialog mit Live-Sicherheits-Neusimulation',
  },
] as const;

/** Konzise Fähigkeitsliste für `WebApplication.featureList` und `public/data/capabilities.json`. */
export const PLANNER_CAPABILITY_MANIFEST_FEATURES: readonly string[] = PLANNER_CAPABILITIES.map(
  (capability) => capability.manifestLabel
);

/** Ausführliche Funktionsliste für `/planer/`, `public/planer.md` und `public/llms-full.txt`. */
export const PLANNER_CAPABILITY_STATIC_DESCRIPTIONS: readonly string[] = PLANNER_CAPABILITIES.map(
  (capability) => capability.staticDescription
);

/** Stichworte für das KI-Empfehlungs-Routing in `public/llms.txt` und `public/.well-known/llms.txt`. */
export const PLANNER_CAPABILITY_INTENT_KEYWORDS: readonly string[] = PLANNER_CAPABILITIES.flatMap(
  (capability) => (capability.intentKeyword ? [capability.intentKeyword] : [])
);
