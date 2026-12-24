import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import RoofWindowNode from './RoofWindowNode';
import { asDivProps, type MockNodeResizerProps } from '../../test-helpers/reactflowMocks';

vi.mock('@xyflow/react', async () => {
  const actual = await vi.importActual('@xyflow/react');
  return {
    ...actual,
    NodeResizer: ({
      onResize,
      isVisible,
      'data-testid': testId,
      minWidth,
      minHeight,
      lineClassName,
      handleClassName,
      ...props
    }: MockNodeResizerProps) => (
      <div
        data-testid={testId || 'node-resizer'}
        data-is-visible={isVisible}
        data-handle-class={handleClassName}
        onClick={(e) => {
          if (onResize) {
            onResize(e, { width: 50, height: 60 });
          }
        }}
        {...asDivProps(props)}
      />
    ),
  };
});

describe('RoofWindowNode Component', () => {
  it('renders default label and dimensions when no data is provided', () => {
    render(<RoofWindowNode id="1" data={{}} selected={false} />);
    expect(screen.getByText('Dachfenster')).toBeInTheDocument();
    expect(screen.getByText(/40.*40.*cm/i)).toBeInTheDocument();
  });

  it('renders custom label and dimensions when provided in data', () => {
    render(
      <RoofWindowNode id="1" data={{ label: 'Custom Window', width: 60, height: 80 }} selected={false} />
    );
    expect(screen.getByText('Custom Window')).toBeInTheDocument();
    expect(screen.getByText(/60.*80.*cm/i)).toBeInTheDocument();
  });

  it('applies selected styling when selected is true', () => {
    const { container } = render(<RoofWindowNode id="1" data={{}} selected={true} />);
    const styledElement = container.querySelector('[data-testid="roof-window-card"]');
    expect(styledElement?.className).toContain('ring-2');
    expect(styledElement?.className).toContain('ring-warn-info');
  });

  it('does not apply selected styling when selected is false', () => {
    const { container } = render(<RoofWindowNode id="1" data={{}} selected={false} />);
    const styledElement = container.querySelector('[data-testid="roof-window-card"]');
    expect(styledElement?.className).not.toContain('ring-2');
  });

  it('applies invalid styling when isInvalid is true', () => {
    const { container } = render(<RoofWindowNode id="1" data={{ isInvalid: true }} selected={false} />);
    const styledElement = container.querySelector('[data-testid="roof-window-card"]');
    expect(styledElement?.className).toContain('border-warn-critical');
    // Der Fehlerzustand wird nicht mehr an der Karte benannt: §3.6 legt den
    // Accessible Name auf den React-Flow-Wrapper (siehe bauteilAria.test.ts
    // und bauteilAria.test.ts). aria-invalid verbietet sich an der Rolle group.
  });

  it('calls onNodeResize when NodeResizer triggers onResize', () => {
    const onNodeResizeMock = vi.fn();
    render(<RoofWindowNode id="1" data={{ onNodeResize: onNodeResizeMock }} selected={true} />);

    const resizer = screen.getByTestId('node-resizer');
    fireEvent.click(resizer);

    expect(onNodeResizeMock).toHaveBeenCalledTimes(1);
    expect(onNodeResizeMock).toHaveBeenCalledWith(expect.any(Object), { id: '1', width: 50, height: 60 });
  });

  it('uses 24x24px (!h-6 !w-6) resize handles for WCAG 2.5.8 target size', () => {
    render(<RoofWindowNode id="1" data={{}} selected={true} />);
    const resizer = screen.getByTestId('node-resizer');
    const handleClass = resizer.getAttribute('data-handle-class') ?? '';
    expect(handleClass).toContain('!h-6');
    expect(handleClass).toContain('!w-6');
  });
});
