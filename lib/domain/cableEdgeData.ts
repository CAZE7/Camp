import type { AcProtectionDescriptor } from '../acProtection';
import type { EdgeIntent } from '../electricalGraph/intent';
import type { PlannerEdge } from './graph';

/** Kanonischer React-Flow-Kantentyp für alle elektrischen Kabelkanten. */
export const CABLE_EDGE_TYPE = 'cableEdge' as const;

/** Veralteter Kantentyp aus älteren Generatoren/Altplänen, der auf `CABLE_EDGE_TYPE` normalisiert wird. */
export const LEGACY_CABLE_EDGE_TYPE = 'cable' as const;

/** Geometriepunkt eines gesperrten, persistierten Kabelwegs. */
export type CableWaypoint = { x: number; y: number };

/**
 * lib/domain/cableEdgeData.ts — Datenform einer elektrischen Kante.
 *
 * AUDIT ARCH-001: Der Typ lebte in components/edges/CableEdge.tsx und wurde
 * von lib/autoWire/primitives.ts (typseitig!) importiert — Domänencode hing
 * an einer Komponente. Er ist reine Datenform ohne UI-Bezug und gehört der
 * Domäne; components/edges/CableEdge.tsx re-exportiert ihn für bestehende
 * Importe (kein Verhaltensänderung, nur Schichtenordnung laut ADR-0008).
 */

/** Datenform einer elektrischen Kante (Kabel) im Planer. */
export type CableEdgeData = {
  // Kein `geometry`-Feld: Kabelgeometrie lebt ausschließlich im
  // Route-Publish des globalen Passes (`useCableRoute` / `routeAllCables`,
  // ADR 0014). Ein persistiertes Geometrie-Feld in `edge.data` war das
  // Einfallstor der zweiten, parallel laufenden Engine und ist entfernt
  // (DOM-005); scripts/routing/architecture.test.ts bewacht das Verbot.
  /**
   * Leitungslänge in Metern. Optional, weil Kanten aus älteren gespeicherten
   * Plänen, Vorlagen und Importen sie nicht zwingend mitbringen. Jeder
   * Lesezugriff in der Fachlogik hat deshalb einen benannten Ersatzwert
   * (`planningLength` in lib/autoWire/primitives.ts — eingetragene Länge,
   * sonst Luftlinie aus der Geometrie; `quantityOr` in lib/vde-standards.ts).
   */
  length?: number;
  /**
   * Ist `length` eine PLANUNGSANNAHME statt eines Messwerts?
   *
   * AutoWire legt seine Kanten mit Annahmen an (0,2 m Backbone, 3 m
   * Verbraucher, 5 m Solar-Zuleitung …), die laut
   * `docs/ai/AUTOWIRE-CONTEXT.md` §7.3 ausdrücklich **keine Messwerte** sind:
   * Sie stecken das Spannungsfall-Budget ab, bis der Nutzer die verlegten
   * Längen einträgt. Ohne diese Kennzeichnung stand im Tooltip „(eingetragen)“
   * und der Nutzer konnte eine Vorlagen-Annahme nicht von seiner eigenen
   * Messung unterscheiden — dieselbe Sorte stiller Behauptung wie ein
   * erfundener Datenblattwert.
   *
   * Der Inspektor setzt das Feld auf `false`, sobald ein eigener Wert
   * eingegeben wird; AutoWire führt es bei der Regeneration mit.
   */
  lengthIsAssumption?: boolean;
  crossSection?: number;
  fuseSize?: number;
  /**
   * Elektrische Domäne der Leitung. 'Solar' ist bewusst Teil des Typs:
   * Solar-Zuleitungen werden beim Verbinden (Store) und bei Auto-Wire als
   * 'Solar' gespeichert — sonst ginge die Domäne beim Speichern/Laden
   * verloren und die Leitung würde als DC_12V behandelt.
   */
  edgeDomain?: 'DC_12V' | 'AC_230V' | 'Solar';
  /**
   * Von `sizeDcEdges` gesetzt, wenn der Versorgungspfad trotz 70-mm²-Obergrenze
   * das 3-%-Spannungsfall-Budget reißt — die Leitung ist fachlich nicht
   * ausführbar dimensionierbar (AUDIT-AUTOWIRE Issue 3). Datenmarkierung;
   * die Anzeige erfolgt über die vorhandene Spannungsfall-Logik.
   */
  dropWarning?: boolean;
  /** Gesetzt, wenn selbst der größte Normquerschnitt den Laststrom nicht absichern kann. */
  fuseWarning?: boolean;
  /**
   * Position der Sicherung entlang der Leitung in Metern, gemessen ab der
   * Batterie(-Seite) der Kante (AUDIT ELE-004). Ohne Angabe gilt der alte
   * Vertrag: eine vorhandene `fuseSize` sitzt „am Pol" (≤ 20 cm ungeschützt).
   * Nur für DC-Plus-Kanten mit Batterie-Endpunkt relevant.
   */
  fuseOffset?: number;
  /**
   * Bauform der Sicherung (AUDIT DOM-002): bestimmt mit der Tabelle in
   * lib/shortCircuit.ts das typische Abschaltvermögen (kA) für den
   * Kurzschluss-Check. Ohne Angabe ist das Abschaltvermögen nicht
   * bewertbar — die Live-Validierung meldet das Datenfeld dann als offen.
   */
  fuseType?: string;
  /**
   * Konventioneller Auslösestrom I₂ des KONKRETEN Sicherungsprodukts in A
   * (Datenblatt). Die Verifikations-Engine prüft I₂ ≤ 1,45 × I_z nach
   * IEC 60364-4-43 §433.1. Fehlt der Wert, gilt die Produktnorm der Bauform
   * (ATO/Class T/LS) — für Bolzensicherungen (MIDI/MEGA/ANL/MRBF) ist keine
   * Produktnorm belegt, dann meldet die Engine den Punkt als nicht
   * entscheidbar statt einen Wert zu erfinden.
   */
  i2A?: number;
  /**
   * AC-Schutzorgan (AUDIT DOM-001): Bauform/Charakteristik/Abschaltvermögen
   * des Leitungsschutzschalters nach IEC 60898-1 (LS/MCB oder FI/LS/RCBO).
   * `fuseSize` bleibt der Bemessungsstrom In. Bewertet wird damit die
   * Abschaltbedingung (Schleifenimpedanz-Schätzung, lib/acProtection.ts);
   * ohne Angabe ist sie unbewertet statt angenommen.
   */
  acProtection?: AcProtectionDescriptor;
  /**
   * Explizites Abschaltvermögen (A) aus dem Datenblatt des konkreten
   * Produkts — schlägt die Bauform-Tabelle (AUDIT DOM-002).
   */
  fuseBreakingCapacity?: number;
  /**
   * Explizite max. DC-Nennspannung (V) aus dem Datenblatt des konkreten
   * Produkts (z. B. 58 V MIDI oder 70 V MEGA) — überschreibt die 32-V-Tabelle.
   */
  fuseMaxVoltageV?: number;
  /**
   * Herkunft der Kante (AUDIT D2): `true` = von `performAutoWiring` erzeugt,
   * `false` = vom Nutzer gezogen. AutoWire ersetzt bei jedem Lauf seine
   * eigenen Kanten (Idempotenz) und behält Nutzerkanten — diese Entscheidung
   * hing vorher am ID-Präfix `e-auto-`, also an einem STRING: eine Nutzerkante
   * mit einer zufällig so beginnenden ID (Import, Hand-Edit, ältere Tools)
   * wurde still gelöscht und durch zwei Auto-Kanten ersetzt.
   *
   * Das Flag ist die Autorität. Der Präfix-Vergleich bleibt als ausdrücklich
   * dokumentierter Migrations-Fallback für Pläne, die vor dem Flag gespeichert
   * wurden (`isAutoWiredEdge` in lib/autoWire/primitives.ts) — er greift nur,
   * solange das Flag fehlt, und der Schreibpfad setzt es seitdem immer.
   */
  autoWired?: boolean;
  /**
   * VERBINDLICHKEIT der Verbindung (V2, `lib/electricalGraph/intent.ts`).
   *
   * `autoWired` beantwortet „wer hat die Kante gebaut?". Diese Frage reicht
   * nicht: AutoWire musste wissen, ob es sie ÄNDERN darf. Vorher hat
   * `healUserEdges` Nutzerkanten umgehängt und gelöscht, ohne dass im Plan
   * stand, ob der Nutzer diese Topologie bewusst wollte.
   *
   * Rangfolge `locked > user > required > auto > suggested`. Eine
   * ausdrücklich gesetzte Absicht (`locked`/`user`/`required`) wird von
   * AutoWire NIE überschrieben — stattdessen entsteht ein Konflikt-Hinweis.
   * Fehlt das Feld, gilt die Ableitung aus `autoWired` (Rückwärts-
   * kompatibilität für gespeicherte Pläne).
   */
  intent?: EdgeIntent;
  /**
   * Vom Nutzer FESTGENAGELTE Leitung: weder Topologie noch Kabelweg werden
   * automatisch geändert (`docs/ROUTING-V2.md` §8 — die Hop-Priorität liest
   * das Feld bereits seit WP-7). Eine gesperrte Leitung, die einen Konflikt
   * erzeugt, wird gemeldet, nicht verschoben.
   */
  locked?: boolean;
  /** Exakte Wegpunkte des Nutzersnapshots; bleibt bis zum expliziten Entsperren erhalten. */
  lockedWaypoints?: CableWaypoint[];
  /**
   * P0-3: Verlegebedingungen DIESER Leitung. Ohne Angabe gilt unverändert das
   * Referenzmodell (`DERATE_FACTOR` 0,7 auf die B2-Tabelle) — gespeicherte
   * Pläne und Golden Master bleiben dadurch byte-stabil.
   * Datenmodell und Herkunft: `lib/cableConditions.ts`,
   * `docs/KABEL-VERLEGEBEDINGUNGEN.md`.
   */
  installationCondition?: string;
  /** Umgebungstemperatur in °C (eigener Wert überschreibt das Preset). */
  ambientC?: number;
  /** Anzahl gleichzeitig belasteter Stromkreise in derselben Trasse (1…9). */
  bundledCircuits?: number;
  /** Fahrzeugleitungstyp: FLRY-B (PVC/70 °C) oder FLR2X-B (XLPE/90 °C). */
  cableInsulation?: string;
  /** I_z in A aus dem Datenblatt des konkreten Kabels — übersteuert die Tabelle. */
  manufacturerIzA?: number;
};

/** Parameter zum Erzeugen einer kanonischen elektrischen Kabelkante. */
export interface CreateCableEdgeParams {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  data: CableEdgeData;
}

/**
 * Erzeugt eine elektrische Kante mit dem kanonischen Kantentyp `CABLE_EDGE_TYPE`.
 *
 * Gemeinsamer Domänenvertrag für Generatoren (`lib/eblRetrofit.ts`),
 * Auto-Wire (`lib/autoWire/routing.ts`) und UI-Registrierung (`EDGE_TYPES`).
 */
export function createCableEdge(params: CreateCableEdgeParams): PlannerEdge<CableEdgeData> {
  return {
    id: params.id,
    type: CABLE_EDGE_TYPE,
    source: params.source,
    target: params.target,
    ...(params.sourceHandle !== undefined ? { sourceHandle: params.sourceHandle } : {}),
    ...(params.targetHandle !== undefined ? { targetHandle: params.targetHandle } : {}),
    data: params.data,
  };
}

/**
 * Normalisiert den veralteten Kantentyp `'cable'` auf den kanonischen Typ
 * `'cableEdge'`; alle übrigen Kantentypen (z. B. `'cableEdge'`, `'waterPipe'`)
 * bleiben unverändert.
 */
export function normalizeCableEdgeType(type: string | undefined): string | undefined {
  return type === LEGACY_CABLE_EDGE_TYPE ? CABLE_EDGE_TYPE : type;
}
