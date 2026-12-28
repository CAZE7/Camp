'use client';

import { useState } from 'react';
import { ArrowLeft, CopyPlus, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { useProjectLibraryStore } from '../../../store/useProjectLibraryStore';
import { buildCleanEntryUrl } from '../hooks/usePlannerEntryPlan';
import { requestAutoFit } from '../../../lib/planner/viewportIntent';
import type { PlannerFlowNode, PlannerWaterEdge } from '../../../store/slices/types';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';

function clearShareHashFromUrl() {
  if (typeof window === 'undefined') return;
  const cleanUrl = buildCleanEntryUrl(window.location);
  window.history.replaceState(null, '', cleanUrl);
}

/**
 * Schlanke Hinweis-Leiste direkt unter der Planer-Werkzeugleiste, wenn ein
 * schreibgeschützter Teilen-Link (`#plan=...&view=ro`) geöffnet wurde.
 *
 * Bietet genau zwei klare Auswege:
 *  - „Zurück zu meinem Plan“: verlässt die isolierte Ansicht und stellt den
 *    eigenen lokalen Plan unverändert wieder her.
 *  - „Als Kopie bearbeiten“: legt den geteilten Plan als neues Projekt in der
 *    Bibliothek an (oder übernimmt ihn im Fallback-Modus undo-fähig).
 */
export function ReadOnlyShareBanner() {
  const readOnlyShare = usePlannerStore((state) => state.readOnlyShare);
  const [busy, setBusy] = useState(false);

  if (!readOnlyShare) return null;

  const handleBackToOwnPlan = () => {
    if (busy) return;
    usePlannerStore.getState().exitReadOnlyShare();
    clearShareHashFromUrl();
    requestAutoFit({ delayMs: 50 });
    void useProjectLibraryStore.getState().initialize();
    usePlannerStore.getState().setPlannerMessage({
      type: 'info',
      message: 'Zurück zu deinem eigenen Plan.',
    });
  };

  const handleEditAsCopy = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const plannerState = usePlannerStore.getState();
      const sharedPlan = plannerState.readOnlySharePlan;
      if (!sharedPlan) {
        plannerState.promoteReadOnlyShareToEditable();
        clearShareHashFromUrl();
        return;
      }

      const library = useProjectLibraryStore.getState();
      if (library.storageMode === 'indexeddb') {
        if (!library.initialized) {
          // Erst den eigenen Plan wiederherstellen, damit die Bibliothek ihn
          // korrekt registriert, bevor der geteilte Plan als Kopie angelegt wird.
          plannerState.exitReadOnlyShare();
          await useProjectLibraryStore.getState().initialize();
        }
        const refreshedLibrary = useProjectLibraryStore.getState();
        if (refreshedLibrary.storageMode === 'indexeddb' && refreshedLibrary.initialized) {
          const created = await refreshedLibrary.importProjectAsNew(sharedPlan, 'Geteilter Plan (Kopie)');
          if (created) {
            clearShareHashFromUrl();
            requestAutoFit({ delayMs: 50 });
            usePlannerStore.getState().setPlannerMessage({
              type: 'success',
              message: `Kopie „${created.title}“ angelegt — dein eigener Plan bleibt in der Projektbibliothek erhalten.`,
            });
            return;
          }
        }
      }

      // Fallback-Modus (ohne IndexedDB): entweder noch im readOnly-Zustand
      // direkt promoten oder (falls oben bereits beendet) undo-fähig importieren.
      const currentAfter = usePlannerStore.getState();
      if (currentAfter.readOnlyShare) {
        currentAfter.promoteReadOnlyShareToEditable();
      } else {
        currentAfter.importProject({
          viewMode: sharedPlan.viewMode,
          season: sharedPlan.season,
          energyBalanceRegionId: sharedPlan.energyBalanceRegionId,
          energyBalanceMonth: sharedPlan.energyBalanceMonth,
          nodes: sharedPlan.nodes as PlannerFlowNode[],
          edges: sharedPlan.edges as Edge<CableEdgeData>[],
          waterNodes: sharedPlan.waterNodes as PlannerFlowNode[],
          waterEdges: sharedPlan.waterEdges as PlannerWaterEdge[],
        });
      }
      clearShareHashFromUrl();
      requestAutoFit({ delayMs: 50 });
      usePlannerStore.getState().setPlannerMessage({
        type: 'success',
        message:
          'Kopie zur Bearbeitung geöffnet — mit Rückgängig (Strg+Z) kommst du zu deinem vorherigen Plan zurück.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="readonly-share-banner"
      className="z-chrome flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/60 px-3 py-1.5 text-sm text-foreground sm:px-4"
    >
      <div className="flex min-w-0 items-center gap-2">
        <Lock className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <p className="text-xs leading-snug font-medium sm:text-sm">
          Schreibgeschützte Ansicht — Dein eigener Plan bleibt unverändert.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleBackToOwnPlan}
          disabled={busy}
          data-testid="readonly-back-to-own"
          className="h-8 gap-1.5 px-2.5 text-xs"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Zurück zu meinem Plan
        </Button>
        <Button
          type="button"
          variant="default"
          size="sm"
          onClick={() => void handleEditAsCopy()}
          disabled={busy}
          data-testid="readonly-edit-as-copy"
          className="h-8 gap-1.5 px-2.5 text-xs"
        >
          <CopyPlus className="h-3.5 w-3.5" aria-hidden="true" />
          Als Kopie bearbeiten
        </Button>
      </div>
    </div>
  );
}
