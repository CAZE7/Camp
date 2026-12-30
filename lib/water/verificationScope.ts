/**
 * Einheitliche, nutzerverständliche Beschreibung des Prüfumfangs im Wassermodus.
 *
 * Alle Wasser-Oberflächen (Canvas-Leerzustand, Hilfe-Drawer, Stücklisten-Dialog,
 * Export-Snapshot, Forum-Markdown und Druckbericht) beziehen ihren Hinweistext
 * aus dieser Quelle, damit nirgends widersprüchliche „nicht geprüft“-Hinweise
 * neben aktiven Live-Befunden aus `verifyWaterPlan` stehen.
 *
 * Bewusst ohne interne Rule-IDs (deutscher Klartext-Vertrag).
 */

/** Kompakte Fassung für Dialoge, Statuskarten, Hilfe-Footer und Forum-Markdown. */
export const WATER_VERIFICATION_SCOPE_SHORT =
  'Live-Plausibilitätsprüfung aktiv (Reihenfolge, Tankverhältnis, Querschnitte, Boiler-Druck, Warmwassertrennung und Frostschutz). Trinkwasserhygiene und Herstellervorgaben bleiben deine Verantwortung.';

/** Ausführliche Fassung für den leeren Wasser-Canvas. */
export const WATER_VERIFICATION_SCOPE_LONG =
  'Der Planer prüft live Reihenfolge (Vorfilter, Druckausgleichsgefäß), Tankverhältnis, Schlauch- und Rohrquerschnitte, Boiler-Betriebsdruck, Warmwassertrennung und Frostschutz. Trinkwasserhygiene, tatsächlicher Durchfluss und Herstellervorgaben bleiben deine Verantwortung.';

/** Fußzeilen-Hinweis im gedruckten Wasser-Planungsbericht. */
export const WATER_PRINT_DISCLAIMER =
  'Dieser Bericht ist eine Planungsübersicht für das Wasser-Gewerk mit automatischer Plausibilitätsprüfung (Reihenfolge, Tankverhältnis, Querschnitte, Boiler-Druck, Warmwassertrennung und Frostschutz). Er ersetzt keine fachgerechte Auslegung nach Herstellervorgaben und keine Trinkwasserhygiene-Prüfung.';

/** Bildunterschrift der Wasserplan-Übersicht im Druckbericht. */
export const WATER_PRINT_PLAN_SCOPE_NOTE =
  'Übersicht der geplanten Wasserinstallation mit automatischer Hydraulik- und Frostschutz-Plausibilitätsprüfung (Herstellervorgaben und Trinkwasserhygiene eigenverantwortlich prüfen).';
