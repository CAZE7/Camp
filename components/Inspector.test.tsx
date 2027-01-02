import { useState } from 'react';
import { beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { ConfirmDialogHost, type ConfirmDialogOptions } from './ui/ConfirmDialog';
import { addCustomPresetToLibrary, resetCustomPresetsCacheForTests } from './sidebar/useCustomPresets';
import { loadCustomPresets } from '../lib/domain/customPresets';
import { CUSTOM_PRESETS_STORAGE_KEY } from '../lib/storageKeys';
import Inspector from './Inspector';
import type { PlannerFlowNode } from './nodes/types';
import { TEMPLATE_AUTARK_24V, TEMPLATE_AUTARK_48V } from './planner/templates';
import { type Edge } from '@xyflow/react';
import { type CableEdgeData } from './edges/CableEdge';

// §10 B6: `requestConfirm` ist ein imperativer Modul-Dialog; in jsdom hängt kein
// ConfirmDialogHost, also wird der Rückfrage-Aufruf selbst beobachtet. Die
// übrigen Exporte bleiben erhalten.
const { rückfrage } = vi.hoisted(() => ({
  rückfrage: vi.fn((_meldung: string, _options?: ConfirmDialogOptions) => Promise.resolve(false)),
}));
vi.mock('./ui/ConfirmDialog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./ui/ConfirmDialog')>()),
  requestConfirm: rückfrage,
}));

describe('Inspector Component', () => {
  const mockOnChangeLength = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Empty Selection', () => {
    it('renders the electrical routing legend when no edge or node is selected', () => {
      render(<Inspector selectedEdge={null} onChangeLength={mockOnChangeLength} viewMode="electric" />);

      expect(screen.getByText('Kein Element ausgewählt')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Leitungs-Legende' })).toBeInTheDocument();
      expect(screen.getByText('12 V DC · Plus')).toBeInTheDocument();
      expect(screen.getByText('12 V DC · Minus')).toBeInTheDocument();
      expect(screen.getByText('230 V AC')).toBeInTheDocument();
      expect(screen.getByText('Solar')).toBeInTheDocument();
      expect(screen.getByText(/Kabel verlaufen rechtwinklig/)).toBeInTheDocument();
    });

    it('shows the water routing legend in water view', () => {
      render(<Inspector selectedEdge={null} onChangeLength={mockOnChangeLength} viewMode="water" />);

      expect(screen.getByRole('heading', { name: 'Rohr-Legende' })).toBeInTheDocument();
      expect(screen.getByText('Frischwasser')).toBeInTheDocument();
      expect(screen.getByText('Abwasser')).toBeInTheDocument();
      expect(screen.getByText(/Rohre verlaufen rechtwinklig/)).toBeInTheDocument();
      expect(screen.queryByText('12 V DC · Plus')).not.toBeInTheDocument();
      expect(screen.queryByTestId('inspector-vehicle-profile')).not.toBeInTheDocument();
    });

    it('renders dynamic 24 V and 48 V DC labels in RoutingLegend based on active battery voltage', () => {
      const nodes24v: PlannerFlowNode[] = [
        {
          id: 'bat-24',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: '24V Batterie', nominalVoltage: 25.6, capacity: 100 },
        },
      ];
      const { rerender } = render(<Inspector selectedEdge={null} nodes={nodes24v} viewMode="electric" />);

      expect(screen.getByText('24 V DC · Plus')).toBeInTheDocument();
      expect(screen.getByText('24 V DC · Minus')).toBeInTheDocument();
      expect(screen.queryByText('12 V DC · Plus')).not.toBeInTheDocument();

      const nodes48v: PlannerFlowNode[] = [
        {
          id: 'bat-48',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: '48V Batterie', nominalVoltage: 51.2, capacity: 100 },
        },
      ];
      rerender(<Inspector selectedEdge={null} nodes={nodes48v} viewMode="electric" />);

      expect(screen.getByText('48 V DC · Plus')).toBeInTheDocument();
      expect(screen.getByText('48 V DC · Minus')).toBeInTheDocument();
    });

    it('shows vehicle profile switcher in EmptySelection, allows changing/clearing, and triggers cable recalculation', () => {
      const onChangeVehicleTemplateId = vi.fn();
      const onRecalculateCableLengths = vi.fn();

      const { rerender } = render(
        <Inspector
          selectedEdge={null}
          viewMode="electric"
          vehicleTemplateId={null}
          onChangeVehicleTemplateId={onChangeVehicleTemplateId}
          onRecalculateCableLengths={onRecalculateCableLengths}
        />
      );

      expect(screen.getByTestId('inspector-vehicle-summary')).toHaveTextContent(
        'Kein Fahrzeug (Standardlängen)'
      );
      expect(screen.queryByTestId('inspector-vehicle-clear')).not.toBeInTheDocument();

      const select = screen.getByTestId('inspector-vehicle-select');
      fireEvent.change(select, { target: { value: 'sprinter-l3' } });
      expect(onChangeVehicleTemplateId).toHaveBeenCalledWith('sprinter-l3');

      rerender(
        <Inspector
          selectedEdge={null}
          viewMode="electric"
          vehicleTemplateId="sprinter-l3"
          onChangeVehicleTemplateId={onChangeVehicleTemplateId}
          onRecalculateCableLengths={onRecalculateCableLengths}
        />
      );

      expect(screen.getByTestId('inspector-vehicle-summary')).toHaveTextContent(
        'Mercedes-Benz Sprinter (906/907) L3 (Long)'
      );
      fireEvent.click(screen.getByTestId('inspector-recalculate-cables'));
      expect(onRecalculateCableLengths).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId('inspector-vehicle-clear'));
      expect(onChangeVehicleTemplateId).toHaveBeenCalledWith(null);
    });

    it('disables vehicle profile switcher and hides recalculate button in readOnly mode', () => {
      render(
        <Inspector
          selectedEdge={null}
          viewMode="electric"
          readOnly
          vehicleTemplateId="ducato-l2h2"
          onChangeVehicleTemplateId={vi.fn()}
          onRecalculateCableLengths={vi.fn()}
        />
      );

      expect(screen.getByTestId('inspector-vehicle-select')).toBeDisabled();
      expect(screen.queryByTestId('inspector-vehicle-clear')).not.toBeInTheDocument();
      expect(screen.queryByTestId('inspector-recalculate-cables')).not.toBeInTheDocument();
    });
  });

  describe('Edge Selection', () => {
    it('renders length input when an edge is selected', () => {
      const mockEdge: Edge<CableEdgeData> = {
        id: 'edge-1',
        source: 'node-1',
        target: 'node-2',
        data: { length: 5 },
      };

      render(<Inspector selectedEdge={mockEdge} onChangeLength={mockOnChangeLength} />);

      expect(screen.queryByText('Kein Kabel ausgewählt')).not.toBeInTheDocument();

      const lengthInput = screen.getByLabelText(/Länge \(m\)/i);
      expect(lengthInput).toBeInTheDocument();
      expect(lengthInput).toHaveValue('5');
      expect(lengthInput).toHaveAttribute('inputmode', 'decimal');
    });

    it('calls onChangeLength when length input changes', () => {
      const mockEdge: Edge<CableEdgeData> = {
        id: 'edge-1',
        source: 'node-1',
        target: 'node-2',
        data: { length: 5 },
      };

      render(<Inspector selectedEdge={mockEdge} onChangeLength={mockOnChangeLength} />);

      const lengthInput = screen.getByLabelText(/Länge \(m\)/i);
      fireEvent.change(lengthInput, { target: { value: '7.5' } });

      expect(mockOnChangeLength).toHaveBeenCalledTimes(1);
      expect(mockOnChangeLength).toHaveBeenCalledWith('edge-1', 7.5);
    });

    it('uses default values when edge data is missing', () => {
      const mockEdge: Edge<CableEdgeData> = {
        id: 'edge-1',
        source: 'node-1',
        target: 'node-2',
        // Missing data
      };

      render(<Inspector selectedEdge={mockEdge} onChangeLength={mockOnChangeLength} />);

      const lengthInput = screen.getByLabelText(/Länge \(m\)/i);
      expect(lengthInput).toHaveValue('3'); // Default length is 3 (Textfeld seit B-01)
    });

    it('does not call onChangeLength when input is NaN', () => {
      const mockEdge: Edge<CableEdgeData> = {
        id: 'edge-1',
        source: 'node-1',
        target: 'node-2',
        data: { length: 5, crossSection: 4 },
      };

      render(<Inspector selectedEdge={mockEdge} onChangeLength={mockOnChangeLength} />);

      const lengthInput = screen.getByLabelText(/Länge \(m\)/i);
      fireEvent.change(lengthInput, { target: { value: '' } });

      expect(mockOnChangeLength).not.toHaveBeenCalled();
    });
  });

  describe('Löschen: Statusfarbe niemals als Füllung (§10, Befund B6)', () => {
    // Die zwei Löschaktionen sind die einzigen echten Zerstörungsaktionen im
    // Planer und bisher die einzigen gefüllten `variant="destructive"`-Knöpfe.
    // Freigegebene Richtung (2026-11-04): Umriss in Fehlerfarbe — kein
    // gefüllter Knopf, aber weiterhin eindeutig benannt.
    const knoten = {
      id: 'bat-1',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: { label: 'Aufbaubatterie' },
    } as never;

    const leitung = {
      id: 'e-1',
      source: 'bat-1',
      target: 'load-1',
      type: 'cable',
      data: { length: 4.2 },
    } as never;

    const loeschKnopfErwarten = (button: HTMLElement) => {
      // Verboten ist die Fläche in Fehlerfarbe — ein Taston (`hover:`) ist keine
      // Füllung. `(?:^|\s)` lässt `hover:bg-destructive/10` zu.
      expect(button.className, 'Füllung wäre ein Status als Primärknopf').not.toMatch(
        /(?:^|\s)bg-destructive/
      );
      expect(button.className).not.toMatch(/text-destructive-foreground/);
      expect(button.className).toMatch(/border-destructive/);
      expect(button.className).toMatch(/(?:^|\s)text-destructive/);
    };

    it('renders the node delete action as an outlined error button, not a filled one', () => {
      render(<Inspector selectedNode={knoten} onDelete={vi.fn()} />);
      loeschKnopfErwarten(screen.getByRole('button', { name: /^Löschen$/ }));
    });

    it('renders the edge delete action as an outlined error button, not a filled one', () => {
      render(<Inspector selectedEdge={leitung} onChangeLength={mockOnChangeLength} onDelete={vi.fn()} />);
      loeschKnopfErwarten(screen.getByRole('button', { name: /^Löschen$/ }));
    });

    it('keeps the destructive path named and confirmed', async () => {
      const onDelete = vi.fn();
      render(<Inspector selectedNode={knoten} onDelete={onDelete} />);
      fireEvent.click(screen.getByRole('button', { name: /^Löschen$/ }));
      // Die Rückfrage ist der benannte Weg; ohne sie wäre der Knopf gefährlich.
      // `requestConfirm` ist ein imperativer Modul-Dialog — in jsdom erscheint
      // kein role="dialog", geprüft wird deshalb der Aufruf selbst.
      await waitFor(() => expect(rückfrage).toHaveBeenCalledTimes(1));
      expect(rückfrage.mock.calls[0]?.[0]).toMatch(/wirklich löschen\?/);
      expect(onDelete).not.toHaveBeenCalled();
    });

    it('renders the multi-selection delete action as an outlined error button', () => {
      render(
        <Inspector
          selectedNode={knoten}
          selectedEdge={leitung}
          selectedNodesCount={2}
          selectedEdgesCount={1}
          onDelete={vi.fn()}
        />
      );
      loeschKnopfErwarten(screen.getByRole('button', { name: /3 Elemente löschen/ }));
    });
  });

  describe('Multi-Selection Summary', () => {
    const knoten = {
      id: 'bat-1',
      type: 'battery' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Aufbaubatterie' },
    };

    const leitung: Edge<CableEdgeData> = {
      id: 'e-1',
      source: 'bat-1',
      target: 'load-1',
      type: 'cable',
      data: { length: 4.2 },
    };

    it('renders multi-selection summary instead of single-node editor when multiple nodes are selected', () => {
      render(
        <Inspector selectedNode={knoten} selectedNodesCount={3} selectedEdgesCount={0} onDelete={vi.fn()} />
      );

      expect(screen.getByTestId('inspector-multi-selection')).toBeInTheDocument();
      expect(screen.getByText('3 Elemente ausgewählt')).toBeInTheDocument();
      expect(screen.getByTestId('multi-selection-nodes-count')).toHaveTextContent('3');
      expect(screen.getByTestId('multi-selection-edges-count')).toHaveTextContent('0');
      expect(screen.queryByLabelText('Bezeichnung')).not.toBeInTheDocument();
    });

    it('treats mixed selection of one node and one edge as multi-selection so the edge is never hidden', () => {
      render(<Inspector selectedNode={knoten} selectedEdge={leitung} onDelete={vi.fn()} />);

      expect(screen.getByTestId('inspector-multi-selection')).toBeInTheDocument();
      expect(screen.getByText('2 Elemente ausgewählt')).toBeInTheDocument();
      expect(screen.getByTestId('multi-selection-nodes-count')).toHaveTextContent('1');
      expect(screen.getByTestId('multi-selection-edges-count')).toHaveTextContent('1');
      expect(screen.getByText('Bauteil')).toBeInTheDocument();
      expect(screen.getByText('Leitung')).toBeInTheDocument();
    });

    it('uses water pipe wording in water viewMode', () => {
      render(<Inspector selectedNodesCount={1} selectedEdgesCount={2} viewMode="water" onDelete={vi.fn()} />);

      expect(screen.getByText('3 Elemente ausgewählt')).toBeInTheDocument();
      expect(screen.getByText('Rohre')).toBeInTheDocument();
    });

    it('prompts with total selected count and calls onDelete only when confirmed', async () => {
      const onDelete = vi.fn();
      rückfrage.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

      render(
        <Inspector
          selectedNode={knoten}
          selectedEdge={leitung}
          selectedNodesCount={2}
          selectedEdgesCount={3}
          onDelete={onDelete}
        />
      );

      const deleteButton = screen.getByRole('button', { name: /5 Elemente löschen/ });
      fireEvent.click(deleteButton);

      await waitFor(() => expect(rückfrage).toHaveBeenCalledTimes(1));
      expect(rückfrage.mock.calls[0]?.[0]).toBe(
        '5 ausgewählte Elemente wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.'
      );
      expect(typeof rückfrage.mock.calls[0]?.[1]?.returnFocusOnConfirm).toBe('function');
      expect(onDelete).not.toHaveBeenCalled();

      fireEvent.click(deleteButton);
      await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1));
    });

    it('hides the delete button in readOnly mode', () => {
      render(
        <Inspector
          selectedNode={knoten}
          selectedNodesCount={2}
          selectedEdgesCount={1}
          onDelete={vi.fn()}
          readOnly
        />
      );

      expect(screen.getByTestId('inspector-multi-selection')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /löschen/i })).not.toBeInTheDocument();
    });
  });

  describe('AC-Quellenzuordnung über Inspector-Container', () => {
    const shoreNode = {
      id: 'shore-1',
      type: 'shorePower',
      position: { x: 0, y: 0 },
      data: { label: 'CEE Landstrom' },
    };
    const inverterNode = {
      id: 'inv-1',
      type: 'inverter',
      position: { x: 0, y: 0 },
      data: { label: 'MultiPlus 1600', continuousPower: 1300 },
    };
    const consumer230vNode = {
      id: 'c230-1',
      type: 'consumer230v',
      position: { x: 0, y: 0 },
      data: { label: 'Kaffeemaschine', watts: 1200 },
    };
    const acChargerNode = {
      id: 'achg-1',
      type: 'acBatteryCharger',
      position: { x: 0, y: 0 },
      data: { label: 'IP22 Ladegerät', amps: 30 },
    };
    const allNodes = [shoreNode, inverterNode, consumer230vNode, acChargerNode];

    it('reicht nodes an Consumer230VInspector weiter und erlaubt acSourceId-Auswahl', () => {
      const onUpdateNodeData = vi.fn();
      render(
        <Inspector selectedNode={consumer230vNode} nodes={allNodes} onUpdateNodeData={onUpdateNodeData} />
      );

      const select = screen.getByLabelText(/Speisende 230-V-Quelle/i);
      expect(screen.getByRole('option', { name: /CEE Landstrom \(Landstrom\)/i })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: /MultiPlus 1600 \(Wechselrichter\)/i })).toBeInTheDocument();

      fireEvent.change(select, { target: { value: 'inv-1' } });
      expect(onUpdateNodeData).toHaveBeenCalledWith('c230-1', { acSourceId: 'inv-1' });
    });

    it('reicht nodes an ChargerInspector (acBatteryCharger) weiter und bewahrt den Union-Typ', () => {
      const onUpdateNodeData = vi.fn();
      render(<Inspector selectedNode={acChargerNode} nodes={allNodes} onUpdateNodeData={onUpdateNodeData} />);

      const select = screen.getByLabelText(/Speisende 230-V-Quelle/i);
      fireEvent.change(select, { target: { value: 'shore-1' } });
      expect(onUpdateNodeData).toHaveBeenCalledWith('achg-1', { acSourceId: 'shore-1' });
    });

    it('reicht nodes an InverterInspector weiter und schließt den eigenen Knoten als Quelle aus', () => {
      const onUpdateNodeData = vi.fn();
      render(<Inspector selectedNode={inverterNode} nodes={allNodes} onUpdateNodeData={onUpdateNodeData} />);

      const select = screen.getByLabelText(/Speisende 230-V-Quelle/i);
      expect(screen.getByRole('option', { name: /CEE Landstrom \(Landstrom\)/i })).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: /MultiPlus 1600/i })).not.toBeInTheDocument();

      fireEvent.change(select, { target: { value: 'shore-1' } });
      expect(onUpdateNodeData).toHaveBeenCalledWith('inv-1', { acSourceId: 'shore-1' });
    });
  });

  describe('Header visibility (hideHeader)', () => {
    it('renders the Details header by default and omits it when hideHeader is true', () => {
      const { rerender } = render(<Inspector selectedEdge={null} readOnly />);
      expect(screen.getByRole('heading', { name: 'Details' })).toBeInTheDocument();
      expect(screen.getByTestId('inspector-readonly-badge')).toBeInTheDocument();

      rerender(<Inspector selectedEdge={null} readOnly hideHeader />);
      expect(screen.queryByRole('heading', { name: 'Details' })).not.toBeInTheDocument();
      expect(screen.queryByTestId('inspector-readonly-badge')).not.toBeInTheDocument();
    });
  });

  describe('ShuntInspector, dual-pole Busbar & Eigene Modelle speichern', () => {
    it('renders ShuntInspector with editable Nennstrom (A)', () => {
      const onUpdateNodeData = vi.fn();
      const shuntNode: PlannerFlowNode = {
        id: 'shunt-1',
        type: 'shunt',
        position: { x: 0, y: 0 },
        data: { label: 'SmartShunt 500A', rating: 500 },
      };

      render(<Inspector selectedNode={shuntNode} onUpdateNodeData={onUpdateNodeData} />);
      const input = screen.getByLabelText(/Nennstrom \(A\)/i) as HTMLInputElement;
      expect(input.value).toBe('500');

      fireEvent.change(input, { target: { value: '1000' } });
      expect(onUpdateNodeData).toHaveBeenCalledWith('shunt-1', { rating: 1000 });
    });

    it('supports dual-pole role and integrated fuse fields for busbars', () => {
      const onUpdateNodeData = vi.fn();
      const busbarNode: PlannerFlowNode = {
        id: 'bus-1',
        type: 'busbar',
        position: { x: 0, y: 0 },
        data: { label: 'Lynx Distributor', role: 'dual', rating: 1000, fused: true, fuseSlots: 4 },
      };

      render(<Inspector selectedNode={busbarNode} onUpdateNodeData={onUpdateNodeData} />);
      const roleSelect = screen.getByLabelText(/Polarität \/ Rolle/i) as HTMLSelectElement;
      expect(roleSelect.value).toBe('dual');
      expect(screen.getByRole('option', { name: 'Zweipolig (+/-)' })).toBeInTheDocument();

      const fusedCheckbox = screen.getByLabelText(/Integrierte Sicherungen/i) as HTMLInputElement;
      expect(fusedCheckbox.checked).toBe(true);
      expect((screen.getByLabelText(/Sicherungsplätze/i) as HTMLInputElement).value).toBe('4');

      fireEvent.change(screen.getByLabelText(/Abgangssicherung \(A\)/i), { target: { value: '100' } });
      expect(onUpdateNodeData).toHaveBeenCalledWith('bus-1', { branchFuseRating: 100 });
    });

    it('propagates 48V systemVoltage from battery nodes to FusedBusbarInspector and fused busbar inspector', () => {
      const battery48: PlannerFlowNode = {
        id: 'bat-48',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'LiFePO4 48V', nominalVoltage: 51.2, capacity: 100, chemistry: 'LiFePO4' },
      };
      const fusedBusbarNode: PlannerFlowNode = {
        id: 'fb-48',
        type: 'fusedBusbar',
        position: { x: 200, y: 0 },
        data: { label: 'Sicherungsverteiler', rating: 1000, slot1Rating: 60, slot1FuseType: 'mega' },
      };
      const busbarNode: PlannerFlowNode = {
        id: 'bus-48',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Busbar', role: 'dual', rating: 1000, fused: true, fuseType: 'mega' },
      };

      const { rerender } = render(
        <Inspector selectedNode={fusedBusbarNode} nodes={[battery48, fusedBusbarNode]} />
      );
      expect(screen.getByRole('alert')).toHaveTextContent(/51,2 V/i);

      rerender(<Inspector selectedNode={busbarNode} nodes={[battery48, busbarNode]} />);
      expect(screen.getByRole('alert')).toHaveTextContent(/51,2 V/i);
    });

    it('saves the selected node as a custom preset in localStorage', () => {
      window.localStorage.removeItem('elektroplaner-custom-presets-v1');
      const onUpdateNodeData = vi.fn();
      const shuntNode: PlannerFlowNode = {
        id: 'shunt-save',
        type: 'shunt',
        position: { x: 0, y: 0 },
        data: { label: 'Mein Shunt 500A', rating: 500 },
      };

      render(<Inspector selectedNode={shuntNode} onUpdateNodeData={onUpdateNodeData} />);
      fireEvent.click(screen.getByTestId('inspector-save-custom-preset'));
      fireEvent.click(screen.getByTestId('inspector-save-custom-preset-submit'));

      expect(screen.getByTestId('inspector-save-custom-preset-status')).toHaveTextContent(
        '„Mein Shunt 500A“ unter Eigene Modelle gespeichert.'
      );
      const raw = window.localStorage.getItem('elektroplaner-custom-presets-v1');
      expect(raw).toContain('Mein Shunt 500A');
      window.localStorage.removeItem('elektroplaner-custom-presets-v1');
    });
  });

  describe('Hardware-Preset-Drift (Abweichung, Zurücksetzen, Modellbezug lösen)', () => {
    const stockMpptNode = {
      id: 'mppt-1',
      type: 'mpptController',
      position: { x: 0, y: 0 },
      data: {
        label: 'Mein Solarregler',
        presetId: 'victron-smartsolar-mppt-100-30',
        manufacturer: 'Victron Energy',
        model: 'SmartSolar MPPT 100/30',
        amps: 30,
        maxPvVoltage: 100,
        maxPvIsc: 35,
        startupVoltageOffset: 5,
        efficiency: 98,
      },
    };

    const modifiedMpptNode = {
      ...stockMpptNode,
      data: {
        ...stockMpptNode.data,
        amps: 45,
      },
    };

    it('zeigt bei unverändertem Preset normale Metadaten ohne Drift-Hinweis (auch bei geändertem Label)', () => {
      render(<Inspector selectedNode={stockMpptNode} onUpdateNodeData={vi.fn()} />);

      expect(screen.getByTestId('inspector-preset-meta')).toHaveTextContent(
        'Victron Energy · SmartSolar MPPT 100/30'
      );
      expect(screen.queryByTestId('inspector-preset-modified')).not.toBeInTheDocument();
    });

    it('zeigt bei geänderten elektrischen Werten den Drift-Hinweis mit Zurücksetzen- und Lösen-Aktionen', () => {
      const onUpdateNodeData = vi.fn();
      render(<Inspector selectedNode={modifiedMpptNode} onUpdateNodeData={onUpdateNodeData} />);

      const banner = screen.getByTestId('inspector-preset-modified');
      expect(banner).toHaveTextContent('Abweichend vom Modell');
      expect(banner).toHaveTextContent('Victron Energy · SmartSolar MPPT 100/30');
      expect(screen.queryByTestId('inspector-preset-meta')).not.toBeInTheDocument();

      fireEvent.click(screen.getByTestId('inspector-preset-reset'));
      expect(onUpdateNodeData).toHaveBeenCalledWith(
        'mppt-1',
        expect.objectContaining({
          presetId: 'victron-smartsolar-mppt-100-30',
          manufacturer: 'Victron Energy',
          model: 'SmartSolar MPPT 100/30',
          amps: 30,
          maxPvVoltage: 100,
          maxPvIsc: 35,
          efficiency: 98,
        })
      );

      fireEvent.click(screen.getByTestId('inspector-preset-detach'));
      expect(onUpdateNodeData).toHaveBeenCalledWith('mppt-1', {
        presetId: undefined,
        manufacturer: undefined,
        model: undefined,
      });
    });

    it('zeigt den Drift-Hinweis im Schreibschutz-Modus ohne Bearbeitungs-Buttons', () => {
      render(<Inspector selectedNode={modifiedMpptNode} onUpdateNodeData={vi.fn()} readOnly />);

      expect(screen.getByTestId('inspector-preset-modified')).toBeInTheDocument();
      expect(screen.queryByTestId('inspector-preset-reset')).not.toBeInTheDocument();
      expect(screen.queryByTestId('inspector-preset-detach')).not.toBeInTheDocument();
    });

    it('zeigt Angepasst-Badge und Reset bei hinzugefügter Fähigkeit und geleertem Werksfeld und stellt Modellwerte wieder her', () => {
      const phoenixWithTransferSwitch: PlannerFlowNode = {
        id: 'inv-phoenix',
        type: 'inverter',
        position: { x: 0, y: 0 },
        data: {
          label: 'Victron Phoenix 12/500 VE.Direct',
          presetId: 'victron-phoenix-12-500',
          manufacturer: 'Victron Energy',
          model: 'Phoenix Inverter 12/500 VE.Direct',
          nominalVoltage: 12,
          continuousPower: 400,
          watts: 400,
          surgePower: 900,
          idleWatts: 6,
          efficiency: 85,
          hasTransferSwitch: true,
        },
      };

      const onUpdateInverter = vi.fn();
      const { rerender } = render(
        <Inspector selectedNode={phoenixWithTransferSwitch} onUpdateNodeData={onUpdateInverter} />
      );
      expect(screen.getByTestId('hardware-preset-adapted-badge')).toHaveTextContent('Angepasst');
      expect(screen.getByTestId('inspector-preset-reset')).toHaveTextContent('Auf Modellwerte zurücksetzen');

      fireEvent.click(screen.getByTestId('inspector-preset-reset'));
      expect(onUpdateInverter).toHaveBeenCalledWith(
        'inv-phoenix',
        expect.objectContaining({
          presetId: 'victron-phoenix-12-500',
          hasTransferSwitch: undefined,
          continuousPower: 400,
        })
      );

      const batteryWithClearedBms: PlannerFlowNode = {
        id: 'bat-cleared',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Victron LiFePO4 12,8V 100Ah Smart',
          presetId: 'victron-lifepo4-12-100-smart',
          manufacturer: 'Victron Energy',
          model: 'LiFePO4 Battery 12,8V/100Ah Smart',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          hasInternalBms: false,
          hasExternalBms: true,
          bmsContinuousDischarge: undefined,
          bmsPeakDischarge: 300,
          bmsContinuousCharge: 100,
          peukertExponent: 1.05,
        },
      };

      const onUpdateBattery = vi.fn();
      rerender(<Inspector selectedNode={batteryWithClearedBms} onUpdateNodeData={onUpdateBattery} />);
      expect(screen.getByTestId('hardware-preset-adapted-badge')).toHaveTextContent('Angepasst');

      fireEvent.click(screen.getByTestId('inspector-preset-reset'));
      expect(onUpdateBattery).toHaveBeenCalledWith(
        'bat-cleared',
        expect.objectContaining({
          presetId: 'victron-lifepo4-12-100-smart',
          bmsContinuousDischarge: 200,
        })
      );
    });
  });

  describe('Inline Hardware-Modell-Picker (HardwarePresetPicker)', () => {
    it.each([
      ['battery', { label: 'Aufbaubatterie', capacity: 100, chemistry: 'AGM' }],
      ['mpptController', { label: 'Solarregler', amps: 20 }],
      ['dcdcCharger', { label: 'Ladebooster', amps: 30 }],
      ['acBatteryCharger', { label: 'Landstrom-Ladegerät', amps: 15 }],
      ['solar', { label: 'Solarmodul', watts: 200 }],
      ['inverter', { label: 'Wechselrichter', continuousPower: 1000 }],
      ['pump', { label: 'Druckwasserpumpe', watts: 60 }],
    ] as const)('rendert den Hardware-Modell-Picker für Typ "%s"', (type, data) => {
      const node: PlannerFlowNode = {
        id: `node-${type}`,
        type,
        position: { x: 0, y: 0 },
        data,
      };
      render(<Inspector selectedNode={node} onUpdateNodeData={vi.fn()} />);

      expect(screen.getByTestId('hardware-preset-picker')).toBeInTheDocument();
      expect(screen.getByTestId('hardware-preset-picker-toggle')).toBeInTheDocument();
    });

    it.each(['consumer', 'consumer230v', 'ground'] as const)(
      'blendet den Hardware-Modell-Picker für nicht unterstützten Typ "%s" aus',
      (type) => {
        const node: PlannerFlowNode = {
          id: `node-${type}`,
          type,
          position: { x: 0, y: 0 },
          data: { label: 'Test-Knoten' },
        };
        render(<Inspector selectedNode={node} onUpdateNodeData={vi.fn()} />);

        expect(screen.queryByTestId('hardware-preset-picker')).not.toBeInTheDocument();
      }
    );

    it('filtert nach Hersteller, Modell und specsSummary und wählt ein Modell per Klick oder Tastatur aus', () => {
      const onUpdateNodeData = vi.fn();
      const batteryNode: PlannerFlowNode = {
        id: 'bat-picker',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Meine Aufbaubatterie',
          designator: 'G1',
          capacity: 100,
          chemistry: 'AGM',
          role: 'house',
        },
      };

      render(<Inspector selectedNode={batteryNode} onUpdateNodeData={onUpdateNodeData} />);

      fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));
      const searchInput = screen.getByTestId('hardware-preset-search');
      expect(searchInput).toBeInTheDocument();

      // Filtern nach specsSummary ("400 A BMS" trifft Victron 200Ah Smart)
      fireEvent.change(searchInput, { target: { value: '400 A BMS' } });
      expect(screen.getByTestId('hardware-preset-option-victron-lifepo4-12-200-smart')).toBeInTheDocument();
      expect(screen.queryByTestId('hardware-preset-option-victron-agm-12-110')).not.toBeInTheDocument();

      // Tastatur-Auswahl mit Enter
      fireEvent.keyDown(searchInput, { key: 'Enter' });

      expect(onUpdateNodeData).toHaveBeenCalledWith(
        'bat-picker',
        expect.objectContaining({
          presetId: 'victron-lifepo4-12-200-smart',
          manufacturer: 'Victron Energy',
          model: 'LiFePO4 Battery 12,8V/200Ah Smart',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bmsContinuousDischarge: 400,
          bmsPeakDischarge: 600,
          bmsContinuousCharge: 200,
        })
      );
      // Benutzerdefiniertes Label und Nutzer-Rolle bleiben unberührt
      const patch = onUpdateNodeData.mock.calls[0]?.[1] as Record<string, unknown>;
      expect('label' in patch).toBe(false);
      expect('role' in patch).toBe(false);
      expect('designator' in patch).toBe(false);
      // Dropdown schließt nach Auswahl
      expect(screen.queryByTestId('hardware-preset-listbox')).not.toBeInTheDocument();
    });

    it('unterstützt ArrowDown / Escape Navigation und zeigt specsSummary + "Vom Modell lösen" bei aktivem Modell', () => {
      const onUpdateNodeData = vi.fn();
      const lifepo4Node: PlannerFlowNode = {
        id: 'bat-active',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Victron LiFePO4 12,8V 200Ah Smart',
          presetId: 'victron-lifepo4-12-200-smart',
          manufacturer: 'Victron Energy',
          model: 'LiFePO4 Battery 12,8V/200Ah Smart',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          hasInternalBms: false,
          hasExternalBms: true,
          bmsContinuousDischarge: 400,
          bmsPeakDischarge: 600,
          bmsContinuousCharge: 200,
          peukertExponent: 1.05,
        },
      };

      render(<Inspector selectedNode={lifepo4Node} onUpdateNodeData={onUpdateNodeData} />);

      expect(screen.getByTestId('inspector-preset-meta')).toHaveTextContent(
        'Victron Energy · LiFePO4 Battery 12,8V/200Ah Smart'
      );
      expect(screen.getByTestId('hardware-preset-specs-summary')).toHaveTextContent(
        '200 Ah · LiFePO4 · 12,8 V · 400 A BMS'
      );

      // Öffnen, ArrowDown drücken, Escape schließt wieder
      fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));
      const searchInput = screen.getByTestId('hardware-preset-search');
      fireEvent.keyDown(searchInput, { key: 'ArrowDown' });
      fireEvent.keyDown(searchInput, { key: 'Escape' });
      expect(screen.queryByTestId('hardware-preset-listbox')).not.toBeInTheDocument();

      // Vom Modell lösen entfernt nur Metadaten
      fireEvent.click(screen.getByTestId('inspector-preset-detach'));
      expect(onUpdateNodeData).toHaveBeenCalledWith('bat-active', {
        presetId: undefined,
        manufacturer: undefined,
        model: undefined,
      });
    });

    it('zeigt das "Angepasst"-Badge bei manuellem Drift und erlaubt Zuweisung einer Wasserpumpe', () => {
      const onUpdateNodeData = vi.fn();
      const driftedBattery: PlannerFlowNode = {
        id: 'bat-drift',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Victron LiFePO4 12,8V 200Ah Smart',
          presetId: 'victron-lifepo4-12-200-smart',
          manufacturer: 'Victron Energy',
          model: 'LiFePO4 Battery 12,8V/200Ah Smart',
          capacity: 250,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        },
      };

      const { rerender } = render(
        <Inspector selectedNode={driftedBattery} onUpdateNodeData={onUpdateNodeData} />
      );
      expect(screen.getByTestId('hardware-preset-adapted-badge')).toHaveTextContent('Angepasst');

      // Wechsel auf Pumpe im Wasser-Modus
      const pumpNode: PlannerFlowNode = {
        id: 'pump-1',
        type: 'pump',
        position: { x: 0, y: 0 },
        data: { label: 'Druckpumpe' },
      };
      rerender(<Inspector selectedNode={pumpNode} onUpdateNodeData={onUpdateNodeData} viewMode="water" />);

      fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));
      fireEvent.change(screen.getByTestId('hardware-preset-search'), { target: { value: 'Seaflo' } });
      const firstSeaflo = screen.getAllByRole('option')[0]!;
      fireEvent.click(firstSeaflo);

      expect(onUpdateNodeData).toHaveBeenCalledWith(
        'pump-1',
        expect.objectContaining({
          manufacturer: 'Seaflo',
          kind: 'fresh',
        })
      );
      const pumpPatch = onUpdateNodeData.mock.calls.at(-1)?.[1] as Record<string, unknown>;
      expect(typeof pumpPatch.watts).toBe('number');
    });

    it('sperrt Picker-Toggle und Lösen-Button im Schreibschutz-Modus', () => {
      const batteryNode: PlannerFlowNode = {
        id: 'bat-ro',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Victron AGM Deep Cycle 12V 110Ah',
          presetId: 'victron-agm-12-110',
          manufacturer: 'Victron Energy',
          model: 'AGM Deep Cycle 12V/110Ah',
          capacity: 110,
          chemistry: 'AGM',
          nominalVoltage: 12,
          hasInternalBms: false,
          hasExternalBms: false,
          peukertExponent: 1.25,
        },
      };

      render(<Inspector selectedNode={batteryNode} onUpdateNodeData={vi.fn()} readOnly />);

      expect(screen.queryByTestId('hardware-preset-picker-toggle')).not.toBeInTheDocument();
      expect(screen.queryByTestId('inspector-preset-detach')).not.toBeInTheDocument();
      expect(screen.getByTestId('inspector-preset-meta')).toHaveTextContent(
        'Victron Energy · AGM Deep Cycle 12V/110Ah'
      );
    });

    it('gruppiert Eigene Modelle über Standardmodelle, zeigt Eigenes-Modell-Badge und unterstützt Drift-Reset/Lösen', () => {
      window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
      resetCustomPresetsCacheForTests();

      const savedCustom = addCustomPresetToLibrary({
        type: 'mpptController',
        label: 'Mein 24V MPPT 40A',
        manufacturer: 'Eigenes Modell',
        model: 'MPPT 150/40',
        supportedVoltages: [12, 24, 48],
        data: { amps: 40, maxPvVoltage: 150, efficiency: 98 },
      });

      const onUpdateNodeData = vi.fn();
      const driftedCustomNode: PlannerFlowNode = {
        id: 'mppt-custom',
        type: 'mpptController',
        position: { x: 0, y: 0 },
        data: {
          label: 'MPPT Dach',
          presetId: savedCustom.id,
          manufacturer: savedCustom.manufacturer,
          model: savedCustom.model,
          amps: 50,
          maxPvVoltage: 150,
          efficiency: 98,
        },
      };

      render(<Inspector selectedNode={driftedCustomNode} onUpdateNodeData={onUpdateNodeData} />);

      expect(screen.getByTestId('hardware-preset-custom-badge')).toHaveTextContent('Eigenes Modell');
      expect(screen.getByTestId('hardware-preset-adapted-badge')).toHaveTextContent('Angepasst');
      expect(screen.getByTestId('inspector-preset-modified')).toBeInTheDocument();

      // Auf Modellwerte zurücksetzen stellt die Custom-Werte wieder her
      fireEvent.click(screen.getByTestId('inspector-preset-reset'));
      expect(onUpdateNodeData).toHaveBeenCalledWith(
        'mppt-custom',
        expect.objectContaining({
          presetId: savedCustom.id,
          amps: 40,
          maxPvVoltage: 150,
        })
      );

      // Dropdown zeigt Eigene Modelle über Katalog-Modelle inkl. Badge auf eigener Zeile
      fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));
      const customGroup = screen.getByTestId('hardware-preset-group-custom');
      const standardGroup = screen.getByTestId('hardware-preset-group-standard');
      expect(customGroup).toHaveTextContent('Eigene Modelle');
      expect(standardGroup).toHaveTextContent('Katalog-Modelle');
      expect(
        customGroup.compareDocumentPosition(standardGroup) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(screen.getByTestId(`hardware-preset-option-custom-badge-${savedCustom.id}`)).toHaveTextContent(
        'Eigenes Modell'
      );

      // Custom-Modell aus Dropdown auswählbar
      fireEvent.click(screen.getByTestId(`hardware-preset-option-${savedCustom.id}`));
      expect(onUpdateNodeData).toHaveBeenLastCalledWith(
        'mppt-custom',
        expect.objectContaining({
          presetId: savedCustom.id,
          amps: 40,
        })
      );

      window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
      resetCustomPresetsCacheForTests();
    });

    it('schließt den Picker bei Escape von Suchfeld, Leeren-Button, Optionszeile und Fußbutton mit Fokus-Rückkehr und defaultPrevented', () => {
      const batteryNode: PlannerFlowNode = {
        id: 'bat-esc',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie', capacity: 100, chemistry: 'AGM' },
      };
      const parentKeyDown = vi.fn();
      const docEvents: KeyboardEvent[] = [];
      const onDocKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') docEvents.push(event);
      };
      document.addEventListener('keydown', onDocKeyDown);

      try {
        render(
          <div onKeyDown={parentKeyDown}>
            <Inspector selectedNode={batteryNode} onUpdateNodeData={vi.fn()} />
          </div>
        );

        const toggle = screen.getByTestId('hardware-preset-picker-toggle');

        const dispatchEscape = (target: HTMLElement) => {
          const event = new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          });
          fireEvent(target, event);
          return event;
        };

        // 1. Escape auf Suchfeld
        fireEvent.click(toggle);
        const searchInput = screen.getByTestId('hardware-preset-search');
        searchInput.focus();
        const searchEsc = dispatchEscape(searchInput);
        expect(screen.queryByTestId('hardware-preset-listbox')).not.toBeInTheDocument();
        expect(document.activeElement).toBe(toggle);
        expect(searchEsc.defaultPrevented).toBe(true);

        // 2. Escape auf Suche-leeren-Button
        fireEvent.click(toggle);
        fireEvent.change(screen.getByTestId('hardware-preset-search'), { target: { value: 'Victron' } });
        const clearBtn = screen.getByRole('button', { name: 'Suche leeren' });
        clearBtn.focus();
        const clearEsc = dispatchEscape(clearBtn);
        expect(screen.queryByTestId('hardware-preset-listbox')).not.toBeInTheDocument();
        expect(document.activeElement).toBe(toggle);
        expect(clearEsc.defaultPrevented).toBe(true);

        // 3. Escape auf einer Optionszeile in der Listbox
        fireEvent.click(toggle);
        const firstOption = within(screen.getByTestId('hardware-preset-listbox')).getAllByRole('option')[0]!;
        firstOption.focus();
        const optionEsc = dispatchEscape(firstOption);
        expect(screen.queryByTestId('hardware-preset-listbox')).not.toBeInTheDocument();
        expect(document.activeElement).toBe(toggle);
        expect(optionEsc.defaultPrevented).toBe(true);

        // 4. Escape auf dem Fußbutton
        fireEvent.click(toggle);
        const footerBtn = screen.getByTestId('hardware-preset-keep-current');
        footerBtn.focus();
        const footerEsc = dispatchEscape(footerBtn);
        expect(screen.queryByTestId('hardware-preset-listbox')).not.toBeInTheDocument();
        expect(document.activeElement).toBe(toggle);
        expect(footerEsc.defaultPrevented).toBe(true);

        // stopPropagation verhindert Weitergabe an übergeordnete React-Handler und document
        expect(parentKeyDown).not.toHaveBeenCalled();
        expect(docEvents.every((event) => event.defaultPrevented)).toBe(true);
      } finally {
        document.removeEventListener('keydown', onDocKeyDown);
      }
    });

    it('zeigt im Fußbutton "Aktuelles Modell beibehalten" bei aktivem Preset und "Manuelle Werte beibehalten" ohne Preset', () => {
      const manualNode: PlannerFlowNode = {
        id: 'bat-manual',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Manuelle Batterie', capacity: 90, chemistry: 'AGM' },
      };
      const presetNode: PlannerFlowNode = {
        id: 'bat-preset',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Victron LiFePO4 12,8V 100Ah Smart',
          presetId: 'victron-lifepo4-12-100-smart',
          manufacturer: 'Victron Energy',
          model: 'LiFePO4 Battery 12,8V/100Ah Smart',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        },
      };

      const { rerender } = render(<Inspector selectedNode={manualNode} onUpdateNodeData={vi.fn()} />);
      fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));
      expect(screen.getByTestId('hardware-preset-keep-current')).toHaveTextContent(
        'Manuelle Werte beibehalten'
      );

      rerender(<Inspector selectedNode={presetNode} onUpdateNodeData={vi.fn()} />);
      fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));
      expect(screen.getByTestId('hardware-preset-keep-current')).toHaveTextContent(
        'Aktuelles Modell beibehalten'
      );
    });

    it('navigiert per ArrowDown/ArrowUp/Home/End/Enter durchgängig über Eigene Modelle und Katalog-Modelle', () => {
      window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
      resetCustomPresetsCacheForTests();

      const savedCustom = addCustomPresetToLibrary({
        type: 'battery',
        label: 'Meine 150Ah LiFePO4',
        manufacturer: 'Eigenes Modell',
        model: '150Ah DIY',
        supportedVoltages: [12],
        data: { capacity: 150, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      });

      const onUpdateNodeData = vi.fn();
      const batteryNode: PlannerFlowNode = {
        id: 'bat-nav',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Batterie', capacity: 90, chemistry: 'AGM' },
      };

      try {
        render(<Inspector selectedNode={batteryNode} onUpdateNodeData={onUpdateNodeData} />);
        fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));

        const searchInput = screen.getByTestId('hardware-preset-search');
        const options = within(screen.getByTestId('hardware-preset-listbox')).getAllByRole('option');
        expect(options.length).toBeGreaterThan(2);
        // Erste Option ist das eigene Modell
        expect(options[0]).toHaveAttribute('data-testid', `hardware-preset-option-${savedCustom.id}`);
        expect(searchInput).toHaveAttribute('aria-activedescendant', options[0]!.id);

        // ArrowDown springt nahtlos zum ersten Katalog-Modell
        fireEvent.keyDown(searchInput, { key: 'ArrowDown' });
        expect(searchInput).toHaveAttribute('aria-activedescendant', options[1]!.id);

        // End springt zur letzten Option, Home zurück zum eigenen Modell
        fireEvent.keyDown(searchInput, { key: 'End' });
        expect(searchInput).toHaveAttribute('aria-activedescendant', options.at(-1)!.id);
        fireEvent.keyDown(searchInput, { key: 'Home' });
        expect(searchInput).toHaveAttribute('aria-activedescendant', options[0]!.id);

        // Enter wählt das eigene Modell aus
        fireEvent.keyDown(searchInput, { key: 'Enter' });
        expect(onUpdateNodeData).toHaveBeenCalledWith(
          'bat-nav',
          expect.objectContaining({
            presetId: savedCustom.id,
            capacity: 150,
            chemistry: 'LiFePO4',
          })
        );
      } finally {
        window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
        resetCustomPresetsCacheForTests();
      }
    });

    it('blendet in einem 12-V-Plan die 3 Nicht-12-V-Batterien standardmäßig aus und zeigt sie erst nach Einblenden', () => {
      const battery12v: PlannerFlowNode = {
        id: 'bat-starter',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Starterbatterie',
          capacity: 90,
          chemistry: 'AGM',
          nominalVoltage: 12,
        },
      };

      render(<Inspector selectedNode={battery12v} nodes={[battery12v]} onUpdateNodeData={vi.fn()} />);

      fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));

      // 12-V-Batterie sichtbar, 24-V- und 48-V-Modelle standardmäßig ausgeblendet
      expect(screen.getByTestId('hardware-preset-option-victron-lifepo4-12-100-smart')).toBeInTheDocument();
      expect(
        screen.queryByTestId('hardware-preset-option-victron-lifepo4-24-200-smart')
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('hardware-preset-option-renogy-core-24-100-lifepo4')
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('hardware-preset-option-renogy-core-48-100-lifepo4')
      ).not.toBeInTheDocument();

      const notice = screen.getByTestId('hardware-preset-voltage-notice');
      expect(notice).toHaveTextContent('3 Modelle anderer Spannung (24 V / 48 V) ausgeblendet');

      // Nach Umschalten erscheinen alle 3 mit Spannungs-Mismatch-Badge
      const toggleBtn = screen.getByTestId('hardware-preset-toggle-incompatible');
      expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(toggleBtn);
      expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');
      expect(notice).toHaveTextContent('3 Modelle anderer Spannung (24 V / 48 V) eingeblendet');

      expect(screen.getByTestId('hardware-preset-option-victron-lifepo4-24-200-smart')).toBeInTheDocument();
      expect(screen.getByTestId('hardware-preset-option-renogy-core-24-100-lifepo4')).toBeInTheDocument();
      expect(screen.getByTestId('hardware-preset-option-renogy-core-48-100-lifepo4')).toBeInTheDocument();
      expect(screen.getAllByTestId('hardware-preset-voltage-mismatch-badge')).toHaveLength(3);
    });

    it('macht ein im Inspector gespeichertes eigenes Modell ohne Neuladen sofort im HardwarePresetPicker auswählbar', () => {
      window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
      resetCustomPresetsCacheForTests();
      try {
        const battery12v: PlannerFlowNode = {
          id: 'bat-save-live',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Meine 12V 105Ah AGM',
            capacity: 105,
            chemistry: 'AGM',
            nominalVoltage: 12,
          },
        };
        const onUpdateNodeData = vi.fn();
        render(
          <Inspector selectedNode={battery12v} nodes={[battery12v]} onUpdateNodeData={onUpdateNodeData} />
        );

        fireEvent.click(screen.getByTestId('inspector-save-custom-preset'));
        fireEvent.click(screen.getByTestId('inspector-save-custom-preset-submit'));

        fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));
        const customGroup = screen.getByTestId('hardware-preset-group-custom');
        expect(customGroup).toHaveTextContent('Meine 12V 105Ah AGM');
      } finally {
        window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
        resetCustomPresetsCacheForTests();
      }
    });

    it('bietet 12/24/48-V-Chips im Speichern-Formular und speichert EBL-/24V-Modelle mit gewählten Spannungen', () => {
      window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
      resetCustomPresetsCacheForTests();

      const onUpdateNodeData = vi.fn();
      const eblNode: PlannerFlowNode = {
        id: 'ebl-custom',
        type: 'electroblock',
        position: { x: 0, y: 0 },
        data: {
          label: 'Schaudt EBL 24V Umbau',
          amps: 20,
          acSourceId: 'shore-1',
        },
      };

      render(<Inspector selectedNode={eblNode} onUpdateNodeData={onUpdateNodeData} />);

      fireEvent.click(screen.getByTestId('inspector-save-custom-preset'));
      expect(screen.getByTestId('inspector-save-preset-voltage-12')).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByTestId('inspector-save-preset-voltage-24')).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByTestId('inspector-save-preset-voltage-48')).toHaveAttribute('aria-pressed', 'false');

      // 24 V zusätzlich aktivieren → [12, 24]
      fireEvent.click(screen.getByTestId('inspector-save-preset-voltage-24'));
      expect(screen.getByTestId('inspector-save-preset-voltage-24')).toHaveAttribute('aria-pressed', 'true');

      fireEvent.click(screen.getByTestId('inspector-save-custom-preset-submit'));

      const stored = loadCustomPresets();
      expect(stored).toHaveLength(1);
      expect(stored[0]?.type).toBe('electroblock');
      expect(stored[0]?.supportedVoltages).toEqual([12, 24]);
      expect('acSourceId' in (stored[0]?.data ?? {})).toBe(false);

      window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
      resetCustomPresetsCacheForTests();
    });

    it('wählt bei einem 24-V-Wechselrichter nur 24 V vor, erhält das Speicher-Banner über Knoten-Updates und lässt es schließen', () => {
      window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
      resetCustomPresetsCacheForTests();

      try {
        let currentNode: PlannerFlowNode = {
          id: 'inv-24',
          type: 'inverter',
          position: { x: 0, y: 0 },
          data: {
            label: 'Victron MultiPlus 24/2000',
            continuousPower: 1600,
            watts: 1600,
            nominalVoltage: 24,
            systemVoltageV: 24,
            efficiency: 93,
          },
        };
        const onUpdateNodeData = vi.fn((_id: string, patch: Record<string, unknown>) => {
          currentNode = {
            ...currentNode,
            data: { ...currentNode.data, ...patch },
          };
        });

        const { rerender } = render(
          <Inspector selectedNode={currentNode} nodes={[currentNode]} onUpdateNodeData={onUpdateNodeData} />
        );

        fireEvent.click(screen.getByTestId('inspector-save-custom-preset'));
        expect(screen.getByTestId('inspector-save-preset-voltage-12')).toHaveAttribute(
          'aria-pressed',
          'false'
        );
        expect(screen.getByTestId('inspector-save-preset-voltage-24')).toHaveAttribute(
          'aria-pressed',
          'true'
        );
        expect(screen.getByTestId('inspector-save-preset-voltage-48')).toHaveAttribute(
          'aria-pressed',
          'false'
        );

        fireEvent.click(screen.getByTestId('inspector-save-custom-preset-submit'));

        // Simuliert das sofortige Knoten-Update aus dem Store nach onUpdateNodeData
        rerender(
          <Inspector selectedNode={currentNode} nodes={[currentNode]} onUpdateNodeData={onUpdateNodeData} />
        );

        const banner = screen.getByTestId('inspector-save-custom-preset-status');
        expect(banner).toHaveTextContent('„Victron MultiPlus 24/2000“ unter Eigene Modelle gespeichert.');

        // Schließen-Button blendet das Banner aus
        fireEvent.click(screen.getByTestId('inspector-save-custom-preset-status-dismiss'));
        expect(screen.queryByTestId('inspector-save-custom-preset-status')).not.toBeInTheDocument();
      } finally {
        window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
        resetCustomPresetsCacheForTests();
      }
    });

    it('hält die Status-Live-Region dauerhaft im DOM und steuert den Tastaturfokus im Eigene-Modelle-Workflow', () => {
      window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
      resetCustomPresetsCacheForTests();

      try {
        const shuntNode: PlannerFlowNode = {
          id: 'shunt-focus',
          type: 'shunt',
          position: { x: 0, y: 0 },
          data: { label: 'Mein Shunt 500A', rating: 500 },
        };

        render(<Inspector selectedNode={shuntNode} nodes={[shuntNode]} onUpdateNodeData={vi.fn()} />);

        // Persistente Live-Region existiert bereits vor dem Speichern (WCAG 2.2 SC 4.1.3)
        const liveRegion = screen.getByTestId('inspector-save-custom-preset-live-region');
        expect(liveRegion).toHaveAttribute('role', 'status');
        expect(liveRegion).toHaveAttribute('aria-live', 'polite');
        expect(liveRegion).toHaveAttribute('aria-atomic', 'true');
        expect(liveRegion).toHaveAttribute('data-empty', 'true');
        expect(screen.queryByTestId('inspector-save-custom-preset-status')).not.toBeInTheDocument();

        // 1) Formular öffnen fokussiert das Modellname-Eingabefeld
        const openButton = screen.getByTestId('inspector-save-custom-preset');
        openButton.focus();
        fireEvent.click(openButton);
        const labelInput = document.getElementById('shunt-focus-preset-label');
        expect(labelInput).toBeInstanceOf(HTMLInputElement);
        expect(document.activeElement).toBe(labelInput);

        // 2) Abbrechen gibt den Fokus an den Speichern-Auslöser zurück
        const cancelButton = screen.getByRole('button', { name: 'Abbrechen' });
        cancelButton.focus();
        fireEvent.click(cancelButton);
        expect(document.activeElement).toBe(screen.getByTestId('inspector-save-custom-preset'));

        // 3) Erneut öffnen + Speichern gibt den Fokus an den Auslöser zurück, nicht ins Statusbanner
        fireEvent.click(screen.getByTestId('inspector-save-custom-preset'));
        expect(document.activeElement).toBe(document.getElementById('shunt-focus-preset-label'));

        const submitButton = screen.getByTestId('inspector-save-custom-preset-submit');
        submitButton.focus();
        fireEvent.click(submitButton);

        expect(liveRegion).toHaveAttribute('data-empty', 'false');
        expect(screen.getByTestId('inspector-save-custom-preset-status')).toHaveTextContent(
          '„Mein Shunt 500A“ unter Eigene Modelle gespeichert.'
        );
        expect(document.activeElement).toBe(screen.getByTestId('inspector-save-custom-preset'));

        // 4) Schließen des Statusbanners gibt den Fokus deterministisch zurück
        const dismissButton = screen.getByTestId('inspector-save-custom-preset-status-dismiss');
        dismissButton.focus();
        fireEvent.click(dismissButton);

        expect(liveRegion).toBeInTheDocument();
        expect(liveRegion).toHaveAttribute('data-empty', 'true');
        expect(screen.queryByTestId('inspector-save-custom-preset-status')).not.toBeInTheDocument();
        expect(document.activeElement).toBe(screen.getByTestId('inspector-save-custom-preset'));
      } finally {
        window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
        resetCustomPresetsCacheForTests();
      }
    });

    it('zeigt ein beständiges Bestätigungsbanner nach Zurücksetzen auf Modellwerte und löscht es erst bei Knotenwechsel', () => {
      let currentNode: PlannerFlowNode = {
        id: 'mppt-reset-banner',
        type: 'mpptController',
        position: { x: 0, y: 0 },
        data: {
          label: 'Mein Solarregler',
          presetId: 'victron-smartsolar-mppt-100-30',
          manufacturer: 'Victron Energy',
          model: 'SmartSolar MPPT 100/30',
          amps: 45,
          maxPvVoltage: 100,
          maxPvIsc: 35,
          startupVoltageOffset: 5,
          efficiency: 98,
        },
      };
      const otherNode: PlannerFlowNode = {
        id: 'shunt-other',
        type: 'shunt',
        position: { x: 200, y: 0 },
        data: { label: 'Shunt', rating: 500 },
      };
      const onUpdateNodeData = vi.fn((_id: string, patch: Record<string, unknown>) => {
        currentNode = {
          ...currentNode,
          data: { ...currentNode.data, ...patch },
        };
      });

      const { rerender } = render(
        <Inspector
          selectedNode={currentNode}
          nodes={[currentNode, otherNode]}
          onUpdateNodeData={onUpdateNodeData}
        />
      );

      fireEvent.click(screen.getByTestId('inspector-preset-reset'));
      rerender(
        <Inspector
          selectedNode={currentNode}
          nodes={[currentNode, otherNode]}
          onUpdateNodeData={onUpdateNodeData}
        />
      );

      expect(screen.getByTestId('inspector-save-custom-preset-status')).toHaveTextContent(
        'Auf Modellwerte von „Victron SmartSolar MPPT 100/30“ zurückgesetzt.'
      );

      // Wechsel auf anderen Knoten setzt das Banner zurück
      rerender(
        <Inspector
          selectedNode={otherNode}
          nodes={[currentNode, otherNode]}
          onUpdateNodeData={onUpdateNodeData}
        />
      );
      expect(screen.queryByTestId('inspector-save-custom-preset-status')).not.toBeInTheDocument();
    });

    it('bewahrt den showIncompatiblePresets-Toggle bei Feld-Updates am selben Knoten und synchronisiert systemVoltageV im InverterInspector', () => {
      const battery12v: PlannerFlowNode = {
        id: 'bat-12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '12V Batterie', capacity: 100, chemistry: 'AGM', nominalVoltage: 12 },
      };
      let inverterNode: PlannerFlowNode = {
        id: 'inv-sync',
        type: 'inverter',
        position: { x: 240, y: 0 },
        data: {
          label: 'Wechselrichter',
          continuousPower: 1200,
          watts: 1200,
          nominalVoltage: 12,
          systemVoltageV: 12,
        },
      };
      const onUpdateNodeData = vi.fn((_id: string, patch: Record<string, unknown>) => {
        inverterNode = {
          ...inverterNode,
          data: { ...inverterNode.data, ...patch },
        };
      });

      const { rerender } = render(
        <Inspector
          selectedNode={inverterNode}
          nodes={[battery12v, inverterNode]}
          onUpdateNodeData={onUpdateNodeData}
        />
      );

      fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));
      const toggleBtn = screen.getByTestId('hardware-preset-toggle-incompatible');
      expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(toggleBtn);
      expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');

      // Nennspannung im InverterInspector ändern → synchronisiert systemVoltageV
      const voltageInput = screen.getByLabelText(/Nennspannung \(V\)/i);
      fireEvent.change(voltageInput, { target: { value: '24' } });
      expect(onUpdateNodeData).toHaveBeenCalledWith('inv-sync', {
        nominalVoltage: 24,
        systemVoltageV: 24,
      });

      // Rerender mit aktualisiertem Knoten darf den Inkompatibilitäts-Toggle nicht zurücksetzen
      rerender(
        <Inspector
          selectedNode={inverterNode}
          nodes={[battery12v, inverterNode]}
          onUpdateNodeData={onUpdateNodeData}
        />
      );
      expect(screen.getByTestId('hardware-preset-toggle-incompatible')).toHaveAttribute(
        'aria-pressed',
        'true'
      );

      // Leeren der Nennspannung löscht auch systemVoltageV
      fireEvent.change(screen.getByLabelText(/Nennspannung \(V\)/i), { target: { value: '' } });
      expect(onUpdateNodeData).toHaveBeenLastCalledWith('inv-sync', {
        nominalVoltage: undefined,
        systemVoltageV: undefined,
      });
    });

    it('reicht edges und dcIslandModel an InverterInspector weiter, sodass eine 24-V-Sekundärinsel korrekt berechnet wird', () => {
      const bat12: PlannerFlowNode = {
        id: 'bat-12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: '12V Hauptbank',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          bankId: 'bank-12',
          bankTopology: 'single',
        },
      };
      const bat24: PlannerFlowNode = {
        id: 'bat-24',
        type: 'battery',
        position: { x: 0, y: 160 },
        data: {
          label: '24V Sekundärbank',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 25.6,
          bankId: 'bank-24',
          bankTopology: 'single',
        },
      };
      const inverterNode: PlannerFlowNode = {
        id: 'inv-24',
        type: 'inverter',
        position: { x: 260, y: 160 },
        data: { label: 'Wechselrichter 2400W', continuousPower: 2400, watts: 2400 },
      };

      render(
        <Inspector
          selectedNode={inverterNode}
          nodes={[bat12, bat24, inverterNode]}
          edges={[
            {
              id: 'e-bat24-inv',
              source: 'bat-24',
              sourceHandle: 'plus',
              target: 'inv-24',
              targetHandle: 'plus',
              data: { edgeDomain: 'DC_12V' },
            },
          ]}
        />
      );

      expect(
        screen.getByText(/DC-Eingangsstrom ≈ 117,6 A \(bei 25,6 V Systemspannung\)/)
      ).toBeInTheDocument();
      expect(screen.queryByText(/Modellgrenze Einzelader/)).not.toBeInTheDocument();
    });

    it('vermeidet tote aria-controls-Referenzen, unmountet role="listbox" bei leerer Suche und meldet Status über role="status"', () => {
      const battery12v: PlannerFlowNode = {
        id: 'bat-aria',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12 },
      };

      render(<Inspector selectedNode={battery12v} nodes={[battery12v]} onUpdateNodeData={vi.fn()} />);

      const toggle = screen.getByTestId('hardware-preset-picker-toggle');
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(toggle).not.toHaveAttribute('aria-controls');

      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const panelId = toggle.getAttribute('aria-controls');
      expect(panelId).toBeTruthy();
      expect(document.getElementById(panelId!)).toBeInTheDocument();

      const searchInput = screen.getByTestId('hardware-preset-search');
      const listbox = screen.getByTestId('hardware-preset-listbox');
      expect(searchInput).toHaveAttribute('aria-expanded', 'true');
      expect(searchInput).toHaveAttribute('aria-controls', listbox.id);
      expect(searchInput.getAttribute('aria-activedescendant')).toBeTruthy();

      const status = screen.getByTestId('hardware-preset-status');
      expect(status).toHaveAttribute('role', 'status');
      expect(status).toHaveAttribute('aria-live', 'polite');
      expect(status).toHaveAttribute('aria-atomic', 'true');
      expect(listbox.contains(status)).toBe(false);

      // Gefilterte Suche meldet Trefferzahl im Status-Region
      fireEvent.change(searchInput, { target: { value: '400 A BMS' } });
      expect(status).toHaveTextContent('1 passendes Modell gefunden.');
      expect(screen.getByTestId('hardware-preset-listbox')).toBeInTheDocument();

      // Leere Suche unmountet role="listbox", entfernt aria-controls/aria-activedescendant und meldet Leerzustand
      fireEvent.change(searchInput, { target: { value: 'nicht-vorhandenes-modell-xyz' } });
      expect(screen.queryByTestId('hardware-preset-listbox')).not.toBeInTheDocument();
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(searchInput).toHaveAttribute('aria-expanded', 'false');
      expect(searchInput).not.toHaveAttribute('aria-controls');
      expect(searchInput).not.toHaveAttribute('aria-activedescendant');
      expect(status).toHaveTextContent('Kein passendes Modell gefunden.');
    });

    it('setzt tabIndex=-1 auf alle Optionen und scrollt die aktive Option bei ArrowDown/End in den sichtbaren Bereich', () => {
      const battery12v: PlannerFlowNode = {
        id: 'bat-scroll',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie', capacity: 100, chemistry: 'AGM', nominalVoltage: 12 },
      };

      render(<Inspector selectedNode={battery12v} nodes={[battery12v]} onUpdateNodeData={vi.fn()} />);
      fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));

      const searchInput = screen.getByTestId('hardware-preset-search');
      const options = within(screen.getByTestId('hardware-preset-listbox')).getAllByRole('option');
      expect(options.length).toBeGreaterThan(2);

      const scrollSpies = options.map((option) => {
        const spy = vi.fn();
        option.scrollIntoView = spy;
        return spy;
      });

      for (const option of options) {
        expect(option).toHaveAttribute('tabindex', '-1');
      }

      fireEvent.keyDown(searchInput, { key: 'ArrowDown' });
      expect(scrollSpies[1]).toHaveBeenCalledWith({ block: 'nearest' });

      fireEvent.keyDown(searchInput, { key: 'End' });
      expect(scrollSpies.at(-1)).toHaveBeenCalledWith({ block: 'nearest' });
    });

    it('hält statisches Label mit aria-pressed am Spannungs-Toggle, bietet Screenreader-Mismatch-Text und aktualisiert aria-activedescendant beim Umschalten mit aktiver Suche', () => {
      const battery12v: PlannerFlowNode = {
        id: 'bat-mismatch-a11y',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie', capacity: 100, chemistry: 'AGM', nominalVoltage: 12 },
      };

      render(<Inspector selectedNode={battery12v} nodes={[battery12v]} onUpdateNodeData={vi.fn()} />);
      fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));

      const searchInput = screen.getByTestId('hardware-preset-search');
      const toggleBtn = screen.getByTestId('hardware-preset-toggle-incompatible');
      expect(toggleBtn).toHaveTextContent('Anzeigen');
      expect(toggleBtn).toHaveAttribute('aria-label', 'Modelle anderer Spannung anzeigen');
      expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');

      // Suche nach einem 48-V-Modell (zunächst ausgeblendet -> 0 Treffer)
      fireEvent.change(searchInput, { target: { value: '48V' } });
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(searchInput).not.toHaveAttribute('aria-activedescendant');

      // Umschalten blendet 48-V-Modell ein, Label bleibt statisch, aria-pressed wechselt auf true
      fireEvent.click(toggleBtn);
      expect(toggleBtn).toHaveTextContent('Anzeigen');
      expect(toggleBtn).toHaveAttribute('aria-label', 'Modelle anderer Spannung anzeigen');
      expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');

      const option48v = screen.getByTestId('hardware-preset-option-renogy-core-48-100-lifepo4');
      expect(searchInput).toHaveAttribute('aria-activedescendant', option48v.id);
      expect(option48v).toHaveTextContent(
        /für 48 V ausgelegt und weicht von der aktuellen Systemspannung \(12 V\) ab/
      );
      const badge = within(option48v).getByTestId('hardware-preset-voltage-mismatch-badge');
      expect(badge).not.toHaveAttribute('title');
      expect(badge).toHaveAttribute('aria-hidden', 'true');

      // Wieder ausblenden mit aktiver 48V-Suche -> 0 Treffer, aria-activedescendant wird gelöscht
      fireEvent.click(toggleBtn);
      expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(searchInput).not.toHaveAttribute('aria-activedescendant');
    });
  });

  describe('Multi-Selection Arrange & Bulk Actions', () => {
    const selectedTwo: PlannerFlowNode[] = [
      { id: 'c1', type: 'consumer', position: { x: 0, y: 0 }, data: { label: 'Kühlschrank', watts: 45 } },
      { id: 'c2', type: 'consumer', position: { x: 240, y: 80 }, data: { label: 'LED', watts: 15 } },
    ];
    const selectedThree: PlannerFlowNode[] = [
      ...selectedTwo,
      { id: 'c3', type: 'consumer', position: { x: 480, y: 160 }, data: { label: 'USB', watts: 20 } },
    ];

    it('renders multi-select arrange controls with distribute disabled for 2 nodes', () => {
      const onAlign = vi.fn();
      const onDistribute = vi.fn();
      const onDuplicate = vi.fn();
      render(
        <Inspector
          selectedNodes={selectedTwo}
          selectedEdgesCount={0}
          onAlign={onAlign}
          onDistribute={onDistribute}
          onDuplicate={onDuplicate}
          onDelete={vi.fn()}
        />
      );

      expect(screen.getByTestId('inspector-multi-selection')).toHaveTextContent('2 Elemente ausgewählt');
      expect(screen.getByTestId('multi-selection-nodes-count')).toHaveTextContent('2');

      fireEvent.click(screen.getByTestId('inspector-align-left'));
      expect(onAlign).toHaveBeenCalledWith('left');

      expect(screen.getByTestId('inspector-distribute-horizontal')).toBeDisabled();
      expect(screen.getByTestId('inspector-distribute-vertical')).toBeDisabled();

      fireEvent.click(screen.getByTestId('inspector-multi-duplicate'));
      expect(onDuplicate).toHaveBeenCalledTimes(1);
    });

    it('enables distribute controls when 3 or more nodes are selected', () => {
      const onAlign = vi.fn();
      const onDistribute = vi.fn();
      render(
        <Inspector
          selectedNodes={selectedThree}
          selectedEdgesCount={0}
          onAlign={onAlign}
          onDistribute={onDistribute}
          onDuplicate={vi.fn()}
          onDelete={vi.fn()}
        />
      );

      expect(screen.getByTestId('inspector-multi-selection')).toHaveTextContent('3 Elemente ausgewählt');

      const horizBtn = screen.getByTestId('inspector-distribute-horizontal');
      const vertBtn = screen.getByTestId('inspector-distribute-vertical');
      expect(horizBtn).toBeEnabled();
      expect(vertBtn).toBeEnabled();

      fireEvent.click(horizBtn);
      expect(onDistribute).toHaveBeenCalledWith('horizontal');
      fireEvent.click(vertBtn);
      expect(onDistribute).toHaveBeenCalledWith('vertical');
    });

    it('hides arrange and bulk mutation buttons in readOnly mode', () => {
      render(
        <Inspector
          selectedNodes={selectedThree}
          selectedEdgesCount={0}
          onAlign={vi.fn()}
          onDistribute={vi.fn()}
          onDuplicate={vi.fn()}
          onDelete={vi.fn()}
          readOnly
        />
      );

      expect(screen.getByTestId('inspector-multi-selection')).toBeInTheDocument();
      expect(screen.queryByTestId('inspector-align-left')).not.toBeInTheDocument();
      expect(screen.queryByTestId('inspector-distribute-horizontal')).not.toBeInTheDocument();
      expect(screen.queryByTestId('inspector-multi-duplicate')).not.toBeInTheDocument();
      expect(screen.queryByTestId('inspector-multi-delete')).not.toBeInTheDocument();
    });
  });

  describe('DC voltage island resolution in NodeInspector and TypeSpecificInspector', () => {
    it('shows 12V hardware presets for starter-1 in TEMPLATE_AUTARK_48V and TEMPLATE_AUTARK_24V', () => {
      for (const template of [TEMPLATE_AUTARK_48V, TEMPLATE_AUTARK_24V]) {
        const nodes = template.nodes as PlannerFlowNode[];
        const edges = template.edges as Edge[];
        const starterNode = nodes.find((n) => n.id === 'starter-1');
        expect(starterNode).toBeDefined();
        if (!starterNode) continue;

        const { unmount } = render(
          <Inspector selectedNode={starterNode} nodes={nodes} edges={edges} onUpdateNodeData={vi.fn()} />
        );

        fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));
        const listbox = screen.getByRole('listbox');
        const optionsText = listbox.textContent ?? '';
        expect(optionsText).toMatch(/12\s*V/i);
        expect(screen.queryByText(/nur für 48 V/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/nur für 24 V/i)).not.toBeInTheDocument();

        unmount();
      }
    });

    it('produces no arc-flash alert for 32V fuses on the 12V starter island in 48V and 24V templates', () => {
      for (const template of [TEMPLATE_AUTARK_48V, TEMPLATE_AUTARK_24V]) {
        const baseNodes = template.nodes as PlannerFlowNode[];
        const baseEdges = template.edges as Edge[];
        for (const fuseType of ['ato', 'midi', 'mega', 'anl'] as const) {
          const starterFuse: PlannerFlowNode = {
            id: `starter-fuse-${fuseType}`,
            type: 'fuse',
            position: { x: 220, y: 240 },
            data: { label: 'Starter-Sicherung', rating: 60, fuseType },
          };
          const nodes = [...baseNodes, starterFuse];
          const edges: Edge[] = [
            ...baseEdges,
            {
              id: `e-starter-fuse-${fuseType}`,
              source: 'starter-1',
              sourceHandle: 'plus',
              target: starterFuse.id,
              targetHandle: 'plus',
              data: { edgeDomain: 'DC_12V', length: 0.3, crossSection: 16 },
            },
          ];

          const { unmount } = render(
            <Inspector selectedNode={starterFuse} nodes={nodes} edges={edges} onUpdateNodeData={vi.fn()} />
          );
          expect(screen.queryByRole('alert')).not.toBeInTheDocument();
          unmount();
        }
      }
    });

    it('triggers red arc-flash alert for a 32V fuse on a 48V secondary island inside a 12V plan', () => {
      const house12: PlannerFlowNode = {
        id: 'bat-12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: '12V Aufbau',
          role: 'house',
          nominalVoltage: 12.8,
          capacity: 200,
          chemistry: 'LiFePO4',
        },
      };
      const dcdc: PlannerFlowNode = {
        id: 'dcdc-48',
        type: 'dcdcCharger',
        position: { x: 200, y: 0 },
        data: { label: 'DC-DC 12/48', amps: 15 },
      };
      const secondary48: PlannerFlowNode = {
        id: 'bat-48-sec',
        type: 'battery',
        position: { x: 400, y: 0 },
        data: {
          label: '48V Sekundär',
          role: 'starter',
          nominalVoltage: 51.2,
          capacity: 50,
          chemistry: 'LiFePO4',
        },
      };
      const fuse48: PlannerFlowNode = {
        id: 'fuse-48-sec',
        type: 'fuse',
        position: { x: 600, y: 0 },
        data: { label: '48V Sicherung', rating: 60, fuseType: 'midi' },
      };
      const nodes = [house12, dcdc, secondary48, fuse48];
      const edges: Edge[] = [
        {
          id: 'e-12-dcdc',
          source: 'bat-12',
          sourceHandle: 'plus',
          target: 'dcdc-48',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V' },
        },
        {
          id: 'e-dcdc-48',
          source: 'dcdc-48',
          sourceHandle: 'plus',
          target: 'bat-48-sec',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V' },
        },
        {
          id: 'e-48-fuse',
          source: 'bat-48-sec',
          sourceHandle: 'plus',
          target: 'fuse-48-sec',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V' },
        },
      ];

      render(<Inspector selectedNode={fuse48} nodes={nodes} edges={edges} onUpdateNodeData={vi.fn()} />);
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(/51,2 V/i);
      expect(alert).toHaveTextContent(/Lichtbogengefahr/i);
    });

    it('suppresses guessed fuse arc-flash alerts on a conflicted voltage island (Rule M)', () => {
      const bat12: PlannerFlowNode = {
        id: 'bat-12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '12V', nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
      };
      const bat48: PlannerFlowNode = {
        id: 'bat-48',
        type: 'battery',
        position: { x: 0, y: 120 },
        data: { label: '48V', nominalVoltage: 51.2, capacity: 100, chemistry: 'LiFePO4' },
      };
      const conflictFuse: PlannerFlowNode = {
        id: 'fuse-conflict',
        type: 'fuse',
        position: { x: 200, y: 60 },
        data: { label: 'Konflikt-Sicherung', rating: 60, fuseType: 'midi' },
      };
      const nodes = [bat12, bat48, conflictFuse];
      const edges: Edge[] = [
        {
          id: 'e-12-conflict',
          source: 'bat-12',
          sourceHandle: 'plus',
          target: 'fuse-conflict',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V' },
        },
        {
          id: 'e-48-conflict',
          source: 'bat-48',
          sourceHandle: 'plus',
          target: 'fuse-conflict',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V' },
        },
      ];

      render(
        <Inspector selectedNode={conflictFuse} nodes={nodes} edges={edges} onUpdateNodeData={vi.fn()} />
      );
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  describe('Fokus-Wiederherstellung nach Lösch-Bestätigung (WCAG 2.2 SC 2.4.3)', () => {
    const sampleNode: PlannerFlowNode = {
      id: 'cons-light',
      type: 'consumer',
      position: { x: 0, y: 0 },
      data: { label: 'Innenbeleuchtung', watts: 20 },
    };

    const sampleEdge: Edge<CableEdgeData> = {
      id: 'edge-light',
      source: 'bat-1',
      target: 'cons-light',
      type: 'cable',
      data: { length: 2.5 },
    };

    async function enableRealConfirmDialog() {
      const actual = await vi.importActual<typeof import('./ui/ConfirmDialog')>('./ui/ConfirmDialog');
      rückfrage.mockImplementation((message, options) => actual.requestConfirm(message, options));
    }

    it('moves focus to a surviving Inspector control after confirming node deletion and restores delete button on cancel', async () => {
      await enableRealConfirmDialog();

      function NodeDeleteHarness() {
        const [selected, setSelected] = useState<PlannerFlowNode | null>(sampleNode);
        return (
          <main id="main" tabIndex={-1}>
            <Inspector
              selectedNode={selected}
              nodes={selected ? [selected] : []}
              onDelete={() => setSelected(null)}
            />
            <ConfirmDialogHost />
          </main>
        );
      }

      render(<NodeDeleteHarness />);
      const deleteButton = screen.getByRole('button', { name: /^Löschen$/ });
      deleteButton.focus();
      fireEvent.click(deleteButton);

      expect(await screen.findByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(deleteButton).toHaveFocus();

      fireEvent.click(deleteButton);
      expect(await screen.findByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Fortfahren' }));

      await waitFor(() => {
        expect(screen.getByText('Kein Element ausgewählt')).toBeInTheDocument();
        const inspectorPanel = document.querySelector<HTMLElement>('.de-inspector');
        expect(inspectorPanel).not.toBeNull();
        expect(document.activeElement).not.toBe(document.body);
        expect(inspectorPanel?.contains(document.activeElement)).toBe(true);
      });
    });

    it('moves focus to div.de-inspector after confirming edge deletion in water mode where EmptySelection has no interactive controls', async () => {
      await enableRealConfirmDialog();

      function EdgeDeleteHarness() {
        const [selected, setSelected] = useState<Edge<CableEdgeData> | null>(sampleEdge);
        return (
          <main id="main" tabIndex={-1}>
            <Inspector
              selectedEdge={selected}
              viewMode="water"
              onChangeLength={mockOnChangeLength}
              onDelete={() => setSelected(null)}
            />
            <ConfirmDialogHost />
          </main>
        );
      }

      render(<EdgeDeleteHarness />);
      const deleteButton = screen.getByRole('button', { name: /^Löschen$/ });
      deleteButton.focus();
      fireEvent.click(deleteButton);

      expect(await screen.findByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Fortfahren' }));

      await waitFor(() => {
        expect(screen.getByText('Kein Element ausgewählt')).toBeInTheDocument();
        const inspectorPanel = document.querySelector<HTMLElement>('.de-inspector');
        expect(inspectorPanel).toHaveFocus();
      });
    });

    it('moves focus into the surviving Inspector panel after confirming multi-selection deletion', async () => {
      await enableRealConfirmDialog();

      function MultiDeleteHarness() {
        const [count, setCount] = useState(2);
        return (
          <main id="main" tabIndex={-1}>
            <Inspector
              selectedNode={count > 0 ? sampleNode : null}
              selectedNodesCount={count}
              selectedEdgesCount={count > 0 ? 1 : 0}
              onDelete={() => setCount(0)}
            />
            <ConfirmDialogHost />
          </main>
        );
      }

      render(<MultiDeleteHarness />);
      const deleteButton = screen.getByTestId('inspector-multi-delete');
      deleteButton.focus();
      fireEvent.click(deleteButton);

      expect(await screen.findByRole('dialog', { name: 'Bitte bestätigen' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Fortfahren' }));

      await waitFor(() => {
        expect(screen.getByText('Kein Element ausgewählt')).toBeInTheDocument();
        const inspectorPanel = document.querySelector<HTMLElement>('.de-inspector');
        expect(document.activeElement).not.toBe(document.body);
        expect(inspectorPanel?.contains(document.activeElement)).toBe(true);
      });
    });
  });

  describe('Typabweichung bei verknüpftem Hardware-Modell', () => {
    it('blendet Zurücksetzen aus, zeigt deutschen Hinweis, erlaubt Lösen und Auswahl kompatibler Modelle', () => {
      window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
      resetCustomPresetsCacheForTests();

      const inverterCustom = addCustomPresetToLibrary({
        type: 'inverter',
        label: 'Mein 2000W Wechselrichter',
        manufacturer: 'Eigenbau',
        model: 'INV-2000',
        supportedVoltages: [12],
        data: {
          continuousPower: 2000,
          surgePower: 4000,
          nominalVoltage: 12,
          hasTransferSwitch: true,
        },
      });

      const onUpdateNodeData = vi.fn();
      const mismatchedBatteryNode: PlannerFlowNode = {
        id: 'bat-mismatch-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Aufbaubatterie',
          presetId: inverterCustom.id,
          manufacturer: 'Eigenbau',
          model: 'INV-2000',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
        },
      };

      try {
        render(<Inspector selectedNode={mismatchedBatteryNode} onUpdateNodeData={onUpdateNodeData} />);

        expect(screen.getByTestId('inspector-preset-type-mismatch')).toBeInTheDocument();
        expect(screen.getByTestId('inspector-preset-type-mismatch')).toHaveTextContent(
          'Modelltyp passt nicht zu diesem Bauteil'
        );
        expect(screen.getByTestId('hardware-preset-type-mismatch-badge')).toHaveTextContent('Typabweichung');
        expect(screen.queryByTestId('inspector-preset-reset')).not.toBeInTheDocument();
        expect(screen.queryByTestId('inspector-preset-modified')).not.toBeInTheDocument();

        // Vom Modell lösen bleibt verfügbar
        fireEvent.click(screen.getByTestId('inspector-preset-detach'));
        expect(onUpdateNodeData).toHaveBeenCalledWith('bat-mismatch-1', {
          presetId: undefined,
          manufacturer: undefined,
          model: undefined,
        });

        // Kompatibles Batterie-Modell bleibt im Picker wählbar
        onUpdateNodeData.mockClear();
        fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));
        const compatibleOption = screen.getByTestId('hardware-preset-option-victron-lifepo4-12-100-smart');
        fireEvent.click(compatibleOption);
        expect(onUpdateNodeData).toHaveBeenCalledWith(
          'bat-mismatch-1',
          expect.objectContaining({
            presetId: 'victron-lifepo4-12-100-smart',
            capacity: 100,
          })
        );
        const appliedPatch = onUpdateNodeData.mock.calls[0]?.[1] as Record<string, unknown>;
        expect(appliedPatch).not.toHaveProperty('continuousPower');
        expect(appliedPatch).not.toHaveProperty('surgePower');
      } finally {
        window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
        resetCustomPresetsCacheForTests();
      }
    });

    it('zeigt auch bei Bauteiltypen ohne verfügbare Presets den Typabweichungs-Hinweis ohne Zurücksetzen', () => {
      window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
      resetCustomPresetsCacheForTests();

      const inverterCustom = addCustomPresetToLibrary({
        type: 'inverter',
        label: 'Wechselrichter 1200W',
        manufacturer: 'Eigenbau',
        model: 'INV-1200',
        supportedVoltages: [12],
        data: { continuousPower: 1200, nominalVoltage: 12 },
      });

      const onUpdateNodeData = vi.fn();
      const loadNodeWithMismatchedPreset: PlannerFlowNode = {
        id: 'load-mismatch-1',
        type: 'load',
        position: { x: 0, y: 0 },
        data: {
          label: 'Kühlbox',
          watts: 45,
          presetId: inverterCustom.id,
          manufacturer: 'Eigenbau',
          model: 'INV-1200',
        },
      };

      try {
        render(<Inspector selectedNode={loadNodeWithMismatchedPreset} onUpdateNodeData={onUpdateNodeData} />);

        expect(screen.getByTestId('inspector-preset-type-mismatch')).toBeInTheDocument();
        expect(screen.queryByTestId('inspector-preset-reset')).not.toBeInTheDocument();
        fireEvent.click(screen.getByTestId('inspector-preset-detach'));
        expect(onUpdateNodeData).toHaveBeenCalledWith('load-mismatch-1', {
          presetId: undefined,
          manufacturer: undefined,
          model: undefined,
        });
      } finally {
        window.localStorage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
        resetCustomPresetsCacheForTests();
      }
    });
  });
});
