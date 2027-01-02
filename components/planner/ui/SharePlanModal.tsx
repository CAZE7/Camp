'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, FileText, Frame, Lock, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import { RadioCardGroup, RadioCardOption } from '@/components/ui/RadioCardGroup';
import { siteUrl } from '@/lib/site';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { buildShareUrl, type ShareLinkMode } from '../../../store/sharePlan';
import { bomToForumMarkdown } from '../utils/bom';
import { useSharedPlannerValidation } from '../hooks/usePlannerValidation';
import { subscribeToShareModalOpen } from '../utils/modalEvents';
import { useCustomPresets } from '../../sidebar/useCustomPresets';
import { buildPlanExportSnapshot, type PlanExportSnapshot } from '../utils/planExportSnapshot';
import { useClipboardCopy } from '../hooks/useClipboardCopy';

interface ShareSnapshot extends PlanExportSnapshot {
  roUrl: string | null;
  editUrl: string | null;
  urlError: string | null;
}

const SHARE_COPY_ERROR_MESSAGE = 'Zwischenablage nicht verfügbar — bitte den Text unten manuell kopieren.';
const PINTEREST_EXPORT_CIRCUITS_HINT =
  'Bildexport erfordert eine Schaltplan-Ansicht (Detailplan oder Einlinien).';

export function resolveShareBaseUrl(): string {
  return typeof window !== 'undefined'
    ? `${window.location.origin}${window.location.pathname}`
    : siteUrl('/planer/');
}

/**
 * „Teilen & Forum-Export“-Dialog:
 *  - Standardmäßig schreibgeschützter Link (`#plan=...&view=ro`) für Foren,
 *    optional umschaltbar auf einen bearbeitbaren Link (`#plan=...`).
 *  - Direkt kopierbare deutsche Forum-Zusammenfassung (Markdown) mit Bauteilen,
 *    Kabelquerschnitten, Sicherungen, Eckdaten, offenen Warnungen und dem
 *    schreibgeschützten Link.
 *  - Hochformat-Export als 1000×1500-Pinterest-Pin (Teilen-Menü oder Download).
 */
export function SharePlanModal() {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<ShareLinkMode>('readonly');
  const [snapshot, setSnapshot] = useState<ShareSnapshot | null>(null);
  const [exportingPinterest, setExportingPinterest] = useState(false);
  const [pinterestFeedback, setPinterestFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);
  const [pinterestStatusMessage, setPinterestStatusMessage] = useState('');
  const exportInFlightRef = useRef(false);
  const viewMode = usePlannerStore((state) => state.viewMode);
  const planView = usePlannerStore((state) => state.planView ?? 'detail');
  const isCircuitsView = viewMode === 'electric' && planView === 'circuits';
  const {
    copiedTarget,
    statusMessage: copyStatusMessage,
    error: copyError,
    fallbackText,
    copy: copyToClipboard,
    clearCopied,
    reset: resetCopyState,
  } = useClipboardCopy<'url' | 'markdown'>();
  const copiedUrl = copiedTarget === 'url';
  const copiedMarkdown = copiedTarget === 'markdown';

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
    const handleOpen = async () => {
      const state = usePlannerStore.getState();
      const exportSnapshot = buildPlanExportSnapshot(
        state,
        sharedValidationRef.current,
        customPresetsRef.current
      );

      let roUrl: string | null = null;
      let editUrl: string | null = null;
      let urlError: string | null = null;

      if (!exportSnapshot.projectEmpty) {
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
        const planPayload = {
          viewMode,
          season,
          energyBalanceRegionId,
          energyBalanceMonth,
          nodes,
          edges,
          waterNodes,
          waterEdges,
        };
        const base = resolveShareBaseUrl();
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
        ...exportSnapshot,
        roUrl,
        editUrl,
        urlError,
      });
      setMode('readonly');
      resetCopyState();
      setPinterestFeedback(null);
      setPinterestStatusMessage('');
      setOpen(true);
    };

    return subscribeToShareModalOpen(() => {
      void handleOpen();
    });
  }, [resetCopyState]);

  const activeUrl = mode === 'readonly' ? (snapshot?.roUrl ?? '') : (snapshot?.editUrl ?? '');

  const forumMarkdown = useMemo(() => {
    if (!snapshot || snapshot.empty) return '';
    return bomToForumMarkdown(snapshot.bom, {
      viewMode: snapshot.viewMode,
      shareUrl: snapshot.roUrl,
      metrics: snapshot.viewMode === 'water' ? undefined : snapshot.metrics,
      warnings: snapshot.warnings,
      hasCriticalFindings: snapshot.hasCriticalFindings,
      planFingerprint: snapshot.planFingerprint,
    });
  }, [snapshot]);

  const copyText = (text: string, target: 'url' | 'markdown') => {
    if (!text) return;
    setPinterestStatusMessage('');
    void copyToClipboard({
      target,
      text,
      statusMessage:
        target === 'url'
          ? 'Freigabe-Link in die Zwischenablage kopiert.'
          : 'Forum-Zusammenfassung in die Zwischenablage kopiert.',
      errorMessage: SHARE_COPY_ERROR_MESSAGE,
    });
  };

  const handleExportPinterest = useCallback(async () => {
    const current = usePlannerStore.getState();
    const activeNodes = current.viewMode === 'water' ? current.waterNodes : current.nodes;
    if (activeNodes.length === 0) {
      const emptyFeedback = {
        type: 'info' as const,
        message: 'Nichts zu exportieren — platziere zuerst Komponenten.',
      };
      setPinterestFeedback(emptyFeedback);
      setPinterestStatusMessage(emptyFeedback.message);
      return;
    }
    if (current.viewMode === 'electric' && current.planView === 'circuits') {
      const circuitsFeedback = {
        type: 'info' as const,
        message: PINTEREST_EXPORT_CIRCUITS_HINT,
      };
      setPinterestFeedback(circuitsFeedback);
      setPinterestStatusMessage(circuitsFeedback.message);
      return;
    }
    if (exportInFlightRef.current) return;
    exportInFlightRef.current = true;
    setExportingPinterest(true);
    setPinterestFeedback(null);
    setPinterestStatusMessage('Pinterest-Pin wird erstellt…');
    try {
      const { exportPlanImage } = await import('../utils/exportPlanImage');
      const result = await exportPlanImage('pinterest');
      setPinterestFeedback(result);
      setPinterestStatusMessage(result.message);
    } catch {
      const fallbackError = {
        type: 'error' as const,
        message: 'Pinterest-Pin-Export fehlgeschlagen. Bitte versuche es erneut.',
      };
      setPinterestFeedback(fallbackError);
      setPinterestStatusMessage(fallbackError.message);
    } finally {
      exportInFlightRef.current = false;
      setExportingPinterest(false);
    }
  }, []);

  const activeViewEmpty = Boolean(snapshot?.empty);
  const activeDomainLabel = snapshot?.viewMode === 'water' ? 'Wasserplan' : 'Elektrikplan';
  const populatedDomainLabel = snapshot?.viewMode === 'water' ? 'Elektrik' : 'Wasser';
  const activeViewEmptyMarkdownHint = activeViewEmpty
    ? `Der aktive ${activeDomainLabel} ist leer — wechsle in den Bereich „${populatedDomainLabel}“, um eine Forum-Zusammenfassung zu erzeugen.`
    : null;
  const activeViewEmptyPinterestHint = activeViewEmpty
    ? `Der aktive ${activeDomainLabel} ist leer — wechsle in den Bereich „${populatedDomainLabel}“, um einen Pinterest-Pin zu exportieren.`
    : null;
  const pinterestDisabled = activeViewEmpty || isCircuitsView;
  const pinterestDisabledReason =
    activeViewEmptyPinterestHint ?? (isCircuitsView ? PINTEREST_EXPORT_CIRCUITS_HINT : undefined);
  const liveStatusMessage = pinterestStatusMessage || copyStatusMessage;

  return (
    <AccessibleDialog
      open={open}
      onClose={() => setOpen(false)}
      title="Teilen & Forum-Export"
      description="Erstelle einen Link zum Plan, kopiere eine kompakte Markdown-Zusammenfassung für Camper-Foren oder exportiere einen Pinterest-Pin."
      className="min-h-0 max-w-2xl min-w-0"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-5">
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="share-copy-status"
          className="sr-only"
        >
          {liveStatusMessage}
        </div>
        {snapshot?.projectEmpty ? (
          <p className="rounded-lg border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
            Der Plan ist noch leer — füge zuerst Bauteile hinzu, bevor du ihn teilst.
          </p>
        ) : (
          <>
            {/* Freigabe-Modus */}
            {!snapshot?.urlError && (
              <section className="flex flex-col gap-2" aria-labelledby="share-mode-label">
                <span
                  id="share-mode-label"
                  className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                >
                  Freigabe-Modus
                </span>
                <RadioCardGroup<ShareLinkMode>
                  value={mode}
                  onChange={(nextMode) => {
                    setMode(nextMode);
                    clearCopied('url');
                  }}
                  aria-labelledby="share-mode-label"
                  className="grid grid-cols-1 gap-1.5 rounded-lg border border-border bg-muted/40 p-1 sm:grid-cols-2"
                >
                  <RadioCardOption
                    value="readonly"
                    data-testid="share-mode-ro"
                    className="flex min-h-10 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium sm:text-sm"
                    selectedClassName="border border-control-border bg-card text-foreground"
                    unselectedClassName="border border-transparent text-muted-foreground hover:text-foreground"
                  >
                    <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Nur-Lese-Link (für Foren)
                  </RadioCardOption>
                  <RadioCardOption
                    value="editable"
                    data-testid="share-mode-edit"
                    className="flex min-h-10 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium sm:text-sm"
                    selectedClassName="border border-control-border bg-card text-foreground"
                    unselectedClassName="border border-transparent text-muted-foreground hover:text-foreground"
                  >
                    <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Bearbeitbarer Link
                  </RadioCardOption>
                </RadioCardGroup>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {mode === 'readonly'
                    ? 'Ideal für Forenbeiträge: Helfer sehen deinen Plan schreibgeschützt, ohne dass ihr eigener lokaler Plan überschrieben wird.'
                    : 'Empfänger können den Plan nach Rückfrage direkt übernehmen, anpassen und als neuen Link zurückschicken.'}
                </p>
              </section>
            )}

            {/* Freigabe-URL */}
            <section className="flex flex-col gap-1.5">
              {snapshot?.urlError ? (
                <>
                  <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    Freigabe-URL
                  </span>
                  <div role="alert" className="warn-card warn-card-warning p-3 text-xs">
                    {snapshot.urlError}
                  </div>
                </>
              ) : (
                <>
                  <label
                    htmlFor="share-plan-url-input"
                    className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                  >
                    Freigabe-URL
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      id="share-plan-url-input"
                      data-testid="share-url-input"
                      type="text"
                      readOnly
                      value={activeUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      className="min-h-10 flex-1 rounded-md border border-control-border bg-muted/30 px-3 font-mono text-xs text-foreground focus:ring-2 focus:ring-ring focus:outline-none"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="share-copy-url"
                      onClick={() => copyText(activeUrl, 'url')}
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
                </>
              )}
            </section>

            {/* Forum-Zusammenfassung (Markdown) */}
            <section className="flex flex-col gap-2 border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  id="share-markdown-preview-label"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  Forum-Zusammenfassung (Markdown)
                </span>
                {snapshot && !activeViewEmpty && snapshot.warnings.length > 0 && (
                  <span
                    data-testid="share-warnings-badge"
                    className="inline-flex items-center gap-1 rounded-[2px] border border-border bg-muted px-2 py-0.5 text-xs font-medium text-foreground"
                  >
                    <AlertTriangle className="h-3 w-3 text-warning" aria-hidden="true" />
                    {snapshot.hasCriticalFindings
                      ? `Entwurf · ${snapshot.warnings.length} Befund(e)`
                      : `${snapshot.warnings.length} Hinweis(e)`}
                  </span>
                )}
              </div>
              {activeViewEmptyMarkdownHint ? (
                <p
                  data-testid="share-markdown-empty-hint"
                  className="rounded-md border border-border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground"
                >
                  {activeViewEmptyMarkdownHint}
                </p>
              ) : (
                <pre
                  data-testid="share-markdown-preview"
                  tabIndex={0}
                  role="region"
                  aria-labelledby="share-markdown-preview-label"
                  className="max-h-44 overflow-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
                >
                  {forumMarkdown}
                </pre>
              )}
            </section>

            {/* Pinterest-Pin-Export */}
            <section
              className="flex flex-col gap-2 border-t border-border pt-4"
              aria-labelledby="share-pinterest-label"
            >
              <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span
                    id="share-pinterest-label"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-foreground uppercase"
                  >
                    <Frame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Pinterest-Pin (2:3, 1000 × 1500)
                  </span>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Exportiert deinen Plan als Hochformat-Karte mit Kennzahlen — auf Mobilgeräten direkt fürs
                    Teilen-Menü oder als PNG-Datei zum Hochladen bei Pinterest.
                  </p>
                  {activeViewEmptyPinterestHint ? (
                    <p data-testid="share-pinterest-empty-hint" className="text-xs text-muted-foreground">
                      {activeViewEmptyPinterestHint}
                    </p>
                  ) : (
                    isCircuitsView && (
                      <p
                        data-testid="share-pinterest-circuits-hint"
                        className="text-xs text-muted-foreground"
                      >
                        {PINTEREST_EXPORT_CIRCUITS_HINT}
                      </p>
                    )
                  )}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="share-export-pinterest"
                  onClick={() => void handleExportPinterest()}
                  disabled={pinterestDisabled}
                  busy={exportingPinterest}
                  title={pinterestDisabledReason}
                  className="min-h-11 shrink-0 gap-1.5"
                >
                  <Frame className="h-4 w-4" aria-hidden="true" />
                  {exportingPinterest ? 'Pinterest-Pin wird erstellt…' : 'Pinterest-Pin exportieren'}
                </Button>
              </div>
              {pinterestFeedback &&
                (pinterestFeedback.type === 'error' ? (
                  <div role="alert" className="warn-card warn-card-warning p-3 text-xs">
                    {pinterestFeedback.message}
                  </div>
                ) : (
                  <p
                    data-testid="share-pinterest-feedback"
                    className="text-xs leading-relaxed text-muted-foreground"
                  >
                    {pinterestFeedback.message}
                  </p>
                ))}
            </section>

            {copyError && (
              <div role="alert" className="warn-card warn-card-warning flex-col p-3 text-xs">
                <p className="font-semibold">{copyError}</p>
                {fallbackText && (
                  <>
                    <label htmlFor="share-copy-fallback" className="mt-2 block text-xs text-muted-foreground">
                      Alternativ zum manuellen Kopieren (bereits vorausgewählt):
                    </label>
                    <textarea
                      id="share-copy-fallback"
                      data-testid="share-copy-fallback"
                      readOnly
                      value={fallbackText}
                      rows={4}
                      onFocus={(e) => e.currentTarget.select()}
                      className="mt-1 w-full rounded border border-control-border bg-card p-2 font-mono text-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    />
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>

      <div
        data-testid="share-actions"
        className="flex shrink-0 flex-col-reverse gap-2 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setOpen(false)}
          className="min-h-11 text-muted-foreground hover:text-foreground"
        >
          Schließen
        </Button>
        {!snapshot?.empty && (
          <Button
            type="button"
            variant="default"
            size="sm"
            data-testid="share-copy-markdown"
            onClick={() => copyText(forumMarkdown, 'markdown')}
            disabled={!forumMarkdown}
            className="min-h-11 gap-2"
          >
            {copiedMarkdown ? (
              <Check className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            {copiedMarkdown ? 'Forum-Zusammenfassung kopiert!' : 'Forum-Zusammenfassung kopieren (Markdown)'}
          </Button>
        )}
      </div>
    </AccessibleDialog>
  );
}
