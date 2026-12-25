'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, FileText, Lock, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { buildShareUrl, type ShareLinkMode } from '../../../store/sharePlan';
import {
  bomToForumMarkdown,
  buildBom,
  computeForumMetrics,
  type BomData,
  type ForumMarkdownMetrics,
  type ForumMarkdownWarning,
} from '../utils/bom';
import {
  verificationReportFor,
  verificationSummary,
  verificationWarnings,
} from '../utils/verificationWarnings';
import { buildDomainWarnings } from '../utils/domainWarnings';
import { assessRelease } from '../utils/releaseStatus';
import { useSharedPlannerValidation } from '../hooks/usePlannerValidation';
import { subscribeToShareModalOpen } from '../utils/shareModalEvents';
import { formatLiveRegionMessage } from '../utils/editCommands';

interface ShareSnapshot {
  roUrl: string | null;
  editUrl: string | null;
  urlError: string | null;
  bom: BomData;
  metrics: ForumMarkdownMetrics;
  warnings: ForumMarkdownWarning[];
  hasCriticalFindings: boolean;
  planFingerprint: string;
  empty: boolean;
}

/**
 * „Teilen & Forum-Export“-Dialog:
 *  - Standardmäßig schreibgeschützter Link (`#plan=...&view=ro`) für Foren,
 *    optional umschaltbar auf einen bearbeitbaren Link (`#plan=...`).
 *  - Direkt kopierbare deutsche Forum-Zusammenfassung (Markdown) mit Bauteilen,
 *    Kabelquerschnitten, Sicherungen, Eckdaten, offenen Warnungen und dem
 *    schreibgeschützten Link.
 */
export function SharePlanModal() {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<ShareLinkMode>('readonly');
  const [snapshot, setSnapshot] = useState<ShareSnapshot | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [copyStatusMessage, setCopyStatusMessage] = useState('');
  const [copyError, setCopyError] = useState<string | null>(null);
  const [fallbackText, setFallbackText] = useState<string | null>(null);

  const sharedValidation = useSharedPlannerValidation();
  const sharedValidationRef = useRef(sharedValidation);
  useEffect(() => {
    sharedValidationRef.current = sharedValidation;
  }, [sharedValidation]);

  useEffect(() => {
    const handleOpen = async () => {
      const state = usePlannerStore.getState();
      const { nodes, edges, waterNodes, waterEdges, viewMode, season, lockedMutationErrors, waterWarning } =
        state;
      const empty = nodes.length + waterNodes.length === 0;

      const bom = buildBom({ nodes, edges, waterNodes, waterEdges });
      const metrics = computeForumMetrics(nodes, season);
      const report = verificationReportFor(nodes, edges);
      const summary = verificationSummary(report);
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
      const assessment = assessRelease(
        nodes.length + waterNodes.length > 0 ? summary : null,
        nodes.length + waterNodes.length,
        unifiedFindings
      );
      const warnings: ForumMarkdownWarning[] = unifiedFindings.map((w) => ({
        severity: w.severity,
        message: w.message,
      }));

      let roUrl: string | null = null;
      let editUrl: string | null = null;
      let urlError: string | null = null;

      if (!empty) {
        const planPayload = { viewMode, season, nodes, edges, waterNodes, waterEdges };
        const base =
          typeof window !== 'undefined'
            ? `${window.location.origin}${window.location.pathname}`
            : 'https://camper-elektrik.de/planer/';
        try {
          [roUrl, editUrl] = await Promise.all([
            buildShareUrl(planPayload, base, { readOnly: true }),
            buildShareUrl(planPayload, base, { readOnly: false }),
          ]);
        } catch (error) {
          urlError =
            error instanceof Error
              ? error.message
              : 'Link konnte nicht erstellt werden. Bitte stattdessen „Projekt speichern“ (.json) verwenden.';
        }
      }

      setSnapshot({
        roUrl,
        editUrl,
        urlError,
        bom,
        metrics,
        warnings,
        hasCriticalFindings: !assessment.canExportDocument && !empty,
        planFingerprint: assessment.planFingerprintHash ?? 'kein-planstand',
        empty,
      });
      setMode('readonly');
      setCopiedUrl(false);
      setCopiedMarkdown(false);
      setCopyStatusMessage('');
      setCopyError(null);
      setFallbackText(null);
      setOpen(true);
    };

    return subscribeToShareModalOpen(() => {
      void handleOpen();
    });
  }, []);

  const activeUrl = mode === 'readonly' ? (snapshot?.roUrl ?? '') : (snapshot?.editUrl ?? '');

  const forumMarkdown = useMemo(() => {
    if (!snapshot || snapshot.empty) return '';
    return bomToForumMarkdown(snapshot.bom, {
      shareUrl: snapshot.roUrl,
      metrics: snapshot.metrics,
      warnings: snapshot.warnings,
      hasCriticalFindings: snapshot.hasCriticalFindings,
      planFingerprint: snapshot.planFingerprint,
    });
  }, [snapshot]);

  const copyText = async (text: string, target: 'url' | 'markdown') => {
    if (!text) return;
    try {
      if (!navigator.clipboard) {
        throw new Error('Clipboard API steht in diesem Browser nicht zur Verfügung.');
      }
      await navigator.clipboard.writeText(text);
      setCopyError(null);
      setFallbackText(null);
      if (target === 'url') {
        setCopiedUrl(true);
        setCopyStatusMessage((previous) =>
          formatLiveRegionMessage('Freigabe-Link in die Zwischenablage kopiert.', previous)
        );
        window.setTimeout(() => setCopiedUrl(false), 2500);
      } else {
        setCopiedMarkdown(true);
        setCopyStatusMessage((previous) =>
          formatLiveRegionMessage('Forum-Zusammenfassung in die Zwischenablage kopiert.', previous)
        );
        window.setTimeout(() => setCopiedMarkdown(false), 2500);
      }
    } catch {
      setCopyStatusMessage('');
      setCopyError('Zwischenablage nicht verfügbar — bitte den Text unten manuell kopieren.');
      setFallbackText(text);
    }
  };

  return (
    <AccessibleDialog
      open={open}
      onClose={() => setOpen(false)}
      title="Teilen & Forum-Export"
      description="Erstelle einen Link zum Plan oder kopiere eine kompakte Markdown-Zusammenfassung für Camper-Foren."
      className="min-h-0 max-w-2xl min-w-0"
    >
      <div className="flex flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-5">
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="share-copy-status"
          className="sr-only"
        >
          {copyStatusMessage}
        </div>
        {snapshot?.empty ? (
          <p className="rounded-lg border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
            Der Plan ist noch leer — füge zuerst Bauteile hinzu, bevor du ihn teilst.
          </p>
        ) : (
          <>
            {/* Freigabe-Modus */}
            <section className="flex flex-col gap-2" aria-labelledby="share-mode-label">
              <span
                id="share-mode-label"
                className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
              >
                Freigabe-Modus
              </span>
              <div
                role="radiogroup"
                aria-labelledby="share-mode-label"
                className="grid grid-cols-1 gap-1.5 rounded-lg border border-border bg-muted/40 p-1 sm:grid-cols-2"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={mode === 'readonly'}
                  data-testid="share-mode-ro"
                  onClick={() => {
                    setMode('readonly');
                    setCopiedUrl(false);
                  }}
                  className={`flex min-h-10 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:text-sm ${
                    mode === 'readonly'
                      ? 'bg-card text-foreground shadow-xs ring-1 ring-border'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Nur-Lese-Link (für Foren)
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={mode === 'editable'}
                  data-testid="share-mode-edit"
                  onClick={() => {
                    setMode('editable');
                    setCopiedUrl(false);
                  }}
                  className={`flex min-h-10 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:text-sm ${
                    mode === 'editable'
                      ? 'bg-card text-foreground shadow-xs ring-1 ring-border'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Bearbeitbarer Link
                </button>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {mode === 'readonly'
                  ? 'Ideal für Forenbeiträge: Helfer sehen deinen Plan schreibgeschützt, ohne dass ihr eigener lokaler Plan überschrieben wird.'
                  : 'Empfänger können den Plan nach Rückfrage direkt übernehmen, anpassen und als neuen Link zurückschicken.'}
              </p>
            </section>

            {/* Freigabe-URL */}
            <section className="flex flex-col gap-1.5">
              <label
                htmlFor="share-plan-url-input"
                className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
              >
                Freigabe-URL
              </label>
              {snapshot?.urlError ? (
                <div role="alert" className="warn-card warn-card-warning p-3 text-xs">
                  {snapshot.urlError}
                </div>
              ) : (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="share-plan-url-input"
                    data-testid="share-url-input"
                    type="text"
                    readOnly
                    value={activeUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-h-10 flex-1 rounded-md border border-border bg-muted/30 px-3 font-mono text-xs text-foreground focus:ring-2 focus:ring-ring focus:outline-none"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="share-copy-url"
                    onClick={() => void copyText(activeUrl, 'url')}
                    disabled={!activeUrl}
                    className="min-h-10 shrink-0 gap-1.5"
                  >
                    {copiedUrl ? (
                      <Check className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Copy className="h-4 w-4" aria-hidden="true" />
                    )}
                    {copiedUrl ? 'Link kopiert!' : 'Link kopieren'}
                  </Button>
                </div>
              )}
            </section>

            {/* Forum-Zusammenfassung (Markdown) */}
            <section className="flex flex-col gap-2 border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  Forum-Zusammenfassung (Markdown)
                </span>
                {snapshot && snapshot.warnings.length > 0 && (
                  <span
                    data-testid="share-warnings-badge"
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground"
                  >
                    <AlertTriangle className="h-3 w-3 text-warning" aria-hidden="true" />
                    {snapshot.hasCriticalFindings
                      ? `Entwurf · ${snapshot.warnings.length} Befund(e)`
                      : `${snapshot.warnings.length} Hinweis(e)`}
                  </span>
                )}
              </div>
              <pre
                data-testid="share-markdown-preview"
                className="max-h-56 overflow-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-foreground"
              >
                {forumMarkdown}
              </pre>
              <Button
                type="button"
                variant="default"
                size="sm"
                data-testid="share-copy-markdown"
                onClick={() => void copyText(forumMarkdown, 'markdown')}
                disabled={!forumMarkdown}
                className="min-h-11 w-full gap-2"
              >
                {copiedMarkdown ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                {copiedMarkdown
                  ? 'Forum-Zusammenfassung kopiert!'
                  : 'Forum-Zusammenfassung kopieren (Markdown)'}
              </Button>
            </section>

            {copyError && (
              <div role="alert" className="warn-card warn-card-warning p-3 text-xs">
                <p className="font-semibold">{copyError}</p>
                {fallbackText && (
                  <textarea
                    readOnly
                    value={fallbackText}
                    rows={4}
                    onFocus={(e) => e.currentTarget.select()}
                    className="mt-2 w-full rounded border border-border bg-card p-2 font-mono text-xs"
                  />
                )}
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex justify-end border-t border-border px-4 py-3 sm:px-5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setOpen(false)}
          className="min-h-10 text-muted-foreground hover:text-foreground"
        >
          Schließen
        </Button>
      </div>
    </AccessibleDialog>
  );
}
