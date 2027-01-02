import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import type { PlannerFlowNode, PlannerWaterEdge } from '../../../store/slices/types';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { PLANNER_SHORTCUTS } from '../hooks/usePlannerActions';
import {
  CANVAS_SEARCH_STATE_EVENT,
  CLOSE_CANVAS_SEARCH_EVENT,
  OPEN_CANVAS_SEARCH_EVENT,
  searchCanvasElements,
} from '../utils/canvasSearch';
import { CanvasSearchBar, createCanvasSearchSession } from './CanvasSearchBar';

const electricNodes: PlannerFlowNode[] = [
  {
    id: 'n-mppt',
    type: 'mpptController',
    position: { x: 100, y: 100 },
    data: {
      label: 'Victron SmartSolar MPPT 100/30',
      presetId: 'victron-smartsolar-100-30',
      manufacturer: 'Victron Energy',
      model: 'SmartSolar MPPT 100/30',
      amps: 30,
    },
  },
  {
    id: 'n-solar',
    type: 'solar',
    position: { x: 100, y: 0 },
    data: {
      label: 'Solarmodul Dach',
      watts: 200,
    },
  },
  {
    id: 'n-batt',
    type: 'battery',
    position: { x: 300, y: 200 },
    data: {
      label: 'LiFePO4 Aufbaubatterie 1',
      manufacturer: 'Supervolt',
      model: 'LiFePO4 200Ah',
      capacity: 200,
      bankId: 'house-main',
    },
  },
  {
    id: 'n-batt-2',
    type: 'battery',
    position: { x: 300, y: 340 },
    data: {
      label: 'LiFePO4 Aufbaubatterie 2',
      capacity: 200,
      bankId: 'house-main',
    },
  },
  {
    id: 'n-fuse',
    type: 'fuse',
    position: { x: 200, y: 200 },
    data: {
      label: 'Hauptsicherung',
      rating: 200,
      fuseType: 'classT',
    },
  },
  {
    id: 'n-dcdc',
    type: 'dcdcCharger',
    position: { x: 100, y: 260 },
    data: {
      label: 'Orion-Tr Smart',
      amps: 30,
      controlSignal: 'dplus',
    },
  },
  {
    id: 'n-shore',
    type: 'shorePower',
    position: { x: 500, y: 100 },
    data: {
      label: 'CEE Landstrom',
      rating: 16,
      hasRcd: true,
      rcdType: 'B',
    },
  },
  {
    id: 'n-ats',
    type: 'transferSwitch',
    position: { x: 650, y: 100 },
    data: {
      label: 'Netzvorrangschaltung',
      transferSwitchAmps: 16,
    },
  },
  {
    id: 'n-inv',
    type: 'inverter',
    position: { x: 650, y: 260 },
    data: {
      label: 'MultiPlus Kombi',
      chargerAmps: 70,
    },
  },
  {
    id: 'n-frame',
    type: 'backboneGroup',
    position: { x: 0, y: 0 },
    data: {
      label: 'Hauptstromkreis MPPT',
      presentationOnly: true,
    },
  },
];

const electricEdges: Edge<CableEdgeData>[] = [
  {
    id: 'e-solar-mppt',
    source: 'n-solar',
    target: 'n-mppt',
    data: {
      crossSection: 6,
      fuseSize: 40,
      fuseType: 'MIDI',
      edgeDomain: 'Solar',
    },
  },
  {
    id: 'e-mppt-batt',
    source: 'n-mppt',
    target: 'n-batt',
    data: {
      crossSection: 10,
      fuseSize: 50,
      fuseType: 'ANL',
      edgeDomain: 'DC_12V',
    },
  },
];

const waterNodes: PlannerFlowNode[] = [
  {
    id: 'w-tank',
    type: 'freshWaterTank',
    position: { x: 0, y: 0 },
    data: {
      label: 'Frischwassertank',
      designator: 'WT1',
      manufacturer: 'Lilie',
      model: 'Tank 100L',
    },
  },
  {
    id: 'w-pump',
    type: 'pump',
    position: { x: 200, y: 0 },
    data: {
      label: 'Druckwasserpumpe',
      designator: 'WP1',
    },
  },
];

const waterEdges: PlannerWaterEdge[] = [
  {
    id: 'we-1',
    source: 'w-tank',
    target: 'w-pump',
    data: {
      pipeType: 'fresh',
      length: 2.5,
    },
  },
];

describe('searchCanvasElements', () => {
  const baseSource = {
    viewMode: 'electric' as const,
    nodes: electricNodes,
    edges: electricEdges,
    waterNodes,
    waterEdges,
  };

  it('returns empty array for empty or whitespace queries', () => {
    expect(searchCanvasElements('', baseSource)).toEqual([]);
    expect(searchCanvasElements('   ', baseSource)).toEqual([]);
  });

  it('matches nodes by dynamic designator, label, manufacturer, model, presetId, bankId, and safety specs while ignoring presentation-only nodes', () => {
    // Dynamic designators (IEC 81346 class G): mpptController -> G1, solar -> G2, battery #1 -> G3, battery #2 -> G4
    const g1Matches = searchCanvasElements('G1', baseSource);
    expect(g1Matches.map((m) => m.id)).toEqual(['n-mppt', 'e-solar-mppt', 'e-mppt-batt']);
    expect(g1Matches[0]?.designator).toBe('G1');

    const g4Matches = searchCanvasElements('G4', baseSource);
    expect(g4Matches.map((m) => m.id)).toEqual(['n-batt-2']);
    expect(g4Matches[0]?.designator).toBe('G4');

    expect(searchCanvasElements('supervolt', baseSource).map((m) => m.id)).toEqual(['n-batt', 'e-mppt-batt']);
    expect(searchCanvasElements('smartsolar', baseSource).map((m) => m.id)).toEqual([
      'n-mppt',
      'e-solar-mppt',
      'e-mppt-batt',
    ]);
    expect(searchCanvasElements('victron-smartsolar-100-30', baseSource).map((m) => m.id)).toEqual([
      'n-mppt',
    ]);
    expect(searchCanvasElements('house-main', baseSource).map((m) => m.id)).toEqual(['n-batt', 'n-batt-2']);
    expect(searchCanvasElements('classT', baseSource).map((m) => m.id)).toEqual(['n-fuse']);
    expect(searchCanvasElements('dplus', baseSource).map((m) => m.id)).toEqual(['n-dcdc']);
    expect(searchCanvasElements('typ b', baseSource).map((m) => m.id)).toEqual(['n-shore']);

    // Presentation-only backboneGroup with "MPPT" in label must be excluded.
    expect(searchCanvasElements('mppt', baseSource).some((m) => m.id === 'n-frame')).toBe(false);
  });

  it('builds node subtitles from real NodeDataRegistry amperage fields', () => {
    expect(searchCanvasElements('G1', baseSource)[0]?.subtitle).toContain('30 A');
    expect(searchCanvasElements('Hauptsicherung', baseSource)[0]?.subtitle).toContain('200 A');
    expect(searchCanvasElements('Netzvorrangschaltung', baseSource)[0]?.subtitle).toContain('16 A');
    expect(searchCanvasElements('MultiPlus Kombi', baseSource)[0]?.subtitle).toContain('70 A');
    expect(searchCanvasElements('Supervolt', baseSource)[0]?.subtitle).toContain('200 Ah');
    expect(searchCanvasElements('Solarmodul Dach', baseSource)[0]?.subtitle).toContain('200 W');
  });

  it('matches electric cables by Kabelplan wireId (-W01/-W02), fuse size, fuse type, cross section, domain, and resolved endpoint designators', () => {
    const w01 = searchCanvasElements('-W01', baseSource);
    expect(w01).toHaveLength(1);
    expect(w01[0]?.id).toBe('e-solar-mppt');
    expect(w01[0]?.designator).toBe('-W01');

    const w02 = searchCanvasElements('-W02', baseSource);
    expect(w02).toHaveLength(1);
    expect(w02[0]?.id).toBe('e-mppt-batt');
    expect(w02[0]?.designator).toBe('-W02');

    expect(searchCanvasElements('40 a', baseSource).map((m) => m.id)).toEqual(['e-solar-mppt']);
    expect(searchCanvasElements('MIDI', baseSource).map((m) => m.id)).toEqual(['e-solar-mppt']);
    expect(searchCanvasElements('10 mm²', baseSource).map((m) => m.id)).toEqual(['e-mppt-batt']);
    expect(searchCanvasElements('DC_12V', baseSource).map((m) => m.id)).toEqual(['e-mppt-batt']);
    expect(searchCanvasElements('anl', baseSource).map((m) => m.id)).toEqual(['e-mppt-batt']);
  });

  it('searches waterNodes and waterEdges when viewMode is water', () => {
    const waterSource = { ...baseSource, viewMode: 'water' as const };
    expect(searchCanvasElements('mppt', waterSource)).toEqual([]);
    expect(searchCanvasElements('WT1', waterSource).map((m) => m.id)).toEqual(['w-tank', 'we-1']);
    expect(searchCanvasElements('Frischwasser', waterSource).map((m) => m.id)).toEqual(['w-tank', 'we-1']);
    expect(searchCanvasElements('Lilie', waterSource).map((m) => m.id)).toEqual(['w-tank']);
  });

  it('indexes fusedBusbar slot labels, slot fuse types (raw and localized), and electroblock eblModel', () => {
    const extraNodes: PlannerFlowNode[] = [
      ...electricNodes,
      {
        id: 'n-lynx',
        type: 'fusedBusbar',
        position: { x: 300, y: 200 },
        data: {
          label: 'Victron Lynx Distributor',
          rating: 1000,
          slot1Label: 'Wechselrichter',
          slot1FuseType: 'mega',
          slot1Rating: 250,
          slot2Label: 'Ladebooster',
          slot2FuseType: 'midi',
          slot2Rating: 60,
          slot3Label: 'MPPT Solar',
          slot3FuseType: 'anl',
          slot3Rating: 50,
          slot4Label: '12V Verbraucher',
          slot4FuseType: 'classT',
          slot4Rating: 40,
        },
      },
      {
        id: 'n-ebl',
        type: 'electroblock',
        position: { x: 420, y: 200 },
        data: {
          label: 'Elektroblock',
          eblModel: 'Schaudt EBL 227',
          amps: 18,
        },
      },
    ];
    const extendedSource = { ...baseSource, nodes: extraNodes };

    expect(searchCanvasElements('Ladebooster', extendedSource).map((m) => m.id)).toContain('n-lynx');
    expect(searchCanvasElements('Wechselrichter', extendedSource).map((m) => m.id)).toContain('n-lynx');
    expect(searchCanvasElements('12V Verbraucher', extendedSource).map((m) => m.id)).toContain('n-lynx');
    expect(searchCanvasElements('MEGA', extendedSource).map((m) => m.id)).toContain('n-lynx');
    expect(searchCanvasElements('classT', extendedSource).map((m) => m.id)).toContain('n-lynx');
    expect(searchCanvasElements('Class T', extendedSource).map((m) => m.id)).toContain('n-lynx');
    expect(searchCanvasElements('EBL 227', extendedSource).map((m) => m.id)).toEqual(['n-ebl']);
    expect(searchCanvasElements('Schaudt', extendedSource).map((m) => m.id)).toEqual(['n-ebl']);
  });

  it('ignoriert veraltete fuseType-Angaben auf ungesicherten oder negativen Sammelschienen', () => {
    const busbarNodes: PlannerFlowNode[] = [
      {
        id: 'bus-pos-fused',
        type: 'busbar',
        position: { x: 0, y: 0 },
        data: { label: 'Plus-Verteiler', role: 'positive', fused: true, fuseType: 'mega' },
      },
      {
        id: 'bus-pos-unfused',
        type: 'busbar',
        position: { x: 100, y: 0 },
        data: { label: 'Plus-Schiene offen', role: 'positive', fused: false, fuseType: 'mega' },
      },
      {
        id: 'bus-neg-legacy',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Minus-Schiene', role: 'negative', fused: true, fuseType: 'anl' },
      },
    ];
    const source = { ...baseSource, nodes: busbarNodes, edges: [] };

    expect(searchCanvasElements('mega', source).map((m) => m.id)).toEqual(['bus-pos-fused']);
    expect(searchCanvasElements('MEGA-Sicherung', source).map((m) => m.id)).toEqual(['bus-pos-fused']);
    expect(searchCanvasElements('anl', source)).toEqual([]);
    expect(searchCanvasElements('ANL-Sicherung', source)).toEqual([]);
  });

  it('excludes rcdType tokens when hasRcd is not true, even on legacy nodes carrying stale rcdType', () => {
    const nodesWithStaleRcd: PlannerFlowNode[] = [
      {
        id: 'n-shore-active',
        type: 'shorePower',
        position: { x: 0, y: 0 },
        data: { label: 'Landstrom aktiv', hasRcd: true, rcdType: 'B' },
      },
      {
        id: 'n-inv-disabled',
        type: 'inverter',
        position: { x: 200, y: 0 },
        data: { label: 'Wechselrichter ohne FI', hasRcd: false, rcdType: 'B' },
      },
      {
        id: 'n-ps-legacy',
        type: 'powerstation',
        position: { x: 400, y: 0 },
        data: { label: 'Powerstation Altplan', rcdType: 'A' },
      },
      {
        id: 'n-shore-disabled',
        type: 'shorePower',
        position: { x: 600, y: 0 },
        data: { label: 'Landstrom ohne FI', hasRcd: false, rcdType: 'A' },
      },
    ];
    const source = { ...baseSource, nodes: nodesWithStaleRcd, edges: [] };

    expect(searchCanvasElements('Typ B', source).map((m) => m.id)).toEqual(['n-shore-active']);
    expect(searchCanvasElements('Typ A', source)).toEqual([]);
  });
});

describe('CanvasSearchBar', () => {
  const focusElementSpy = vi.fn();

  beforeEach(() => {
    focusElementSpy.mockReset();
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: electricNodes,
      edges: electricEdges,
      waterNodes,
      waterEdges,
      selectedNodes: [electricNodes[0]!],
      selectedEdges: [],
      focusMode: false,
      focusElement: focusElementSpy,
    });
  });

  it('opens on planner-open-canvas-search and re-focuses & selects input when triggered again', async () => {
    render(<CanvasSearchBar />);
    expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    const input = await screen.findByTestId('canvas-search-input');
    fireEvent.change(input, { target: { value: 'MPPT' } });
    (input as HTMLInputElement).blur();
    expect(input).not.toHaveFocus();

    const selectSpy = vi.spyOn(input as HTMLInputElement, 'select');
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    expect(input).toHaveFocus();
    expect(selectSpy).toHaveBeenCalled();
  });

  it('cycles through matches with Enter and Shift+Enter and calls focusElement', async () => {
    render(<CanvasSearchBar />);
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    const input = await screen.findByTestId('canvas-search-input');
    fireEvent.change(input, { target: { value: 'MPPT' } });

    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('1 / 3');

    // First Enter focuses match 0 (n-mppt)
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(focusElementSpy).toHaveBeenLastCalledWith('n-mppt', 'node');
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('1 / 3');

    // Second Enter advances to match 1 (e-solar-mppt)
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(focusElementSpy).toHaveBeenLastCalledWith('e-solar-mppt', 'edge');
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('2 / 3');

    // Third Enter advances to match 2 (e-mppt-batt)
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(focusElementSpy).toHaveBeenLastCalledWith('e-mppt-batt', 'edge');
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('3 / 3');

    // Shift+Enter steps back to match 1 (e-solar-mppt)
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(focusElementSpy).toHaveBeenLastCalledWith('e-solar-mppt', 'edge');
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('2 / 3');

    // Clicking a result row focuses that match directly
    fireEvent.click(screen.getByTestId('canvas-search-result-0'));
    expect(focusElementSpy).toHaveBeenLastCalledWith('n-mppt', 'node');
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('1 / 3');
  });

  it('closes on Escape without propagating to document or clearing selection', async () => {
    const documentEscapeSpy = vi.fn();
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') documentEscapeSpy();
    };
    document.addEventListener('keydown', onDocumentKeyDown);

    try {
      render(<CanvasSearchBar />);
      act(() => {
        window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
      });

      const input = await screen.findByTestId('canvas-search-input');
      fireEvent.keyDown(input, { key: 'Escape' });

      await waitFor(() => {
        expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
      });
      expect(documentEscapeSpy).not.toHaveBeenCalled();
      expect(usePlannerStore.getState().selectedNodes).toHaveLength(1);
    } finally {
      document.removeEventListener('keydown', onDocumentKeyDown);
    }
  });

  it('shows "Noch keine Bauteile im Plan" on empty plans before typing and "Keine Treffer im Plan" after a non-matching query', async () => {
    render(<CanvasSearchBar />);
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    const input = await screen.findByTestId('canvas-search-input');
    fireEvent.change(input, { target: { value: 'nicht-vorhanden' } });
    expect(screen.getByTestId('canvas-search-empty')).toHaveTextContent('Keine Treffer im Plan');
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('0 / 0');

    // Empty plan state with blank query shows neutral message instead of zero-match error
    act(() => {
      usePlannerStore.setState({ nodes: [], edges: [] });
    });
    fireEvent.change(input, { target: { value: '' } });
    expect(screen.getByTestId('canvas-search-empty')).toHaveTextContent('Noch keine Bauteile im Plan');
    expect(screen.queryByTestId('canvas-search-counter')).not.toBeInTheDocument();

    // Typing a non-matching query on an empty plan shows "Keine Treffer im Plan"
    fireEvent.change(input, { target: { value: 'Batterie' } });
    expect(screen.getByTestId('canvas-search-empty')).toHaveTextContent('Keine Treffer im Plan');
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('0 / 0');
  });

  it('closes on CLOSE_CANVAS_SEARCH_EVENT and updates isCanvasSearchOpen in store', async () => {
    render(<CanvasSearchBar />);
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    await screen.findByTestId('canvas-search-bar');
    expect(usePlannerStore.getState().isCanvasSearchOpen).toBe(true);

    act(() => {
      window.dispatchEvent(new CustomEvent(CLOSE_CANVAS_SEARCH_EVENT));
    });

    await waitFor(() => {
      expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
    });
    expect(usePlannerStore.getState().isCanvasSearchOpen).toBe(false);
  });

  it('anchors floating variant top-left on desktop/tablet and spans with horizontal insets on mobile', async () => {
    render(<CanvasSearchBar />);
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    const bar = await screen.findByTestId('canvas-search-bar');
    expect(bar.className).toContain('absolute');
    expect(bar.className).toContain('top-3');
    expect(bar.className).toContain('inset-x-3');
    expect(bar.className).toContain('md:left-3');
    expect(bar.className).not.toContain('right-3');
  });

  it('registers Strg + F in PLANNER_SHORTCUTS', () => {
    expect(PLANNER_SHORTCUTS).toContainEqual({ keys: 'Strg + F', label: 'Im Plan suchen' });
  });

  it('uses relative slot positioning without absolute offsets when variant="slot"', async () => {
    render(<CanvasSearchBar variant="slot" />);
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    const bar = await screen.findByTestId('canvas-search-bar');
    expect(bar.className).toContain('relative');
    expect(bar.className).toContain('pointer-events-auto');
    expect(bar.className).not.toContain('absolute');
  });

  it('exposes combobox ARIA semantics, option IDs, tabIndex=-1, and updates aria-activedescendant on ArrowDown, ArrowUp, and Enter', async () => {
    render(<CanvasSearchBar />);
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    const input = await screen.findByTestId('canvas-search-input');
    expect(input).toHaveAttribute('role', 'combobox');
    expect(input).toHaveAttribute('aria-autocomplete', 'list');
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).not.toHaveAttribute('aria-controls');
    expect(input).not.toHaveAttribute('aria-activedescendant');

    fireEvent.change(input, { target: { value: 'MPPT' } });

    const listbox = screen.getByTestId('canvas-search-results');
    const option0 = screen.getByTestId('canvas-search-result-0');
    const option1 = screen.getByTestId('canvas-search-result-1');
    const option2 = screen.getByTestId('canvas-search-result-2');

    expect(listbox.id).toBeTruthy();
    expect(option0.id).toBeTruthy();
    expect(option1.id).toBeTruthy();
    expect(option2.id).toBeTruthy();
    expect(new Set([listbox.id, option0.id, option1.id, option2.id]).size).toBe(4);

    for (const option of [option0, option1, option2]) {
      expect(option).toHaveAttribute('role', 'option');
      expect(option).toHaveAttribute('tabindex', '-1');
    }

    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(input).toHaveAttribute('aria-controls', listbox.id);
    expect(input).toHaveAttribute('aria-activedescendant', option0.id);
    expect(option0).toHaveAttribute('aria-selected', 'true');

    // ArrowDown moves active descendant to option 1
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input).toHaveAttribute('aria-activedescendant', option1.id);
    expect(option1).toHaveAttribute('aria-selected', 'true');
    expect(option0).toHaveAttribute('aria-selected', 'false');

    // Enter advances to option 2
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input).toHaveAttribute('aria-activedescendant', option2.id);
    expect(option2).toHaveAttribute('aria-selected', 'true');

    // ArrowUp moves back to option 1
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(input).toHaveAttribute('aria-activedescendant', option1.id);
    expect(option1).toHaveAttribute('aria-selected', 'true');

    // Non-matching query clears aria-controls and aria-activedescendant so no dangling IDREF remains
    fireEvent.change(input, { target: { value: 'nicht-vorhanden' } });
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).not.toHaveAttribute('aria-controls');
    expect(input).not.toHaveAttribute('aria-activedescendant');
  });

  it('generates distinct listbox and option IDs across multiple mounted instances', async () => {
    render(
      <>
        <CanvasSearchBar variant="floating" />
        <CanvasSearchBar variant="slot" />
      </>
    );

    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    const inputs = await screen.findAllByTestId('canvas-search-input');
    expect(inputs).toHaveLength(2);
    fireEvent.change(inputs[0]!, { target: { value: 'MPPT' } });
    fireEvent.change(inputs[1]!, { target: { value: 'MPPT' } });

    const listboxes = screen.getAllByTestId('canvas-search-results');
    const firstOptions = screen.getAllByTestId('canvas-search-result-0');
    expect(listboxes[0]!.id).not.toBe(listboxes[1]!.id);
    expect(firstOptions[0]!.id).not.toBe(firstOptions[1]!.id);
  });

  it('restores focus to the prior trigger on Escape and close button click without overwriting it on repeated open events', async () => {
    render(
      <>
        <button type="button" data-testid="search-trigger">
          Suchen
        </button>
        <CanvasSearchBar />
      </>
    );

    const trigger = screen.getByTestId('search-trigger');
    trigger.focus();
    expect(trigger).toHaveFocus();

    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    const input = await screen.findByTestId('canvas-search-input');
    await waitFor(() => {
      expect(input).toHaveFocus();
    });

    // Re-dispatching OPEN_CANVAS_SEARCH_EVENT while open must not overwrite previousFocusRef
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });
    expect(input).toHaveFocus();

    // Closing via Escape restores focus to the original trigger
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();

    // Re-open from the same trigger and close via the close button
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });
    const closeButton = await screen.findByTestId('canvas-search-close');
    await waitFor(() => {
      expect(screen.getByTestId('canvas-search-input')).toHaveFocus();
    });

    fireEvent.click(closeButton);
    await waitFor(() => {
      expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });

  it('skips focus restoration when the saved trigger was disconnected before close', async () => {
    const { rerender } = render(
      <>
        <button type="button" data-testid="ephemeral-trigger">
          Menüpunkt
        </button>
        <CanvasSearchBar />
      </>
    );

    const trigger = screen.getByTestId('ephemeral-trigger');
    const focusSpy = vi.spyOn(trigger, 'focus');
    trigger.focus();
    focusSpy.mockClear();

    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    const input = await screen.findByTestId('canvas-search-input');
    await waitFor(() => {
      expect(input).toHaveFocus();
    });

    // Unmount the trigger (e.g., toolbar menu or mobile sheet closed)
    rerender(<CanvasSearchBar />);
    expect(trigger.isConnected).toBe(false);

    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
    });
    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('restores focus on CLOSE_CANVAS_SEARCH_EVENT when focus is inside the bar, but does not steal focus moved elsewhere', async () => {
    render(
      <>
        <button type="button" data-testid="search-trigger">
          Suchen
        </button>
        <button type="button" data-testid="external-dialog-control">
          Dialog
        </button>
        <CanvasSearchBar />
      </>
    );

    const trigger = screen.getByTestId('search-trigger');
    const externalControl = screen.getByTestId('external-dialog-control');

    // Case 1: focus stays inside CanvasSearchBar -> restores to trigger
    trigger.focus();
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });
    const input1 = await screen.findByTestId('canvas-search-input');
    await waitFor(() => {
      expect(input1).toHaveFocus();
    });
    act(() => {
      window.dispatchEvent(new CustomEvent(CLOSE_CANVAS_SEARCH_EVENT));
    });
    await waitFor(() => {
      expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();

    // Case 2: user moves focus to an external control (e.g. a dialog) before CLOSE_CANVAS_SEARCH_EVENT
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });
    const input2 = await screen.findByTestId('canvas-search-input');
    await waitFor(() => {
      expect(input2).toHaveFocus();
    });

    externalControl.focus();
    expect(externalControl).toHaveFocus();

    act(() => {
      window.dispatchEvent(new CustomEvent(CLOSE_CANVAS_SEARCH_EVENT));
    });
    await waitFor(() => {
      expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
    });
    expect(externalControl).toHaveFocus();
  });

  it('keeps a status live region mounted before empty-state text appears and announces empty-state transitions', async () => {
    render(<CanvasSearchBar />);
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    const input = await screen.findByTestId('canvas-search-input');
    const statusRegion = screen.getByRole('status');
    expect(statusRegion).toHaveAttribute('aria-live', 'polite');
    expect(statusRegion).toHaveAttribute('aria-atomic', 'true');
    expect(statusRegion).toBeEmptyDOMElement();

    // Zero-match query mounts canvas-search-empty inside the same persistent status region
    fireEvent.change(input, { target: { value: 'nicht-vorhanden' } });
    const noMatchEl = screen.getByTestId('canvas-search-empty');
    expect(statusRegion).toContainElement(noMatchEl);
    expect(statusRegion).toHaveTextContent('Keine Treffer im Plan');
    expect(screen.getByTestId('canvas-search-counter')).toHaveAttribute('aria-live', 'off');

    // Empty plan state with blank query updates the same persistent status region
    act(() => {
      usePlannerStore.setState({ nodes: [], edges: [] });
    });
    fireEvent.change(input, { target: { value: '' } });
    expect(statusRegion).toContainElement(screen.getByTestId('canvas-search-empty'));
    expect(statusRegion).toHaveTextContent('Noch keine Bauteile im Plan');
  });

  it('marks hidden minus busbar with Detailplan and bundled return cable with Gebündelt in single-line view, and omits hints in detail and water views', async () => {
    const dualNodes: PlannerFlowNode[] = [
      {
        id: 'bat-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie', capacity: 200 },
      },
      {
        id: 'bus-plus',
        type: 'busbar',
        position: { x: 200, y: 0 },
        data: { label: 'Plus-Sammelschiene' },
      },
      {
        id: 'bus-minus',
        type: 'busbar',
        position: { x: 200, y: 180 },
        data: { label: 'Minus-Sammelschiene' },
      },
      {
        id: 'c-1',
        type: 'consumer',
        position: { x: 420, y: 80 },
        data: { label: 'Kühlbox', watts: 45 },
      },
    ];
    const dualEdges: Edge<CableEdgeData>[] = [
      {
        id: 'e-bat-plus',
        source: 'bat-1',
        sourceHandle: 'plus',
        target: 'bus-plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 35, fuseSize: 150 },
      },
      {
        id: 'e-bat-minus',
        source: 'bat-1',
        sourceHandle: 'minus',
        target: 'bus-minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', crossSection: 35 },
      },
      {
        id: 'e-c1-plus',
        source: 'bus-plus',
        sourceHandle: 'plus',
        target: 'c-1',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 4, fuseSize: 15 },
      },
      {
        id: 'e-c1-minus',
        source: 'bus-minus',
        sourceHandle: 'minus',
        target: 'c-1',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', crossSection: 4 },
      },
    ];

    act(() => {
      usePlannerStore.setState({
        viewMode: 'electric',
        planView: 'single-line',
        nodes: dualNodes,
        edges: dualEdges,
        waterNodes,
        waterEdges,
        electricalRevision: 101,
        contentRevision: 101,
        focusElement: usePlannerStore.getInitialState().focusElement,
      });
    });

    render(<CanvasSearchBar />);
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });
    const input = await screen.findByTestId('canvas-search-input');

    // Hidden minus busbar shows 'Detailplan' hint; bundled return cable shows 'Gebündelt' hint.
    fireEvent.change(input, { target: { value: 'Minus-Sammelschiene' } });
    const minusBarResult = screen.getByTestId('canvas-search-result-0');
    expect(minusBarResult).toHaveTextContent('Minus-Sammelschiene');
    expect(screen.getByTestId('canvas-search-result-hint-0')).toHaveTextContent('Detailplan');

    // Bundled cables connected to Minus-Sammelschiene also appear and carry 'Gebündelt'.
    expect(screen.getByTestId('canvas-search-result-hint-1')).toHaveTextContent('Gebündelt');

    // Clicking a bundled return cable keeps single-line active and selects the canonical edge.
    fireEvent.click(screen.getByTestId('canvas-search-result-1'));
    expect(usePlannerStore.getState().planView).toBe('single-line');
    expect(usePlannerStore.getState().selectedEdges[0]?.id).toBe('e-bat-minus');

    // Clicking the hidden minus busbar switches to detail view and selects it.
    fireEvent.click(screen.getByTestId('canvas-search-result-0'));
    expect(usePlannerStore.getState().planView).toBe('detail');
    expect(usePlannerStore.getState().selectedNodes[0]?.id).toBe('bus-minus');

    // In detail view, no single-line view hints are rendered.
    expect(screen.queryByTestId('canvas-search-result-hint-0')).not.toBeInTheDocument();
    expect(screen.queryByTestId('canvas-search-result-hint-1')).not.toBeInTheDocument();

    // In water view (even if planView === 'single-line'), no view hints are rendered.
    const waterMatches = searchCanvasElements('Frischwasser', {
      viewMode: 'water',
      planView: 'single-line',
      singleLineProjection: {
        edges: [],
        hiddenNodeIds: new Set(['w-tank']),
        edgeIdToPrimaryId: new Map([['w-e1', 'w-other']]),
        primaryIdToBundledIds: new Map(),
      },
      nodes: dualNodes,
      edges: dualEdges,
      waterNodes,
      waterEdges,
    });
    expect(waterMatches.length).toBeGreaterThan(0);
    expect(waterMatches.every((m) => m.viewHint === undefined)).toBe(true);
  });

  it('preserves session state and input focus across remounts when a shared session is provided, and skips resetting store state on unmount', async () => {
    const session = createCanvasSearchSession();
    const stateEvents: boolean[] = [];
    const onState = (event: Event) => {
      stateEvents.push((event as CustomEvent<{ open: boolean }>).detail.open);
    };
    window.addEventListener(CANVAS_SEARCH_STATE_EVENT, onState);

    try {
      const { rerender } = render(
        <>
          <button type="button" data-testid="search-trigger">
            Suchen
          </button>
          <CanvasSearchBar key="circuits" variant="floating" session={session} />
        </>
      );

      const trigger = screen.getByTestId('search-trigger');
      trigger.focus();

      act(() => {
        window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
      });

      const firstInput = await screen.findByTestId('canvas-search-input');
      await waitFor(() => {
        expect(firstInput).toHaveFocus();
      });

      fireEvent.change(firstInput, { target: { value: 'MPPT' } });
      expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('1 / 3');

      // Press Enter to focus the first match (marks hasFocusedCurrent = true, activeIndex = 0)
      fireEvent.keyDown(firstInput, { key: 'Enter' });
      expect(focusElementSpy).toHaveBeenCalledTimes(1);
      expect(session.getState().activeIndex).toBe(0);
      expect(session.getState().hasFocusedCurrent).toBe(true);

      stateEvents.length = 0;

      // Simulate FlowCanvas swapping from circuits floating bar to ReactFlow slot bar
      rerender(
        <>
          <button type="button" data-testid="search-trigger">
            Suchen
          </button>
          <CanvasSearchBar key="canvas" variant="slot" session={session} />
        </>
      );

      // Unmounting the old instance must not have closed the search in store or emitted open: false
      expect(usePlannerStore.getState().isCanvasSearchOpen).toBe(true);
      expect(stateEvents).not.toContain(false);

      const remountedInput = screen.getByTestId('canvas-search-input');
      expect(remountedInput).toHaveValue('MPPT');
      expect(remountedInput).toHaveFocus();
      expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('1 / 3');

      // Pressing Enter advances directly to match 2 instead of re-focusing match 1
      fireEvent.keyDown(remountedInput, { key: 'Enter' });
      expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('2 / 3');
      expect(focusElementSpy).toHaveBeenCalledTimes(2);

      // Escape still restores focus to the original trigger saved before the remount
      fireEvent.keyDown(remountedInput, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByTestId('canvas-search-bar')).not.toBeInTheDocument();
      });
      expect(trigger).toHaveFocus();
      expect(session.getState().open).toBe(false);
    } finally {
      window.removeEventListener(CANVAS_SEARCH_STATE_EVENT, onState);
    }
  });

  it('does not steal focus on remount when focus moved to an external control and clamps activeIndex when switching to water view', async () => {
    const session = createCanvasSearchSession();
    const { rerender } = render(
      <>
        <button type="button" data-testid="view-tab">
          Stromkreise
        </button>
        <CanvasSearchBar key="canvas" variant="slot" session={session} />
      </>
    );

    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    const input = await screen.findByTestId('canvas-search-input');
    await waitFor(() => {
      expect(input).toHaveFocus();
    });

    // Advance to the third match in electric view (activeIndex = 2)
    fireEvent.change(input, { target: { value: 'MPPT' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('3 / 3');
    expect(session.getState().activeIndex).toBe(2);

    // Move focus to an external view tab before the bar remounts
    const viewTab = screen.getByTestId('view-tab');
    viewTab.focus();
    expect(viewTab).toHaveFocus();
    expect(session.getState().restoreInputFocus).toBe(false);

    // Switch to water view where query has fewer matches (2 matches) and remount
    act(() => {
      usePlannerStore.setState({ viewMode: 'water', contentRevision: 99 });
    });
    session.patch({ query: 'Pumpe' });
    rerender(
      <>
        <button type="button" data-testid="view-tab">
          Stromkreise
        </button>
        <CanvasSearchBar key="circuits" variant="floating" session={session} />
      </>
    );

    // Focus must stay on the view tab instead of being stolen into the search input
    expect(viewTab).toHaveFocus();
    // activeIndex (was 2) must be clamped to the 2 water matches (index 1 -> "2 / 2")
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('2 / 2');
    expect(session.getState().activeIndex).toBe(1);
  });
});
