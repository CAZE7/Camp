import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { AutoFixReviewDialog } from './AutoFixReviewDialog';
import { WarningCenter } from './WarningCenter';
import { PlannerPhoneView } from './PlannerPhoneShell';
import type { PlannerActions } from '../hooks/usePlannerActions';
import { aggregateFindings, type PlannerValidationState } from '../hooks/usePlannerValidation';
import { computeAutoFixPlan } from '../../../lib/verify/autoFixPlan';
import { fixtureEdge, fixtureNode, houseBattery } from '../../../lib/verify/planFixtures';
import {
  PLANNER_VERIFICATION_OPTIONS,
  verificationReportFor,
  verificationSummary,
  verificationWarnings,
} from '../utils/verificationWarnings';
import { nextStepSummary } from '../utils/verificationActions';
import { buildDomainWarnings } from '../utils/domainWarnings';
import { toPlainGerman } from '../utils/plainGerman';
import { TEMPLATE_ALLROUNDER } from '../templates';
import { usePlannerStore } from '../../../store/usePlannerStore';
import type { PlannerFlowNode } from '../../../store/slices/types';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';

function buildFixture() {
  const nodes: PlannerFlowNode[] = [
    houseBattery('bat1', 200, 15) as unknown as PlannerFlowNode,
    fixtureNode('bus1', 'busbar', {
      label: 'Verteiler',
      role: 'plus',
      rating: 250,
    }) as unknown as PlannerFlowNode,
    fixtureNode('load1', 'consumer', {
      label: 'Standheizung',
      watts: 240,
      hours: 2,
    }) as unknown as PlannerFlowNode,
    fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }) as unknown as PlannerFlowNode,
    fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }) as unknown as PlannerFlowNode,
  ];
  const edges: Edge<CableEdgeData>[] = [
    fixtureEdge('e-bat-bus', 'bat1', 'plus', 'bus1', 'plus', {
      crossSection: 16,
      length: 2,
      fuseSize: 40,
      fuseType: 'ato',
      fuseOffset: 0.45,
    }) as Edge<CableEdgeData>,
    fixtureEdge('e-bus-load1', 'bus1', 'plus', 'load1', 'plus', {
      crossSection: 1.5,
      length: 2,
      fuseSize: 15,
      fuseType: 'ato',
    }) as Edge<CableEdgeData>,
    fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', {
      crossSection: 16,
      length: 0.5,
    }) as Edge<CableEdgeData>,
    fixtureEdge('e-shunt-load1', 'shunt1', 'minus', 'load1', 'minus', {
      crossSection: 10,
      length: 3,
    }) as Edge<CableEdgeData>,
    fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', {
      crossSection: 16,
      length: 0.4,
    }) as Edge<CableEdgeData>,
  ];
  return { nodes, edges };
}

describe('AutoFixReviewDialog & WarningCenter Integration', () => {
  beforeEach(() => {
    const { nodes, edges } = buildFixture();
    usePlannerStore.setState({
      nodes,
      edges,
      waterNodes: [],
      waterEdges: [],
      viewMode: 'electric',
      planView: 'detail',
      readOnlyShare: false,
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      electricalRevision: 1,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('berechnet beim Abwählen einer Leitung das simulierte Sicherheitsurteil live neu und übernimmt nur geprüfte Änderungen', () => {
    const { nodes, edges } = buildFixture();
    const plan = computeAutoFixPlan(nodes, edges, PLANNER_VERIFICATION_OPTIONS);
    const onApply = vi.fn();
    const onClose = vi.fn();

    render(
      <AutoFixReviewDialog
        open
        onClose={onClose}
        plan={plan}
        nodes={nodes}
        edges={edges}
        canMutatePlan
        onApply={onApply}
      />
    );

    expect(screen.getByRole('dialog', { name: 'Korrektur-Vorschau' })).toBeInTheDocument();
    expect(screen.getByTestId('auto-fix-simulated-verdict')).toHaveTextContent(
      /Nach Übernahme: Keine kritischen Fehler/
    );
    expect(screen.getByTestId('auto-fix-apply-btn')).toHaveTextContent('2 Änderungen übernehmen');

    // Eine Kante abwählen → simuliertes Urteil springt zurück auf kritische Fehler
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(2);
    fireEvent.click(checkboxes[0]!);

    expect(screen.getByTestId('auto-fix-apply-btn')).toHaveTextContent('1 Änderung übernehmen');
    expect(screen.getByTestId('auto-fix-simulated-verdict')).toHaveTextContent(/Anlage nicht sicher/);

    // Übernehmen sendet nur den verbliebenen Patch
    fireEvent.click(screen.getByTestId('auto-fix-apply-btn'));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0]?.[0]).toHaveLength(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('zeigt „Korrektur-Vorschau öffnen“ im WarningCenter, öffnet den Dialog und übernimmt Änderungen in einem Undo-Schritt', () => {
    const { nodes, edges } = buildFixture();
    const report = verificationReportFor(nodes, edges);
    const warnings = verificationWarnings(report);

    render(<WarningCenter warnings={warnings} includeRouting={false} />);

    fireEvent.click(screen.getByRole('button', { name: /Planungsprüfung öffnen/ }));
    const openReviewBtn = screen.getByTestId('open-auto-fix-review');
    expect(openReviewBtn).toHaveTextContent('Korrektur-Vorschau öffnen');

    fireEvent.click(openReviewBtn);
    expect(screen.getByTestId('auto-fix-review-dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('auto-fix-apply-btn'));

    const stateAfter = usePlannerStore.getState();
    expect(stateAfter.historyPast).toHaveLength(1);
    expect(stateAfter.edges.find((e) => e.id === 'e-bat-bus')?.data?.fuseOffset).toBe(0);
    expect(stateAfter.edges.find((e) => e.id === 'e-bus-load1')?.data?.crossSection).toBeGreaterThan(1.5);
  });

  it('blendet „Korrektur-Vorschau öffnen“ im schreibgeschützten Modus (readOnlyShare) aus', () => {
    usePlannerStore.setState({ readOnlyShare: true });
    const { nodes, edges } = buildFixture();
    const report = verificationReportFor(nodes, edges);
    const warnings = verificationWarnings(report);

    render(<WarningCenter warnings={warnings} includeRouting={false} />);

    fireEvent.click(screen.getByRole('button', { name: /Planungsprüfung öffnen/ }));
    expect(screen.queryByTestId('open-auto-fix-review')).not.toBeInTheDocument();
  });

  it('zeigt auf der Allrounder-Vorlage mit 1,5 mm² an e-batt-plus exakt dieselben Zählwerte wie WarningCenter und grammatische Begründungen', () => {
    const allrounder = TEMPLATE_ALLROUNDER;
    const nodes = allrounder.nodes as unknown as PlannerFlowNode[];
    const edges = (allrounder.edges as Edge<CableEdgeData>[]).map((edge) =>
      edge.id === 'e-batt-plus' ? { ...edge, data: { ...edge.data, crossSection: 1.5 } } : edge
    );

    const report = verificationReportFor(nodes, edges);
    const domainWarnings = buildDomainWarnings({
      viewMode: 'electric',
      nodes,
      edges,
      liveWarnings: verificationWarnings(report),
    });
    const domainCriticalCount = domainWarnings.filter((w) => w.type === 'critical').length;

    const plan = computeAutoFixPlan(nodes, edges, PLANNER_VERIFICATION_OPTIONS);
    expect(domainCriticalCount).toBe(1);
    expect(plan.initialSummary.criticalCount).toBe(domainCriticalCount);
    expect(plan.simulatedSummary.criticalCount).toBe(0);
    expect(plan.remainingManualItems).toHaveLength(10);

    // Auch nach Simulation stimmt die deduplizierte Hinweisanzahl mit buildDomainWarnings überein
    const simulatedDomainWarnings = buildDomainWarnings({
      viewMode: 'electric',
      nodes,
      edges,
      liveWarnings: verificationWarnings(plan.simulatedReport),
    });
    expect(plan.remainingManualItems).toHaveLength(simulatedDomainWarnings.length);

    // Primärtext für AMP-001-Überlastung enthält keine internen Audit- oder Faktor-Kürzel
    const ampOverload = domainWarnings.find((w) => w.ruleId === 'AMP-001-ib-in-iz');
    expect(ampOverload).toBeDefined();
    const plainAmpMessage = toPlainGerman(ampOverload!.message);
    expect(plainAmpMessage).not.toMatch(/DERATE_FACTOR|AUDIT\s+ELE-001|f₁|f₂/);

    render(
      <AutoFixReviewDialog
        open
        onClose={vi.fn()}
        plan={plan}
        nodes={nodes}
        edges={edges}
        canMutatePlan
        onApply={vi.fn()}
      />
    );

    expect(screen.getByTestId('auto-fix-before-summary')).toHaveTextContent('1 kritischer Fehler');
    expect(screen.getByTestId('auto-fix-simulated-verdict')).toHaveTextContent(
      /Nach Übernahme: Keine kritischen Fehler · 0 Verstöße/
    );
    expect(screen.getByTestId('auto-fix-manual-items')).toHaveTextContent(
      'Verbleibende manuelle Punkte (10)'
    );

    const battPlusCard = screen.getByTestId('auto-fix-edge-card-e-batt-plus');
    expect(battPlusCard.querySelectorAll('li')).toHaveLength(2);
    expect(battPlusCard).toHaveTextContent(
      /Behebt Überlastung: Betriebsstrom .* bleibt sicher unter der neuen Belastbarkeit/
    );
    expect(battPlusCard).toHaveTextContent(
      /Sichert Leitungsschutz: .* bleibt unter der zulässigen Belastbarkeit/
    );
    expect(battPlusCard.textContent).not.toMatch(/höchstens|mindestens|I_[bnz]|[≤≥]/);
  });

  it('erfüllt Tastatur-Scrollbarkeit, Live-Status-Regionen und Checkbox-Beschreibungen (WCAG 2.2)', () => {
    const { nodes, edges } = buildFixture();
    const plan = computeAutoFixPlan(nodes, edges, PLANNER_VERIFICATION_OPTIONS);

    render(
      <AutoFixReviewDialog
        open
        onClose={vi.fn()}
        plan={plan}
        nodes={nodes}
        edges={edges}
        canMutatePlan
        onApply={vi.fn()}
      />
    );

    // 1. Scrollbarer Ergebnisbereich ist genau einmal als tastaturfokussierbare Region vorhanden
    const verdictRegions = screen.getAllByRole('region', { name: 'Ergebnis nach Übernahme' });
    expect(verdictRegions).toHaveLength(1);
    const verdictRegion = verdictRegions[0]!;
    expect(verdictRegion).toHaveAttribute('tabindex', '0');

    // 2. Live-Status-Regionen für simuliertes Urteil und Zähler der manuellen Punkte
    const simulatedVerdict = screen.getByTestId('auto-fix-simulated-verdict');
    expect(simulatedVerdict).toHaveAttribute('role', 'status');
    expect(simulatedVerdict).toHaveAttribute('aria-live', 'polite');
    expect(simulatedVerdict).toHaveAttribute('aria-atomic', 'true');

    const manualItemsContainer = screen.getByTestId('auto-fix-manual-items');
    const initialManualLabel = `Verbleibende manuelle Punkte (${plan.remainingManualItems.length})`;
    const manualCountStatus = within(manualItemsContainer).getByRole('status');
    const manualCountHeading = within(manualItemsContainer).getByRole('heading', {
      level: 4,
      name: initialManualLabel,
    });
    expect(manualCountHeading).not.toHaveAttribute('role');
    expect(manualCountStatus).not.toBe(manualCountHeading);
    expect(manualCountStatus).toContainElement(manualCountHeading);
    expect(manualCountStatus).toHaveAttribute('aria-live', 'polite');
    expect(manualCountStatus).toHaveAttribute('aria-atomic', 'true');
    expect(manualCountStatus).toHaveTextContent(initialManualLabel);

    // 3. Jede Checkbox verknüpft Titel via aria-labelledby sowie Diff-Werte und Begründung via aria-describedby
    for (const diff of plan.edgeDiffs) {
      const checkbox = screen.getByRole('checkbox', { name: diff.label });
      expect(checkbox).toHaveAccessibleName(diff.label);
      expect(checkbox).not.toHaveAttribute('aria-label');

      const labelledById = checkbox.getAttribute('aria-labelledby');
      expect(labelledById).toBeTruthy();
      expect(document.getElementById(labelledById!)).toHaveTextContent(diff.label);

      const describedByIds = (checkbox.getAttribute('aria-describedby') ?? '').trim().split(/\s+/);
      expect(describedByIds).toHaveLength(2);
      const valuesEl = document.getElementById(describedByIds[0]!);
      const reasonEl = document.getElementById(describedByIds[1]!);
      expect(valuesEl).not.toBeNull();
      expect(reasonEl).not.toBeNull();

      const plainReasons =
        diff.reasons.length > 0
          ? diff.reasons.map((reason) => toPlainGerman(reason))
          : ['Aktualisiert Leitungsparameter gemäß Prüfbericht'];
      for (const reason of plainReasons) {
        expect(reasonEl).toHaveTextContent(reason);
      }
      expect(checkbox).toHaveAccessibleDescription(`${valuesEl!.textContent} ${plainReasons.join(' ')}`);
    }

    // 4. Abwählen einer Diff-Checkbox aktualisiert sowohl Heading als auch Status-Wrapper
    const firstCheckbox = screen.getAllByRole('checkbox')[0]!;
    fireEvent.click(firstCheckbox);
    const updatedHeading = within(manualItemsContainer).getByRole('heading', { level: 4 });
    expect(updatedHeading).not.toHaveTextContent(initialManualLabel);
    expect(updatedHeading).toHaveTextContent(/^Verbleibende manuelle Punkte \(\d+\)$/);
    expect(manualCountStatus).toHaveTextContent(updatedHeading.textContent ?? '');
    expect(manualCountStatus).toContainElement(updatedHeading);

    // Wieder anwählen stellt den ursprünglichen Zähler in beiden Elementen wieder her
    fireEvent.click(firstCheckbox);
    expect(
      within(manualItemsContainer).getByRole('heading', { level: 4, name: initialManualLabel })
    ).toBeInTheDocument();
    expect(manualCountStatus).toHaveTextContent(initialManualLabel);
  });
});

function buildValidationState(
  nodes: PlannerFlowNode[],
  edges: Edge<CableEdgeData>[],
  viewMode: 'electric' | 'water' = 'electric'
): PlannerValidationState {
  const report = verificationReportFor(nodes, edges);
  const liveWarnings = verificationWarnings(report);
  const domainWarnings = buildDomainWarnings({ viewMode, nodes, edges, liveWarnings });
  return {
    liveWarnings,
    domainWarnings,
    findingCounts: aggregateFindings(domainWarnings),
    verificationReport: report,
    verificationSummary: verificationSummary(report),
    nextStep: nextStepSummary(report),
  };
}

describe('AutoFixReviewDialog & PhoneCheckView Integration', () => {
  const stubActions = {} as PlannerActions;

  beforeEach(() => {
    const { nodes, edges } = buildFixture();
    usePlannerStore.setState({
      nodes,
      edges,
      waterNodes: [],
      waterEdges: [],
      viewMode: 'electric',
      planView: 'detail',
      readOnlyShare: false,
      plannerMessage: null,
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      electricalRevision: 1,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('zeigt „Korrektur-Vorschau öffnen“ in PhoneCheckView, stellt Fokus beim Schließen wieder her und übernimmt Änderungen inkl. Bestätigung', () => {
    const { nodes, edges } = buildFixture();
    const validation = buildValidationState(nodes, edges);

    render(
      <PlannerPhoneView
        view="pruefung"
        actions={stubActions}
        validation={validation}
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );

    const openReviewBtn = screen.getByTestId('open-auto-fix-review');
    expect(openReviewBtn).toHaveTextContent('Korrektur-Vorschau öffnen');
    expect(openReviewBtn).toHaveClass('min-h-11');

    // Öffnen und über Abbrechen schließen -> Fokus kehrt zum Auslöser zurück
    openReviewBtn.focus();
    fireEvent.click(openReviewBtn);
    expect(screen.getByTestId('auto-fix-review-dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByTestId('auto-fix-review-dialog')).not.toBeInTheDocument();
    expect(openReviewBtn).toHaveFocus();

    // Erneut öffnen und Änderungen übernehmen -> ein Undo-Schritt + deutsche Bestätigungsmeldung
    fireEvent.click(openReviewBtn);
    expect(screen.getByTestId('auto-fix-review-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('auto-fix-apply-btn'));

    expect(screen.queryByTestId('auto-fix-review-dialog')).not.toBeInTheDocument();
    const stateAfter = usePlannerStore.getState();
    expect(stateAfter.historyPast).toHaveLength(1);
    expect(stateAfter.edges.find((e) => e.id === 'e-bat-bus')?.data?.fuseOffset).toBe(0);
    expect(stateAfter.edges.find((e) => e.id === 'e-bus-load1')?.data?.crossSection).toBeGreaterThan(1.5);
    expect(stateAfter.plannerMessage).toEqual({
      type: 'success',
      message: '2 Leitungsänderungen aus der Korrektur-Vorschau übernommen.',
    });
  });

  it('blendet „Korrektur-Vorschau öffnen“ in PhoneCheckView im schreibgeschützten Modus, im Wasserplan und ohne korrigierbare Verstöße aus', () => {
    const { nodes, edges } = buildFixture();
    const validation = buildValidationState(nodes, edges);

    // Schreibgeschützt
    usePlannerStore.setState({ readOnlyShare: true });
    const { rerender } = render(
      <PlannerPhoneView
        view="pruefung"
        actions={stubActions}
        validation={validation}
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );
    expect(screen.queryByTestId('open-auto-fix-review')).not.toBeInTheDocument();

    // Wasserplan
    act(() => {
      usePlannerStore.setState({ readOnlyShare: false, viewMode: 'water' });
    });
    rerender(
      <PlannerPhoneView
        view="pruefung"
        actions={stubActions}
        validation={buildValidationState(nodes, edges, 'water')}
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );
    expect(screen.queryByTestId('open-auto-fix-review')).not.toBeInTheDocument();

    // Keine korrigierbaren Verstöße
    act(() => {
      usePlannerStore.setState({ readOnlyShare: false, viewMode: 'electric' });
    });
    rerender(
      <PlannerPhoneView
        view="pruefung"
        actions={stubActions}
        validation={{ ...validation, domainWarnings: [] }}
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );
    expect(screen.queryByTestId('open-auto-fix-review')).not.toBeInTheDocument();
  });
});
