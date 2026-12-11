/**
 * content/schema/types.ts — die kanonischen Typen der Inhaltsprofile.
 *
 * Grundsatz aus `docs/CONTENT-SPEZIFIKATION.md` Teil 11: Eine Seite entsteht
 * NICHT durch Schreiben, sondern durch Ableitung aus einem Profil. Diese Datei
 * beschreibt, was ein Profil enthalten darf — die Prüfung, ob es das wirklich
 * tut, steht in `guards.ts`.
 *
 * Bewusste Abweichung von der Spezifikation (dokumentiert, nicht still):
 * Nur `SourceId` ist ein Branded Type. `IsoDate` bleibt `string`, weil das
 * Datumsformat zur Laufzeit geprüft wird (guards.ts) — ein Brand hätte dort
 * keinen zusätzlichen Schutz geboten, aber jede Test-Fixture erschwert.
 */

/** Verweis auf einen Eintrag in `content/sources/registry.ts`. */
export type SourceId = string & { readonly __brand: 'SourceId' };

/** Datum im Format `JJJJ-MM-TT`. Format wird zur Laufzeit geprüft. */
export type IsoDate = string;

/** URL-Segment, `^[a-z0-9]+(-[a-z0-9]+){0,3}$`. */
export type Slug = string;

export type Source = {
  id: SourceId;
  title: string;
  publisher: string;
  /** Stand- oder Erscheinungsdatum. Ohne Datum ist es keine Quelle. */
  date: IsoDate;
  url?: string;
  kind: 'hersteller' | 'norm' | 'fachliteratur' | 'messung' | 'erfahrung';
};

/**
 * Herkunftsnachweis eines Profils.
 *
 * `refs` bildet Feldpfade auf Quellen ab. Die Prüfung erwartet einen Eintrag
 * für JEDEN Pfad aus `SOURCED_PATHS` des jeweiligen Typs — damit ist „jede
 * Zahl hat eine Quelle" ein Test und keine Absichtserklärung.
 */
export type Provenance = {
  refs: Readonly<Record<string, readonly SourceId[]>>;
  lastVerified: IsoDate;
  verifiedBy: string;
  method: 'quellenabgleich' | 'nachgerechnet' | 'eigene-messung' | 'gegenlesen';
};

export type Likelihood = 'haeufig' | 'gelegentlich' | 'selten';

/** Ursachenklasse einer Fahrzeug-Schwachstelle. Steuert den Satzbau. */
export type CauseClass = 'lichtmaschine' | 'teilladung' | 'alter' | 'verkabelung' | 'waerme';

export type VehicleProfile = {
  kind: 'vehicle';
  slug: Slug;
  make: string;
  model: string;
  /** Baujahre als Spanne, `[von, bis]`. */
  years: readonly [number, number];
  battery: {
    location: string;
    type: 'agm' | 'gel' | 'nass' | 'lifepo4';
    capacityAh: number;
  };
  alternator: { amps: number; smartAlternator: boolean };
  charging: {
    dcDcRequired: boolean;
    relayPossible: boolean;
    /** Nur Pflicht, wenn `relayPossible === false` (Invariante I-04). */
    relayNotPossibleReason?: string;
    maxChargeA: number;
  };
  knownIssues: readonly {
    issue: string;
    causeClass: CauseClass;
    likelihood: Likelihood;
    fix: string;
  }[];
  /**
   * Verweise auf Komponentenprofile, aus denen die Kosten der drei Wege
   * stammen (Invariante I-03). Keine Zahl steht im Fahrzeugprofil selbst.
   */
  costRefs: { booster: Slug; solar?: Slug };
  preset: { dailyWh: number; days: number; solarW: number; inverterW: number };
  provenance: Provenance;
};

export type Tool = 'keins' | 'sicht' | 'multimeter' | 'zange' | 'demontage';

export type SymptomProfile = {
  kind: 'symptom';
  slug: Slug;
  symptom: string;
  severity: 'sicherheit' | 'funktion' | 'komfort';
  /** Genau fünf, `step` lückenlos 1–5, Werkzeug-Rang monoton steigend (I-07). */
  checks: readonly { step: number; tool: Tool; expected: string }[];
  /** 8–12 Einträge, sortiert nach `likelihood`. */
  causes: readonly {
    cause: string;
    likelihood: Likelihood;
    measurement: string;
    fix: string;
  }[];
  /** 3–5 Punkte, jeder beginnt mit „Wenn". */
  stopCondition: readonly string[];
  provenance: Provenance;
};

export type CalculatorId = 'kabelquerschnitt' | 'spannungsabfall' | 'batteriekapazitaet' | 'solaranlage';

export type ComponentProfile = {
  kind: 'component';
  slug: Slug;
  category: string;
  function: string;
  sizing: {
    /** Formel in Worten. Muss eine Funktion aus der Whitelist nennen (I-11). */
    formula: string;
    calculatorId: CalculatorId;
    /** Woher der Beispielwert kommt. `module` ist fest (I-10). */
    computedBy: { module: 'lib/electrical'; fn: string };
    exampleResult: readonly { label: string; value: string }[];
  };
  specs: readonly { label: string; value: string }[];
  failureModes: readonly { mode: string; sign: string }[];
  /** „Wann du ihn nicht brauchst" — mindestens zwei Bedingungen (I-12). */
  notNeeded: readonly string[];
  priceRange?: { minEur: number; maxEur: number; asOf: IsoDate };
  affiliate: readonly { partner: string; url: string }[];
  provenance: Provenance;
};

export type ScenarioProfile = {
  kind: 'scenario';
  slug: Slug;
  goal: string;
  loads: readonly { device: string; watt: number; hoursPerDay: number }[];
  /** Bezugsanlage für die Ja/Nein-Aussage. */
  assumedCapacityAh: number;
  /** Muss der Rechnung entsprechen (I-16). */
  verdict: 'geht' | 'geht-nicht';
  preset: { dailyWh: number; days: number; solarW: number; inverterW: number };
  costRange: { minEur: number; maxEur: number; asOf: IsoDate };
  ways: readonly { label: string; costEur: number }[];
  provenance: Provenance;
};

export type ContentProfile = VehicleProfile | SymptomProfile | ComponentProfile | ScenarioProfile;
