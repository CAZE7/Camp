/**
 * Routing-Diagnostic: Öffentliche API.
 *
 * Zentrale Exportstelle für das Diagnose-Modul (Session, Snapshot, Evaluation
 * und Vergleich). Instrumentierungs-Hooks werden direkt aus `./hooks`
 * (`lib/routing/diagnostic/hooks.ts`) importiert.
 *
 * Die Diagnose ist standardmäßig DEAKTIVIERT und hat im Normalbetrieb keine
 * Seiteneffekte. Nur bei expliziter Aktivierung (`enableRoutingDiagnostics()`)
 * werden Snapshots erfasst und Metriken berechnet.
 */

// ── Typen ───────────────────────────────────────────────────────────────────

export type {
  DiagnosticStateId,
  DiagnosticStateSnapshot,
  RoutingMetrics,
  RoutingDiagnosticExport,
} from './types';

export { DIAGNOSTIC_SCHEMA_VERSION } from './types';

// ── Metriken ────────────────────────────────────────────────────────────────

export { evaluateRoutingSnapshot } from './metrics';

// ── Vergleich ───────────────────────────────────────────────────────────────

export { compareRoutingSnapshots } from './compare';

// ── Session ─────────────────────────────────────────────────────────────────

export { RoutingDiagnosticSession, createDiagnosticSession, clearDiagnosticSessions } from './session';

// ── Aktivierung ─────────────────────────────────────────────────────────────

let diagnosticsEnabled = false;

/**
 * Aktiviert die Routing-Diagnose. Nur nach diesem Aufruf werden Snapshots
 * an den Instrumentierungs-Hooks erfasst.
 */
export function enableRoutingDiagnostics(enabled: boolean = true): void {
  diagnosticsEnabled = enabled;
}

/**
 * Prüft, ob die Routing-Diagnose aktiviert ist.
 */
export function isRoutingDiagnosticsEnabled(): boolean {
  return diagnosticsEnabled;
}

// ── Aktive Session (Instrumentierungs-Hook) ─────────────────────────────────

import type { RoutingDiagnosticSession } from './session';

let currentSession: RoutingDiagnosticSession | null = null;

/**
 * Setzt die aktive Diagnose-Session. Von den Instrumentierungs-Hooks in
 * `routeAll.ts` und `cableRouteStore.ts` aufgerufen.
 */
export function setActiveDiagnosticSession(session: RoutingDiagnosticSession | null): void {
  currentSession = session;
}

/**
 * Gibt die aktive Diagnose-Session zurück, falls vorhanden und aktiviert.
 */
export function getActiveDiagnosticSession(): RoutingDiagnosticSession | null {
  if (!diagnosticsEnabled) return null;
  return currentSession;
}
