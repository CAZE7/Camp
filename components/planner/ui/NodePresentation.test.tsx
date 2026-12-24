import type React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { withNodePresentations } from './NodePresentation';

function FakeNode() {
  return <div data-testid="full-details">Kapazität 100 Ah</div>;
}

describe('NodePresentation', () => {
  it('M8-1: zeigt immer die volle Karte, ohne Zoom-Overlays', () => {
    const Presented = withNodePresentations({ battery: FakeNode }).battery;
    if (!Presented) throw new Error('withNodePresentations lieferte kein battery-Preset');
    render(
      <Presented
        {...({
          id: 'battery-1',
          type: 'battery',
          data: { label: 'Aufbaubatterie' },
        } as unknown as React.ComponentProps<typeof Presented>)}
      />
    );
    expect(screen.getByTestId('full-details')).toBeInTheDocument();
    expect(document.querySelector('[data-node-kind="battery"]')).toBeInTheDocument();
    expect(document.querySelector('.node-overview-marker')).not.toBeInTheDocument();
    expect(document.querySelector('.node-medium-card')).not.toBeInTheDocument();
  });

  it('memoizes the presented wrapper and preserves displayName', () => {
    const renderSpy = vi.fn();
    function TrackedNode() {
      renderSpy();
      return <div data-testid="tracked-node" />;
    }

    const Presented = withNodePresentations({ battery: TrackedNode }).battery;
    if (!Presented) throw new Error('withNodePresentations lieferte kein battery-Preset');
    expect((Presented as { displayName?: string }).displayName).toBe('withNodePresentation(battery)');

    const sharedProps = {
      id: 'battery-1',
      type: 'battery',
      data: { label: 'Aufbaubatterie' },
    } as unknown as React.ComponentProps<typeof Presented>;

    const { rerender } = render(<Presented {...sharedProps} />);
    expect(renderSpy).toHaveBeenCalledTimes(1);

    rerender(<Presented {...sharedProps} />);
    expect(renderSpy).toHaveBeenCalledTimes(1);
  });
});
