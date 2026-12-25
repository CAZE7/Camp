/**
 * Freigabe der GA4-Datenverarbeitung für die öffentliche Auslieferung.
 *
 * Die Aufbewahrungsfrist ist eine Einstellung der konkreten GA4-Property und
 * die rechtliche Prüfung ist eine Freigabe des Betreibers. Beides darf nicht
 * erfunden oder aus einem Beispiel übernommen werden. Bis beide Angaben
 * vorliegen, bleibt GA4 auf der Live-Domain deaktiviert; der Deploy-Wächter
 * `scripts/ci/verifyPrivacyNotice.ts` lässt den explizit deaktivierten Zustand
 * (`null`/`false` ohne Platzhalter) mit Warnung durch und stoppt mit
 * `PRIVACY_NOTICE_GATE=block` bei Platzhaltern oder Teil-/Fehlkonfiguration.
 */

export type Ga4PrivacyConfig = {
  /** Eingestellte Aufbewahrungsfrist der GA4-Property in Monaten. */
  readonly retentionMonths: number | null;
  /** Datenschutzerklärung und GA4-Einstellung wurden rechtlich freigegeben. */
  readonly legallyReviewed: boolean;
};

/**
 * Operatorangaben. Bewusst `null`/`false`: Ohne echten Wert aus der Property
 * darf das Tag nicht aktiv werden. Kein stiller Default und keine erfundene
 * Frist.
 */
export const GA4_PRIVACY_CONFIG: Ga4PrivacyConfig = {
  retentionMonths: null,
  legallyReviewed: false,
};

/** Sind die beiden Freigaben vollständig und plausibel eingetragen? */
export function isGa4ReleaseConfigured(config: Ga4PrivacyConfig = GA4_PRIVACY_CONFIG): boolean {
  return (
    config.legallyReviewed &&
    typeof config.retentionMonths === 'number' &&
    Number.isInteger(config.retentionMonths) &&
    config.retentionMonths > 0
  );
}

/** Ehrlicher Datenschutztext — auch im noch nicht freigegebenen Zustand. */
export function ga4RetentionText(config: Ga4PrivacyConfig = GA4_PRIVACY_CONFIG): string {
  if (!isGa4ReleaseConfigured(config)) {
    return 'Die konkrete Aufbewahrungsfrist ist noch nicht freigegeben. Google Analytics wird auf der Live-Domain erst aktiviert, wenn die Einstellung der Property eingetragen und dieser Abschnitt rechtlich geprüft ist.';
  }
  return `Die Aufbewahrungsfrist für Nutzer- und Ereignisdaten beträgt ${config.retentionMonths} Monate.`;
}
