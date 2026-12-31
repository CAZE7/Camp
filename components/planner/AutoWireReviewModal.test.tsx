import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlannerStore } from '../../store/usePlannerStore';
import { AutoWireReviewModal } from './AutoWireReviewModal';

const cleanPreview = {
  nodes: [],
  edges: [
    {
      id: 'e-auto-1',
      source: 'bat',
      target: 'inv',
      data: { crossSection: 6, fuseSize: 32, edgeDomain: 'DC_12V' },
    },
  ] as never,
  report: { conflicts: [], questions: [] },
  previousEdgeCount: 0,
  previousNodeCount: 0,
};

describe('AutoWireReviewModal', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      readOnlyShare: false,
      viewMode: 'electric',
      autoWirePreview: cleanPreview,
    });
  });

  it('öffnet auch bei konfliktfreiem Vorschlag und wartet auf ausdrückliche Übernahme', () => {
    const before = usePlannerStore.getState();
    render(<AutoWireReviewModal />);

    expect(
      screen.getByRole('dialog', { name: 'Automatisch verbinden — Vorschlag prüfen' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Die automatische Verkabelung hat einen Vorschlag berechnet/)
    ).toBeInTheDocument();
    expect(screen.getByText(/Der Vorschlag enthält keine Konflikte/)).toBeInTheDocument();
    expect(usePlannerStore.getState().nodes).toBe(before.nodes);
    expect(usePlannerStore.getState().edges).toBe(before.edges);
    expect(usePlannerStore.getState().historyPast).toHaveLength(0);

    const applyButton = screen.getByRole('button', { name: 'Vorschlag anwenden' });
    expect(applyButton).toBeEnabled();
    fireEvent.click(applyButton);
    expect(usePlannerStore.getState().autoWirePreview).toBeNull();
    expect(usePlannerStore.getState().historyPast).toHaveLength(1);
  });

  it('verwirft den Vorschlag ohne Änderungen am Graphen', () => {
    const before = usePlannerStore.getState();
    render(<AutoWireReviewModal />);

    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(usePlannerStore.getState().autoWirePreview).toBeNull();
    expect(usePlannerStore.getState().nodes).toBe(before.nodes);
    expect(usePlannerStore.getState().edges).toBe(before.edges);
    expect(usePlannerStore.getState().historyPast).toHaveLength(0);
  });

  it('gibt den Fokus beim Schließen per Escape oder Abbrechen an action-autowire zurück', () => {
    render(
      <>
        <button type="button" data-testid="action-autowire" aria-disabled="true" aria-busy="true">
          Automatisch verbinden
        </button>
        <AutoWireReviewModal />
      </>
    );

    const trigger = screen.getByTestId('action-autowire');
    expect(
      screen.getByRole('dialog', { name: 'Automatisch verbinden — Vorschlag prüfen' })
    ).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(usePlannerStore.getState().autoWirePreview).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('klappt bei 0 Änderungen unveränderte Leitungen standardmäßig ein und sperrt Übernehmen', () => {
    const unchangedEdge = {
      id: 'e-auto-1',
      source: 'bat',
      target: 'inv',
      data: { crossSection: 6, fuseSize: 32, edgeDomain: 'DC_12V' },
    };
    usePlannerStore.setState({
      nodes: [
        { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Aufbaubatterie' } },
        { id: 'inv', type: 'inverter', position: { x: 1, y: 0 }, data: { label: 'Wechselrichter' } },
      ] as never,
      edges: [unchangedEdge] as never,
      autoWirePreview: {
        nodes: [],
        edges: [unchangedEdge] as never,
        report: { conflicts: [], questions: [] },
        previousEdgeCount: 1,
        previousNodeCount: 2,
      },
    });
    render(<AutoWireReviewModal />);

    expect(screen.getByTestId('autowire-noop-notice')).toHaveTextContent(
      /bereits vollständig verbunden — keine Änderungen erforderlich/
    );
    const applyButton = screen.getByRole('button', { name: 'Vorschlag anwenden' });
    expect(applyButton).toBeDisabled();
    expect(screen.getByTestId('autowire-review-footer')).toHaveTextContent('Keine Änderungen zu übernehmen');

    const diffToggle = screen.getByRole('button', { name: /Änderungen je Leitung/ });
    expect(diffToggle).toHaveAttribute('aria-expanded', 'false');
    expect(diffToggle).toHaveTextContent('1 unveränderte Leitung anzeigen');
    expect(screen.getByTestId('autowire-edge-diff')).toHaveAttribute('hidden');

    fireEvent.click(diffToggle);
    expect(diffToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('autowire-edge-diff')).not.toHaveAttribute('hidden');
    expect(screen.getByTestId('autowire-edge-row')).toHaveAttribute('data-edge-id', 'e-auto-1');
  });
});

/** P0 / V2-BMS-002: kritische Grenzen müssen im Review ausdrücklich benannt sein. */
describe('AutoWireReviewModal — kritischer BMS-Konflikt', () => {
  it('nennt den Vorschlag „fachlich nicht geeignet" und bleibt ausdrücklich bestätigungspflichtig', () => {
    usePlannerStore.setState({
      nodes: [],
      edges: [],
      autoWirePreview: {
        nodes: [],
        edges: [],
        report: {
          conflicts: [
            {
              kind: 'load-exceeds-limit',
              severity: 'critical',
              ruleId: 'AUTO-BMS-001',
              message:
                'Kritisch: Benötigt 147 A. Batterie kann die Last NICHT liefern (BMS 50 A). Das Gesamtsystem ist für diese Last NICHT geeignet.',
              nodeIds: ['bat'],
              edgeIds: ['e-plus'],
            },
          ],
          questions: [],
        },
        previousEdgeCount: 0,
        previousNodeCount: 0,
      },
    });
    render(<AutoWireReviewModal />);
    expect(
      screen
        .getAllByRole('alert')
        .some((alert) => alert.textContent?.includes('Vorschlag ist fachlich nicht geeignet'))
    ).toBe(true);
    expect(screen.getByText(/Batterie kann die Last NICHT liefern/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trotzdem anwenden' })).toHaveTextContent('Trotzdem anwenden');
  });
});

/** P0-3: Der Vorschlag nennt eigene Verlegebedingungen vor der Übernahme. */
describe('AutoWireReviewModal — Verlegebedingungen', () => {
  it('erklärt, warum Querschnitt und Sicherung nicht der 0,7-Pauschale folgen', () => {
    usePlannerStore.setState({
      autoWirePreview: {
        ...cleanPreview,
        edges: [
          {
            id: 'e-engine',
            source: 'bat',
            target: 'inv',
            data: { installationCondition: 'engine-bay' },
          },
        ] as never,
      },
    });
    render(<AutoWireReviewModal />);
    expect(screen.getByTestId('autowire-condition-note')).toHaveTextContent(
      /eigene zulässige Strombelastbarkeit aus Temperatur, Bündelung oder Datenblatt/i
    );
    expect(screen.getByTestId('autowire-condition-note')).toHaveTextContent(/keine normgeprüfte Auslegung/i);
    expect(document.body.textContent).not.toContain('docs/KABEL-VERLEGEBEDINGUNGEN.md');
  });

  it('schweigt bei Referenzplänen (kein neuer Hinweis ohne Anlass)', () => {
    usePlannerStore.setState({
      autoWirePreview: {
        ...cleanPreview,
        edges: [{ id: 'e-ref', source: 'bat', target: 'inv', data: {} }] as never,
      },
    });
    render(<AutoWireReviewModal />);
    expect(screen.queryByTestId('autowire-condition-note')).not.toBeInTheDocument();
  });
});

/** P0-Nachlauf: Vorher/Nachher je Leitung, ohne neue Rechnung in der UI. */
describe('AutoWireReviewModal — Änderungen je Leitung', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      nodes: [
        { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Aufbaubatterie' } },
        { id: 'inv', type: 'inverter', position: { x: 1, y: 0 }, data: { label: 'Wechselrichter' } },
      ] as never,
      edges: [
        {
          id: 'e-1',
          source: 'bat',
          target: 'inv',
          data: { crossSection: 2.5, fuseSize: 20, edgeDomain: 'DC_12V' },
        },
      ] as never,
      autoWirePreview: {
        nodes: [],
        edges: [
          {
            id: 'e-1',
            source: 'bat',
            target: 'inv',
            data: { crossSection: 4, fuseSize: 25, installationCondition: 'engine-bay' },
          },
        ] as never,
        report: {
          conflicts: [
            {
              kind: 'load-exceeds-limit',
              severity: 'critical',
              ruleId: 'AUTO-BMS-001',
              message: 'Kritisch: BMS 50 A reicht nicht.',
              edgeIds: ['e-1'],
              nodeIds: ['bat'],
            },
          ],
          questions: [],
        },
        previousEdgeCount: 1,
        previousNodeCount: 2,
      },
    });
  });

  it('nennt je Leitung Vorher, Nachher, Begründung und den zugehörigen Konflikt', () => {
    render(<AutoWireReviewModal />);
    const table = screen.getByTestId('autowire-edge-diff');
    const rows = screen.getAllByTestId('autowire-edge-row');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveAttribute('data-edge-id', 'e-1');
    expect(rows[0]).toHaveAttribute('data-status', 'changed');
    expect(table).toHaveTextContent('Aufbaubatterie → Wechselrichter');
    expect(table).toHaveTextContent('2,5 mm²');
    expect(table).toHaveTextContent('4 mm²');
    expect(table).toHaveTextContent('20 A');
    expect(table).toHaveTextContent('25 A');
    expect(table).toHaveTextContent('Motorraum');
    expect(table).toHaveTextContent('I_z-Basis');
    expect(table).toHaveTextContent('Kritisch: BMS 50 A reicht nicht');
    // Regel-IDs bleiben maschinenlesbar, aber nicht im Klartext des Dialogs.
    expect(table).not.toHaveTextContent(/AUTO-[A-Z0-9-]+/);
    expect(table.querySelector('[data-rule-id]')).toHaveAttribute('data-rule-id', 'AUTO-BMS-001');
    expect(table).toHaveTextContent('keine');
  });

  it('hält den Klartext-Vertrag des E2E-Dialogs ein (mobile-geometry.spec.ts:844)', () => {
    render(<AutoWireReviewModal />);
    const dialog = screen.getByRole('dialog', { name: 'Automatisch verbinden — Vorschlag prüfen' });
    const visibleText = dialog.textContent ?? '';
    expect(visibleText).not.toMatch(/AUTO-[A-Z0-9-]+|%20|auto-node:|ul248-classT|\bi2A\b/);
    expect(visibleText).not.toMatch(/e-auto-|Auto-Wire|Domäne|\(\(/);
    expect(visibleText).toContain('Stromkreis: DC 12 V');
    expect(visibleText).toContain('Stromkreis: Stromkreis nicht angegeben');
    expect(visibleText).toContain('Referenzmodell (wie bisher) · 0,7-Pauschale');
    expect(dialog.querySelector('[data-rule-id]')).toHaveAttribute('data-rule-id', 'AUTO-BMS-001');
  });

  it('schreibt technische Knoten- und Kanten-IDs sowie URL-Kodierung nicht in den Klartext', () => {
    usePlannerStore.setState({
      nodes: [] as never,
      edges: [] as never,
      autoWirePreview: {
        nodes: [],
        edges: [
          {
            id: 'e-auto-42',
            source: 'auto-node:fuse:Kühlschrank%20Plus',
            target: 'inv',
            data: { crossSection: 6, fuseSize: 32 },
          },
        ] as never,
        report: { conflicts: [], questions: [] },
        previousEdgeCount: 0,
        previousNodeCount: 0,
      },
    });
    render(<AutoWireReviewModal />);
    const table = screen.getByTestId('autowire-edge-diff');
    expect(table.textContent ?? '').not.toMatch(
      /AUTO-[A-Z0-9-]+|%20|auto-node:|ul248-classT|\bi2A\b|e-auto-/
    );
    expect(table).toHaveTextContent('Sicherung „Kühlschrank Plus“');
    expect(screen.getByTestId('autowire-edge-row')).toHaveAttribute('data-edge-id', 'e-auto-42');
    expect(screen.getByTestId('autowire-edge-card')).toHaveAttribute('data-edge-id', 'e-auto-42');
  });

  it('zeigt aktive Änderungen sofort und versteckt unveränderte Leitungen hinter einem Toggle', () => {
    const unchangedEdge = {
      id: 'e-auto-same',
      source: 'bat',
      target: 'inv',
      data: { crossSection: 10, fuseSize: 40, edgeDomain: 'DC_12V' },
    };
    const changedBefore = {
      id: 'e-auto-chg',
      source: 'bat',
      target: 'inv',
      data: { crossSection: 2.5, fuseSize: 20, edgeDomain: 'DC_12V' },
    };
    const changedAfter = {
      id: 'e-auto-chg',
      source: 'bat',
      target: 'inv',
      data: { crossSection: 4, fuseSize: 25, edgeDomain: 'DC_12V' },
    };
    usePlannerStore.setState({
      edges: [unchangedEdge, changedBefore] as never,
      autoWirePreview: {
        nodes: [],
        edges: [unchangedEdge, changedAfter] as never,
        report: { conflicts: [], questions: [] },
        previousEdgeCount: 2,
        previousNodeCount: 2,
      },
    });
    render(<AutoWireReviewModal />);

    const activeRows = screen.getAllByTestId('autowire-edge-row');
    expect(activeRows).toHaveLength(1);
    expect(activeRows[0]).toHaveAttribute('data-edge-id', 'e-auto-chg');

    const unchangedToggle = screen.getByTestId('autowire-unchanged-toggle');
    expect(unchangedToggle).toHaveAttribute('aria-expanded', 'false');
    expect(unchangedToggle).toHaveTextContent('1 unveränderte Leitung anzeigen');
    expect(screen.queryByTestId('autowire-unchanged-rows')).not.toBeInTheDocument();

    fireEvent.click(unchangedToggle);
    expect(unchangedToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('autowire-unchanged-rows')).toBeInTheDocument();
    expect(screen.getAllByTestId('autowire-edge-row')).toHaveLength(2);
  });

  it('kennzeichnet eine neue Leitung mit leerem Vorher-Wert', () => {
    usePlannerStore.setState({
      edges: [] as never,
      autoWirePreview: {
        nodes: [],
        edges: [
          { id: 'e-new', source: 'bat', target: 'inv', data: { crossSection: 6, fuseSize: 32 } },
        ] as never,
        report: { conflicts: [], questions: [] },
        previousEdgeCount: 0,
        previousNodeCount: 2,
      },
    });
    render(<AutoWireReviewModal />);
    const row = screen.getByTestId('autowire-edge-row');
    expect(row).toHaveAttribute('data-status', 'new');
    expect(row).toHaveTextContent('neu');
    expect(row).toHaveTextContent('Neu vorgeschlagene Leitung');
  });

  it('zeigt keine falschen Vorher-Werte, wenn der Plan zwischenzeitlich geändert wurde', () => {
    usePlannerStore.setState({
      edges: [
        { id: 'e-1', source: 'bat', target: 'inv', data: {} },
        { id: 'e-2', source: 'bat', target: 'inv', data: {} },
      ] as never,
      autoWirePreview: cleanPreview,
    });
    render(<AutoWireReviewModal />);
    expect(screen.getByTestId('autowire-stale-notice')).toHaveTextContent(
      /Der Plan hat sich seit der Vorschau geändert/
    );
    expect(screen.getByTestId('autowire-edge-diff')).toHaveTextContent(
      /Vorher-Werte sind nicht mehr eindeutig/
    );
    expect(screen.queryByTestId('autowire-edge-row')).not.toBeInTheDocument();
    expect(screen.queryByText(/Der Vorschlag enthält keine Konflikte/)).not.toBeInTheDocument();

    const applyButton = screen.getByRole('button', { name: 'Vorschlag anwenden' });
    expect(applyButton).toBeDisabled();

    const footer = screen.getByTestId('autowire-review-footer');
    expect(footer).toHaveTextContent(
      'Der Plan hat sich geändert — bitte Vorschlag verwerfen und neu berechnen'
    );
    expect(footer).not.toHaveTextContent('Keine Änderungen zu übernehmen');

    // Auch nach dem Einklappen der Diff-Sektion bleibt der Hinweis auf die veraltete Vorschau sichtbar.
    const diffToggle = screen.getByRole('button', { name: /Änderungen je Leitung/ });
    expect(diffToggle).toHaveTextContent('Vorschau veraltet');
    fireEvent.click(diffToggle);
    expect(screen.getByTestId('autowire-edge-diff')).toHaveAttribute('hidden');
    expect(screen.getByTestId('autowire-stale-notice')).toBeVisible();

    const visibleText = screen.getByRole('dialog').textContent ?? '';
    expect(visibleText).not.toMatch(/AUTO-[A-Z0-9-]+|%20|auto-node:|ul248-classT|\bi2A\b/);
    expect(visibleText).not.toMatch(/e-auto-|Auto-Wire|Domäne|\(\(/);
  });

  it('lässt die Liste einklappen und wieder öffnen', () => {
    render(<AutoWireReviewModal />);
    const toggle = screen.getByRole('button', { name: /Änderungen je Leitung/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('autowire-edge-diff')).toHaveAttribute('hidden');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('macht Scroll-Container tastaturfokussierbar und erhält gültige ARIA-Semantik', () => {
    render(<AutoWireReviewModal />);
    const dialog = screen.getByRole('dialog', { name: 'Automatisch verbinden — Vorschlag prüfen' });

    // Edge-diff scroll container ist per Tastatur erreichbar
    const diffContainer = screen.getByTestId('autowire-edge-diff');
    const diffScrollRegion = within(diffContainer).getByRole('region', { name: 'Änderungen je Leitung' });
    expect(diffScrollRegion).toHaveAttribute('tabindex', '0');

    // Konfliktliste behält ihre native list-Rolle auch bei kritischen Konflikten
    const conflictsHeading = screen.getByRole('heading', { name: /Hinweise und Konflikte/ });
    const conflictsSection = conflictsHeading.closest('section');
    expect(conflictsSection).not.toBeNull();
    const conflictsScrollRegion = within(conflictsSection!).getByRole('region', {
      name: /Hinweise und Konflikte/,
    });
    expect(conflictsScrollRegion).toHaveAttribute('tabindex', '0');
    const conflictList = within(conflictsScrollRegion).getByRole('list');
    expect(conflictList.tagName).toBe('UL');
    expect(conflictList).not.toHaveAttribute('role');
    expect(within(conflictList).getAllByRole('listitem')).toHaveLength(1);

    // Nur das kritische Banner trägt role="alert"
    const alerts = within(dialog).getAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent('Vorschlag ist fachlich nicht geeignet');

    // Kennzahlen nutzen semantisches <dl>/<dt>/<dd> statt aria-label auf generischem <div>
    const statList = dialog.querySelector('dl');
    expect(statList).not.toBeNull();
    const terms = Array.from(statList!.querySelectorAll('dt'));
    const values = Array.from(statList!.querySelectorAll('dd'));
    expect(terms.map((dt) => dt.textContent)).toEqual([
      'Neue Leitungen',
      'Geheilt',
      'Entfernt',
      'Konflikte / Fragen',
    ]);
    expect(values).toHaveLength(4);
    for (const dt of terms) {
      expect(dt).not.toHaveAttribute('aria-hidden');
    }
    for (const dd of values) {
      expect(dd).not.toHaveAttribute('aria-label');
    }
  });
});

describe('AutoWireReviewModal — Modus- und Schreibschutz-Sperren', () => {
  const originalApply = usePlannerStore.getState().applyAutoWirePreview;

  beforeEach(() => {
    usePlannerStore.setState({
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      readOnlyShare: false,
      viewMode: 'electric',
      autoWirePreview: cleanPreview,
    });
  });

  afterEach(() => {
    cleanup();
    usePlannerStore.setState({
      readOnlyShare: false,
      viewMode: 'electric',
      applyAutoWirePreview: originalApply,
    });
  });

  it('sperrt Übernehmen in der schreibgeschützten Ansicht mit Klartext-Begründung', () => {
    const applySpy = vi.fn();
    usePlannerStore.setState({
      readOnlyShare: true,
      applyAutoWirePreview: applySpy,
    });
    render(<AutoWireReviewModal />);

    const applyButton = screen.getByRole('button', { name: 'Vorschlag anwenden' });
    expect(applyButton).toBeDisabled();
    fireEvent.click(applyButton);
    expect(applySpy).not.toHaveBeenCalled();

    const footer = screen.getByTestId('autowire-review-footer');
    expect(footer).toHaveTextContent(
      'Schreibgeschützte Ansicht — Änderungen können hier nicht übernommen werden'
    );

    const visibleText = screen.getByRole('dialog').textContent ?? '';
    expect(visibleText).not.toMatch(/AUTO-[A-Z0-9-]+|%20|auto-node:|ul248-classT|\bi2A\b/);
    expect(visibleText).not.toMatch(/e-auto-|Auto-Wire|Domäne|\(\(/);
  });

  it('sperrt Übernehmen im Wasserplan mit Klartext-Begründung', () => {
    const applySpy = vi.fn();
    usePlannerStore.setState({
      viewMode: 'water',
      applyAutoWirePreview: applySpy,
    });
    render(<AutoWireReviewModal />);

    const applyButton = screen.getByRole('button', { name: 'Vorschlag anwenden' });
    expect(applyButton).toBeDisabled();
    fireEvent.click(applyButton);
    expect(applySpy).not.toHaveBeenCalled();

    const footer = screen.getByTestId('autowire-review-footer');
    expect(footer).toHaveTextContent(
      'Nur im Elektrikplan verfügbar — zum Übernehmen in den Elektrikplan wechseln'
    );

    const visibleText = screen.getByRole('dialog').textContent ?? '';
    expect(visibleText).not.toMatch(/AUTO-[A-Z0-9-]+|%20|auto-node:|ul248-classT|\bi2A\b/);
    expect(visibleText).not.toMatch(/e-auto-|Auto-Wire|Domäne|\(\(/);
  });
});
