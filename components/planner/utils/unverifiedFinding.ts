import type { ValidationWarning } from '../hooks/useLiveValidation';

/**
 * Befunde, die keine Verletzung melden, sondern eine **Lücke**: Sie sagen
 * „nicht geprüft“, nicht „kaputt“. Für sie ist die Folge-Zeile der Kategorie
 * falsch — der Prüfbericht zeigte bei „AC-Schutzorgan ohne Datenblatt“ und
 * „MPPT-Eingangsspannung nicht angegeben“ die Zeile „Folge: Reichweite,
 * Ladezeit oder Leistung können schlechter sein als erwartet.“ (Kategorie
 * `estimation`). Das ist die Folge eines falsch geschätzten Verbrauchs, nicht
 * die einer fehlenden Eingabe; die echte Folge ist, dass der Plan den Punkt
 * nicht bewertet hat — und das darf er nicht als „in Ordnung“ aussehen lassen
 * (Regel M: fehlende Eingabe ⇒ UNKNOWN, niemals PASS).
 *
 * Bewusst eine benannte Liste statt einer Muster-Heuristik: „missing-“
 * (Sicherung/FI fehlt) ist ein DEFEKT und behält seine Sicherheits-Folge,
 * „…-missing-…“ (Datenblattwert fehlt) dagegen ist eine Lücke.
 */
const UNVERIFIED_WARNING_PREFIXES = [
  'mixed-voltage-unknown',
  'solar-voc-window-unknown',
  'solar-voc-missing',
  'solar-voc-uncomputable',
  'solar-isc-limit-unknown',
  'solar-topology-ambiguous',
  'ac-descriptor-assumed',
  'ac-protection-not-modeled',
  'ac-breaking-capacity-reach',
  'ac-missing-input-',
  'sc-bank-unknown',
  'sc-fuse-type-unknown',
  'battery-bank-missing-counts-',
];

export function isUnverifiedFinding(warning: ValidationWarning): boolean {
  // Engine-Befunde tragen die Aussage »nicht entscheidbar« ausdrücklich mit
  // sich (`unverified`); die Präfixliste bleibt für die Altbefunde, deren
  // Semantik an ihrer ID hing.
  return (
    warning.unverified === true || UNVERIFIED_WARNING_PREFIXES.some((prefix) => warning.id.startsWith(prefix))
  );
}
