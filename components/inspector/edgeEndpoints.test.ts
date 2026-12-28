import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { PlannerFlowNode } from '../nodes/types';
import { listCompatibleEndpoints } from './edgeEndpoints';

describe('edgeEndpoints — formatHandleLabel & listCompatibleEndpoints', () => {
  it('formats ground node endpoints as GND Masse (not PE Masse)', () => {
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie' },
      },
      {
        id: 'gnd-1',
        type: 'ground',
        position: { x: 200, y: 0 },
        data: { label: 'Fahrzeugmasse' },
      },
    ];

    const edge: Edge = {
      id: 'e-bat-gnd',
      source: 'bat-1',
      sourceHandle: 'minus',
      target: 'gnd-1',
      targetHandle: 'minus',
    };

    const targetOptions = listCompatibleEndpoints(edge, 'target', nodes, [edge]);
    const groundOption = targetOptions.find((option) => option.nodeId === 'gnd-1');
    expect(groundOption).toBeDefined();
    expect(groundOption?.label).toBe('Fahrzeugmasse — GND Masse');
    expect(groundOption?.label).not.toContain('PE Masse');
  });
});
