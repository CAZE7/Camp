/**
 * lib/materials.ts — EINE Quelle für die Kupfer-Kennwerte des Modells.
 *
 * Vorher standen die beiden Leitfähigkeits-Schreibweisen an fünf Stellen im
 * Code (electrical.ts, autoWire/primitives.ts, shortCircuit.ts,
 * edges/utils/voltageDrop.ts, acProtection.ts) — teils als κ = 58,
 * teils als ρ = 0,0175. Beide sind derselbe Werkstoff bei **20 °C**:
 *
 *     ρ(1/κ) = 1 / 58 = 0,017241 Ω·mm²/m  ≈  0,0175
 *
 * **Temperatur (AUDIT ELE-010, vereinheitlicht auf 70 °C):**
 * Kupfer steigt mit α₂₀ = 0,00393 1/K; bei betriebswarmen 70 °C
 * (Grenzleitertemperatur PVC-isolierter Leitungen) liegt ρ rund 20 % höher als
 * bei 20 °C (1 + 0,00393·50 = 1,1965 ⇒ ρ(70 °C) = 0,02093875 Ω·mm²/m,
 * κ(70 °C) ≈ 47,76 m/(Ω·mm²)).
 *
 * - **Spannungsfall & Querschnittsbemessung (alle Module einheitlich 70 °C):**
 *   `lib/electrical.ts`, `lib/cableSizing.ts`, `lib/autoWire/primitives.ts`,
 *   `components/edges/utils/voltageDrop.ts` und `lib/verify/physics.ts` rechnen
 *   gemeinsam mit `COPPER_CONDUCTIVITY_70C_MS_PER_MM2` bzw. `ρ(70 °C)`.
 * - **Kurzschluss- & Schleifenimpedanz (konservativ kalt, 20 °C):**
 *   `COPPER_CONDUCTIVITY_MS_PER_MM2` (58 m/(Ω·mm²)) und
 *   `COPPER_RESISTIVITY_OHM_MM2_PER_M` (0,0175 Ω·mm²/m) gelten ausschließlich
 *   für die konservative Kaltleiter-Kurzschlussrechnung (`lib/shortCircuit.ts`):
 *   kalter Leiter ⇒ kleinerer Widerstand ⇒ größerer maximaler Kurzschlussstrom
 *   Ik (konservativ für das Abschaltvermögen).
 */

/**
 * Leitfähigkeit κ von Kupfer bei 20 °C in m/(Ω·mm²).
 * Ausschließlich für die konservative Kaltleiter-Kurzschlussrechnung (`lib/shortCircuit.ts`).
 */
export const COPPER_CONDUCTIVITY_MS_PER_MM2 = 58;

/**
 * Spezifischer Widerstand ρ von Kupfer bei 20 °C in Ω·mm²/m.
 *
 * Der Verlegepraxis-Wert 0,0175 (≈ 1,5 % über dem Kehrwert von κ = 58).
 * Bewusst beibehalten: Alle Tabellenwerte und Normzitate der Branche sind
 * auf 0,0175 bezogen, und der Kurzschluss-Strang rechnet damit auf der
 * sicheren Seite.
 */
export const COPPER_RESISTIVITY_OHM_MM2_PER_M = 0.0175;

/**
 * Temperaturkoeffizient von Kupfer in 1/K (lineare Näherung, 0…100 °C).
 * Gemeinsame Quelle für temperaturabhängige Widerstandsrechnungen
 * (`lib/verify/physics.ts` sowie die 70-°C-Betriebswerte unten).
 */
export const COPPER_TEMPERATURE_COEFFICIENT_PER_K = 0.00393;

/**
 * Konservative Leiter-Betriebstemperatur für die Spannungsfallrechnung in °C
 * (Grenzleitertemperatur PVC-isolierter Leitungen).
 */
export const COPPER_OPERATING_TEMPERATURE_C = 70;

/**
 * Spezifischer Widerstand ρ(70 °C) von Kupfer in Ω·mm²/m:
 * ρ(70 °C) = ρ₂₀ · [1 + α₂₀ · (70 − 20)] = 0,0175 · 1,1965 = 0,02093875 Ω·mm²/m.
 */
export const COPPER_RESISTIVITY_70C_OHM_MM2_PER_M =
  COPPER_RESISTIVITY_OHM_MM2_PER_M *
  (1 + COPPER_TEMPERATURE_COEFFICIENT_PER_K * (COPPER_OPERATING_TEMPERATURE_C - 20));

/**
 * Leitfähigkeit κ(70 °C) von Kupfer in m/(Ω·mm²) — exakter Kehrwert von ρ(70 °C).
 * Gemeinsame Basis für alle Spannungsfall- und Querschnittsmodule:
 * `lib/electrical.ts`, `lib/cableSizing.ts`, AutoWire (`lib/autoWire/primitives.ts`),
 * Live-Anzeige (`components/edges/utils/voltageDrop.ts`) und Verifikation (`lib/verify/powerPath.ts`).
 */
export const COPPER_CONDUCTIVITY_70C_MS_PER_MM2 = 1 / COPPER_RESISTIVITY_70C_OHM_MM2_PER_M;
