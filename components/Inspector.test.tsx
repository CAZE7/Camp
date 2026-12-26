import { beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import Inspector from './Inspector';
import type { PlannerFlowNode } from './nodes/types';
import { type Edge } from '@xyflow/react';
import { type CableEdgeData } from './edges/CableEdge';

// §10 B6: `requestConfirm` ist ein imperativer Modul-Dialog; in jsdom hängt kein
// ConfirmDialogHost, also wird der Rückfrage-Aufruf selbst beobachtet. Die
// übrigen Exporte bleiben erhalten.
const { rückfrage } = vi.hoisted(() => ({
  rückfrage: vi.fn((_meldung: string) => Promise.resolve(false)),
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
      expect(rückfrage).toHaveBeenLastCalledWith(
        '5 ausgewählte Elemente wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.'
      );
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
});
