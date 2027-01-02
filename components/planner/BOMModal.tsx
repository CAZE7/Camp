import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { track } from '@/components/analytics/Analytics';
import { formatFixedComma } from '@/components/nodes/formatNumber';
import { Button } from '@/components/ui/button';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { usePlannerStore } from '../../store/usePlannerStore';
import { selectActiveProjectTitle, useProjectLibraryStore } from '../../store/useProjectLibraryStore';
import { WATER_VERIFICATION_SCOPE_SHORT } from '../../lib/water/verificationScope';
import type { PlanView } from '../../store/slices/types';
import { Check, ChevronDown, ClipboardCopy, FileCode2, FileSpreadsheet, Printer } from 'lucide-react';
import { dispatchPlannerEvent } from './hooks/usePlannerActions';
import { getSettledCableRouteLengths } from '../edges/utils/cableRouteStore';
import { verificationReportFor } from './utils/verificationWarnings';
import { useSharedPlannerValidation } from './hooks/usePlannerValidation';
import {
  bomToCsv,
  bomToForumMarkdown,
  bomToJson,
  formatCrossSectionDe,
  formatScheduleEndpoint,
  LENGTH_DIVERGENCE_TOLERANCE,
  componentTypeInfo,
  sortedCableEntries,
  type BomData,
  type LengthAssumption,
} from './utils/bom';
import { buildShareUrl } from '../../store/sharePlan';
import { downloadTextFile } from './utils/fileIO';
import {
  buildPrintReportHtml,
  formatReportTimestamp,
  openPrintReport,
  type PlanImageInput,
  openPrintReportWindow,
} from './utils/printReport';
import { planCaptureIdentity } from './utils/planCaptureIdentity';
import { subscribeToBomModalOpen } from './utils/modalEvents';
import { useCustomPresets } from '../sidebar/useCustomPresets';
import { buildPlanExportSnapshot, type PlanExportSnapshot } from './utils/planExportSnapshot';
import { useClipboardCopy } from './hooks/useClipboardCopy';
import { focusFirstMenuItem, focusLastMenuItem, handleMenuKeyDown } from './ui/menuKeyboard';
import { useDismissableLayer } from './ui/useDismissableLayer';

function fmtMeters(value: number | undefined): string {
  if (value === undefined) return '–';
  return formatFixedComma(value);
}

/**
 * Stückliste — Dialog. Die Berechnung liegt in `utils/bom.ts` (eine Quelle für
 * Anzeige, JSON und CSV); die Freigabe in `utils/releaseStatus.ts`. Dieser
 * Dialog rechnet nichts selbst.
 *
 * Alle Daten stammen aus EINEM Snapshot beim Öffnen: Stückliste, Prüfbericht
 * und Planstand-Fingerprint beziehen sich auf denselben Plan.
 */

interface BomSnapshot extends PlanExportSnapshot {
  planView: PlanView;
  shareUrl: string | null;
  shareUrlPending: boolean;
  /**
   * Identität der DARSTELLUNG beim Öffnen. Der Prüf-Fingerprint allein reicht
   * nicht: er deckt weder die Lage der Bauteile noch das Wasser-Gewerk ab,
   * obwohl beides bestimmt, was das Schaltplanbild zeigt.
   */
  captureIdentity: string;
}

const EMPTY_BOM: BomData = { counts: {}, cableLengths: {}, pipeLengths: {}, lengthAssumptions: [] };
const BOM_COPY_ERROR_MESSAGE =
  'Kopieren nicht möglich – der Browser hat den Zugriff abgelehnt oder die Seite ist unsicher.';
const PRINT_REPORT_CIRCUITS_MESSAGE =
  'Druckbericht mit Schaltplan erfordert eine Schaltplan-Ansicht (Detailplan oder Einlinien).';

export function BOMModal() {
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<BomSnapshot | null>(null);
  const activeProjectTitle = useProjectLibraryStore(selectActiveProjectTitle);
  const bomData = snapshot?.bom ?? EMPTY_BOM;
  // AUDIT T1 (react-hooks/immutability): Zustände stehen über dem Effekt.
  // M6-4: Fehlerursache sichtbar machen statt stillem catch.
  const {
    copiedTarget: copiedMode,
    statusMessage: copyStatusMessage,
    error: copyError,
    fallbackText: copyFallbackText,
    copy: copyToClipboard,
    clearCopied,
    reset: resetCopyState,
  } = useClipboardCopy<'markdown' | 'json'>();
  // AUD-004: Die Plan-Aufnahme dauert einen Moment — der Knopf zeigt das.
  const [reportBusy, setReportBusy] = useState(false);
  const printInFlightRef = useRef(false);
  const [exportStatusMessage, setExportStatusMessage] = useState('');
  const announceExportStatus = useCallback((message: string) => {
    setExportStatusMessage((prev) => (prev === message ? `${message}\u00A0` : message));
  }, []);
  // Berichtserzeugung hat eigene Fehler: der Kopier-Fallback (JSON-Textarea)
  // wäre hier eine falsche Handlungsaufforderung.
  const [reportError, setReportError] = useState<string | null>(null);
  const [lengthNotesOpen, setLengthNotesOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const exportMenuPopupRef = useRef<HTMLDivElement | null>(null);
  const exportTriggerRef = useRef<HTMLButtonElement | null>(null);
  const exportMenuInitialFocusRef = useRef<'first' | 'last'>('first');
  const sharedValidation = useSharedPlannerValidation();
  const sharedValidationRef = useRef(sharedValidation);
  useEffect(() => {
    sharedValidationRef.current = sharedValidation;
  }, [sharedValidation]);
  const { presets: customPresets } = useCustomPresets();
  const customPresetsRef = useRef(customPresets);
  useEffect(() => {
    customPresetsRef.current = customPresets;
  }, [customPresets]);

  useEffect(() => {
    const handleShowBom = () => {
      const state = usePlannerStore.getState();
      const exportSnapshot = buildPlanExportSnapshot(
        state,
        sharedValidationRef.current,
        customPresetsRef.current
      );
      const captureIdentity = planCaptureIdentity(state);
      const shouldBuildShareUrl = exportSnapshot.componentCount > 0 && typeof window !== 'undefined';
      setSnapshot({
        ...exportSnapshot,
        planView: state.planView,
        shareUrl: null,
        shareUrlPending: shouldBuildShareUrl,
        captureIdentity,
      });
      resetCopyState();
      setExportStatusMessage('');
      setReportError(null);
      setLengthNotesOpen(false);
      setExportMenuOpen(false);
      setOpen(true);

      if (shouldBuildShareUrl) {
        const base = `${window.location.origin}${window.location.pathname}`;
        const {
          viewMode,
          season,
          energyBalanceRegionId,
          energyBalanceMonth,
          nodes,
          edges,
          waterNodes,
          waterEdges,
        } = state;
        void buildShareUrl(
          {
            viewMode,
            season,
            energyBalanceRegionId,
            energyBalanceMonth,
            nodes,
            edges,
            waterNodes,
            waterEdges,
          },
          base,
          {
            readOnly: true,
          }
        )
          .then((url) => {
            setSnapshot((prev) =>
              prev && prev.captureIdentity === captureIdentity
                ? { ...prev, shareUrl: url, shareUrlPending: false }
                : prev
            );
          })
          .catch(() => {
            // Plan zu groß für Share-URL: Forum-Zusammenfassung bleibt ohne Link kopierbar.
            setSnapshot((prev) =>
              prev && prev.captureIdentity === captureIdentity ? { ...prev, shareUrlPending: false } : prev
            );
          });
      }
    };
    return subscribeToBomModalOpen(handleShowBom);
  }, [resetCopyState]);

  const componentEntries = useMemo(() => Object.entries(bomData.counts), [bomData.counts]);
  const componentItems = useMemo(() => bomData.componentItems ?? [], [bomData.componentItems]);
  const cableSchedule = useMemo(() => bomData.cableSchedule ?? [], [bomData.cableSchedule]);
  const cableEntries = useMemo(() => sortedCableEntries(bomData.cableLengths), [bomData.cableLengths]);
  const acCableEntries = useMemo(
    () => (bomData.acCableLengths ? sortedCableEntries(bomData.acCableLengths) : []),
    [bomData.acCableLengths]
  );
  const dcReturnLengths = bomData.dcReturnLengths ?? {};
  const fuseEntries = bomData.fuses ?? [];
  const lugEntries = bomData.cableLugs ?? [];
  const recommendedEntries = bomData.recommendedItems ?? [];
  const conduitEntries = useMemo(() => bomData.conduits ?? [], [bomData.conduits]);
  const pipeEntries = useMemo(() => Object.entries(bomData.pipeLengths), [bomData.pipeLengths]);
  const waterPipeEntries = bomData.waterPipes ?? [];
  const waterFittingEntries = bomData.waterFittings ?? [];
  const lengthAssumptions: LengthAssumption[] = bomData.lengthAssumptions;
  const inventedLengths = lengthAssumptions.filter((entry) => entry.source === 'fallback');
  const divergingLengths = lengthAssumptions.filter((entry) => entry.source !== 'fallback');
  const empty =
    componentEntries.length === 0 &&
    cableEntries.length === 0 &&
    acCableEntries.length === 0 &&
    pipeEntries.length === 0 &&
    conduitEntries.length === 0;
  const assessment = snapshot?.assessment ?? null;
  const shareUrlPending = snapshot?.shareUrlPending ?? false;
  const isCircuitsView = snapshot?.viewMode === 'electric' && snapshot.planView === 'circuits';
  const planFingerprint = snapshot?.planFingerprint ?? 'kein-planstand';
  const generatedTimestamp = useMemo(() => (snapshot ? formatReportTimestamp(new Date()) : ''), [snapshot]);

  const bomJson = useMemo(() => bomToJson(bomData), [bomData]);
  const forumMarkdown = useMemo(
    () =>
      bomToForumMarkdown(bomData, {
        viewMode: snapshot?.viewMode,
        shareUrl: snapshot?.shareUrl ?? null,
        metrics: snapshot?.viewMode === 'water' ? undefined : snapshot?.metrics,
        warnings: snapshot?.warnings,
        hasCriticalFindings: snapshot?.hasCriticalFindings ?? false,
        planFingerprint,
      }),
    [bomData, snapshot, planFingerprint]
  );

  const closeExportMenu = useCallback((restoreFocus = false) => {
    setExportMenuOpen(false);
    if (restoreFocus) {
      exportTriggerRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!exportMenuOpen) return;
    if (exportMenuInitialFocusRef.current === 'last') {
      focusLastMenuItem(exportMenuPopupRef.current);
    } else {
      focusFirstMenuItem(exportMenuPopupRef.current);
    }
  }, [exportMenuOpen]);

  useDismissableLayer({
    open: exportMenuOpen,
    refs: [exportMenuRef],
    escapeCapture: true,
    preventEscapeDefault: true,
    stopEscapePropagation: true,
    ignoreWhenModalOpen: false,
    returnFocusTo: exportTriggerRef,
    restoreFocusPolicy: 'escape-always',
    onDismiss: () => setExportMenuOpen(false),
  });

  const exportCsv = () => {
    if (!assessment?.canExportDocument) return;
    const csv = bomToCsv(bomData, {
      planFingerprint,
      documentStatus: assessment.label,
    });
    downloadTextFile(`stueckliste-${planFingerprint.slice(0, 8)}.csv`, csv, 'text/csv;charset=utf-8');
    clearCopied();
    announceExportStatus('Stückliste als CSV-Datei heruntergeladen.');
  };

  const printReport = async () => {
    if (!snapshot || !assessment?.canExportDocument || printInFlightRef.current) return;
    const currentState = usePlannerStore.getState();
    if (
      (snapshot.viewMode === 'electric' && snapshot.planView === 'circuits') ||
      (currentState.viewMode === 'electric' && currentState.planView === 'circuits')
    ) {
      setExportStatusMessage('');
      setReportError(PRINT_REPORT_CIRCUITS_MESSAGE);
      return;
    }
    // AUD-004: Der Bericht soll EIN Übergabedokument sein — Schaltplan,
    // Stückliste und Prüfbericht aus demselben Snapshot. Die Aufnahme wird
    // deshalb vor dem Bauen des HTML geholt. Scheitert sie, wird der Bericht
    // trotzdem erzeugt und benennt das fehlende Bild ausdrücklich.
    // Der Snapshot entsteht beim Öffnen des Dialogs. Würde sich der Plan
    // inzwischen geändert haben, gehörte das Bild zu einem anderen Stand als
    // Stückliste und Prüfbericht. Das wird geprüft statt vorausgesetzt.
    const CHANGED_MESSAGE =
      'Der Plan hat sich geändert, während der Bericht erstellt wurde. Es wurde kein Dokument erzeugt, damit Schaltplan, Stückliste und Prüfbericht nicht verschiedene Planstände mischen. Öffne die Stückliste erneut und starte den Druckbericht noch einmal.';

    /** Prüft Prüfeingabe UND Darstellung gegen den Snapshot. */
    const standsGleich = (state: ReturnType<typeof usePlannerStore.getState>): boolean => {
      if (snapshot.captureIdentity !== planCaptureIdentity(state)) {
        return false;
      }
      if (snapshot.viewMode === 'water') {
        return true;
      }
      const hash = verificationReportFor(state.nodes, state.edges, getSettledCableRouteLengths()).certificate
        .planFingerprintHash;
      return snapshot.assessment.planFingerprintHash === hash;
    };

    if (!standsGleich(currentState)) {
      setExportStatusMessage('');
      setReportError(CHANGED_MESSAGE);
      return;
    }

    // Das Fenster wird JETZT geöffnet — synchron im Klick. Nach den awaits
    // wäre die Nutzeraktivierung abgelaufen und der Browser blockiert es.
    const printWindow = openPrintReportWindow();
    if (!printWindow) {
      setExportStatusMessage('');
      setReportError(
        'Der Druckbericht konnte nicht geöffnet werden – der Browser blockiert vermutlich Pop-ups. Erlaube Pop-ups für diese Seite und versuche es erneut.'
      );
      return;
    }
    track('pdf_export', { report: 'druckbericht' });

    printInFlightRef.current = true;
    setReportBusy(true);
    setReportError(null);
    clearCopied();
    announceExportStatus('Schaltplan wird für den Druckbericht aufgenommen…');
    try {
      let planImage: PlanImageInput | undefined;
      let planImageError: string | undefined;
      let capturedViewMode: 'electric' | 'water' = snapshot.viewMode;
      let captureIdentity: string | null = null;
      try {
        const { capturePlanImage } = await import('./utils/exportPlanImage');
        const capture = await capturePlanImage();
        planImage = { dataUrl: capture.dataUrl, width: capture.width, height: capture.height };
        capturedViewMode = capture.viewMode;
        captureIdentity = capture.identity;
      } catch (error) {
        planImageError = `Aufnahme fehlgeschlagen${
          error instanceof Error && error.name ? ` (${error.name})` : ''
        }. Der Bericht enthält Stückliste und Prüfbericht, aber kein Schaltplanbild.`;
      }

      // Entscheidend: NACH der Aufnahme erneut prüfen. Zwischen Vorprüfung und
      // fertigem Bild liegen dynamischer Import, ein Frame und toPng — dort kann
      // sich der Plan ändern. Zusätzlich muss die Identität, die die Aufnahme
      // selbst gelesen hat, zum Snapshot passen.
      const unveraendert =
        standsGleich(usePlannerStore.getState()) &&
        (captureIdentity === null || captureIdentity === snapshot.captureIdentity) &&
        capturedViewMode === snapshot.viewMode;
      if (!unveraendert) {
        printWindow.close();
        setExportStatusMessage('');
        setReportError(CHANGED_MESSAGE);
        return;
      }

      const resolvedProjectName = activeProjectTitle?.trim() || '12V-Planer';
      const html = buildPrintReportHtml({
        bom: snapshot.bom,
        summary: snapshot.summary,
        assessment,
        generatedAt: formatReportTimestamp(new Date()),
        projectName: resolvedProjectName,
        planImage,
        planImageError,
        planViewMode: capturedViewMode,
        waterWarnings: capturedViewMode === 'water' ? snapshot.warnings : undefined,
      });
      if (!openPrintReport(html, printWindow)) {
        printWindow.close();
        setExportStatusMessage('');
        setReportError(
          'Der Druckbericht konnte nicht geöffnet werden – der Browser blockiert vermutlich Pop-ups. Erlaube Pop-ups für diese Seite und versuche es erneut.'
        );
        return;
      }
      announceExportStatus('Druckbericht im neuen Fenster geöffnet.');
    } finally {
      printInFlightRef.current = false;
      setReportBusy(false);
    }
  };

  // Kopiert die deutsche Forum-Zusammenfassung (Markdown) in die Zwischenablage —
  // bewusst auch bei offenen kritischen Befunden freigegeben (als Entwurf markiert).
  const copyForumMarkdown = () => {
    setExportStatusMessage('');
    return copyToClipboard({
      target: 'markdown',
      text: forumMarkdown,
      statusMessage: 'Forum-Zusammenfassung in die Zwischenablage kopiert.',
      errorMessage: BOM_COPY_ERROR_MESSAGE,
      onError: (error) => console.warn('[BOMModal] Zwischenablage-Zugriff fehlgeschlagen:', error),
    });
  };

  // Sekundäre Aktion: Kopiert die Stückliste als Roh-JSON in die Zwischenablage.
  const copyBomJsonToClipboard = () => {
    setExportStatusMessage('');
    return copyToClipboard({
      target: 'json',
      text: `Stückliste aus dem Schaltplan:\n\n\`\`\`json\n${bomJson}\n\`\`\``,
      fallbackText: `Stückliste aus dem Schaltplan:\n${bomJson}`,
      statusMessage: 'Stückliste als JSON in die Zwischenablage kopiert.',
      errorMessage: BOM_COPY_ERROR_MESSAGE,
      onError: (error) => console.warn('[BOMModal] Zwischenablage-Zugriff fehlgeschlagen:', error),
    });
  };

  const isWater = snapshot?.viewMode === 'water';
  const modeLabel = isWater ? 'Wasserplan' : 'Elektrikplan';
  const showCopyStatus = copiedMode !== null && Boolean(copyStatusMessage) && !exportStatusMessage;
  const liveStatusMessage = exportStatusMessage || copyStatusMessage;

  return (
    <AccessibleDialog
      open={open}
      onClose={() => {
        setExportMenuOpen(false);
        setOpen(false);
      }}
      title="Stückliste"
      description={modeLabel}
      inlineDescription
      className="min-h-0 max-w-2xl min-w-0"
    >
      <div
        data-testid="bom-scroll-body"
        tabIndex={0}
        role="region"
        aria-label="Inhalt der Stückliste"
        className="min-h-0 min-w-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto px-4 py-3 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-5 sm:py-3"
      >
        <div className="rounded border border-border bg-card">
          <button
            type="button"
            data-testid="bom-length-notes-toggle"
            aria-expanded={lengthNotesOpen}
            aria-controls="bom-length-notes"
            onClick={() => setLengthNotesOpen((prev) => !prev)}
            className="flex min-h-11 w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
          >
            <span>Hinweise zu Längen &amp; Annahmen</span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${lengthNotesOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
          {lengthNotesOpen && (
            <p
              id="bom-length-notes"
              data-testid="bom-length-notes-content"
              className="border-t border-border px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground"
            >
              Das brauchst du für den aktuellen Plan. Verwendet wird deine eingetragene Länge; nur wo keine
              eingetragen ist, zählt der geroutete Weg (100 px im Plan = 1 m) oder eine ausdrücklich benannte
              Annahme. Abweichungen und fehlende Längen stehen unten – rechne für die Montage trotzdem eine
              Reserve hinzu.
            </p>
          )}
        </div>
        {assessment && (
          <section
            aria-labelledby="bom-status"
            data-testid="bom-release-status"
            data-status={assessment.status}
            className={`min-w-0 rounded border px-3.5 py-2.5 break-words ${assessment.status === 'gesperrt' ? 'warn-card warn-card-critical flex-col' : 'border-border'}`}
          >
            <div className="flex w-full flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h3 id="bom-status" className="text-sm font-semibold">
                  Dokumentstatus: {assessment.label}
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground" data-testid="bom-finding-counts">
                  {assessment.counts.critical} kritisch · {assessment.counts.warning}{' '}
                  {assessment.counts.warning === 1 ? 'Warnung' : 'Warnungen'} · {assessment.counts.info}{' '}
                  {assessment.counts.info === 1 ? 'Hinweis' : 'Hinweise'}
                </p>
              </div>
              {assessment.status === 'gesperrt' && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="bom-open-warnings"
                  onClick={() => {
                    setExportMenuOpen(false);
                    setOpen(false);
                    dispatchPlannerEvent('open-warning-center');
                  }}
                  className="min-h-11 shrink-0"
                >
                  Prüfung öffnen
                </Button>
              )}
            </div>
            <p className="mt-1 text-xs text-foreground/90">{assessment.explanation}</p>
            {assessment.blockers.length > 0 && (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs" data-testid="bom-blockers">
                {assessment.blockers.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            )}
          </section>
        )}
        {empty ? (
          <div className="rounded border border-border bg-accent p-6 text-center">
            <p className="font-semibold">Dein Plan ist noch leer.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Füge zuerst Komponenten hinzu; danach entsteht hier deine Einkaufsliste.
            </p>
          </div>
        ) : (
          <>
            {(componentItems.length > 0 || componentEntries.length > 0) && (
              <section aria-labelledby="bom-components">
                <h3 id="bom-components" className="mb-1.5 text-sm font-semibold">
                  Bauteile
                </h3>
                <ul className="divide-y divide-border rounded border border-border">
                  {componentItems.length > 0
                    ? componentItems.map((item) => (
                        <li key={item.key} className="flex min-w-0 items-baseline gap-3 px-3.5 py-2">
                          <span className="min-w-9 shrink-0 font-mono text-sm font-bold">{item.count} ×</span>
                          <span className="min-w-0 break-words">
                            <strong className="text-sm">{item.label}</strong>
                            {(item.manufacturer || item.model) && (
                              <span className="block font-mono text-xs text-muted-foreground">
                                {[item.manufacturer, item.model].filter(Boolean).join(' · ')}
                              </span>
                            )}
                            <span className="block text-xs text-muted-foreground">{item.purpose}</span>
                          </span>
                        </li>
                      ))
                    : componentEntries.map(([type, count]) => {
                        const info = componentTypeInfo(type);
                        return (
                          <li key={type} className="flex min-w-0 items-baseline gap-3 px-3.5 py-2">
                            <span className="min-w-9 shrink-0 font-mono text-sm font-bold">{count} ×</span>
                            <span className="min-w-0 break-words">
                              <strong className="text-sm">{info.label}</strong>
                              <span className="block text-xs text-muted-foreground">{info.purpose}</span>
                            </span>
                          </li>
                        );
                      })}
                </ul>
              </section>
            )}

            {fuseEntries.length > 0 && (
              <section aria-labelledby="bom-fuses">
                <h3 id="bom-fuses" className="mb-2 font-semibold">
                  Sicherungen &amp; Schutzorgane
                </h3>
                <ul className="divide-y divide-border rounded border border-border">
                  {fuseEntries.map((fuse) => (
                    <li key={fuse.key} className="flex min-w-0 gap-3 p-3">
                      <span className="min-w-10 shrink-0 font-mono font-bold">{fuse.count} ×</span>
                      <span className="min-w-0 break-words">
                        <strong>{fuse.label}</strong>
                        <span className="block text-sm text-muted-foreground">
                          Ersatzsicherungen gleicher Bauform und Stromstärke für unterwegs einplanen.
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {(cableEntries.length > 0 || acCableEntries.length > 0) && (
              <section aria-labelledby="bom-cables">
                <h3 id="bom-cables" className="mb-2 font-semibold">
                  Elektrische Leitungen
                </h3>
                <ul className="space-y-2 rounded border border-border p-3">
                  {cableEntries.map(([crossSection, length]) => {
                    const returnMeters = dcReturnLengths[crossSection] ?? 0;
                    const totalMeters = length + returnMeters;
                    const csLabel = formatCrossSectionDe(crossSection);
                    return (
                      <li key={crossSection}>
                        <strong>
                          {fmtMeters(totalMeters)} m Kabel mit {csLabel} mm²
                        </strong>
                        <span className="block text-sm text-muted-foreground">
                          {returnMeters > 0
                            ? `DC-Einzelader (${fmtMeters(length)} m gezeichnete Adern + ${fmtMeters(returnMeters)} m Minus-Rückleitung zur Sammelschiene); Montageweg und Reserve prüfen.`
                            : 'Für die im Plan verbundenen Gleichstromkreise; Montageweg und Reserve vor Kauf prüfen.'}
                        </span>
                      </li>
                    );
                  })}
                  {acCableEntries.map(([crossSection, length]) => (
                    <li key={`ac-${crossSection}`}>
                      <strong>
                        {fmtMeters(length)} m 230-V-Mantelleitung 3G {formatCrossSectionDe(crossSection)} mm²
                      </strong>
                      <span className="block text-sm text-muted-foreground">
                        Flexible Gummischlauchleitung (z. B. H07RN-F 3G, 3-adrig L/N/PE) für den 230-V-Kreis
                        im Fahrzeug.
                      </span>
                    </li>
                  ))}
                </ul>
                {Boolean(bomData.chassisGroundReturnCount) && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Hinweis zur Karosseriemasse: {bomData.chassisGroundReturnCount}{' '}
                    {bomData.chassisGroundReturnCount === 1
                      ? `einpolig gezeichneter ${snapshot?.metrics.systemVoltage ?? 12}-V-Verbraucher führt`
                      : `einpolig gezeichnete ${snapshot?.metrics.systemVoltage ?? 12}-V-Verbraucher führen`}{' '}
                    den Rückstrom über die Fahrzeugmasse — plane je Gerät eine kurze Masseleitung mit
                    Ringkabelschuh zum nächsten Massepunkt ein (nicht pauschal die doppelte Pluslänge).
                  </p>
                )}
              </section>
            )}

            {cableSchedule.length > 0 && (
              <section aria-labelledby="bom-cable-schedule" data-testid="bom-cable-schedule">
                <h3 id="bom-cable-schedule" className="mb-2 font-semibold">
                  Kabelplan &amp; Anschlüsse
                </h3>
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Kabelplan und Anschlüsse"
                  className="overflow-x-auto rounded border border-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
                >
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-border bg-accent/50">
                      <tr>
                        <th scope="col" className="px-2.5 py-1.5 font-semibold">
                          ID
                        </th>
                        <th scope="col" className="px-2.5 py-1.5 font-semibold">
                          Strecke
                        </th>
                        <th scope="col" className="px-2.5 py-1.5 text-right font-semibold">
                          Länge / Querschnitt
                        </th>
                        <th scope="col" className="px-2.5 py-1.5 font-semibold">
                          Sicherung
                        </th>
                        <th scope="col" className="px-2.5 py-1.5 font-semibold">
                          Anschluss (Von / Nach)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {cableSchedule.map((row) => (
                        <tr key={row.edgeId}>
                          <td className="px-2.5 py-1.5 font-mono font-semibold whitespace-nowrap tabular-nums">
                            {row.wireId}
                          </td>
                          <td className="px-2.5 py-1.5 break-words">
                            {formatScheduleEndpoint(row.fromLabel, row.fromDesignator, row.fromPolarity)} →{' '}
                            {formatScheduleEndpoint(row.toLabel, row.toDesignator, row.toPolarity)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono whitespace-nowrap tabular-nums">
                            {fmtMeters(row.lengthM)} m · {formatCrossSectionDe(row.crossSectionMm2)} mm²
                          </td>
                          <td className="px-2.5 py-1.5 font-mono whitespace-nowrap tabular-nums">
                            {row.fuseLabel}
                          </td>
                          <td className="px-2.5 py-1.5 text-muted-foreground">{row.terminationSummary}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {(lugEntries.length > 0 || recommendedEntries.length > 0) && (
              <section aria-labelledby="bom-accessories">
                <h3 id="bom-accessories" className="mb-2 font-semibold">
                  Anschluss- &amp; Installationsmaterial
                </h3>
                <ul className="divide-y divide-border rounded border border-border">
                  {lugEntries.map((lug) => (
                    <li
                      key={lug.key ?? `${lug.crossSection}:${lug.label}`}
                      className="flex min-w-0 gap-3 p-3"
                    >
                      <span className="min-w-10 shrink-0 font-mono font-bold">{lug.count} ×</span>
                      <span className="min-w-0 break-words">
                        <strong>{lug.label}</strong>
                        <span className="block text-sm text-muted-foreground">
                          {lug.kind === 'unknown'
                            ? 'Anschlussart am Bauteil prüfen und passendes Anschlussmaterial ergänzen.'
                            : 'Direkt aus den Leitungsenden im Kabelplan abgeleitet (inkl. 3-adriger AC-Enden und modellierter Minus-Rückleitungen).'}
                        </span>
                      </span>
                    </li>
                  ))}
                  {recommendedEntries.map((item) => (
                    <li key={item.id} className="flex min-w-0 gap-3 p-3">
                      <span className="min-w-10 shrink-0 font-mono font-bold">{item.count} ×</span>
                      <span className="min-w-0 break-words">
                        <strong>{item.label}</strong>
                        <span className="block text-sm text-muted-foreground">{item.reason}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {conduitEntries.length > 0 && (
              <section aria-labelledby="bom-conduits" data-testid="bom-conduits">
                <h3 id="bom-conduits" className="mb-2 font-semibold">
                  Leerrohre
                </h3>
                <ul className="divide-y divide-border rounded border border-border">
                  {conduitEntries.map((entry) => (
                    <li key={entry.key} className="flex min-w-0 gap-3 p-3">
                      <span className="min-w-10 shrink-0 font-mono font-bold">{entry.count} ×</span>
                      <span className="min-w-0 break-words">
                        <strong>{entry.label}</strong>
                        <span className="block text-sm text-muted-foreground">
                          {entry.estimatedLengthM !== null
                            ? `ca. ${fmtMeters(entry.estimatedLengthM)} m (aus zugeordneten Kabelstrecken geschätzt; Montageweg und Reserve prüfen)`
                            : 'Länge nicht bestimmbar — keine zugeordneten Kabel mit bekannter Länge.'}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {(waterPipeEntries.length > 0 || pipeEntries.length > 0) && (
              <section aria-labelledby="bom-pipes">
                <h3 id="bom-pipes" className="mb-2 font-semibold">
                  Wasserleitungen &amp; Anschlüsse
                </h3>
                <ul className="space-y-2 rounded border border-border p-3">
                  {waterPipeEntries.length > 0
                    ? waterPipeEntries.map((pipe) => (
                        <li key={pipe.key}>
                          <strong>
                            {fmtMeters(pipe.meters)} m {pipe.label}
                          </strong>
                          <span className="block text-sm text-muted-foreground">
                            {pipe.pipeType === 'hot'
                              ? 'Temperatur- und druckfester Trinkwasserschlauch (z. B. ≥ 70 °C) für die Warmwasserstrecke.'
                              : pipe.pipeType === 'gray'
                                ? 'Abwasserleitung mit ausreichendem Gefälle zum Grauwassertank; Reserve einplanen.'
                                : 'Trinkwasserschlauch (KTW/DVGW-geeignet) für Kaltwasser / Druckseite; Reserve einplanen.'}
                          </span>
                        </li>
                      ))
                    : pipeEntries.map(([type, length]) => (
                        <li key={type}>
                          <strong>
                            {fmtMeters(length)} m{' '}
                            {type === 'gray'
                              ? 'Abwasserrohr'
                              : type === 'hot'
                                ? 'Warmwasserrohr'
                                : 'Frischwasserrohr'}
                          </strong>
                          <span className="block text-sm text-muted-foreground">
                            Durchmesser, Anschlüsse und Reserve passend zu deinen Bauteilen ergänzen.
                          </span>
                        </li>
                      ))}
                </ul>
                {waterFittingEntries.length > 0 && (
                  <ul className="mt-2 divide-y divide-border rounded border border-border">
                    {waterFittingEntries.map((fitting) => {
                      const dim =
                        fitting.innerDiameterMm !== null
                          ? `Ø ${fitting.innerDiameterMm} mm`
                          : 'Ø nicht angegeben';
                      return (
                        <li
                          key={fitting.innerDiameterMm ?? 'none'}
                          className="flex min-w-0 gap-3 p-3 text-sm"
                        >
                          <span className="min-w-10 shrink-0 font-mono font-bold">
                            {fitting.clampCount} ×
                          </span>
                          <span className="min-w-0 break-words">
                            <strong>
                              Schlauchschellen (W4) &amp; {fitting.fittingCount} × Fittings ({dim})
                            </strong>
                            <span className="block text-xs text-muted-foreground">
                              2 Schellen und 2 Anschlüsse/Tüllen je Leitungsstrecke; Gewinde (½&quot; /
                              Steckverbinder) am Bauteil prüfen.
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}

            {/* AUDIT L1: Längen, deren Quelle nicht der Plan selbst ist. */}
            {lengthAssumptions.length > 0 && (
              <section
                aria-labelledby="bom-lengths"
                className="warn-card warn-card-warning min-w-0 flex-col p-3"
              >
                <h3 id="bom-lengths" className="mb-1 font-semibold">
                  {inventedLengths.length > 0 && divergingLengths.length > 0
                    ? 'Längen weichen ab oder fehlen'
                    : inventedLengths.length > 0
                      ? 'Längen fehlen im Plan'
                      : divergingLengths.every((entry) => entry.source === 'assumed')
                        ? 'Planungsannahmen und geroutete Länge weichen ab'
                        : 'Eingetragene und geroutete Länge weichen ab'}
                </h3>
                {inventedLengths.length > 0 && (
                  <p className="text-sm">
                    Für {inventedLengths.length} {inventedLengths.length === 1 ? 'Strecke' : 'Strecken'} liegt
                    weder ein Längeneintrag noch eine Route vor. Gerechnet wurde mit einer Platzhalterlänge —
                    das ist eine Annahme, keine Messung:
                  </p>
                )}
                {divergingLengths.length > 0 && (
                  <p className="mt-1 text-sm">
                    Bei {divergingLengths.length} {divergingLengths.length === 1 ? 'Strecke' : 'Strecken'}{' '}
                    widersprechen sich eingetragene Länge und gerouteter Verlegeweg um mehr als{' '}
                    {Math.round(LENGTH_DIVERGENCE_TOLERANCE * 100)} %. Verwendet wurde deine eingetragene
                    Länge (bei reinen Planungsannahmen die größere, damit nichts zu knapp wird).
                  </p>
                )}
                <ul className="mt-2 min-w-0 space-y-1 text-sm break-words">
                  {lengthAssumptions.slice(0, 8).map((entry) => (
                    <li key={`${entry.label}-${entry.source}`} className="min-w-0 break-words">
                      <span className="font-medium">{entry.label}</span>:{' '}
                      {entry.source === 'fallback' ? (
                        entry.meters === 0 ? (
                          <em>keine Kabellängen vorhanden (Länge vor Kauf am Fahrzeug messen)</em>
                        ) : (
                          <>
                            {fmtMeters(entry.meters)} m{' '}
                            <em>(Platzhalter — Länge im Leitungs-Inspektor eintragen)</em>
                          </>
                        )
                      ) : entry.source === 'assumed' &&
                        entry.storedM === undefined &&
                        entry.routedM === undefined ? (
                        <>
                          ca. {fmtMeters(entry.meters)} m <em>(aus zugeordneten Kabelstrecken geschätzt)</em>
                        </>
                      ) : (
                        <>
                          {fmtMeters(entry.meters)} m verwendet (
                          {entry.source === 'assumed' ? 'Planungsannahme' : 'eingetragen'}{' '}
                          {fmtMeters(entry.storedM)} m, geroutet {fmtMeters(entry.routedM)} m)
                        </>
                      )}
                    </li>
                  ))}
                  {lengthAssumptions.length > 8 && (
                    <li className="text-muted-foreground">
                      … und {lengthAssumptions.length - 8} weitere (vollständig in der kopierten JSON-Liste).
                    </li>
                  )}
                </ul>
              </section>
            )}
          </>
        )}
        <p className="border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
          {generatedTimestamp ? `Stand: ${generatedTimestamp} · ` : ''}
          {isWater
            ? WATER_VERIFICATION_SCOPE_SHORT
            : 'Planungshilfe nach technischen Richtwerten — ersetzt vor Inbetriebnahme (insbesondere bei 230 V nach DIN VDE 0100-721 und Lithium-Hochstromkreisen) keine Prüfung durch eine Elektrofachkraft.'}
        </p>
      </div>
      <div className="flex shrink-0 flex-col gap-2 border-t border-border px-4 py-2.5 sm:px-5">
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="bom-copy-status"
          className={
            showCopyStatus
              ? 'inline-flex w-fit max-w-full items-center gap-1.5 self-start rounded border border-ok/40 bg-ok/10 px-2.5 py-1 text-xs font-medium text-foreground'
              : 'sr-only'
          }
        >
          {showCopyStatus && <Check className="h-3.5 w-3.5 shrink-0 text-ok" aria-hidden="true" />}
          <span className="min-w-0 break-words">{liveStatusMessage}</span>
        </div>
        {reportError && (
          <div
            role="alert"
            data-testid="bom-report-error"
            className="warn-card warn-card-warning p-3 text-sm"
          >
            <p className="font-semibold">Kein Druckbericht erzeugt</p>
            <p className="mt-1">{reportError}</p>
          </div>
        )}

        {copyError && (
          <div role="alert" className="warn-card warn-card-warning p-3 text-sm">
            <p className="font-semibold">{copyError}</p>
            <label htmlFor="bom-json-fallback" className="mt-2 block text-xs text-muted-foreground">
              Alternativ zum manuellen Kopieren (bereits vorausgewählt):
            </label>
            <textarea
              id="bom-json-fallback"
              readOnly
              value={copyFallbackText || forumMarkdown}
              rows={4}
              onFocus={(e) => e.currentTarget.select()}
              className="mt-1 w-full rounded border border-control-border bg-card p-2 font-mono text-xs"
            />
          </div>
        )}
        <div data-testid="bom-actions" className="flex flex-row items-center gap-2 sm:justify-between">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setExportMenuOpen(false);
              setOpen(false);
            }}
            className="hidden min-h-11 text-muted-foreground hover:text-foreground sm:inline-flex"
          >
            Schließen
          </Button>
          <div className="flex min-w-0 flex-1 flex-row items-center gap-2 sm:flex-none sm:justify-end">
            <div ref={exportMenuRef} className="relative shrink-0">
              <Button
                ref={exportTriggerRef}
                type="button"
                variant="outline"
                size="sm"
                disabled={empty}
                data-testid="bom-export-menu-trigger"
                title={empty ? 'Keine Bauteile zum Exportieren im Plan.' : undefined}
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
                aria-controls="bom-export-menu"
                onClick={() => {
                  exportMenuInitialFocusRef.current = 'first';
                  setExportMenuOpen((prev) => !prev);
                }}
                onKeyDown={(event) => {
                  if (empty) return;
                  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                  event.preventDefault();
                  event.stopPropagation();
                  const initialFocus = event.key === 'ArrowUp' ? 'last' : 'first';
                  if (exportMenuOpen) {
                    if (initialFocus === 'last') {
                      focusLastMenuItem(exportMenuPopupRef.current);
                    } else {
                      focusFirstMenuItem(exportMenuPopupRef.current);
                    }
                    return;
                  }
                  exportMenuInitialFocusRef.current = initialFocus;
                  setExportMenuOpen(true);
                }}
                className="min-h-11 shrink-0 gap-1.5"
              >
                Exportieren
                <ChevronDown
                  className={`h-4 w-4 text-muted-foreground transition-transform ${exportMenuOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </Button>
              {exportMenuOpen && (
                <div
                  ref={exportMenuPopupRef}
                  id="bom-export-menu"
                  role="menu"
                  aria-label="Exportoptionen"
                  data-testid="bom-export-menu"
                  onKeyDown={(event) => handleMenuKeyDown(event, closeExportMenu)}
                  className="absolute bottom-full left-0 z-20 mb-1.5 flex w-64 max-w-[calc(100vw-2rem)] flex-col rounded border border-border bg-card p-1 shadow-[var(--cad-shadow-overlay)] sm:right-0 sm:left-auto"
                >
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      exportCsv();
                      closeExportMenu(true);
                    }}
                    disabled={empty || !assessment?.canExportDocument}
                    data-testid="bom-export-csv"
                    title={
                      empty
                        ? 'Keine Bauteile zum Exportieren im Plan.'
                        : assessment?.canExportDocument
                          ? 'Stückliste als CSV-Datei (Planstand und Dokumentstatus in jeder Zeile)'
                          : 'Gesperrt: kritische Befunde müssen zuerst behoben werden.'
                    }
                    className="flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
                    CSV exportieren
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      void copyForumMarkdown();
                      closeExportMenu(true);
                    }}
                    disabled={empty || shareUrlPending}
                    data-testid="bom-copy-markdown"
                    title={
                      empty
                        ? 'Keine Bauteile zum Exportieren im Plan.'
                        : shareUrlPending
                          ? 'Nur-Lese-Link wird vorbereitet…'
                          : 'Kompakte deutsche Markdown-Zusammenfassung inkl. Nur-Lese-Link für Foren kopieren'
                    }
                    className="flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ClipboardCopy className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {copiedMode === 'markdown' ? 'Kopiert!' : 'Forum-Zusammenfassung kopieren'}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      void copyBomJsonToClipboard();
                      closeExportMenu(true);
                    }}
                    disabled={empty}
                    data-testid="bom-copy-json"
                    title="Rohdaten der Stückliste als JSON kopieren"
                    className="flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <FileCode2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {copiedMode === 'json' ? 'JSON kopiert!' : 'JSON kopieren'}
                  </button>
                </div>
              )}
            </div>
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => {
                setExportMenuOpen(false);
                void printReport();
              }}
              disabled={empty || !assessment?.canExportDocument || isCircuitsView}
              busy={reportBusy}
              data-testid="bom-print-report"
              title={
                empty
                  ? 'Keine Bauteile für einen Druckbericht im Plan.'
                  : !assessment?.canExportDocument
                    ? 'Gesperrt: kritische Befunde müssen zuerst behoben werden.'
                    : isCircuitsView
                      ? PRINT_REPORT_CIRCUITS_MESSAGE
                      : 'Druckbericht mit Schaltplan, Stückliste und Prüfbericht öffnen – im Druckdialog „Als PDF speichern“ wählen'
              }
              className="min-h-11 flex-1 gap-1.5 sm:flex-none"
            >
              <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
              {reportBusy ? 'Schaltplan wird aufgenommen…' : 'Druckbericht (PDF)'}
            </Button>
          </div>
        </div>
      </div>
    </AccessibleDialog>
  );
}
