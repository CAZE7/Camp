import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  type Node,
  type NodeChange,
  type OnNodesChange,
  applyNodeChanges,
  useNodesState,
} from '@xyflow/react';
import { type OnNodeResize, type RoofNodeData } from '@/components/nodes/types';
import { nodeHeight, nodeWidth } from '@/components/edges/utils/nodeGeometry';
import { DEFAULT_VEHICLE_TEMPLATE, vehicleTemplates, type VehicleTemplate } from '@/lib/vehicleTemplates';
import { DACH_PLANER_STORAGE_KEY } from '@/lib/storageKeys';
import {
  isDefaultRoofSolarLayout,
  planRoofSolarPlacements,
  ROOF_PX_PER_CM,
  type RoofRectCm,
  type RoofSolarPlacementPlan,
} from '@/lib/roofSolarTarget';
import type { SolarHandoff } from '@/lib/sizingHandoffCore';
import { SAFE_MARGINS, validateRoofNodes } from '../validation';
import { useAppStore } from '@/lib/store';

export const MIN_ROOF_DIMENSION_CM = 10;

export interface PersistedRoofNode {
  id: string;
  type: 'roofSolar' | 'roofWindow';
  position: { x: number; y: number };
  width: number;
  height: number;
  data: {
    label?: string;
    watts?: number;
    width: number;
    height: number;
  };
}

export interface PersistedDachState {
  version: 1;
  selectedVehicleId: string;
  nodes: PersistedRoofNode[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isFinitePositiveNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0;
}

function parsePersistedNode(raw: unknown): PersistedRoofNode | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || raw.id.trim().length === 0) return null;
  if (raw.type !== 'roofSolar' && raw.type !== 'roofWindow') return null;

  if (!isRecord(raw.position) || !isFiniteNumber(raw.position.x) || !isFiniteNumber(raw.position.y)) {
    return null;
  }

  if (!isFinitePositiveNumber(raw.width) || !isFinitePositiveNumber(raw.height)) {
    return null;
  }

  if (!isRecord(raw.data)) return null;
  if (!isFinitePositiveNumber(raw.data.width) || !isFinitePositiveNumber(raw.data.height)) {
    return null;
  }

  if (raw.data.label !== undefined && typeof raw.data.label !== 'string') {
    return null;
  }

  if (raw.data.watts !== undefined && (!isFiniteNumber(raw.data.watts) || raw.data.watts < 0)) {
    return null;
  }

  return {
    id: raw.id,
    type: raw.type,
    position: { x: raw.position.x, y: raw.position.y },
    width: raw.width,
    height: raw.height,
    data: {
      ...(raw.data.label !== undefined ? { label: raw.data.label } : {}),
      ...(raw.data.watts !== undefined ? { watts: raw.data.watts } : {}),
      width: raw.data.width,
      height: raw.data.height,
    },
  };
}

export function readPersistedDachState(): PersistedDachState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DACH_PLANER_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;

    const vehicleId = parsed.selectedVehicleId;
    if (typeof vehicleId !== 'string' || !vehicleTemplates.some((v) => v.id === vehicleId)) {
      return null;
    }

    if (!Array.isArray(parsed.nodes)) return null;

    const nodes: PersistedRoofNode[] = [];
    for (const entry of parsed.nodes) {
      const node = parsePersistedNode(entry);
      if (!node) return null;
      nodes.push(node);
    }

    return {
      version: 1,
      selectedVehicleId: vehicleId,
      nodes,
    };
  } catch {
    return null;
  }
}

export function writePersistedDachState(selectedVehicleId: string, nodes: Node<RoofNodeData>[]): void {
  if (typeof window === 'undefined') return;
  try {
    const serializableNodes: PersistedRoofNode[] = [];
    for (const node of nodes) {
      if (node.type !== 'roofSolar' && node.type !== 'roofWindow') continue;
      const isSolar = node.type === 'roofSolar';
      const fallbackWidthPx = isFinitePositiveNumber(node.data?.width)
        ? node.data.width * 2
        : isSolar
          ? 200
          : 80;
      const fallbackHeightPx = isFinitePositiveNumber(node.data?.height)
        ? node.data.height * 2
        : isSolar
          ? 120
          : 80;
      const widthPx = nodeWidth(node, fallbackWidthPx);
      const heightPx = nodeHeight(node, fallbackHeightPx);
      const widthCm = isFinitePositiveNumber(node.data?.width) ? node.data.width : widthPx / 2;
      const heightCm = isFinitePositiveNumber(node.data?.height) ? node.data.height : heightPx / 2;

      serializableNodes.push({
        id: node.id,
        type: node.type,
        position: { x: node.position.x, y: node.position.y },
        width: widthPx,
        height: heightPx,
        data: {
          ...(typeof node.data?.label === 'string' ? { label: node.data.label } : {}),
          ...(isSolar && isFiniteNumber(node.data?.watts) ? { watts: node.data.watts } : {}),
          width: widthCm,
          height: heightCm,
        },
      });
    }

    const payload: PersistedDachState = {
      version: 1,
      selectedVehicleId,
      nodes: serializableNodes,
    };
    window.localStorage.setItem(DACH_PLANER_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Speicher im Privatmodus oder bei vollem Kontingent ggf. blockiert — kein Abbruch.
  }
}

export function clearPersistedDachState(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DACH_PLANER_STORAGE_KEY);
  } catch {
    // Speicher im Privatmodus ggf. blockiert.
  }
}

function createBackgroundNode(vehicle: VehicleTemplate, onNodeResize: OnNodeResize): Node<RoofNodeData> {
  return {
    id: 'background',
    type: 'roofBackground',
    position: { x: 0, y: 0 },
    draggable: false,
    selectable: false,
    width: Math.round(vehicle.roofWidth * 200), // m to px (100cm/m * 2px/cm)
    height: Math.round(vehicle.roofLength * 200),
    style: {
      width: Math.round(vehicle.roofWidth * 200),
      height: Math.round(vehicle.roofLength * 200),
    },
    data: {
      width: Math.round(vehicle.roofWidth * 100), // m to cm
      height: Math.round(vehicle.roofLength * 100),
      safeMargins: SAFE_MARGINS,
      onNodeResize,
    },
  };
}

function createDefaultPlacedNodes(onNodeResize: OnNodeResize): Node<RoofNodeData>[] {
  return [
    {
      id: 'solar-1',
      type: 'roofSolar',
      position: { x: 40, y: 100 }, // px (20cm * 2, 50cm * 2)
      width: 200, // px (100cm * 2)
      height: 120, // px (60cm * 2)
      style: {
        width: 200,
        height: 120,
      },
      data: { watts: 200, width: 100, height: 60, onNodeResize },
    },
  ];
}

function rehydratePlacedNodes(
  persistedNodes: PersistedRoofNode[],
  onNodeResize: OnNodeResize
): Node<RoofNodeData>[] {
  return persistedNodes.map(({ id, type, position, width, height, data }) => ({
    id,
    type,
    position: { x: position.x, y: position.y },
    width,
    height,
    style: {
      width,
      height,
    },
    data: {
      ...data,
      onNodeResize,
    },
  }));
}

export function useDachNodes(
  selectedVehicle: VehicleTemplate,
  onHydrateVehicleId?: (vehicleId: string) => void
) {
  // v12: `useNodesState` ist über den NODE-Typ generisch, nicht über die Datenform.
  const [nodes, setNodes] = useNodesState<Node<RoofNodeData>>([]);
  const { setCalculatedSolarWatts } = useAppStore();

  const validateNodes = useCallback(
    (nds: Node<RoofNodeData>[]) => {
      return validateRoofNodes(nds, selectedVehicle);
    },
    [selectedVehicle]
  );

  const onNodeResize: OnNodeResize = useCallback(
    (_event, { id, width, height }) => {
      setNodes((nds: Node<RoofNodeData>[]) => {
        const nextNodes = nds.map((node) => {
          if (node.id === id) {
            return {
              ...node,
              width,
              height,
              style: {
                ...node.style,
                width,
                height,
              },
              data: {
                ...node.data,
                width: width / 2, // px to cm
                height: height / 2, // px to cm
              },
            };
          }
          return node;
        });
        return validateNodes(nextNodes);
      });
    },
    [setNodes, validateNodes]
  );

  const hasHydratedRef = useRef(false);
  const lastVehicleIdRef = useRef<string | null>(null);
  const pendingVehicleIdRef = useRef<string | null>(null);
  const onHydrateVehicleIdRef = useRef(onHydrateVehicleId);

  useEffect(() => {
    onHydrateVehicleIdRef.current = onHydrateVehicleId;
  }, [onHydrateVehicleId]);

  // Hydrate from localStorage on mount; on subsequent vehicle switches, resize
  // only the background node and re-validate existing components.
  useEffect(() => {
    if (!hasHydratedRef.current) {
      hasHydratedRef.current = true;
      const persisted = readPersistedDachState();
      if (persisted) {
        const hydratedVehicle =
          vehicleTemplates.find((v) => v.id === persisted.selectedVehicleId) ?? DEFAULT_VEHICLE_TEMPLATE;
        lastVehicleIdRef.current = hydratedVehicle.id;
        if (onHydrateVehicleIdRef.current && hydratedVehicle.id !== selectedVehicle.id) {
          pendingVehicleIdRef.current = hydratedVehicle.id;
          onHydrateVehicleIdRef.current(hydratedVehicle.id);
        }
        const hydratedNodes = validateRoofNodes(
          [
            createBackgroundNode(hydratedVehicle, onNodeResize),
            ...rehydratePlacedNodes(persisted.nodes, onNodeResize),
          ],
          hydratedVehicle
        );
        setNodes(hydratedNodes);
        return;
      }

      lastVehicleIdRef.current = selectedVehicle.id;
      const defaultNodes = validateRoofNodes(
        [createBackgroundNode(selectedVehicle, onNodeResize), ...createDefaultPlacedNodes(onNodeResize)],
        selectedVehicle
      );
      setNodes(defaultNodes);
      return;
    }

    if (pendingVehicleIdRef.current) {
      const matchedPending = selectedVehicle.id === pendingVehicleIdRef.current;
      pendingVehicleIdRef.current = null;
      if (matchedPending) {
        // Aktualisiert onNodeResize auf allen Knoten nach Übernahme des geladenen Fahrzeugs.
        setNodes((nds: Node<RoofNodeData>[]) =>
          validateRoofNodes(
            nds.map((node) =>
              node.id === 'background'
                ? createBackgroundNode(selectedVehicle, onNodeResize)
                : { ...node, data: { ...node.data, onNodeResize } }
            ),
            selectedVehicle
          )
        );
        return;
      }
      // Ein höher priorisiertes Fahrzeug (URL-Parameter oder geteiltes Fahrzeugprofil)
      // hat Vorrang vor dem älteren Dach-Speicherstand — unten regulär umschalten.
    }

    if (lastVehicleIdRef.current !== selectedVehicle.id) {
      lastVehicleIdRef.current = selectedVehicle.id;
      setNodes((nds: Node<RoofNodeData>[]) => {
        const hasBackground = nds.some((node) => node.id === 'background');
        const nextNodes = hasBackground
          ? nds.map((node) =>
              node.id === 'background'
                ? createBackgroundNode(selectedVehicle, onNodeResize)
                : { ...node, data: { ...node.data, onNodeResize } }
            )
          : [createBackgroundNode(selectedVehicle, onNodeResize), ...nds];
        return validateRoofNodes(nextNodes, selectedVehicle);
      });
    }
  }, [selectedVehicle, onNodeResize, setNodes]);

  // Persist vehicle selection and placed nodes after hydration.
  useEffect(() => {
    if (!hasHydratedRef.current || pendingVehicleIdRef.current !== null || nodes.length === 0) return;
    writePersistedDachState(lastVehicleIdRef.current ?? selectedVehicle.id, nodes);
  }, [nodes, selectedVehicle.id]);

  const resetToDefaults = useCallback(
    (vehicle: VehicleTemplate = DEFAULT_VEHICLE_TEMPLATE) => {
      clearPersistedDachState();
      lastVehicleIdRef.current = vehicle.id;
      pendingVehicleIdRef.current = null;
      const defaultNodes = validateRoofNodes(
        [createBackgroundNode(vehicle, onNodeResize), ...createDefaultPlacedNodes(onNodeResize)],
        vehicle
      );
      setNodes(defaultNodes);
    },
    [onNodeResize, setNodes]
  );

  const onNodesChange: OnNodesChange = useCallback(
    (changes: NodeChange[]) => {
      setNodes((nds: Node<RoofNodeData>[]) => {
        const nextNodes = applyNodeChanges(changes, nds);
        return validateNodes(nextNodes);
      });
    },
    [setNodes, validateNodes]
  );

  const selectedNode = useMemo(() => {
    return nodes.find((n) => n.selected && (n.type === 'roofSolar' || n.type === 'roofWindow'));
  }, [nodes]);

  const updateSelectedNodeWatts = useCallback(
    (watts: number) => {
      if (!selectedNode || selectedNode.type !== 'roofSolar' || !Number.isFinite(watts) || watts < 0) return;
      setNodes((nds: Node<RoofNodeData>[]) =>
        nds.map((node) => {
          if (node.id === selectedNode.id) {
            return {
              ...node,
              data: {
                ...node.data,
                watts,
              },
            };
          }
          return node;
        })
      );
    },
    [selectedNode, setNodes]
  );

  const updateSelectedNodeWidth = useCallback(
    (widthCm: number) => {
      if (!selectedNode || !Number.isFinite(widthCm) || widthCm < MIN_ROOF_DIMENSION_CM) return;
      setNodes((nds: Node<RoofNodeData>[]) => {
        const nextNodes = nds.map((node) => {
          if (node.id === selectedNode.id) {
            const nextWidth = widthCm * 2;
            return {
              ...node,
              width: nextWidth,
              style: {
                ...node.style,
                width: nextWidth,
              },
              data: {
                ...node.data,
                width: widthCm,
              },
            };
          }
          return node;
        });
        return validateNodes(nextNodes);
      });
    },
    [selectedNode, setNodes, validateNodes]
  );

  const updateSelectedNodeHeight = useCallback(
    (heightCm: number) => {
      if (!selectedNode || !Number.isFinite(heightCm) || heightCm < MIN_ROOF_DIMENSION_CM) return;
      setNodes((nds: Node<RoofNodeData>[]) => {
        const nextNodes = nds.map((node) => {
          if (node.id === selectedNode.id) {
            const nextHeight = heightCm * 2;
            return {
              ...node,
              height: nextHeight,
              style: {
                ...node.style,
                height: nextHeight,
              },
              data: {
                ...node.data,
                height: heightCm,
              },
            };
          }
          return node;
        });
        return validateNodes(nextNodes);
      });
    },
    [selectedNode, setNodes, validateNodes]
  );

  const deleteSelectedNode = useCallback(() => {
    if (!selectedNode) return;
    setNodes((nds: Node<RoofNodeData>[]) => {
      const nextNodes = nds.filter((node) => node.id !== selectedNode.id);
      return validateNodes(nextNodes);
    });
  }, [selectedNode, setNodes, validateNodes]);

  const updateSelectedNodePosition = useCallback(
    (axis: 'x' | 'y', valueCm: number) => {
      if (!selectedNode || !Number.isFinite(valueCm)) return;
      setNodes((nds: Node<RoofNodeData>[]) => {
        const nextNodes = nds.map((node) => {
          if (node.id === selectedNode.id) {
            return {
              ...node,
              position: {
                ...node.position,
                [axis]: valueCm * 2,
              },
            };
          }
          return node;
        });
        return validateNodes(nextNodes);
      });
    },
    [selectedNode, setNodes, validateNodes]
  );

  const nudgeSelectedNode = useCallback(
    (dxCm: number, dyCm: number) => {
      if (!selectedNode || !Number.isFinite(dxCm) || !Number.isFinite(dyCm)) return;
      setNodes((nds: Node<RoofNodeData>[]) => {
        const nextNodes = nds.map((node) => {
          if (node.id === selectedNode.id) {
            return {
              ...node,
              position: {
                x: node.position.x + dxCm * 2,
                y: node.position.y + dyCm * 2,
              },
            };
          }
          return node;
        });
        return validateNodes(nextNodes);
      });
    },
    [selectedNode, setNodes, validateNodes]
  );

  const totalRoofSolarWatts = useMemo(() => {
    let total = 0;
    for (const n of nodes) {
      if (n.type === 'roofSolar' && !n.data.isInvalid) {
        const data = n.data as { watts?: number } | undefined;
        total += data?.watts || 0;
      }
    }
    return total;
  }, [nodes]);

  const hasCustomSolarLayout = useMemo(() => {
    const solarNodes = nodes
      .filter((n) => n.type === 'roofSolar')
      .map((n) => ({
        id: n.id,
        position: n.position,
        widthCm:
          typeof n.data?.width === 'number' && Number.isFinite(n.data.width)
            ? n.data.width
            : nodeWidth(n, 200) / ROOF_PX_PER_CM,
        heightCm:
          typeof n.data?.height === 'number' && Number.isFinite(n.data.height)
            ? n.data.height
            : nodeHeight(n, 120) / ROOF_PX_PER_CM,
        watts: typeof n.data?.watts === 'number' && Number.isFinite(n.data.watts) ? n.data.watts : 0,
      }));
    return !isDefaultRoofSolarLayout(solarNodes);
  }, [nodes]);

  const placeSolarTargetPanels = useCallback(
    (
      solar: Pick<SolarHandoff, 'recommendedPeakWatts' | 'panelCount' | 'panelWatts'>
    ): RoofSolarPlacementPlan => {
      const obstacles: RoofRectCm[] = nodes
        .filter((n) => n.type === 'roofWindow')
        .map((n) => {
          const widthPx = nodeWidth(n, 80);
          const heightPx = nodeHeight(n, 80);
          return {
            x: n.position.x / ROOF_PX_PER_CM,
            y: n.position.y / ROOF_PX_PER_CM,
            width:
              typeof n.data?.width === 'number' && Number.isFinite(n.data.width)
                ? n.data.width
                : widthPx / ROOF_PX_PER_CM,
            height:
              typeof n.data?.height === 'number' && Number.isFinite(n.data.height)
                ? n.data.height
                : heightPx / ROOF_PX_PER_CM,
          };
        });

      const plan = planRoofSolarPlacements({
        vehicle: selectedVehicle,
        panelCount: solar.panelCount,
        panelWatts: solar.panelWatts,
        obstacles,
      });

      const stamp = Date.now();
      const placedSolarNodes: Node<RoofNodeData>[] = plan.placements.map((placement, index) => ({
        id: `roofSolar-target-${stamp}-${index + 1}`,
        type: 'roofSolar',
        position: { x: placement.xPx, y: placement.yPx },
        width: placement.widthPx,
        height: placement.heightPx,
        style: {
          width: placement.widthPx,
          height: placement.heightPx,
        },
        data: {
          label: 'Solarpanel',
          watts: placement.watts,
          width: placement.widthCm,
          height: placement.heightCm,
          onNodeResize,
        },
      }));

      setNodes((nds: Node<RoofNodeData>[]) => {
        const preserved = nds.filter((n) => n.type !== 'roofSolar');
        return validateNodes([...preserved, ...placedSolarNodes]);
      });

      return plan;
    },
    [nodes, onNodeResize, selectedVehicle, setNodes, validateNodes]
  );

  useEffect(() => {
    setCalculatedSolarWatts(totalRoofSolarWatts);
  }, [totalRoofSolarWatts, setCalculatedSolarWatts]);

  return {
    nodes,
    setNodes,
    onNodesChange,
    selectedNode,
    updateSelectedNodeWatts,
    updateSelectedNodeWidth,
    updateSelectedNodeHeight,
    updateSelectedNodePosition,
    nudgeSelectedNode,
    deleteSelectedNode,
    totalRoofSolarWatts,
    hasCustomSolarLayout,
    placeSolarTargetPanels,
    validateNodes,
    onNodeResize,
    resetToDefaults,
  };
}
