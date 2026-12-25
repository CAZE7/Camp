import { useEffect, useMemo, useRef, useState } from 'react';
import { track } from '@/components/analytics/Analytics';
import { Button } from '@/components/ui/button';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { usePlannerStore } from '../../store/usePlannerStore';
import { ClipboardCopy, FileSpreadsheet, Printer } from 'lucide-react';
import {
  verificationReportFor,
  verificationSummary,
  verificationWarnings,
  type VerificationSummary,
} from './utils/verificationWarnings';
import { buildDomainWarnings } from './utils/domainWarnings';
import { useSharedPlannerValidation } from './hooks/usePlannerValidation';
import { assessRelease, type ReleaseAssessment } from './utils/releaseStatus';
import {
  buildBom,
  bomToCsv,
  bomToForumMarkdown,
  bomToJson,
  computeForumMetrics,
  formatCrossSectionDe,
  LENGTH_DIVERGENCE_TOLERANCE,
  componentTypeInfo,
  sortedCableEntries,
  type BomData,
  type ForumMarkdownMetrics,
  type ForumMarkdownWarning,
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
import { subscribeToBomModalOpen } from './utils/bomModalEvents';
import { formatLiveRegionMessage } from './utils/editCommands';

function fmtMeters(value: number | undefined): string {
  if (value === undefined) return '–';
  return value.toFixed(1).replace('.', ',');
}

/**
 * Stückliste — Dialog. Die Berechnung liegt in `utils/bom.ts` (eine Quelle für
 * Anzeige, JSON und CSV); die Freigabe in `utils/releaseStatus.ts`. Dieser
 * Dialog rechnet nichts selbst.
 *
 * Alle Daten stammen aus EINEM Snapshot beim Öffnen: Stückliste, Prüfbericht
 * und Planstand-Fingerprint beziehen sich auf denselben Plan.
 */

interface BomSnapshot {
  bom: BomData;
  assessment: ReleaseAssessment;
  componentCount: number;
  summary: VerificationSummary | null;
  metrics: ForumMarkdownMetrics;
  warnings: ForumMarkdownWarning[];
  shareUrl: string | null;
  shareUrlPending: boolean;
  /**
   * Identität der DARSTELLUNG beim Öffnen. Der Prüf-Fingerprint allein reicht
   * nicht: er deckt weder die Lage der Bauteile noch das Wasser-Gewerk ab,
   * obwohl beides bestimmt, was das Schaltplanbild zeigt.
   */
  captureIdentity: string;
  /** Ansichtsmodus beim Öffnen — bestimmt das Gewerk des Bildes. */
  viewMode: 'electric' | 'water';
}

const EMPTY_BOM: BomData = { counts: {}, cableLengths: {}, pipeLengths: {}, lengthAssumptions: [] };

export function BOMModal() {
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<BomSnapshot | null>(null);
  const bomData = snapshot?.bom ?? EMPTY_BOM;
  // AUDIT T1 (react-hooks/immutability): Zustände stehen über dem Effekt.
  const [copiedMode, setCopiedMode] = useState<'markdown' | 'json' | null>(null);
  const [copyStatusMessage, setCopyStatusMessage] = useState('');
  // M6-4: Fehlerursache sichtbar machen statt stillem catch.
  const [copyError, setCopyError] = useState<string | null>(null);
  const [copyFallbackText, setCopyFallbackText] = useState<string>('');
  // AUD-004: Die Plan-Aufnahme dauert einen Moment — der Knopf zeigt das.
  const [reportBusy, setReportBusy] = useState(false);
  // Berichtserzeugung hat eigene Fehler: der Kopier-Fallback (JSON-Textarea)
  // wäre hier eine falsche Handlungsaufforderung.
  const [reportError, setReportError] = useState<string | null>(null);
  const sharedValidation = useSharedPlannerValidation();
  const sharedValidationRef = useRef(sharedValidation);
  useEffect(() => {
    sharedValidationRef.current = sharedValidation;
  }, [sharedValidation]);

  useEffect(() => {
    const handleShowBom = () => {
      const state = usePlannerStore.getState();
      const { nodes, edges, waterNodes, waterEdges, lockedMutationErrors, waterWarning } = state;
      const bom = buildBom({ nodes, edges, waterNodes, waterEdges });
      const report = verificationReportFor(nodes, edges);
      const summary = verificationSummary(report);
      const componentCount = nodes.length + waterNodes.length;
      const viewMode = state.viewMode === 'water' ? 'water' : 'electric';
      const shared = sharedValidationRef.current;
      const unifiedFindings =
        viewMode === 'electric' &&
        shared !== null &&
        shared.verificationSummary.planFingerprintHash === summary.planFingerprintHash
          ? shared.domainWarnings
          : buildDomainWarnings({
              viewMode: 'electric',
              nodes,
              edges,
              liveWarnings: verificationWarnings(report),
              lockedMutationErrors,
              waterWarning,
            });
      const assessment = assessRelease(componentCount > 0 ? summary : null, componentCount, unifiedFindings);
      const metrics = computeForumMetrics(nodes, state.season);
      const warnings: ForumMarkdownWarning[] = unifiedFindings.map((w) => ({
        severity: w.severity,
        message: w.message,
      }));
      const captureIdentity = planCaptureIdentity(state);
      const shouldBuildShareUrl = componentCount > 0 && typeof window !== 'undefined';
      setSnapshot({
        bom,
        assessment,
        componentCount,
        summary: componentCount > 0 ? summary : null,
        metrics,
        warnings,
        shareUrl: null,
        shareUrlPending: shouldBuildShareUrl,
        captureIdentity,
        viewMode,
      });
      setCopiedMode(null);
      setCopyStatusMessage('');
      setCopyError(null);
      setCopyFallbackText('');
      setReportError(null);
      setOpen(true);

      if (shouldBuildShareUrl) {
        const base = `${window.location.origin}${window.location.pathname}`;
        void buildShareUrl(
          { viewMode: state.viewMode, season: state.season, nodes, edges, waterNodes, waterEdges },
          base,
          { readOnly: true }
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
  }, []);

  const componentEntries = useMemo(() => Object.entries(bomData.counts), [bomData.counts]);
  const cableEntries = useMemo(() => sortedCableEntries(bomData.cableLengths), [bomData.cableLengths]);
  const acCableEntries = useMemo(
    () => (bomData.acCableLengths ? sortedCableEntries(bomData.acCableLengths) : []),
    [bomData.acCableLengths]
  );
  const dcReturnLengths = bomData.dcReturnLengths ?? {};
  const fuseEntries = bomData.fuses ?? [];
  const lugEntries = bomData.cableLugs ?? [];
  const recommendedEntries = bomData.recommendedItems ?? [];
  const pipeEntries = useMemo(() => Object.entries(bomData.pipeLengths), [bomData.pipeLengths]);
  const lengthAssumptions: LengthAssumption[] = bomData.lengthAssumptions;
  const inventedLengths = lengthAssumptions.filter((entry) => entry.source === 'fallback');
  const divergingLengths = lengthAssumptions.filter((entry) => entry.source !== 'fallback');
  const empty =
    componentEntries.length === 0 &&
    cableEntries.length === 0 &&
    acCableEntries.length === 0 &&
    pipeEntries.length === 0;
  const assessment = snapshot?.assessment ?? null;
  const shareUrlPending = snapshot?.shareUrlPending ?? false;
  const planFingerprint = assessment?.planFingerprintHash ?? 'kein-planstand';
  const generatedTimestamp = useMemo(() => (snapshot ? formatReportTimestamp(new Date()) : ''), [snapshot]);

  const bomJson = useMemo(() => bomToJson(bomData), [bomData]);
  const forumMarkdown = useMemo(
    () =>
      bomToForumMarkdown(bomData, {
        shareUrl: snapshot?.shareUrl ?? null,
        metrics: snapshot?.metrics,
        warnings: snapshot?.warnings,
        hasCriticalFindings: assessment ? !assessment.canExportDocument && !empty : false,
        planFingerprint,
      }),
    [bomData, snapshot, assessment, empty, planFingerprint]
  );

  const exportCsv = () => {
    if (!assessment?.canExportDocument) return;
    const csv = bomToCsv(bomData, {
      planFingerprint,
      documentStatus: assessment.label,
    });
    downloadTextFile(`stueckliste-${planFingerprint.slice(0, 8)}.csv`, csv, 'text/csv;charset=utf-8');
  };

  const printReport = async () => {
    if (!snapshot || !assessment?.canExportDocument) return;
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
      const hash = verificationReportFor(state.nodes, state.edges).certificate.planFingerprintHash;
      return (
        snapshot.assessment.planFingerprintHash === hash &&
        snapshot.captureIdentity === planCaptureIdentity(state)
      );
    };

    if (!standsGleich(usePlannerStore.getState())) {
      setReportError(CHANGED_MESSAGE);
      return;
    }

    // Das Fenster wird JETZT geöffnet — synchron im Klick. Nach den awaits
    // wäre die Nutzeraktivierung abgelaufen und der Browser blockiert es.
    const printWindow = openPrintReportWindow();
    if (!printWindow) {
      setReportError(
        'Der Druckbericht konnte nicht geöffnet werden – der Browser blockiert vermutlich Pop-ups. Erlaube Pop-ups für diese Seite und versuche es erneut.'
      );
      return;
    }
    track('pdf_export', { report: 'druckbericht' });

    setReportBusy(true);
    setReportError(null);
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
      setReportBusy(false);
      setReportError(CHANGED_MESSAGE);
      return;
    }

    const html = buildPrintReportHtml({
      bom: snapshot.bom,
      summary: snapshot.summary,
      assessment,
      generatedAt: formatReportTimestamp(new Date()),
      projectName: '12V-Planer',
      planImage,
      planImageError,
      planViewMode: capturedViewMode,
    });
    setReportBusy(false);
    if (!openPrintReport(html, printWindow)) {
      printWindow.close();
      setReportError(
        'Der Druckbericht konnte nicht geöffnet werden – der Browser blockiert vermutlich Pop-ups. Erlaube Pop-ups für diese Seite und versuche es erneut.'
      );
    }
  };

  // Kopiert die deutsche Forum-Zusammenfassung (Markdown) in die Zwischenablage —
  // bewusst auch bei offenen kritischen Befunden freigegeben (als Entwurf markiert).
  const copyForumMarkdown = async () => {
    try {
      if (!navigator.clipboard) {
        throw new Error('Clipboard API steht in diesem Browser/Kontext nicht zur Verfügung.');
      }
      await navigator.clipboard.writeText(forumMarkdown);
      setCopiedMode('markdown');
      setCopyError(null);
      setCopyFallbackText('');
      setCopyStatusMessage((previous) =>
        formatLiveRegionMessage('Forum-Zusammenfassung in die Zwischenablage kopiert.', previous)
      );
      window.setTimeout(() => setCopiedMode((curr) => (curr === 'markdown' ? null : curr)), 2500);
    } catch (error) {
      setCopiedMode(null);
      setCopyStatusMessage('');
      setCopyFallbackText(forumMarkdown);
      setCopyError(
        'Kopieren nicht möglich – der Browser hat den Zugriff abgelehnt oder die Seite ist unsicher.'
      );
      console.warn('[BOMModal] Zwischenablage-Zugriff fehlgeschlagen:', error);
    }
  };

  // Sekundäre Aktion: Kopiert die Stückliste als Roh-JSON in die Zwischenablage.
  const copyBomJsonToClipboard = async () => {
    const message = `Stückliste aus dem Schaltplan:\n\n\`\`\`json\n${bomJson}\n\`\`\``;
    try {
      if (!navigator.clipboard) {
        throw new Error('Clipboard API steht in diesem Browser/Kontext nicht zur Verfügung.');
      }
      await navigator.clipboard.writeText(message);
      setCopiedMode('json');
      setCopyError(null);
      setCopyFallbackText('');
      setCopyStatusMessage((previous) =>
        formatLiveRegionMessage('Stückliste als JSON in die Zwischenablage kopiert.', previous)
      );
      window.setTimeout(() => setCopiedMode((curr) => (curr === 'json' ? null : curr)), 2500);
    } catch (error) {
      setCopiedMode(null);
      setCopyStatusMessage('');
      setCopyFallbackText(`Stückliste aus dem Schaltplan:\n${bomJson}`);
      setCopyError(
        'Kopieren nicht möglich – der Browser hat den Zugriff abgelehnt oder die Seite ist unsicher.'
      );
      console.warn('[BOMModal] Zwischenablage-Zugriff fehlgeschlagen:', error);
    }
  };

  return (
    <AccessibleDialog
      open={open}
      onClose={() => setOpen(false)}
      title="Stückliste"
      description="Das brauchst du für den aktuellen Plan. Verwendet wird deine eingetragene Länge; nur wo keine eingetragen ist, zählt der geroutete Weg (100 px im Plan = 1 m) oder eine ausdrücklich benannte Annahme. Abweichungen und fehlende Längen stehen unten – rechne für die Montage trotzdem eine Reserve hinzu."
      className="min-h-0 max-w-2xl min-w-0"
    >
      <div
        data-testid="bom-scroll-body"
        tabIndex={0}
        role="region"
        aria-label="Inhalt der Stückliste"
        className="min-h-0 min-w-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto px-4 py-3 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-5 sm:py-3"
      >
        {assessment && (
          <section
            aria-labelledby="bom-status"
            data-testid="bom-release-status"
            data-status={assessment.status}
            className={`min-w-0 rounded-lg border px-3.5 py-2.5 break-words ${assessment.status === 'gesperrt' ? 'warn-card warn-card-critical flex-col' : 'border-border'}`}
          >
            <h3 id="bom-status" className="text-sm font-semibold">
              Dokumentstatus: {assessment.label}
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground" data-testid="bom-finding-counts">
              {assessment.counts.critical} kritisch · {assessment.counts.warning}{' '}
              {assessment.counts.warning === 1 ? 'Warnung' : 'Warnungen'} · {assessment.counts.info}{' '}
              {assessment.counts.info === 1 ? 'Hinweis' : 'Hinweise'}
            </p>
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
          <div className="rounded-lg border border-border bg-accent p-6 text-center">
            <p className="font-semibold">Dein Plan ist noch leer.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Füge zuerst Komponenten hinzu; danach entsteht hier deine Einkaufsliste.
            </p>
          </div>
        ) : (
          <>
            {componentEntries.length > 0 && (
              <section aria-labelledby="bom-components">
                <h3 id="bom-components" className="mb-1.5 text-sm font-semibold">
                  Bauteile
                </h3>
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {componentEntries.map(([type, count]) => {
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
                <ul className="divide-y divide-border rounded-lg border border-border">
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
                <ul className="space-y-2 rounded-lg border border-border p-3">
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

            {(lugEntries.length > 0 || recommendedEntries.length > 0) && (
              <section aria-labelledby="bom-accessories">
                <h3 id="bom-accessories" className="mb-2 font-semibold">
                  Anschluss- &amp; Installationsmaterial
                </h3>
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {lugEntries.map((lug) => (
                    <li key={lug.crossSection} className="flex min-w-0 gap-3 p-3">
                      <span className="min-w-10 shrink-0 font-mono font-bold">{lug.count} ×</span>
                      <span className="min-w-0 break-words">
                        <strong>{lug.label}</strong>
                        <span className="block text-sm text-muted-foreground">
                          2 Anschlüsse je DC-Leitung gerechnet; Lochdurchmesser (M6/M8/M10) am Bauteil prüfen.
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

            {pipeEntries.length > 0 && (
              <section aria-labelledby="bom-pipes">
                <h3 id="bom-pipes" className="mb-2 font-semibold">
                  Wasserleitungen
                </h3>
                <ul className="space-y-2 rounded-lg border border-border p-3">
                  {pipeEntries.map(([type, length]) => (
                    <li key={type}>
                      <strong>
                        {fmtMeters(length)} m {type === 'gray' ? 'Abwasserrohr' : 'Frischwasserrohr'}
                      </strong>
                      <span className="block text-sm text-muted-foreground">
                        Durchmesser, Anschlüsse und Reserve passend zu deinen Bauteilen ergänzen.
                      </span>
                    </li>
                  ))}
                </ul>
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
                        <>
                          {fmtMeters(entry.meters)} m{' '}
                          <em>(Platzhalter — Länge im Leitungs-Inspektor eintragen)</em>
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
          Planungshilfe nach technischen Richtwerten — ersetzt vor Inbetriebnahme (insbesondere bei 230 V nach
          DIN VDE 0100-721 und Lithium-Hochstromkreisen) keine Prüfung durch eine Elektrofachkraft.
        </p>
      </div>
      <div className="flex flex-col gap-2 border-t border-border px-4 py-3 sm:px-5">
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="bom-copy-status"
          className="sr-only"
        >
          {copyStatusMessage}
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
              className="mt-1 w-full rounded border border-border bg-card p-2 font-mono text-xs"
            />
          </div>
        )}
        <div
          data-testid="bom-actions"
          className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between"
        >
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setOpen(false)}
            className="min-h-11 text-muted-foreground hover:text-foreground"
          >
            Schließen
          </Button>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void copyForumMarkdown();
              }}
              disabled={empty || shareUrlPending}
              data-testid="bom-copy-markdown"
              title="Kompakte deutsche Markdown-Zusammenfassung inkl. Nur-Lese-Link für Foren kopieren"
              className="min-h-11 gap-1.5"
            >
              <ClipboardCopy className="h-4 w-4" aria-hidden="true" />
              {copiedMode === 'markdown' ? 'Kopiert!' : 'Forum-Zusammenfassung kopieren'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                void copyBomJsonToClipboard();
              }}
              disabled={empty}
              data-testid="bom-copy-json"
              title="Rohdaten der Stückliste als JSON kopieren"
              className="min-h-11 gap-1.5 text-muted-foreground hover:text-foreground"
            >
              {copiedMode === 'json' ? 'JSON kopiert!' : 'JSON kopieren'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={exportCsv}
              disabled={empty || !assessment?.canExportDocument}
              data-testid="bom-export-csv"
              title={
                empty
                  ? 'Keine Bauteile zum Exportieren im Plan.'
                  : assessment?.canExportDocument
                    ? 'Stückliste als CSV-Datei (Planstand und Dokumentstatus in jeder Zeile)'
                    : 'Gesperrt: kritische Befunde müssen zuerst behoben werden.'
              }
              className="min-h-11 gap-1.5"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              CSV exportieren
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={() => {
                void printReport();
              }}
              disabled={empty || !assessment?.canExportDocument || reportBusy}
              data-testid="bom-print-report"
              title={
                empty
                  ? 'Keine Bauteile für einen Druckbericht im Plan.'
                  : assessment?.canExportDocument
                    ? 'Druckbericht mit Schaltplan, Stückliste und Prüfbericht öffnen – im Druckdialog „Als PDF speichern“ wählen'
                    : 'Gesperrt: kritische Befunde müssen zuerst behoben werden.'
              }
              className="min-h-11 gap-1.5"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              {reportBusy ? 'Schaltplan wird aufgenommen…' : 'Druckbericht (PDF)'}
            </Button>
          </div>
        </div>
      </div>
    </AccessibleDialog>
  );
}
