import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import type { PlannerFlowNode, PlannerWaterEdge } from '../../../store/slices/types';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { PLANNER_SHORTCUTS } from '../hooks/usePlannerActions';
import { OPEN_CANVAS_SEARCH_EVENT, searchCanvasElements } from '../utils/canvasSearch';
import { CanvasSearchBar } from './CanvasSearchBar';

const electricNodes: PlannerFlowNode[] = [
  {
    id: 'n-mppt',
    type: 'solarCharger',
    position: { x: 100, y: 100 },
    data: {
      label: 'Victron SmartSolar MPPT 100/30',
      designator: 'A2',
      manufacturer: 'Victron Energy',
      model: 'SmartSolar MPPT 100/30',
      maxChargeCurrent: 30,
    },
  },
  {
    id: 'n-solar',
    type: 'solarPanel',
    position: { x: 100, y: 0 },
    data: {
      label: 'Solarmodul Dach',
      designator: 'G1',
      watts: 200,
    },
  },
  {
    id: 'n-batt',
    type: 'battery',
    position: { x: 300, y: 200 },
    data: {
      label: 'LiFePO4 Aufbaubatterie',
      designator: 'B1',
      manufacturer: 'Supervolt',
      model: 'LiFePO4 200Ah',
      capacity: 200,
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
    type: 'waterTank',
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
    type: 'waterPump',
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

  it('matches nodes by designator, label, manufacturer, model, and node type while ignoring presentation-only nodes', () => {
    expect(searchCanvasElements('A2', baseSource).map((m) => m.id)).toEqual([
      'n-mppt',
      'e-solar-mppt',
      'e-mppt-batt',
    ]);
    expect(searchCanvasElements('supervolt', baseSource).map((m) => m.id)).toEqual(['n-batt', 'e-mppt-batt']);
    expect(searchCanvasElements('smartsolar', baseSource).map((m) => m.id)).toEqual([
      'n-mppt',
      'e-solar-mppt',
      'e-mppt-batt',
    ]);
    expect(searchCanvasElements('solarpanel', baseSource).map((m) => m.id)).toEqual(['n-solar']);
    // Presentation-only backboneGroup with "MPPT" in label must be excluded.
    expect(searchCanvasElements('mppt', baseSource).some((m) => m.id === 'n-frame')).toBe(false);
  });

  it('matches electric cables by fuse size, fuse type, cross section, domain, and endpoint labels', () => {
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

  it('shows "Keine Treffer im Plan" for zero-match queries and empty plans', async () => {
    render(<CanvasSearchBar />);
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CANVAS_SEARCH_EVENT));
    });

    const input = await screen.findByTestId('canvas-search-input');
    fireEvent.change(input, { target: { value: 'nicht-vorhanden' } });
    expect(screen.getByTestId('canvas-search-empty')).toHaveTextContent('Keine Treffer im Plan');
    expect(screen.getByTestId('canvas-search-counter')).toHaveTextContent('0 / 0');

    // Empty plan state
    act(() => {
      usePlannerStore.setState({ nodes: [], edges: [] });
    });
    fireEvent.change(input, { target: { value: '' } });
    expect(screen.getByTestId('canvas-search-empty')).toHaveTextContent('Keine Treffer im Plan');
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
