/**
 * lib/voltageFormat.ts — Gemeinsame Formatierungshelfer für Systemspannungen
 * und zulässige 3-%-Spannungsfälle.
 *
 * Alle Ausgaben leiten sich aus `SYSTEM_VOLTAGES` und `allowedVoltageDropFor`
 * (`lib/cableSizing.ts`) ab, damit SEO-Texte, strukturierte Daten, `llms.txt`
 * und der Planer-Export nie von den unterstützten Bordnetzspannungen wegdriften.
 */

import { SYSTEM_VOLTAGES, allowedVoltageDropFor } from './cableSizing';

/** Formatiert Systemspannungen als lesbare Liste (`12 V, 24 V und 48 V`). */
export function formatVoltageList(
  voltages: readonly number[] = SYSTEM_VOLTAGES,
  conjunction: 'und' | 'oder' = 'und'
): string {
  if (voltages.length === 0) return '';
  if (voltages.length === 1) return `${voltages[0]} V`;
  const head = voltages
    .slice(0, -1)
    .map((voltage) => `${voltage} V`)
    .join(', ');
  return `${head} ${conjunction} ${voltages[voltages.length - 1]} V`;
}

/** Formatiert Systemspannungen kompakt mit einmaliger Einheit (`12, 24 und 48 V`). */
export function formatCompactVoltageList(
  voltages: readonly number[] = SYSTEM_VOLTAGES,
  conjunction: 'und' | 'oder' = 'und'
): string {
  if (voltages.length === 0) return '';
  if (voltages.length === 1) return `${voltages[0]} V`;
  const head = voltages.slice(0, -1).join(', ');
  return `${head} ${conjunction} ${voltages[voltages.length - 1]} V`;
}

/** Formatiert Systemspannungen als gekoppelte Vorsilbe (`12-V-, 24-V- und 48-V-`). */
export function formatHyphenatedVoltageList(
  voltages: readonly number[] = SYSTEM_VOLTAGES,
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

/** Formatiert Systemspannungen kompakt mit Schrägstrich (`12V/24V/48V`). */
export function formatSlashVoltageList(voltages: readonly number[] = SYSTEM_VOLTAGES): string {
  return voltages.map((voltage) => `${voltage}V`).join('/');
}

/**
 * Formatiert die zulässigen 3-%-Spannungsfälle je Systemspannung aus
 * `allowedVoltageDropFor` (`0,36 V bei 12 V, 0,72 V bei 24 V, 1,44 V bei 48 V`).
 */
export function formatAllowedVoltageDropList(voltages: readonly number[] = SYSTEM_VOLTAGES): string {
  return voltages
    .map((voltage) => {
      const dropV = allowedVoltageDropFor(voltage).toFixed(2).replace('.', ',');
      return `${dropV} V bei ${voltage} V`;
    })
    .join(', ');
}
