/**
 * lib/heizlast.ts — Heizlast eines Ausbaus (Transmissions- + Lüftungsverlust).
 *
 * Herkunft: diese Rechnung lag inline in `app/tools/heizung/page.tsx`. Sie ist
 * hierher gezogen, weil UI-Schichten keine Berechnungen implementieren
 * (docs/ai/ARCHITECTURE-RULES.md Rule D) und weil eine reine Funktion in `lib/`
 * vom Coverage-Gate `lib/**` erfasst wird — die Seiten-Datei war es nicht.
 *
 * Befund 2026-12-15 (der Grund für den Signaturen-Bruch):
 *   Vorher galt `Q_total = calcQ_total <= 0 ? 1 : calcQ_total`. Bei
 *   ΔT ≤ 0 (Zieltemperatur unter oder gleich Außentemperatur) sind beide
 *   Verlustanteile 0, die Funktion lieferte also den **erfundenen** Sentinel-Wert
 *   1, und die Seite zeigte „Benötigte Heizleistung: 1 Watt — das ist die
 *   Leistung, die deine Heizung am kältesten Tag mindestens bringen muss."
 *   Ein Heizbedarf von 1 W ist keine Aussage, sondern ein Artefakt. Der
 *   Funktionsvertrag gibt deshalb jetzt den Grund zurück; die UI formuliert
 *   den Hinweis. `Q_total` ist nie erfunden, sondern im Ablehnungsfall gar nicht
 *   vorhanden.
 *
 * Modellgrenzen (bewusst nicht verändert):
 *   - U-Werte und λ sind Faustwerte für Armaflex-Ausbauten, keine gemessenen
 *     Bauteile. Kein Wärmebrückenzuschlag, keine Bodenplatte separat.
 *   - Der Luftwechsel hängt nur an der Fensterfläche — reale Ritzen existieren
 *     unabhängig davon.
 *   - `quickHeat` ist ein pauschaler Aufheizzuschlag von +30 %, keine
 *     Anfahrtsberechnung.
 * Diese Grenzen sind Anzeige-Thema der Seite, nicht Hidden Knowledge im Code.
 */

/** Transmissions-U-Wert der Verglasung [W/(m²K)], Einfachverglasung Ausbau. */
const U_FENSTER = 3.0;
/** U-Wert ungedämmter Blech-/GFK-Fläche [W/(m²K)]. */
const U_BLANK = 5.88;
/** Wärmeleitfähigkeit Armaflex [W/(m·K)]. */
const K_ARMAFLEX = 0.036;
/** Summe der Übergangs-Widerstände innen/außen [m²K/W]. */
const R_OBERFLAECHEN = 0.17;
/** Volumen-Luftwechsel-Faktor [Wh/(m³·h·K)]. */
const LUFTWAERME_KAPAZIT = 0.34;
/** Grundlüftung ohne Fensteranteil [1/h]. */
const LUFTWECHSEL_BASIS = 0.5;
/** Zusatzlüftung je m² Fensterfläche [1/h pro m²]. */
const LUFTWECHSEL_PRO_FENSTER = 0.1;
/** Obergrenze des Luftwechselzuschlags [1/h]. */
const LUFTWECHSEL_ZUSATZ_MAX = 0.5;
/** Aufheizzuschlag bei „schnelles Warmwerden" (Multiplikator). */
const AUFHEIZZUSCHLAG = 1.3;
/** Referenz-Außentemperatur für die Extremwetterlast [°C]. */
export const REFERENZ_AUSSENTEMPERATUR_C = -10;

/** Diskrete Armaflex-Dämmstärken (mm) im Heizlast-Rechner (`/tools/heizung/`). */
export const HEIZUNG_INSULATION_THICKNESS_OPTIONS = [0, 6, 19, 25, 32] as const;

/** Standard-Armaflex-Dämmstärke (mm) im Heizlast-Rechner. */
export const DEFAULT_HEIZUNG_INSULATION_THICKNESS_MM: (typeof HEIZUNG_INSULATION_THICKNESS_OPTIONS)[number] = 19;

/**
 * Thermodynamische Modellkonstanten der Heizlast-Rechnung — eine Quelle für
 * Berechnung und maschinenlesbare Referenzdatensätze (`/data/heater-catalog.json`).
 */
export const HEIZLAST_CONSTANTS = Object.freeze({
  U_FENSTER,
  U_BLANK,
  K_ARMAFLEX,
  R_OBERFLAECHEN,
  LUFTWAERME_KAPAZIT,
  LUFTWECHSEL_BASIS,
  LUFTWECHSEL_PRO_FENSTER,
  LUFTWECHSEL_ZUSATZ_MAX,
  AUFHEIZZUSCHLAG,
  REFERENZ_AUSSENTEMPERATUR_C,
});

/** Eingaben der Heizlast-Rechnung. Einheiten stehen im Feldnamen. */
export type HeizlastInputs = {
  /** Innenmaße des Fahrzeugs in Metern. */
  vehicle: { length: number; width: number; height: number };
  /** Armaflex-Stärke in Millimetern (0 = ungedämmt). */
  insulationThicknessMm: number;
  /** Ziel-Innentemperatur in °C. */
  tempInsideC: number;
  /** Außentemperatur des Auslegungsfalls in °C. */
  tempOutsideC: number;
  /** Summe der Glasflächen in m². */
  windowAreaM2: number;
  /** Anteil der Innenfläche, der tatsächlich gedämmt ist, in Prozent. */
  insulationCoveragePercent: number;
  /** Aufheizzuschlag aktiv. */
  quickHeat: boolean;
};

export type HeatLoadMetrics = {
  /** Umfassungsfläche inkl. Fenster [m²]. */
  area: number;
  /** Innen volumen [m³]. */
  volume: number;
  /** Luftwechsel [1/h]. */
  airChangeRate: number;
  /** Mittlerer U-Wert der Hülle [W/(m²K)]. */
  U_mix: number;
  /** Temperaturdifferenz [K]. Immer > 0, sonst `ok: false`. */
  deltaT: number;
  /** Transmissionsverlust [W]. */
  Q_trans: number;
  /** Lüftungsverlust [W]. */
  Q_luft: number;
  /** Heizlast inkl. Zuschlag [W]. Immer > 0. */
  Q_total: number;
};

/**
 * Warum keine Heizlast berechnet werden konnte.
 *
 * - `invalid-vehicle-dimensions`: Fahrzeugmaße ergeben kein Volumen/keine Fläche
 *   oder sind keine endlichen Zahlen.
 * - `invalid-inputs`: ein anderer Eingabewert ist keine verwertbare Zahl
 *   (`NaN`, ±Infinity, falscher Typ) oder die Rechnung lief aus dem
 *   darstellbaren Bereich. Nachlesen: `isFiniteNumber` und `areMetricsUsable`.
 * - `no-heating-demand`: ΔT ≤ 0 — außen ist es nicht kälter als innen, eine
 *   Heizung muss dann nichts leisten. Das ist ein gültiger physikalischer Fall,
 *   kein Fehler, und wird von der UI entsprechend formuliert.
 */
export type HeizlastReason = 'invalid-vehicle-dimensions' | 'invalid-inputs' | 'no-heating-demand';

export type HeatLoadOutcome = ({ ok: true } & HeatLoadMetrics) | { ok: false; reason: HeizlastReason };

/** Gesamturteil inkl. der Referenzlast beim Extremwert von −10 °C. */
export type HeizlastAssessment =
  | { ok: true; metrics: HeatLoadMetrics; referenceLoadAtMinus10C: number }
  | { ok: false; reason: HeizlastReason };

const isPositiveFinite = (value: number): boolean => Number.isFinite(value) && value > 0;

/**
 * Zahl, die sich rechnen lässt: echter `number`, nicht `NaN`, nicht ±Infinity.
 *
 * Die Typen der Schnittstelle versprechen das bereits — `assessHeizlast` und die
 * Seite sind die einzigen Aufrufer, und beide prüfen vorher. Verlassen darf sich
 * die Bibliothek darauf nicht: `Math.min(NaN, 100)` ist `NaN`, und dieser Wert
 * wanderte bisher bis in `Q_total` durch, während die Funktion `ok: true`
 * meldete. Befund 2026-12-16 (Nachbesserung zu Befund HEIZ-002).
 */
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Eingaben, die endliche Zahlen sein müssen (Fahrzeugmaße prüfen weiter oben). */
const NUMERIC_INPUTS = [
  'insulationThicknessMm',
  'tempInsideC',
  'tempOutsideC',
  'windowAreaM2',
  'insulationCoveragePercent',
] as const;

/** Ergebnisfelder, die endlich sein müssen, damit `ok: true` gelten darf. */
const METRIC_FIELDS = [
  'area',
  'volume',
  'airChangeRate',
  'U_mix',
  'deltaT',
  'Q_trans',
  'Q_luft',
  'Q_total',
] as const;

/**
 * Zweitprüfung am Ergebnis. Die Eingaben sind endlich, aber das schützt nicht
 * vor Überlauf: `0.34 · Volumen · Luftwechsel · ΔT` wird bei Fahrzeugmaßen in
 * planetaren Dimensionen `Infinity`. Ein `ok: true` mit nicht endlicher Zahl
 * wäre dieselbe erfundene Aussage wie der ehemalige 1-W-Sentinel — nur in die
 * andere Richtung.
 */
function areMetricsUsable(metrics: HeatLoadMetrics): boolean {
  return (
    METRIC_FIELDS.every((field) => Number.isFinite(metrics[field])) &&
    metrics.deltaT > 0 &&
    metrics.Q_total > 0
  );
}

/**
 * Einzelne Heizlast für einen Satz Eingaben.
 *
 * Die Seite prüft ihre Felder zuerst (`components/rechner/inputBounds.ts`), die
 * Funktion verlässt sich darauf aber nicht: sie lehnt jede nicht verwertbare
 * Zahl selbst ab und liefert `ok: true` nur mit durchgehend endlichen
 * Ergebniswerten. Endliche, aber unsinnige Werte (Fensterfläche über der
 * Hüllfläche, Abdeckungsgrad über 100 %) werden geklemmt — das ist dokumentiert
 * und getestet.
 */
export function calculateThermodynamics(params: HeizlastInputs): HeatLoadOutcome {
  // Laufzeitprüfung am Objekt selbst: die Signatur verspricht `HeizlastInputs`,
  // ein Aufrufer aus JS (oder ein halb gefülltes Formular) liefert aber auch
  // `undefined` oder ein Objekt ohne `vehicle`.
  if (
    typeof params !== 'object' ||
    params === null ||
    typeof params.vehicle !== 'object' ||
    params.vehicle === null
  ) {
    return { ok: false, reason: 'invalid-inputs' };
  }

  const {
    vehicle,
    insulationThicknessMm,
    tempInsideC,
    tempOutsideC,
    windowAreaM2,
    insulationCoveragePercent,
  } = params;

  const { length: l, width: w, height: h } = vehicle;
  if (![l, w, h].every(isFiniteNumber)) return { ok: false, reason: 'invalid-vehicle-dimensions' };

  const volume = l * w * h;
  const calcArea = 2 * (l * h + w * h + l * w);
  if (!isPositiveFinite(volume) || !isPositiveFinite(calcArea)) {
    return { ok: false, reason: 'invalid-vehicle-dimensions' };
  }

  // Alle übrigen Zahlen vor der ersten Verwendung prüfen — vorher erreichte ein
  // `NaN` in `windowAreaM2` oder `insulationCoveragePercent` die Ausgabe, weil
  // `Math.max(0, Math.min(NaN, …))` eben `NaN` ist, nicht 0.
  if (!NUMERIC_INPUTS.every((key) => isFiniteNumber(params[key])) || typeof params.quickHeat !== 'boolean') {
    return { ok: false, reason: 'invalid-inputs' };
  }

  const deltaT = tempInsideC - tempOutsideC;
  if (!Number.isFinite(deltaT)) return { ok: false, reason: 'invalid-inputs' };
  // Der Kern des Befunds: statt 0 (und damit dem erfundenen 1 W der Vorgängerin)
  // gibt es hier ein begründetes Nein.
  if (deltaT <= 0) return { ok: false, reason: 'no-heating-demand' };

  // Endliche, aber unsinnige Werte bleiben wie bisher geklemmt — die Klemme ist
  // dokumentiertes Verhalten und durch Tests gedeckt (Fensterfläche ≤ Hüllfläche,
  // Abdeckungsgrad 0–100). Abgelehnt werden nur nicht verwertbare Zahlen.
  const windowArea = Math.max(0, Math.min(windowAreaM2, calcArea));
  const coverage = Math.max(0, Math.min(insulationCoveragePercent, 100));

  const insulatedArea = (calcArea - windowArea) * (coverage / 100);
  const blankArea = (calcArea - windowArea) * (1 - coverage / 100);

  // d [mm] → [m], geteilt durch λ; ohne Dämmung bleibt nur der Oberflächen-Widerstand.
  const thicknessMetres = insulationThicknessMm > 0 ? insulationThicknessMm / 1000 : 0;
  const rInsulation = thicknessMetres > 0 ? thicknessMetres / K_ARMAFLEX : 0;
  const uInsulated = 1 / (R_OBERFLAECHEN + rInsulation);

  const lossPerKelvin = U_FENSTER * windowArea + uInsulated * insulatedArea + U_BLANK * blankArea;
  const qTrans = lossPerKelvin * deltaT;

  const airChangeRate =
    LUFTWECHSEL_BASIS + Math.min(LUFTWECHSEL_ZUSATZ_MAX, windowArea * LUFTWECHSEL_PRO_FENSTER);
  const qLuft = LUFTWAERME_KAPAZIT * volume * airChangeRate * deltaT;

  const buffer = params.quickHeat ? AUFHEIZZUSCHLAG : 1;
  const qTotal = (qTrans + qLuft) * buffer;

  const metrics: HeatLoadMetrics = {
    area: calcArea,
    volume,
    airChangeRate,
    U_mix: lossPerKelvin / calcArea,
    deltaT,
    Q_trans: qTrans,
    Q_luft: qLuft,
    Q_total: qTotal,
  };

  // Letzte Stufe des Contracts: `ok: true` gibt es ausschließlich mit lauter
  // endlichen, sinnvollen Zahlen.
  if (!areMetricsUsable(metrics)) return { ok: false, reason: 'invalid-inputs' };

  return { ok: true, ...metrics };
}

/**
 * Auslegungsurteil: Heizlast am Eingabewert plus die Referenzlast bei −10 °C.
 *
 * Die Referenzlast sitzt in derselben Fahrzeughülle und ist deshalb gegen
 * dieselben Maß-Fehler abgesichert; ihr ΔT ist bei jedem zulässigen
 * Zielwert > 0, weil `HEIZUNG_BOUNDS.tempInsideC.min` über −10 °C liegt.
 * Scheitert sie dennoch, gibt es kein Ergebnis — ein stiller Rückfall auf die
 * Hauptlast wäre genau der Default-Pfad, den AGENTS.md §5 (Regel M) verbietet.
 */
export function assessHeizlast(inputs: HeizlastInputs): HeizlastAssessment {
  const main = calculateThermodynamics(inputs);
  if (!main.ok) return main;

  const reference = calculateThermodynamics({
    ...inputs,
    tempOutsideC: REFERENZ_AUSSENTEMPERATUR_C,
  });
  if (!reference.ok) return reference;

  const { ok: _ok, ...metrics } = main;
  return { ok: true, metrics, referenceLoadAtMinus10C: reference.Q_total };
}
