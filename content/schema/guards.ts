/**
 * content/schema/guards.ts — Laufzeitprüfung der Inhaltsprofile.
 *
 * Diese Datei setzt Teil 12 (22 Prüfungen) und Teil 18 (18 Invarianten) der
 * Spezifikation in Code um. Grundsatz: **Es gibt keinen Warnzustand.** Ein
 * Befund ist entweder `build` (Seite wird nicht ausgeliefert) oder `sitemap`
 * (Seite bleibt erreichbar, verschwindet aber aus der Sitemap).
 *
 * Bewusst ohne Fremdbibliothek (ADR-1): vier Typen, feste Feldlisten. Ein
 * handgeschriebener Guard ist zu 100 % branch-coverbar, eine Validierungs-
 * bibliothek nicht.
 *
 * Determinismus: `today` wird injiziert. Diese Datei liest niemals `Date.now()`
 * — sonst hinge das Prüfergebnis vom Tag des Builds ab.
 */

import type { ContentProfile, Provenance, SymptomProfile, Tool, VehicleProfile } from './types';

// ---------------------------------------------------------------------------
// Ergebnistypen
// ---------------------------------------------------------------------------

export type IssueClass = 'build' | 'sitemap';

export type GuardIssue = {
  /** `I-01` … `I-18`, `V-22`, `SLUG`, `STRUCT`, `SOURCE`. */
  code: string;
  /** Feldpfad im Profil, z. B. `charging.dcDcRequired`. */
  path: string;
  message: string;
  class: IssueClass;
};

export type GuardResult =
  { ok: true; issues: readonly GuardIssue[] } | { ok: false; issues: readonly GuardIssue[] };

export type GuardContext = {
  /** Bekannte Quellen, normalerweise `SOURCE_MAP` aus `content/sources/registry.ts`. */
  sources: ReadonlyMap<string, { date: string }>;
  /** Bereits vorhandene Komponentenprofile — nötig für Invariante I-03. */
  components: readonly { slug: string; priceRange?: { minEur: number; maxEur: number } }[];
  /** Prüfdatum im Format `JJJJ-MM-TT`. Injiziert, nie gelesen. */
  today: string;
};

// ---------------------------------------------------------------------------
// Konstanten
// ---------------------------------------------------------------------------

/** Felder, für die `Provenance.refs` einen Eintrag verlangt. */
export const SOURCED_PATHS: Readonly<Record<ContentProfile['kind'], readonly string[]>> = {
  vehicle: ['battery.capacityAh', 'alternator.amps', 'charging.maxChargeA', 'years'],
  symptom: [],
  component: ['priceRange.minEur', 'priceRange.maxEur'],
  scenario: ['costRange.minEur', 'costRange.maxEur', 'loads[].watt'],
};

/** Werkzeug-Rang für Invariante I-07 (harmlos → invasiv). */
export const TOOL_RANK: Readonly<Record<Tool, number>> = {
  keins: 0,
  sicht: 1,
  multimeter: 2,
  zange: 3,
  demontage: 4,
};

/** Erlaubte Partner für Affiliate-Verweise (Invariante I-15). */
export const AFFILIATE_ALLOWLIST: readonly string[] = ['amazon', 'fritz-berger', 'reimo', 'victron'];

/** Funktionen aus `lib/electrical.ts`, die eine Formel nennen darf (I-11). */
export const ELECTRICAL_FUNCTIONS: readonly string[] = [
  'selectFuseSize',
  'crossSectionForFuse',
  'maxFuseForDisplay',
  'lookupThermalCrossSection',
  'thermalCrossSectionFor',
  'groupFactor',
  'calculateMaxFuse',
  'isFuseFeasible',
];

/** Imperativ-Verben, mit denen eine Abhilfe beginnen muss (I-09). */
const IMPERATIVES: readonly string[] = [
  'prüfe',
  'tausche',
  'messe',
  'dichte',
  'reinige',
  'ziehe',
  'stecke',
  'entferne',
  'ersetze',
  'sichere',
  'kürze',
  'verlege',
  'klemme',
  'erneuere',
  'lade',
  'teste',
  'kontrolliere',
];

/** Einheit oder Vergleichsoperator in einer Messangabe (I-08). */
// Kein `\b` am Ende: `%` und `Ω` sind keine Wortzeichen, eine Wortgrenze
// würde dort nie greifen ("60 %", "0,2 Ω" wären sonst falsch negativ).
const MEASUREMENT_PATTERN = /(\d+([.,]\d+)?)\s*(V|mV|A|mA|Ah|Ω|Ohm|W|Wh|kWh|mm²|%|s|min|h|°C|K)|[<>≤≥=]/;

// ---------------------------------------------------------------------------
// Kleine Helfer
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function issue(code: string, path: string, message: string, cls: IssueClass = 'build'): GuardIssue {
  return { code, path, message, class: cls };
}

/** Parst `JJJJ-MM-TT` zu UTC-Millisekunden; `undefined` bei ungültigem Datum. */
export function parseIsoDate(value: string): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  const year = Number(match[1] ?? '');
  const month = Number(match[2] ?? '');
  const day = Number(match[3] ?? '');
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const stamp = Date.UTC(year, month - 1, day);
  const back = new Date(stamp);
  if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month - 1 || back.getUTCDate() !== day) {
    return undefined;
  }
  return stamp;
}

/** Tage zwischen zwei ISO-Daten (`b - a`). `NaN` bei ungültiger Eingabe. */
export function daysBetween(a: string, b: string): number {
  const from = parseIsoDate(a);
  const to = parseIsoDate(b);
  if (from === undefined || to === undefined) return Number.NaN;
  return (to - from) / 86_400_000;
}

export function isSlug(value: string): boolean {
  return /^[a-z0-9]+(-[a-z0-9]+){0,3}$/.test(value);
}

// ---------------------------------------------------------------------------
// Invarianten als eigenständige Funktionen
// ---------------------------------------------------------------------------

/** I-01: Welche Empfehlung MUSS die Kurzantwort nennen? */
export function expectedRecommendation(
  vehicle: Pick<VehicleProfile, 'charging'>
): 'Ladebooster' | 'Trennrelais' {
  return vehicle.charging.dcDcRequired ? 'Ladebooster' : 'Trennrelais';
}

/**
 * I-01: Prüft, ob eine Kurzantwort zur Datenlage passt.
 * Rückgabe ist der Grund des Verstoßes oder `undefined` (= in Ordnung).
 */
export function recommendationViolation(
  text: string,
  vehicle: Pick<VehicleProfile, 'charging'>
): string | undefined {
  const expected = expectedRecommendation(vehicle);
  const opposite = expected === 'Ladebooster' ? 'reicht ein Trennrelais' : 'brauchst du einen Ladebooster';
  if (text.toLowerCase().includes(opposite.toLowerCase())) {
    return `Kurzantwort behauptet "${opposite}", obwohl dcDcRequired=${String(vehicle.charging.dcDcRequired)}`;
  }
  if (!text.includes(expected)) {
    return `Kurzantwort nennt "${expected}" nicht, obwohl dcDcRequired=${String(vehicle.charging.dcDcRequired)}`;
  }
  return undefined;
}

/** I-06: Die Kurzantwort muss die wahrscheinlichste Ursache nennen. */
export function causeViolation(text: string, symptom: Pick<SymptomProfile, 'causes'>): string | undefined {
  const first = symptom.causes[0];
  if (first === undefined) return 'keine Ursachen vorhanden';
  const needle = first.cause.toLowerCase().slice(0, 24);
  if (!text.toLowerCase().includes(needle)) {
    return `Kurzantwort nennt die häufigste Ursache nicht ("${first.cause}")`;
  }
  return undefined;
}

/** I-16: Erwartetes Urteil aus Verbrauch und Bezugskapazität. */
export function expectedVerdict(scenario: {
  preset: { dailyWh: number; days: number };
  assumedCapacityAh: number;
}): 'geht' | 'geht-nicht' {
  const neededWh = scenario.preset.dailyWh * scenario.preset.days;
  const usableWh = scenario.assumedCapacityAh * 0.8 * 12.8;
  return neededWh <= usableWh ? 'geht' : 'geht-nicht';
}

/** I-14: Steht die Offenlegung im HTML vor dem ersten Partnerlink? */
export function disclosureBeforeFirstLink(html: string): boolean {
  const disclosure = html.indexOf('Partnerlinks');
  const firstAffiliate = html.indexOf('rel="sponsored"');
  if (firstAffiliate === -1) return true; // keine Partnerlinks, keine Pflicht
  return disclosure !== -1 && disclosure < firstAffiliate;
}

// ---------------------------------------------------------------------------
// Strukturprüfung
// ---------------------------------------------------------------------------

type Draft = Record<string, unknown>;

function readObject(parent: Draft, key: string, base: string, issues: GuardIssue[]): Draft | undefined {
  const value = parent[key];
  if (!isRecord(value)) {
    issues.push(issue('STRUCT', `${base}.${key}`, 'Objekt erwartet'));
    return undefined;
  }
  return value;
}

function readString(parent: Draft, key: string, base: string, issues: GuardIssue[]): string | undefined {
  const value = parent[key];
  if (typeof value !== 'string' || value.trim() === '') {
    issues.push(issue('STRUCT', `${base}.${key}`, 'nicht leerer Text erwartet'));
    return undefined;
  }
  return value;
}

function readNumber(parent: Draft, key: string, base: string, issues: GuardIssue[]): number | undefined {
  const value = parent[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    issues.push(issue('STRUCT', `${base}.${key}`, 'endliche Zahl erwartet'));
    return undefined;
  }
  return value;
}

function readBoolean(parent: Draft, key: string, base: string, issues: GuardIssue[]): boolean | undefined {
  const value = parent[key];
  if (typeof value !== 'boolean') {
    issues.push(issue('STRUCT', `${base}.${key}`, 'Wahrheitswert erwartet'));
    return undefined;
  }
  return value;
}

function readArray(parent: Draft, key: string, base: string, issues: GuardIssue[]): unknown[] | undefined {
  const value = parent[key];
  if (!Array.isArray(value)) {
    issues.push(issue('STRUCT', `${base}.${key}`, 'Liste erwartet'));
    return undefined;
  }
  // `Array.isArray` verengt auf `any[]`; die Elemente bleiben bewusst `unknown`,
  // weil jedes Element einzeln geprüft wird.
  return value as unknown[];
}

// ---------------------------------------------------------------------------
// Provenance
// ---------------------------------------------------------------------------

function validateProvenance(
  raw: unknown,
  kind: ContentProfile['kind'],
  ctx: GuardContext,
  issues: GuardIssue[]
): void {
  const base = 'provenance';
  if (!isRecord(raw)) {
    issues.push(issue('STRUCT', base, 'Herkunftsnachweis fehlt'));
    return;
  }
  const provenance = raw as unknown as Provenance;

  const lastVerified = provenance.lastVerified;
  if (typeof lastVerified !== 'string' || parseIsoDate(lastVerified) === undefined) {
    issues.push(issue('STRUCT', `${base}.lastVerified`, 'Datum im Format JJJJ-MM-TT erwartet'));
  } else {
    const age = daysBetween(lastVerified, ctx.today);
    if (Number.isNaN(age)) {
      issues.push(issue('STRUCT', `${base}.today`, 'Prüfdatum des Kontexts ist ungültig'));
    } else if (age < 0) {
      issues.push(issue('V-22', `${base}.lastVerified`, 'Prüfdatum liegt in der Zukunft'));
    } else if (age > 180) {
      issues.push(
        issue(
          'V-22',
          `${base}.lastVerified`,
          `Prüfung ${String(Math.round(age))} Tage alt (Grenze 180)`,
          'sitemap'
        )
      );
    }
  }

  if (typeof provenance.verifiedBy !== 'string' || provenance.verifiedBy.trim() === '') {
    issues.push(issue('STRUCT', `${base}.verifiedBy`, 'Prüfer fehlt'));
  }
  if (
    provenance.method !== 'quellenabgleich' &&
    provenance.method !== 'nachgerechnet' &&
    provenance.method !== 'eigene-messung' &&
    provenance.method !== 'gegenlesen'
  ) {
    issues.push(issue('STRUCT', `${base}.method`, 'unbekanntes Prüfverfahren'));
  }

  const refs = provenance.refs;
  if (!isRecord(refs)) {
    issues.push(issue('SOURCE', `${base}.refs`, 'Quellenverweise fehlen'));
    return;
  }

  for (const path of SOURCED_PATHS[kind]) {
    const entry = refs[path];
    if (!Array.isArray(entry) || entry.length === 0) {
      issues.push(issue('SOURCE', `${base}.refs.${path}`, 'keine Quelle für diesen Zahlenwert'));
      continue;
    }
    for (const sourceId of entry) {
      if (typeof sourceId !== 'string') {
        issues.push(issue('SOURCE', `${base}.refs.${path}`, 'Quellenkennung ist kein Text'));
        continue;
      }
      if (!ctx.sources.has(sourceId)) {
        issues.push(issue('SOURCE', `${base}.refs.${path}`, `unbekannte Quelle "${sourceId}"`));
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Fahrzeugprofil
// ---------------------------------------------------------------------------

function validateVehicle(profile: Draft, ctx: GuardContext, issues: GuardIssue[]): void {
  const slug = readString(profile, 'slug', '', issues);
  if (slug !== undefined && !isSlug(slug)) {
    issues.push(issue('SLUG', 'slug', `"${slug}" verletzt das Slug-Muster`));
  }
  readString(profile, 'make', '', issues);
  readString(profile, 'model', '', issues);

  const years = readArray(profile, 'years', '', issues);
  if (years !== undefined) {
    const [from, to] = years;
    if (typeof from !== 'number' || typeof to !== 'number' || from > to) {
      issues.push(issue('STRUCT', 'years', 'Baujahrspanne erwartet ([von, bis], von ≤ bis)'));
    }
  }

  const battery = readObject(profile, 'battery', '', issues);
  if (battery !== undefined) {
    readString(battery, 'location', 'battery', issues);
    const capacity = readNumber(battery, 'capacityAh', 'battery', issues);
    if (capacity !== undefined && (capacity <= 0 || capacity > 2000)) {
      issues.push(issue('STRUCT', 'battery.capacityAh', 'Kapazität außerhalb 1–2000 Ah'));
    }
  }

  const alternator = readObject(profile, 'alternator', '', issues);
  let smartAlternator: boolean | undefined;
  if (alternator !== undefined) {
    const amps = readNumber(alternator, 'amps', 'alternator', issues);
    if (amps !== undefined && (amps < 40 || amps > 250)) {
      issues.push(issue('STRUCT', 'alternator.amps', 'Lichtmaschinenstrom außerhalb 40–250 A'));
    }
    smartAlternator = readBoolean(alternator, 'smartAlternator', 'alternator', issues);
  }

  const charging = readObject(profile, 'charging', '', issues);
  let dcDcRequired: boolean | undefined;
  let relayPossible: boolean | undefined;
  if (charging !== undefined) {
    dcDcRequired = readBoolean(charging, 'dcDcRequired', 'charging', issues);
    relayPossible = readBoolean(charging, 'relayPossible', 'charging', issues);
    readNumber(charging, 'maxChargeA', 'charging', issues);
    // I-04: ohne Trennrelais ist eine Begründung Pflicht.
    if (relayPossible === false) {
      const reason = charging.relayNotPossibleReason;
      if (typeof reason !== 'string' || reason.trim() === '') {
        issues.push(
          issue(
            'I-04',
            'charging.relayNotPossibleReason',
            'relayPossible=false ohne Begründung — die Seite hätte nur zwei Wege'
          )
        );
      }
    }
  }

  const knownIssues = readArray(profile, 'knownIssues', '', issues);
  if (knownIssues !== undefined) {
    if (knownIssues.length < 2) {
      issues.push(issue('STRUCT', 'knownIssues', 'mindestens zwei Schwachstellen erwartet'));
    }
    knownIssues.forEach((entry, index) => {
      if (!isRecord(entry)) {
        issues.push(issue('STRUCT', `knownIssues[${String(index)}]`, 'Objekt erwartet'));
        return;
      }
      readString(entry, 'issue', `knownIssues[${String(index)}]`, issues);
      readString(entry, 'fix', `knownIssues[${String(index)}]`, issues);
      // I-02: Lichtmaschinen-Klasse nur bei intelligenter Lichtmaschine.
      if (entry['causeClass'] === 'lichtmaschine' && smartAlternator === false) {
        issues.push(
          issue(
            'I-02',
            `knownIssues[${String(index)}].causeClass`,
            'Ursachenklasse "lichtmaschine" bei alternator.smartAlternator=false'
          )
        );
      }
    });
  }

  // I-03: Kosten stammen aus Komponentenprofilen, nicht aus dem Fahrzeugprofil.
  const costRefs = readObject(profile, 'costRefs', '', issues);
  if (costRefs !== undefined) {
    for (const key of ['booster', 'solar'] as const) {
      const slugRef = costRefs[key];
      if (slugRef === undefined) continue;
      if (typeof slugRef !== 'string') {
        issues.push(issue('I-03', `costRefs.${key}`, 'Verweis muss ein Slug sein'));
        continue;
      }
      const target = ctx.components.find((component) => component.slug === slugRef);
      if (target === undefined) {
        issues.push(issue('I-03', `costRefs.${key}`, `Komponentenprofil "${slugRef}" fehlt`));
      } else if (target.priceRange === undefined) {
        issues.push(issue('I-03', `costRefs.${key}`, `"${slugRef}" hat keine Preispanne`));
      }
    }
  }

  if (dcDcRequired === undefined && relayPossible === undefined) {
    // Beide fehlen bereits als STRUCT gemeldet — hier nur Abbruch vermeiden.
    return;
  }
}

// ---------------------------------------------------------------------------
// Symptomprofil
// ---------------------------------------------------------------------------

function validateSymptom(profile: Draft, issues: GuardIssue[]): void {
  const slug = readString(profile, 'slug', '', issues);
  if (slug !== undefined && !isSlug(slug)) {
    issues.push(issue('SLUG', 'slug', `"${slug}" verletzt das Slug-Muster`));
  }
  readString(profile, 'symptom', '', issues);

  const severity = profile['severity'];
  if (severity !== 'sicherheit' && severity !== 'funktion' && severity !== 'komfort') {
    issues.push(issue('STRUCT', 'severity', 'unbekannte Schwere'));
  }

  const checks = readArray(profile, 'checks', '', issues);
  if (checks !== undefined) {
    // I-07 hängt an genau fünf Schritten mit lückenloser Nummerierung.
    if (checks.length !== 5) {
      issues.push(
        issue('I-07', 'checks', `genau fünf Prüfschritte erwartet, gefunden ${String(checks.length)}`)
      );
    }
    let lastRank = -1;
    checks.forEach((entry, index) => {
      const path = `checks[${String(index)}]`;
      if (!isRecord(entry)) {
        issues.push(issue('STRUCT', path, 'Objekt erwartet'));
        return;
      }
      const step = entry['step'];
      if (step !== index + 1) {
        issues.push(
          issue('I-07', `${path}.step`, `Schritt ${String(index + 1)} erwartet, gefunden ${String(step)}`)
        );
      }
      const tool = entry['tool'];
      if (typeof tool !== 'string' || !(tool in TOOL_RANK)) {
        issues.push(issue('I-07', `${path}.tool`, 'unbekanntes Werkzeug'));
        return;
      }
      const rank = TOOL_RANK[tool as Tool];
      if (rank < lastRank) {
        issues.push(
          issue(
            'I-07',
            `${path}.tool`,
            `Werkzeug "${tool}" ist invasiver als der vorherige Schritt — Reihenfolge verletzt`
          )
        );
      }
      lastRank = Math.max(lastRank, rank);
      readString(entry, 'expected', path, issues);
    });
  }

  const causes = readArray(profile, 'causes', '', issues);
  if (causes !== undefined) {
    if (causes.length < 8 || causes.length > 12) {
      issues.push(issue('STRUCT', 'causes', `8–12 Ursachen erwartet, gefunden ${String(causes.length)}`));
    }
    causes.forEach((entry, index) => {
      const path = `causes[${String(index)}]`;
      if (!isRecord(entry)) {
        issues.push(issue('STRUCT', path, 'Objekt erwartet'));
        return;
      }
      readString(entry, 'cause', path, issues);
      const measurement = readString(entry, 'measurement', path, issues);
      // I-08: eine Messung ohne Einheit ist keine Messung.
      if (measurement !== undefined && !MEASUREMENT_PATTERN.test(measurement)) {
        issues.push(
          issue('I-08', `${path}.measurement`, `"${measurement}" enthält keine Einheit und keinen Vergleich`)
        );
      }
      const fix = readString(entry, 'fix', path, issues);
      // I-09: Abhilfen stehen im Imperativ.
      if (fix !== undefined) {
        const firstWord = fix.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
        if (!IMPERATIVES.includes(firstWord)) {
          issues.push(issue('I-09', `${path}.fix`, `"${fix}" beginnt nicht mit einem Imperativ`));
        }
      }
    });
  }

  const stopCondition = readArray(profile, 'stopCondition', '', issues);
  if (stopCondition !== undefined) {
    // I-05: sicherheitskritisch verlangt mindestens drei Abbruchpunkte.
    if (severity === 'sicherheit' && stopCondition.length < 3) {
      issues.push(
        issue(
          'I-05',
          'stopCondition',
          `Schwere "sicherheit" verlangt ≥ 3 Punkte, gefunden ${String(stopCondition.length)}`
        )
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Komponentenprofil
// ---------------------------------------------------------------------------

function validateComponent(profile: Draft, ctx: GuardContext, issues: GuardIssue[]): void {
  const slug = readString(profile, 'slug', '', issues);
  if (slug !== undefined && !isSlug(slug)) {
    issues.push(issue('SLUG', 'slug', `"${slug}" verletzt das Slug-Muster`));
  }
  readString(profile, 'category', '', issues);
  readString(profile, 'function', '', issues);

  const sizing = readObject(profile, 'sizing', '', issues);
  if (sizing !== undefined) {
    readString(sizing, 'formula', 'sizing', issues);
    const computedBy = readObject(sizing, 'computedBy', 'sizing', issues);
    if (computedBy !== undefined) {
      // I-10: der Rechenweg muss aus lib/electrical stammen.
      if (computedBy['module'] !== 'lib/electrical') {
        issues.push(issue('I-10', 'sizing.computedBy.module', 'Ergebnis muss aus lib/electrical stammen'));
      }
      // I-11: nur Funktionen aus der Whitelist.
      const fn = computedBy['fn'];
      if (typeof fn !== 'string') {
        issues.push(issue('I-11', 'sizing.computedBy.fn', 'Funktionsname fehlt'));
      } else if (!ELECTRICAL_FUNCTIONS.includes(fn)) {
        issues.push(issue('I-11', 'sizing.computedBy.fn', `"${fn}" steht nicht in der Whitelist`));
      }
    }
    const example = readArray(sizing, 'exampleResult', 'sizing', issues);
    if (example !== undefined && example.length === 0) {
      issues.push(issue('I-10', 'sizing.exampleResult', 'kein Beispielergebnis vorhanden'));
    }
  }

  // I-12: der ehrlichste Abschnitt darf nicht leer sein.
  const notNeeded = readArray(profile, 'notNeeded', '', issues);
  if (notNeeded !== undefined) {
    if (notNeeded.length < 2) {
      issues.push(issue('I-12', 'notNeeded', 'mindestens zwei Bedingungen erwartet'));
    }
    notNeeded.forEach((entry, index) => {
      if (typeof entry !== 'string' || !entry.toLowerCase().includes('wenn')) {
        issues.push(
          issue('I-12', `notNeeded[${String(index)}]`, 'jeder Punkt muss eine Bedingung ("wenn") sein')
        );
      }
    });
  }

  const priceRange = profile['priceRange'];
  if (isRecord(priceRange)) {
    const min = readNumber(priceRange, 'minEur', 'priceRange', issues);
    const max = readNumber(priceRange, 'maxEur', 'priceRange', issues);
    // I-13: Preisstand begrenzt haltbar.
    const asOf = priceRange['asOf'];
    if (typeof asOf !== 'string' || parseIsoDate(asOf) === undefined) {
      issues.push(issue('I-13', 'priceRange.asOf', 'Preisstand fehlt oder ist ungültig'));
    } else {
      const age = daysBetween(asOf, ctx.today);
      if (Number.isNaN(age) || age < 0) {
        issues.push(issue('I-13', 'priceRange.asOf', 'Preisstand liegt in der Zukunft'));
      } else if (age > 90) {
        issues.push(
          issue('I-13', 'priceRange.asOf', `Preisstand ${String(Math.round(age))} Tage alt (Grenze 90)`)
        );
      }
    }
    if (min !== undefined && max !== undefined) {
      if (min <= 0 || max <= 0) {
        issues.push(issue('I-13', 'priceRange', 'Preise müssen positiv sein'));
      } else if (min >= max) {
        issues.push(issue('I-13', 'priceRange', 'minEur muss kleiner als maxEur sein'));
      }
      if (!Number.isInteger(min) || !Number.isInteger(max)) {
        issues.push(issue('I-13', 'priceRange', 'Preise müssen ganzzahlig sein'));
      }
    }
  }

  const affiliate = readArray(profile, 'affiliate', '', issues);
  if (affiliate !== undefined) {
    affiliate.forEach((entry, index) => {
      const path = `affiliate[${String(index)}]`;
      if (!isRecord(entry)) {
        issues.push(issue('STRUCT', path, 'Objekt erwartet'));
        return;
      }
      // I-15: nur erlaubte Partner, nur https.
      const partner = entry['partner'];
      if (typeof partner !== 'string' || !AFFILIATE_ALLOWLIST.includes(partner)) {
        issues.push(issue('I-15', `${path}.partner`, `"${String(partner)}" steht nicht in der Allowlist`));
      }
      const url = entry['url'];
      if (typeof url !== 'string' || !url.startsWith('https://')) {
        issues.push(issue('I-15', `${path}.url`, 'Partnerlink muss mit https:// beginnen'));
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Anlagenprofil
// ---------------------------------------------------------------------------

function validateScenario(profile: Draft, issues: GuardIssue[]): void {
  const slug = readString(profile, 'slug', '', issues);
  if (slug !== undefined && !isSlug(slug)) {
    issues.push(issue('SLUG', 'slug', `"${slug}" verletzt das Slug-Muster`));
  }
  readString(profile, 'goal', '', issues);

  const loads = readArray(profile, 'loads', '', issues);
  let loadSum = 0;
  let loadSumKnown = true;
  if (loads !== undefined) {
    loads.forEach((entry, index) => {
      const path = `loads[${String(index)}]`;
      if (!isRecord(entry)) {
        issues.push(issue('STRUCT', path, 'Objekt erwartet'));
        loadSumKnown = false;
        return;
      }
      readString(entry, 'device', path, issues);
      const watt = entry['watt'];
      const hours = entry['hoursPerDay'];
      if (
        typeof watt !== 'number' ||
        typeof hours !== 'number' ||
        !Number.isFinite(watt) ||
        !Number.isFinite(hours) ||
        watt < 0 ||
        hours < 0 ||
        hours > 24
      ) {
        issues.push(issue('STRUCT', path, 'Leistung und Stunden pro Tag müssen plausibel sein'));
        loadSumKnown = false;
        return;
      }
      loadSum += watt * hours;
    });
  }

  const preset = readObject(profile, 'preset', '', issues);
  let dailyWh: number | undefined;
  if (preset !== undefined) {
    dailyWh = readNumber(preset, 'dailyWh', 'preset', issues);
    readNumber(preset, 'days', 'preset', issues);
    readNumber(preset, 'solarW', 'preset', issues);
    readNumber(preset, 'inverterW', 'preset', issues);
  }

  // I-17: die sichtbare Verbrauchstabelle muss die Rechnung tragen (± 5 %).
  if (loadSumKnown && dailyWh !== undefined && dailyWh > 0) {
    const deviation = Math.abs(loadSum - dailyWh) / dailyWh;
    if (deviation > 0.05) {
      issues.push(
        issue(
          'I-17',
          'preset.dailyWh',
          `Summe der Verbraucher (${String(Math.round(loadSum))} Wh) weicht ${String(
            Math.round(deviation * 100)
          )} % von dailyWh (${String(dailyWh)} Wh) ab — Grenze 5 %`
        )
      );
    }
  }

  // I-16: das Urteil muss aus der Rechnung folgen, nicht gesetzt sein.
  const capacity = readNumber(profile, 'assumedCapacityAh', '', issues);
  const days =
    preset !== undefined && typeof preset['days'] === 'number' ? (preset['days'] as number) : undefined;
  const verdict = profile['verdict'];
  if (capacity !== undefined && dailyWh !== undefined && days !== undefined) {
    if (verdict !== 'geht' && verdict !== 'geht-nicht') {
      issues.push(issue('I-16', 'verdict', 'Urteil muss "geht" oder "geht-nicht" sein'));
    } else {
      const expected = expectedVerdict({ preset: { dailyWh, days }, assumedCapacityAh: capacity });
      if (expected !== verdict) {
        issues.push(
          issue('I-16', 'verdict', `Urteil "${verdict}" widerspricht der Rechnung ("${expected}")`)
        );
      }
    }
  }

  // I-18: die drei Wege müssen in der genannten Kostenspanne liegen (± 10 %).
  const costRange = profile['costRange'];
  const ways = readArray(profile, 'ways', '', issues);
  if (isRecord(costRange) && ways !== undefined) {
    const min = costRange['minEur'];
    const max = costRange['maxEur'];
    if (
      typeof min !== 'number' ||
      typeof max !== 'number' ||
      !Number.isFinite(min) ||
      !Number.isFinite(max)
    ) {
      issues.push(issue('STRUCT', 'costRange', 'minEur und maxEur müssen Zahlen sein'));
    } else {
      ways.forEach((entry, index) => {
        const path = `ways[${String(index)}]`;
        if (!isRecord(entry)) {
          issues.push(issue('STRUCT', path, 'Objekt erwartet'));
          return;
        }
        const cost = entry['costEur'];
        if (typeof cost !== 'number') {
          issues.push(issue('STRUCT', `${path}.costEur`, 'Zahl erwartet'));
          return;
        }
        if (cost < min * 0.9 || cost > max * 1.1) {
          issues.push(
            issue(
              'I-18',
              `${path}.costEur`,
              `${String(cost)} € liegt außerhalb der Spanne ${String(min)}–${String(max)} € (± 10 %)`
            )
          );
        }
      });
    }
    if (typeof costRange['asOf'] !== 'string' || parseIsoDate(costRange['asOf']) === undefined) {
      issues.push(issue('I-18', 'costRange.asOf', 'Preisstand fehlt oder ist ungültig'));
    }
  }
}

// ---------------------------------------------------------------------------
// Einstiegspunkte
// ---------------------------------------------------------------------------

/**
 * Prüft ein einzelnes Profil vollständig (Struktur + Invarianten + Quellen).
 * `ok` ist nur `true`, wenn kein Befund der Klasse `build` vorliegt.
 */
export function validateProfile(input: unknown, ctx: GuardContext): GuardResult {
  const issues: GuardIssue[] = [];

  if (!isRecord(input)) {
    return { ok: false, issues: [issue('STRUCT', '', 'Profil ist kein Objekt')] };
  }

  const kind = input['kind'];
  if (kind !== 'vehicle' && kind !== 'symptom' && kind !== 'component' && kind !== 'scenario') {
    return { ok: false, issues: [issue('STRUCT', 'kind', 'unbekannter Profiltyp')] };
  }

  validateProvenance(input['provenance'], kind, ctx, issues);

  if (kind === 'vehicle') validateVehicle(input, ctx, issues);
  else if (kind === 'symptom') validateSymptom(input, issues);
  else if (kind === 'component') validateComponent(input, ctx, issues);
  else validateScenario(input, issues);

  const ok = issues.every((entry) => entry.class !== 'build');
  return { ok, issues };
}

/**
 * Prüft eine Sammlung: eindeutige Slugs (FZ-02) und aufgelöste Kostenverweise
 * über die ganze Menge (I-03).
 */
export function validateCollection(profiles: readonly unknown[], ctx: GuardContext): GuardResult {
  const issues: GuardIssue[] = [];
  const seen = new Map<string, number>();

  profiles.forEach((profile, index) => {
    const result = validateProfile(profile, ctx);
    issues.push(...result.issues);
    if (isRecord(profile) && typeof profile['slug'] === 'string') {
      const slug = profile['slug'];
      const first = seen.get(slug);
      if (first !== undefined) {
        issues.push(
          issue(
            'SLUG',
            `[${String(index)}].slug`,
            `"${slug}" ist bereits an Position ${String(first)} vergeben`
          )
        );
      } else {
        seen.set(slug, index);
      }
    }
  });

  const ok = issues.every((entry) => entry.class !== 'build');
  return { ok, issues };
}

/** Nur für Typvollständigkeit in Aufrufern, die Profile weiterreichen. */
export type ProfileGuard = (input: unknown) => input is ContentProfile;
