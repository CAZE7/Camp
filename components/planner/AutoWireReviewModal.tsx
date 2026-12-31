/**
 * components/planner/AutoWireReviewModal.tsx — AUTO-WIRE REVIEW DIALOG (Spec #29).
 *
 * Zeigt den Vorschlag von `performAutoWiring`, BEVOR er angewendet wird:
 *
 *   - Anzahl sicherer Verbindungen (neu vorgeschlagen)
 *   - Anzahl vom Automaten geheilter Nutzerkanten (umgehängt)
 *   - Konflikte (Regelverstöße an gepinnten Kanten, Lastgrenze, Spannung …)
 *   - Offene Fragen (Batterietopologie, AC-Quelle)
 *   - Vorher/Nachher je Leitung: Querschnitt, Sicherung, Verlegebedingung und
 *     Begründung aus dem Vorschlag (`lib/autoWire/reviewDiff.ts`)
 *
 * Der Nutzer entscheidet mit drei Buttons:
 *   — »Anwenden«: Vorschlag in den Graphen schreiben (applyAutoWirePreview)
 *   — »Abbrechen«: Vorschlag verwerfen (dismissAutoWirePreview)
 *   — »Nur sichere anwenden«: Kritische Konflikte werden abgewählt; der
 *     sichere Teil wird angewendet. (Diese Version wendet alle nicht-kritischen
 *     Vorschläge an — kritische Befunde bleiben als Meldungen stehen; wir
 *     modifizieren den Vorschlag hier NICHT selbst, weil das eine zweite
 *     Logik-Schicht neben `performAutoWiring` hieße. Statt dessen warnen wir
 *     explizit und empfehlen Abbrechen bei kritischen Konflikten.)
 *
 * Barrierefreiheit: nutzt AccessibleDialog (Fokusfalle, Escape,
 * Fokus-Rückgabe); der Dialog hat `role="dialog"` und eine sichtbare
 * Beschreibung. Kritische Konflikte werden als `role="alert"` angekündigt.
 *
 * Schichten: reine UI-Komponente über dem Store — keine eigenen
 * Graph- oder Routing-Berechnungen.
 */

'use client';

import type React from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import type { PlannerState } from '../../store/slices/types';
import { usePlannerStore } from '../../store/usePlannerStore';
import { selectDomainCapabilities, selectPlannerCapabilities } from '../../store/plannerCapabilities';
import { useRevisionGatedSnapshot } from './hooks/useRevisionGatedSnapshot';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type { AutoWireConflict, AutoWireReport } from '../../lib/autoWire/conflicts';
import {
  autoWireDiffSummary,
  autoWireEdgeDiff,
  type AutoWireDiffStatus,
  type AutoWireEdgeDiff,
  type AutoWireEdgeValues,
} from '../../lib/autoWire/reviewDiff';
import { toPlainGerman } from './utils/plainGerman';

type Summary = {
  safeNew: number;
  healed: number;
  dropped: number;
  warnings: number;
  critical: number;
  questions: number;
};

/** Zählt aus dem Report die für den Nutzer wichtigen Kennzahlen. */
function summarizeReport(report: AutoWireReport, previousEdgeCount: number, nextEdgeCount: number): Summary {
  const byKind = new Map<string, number>();
  for (const conflict of report.conflicts) {
    byKind.set(conflict.kind, (byKind.get(conflict.kind) ?? 0) + 1);
  }
  const critical = report.conflicts.filter((c) => c.severity === 'critical').length;
  const warnings = report.conflicts.filter((c) => c.severity !== 'critical').length;
  const healed = byKind.get('healed-user-edge') ?? 0;
  const dropped = byKind.get('dropped-user-edge') ?? 0;
  // „Neue sichere Verbindungen": Der Zuwachs an Kanten abzüglich der geheilten/
  // entfernten Kanten — die Zahlen, die der Nutzer unmittelbar auf der
  // Arbeitsfläche als neue Leitungen sieht.
  const delta = nextEdgeCount - previousEdgeCount + dropped;
  const safeNew = Math.max(0, delta);
  return {
    safeNew,
    healed,
    dropped,
    warnings,
    critical,
    questions: report.questions.length,
  };
}

const DIFF_STATUS_LABEL: Readonly<Record<AutoWireDiffStatus, string>> = {
  changed: 'geändert',
  new: 'neu',
  removed: 'entfernt',
  unchanged: 'unverändert',
};

/** Deutsche Zahl ohne `toLocaleString` — stabil in Tests und SSR. */
const decimal = (value: number): string => String(value).replace('.', ',');

const unchangedCountLabel = (count: number, expanded: boolean): string =>
  `${count} unveränderte ${count === 1 ? 'Leitung' : 'Leitungen'} ${expanded ? 'ausblenden' : 'anzeigen'}`;

/** Reine Anzeige der Werte EINER Leitung; keine elektrische Rechnung. */
function EdgeValues({ values }: { values: AutoWireEdgeValues | null }) {
  if (values === null) return <span>—</span>;
  return (
    <ul className="space-y-0.5 break-words">
      <li>Querschnitt: {values.crossSection === null ? '—' : `${decimal(values.crossSection)} mm²`}</li>
      <li>Sicherung: {values.fuseSize === null ? '—' : `${decimal(values.fuseSize)} A`}</li>
      <li>
        Bedingung: {values.conditionLabel}{' '}
        <span className="text-muted-foreground">· {values.assessment}</span>
      </li>
      <li>Stromkreis: {values.domainLabel}</li>
      {!values.valid && (
        <li className="font-semibold" style={{ color: 'var(--warn-critical)' }}>
          Nicht ausführbar
        </li>
      )}
    </ul>
  );
}

/** Desktop-Tabelle (ab `sm:`) und gestapelte Kartenliste (unter `sm:`) für Diff-Zeilen. */
function EdgeDiffList({ rows, labelledBy }: { rows: readonly AutoWireEdgeDiff[]; labelledBy: string }) {
  return (
    <>
      <div
        tabIndex={0}
        role="region"
        aria-labelledby={labelledBy}
        className="mt-2 hidden max-h-64 overflow-auto focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:block"
      >
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="p-1 pr-2 align-top font-semibold">
                Leitung
              </th>
              <th scope="col" className="p-1 pr-2 align-top font-semibold">
                Vorher
              </th>
              <th scope="col" className="p-1 pr-2 align-top font-semibold">
                Nachher
              </th>
              <th scope="col" className="p-1 align-top font-semibold">
                Begründung
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                data-testid="autowire-edge-row"
                data-edge-id={row.id}
                data-status={row.status}
                className="border-b border-border/60 align-top"
              >
                <td className="p-1 pr-2">
                  <strong>{toPlainGerman(row.label)}</strong>
                  <br />
                  <span className="text-muted-foreground">{DIFF_STATUS_LABEL[row.status]}</span>
                </td>
                <td className="p-1 pr-2">
                  <EdgeValues values={row.before} />
                </td>
                <td className="p-1 pr-2">
                  <EdgeValues values={row.after} />
                </td>
                <td className="p-1">
                  <ul className="list-disc space-y-0.5 pl-4">
                    {row.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                    {/* Klartext-Vertrag (tests/e2e/mobile-geometry.spec.ts:853):
                        Der Dialog zeigt keine rohen Regel-IDs. Die ID bleibt
                        maschinenlesbar am Element, der Leser bekommt nur den Grund. */}
                    {row.conflicts.map((conflict) => (
                      <li key={`${conflict.ruleId}-${conflict.message}`} data-rule-id={conflict.ruleId}>
                        {toPlainGerman(conflict.message)}
                      </li>
                    ))}
                  </ul>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="mt-2 space-y-2 sm:hidden" data-testid="autowire-edge-card-list">
        {rows.map((row) => (
          <li
            key={row.id}
            data-testid="autowire-edge-card"
            data-edge-id={row.id}
            data-status={row.status}
            className="min-w-0 rounded border border-border bg-card p-3 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <strong className="min-w-0 flex-1 break-words text-foreground">
                {toPlainGerman(row.label)}
              </strong>
              <span className="shrink-0 rounded border border-border bg-muted/60 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                {DIFF_STATUS_LABEL[row.status]}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-border/60 pt-2">
              <div className="min-w-0">
                <div className="mb-1 text-[11px] font-semibold text-muted-foreground">Vorher</div>
                <EdgeValues values={row.before} />
              </div>
              <div className="min-w-0">
                <div className="mb-1 text-[11px] font-semibold text-muted-foreground">Nachher</div>
                <EdgeValues values={row.after} />
              </div>
            </div>
            {(row.reasons.length > 0 || row.conflicts.length > 0) && (
              <div className="mt-2 border-t border-border/60 pt-2">
                <div className="mb-1 text-[11px] font-semibold text-muted-foreground">Begründung</div>
                <ul className="list-disc space-y-0.5 pl-4 break-words">
                  {row.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                  {row.conflicts.map((conflict) => (
                    <li key={`${conflict.ruleId}-${conflict.message}`} data-rule-id={conflict.ruleId}>
                      {toPlainGerman(conflict.message)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Farb-Töne für Konflikte — nutzt zentrale Warn-Tokens (`--warn-*`) statt
 * Tailwind-Palettenklassen. Siehe lib/designTokens.test.ts D-1.
 */
const SEVERITY_STYLES: Readonly<
  Record<
    AutoWireConflict['severity'],
    {
      ring: string;
      boxStyle: React.CSSProperties;
      icon: React.ElementType;
      label: string;
      toneStyle: React.CSSProperties;
    }
  >
> = {
  critical: {
    ring: 'aw-tone aw-tone--critical',
    boxStyle: {
      background: 'var(--warn-critical-bg)',
      borderColor: 'var(--warn-critical-border)',
      color: 'var(--warn-critical)',
    },
    icon: AlertTriangle,
    label: 'Kritisch',
    toneStyle: { color: 'var(--warn-critical)' },
  },
  warning: {
    ring: 'aw-tone aw-tone--warning',
    boxStyle: {
      background: 'var(--warn-warning-bg)',
      borderColor: 'var(--warn-warning-border)',
      color: 'var(--warn-warning)',
    },
    icon: Wrench,
    label: 'Hinweis',
    toneStyle: { color: 'var(--warn-warning)' },
  },
  info: {
    ring: 'aw-tone aw-tone--info',
    boxStyle: {
      background: 'var(--warn-info-bg)',
      borderColor: 'var(--warn-info-border)',
      color: 'var(--warn-info)',
    },
    icon: CheckCircle2,
    label: 'Info',
    toneStyle: { color: 'var(--warn-info)' },
  },
};

const EMPTY_NODES: PlannerState['nodes'] = [];
const EMPTY_EDGES: PlannerState['edges'] = [];

function readElectricGraph(state: PlannerState) {
  return {
    nodes: state.nodes ?? EMPTY_NODES,
    edges: state.edges ?? EMPTY_EDGES,
  };
}

function selectElectricGraphCountsKey(state: PlannerState): string {
  return `${state.nodes?.length ?? 0}:${state.edges?.length ?? 0}`;
}

type AutoWirePreview = NonNullable<PlannerState['autoWirePreview']>;

export function AutoWireReviewModal() {
  // The preview itself is the source of truth. This also opens the dialog when
  // the lazy-loaded modal mounts after the store action; no timing-sensitive
  // CustomEvent is required. Clean proposals still require explicit approval.
  const preview = usePlannerStore((state) => state.autoWirePreview);
  if (!preview) return null;
  return <AutoWireReviewDialog preview={preview} />;
}

function AutoWireReviewDialog({ preview }: { preview: AutoWirePreview }) {
  // „Vorher" ist der AKTUELLE Plan: Er wird erst mit „Anwenden" überschrieben.
  // Der Dialog ist fokusgefangen — der Vorschlag bleibt bis zur Entscheidung
  // unverändert. Ein Zähler-Vergleich verhindert trotzdem, dass bei einem
  // zwischenzeitlich geänderten Plan falsche Vorher-Werte gezeigt werden.
  const { snapshot: electricGraph } = useRevisionGatedSnapshot(
    'electricalRevision',
    readElectricGraph,
    selectElectricGraphCountsKey
  );
  const currentEdges = electricGraph.edges;
  const currentNodes = electricGraph.nodes;
  const apply = usePlannerStore((state) => state.applyAutoWirePreview);
  const dismiss = usePlannerStore((state) => state.dismissAutoWirePreview);
  const capabilities = usePlannerStore(selectPlannerCapabilities);
  const domainCapabilities = usePlannerStore(selectDomainCapabilities);

  const summary = useMemo(
    () => summarizeReport(preview.report, preview.previousEdgeCount, preview.edges.length),
    [preview]
  );

  // P0-3: Der Vorschlag muss vor der Übernahme erklären, WARUM Querschnitt
  // und Sicherung von der 0,7-Pauschale abweichen — sonst wäre die
  // Verlegebedingung eine unsichtbare Änderung am Plan.
  const conditionedEdges = useMemo(
    () =>
      preview.edges.filter((edge) => {
        const id = edge.data?.installationCondition;
        return typeof id === 'string' && id !== 'reference';
      }).length,
    [preview]
  );

  // P0-Nachlauf: Vorher/Nachher je Leitung. Die Projektion liegt in lib/ und
  // rechnet NICHTS — sie liest nur die Daten beider Kantenmengen und die
  // Konflikte desselben Reports. Keine zweite Fachlogik im Dialog.
  const diff = useMemo(() => {
    const previous = currentEdges ?? [];
    const consistent = previous.length === preview.previousEdgeCount;
    const rows = consistent
      ? autoWireEdgeDiff(
          previous,
          preview.edges,
          [...(currentNodes ?? []), ...preview.nodes],
          preview.report.conflicts
        )
      : [];
    const activeRows = rows.filter((row) => row.status !== 'unchanged');
    const unchangedRows = rows.filter((row) => row.status === 'unchanged');
    return { consistent, rows, activeRows, unchangedRows, summary: autoWireDiffSummary(rows) };
  }, [preview, currentEdges, currentNodes]);

  const hasActiveChanges = Boolean(diff.consistent && diff.activeRows.length > 0);
  const canApply = hasActiveChanges && capabilities.canMutatePlan && domainCapabilities.canAutoWire;
  const defaultShowDiff = Boolean(!diff.consistent || diff.activeRows.length > 0);
  const [syncedPreview, setSyncedPreview] = useState(preview);
  const [showDiff, setShowDiff] = useState(defaultShowDiff);
  const [showUnchanged, setShowUnchanged] = useState(false);

  if (syncedPreview !== preview) {
    setSyncedPreview(preview);
    setShowDiff(defaultShowDiff);
    setShowUnchanged(false);
  }

  const handleApply = () => {
    if (!hasActiveChanges) return;
    const latestState = usePlannerStore.getState();
    if (!selectPlannerCapabilities(latestState).canMutatePlan) return;
    if (!selectDomainCapabilities(latestState).canAutoWire) return;
    apply();
  };
  const handleCancel = () => dismiss();

  const hasCritical = summary.critical > 0;
  const isStale = !diff.consistent;
  const isNoOp = diff.consistent && diff.activeRows.length === 0;
  const isClean = preview.report.conflicts.length === 0 && preview.report.questions.length === 0;
  const footerStatusText = !capabilities.canMutatePlan
    ? 'Schreibgeschützte Ansicht — Änderungen können hier nicht übernommen werden'
    : !domainCapabilities.canAutoWire
      ? 'Nur im Elektrikplan verfügbar — zum Übernehmen in den Elektrikplan wechseln'
      : isStale
        ? 'Der Plan hat sich geändert — bitte Vorschlag verwerfen und neu berechnen'
        : !hasActiveChanges
          ? 'Keine Änderungen zu übernehmen'
          : 'Alle Änderungen lassen sich mit einem Schritt rückgängig machen';

  return (
    <AccessibleDialog
      open
      onClose={handleCancel}
      returnFocusTestId="action-autowire"
      title="Automatisch verbinden — Vorschlag prüfen"
      description="Die automatische Verkabelung hat einen Vorschlag berechnet. Prüfe die Änderungen vor der Übernahme."
      className="min-h-0 max-w-2xl min-w-0"
    >
      <div
        tabIndex={0}
        className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto px-4 py-4 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:px-5"
      >
        {/* Kennzahlen */}
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat icon={Zap} tone={{ color: 'var(--ok)' }} label="Neue Leitungen" value={summary.safeNew} />
          <Stat icon={Wrench} tone={{ color: 'var(--warn-info)' }} label="Geheilt" value={summary.healed} />
          <Stat
            icon={X}
            tone={{ color: 'var(--text-muted, var(--foreground))' }}
            label="Entfernt"
            value={summary.dropped}
          />
          <Stat
            icon={AlertTriangle}
            tone={{ color: hasCritical ? 'var(--warn-critical)' : 'var(--warn-warning)' }}
            label="Konflikte / Fragen"
            value={summary.warnings + summary.critical + summary.questions}
          />
        </dl>

        {/* Hinweis bei veralteter Vorschau — bleibt auch sichtbar, wenn der Diff eingeklappt wird */}
        {isStale && (
          <div
            role="status"
            data-testid="autowire-stale-notice"
            className="aw-section flex items-start gap-2.5 text-sm"
            style={{
              background: 'var(--warn-warning-bg)',
              borderColor: 'var(--warn-warning-border)',
              color: 'var(--warn-warning)',
            }}
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Der Plan hat sich seit der Vorschau geändert. Dieser Vorschlag kann nicht mehr übernommen werden
              — bitte den Vorschlag verwerfen und neu berechnen.
            </p>
          </div>
        )}

        {/* Ruhige Bestätigung bei 0 Änderungen (oder konfliktfreiem Vorschlag) */}
        {isNoOp && isClean && (
          <div
            role="status"
            data-testid="autowire-noop-notice"
            className="aw-section flex items-start gap-2.5 text-sm"
            style={{
              background: 'color-mix(in srgb, var(--ok) 12%, var(--surface-panel, white))',
              borderColor: 'color-mix(in srgb, var(--ok) 50%, transparent)',
              color: 'var(--ok)',
            }}
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              {diff.unchangedRows.length > 0
                ? 'Der Plan ist bereits vollständig verbunden — keine Änderungen erforderlich. Bestehende Leitungen bleiben unverändert.'
                : 'Der Plan enthält keine neuen oder geänderten Leitungen — keine Änderungen erforderlich.'}
            </p>
          </div>
        )}

        {isNoOp && !isClean && (
          <div
            role="status"
            data-testid="autowire-noop-notice"
            className="aw-section border-border bg-muted/40 text-xs text-muted-foreground"
          >
            Keine Änderungen an den Leitungen erforderlich — der Vorschlag entspricht dem aktuellen Plan.
          </div>
        )}

        {conditionedEdges > 0 && (
          <p className="aw-section border-border text-xs" data-testid="autowire-condition-note">
            <strong>{conditionedEdges} Leitung(en) mit eigener Verlegebedingung:</strong> Querschnitt und
            Sicherung wurden gegen die eigene zulässige Strombelastbarkeit aus Temperatur, Bündelung oder
            Datenblatt dimensioniert, nicht gegen die 0,7-Pauschale. Ungültige Angaben werden im Plan als
            „nicht ausführbar" markiert. Grundlage: hinterlegte Tabellenwerte für Verlegebedingungen — keine
            normgeprüfte Auslegung.
          </p>
        )}

        {/* P0-Nachlauf: Vorher/Nachher je Leitung mit Begründung. */}
        <section className="aw-section border-border bg-muted/20">
          <button
            type="button"
            onClick={() => setShowDiff((value) => !value)}
            aria-expanded={showDiff}
            aria-controls="aw-diff-body"
            className="flex w-full items-center justify-between gap-2 text-left font-semibold"
          >
            <span id="aw-diff-heading">Änderungen je Leitung</span>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
              {isNoOp && diff.unchangedRows.length > 0
                ? unchangedCountLabel(diff.unchangedRows.length, showDiff)
                : isStale
                  ? 'Vorschau veraltet'
                  : diff.summary}
              {showDiff ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
            </span>
          </button>
          {isNoOp && !showDiff && diff.unchangedRows.length > 0 && (
            <p className="mt-2 border-t border-border/60 pt-2 text-xs text-muted-foreground">
              Keine Änderungen an Querschnitt, Sicherung oder Verlegebedingung. Alle Werte basieren auf den
              hinterlegten Tabellenwerten.
            </p>
          )}
          <div id="aw-diff-body" hidden={!showDiff} data-testid="autowire-edge-diff">
            {!diff.consistent && (
              <p className="mt-2 text-xs" style={{ color: 'var(--warn-warning)' }}>
                Der Plan hat sich seit der Vorschau geändert. Vorher-Werte sind nicht mehr eindeutig
                zuordenbar und werden deshalb nicht angezeigt — bitte den Vorschlag verwerfen und neu
                berechnen.
              </p>
            )}
            {diff.consistent && diff.rows.length === 0 && (
              <p className="mt-2 text-xs text-muted-foreground">Der Vorschlag enthält keine Leitungen.</p>
            )}
            {diff.consistent && diff.activeRows.length > 0 && (
              <EdgeDiffList rows={diff.activeRows} labelledBy="aw-diff-heading" />
            )}
            {diff.consistent && diff.activeRows.length > 0 && diff.unchangedRows.length > 0 && (
              <div className="mt-3 border-t border-border/60 pt-2">
                <button
                  type="button"
                  onClick={() => setShowUnchanged((value) => !value)}
                  aria-expanded={showUnchanged}
                  aria-controls="aw-unchanged-body"
                  data-testid="autowire-unchanged-toggle"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  <span id="aw-unchanged-heading">
                    {unchangedCountLabel(diff.unchangedRows.length, showUnchanged)}
                  </span>
                  {showUnchanged ? (
                    <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                </button>
                {showUnchanged && (
                  <div id="aw-unchanged-body" data-testid="autowire-unchanged-rows">
                    <EdgeDiffList rows={diff.unchangedRows} labelledBy="aw-unchanged-heading" />
                  </div>
                )}
              </div>
            )}
            {diff.consistent && isNoOp && diff.unchangedRows.length > 0 && (
              <EdgeDiffList rows={diff.unchangedRows} labelledBy="aw-diff-heading" />
            )}
            <p className="mt-2 text-xs text-muted-foreground">
              Alle Werte stammen aus dem Vorschlag bzw. dem aktuellen Plan; die Anzeige berechnet keine
              Querschnitte oder Sicherungen. Keine normgeprüfte Auslegung — alle Berechnungen basieren auf den
              hinterlegten Tabellenwerten.
            </p>
          </div>
        </section>

        {/* Fragen */}
        {preview.report.questions.length > 0 && (
          <section
            aria-labelledby="aw-questions-heading"
            className="aw-section"
            style={{
              background: 'var(--warn-warning-bg)',
              borderColor: 'var(--warn-warning-border)',
              color: 'var(--warn-warning)',
            }}
          >
            <h3
              id="aw-questions-heading"
              className="flex items-center gap-2 font-semibold"
              style={{ color: 'var(--warn-warning)' }}
            >
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
              Offene Fragen ({preview.report.questions.length})
            </h3>
            <ul className="mt-2 list-disc space-y-1 pl-6" style={{ color: 'var(--warn-warning)' }}>
              {preview.report.questions.map((q) => (
                <li key={q}>{toPlainGerman(q)}</li>
              ))}
            </ul>
            <p className="mt-2 text-xs" style={{ opacity: 0.8 }}>
              Diese Entscheidungen kann die Automatik nicht ohne Deine Angabe treffen. Die Leitungen sind mit
              der sicheren Annahme verdrahtet; bitte im Inspektor die endgültige Verschaltung wählen.
            </p>
          </section>
        )}

        {/* P0 / V2-BMS-002: Ein kritischer Konflikt darf nicht zwischen
            Zahlen und Hinweisen untergehen. Ohne diesen Satz wirkt ein
            „passend dimensionierter" Vorschlag weiterhin geeignet, obwohl
            z. B. das BMS die Last nicht liefern kann. */}
        {hasCritical && (
          <section
            role="alert"
            className="aw-section"
            style={{
              background: 'var(--warn-critical-bg)',
              borderColor: 'var(--warn-critical-border)',
              color: 'var(--warn-critical)',
            }}
          >
            <h3 className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              Vorschlag ist fachlich nicht geeignet
            </h3>
            <p className="mt-1">
              Kabel und Sicherungen sind für den berechneten Laststrom dimensioniert, aber mindestens eine
              Systemgrenze ist überschritten. Bitte die unten genannten kritischen Konflikte beheben (z. B.
              BMS-Dauerentladestrom, Batteriebank oder Wechselrichterleistung), bevor der Plan freigegeben
              wird.
            </p>
          </section>
        )}

        {/* Konflikte */}
        {preview.report.conflicts.length > 0 && (
          <section className="space-y-2">
            <h3
              id="aw-conflicts-heading"
              className="flex items-center gap-2 font-semibold"
              style={{ color: hasCritical ? 'var(--warn-critical)' : 'var(--warn-warning)' }}
            >
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              Hinweise und Konflikte ({preview.report.conflicts.length})
            </h3>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="aw-conflicts-heading"
              className="max-h-64 overflow-auto pr-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <ul className="space-y-2">
                {preview.report.conflicts.map((conflict, i) => (
                  <ConflictItem key={`${conflict.ruleId}-${i}`} conflict={conflict} />
                ))}
              </ul>
            </div>
          </section>
        )}

        {/* Erklärung bei konfliktfreiem Vorschlag mit aktiven Änderungen */}
        {!isStale && !isNoOp && isClean && (
          <p
            className="aw-section"
            style={{
              background: 'color-mix(in srgb, var(--ok) 12%, var(--surface-panel, white))',
              borderColor: 'color-mix(in srgb, var(--ok) 50%, transparent)',
              color: 'var(--ok)',
            }}
          >
            <CheckCircle2 className="mr-2 inline h-4 w-4 align-text-bottom" aria-hidden="true" />
            Der Vorschlag enthält keine Konflikte und keine offenen Fragen. Alle neuen Verbindungen folgen der
            Flussrichtung Quelle → Wandler → Verteilung → Verbraucher; bestehende, von Dir gesetzte Leitungen
            bleiben unverändert.
          </p>
        )}
      </div>

      {/* Fixierte Fußzeile — bleibt außerhalb des Scrollbereichs (AccessibleDialog-Vertrag) */}
      <div
        data-testid="autowire-review-footer"
        className="flex shrink-0 flex-col gap-3 border-t border-border bg-card px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
      >
        <span className="min-w-0 text-xs text-muted-foreground">{footerStatusText}</span>
        <div className="flex shrink-0 items-center justify-end gap-2 sm:gap-3">
          <Button type="button" variant="outline" onClick={handleCancel} className="min-h-11">
            Abbrechen
          </Button>
          <Button
            type="button"
            variant={hasCritical ? 'destructive' : 'default'}
            onClick={handleApply}
            disabled={!canApply}
            className="min-h-11"
          >
            {hasCritical ? 'Trotzdem anwenden' : 'Vorschlag anwenden'}
          </Button>
        </div>
      </div>
    </AccessibleDialog>
  );
}

function Stat({
  icon: Icon,
  tone,
  label,
  value,
}: {
  icon: React.ElementType;
  tone: React.CSSProperties;
  label: string;
  value: number;
}) {
  return (
    <div
      className="rounded border border-border p-2 text-center"
      style={{ background: 'color-mix(in srgb, var(--surface-panel, white) 60%, transparent)' }}
    >
      <dt className="flex items-center justify-center gap-1 text-xs font-semibold" style={tone}>
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        {label}
      </dt>
      <dd className="mt-0.5 text-xl font-bold text-foreground">{value}</dd>
    </div>
  );
}

function ConflictItem({ conflict }: { conflict: AutoWireConflict }) {
  const style = SEVERITY_STYLES[conflict.severity];
  const Icon = style.icon;
  return (
    <li className={style.ring} style={style.boxStyle}>
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" style={style.toneStyle} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <span style={style.toneStyle}>{style.label}</span>
          </div>
          <p className="mt-0.5 text-sm">{toPlainGerman(conflict.message)}</p>
        </div>
      </div>
    </li>
  );
}
