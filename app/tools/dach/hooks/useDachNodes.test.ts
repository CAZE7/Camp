import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  clearPersistedDachState,
  readPersistedDachState,
  useDachNodes,
  type PersistedDachState,
} from './useDachNodes';
import { useAppStore } from '@/lib/store';
import { DACH_PLANER_STORAGE_KEY } from '@/lib/storageKeys';
import { DEFAULT_VEHICLE_TEMPLATE, vehicleTemplates, type VehicleTemplate } from '@/lib/vehicleTemplates';
import { type NodeChange, type Node, type ResizeDragEvent } from '@xyflow/react';
import { type RoofNodeData } from '@/components/nodes/types';

// Mock the Zustand store
vi.mock('@/lib/store', () => ({
  useAppStore: vi.fn(),
}));

const mockVehicle: VehicleTemplate = {
  id: 'test-vehicle',
  brand: 'Test',
  model: 'Vehicle',
  version: 'L1H1',
  length: 5,
  width: 2,
  height: 2,
  roofLength: 4, // 800px width equivalent
  roofWidth: 1.5, // 300px height equivalent
};

function getVehicle(id: string): VehicleTemplate {
  const found = vehicleTemplates.find((v) => v.id === id);
  if (!found) throw new Error(`Unknown test vehicle: ${id}`);
  return found;
}

describe('useDachNodes', () => {
  let mockSetCalculatedSolarWatts: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    mockSetCalculatedSolarWatts = vi.fn();
    vi.mocked(useAppStore).mockReturnValue({
      setCalculatedSolarWatts: mockSetCalculatedSolarWatts,
    });
  });

  it('should initialize with background and one solar node', () => {
    const { result } = renderHook(() => useDachNodes(mockVehicle));

    expect(result.current.nodes).toHaveLength(2);
    expect(result.current.nodes[0]!.type).toBe('roofBackground');
    expect(result.current.nodes[1]!.type).toBe('roofSolar');
  });

  it('should update calculated solar watts on mount', () => {
    renderHook(() => useDachNodes(mockVehicle));

    // By default, the single initial solar node has 200W
    expect(mockSetCalculatedSolarWatts).toHaveBeenCalledWith(200);
  });

  it('should calculate total watts correctly, ignoring invalid nodes', () => {
    const { result } = renderHook(() => useDachNodes(mockVehicle));

    // Make the node valid
    act(() => {
      const node = result.current.nodes[1]!;
      result.current.setNodes([
        result.current.nodes[0]!,
        { ...node, data: { ...node.data, watts: 300, isInvalid: false } },
      ]);
    });

    expect(result.current.totalRoofSolarWatts).toBe(300);

    // Make the node invalid
    act(() => {
      const node = result.current.nodes[1]!;
      result.current.setNodes([
        result.current.nodes[0]!,
        { ...node, data: { ...node.data, watts: 300, isInvalid: true } },
      ]);
    });

    expect(result.current.totalRoofSolarWatts).toBe(0);
  });

  it('should handle onNodeResize', () => {
    const { result } = renderHook(() => useDachNodes(mockVehicle));

    act(() => {
      result.current.onNodeResize(null as unknown as MouseEvent, {
        id: 'solar-1',
        width: 300,
        height: 200,
        x: 0,
        y: 0,
        direction: [1, 1],
      });
    });

    const resizedNode = result.current.nodes.find((n) => n.id === 'solar-1');
    expect(resizedNode?.width).toBe(300);
    expect(resizedNode?.height).toBe(200);
    expect(resizedNode?.data.width).toBe(150); // px / 2
    expect(resizedNode?.data.height).toBe(100);
  });

  it('should identify selectedNode correctly', () => {
    const { result } = renderHook(() => useDachNodes(mockVehicle));

    expect(result.current.selectedNode).toBeUndefined();

    act(() => {
      result.current.setNodes((nodes: Node<RoofNodeData>[]) =>
        nodes.map((n) => (n.id === 'solar-1' ? { ...n, selected: true } : n))
      );
    });

    expect(result.current.selectedNode?.id).toBe('solar-1');
  });

  it('should updateSelectedNodeWatts', () => {
    const { result } = renderHook(() => useDachNodes(mockVehicle));

    // First select the node
    act(() => {
      result.current.setNodes((nodes: Node<RoofNodeData>[]) =>
        nodes.map((n) => (n.id === 'solar-1' ? { ...n, selected: true } : n))
      );
    });

    act(() => {
      result.current.updateSelectedNodeWatts(400);
    });

    const node = result.current.nodes.find((n) => n.id === 'solar-1');
    expect(node?.data.watts).toBe(400);
  });

  it('should updateSelectedNodeWidth and validate', () => {
    const { result } = renderHook(() => useDachNodes(mockVehicle));

    act(() => {
      result.current.setNodes((nodes: Node<RoofNodeData>[]) =>
        nodes.map((n) => (n.id === 'solar-1' ? { ...n, selected: true } : n))
      );
    });

    act(() => {
      result.current.updateSelectedNodeWidth(120); // 120cm
    });

    const node = result.current.nodes.find((n) => n.id === 'solar-1');
    expect(node?.width).toBe(240); // 120 * 2
    expect(node?.data.width).toBe(120);
  });

  it('should updateSelectedNodeHeight and validate', () => {
    const { result } = renderHook(() => useDachNodes(mockVehicle));

    act(() => {
      result.current.setNodes((nodes: Node<RoofNodeData>[]) =>
        nodes.map((n) => (n.id === 'solar-1' ? { ...n, selected: true } : n))
      );
    });

    act(() => {
      result.current.updateSelectedNodeHeight(80); // 80cm
    });

    const node = result.current.nodes.find((n) => n.id === 'solar-1');
    expect(node?.height).toBe(160); // 80 * 2
    expect(node?.data.height).toBe(80);
  });

  it('should call validateNodes on onNodesChange', () => {
    const { result } = renderHook(() => useDachNodes(mockVehicle));

    // We move the node outside safe margins
    act(() => {
      const changes: NodeChange[] = [
        {
          type: 'position',
          id: 'solar-1',
          position: { x: -100, y: -100 },
        },
      ];
      result.current.onNodesChange(changes);
    });

    const node = result.current.nodes.find((n) => n.id === 'solar-1');
    expect(node?.position.x).toBe(-100);
    expect(node?.data.isInvalid).toBe(true);
  });

  it('hydrates selectedVehicleId and placed nodes from localStorage, reattaches onNodeResize, and validates', () => {
    const sprinterL3 = getVehicle('sprinter-l3');
    const persisted: PersistedDachState = {
      version: 1,
      selectedVehicleId: sprinterL3.id,
      nodes: [
        {
          id: 'solar-persisted',
          type: 'roofSolar',
          position: { x: 30, y: 60 },
          width: 200,
          height: 120,
          data: { label: 'Solarpanel', watts: 350, width: 100, height: 60 },
        },
        {
          id: 'window-persisted',
          type: 'roofWindow',
          position: { x: 40, y: 260 },
          width: 80,
          height: 80,
          data: { label: 'Dachfenster', width: 40, height: 40 },
        },
      ],
    };
    window.localStorage.setItem(DACH_PLANER_STORAGE_KEY, JSON.stringify(persisted));

    const onHydrateVehicleId = vi.fn();
    const { result, rerender } = renderHook(({ vehicle }) => useDachNodes(vehicle, onHydrateVehicleId), {
      initialProps: { vehicle: DEFAULT_VEHICLE_TEMPLATE },
    });

    expect(onHydrateVehicleId).toHaveBeenCalledWith(sprinterL3.id);

    rerender({ vehicle: sprinterL3 });

    const bg = result.current.nodes.find((n) => n.id === 'background');
    const solar = result.current.nodes.find((n) => n.id === 'solar-persisted');
    const win = result.current.nodes.find((n) => n.id === 'window-persisted');

    expect(bg?.width).toBe(sprinterL3.roofWidth * 200);
    expect(bg?.height).toBe(sprinterL3.roofLength * 200);
    expect(solar?.data.watts).toBe(350);
    expect(typeof solar?.data.onNodeResize).toBe('function');
    expect(solar?.data.isInvalid).toBe(false);
    expect(typeof win?.data.onNodeResize).toBe('function');
    expect(win?.data.isInvalid).toBe(false);
    expect(result.current.totalRoofSolarWatts).toBe(350);
  });

  it.each([
    ['corrupt JSON', '{not valid json'],
    ['unknown vehicle ID', JSON.stringify({ version: 1, selectedVehicleId: 'unknown-van', nodes: [] })],
    ['missing nodes array', JSON.stringify({ version: 1, selectedVehicleId: DEFAULT_VEHICLE_TEMPLATE.id })],
    [
      'malformed node entry',
      JSON.stringify({
        version: 1,
        selectedVehicleId: DEFAULT_VEHICLE_TEMPLATE.id,
        nodes: [{ id: 'bad', type: 'roofSolar', position: { x: 'nope', y: 0 } }],
      }),
    ],
  ])('falls back silently to defaults on %s in localStorage', (_label, rawPayload) => {
    window.localStorage.setItem(DACH_PLANER_STORAGE_KEY, rawPayload);
    expect(readPersistedDachState()).toBeNull();

    const onHydrateVehicleId = vi.fn();
    const { result } = renderHook(() => useDachNodes(DEFAULT_VEHICLE_TEMPLATE, onHydrateVehicleId));

    expect(onHydrateVehicleId).not.toHaveBeenCalled();
    expect(result.current.nodes.map((n) => n.id)).toEqual(['background', 'solar-1']);
    expect(result.current.totalRoofSolarWatts).toBe(200);
  });

  it('does not throw when localStorage is blocked (private browsing)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    const { result } = renderHook(() => useDachNodes(DEFAULT_VEHICLE_TEMPLATE));
    expect(result.current.nodes.map((n) => n.id)).toEqual(['background', 'solar-1']);
    expect(() => clearPersistedDachState()).not.toThrow();
  });

  it('persists serializable placed nodes and selectedVehicleId to localStorage', () => {
    const { result } = renderHook(() => useDachNodes(DEFAULT_VEHICLE_TEMPLATE));

    act(() => {
      result.current.setNodes((nds) => [
        ...nds,
        {
          id: 'window-1',
          type: 'roofWindow',
          position: { x: 40, y: 260 },
          width: 80,
          height: 80,
          style: { width: 80, height: 80 },
          data: { label: 'Dachfenster', width: 40, height: 40, onNodeResize: result.current.onNodeResize },
        },
      ]);
    });

    const savedRaw = window.localStorage.getItem(DACH_PLANER_STORAGE_KEY);
    expect(savedRaw).not.toBeNull();
    const saved = JSON.parse(savedRaw!) as PersistedDachState;
    expect(saved.selectedVehicleId).toBe(DEFAULT_VEHICLE_TEMPLATE.id);
    expect(saved.nodes.map((n) => n.id)).toEqual(['solar-1', 'window-1']);
    expect(saved.nodes.every((n) => !('onNodeResize' in n.data))).toBe(true);
  });

  it('preserves placed nodes on vehicle switch, resizes only background, and flags overhanging panels', () => {
    const sprinterL4 = getVehicle('sprinter-l4'); // roofLength 4.9m -> 980px
    const sprinterL1 = getVehicle('sprinter-l1'); // roofLength 2.6m -> 520px (safeMaxY = 510)

    const { result, rerender } = renderHook(({ vehicle }) => useDachNodes(vehicle), {
      initialProps: { vehicle: sprinterL4 },
    });

    act(() => {
      result.current.setNodes((nds) =>
        result.current.validateNodes([
          ...nds,
          {
            id: 'solar-rear',
            type: 'roofSolar',
            position: { x: 30, y: 700 },
            width: 200,
            height: 120,
            style: { width: 200, height: 120 },
            data: {
              label: 'Heck-Panel',
              watts: 300,
              width: 100,
              height: 60,
              onNodeResize: result.current.onNodeResize,
            },
          },
        ])
      );
    });

    expect(result.current.totalRoofSolarWatts).toBe(500);

    rerender({ vehicle: sprinterL1 });

    const bg = result.current.nodes.find((n) => n.id === 'background');
    const solar1 = result.current.nodes.find((n) => n.id === 'solar-1');
    const rearPanel = result.current.nodes.find((n) => n.id === 'solar-rear');

    expect(bg?.width).toBe(sprinterL1.roofWidth * 200);
    expect(bg?.height).toBe(sprinterL1.roofLength * 200);
    expect(solar1).toBeDefined();
    expect(solar1?.data.isInvalid).toBe(false);
    expect(rearPanel).toBeDefined();
    expect(rearPanel?.data.isInvalid).toBe(true);
    expect(result.current.totalRoofSolarWatts).toBe(200);
    expect(mockSetCalculatedSolarWatts).toHaveBeenLastCalledWith(200);
  });

  it('validates immediately inside onNodeResize and updates totalRoofSolarWatts', () => {
    const { result } = renderHook(() => useDachNodes(DEFAULT_VEHICLE_TEMPLATE));
    const fakeResizeEvent = {} as ResizeDragEvent;

    act(() => {
      result.current.onNodeResize(fakeResizeEvent, { id: 'solar-1', width: 260, height: 120 });
    });

    const oversized = result.current.nodes.find((n) => n.id === 'solar-1');
    expect(oversized?.data.width).toBe(130);
    expect(oversized?.data.isInvalid).toBe(true);
    expect(result.current.totalRoofSolarWatts).toBe(0);

    act(() => {
      result.current.onNodeResize(fakeResizeEvent, { id: 'solar-1', width: 200, height: 120 });
    });

    const restored = result.current.nodes.find((n) => n.id === 'solar-1');
    expect(restored?.data.isInvalid).toBe(false);
    expect(result.current.totalRoofSolarWatts).toBe(200);
  });

  it('resets persisted state and nodes back to defaults via resetToDefaults', () => {
    const { result } = renderHook(() => useDachNodes(DEFAULT_VEHICLE_TEMPLATE));

    act(() => {
      result.current.setNodes((nds) => nds.filter((n) => n.id === 'background'));
    });
    expect(result.current.totalRoofSolarWatts).toBe(0);

    act(() => {
      result.current.resetToDefaults();
    });

    expect(result.current.nodes.map((n) => n.id)).toEqual(['background', 'solar-1']);
    expect(result.current.totalRoofSolarWatts).toBe(200);
  });

  it('should updateSelectedNodePosition in cm (2 px/cm) and revalidate safe zone', () => {
    const { result } = renderHook(() => useDachNodes(mockVehicle));

    act(() => {
      result.current.setNodes((nodes: Node<RoofNodeData>[]) =>
        nodes.map((n) => (n.id === 'solar-1' ? { ...n, selected: true } : n))
      );
    });

    // Move within safe zone: x = 15cm -> 30px, y = 40cm -> 80px
    act(() => {
      result.current.updateSelectedNodePosition('x', 15);
      result.current.updateSelectedNodePosition('y', 40);
    });

    let node = result.current.nodes.find((n) => n.id === 'solar-1');
    expect(node?.position).toEqual({ x: 30, y: 80 });
    expect(node?.data.isInvalid).toBe(false);

    // Move outside front safe margin (15cm): y = 5cm -> 10px
    act(() => {
      result.current.updateSelectedNodePosition('y', 5);
    });

    node = result.current.nodes.find((n) => n.id === 'solar-1');
    expect(node?.position.y).toBe(10);
    expect(node?.data.isInvalid).toBe(true);
    expect(result.current.totalRoofSolarWatts).toBe(0);
  });

  it('should nudgeSelectedNode in cm steps and revalidate safe zone and overlap', () => {
    const { result } = renderHook(() => useDachNodes(mockVehicle));

    act(() => {
      result.current.setNodes((nodes: Node<RoofNodeData>[]) =>
        nodes.map((n) => (n.id === 'solar-1' ? { ...n, selected: true } : n))
      );
    });

    // Initial position is { x: 40, y: 100 } (20cm, 50cm)
    act(() => {
      result.current.nudgeSelectedNode(5, -5);
    });

    let node = result.current.nodes.find((n) => n.id === 'solar-1');
    expect(node?.position).toEqual({ x: 50, y: 90 });
    expect(node?.data.isInvalid).toBe(false);

    // Nudge left past the 5cm safe margin (x: 50px -> 0px)
    act(() => {
      result.current.nudgeSelectedNode(-25, 0);
    });

    node = result.current.nodes.find((n) => n.id === 'solar-1');
    expect(node?.position.x).toBe(0);
    expect(node?.data.isInvalid).toBe(true);
  });

  it('should ignore position updates when no node is selected or input is non-finite', () => {
    const { result } = renderHook(() => useDachNodes(mockVehicle));

    act(() => {
      result.current.updateSelectedNodePosition('x', 50);
      result.current.nudgeSelectedNode(5, 5);
    });

    expect(result.current.nodes.find((n) => n.id === 'solar-1')?.position).toEqual({ x: 40, y: 100 });

    act(() => {
      result.current.setNodes((nodes: Node<RoofNodeData>[]) =>
        nodes.map((n) => (n.id === 'solar-1' ? { ...n, selected: true } : n))
      );
    });

    act(() => {
      result.current.updateSelectedNodePosition('x', Number.NaN);
      result.current.nudgeSelectedNode(Number.POSITIVE_INFINITY, 0);
    });

    expect(result.current.nodes.find((n) => n.id === 'solar-1')?.position).toEqual({ x: 40, y: 100 });
  });

  it('should reject negative, non-finite, or below-minimum watts, width, and height updates', () => {
    const { result } = renderHook(() => useDachNodes(mockVehicle));

    act(() => {
      result.current.setNodes((nodes: Node<RoofNodeData>[]) =>
        nodes.map((n) => (n.id === 'solar-1' ? { ...n, selected: true } : n))
      );
    });

    act(() => {
      result.current.updateSelectedNodeWatts(-50);
      result.current.updateSelectedNodeWatts(Number.NaN);
      result.current.updateSelectedNodeWatts(Number.POSITIVE_INFINITY);
      result.current.updateSelectedNodeWidth(-10);
      result.current.updateSelectedNodeWidth(0);
      result.current.updateSelectedNodeWidth(9);
      result.current.updateSelectedNodeWidth(Number.NaN);
      result.current.updateSelectedNodeHeight(0);
      result.current.updateSelectedNodeHeight(-10);
      result.current.updateSelectedNodeHeight(9);
      result.current.updateSelectedNodeHeight(Number.POSITIVE_INFINITY);
    });

    const node = result.current.nodes.find((n) => n.id === 'solar-1');
    expect(node?.data.watts).toBe(200);
    expect(node?.data.width).toBe(100);
    expect(node?.width).toBe(200);
    expect(node?.data.height).toBe(60);
    expect(node?.height).toBe(120);
    expect(result.current.totalRoofSolarWatts).toBe(200);

    // 0 W and 10 cm boundary values are allowed
    act(() => {
      result.current.updateSelectedNodeWatts(0);
      result.current.updateSelectedNodeWidth(10);
      result.current.updateSelectedNodeHeight(10);
    });

    const updated = result.current.nodes.find((n) => n.id === 'solar-1');
    expect(updated?.data.watts).toBe(0);
    expect(updated?.data.width).toBe(10);
    expect(updated?.data.height).toBe(10);
  });

  it('should deleteSelectedNode, revalidate remaining nodes, update watts, and persist to localStorage', () => {
    const { result } = renderHook(() => useDachNodes(mockVehicle));

    // Add a second overlapping solar panel and select it
    act(() => {
      result.current.setNodes((nds) =>
        result.current.validateNodes([
          ...nds,
          {
            id: 'solar-2',
            type: 'roofSolar',
            selected: true,
            position: { x: 40, y: 100 },
            width: 200,
            height: 120,
            style: { width: 200, height: 120 },
            data: { watts: 150, width: 100, height: 60, onNodeResize: result.current.onNodeResize },
          },
        ])
      );
    });

    expect(result.current.nodes.find((n) => n.id === 'solar-1')?.data.isOverlapping).toBe(true);
    expect(result.current.totalRoofSolarWatts).toBe(350);

    act(() => {
      result.current.deleteSelectedNode();
    });

    expect(result.current.nodes.map((n) => n.id)).toEqual(['background', 'solar-1']);
    expect(result.current.nodes.find((n) => n.id === 'solar-1')?.data.isOverlapping).toBe(false);
    expect(result.current.selectedNode).toBeUndefined();
    expect(result.current.totalRoofSolarWatts).toBe(200);

    const saved = JSON.parse(
      window.localStorage.getItem(DACH_PLANER_STORAGE_KEY) ?? '{}'
    ) as PersistedDachState;
    expect(saved.nodes.map((n) => n.id)).toEqual(['solar-1']);

    // Deleting the last solar node clears placed nodes and sets totalRoofSolarWatts to 0
    act(() => {
      result.current.setNodes((nds) => nds.map((n) => (n.id === 'solar-1' ? { ...n, selected: true } : n)));
    });

    act(() => {
      result.current.deleteSelectedNode();
    });

    expect(result.current.nodes.map((n) => n.id)).toEqual(['background']);
    expect(result.current.totalRoofSolarWatts).toBe(0);
    expect(mockSetCalculatedSolarWatts).toHaveBeenLastCalledWith(0);

    const savedAfterAllDeleted = JSON.parse(
      window.localStorage.getItem(DACH_PLANER_STORAGE_KEY) ?? '{}'
    ) as PersistedDachState;
    expect(savedAfterAllDeleted.nodes).toEqual([]);
  });
});
