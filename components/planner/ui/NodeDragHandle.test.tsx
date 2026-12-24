import type React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import type { NodeProps } from '@xyflow/react';
import { NodeDragHandle, withNodeDragHandle, withNodeDragHandles } from './NodeDragHandle';

const DummyNode = ({ id }: { id: string }) => <div data-testid="dummy">Node {id}</div>;

/** Der Dummy braucht nur `id`; für die Wrapper-Signatur auf NodeProps mappen. */
const dummyAsNode = DummyNode as unknown as React.ComponentType<NodeProps>;

describe('NodeDragHandle', () => {
  it('renders a 44 px touch target that React Flow can target via dragHandle', () => {
    const { container } = render(<NodeDragHandle />);
    const handle = container.querySelector('.node-drag-handle');
    expect(handle).toBeTruthy();
    // `nopan`: der Griff darf die Karte nicht mitziehen.
    expect(handle).toHaveClass('nopan');
    // Zeiger-Affordanz ohne Tastaturverhalten ⇒ nicht im A11y-Baum.
    expect(handle).toHaveAttribute('aria-hidden', 'true');
    expect(handle).toHaveAttribute('title', 'Zum Verschieben hier ziehen');
  });
});

describe('withNodeDragHandle', () => {
  it('keeps the original node output and adds the handle', () => {
    const Wrapped = withNodeDragHandle(dummyAsNode);
    const { container } = render(<Wrapped {...({ id: 'battery-1', data: {} } as NodeProps)} />);

    expect(screen.getByTestId('dummy')).toHaveTextContent('Node battery-1');
    expect(container.querySelector('.node-drag-handle')).toBeTruthy();
    // display:contents-Hülle ⇒ keine zusätzliche Layout-Box für React Flow.
    expect(container.querySelector('.node-drag-shell')).toBeTruthy();
  });

  it('wraps every entry of a nodeTypes map and keeps the keys', () => {
    const wrapped = withNodeDragHandles({ battery: dummyAsNode, fuse: dummyAsNode });
    expect(Object.keys(wrapped)).toEqual(['battery', 'fuse']);
    expect(wrapped.battery).not.toBe(DummyNode);
  });

  it('keeps a readable displayName for React DevTools', () => {
    const Wrapped = withNodeDragHandle(dummyAsNode);
    expect((Wrapped as { displayName?: string }).displayName).toContain('DummyNode');
  });

  it('memoizes the wrapped component so unchanged props do not re-render', () => {
    const renderSpy = vi.fn();
    const TrackedNode = ({ id }: { id: string }) => {
      renderSpy();
      return <div data-testid="tracked">{id}</div>;
    };
    const Wrapped = withNodeDragHandle(TrackedNode as unknown as React.ComponentType<NodeProps>);
    const sharedProps = { id: 'battery-1', data: {} } as NodeProps;

    const { rerender } = render(<Wrapped {...sharedProps} />);
    expect(renderSpy).toHaveBeenCalledTimes(1);

    rerender(<Wrapped {...sharedProps} />);
    expect(renderSpy).toHaveBeenCalledTimes(1);
  });
});
