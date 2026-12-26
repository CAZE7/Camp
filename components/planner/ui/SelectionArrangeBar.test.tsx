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
});
