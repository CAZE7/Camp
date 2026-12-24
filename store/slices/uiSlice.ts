import { dedupePlannerErrors, type PlannerError } from '../../lib/planner/plannerError';
import type { PlannerSlice, PlannerState } from './types';
import type { PlannerOverlay, PlannerOverlayId } from '../../components/planner/ui/overlayRoute';
import { DOMAINS } from '../../lib/domain/plannerDomains';

function sameStringArray(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameErrorDetails(a: PlannerError['details'], b: PlannerError['details']): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || a[key] !== b[key]) return false;
  }
  return true;
}

function samePlannerErrorList(a: readonly PlannerError[], b: readonly PlannerError[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i];
    const right = b[i];
    if (left === right) continue;
    if (!left || !right) return false;
    if (
      left.code !== right.code ||
      left.severity !== right.severity ||
      left.category !== right.category ||
      left.message !== right.message ||
      left.explanation !== right.explanation ||
      left.suggestedFix !== right.suggestedFix ||
      !sameStringArray(left.nodeIds, right.nodeIds) ||
      !sameStringArray(left.edgeIds, right.edgeIds) ||
      !sameErrorDetails(left.details, right.details)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * UI-Slice: alles, was die Anordnung/Oberfläche des Planers beschreibt —
 * Modus, Panel-Offen-Zustände, Saison, Hinweismeldungen, Selektion und
 * Anzeigeschalter. Bewusst frei von Graphmutationen; die Selektions-Setter
 * schreiben nur Flagnamen des Graph-Slices fort.
 */
export type UiSlice = Pick<
  PlannerState,
  | 'viewMode'
  | 'setViewMode'
  | 'isSidebarOpen'
  | 'setSidebarOpen'
  | 'toggleSidebar'
  | 'isInspectorOpen'
  | 'setInspectorOpen'
  | 'toggleInspector'
  | 'systemMessage'
  | 'setSystemMessage'
  | 'season'
  | 'setSeason'
  | 'waterWarning'
  | 'setWaterWarning'
  | 'firstTappedHandle'
  | 'setFirstTappedHandle'
  | 'isLayoutPending'
  | 'setIsLayoutPending'
  | 'selectedNodes'
  | 'selectedEdges'
  | 'setSelectedNodes'
  | 'setSelectedEdges'
  | 'highlightedNodeId'
  | 'highlightedEdgeId'
  | 'setHighlightedNodeId'
  | 'setHighlightedEdgeId'
  | 'trunkMode'
  | 'setTrunkMode'
  | 'backboneGrouping'
  | 'setBackboneGrouping'
  | 'guidedMode'
  | 'setGuidedMode'
  | 'detailLevel'
  | 'setDetailLevel'
  | 'focusMode'
  | 'setFocusMode'
  | 'plannerMode'
  | 'setPlannerMode'
  | 'planView'
  | 'setPlanView'
  | 'activeDomains'
  | 'toggleDomain'
  | 'autoWireReport'
  | 'overlay'
  | 'openOverlay'
  | 'closeOverlay'
  | 'plannerMessage'
  | 'setPlannerMessage'
  | 'plannerErrors'
  | 'addPlannerError'
  | 'clearPlannerErrors'
  | 'setPlannerErrors'
  | 'lockedMutationErrors'
  | 'addLockedMutationError'
  | 'clearLockedMutationErrors'
>;

export const createUiSlice: PlannerSlice<UiSlice> = (set, get) => ({
  viewMode: 'electric',
  setViewMode: (mode) =>
    set((state) => (state.viewMode === mode ? state : { viewMode: mode, firstTappedHandle: null })),
  isSidebarOpen: true,
  setSidebarOpen: (isOpen) => set({ isSidebarOpen: isOpen }),
  toggleSidebar: () => set((state) => ({ isSidebarOpen: !state.isSidebarOpen })),

  // Standardmäßig sichtbar: ab 1280 px ist der Inspector die dritte Spalte des
  // festen Desktop-Layouts. Auf Tablet/Handy steuert das Layout selbst, ob
  // daraus ein Slide-over oder ein Tab wird.
  isInspectorOpen: true,
  setInspectorOpen: (isOpen) => set({ isInspectorOpen: isOpen }),
  toggleInspector: () => set((state) => ({ isInspectorOpen: !state.isInspectorOpen })),
  systemMessage: null,
  setSystemMessage: (msg) => set({ systemMessage: msg }),
  plannerErrors: [],
  addPlannerError: (error) =>
    set((state) => ({ plannerErrors: dedupePlannerErrors([...state.plannerErrors, error]) })),
  clearPlannerErrors: () => set({ plannerErrors: [] }),
  setPlannerErrors: (errors) =>
    set((state) => {
      const next = dedupePlannerErrors(errors);
      return samePlannerErrorList(state.plannerErrors, next) ? state : { plannerErrors: next };
    }),
  // Separate Quelle: Dashboard ersetzt `plannerErrors` mit der jeweils
  // aktuellen Validierungsliste; blockierte Lock-Mutationen müssen bis zum
  // expliziten Entsperren trotzdem als Warnung sichtbar bleiben.
  lockedMutationErrors: [],
  addLockedMutationError: (error) =>
    set((state) => ({ lockedMutationErrors: dedupePlannerErrors([...state.lockedMutationErrors, error]) })),
  clearLockedMutationErrors: (edgeId) =>
    set((state) => ({
      lockedMutationErrors:
        edgeId === undefined
          ? []
          : state.lockedMutationErrors.filter((error) => !error.edgeIds.includes(edgeId)),
    })),
  season: 'summer',
  setSeason: (season) => set({ season }),
  waterWarning: null,
  setWaterWarning: (warning) => set({ waterWarning: warning }),
  firstTappedHandle: null,
  setFirstTappedHandle: (update) =>
    set({ firstTappedHandle: typeof update === 'function' ? update(get().firstTappedHandle) : update }),
  isLayoutPending: false,
  setIsLayoutPending: (pending) => set({ isLayoutPending: pending }),
  selectedNodes: [],
  selectedEdges: [],
  setSelectedNodes: (nodes) => set({ selectedNodes: nodes }),
  setSelectedEdges: (edges) => set({ selectedEdges: edges }),
  highlightedNodeId: null,
  highlightedEdgeId: null,
  setHighlightedNodeId: (id) => set({ highlightedNodeId: id }),
  setHighlightedEdgeId: (id) => set({ highlightedEdgeId: id }),
  // Domänen-Filter: alle Domänen standardmäßig aktiv (wie bisher im Canvas).
  // Mindestens eine bleibt aktiv — sonst wäre der Plan leer und der Nutzer
  // hätte keinen sichtbaren Weg zurück (Kommentar aus `FlowCanvas`).
  activeDomains: [...DOMAINS],
  toggleDomain: (domain) =>
    set((state) => {
      const next = new Set(state.activeDomains);
      if (next.has(domain)) {
        if (next.size === 1) return {};
        next.delete(domain);
      } else {
        next.add(domain);
      }
      return { activeDomains: [...next] };
    }),
  trunkMode: false,
  setTrunkMode: (enabled) => set({ trunkMode: enabled }),
  backboneGrouping: true,
  setBackboneGrouping: (enabled) => set({ backboneGrouping: enabled }),
  // Nutzer-Entscheidung 2026-11-06: Die Schrittleiste („Anlage · Kern ·
  // Verbinden · Prüfen · Ergebnis") ist entfallen. `guidedMode` steuert
  // deshalb keine Oberfläche mehr.
  //
  // Das Feld bleibt absichtlich bestehen: `store/slices/persistence.ts`
  // (DO-NOT-TOUCH) liest und schreibt es beim Migrieren gespeicherter Pläne.
  // Ein Entfernen würde die Persistenz brechen. Der Default ist `false`,
  // damit ein Altbestand ohne Angabe nicht wie ein aktiver Modus aussieht.
  guidedMode: false,
  setGuidedMode: (enabled) => set({ guidedMode: enabled }),
  // Default ist die volle Karte: Niemand verliert beim ersten Öffnen Werte,
  // die er vorher gesehen hat. „Übersichtlich" ist ein bewusster Klick.
  detailLevel: 'detail',
  setDetailLevel: (level) => set({ detailLevel: level }),
  // Fokusmodus: Der Planer übernimmt das Fenster (eigene Anwendung statt
  // eingebetteter Seitenabschnitt). Reine Anzeigeentscheidung, nicht persistiert.
  focusMode: false,
  setFocusMode: (enabled) => set({ focusMode: enabled }),
  // V2: Einstieg ist die PLANUNG — erst die elektrische Wahrheit, dann der
  // Einbauort, dann die Prüfung. Der Modus ist reine Anzeige (ADR 0008).
  plannerMode: 'planung',
  setPlannerMode: (mode) => set({ plannerMode: mode }),
  // Darstellungsart des Elektrikplans (Detailplan / Einlinien / Stromkreise).
  // Unabhängig von viewMode und plannerMode; reine Lese-Ableitung (Regel Q).
  planView: 'detail',
  setPlanView: (view) => set((state) => (state.planView === view ? state : { planView: view })),
  // Erst ein Auto-Wire-Lauf erzeugt einen Bericht; `null` heißt „noch nie
  // gelaufen“ und ist bewusst von „gelaufen, keine Konflikte“ unterscheidbar.
  autoWireReport: null,
  // Overlay-Manager: genau eine offene Ebene (siehe `ui/overlayRoute.ts`).
  // Nicht persistiert — eine offene Ebene nach einem Reload wäre ein Zustand,
  // den der Nutzer nicht ausgelöst hat.
  overlay: null,
  openOverlay: (overlay: PlannerOverlay) =>
    set((state) => (state.overlay?.id === overlay.id ? state : { overlay })),
  closeOverlay: (id?: PlannerOverlayId) =>
    set((state) => {
      if (!state.overlay) return state;
      if (id !== undefined && state.overlay.id !== id) return state;
      return { overlay: null };
    }),
  // EINE Meldung im Meldungsplatz. Einstiegstext und Aktionsmeldung liegen
  // beide hier — eine neue ersetzt die alte, es gibt keine Warteschlange.
  plannerMessage: null,
  setPlannerMessage: (message) => set({ plannerMessage: message }),
});
