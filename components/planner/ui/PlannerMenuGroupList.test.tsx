import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PlannerMenuGroup } from '../hooks/usePlannerActions';
import { PlannerMenuGroupList } from './PlannerMenuGroupList';

const DummyIcon = ({ className }: { className?: string }) => <span className={className} />;

describe('PlannerMenuGroupList', () => {
  it('renders separators, presentational labels, roles, aria-checked, checkmarks, hints, and danger/disabled states', () => {
    const runFirst = vi.fn();
    const runChecked = vi.fn();
    const runDanger = vi.fn();
    const onClose = vi.fn();

    const groups: PlannerMenuGroup[] = [
      {
        label: 'Ansicht',
        items: [
          {
            label: 'Raster',
            icon: DummyIcon,
            run: runChecked,
            checked: true,
            hint: 'G',
            testId: 'item-grid',
          },
          { label: 'Fokusmodus', icon: DummyIcon, run: vi.fn(), checked: false },
        ],
      },
      {
        items: [
          {
            label: 'Exportieren',
            icon: DummyIcon,
            run: runFirst,
            disabled: true,
            title: 'Nur in Schaltplan-Ansicht verfügbar',
          },
          { label: 'Löschen', icon: DummyIcon, run: runDanger, danger: true, testId: 'item-delete' },
        ],
      },
    ];

    render(
      <div role="menu" aria-label="Testmenü">
        <PlannerMenuGroupList groups={groups} onClose={onClose} />
      </div>
    );

    expect(screen.getAllByRole('separator')).toHaveLength(1);
    expect(screen.getByText('Ansicht')).toHaveAttribute('role', 'presentation');

    const grid = screen.getByTestId('item-grid');
    expect(grid).toHaveAttribute('role', 'menuitemcheckbox');
    expect(grid).toHaveAttribute('aria-checked', 'true');
    expect(grid).toHaveTextContent('◆');
    expect(grid).toHaveTextContent('G');

    const focus = screen.getByRole('menuitemcheckbox', { name: 'Fokusmodus' });
    expect(focus).toHaveAttribute('aria-checked', 'false');
    expect(focus).not.toHaveTextContent('◆');

    const exportBtn = screen.getByRole('menuitem', { name: 'Exportieren' });
    expect(exportBtn).toBeDisabled();
    expect(exportBtn).toHaveAttribute('title', 'Nur in Schaltplan-Ansicht verfügbar');
    fireEvent.click(exportBtn);
    expect(runFirst).not.toHaveBeenCalled();

    const deleteBtn = screen.getByTestId('item-delete');
    expect(deleteBtn).toHaveAttribute('role', 'menuitem');
    expect(deleteBtn).not.toHaveAttribute('aria-checked');
    expect(deleteBtn).toHaveClass('text-destructive');

    fireEvent.click(deleteBtn);
    expect(runDanger).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith(true);
  });
});
