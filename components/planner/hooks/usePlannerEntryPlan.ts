'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { useAppStore } from '../../../lib/store';
import { requestConfirm } from '../../ui/ConfirmDialog';
import { decodeSharePlan } from '../../../store/sharePlan';
import { usePlannerStore } from '../../../store/usePlannerStore';
import type { PlannerFlowNode, PlannerWaterEdge } from '../../../store/slices/types';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import { LEGACY_PLANNER_STORAGE_KEY, PLANNER_STORAGE_KEY } from '@/lib/storageKeys';
import {
  isStarterPlan,
  planFingerprint,
  primeStarterPlanFingerprint,
  shouldLoadStarterPlan,
  PLANNER_TEMPLATES,
  STARTER_TEMPLATE_ID,
  templateIdFromSearch,
  TEMPLATES_DICT,
} from '../templates';
import { cancelAutoFit, requestAutoFit } from '../../../lib/planner/viewportIntent';

/**
 * components/planner/hooks/usePlannerEntryPlan.ts — was beim Öffnen von
 * `/planer/` auf der Zeichenfläche liegt.
 *
 * Rangfolge (erste passende Stufe gewinnt, danach ist der Einstieg erledigt):
 *   1. Geteilter Plan (`#plan=…`) — der Foren-Helfer sieht exakt den Plan,
 *      um den es im Beitrag geht.
 *   2. Vorlage aus dem Ratgeber (`?template=ladebooster-solar`) — der im Text
 *      erklärte Aufbau steht fertig gezeichnet da.
 *   3. Beispiel-Setup beim allerersten Besuch — keine leere Zeichenfläche,
 *      die Erstbesucher ratlos zurücklässt.
 *
 * Ein eigener, gespeicherter Plan wird von keiner Stufe still überschrieben:
 * Stufen 1–2 fragen nach, wenn auf der Fläche schon ein eigener Plan liegt
 * (das unveränderte Beispiel-Setup zählt nicht als eigener Plan; ein
 * bearbeitetes Beispiel-Setup — z. B. Batterie auf 300 Ah, H5 — dagegen schon).
 */

export type EntryPlanNotice = { type: 'success' | 'error' | 'info'; message: string } | null;

function hasPersistedPlan(): boolean {
  try {
    return (
      window.localStorage.getItem(PLANNER_STORAGE_KEY) !== null ||
      window.localStorage.getItem(LEGACY_PLANNER_STORAGE_KEY) !== null
    );
  } catch {
    return false;
  }
}

/**
 * Entfernt nur die Einstiegs-Parameter (`?template=…` und `#plan=…`) aus der
 * Adresszeile, lässt aber Kampagnen-/Tracking-Parameter (`utm_*` usw.) und
 * fremde Anker unangetastet (N7).
 */
export function buildCleanEntryUrl(location: Pick<Location, 'pathname' | 'search' | 'hash'>): string {
  const searchParams = new URLSearchParams(location.search);
  searchParams.delete('template');
  const nextSearch = searchParams.toString();

  let nextHash = location.hash;
  if (nextHash.includes('plan=')) {
    const hashParams = new URLSearchParams(nextHash.startsWith('#') ? nextHash.slice(1) : nextHash);
    hashParams.delete('plan');
    const rest = hashParams.toString();
    nextHash = rest ? `#${rest}` : '';
  }

  return `${location.pathname}${nextSearch ? `?${nextSearch}` : ''}${nextHash}`;
}

/** Einstieg: automatischer Einpass nach dem Laden (Zuständigkeit: viewportIntent). */
function fitViewSoon() {
  requestAutoFit({ delayMs: 50 });
}

function cancelFitViewSoon() {
  cancelAutoFit();
}

export function usePlannerEntryPlan(): {
  notice: EntryPlanNotice;
  dismissNotice: () => void;
  /**
   * Läuft der Einstieg noch? `true`, solange die Rangfolge (geteilter Plan →
   * Vorlage → Beispiel) noch nicht entschieden hat. Der Wert ist rein
   * informativ: Er steuert nichts, er macht nur abfragbar, wann ein Bild der
   * Anwendung ihren Einstiegszustand zeigt und wann den fertigen Plan.
   */
  entryPending: boolean;
} {
  const [notice, setNotice] = useState<EntryPlanNotice>(null);
  const handled = useRef(false);
  // Startet als `true`: Auch der allererste Render liegt VOR der Entscheidung.
  // Ein Plan, der beim Öffnen schon im Speicher lag, wird zwar nicht neu
  // geladen — aber die Frage „ist das mein Plan?“ beantwortet erst der Effekt.
  //
  // Einzige Ausnahme: ein Store ohne die beiden Einstiegs-Aktionen. Dann gibt
  // es nichts zu entscheiden, und der Einstieg ist von Anfang an durch — sonst
  // bliebe der Anker für immer „offen“. Das steht im Initialisierer und nicht
  // im Effekt: Ein synchrones `setState` im Effektkörper löste eine zweite
  // Renderrunde aus (`react-hooks/set-state-in-effect`).
  const [entryPending, setEntryPending] = useState(() => {
    const state = usePlannerStore.getState();
    return typeof state.applyTemplate === 'function' && typeof state.importProject === 'function';
  });
  const setHasOnboarded = useAppStore((state) => state.setHasOnboarded);

  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    let alive = true;
    const scheduleFit = () => {
      if (alive) fitViewSoon();
    };

    const initialState = usePlannerStore.getState();
    // Ohne die beiden Aktionen gibt es keinen Einstieg zu entscheiden — der
    // Initialisierer oben hat den Zustand dann schon geschlossen.
    if (typeof initialState.applyTemplate !== 'function' || typeof initialState.importProject !== 'function')
      return;

    const hasOwnPlan = () => {
      const current = usePlannerStore.getState();
      if (current.waterNodes.length > 0) return true;
      return (
        current.nodes.length > 0 &&
        !isStarterPlan(current.nodes, current.edges, {
          layoutPending: current.templateStructurePending,
        })
      );
    };

    const isSameAsCurrentPlan = (
      nextNodes: readonly {
        id: string;
        type?: string;
        position?: { x: number; y: number };
        data?: unknown;
      }[],
      nextEdges: readonly {
        id: string;
        source?: string;
        target?: string;
        sourceHandle?: string | null;
        targetHandle?: string | null;
        data?: unknown;
      }[],
      nextWaterNodes: readonly {
        id: string;
        type?: string;
        position?: { x: number; y: number };
        data?: unknown;
      }[] = [],
      nextWaterEdges: readonly {
        id: string;
        source?: string;
        target?: string;
        sourceHandle?: string | null;
        targetHandle?: string | null;
        data?: unknown;
      }[] = []
    ): boolean => {
      const current = usePlannerStore.getState();
      return (
        planFingerprint(current.nodes, current.edges) === planFingerprint(nextNodes, nextEdges) &&
        planFingerprint(current.waterNodes, current.waterEdges) ===
          planFingerprint(nextWaterNodes, nextWaterEdges)
      );
    };

    /**
     * Rückfrage vor dem Ersetzen eines eigenen Plans. `requestConfirm` statt
     * `window.confirm`: ein nativer Browser-Dialog ist auf dem Handy ein
     * Systemfenster ohne das Design der Anwendung, blockiert die Seite und
     * entzieht sich der Fokusfallle, die jeder andere Overlay hier bietet.
     */
    const confirmReplace = async (was: string): Promise<boolean> => {
      if (!hasOwnPlan()) return true;
      return requestConfirm(
        `${was} ersetzt den aktuellen Plan auf der Zeichenfläche. Du kannst das anschließend rückgängig machen. Fortfahren?`
      );
    };

    const clearEntryFromUrl = () => {
      window.history.replaceState(null, '', buildCleanEntryUrl(window.location));
    };

    /**
     * Meldung nach dem Laden einer Vorlage: EINE Wahrheit über den Pfad.
     * Seit 2026-11-10 lädt jede offizielle Vorlage schon verbunden und
     * strukturiert (siehe `applyTemplate` im Graph-Slice) — der Text sagt das,
     * statt den Nutzer den ersten Klick selbst machen zu lassen.
     */
    const vorlagenMeldung = (label: string | undefined, id: string) => ({
      type: 'success' as const,
      message: label
        ? `Vorlage „${label}“ geladen und automatisch verbunden — alle Werte lassen sich direkt anpassen.`
        : `Vorlage „${id}“ geladen und automatisch verbunden — alle Werte lassen sich direkt anpassen.`,
    });

    /**
     * Lädt eine offizielle Vorlage. `applyTemplate` gibt `false` zurück, wenn
     * fest verdrahtete Leitungen den Planwechsel blockieren — dann bleibt der
     * Plan stehen und die Meldung nennt den Grund, statt still nichts zu tun.
     */
    const applyTemplateOrNotify = (templateId: string): boolean => {
      const applied = usePlannerStore.getState().applyTemplate(templateId);
      if (!applied) {
        setNotice({
          type: 'error',
          message:
            'Die Vorlage wurde nicht geladen: Der aktuelle Plan enthält fest verdrahtete Leitungen. Siehe Warnungen — oder löse die Fixierung und lade erneut.',
        });
      }
      return applied;
    };

    const loadSharedPlan = async (): Promise<boolean> => {
      if (!window.location.hash.includes('plan=')) return false;
      const result = await decodeSharePlan(window.location.hash);
      if (!result.ok) {
        setNotice({
          type: 'error',
          message: `Geteilter Plan konnte nicht geladen werden: ${result.errors.join(' ')} Dein aktueller Plan bleibt unverändert.`,
        });
        clearEntryFromUrl();
        return true;
      }
      if (
        !isSameAsCurrentPlan(
          result.plan.nodes,
          result.plan.edges,
          result.plan.waterNodes,
          result.plan.waterEdges
        ) &&
        !(await confirmReplace('Der geteilte Plan'))
      ) {
        clearEntryFromUrl();
        return true;
      }
      const applied = usePlannerStore.getState().importProject({
        season: result.plan.season,
        nodes: result.plan.nodes as PlannerFlowNode[],
        edges: result.plan.edges as Edge<CableEdgeData>[],
        waterNodes: result.plan.waterNodes as PlannerFlowNode[],
        waterEdges: result.plan.waterEdges as PlannerWaterEdge[],
      });
      clearEntryFromUrl();
      if (!applied) {
        setNotice({
          type: 'error',
          message:
            'Geteilter Plan nicht geladen: Der aktuelle Plan enthält fest verdrahtete Leitungen. Siehe Warnungen.',
        });
        return true;
      }
      setHasOnboarded(true);
      scheduleFit();
      setNotice({
        type: 'success',
        message:
          result.warnings.length > 0
            ? `Geteilter Plan geladen. ${result.warnings.length} Hinweis(e) zur Bereinigung stehen im Plan.`
            : 'Geteilter Plan geladen — du kannst ihn direkt anpassen und den neuen Link zurückschicken.',
      });
      return true;
    };

    /**
     * „Lag beim Öffnen schon ein Plan im Speicher?“ — VOR jedem `await`
     * gemessen.
     *
     * Die Zustand-Persistenz schreibt den (noch leeren) Plan in derselben
     * Mikrotask-Kette nach `localStorage`, sobald der erste `await` den
     * Einstieg verlässt. Ein späteres `hasPersistedPlan()` sieht dann diesen
     * frisch geschriebenen Leerstand und hält den Starter für „schon
     * vorhanden“ — der Beispielplan lädt nie (Ist-Befund 2026-11-10, im
     * Browser gemessen: `persisted: true, nodes: 0`). Der Wert wird deshalb
     * hier einmal festgehalten und unten nur noch gelesen.
     */
    const persistedAtEntry = hasPersistedPlan();
    let userMutatedDuringPrime = false;
    const unsubscribePlanMutation =
      typeof usePlannerStore.subscribe === 'function'
        ? usePlannerStore.subscribe((state, previousState) => {
            if (
              state.nodes !== previousState.nodes ||
              state.edges !== previousState.edges ||
              state.waterNodes !== previousState.waterNodes ||
              state.waterEdges !== previousState.waterEdges ||
              state.historyPast !== previousState.historyPast
            ) {
              userMutatedDuringPrime = true;
            }
          })
        : () => undefined;

    /** Einstieg entschieden — ab hier zeigt die Fläche ihren endgültigen Plan. */
    const concludeEntry = () => {
      if (alive) setEntryPending(false);
    };

    void (async () => {
      // Der Starter-Fingerprint braucht den strukturierten Graphen (AutoWire +
      // ELK). Er wird hier EINMAL im Hintergrund gebaut, damit die Prüfung
      // „ist das noch der unveränderte Starter?“ nicht auf den Rohstand
      // zurückfällt und einen frisch geladenen Starter als eigenen Plan
      // behandelt (Rückfrage ohne Anlass).
      await primeStarterPlanFingerprint();
      unsubscribePlanMutation();
      if (!alive) return;
      if (await loadSharedPlan()) {
        concludeEntry();
        return;
      }

      const rawTemplateParam = new URLSearchParams(window.location.search).get('template');
      const templateId = templateIdFromSearch(window.location.search);
      if (templateId) {
        const targetTemplate = TEMPLATES_DICT[templateId];
        const targetLabel = PLANNER_TEMPLATES.find((entry) => entry.id === templateId)?.label;
        const alreadyLoaded =
          targetTemplate !== undefined && isSameAsCurrentPlan(targetTemplate.nodes, targetTemplate.edges);
        if (alreadyLoaded || (await confirmReplace('Die Vorlage'))) {
          applyTemplateOrNotify(templateId);
          setHasOnboarded(true);
          scheduleFit();
          setNotice(vorlagenMeldung(targetLabel, templateId));
        }
        clearEntryFromUrl();
        concludeEntry();
        return;
      }

      if (rawTemplateParam !== null && rawTemplateParam.trim() !== '') {
        clearEntryFromUrl();
        const current = usePlannerStore.getState();
        if (
          !userMutatedDuringPrime &&
          shouldLoadStarterPlan({
            hasPersistedPlan: persistedAtEntry,
            nodeCount: current.nodes.length,
            waterNodeCount: current.waterNodes.length,
            hasEntryPlan: false,
          })
        ) {
          applyTemplateOrNotify(STARTER_TEMPLATE_ID);
          scheduleFit();
          setNotice({
            type: 'info',
            message: `Unbekannte Vorlage „${rawTemplateParam.trim()}“ — stattdessen wurde das Standard-Beispiel geladen. Über „Vorlage laden“ kannst du wählen.`,
          });
        } else {
          setNotice({
            type: 'error',
            message: `Vorlage „${rawTemplateParam.trim()}“ wurde nicht gefunden. Dein aktueller Plan bleibt unverändert.`,
          });
        }
        concludeEntry();
        return;
      }

      const current = usePlannerStore.getState();
      if (
        !userMutatedDuringPrime &&
        shouldLoadStarterPlan({
          hasPersistedPlan: persistedAtEntry,
          nodeCount: current.nodes.length,
          waterNodeCount: current.waterNodes.length,
          hasEntryPlan: false,
        })
      ) {
        applyTemplateOrNotify(STARTER_TEMPLATE_ID);
        scheduleFit();
        setNotice({
          type: 'info',
          message:
            'Beispiel geladen: klassisches Kastenwagen-Setup (100 Ah LiFePO4, 200 W Solar, 30 A Ladebooster) — bereits automatisch verbunden und angeordnet. Werte anklicken und anpassen oder über „Vorlage laden“ neu starten.',
        });
      }
      // Auch der Fall „nichts zu laden" (eigener Plan im Speicher, leere
      // Adresszeile) endet hier — dann steht der Plan bereits auf der Fläche.
      concludeEntry();
    })();
    return () => {
      alive = false;
      unsubscribePlanMutation();
      cancelFitViewSoon();
    };
  }, [setHasOnboarded]);

  const dismissNotice = useCallback(() => setNotice(null), []);

  return { notice, dismissNotice, entryPending };
}
