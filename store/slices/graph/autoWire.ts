import {
  clearStarterAutoLayoutAnchor,
  isStarterPlan,
  stampStarterAutoLayoutAnchor,
} from '../../../components/planner/templates';
import { performAutoWiring } from '../../../lib/autoWire';
import { routeAllCables } from '../../../components/edges/utils/routeAll';
import { pruneConduitNodes } from '../../../lib/conduitAssignments';
import { createPlannerError } from '../../../lib/planner/plannerError';
import { applyAdvancedLayout } from '../../../lib/planner/routingV2Adapter'; // ELK/Dagre-Layout
import { currentUserViewportGeneration, requestAutoFit } from '../../../lib/planner/viewportIntent';
import { recordInitialState, recordPostAutoWireState } from '../../../lib/routing/diagnostic/hooks';
import { selectPlannerCapabilities } from '../../plannerCapabilities';
import { captureLayoutBaseline, isLayoutBaselineCurrent, withHistory } from '../graphInternals';
import type { GraphSlice } from '../graphSlice';
import type { PlannerSlice } from '../types';
import {
  carryCurrentSelection,
  isLayoutV2SeqCurrent,
  lockedEdgeMutations,
  lockedElectricalEdges,
  nextLayoutV2Seq,
  reportLockedMutation,
} from './shared';

export type AutoWireSlice = Pick<
  GraphSlice,
  | 'autoWireSystem'
  | 'previewAutoWire'
  | 'applyAutoWirePreview'
  | 'dismissAutoWirePreview'
  | 'structureAutoWiring'
>;

export const createAutoWireSlice: PlannerSlice<AutoWireSlice> = (set, get) => ({
  autoWireSystem: () => {
    const current = get();
    if (selectPlannerCapabilities(current).isReadOnly) {
      if (current.autoWirePreview !== null) {
        set({ autoWirePreview: null });
      }
      return;
    }
    // Auto-Wire ist zunächst immer nur eine Vorschau. Auch ein konfliktfreier
    // Vorschlag verändert weder Leitungen noch Bauteile, bis der Nutzer im
    // Review-Dialog ausdrücklich „Vorschlag anwenden“ bestätigt.
    current.previewAutoWire();
  },
  /** Berechnet Auto-Wire als Preview, ohne den echten Graphen zu verändern. */
  previewAutoWire: () => {
    const current = get();
    const capabilities = selectPlannerCapabilities(current);
    if (capabilities.isReadOnly) {
      if (current.autoWirePreview !== null) {
        set({ autoWirePreview: null });
      }
      return;
    }
    // N1 (Nachtest 2026-10-16, KRITISCH): „Auto-verbinden“ im Wasser-Tab
    // verkabelte ohne Rückfrage den ELEKTROPLAN um (13 → 22 Kabel plus
    // Shunt), weil AutoWire immer auf dem Elektro-Graphen lief. Der Guard
    // gehört in den Schreibpfad selbst (nicht nur in den Knopf): Im
    // Wasserplan entsteht kein Elektro-Vorschlag — nur eine Erklärung.
    if (current.viewMode === 'water') {
      current.addPlannerError(
        createPlannerError({
          code: 'PLAN_INCOMPLETE',
          severity: 'info',
          category: 'general',
          message: 'Automatisch verbinden gibt es nur für den Elektrikplan.',
          explanation:
            'Du bist im Wasserplan. Dort verbindest du Leitungen von Hand: ersten Anschluss antippen, dann den zweiten. Der Elektroplan wurde nicht verändert.',
          suggestedFix: 'Zum automatischen Verbinden in den Elektrikplan wechseln (Tab „Elektrik“).',
        })
      );
      set({ autoWirePreview: null });
      return;
    }
    if (!capabilities.canEditDetailTopology) {
      current.addPlannerError(
        createPlannerError({
          code: 'PLAN_INCOMPLETE',
          severity: 'info',
          category: 'general',
          message: 'Automatisch verbinden gibt es nur im Detailplan.',
          explanation:
            'In der Einlinien- und Stromkreise-Ansicht wird die Detail-Topologie nicht verändert. Der Elektroplan blieb unverändert.',
          suggestedFix: 'Zum automatischen Verbinden in den Detailplan wechseln.',
        })
      );
      set({ autoWirePreview: null });
      return;
    }
    const { nodes, edges } = current;

    // ── DIAGNOSTIC: State A (initialer Plan vor AutoWire) ──
    recordInitialState(nodes, edges);

    let result = performAutoWiring(nodes, edges, {
      vehicleTemplateId: get().vehicleTemplateId,
    });
    if (!result) {
      get().addPlannerError(
        createPlannerError({
          code: 'PLAN_INCOMPLETE',
          severity: 'warning',
          category: 'general',
          message: 'Bitte zuerst eine Batterie platzieren, bevor Komponenten verbunden werden.',
          explanation:
            'Auto-Wire braucht mindestens eine Batterie als Energiequelle, um Stromkreise ableiten zu können.',
          suggestedFix: 'Lege eine Aufbaubatterie auf die Arbeitsfläche und starte Auto-Wire erneut.',
        })
      );
      set({ autoWirePreview: null });
      return;
    }

    // Bug-1-Fix: Leitungen mit Planungsannahme (`lengthIsAssumption === true`) werden
    // anhand der tatsächlich gerouteten Weglänge nachdimensioniert, damit nach
    // „Automatisch verbinden“ keine Leitung über dem 3-%-Limit landet.
    if (result.edges.some((e) => e.data?.lengthIsAssumption === true)) {
      const routed = routeAllCables(result.nodes, result.edges);
      const routeLengthPxByEdgeId: Record<string, number> = {};
      for (const [edgeId, path] of routed.entries()) {
        if (Number.isFinite(path.length) && path.length > 0) {
          routeLengthPxByEdgeId[edgeId] = path.length;
        }
      }
      if (Object.keys(routeLengthPxByEdgeId).length > 0) {
        const refined = performAutoWiring(nodes, edges, {
          vehicleTemplateId: get().vehicleTemplateId,
          routeLengthPxByEdgeId,
        });
        if (refined) result = refined;
      }
    }
    // Der Bericht bleibt im Vorschlag. Erst „Anwenden“ schreibt ihn ins
    // Warn-Center. Abbrechen lässt Plan und Befunde unverändert.
    set({
      autoWirePreview: {
        nodes: [...result.nodes],
        edges: [...result.edges],
        report: result.report,
        previousEdgeCount: edges.length,
        previousNodeCount: nodes.length,
      },
    });
  },
  /** Übernimmt den Preview in den echten Graphen (mit History-Eintrag). */
  applyAutoWirePreview: () => {
    const current = get();
    const capabilities = selectPlannerCapabilities(current);
    // N1-Restweg & Ansichts-Sperre: Wurde seit der Vorschau in den Wasserplan,
    // die Einlinien-/Stromkreise-Ansicht oder den Schreibschutz gewechselt,
    // darf „Anwenden“ den Elektroplan nicht umschreiben — Vorschlag verwerfen.
    if (capabilities.isReadOnly || current.viewMode === 'water' || !capabilities.canEditDetailTopology) {
      if (current.autoWirePreview !== null) {
        set({ autoWirePreview: null });
      }
      return;
    }
    const preview = current.autoWirePreview;
    if (!preview) return;
    const lockedMutations = lockedEdgeMutations(current.nodes, current.edges, preview.nodes, preview.edges);
    if (lockedMutations.length > 0) {
      for (const mutation of lockedMutations) {
        reportLockedMutation(current, mutation.edge, mutation.action, mutation.nodeId);
      }
      return;
    }
    // Die neue Struktur überholt einen laufenden Auftrag (letzte Anfrage gewinnt).
    nextLayoutV2Seq();
    set((state) => {
      const nextEdges = [...preview.edges];
      const nextNodes = pruneConduitNodes([...preview.nodes], nextEdges);
      return withHistory(state, {
        isLayoutPending: false,
        nodes: nextNodes,
        edges: nextEdges,
        electricalRevision: state.electricalRevision + 1,
        contentRevision: (state.contentRevision ?? 0) + 1,
        autoStructurePending: true,
        autoWireReport: preview.report,
        autoWirePreview: null,
      });
    });

    // ── DIAGNOSTIC: State B (nach AutoWire + Platzierung, vor Routing) ──
    recordPostAutoWireState(preview.nodes, preview.edges);

    requestAutoFit();
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => {
        window.dispatchEvent(
          new CustomEvent('planner-auto-wired', { detail: { edgeCount: preview.edges.length } })
        );
      });
    }
  },
  /** Bricht den Preview ab (Dialog schließen, nichts ändern). */
  dismissAutoWirePreview: () => {
    set({ autoWirePreview: null });
  },
  /**
   * ELK-Strukturierung nach dem automatischen Verbinden (Wunsch 2026-09-28).
   *
   * Warum ein eigener Schritt und nicht ein Aufruf direkt in `autoWireSystem`:
   * ELK rechnet mit den GEMESSENEN Kartenmaßen. Ein frisch erzeugtes Bauteil
   * (z. B. der automatisch ergänzte Shunt) ist im Moment des Verbindens noch
   * nicht gerendert — ELK bekäme die Engine-Defaults (120 × 80) und legte
   * Karten übereinander (gemessen mit ungemessenen Knoten: I1 = 49). Deshalb
   * fordert `autoWireSystem` nur an (`autoStructurePending`); den Lauf startet
   * der Canvas, sobald der Store für alle Knoten Maße kennt.
   *
   * Dieselbe „letzte Anfrage gewinnt“-Disziplin wie `onLayoutV2` (P-6):
   * Ein zwischenzeitliches „Plan ordnen“ gewinnt, ein veralteter Lauf schreibt
   * nicht.
   */
  structureAutoWiring: async (): Promise<void> => {
    if (get().readOnlyShare) return;
    // Zwei Auslöser teilen sich diesen einen Lauf: „Automatisch verbinden“
    // (`autoStructurePending`) und eine frisch geladene Vorlage
    // (`templateStructurePending`). Beide brauchen dieselbe ELK-Struktur mit
    // gemessenen Kartenmaßen — ein zweiter Layout-Pfad wäre eine zweite
    // Wahrheit über dieselben Positionen.
    if (!get().autoStructurePending && !get().templateStructurePending) return;
    // Nutzer-Generation beim Start: ein Zoom während der Berechnung verwirft den Einpass (AP-2).
    const layoutSince = currentUserViewportGeneration();
    const initialState = get();
    const { nodes, edges } = initialState;
    // Letzte Anfrage gewinnt: Jeder Strukturierungsstart überholt einen
    // noch laufenden Auftrag. Nur der jeweils jüngste Auftrag darf Pending-
    // Flags und Ergebnis anfassen.
    const mySeq = nextLayoutV2Seq();
    const releaseOwnRequest = (): void => {
      if (isLayoutV2SeqCurrent(mySeq)) {
        set({ isLayoutPending: false, autoStructurePending: false, templateStructurePending: false });
      }
    };
    if (nodes.length === 0) {
      releaseOwnRequest();
      return;
    }
    const locked = lockedElectricalEdges(edges);
    if (locked.length > 0) {
      for (const edge of locked) reportLockedMutation(get(), edge, 'layout');
      releaseOwnRequest();
      return;
    }

    const preserveStarterAnchor =
      initialState.templateStructurePending && isStarterPlan(nodes, edges, { layoutPending: true });
    // Ausgangszustand vor dem ersten `await`: Nur was hier festgehalten ist,
    // darf das Ergebnis später überschreiben (AP-1).
    const baseline = captureLayoutBaseline(nodes, edges);
    set({ isLayoutPending: true });

    let result: Awaited<ReturnType<typeof applyAdvancedLayout>>;
    try {
      // Immer die Elektrik: `performAutoWiring` verdrahtet Stromkreise, der
      // Wasserplan bleibt von diesem Knopf unberührt.
      result = await applyAdvancedLayout(nodes, edges, 'LR');
    } catch {
      releaseOwnRequest();
      return;
    }

    // Überholt: Ein neuerer Auftrag hat Flags und Ergebnis übernommen.
    if (!isLayoutV2SeqCurrent(mySeq)) return;

    const latest = get();
    if (!isLayoutBaselineCurrent(baseline, latest.nodes, latest.edges)) {
      // Der Plan wurde während des Laufs verändert (Verschieben, Daten,
      // Leitungen, Undo, Vorlage). Das Ergebnis passt nicht mehr: verwerfen,
      // ohne History-Schritt, ohne Nachstrukturierung. Der Nutzerzustand bleibt.
      releaseOwnRequest();
      return;
    }

    const stillUnmodifiedStarter =
      preserveStarterAnchor &&
      latest.templateStructurePending &&
      isStarterPlan(latest.nodes, latest.edges, { layoutPending: true });
    const structuredNodes = stillUnmodifiedStarter
      ? stampStarterAutoLayoutAnchor(result.nodes)
      : clearStarterAutoLayoutAnchor(result.nodes);

    // Bewusst OHNE eigenen History-Schritt: `historyPast` trägt bereits den
    // Stand vor dem Verbinden — ein Undo nimmt Verbinden UND Strukturieren
    // zusammen zurück (ADR 0018: Positionen sind das Ergebnis dieser Schicht).
    set((state) => ({
      nodes: carryCurrentSelection([...structuredNodes], latest.nodes),
      edges: carryCurrentSelection([...result.edges], latest.edges),
      electricalRevision: state.electricalRevision + 1,
      contentRevision: (state.contentRevision ?? 0) + 1,
      saveRevision: (state.saveRevision ?? 0) + 1,
      isLayoutPending: false,
      autoStructurePending: false,
      templateStructurePending: false,
    }));

    requestAutoFit({ since: layoutSince });
  },
});
