import { describe, expect, it, beforeEach } from 'vitest';
import { fireEvent, render, screen, renderHook } from '@testing-library/react';
import type { Edge, Node } from '@xyflow/react';
import { EdgeInspector } from '@/components/inspector/EdgeInspector';
import type { CableEdgeData } from '@/components/edges/CableEdge';
import { AutoWireReviewModal } from '@/components/planner/AutoWireReviewModal';
import { WechselrichterRechner } from '@/components/rechner/WechselrichterRechner';
import { OnboardingWizard } from '@/components/planner/OnboardingWizard';
import { EblRetrofitWizard } from '@/components/planner/EblRetrofitWizard';
import { useDashboardMetrics } from '@/components/planner/hooks/useDashboardMetrics';
import { FloatingMetricsCard } from '@/components/planner/ui/FloatingMetricsCard';
import { BatteryInspector } from '@/components/inspector/nodes/power';
import { usePlannerStore } from '@/store/usePlannerStore';
import { useAppStore } from '@/lib/store';

/**
 * Entfernt eingeklappte <details>-Rechenwege aus einem DOM-Subtree,
 * sodass nur die primäre sichtbare Nutzer-Oberfläche geprüft wird.
 */
function primaryVisibleText(container: HTMLElement): string {
  const clone = container.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('details').forEach((el) => el.remove());
  return clone.textContent ?? '';
}

describe('Plain-German & de-DE regression guard across six primary surfaces', () => {
  beforeEach(() => {
    usePlannerStore.getState().clearPlan();
    usePlannerStore.setState({ autoWirePreview: null });
    useAppStore.setState({ hasOnboarded: false });
  });

  it('EdgeInspector: kein rohes I_z im Primärtext und deutsches Dezimalkomma bei Strombelastbarkeit', () => {
    const baseEdge: Edge<CableEdgeData> = {
      id: 'e-iz-check',
      source: 'n1',
      target: 'n2',
      data: { crossSection: 10, edgeDomain: 'DC_12V' },
    };

    const { container, rerender } = render(
      <EdgeInspector edge={baseEdge} onChangeLength={() => {}} onChangeCableConditions={() => {}} />
    );
    fireEvent.click(screen.getByRole('button', { name: /Verlegebedingungen/i }));

    const refText = primaryVisibleText(container);
    expect(refText).not.toMatch(/\bI_z\b/);
    expect(refText).toContain('Zulässige Strombelastbarkeit für 10 mm²');
    expect(refText).toContain('36,4 A');
    expect(refText).not.toMatch(/\d+\.\d+\s*A/);

    const datasheetEdge: Edge<CableEdgeData> = {
      ...baseEdge,
      data: { ...baseEdge.data, installationCondition: 'datasheet', manufacturerIzA: 65.5 },
    };
    rerender(
      <EdgeInspector edge={datasheetEdge} onChangeLength={() => {}} onChangeCableConditions={() => {}} />
    );

    const dsText = primaryVisibleText(container);
    expect(dsText).not.toMatch(/\bI_z\b/);
    expect(dsText).toContain('Zulässige Strombelastbarkeit laut Datenblatt (A)');
    expect(dsText).toContain('65,5 A');
  });

  it('AutoWireReviewModal: kein rohes I_z im Hinweis zu eigenen Verlegebedingungen', () => {
    usePlannerStore.setState({
      autoWirePreview: {
        nodes: [],
        edges: [
          {
            id: 'e-engine',
            source: 'bat',
            target: 'inv',
            data: { installationCondition: 'engine-bay' },
          },
        ] as never,
        report: { conflicts: [], questions: [] },
        previousEdgeCount: 0,
        previousNodeCount: 0,
      },
    });

    render(<AutoWireReviewModal />);
    const note = screen.getByTestId('autowire-condition-note');
    expect(note.textContent).not.toMatch(/\bI_z\b/);
    expect(note.textContent).toContain('eigene zulässige Strombelastbarkeit');
  });

  it('WechselrichterRechner: kein Peak Surge im Leerzustand und kein U_min in der Kennzahlenliste', () => {
    const { container } = render(<WechselrichterRechner />);

    // Ergebnisansicht (Standard-Startwerte erzeugen Ergebnis)
    expect(container.textContent).not.toContain('Peak Surge');
    expect(container.textContent).not.toMatch(/\bU_min\b/);
    expect(container.textContent).toContain('Systemspannung · Mindestspannung');

    // Leerzustand durch Leeren aller Leistungsfelder prüfen
    const powerInputs = screen.getAllByLabelText(/Leistung/i);
    for (const input of powerInputs) {
      fireEvent.change(input, { target: { value: '' } });
    }
    expect(container.textContent).not.toContain('Peak Surge');
    expect(container.textContent).toContain('Anlaufspitze');
  });

  it('OnboardingWizard: Sammelschiene und deutsche Automatik-Verkabelung statt Busbar / Auto-Wire', () => {
    usePlannerStore.setState({ vehicleTemplateId: 'sprinter-l3' });
    render(<OnboardingWizard />);

    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Quellen & Geräten' }));
    fireEvent.click(screen.getByLabelText(/230-V-Wechselrichter \(600 W\)/));
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zu Vorschau & Leitungen' }));

    const cableRuns = screen.getByTestId('onboarding-cable-runs');
    const text = cableRuns.textContent ?? '';
    expect(text).not.toMatch(/\bBusbar\b/i);
    expect(text).not.toMatch(/Auto-Wire/i);
    expect(text).toContain('Batterie → Sammelschiene (Hauptstrang)');
    expect(text).toContain('Wechselrichter → Sammelschiene');
    expect(text).toContain('spätere automatische Verkabelung');
  });

  it('EblRetrofitWizard: formatiert alle kWh-Werte mit deutschem Dezimalkomma', () => {
    render(<EblRetrofitWizard open onClose={() => {}} />);

    // Schritt 1 -> Schritt 2 (Kapazitäts-Karten + Summary-Pill)
    fireEvent.click(screen.getByTestId('ebl-wizard-next'));

    const dialog = screen.getByRole('dialog');
    const text = dialog.textContent ?? '';
    expect(text).not.toMatch(/\d+\.\d+\s*kWh/);
    expect(text).toMatch(/\d+,\d+\s*kWh/);
    expect(screen.getByTestId('ebl-summary-pill').textContent).toMatch(/\d+,\d{2}\s*kWh/);
  });

  it('useDashboardMetrics, FloatingMetricsCard & BatteryInspector: einheitliche de-DE-Ladezeit ohne Punkt-Ersetzung', () => {
    const nodes: Node[] = [
      {
        id: 'bat-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie', capacity: 100, batteryType: 'lifepo4', voltage: 12 },
      },
      {
        id: 'chg-1',
        type: 'charger',
        position: { x: 100, y: 0 },
        data: { label: 'Ladegerät', amps: 10 },
      },
    ];
    const edges: Edge[] = [];

    const { result } = renderHook(() => useDashboardMetrics(nodes, edges, 'summer', 0));
    expect(result.current.chargingTimeStr).toBe('11,5 Stunden');
    expect(result.current.chargingTimeStr).not.toMatch(/\d+\.\d+\s*Stunden/);

    // BatteryInspector rendert chargingTimeStr direkt mit deutschem Komma
    const { container: batContainer } = render(
      <BatteryInspector
        node={nodes[0] as never}
        chargingTimeStr={result.current.chargingTimeStr}
        onUpdateNodeData={() => {}}
      />
    );
    expect(batContainer.textContent).toContain('11,5 Stunden');
    expect(batContainer.textContent).not.toMatch(/\d+\.\d+\s*Stunden/);

    // FloatingMetricsCard darf Tausenderpunkte in chargingTimeStr nicht mehr mit .replace('.', ',') zerstören
    usePlannerStore.setState({
      nodes: [
        {
          id: 'bat-big',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Große Batterie', capacity: 1000, batteryType: 'lifepo4', voltage: 12 },
        },
        {
          id: 'chg-small',
          type: 'charger',
          position: { x: 100, y: 0 },
          data: { label: 'Erhaltungslader', amps: 1 },
        },
      ] as never,
      edges: [],
      viewMode: 'electric',
    });
    const { container: cardContainer } = render(<FloatingMetricsCard />);
    fireEvent.click(screen.getByRole('button', { name: /Energiebilanz/i }));
    expect(cardContainer.textContent).toContain('1.150,0 Stunden');
    expect(cardContainer.textContent).not.toContain('1,150,0 Stunden');
    expect(cardContainer.textContent).not.toMatch(/\d+\.\d+\s*Stunden/);
  });
});
