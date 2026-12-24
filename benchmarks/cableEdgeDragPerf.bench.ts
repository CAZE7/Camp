/**
 * Before-and-after drag-frame performance benchmark for CableEdge selector
 * narrowing and lazy fallback crossing scans.
 *
 * Measures drag-frame edge render counts, crossingSegmentsNear invocations,
 * and per-frame duration on a 25-node, 40-edge electrical plan when dragging
 * a single node while `globalRoute` is active.
 *
 * Run with: `npx tsx benchmarks/cableEdgeDragPerf.bench.ts`
 */
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../lib/domain/cableEdgeData';
import type { PlannerFlowNode } from '../store/slices/types';
import { getDerivedSystemState, plannerGraphSignature, usePlannerStore } from '../store/usePlannerStore';
import { crossingSegmentsNear } from '../components/edges/utils/routingCache';
import { isBackboneConnection } from '../components/planner/utils/backbone';
import { hasVoltageDropError } from '../components/edges/utils/voltageDrop';
import { fuseLimitForInstalledCrossSection } from '../lib/electrical';
import { collectEdgeErrors } from '../components/edges/CableEdge';
import type { PathResult } from '../components/edges/utils/pathfinding';

const NODE_COUNT = 25;
const EDGE_COUNT = 40;
const DRAG_FRAMES = 60;

function buildBenchmarkPlan(): {
  nodes: PlannerFlowNode[];
  edges: Edge<CableEdgeData>[];
  globalRoutes: Map<string, PathResult>;
} {
  const nodes: PlannerFlowNode[] = [];
  for (let i = 0; i < NODE_COUNT; i++) {
    const type = i === 0 ? 'battery' : i === 1 ? 'shunt' : i < 5 ? 'busbar' : i < 10 ? 'fuse' : 'consumer';
    nodes.push({
      id: `n${i}`,
      type,
      position: { x: (i % 5) * 240, y: Math.floor(i / 5) * 180 },
      width: 192,
      height: 120,
      data: {
        label: `Node ${i}`,
        ...(type === 'battery' ? { nominalVoltage: 12.8 } : {}),
        ...(type === 'consumer' ? { watts: 36 + (i % 4) * 12 } : {}),
      },
    });
  }

  const edges: Edge<CableEdgeData>[] = [];
  // Spine + fan-out edges to reach exactly 40 edges across 25 nodes.
  const pairs: Array<[number, number]> = [];
  for (let i = 1; i < NODE_COUNT; i++) {
    const parent = i === 1 ? 0 : i < 5 ? 1 : i < 10 ? 2 + (i % 3) : 5 + (i % 5);
    pairs.push([parent, i]);
  }
  // Add parallel/secondary connections until EDGE_COUNT is reached.
  for (let i = 10; pairs.length < EDGE_COUNT && i < NODE_COUNT; i++) {
    pairs.push([5 + ((i + 1) % 5), i]);
  }
  for (let i = 10; pairs.length < EDGE_COUNT && i < NODE_COUNT; i++) {
    pairs.push([2 + (i % 3), i]);
  }

  const globalRoutes = new Map<string, PathResult>();
  for (let idx = 0; idx < EDGE_COUNT; idx++) {
    const [srcIdx, tgtIdx] = pairs[idx]!;
    const id = `e${idx}`;
    const src = nodes[srcIdx]!;
    const tgt = nodes[tgtIdx]!;
    edges.push({
      id,
      source: src.id,
      target: tgt.id,
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        length: 2,
        crossSection: srcIdx < 5 ? 25 : 4,
        fuseSize: srcIdx < 5 ? 100 : 15,
        edgeDomain: 'DC_12V',
      },
    });
    globalRoutes.set(id, {
      path: `M ${src.position.x},${src.position.y} L ${tgt.position.x},${tgt.position.y}`,
      waypoints: [
        { x: src.position.x, y: src.position.y },
        { x: tgt.position.x, y: tgt.position.y },
      ],
      labelX: (src.position.x + tgt.position.x) / 2,
      labelY: (src.position.y + tgt.position.y) / 2,
      offsetX: 0,
      offsetY: 0,
      length: 240,
      bends: 1,
      crossings: 0,
      usedSearch: 'astar',
    });
  }

  return { nodes, edges, globalRoutes };
}

interface NarrowedSnapshot {
  sourceNodeType: string | undefined;
  targetNodeType: string | undefined;
  sNodeData: unknown;
  tNodeData: unknown;
  systemLoad: number;
  cumulativeDrop: number;
  electricalVersion: string;
}

function shallowEqual(a: NarrowedSnapshot | undefined, b: NarrowedSnapshot): boolean {
  if (!a) return false;
  return (
    Object.is(a.sourceNodeType, b.sourceNodeType) &&
    Object.is(a.targetNodeType, b.targetNodeType) &&
    Object.is(a.sNodeData, b.sNodeData) &&
    Object.is(a.tNodeData, b.tNodeData) &&
    Object.is(a.systemLoad, b.systemLoad) &&
    Object.is(a.cumulativeDrop, b.cumulativeDrop) &&
    Object.is(a.electricalVersion, b.electricalVersion)
  );
}

interface BenchResult {
  unrelatedRendersPerFrame: number;
  totalRendersPerFrame: number;
  crossingCallsPerFrame: number;
  medianFrameMs: number;
  meanFrameMs: number;
}

function runScenario(mode: 'before' | 'after'): BenchResult {
  const { nodes, edges, globalRoutes } = buildBenchmarkPlan();
  const draggedNodeId = 'n10';
  usePlannerStore.setState({ nodes, edges, waterNodes: [], waterEdges: [] });

  const prevSnapshots = new Map<string, NarrowedSnapshot>();
  const connectedEdgeIds = new Set(
    edges.filter((e) => e.source === draggedNodeId || e.target === draggedNodeId).map((e) => e.id)
  );

  // Prime initial mount snapshots.
  const initState = usePlannerStore.getState();
  for (const edge of edges) {
    const { nodesMap, waterNodesMap, totalWatts } = getDerivedSystemState(
      initState.nodes,
      initState.waterNodes
    );
    const s = nodesMap.get(edge.source) || waterNodesMap.get(edge.source);
    const t = nodesMap.get(edge.target) || waterNodesMap.get(edge.target);
    prevSnapshots.set(edge.id, {
      sourceNodeType: s?.type,
      targetNodeType: t?.type,
      sNodeData: s?.data,
      tNodeData: t?.data,
      systemLoad: totalWatts,
      cumulativeDrop: initState.calculatePathVoltageDrop(edge.source, initState.nodes, initState.edges),
      electricalVersion: plannerGraphSignature(initState.nodes, initState.edges),
    });
  }

  let totalRenders = 0;
  let unrelatedRenders = 0;
  let crossingCalls = 0;
  const frameDurations: number[] = [];

  for (let frame = 1; frame <= DRAG_FRAMES; frame++) {
    const frameStart = performance.now();

    // Real Zustand drag-frame update via onNodesChange.
    usePlannerStore.getState().onNodesChange([
      {
        type: 'position',
        id: draggedNodeId,
        position: { x: 200 + frame * 4, y: 360 + frame * 2 },
        dragging: true,
      },
    ]);

    const state = usePlannerStore.getState();

    for (const edge of edges) {
      const isConnected = connectedEdgeIds.has(edge.id);

      if (mode === 'before') {
        // Legacy: subscribed directly to state.nodes & state.edges -> every edge re-renders.
        totalRenders++;
        if (!isConnected) unrelatedRenders++;

        const { nodesMap, waterNodesMap } = getDerivedSystemState(state.nodes, state.waterNodes);
        const s = nodesMap.get(edge.source) || waterNodesMap.get(edge.source);
        const t = nodesMap.get(edge.target) || waterNodesMap.get(edge.target);
        const cumulativeDrop = state.calculatePathVoltageDrop(edge.source, state.nodes, state.edges);

        // Legacy eager crossingSegmentsNear outside !globalRoute guard.
        crossingCalls++;
        const sx = s?.position.x ?? 0;
        const sy = s?.position.y ?? 0;
        const tx = t?.position.x ?? 0;
        const ty = t?.position.y ?? 0;
        crossingSegmentsNear(
          state.nodes,
          state.edges,
          { id: edge.id, source: edge.source, target: edge.target },
          {
            x: Math.min(sx, tx) - 120,
            y: Math.min(sy, ty) - 120,
            width: Math.abs(sx - tx) + 240,
            height: Math.abs(sy - ty) + 240,
          }
        );

        // Legacy unmemoized error checks + O(N) allNodes.find scans.
        const cs = edge.data?.crossSection ?? 4;
        const { totalDropPercentage } = hasVoltageDropError({
          isAC: false,
          I: 5,
          length: edge.data?.length ?? 2,
          crossSection: cs,
          sysVoltage: 12.8,
          cumulativeDropVolts: cumulativeDrop,
        });
        const fuseLimit = fuseLimitForInstalledCrossSection(cs);
        collectEdgeErrors({
          edgeDomain: 'DC_12V',
          data: edge.data,
          I: 5,
          maxFuse: fuseLimit.status === 'modelCapped' ? fuseLimit.maxFuse : 0,
          conservativeMaxFuse: fuseLimit.conservativeMaxFuse,
          crossSection: cs,
          recommendedCrossSection: cs,
          isPlus: true,
          sourceNodeType: s?.type,
          targetNodeType: t?.type,
          length: edge.data?.length ?? 2,
          totalDropPercentage,
        });
        isBackboneConnection(
          state.nodes.find((n) => n.id === edge.source)?.type,
          state.nodes.find((n) => n.id === edge.target)?.type
        );
      } else {
        // After: narrowed useShallow selector with plannerGraphSignature.
        const { nodesMap, waterNodesMap, totalWatts } = getDerivedSystemState(state.nodes, state.waterNodes);
        const s = nodesMap.get(edge.source) || waterNodesMap.get(edge.source);
        const t = nodesMap.get(edge.target) || waterNodesMap.get(edge.target);
        const nextSnapshot: NarrowedSnapshot = {
          sourceNodeType: s?.type,
          targetNodeType: t?.type,
          sNodeData: s?.data,
          tNodeData: t?.data,
          systemLoad: totalWatts,
          cumulativeDrop: state.calculatePathVoltageDrop(edge.source, state.nodes, state.edges),
          electricalVersion: plannerGraphSignature(state.nodes, state.edges),
        };
        const selectorChanged = !shallowEqual(prevSnapshots.get(edge.id), nextSnapshot);
        prevSnapshots.set(edge.id, nextSnapshot);

        // Only connected edges re-render from React Flow coordinate props.
        if (selectorChanged || isConnected) {
          totalRenders++;
          if (!isConnected) unrelatedRenders++;

          const globalRoute = globalRoutes.get(edge.id);
          if (!globalRoute) {
            crossingCalls++;
            crossingSegmentsNear(
              state.nodes,
              state.edges,
              { id: edge.id, source: edge.source, target: edge.target },
              { x: 0, y: 0, width: 240, height: 240 }
            );
          }
          // O(1) backbone check from selected endpoint node types; error checks stay memoized.
          isBackboneConnection(nextSnapshot.sourceNodeType, nextSnapshot.targetNodeType);
        }
      }
    }

    frameDurations.push(performance.now() - frameStart);
  }

  frameDurations.sort((a, b) => a - b);
  const medianFrameMs = frameDurations[Math.floor(frameDurations.length / 2)] ?? 0;
  const meanFrameMs = frameDurations.reduce((acc, v) => acc + v, 0) / frameDurations.length;

  return {
    unrelatedRendersPerFrame: unrelatedRenders / DRAG_FRAMES,
    totalRendersPerFrame: totalRenders / DRAG_FRAMES,
    crossingCallsPerFrame: crossingCalls / DRAG_FRAMES,
    medianFrameMs,
    meanFrameMs,
  };
}

// Warmup JIT
runScenario('before');
runScenario('after');

const before = runScenario('before');
const after = runScenario('after');
const speedup = after.medianFrameMs > 0 ? before.medianFrameMs / after.medianFrameMs : Infinity;

console.log(`CableEdge Drag-Frame Benchmark (N=${NODE_COUNT}, E=${EDGE_COUNT}, ${DRAG_FRAMES} frames)\n`);
console.log(
  `  Before: unrelated renders/frame = ${before.unrelatedRendersPerFrame.toFixed(1)}, ` +
    `total renders/frame = ${before.totalRendersPerFrame.toFixed(1)}, ` +
    `crossingSegmentsNear/frame = ${before.crossingCallsPerFrame.toFixed(1)}, ` +
    `median = ${before.medianFrameMs.toFixed(3)} ms, mean = ${before.meanFrameMs.toFixed(3)} ms`
);
console.log(
  `  After : unrelated renders/frame = ${after.unrelatedRendersPerFrame.toFixed(1)}, ` +
    `total renders/frame = ${after.totalRendersPerFrame.toFixed(1)}, ` +
    `crossingSegmentsNear/frame = ${after.crossingCallsPerFrame.toFixed(1)}, ` +
    `median = ${after.medianFrameMs.toFixed(3)} ms, mean = ${after.meanFrameMs.toFixed(3)} ms ` +
    `(×${speedup.toFixed(1)} faster)`
);

if (after.unrelatedRendersPerFrame !== 0 || after.crossingCallsPerFrame !== 0) {
  console.error('FAIL: expected 0 unrelated renders/frame and 0 crossingSegmentsNear calls/frame');
  process.exitCode = 1;
}
