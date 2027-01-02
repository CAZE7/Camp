'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { useAppStore } from '../../../lib/store';
import { requestConfirm } from '../../ui/ConfirmDialog';
import { decodeSharePlan, isReadOnlyShareHash } from '../../../store/sharePlan';
import { usePlannerStore } from '../../../store/usePlannerStore';
import type { PlannerFlowNode, PlannerWaterEdge } from '../../../store/slices/types';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import {
  LEGACY_PLANNER_STORAGE_KEY,
  PLANNER_STORAGE_KEY,
  PROJECT_LIBRARY_MANIFEST_KEY,
} from '@/lib/storageKeys';
import {
  isStarterPlan,
  isUnanchoredStarterTopology,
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

function hasPersistedSchematicPayload(raw: string | null): boolean {
  if (raw === null) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return false;
    }
    const state = (parsed as { state?: unknown }).state;
    if (!state || typeof state !== 'object' || Array.isArray(state)) {
      return false;
    }
    const persistedState = state as { nodes?: unknown; waterNodes?: unknown };
    return Array.isArray(persistedState.nodes) || Array.isArray(persistedState.waterNodes);
  } catch {
    return true;
  }
}

function hasPersistedPlan(): boolean {
  try {
    if (window.localStorage.getItem(PROJECT_LIBRARY_MANIFEST_KEY) !== null) {
      return true;
    }
    return (
      hasPersistedSchematicPayload(window.localStorage.getItem(PLANNER_STORAGE_KEY)) ||
      hasPersistedSchematicPayload(window.localStorage.getItem(LEGACY_PLANNER_STORAGE_KEY))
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
    if (hashParams.get('view') === 'ro') {
      hashParams.delete('view');
    }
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
  /** `true`, wenn ein geteilter Plan (`#plan=…`) beim Einstieg geladen wurde. */
  sharedPlanActive: boolean;
} {
  const [notice, setNotice] = useState<EntryPlanNotice>(null);
  const [sharedPlanActive, setSharedPlanActive] = useState(false);
  /**
   * Lebenslauf-Sperre über drei Zustände — NICHT „schon gestartet“.
   *
   * `handled` war ein einfaches `true` beim Betreten des Effekts. Das bricht
   * unter React Strict Mode, und der ist in Next.js im App Router
   * **standardmäßig an** (`reactStrictMode` fehlt in `next.config.mjs`, also
   * `__NEXT_STRICT_MODE_APP = true`; `node_modules/next/dist/build/define-env.js`).
   * Der Replay läuft so:
   *
   *   1. Effekt 1 setzt `handled = true` und wartet auf
   *      `primeStarterPlanFingerprint()`.
   *   2. Strict Mode räumt auf: `alive = false`.
   *   3. Effekt 2 startet und steigt sofort aus — `handled` ist `true`.
   *   4. Effekt 1 kehrt aus dem `await` zurück, sieht `!alive` und beendet
   *      sich, OHNE `concludeEntry()` zu erreichen.
   *
   * Ergebnis: niemand entscheidet den Einstieg, `entryPending` bleibt für
   * immer `true` und `data-plan-settled` nie `true`. Reproduziert in
   * `usePlannerEntryPlan.test.tsx` (beide Fälle blieben auf `true` hängen).
   *
   * Deshalb heißt die Sperre jetzt „verbindlich entschieden“ (`'committed'`)
   * und nicht mehr „angefangen“. Ein abgebrochener Lauf gibt sie frei, ein
   * erfolgreicher behält sie — ein zweiter Effect-Setup entscheidet dann
   * nicht noch einmal (kein doppelter Import, keine doppelte Vorlage).
   *
   * `'declining'` deckt das Zeitfenster ab, in dem der Lauf nur noch auf die
   * In-App-Rückfrage wartet. Ohne diesen Zwischenzustand sähe ein Replay eine
   * freie Sperre und würde die Frage ein zweites Mal stellen.
   */
  const entryLifecycle = useRef<'idle' | 'running' | 'declining' | 'committed'>('idle');
  // Ein Lauf, der seinen Abschluss nicht mehr melden darf (`alive === false`),
  // muss die Sperre wieder freigeben — sonst blockiert er den nächsten.
  const releaseEntry = useCallback(() => {
    if (entryLifecycle.current !== 'committed') entryLifecycle.current = 'idle';
  }, []);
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
    // „Verbinde mich“ statt „ich will“: Nur ein noch offener Einstieg startet.
    // Der Replay nach einem Abbruch sieht `'idle'` (siehe `releaseEntry`) und
    // läuft erneut; ein abgeschlossener sieht `'committed'` und schweigt.
    if (entryLifecycle.current !== 'idle') return;
    entryLifecycle.current = 'running';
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
      const current = usePlannerStore.getState();
      if (current.waterNodes.length === 0 && isUnanchoredStarterTopology(current.nodes, current.edges)) {
        await primeStarterPlanFingerprint();
        if (!alive) return false;
        if (!hasOwnPlan()) return true;
      }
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
      const store = usePlannerStore.getState();
      if (store.readOnlyShare) return false;
      const applied = store.applyTemplate(templateId);
      if (!applied) {
        setNotice({
          type: 'error',
          message:
            'Die Vorlage wurde nicht geladen: Der aktuelle Plan enthält fest verdrahtete Leitungen. Siehe Warnungen — oder löse die Fixierung und lade erneut.',
        });
      }
      return applied;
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

    const loadSharedPlan = async (): Promise<boolean> => {
      if (!window.location.hash.includes('plan=')) return false;
      const result = await decodeSharePlan(window.location.hash);
      // Abgelöster Lauf (Strict-Mode-Replay): keine Meldung, keine Rückfrage
      // und kein Aufräumen der Adresse — das entscheidet der aktuelle Lauf.
      if (!alive) return true;
      if (!result.ok) {
        clearEntryFromUrl();
        const current = usePlannerStore.getState();
        if (
          shouldLoadStarterPlan({
            hasPersistedPlan: persistedAtEntry,
            nodeCount: current.nodes.length,
            waterNodeCount: current.waterNodes.length,
            hasEntryPlan: false,
          })
        ) {
          if (applyTemplateOrNotify(STARTER_TEMPLATE_ID)) {
            scheduleFit();
            setNotice({
              type: 'error',
              message: `Geteilter Plan konnte nicht geladen werden: ${result.errors.join(' ')} Stattdessen wurde das Standard-Beispiel geladen.`,
            });
          }
        } else {
          setNotice({
            type: 'error',
            message: `Geteilter Plan konnte nicht geladen werden: ${result.errors.join(' ')} Dein aktueller Plan bleibt unverändert.`,
          });
        }
        return true;
      }
      if (isReadOnlyShareHash(window.location.hash)) {
        // Isolierte schreibgeschützte Ansicht (`#plan=...&view=ro`): überspringt
        // die Ersetzen-Rückfrage sowie Sperrprüfungen des eigenen Plans und
        // überschreibt weder localStorage noch die Projektbibliothek.
        usePlannerStore.getState().enterReadOnlyShare(result.plan);
        setSharedPlanActive(true);
        scheduleFit();
        if (result.warnings.length > 0) {
          setNotice({
            type: 'info',
            message: `Schreibgeschützte Ansicht geladen. ${result.warnings.length} Hinweis(e) zur Bereinigung stehen im Plan.`,
          });
        }
        return true;
      }
      if (
        !isSameAsCurrentPlan(
          result.plan.nodes,
          result.plan.edges,
          result.plan.waterNodes,
          result.plan.waterEdges
        ) &&
        !(await awaitConfirm('Der geteilte Plan'))
      ) {
        // Verlassen, während die Rückfrage offen war: Adresse stehen lassen.
        if (!alive) return true;
        clearEntryFromUrl();
        return true;
      }
      // Nach einem `await`: Ist dieser Lauf noch der aktuelle? Wenn nicht,
      // darf er den Plan nicht mehr anfassen — sonst importiert der
      // abgebrochene Durchlauf einen zweiten Plan über den neuen.
      if (!alive) return true;
      const latestStore = usePlannerStore.getState();
      if (latestStore.readOnlyShare) return true;
      const applied = latestStore.importProject({
        viewMode: result.plan.viewMode,
        season: result.plan.season,
        energyBalanceRegionId: result.plan.energyBalanceRegionId,
        energyBalanceMonth: result.plan.energyBalanceMonth,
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
      setSharedPlanActive(true);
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
     * Einstieg entschieden — ab hier zeigt die Fläche ihren endgültigen Plan.
     *
     * Wird nur auf den Pfaden aufgerufen, die den Lauf wirklich zu Ende
     * bringen (dort ist `alive` immer `true`; die Prüfung bleibt als Wächter
     * gegen einen künftigen Aufruf nach dem Cleanup). Erst hier wird die
     * Sperre verbindlich: Ein abgebrochener Lauf darf sie nicht behalten.
     */
    const concludeEntry = () => {
      if (!alive) return;
      entryLifecycle.current = 'committed';
      setEntryPending(false);
    };

    /** Wartet die In-App-Rückfrage ab und gibt die Sperre bei Abbruch frei. */
    const awaitConfirm = async (was: string): Promise<boolean> => {
      entryLifecycle.current = 'declining';
      const accepted = await confirmReplace(was);
      if (alive) entryLifecycle.current = 'running';
      return accepted;
    };

    void (async () => {
      // Einmal abgeben, bevor etwas entschieden wird: Der Strict-Mode-Replay
      // läuft synchron nach diesem Effekt. Ohne die Pause stellte schon der
      // verworfene erste Lauf die Rückfrage — und der zweite sie noch einmal.
      await Promise.resolve();
      if (!alive) return;
      if (window.location.hash.includes('plan=') && (await loadSharedPlan())) {
        concludeEntry();
        return;
      }
      if (!alive) return;

      const rawTemplateParam = new URLSearchParams(window.location.search).get('template');
      const templateId = templateIdFromSearch(window.location.search);
      if (templateId) {
        const targetTemplate = TEMPLATES_DICT[templateId];
        const targetLabel = PLANNER_TEMPLATES.find((entry) => entry.id === templateId)?.label;
        const alreadyLoaded =
          targetTemplate !== undefined && isSameAsCurrentPlan(targetTemplate.nodes, targetTemplate.edges);
        const accepted = alreadyLoaded || (await awaitConfirm('Die Vorlage'));
        if (!alive) return;
        if (accepted && applyTemplateOrNotify(templateId)) {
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
          shouldLoadStarterPlan({
            hasPersistedPlan: persistedAtEntry,
            nodeCount: current.nodes.length,
            waterNodeCount: current.waterNodes.length,
            hasEntryPlan: false,
          })
        ) {
          if (applyTemplateOrNotify(STARTER_TEMPLATE_ID)) {
            scheduleFit();
            setNotice({
              type: 'info',
              message: `Unbekannte Vorlage „${rawTemplateParam.trim()}“ — stattdessen wurde das Standard-Beispiel geladen. Über „Vorlage laden“ kannst du wählen.`,
            });
          }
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
        shouldLoadStarterPlan({
          hasPersistedPlan: persistedAtEntry,
          nodeCount: current.nodes.length,
          waterNodeCount: current.waterNodes.length,
          hasEntryPlan: false,
        })
      ) {
        if (applyTemplateOrNotify(STARTER_TEMPLATE_ID)) {
          scheduleFit();
          setNotice({
            type: 'info',
            message:
              'Beispiel geladen: klassisches Kastenwagen-Setup (100 Ah LiFePO4, 200 W Solar, 30 A Ladebooster) — bereits automatisch verbunden und angeordnet. Werte anklicken und anpassen oder über „Vorlage laden“ neu starten.',
          });
        }
      }
      // Auch der Fall „nichts zu laden" (eigener Plan im Speicher, leere
      // Adresszeile) endet hier — dann steht der Plan bereits auf der Fläche.
      concludeEntry();
    })();
    return () => {
      alive = false;
      // Der Lauf ist abgebrochen (Strict-Mode-Replay oder Unmount): Sperre
      // freigeben, damit ein nachfolgendes Effect-Setup den Einstieg erneut
      // entscheiden kann. `releaseEntry` schützt `'committed'`.
      releaseEntry();
      cancelFitViewSoon();
    };
  }, [setHasOnboarded, releaseEntry]);

  const dismissNotice = useCallback(() => setNotice(null), []);

  return { notice, dismissNotice, entryPending, sharedPlanActive };
}
