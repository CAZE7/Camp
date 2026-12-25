import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PlannerFlowNode } from '@/components/nodes/types';
import { SizingHandoffBar } from './SizingHandoffBar';

describe('SizingHandoffBar (inverter handoff)', () => {
  const inverterHandoff = {
    inverter: {
      continuousWatts: 220,
      peakSurgeWatts: 700,
      dcInputAmps: 23,
      systemVoltageV: 12,
      updatedAt: 1000,
    },
  };

  it('shows new inverter preview and Übernehmen button when no inverter node exists', () => {
    render(
      <SizingHandoffBar
        handoff={inverterHandoff}
        calculatedSolarWatts={0}
        nodes={[]}
        onApply={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.getByText('Wechselrichter:')).toBeInTheDocument();
    expect(screen.getByText('neu: 220 W (700 W Spitze)')).toBeInTheDocument();
    expect(screen.getByTestId('sizing-handoff-apply')).toHaveTextContent('Übernehmen');
  });

  it('compares against existing inverter node continuousPower when present', () => {
    const existingNodes: PlannerFlowNode[] = [
      {
        id: 'inv-1',
        type: 'inverter' as const,
        position: { x: 0, y: 0 },
        data: { label: '500W Inverter', continuousPower: 500, watts: 500 },
      },
    ];

    render(
      <SizingHandoffBar
        handoff={inverterHandoff}
        calculatedSolarWatts={0}
        nodes={existingNodes}
        onApply={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.getByText('500 W → 220 W (700 W Spitze)')).toBeInTheDocument();
    expect(screen.getByTestId('sizing-handoff-apply')).toHaveTextContent('Übernehmen');
  });
});
