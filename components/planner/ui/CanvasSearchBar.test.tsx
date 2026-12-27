import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import type { PlannerFlowNode, PlannerWaterEdge } from '../../../store/slices/types';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { PLANNER_SHORTCUTS } from '../hooks/usePlannerActions';
import {
  CLOSE_CANVAS_SEARCH_EVENT,
  OPEN_CANVAS_SEARCH_EVENT,
  searchCanvasElements,
} from '../utils/canvasSearch';
import { CanvasSearchBar } from './CanvasSearchBar';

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
    // Dynamic designators: mpptController -> G4, battery #1 -> G1, battery #2 -> G1.2
    const g4Matches = searchCanvasElements('G4', baseSource);
    expect(g4Matches.map((m) => m.id)).toEqual(['n-mppt', 'e-solar-mppt', 'e-mppt-batt']);
    expect(g4Matches[0]?.designator).toBe('G4');

    const g12Matches = searchCanvasElements('G1.2', baseSource);
    expect(g12Matches.map((m) => m.id)).toEqual(['n-batt-2']);
    expect(g12Matches[0]?.designator).toBe('G1.2');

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
    expect(searchCanvasElements('G4', baseSource)[0]?.subtitle).toContain('30 A');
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
});
