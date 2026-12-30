/**
 * components/rechner/inputBounds.ts — erlaubte Bereiche der Rechner-Felder.
 *
 * `DecimalInput` erzwingt `type="text"` (Komma-Fix, siehe dort). Ein HTML-`max`
 * wirkt in einem Textfeld nicht — es war damit reine Dekoration. Audit
 * 2026-11-02, gemessen auf der Live-Seite: 840 autarke Tage (Feld sagt
 * `max="14"`) ergaben kommentarlos „EMPFOHLENE NENNKAPAZITÄT 77780 Ah", ein
 * Panel mit 30.000 Wp (`max="600"`) „Erwarteter Ladestrom 1666,7 A".
 *
 * Diese Datei ist die **eine** Quelle: dieselben Werte stehen am Feld und in
 * der Prüfung, damit sie nicht auseinanderlaufen können.
 */

export type InputBounds = { readonly min: number; readonly max: number };

export const BATTERY_BOUNDS = {
  energyWh: { min: 1, max: 20_000 },
  autonomyDays: { min: 0.5, max: 14 },
  reservePercent: { min: 0, max: 50 },
} as const satisfies Record<string, InputBounds>;

export const SOLAR_BOUNDS = {
  energyWh: { min: 1, max: 20_000 },
  yieldKwhPerKwpDay: { min: 0.1, max: 8 },
  panelWatts: { min: 5, max: 600 },
  deratePercent: { min: 0, max: 70 },
} as const satisfies Record<string, InputBounds>;

/** Feldgrenzen des Kabelquerschnitt-Rechners; HTML-Attribute allein wirken nicht. */
export const CABLE_SIZING_BOUNDS = {
  currentA: { min: 0.1, max: 500 },
  lengthM: { min: 0.1, max: 100 },
} as const satisfies Record<string, InputBounds>;

/** Feldgrenzen des Spannungsfall-Rechners; HTML-Attribute allein wirken nicht. */
export const VOLTAGE_DROP_BOUNDS = {
  currentA: { min: 0.1, max: 500 },
  lengthM: { min: 0.1, max: 100 },
} as const satisfies Record<string, InputBounds>;

/** Feldgrenzen des Wechselrichter-Rechners (Leistung und Anlauffaktor). */
export const INVERTER_BOUNDS = {
  watts: { min: 1, max: 10_000 },
  surgeMultiplier: { min: 1, max: 10 },
} as const satisfies Record<string, InputBounds>;

/**
 * `/tools/heizung/` — dieselben Grenzen, die dort an Feld und Regler stehen.
 *
 * Nachzieh-Audit 2026-12-15: die Seite trug `min`/`max` an ihren
 * `DecimalInput`s, die dort wirkungslos sind (siehe Kopf dieser Datei). Damit
 * war der Bereich nur Dekoration — `Außen 15 °C` bei `Innen 5 °C` ergab eine
 * Heizlast von „1 W". Die Grenzen sind jetzt geprüft, nicht nur beschriftet.
 *
 * `insulationCoveragePercent` umfasst 0–100, weil das Freitextfeld 0 zulässt
 * (ungedämmter Ausgangszustand ist eine legitime Frage); der Regler darunter
 * beginnt bewusst bei 50, weil er eine Empfehlung justiert, nicht modelliert.
 */
export const HEIZUNG_BOUNDS = {
  tempInsideC: { min: 5, max: 30 },
  tempOutsideC: { min: -30, max: 15 },
  windowAreaM2: { min: 0, max: 5 },
  insulationCoveragePercent: { min: 0, max: 100 },
} as const satisfies Record<string, InputBounds>;

/**
 * Text → endliche Zahl, sonst `null`. Leer ist `null`, nicht 0.
 *
 * Der Vorgänger war `Number(e.target.value) || 0`: „5,5" wurde nach
 * `DecimalInput`-Normalisierung zu 5.5, „abc" und „" wurden zu 0 — und 0 ist
 * bei Temperaturen ein Eingabewert, nicht „nicht angegeben".
 */
export function parseDecimal(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/**
 * Liest eine Zahl aus einem Rechner-Eingabefeld (inkl. deutschem Dezimalkomma).
 * Leer oder nicht-endlich liefert `null`, nie 0.
 */
export function parseCalculatorInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

export function isWithinBounds(value: number, { min, max }: InputBounds): boolean {
  return value >= min && value <= max;
}

/**
 * Deutsche Bereichsmeldung aus denselben Zahlen, die am Feld stehen.
 * `unit` wird mit Leerzeichen angehängt, `percent` liest sich auf Deutsch
 * „zwischen 0 und 50 %" statt „0 Wh und 50 %".
 */
export function rangeMessage(label: string, { min, max }: InputBounds, unit = ''): string {
  return `${label} liegt ${boundsPhrase({ min, max }, unit)}.`;
}

/** „zwischen 0 und 5 %" — der gemeinsame Kern beider Meldungen. */
function boundsPhrase({ min, max }: InputBounds, unit = ''): string {
  const fmt = (n: number) => n.toLocaleString('de-DE');
  const suffix = unit ? ` ${unit}` : '';
  return `zwischen ${fmt(min)} und ${fmt(max)}${suffix}`;
}

/**
 * Problem eines Freitext-Zahlenfeldes, oder `null`.
 *
 * Eine Funktion, weil Feld-Beschriftung und Rechenprüfung sonst auseinander-
 * laufen können — genau der Befund vom 2026-11-02. Leer oder „abc" ist hier ein
 * eigener Fall und **nicht** die 0: bei Temperaturen wäre 0 ein gültiger Wert.
 */
export function fieldIssue(raw: string, label: string, bounds: InputBounds, unit = ''): string | null {
  const parsed = parseDecimal(raw);
  if (parsed === null) return `${label} braucht eine Zahl ${boundsPhrase(bounds, unit)}.`;
  if (!isWithinBounds(parsed, bounds)) return rangeMessage(label, bounds, unit);
  return null;
}

/**
 * Problem eines Rechner-Eingabefeldes (inkl. deutschem Dezimalkomma), oder `undefined`.
 * Liefert direkt den Text für das Inline-`error`-Prop von `CalculatorField`.
 */
export function calculatorFieldError(
  raw: string,
  label: string,
  bounds: InputBounds,
  unit = ''
): string | undefined {
  const parsed = parseCalculatorInput(raw);
  if (parsed === null) return `${label} braucht eine Zahl ${boundsPhrase(bounds, unit)}.`;
  if (!isWithinBounds(parsed, bounds)) return rangeMessage(label, bounds, unit);
  return undefined;
}

/**
 * Kurzstatus für `CalculatorResultPanel` (`role="status"`): bei genau einem
 * Fehler dessen Wortlaut, bei mehreren ungültigen Feldern eine knappe
 * Zusammenfassung mit Verweis auf die feldbezogenen Meldungen.
 */
export function summarizeFieldErrors(errors: readonly (string | undefined)[]): string | undefined {
  const active = errors.filter((message): message is string => message !== undefined);
  if (active.length === 0) return undefined;
  return active.length === 1
    ? active[0]
    : 'Mehrere Eingaben sind ungültig — Hinweise stehen direkt unter den markierten Feldern.';
}
