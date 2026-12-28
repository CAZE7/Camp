import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ALIGN_ACTIONS, DISTRIBUTE_ACTIONS, SelectionArrangeBar } from './SelectionArrangeBar';

describe('SelectionArrangeBar', () => {
  it('renders nothing when fewer than two nodes are selected', () => {
    const { container } = render(
      <SelectionArrangeBar selectedCount={1} onAlign={vi.fn()} onDistribute={vi.fn()} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('enables align buttons and disables distribute buttons when 2 nodes are selected', () => {
    const onAlign = vi.fn();
    const onDistribute = vi.fn();
    render(<SelectionArrangeBar selectedCount={2} onAlign={onAlign} onDistribute={onDistribute} />);

    expect(screen.getByTestId('selection-arrange-count')).toHaveTextContent('2 Bauteile ausgewählt');

    for (const action of ALIGN_ACTIONS) {
      const btn = screen.getByTestId(action.testId);
      expect(btn).toBeEnabled();
      fireEvent.click(btn);
      expect(onAlign).toHaveBeenCalledWith(action.mode);
    }

    for (const action of DISTRIBUTE_ACTIONS) {
      const btn = screen.getByTestId(action.testId);
      expect(btn).toBeDisabled();
    }
    expect(onDistribute).not.toHaveBeenCalled();
  });

  it('enables distribute buttons when 3 or more nodes are selected', () => {
    const onAlign = vi.fn();
    const onDistribute = vi.fn();
    render(<SelectionArrangeBar selectedCount={3} onAlign={onAlign} onDistribute={onDistribute} />);

    expect(screen.getByTestId('selection-arrange-count')).toHaveTextContent('3 Bauteile ausgewählt');

    for (const action of DISTRIBUTE_ACTIONS) {
      const btn = screen.getByTestId(action.testId);
      expect(btn).toBeEnabled();
      fireEvent.click(btn);
      expect(onDistribute).toHaveBeenCalledWith(action.mode);
    }
  });

  it('uses roving tabIndex with ArrowLeft, ArrowRight, Home, and End across enabled buttons and resets when selection drops from 3 to 2', () => {
    const { rerender } = render(
      <SelectionArrangeBar selectedCount={2} onAlign={vi.fn()} onDistribute={vi.fn()} />
    );

    const allButtons = screen.getAllByRole('button');
    expect(allButtons).toHaveLength(8);
    expect(allButtons.filter((button) => button.getAttribute('tabindex') === '0')).toHaveLength(1);

    const alignLeft = screen.getByTestId('arrange-align-left');
    const alignCenterX = screen.getByTestId('arrange-align-centerX');
    const alignBottom = screen.getByTestId('arrange-align-bottom');
    const distHorizontal = screen.getByTestId('arrange-distribute-horizontal');
    const distVertical = screen.getByTestId('arrange-distribute-vertical');

    expect(alignLeft).toHaveAttribute('tabindex', '0');
    expect(distHorizontal).toHaveAttribute('tabindex', '-1');
    expect(distVertical).toHaveAttribute('tabindex', '-1');

    // With 2 nodes selected, End skips disabled distribute buttons and lands on align-bottom.
    alignLeft.focus();
    fireEvent.keyDown(alignLeft, { key: 'ArrowRight' });
    expect(alignCenterX).toHaveFocus();
    expect(alignCenterX).toHaveAttribute('tabindex', '0');
    expect(alignLeft).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(alignCenterX, { key: 'End' });
    expect(alignBottom).toHaveFocus();

    fireEvent.keyDown(alignBottom, { key: 'ArrowRight' });
    expect(alignLeft).toHaveFocus();

    fireEvent.keyDown(alignLeft, { key: 'ArrowLeft' });
    expect(alignBottom).toHaveFocus();

    fireEvent.keyDown(alignBottom, { key: 'Home' });
    expect(alignLeft).toHaveFocus();

    // With 3 nodes selected, distribute buttons join the roving sequence.
    rerender(<SelectionArrangeBar selectedCount={3} onAlign={vi.fn()} onDistribute={vi.fn()} />);
    fireEvent.keyDown(alignLeft, { key: 'End' });
    expect(distVertical).toHaveFocus();
    expect(distVertical).toHaveAttribute('tabindex', '0');

    fireEvent.keyDown(distVertical, { key: 'ArrowLeft' });
    expect(distHorizontal).toHaveFocus();
    expect(distHorizontal).toHaveAttribute('tabindex', '0');

    // Dropping selection from 3 to 2 disables distribute buttons and resets tabIndex=0 to align-left.
    rerender(<SelectionArrangeBar selectedCount={2} onAlign={vi.fn()} onDistribute={vi.fn()} />);
    expect(distHorizontal).toBeDisabled();
    expect(distHorizontal).toHaveAttribute('tabindex', '-1');
    expect(alignLeft).toHaveAttribute('tabindex', '0');
  });
});
