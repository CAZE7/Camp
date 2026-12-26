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

/** Formatiert Systemspannungen als gekoppelte Vorsilbe (`12-V-, 24-V-, 48-V- und 230-V-`). */
function formatHyphenatedVoltageList(
  voltages: readonly number[],
  conjunction: 'und' | 'oder' = 'und'
): string {
  if (voltages.length === 0) return '';
  if (voltages.length === 1) return `${voltages[0]}-V-`;
  const head = voltages
    .slice(0, -1)
    .map((voltage) => `${voltage}-V-`)
    .join(', ');
  return `${head} ${conjunction} ${voltages[voltages.length - 1]}-V-`;
}

const ALL_SYSTEM_HYPHEN_UND = formatHyphenatedVoltageList([...SYSTEM_VOLTAGES, 230], 'und');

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
  | 'water-system-planning';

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
 * Vollständiger Katalog der ausgelieferten `/planer/`-Funktionen:
 * die 8 bestehenden Kernfunktionen gefolgt von den 8 ergänzten Werkstätten-,
 * Topologie-, Export- und Wasserplanungsfunktionen in deterministischer Reihenfolge.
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
    manifestLabel:
      'Kuratierte Hardware-Presets mit Datenblattwerten für Victron Energy, Renogy, Ective, Seaflo und Shurflo',
    staticDescription:
      'Kuratierte Hardware-Presets mit Datenblattwerten für Batterien, MPPT-Laderegler, Ladebooster, Ladegeräte, Solarmodule, Wechselrichter und Wasserpumpen von Victron Energy, Renogy, Ective, Seaflo und Shurflo',
    intentKeyword: 'kuratierte Hardware-Presets (Victron Energy, Renogy, Ective, Seaflo, Shurflo)',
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
    manifestLabel: 'Schaltplan als PNG-Bild exportieren oder lokal im Browser speichern',
    staticDescription:
      'Schaltplan als PNG-Bild mit Wasserzeichen exportieren, als Link (#plan=) teilen oder lokal im Browser speichern',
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
      'Wassermodus mit Frischwasser-, Grauwassertank, Druckpumpe, Ausgleichsbehälter und Vorfilter',
    staticDescription:
      'Wassermodus für die Camper-Wasseranlage mit Frischwassertank, Grauwassertank, Druckpumpe, Ausgleichsbehälter und Vorfilter',
    intentKeyword: 'Wassermodus für die Camper-Wasseranlage',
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
